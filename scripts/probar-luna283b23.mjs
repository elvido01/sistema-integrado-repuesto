// Etapa 2.8.3-B.2 + B.3 — PostgreSQL 17 real (aislado, temporal) + proveedor
// FALSO con el contrato oficial de Zernio. Ningún envío real; ningún dato real.
//   node scripts/probar-luna283b23.mjs
// Evidencia: docs/evidencias/luna283b23/*.json (sin datos personales).
//
// Grupos: A consentimiento estructurado · B adaptador y webhook · G sesiones
// internas · D destinatarios y aislamiento · F duplicados, concurrencia y
// estrés · K reclamaciones · J WhatsApp normal · L protección financiera.
// (M interfaz: scripts/luna283b23/probar-interfaz.mjs)
// Los 50 casos críticos del encargo llevan su número (critica).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { iniciarBanco, proveedorFalso, A, B, ADMIN_A, ADMIN_B, T, H, iso } from './luna27/banco.mjs';
import { ejecutarLote } from '../supabase/functions/_shared/seguimientoLuna.mjs';
import { datosBotonWebhook, procesarBotonWebhook, enviarZernio, cuerpoSolicitud } from '../supabase/functions/_shared/consentimientoBotones.mjs';
import { ejecutarPruebaInterna } from '../supabase/functions/_shared/pruebaInterna.mjs';

process.env.LUNA283_COMPAT = '0';
const MIN = 60000;
const OWNER = '1e100000-0000-0000-0000-0000000000a1';
const OTRO = '1e100000-0000-0000-0000-0000000000a2';
const VEND = '1e100000-0000-0000-0000-0000000000a3';
const TEL_DUENO = '8095550123';         // ficticio (banco aislado)
// 2.8.3-C cambia a propósito este contrato (la captura real solo nace de consentimiento_c): esta suite
// prueba la B.2/B.3 tal como se publicó; la combinación la cubre scripts/probar-luna283c.mjs.
const b = await iniciarBanco({ sin283c: true });
await b.modoCompat283b2(false);
const q = (s, a) => b.q(s, a);
const fila = async (s, a) => (await q(s, a)).rows[0];
const como = (u, sql, args) => b.comoUsuario(u, sql, args);

// ── Conteo (nada se oculta) ──────────────────────────────────────────────
const cuenta = { solicitudes_recibidas: 0, operaciones_correctas: 0, rechazos_previstos: 0, duplicados_evitados: 0, reservas: 0,
  transmisiones: 0, consentimientos_consumidos: 0, inciertos: 0, error_tecnico: 0, llamadas_proveedor_falso: 0, envios_reales: 0 };
async function rechaza(fn, patron) {
  let msg = null;
  try { await fn(); } catch (e) { msg = String(e.message); }
  if (msg === null) throw new Error('se esperaba un rechazo y la operación pasó');
  if (patron && !patron.test(msg)) throw new Error('rechazo con otro error: ' + msg);
  cuenta.rechazos_previstos++;
  return msg;
}
const lote = async (prov) => {
  const r = await ejecutarLote({ rpc: (n, a) => b.rpcServicio(n, a), envioReal: true, ms: 200,
    enviar: (x) => { cuenta.llamadas_proveedor_falso++; return prov.enviar(x); }, historial: (x) => prov.historial(x) });
  cuenta.transmisiones += r.conteo?.enviado ?? 0; cuenta.inciertos += r.conteo?.incierto ?? 0;
  return r;
};
const accion = (o, acc, datos = {}, u = ADMIN_A) => como(u, 'select public.luna27_accion($1, $2, $3::jsonb) r', [o, acc, JSON.stringify(datos)]);
const webhook = async (d) => { cuenta.solicitudes_recibidas++; const r = (await fila('select public.luna283b2_boton_webhook($1::jsonb) r', [JSON.stringify(d)])).r;
  if (r.resultado === 'duplicado') cuenta.duplicados_evitados++; if (r.resultado === 'rechazado') cuenta.rechazos_previstos++; return r; };
const cons = (id) => fila('select * from luna_privada.b1_consentimientos where id = $1', [id]);
const consDe = (sol) => fila('select * from luna_privada.b1_consentimientos where solicitud = $1', [sol]);
const permiso = (opp) => fila('select luna_privada.permiso_boton_estado_b2($1) r', [opp]).then((x) => x.r);
const intentos = (opp) => fila('select count(*)::int n from luna_privada.intentos_27 where oportunidad = $1', [opp]).then((x) => x.n);
const huella = async () => (await fila(`select md5(
   coalesce((select string_agg(f::text, '|' order by f.id) from facturas f), '') || coalesce((select string_agg(d::text, '|' order by d.id) from facturas_detalle d), '') ||
   coalesce((select string_agg(s::text, '|' order by s.producto) from t_stock s), '') || coalesce((select string_agg(v::text, '|' order by v.id) from devoluciones v), '') ||
   coalesce((select string_agg(p::text, '|' order by p.id) from productos p), '') || coalesce((select string_agg(k::text, '|' order by k.id) from luna_privada.vinculos_caja_28 k), '') ||
   coalesce((select string_agg(x::text, '|' order by x.empresa) from luna_privada.piloto_caja_283 x), '')) h`)).h;

/** Activa (SOLO en el banco) la captura y el envío real de solicitudes, que en producción impide un CHECK. */
async function real() {
  await q('alter table luna_privada.consentimiento_b1 drop constraint if exists consentimiento_b1_sin_real');
  await q('update luna_privada.consentimiento_b1 set captura_real = true, envio_real_solicitudes = true where empresa = $1', [A]);
}
/** Cotización real del banco + solicitud REAL enviada (proveedor falso) con su wamid. */
async function casoReal(o = {}) {
  await real();
  await b.reloj(T - H);
  const c = await b.caso({ tel: o.tel ?? '8095550100', consentimiento: false, ...(o.caso || {}) });
  await b.evaluar();
  const opp = await b.opp(c.ficha);
  const s = (await fila('select luna_privada.b1_crear_solicitud($1::jsonb) r', [JSON.stringify({ empresa: A, oportunidad: opp.id, modo: 'real' })])).r;
  const wamid = 'wamid.' + randomUUID();
  await fila('select luna_privada.b2_registrar_envio($1, $2::jsonb) r', [s.solicitud,
    JSON.stringify({ status: 200, body: { success: true, data: { messageId: wamid, conversationId: 'zc-' + c.n } } })]);
  await b.reloj(T);
  return { c, opp, s, wamid };
}
/** Pulsación auténtica: el webhook guarda el mensaje y llama a la base (como zernio-webhook). */
async function pulsar(x, op = 'si', cambios = {}, ms = T - 30 * MIN) {
  const bt = x.s.botones.find((y) => (y.opcion ?? y.op) === op) ?? x.s.botones[{ si: 0, no: 1, yo_aviso: 2 }[op]];
  const msg = await b.mensaje(A, cambios.chatMsg ?? x.c.chat, 'user', bt.titulo, ms, { tipo: 'text' });
  const d = { evento_id: 'zev-' + randomUUID(), cuenta: 'cuenta-a', zernio_conversacion: 'zc-' + x.c.n, chat: x.c.chat, mensaje_id: msg,
    telefono: '+1' + x.c.tel, interactive_type: 'button_reply', interactive_id: bt.ref, quoted_message_id: x.wamid, recibido: iso(ms), ...cambios };
  delete d.chatMsg;
  return { r: await webhook(d), d, msg };
}
/** Flujo comercial completo con permiso por botón: evaluar → aprobar → lote. */
async function aprobarYEnviar(x, prov = proveedorFalso()) {
  await b.permitirEnvio('aprobacion');
  await b.evaluar();
  const o = await b.opp(x.c.ficha);
  let ap = 'no';
  try { await accion(o.id, 'aprobar', { entrada: o.entrada?.huella }); ap = 'si'; } catch (e) { ap = e.message; }
  const r = await lote(prov);
  return { o, ap, prov, r };
}

// ── Prueba interna ───────────────────────────────────────────────────────
async function dueno({ autorizar = true, iniciar = true, ventana = true, registrar = true } = {}) {
  await q('insert into auth.users(id) values ($1), ($2), ($3) on conflict do nothing', [OWNER, OTRO, VEND]);
  await q(`insert into profiles(id, tenant_id, role, full_name) values ($1, $4, 'admin', 'Dueño (prueba)'), ($2, $4, 'admin', 'Otro admin'), ($3, $4, 'seller', 'Vendedor')
           on conflict (id) do update set tenant_id = excluded.tenant_id, role = excluded.role`, [OWNER, OTRO, VEND, A]);
  const chat = (await fila(`insert into sales_conversations(tenant_id, platform, customer_name, customer_phone, metadata)
     values ($1, 'whatsapp', 'Dueño (prueba)', $2, jsonb_build_object('source', 'zernio', 'zernio_conversation_id', 'zc-dueno', 'zernio_account_id', 'cuenta-a')) returning id`, [A, TEL_DUENO])).id;
  if (ventana) await b.mensaje(A, chat, 'user', 'hola (prueba interna)', T - 10 * MIN);
  if (registrar) await q('select luna_privada.b3_registrar_destinatario($1, $2, $3)', [A, TEL_DUENO, OWNER]);
  if (autorizar) await q('select luna_privada.b3_autorizar($1, 60)', [A]);
  if (iniciar) await lab(OWNER, 'iniciar');
  return { chat };
}
const lab = (u, acc, p = {}) => como(u, 'select public.luna283b3_laboratorio($1, $2::jsonb) r', [acc, JSON.stringify(p)]);
const srv = (acc, u = OWNER, p = {}) => fila('select public.luna283b3_servicio($1, $2, $3::jsonb) r', [acc, u, JSON.stringify(p)]).then((x) => x.r);
/** Proveedor falso con el contrato de Zernio (POST …/messages). */
function zernio(modo = 'ok') {
  const z = { llamadas: 0, async enviar({ clave }) {
    z.llamadas++; cuenta.llamadas_proveedor_falso++;
    if (modo === 'ok') return { status: 200, body: { success: true, data: { messageId: 'wamid.' + clave, conversationId: 'zc-dueno' } } };
    if (modo === 'sin_id') return { status: 200, body: { success: true, data: {} } };
    if (modo === 'timeout') return { status: null, timeout: true };
    if (modo === '502') return { status: 502, body: { error: 'platform_api_error' } };
    if (modo === '403') return { status: 403, body: { error: 'outside window' } };
    return { status: 500, body: {} };
  } };
  return z;
}
/** El MISMO protocolo de luna-prueba-interna (supabase/functions/_shared/pruebaInterna.mjs, B.3.1):
 *  reservar → control de ESA operación (datos canónicos) → enviar UNA vez → registrar. */
async function edge(accion_, u = OWNER, z = zernio()) {
  let enviado = null, resp = null;
  const r = await ejecutarPruebaInterna({ accion: accion_, servicio: (a, p) => srv(a, u, p),
    enviar: async (x) => { enviado = x; resp = await z.enviar(x); return resp; } });
  if (r.estado === 'enviado') cuenta.transmisiones++; if (r.estado === 'incierto') cuenta.inciertos++;
  return { ...r, reserva: enviado, wamid: resp?.body?.data?.messageId, llamadas: z.llamadas };
}
/** Una operación identificada (B.3.1): los tres datos que exige el control. */
const idOp = (r) => ({ mensaje: r.mensaje, sesion: r.sesion, clave: r.clave });
/** Ciclo completo sin transporte (reservar → control → registrar con un 200 ficticio). */
async function ciclo(tipo = 'solicitud', u = OWNER) {
  const r = await srv('reservar', u, { tipo }); if (!r.ok) return r;
  const c = await srv('control', u, idOp(r)); if (!c.ok) return c;
  await srv('registrar', u, { ...idOp(r), respuesta: { status: 200, body: { success: true, data: { messageId: 'wamid.' + r.clave, conversationId: c.conversacion } } } });
  return r;
}
/** Pulsación del dueño a la solicitud interna enviada. */
async function pulsarInterno(e, op = 'si', cambios = {}, ms = T + MIN) {
  const chat = (await fila(`select id from sales_conversations where metadata->>'zernio_conversation_id' = 'zc-dueno' and tenant_id = $1`, [A])).id;
  const i = { si: 0, no: 1, yo_aviso: 2 }[op];
  const msg = await b.mensaje(A, chat, 'user', e.reserva.botones[i].titulo, ms);
  return webhook({ evento_id: 'zev-' + randomUUID(), cuenta: 'cuenta-a', zernio_conversacion: 'zc-dueno', chat, mensaje_id: msg, telefono: '+1' + TEL_DUENO,
    interactive_type: 'button_reply', interactive_id: e.reserva.botones[i].ref, quoted_message_id: e.wamid, recibido: iso(ms), ...cambios });
}

// ── Registro ─────────────────────────────────────────────────────────────
const resultados = [];
const inicio = Date.now();
async function prueba(grupo, id, nombre, fn, { sinReset = false, critica = null } = {}) {
  if (!sinReset) {
    await b.modoCompat283(false); await b.reset(); await b.usarPrecioDeProduccion(); await b.modoCompat283b2(false);
    await q(`update zernio_cuentas set activo = true;
             update luna_privada.consentimiento_b1 set captura_real = false, envio_real_solicitudes = false;
             alter table luna_privada.consentimiento_b1 drop constraint if exists consentimiento_b1_sin_real;
             alter table luna_privada.consentimiento_b1 add constraint consentimiento_b1_sin_real check (not envio_real_solicitudes and not captura_real)`);
  }
  const t0 = Date.now();
  try {
    const detalle = await fn();
    cuenta.operaciones_correctas++;
    resultados.push({ grupo, id, nombre, critica, ok: true, ms: Date.now() - t0, detalle: detalle ?? null });
    console.log(`✔ ${grupo}${String(id).padStart(2, '0')} ${nombre}`);
  } catch (e) {
    cuenta.error_tecnico++;
    resultados.push({ grupo, id, nombre, critica, ok: false, ms: Date.now() - t0, error: String(e.message).slice(0, 400) });
    console.log(`✘ ${grupo}${String(id).padStart(2, '0')} ${nombre}: ${e.message}`);
  }
}

try {
// ═════════════════════════════════════════════════════════════════════════
// A. Consentimiento estructurado (32)
// ═════════════════════════════════════════════════════════════════════════
let n = 0;
await prueba('A', ++n, 'Nota manual (luna27_accion «consentimiento») → retirada; 0 reservas, 0 envíos', async () => {
  await b.permitirEnvio('aprobacion'); const c = await b.caso({ consentimiento: false }); await b.evaluar(); const o = await b.opp(c.ficha);
  await rechaza(() => accion(o.id, 'consentimiento', { fuente: 'Nota manual de prueba' }), /Retirado en la 2\.8\.3-B\.2/);
  const prov = proveedorFalso(); await lote(prov);
  assert.equal(prov.envios, 0); assert.equal(await intentos(o.id), 0);
}, { critica: 1 });
await prueba('A', ++n, 'Aprobación humana con consentimiento ESCRITO (sin botón) → no se aprueba ni se envía', async () => {
  await b.permitirEnvio('aprobacion'); const c = await b.caso(); await b.evaluar(); const o = await b.opp(c.ficha);
  assert.equal(o.motivo, 'sin_consentimiento');
  await rechaza(() => accion(o.id, 'aprobar', { entrada: o.entrada?.huella }), /No se puede aprobar/);
  const prov = proveedorFalso(); await lote(prov); assert.equal(prov.envios, 0);
}, { critica: 2 });
await prueba('A', ++n, 'Botón positivo válido → permiso, evaluación apta, aprobación, UN envío y permiso consumido', async () => {
  const x = await casoReal(); const { r } = await pulsar(x); assert.equal(r.resultado, 'aceptado');
  const e = await aprobarYEnviar(x);
  assert.equal(e.ap, 'si'); assert.equal(e.prov.envios, 1);
  const c = await consDe(x.s.solicitud); assert.equal(c.estado, 'consumido'); cuenta.consentimientos_consumidos++;
  return { estado: e.o.estado, motivo: e.o.motivo };
}, { critica: 4 });
await prueba('A', ++n, 'Botón negativo → sin permiso; 0 envíos', async () => {
  const x = await casoReal(); await pulsar(x, 'no'); const e = await aprobarYEnviar(x); assert.equal(e.prov.envios, 0);
}, { critica: 5 });
await prueba('A', ++n, '«Yo les aviso» → sin permiso; 0 envíos', async () => {
  const x = await casoReal(); await pulsar(x, 'yo_aviso'); const e = await aprobarYEnviar(x); assert.equal(e.prov.envios, 0);
}, { critica: 6 });
await prueba('A', ++n, 'Texto libre idéntico al botón → no hay permiso estructurado; 0 envíos', async () => {
  const x = await casoReal(); await b.mensaje(A, x.c.chat, 'user', 'Sí, escríbanme', T - 30 * MIN);
  const e = await aprobarYEnviar(x); assert.equal(e.prov.envios, 0);
  assert.equal((await fila('select count(*)::int n from luna_privada.b1_consentimientos')).n, 0);
}, { critica: 3 });
await prueba('A', ++n, 'Positivo y luego negativo (misma solicitud) → prevalece la negativa; 0 envíos', async () => {
  const x = await casoReal(); await pulsar(x, 'si', {}, T - 40 * MIN); await pulsar(x, 'no', {}, T - 35 * MIN);
  assert.equal((await consDe(x.s.solicitud)).estado, 'rechazado'); assert.equal((await aprobarYEnviar(x)).prov.envios, 0);
}, { critica: 16 });
await prueba('A', ++n, 'Negativo y luego llega un positivo antiguo → se mantiene la negativa', async () => {
  const x = await casoReal(); await pulsar(x, 'no', {}, T - 35 * MIN); const { r } = await pulsar(x, 'si', {}, T - 40 * MIN);
  assert.notEqual(r.resultado, 'aceptado'); assert.equal((await consDe(x.s.solicitud)).estado, 'rechazado');
}, { critica: 17 });
await prueba('A', ++n, 'Revocación durante la reserva → el último control cancela; 0 envíos', async () => {
  const x = await casoReal(); await pulsar(x); await b.permitirEnvio('aprobacion'); await b.evaluar(); const o = await b.opp(x.c.ficha);
  await accion(o.id, 'aprobar', { entrada: o.entrada?.huella });
  const res = await b.rpcServicio('luna27_reservar', { p_oportunidad: o.id }); assert.ok(res?.intento); cuenta.reservas++;
  await b.mensaje(A, x.c.chat, 'user', 'No me escriban más', T - 5 * MIN);
  await fila(`select luna_privada.b1_procesar_evento($1::jsonb) r`, [JSON.stringify({ evento_id: 'txt-' + randomUUID(), modo: 'real', cuenta: 'cuenta-a',
    canal: 'whatsapp', telefono: x.c.tel, chat: x.c.chat, texto: 'No me escriban más', tipo: 'text', recibido: iso(T - 5 * MIN) })]);
  const prep = await b.rpcServicio('luna27_preparar', { p_intento: res.intento });
  assert.equal(prep.ok, false);
  const prov = proveedorFalso(); await lote(prov); assert.equal(prov.envios, 0);
}, { critica: 18 });
await prueba('A', ++n, 'Compra (vínculo de caja) durante la reserva → 0 envíos', async () => {
  const x = await casoReal(); await pulsar(x); await b.permitirEnvio('aprobacion'); await b.evaluar(); const o = await b.opp(x.c.ficha);
  await accion(o.id, 'aprobar', { entrada: o.entrada?.huella });
  const res = await b.rpcServicio('luna27_reservar', { p_oportunidad: o.id });
  await q(`insert into luna_privada.vinculos_caja_28(empresa, oportunidad, usuario, estado, creado) values ($1, $2, $3, 'seleccionada', $4)`, [A, o.id, ADMIN_A, iso(T)])
    .catch(async () => q(`update luna_privada.oportunidades_27 set resultado = 'compro', estado = 'descartado' where id = $1`, [o.id]));
  const prep = await b.rpcServicio('luna27_preparar', { p_intento: res.intento }); assert.equal(prep.ok, false);
  const prov = proveedorFalso(); await lote(prov); assert.equal(prov.envios, 0);
}, { critica: 19 });
await prueba('A', ++n, 'Intervención de un vendedor después del botón → no apto', async () => {
  const x = await casoReal(); await pulsar(x); await b.mensaje(A, x.c.chat, 'agent', 'Hola, soy el vendedor', T - 20 * MIN);
  assert.equal((await permiso(x.opp.id)).motivo, 'intervencion_vendedor'); assert.equal((await aprobarYEnviar(x)).prov.envios, 0);
}, { critica: 20 });
await prueba('A', ++n, 'Mensaje adicional del cliente después del botón → suspende', async () => {
  const x = await casoReal(); await pulsar(x); await b.mensaje(A, x.c.chat, 'user', 'una pregunta más', T - 20 * MIN);
  assert.equal((await permiso(x.opp.id)).motivo, 'mensaje_posterior_al_permiso'); assert.equal((await aprobarYEnviar(x)).prov.envios, 0);
}, { critica: 21 });
await prueba('A', ++n, 'Consentimiento usado dos veces → un solo envío', async () => {
  const x = await casoReal(); await pulsar(x); const e = await aprobarYEnviar(x); assert.equal(e.prov.envios, 1);
  const prov = proveedorFalso(); await lote(prov); await lote(prov); assert.equal(prov.envios, 0);
  assert.equal((await permiso(x.opp.id)).motivo, 'permiso_consumido');
}, { critica: 22 });
await prueba('A', ++n, 'Consentimiento SIMULADO no sirve en el flujo real', async () => {
  const c = await b.caso({ consentimiento: false }); await b.evaluar(); const o = await b.opp(c.ficha);
  const s = (await fila('select luna_privada.b1_crear_solicitud($1::jsonb) r', [JSON.stringify({ empresa: A, oportunidad: o.id })])).r;
  await fila('select luna_privada.b1_procesar_evento($1::jsonb) r', [JSON.stringify({ evento_id: 's-' + randomUUID(), modo: 'simulacion', empresa: A, cuenta: 'cuenta-a',
    canal: 'whatsapp', telefono: c.tel, chat: c.chat, interactive_type: 'button_reply', interactive_id: s.botones[0].ref, quoted_message_id: s.mensaje_proveedor_id, recibido: iso(T + MIN) })]);
  assert.equal((await fila(`select count(*)::int n from luna_privada.b1_consentimientos where estado = 'vigente'`)).n, 1);
  assert.equal((await permiso(o.id)).motivo, 'sin_permiso_boton');
}, { critica: 23 });
await prueba('A', ++n, 'Consentimiento VENCIDO → no se envía', async () => {
  const x = await casoReal(); await pulsar(x); await b.reloj(T + 8 * 24 * H);
  assert.match((await permiso(x.opp.id)).motivo, /vencido/);
});
await prueba('A', ++n, 'Cambio de destinatario de la cotización → no se envía', async () => {
  const x = await casoReal(); await pulsar(x); await q(`update luna_privada.oportunidades_27 set telefono = '8095557777' where id = $1`, [x.opp.id]);
  assert.equal((await permiso(x.opp.id)).motivo, 'otro_destinatario');
});
await prueba('A', ++n, 'Cambio de producto → nueva evaluación; el permiso anterior no se reutiliza', async () => {
  const x = await casoReal(); await pulsar(x);
  const p = (await fila(`insert into productos(tenant_id, descripcion) values ($1, 'Otra pieza') returning id`, [A])).id;
  await q('update luna_privada.oportunidades_27 set producto_id = $2 where id = $1', [x.opp.id, p]);
  assert.equal((await permiso(x.opp.id)).motivo, 'cambio_de_producto');
});
await prueba('A', ++n, 'Imagen después del consentimiento → suspende', async () => {
  const x = await casoReal(); await pulsar(x); await b.mensaje(A, x.c.chat, 'user', '📷 Imagen', T - 20 * MIN, { tipo: 'image' });
  assert.equal((await permiso(x.opp.id)).motivo, 'mensaje_posterior_al_permiso');
}, { critica: 43 });
await prueba('A', ++n, 'Audio después del consentimiento → suspende', async () => {
  const x = await casoReal(); await pulsar(x); await b.mensaje(A, x.c.chat, 'user', '🎤 hola', T - 20 * MIN, { tipo: 'audio' });
  assert.equal((await permiso(x.opp.id)).motivo, 'mensaje_posterior_al_permiso');
}, { critica: 44 });
await prueba('A', ++n, 'Botón positivo → «Ya compré» → bloqueo', async () => {
  const x = await casoReal(); await pulsar(x); await b.mensaje(A, x.c.chat, 'user', 'Ya compré', T - 20 * MIN);
  assert.ok((await permiso(x.opp.id)).motivo); assert.equal((await aprobarYEnviar(x)).prov.envios, 0);
});
await prueba('A', ++n, 'Cliente que ya compró (antes de pedir permiso) → no se pide', async () => {
  const c = await b.caso({ consentimiento: false }); await b.evaluar(); const o = await b.opp(c.ficha);
  await q(`update luna_privada.oportunidades_27 set resultado = 'compro' where id = $1`, [o.id]);
  assert.equal((await fila('select luna_privada.b1_puede_solicitar($1) r', [o.id])).r, 'ya_compro');
}, { critica: 42 });
await prueba('A', ++n, 'Consentimiento histórico (manual, general o antiguo) sin botón → no habilita', async () => {
  const c = await b.caso(); await q(`insert into luna_privada.consentimientos_27(empresa, telefono, alcance, fuente, fuente_tipo, registrado)
    values ($1, $2, 'general', 'Antiguo', 'manual', $3)`, [A, c.tel, iso(T - 300 * 24 * H)]);
  await b.evaluar(); assert.equal((await b.opp(c.ficha)).motivo, 'sin_consentimiento');
});
await prueba('A', ++n, 'consentimiento_auto encendido (por SQL) tampoco autoriza: queda sugerido', async () => {
  await q('update luna_privada.config_27 set consentimiento_auto = true'); const c = await b.caso({ consentimiento: false });
  await b.mensaje(A, c.chat, 'agent', '¿Le podemos escribir más adelante?', T - 19 * H); await b.mensaje(A, c.chat, 'user', 'Sí, escríbame', T - 18.5 * H);
  await b.evaluar(); const o = await b.opp(c.ficha); assert.notEqual(o.motivo, 'apto'); assert.equal(await intentos(o.id), 0);
});
await prueba('A', ++n, 'luna27_reservar llamada DIRECTO sin permiso → no reserva', async () => {
  await b.permitirEnvio('automatico'); const c = await b.caso(); await b.evaluar(); const o = await b.opp(c.ficha);
  const r = await b.rpcServicio('luna27_reservar', { p_oportunidad: o.id }); assert.equal(r?.intento ?? null, null); assert.equal(await intentos(o.id), 0);
});
await prueba('A', ++n, 'Insertar un intento DIRECTO en la base sin permiso → el disparador lo impide', async () => {
  const c = await b.caso(); await b.evaluar(); const o = await b.opp(c.ficha);
  await rechaza(() => q(`insert into luna_privada.intentos_27(empresa, oportunidad, precio_msg, chat, telefono, texto) values ($1, $2, $3, $4, $5, 'x')`,
    [A, o.id, c.precioMsg, c.chat, c.tel]), /Sin permiso por botón/);
});
await prueba('A', ++n, 'Pasar un intento a «transmitiendo» sin permiso reservado → el disparador lo impide', async () => {
  const x = await casoReal(); await pulsar(x);
  await q(`insert into luna_privada.intentos_27(empresa, oportunidad, precio_msg, chat, telefono, texto) values ($1, $2, $3, $4, $5, 'x')`, [A, x.opp.id, x.c.precioMsg, x.c.chat, x.c.tel]);
  await q(`update luna_privada.b1_consentimientos set estado = 'revocado' where solicitud = $1`, [x.s.solicitud]);
  await rechaza(() => q(`update luna_privada.intentos_27 set estado = 'transmitiendo' where oportunidad = $1`, [x.opp.id]), /no se transmite/);
});
await prueba('A', ++n, 'Reserva cancelada antes de transmitir → el permiso se libera si sigue siendo legítimo', async () => {
  const x = await casoReal(); await pulsar(x);
  await q(`insert into luna_privada.intentos_27(empresa, oportunidad, precio_msg, chat, telefono, texto) values ($1, $2, $3, $4, $5, 'x')`, [A, x.opp.id, x.c.precioMsg, x.c.chat, x.c.tel]);
  assert.equal((await consDe(x.s.solicitud)).estado, 'reservado');
  await q(`update luna_privada.intentos_27 set estado = 'cancelado' where oportunidad = $1`, [x.opp.id]);
  const c = await consDe(x.s.solicitud); assert.equal(c.estado, 'vigente'); assert.equal(c.intento, null);
});
await prueba('A', ++n, 'Proveedor rechaza (definitivo) → permiso cancelado, no reutilizable', async () => {
  const x = await casoReal(); await pulsar(x); const e = await aprobarYEnviar(x, proveedorFalso('rechazo'));
  assert.equal(e.prov.envios, 1); assert.equal((await consDe(x.s.solicitud)).estado, 'cancelado');
});
await prueba('A', ++n, 'Éxito sin identificador → INCIERTO; el permiso no se reutiliza ni se reenvía', async () => {
  const x = await casoReal(); await pulsar(x); const e = await aprobarYEnviar(x, proveedorFalso('sin_id'));
  assert.equal(e.prov.envios, 1); assert.equal((await consDe(x.s.solicitud)).estado, 'incierto');
  const prov = proveedorFalso(); await lote(prov); assert.equal(prov.envios, 0);
}, { critica: 32 });
await prueba('A', ++n, 'Timeout después de enviar → INCIERTO; cero reintentos', async () => {
  const x = await casoReal(); await pulsar(x); const prov = proveedorFalso('colgado');
  await b.permitirEnvio('aprobacion'); await b.evaluar(); const o = await b.opp(x.c.ficha); await accion(o.id, 'aprobar', { entrada: o.entrada?.huella });
  await lote(prov); assert.equal(prov.envios, 1);
  const p2 = proveedorFalso(); await lote(p2); assert.equal(p2.envios, 0);
  assert.ok(['incierto', 'reservado'].includes((await consDe(x.s.solicitud)).estado));
}, { critica: 33 });
await prueba('A', ++n, 'Evento sin la solicitud original (cita ausente) → rechazado', async () => {
  const x = await casoReal(); const { r } = await pulsar(x, 'si', { quoted_message_id: null }); assert.equal(r.motivo, 'sin_referencia_al_mensaje_original');
}, { critica: 7 });
await prueba('A', ++n, '«Revocar» en la bandeja revoca el permiso por botón (aunque esté reservado) y no se libera', async () => {
  const x = await casoReal(); await pulsar(x);
  await q(`insert into luna_privada.intentos_27(empresa, oportunidad, precio_msg, chat, telefono, texto) values ($1, $2, $3, $4, $5, 'x')`, [A, x.opp.id, x.c.precioMsg, x.c.chat, x.c.tel]);
  await accion(x.opp.id, 'revocar_consentimiento', { motivo: 'prueba' });
  assert.equal((await consDe(x.s.solicitud)).estado, 'revocado'); assert.equal((await aprobarYEnviar(x)).prov.envios, 0);
});
await prueba('A', ++n, '«Excluir» en la bandeja revoca el permiso por botón', async () => {
  const x = await casoReal(); await pulsar(x); await accion(x.opp.id, 'excluir', { motivo: 'prueba' });
  assert.equal((await consDe(x.s.solicitud)).estado, 'revocado');
});
await prueba('A', ++n, '«No» a OTRA solicitud del mismo cliente después del «Sí» → el «Sí» anterior queda suspendido', async () => {
  const x = await casoReal(); await pulsar(x, 'si', {}, T - 50 * MIN);
  // Otra solicitud del mismo cliente, respondida con «No» (registrada como evento verificado).
  const msg = await b.mensaje(A, x.c.chat, 'user', 'No, gracias', T - 30 * MIN);
  const s2 = (await fila(`insert into luna_privada.b1_solicitudes(empresa, oportunidad, telefono, cuenta_proveedor, canal, texto, version_texto, modo, estado, creada, vence)
     values ($1, gen_random_uuid(), $2, 'cuenta-a', 'whatsapp', 'x', 'B1-v1', 'real', 'respondida', $3, $4) returning id`, [A, x.c.tel, iso(T - 45 * MIN), iso(T + 23 * H)])).id;
  await q(`insert into luna_privada.b1_consentimientos(empresa, solicitud, oportunidad, telefono, chat, cuenta_proveedor, canal, opcion, estado, modo, alcance, respondido_en, recibido_en, evidencia, mensaje_boton)
     values ($1, $2, gen_random_uuid(), $3, $4, 'cuenta-a', 'whatsapp', 'no', 'rechazado', 'real', '{}', $5, $5, '{}', $6)`, [A, s2, x.c.tel, x.c.chat, iso(T - 30 * MIN), msg]);
  assert.equal((await permiso(x.opp.id)).motivo, 'mensaje_posterior_al_permiso');
  assert.equal((await aprobarYEnviar(x)).prov.envios, 0);
});
await prueba('A', ++n, 'Reserva omitida por «on conflict do nothing» → el permiso NO queda atado a un intento inexistente', async () => {
  const x = await casoReal(); await pulsar(x);
  const i1 = (await fila(`insert into luna_privada.intentos_27(empresa, oportunidad, precio_msg, chat, telefono, texto) values ($1, $2, $3, $4, $5, 'x') returning id`, [A, x.opp.id, x.c.precioMsg, x.c.chat, x.c.tel])).id;
  await q(`insert into luna_privada.intentos_27(empresa, oportunidad, precio_msg, chat, telefono, texto) values ($1, $2, $3, $4, $5, 'x') on conflict do nothing`, [A, x.opp.id, x.c.precioMsg, x.c.chat, x.c.tel]);
  const c = await consDe(x.s.solicitud); assert.equal(c.intento, i1); assert.equal(c.estado, 'reservado');
});
await prueba('A', ++n, 'Producto agotado → no apto aunque haya permiso', async () => {
  const p = (await fila(`insert into productos(tenant_id, descripcion) values ($1, 'Pieza agotada') returning id`, [A])).id;
  await q('insert into t_stock values ($1, 0)', [p]);
  const x = await casoReal({ caso: { productoId: p } }); await pulsar(x);
  await q('update luna_privada.oportunidades_27 set producto_id = $2 where id = $1', [x.opp.id, p]);
  await b.evaluar(); const o = await b.opp(x.c.ficha); assert.notEqual(o.decision, 'apto');
}, { critica: 39 });

// ═════════════════════════════════════════════════════════════════════════
// B. Adaptador y webhook (32)
// ═════════════════════════════════════════════════════════════════════════
n = 0;
const ev0 = (meta = {}, extra = {}) => ({ id: 'zev-1', event: 'message.received',
  message: { platform: 'whatsapp', direction: 'incoming', text: 'Sí, escríbanme', sentAt: iso(T), sender: { phoneNumber: '+18095550100' } },
  account: { id: 'cuenta-a' }, conversation: { id: 'zc-1' }, metadata: { interactiveType: 'button_reply', interactiveId: 'lc1.x', quotedMessageId: 'wamid.1', ...meta }, ...extra });
await prueba('B', ++n, 'datosBotonWebhook: forma documentada → todos los campos', async () => {
  const d = datosBotonWebhook(ev0({ quotedMessage: { messageId: 'zm-1', platformMessageId: 'wamid.P' } }), { chat: 'c1', mensajeId: 'm1' });
  assert.deepEqual([d.evento_id, d.cuenta, d.zernio_conversacion, d.telefono, d.interactive_id, d.quoted_message_id, d.quoted_platform_id, d.quoted_zernio_id, d.chat, d.mensaje_id],
    ['zev-1', 'cuenta-a', 'zc-1', '+18095550100', 'lc1.x', 'wamid.1', 'wamid.P', 'zm-1', 'c1', 'm1']);
}, { sinReset: true });
for (const [nombre, ev] of [['test de Zernio', { ...ev0(), test: true }], ['message.sent', { ...ev0(), event: 'message.sent' }],
  ['Instagram', { ...ev0(), message: { ...ev0().message, platform: 'instagram' } }], ['texto normal', ev0({ interactiveType: undefined, interactiveId: undefined })],
  ['list_reply', ev0({ interactiveType: 'list_reply' })], ['botón de plantilla (buttonPayload)', ev0({ interactiveType: undefined, interactiveId: undefined, buttonPayload: 'x' })],
  ['saliente', { ...ev0(), message: { ...ev0().message, direction: 'outgoing' } }]]) {
  await prueba('B', ++n, `datosBotonWebhook ignora: ${nombre}`, async () => { assert.equal(datosBotonWebhook(ev), null); }, { sinReset: true });
}
await prueba('B', ++n, 'procesarBotonWebhook: si no es botón NO llama a la base (cero demora para mensajes normales)', async () => {
  let llamadas = 0; const r = await procesarBotonWebhook(async () => { llamadas++; return {}; }, ev0({ interactiveType: undefined }), {});
  assert.equal(r, false); assert.equal(llamadas, 0);
}, { sinReset: true });
await prueba('B', ++n, 'procesarBotonWebhook: si la base falla → false (flujo normal), nunca otorga', async () => {
  const avisos = []; const r = await procesarBotonWebhook(async () => { throw new Error('caída'); }, ev0(), {}, (m) => avisos.push(m));
  assert.equal(r, false); assert.equal(avisos.length, 1);
}, { sinReset: true });
await prueba('B', ++n, 'Cita por quotedMessage.platformMessageId (wamid guardado) → aceptado', async () => {
  const x = await casoReal(); const { r } = await pulsar(x, 'si', { quoted_message_id: 'wamid.otro', quoted_platform_id: x.wamid }); assert.equal(r.resultado, 'aceptado');
});
await prueba('B', ++n, 'Cita SOLO por el id interno de Zernio (sin wamid) → no basta: se exige el wamid enviado', async () => {
  const x = await casoReal(); const { r } = await pulsar(x, 'si', { quoted_message_id: null, quoted_zernio_id: 'zm-9' }); assert.equal(r.resultado, 'rechazado');
});
await prueba('B', ++n, 'Metadata dentro de message.metadata (no en la raíz) → la pulsación igual se detecta', async () => {
  const ev = { id: 'e', event: 'message.received', metadata: { otra: 1 }, account: { id: 'a' }, conversation: { id: 'c' },
    message: { platform: 'whatsapp', sender: { phoneNumber: '+18095550100' }, metadata: { interactiveType: 'button_reply', interactiveId: 'lc1.z' } } };
  assert.equal(datosBotonWebhook(ev).interactive_id, 'lc1.z');
}, { sinReset: true });
await prueba('B', ++n, 'Sin clave de Zernio: resultado FALLIDO (nada salió), no incierto', async () => {
  const r = await enviarZernio({ conversacion: 'x', cuenta: 'y', texto: 't', clave: 'k' });
  assert.equal((await fila('select luna_privada.b2_clasificar_envio($1::jsonb) r', [JSON.stringify(r)])).r.estado, 'fallido');
  const ef = readFileSync('supabase/functions/luna-prueba-interna/index.ts', 'utf8'); assert.match(ef, /sin_clave_zernio/);
}, { sinReset: true });
await prueba('B', ++n, 'Webhook: la empresa sale de la cuenta conectada (no del cuerpo)', async () => {
  const x = await casoReal(); const { r } = await pulsar(x, 'si', { cuenta: 'cuenta-b' }); assert.notEqual(r.resultado, 'aceptado');
}, { critica: 9 });
await prueba('B', ++n, 'Botón ajeno (no es de Luna) → NO interceptado (sigue el flujo normal)', async () => {
  const r = await webhook({ evento_id: 'z1', cuenta: 'cuenta-a', interactive_type: 'button_reply', interactive_id: 'otro-sistema-123' });
  assert.equal(r.interceptado, false);
});
await prueba('B', ++n, 'Botón de Luna rechazado (p. ej. reenviado) → SÍ interceptado: el agente no lo contesta', async () => {
  const x = await casoReal(); const { r } = await pulsar(x, 'si', { reenviado: true }); assert.equal(r.interceptado, true); assert.equal(r.resultado, 'rechazado');
});
await prueba('B', ++n, 'Mensaje que no es de esa conversación → sin_mensaje_verificado / rechazado', async () => {
  const x = await casoReal(); const otro = await b.caso({ tel: '8095550101', consentimiento: false });
  const msg = await b.mensaje(A, otro.chat, 'user', 'Sí, escríbanme', T - 30 * MIN);
  const { r } = await pulsar(x, 'si', { mensaje_id: msg }); assert.equal(r.resultado, 'rechazado');
});
await prueba('B', ++n, 'La pulsación verificada NO cuenta como respuesta posterior; el resto sí', async () => {
  const x = await casoReal(); const { msg } = await pulsar(x);
  const rp = (await fila('select luna_privada.respuesta_posterior_283($1, $2, $3, $4) r', [A, x.c.tel, x.c.chat, iso(T - 20 * H)])).r;
  assert.equal(rp.hay, false);
  await b.mensaje(A, x.c.chat, 'user', 'otra cosa', T - 10 * MIN);
  assert.equal((await fila('select luna_privada.respuesta_posterior_283($1, $2, $3, $4) r', [A, x.c.tel, x.c.chat, iso(T - 20 * H)])).r.hay, true);
  return { boton: msg };
});
await prueba('B', ++n, 'Una pulsación RECHAZADA sí cuenta como mensaje del cliente (no se excluye)', async () => {
  const x = await casoReal(); await pulsar(x, 'si', { reenviado: true });
  assert.equal((await fila('select luna_privada.respuesta_posterior_283($1, $2, $3, $4) r', [A, x.c.tel, x.c.chat, iso(T - 20 * H)])).r.hay, true);
});
await prueba('B', ++n, 'Envío: enviarZernio arma POST …/messages con buttons e Idempotency-Key', async () => {
  let pedido;
  const r = await enviarZernio({ apiKey: 'k', conversacion: 'zc 1', cuenta: 'cuenta-a', texto: 'PRUEBA', clave: 'clave-1',
    botones: [{ titulo: 'Sí, escríbanme', ref: 'lc1.a' }, { titulo: 'No, gracias', ref: 'lc1.b' }],
    fetchImpl: async (url, init) => { pedido = { url, init }; return new Response(JSON.stringify({ success: true, data: { messageId: 'wamid.X' } }), { status: 200 }); } });
  assert.equal(pedido.url, 'https://zernio.com/api/v1/inbox/conversations/zc%201/messages');
  assert.equal(pedido.init.headers['Idempotency-Key'], 'clave-1');
  const body = JSON.parse(pedido.init.body); assert.equal(body.buttons.length, 2); assert.equal(body.buttons[0].payload, 'lc1.a'); assert.equal(body.accountId, 'cuenta-a');
  assert.equal(r.status, 200);
}, { sinReset: true });
await prueba('B', ++n, 'Envío: sin clave de Zernio no llama a la red', async () => {
  let llamado = false; const r = await enviarZernio({ conversacion: 'x', cuenta: 'y', texto: 't', clave: 'k', fetchImpl: async () => { llamado = true; } });
  assert.equal(r.error, 'sin_clave'); assert.equal(llamado, false);
}, { sinReset: true });
await prueba('B', ++n, 'Envío: proveedor desconectado (la red falla) → timeout = INCIERTO', async () => {
  const r = await enviarZernio({ apiKey: 'k', conversacion: 'x', cuenta: 'y', texto: 't', clave: 'k', fetchImpl: async () => { throw new TypeError('fetch failed'); } });
  assert.equal(r.timeout, true);
  assert.equal((await fila('select luna_privada.b2_clasificar_envio($1::jsonb) r', [JSON.stringify(r)])).r.estado, 'incierto');
}, { sinReset: true, critica: 35 });
for (const [resp, esperado] of [[{ status: 200, body: { success: true, data: { messageId: 'wamid.1' } } }, 'enviado'], [{ status: 200, body: { success: true, data: {} } }, 'incierto'],
  [{ status: 200, body: { success: false, data: { messageId: 'w' } } }, 'incierto'], [{ status: 409, body: {} }, 'incierto'], [{ status: 500 }, 'incierto'],
  [{ status: 502 }, 'incierto'], [{ status: 400 }, 'fallido'], [{ status: 403 }, 'fallido'], [{ status: 422 }, 'fallido'], [{ status: 429 }, 'fallido']]) {
  await prueba('B', ++n, `Clasificación del envío: HTTP ${resp.status}${resp.body?.data?.messageId ? ' con id' : ''} → ${esperado}`, async () => {
    assert.equal((await fila('select luna_privada.b2_clasificar_envio($1::jsonb) r', [JSON.stringify(resp)])).r.estado, esperado);
  }, { sinReset: true });
}
await prueba('B', ++n, 'b2_registrar_envio guarda el wamid y no se reescribe; fallido cancela la solicitud', async () => {
  const x = await casoReal(); const s = await fila('select * from luna_privada.b1_solicitudes where id = $1', [x.s.solicitud]);
  assert.equal(s.mensaje_proveedor_id, x.wamid); assert.equal(s.envio_estado, 'enviado'); assert.equal(s.estado, 'enviada');
  const r = (await fila('select luna_privada.b2_registrar_envio($1, $2::jsonb) r', [x.s.solicitud, JSON.stringify({ status: 400 })])).r;
  assert.equal(r.repetido, true);
});
await prueba('B', ++n, 'zernio-webhook: el agente NO se despierta con una pulsación de Luna; el resto igual', async () => {
  const w = readFileSync('supabase/functions/zernio-webhook/index.ts', 'utf8');
  assert.match(w, /if \(entrante && nuevoId && !enEspera && !botonLuna\)/);
  assert.match(w, /procesarBotonWebhook/); assert.equal((w.match(/luna283b2_boton_webhook|procesarBotonWebhook\(/g) || []).length, 1);
}, { sinReset: true });

// ═════════════════════════════════════════════════════════════════════════
// G. Sesiones internas (27)
// ═════════════════════════════════════════════════════════════════════════
n = 0;
await prueba('G', ++n, 'Prueba interna DESACTIVADA de fábrica: no se puede iniciar', async () => {
  await dueno({ autorizar: false, iniciar: false });
  await rechaza(() => lab(OWNER, 'iniciar'), /desactivada/);
}, { critica: 26 });
await prueba('G', ++n, 'Número del propietario NO configurado → no se puede autorizar ni iniciar', async () => {
  await dueno({ registrar: false, autorizar: false, iniciar: false });
  await rechaza(() => q('select luna_privada.b3_autorizar($1, 60)', [A]), /Falta registrar el destinatario/);
  const e = await lab(OWNER, 'estado'); assert.equal(e.destinatario.configurado, false);
}, { critica: 27 });
await prueba('G', ++n, 'Sesión normal: autorizada, dueño, ventana abierta → abre 30 min, 5 mensajes', async () => {
  await dueno(); const e = await lab(OWNER, 'estado');
  assert.equal(e.sesion.estado, 'abierta'); assert.equal(new Date(e.sesion.vence) - new Date(e.sesion.creada), 30 * MIN); assert.equal(e.sesion.restantes, 5);
});
await prueba('G', ++n, 'Otro administrador (no autorizado por el propietario) no inicia', async () => {
  await dueno({ iniciar: false }); await rechaza(() => lab(OTRO, 'iniciar'), /Solo el usuario autorizado/);
});
await prueba('G', ++n, 'Un vendedor no ve el laboratorio', async () => {
  await dueno({ iniciar: false }); await rechaza(() => lab(VEND, 'estado'), /administrador/);
});
await prueba('G', ++n, 'Ventana de 24 h cerrada → no inicia (el dueño debe escribir primero)', async () => {
  await dueno({ iniciar: false, ventana: false }); await rechaza(() => lab(OWNER, 'iniciar'), /ventana de 24 h cerrada/);
});
await prueba('G', ++n, 'Dos administradores intentan iniciar → una sola sesión', async () => {
  await dueno({ iniciar: false }); const rs = await Promise.all([lab(OWNER, 'iniciar').catch((e) => e), lab(OWNER, 'iniciar').catch((e) => e)]);
  assert.equal(rs.filter((x) => x instanceof Error).length, 1);
  assert.equal((await fila(`select count(*)::int n from luna_privada.b3_sesiones where estado = 'abierta'`)).n, 1);
}, { critica: 47 });
await prueba('G', ++n, 'Solicitud interna enviada (proveedor falso): id confirmado, 1 llamada', async () => {
  await dueno(); const e = await edge('solicitud'); assert.equal(e.ok, true); assert.equal(e.llamadas, 1);
  const s = await fila(`select * from luna_privada.b1_solicitudes where modo = 'interno'`); assert.equal(s.mensaje_proveedor_id, e.wamid); assert.match(s.texto, /^PRUEBA INTERNA MOTOFLOW/);
});
await prueba('G', ++n, 'Pulsación «Sí» del dueño → permiso interno verificado; luego UN seguimiento interno y permiso consumido', async () => {
  await dueno(); const e = await edge('solicitud'); await b.reloj(T + 2 * MIN);
  const r = await pulsarInterno(e, 'si'); assert.equal(r.resultado, 'aceptado'); assert.equal(r.interceptado, true);
  const s2 = await edge('seguimiento'); assert.equal(s2.ok, true);
  const c = await fila(`select * from luna_privada.b1_consentimientos where modo = 'interno'`); assert.equal(c.estado, 'consumido');
  const s3 = await edge('seguimiento'); assert.equal(s3.ok, false);
});
await prueba('G', ++n, 'Pulsación «No» → sin seguimiento', async () => {
  await dueno(); const e = await edge('solicitud'); await b.reloj(T + 2 * MIN); await pulsarInterno(e, 'no');
  assert.equal((await edge('seguimiento')).motivo, 'sin_permiso_boton_valido');
});
await prueba('G', ++n, 'Seguimiento interno sin «Sí» → rechazado sin llamar al proveedor', async () => {
  await dueno(); const z = zernio(); const r = await edge('seguimiento', OWNER, z); assert.equal(r.ok, false); assert.equal(z.llamadas, 0);
});
await prueba('G', ++n, 'Sesión VENCIDA → no envía y se cierra', async () => {
  await dueno(); await b.reloj(T + 31 * MIN); const z = zernio(); const r = await edge('solicitud', OWNER, z);
  // B.3.1: el barrido cierra la sesión vencida ANTES de reservar → sin_sesion (antes: sesion_vencida).
  assert.match(r.motivo, /^(sesion_vencida|sin_sesion)$/); assert.equal(z.llamadas, 0);
  assert.equal((await fila('select estado from luna_privada.b3_sesiones')).estado, 'vencida');
}, { critica: 25 });
await prueba('G', ++n, 'Una sesión vencida no se reactiva con una solicitud antigua', async () => {
  await dueno(); const e = await edge('solicitud'); await b.reloj(T + 31 * MIN); await edge('solicitud');
  const r = await pulsarInterno(e, 'si', {}, T + 30.5 * MIN); assert.notEqual(r.resultado, 'aceptado');
});
await prueba('G', ++n, 'Límite de 5 mensajes alcanzado → el sexto no sale', async () => {
  await dueno(); const z = zernio();
  for (let i = 0; i < 5; i++) { const e = await edge('solicitud', OWNER, z); assert.equal(e.ok, true); await q(`update luna_privada.b1_solicitudes set estado = 'respondida' where modo = 'interno'`); }
  const r = await edge('solicitud', OWNER, z); assert.equal(r.motivo, 'limite_de_mensajes'); assert.equal(z.llamadas, 5);
}, { critica: 30 });
await prueba('G', ++n, 'Una sola solicitud pendiente por sesión', async () => {
  await dueno(); await edge('solicitud'); assert.equal((await edge('solicitud')).motivo, 'solicitud_pendiente_en_la_sesion');
});
await prueba('G', ++n, 'Cierre inmediato → no se puede enviar más', async () => {
  await dueno(); await lab(OWNER, 'cerrar'); assert.equal((await edge('solicitud')).motivo, 'sin_sesion');
});
await prueba('G', ++n, 'Botón recibido DESPUÉS de cerrar la sesión → rechazado', async () => {
  await dueno(); const e = await edge('solicitud'); await b.reloj(T + 2 * MIN); await lab(OWNER, 'cerrar');
  const r = await pulsarInterno(e, 'si'); assert.notEqual(r.resultado, 'aceptado');
}, { critica: 31 });
await prueba('G', ++n, 'Desactivación de emergencia (b3_desactivar) → cierra la sesión y nada queda en cola', async () => {
  await dueno(); await edge('solicitud'); await q(`select luna_privada.b3_desactivar($1, 'emergencia (prueba)')`, [A]);
  assert.equal((await fila(`select count(*)::int n from luna_privada.b3_sesiones where estado = 'abierta'`)).n, 0);
  assert.equal((await fila(`select count(*)::int n from luna_privada.b3_mensajes where estado = 'reservado'`)).n, 0);
  assert.equal((await edge('solicitud')).ok, false);
}, { critica: 45 });
await prueba('G', ++n, 'Autorización temporal vence a mitad de la sesión → no envía', async () => {
  await dueno(); await q(`update luna_privada.b3_config set autorizacion_vence = $1`, [iso(T - MIN)]);
  assert.equal((await edge('solicitud')).motivo, 'autorizacion_vencida');
});
await prueba('G', ++n, 'Pérdida del permiso administrativo durante la sesión → no envía', async () => {
  await dueno(); await q(`update profiles set role = 'seller' where id = $1`, [OWNER]);
  assert.equal((await edge('solicitud')).motivo, 'sin_permiso_administrativo');
}, { critica: 50 });
await prueba('G', ++n, 'Sin autorización (habilitada=false) aunque haya sesión → no envía', async () => {
  await dueno(); await q('update luna_privada.b3_config set habilitada = false');
  assert.equal((await edge('solicitud')).motivo, 'prueba_interna_desactivada');
});
await prueba('G', ++n, 'Éxito sin id en la prueba interna → INCIERTO; sin reintento', async () => {
  await dueno(); const z = zernio('sin_id'); const e = await edge('solicitud', OWNER, z); assert.equal(e.estado, 'incierto'); assert.equal(z.llamadas, 1);
  assert.equal((await fila(`select envio_estado from luna_privada.b1_solicitudes where modo = 'interno'`)).envio_estado, 'incierto');
});
await prueba('G', ++n, 'Timeout en la prueba interna → INCIERTO', async () => {
  await dueno(); const e = await edge('solicitud', OWNER, zernio('timeout')); assert.equal(e.estado, 'incierto');
});
await prueba('G', ++n, 'Rechazo 403 de Zernio → fallido; la solicitud se cancela; el mensaje no se recupera', async () => {
  await dueno(); const e = await edge('solicitud', OWNER, zernio('403')); assert.equal(e.estado, 'fallido');
  assert.equal((await fila(`select estado from luna_privada.b1_solicitudes where modo = 'interno'`)).estado, 'cancelada');
});
await prueba('G', ++n, 'Cierre de sesión con un envío EN CURSO → queda incierto y luego se registra el resultado real', async () => {
  await dueno(); const r = await srv('reservar', OWNER, { tipo: 'solicitud' }); assert.equal((await srv('control', OWNER, idOp(r))).ok, true);
  await lab(OWNER, 'cerrar');
  assert.equal((await fila('select estado from luna_privada.b3_mensajes where id = $1', [r.mensaje])).estado, 'incierto');
  const reg = await srv('registrar', OWNER, { ...idOp(r), respuesta: { status: 200, body: { success: true, data: { messageId: 'wamid.tarde' } } } });
  assert.equal(reg.estado, 'enviado');
  const m = await fila('select * from luna_privada.b3_mensajes where id = $1', [r.mensaje]); assert.equal(m.zernio_message_id, 'wamid.tarde');
  assert.equal((await fila(`select estado from luna_privada.b1_solicitudes where modo = 'interno'`)).estado, 'cancelada');
});
await prueba('G', ++n, 'El mensaje saliente queda en el chat (en cola → enviado con su wamid): el eco de Zernio no se toma como respuesta humana', async () => {
  await dueno(); const e = await edge('solicitud');
  const m = await fila(`select * from sales_messages where raw_data->>'origen' = 'luna_seguimiento_b3'`);
  assert.equal(m.status, 'sent'); assert.equal(m.external_message_id, e.wamid); assert.equal(m.sender_type, 'agent');
});
await prueba('G', ++n, 'Registrar dos veces el mismo resultado no lo reescribe', async () => {
  await dueno(); const e = await edge('solicitud'); const m = await fila(`select id mensaje, sesion, clave from luna_privada.b3_mensajes`);
  assert.equal((await srv('registrar', OWNER, { ...m, respuesta: { status: 500 } })).repetido, true);
  assert.equal(e.ok, true);
});
await prueba('G', ++n, 'Registros internos fuera de las métricas de consentimiento comerciales', async () => {
  await dueno(); const e = await edge('solicitud'); await b.reloj(T + 2 * MIN); await pulsarInterno(e, 'si');
  const est = await como(ADMIN_A, 'select public.luna283b1_estado() r', []);
  assert.equal(est.consentimientos.positivos, 0); assert.equal(est.real.solicitudes, 0);
});
await prueba('G', ++n, 'Cerrar la sesión: permiso interno no usado queda cancelado; nada en cola', async () => {
  await dueno(); const e = await edge('solicitud'); await b.reloj(T + 2 * MIN); await pulsarInterno(e, 'si'); await lab(OWNER, 'cerrar');
  assert.equal((await fila(`select estado from luna_privada.b1_consentimientos where modo = 'interno'`)).estado, 'cancelado');
  assert.equal((await fila(`select count(*)::int n from luna_privada.b3_mensajes where estado = 'reservado'`)).n, 0);
});

// ═════════════════════════════════════════════════════════════════════════
// D. Destinatarios y aislamiento (26)
// ═════════════════════════════════════════════════════════════════════════
n = 0;
await prueba('D', ++n, 'El navegador no puede cambiar el destinatario: un teléfono enviado se ignora', async () => {
  await dueno(); await srv('reservar', OWNER, { tipo: 'solicitud', telefono: '8095559999', destinatario: '8095559999' });
  const s = await fila(`select telefono from luna_privada.b1_solicitudes where modo = 'interno'`); assert.equal(s.telefono, TEL_DUENO);
}, { critica: 28 });
await prueba('D', ++n, 'El laboratorio nunca devuelve el número: solo la máscara', async () => {
  await dueno(); const e = JSON.stringify(await lab(OWNER, 'estado'));
  assert.ok(!e.includes(TEL_DUENO) && !e.includes(TEL_DUENO.slice(0, 7))); assert.ok(e.includes('***-***-0123'));
});
await prueba('D', ++n, 'Secreto del Vault alterado (otro número) → bloqueado', async () => {
  await dueno(); await q(`update vault.decrypted_secrets set decrypted_secret = '8095559999' where name like 'luna_prueba_interna%'`);
  assert.equal((await edge('solicitud')).motivo, 'destinatario_no_configurado');
});
await prueba('D', ++n, 'Dos conversaciones con el número del dueño → ambigua, no inicia', async () => {
  await dueno({ iniciar: false }); await q(`insert into sales_conversations(tenant_id, platform, customer_phone, metadata) values ($1, 'whatsapp', $2, '{}')`, [A, TEL_DUENO]);
  await rechaza(() => lab(OWNER, 'iniciar'), /conversacion_ambigua/);
}, { critica: 37 });
await prueba('D', ++n, 'Cuenta comercial desconectada → no inicia', async () => {
  await dueno({ iniciar: false }); await q(`update zernio_cuentas set activo = false where zernio_account_id = 'cuenta-a'`);
  await rechaza(() => lab(OWNER, 'iniciar'), /cuenta_no_verificada/);
});
await prueba('D', ++n, 'Intentar usar otra cuenta comercial en el evento → rechazado', async () => {
  await dueno(); const e = await edge('solicitud'); await b.reloj(T + 2 * MIN);
  const r = await pulsarInterno(e, 'si', { cuenta: 'cuenta-b' }); assert.notEqual(r.resultado, 'aceptado');
}, { critica: 29 });
await prueba('D', ++n, 'Evento de otro número → rechazado', async () => {
  const x = await casoReal(); const { r } = await pulsar(x, 'si', { telefono: '+18095559999' }); assert.equal(r.motivo, 'otro_destinatario');
}, { critica: 10 });
await prueba('D', ++n, 'Evento de otra conversación (otro chat de Zernio) → rechazado', async () => {
  const x = await casoReal(); const { r } = await pulsar(x, 'si', { zernio_conversacion: 'zc-otra' }); assert.equal(r.resultado, 'rechazado');
}, { critica: 11 });
await prueba('D', ++n, 'Evento de otra empresa → rechazado', async () => {
  const x = await casoReal(); const { r } = await pulsar(x, 'si', { cuenta: 'cuenta-b' }); assert.equal(r.resultado, 'rechazado');
}, { critica: 8 });
await prueba('D', ++n, 'Evento de otra cotización (cita otra solicitud) → rechazado', async () => {
  const x = await casoReal(); const y = await casoReal({ tel: '8095550111' });
  const { r } = await pulsar(x, 'si', { quoted_message_id: y.wamid }); assert.equal(r.motivo, 'sin_referencia_al_mensaje_original');
}, { critica: 12 });
await prueba('D', ++n, 'Chat de Zernio duplicado en la empresa → destinatario ambiguo', async () => {
  const x = await casoReal(); await q(`insert into sales_conversations(tenant_id, platform, customer_phone, metadata) values ($1, 'whatsapp', $2, jsonb_build_object('zernio_conversation_id', $3::text))`, [A, x.c.tel, 'zc-' + x.c.n]);
  const { r } = await pulsar(x); assert.equal(r.resultado, 'rechazado');
});
await prueba('D', ++n, 'Consentimiento INTERNO no sirve en el flujo comercial', async () => {
  await dueno(); const e = await edge('solicitud'); await b.reloj(T + 2 * MIN); await pulsarInterno(e, 'si');
  const op = (await fila(`select oportunidad from luna_privada.b1_consentimientos where modo = 'interno'`)).oportunidad;
  assert.equal(await fila('select luna_privada.permiso_boton_b2($1) r', [op]).then((x) => x.r), null);
}, { critica: 24 });
await prueba('D', ++n, 'Cliente real escribe durante una prueba interna → flujo normal, no se intercepta', async () => {
  await dueno(); await edge('solicitud'); const c = await b.caso({ tel: '8095550133' });
  const msg = await b.mensaje(A, c.chat, 'user', 'buenas, tienen cadena 428?', T + MIN);
  assert.equal(datosBotonWebhook({ id: 'n1', event: 'message.received', message: { platform: 'whatsapp', text: 'buenas' } }), null);
  assert.equal((await fila('select count(*)::int n from luna_privada.b1_eventos')).n, 0); return { msg };
}, { critica: 36 });
await prueba('D', ++n, 'Un cliente real recibe una cotización normal: nada de la prueba lo toca', async () => {
  await dueno(); await edge('solicitud'); const c = await b.caso({ tel: '8095550144' }); await b.evaluar();
  assert.equal((await fila(`select count(*)::int n from luna_privada.b3_mensajes m join luna_privada.b1_solicitudes s on s.id = m.solicitud where s.telefono = $1`, [c.tel])).n, 0);
}, { critica: 38 });
await prueba('D', ++n, 'El programador comercial no ve oportunidades internas', async () => {
  await dueno(); await edge('solicitud'); const r = await b.evaluar();
  assert.equal((await fila(`select count(*)::int n from luna_privada.oportunidades_27 o join luna_privada.b1_solicitudes s on s.oportunidad = o.id where s.modo = 'interno'`)).n, 0);
  return r;
});
for (const [rol, f] of [['authenticated', 'public.luna283b3_servicio(text, uuid, jsonb)'], ['authenticated', 'public.luna283b2_boton_webhook(jsonb)'],
  ['authenticated', 'luna_privada.b3_registrar_destinatario(uuid, text, uuid)'], ['authenticated', 'luna_privada.b3_autorizar(uuid, integer)'],
  ['authenticated', 'luna_privada.permiso_boton_estado_b2(uuid)'], ['anon', 'public.luna283b3_laboratorio(text, jsonb)'], ['anon', 'public.luna283b3_servicio(text, uuid, jsonb)']]) {
  await prueba('D', ++n, `${rol} NO ejecuta ${f}`, async () => {
    assert.equal((await fila(`select has_function_privilege($1, $2, 'EXECUTE') p`, [rol, f])).p, false);
  }, { sinReset: true });
}
await prueba('D', ++n, 'service_role SÍ ejecuta el webhook y el servicio (lo usan las Edge Functions)', async () => {
  for (const f of ['public.luna283b2_boton_webhook(jsonb)', 'public.luna283b3_servicio(text, uuid, jsonb)'])
    assert.equal((await fila(`select has_function_privilege('service_role', $1, 'EXECUTE') p`, [f])).p, true);
}, { sinReset: true });
await prueba('D', ++n, 'Administrador de otra empresa: su laboratorio no ve ni inicia la prueba de Morla', async () => {
  await dueno({ iniciar: false }); await rechaza(() => lab(ADMIN_B, 'iniciar'), /desactivada/);
  const e = await lab(ADMIN_B, 'estado'); assert.equal(e.destinatario.configurado, false);
});
await prueba('D', ++n, 'Destinatario cambiado a mitad de la sesión → la sesión se cierra', async () => {
  await dueno(); await q(`update luna_privada.b3_config set destinatario_hash = 'otro'`);
  assert.equal((await edge('solicitud')).motivo, 'destinatario_cambio');
});

// ═════════════════════════════════════════════════════════════════════════
// F. Duplicados, concurrencia y estrés (26)
// ═════════════════════════════════════════════════════════════════════════
n = 0;
const todos = (k, fn) => Promise.all(Array.from({ length: k }, (_, i) => fn(i).catch((e) => ({ error: String(e.message) }))));
const errores = (rs) => rs.filter((r) => r?.error);
await prueba('F', ++n, '100 pulsaciones simultáneas del MISMO botón (eventos distintos) → 1 permiso', async () => {
  const x = await casoReal(); const t0 = Date.now();
  const rs = await todos(100, () => pulsar(x)); assert.deepEqual(errores(rs), []);
  assert.equal((await fila('select count(*)::int n from luna_privada.b1_consentimientos')).n, 1);
  return { ms: Date.now() - t0 };
}, { critica: 14 });
await prueba('F', ++n, '100 entregas del MISMO webhook → 1 procesado', async () => {
  const x = await casoReal(); const { d } = await pulsar(x); const rs = await todos(99, () => webhook(d));
  assert.deepEqual(errores(rs), []); assert.ok(rs.every((r) => r.resultado === 'duplicado'));
}, { critica: 15 });
await prueba('F', ++n, '100 reservas sobre UN consentimiento → 1', async () => {
  const x = await casoReal(); await pulsar(x);
  const rs = await todos(100, () => fila('select luna_privada.permiso_reservar_b2($1, gen_random_uuid()) r', [x.opp.id]).then((y) => y.r));
  assert.deepEqual(errores(rs), []); assert.equal(rs.filter(Boolean).length, 1); cuenta.reservas++;
}, { critica: 48 });
await prueba('F', ++n, '100 intentos de iniciar la misma sesión → 1', async () => {
  await dueno({ iniciar: false }); const rs = await todos(100, () => lab(OWNER, 'iniciar'));
  assert.equal(rs.filter((r) => !r.error).length, 1);
  assert.equal((await fila(`select count(*)::int n from luna_privada.b3_sesiones`)).n, 1);
});
await prueba('F', ++n, '100 intentos de exceder el límite → exactamente 5 mensajes', async () => {
  // B.3.1: una operación a la vez por sesión → 5 olas de 20 intentos simultáneos (100 en total).
  await dueno(); const rs = [];
  for (let ola = 0; ola < 5; ola++) rs.push(...await todos(20, async () => { const r = await ciclo(); if (r.ok) await q(`update luna_privada.b1_solicitudes set estado = 'respondida' where id = (select solicitud from luna_privada.b3_mensajes where id = $1)`, [r.mensaje]); return r; }));
  const extra = await todos(20, () => srv('reservar', OWNER, { tipo: 'solicitud' }));
  assert.deepEqual(errores(rs), []); assert.equal(rs.filter((r) => r.ok).length, 5); assert.equal(extra.filter((r) => r.ok).length, 0);
  assert.equal((await fila('select usados from luna_privada.b3_sesiones')).usados, 5);
}, { critica: 49 });
await prueba('F', ++n, '100 solicitudes sobre UNA oportunidad → 1', async () => {
  await real(); const c = await b.caso({ consentimiento: false }); await b.evaluar(); const o = await b.opp(c.ficha);
  const rs = await todos(100, () => fila('select luna_privada.b1_crear_solicitud($1::jsonb) r', [JSON.stringify({ empresa: A, oportunidad: o.id, modo: 'real' })]));
  assert.equal(rs.filter((r) => !r.error).length, 1);
});
await prueba('F', ++n, '100 mensajes normales concurrentes de clientes ficticios → todos guardados, ninguno interceptado', async () => {
  const c = await b.caso({ consentimiento: false });
  const rs = await todos(100, (i) => b.mensaje(A, c.chat, 'user', 'mensaje normal ' + i, T + i * 1000));
  assert.deepEqual(errores(rs), []);
  assert.equal((await fila(`select count(*)::int n from sales_messages where message_text like 'mensaje normal %'`)).n, 100);
  assert.equal((await fila('select count(*)::int n from luna_privada.b1_eventos')).n, 0);
});
await prueba('F', ++n, 'Revocación y transmisión concurrentes → nunca después de revocar', async () => {
  const x = await casoReal(); await pulsar(x); await b.permitirEnvio('aprobacion'); await b.evaluar(); const o = await b.opp(x.c.ficha);
  await accion(o.id, 'aprobar', { entrada: o.entrada?.huella }); const prov = proveedorFalso();
  await Promise.all([lote(prov), fila(`select luna_privada.b1_procesar_evento($1::jsonb) r`, [JSON.stringify({ evento_id: 't-' + randomUUID(), modo: 'real', cuenta: 'cuenta-a',
    canal: 'whatsapp', telefono: x.c.tel, chat: x.c.chat, texto: 'No me escriban más', tipo: 'text', recibido: iso(T - MIN) })])]);
  const c = await consDe(x.s.solicitud); assert.ok((prov.envios === 1 && c.estado === 'consumido') || (prov.envios === 0 && c.estado !== 'consumido'), `${prov.envios}/${c.estado}`);
});
await prueba('F', ++n, 'Compra y transmisión concurrentes → como mucho 1 envío y coherente', async () => {
  const x = await casoReal(); await pulsar(x); await b.permitirEnvio('aprobacion'); await b.evaluar(); const o = await b.opp(x.c.ficha);
  await accion(o.id, 'aprobar', { entrada: o.entrada?.huella }); const prov = proveedorFalso();
  await Promise.all([lote(prov), q(`update luna_privada.oportunidades_27 set resultado = 'compro' where id = $1`, [o.id])]);
  assert.ok(prov.envios <= 1);
});
await prueba('F', ++n, 'Cierre de sesión y transmisión concurrentes → como mucho 1 mensaje, sesión cerrada', async () => {
  await dueno(); const z = zernio(); await Promise.all([edge('solicitud', OWNER, z).catch(() => null), lab(OWNER, 'cerrar')]);
  assert.ok(z.llamadas <= 1); assert.equal((await fila(`select count(*)::int n from luna_privada.b3_sesiones where estado = 'abierta'`)).n, 0);
});
await prueba('F', ++n, 'Reinicio de la base después de reservar → el permiso sigue atado a ese intento (no se reutiliza)', async () => {
  const x = await casoReal(); await pulsar(x);
  await q(`insert into luna_privada.intentos_27(empresa, oportunidad, precio_msg, chat, telefono, texto) values ($1, $2, $3, $4, $5, 'x')`, [A, x.opp.id, x.c.precioMsg, x.c.chat, x.c.tel]);
  b.reiniciar(); await new Promise((r) => setTimeout(r, 600));
  const c = await consDe(x.s.solicitud); assert.equal(c.estado, 'reservado'); assert.ok(c.intento);
  assert.equal((await fila('select luna_privada.permiso_reservar_b2($1, gen_random_uuid()) r', [x.opp.id])).r, false);
}, { critica: 46 });
await prueba('F', ++n, 'Reinicio después de transmitir → el resultado queda (consumido) y no se reenvía', async () => {
  const x = await casoReal(); await pulsar(x); await aprobarYEnviar(x); b.reiniciar(); await new Promise((r) => setTimeout(r, 600));
  assert.equal((await consDe(x.s.solicitud)).estado, 'consumido'); const prov = proveedorFalso(); await lote(prov); assert.equal(prov.envios, 0);
});
await prueba('F', ++n, 'Pérdida de respuesta del proveedor (prueba interna) → incierto, 1 sola llamada', async () => {
  await dueno(); const z = zernio('timeout'); await edge('solicitud', OWNER, z); await edge('solicitud', OWNER, z); assert.equal(z.llamadas, 1);
});
await prueba('F', ++n, 'Evento fuera de orden (anterior a la solicitud) → rechazado', async () => {
  const x = await casoReal(); const { r } = await pulsar(x, 'si', {}, T - 2 * H); assert.equal(r.motivo, 'fuera_de_orden');
}, { critica: 34 });
await prueba('F', ++n, 'Botón vencido (más de 24 h después de la solicitud) → rechazado', async () => {
  const x = await casoReal(); await b.reloj(T + 30 * H); const { r } = await pulsar(x, 'si', {}, T + 29 * H); assert.equal(r.motivo, 'vencida');
}, { critica: 13 });
await prueba('F', ++n, 'Dos procesos intentan usar el mismo permiso (dos lotes) → un envío', async () => {
  const x = await casoReal(); await pulsar(x); await b.permitirEnvio('aprobacion'); await b.evaluar(); const o = await b.opp(x.c.ficha);
  await accion(o.id, 'aprobar', { entrada: o.entrada?.huella }); const p1 = proveedorFalso(); const p2 = proveedorFalso();
  await Promise.all([lote(p1), lote(p2)]); assert.equal(p1.envios + p2.envios, 1);
});
await prueba('F', ++n, 'Dos solicitudes simultáneas de prueba → una', async () => {
  await dueno(); const z = zernio(); const rs = await Promise.all([edge('solicitud', OWNER, z), edge('solicitud', OWNER, z)]);
  assert.equal(rs.filter((r) => r.ok).length, 1); assert.equal(z.llamadas, 1);
});
await prueba('F', ++n, 'Dos conversaciones simultáneas (dos clientes) → cada permiso en la suya', async () => {
  const x = await casoReal(); const y = await casoReal({ tel: '8095550122' });
  await Promise.all([pulsar(x), pulsar(y)]);
  assert.notEqual((await consDe(x.s.solicitud)).chat, (await consDe(y.s.solicitud)).chat);
});
await prueba('F', ++n, 'Webhook repetido DESPUÉS de consumir → duplicado, no reactiva', async () => {
  const x = await casoReal(); const { d } = await pulsar(x); await aprobarYEnviar(x); const r = await webhook(d);
  assert.equal(r.resultado, 'duplicado'); assert.equal((await consDe(x.s.solicitud)).estado, 'consumido');
});
await prueba('F', ++n, 'Botón repetido con otro id de evento después del Sí → duplicado (misma opción)', async () => {
  const x = await casoReal(); await pulsar(x); const { r } = await pulsar(x, 'si', {}, T - 25 * MIN); assert.equal(r.resultado, 'duplicado');
});
await prueba('F', ++n, '100 Sí y No concurrentes (botones reales) → nunca queda un Sí después de un No', async () => {
  const x = await casoReal(); const rs = await todos(100, (i) => pulsar(x, i % 2 ? 'no' : 'si', {}, T - (40 - (i % 10)) * MIN));
  assert.deepEqual(errores(rs), []); assert.notEqual((await consDe(x.s.solicitud)).estado, 'vigente');
});
await prueba('F', ++n, '100 solicitudes internas simultáneas → 1 mensaje (una pendiente por sesión)', async () => {
  await dueno(); const rs = await todos(100, () => srv('reservar', OWNER, { tipo: 'solicitud' })); assert.deepEqual(errores(rs), []); assert.equal(rs.filter((r) => r.ok).length, 1);
});
await prueba('F', ++n, '50 seguimientos internos simultáneos con un solo «Sí» → 1', async () => {
  await dueno(); const e = await edge('solicitud'); await b.reloj(T + 2 * MIN); await pulsarInterno(e, 'si');
  const rs = await todos(50, () => srv('reservar', OWNER, { tipo: 'seguimiento' })); assert.deepEqual(errores(rs), []); assert.equal(rs.filter((r) => r.ok).length, 1);
});
await prueba('F', ++n, '100 llamadas directas a luna27_reservar sobre una oportunidad aprobada → 1 intento', async () => {
  const x = await casoReal(); await pulsar(x); await b.permitirEnvio('aprobacion'); await b.evaluar(); const o = await b.opp(x.c.ficha);
  await accion(o.id, 'aprobar', { entrada: o.entrada?.huella });
  const rs = await todos(100, () => b.rpcServicio('luna27_reservar', { p_oportunidad: o.id })); assert.deepEqual(errores(rs), []);
  assert.equal(rs.filter((r) => r?.intento).length, 1); assert.equal(await intentos(o.id), 1);
});
await prueba('F', ++n, 'Error técnico ≠ rechazo: un evento roto lanza error explícito', async () => {
  await rechaza(() => q('select luna_privada.b1_procesar_evento($1::jsonb)', ['{"modo":"real"}']), /sin identificador/);
}, { sinReset: true });

// ═════════════════════════════════════════════════════════════════════════
// K. Reclamaciones (22)
// ═════════════════════════════════════════════════════════════════════════
n = 0;
for (const f of ['La pieza que me vendieron salió mala.', 'Eso no le sirve a mi motor.', 'Quiero devolverla.', 'Todavía no me han entregado.',
  'Me cobraron dos veces.', 'Quiero hablar con el encargado.', 'Necesito que me resuelvan la garantía.', 'me mandaron la pieza equivocada',
  'quiero un reembolso', 'pésimo servicio, nadie me responde', 'el repuesto no funciona', 'vino dañada la batería']) {
  await prueba('K', ++n, `Reclamo detectado: «${f}»`, async () => { assert.equal((await fila('select luna_privada.es_reclamo_b2($1) r', [f])).r, true); }, { sinReset: true });
}
for (const f of ['¿Esa batería tiene garantía?', 'buenas, cuánto vale la cadena 428', '¿tienen bujías para CG150?', 'mi moto no prende, ¿qué me recomienda?', 'ok gracias', 'Sí, escríbanme']) {
  await prueba('K', ++n, `NO es reclamo (consulta normal): «${f}»`, async () => { assert.equal((await fila('select luna_privada.es_reclamo_b2($1) r', [f])).r, false); }, { sinReset: true });
}
await prueba('K', ++n, 'Reclamo antes de la cotización → evaluación «reclamacion» (revisión humana)', async () => {
  const c = await b.caso(); await b.mensaje(A, c.chat, 'user', 'la pieza que me vendieron salió mala', T - 22 * H);
  await b.evaluar(); assert.equal((await b.opp(c.ficha)).motivo, 'reclamacion');
}, { critica: 40 });
await prueba('K', ++n, 'Cliente con devolución → no se pide permiso', async () => {
  const c = await b.caso({ consentimiento: false }); await b.mensaje(A, c.chat, 'user', 'quiero devolver la cadena', T - 22 * H); await b.evaluar();
  assert.equal((await fila('select luna_privada.b1_puede_solicitar($1) r', [(await b.opp(c.ficha)).id])).r, 'reclamacion');
}, { critica: 41 });
await prueba('K', ++n, 'Reclamo después del permiso → el permiso no se usa', async () => {
  const x = await casoReal(); await pulsar(x); await b.mensaje(A, x.c.chat, 'user', 'me cobraron dos veces', T - 20 * MIN);
  assert.ok(['reclamacion', 'mensaje_posterior_al_permiso'].includes((await permiso(x.opp.id)).motivo));
  assert.equal((await aprobarYEnviar(x)).prov.envios, 0);
});
await prueba('K', ++n, 'Reclamo en OTRO chat del mismo teléfono → también bloquea', async () => {
  const c = await b.caso(); const otro = (await fila(`insert into sales_conversations(tenant_id, platform, customer_phone) values ($1, 'whatsapp', $2) returning id`, [A, c.tel])).id;
  await b.mensaje(A, otro, 'user', 'quiero hablar con el encargado', T - 22 * H); await b.evaluar();
  assert.equal((await b.opp(c.ficha)).motivo, 'reclamacion');
});
await prueba('K', ++n, 'Reclamo de hace más de 30 días → ya no bloquea', async () => {
  const c = await b.caso(); await b.mensaje(A, c.chat, 'user', 'la pieza salió mala', T - 60 * 24 * H); await b.evaluar();
  assert.notEqual((await b.opp(c.ficha)).motivo, 'reclamacion');
});

// ═════════════════════════════════════════════════════════════════════════
// J. WhatsApp normal (20)
// ═════════════════════════════════════════════════════════════════════════
n = 0;
const normal = (msg, extra = {}) => ({ id: 'n-' + randomUUID(), event: 'message.received', message: { platform: 'whatsapp', direction: 'incoming', ...msg }, account: { id: 'cuenta-a' }, conversation: { id: 'zc-x' }, ...extra });
for (const [nombre, ev] of [['texto', normal({ text: 'buenas, tienen gomas 90/90?' })], ['texto «Sí, escríbanme» escrito', normal({ text: 'Sí, escríbanme' })],
  ['foto', normal({ text: '', attachments: [{ type: 'image', url: 'https://x/y.jpg' }] })], ['audio', normal({ attachments: [{ type: 'audio' }] })],
  ['ubicación', normal({ text: 'ubicación' }, { metadata: { location: { latitude: 1, longitude: 2 } } })], ['contacto', normal({ text: '' }, { metadata: { contacts: [{}] } })],
  ['standby', normal({ text: 'hola' }, { metadata: { standby: true } })], ['reenviado', normal({ text: 'mira esto' }, { metadata: { forwarded: true } })],
  ['respuesta de lista', normal({ text: 'Opción 1' }, { metadata: { interactiveType: 'list_reply', interactiveId: 'opt1' } })],
  ['producto de catálogo', normal({ text: '¿y este?' }, { metadata: { referredProduct: { catalog_id: 'c', product_retailer_id: 'p' } } })]]) {
  await prueba('J', ++n, `Mensaje normal (${nombre}) → no pasa por el mecanismo de botones (0 llamadas a la base)`, async () => {
    let llamadas = 0; const r = await procesarBotonWebhook(async () => { llamadas++; return { interceptado: true }; }, ev, {});
    assert.equal(r, false); assert.equal(llamadas, 0);
  }, { sinReset: true });
}
await prueba('J', ++n, 'button_reply con id vacío → no se procesa (flujo normal)', async () => {
  assert.equal(datosBotonWebhook(normal({ text: 'x' }, { metadata: { interactiveType: 'button_reply', interactiveId: '' } })), null);
}, { sinReset: true });
await prueba('J', ++n, 'Cliente nuevo (conversación recién creada) que pulsa un botón viejo → interceptado y rechazado, nunca permiso', async () => {
  const x = await casoReal(); const nuevo = (await fila(`insert into sales_conversations(tenant_id, platform, customer_phone, metadata) values ($1, 'whatsapp', '8095550155', jsonb_build_object('zernio_conversation_id', 'zc-nuevo')) returning id`, [A])).id;
  const { r } = await pulsar(x, 'si', { zernio_conversacion: 'zc-nuevo', chat: nuevo, chatMsg: nuevo, telefono: '8095550155' });
  assert.equal(r.interceptado, true); assert.equal(r.resultado, 'rechazado');
});
await prueba('J', ++n, 'Botón interactivo de OTRO sistema → la base dice «no interceptado»', async () => {
  const r = await webhook({ evento_id: 'j1', cuenta: 'cuenta-a', zernio_conversacion: 'zc-x', interactive_type: 'button_reply', interactive_id: 'menu_horarios' });
  assert.equal(r.interceptado, false); assert.equal((await fila('select count(*)::int n from luna_privada.b1_eventos')).n, 0);
});
await prueba('J', ++n, 'Un fallo dentro de la base (datos raros) devuelve «no interceptado» sin romper el webhook', async () => {
  const x = await casoReal(); const r = await webhook({ evento_id: 'j2', cuenta: 'cuenta-a', interactive_type: 'button_reply', interactive_id: x.s.botones[0].ref, recibido: 'no-es-fecha' });
  assert.equal(r.interceptado, false); assert.ok(r.error);
});
await prueba('J', ++n, 'tel_rd conserva EXECUTE para anon, authenticated y service_role (incidente del 16/12)', async () => {
  const r = await fila(`select bool_and(has_function_privilege(x, 'luna_privada.tel_rd(text)', 'EXECUTE')) ok from unnest(array['anon','authenticated','service_role']) x`);
  assert.equal(r.ok, true);
}, { sinReset: true });
await prueba('J', ++n, 'Reinstalar la B.2/B.3 no cambia los permisos de tel_rd', async () => {
  const acl = async () => (await fila(`select proacl::text a from pg_proc where oid = 'luna_privada.tel_rd(text)'::regprocedure`)).a;
  const a1 = await acl(); await q('update luna_privada.consentimiento_b1 set captura_real = false, envio_real_solicitudes = false');
  await q(readFileSync('sql/luna_seguimiento_283b23.sql', 'utf8'));
  // Orden obligatorio: la B.3.1 SIEMPRE se vuelve a aplicar después de la B.2/B.3 (si no, quedan las funciones vulnerables).
  if (b.con283b31) await q(readFileSync('sql/luna_seguimiento_283b31.sql', 'utf8'));
  await q(`create or replace function luna_privada.ahora() returns timestamptz language sql volatile set search_path = '' as $$ select ahora from public.t_reloj $$`);
  await b.modoCompat283b2(false); assert.equal(await acl(), a1);
}, { sinReset: true });
await prueba('J', ++n, 'Insertar mensajes y conversaciones normales sigue igual (disparadores e índices)', async () => {
  const c = (await fila(`insert into sales_conversations(tenant_id, platform, customer_phone) values ($1, 'whatsapp', '809-555-0177') returning id`, [A])).id;
  await b.mensaje(A, c, 'user', 'hola', T); await b.mensaje(A, c, 'agent', 'Buenas', T + 1000);
  assert.equal((await fila('select count(*)::int n from sales_messages where conversation_id = $1', [c])).n, 2);
});
await prueba('J', ++n, 'El agente normal no cambió: el webhook solo omite despertar ante botones de Luna', async () => {
  const w = readFileSync('supabase/functions/zernio-webhook/index.ts', 'utf8');
  assert.match(w, /async function despertarAgente/); assert.match(w, /crm_agente_modo/);
}, { sinReset: true });
await prueba('J', ++n, 'Una pulsación de Luna se guarda en el chat (trazabilidad) aunque el agente no conteste', async () => {
  const x = await casoReal(); const { msg } = await pulsar(x);
  assert.equal((await fila('select count(*)::int n from sales_messages where id = $1', [msg])).n, 1);
  assert.equal((await consDe(x.s.solicitud)).mensaje_boton, msg);
});
await prueba('J', ++n, 'Mensajes de prueba interna no se mezclan con clientes: solo en el chat del dueño', async () => {
  await dueno(); await edge('solicitud');
  assert.equal((await fila(`select count(distinct chat)::int n from luna_privada.b1_solicitudes where modo = 'interno'`)).n, 1);
});

// ═════════════════════════════════════════════════════════════════════════
// L. Protección financiera (15)
// ═════════════════════════════════════════════════════════════════════════
n = 0;
const nada = async () => null;
for (const [nombre, prep, op] of [
  ['nota manual retirada', async () => { const c = await b.caso(); await b.evaluar(); return b.opp(c.ficha); }, async (o) => { await accion(o.id, 'consentimiento', { fuente: 'nota' }).catch(() => null); }],
  ['botón positivo + envío comercial simulado', () => casoReal(), async (x) => { await pulsar(x); await aprobarYEnviar(x); }],
  ['botón negativo', () => casoReal(), async (x) => { await pulsar(x, 'no'); }],
  ['revocación', () => casoReal(), async (x) => { await pulsar(x); await b.mensaje(A, x.c.chat, 'user', 'No me escriban más', T - 5 * MIN); }],
  ['reserva y cancelación', () => casoReal(), async (x) => { await pulsar(x); await q(`insert into luna_privada.intentos_27(empresa, oportunidad, precio_msg, chat, telefono, texto) values ($1, $2, $3, $4, $5, 'x')`, [A, x.opp.id, x.c.precioMsg, x.c.chat, x.c.tel]); await q(`update luna_privada.intentos_27 set estado = 'cancelado'`); }],
  ['envío incierto', () => casoReal(), async (x) => { await pulsar(x); await aprobarYEnviar(x, proveedorFalso('sin_id')); }],
  ['sesión interna completa', () => dueno(), async () => { const e = await edge('solicitud'); await b.reloj(T + 2 * MIN); await pulsarInterno(e, 'si'); await edge('seguimiento'); await lab(OWNER, 'cerrar'); }],
  ['desactivación de emergencia', () => dueno(), async () => { await q(`select luna_privada.b3_desactivar($1, 'x')`, [A]); }],
  ['reclamación', async () => { const c = await b.caso(); return c; }, async (c) => { await b.mensaje(A, c.chat, 'user', 'quiero devolverla', T - 22 * H); await b.evaluar(); }],
  ['100 pulsaciones', () => casoReal(), async (x) => { await todos(100, () => pulsar(x)); }],
  ['webhook ajeno', nada, async () => { await webhook({ evento_id: 'l1', cuenta: 'cuenta-a', interactive_type: 'button_reply', interactive_id: 'ajeno' }); }],
  ['laboratorio: estado', () => dueno({ iniciar: false }), async () => { await lab(OWNER, 'estado'); }],
  ['registro del destinatario', nada, async () => { await q('insert into auth.users(id) values ($1) on conflict do nothing', [OWNER]); await q(`insert into profiles(id, tenant_id, role, full_name) values ($1, $2, 'admin', 'x') on conflict (id) do nothing`, [OWNER, A]); await q('select luna_privada.b3_registrar_destinatario($1, $2, $3)', [A, TEL_DUENO, OWNER]); }],
]) {
  await prueba('L', ++n, `«${nombre}» no cambia facturas, líneas, stock, devoluciones, productos, vínculos ni el piloto de caja`, async () => {
    const ctx = await prep(); const h = await huella(); await op(ctx); assert.equal(await huella(), h);
  });
}
await prueba('L', ++n, 'Ninguna llamada de red real en todo el banco', async () => {
  assert.equal((await fila('select count(*)::int n from net.llamadas')).n, 0);
}, { sinReset: true });
await prueba('L', ++n, 'Configuración de producción intacta al terminar (simulación, sin envío real, 18 h)', async () => {
  const c = await fila(`select modo, envio_real_autorizado, consentimiento_auto, horas_espera from luna_privada.config_27 where empresa = $1`, [A]);
  assert.deepEqual({ ...c }, { modo: 'simulacion', envio_real_autorizado: false, consentimiento_auto: false, horas_espera: 18 });
});

} finally {
  const fallidas = resultados.filter((r) => !r.ok);
  const grupos = {};
  for (const r of resultados) { grupos[r.grupo] ??= { total: 0, aprobadas: 0 }; grupos[r.grupo].total++; if (r.ok) grupos[r.grupo].aprobadas++; }
  const criticas = resultados.filter((r) => r.critica).map((r) => ({ n: r.critica, ok: r.ok, prueba: `${r.grupo}${r.id}` })).sort((a, z) => a.n - z.n);
  const dir = 'docs/evidencias/luna283b23';
  mkdirSync(dir, { recursive: true });
  const base = { etapa: '2.8.3-B.2/B.3', generado: new Date().toISOString(), motor: 'PostgreSQL 17 embebido (aislado) + proveedor falso con el contrato de Zernio',
    envios_reales: 0, datos_personales: 'ninguno (teléfonos 555 y usuarios inventados)' };
  const archivos = { A: 'pruebas-consentimiento', B: 'pruebas-webhook', G: 'pruebas-sesion-interna', D: 'pruebas-destinatario', F: 'pruebas-concurrencia',
    K: 'pruebas-reclamaciones', J: 'pruebas-whatsapp-normal', L: 'pruebas-financieras' };
  const por = {};
  for (const r of resultados) (por[archivos[r.grupo]] ??= []).push(r);
  for (const [f, rs] of Object.entries(por)) writeFileSync(`${dir}/${f}.json`, JSON.stringify({ ...base, total: rs.length, aprobadas: rs.filter((r) => r.ok).length, pruebas: rs }, null, 1) + '\n');
  writeFileSync(`${dir}/integracion-botones.json`, JSON.stringify({ ...base, total: resultados.length, aprobadas: resultados.length - fallidas.length,
    fallidas: fallidas.length, grupos, criticas_50: criticas, conteo: cuenta, errores_conexion_reinicio: b.erroresPool.length,
    duracion_s: Math.round((Date.now() - inicio) / 1000) }, null, 1) + '\n');
  console.log(`\n${resultados.length - fallidas.length}/${resultados.length} aprobadas ${JSON.stringify(grupos)} ${JSON.stringify(cuenta)}`);
  const distintas = [...new Set(criticas.map((c) => c.n))];
  console.log(`Críticas: ${criticas.filter((c) => c.ok).length}/${criticas.length} (${distintas.length} distintas; faltan ${Array.from({ length: 50 }, (_, i) => i + 1).filter((k) => !distintas.includes(k)).join(',') || 'ninguna'})`);
  await b.cerrar();
  process.exitCode = fallidas.length ? 1 : 0;
}
