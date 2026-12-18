// Ensayo de MIGRACIÓN y REVERSIÓN de la 2.8.3-B.3.1 en el banco aislado (nunca en producción).
//   node scripts/luna283b31/validar-reversion.mjs
// Resultado: docs/evidencias/luna283b31/validacion-reversion.json
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { iniciarBanco, A, T } from '../luna27/banco.mjs';

process.env.LUNA283_COMPAT = '0';
process.env.LUNA283B2_COMPAT = '0';
const b = await iniciarBanco({ sin283b31: true });     // se parte de la B.2/B.3 (como producción hoy)
await b.modoCompat283b2(false);
const pasos = [];
const paso = async (nombre, fn) => {
  const t0 = Date.now();
  try { const detalle = await fn(); pasos.push({ nombre, ok: true, ms: Date.now() - t0, detalle: detalle ?? null }); console.log('✔', nombre); }
  catch (e) { pasos.push({ nombre, ok: false, ms: Date.now() - t0, error: String(e.message).slice(0, 400) }); console.log('✘', nombre, e.message); }
};
const exigir = (c, m) => { if (!c) throw new Error(m); };
const r1 = async (s, a) => (await b.q(s, a)).rows[0];
const n = async (s, a) => (await r1(s, a)).n;
const sql = (f) => readFileSync(f, 'utf8');
const reloj = () => b.q(`create or replace function luna_privada.ahora() returns timestamptz language sql volatile set search_path = '' as $$ select ahora from public.t_reloj $$`);
const OWNER = '1e300000-0000-0000-0000-0000000000a1';
const srv = (acc, p = {}) => r1('select public.luna283b3_servicio($1, $2, $3::jsonb) r', [acc, OWNER, JSON.stringify(p)]).then((x) => x.r);
const lab = (acc) => b.comoUsuario(OWNER, 'select public.luna283b3_laboratorio($1, $2::jsonb) r', [acc, '{}']);
const def = async (f) => (await r1(`select pg_get_functiondef($1::regprocedure) d`, [f])).d;
const nuevas = () => n(`select count(*)::int n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'luna_privada'
  and p.proname in ('b3_mensajes_transicion', 'b3_uuid', 'b3_identidad_motivo', 'b3_invalidar_reserva', 'b3_escalar', 'b3_barrer')`);
const firma = async () => (await r1(`select md5(coalesce((select string_agg(p::text, '|') from luna_privada.piloto_caja_283 p), '') ||
  coalesce((select string_agg(f::text, '|' order by f.id) from facturas f), '') || coalesce((select string_agg(j::text, '|' order by j.jobname) from cron.job j), '')) h`)).h;
async function dueno() {
  await b.q('insert into auth.users(id) values ($1) on conflict do nothing', [OWNER]);
  await b.q(`insert into profiles(id, tenant_id, role, full_name) values ($1, $2, 'admin', 'Dueño (ficticio)') on conflict (id) do nothing`, [OWNER, A]);
  const chat = (await r1(`insert into sales_conversations(tenant_id, platform, customer_phone, metadata) values ($1, 'whatsapp', '8095550123',
     jsonb_build_object('zernio_conversation_id', 'zc-d', 'zernio_account_id', 'cuenta-a')) returning id`, [A])).id;
  await b.mensaje(A, chat, 'user', 'hola', T - 60000);
  await b.q('select luna_privada.b3_registrar_destinatario($1, $2, $3)', [A, '8095550123', OWNER]);
  await b.q('select luna_privada.b3_autorizar($1, 60)', [A]); await lab('iniciar');
}
let h0; let filasAntes;
try {
  await b.modoCompat283(false); await b.reset(); await b.reloj(T);
  await paso('Base de partida: B.2/B.3 con una reserva VIEJA pendiente (contrato B.3)', async () => {
    exigir(b.con283b23 && !b.con283b31, 'banco');
    await dueno(); const r = await srv('solicitud'); exigir(r.ok, 'reserva vieja');
    h0 = await firma(); return { reserva_vieja: 'reservado' };
  });
  await paso('Migración: luna_seguimiento_283b31.sql (laboratorio sigue apagado al terminar)', async () => {
    // Solo se apaga la bandera (como producción): la reserva vieja sigue «reservado» para probar el relleno.
    await b.q('update luna_privada.b3_config set habilitada = false, autorizacion_vence = null');
    exigir((await n(`select count(*)::int n from luna_privada.b3_mensajes where estado = 'reservado'`)) === 1, 'no hay reserva vieja');
    await b.q(sql('sql/luna_seguimiento_283b31.sql')); await reloj();
    exigir((await nuevas()) === 6, 'faltan funciones nuevas');
    exigir((await r1('select habilitada from luna_privada.b3_config')).habilitada === false, 'habilitada');
    return { funciones_nuevas: await nuevas() };
  });
  await paso('La reserva vieja quedó invalidada (no utilizable)', async () => {
    exigir((await n(`select count(*)::int n from luna_privada.b3_mensajes where estado in ('reservado', 'transmitiendo')`)) === 0, 'utilizable');
    exigir((await n(`select count(*)::int n from luna_privada.b3_mensajes where estado = 'invalidado' and resultado->>'motivo' = 'migracion_b31_reserva_anterior'`)) === 1, 'relleno');
    exigir((await srv('control', {})).ok === false, 'control');
    filasAntes = await n('select count(*)::int n from luna_privada.b3_mensajes');
    return { estados: (await b.q('select estado, count(*)::int n from luna_privada.b3_mensajes group by 1')).rows };
  });
  await paso('Migración idempotente (aplicar dos veces)', async () => { await b.q(sql('sql/luna_seguimiento_283b31.sql')); await reloj(); exigir((await nuevas()) === 6, 'nuevas'); });
  await paso('Contrato nuevo activo: el control sin identidad falla; la Edge vieja no reserva', async () => {
    exigir((await srv('control')).motivo === 'faltan_identificadores', 'control genérico');
    exigir((await srv('solicitud')).motivo === 'contrato_obsoleto', 'contrato viejo');
  });
  await paso('Datos con los estados nuevos (transmitiendo, invalidado, enviado)', async () => {
    await lab('cerrar'); await b.q('select luna_privada.b3_autorizar($1, 60)', [A]); await b.reloj(T + 60000);
    await b.mensaje(A, (await r1('select id from sales_conversations limit 1')).id, 'user', 'otra', T + 30000); await lab('iniciar');
    const r = await srv('reservar', { tipo: 'solicitud' }); const c = await srv('control', { mensaje: r.mensaje, sesion: r.sesion, clave: r.clave });
    exigir(c.ok, 'control'); filasAntes = await n('select count(*)::int n from luna_privada.b3_mensajes');
    return { estados: (await b.q('select estado, count(*)::int n from luna_privada.b3_mensajes group by 1')).rows };
  });
  await paso('Reversión: luna_seguimiento_283b31_revertir.sql', async () => { await b.q(sql('sql/luna_seguimiento_283b31_revertir.sql')); await reloj(); });
  await paso('Sin funciones ni disparador de la B.3.1; vuelven las de la B.3 (literal)', async () => {
    exigir((await nuevas()) === 0, 'quedaron funciones');
    exigir((await n(`select count(*)::int n from pg_trigger where tgname = 'b3_mensajes_transicion'`)) === 0, 'disparador');
    exigir(!/faltan_identificadores/.test(await def('public.luna283b3_servicio(text,uuid,jsonb)')), 'sigue la B.3.1');
  });
  await paso('Laboratorio BLOQUEADO tras revertir (la B.3 sola es vulnerable)', async () => {
    exigir((await r1('select habilitada from luna_privada.b3_config')).habilitada === false, 'habilitada');
    let bloqueo = null; try { await b.q('select luna_privada.b3_autorizar($1, 60)', [A]); } catch (e) { bloqueo = e.message; }
    exigir(bloqueo && /b3_config_bloqueo_b31_revertido/.test(bloqueo), 'se pudo autorizar: ' + bloqueo);
    exigir((await n(`select count(*)::int n from luna_privada.b3_sesiones where estado = 'abierta'`)) === 0, 'sesión abierta');
    return { autorizar: 'rechazado por el candado' };
  });
  await paso('Historial conservado; nada utilizable (transmitiendo → incierto, invalidado → cancelado)', async () => {
    exigir((await n('select count(*)::int n from luna_privada.b3_mensajes')) === filasAntes, 'se perdieron filas');
    exigir((await n(`select count(*)::int n from luna_privada.b3_mensajes where estado = 'reservado'`)) === 0, 'reservado');
    return { estados: (await b.q('select estado, count(*)::int n from luna_privada.b3_mensajes group by 1')).rows };
  });
  await paso('Piloto de caja, facturas y cron intactos', async () => { exigir((await firma()) === h0, 'cambió'); });
  await paso('Volver a aplicar la B.3.1 tras revertir: funciona y el candado sigue (lo quita solo el propietario)', async () => {
    await b.q(sql('sql/luna_seguimiento_283b31.sql')); await reloj();
    exigir((await nuevas()) === 6, 'nuevas');
    let bloqueo = null; try { await b.q('select luna_privada.b3_autorizar($1, 60)', [A]); } catch (e) { bloqueo = e.message; }
    exigir(bloqueo, 'el candado desapareció solo');
  });
} finally { await b.cerrar(); }
const ok = pasos.filter((p) => p.ok).length;
mkdirSync('docs/evidencias/luna283b31', { recursive: true });
writeFileSync('docs/evidencias/luna283b31/validacion-reversion.json', JSON.stringify({ etapa: '2.8.3-B.3.1', generado: new Date().toISOString(),
  motor: 'PostgreSQL 17 embebido (aislado)', total: pasos.length, aprobadas: ok, pasos }, null, 1) + '\n');
console.log(`\n${ok}/${pasos.length} pasos`);
process.exit(ok === pasos.length ? 0 : 1);
