// Ensayo de la reversión 2.8.1/2.8.2 en el banco aislado (nunca en producción).
//   1. Instala 2.7 + 2.7.7 + 2.8.1/2.8.2 y crea datos de todas las formas nuevas
//      (plantilla de empresa pendiente, revocación, consentimiento por llamada y
//      por promociones, solicitud simulada, selección y vínculo de caja con
//      clase «equivalente», bandera encendida).
//   2. Corre sql/luna_seguimiento_2812_revertir.sql y vuelve a correr
//      sql/luna_seguimiento_277.sql, como dice el procedimiento.
//   3. Verifica que quedó la 2.7.7 (funciones, panel, bandera apagada,
//      permisos de otro canal revocados, facturas intactas) y que funciona.
//   4. Vuelve a instalar la 2.8.1/2.8.2 encima dos veces (idempotente).
//   node scripts/luna2812/validar-reversion.mjs
// Resultado: docs/evidencias/luna2812/validacion-reversion.json
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { iniciarBanco, A, ADMIN_A, T, H } from '../luna27/banco.mjs';

// Ensayo de la reversión PROPIA de la 2.8.1/2.8.2 (sin la 2.8.2.1 encima).
const b = await iniciarBanco({ sin2821: true });
const pasos = [];
const paso = async (nombre, fn) => {
  const t0 = Date.now();
  try {
    const detalle = await fn();
    pasos.push({ nombre, ok: true, ms: Date.now() - t0, detalle: detalle ?? null });
    console.log('✔', nombre);
  } catch (e) {
    pasos.push({ nombre, ok: false, ms: Date.now() - t0, error: String(e.message).slice(0, 400) });
    console.log('✘', nombre, e.message);
  }
};
const n = async (sql, args) => (await b.q(sql, args)).rows[0].n;
const funciones28 = () => n(`select count(*)::int n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
  where s.nspname in ('luna_privada', 'public') and (p.proname like 'luna28\\_%' or p.proname like '%\\_28' or p.proname like '%\\_281')`);
const reloj = () => b.q(`create or replace function luna_privada.ahora() returns timestamptz language sql volatile
                         set search_path = '' as $$ select ahora from public.t_reloj $$`);
const firmaFacturas = async () => (await b.q(`select md5(coalesce(string_agg(f::text, '|' order by f.id), '')) h from facturas f`)).rows[0].h;
let huellaFacturas = null;

try {
  await paso('Datos de 2.8.1/2.8.2 en uso (todas las formas nuevas)', async () => {
    await b.reset();
    await b.usarPrecioDeProduccion();
    await b.q('update luna_privada.config_27 set deteccion_desde = $1', [new Date(T - 72 * H).toISOString()]);
    await b.comoUsuario(ADMIN_A, `select public.luna27_config_guardar(jsonb_build_object('plantilla_general', $1::text)) r`,
      ['¡Saludos! ¿Pudo resolver lo de la pieza? Estamos a la orden.']);
    const neg = await b.caso({ tel: '8095550501' });
    await b.mensaje(A, neg.chat, 'user', 'No quiero que me escriban más', T - 60000);
    const sinPermiso = await b.caso({ tel: '8095550502', consentimiento: false });
    await b.q(`insert into luna_privada.consentimientos_27(empresa, telefono, alcance, fuente, canal) values ($1, '8095550502', 'general', 'Por teléfono (ensayo)', 'llamada')`, [A]);
    await b.q(`insert into luna_privada.consentimientos_27(empresa, telefono, alcance, fuente, proposito) values ($1, '8095550502', 'general', 'Formulario (ensayo)', 'promociones')`, [A]);
    await b.q('update config_empresa set feat_luna_vinculacion_caja = true where tenant_id = $1', [A]);
    const p = (await b.q(`insert into productos(tenant_id, descripcion) values ($1, 'Cadena 428') returning id`, [A])).rows[0].id;
    const cj = await b.caso({ tel: '8095550503', productoId: p });
    const sel = await b.caso({ tel: '8095550504', productoId: p });
    await b.evaluar();
    const o = await b.opp(cj.ficha);
    const s1 = (await b.comoUsuario(ADMIN_A, `select public.luna28_caja_seleccionar($1, 'telefono', 'ensayo') r`, [o.id])).seleccion;
    const f = (await b.q(`insert into facturas(tenant_id, fecha, created_at, numero) values ($1, $2, $2, 'FT-ENSAYO') returning id`, [A, new Date(T + 60000).toISOString()])).rows[0].id;
    const otra = (await b.q(`insert into productos(tenant_id, descripcion) values ($1, 'Cadena equivalente') returning id`, [A])).rows[0].id;
    await b.q('insert into facturas_detalle(factura_id, tenant_id, producto_id) values ($1, $2, $3)', [f, A, otra]);
    await b.comoUsuario(ADMIN_A, 'select public.luna28_caja_vincular($1, $2) r', [s1, f]);
    await b.comoUsuario(ADMIN_A, `select public.luna28_caja_anular($1, 'Es equivalente (ensayo)', 'equivalente_revisada') r`, [s1]);
    await b.comoUsuario(ADMIN_A, `select public.luna28_caja_seleccionar($1, 'telefono', 'ensayo') r`, [(await b.opp(sel.ficha)).id]);
    huellaFacturas = await firmaFacturas();
    return {
      plantillas_empresa: await n(`select count(*)::int n from luna_privada.plantillas_28 where origen = 'empresa'`),
      revocaciones: await n('select count(*)::int n from luna_privada.revocaciones_28'),
      solicitudes_simuladas: await n('select count(*)::int n from luna_privada.solicitudes_consentimiento_28'),
      consentimientos_otro_canal_o_proposito: await n(`select count(*)::int n from luna_privada.consentimientos_27
                                                        where canal <> 'whatsapp' or proposito <> 'seguimiento_cotizacion'`),
      vinculos_caja: (await b.q('select estado, count(*)::int n from luna_privada.vinculos_caja_28 group by 1 order by 1')).rows,
      vinculo_equivalente: await n(`select count(*)::int n from luna_privada.vinculos_venta_27 where clase = 'equivalente'`),
      sin_permiso_chat: !!sinPermiso.chat, negativa_chat: !!neg.chat,
    };
  });

  await paso('Reversión: 2812_revertir + 2.7.7 (procedimiento documentado)', async () => {
    await b.q(readFileSync('sql/luna_seguimiento_2812_revertir.sql', 'utf8'));
    await b.q(readFileSync('sql/luna_seguimiento_277.sql', 'utf8'));
    await reloj();
  });

  await paso('Quedó la 2.7.7: sin funciones 2.8, bandera apagada y sin disparador, panel de 5 argumentos', async () => {
    assert.equal(await funciones28(), 0);
    assert.equal(await n(`select count(*)::int n from config_empresa where feat_luna_vinculacion_caja`), 0);
    assert.equal(await n(`select count(*)::int n from pg_trigger where tgname = 'luna28_bandera_caja'`), 0);
    const args = (await b.q(`select pg_get_function_identity_arguments(p.oid) a from pg_proc p join pg_namespace s on s.oid = p.pronamespace
                             where s.nspname = 'public' and p.proname = 'luna27_panel'`)).rows.map((r) => r.a);
    assert.deepEqual(args, ['p_desde date, p_hasta date, p_vendedor uuid, p_estado text, p_filtros jsonb']);
    const html = (await b.q(`select luna_privada.resumen_27_html('2026-12-16') h`)).rows[0].h;
    assert.ok(!/Luna 2\.8/.test(html), 'el resumen diario sigue siendo el de la 2.8');
    return { funciones_28: 0 };
  });

  await paso('Permisos de otro canal o propósito quedan revocados (no pasan a valer para WhatsApp)', async () => {
    assert.equal(await n(`select count(*)::int n from luna_privada.consentimientos_27
                          where revocado_en is null and (canal <> 'whatsapp' or proposito <> 'seguimiento_cotizacion')`), 0);
  });

  await paso('Las facturas no cambiaron (la reversión no toca nada financiero)', async () => {
    assert.equal(await firmaFacturas(), huellaFacturas);
  });

  await paso('Evidencia conservada (plantillas, revocaciones, vínculos de caja)', async () => {
    assert.ok(await n('select count(*)::int n from luna_privada.revocaciones_28') >= 1);
    assert.ok(await n('select count(*)::int n from luna_privada.vinculos_caja_28') >= 1);
    assert.equal(await n(`select count(*)::int n from luna_privada.vinculos_caja_28 where estado = 'seleccionada'`), 0);
  });

  await paso('La 2.7.7 funciona después de revertir (evalúa y detecta en simulación)', async () => {
    await b.q(`update luna_privada.config_27 set modo = 'simulacion', envio_real_autorizado = false`);
    const c = await b.caso({ tel: '8095550510' });
    await b.evaluar();
    const o = await b.opp(c.ficha);
    assert.equal(o.decision, 'apto'); assert.ok(o.simulado_en);
    await b.q('select luna_privada.detectar_277()');
    return { decision: o.decision };
  });

  await paso('Reinstalar la 2.8.1/2.8.2 encima (dos veces seguidas: idempotente)', async () => {
    const m = readFileSync('sql/luna_seguimiento_2812.sql', 'utf8');
    await b.q(m);
    await b.q(m);
    await reloj();
    assert.ok(await funciones28() >= 15);
    assert.equal(await n(`select count(*)::int n from config_empresa where feat_luna_vinculacion_caja`), 0);
    assert.equal(await n(`select count(*)::int n from luna_privada.plantillas_28 where origen = 'sistema'`), 4);
    await b.evaluar();
    return { funciones_28: await funciones28() };
  });
} finally {
  await b.cerrar();
}

mkdirSync('docs/evidencias/luna2812', { recursive: true });
const ok = pasos.every((p) => p.ok);
writeFileSync('docs/evidencias/luna2812/validacion-reversion.json', JSON.stringify({
  generado: new Date().toISOString(), entorno: 'PostgreSQL 17 aislado y temporal (banco); nunca en producción',
  procedimiento: ['sql/luna_seguimiento_2812_revertir.sql', 'sql/luna_seguimiento_277.sql',
    'volver a publicar la web del commit 3f15fcd77 (la función luna-seguimiento no cambió en esta etapa)'],
  ok, pasos,
}, null, 2) + '\n');
console.log(ok ? '\nReversión validada.' : '\nLa reversión FALLÓ.');
process.exit(ok ? 0 : 1);
