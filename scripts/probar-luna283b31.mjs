// Etapa 2.8.3-B.3.1 — suite del control final con IDENTIDAD DE LA OPERACIÓN.
// PostgreSQL 17 real (aislado, temporal), datos ficticios, proveedor Zernio FALSO
// y el MISMO protocolo de la Edge Function (supabase/functions/_shared/pruebaInterna.mjs).
// La red real está bloqueada: cualquier fetch real se cuenta y falla.
//   node scripts/probar-luna283b31.mjs
// Evidencia: docs/evidencias/luna283b31/pruebas-b31.json (sin datos personales).
//
// Grupos del encargo: A identidad del destinatario (1–16) · B ciclo de vida de
// sesiones (17–32) · C consentimiento (33–47) · D concurrencia e idempotencia
// (48–64) · E protecciones generales (65–80) · X adicionales (81+).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { iniciarBanco, A, B, ADMIN_A, ADMIN_B, T, H, iso } from './luna27/banco.mjs';
import { ejecutarPruebaInterna } from '../supabase/functions/_shared/pruebaInterna.mjs';
import { enviarZernio } from '../supabase/functions/_shared/consentimientoBotones.mjs';

process.env.LUNA283_COMPAT = '0';
process.env.LUNA283B2_COMPAT = '0';

// ── Red real bloqueada: ninguna llamada HTTP sale de esta suite ─────────
let llamadasReales = 0;
globalThis.fetch = async (url) => { llamadasReales++; throw new Error('RED REAL BLOQUEADA EN LA SUITE: ' + String(url).slice(0, 40)); };

const MIN = 60000;
const OWNER = '1e100000-0000-0000-0000-0000000000a1';
const OTRO = '1e100000-0000-0000-0000-0000000000a2';
const VEND = '1e100000-0000-0000-0000-0000000000a3';
const TEL = '8095550123';            // ficticio
const TEL2 = '8095550188';           // ficticio
const b = await iniciarBanco();
if (!b.con283b31) throw new Error('Falta sql/luna_seguimiento_283b31.sql en el banco');
await b.modoCompat283b2(false);
const q = (s, a) => b.q(s, a);
const fila = async (s, a) => (await q(s, a)).rows[0];
const como = (u, sql, args) => b.comoUsuario(u, sql, args);

const cuenta = { llamadas_proveedor_falso: 0, transmisiones_simuladas: 0, inciertos: 0, rechazos_previstos: 0 };

// ── Ayudantes ────────────────────────────────────────────────────────────
const lab = (u, acc, p = {}) => como(u, 'select public.luna283b3_laboratorio($1, $2::jsonb) r', [acc, JSON.stringify(p)]);
const srv = (acc, p = {}, u = OWNER) => fila('select public.luna283b3_servicio($1, $2, $3::jsonb) r', [acc, u, JSON.stringify(p)]).then((x) => x.r);
const idOp = (r) => ({ mensaje: r.mensaje, sesion: r.sesion, clave: r.clave });
const reservar = (tipo = 'solicitud', u = OWNER) => srv('reservar', { tipo }, u);
const control = (r, u = OWNER) => srv('control', idOp(r), u);
const ok200 = (clave, conv = 'zc-dueno') => ({ status: 200, body: { success: true, data: { messageId: 'wamid.' + clave, conversationId: conv } } });
const registrar = (r, respuesta, u = OWNER) => srv('registrar', { ...idOp(r), respuesta }, u);
const op = (id) => fila('select * from luna_privada.b3_mensajes where id = $1', [id]);
const cfg = () => fila('select * from luna_privada.b3_config where empresa = $1', [A]);
const sesionAbierta = () => fila(`select * from luna_privada.b3_sesiones where empresa = $1 and estado = 'abierta'`, [A]);
const chatDueno = () => fila(`select id from sales_conversations where tenant_id = $1 and customer_phone = $2 order by id limit 1`, [A, TEL]).then((x) => x?.id);
async function rechaza(fn, patron) {
  let msg = null;
  try { await fn(); } catch (e) { msg = String(e.message); }
  if (msg === null) throw new Error('se esperaba un rechazo y la operación pasó');
  if (patron && !patron.test(msg)) throw new Error('rechazo con otro error: ' + msg);
  cuenta.rechazos_previstos++;
  return msg;
}
const todos = (k, fn) => Promise.all(Array.from({ length: k }, (_, i) => fn(i).catch((e) => ({ error: String(e.message) }))));
const errores = (rs) => rs.filter((r) => r?.error);

/** Proveedor Zernio FALSO (contrato oficial). Registra cada llamada. */
function zernio(modo = 'ok') {
  const z = { llamadas: 0, recibido: [], async enviar(x) {
    z.llamadas++; cuenta.llamadas_proveedor_falso++; z.recibido.push(x);
    if (modo === 'ok') return ok200(x.clave, x.conversacion);
    if (modo === 'otra_conv') return ok200(x.clave, 'zc-OTRA');
    if (modo === 'sin_id') return { status: 200, body: { success: true, data: {} } };
    if (modo === 'timeout') return { status: null, timeout: true };
    if (modo === 'excepcion') throw new Error('socket hang up');
    return { status: Number(modo), body: { error: 'simulado' } };
  } };
  return z;
}
/** El protocolo REAL de luna-prueba-interna (mismo módulo), con ganchos entre pasos. */
async function edge(accion, z = zernio(), { u = OWNER, entre = {} } = {}) {
  const servicio = async (a, p) => {
    if (entre[a]) await entre[a](p);
    return srv(a, p, u);
  };
  const r = await ejecutarPruebaInterna({ servicio, accion, enviar: (x) => z.enviar(x) });
  if (r.estado === 'enviado') cuenta.transmisiones_simuladas++;
  if (r.estado === 'incierto') cuenta.inciertos++;
  return { ...r, z, enviado: z.recibido.at(-1), wamid: z.recibido.length ? 'wamid.' + z.recibido.at(-1).clave : null };
}
/** Pulsación de un botón de la solicitud interna enviada (como zernio-webhook). */
async function pulsar(e, opcion = 'si', cambios = {}, ms = T + MIN) {
  const i = { si: 0, no: 1, yo_aviso: 2 }[opcion];
  const chat = cambios.chat ?? await chatDueno();
  const msg = await b.mensaje(A, chat, 'user', e.enviado.botones[i].titulo, ms);
  const d = { evento_id: 'zev-' + randomUUID(), cuenta: 'cuenta-a', zernio_conversacion: 'zc-dueno', chat, mensaje_id: msg, telefono: '+1' + TEL,
    interactive_type: 'button_reply', interactive_id: e.enviado.botones[i].ref, quoted_message_id: e.wamid, recibido: iso(ms), ...cambios };
  return (await fila('select public.luna283b2_boton_webhook($1::jsonb) r', [JSON.stringify(d)])).r;
}
const texto = async (t, ms = T + 2 * MIN) => {
  const chat = await chatDueno(); const msg = await b.mensaje(A, chat, 'user', t, ms);
  return (await fila('select public.luna283b2_boton_webhook($1::jsonb) r', [JSON.stringify({ evento_id: 'zev-' + randomUUID(), cuenta: 'cuenta-a',
    zernio_conversacion: 'zc-dueno', chat, mensaje_id: msg, telefono: '+1' + TEL, texto: t, recibido: iso(ms) })])).r;
};
/** Propietario ficticio + conversación + destinatario + autorización + sesión. */
async function dueno({ autorizar = true, iniciar = true, ventana = true, registrar: reg = true, minutos = 60 } = {}) {
  await q('insert into auth.users(id) values ($1), ($2), ($3) on conflict do nothing', [OWNER, OTRO, VEND]);
  await q(`insert into profiles(id, tenant_id, role, full_name) values ($1, $4, 'admin', 'Dueño (ficticio)'), ($2, $4, 'admin', 'Otro admin'), ($3, $4, 'seller', 'Vendedor')
           on conflict (id) do update set tenant_id = excluded.tenant_id, role = excluded.role`, [OWNER, OTRO, VEND, A]);
  const chat = (await fila(`insert into sales_conversations(tenant_id, platform, customer_name, customer_phone, metadata)
     values ($1, 'whatsapp', 'Dueño (ficticio)', $2, jsonb_build_object('source', 'zernio', 'zernio_conversation_id', 'zc-dueno', 'zernio_account_id', 'cuenta-a')) returning id`, [A, TEL])).id;
  if (ventana) await b.mensaje(A, chat, 'user', 'hola (prueba interna ficticia)', T - 10 * MIN);
  if (reg) await q('select luna_privada.b3_registrar_destinatario($1, $2, $3)', [A, TEL, OWNER]);
  if (autorizar) await q('select luna_privada.b3_autorizar($1, $2)', [A, minutos]);
  if (iniciar) await lab(OWNER, 'iniciar');
  return { chat };
}
/** Solicitud enviada + «Sí» pulsado → permiso interno vigente. */
async function conPermiso() {
  await dueno(); const e = await edge('solicitud'); assert.equal(e.estado, 'enviado');
  await b.reloj(T + 2 * MIN); const p = await pulsar(e, 'si'); assert.equal(p.resultado, 'aceptado', JSON.stringify(p));
  return e;
}
const meta = (clave, valor) => q(`update sales_conversations set metadata = jsonb_set(metadata, $1::text[], to_jsonb($2::text)) where tenant_id = $3 and customer_phone = $4`,
  [`{${clave}}`, valor, A, TEL]);
const huella = async () => (await fila(`select md5(
   coalesce((select string_agg(f::text, '|' order by f.id) from facturas f), '') || coalesce((select string_agg(d::text, '|' order by d.id) from facturas_detalle d), '') ||
   coalesce((select string_agg(s::text, '|' order by s.producto) from t_stock s), '') || coalesce((select string_agg(p::text, '|' order by p.id) from productos p), '') ||
   coalesce((select string_agg(x::text, '|' order by x.empresa) from luna_privada.piloto_caja_283 x), '') ||
   coalesce((select string_agg(x::text, '|' order by x.usuario) from luna_privada.piloto_participantes_283 x), '') ||
   coalesce((select string_agg(j::text, '|' order by j.jobname) from cron.job j), '')) h`)).h;
/** Bloqueado de verdad: ok false, cero llamadas al proveedor y la operación no quedó utilizable. */
async function bloqueado(r, z, motivoEsperado) {
  assert.equal(r.ok, false, 'debía bloquear: ' + JSON.stringify(r));
  if (motivoEsperado) assert.match(String(r.motivo), motivoEsperado, 'motivo: ' + r.motivo);
  if (z) assert.equal(z.llamadas, 0, 'el proveedor no debía recibir llamadas');
  assert.equal((await fila(`select count(*)::int n from luna_privada.b3_mensajes where estado in ('reservado', 'transmitiendo')`)).n, 0, 'quedó una operación utilizable');
  cuenta.rechazos_previstos++;
}

// ── Registro ─────────────────────────────────────────────────────────────
const resultados = [];
const inicio = Date.now();
async function prueba(grupo, id, nombre, fn) {
  await b.modoCompat283(false); await b.reset(); await b.modoCompat283b2(false); await b.reloj(T);
  await q(`update zernio_cuentas set activo = true; delete from zernio_cuentas where zernio_account_id not in ('cuenta-a', 'cuenta-b')`);
  const t0 = Date.now();
  try {
    const detalle = await fn();
    resultados.push({ grupo, id, nombre, ok: true, ms: Date.now() - t0, detalle: detalle ?? null });
    console.log(`✔ ${grupo}${String(id).padStart(2, '0')} ${nombre}`);
  } catch (e) {
    resultados.push({ grupo, id, nombre, ok: false, ms: Date.now() - t0, error: String(e.message).slice(0, 400) });
    console.log(`✘ ${grupo}${String(id).padStart(2, '0')} ${nombre}: ${e.message}`);
  }
}

try {
// ═════════════════════════════════════════════════════════════════════════
// A. Identidad del destinatario (1–16)
// ═════════════════════════════════════════════════════════════════════════
await prueba('A', 1, 'Destinatario correcto → transmite UNA vez con la conversación y cuenta canónicas', async () => {
  await dueno(); const e = await edge('solicitud');
  assert.equal(e.estado, 'enviado'); assert.equal(e.z.llamadas, 1);
  assert.equal(e.enviado.conversacion, 'zc-dueno'); assert.equal(e.enviado.cuenta, 'cuenta-a'); assert.equal(e.enviado.botones.length, 3);
  return { llamadas: e.z.llamadas };
});
await prueba('A', 2, 'Teléfono de la conversación diferente después de reservar → bloqueado y laboratorio apagado', async () => {
  await dueno(); const z = zernio();
  const e = await edge('solicitud', z, { entre: { control: () => q(`update sales_conversations set customer_phone = $1 where customer_phone = $2`, [TEL2, TEL]) } });
  await bloqueado(e, z, /sin_conversacion_del_destinatario/); assert.equal((await cfg()).habilitada, false);
});
await prueba('A', 3, 'Hash del destinatario diferente → bloqueado', async () => {
  await dueno(); const z = zernio();
  const e = await edge('solicitud', z, { entre: { control: () => q(`update luna_privada.b3_config set destinatario_hash = 'x' || destinatario_hash`) } });
  await bloqueado(e, z, /destinatario/);
});
await prueba('A', 4, 'Conversación remota diferente (fallo 1 de Codex: zc-dueno → zc-nueva tras reservar) → bloqueado', async () => {
  await dueno(); const z = zernio();
  const e = await edge('solicitud', z, { entre: { control: () => meta('zernio_conversation_id', 'zc-nueva') } });
  await bloqueado(e, z, /conversacion_remota_cambio/); assert.equal((await cfg()).habilitada, false, 'exige nueva autorización');
  return { motivo: e.motivo };
});
await prueba('A', 5, 'Mismo chat local con otra conversación remota ANTES de reservar → no se reserva', async () => {
  await dueno(); await meta('zernio_conversation_id', 'zc-nueva'); const z = zernio(); const e = await edge('solicitud', z);
  await bloqueado(e, z, /conversacion_remota_cambio/);
  assert.equal((await fila('select count(*)::int n from luna_privada.b3_mensajes')).n, 0);
});
await prueba('A', 6, 'Cuenta Zernio diferente (activa, de la empresa) → bloqueado', async () => {
  await dueno(); await q(`insert into zernio_cuentas values ('cuenta-x', $1, 'whatsapp', true)`, [A]); const z = zernio();
  const e = await edge('solicitud', z, { entre: { control: () => meta('zernio_account_id', 'cuenta-x') } });
  await bloqueado(e, z, /cuenta_cambio/);
});
await prueba('A', 7, 'Cuenta desactivada → bloqueado y sesión cerrada', async () => {
  await dueno(); const z = zernio();
  const e = await edge('solicitud', z, { entre: { control: () => q(`update zernio_cuentas set activo = false where zernio_account_id = 'cuenta-a'`) } });
  await bloqueado(e, z, /cuenta_no_verificada/); assert.equal(await sesionAbierta(), undefined);
});
await prueba('A', 8, 'Chat local diferente (misma conversación remota) → bloqueado', async () => {
  const { chat } = await dueno(); const z = zernio();
  const e = await edge('solicitud', z, { entre: { control: async () => {
    await q(`insert into sales_conversations(tenant_id, platform, customer_name, customer_phone, metadata) select tenant_id, platform, customer_name, customer_phone, metadata from sales_conversations where id = $1`, [chat]);
    await q('delete from sales_conversations where id = $1', [chat]); } } });
  await bloqueado(e, z, /chat_cambio/);
});
await prueba('A', 9, 'Conversación eliminada → bloqueado', async () => {
  const { chat } = await dueno(); const z = zernio();
  const e = await edge('solicitud', z, { entre: { control: () => q('delete from sales_conversations where id = $1', [chat]) } });
  await bloqueado(e, z, /sin_conversacion_del_destinatario/);
});
await prueba('A', 10, 'Conversación ambigua (dos WhatsApp del mismo número) → bloqueado', async () => {
  await dueno(); const z = zernio();
  const e = await edge('solicitud', z, { entre: { control: () => q(`insert into sales_conversations(tenant_id, platform, customer_name, customer_phone, metadata)
      values ($1, 'whatsapp', 'Duplicado', $2, jsonb_build_object('zernio_conversation_id', 'zc-dup', 'zernio_account_id', 'cuenta-a'))`, [A, TEL]) } });
  await bloqueado(e, z, /conversacion_ambigua/);
});
await prueba('A', 11, 'Identificador remoto ausente → bloqueado', async () => {
  await dueno(); const z = zernio();
  const e = await edge('solicitud', z, { entre: { control: () => q(`update sales_conversations set metadata = metadata - 'zernio_conversation_id' where customer_phone = $1`, [TEL]) } });
  await bloqueado(e, z, /conversacion_remota_ausente/);
});
await prueba('A', 12, 'Empresa diferente: un administrador de otra empresa no puede iniciar ni ver la sesión', async () => {
  await dueno(); await rechaza(() => lab(ADMIN_B, 'iniciar'), /desactivada/);
  const est = await lab(ADMIN_B, 'estado'); assert.equal(est.sesion, null); assert.equal(est.destinatario.configurado, false);
  const r = await srv('reservar', { tipo: 'solicitud' }, ADMIN_B); assert.equal(r.ok, false);
});
await prueba('A', 13, 'Plataforma diferente (la conversación pasó a otra red) → bloqueado', async () => {
  await dueno(); const z = zernio();
  const e = await edge('solicitud', z, { entre: { control: () => q(`update sales_conversations set platform = 'instagram' where customer_phone = $1`, [TEL]) } });
  await bloqueado(e, z, /plataforma_distinta/);
});
await prueba('A', 14, 'Destinatario modificado después de reservar (otro número registrado) → bloqueado; exige nueva autorización', async () => {
  await dueno(); const z = zernio();
  const e = await edge('solicitud', z, { entre: { control: () => q('select luna_privada.b3_registrar_destinatario($1, $2, $3)', [A, TEL2, OWNER]) } });
  await bloqueado(e, z); const c = await cfg(); assert.equal(c.habilitada, false); assert.equal(c.autorizacion_vence, null);
});
await prueba('A', 15, 'Conversación modificada después de reservar (en la sesión o en la reserva) → bloqueado; la reserva es inmutable', async () => {
  await dueno(); const r = await reservar();
  await rechaza(() => q(`update luna_privada.b3_mensajes set zernio_conversation_id = 'zc-otra' where id = $1`, [r.mensaje]), /inmutable/);
  await q(`update luna_privada.b3_sesiones set zernio_conversacion = 'zc-otra' where id = $1`, [r.sesion]);
  const c = await control(r); assert.equal(c.ok, false); assert.equal((await op(r.mensaje)).estado, 'invalidado');
});
await prueba('A', 16, 'Cambio de cuenta después de reservar → bloqueado', async () => {
  await dueno(); await q(`insert into zernio_cuentas values ('cuenta-x', $1, 'whatsapp', true)`, [A]);
  const r = await reservar(); await meta('zernio_account_id', 'cuenta-x');
  const c = await control(r); assert.equal(c.ok, false); assert.match(c.motivo, /cuenta_cambio/); assert.equal((await op(r.mensaje)).estado, 'invalidado');
});

// ═════════════════════════════════════════════════════════════════════════
// B. Ciclo de vida de sesiones (17–32)
// ═════════════════════════════════════════════════════════════════════════
await prueba('B', 17, 'Sesión válida: el control reclama la reserva y devuelve los datos canónicos', async () => {
  await dueno(); const r = await reservar(); assert.equal(r.ok, true);
  assert.equal(r.conversacion, undefined, 'la reserva no entrega datos de transmisión');
  const c = await control(r); assert.equal(c.ok, true);
  assert.deepEqual([c.mensaje, c.sesion, c.clave, c.conversacion, c.cuenta], [r.mensaje, r.sesion, r.clave, 'zc-dueno', 'cuenta-a']);
  assert.equal((await op(r.mensaje)).estado, 'transmitiendo');
});
await prueba('B', 18, 'Sesión cerrada → la reserva queda invalidada', async () => {
  await dueno(); const r = await reservar(); await lab(OWNER, 'cerrar');
  const c = await control(r); assert.equal(c.ok, false); assert.equal((await op(r.mensaje)).estado, 'invalidado');
});
await prueba('B', 19, 'Sesión vencida (31 min) → bloqueado', async () => {
  await dueno(); const r = await reservar(); await b.reloj(T + 31 * MIN);
  const c = await control(r); assert.equal(c.ok, false); assert.equal((await op(r.mensaje)).estado, 'invalidado');
  assert.equal(await sesionAbierta(), undefined);
});
await prueba('B', 20, 'Sesión revocada (apagado de emergencia) → bloqueado', async () => {
  await dueno(); const r = await reservar(); await q(`select luna_privada.b3_desactivar($1, 'emergencia')`, [A]);
  const c = await control(r); assert.equal(c.ok, false); assert.equal((await op(r.mensaje)).estado, 'invalidado');
});
await prueba('B', 21, 'Sesión A cerrada y sesión B abierta → la operación de A no se autoriza (fallo 2 de Codex)', async () => {
  await dueno(); const r = await reservar(); await lab(OWNER, 'cerrar');
  assert.equal((await control(r)).ok, false);
  await b.reloj(T + MIN); await b.mensaje(A, await chatDueno(), 'user', 'otra vez', T + MIN / 2); await lab(OWNER, 'iniciar');
  assert.ok(await sesionAbierta());
  const c = await control(r); assert.equal(c.ok, false); assert.equal((await op(r.mensaje)).estado, 'invalidado');
  const g = await srv('control'); assert.equal(g.ok, false); assert.equal(g.motivo, 'faltan_identificadores');
  return { control_A_en_B: c.motivo, control_generico: g.motivo };
});
await prueba('B', 22, 'Reserva de A usada con la sesión B (y la de B con la sesión A) → identidad no coincide', async () => {
  await dueno(); const rA = await reservar(); await lab(OWNER, 'cerrar');
  await b.reloj(T + MIN); await b.mensaje(A, await chatDueno(), 'user', 'otra vez', T + MIN / 2); await lab(OWNER, 'iniciar');
  const sB = await sesionAbierta();
  assert.equal((await srv('control', { ...idOp(rA), sesion: sB.id })).ok, false);
  const rB = await reservar(); assert.equal(rB.ok, true);
  const x = await srv('control', { ...idOp(rB), sesion: rA.sesion }); assert.equal(x.motivo, 'identidad_de_la_operacion_no_coincide');
  assert.equal((await op(rB.mensaje)).estado, 'invalidado');
});
await prueba('B', 23, 'Mensaje inexistente → reserva_inexistente', async () => {
  await dueno(); const r = await reservar();
  const c = await srv('control', { ...idOp(r), mensaje: randomUUID() }); assert.equal(c.motivo, 'reserva_inexistente');
  assert.equal((await op(r.mensaje)).estado, 'reservado', 'no toca otra operación');
});
await prueba('B', 24, 'Mensaje de otra sesión → identidad no coincide; la reserva se invalida', async () => {
  await dueno(); const r = await reservar();
  const c = await srv('control', { ...idOp(r), sesion: randomUUID() }); assert.equal(c.motivo, 'identidad_de_la_operacion_no_coincide');
  assert.equal((await op(r.mensaje)).estado, 'invalidado'); assert.equal((await control(r)).ok, false);
});
await prueba('B', 25, 'Mensaje de otra empresa → reserva_inexistente y no se toca', async () => {
  await dueno();
  const s = (await fila(`insert into luna_privada.b3_sesiones (empresa, estado, creada, vence, max_mensajes, autorizado_por, destinatario_hash, cuenta, zernio_conversacion, chat)
     values ($1, 'abierta', $2, $3, 5, $4, 'h', 'cuenta-b', 'zc-b', gen_random_uuid()) returning id`, [B, iso(T), iso(T + 20 * MIN), ADMIN_B])).id;
  const m = (await fila(`insert into luna_privada.b3_mensajes (sesion, empresa, tipo, estado, clave, creado, autorizado_por, vence, chat, zernio_conversation_id, cuenta, destinatario_hash, texto)
     values ($1, $2, 'solicitud', 'reservado', 'b3-ajena', $3, $4, $5, gen_random_uuid(), 'zc-b', 'cuenta-b', 'h', 'x') returning id`, [s, B, iso(T), OWNER, iso(T + MIN)])).id;
  const c = await srv('control', { mensaje: m, sesion: s, clave: 'b3-ajena' }); assert.equal(c.motivo, 'reserva_inexistente');
  assert.equal((await op(m)).estado, 'reservado');
});
await prueba('B', 26, 'Mensaje de otro usuario (otro administrador) → identidad no coincide; no transmite', async () => {
  await dueno(); const r = await reservar();
  const c = await control(r, OTRO); assert.equal(c.ok, false); assert.equal(c.motivo, 'identidad_de_la_operacion_no_coincide');
  assert.equal((await control(r)).ok, false, 'la reserva quedó invalidada');
});
await prueba('B', 27, 'Control sin mensaje → faltan_identificadores', async () => {
  await dueno(); const r = await reservar();
  assert.equal((await srv('control', { sesion: r.sesion, clave: r.clave })).motivo, 'faltan_identificadores');
  assert.equal((await srv('control', { mensaje: 'no-es-uuid', sesion: r.sesion, clave: r.clave })).motivo, 'faltan_identificadores');
});
await prueba('B', 28, 'Control sin sesión (y control vacío) → faltan_identificadores', async () => {
  await dueno(); const r = await reservar();
  assert.equal((await srv('control', { mensaje: r.mensaje, clave: r.clave })).motivo, 'faltan_identificadores');
  assert.equal((await srv('control')).motivo, 'faltan_identificadores');
  assert.equal((await srv('control', { mensaje: r.mensaje, sesion: r.sesion })).motivo, 'faltan_identificadores');
});
await prueba('B', 29, 'Clave de idempotencia incorrecta → identidad no coincide; reserva invalidada; sesión cerrada', async () => {
  await dueno(); const r = await reservar();
  const c = await srv('control', { ...idOp(r), clave: r.clave + 'x' }); assert.equal(c.motivo, 'identidad_de_la_operacion_no_coincide');
  assert.equal((await op(r.mensaje)).estado, 'invalidado'); assert.equal(await sesionAbierta(), undefined);
});
await prueba('B', 30, 'Reserva cancelada/invalidada → no se reactiva (ni por la base)', async () => {
  await dueno(); const r = await reservar(); await lab(OWNER, 'cerrar');
  await rechaza(() => q(`update luna_privada.b3_mensajes set estado = 'reservado' where id = $1`, [r.mensaje]), /Transición no permitida/);
  await rechaza(() => q(`update luna_privada.b3_mensajes set estado = 'transmitiendo' where id = $1`, [r.mensaje]), /Transición no permitida/);
  assert.equal((await control(r)).motivo, 'reserva_no_disponible');
});
await prueba('B', 31, 'Reserva ya consumida (enviada) → un segundo control no autoriza', async () => {
  await dueno(); const r = await reservar(); const c = await control(r); await registrar(r, ok200(r.clave));
  assert.equal((await op(r.mensaje)).estado, 'enviado'); assert.equal(c.ok, true);
  assert.equal((await control(r)).motivo, 'reserva_no_disponible');
});
await prueba('B', 32, 'Autorización temporal vencida después de reservar → bloqueado y sesión cerrada', async () => {
  await dueno(); const r = await reservar();
  await q(`update luna_privada.b3_config set autorizacion_vence = $1`, [iso(T + 30000)]); await b.reloj(T + 60000);
  const c = await control(r); assert.equal(c.ok, false); assert.match(c.motivo, /autorizacion_vencida/);
  assert.equal(await sesionAbierta(), undefined);
});

// ═════════════════════════════════════════════════════════════════════════
// C. Consentimiento (33–47)
// ═════════════════════════════════════════════════════════════════════════
await prueba('C', 33, 'Botón positivo legítimo → seguimiento UNA vez; el permiso queda consumido', async () => {
  await conPermiso(); const z = zernio(); const s = await edge('seguimiento', z);
  assert.equal(s.estado, 'enviado'); assert.equal(z.llamadas, 1); assert.equal(s.enviado.botones, undefined);
  assert.equal((await fila(`select estado from luna_privada.b1_consentimientos where modo = 'interno'`)).estado, 'consumido');
});
await prueba('C', 34, 'Botón negativo → sin permiso; seguimiento bloqueado', async () => {
  await dueno(); const e = await edge('solicitud'); await b.reloj(T + 2 * MIN);
  assert.equal((await pulsar(e, 'no')).resultado, 'aceptado');
  const z = zernio(); await bloqueado(await edge('seguimiento', z), z, /sin_permiso_boton_valido/);
});
await prueba('C', 35, 'Texto libre igual al botón («Sí, escríbanme», «Sí», «Claro», «De acuerdo», «Sí, avísame») → no crea permiso', async () => {
  await dueno(); await edge('solicitud'); await b.reloj(T + 3 * MIN);
  for (const t of ['Sí, escríbanme', 'Sí', 'Claro', 'De acuerdo', 'Sí, avísame']) await texto(t, T + 2 * MIN);
  assert.equal((await fila('select count(*)::int n from luna_privada.b1_consentimientos')).n, 0);
  const z = zernio(); await bloqueado(await edge('seguimiento', z), z, /sin_permiso_boton_valido/);
});
await prueba('C', 36, 'Pulsación duplicada (dos eventos del mismo «Sí») → un solo permiso y como máximo un seguimiento', async () => {
  const e = await conPermiso(); const p2 = await pulsar(e, 'si', {}, T + MIN + 1000);
  assert.equal(p2.resultado, 'duplicado'); assert.equal((await fila('select count(*)::int n from luna_privada.b1_consentimientos')).n, 1);
  // Conservador (heredado de la B.2): la segunda pulsación es un mensaje POSTERIOR del destinatario y suspende el permiso.
  const z = zernio(); const s1 = await edge('seguimiento', z); const s2 = await edge('seguimiento', z);
  assert.ok(z.llamadas <= 1); assert.equal(s2.ok, false);
  return { primer_seguimiento: s1.estado ?? s1.motivo, segundo: s2.motivo, llamadas: z.llamadas };
});
await prueba('C', 37, 'Evento duplicado (mismo id de Zernio) → evento_ya_procesado', async () => {
  await dueno(); const e = await edge('solicitud'); await b.reloj(T + 2 * MIN);
  const ev = 'zev-fijo'; const r1 = await pulsar(e, 'si', { evento_id: ev }); const r2 = await pulsar(e, 'si', { evento_id: ev });
  assert.equal(r1.resultado, 'aceptado'); assert.equal(r2.motivo, 'evento_ya_procesado');
});
await prueba('C', 38, 'Botón desde otro destinatario → rechazado', async () => {
  await dueno(); const e = await edge('solicitud'); await b.reloj(T + 2 * MIN);
  const r = await pulsar(e, 'si', { telefono: '+1' + TEL2 }); assert.equal(r.resultado, 'rechazado'); assert.equal(r.motivo, 'otro_destinatario');
});
await prueba('C', 39, 'Botón desde otra conversación remota de Zernio (mismo chat local) → rechazado (B.3.1)', async () => {
  await dueno(); const e = await edge('solicitud'); await b.reloj(T + 2 * MIN);
  const r = await pulsar(e, 'si', { zernio_conversacion: 'zc-OTRA' }); assert.equal(r.resultado, 'rechazado');
  assert.match(r.motivo, /otra_conversacion|sin_mensaje_verificado/);   // el webhook no encuentra el chat por ese id remoto
  // El chat local cambia de id remoto DESPUÉS de enviar y el botón llega por el id nuevo → rechazado.
  await meta('zernio_conversation_id', 'zc-nueva');
  const r2 = await pulsar(e, 'si', { zernio_conversacion: 'zc-nueva' }); assert.equal(r2.resultado, 'rechazado'); assert.equal(r2.motivo, 'otra_conversacion');
  assert.equal((await fila('select count(*)::int n from luna_privada.b1_consentimientos')).n, 0);
  return { evento_otro_id: r.motivo, chat_con_id_nuevo: r2.motivo };
});
await prueba('C', 40, 'Botón de una sesión anterior (A cerrada, B abierta) → rechazado', async () => {
  await dueno(); const e = await edge('solicitud'); await lab(OWNER, 'cerrar');
  await b.reloj(T + 2 * MIN); await b.mensaje(A, await chatDueno(), 'user', 'otra vez', T + MIN); await lab(OWNER, 'iniciar');
  const r = await pulsar(e, 'si', {}, T + 2 * MIN); assert.equal(r.resultado, 'rechazado'); assert.match(r.motivo, /sesion_|cancelada/);
  const z = zernio(); await bloqueado(await edge('seguimiento', z), z, /sin_permiso_boton_valido/);
});
await prueba('C', 41, 'Consentimiento vencido entre reservar y transmitir → permiso_vencido', async () => {
  await conPermiso(); const z = zernio();
  const s = await edge('seguimiento', z, { entre: { control: () => q(`update luna_privada.b1_consentimientos set vence = $1`, [iso(T)]) } });
  await bloqueado(s, z, /permiso_vencido/);
});
await prueba('C', 42, 'Consentimiento revocado por texto antes de transmitir → bloqueado', async () => {
  await conPermiso(); const z = zernio();
  const s = await edge('seguimiento', z, { entre: { control: () => texto('No me escriban más', T + 90000) } });
  await bloqueado(s, z, /mensaje_posterior|revocado/);
});
await prueba('C', 43, 'Consentimiento ya consumido → no habilita otro seguimiento', async () => {
  await conPermiso(); assert.equal((await edge('seguimiento')).estado, 'enviado');
  const z = zernio(); await bloqueado(await edge('seguimiento', z), z, /sin_permiso_boton_valido/);
});
await prueba('C', 44, 'Mensaje original incorrecto (cita otro wamid) → rechazado', async () => {
  await dueno(); const e = await edge('solicitud'); await b.reloj(T + 2 * MIN);
  const r = await pulsar(e, 'si', { quoted_message_id: 'wamid.otro' }); assert.equal(r.motivo, 'sin_referencia_al_mensaje_original');
});
await prueba('C', 45, 'Compra realizada después del consentimiento → bloqueado (marca de compra y «Ya compré»)', async () => {
  await conPermiso(); const z = zernio();
  const s = await edge('seguimiento', z, { entre: { control: () => q(`update luna_privada.b1_solicitudes set compra_en = $1 where modo = 'interno'`, [iso(T + 2 * MIN)]) } });
  await bloqueado(s, z, /compra_posterior/);
  await b.reset(); await b.reloj(T); await conPermiso(); const z2 = zernio();
  const s2 = await edge('seguimiento', z2, { entre: { control: async () => { await b.mensaje(A, await chatDueno(), 'user', 'Ya compré, gracias', T + 90000); } } });
  await bloqueado(s2, z2, /mensaje_posterior|compra/);
});
await prueba('C', 46, 'Reclamo posterior al consentimiento → bloqueado (reclamacion)', async () => {
  await conPermiso(); const z = zernio();
  const s = await edge('seguimiento', z, { entre: { control: async () => { await b.mensaje(A, await chatDueno(), 'user', 'La pieza vino mala, quiero la devolución', T + 90000); } } });
  await bloqueado(s, z, /reclamacion/);
});
await prueba('C', 47, 'Seguimiento sin consentimiento → bloqueado', async () => {
  await dueno(); const z = zernio(); await bloqueado(await edge('seguimiento', z), z, /sin_permiso_boton_valido/);
});

// ═════════════════════════════════════════════════════════════════════════
// D. Concurrencia e idempotencia (48–64)
// ═════════════════════════════════════════════════════════════════════════
await prueba('D', 48, 'Doble clic simultáneo → una sola transmisión', async () => {
  await dueno(); const z = zernio(); const rs = await todos(2, () => edge('solicitud', z));
  assert.deepEqual(errores(rs), []); assert.equal(z.llamadas, 1); assert.equal(rs.filter((r) => r.ok).length, 1);
});
await prueba('D', 49, 'Dos reservas simultáneas → una (operacion_en_curso)', async () => {
  await dueno(); const rs = await todos(2, () => reservar());
  assert.equal(rs.filter((r) => r.ok).length, 1); assert.ok(rs.some((r) => r.motivo === 'operacion_en_curso' || r.motivo === 'solicitud_pendiente_en_la_sesion'));
});
await prueba('D', 50, 'Dos controles simultáneos del mismo mensaje → uno reclama', async () => {
  await dueno(); const r = await reservar(); const rs = await todos(2, () => control(r));
  assert.equal(rs.filter((x) => x.ok).length, 1); assert.equal(rs.find((x) => !x.ok).motivo, 'reserva_no_disponible');
});
await prueba('D', 51, 'Cierre de sesión simultáneo con la reserva → nada utilizable queda', async () => {
  await dueno(); const [r] = await Promise.all([reservar(), lab(OWNER, 'cerrar')]);
  if (r.ok) { const c = await control(r); assert.equal(c.ok, false); }
  await bloqueado({ ok: false }, null);
});
await prueba('D', 52, 'Cierre de sesión justo antes del control final → no transmite', async () => {
  await dueno(); const z = zernio(); const e = await edge('solicitud', z, { entre: { control: () => lab(OWNER, 'cerrar') } });
  await bloqueado(e, z, /reserva_no_disponible/);
});
await prueba('D', 53, 'Cambio de destinatario durante el proceso (Vault cambiado) → no transmite', async () => {
  await dueno(); const z = zernio();
  const e = await edge('solicitud', z, { entre: { control: () => q(`update vault.decrypted_secrets set decrypted_secret = $1 where name like 'luna_prueba_interna%'`, [TEL2]) } });
  await bloqueado(e, z);
});
await prueba('D', 54, 'Revocación por botón «No» durante la preparación → no transmite', async () => {
  const e0 = await conPermiso(); const z = zernio();
  const s = await edge('seguimiento', z, { entre: { control: () => pulsar(e0, 'no', {}, T + 2 * MIN + 2000) } });
  await bloqueado(s, z, /permiso_rechazado/);
});
await prueba('D', 55, 'Timeout del proveedor → INCIERTO; ningún reenvío automático', async () => {
  await dueno(); const z = zernio('timeout'); const e = await edge('solicitud', z);
  assert.equal(e.estado, 'incierto'); assert.equal(z.llamadas, 1);
  const z2 = zernio(); const e2 = await edge('solicitud', z2); assert.equal(e2.ok, false); assert.equal(z2.llamadas, 0);
  assert.equal((await fila(`select count(*)::int n from luna_privada.b3_mensajes where estado = 'incierto'`)).n, 1);
});
await prueba('D', 56, 'Respuesta tardía del proveedor tras cerrar → se registra; la sesión NO se reactiva', async () => {
  await dueno(); const r = await reservar(); assert.equal((await control(r)).ok, true); await lab(OWNER, 'cerrar');
  assert.equal((await op(r.mensaje)).estado, 'incierto');
  const reg = await registrar(r, ok200(r.clave)); assert.equal(reg.estado, 'enviado');
  assert.equal(await sesionAbierta(), undefined); assert.equal((await reservar()).motivo, 'sin_sesion');
  assert.equal((await registrar(r, ok200(r.clave))).repetido, true);
});
for (const [id, st, esperado] of [[57, '400', 'fallido'], [58, '429', 'fallido'], [59, '500', 'incierto']]) {
  await prueba('D', id, `HTTP ${st} simulado → ${esperado}; sin reintentos`, async () => {
    await dueno(); const z = zernio(st); const e = await edge('solicitud', z);
    assert.equal(e.estado, esperado); assert.equal(z.llamadas, 1);
    assert.equal((await fila(`select count(*)::int n from luna_privada.b3_mensajes where estado in ('reservado', 'transmitiendo')`)).n, 0);
  });
}
await prueba('D', 60, 'Éxito sin id verificable (200 sin messageId) → incierto', async () => {
  await dueno(); const z = zernio('sin_id'); const e = await edge('solicitud', z); assert.equal(e.estado, 'incierto'); assert.equal(e.id_confirmado, false);
});
await prueba('D', 61, 'Registro duplicado de la respuesta → no se reescribe', async () => {
  await dueno(); const r = await reservar(); await control(r); await registrar(r, ok200(r.clave));
  const dup = await registrar(r, { status: 500 }); assert.equal(dup.repetido, true);
  const m = await op(r.mensaje); assert.equal(m.estado, 'enviado'); assert.equal(m.zernio_message_id, 'wamid.' + r.clave);
});
await prueba('D', 62, 'Reinicio de la Edge Function (antes y después de reclamar) → invalidada / incierta; nunca reenviada', async () => {
  await dueno(); const r1 = await reservar(); await b.reloj(T + 3 * MIN);       // murió antes del control
  assert.equal((await control(r1)).motivo, 'reserva_no_disponible'); assert.equal((await op(r1.mensaje)).estado, 'invalidado');
  await b.reset(); await b.reloj(T); await dueno();
  const r2 = await reservar(); assert.equal((await control(r2)).ok, true); await b.reloj(T + 3 * MIN);   // murió tras reclamar
  await lab(OWNER, 'estado'); assert.equal((await op(r2.mensaje)).estado, 'incierto');
  assert.equal((await control(r2)).motivo, 'reserva_no_disponible');
});
await prueba('D', 63, 'Reapertura de sesión con operaciones pendientes → no se recuperan ni se reactivan', async () => {
  await dueno(); const rA = await reservar(); await control(rA); await lab(OWNER, 'cerrar');
  await b.reloj(T + MIN); await b.mensaje(A, await chatDueno(), 'user', 'otra vez', T + MIN / 2); await lab(OWNER, 'iniciar');
  assert.equal((await op(rA.mensaje)).estado, 'incierto'); assert.equal((await control(rA)).ok, false);
  const e = await edge('solicitud'); assert.equal(e.estado, 'enviado');
  assert.equal((await op(rA.mensaje)).estado, 'incierto');
});
await prueba('D', 64, 'Estrés: 100 controles concurrentes sobre UNA reserva → 1; 100 flujos completos → 1 transmisión', async () => {
  await dueno(); const r = await reservar(); const rs = await todos(100, () => control(r));
  assert.deepEqual(errores(rs), []); assert.equal(rs.filter((x) => x.ok).length, 1);
  const regs = await todos(100, () => registrar(r, ok200(r.clave))); assert.equal(regs.filter((x) => x.estado === 'enviado' && !x.repetido).length, 1);
  await b.reset(); await b.reloj(T); await dueno(); const z = zernio();
  const fl = await todos(100, () => edge('solicitud', z)); assert.deepEqual(errores(fl), []);
  assert.equal(z.llamadas, 1); assert.equal(fl.filter((x) => x.ok).length, 1);
  return { controles_ok: 1, flujos: 100, llamadas: z.llamadas };
});

// ═════════════════════════════════════════════════════════════════════════
// E. Protecciones generales (65–80)
// ═════════════════════════════════════════════════════════════════════════
await prueba('E', 65, 'Laboratorio desactivado → no se inicia ni se reserva', async () => {
  await dueno({ autorizar: false, iniciar: false }); await rechaza(() => lab(OWNER, 'iniciar'), /desactivada/);
  assert.equal((await reservar()).motivo, 'sin_sesion');
});
await prueba('E', 66, 'Sin destinatario autorizado → no se autoriza', async () => {
  await dueno({ registrar: false, autorizar: false, iniciar: false });
  await rechaza(() => q('select luna_privada.b3_autorizar($1, 30)', [A]), /Falta registrar/);
});
await prueba('E', 67, 'Sin usuario autorizado → no puede quedar habilitado', async () => {
  await dueno({ iniciar: false });
  await rechaza(() => q('update luna_privada.b3_config set autorizado_usuario = null where empresa = $1', [A]), /check|viola|violates/i);
});
await prueba('E', 68, 'Ventana de WhatsApp cerrada → no se inicia; si se cierra en la sesión, no transmite', async () => {
  await dueno({ ventana: false, iniciar: false }); await rechaza(() => lab(OWNER, 'iniciar'), /ventana/);
  await b.reset(); await b.reloj(T); await dueno(); const z = zernio();
  const e = await edge('solicitud', z, { entre: { control: () => q(`update sales_messages set created_at = $1 where sender_type = 'user'`, [iso(T - 25 * H)]) } });
  await bloqueado(e, z, /fuera_de_ventana/);
});
await prueba('E', 69, 'Límite de cinco mensajes', async () => {
  await dueno();
  for (let i = 0; i < 5; i++) {
    const e = await edge('solicitud'); assert.equal(e.estado, 'enviado', 'mensaje ' + (i + 1));
    await q(`update luna_privada.b1_solicitudes set estado = 'respondida' where modo = 'interno' and estado = 'enviada'`);
  }
  const z = zernio(); await bloqueado(await edge('solicitud', z), z, /limite_de_mensajes/);
});
await prueba('E', 70, 'Vencimiento de treinta minutos', async () => {
  await dueno(); const s = await sesionAbierta(); assert.ok(new Date(s.vence) - new Date(s.creada) <= 30 * MIN);
  await b.reloj(T + 30 * MIN + 1000); const z = zernio(); await bloqueado(await edge('solicitud', z), z, /sin_sesion|vencida/);
});
await prueba('E', 71, 'Usuario sin permisos (vendedor) → ni inicia ni reserva', async () => {
  await dueno({ iniciar: false }); await rechaza(() => lab(VEND, 'iniciar'));
  await lab(OWNER, 'iniciar'); assert.equal((await reservar('solicitud', VEND)).motivo, 'usuario_no_autorizado');
});
await prueba('E', 72, 'Acceso anónimo y autenticado directo al servicio → denegado', async () => {
  await dueno();
  for (const rol of ['anon', 'authenticated']) {
    const c = await b.pool.connect();
    try { await c.query('begin'); await c.query(`set local role ${rol}`);
      await rechaza(() => c.query(`select public.luna283b3_servicio('reservar', $1, '{"tipo":"solicitud"}'::jsonb)`, [OWNER]), /permission denied|permiso/i);
    } finally { await c.query('rollback'); c.release(); }
  }
  const c2 = await b.pool.connect();
  try { await c2.query('begin'); await c2.query('set local role anon');
    await rechaza(() => c2.query(`select public.luna283b3_laboratorio('estado', '{}'::jsonb)`), /permission denied|permiso/i);
  } finally { await c2.query('rollback'); c2.release(); }
});
await prueba('E', 73, 'Acceso entre empresas: un administrador de B no reserva ni controla operaciones de A', async () => {
  await dueno(); const r = await reservar();
  assert.equal((await control(r, ADMIN_B)).ok, false); assert.equal((await reservar('solicitud', ADMIN_B)).ok, false);
});
await prueba('E', 74, 'Seguimientos comerciales en simulación (config_27 intacta)', async () => {
  await conPermiso(); await edge('seguimiento');
  const c = await fila('select modo, envio_real_autorizado, consentimiento_auto, horas_espera from luna_privada.config_27 where empresa = $1', [A]);
  assert.deepEqual([c.modo, c.envio_real_autorizado, c.consentimiento_auto, c.horas_espera], ['simulacion', false, false, 18]);
  assert.equal((await fila('select count(*)::int n from luna_privada.intentos_27')).n, 0);
});
await prueba('E', 75, 'Sin secreto de envío comercial: el laboratorio no usa LUNA_27_ENVIO_REAL', async () => {
  for (const f of ['supabase/functions/luna-prueba-interna/index.ts', 'supabase/functions/_shared/pruebaInterna.mjs', 'sql/luna_seguimiento_283b31.sql']) {
    assert.ok(!readFileSync(f, 'utf8').includes('LUNA_27_ENVIO_REAL'), f);
  }
  assert.equal(process.env.LUNA_27_ENVIO_REAL, undefined);
});
await prueba('E', 76, 'Permisos del laboratorio y comerciales separados', async () => {
  await conPermiso();
  const o = (await fila(`select oportunidad from luna_privada.b1_solicitudes where modo = 'interno'`)).oportunidad;
  assert.equal((await fila('select luna_privada.permiso_boton_b2($1) r', [o])).r, null);
  const est = await como(ADMIN_A, 'select public.luna283b1_estado() r', []); assert.equal(est.consentimientos.positivos, 0);
});
await prueba('E', 77, 'No altera facturas, inventario, productos ni piloto de caja', async () => {
  const h0 = await huella(); await conPermiso(); await edge('seguimiento'); await lab(OWNER, 'cerrar');
  assert.equal(await huella(), h0);
});
await prueba('E', 78, 'Piloto de caja intacto', async () => {
  await q(`insert into luna_privada.piloto_caja_283(empresa, estado, dias, inicio, fin) values ($1, 'activo', 7, $2, $3)`, [A, iso(T - H), iso(T + 6 * 24 * H)]);
  const p0 = await fila('select * from luna_privada.piloto_caja_283 where empresa = $1', [A]);
  await conPermiso(); await edge('seguimiento'); await q(`select luna_privada.b3_desactivar($1, 'fin')`, [A]);
  assert.deepEqual(await fila('select * from luna_privada.piloto_caja_283 where empresa = $1', [A]), p0);
});
await prueba('E', 79, 'Horario de la auditoría diaria intacto (cron)', async () => {
  const j0 = (await q('select * from cron.job order by jobname')).rows; await conPermiso(); await edge('seguimiento');
  assert.deepEqual((await q('select * from cron.job order by jobname')).rows, j0);
  assert.ok(!/cron\.(schedule|unschedule|alter_job)/.test(readFileSync('sql/luna_seguimiento_283b31.sql', 'utf8')));
});
await prueba('E', 80, 'Cero llamadas HTTP reales (red bloqueada; pg_net sin llamadas)', async () => {
  assert.equal(llamadasReales, 0, 'ninguna prueba anterior intentó salir a la red');
  await conPermiso(); await edge('seguimiento'); assert.equal(llamadasReales, 0);
  // Control del bloqueo: el transporte real (enviarZernio con fetch global) NO llega a la red.
  const r = await enviarZernio({ apiKey: 'falsa', conversacion: 'zc', cuenta: 'c', texto: 't', clave: 'k', ms: 50 });
  assert.equal(r.timeout, true, 'el fetch real debe estar bloqueado');
  assert.equal(llamadasReales, 1); llamadasReales = 0;   // el intento de control, bloqueado, no cuenta como llamada
  assert.equal((await fila('select count(*)::int n from net.llamadas')).n, 0);
});

// ═════════════════════════════════════════════════════════════════════════
// X. Adicionales
// ═════════════════════════════════════════════════════════════════════════
await prueba('X', 81, 'Edge Function VIEJA (contrato B.3) sobre la base nueva → no reserva ni autoriza nada', async () => {
  await dueno();
  assert.equal((await srv('solicitud')).motivo, 'contrato_obsoleto'); assert.equal((await srv('seguimiento')).motivo, 'contrato_obsoleto');
  assert.equal((await srv('control')).motivo, 'faltan_identificadores');
  assert.equal((await srv('registrar', { mensaje: randomUUID(), respuesta: { status: 200 } })).motivo, 'faltan_identificadores');
  assert.equal((await fila('select count(*)::int n from luna_privada.b3_mensajes')).n, 0);
});
await prueba('X', 82, 'Respuesta del control incoherente → el módulo no transmite', async () => {
  await dueno(); const z = zernio();
  const r = await ejecutarPruebaInterna({ accion: 'solicitud', enviar: (x) => z.enviar(x),
    servicio: async (a, p) => { const x = await srv(a, p); return a === 'control' ? { ...x, clave: 'otra' } : x; } });
  assert.equal(r.ok, false); assert.equal(r.motivo, 'control_incoherente'); assert.equal(z.llamadas, 0);
});
await prueba('X', 83, 'Excepción del transporte → incierto; sin reintento', async () => {
  await dueno(); const z = zernio('excepcion'); const e = await edge('solicitud', z);
  assert.equal(e.estado, 'incierto'); assert.equal(z.llamadas, 1);
});
await prueba('X', 84, 'Zernio responde con OTRA conversación → incierto; los botones no valen', async () => {
  await dueno(); const z = zernio('otra_conv'); const e = await edge('solicitud', z);
  assert.equal(e.estado, 'incierto'); await b.reloj(T + 2 * MIN);
  const p = await pulsar(e, 'si'); assert.equal(p.resultado, 'rechazado');
});
await prueba('X', 85, 'Identidad inmutable y transiciones prohibidas en la tabla', async () => {
  await dueno(); const r = await reservar(); await control(r); await registrar(r, ok200(r.clave));
  await rechaza(() => q(`update luna_privada.b3_mensajes set clave = 'b3-x' where id = $1`, [r.mensaje]), /inmutable/);
  await rechaza(() => q(`update luna_privada.b3_mensajes set estado = 'reservado' where id = $1`, [r.mensaje]), /Transición/);
  await rechaza(() => q(`insert into luna_privada.b3_mensajes (sesion, empresa, tipo, estado, clave, creado) values ($1, $2, 'solicitud', 'transmitiendo', 'b3-y', now())`, [r.sesion, A]), /reservada/);
});
await prueba('X', 86, 'Los botones nacen al reclamar: una reserva no reclamada no tiene botón válido', async () => {
  await dueno(); const r = await reservar();
  assert.equal((await fila('select count(*)::int n from luna_privada.b1_botones')).n, 0);
  await control(r); assert.equal((await fila('select count(*)::int n from luna_privada.b1_botones')).n, 3);
});
await prueba('X', 87, 'La reserva vence a los 2 minutos sin control', async () => {
  await dueno(); const r = await reservar(); await b.reloj(T + 2 * MIN + 1000);
  assert.equal((await control(r)).motivo, 'reserva_no_disponible');
  const m = await op(r.mensaje); assert.equal(m.estado, 'invalidado'); assert.equal(m.resultado.motivo, 'reserva_vencida');
});
await prueba('X', 88, 'El navegador no elige destino: teléfono/conversación en el cuerpo se ignoran', async () => {
  await dueno(); const r = await srv('reservar', { tipo: 'solicitud', telefono: TEL2, conversacion: 'zc-x', cuenta: 'cuenta-x' });
  const c = await control(r); assert.equal(c.conversacion, 'zc-dueno'); assert.equal(c.cuenta, 'cuenta-a');
  assert.equal((await fila(`select telefono from luna_privada.b1_solicitudes where modo = 'interno'`)).telefono, TEL);
});
await prueba('X', 89, 'Control final y apagado del propietario simultáneos (20 rondas) → nunca queda un envío autorizado tras el apagado', async () => {
  const rondas = [];
  for (let i = 0; i < 20; i++) {
    await b.reset(); await b.reloj(T); await dueno(); const r = await reservar();
    const [c] = await Promise.all([control(r), q(`select luna_privada.b3_desactivar($1, 'carrera')`, [A])]);
    const m = await op(r.mensaje);
    // Serializado: o el control ganó (la operación quedó retenida como incierta al apagar) o perdió (invalidada).
    assert.ok((c.ok && m.estado === 'incierto') || (!c.ok && m.estado === 'invalidado'), JSON.stringify({ c, estado: m.estado }));
    assert.equal((await cfg()).habilitada, false); rondas.push(c.ok ? 'control_primero' : 'apagado_primero');
  }
  return { rondas: rondas.reduce((o, x) => ({ ...o, [x]: (o[x] || 0) + 1 }), {}) };
});
await prueba('X', 90, 'Las funciones del propietario usan el mismo candado que el servicio', async () => {
  for (const f of ['luna_privada.b3_desactivar(uuid,text)', 'luna_privada.b3_autorizar(uuid,integer)', 'luna_privada.b3_registrar_destinatario(uuid,text,uuid)']) {
    assert.match((await fila('select pg_get_functiondef($1::regprocedure) d', [f])).d, /pg_advisory_xact_lock\(hashtextextended\(p_empresa::text, 2833\)\)/, f);
  }
});
} finally {
  await b.cerrar();
}

const fallidas = resultados.filter((r) => !r.ok);
const resumen = {
  etapa: '2.8.3-B.3.1', generado: new Date().toISOString(), duracion_ms: Date.now() - inicio,
  total: resultados.length, aprobadas: resultados.length - fallidas.length, fallidas: fallidas.length,
  por_grupo: Object.fromEntries(['A', 'B', 'C', 'D', 'E', 'X'].map((g) => [g, { total: resultados.filter((r) => r.grupo === g).length, fallidas: fallidas.filter((r) => r.grupo === g).length }])),
  conteo: { ...cuenta, llamadas_http_reales: llamadasReales, envios_reales: 0 },
  resultados,
};
mkdirSync('docs/evidencias/luna283b31', { recursive: true });
writeFileSync('docs/evidencias/luna283b31/pruebas-b31.json', JSON.stringify(resumen, null, 2) + '\n');
console.log(`\n${resumen.aprobadas}/${resumen.total} aprobadas · ${resumen.fallidas} fallidas · ${(resumen.duracion_ms / 1000).toFixed(0)} s · proveedor falso: ${cuenta.llamadas_proveedor_falso} llamadas · reales: ${llamadasReales}`);
process.exit(fallidas.length ? 1 : 0);
