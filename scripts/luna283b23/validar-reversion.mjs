// Ensayo de instalación y reversión de la 2.8.3-B.2/B.3 en el banco aislado
// (nunca en producción).
//   node scripts/luna283b23/validar-reversion.mjs
// Resultado: docs/evidencias/luna283b23/validacion-reversion.json
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { iniciarBanco, A, ADMIN_A, T, H, iso } from '../luna27/banco.mjs';

process.env.LUNA283_COMPAT = '0';
// Valida la reversión de la B.2/B.3 sobre la B.2/B.3 sola (la B.3.1 tiene su propia reversión,
// que se aplica ANTES: scripts/luna283b31/validar-reversion.mjs).
const b = await iniciarBanco({ sin283b31: true });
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
const objetos = async () => ({
  funciones: await n(`select count(*)::int n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname in ('public', 'luna_privada')
    and (p.proname like '%\\_b2' or p.proname like '%\\_b2\\_real' or p.proname like 'b3\\_%' or p.proname like 'b2\\_%' or p.proname like 'luna283b2%' or p.proname like 'luna283b3%' or p.proname = 'intentos_permiso_b2')
    and p.proname not like '%\\_real' and p.proname <> 't_compat_b2'`), // andamiaje SOLO del banco (modo compatible)
  disparadores: await n(`select count(*)::int n from pg_trigger where tgname like 'luna283b2%'`),
  tablas: await n(`select count(*)::int n from pg_tables where schemaname = 'luna_privada' and tablename like 'b3\\_%'`),
});
const firmaPiloto = async () => (await r1(`select md5(coalesce((select string_agg(p::text, '|') from luna_privada.piloto_caja_283 p), '') ||
  coalesce((select string_agg(x::text, '|' order by x.id) from luna_privada.piloto_participantes_283 x), '') ||
  coalesce((select string_agg(v::text, '|' order by v.id) from luna_privada.vinculos_caja_28 v), '')) h`)).h;
const firmaFacturas = async () => (await r1(`select md5(coalesce((select string_agg(f::text, '|' order by f.id) from facturas f), '') || coalesce((select string_agg(d::text, '|' order by d.id) from facturas_detalle d), '')) h`)).h;
let hp; let hf;
try {
  await b.modoCompat283(false); await b.reset(); await b.usarPrecioDeProduccion(); await b.modoCompat283b2(false);
  await paso('Instalación completa 2.7 → … → B.1 → B.2/B.3', async () => { exigir(b.con283b23, 'no instaló'); return await objetos(); });
  await paso('Datos de todas las formas nuevas (permiso real reservado, sesión interna con mensaje)', async () => {
    await b.q('alter table luna_privada.consentimiento_b1 drop constraint if exists consentimiento_b1_sin_real');
    await b.q('update luna_privada.consentimiento_b1 set captura_real = true, envio_real_solicitudes = true');
    await b.reloj(T - H); const c = await b.caso({ consentimiento: false }); await b.evaluar(); const o = await b.opp(c.ficha);
    const s = (await r1('select luna_privada.b1_crear_solicitud($1::jsonb) r', [JSON.stringify({ empresa: A, oportunidad: o.id, modo: 'real' })])).r;
    await r1('select luna_privada.b2_registrar_envio($1, $2::jsonb) r', [s.solicitud, JSON.stringify({ status: 200, body: { success: true, data: { messageId: 'wamid.v' } } })]);
    await b.reloj(T); const msg = await b.mensaje(A, c.chat, 'user', 'Sí, escríbanme', T - 30 * 60000);
    await r1('select public.luna283b2_boton_webhook($1::jsonb) r', [JSON.stringify({ evento_id: 'v1', cuenta: 'cuenta-a', zernio_conversacion: 'zc-' + c.n, chat: c.chat, mensaje_id: msg,
      telefono: c.tel, interactive_type: 'button_reply', interactive_id: s.botones[0].ref, quoted_message_id: 'wamid.v', recibido: iso(T - 30 * 60000) })]);
    await b.q(`insert into luna_privada.intentos_27(empresa, oportunidad, precio_msg, chat, telefono, texto) values ($1, $2, $3, $4, $5, 'x')`, [A, o.id, c.precioMsg, c.chat, c.tel]);
    await b.q('insert into auth.users(id) values ($1) on conflict do nothing', [OWNER]);
    await b.q(`insert into profiles(id, tenant_id, role, full_name) values ($1, $2, 'admin', 'Dueño') on conflict (id) do nothing`, [OWNER, A]);
    const chat = (await r1(`insert into sales_conversations(tenant_id, platform, customer_phone, metadata) values ($1, 'whatsapp', '8095550123', jsonb_build_object('zernio_conversation_id', 'zc-d', 'zernio_account_id', 'cuenta-a')) returning id`, [A])).id;
    await b.mensaje(A, chat, 'user', 'hola', T - 60000);
    await b.q('select luna_privada.b3_registrar_destinatario($1, $2, $3)', [A, '8095550123', OWNER]); await b.q('select luna_privada.b3_autorizar($1, 30)', [A]);
    await b.comoUsuario(OWNER, `select public.luna283b3_laboratorio('iniciar', '{}'::jsonb) r`);
    await r1(`select public.luna283b3_servicio('solicitud', $1, '{}'::jsonb) r`, [OWNER]);
    hp = await firmaPiloto(); hf = await firmaFacturas();
    return { reservado: (await r1(`select estado from luna_privada.b1_consentimientos where modo = 'real'`)).estado };
  });
  await paso('Reversión A: desactivar solo la prueba interna (no toca nada más)', async () => {
    await b.q(`select luna_privada.b3_desactivar($1, 'ensayo')`, [A]);
    exigir((await n(`select count(*)::int n from luna_privada.b3_sesiones where estado = 'abierta'`)) === 0, 'sesión abierta');
    exigir((await r1(`select estado from luna_privada.b1_consentimientos where modo = 'real'`)).estado === 'reservado', 'tocó el permiso comercial');
  });
  await paso('Reversión D: luna_seguimiento_283b23_revertir.sql', async () => { await b.q(sql('sql/luna_seguimiento_283b23_revertir.sql')); await reloj(); });
  await paso('Sin funciones, disparadores ni tablas de la B.2/B.3', async () => {
    const o = await objetos(); exigir(o.funciones === 0 && o.disparadores === 0 && o.tablas === 0, JSON.stringify(o)); return o;
  });
  await paso('Evidencia respaldada (no se borró)', async () => {
    const r = { consentimientos: await n('select count(*)::int n from luna_privada.b23_respaldo_consentimientos'),
      sesiones: await n('select count(*)::int n from luna_privada.b23_respaldo_sesiones'), mensajes: await n('select count(*)::int n from luna_privada.b23_respaldo_mensajes') };
    exigir(r.consentimientos >= 1 && r.sesiones === 1 && r.mensajes === 1, JSON.stringify(r)); return r;
  });
  await paso('El permiso reservado NO vuelve a quedar disponible (revocado)', async () => {
    exigir((await r1(`select estado from luna_privada.b1_consentimientos where modo = 'real'`)).estado === 'revocado', 'quedó usable');
  });
  await paso('Piloto de caja y facturas intactos', async () => { exigir((await firmaPiloto()) === hp, 'piloto'); exigir((await firmaFacturas()) === hf, 'facturas'); });
  await paso('Vuelve la versión anterior (luna27_accion con «consentimiento»)', async () => {
    const d = (await r1(`select pg_get_functiondef('public.luna27_accion(uuid,text,jsonb)'::regprocedure) d`)).d;
    exigir(!/Retirado en la 2\.8\.3-B\.2/.test(d), 'sigue la B.2');
  });
  await paso('Reinstalar la B.2/B.3 dos veces (idempotente) y el bloqueo de la nota manual vuelve', async () => {
    await b.q('update luna_privada.consentimiento_b1 set captura_real = false, envio_real_solicitudes = false');
    await b.q(sql('sql/luna_seguimiento_283b23.sql')); await b.q(sql('sql/luna_seguimiento_283b23.sql')); await reloj();
    const d = (await r1(`select pg_get_functiondef('public.luna27_accion(uuid,text,jsonb)'::regprocedure) d`)).d;
    exigir(/Retirado en la 2\.8\.3-B\.2/.test(d), 'no volvió');
    exigir((await r1('select habilitada from luna_privada.b3_config')).habilitada === false, 'prueba interna encendida');
    exigir((await firmaPiloto()) === hp, 'reinstalar tocó el piloto');
    return await objetos();
  });
} finally { await b.cerrar(); }
const ok = pasos.filter((p) => p.ok).length;
mkdirSync('docs/evidencias/luna283b23', { recursive: true });
writeFileSync('docs/evidencias/luna283b23/validacion-reversion.json', JSON.stringify({ etapa: '2.8.3-B.2/B.3', generado: new Date().toISOString(),
  motor: 'PostgreSQL 17 embebido (aislado)', total: pasos.length, aprobadas: ok, pasos }, null, 1) + '\n');
console.log(`\n${ok}/${pasos.length} pasos`);
process.exit(ok === pasos.length ? 0 : 1);
