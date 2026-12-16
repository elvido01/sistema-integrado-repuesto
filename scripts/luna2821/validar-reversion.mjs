// Ensayo de la reversión 2.8.2.1 en el banco aislado (nunca en producción).
//   1. Instala 2.7 + 2.7.7 + 2.8.1/2.8.2 + 2.8.2.1 y crea datos de todas las
//      formas nuevas (aprobación con evidencia, suspensión, preferencia por
//      canal, consentimiento por correo, vínculo de caja por cantidad).
//   2. Corre sql/luna_seguimiento_2821_revertir.sql y vuelve a correr
//      sql/luna_seguimiento_2812.sql, como dice el procedimiento.
//   3. Verifica que quedó la 2.8.1/2.8.2 (funciones, disparadores, bandera
//      apagada, consentimiento por correo respaldado, facturas intactas) y que
//      la reserva y la preparación funcionan.
//   4. Vuelve a instalar la 2.8.2.1 encima dos veces (idempotente) y comprueba
//      que la suspensión funciona otra vez.
//   node scripts/luna2821/validar-reversion.mjs
// Resultado: docs/evidencias/luna2821/validacion-reversion.json
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { iniciarBanco, A, ADMIN_A, T } from '../luna27/banco.mjs';

const b = await iniciarBanco();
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
const exigir = (c, m) => { if (!c) throw new Error(m); };
const n = async (sql, args) => (await b.q(sql, args)).rows[0].n;
const funciones2821 = () => n(`select count(*)::int n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
  where s.nspname in ('luna_privada', 'public') and p.proname like '%2821%'`);
const disparadores2821 = () => n(`select count(*)::int n from pg_trigger where tgname like 'luna2821%'`);
const reloj = () => b.q(`create or replace function luna_privada.ahora() returns timestamptz language sql volatile
                         set search_path = '' as $$ select ahora from public.t_reloj $$`);
const firmaFacturas = async () => (await b.q(`select md5(coalesce((select string_agg(f::text, '|' order by f.id) from facturas f), '') ||
  coalesce((select string_agg(d::text, '|' order by d.id) from facturas_detalle d), '')) h`)).rows[0].h;
let huella = null;

try {
  await paso('Datos de 2.8.2.1 en uso (todas las formas nuevas)', async () => {
    await b.reset();
    await b.usarPrecioDeProduccion();
    await b.permitirEnvio('aprobacion');
    const c = await b.caso({ tel: '8095550601' });
    await b.evaluar();
    const o = await b.opp(c.ficha);
    await b.comoUsuario(ADMIN_A, 'select public.luna27_accion($1, $2, $3::jsonb) r', [o.id, 'aprobar', JSON.stringify({ entrada: o.entrada.huella })]);
    await b.mensaje(A, c.chat, 'user', 'Escríbeme por correo, no por aquí', T - 60000);
    await b.evaluar();
    const c2 = await b.caso({ tel: '8095550602', consentimiento: false });
    await b.evaluar();
    const o2 = await b.opp(c2.ficha);
    await b.comoUsuario(ADMIN_A, 'select public.luna27_accion($1, $2, $3::jsonb) r', [o2.id, 'consentimiento', JSON.stringify({ fuente: 'Pidió correo (ensayo)', canal: 'correo' })]);
    await b.q('update config_empresa set feat_luna_vinculacion_caja = true where tenant_id = $1', [A]);
    const p = (await b.q(`insert into productos(tenant_id, descripcion) values ($1, 'Cadena 428') returning id`, [A])).rows[0].id;
    const c3 = await b.caso({ tel: '8095550603', productoId: p });
    await b.evaluar();
    const o3 = await b.opp(c3.ficha);
    const s = (await b.comoUsuario(ADMIN_A, `select public.luna28_caja_seleccionar($1, 'telefono', 'ensayo') r`, [o3.id])).seleccion;
    const f = (await b.q(`insert into facturas(tenant_id, fecha, created_at, numero) values ($1, $2, $2, 'FT-ENSAYO') returning id`, [A, new Date(T + 60000).toISOString()])).rows[0].id;
    await b.q('insert into facturas_detalle(factura_id, tenant_id, producto_id, cantidad) values ($1, $2, $3, 1)', [f, A, p]);
    const v = await b.comoUsuario(ADMIN_A, 'select public.luna28_caja_vincular($1, $2) r', [s, f]);
    huella = await firmaFacturas();
    return { suspensiones: await n('select count(*)::int n from luna_privada.suspensiones_2821'),
      preferencias: await n('select count(*)::int n from luna_privada.preferencias_canal_2821'),
      consentimiento_correo: await n(`select count(*)::int n from luna_privada.consentimientos_27 where canal = 'correo'`),
      clase_caja: v.clase, funciones_2821: await funciones2821(), disparadores_2821: await disparadores2821() };
  });

  await paso('Reversión: 2821_revertir + volver a correr 2812', async () => {
    await b.q(readFileSync('sql/luna_seguimiento_2821_revertir.sql', 'utf8'));
    await b.q(readFileSync('sql/luna_seguimiento_2812.sql', 'utf8'));
    await reloj();
  });

  await paso('Quedó la 2.8.1/2.8.2: sin funciones ni disparadores 2.8.2.1; bandera apagada', async () => {
    const f = await funciones2821(); const d = await disparadores2821();
    exigir(f === 0, `quedan ${f} funciones 2821`); exigir(d === 0, `quedan ${d} disparadores 2821`);
    exigir(await n(`select count(*)::int n from config_empresa where feat_luna_vinculacion_caja`) === 0, 'bandera encendida');
    exigir(await n(`select count(*)::int n from pg_proc where proname = 'clasificar_consentimiento_277'`) === 1, 'sin clasificador');
    const clase = (await b.q(`select luna_privada.clasificar_consentimiento_277('No quiero que me escriban más') r`)).rows[0].r;
    exigir(clase === 'no_contacto', 'clasificador 2.8.1 no responde');
    return { funciones_2821: f, disparadores_2821: d };
  });

  await paso('Evidencia conservada (suspensiones, preferencias) y consentimiento por correo RESPALDADO', async () => {
    const s = await n('select count(*)::int n from luna_privada.suspensiones_2821');
    const p = await n('select count(*)::int n from luna_privada.preferencias_canal_2821');
    const resp = await n(`select count(*)::int n from luna_privada.consentimientos_otros_canales_2821 where canal = 'correo'`);
    const vivo = await n(`select count(*)::int n from luna_privada.consentimientos_27 where canal = 'correo'`);
    exigir(s > 0 && p > 0, 'se perdió evidencia'); exigir(resp === 1 && vivo === 0, `correo: respaldo ${resp}, vivo ${vivo}`);
    return { suspensiones: s, preferencias: p, respaldo_correo: resp };
  });

  await paso('Facturas intactas', async () => {
    exigir((await firmaFacturas()) === huella, 'cambiaron las facturas');
  });

  await paso('La 2.8.1/2.8.2 funciona: evaluación, reserva y preparación', async () => {
    await b.q(`update luna_privada.config_27 set modo = 'automatico', envio_real_autorizado = true where empresa = $1`, [A]);
    const c = await b.caso({ tel: '8095550699' });
    await b.evaluar();
    const o = await b.opp(c.ficha);
    exigir(o.estado === 'aprobado', 'no quedó aprobada: ' + o.estado + '/' + o.motivo);
    const r = await b.rpcServicio('luna27_reservar', { p_oportunidad: o.id });
    exigir(r?.intento, 'no reservó');
    const p = await b.rpcServicio('luna27_preparar', { p_intento: r.intento });
    exigir(p.ok, 'no preparó: ' + p.motivo);
    return { reserva: !!r.intento, preparar: p.ok };
  });

  await paso('Reinstalar la 2.8.2.1 encima dos veces (idempotente) y la suspensión vuelve a funcionar', async () => {
    const m = readFileSync('sql/luna_seguimiento_2821.sql', 'utf8');
    await b.q(m); await b.q(m); await reloj();
    exigir((await disparadores2821()) === 3, 'faltan disparadores');
    await b.reset(); await b.usarPrecioDeProduccion();
    await b.permitirEnvio('aprobacion');
    const c = await b.caso();
    await b.evaluar();
    const o = await b.opp(c.ficha);
    await b.comoUsuario(ADMIN_A, 'select public.luna27_accion($1, $2, $3::jsonb) r', [o.id, 'aprobar', JSON.stringify({ entrada: o.entrada.huella })]);
    await b.mensaje(A, c.chat, 'user', 'gracias', T - 60000);
    const a = (await b.q('select revocada_motivo from luna_privada.aprobaciones_27 where oportunidad = $1', [o.id])).rows[0];
    exigir(a.revocada_motivo === 'mensaje_nuevo_cliente', 'no suspendió: ' + a.revocada_motivo);
    return { funciones_2821: await funciones2821() };
  });
} finally {
  await b.cerrar();
}
const ok = pasos.filter((p) => p.ok).length;
mkdirSync('docs/evidencias/luna2821', { recursive: true });
writeFileSync('docs/evidencias/luna2821/validacion-reversion.json', JSON.stringify({
  etapa: '2.8.2.1', generado: new Date().toISOString(), entorno: 'PostgreSQL 17 aislado (banco de pruebas)',
  procedimiento: ['sql/luna_seguimiento_2821_revertir.sql', 'sql/luna_seguimiento_2812.sql',
    'publicar la Edge Function luna-seguimiento del commit 82c8c0cf8 (sin ella la función nueva no transmite: seguro)'],
  total: pasos.length, aprobados: ok, pasos,
}, null, 1) + '\n');
console.log(`\n${ok}/${pasos.length} pasos de la reversión`);
process.exitCode = ok === pasos.length ? 0 : 1;
