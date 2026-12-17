// Auditoría rápida de aceptación 2.8.3-A/B para Codex — bajo consumo.
//   node scripts/luna283/auditoria-rapida.mjs            (banco aislado + producción en solo lectura)
//   node scripts/luna283/auditoria-rapida.mjs --sin-produccion
// Escrituras: SOLO en un PostgreSQL 17 aislado y temporal con datos ficticios.
// Producción: SOLO lectura (BEGIN READ ONLY … ROLLBACK), vía estado-produccion.mjs.
// Verifica, en ~2 minutos:
//   1. Las tres negativas de Codex: antes y después de aprobar → 0 envíos.
//   2. Cualquier respuesta posterior (texto, foto, audio sin transcripción) → sin aprobación ni envío.
//   3. Permisos del piloto: participante sí; no participante, sin ventas, otra empresa, pausado y vencido no.
//   4. Aislamiento entre empresas.
//   5. Compra parcial 4/1 → parcial, pendientes 3.
//   6. Fallo de vinculación + reintento → un vínculo, factura intacta.
//   7. (producción) simulación, llaves apagadas, caja solo en Morla, piloto restringido, cero mensajes reales.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { iniciarBanco, proveedorFalso, A, B, ADMIN_A, T, H, iso } from '../luna27/banco.mjs';
import { ejecutarLote } from '../../supabase/functions/_shared/seguimientoLuna.mjs';

process.env.LUNA283_COMPAT = '0';
const CAJ = '1a000000-0000-0000-0000-0000000000c1';
const OTRO = '1a000000-0000-0000-0000-0000000000c2';
const DE_B = '1a000000-0000-0000-0000-0000000000c3';
const SIN_V = '1a000000-0000-0000-0000-0000000000c4';
const MIN = 60000;
const PRECIO = T - 20 * H;
const b = await iniciarBanco();
const res = [];
const ok = async (nombre, fn) => {
  try { await fn(); res.push([nombre, true]); console.log('✔', nombre); }
  catch (e) { res.push([nombre, false, e.message]); console.log('✘', nombre, '→', e.message); }
};
const como = (u, sql, a) => b.comoUsuario(u, sql, a);
const val = async (sql, a) => (await b.q(sql, a)).rows[0]?.r;
const lote = (prov) => ejecutarLote({ rpc: (n, a) => b.rpcServicio(n, a), envioReal: true, ms: 200, enviar: (x) => prov.enviar(x), historial: (x) => prov.historial(x) });
const niega = async (fn, re) => { try { await fn(); } catch (e) { if (re.test(e.message)) return; throw new Error('otro error: ' + e.message); } throw new Error('no se rechazó'); };
async function base() {
  await b.reset(); await b.usarPrecioDeProduccion();
  await b.q(`insert into profiles values ($1, $5, 'cajero', 'C1'), ($2, $5, 'cajero', 'C2'), ($3, $6, 'cajero', 'CB'), ($4, $5, 'cajero', 'SV') on conflict do nothing`, [CAJ, OTRO, DE_B, SIN_V, A, B]);
  await b.q(`insert into auth.users(id) values ($1), ($2), ($3), ($4) on conflict do nothing`, [CAJ, OTRO, DE_B, SIN_V]);
  await b.q(`insert into user_module_permissions(user_id, module_key, can_view, can_edit) values ($1, 'ventas', true, true), ($2, 'ventas', true, true), ($3, 'ventas', true, true)`, [CAJ, OTRO, DE_B]);
  await b.q(`update config_empresa set feat_luna_vinculacion_caja = true where tenant_id = $1`, [A]);
  await como(ADMIN_A, `select public.luna283_piloto('configurar', '{}'::jsonb) r`);
  await como(ADMIN_A, `select public.luna283_piloto('agregar', $1::jsonb) r`, [JSON.stringify({ usuario: CAJ })]);
  await como(ADMIN_A, `select public.luna283_piloto('activar', '{}'::jsonb) r`);
}
const buscar = (u, o) => b.comoUsuario(u, 'select public.luna28_caja_buscar($1::jsonb) r', [JSON.stringify({ telefono: '8095550100' })], o);

try {
  for (const frase of ['Me niego a que vuelvan a escribirme.', 'No estoy de acuerdo con que vuelvan a contactarme.', 'Olvídate de escribirme.']) {
    for (const cuando of ['antes', 'despues']) {
      await ok(`Codex «${frase}» ${cuando} de aprobar → 0 envíos`, async () => {
        await base(); await b.permitirEnvio('aprobacion');
        const c = await b.caso(); await b.evaluar(); let o = await b.opp(c.ficha);
        if (cuando === 'antes') { await b.mensaje(A, c.chat, 'user', frase, PRECIO + H); await b.evaluar(); o = await b.opp(c.ficha); }
        try { await como(ADMIN_A, 'select public.luna27_accion($1, $2, $3::jsonb) r', [o.id, 'aprobar', JSON.stringify({ entrada: o.entrada?.huella })]); } catch { /* rechazo esperado antes */ }
        if (cuando === 'despues') await b.mensaje(A, c.chat, 'user', frase, T - MIN);
        await b.evaluar();
        const prov = proveedorFalso(); await lote(prov);
        assert.equal(prov.envios, 0);
      });
    }
  }
  for (const [nombre, texto, tipo] of [['texto «gracias»', 'gracias', 'text'], ['foto', null, 'image'], ['audio sin transcripción', null, 'audio']]) {
    await ok(`Respuesta posterior (${nombre}) antes de aprobar → no se aprueba, 0 envíos`, async () => {
      await base(); await b.permitirEnvio('aprobacion');
      const c = await b.caso(); await b.mensaje(A, c.chat, 'user', texto, PRECIO + H, { tipo }); await b.evaluar();
      const o = await b.opp(c.ficha);
      await niega(() => como(ADMIN_A, 'select public.luna27_accion($1, $2, $3::jsonb) r', [o.id, 'aprobar', '{}']), /No se puede aprobar|Seguimiento suspendido|Solo se aprueba/);
      const prov = proveedorFalso(); await lote(prov); assert.equal(prov.envios, 0);
    });
  }
  await ok('Piloto: el participante busca', async () => { await base(); await b.caso(); await b.evaluar(); await buscar(CAJ); });
  await ok('Piloto: cajero con ventas que NO participa → rechazado', async () => { await base(); await niega(() => buscar(OTRO), /no participa/); });
  await ok('Piloto: usuario SIN ventas → rechazado', async () => { await base(); await niega(() => buscar(SIN_V), /Sin permiso de ventas/); });
  await ok('Piloto: usuario de OTRA empresa → rechazado', async () => { await base(); await niega(() => buscar(DE_B), /no está activa|no participa|no está activo/); });
  await ok('Piloto: en pausa → rechazado', async () => {
    await base(); await como(ADMIN_A, `select public.luna283_piloto('pausar', '{\"motivo\":\"auditoria\"}'::jsonb) r`);
    await niega(() => buscar(CAJ), /pausado/);
  });
  await ok('Piloto: vencido (8 días) → rechazado', async () => { await base(); await b.reloj(T + 8 * 24 * H); await niega(() => buscar(CAJ), /finalizado/); });
  await ok('Aislamiento: el piloto y la bandera de A no existen en B', async () => {
    await base();
    assert.equal(await val(`select count(*)::int r from luna_privada.piloto_caja_283 where empresa = $1`, [B]), 0);
    assert.equal(await val(`select coalesce(feat_luna_vinculacion_caja, false) r from config_empresa where tenant_id = $1`, [B]), false);
  });
  await ok('Compra parcial: 4 cotizadas, 1 comprada → parcial, pendientes 3', async () => {
    await base();
    const p = await val(`insert into productos(tenant_id, descripcion) values ($1, 'Cadena 428') returning id r`, [A]);
    const cot = await val(`insert into cotizaciones(tenant_id, estado) values ($1, 'Abierta') returning id r`, [A]);
    await b.q('insert into cotizaciones_detalle(cotizacion_id, tenant_id, producto_id, cantidad) values ($1, $2, $3, 4)', [cot, A, p]);
    const c = await b.caso({ productoId: p, cotizacion: cot }); await b.evaluar(); const o = await b.opp(c.ficha);
    const s = await como(CAJ, `select public.luna28_caja_seleccionar($1, 'telefono', 'caja') r`, [o.id]);
    const f = await val(`insert into facturas(tenant_id, fecha, created_at) values ($1, $2, $2) returning id r`, [A, iso(T + MIN)]);
    await b.q('insert into facturas_detalle(factura_id, tenant_id, producto_id, cantidad) values ($1, $2, $3, 1)', [f, A, p]);
    const r = await como(CAJ, 'select public.luna28_caja_vincular($1, $2) r', [s.seleccion, f]);
    assert.equal(r.clase, 'parcial'); assert.equal(Number(r.cantidad_pendiente), 3);
  });
  await ok('Fallo de vinculación + reintento → un vínculo, factura intacta', async () => {
    await base(); const c = await b.caso(); await b.evaluar(); const o = await b.opp(c.ficha);
    const s = await como(CAJ, `select public.luna28_caja_seleccionar($1, 'telefono', 'caja') r`, [o.id]);
    const f = await val(`insert into facturas(tenant_id, fecha, created_at, total) values ($1, $2, $2, 2900) returning id r`, [A, iso(T + MIN)]);
    const antes = await val('select f::text r from facturas f where id = $1', [f]);
    await como(CAJ, `select public.luna28_caja_registrar_fallo($1, $2, 'red') r`, [s.seleccion, f]);
    await Promise.all([1, 2, 3].map(() => como(CAJ, 'select public.luna28_caja_vincular($1, $2) r', [s.seleccion, f])));
    assert.equal(await val('select count(*)::int r from luna_privada.vinculos_venta_27 where factura_id = $1', [f]), 1);
    assert.equal(await val('select f::text r from facturas f where id = $1', [f]), antes);
  });
} finally {
  await b.cerrar();
}
if (!process.argv.includes('--sin-produccion')) {
  await ok('Producción (solo lectura): simulación, llaves apagadas, caja solo en Morla, cero mensajes reales', async () => {
    execFileSync(process.execPath, ['scripts/luna283/estado-produccion.mjs', 'despues'], { stdio: 'inherit' });
  });
}
const buenos = res.filter((x) => x[1]).length;
console.log(`\nAuditoría rápida: ${buenos}/${res.length}`);
process.exitCode = buenos === res.length ? 0 : 1;
