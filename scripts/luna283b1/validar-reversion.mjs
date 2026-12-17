// Ensayo de instalación y reversión de la 2.8.3-B.1 en el banco aislado
// (nunca en producción).
//   1. Instala 2.7 → … → 2.8.3 → 2.8.3-B.1, activa el piloto con un cajero y
//      crea datos de todas las formas nuevas (solicitud, permiso, negativa,
//      revocación, evento duplicado, vínculo de caja).
//   2. Reversión B (solo apagar la simulación) no borra nada.
//   3. Candado: la reversión D sin el paso 1 se frena.
//   4. Procedimiento D: sql/luna_seguimiento_283.sql y luego
//      sql/luna_consentimiento_283b1_revertir.sql.
//   5. Verifica: sin objetos B.1, respaldo de la evidencia, piloto intacto
//      (fechas, participante, historial), programador quitado, facturas iguales.
//   6. Reinstala la B.1 dos veces (idempotente) y la corrección vuelve.
//   node scripts/luna283b1/validar-reversion.mjs
// Resultado: docs/evidencias/luna283b1/validacion-reversion.json
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { iniciarBanco, A, ADMIN_A, T, iso } from '../luna27/banco.mjs';

process.env.LUNA283_COMPAT = '0';
const b = await iniciarBanco();
const pasos = [];
const paso = async (nombre, fn) => {
  const t0 = Date.now();
  try { const detalle = await fn(); pasos.push({ nombre, ok: true, ms: Date.now() - t0, detalle: detalle ?? null }); console.log('✔', nombre); }
  catch (e) { pasos.push({ nombre, ok: false, ms: Date.now() - t0, error: String(e.message).slice(0, 400) }); console.log('✘', nombre, e.message); }
};
const exigir = (c, m) => { if (!c) throw new Error(m); };
const n = async (sql, args) => (await b.q(sql, args)).rows[0].n;
const r1 = async (sql, args) => (await b.q(sql, args)).rows[0];
const CAJERO = '1e000000-0000-0000-0000-0000000000c1';
const objetosB1 = async () => ({
  funciones: await n(`select count(*)::int n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname in ('luna_privada', 'public') and (p.proname like 'b1\\_%' or p.proname like 'luna283b1%' or p.proname = 'cierre_piloto_283')`),
  tablas: await n(`select count(*)::int n from pg_tables where schemaname = 'luna_privada' and (tablename like 'b1\\_%' and tablename not like 'b1\\_respaldo%' or tablename = 'consentimiento_b1')`),
  programador: await n(`select count(*)::int n from cron.job where jobname = 'luna-283-cierre-piloto'`),
});
const reloj = () => b.q(`create or replace function luna_privada.ahora() returns timestamptz language sql volatile set search_path = '' as $$ select ahora from public.t_reloj $$`);
const firma = async () => (await r1(`select md5(coalesce((select string_agg(f::text, '|' order by f.id) from facturas f), '') ||
  coalesce((select string_agg(d::text, '|' order by d.id) from facturas_detalle d), '')) h`)).h;
const pilotoFirma = async () => (await r1(`select md5(coalesce((select string_agg(p::text, '|') from luna_privada.piloto_caja_283 p), '') ||
  coalesce((select string_agg(x::text, '|' order by x.id) from luna_privada.piloto_participantes_283 x), '') ||
  coalesce((select string_agg(h::text, '|' order by h.id) from luna_privada.piloto_historial_283 h), '') ||
  coalesce((select string_agg(v::text, '|' order by v.id) from luna_privada.vinculos_caja_28 v), '')) h`)).h;
const sql = (f) => readFileSync(f, 'utf8');
let huellaF = null; let huellaP = null;

try {
  await b.modoCompat283(false); await b.reset(); await b.usarPrecioDeProduccion();
  await paso('Instalación completa 2.7 → 2.8.3 → 2.8.3-B.1', async () => { exigir(b.con283b1, 'la B.1 no se instaló'); return await objetosB1(); });
  await paso('Datos de todas las formas nuevas (piloto con cajero, solicitud, Sí, No, revocación, duplicado)', async () => {
    await b.q(`insert into profiles(id, tenant_id, role, full_name) values ($1, $2, 'seller', 'Cajero de prueba') on conflict (id) do nothing`, [CAJERO, A]);
    await b.q('insert into auth.users(id) values ($1) on conflict do nothing', [CAJERO]);
    await b.q(`insert into user_module_permissions(user_id, module_key, can_view, can_edit) values ($1, 'ventas', true, true)`, [CAJERO]);
    await b.q('update config_empresa set feat_luna_vinculacion_caja = true where tenant_id = $1', [A]);
    for (const [acc, p] of [['configurar', {}], ['agregar', { usuario: CAJERO }], ['activar', {}]])
      await b.comoUsuario(ADMIN_A, 'select public.luna283_piloto($1, $2::jsonb) r', [acc, JSON.stringify(p)]);
    for (const [tel, op] of [['8095550100', 'si'], ['8095550101', 'no']]) {
      const c = await b.caso({ tel }); await b.evaluar(); const o = await b.opp(c.ficha);
      const s = (await r1('select luna_privada.b1_crear_solicitud($1::jsonb) r', [JSON.stringify({ empresa: A, oportunidad: o.id })])).r;
      const ev = { evento_id: 'v-' + randomUUID(), modo: 'simulacion', empresa: A, cuenta: 'cuenta-a', canal: 'whatsapp', telefono: c.tel, chat: c.chat,
        interactive_type: 'button_reply', interactive_id: s.botones.find((x) => x.opcion === op).ref, quoted_message_id: s.mensaje_proveedor_id, recibido: iso(T + 60000) };
      await b.q('select luna_privada.b1_procesar_evento($1::jsonb)', [JSON.stringify(ev)]);
      await b.q('select luna_privada.b1_procesar_evento($1::jsonb)', [JSON.stringify(ev)]);
    }
    huellaF = await firma(); huellaP = await pilotoFirma();
    return { solicitudes: await n('select count(*)::int n from luna_privada.b1_solicitudes'), consentimientos: await n('select count(*)::int n from luna_privada.b1_consentimientos') };
  });
  await paso('Reversión B: apagar SOLO la simulación no borra nada ni toca el piloto', async () => {
    await b.q('update luna_privada.consentimiento_b1 set simulacion = false');
    exigir((await n('select count(*)::int n from luna_privada.b1_consentimientos')) === 2, 'se borró algo');
    exigir((await pilotoFirma()) === huellaP, 'cambió el piloto');
    await b.q(`update luna_privada.consentimiento_b1 set simulacion = true where empresa = $1`, [A]);
  });
  await paso('Candado: la reversión D sin volver a la 2.8.3 se frena', async () => {
    let msg = null;
    try { await b.q(sql('sql/luna_consentimiento_283b1_revertir.sql')); } catch (e) { msg = e.message; await b.q('rollback').catch(() => {}); }
    exigir(/Primero vuelva a correr sql\/luna_seguimiento_283\.sql/.test(msg || ''), 'no frenó: ' + msg);
    exigir((await objetosB1()).tablas >= 5, 'borró algo');
  });
  await paso('Procedimiento D: 2.8.3 y luego la reversión B.1', async () => {
    await b.q(sql('sql/luna_seguimiento_283.sql')); await reloj();
    await b.q(sql('sql/luna_consentimiento_283b1_revertir.sql'));
  });
  await paso('Sin objetos de la B.1 (funciones, tablas, programador)', async () => {
    const o = await objetosB1(); exigir(o.funciones === 0 && o.tablas === 0 && o.programador === 0, JSON.stringify(o)); return o;
  });
  await paso('La evidencia quedó respaldada (no se borró)', async () => {
    const r = { solicitudes: await n('select count(*)::int n from luna_privada.b1_respaldo_b1_solicitudes'),
      consentimientos: await n('select count(*)::int n from luna_privada.b1_respaldo_b1_consentimientos'),
      eventos: await n('select count(*)::int n from luna_privada.b1_respaldo_b1_eventos') };
    exigir(r.solicitudes === 2 && r.consentimientos === 2 && r.eventos >= 2, JSON.stringify(r)); return r;
  });
  await paso('El piloto de caja quedó intacto (fechas, participante, historial, vínculos)', async () => {
    exigir((await pilotoFirma()) === huellaP, 'cambió'); exigir((await r1(`select estado from luna_privada.piloto_caja_283 where empresa = $1`, [A])).estado === 'activo', 'estado');
  });
  await paso('Facturas y líneas iguales', async () => { exigir((await firma()) === huellaF, 'cambiaron'); });
  await paso('Queda la 2.8.3: el registro manual de la 2.8.3 vuelve a existir y el seguimiento sigue en simulación', async () => {
    const d = (await r1(`select pg_get_functiondef('public.luna283_respuesta(uuid,text,jsonb)'::regprocedure) d`)).d;
    exigir(!/Retirado en la 2\.8\.3-B\.1/.test(d), 'sigue la B.1');
    exigir((await r1(`select modo from luna_privada.config_27 where empresa = $1`, [A])).modo === 'simulacion', 'modo');
  });
  await paso('Reinstalar la B.1 dos veces (idempotente) y la corrección vuelve', async () => {
    await b.q(sql('sql/luna_consentimiento_283b1.sql')); await b.q(sql('sql/luna_consentimiento_283b1.sql')); await reloj();
    const c = (await r1(`select luna_privada.clasificar_consentimiento_277('Descarta la idea de escribirme.') c`)).c;
    exigir(c === 'no_contacto', c);
    exigir((await r1(`select luna_privada.base_valida_283(gen_random_uuid()) r`)).r === null, 'base');
    exigir((await pilotoFirma()) === huellaP, 'reinstalar tocó el piloto');
    return { clase: c, ...(await objetosB1()) };
  });
} finally {
  await b.cerrar();
}
const ok = pasos.filter((p) => p.ok).length;
mkdirSync('docs/evidencias/luna283b1', { recursive: true });
writeFileSync('docs/evidencias/luna283b1/validacion-reversion.json', JSON.stringify({ etapa: '2.8.3-B.1', generado: new Date().toISOString(),
  motor: 'PostgreSQL 17 embebido (aislado)', total: pasos.length, aprobadas: ok, pasos }, null, 1) + '\n');
console.log(`\n${ok}/${pasos.length} pasos`);
process.exit(ok === pasos.length ? 0 : 1);
