// Etapa 2.8.3-C.1 — destinatario revalidado, laboratorio aislado, revocación y pausa efectivas.
// PostgreSQL 17 aislado y temporal, reloj controlado, Zernio FALSO, red real bloqueada, sin GPT.
//   node scripts/probar-luna283c1.mjs [--solo=A01,B06]
// Evidencia: docs/evidencias/luna283c1/pruebas-283c1.json (sin datos personales).
// El fallo de Codex se ejecuta DOS veces: contra la 283c publicada en el commit 797f350a9
// (debe dar 1) y contra la corregida (debe dar 0).
// El grupo D (regresión comercial) son pruebas de scripts/probar-luna283c.mjs: se leen de su evidencia.
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { iniciarBanco, proveedorFalso, A, B, ADMIN_A, T, H, iso } from './luna27/banco.mjs';
import { solicitarUna, ejecutarSolicitudes, ejecutarSeguimientosLab, procesarTextoC } from '../supabase/functions/_shared/consentimientoReal.mjs';
import { datosBotonWebhook } from '../supabase/functions/_shared/consentimientoBotones.mjs';
import { ejecutarLote } from '../supabase/functions/_shared/seguimientoLuna.mjs';

process.env.LUNA283_COMPAT = '0';
process.env.LUNA283B2_COMPAT = '0';
const COMMIT_ANTERIOR = '797f350a9';
let llamadasReales = 0;
globalThis.fetch = async (url) => { llamadasReales++; throw new Error('RED REAL BLOQUEADA EN LA SUITE: ' + String(url).slice(0, 40)); };

const MIN = 60000;
const SEGUIMIENTO = T + 22 * H + 10 * MIN;   // primer horario hábil del seguimiento comercial
const LAB = T + H;                           // el seguimiento privado se dispara a mano
const EMISOR = '8095550001';
const SOLO = process.argv.find((a) => a.startsWith('--solo='))?.slice(7)?.split(',');
const anterior = (f) => execFileSync('git', ['show', `${COMMIT_ANTERIOR}:${f}`], { encoding: 'utf8', maxBuffer: 1 << 24 });
const envios = { solicitudes: 0, seguimientos_laboratorio: 0, seguimientos_comerciales: 0 };

let b; let q; let fila; let num; let srv;
async function abrir(opciones) {
  b = await iniciarBanco(opciones);
  await b.modoCompat283b2(false); await b.modoCompat283(false);
  q = (s, a) => b.q(s, a);
  fila = async (s, a) => (await q(s, a)).rows[0];
  num = async (s, a) => Number((await fila(s, a)).n);
  srv = (accion, p = {}) => b.rpcServicio('luna283c_servicio', { p_accion: accion, p });
}

function zernio(modo = 'ok') {
  const z = { llamadas: 0, recibido: [], async enviar(x) {
    z.llamadas++; z.recibido.push(x);
    if (modo === 'excepcion') throw new Error('socket hang up');
    return { status: 200, body: { success: true, data: { messageId: 'wamid.' + x.clave, conversationId: x.conversacion } } };
  } };
  return z;
}
const solicitar = async (k, z, extra = {}) => { const n = z.llamadas; const r = await solicitarUna({ servicio: srv, enviar: (x) => z.enviar(x), oportunidad: k.opp.id, ...extra }); envios.solicitudes += z.llamadas - n; return r; };
const motivoSol = async (k) => (await fila('select luna_privada.c_motivo_solicitud($1) m', [k.opp.id])).m;
let nTel = 0;
const nuevoTel = () => '809555' + String(2000 + (nTel++ % 7000)).padStart(4, '0');

async function preparar() {
  await b.reset();
  await q('truncate luna_privada.c_historial, luna_privada.c_lista_prueba, luna_privada.c_lab_seguimientos, luna_privada.c_lab_operaciones, luna_privada.c_autorizaciones, luna_prod.decisiones, luna_prod.contacto_modo');
  await q(`update luna_privada.consentimiento_c set laboratorio = false, emisor_hash = null, solicitud_real = false, captura_real = false, seguimiento_piloto = false,
           pausa = false, pausa_motivo = null, modo = 'laboratorio', inicio = null, excluir_antes_de = null, activado_por = null, activado_en = null,
           limite_solicitudes_dia = 5, limite_seguimientos_dia = 3 where empresa = $1`, [A]);
  await q(`update zernio_cuentas set activo = true`);
  await q('update luna_privada.config_27 set deteccion_desde = $1 where empresa = $2', [iso(T - 72 * H), A]);
  await b.permitirEnvio('automatico');
  await b.reloj(T);
}
const BASE = () => ({ inicio: iso(T - 2 * H), excluir_antes_de: iso(T - 2 * H), activado_por: ADMIN_A, activado_en: iso(T - 2 * H) });
async function config(c) {
  const ks = Object.keys(c);
  await q(`update luna_privada.consentimiento_c set ${ks.map((k, i) => `${k} = $${i + 2}`).join(', ')} where empresa = $1`, [A, ...ks.map((k) => c[k])]);
}
const piloto = () => config({ modo: 'piloto', laboratorio: false, solicitud_real: true, captura_real: true, seguimiento_piloto: true, ...BASE() });
async function laboratorio() {
  const h = (await fila('select luna_privada.b3_hash($1) h', [EMISOR])).h;
  await config({ modo: 'laboratorio', laboratorio: true, solicitud_real: false, captura_real: false, seguimiento_piloto: false, emisor_hash: h, ...BASE() });
}
const autorizar = (tel, desde = T - 10 * MIN, vence = T + 24 * H) => q(`insert into luna_privada.c_lista_prueba (empresa, destinatario_hash, mascara, autorizado_por, creado, vence, activo)
  values ($1, luna_privada.b3_hash($2), '***', $3, $4, $5, true)
  on conflict (empresa, destinatario_hash) do update set activo = true, creado = excluded.creado, vence = excluded.vence`, [A, tel, ADMIN_A, iso(desde), iso(vence)]);
const permitirSeguimientoLab = (hasta = T + 20 * H) => q('update luna_privada.c_lista_prueba set seguimiento_autorizado = true, seguimiento_vence = $1 where activo', [iso(hasta)]);
const retirar = () => q('update luna_privada.c_lista_prueba set activo = false');

/** Cotización que Luna envió. Si el número está autorizado para pruebas, cae en c_lab_operaciones. */
async function cotizacion({ tel = nuevoTel(), precioMs = T - 5 * MIN } = {}) {
  const k = await b.casoMensaje({ empresa: A, tel, precioMs, ultimoClienteMs: precioMs - 3 * MIN, texto: 'El centro de clutch tvs 125 completo le sale en RD$1,450.00. ¿Se lo separo?',
    producto: 'centro de clutch tvs 125 completo', consentimiento: false });
  await q(`insert into luna_prod.decisiones(tenant_id, conversation_id, modo, accion, enviado, enviado_message_id) values ($1, $2, 'nuevo', 'responder', true, $3)`, [A, k.chat, k.precioMsg]);
  await b.evaluar();
  const comercial = await fila('select * from luna_privada.oportunidades_27 where chat = $1', [k.chat]);
  const lab = b.anterior ? undefined : await fila('select * from luna_privada.c_lab_operaciones where chat = $1', [k.chat]);
  assert.ok(!(comercial && lab), 'una cotización nunca está en los dos entornos');
  const zc = (await fila(`select metadata->>'zernio_conversation_id' z from sales_conversations where id = $1`, [k.chat])).z;
  return { ...k, opp: comercial ?? lab, esLab: !!lab, zc };
}
async function pulsar(k, z, opcion = 'si', ms = T + 2 * MIN) {
  const env = z.recibido[0]; const i = opcion === 'si' ? 0 : 1;
  const msg = await b.mensaje(A, k.chat, 'user', env.botones[i].titulo, ms);
  const ev = { id: 'zev-' + randomUUID(), event: 'message.received', account: { id: 'cuenta-a', platform: 'whatsapp' }, conversation: { id: k.zc },
    message: { platform: 'whatsapp', direction: 'incoming', text: env.botones[i].titulo, sentAt: iso(ms), sender: { phoneNumber: '+1' + k.tel },
      metadata: { interactiveType: 'button_reply', interactiveId: env.botones[i].ref, quotedMessageId: 'wamid.' + env.clave } } };
  const datos = datosBotonWebhook(ev, { cuenta: 'cuenta-a', zernioConversacion: k.zc, chat: k.chat, mensajeId: msg });
  return (await fila('select public.luna283b2_boton_webhook($1::jsonb) r', [JSON.stringify(datos)])).r;
}
async function texto(k, t, ms) {
  const msg = await b.mensaje(A, k.chat, 'user', t, ms);
  const ev = { id: 'zev-' + randomUUID(), event: 'message.received', account: { id: 'cuenta-a', platform: 'whatsapp' }, message: { platform: 'whatsapp', direction: 'incoming', text: t, sentAt: iso(ms) } };
  return procesarTextoC(async (fn, a) => (await fila(`select public.${fn}($1::jsonb) r`, [JSON.stringify(a.p)])).r, ev, { cuenta: 'cuenta-a', zernioConversacion: k.zc, chat: k.chat, mensajeId: msg });
}
const permiso = (k) => fila('select * from luna_privada.b1_consentimientos where oportunidad = $1', [k.opp.id]);
const solicitud = (k) => fila('select * from luna_privada.b1_solicitudes where oportunidad = $1', [k.opp.id]);
const seguimientoLab = (k) => fila('select g.* from luna_privada.c_lab_seguimientos g join luna_privada.b1_solicitudes s on s.id = g.solicitud where s.oportunidad = $1', [k.opp.id]);

/** Ruta COMERCIAL completa (evaluar + lote). */
async function comercial(ms = SEGUIMIENTO, extra = {}, prov = proveedorFalso('ok')) {
  await b.reloj(ms); await b.evaluar();
  const n = prov.envios;
  const r = await ejecutarLote({ rpc: (f, a) => b.rpcServicio(f, a), envioReal: true, enviar: (x) => prov.enviar(x), historial: (x) => prov.historial(x), ...extra });
  envios.seguimientos_comerciales += prov.envios - n;
  return { n: prov.envios - n, conteo: r.conteo, prov };
}
/** Ruta PRIVADA (laboratorio). */
async function privada(ms = LAB, extra = {}, z = zernio()) {
  await b.reloj(ms);
  const n = z.llamadas;
  const r = await ejecutarSeguimientosLab({ servicio: srv, enviar: (x) => z.enviar(x), envioReal: true, ...extra });
  envios.seguimientos_laboratorio += z.llamadas - n;
  return { n: z.llamadas - n, ...r, z };
}
/** TODO lo que podría salir después de un bloqueo: las dos rutas, varias horas. */
async function todoLoQueSaldria() {
  let n = 0;
  for (const ms of [LAB, LAB + 30 * MIN]) n += (await privada(ms)).n;
  for (const ms of [SEGUIMIENTO, SEGUIMIENTO + 20 * MIN]) n += (await comercial(ms)).n;
  return n;
}
async function labAceptado({ seguimiento = true } = {}) {
  const tel = nuevoTel();
  await laboratorio(); await autorizar(tel);
  const k = await cotizacion({ tel });
  assert.equal(k.esLab, true);
  const z = zernio();
  const s = await solicitar(k, z);
  assert.equal(s.estado, 'enviado', JSON.stringify(s));
  await b.reloj(T + 2 * MIN);
  const p = await pulsar(k, z);
  assert.equal(p.resultado, 'aceptado', JSON.stringify(p));
  if (seguimiento) await permitirSeguimientoLab();
  return { k, z, tel };
}
async function comercialAceptado() {
  await piloto();
  const k = await cotizacion();
  const z = zernio();
  const s = await solicitar(k, z);
  assert.equal(s.estado, 'enviado', JSON.stringify(s));
  await b.reloj(T + 2 * MIN);
  assert.equal((await pulsar(k, z)).resultado, 'aceptado');
  return { k, z };
}
async function rechaza(fn, patron) {
  let m = null; try { await fn(); } catch (e) { m = String(e.message); }
  assert.ok(m !== null, 'se esperaba un rechazo'); assert.match(m, patron);
}

const resultados = [];
const inicio = Date.now();
async function prueba(grupo, id, nombre, fn, { preparado = true } = {}) {
  if (SOLO && !SOLO.includes(id)) return;
  try {
    if (preparado) await preparar();
    const detalle = await fn();
    resultados.push({ grupo, id, nombre, ok: true, detalle: detalle ?? null });
    console.log(`  ✓ ${id} ${nombre}`);
  } catch (e) {
    resultados.push({ grupo, id, nombre, ok: false, error: String(e.message).slice(0, 400) });
    console.log(`  ✗ ${id} ${nombre}\n      ${String(SOLO ? e.stack : e.message).slice(0, SOLO ? 1500 : 400)}`);
  }
}

// ═══════════════ ANTES: la secuencia exacta de Codex contra 797f350a9 ═══════
let antes = null;
if (!SOLO || SOLO.includes('A00')) {
  console.log(`ANTES — implementación del commit ${COMMIT_ANTERIOR}`);
  await abrir({ sql283c: anterior('sql/luna_seguimiento_283c.sql') });
  b.anterior = true;
  await prueba('A', 'A00', 'La implementación anterior reproduce el fallo de Codex (1 envío tras retirar el destinatario)', async () => {
    await b.reset();
    await q('update luna_privada.config_27 set deteccion_desde = $1 where empresa = $2', [iso(T - 72 * H), A]);
    await b.permitirEnvio('automatico');
    const k = await cotizacion();
    await q(`insert into vault.decrypted_secrets values ('luna_283c_prueba_destino', $1)`, [k.tel]);
    await q(anterior('sql/luna_seguimiento_283c_activar.sql').replace('v_responsable uuid := null;', `v_responsable uuid := '${ADMIN_A}';`));
    await q('update luna_privada.consentimiento_c set inicio = $2, excluir_antes_de = $2 where empresa = $1', [A, iso(T - H)]);
    await q('update luna_privada.c_lista_prueba set creado = $1, vence = $2', [iso(T - H), iso(T + 24 * H)]);
    const z = zernio();
    await solicitar(k, z);
    await b.reloj(T + 2 * MIN);
    await pulsar(k, z, 'si');
    const s = await solicitud(k);
    await q('update luna_privada.c_lista_prueba set activo=false');
    const r = await comercial();
    antes = r.n;
    console.log('    ENVIO_SIMULADO_TRAS_QUITAR_DESTINATARIO', antes);
    assert.equal(antes, 1, 'el fallo debe reproducirse en la versión anterior');
    return { ENVIO_SIMULADO_TRAS_QUITAR_DESTINATARIO: antes, modo_guardado: s.modo, es_prueba: s.es_prueba };
  }, { preparado: false });
  await b.cerrar();
}

await abrir();

// ═══════════════ A — DESTINATARIO Y REVOCACIÓN ══════════════════════════════
console.log('A — destinatario y revocación');
await prueba('A', 'A01', 'Fallo de Codex: retirar el número tras aceptar y antes del seguimiento → 0 envíos', async () => {
  // Activación con el procedimiento SQL real, como en X05.
  const tel = nuevoTel();
  await q(`delete from vault.decrypted_secrets where name like 'luna_283c%'`);
  await q(`insert into vault.decrypted_secrets values ('luna_283c_prueba_destino', $1), ('luna_283c_numero_emisor', $2)`, [tel, EMISOR]);
  const previa = await cotizacion({ tel });
  await q(readFileSync('sql/luna_seguimiento_283c_activar.sql', 'utf8').replace('v_responsable uuid := null;', `v_responsable uuid := '${ADMIN_A}';`));
  await q('update luna_privada.consentimiento_c set inicio = $2, excluir_antes_de = $2 where empresa = $1', [A, iso(T - H)]);
  // Orden original de Codex (cotización ANTERIOR a la autorización): ya ni siquiera se pide el permiso.
  await q('update luna_privada.c_lista_prueba set creado = $1, vence = $2', [iso(T - 2 * MIN), iso(T + 24 * H)]);
  const z0 = zernio();
  assert.equal((await solicitar(previa, z0)).motivo, 'oportunidad_comercial_previa'); assert.equal(z0.llamadas, 0);
  // Cotización posterior a la autorización: el flujo de Codex completo.
  const k = await cotizacion({ tel, precioMs: T - MIN });
  const z = zernio();
  assert.equal((await solicitar(k, z)).estado, 'enviado');
  await b.reloj(T + 2 * MIN);
  assert.equal((await pulsar(k, z, 'si')).resultado, 'aceptado');
  await permitirSeguimientoLab();
  assert.equal((await permiso(k)).estado, 'vigente');
  await q('update luna_privada.c_lista_prueba set activo=false');
  const n = await todoLoQueSaldria();
  console.log('    ENVIO_SIMULADO_TRAS_QUITAR_DESTINATARIO', n);
  assert.equal(n, 0);
  const p = await permiso(k); const s = await solicitud(k); const op = await fila('select * from luna_privada.c_lab_operaciones where id = $1', [k.opp.id]);
  assert.deepEqual([p.estado, p.motivo_revocacion], ['cancelado', 'destinatario_retirado']);
  assert.deepEqual([op.estado, op.motivo_cierre], ['invalidada', 'destinatario_retirado']);
  assert.equal(s.envio_estado, 'enviado', 'lo que ya salió conserva su evidencia');
  assert.equal((await fila('select cierre_motivo from luna_privada.c_autorizaciones where id = $1', [s.autorizacion])).cierre_motivo, 'destinatario_retirado');
  assert.equal(await num('select count(*) n from luna_privada.c_lab_seguimientos'), 0, 'ni una reserva');
  assert.equal(await num('select count(*) n from luna_privada.intentos_27'), 0, 'ni un intento comercial');
  return { ENVIO_SIMULADO_TRAS_QUITAR_DESTINATARIO: n, permiso: p.estado, motivo: p.motivo_revocacion, reservas: 0, intentos_comerciales: 0 };
});
await prueba('A', 'A02', 'La autorización vence después de aceptar → 0 envíos', async () => {
  const { k } = await labAceptado();
  await q('update luna_privada.c_lista_prueba set seguimiento_vence = $1, vence = $1', [iso(T + 30 * MIN)]);
  await b.reloj(LAB);
  const p = await permiso(k);
  assert.equal(p.estado, 'vigente', 'nadie lo tocó: lo bloquea la validación, no un proceso previo');
  assert.equal((await srv('lab_reservar', { consentimiento: p.id })).motivo, 'autorizacion_expirada');
  assert.equal(await todoLoQueSaldria(), 0);
  assert.equal((await permiso(k)).motivo_revocacion, 'autorizacion_expirada');
});
await prueba('A', 'A03', 'Retirar con el seguimiento RESERVADO y sin transmitir → 0 envíos', async () => {
  const { k } = await labAceptado();
  const r = await privada(LAB, { trasReservar: retirar });
  assert.equal(r.n, 0); assert.deepEqual(r.motivos, { destinatario_retirado: 1 });
  const g = await seguimientoLab(k);
  assert.deepEqual([g.estado, g.motivo], ['cancelado', 'destinatario_retirado']);
  assert.equal(await todoLoQueSaldria(), 0);
  // Lo mismo en la SOLICITUD de permiso: reservada y retirada antes del control.
  await preparar(); await laboratorio(); const tel = nuevoTel(); await autorizar(tel);
  const k2 = await cotizacion({ tel });
  const res = await srv('reservar', { oportunidad: k2.opp.id });
  assert.equal(res.ok, true);
  await retirar();
  const ctl = await srv('control', { solicitud: res.solicitud, clave: res.clave });
  assert.deepEqual([ctl.ok, ctl.motivo], [false, 'destinatario_retirado']);
});
await prueba('A', 'A04', 'Revocar después de encolar y antes de la transmisión final → 0 envíos (privado y comercial)', async () => {
  const revocar = async (k) => b.comoUsuario(ADMIN_A, `select public.luna283c_admin('revocar', $1::jsonb) r`, [JSON.stringify({ consentimiento: (await permiso(k)).id })]);
  const { k } = await labAceptado();
  const r = await privada(LAB, { trasReservar: () => revocar(k) });
  assert.equal(r.n, 0); assert.deepEqual(r.motivos, { autorizacion_revocada: 1 });
  assert.equal(await todoLoQueSaldria(), 0);
  await preparar();
  const c = await comercialAceptado();
  const rc = await comercial(SEGUIMIENTO, { trasPreparar: () => revocar(c.k) });
  assert.equal(rc.n, 0, JSON.stringify(rc.conteo)); assert.equal(rc.conteo.cancelado_ultimo_control, 1);
  assert.equal((await comercial(SEGUIMIENTO + 20 * MIN)).n, 0);
  assert.equal((await permiso(c.k)).estado, 'revocado');
});
await prueba('A', 'A05', 'Retirar y volver a agregar el mismo número → lo anterior sigue invalidado', async () => {
  const { k, z, tel } = await labAceptado();
  const viejo = await permiso(k);
  await retirar();
  await b.reloj(T + 10 * MIN);
  await autorizar(tel, T + 10 * MIN);
  await permitirSeguimientoLab();
  const l = await fila('select * from luna_privada.c_lista_prueba');
  assert.notEqual(l.autorizacion, viejo.autorizacion, 'identidad nueva');
  assert.equal(await todoLoQueSaldria(), 0);
  assert.equal((await permiso(k)).estado, 'cancelado');
  assert.notEqual((await pulsar(k, z, 'si', T + 12 * MIN)).resultado, 'aceptado');
  // Aunque alguien repusiera el permiso a mano, la identidad de la autorización no coincide.
  await q(`update luna_privada.b1_consentimientos set estado = 'vigente' where id = $1`, [viejo.id]);
  await b.reloj(LAB);
  assert.equal((await srv('lab_reservar', { consentimiento: viejo.id })).motivo, 'autorizacion_reemplazada');
  await rechaza(() => q('update luna_privada.b1_consentimientos set autorizacion = $1 where id = $2', [l.autorizacion, viejo.id]), /no se puede cambiar/);
  // Extender la vigencia sin retirar NO cambia la identidad.
  await q('update luna_privada.c_lista_prueba set vence = $1', [iso(T + 40 * H)]);
  assert.equal((await fila('select autorizacion from luna_privada.c_lista_prueba')).autorizacion, l.autorizacion);
});
await prueba('A', 'A06', 'Cambio de número, cuenta o conversación después del permiso → 0 envíos al original y al nuevo', async () => {
  const cambios = { destinatario_no_coincide: `customer_phone = '8095559876'`,
    cuenta_no_coincide: `metadata = metadata || '{"zernio_account_id":"cuenta-b"}'`, conversacion_no_coincide: `metadata = metadata || '{"zernio_conversation_id":"zc-otra"}'` };
  for (const [motivo, set] of Object.entries(cambios)) {
    for (const hacer of [labAceptado, comercialAceptado]) {
      await preparar();
      const { k } = await hacer();
      const orig = await fila('select customer_phone, metadata from sales_conversations where id = $1', [k.chat]);
      await q(`update sales_conversations set ${set} where id = $1`, [k.chat]);
      assert.equal((await permiso(k)).motivo_revocacion, motivo);
      assert.equal(await todoLoQueSaldria(), 0, motivo);
      // Volver al dato original tampoco lo revive.
      await q('update sales_conversations set customer_phone = $1, metadata = $2 where id = $3', [orig.customer_phone, orig.metadata, k.chat]);
      assert.equal(await todoLoQueSaldria(), 0, motivo + ' (vuelta)');
    }
  }
  // La validación no depende del disparador: con él apagado, bloquea igual.
  await preparar();
  const { k } = await labAceptado();
  await q('alter table sales_conversations disable trigger luna283c_identidad');
  await q(`update sales_conversations set customer_phone = '8095559876' where id = $1`, [k.chat]);
  await b.reloj(LAB);
  assert.equal((await srv('lab_reservar', { consentimiento: (await permiso(k)).id })).motivo, 'destinatario_no_coincide');
  await q('alter table sales_conversations enable trigger luna283c_identidad');
});

// ═══════════════ B — AISLAMIENTO ════════════════════════════════════════════
console.log('B — aislamiento');
await prueba('B', 'B01', 'Permiso de laboratorio usado en modo comercial → bloqueado', async () => {
  const { k } = await labAceptado();
  const c = await cotizacion();              // oportunidad comercial real de otro cliente
  const p = await permiso(k);
  await rechaza(() => q('update luna_privada.b1_consentimientos set oportunidad = $1 where id = $2', [c.opp.id, p.id]), /no se puede cambiar/);
  await rechaza(() => q(`update luna_privada.b1_consentimientos set modo = 'real', es_prueba = false, entorno = 'comercial' where id = $1`, [p.id]), /no se puede cambiar/);
  // Permiso de prueba forzado sobre una oportunidad comercial (sin disparadores): el control comercial lo rechaza.
  await q('alter table luna_privada.b1_consentimientos disable trigger c_origen_consentimiento');
  await q('update luna_privada.b1_consentimientos set oportunidad = $1, telefono = $2, chat = $3 where id = $4', [c.opp.id, c.tel, c.chat, p.id]);
  await q('alter table luna_privada.b1_consentimientos enable trigger c_origen_consentimiento');
  assert.equal((await fila('select luna_privada.permiso_boton_estado_b2($1) r', [c.opp.id])).r.motivo, 'permiso_de_prueba_no_comercial');
  await piloto();
  assert.equal((await comercial()).n, 0);
});
await prueba('B', 'B02', 'Permiso comercial usado en laboratorio → bloqueado', async () => {
  const { k } = await comercialAceptado();
  const p = await permiso(k);
  assert.equal((await srv('lab_reservar', { consentimiento: p.id })).motivo, 'entorno_incorrecto');
  await laboratorio(); await autorizar(k.tel); await permitirSeguimientoLab();
  assert.equal((await srv('lab_reservar', { consentimiento: p.id })).motivo, 'entorno_incorrecto');
  assert.equal((await permiso(k)).motivo_revocacion, 'entorno_incorrecto', 'cambiar de entorno cerró el permiso comercial');
  assert.equal(await todoLoQueSaldria(), 0);
});
await prueba('B', 'B03', 'Laboratorio con oportunidades comerciales existentes → ninguna recibe solicitudes privadas', async () => {
  const tel = nuevoTel();
  const ks = [await cotizacion(), await cotizacion(), await cotizacion({ tel })];
  await laboratorio(); await autorizar(tel, T - MIN);
  assert.deepEqual(await Promise.all(ks.map(motivoSol)), ['fuera_de_la_lista_de_prueba', 'fuera_de_la_lista_de_prueba', 'oportunidad_comercial_previa']);
  for (const entorno of ['laboratorio', 'comercial', undefined]) {
    const z = zernio();
    const r = await ejecutarSolicitudes({ servicio: srv, enviar: (x) => z.enviar(x), envioReal: true, entorno });
    assert.equal(r.candidatas, 0); assert.equal(z.llamadas, 0);
  }
  for (const k of ks) { const z = zernio(); await solicitar(k, z); assert.equal(z.llamadas, 0); }
});
await prueba('B', 'B04', 'Laboratorio → piloto después de aceptar: el permiso de prueba no se convierte en comercial', async () => {
  const { k, z } = await labAceptado();
  const p0 = await permiso(k);
  assert.deepEqual([p0.modo, p0.es_prueba, p0.entorno], ['laboratorio', true, 'laboratorio']);
  await config({ laboratorio: false }); await piloto();
  assert.equal(await todoLoQueSaldria(), 0);
  const p = await permiso(k);
  assert.deepEqual([p.modo, p.es_prueba, p.entorno, p.autorizacion], [p0.modo, p0.es_prueba, p0.entorno, p0.autorizacion]);
  assert.deepEqual([p.estado, p.motivo_revocacion], ['cancelado', 'laboratorio_desactivado']);
  assert.notEqual((await pulsar(k, z, 'si', T + 5 * MIN)).resultado, 'aceptado');
  await b.evaluar();
  assert.equal(await num('select count(*) n from luna_privada.oportunidades_27'), 0, 'la cotización de prueba no pasa a comercial');
});
await prueba('B', 'B05', 'Contacto personal, número emisor, propietario o destinatario no autorizado → bloqueado', async () => {
  await laboratorio();
  await rechaza(() => autorizar(EMISOR), /emisor/);
  const casos = {};
  const tel = nuevoTel(); await autorizar(tel);
  const k = await cotizacion({ tel });
  for (const modo of ['personal', 'suplidor', 'interno']) {
    await q(`insert into luna_prod.contacto_modo (tenant_id, clave, modo, cambiado_en) values ($1, $2, $3, $4) on conflict (tenant_id, clave) do update set modo = excluded.modo`, [A, 'tel:' + tel, modo, iso(T - H)]);
    casos[modo] = await motivoSol(k); assert.equal(casos[modo], 'contacto_' + modo);
  }
  await q('truncate luna_prod.contacto_modo');
  await q('update luna_privada.b3_config set destinatario_hash = luna_privada.b3_hash($1) where empresa = $2', [tel, A]);
  casos.propietario = await motivoSol(k); assert.equal(casos.propietario, 'numero_del_propietario');
  await q('update luna_privada.b3_config set destinatario_hash = null');
  await config({ emisor_hash: (await fila('select luna_privada.b3_hash($1) h', [tel])).h });
  casos.emisor = await motivoSol(k); assert.equal(casos.emisor, 'numero_emisor');
  await rechaza(() => config({ emisor_hash: null }), /lab_emisor/);
  await laboratorio();
  const otro = await cotizacion();
  casos.no_autorizado = await motivoSol(otro); assert.equal(casos.no_autorizado, 'fuera_de_la_lista_de_prueba');
  await rechaza(() => autorizar(nuevoTel()), /c_lista_prueba_una/);   // una sola identidad de prueba
  return casos;
});
await prueba('B', 'B06', 'Camino positivo del laboratorio: solo el destinatario privado, una vez, sin tocar lo comercial', async () => {
  const comercialAntes = async () => ({
    oportunidades: await num('select count(*) n from luna_privada.oportunidades_27'), intentos: await num('select count(*) n from luna_privada.intentos_27'),
    permisos: await num(`select count(*) n from luna_privada.b1_consentimientos where modo = 'real'`), solicitudes: await num(`select count(*) n from luna_privada.b1_solicitudes where modo = 'real'`),
    salientes: await num(`select count(*) n from sales_messages where sender_type = 'agent' and coalesce(raw_data->>'autor', '') <> 'agente'`), eventos27: await num('select count(*) n from luna_privada.eventos_27') });
  const a0 = await comercialAntes();
  const { k, z } = await labAceptado({ seguimiento: false });
  assert.equal(z.recibido[0].conversacion, k.zc);
  // Sin la autorización INDEPENDIENTE del seguimiento, no sale.
  const p = await permiso(k);
  await b.reloj(LAB);
  assert.equal((await srv('lab_reservar', { consentimiento: p.id })).motivo, 'seguimiento_privado_no_autorizado');
  assert.equal((await privada()).n, 0);
  await permitirSeguimientoLab();
  // Sin el secreto propio, tampoco.
  assert.equal((await privada(LAB, { envioReal: false })).n, 0);
  const r = await privada();
  assert.equal(r.n, 1, JSON.stringify(r)); assert.equal(r.enviados, 1);
  const x = r.z.recibido[0];
  assert.deepEqual([x.conversacion, x.cuenta], [k.zc, 'cuenta-a']);
  assert.ok(!JSON.stringify(x).includes(k.tel) && !/RD\$/.test(x.texto));
  assert.equal((await permiso(k)).estado, 'consumido');
  assert.equal(await todoLoQueSaldria(), 0, 'uno solo, por ninguna de las dos rutas');
  assert.deepEqual(await comercialAntes(), a0, 'ninguna tabla comercial cambió');
  const est = await b.comoUsuario(ADMIN_A, `select public.luna283c_admin('estado', '{}'::jsonb) r`);
  assert.deepEqual([est.solicitudes, est.respuestas, est.seguimientos.enviados], [{}, {}, 0]);
  assert.deepEqual([est.laboratorio.solicitudes, est.laboratorio.seguimientos], [1, { enviado: 1 }]);
  const c = await fila(`select solicitud_real, captura_real, seguimiento_piloto from luna_privada.consentimiento_c where empresa = $1`, [A]);
  assert.ok(!c.solicitud_real && !c.captura_real && !c.seguimiento_piloto, 'el piloto comercial sigue apagado');
  return { envios: 1, comercial_sin_cambios: a0 };
});

// ═══════════════ C — PAUSA Y CONCURRENCIA ═══════════════════════════════════
console.log('C — pausa y concurrencia');
const pausar = () => b.comoUsuario(ADMIN_A, `select public.luna283c_admin('pausar', '{"motivo":"prueba"}'::jsonb) r`);
const quitarPausa = () => config({ pausa: false, pausa_motivo: null });
await prueba('C', 'C01', 'Pausa antes de pedir permiso → 0 solicitudes (privadas y comerciales)', async () => {
  const tel = nuevoTel(); await laboratorio(); await autorizar(tel);
  const k = await cotizacion({ tel }); await pausar();
  const z = zernio();
  assert.equal((await solicitar(k, z)).motivo, 'pausa_emergencia');
  await preparar(); await piloto(); const k2 = await cotizacion(); await pausar();
  assert.equal((await solicitar(k2, z)).motivo, 'pausa_emergencia');
  assert.equal(z.llamadas, 0);
});
await prueba('C', 'C02', 'Pausa tras el permiso y antes del seguimiento → 0; quitarla no lo reactiva; un «Sí» en pausa no vale', async () => {
  for (const hacer of [labAceptado, comercialAceptado]) {
    await preparar();
    const { k, z } = await hacer();
    await pausar();
    assert.equal(await todoLoQueSaldria(), 0);
    assert.deepEqual([(await permiso(k)).estado, (await permiso(k)).motivo_revocacion], ['cancelado', 'pausa_emergencia']);
    await quitarPausa();
    assert.equal(await todoLoQueSaldria(), 0, 'quitar la pausa no reactiva');
    assert.notEqual((await pulsar(k, z, 'si', T + 6 * MIN)).resultado, 'aceptado');
  }
  // Pausa general (config_27) y «Sí» que llega durante la pausa.
  await preparar(); await piloto();
  const k = await cotizacion(); const z = zernio(); await solicitar(k, z);
  await q('update luna_privada.config_27 set pausa = true where empresa = $1', [A]);
  await b.reloj(T + 2 * MIN);
  assert.equal((await pulsar(k, z, 'si')).resultado, 'rechazado');
  await q('update luna_privada.config_27 set pausa = false where empresa = $1', [A]);
  assert.equal(await permiso(k), undefined); assert.equal(await todoLoQueSaldria(), 0);
});
await prueba('C', 'C03', 'Pausa con un envío reservado → 0 transmisiones posteriores', async () => {
  const { k } = await labAceptado();
  const r = await privada(LAB, { trasReservar: pausar });
  assert.equal(r.n, 0); assert.deepEqual(r.motivos, { pausa_emergencia: 1 }); assert.equal((await seguimientoLab(k)).estado, 'cancelado');
  for (const punto of ['trasReservar', 'trasPreparar']) {
    await preparar();
    const c = await comercialAceptado();
    const rc = await comercial(SEGUIMIENTO, { [punto]: pausar });
    assert.equal(rc.n, 0, punto + JSON.stringify(rc.conteo));
    const i = await fila('select estado, cancelado_motivo from luna_privada.intentos_27 where oportunidad = $1', [c.k.opp.id]);
    assert.equal(i.estado, 'cancelado');
    await quitarPausa();
    assert.equal((await comercial(SEGUIMIENTO + 20 * MIN)).n, 0);
  }
});
await prueba('C', 'C04', 'Revocación o «No» recibidos durante la pausa → se procesan y permanecen', async () => {
  // «No» por botón en pausa, sin permiso previo.
  await piloto(); const k = await cotizacion(); const z = zernio(); await solicitar(k, z); await pausar();
  await b.reloj(T + 2 * MIN);
  assert.equal((await pulsar(k, z, 'no')).resultado, 'aceptado');
  assert.equal((await permiso(k)).estado, 'rechazado');
  // También con la captura comercial apagada del todo.
  await preparar(); await piloto(); const k1 = await cotizacion(); const z1 = zernio(); await solicitar(k1, z1);
  await config({ solicitud_real: false, seguimiento_piloto: false, captura_real: false });
  await b.reloj(T + 2 * MIN);
  assert.equal((await pulsar(k1, z1, 'no')).resultado, 'aceptado');
  // Texto libre en pausa (laboratorio y comercial).
  for (const hacer of [labAceptado, comercialAceptado]) {
    await preparar();
    const { k: k2, z: z2 } = await hacer();
    await pausar();
    const t = await texto(k2, 'No me escriban más', T + 5 * MIN);
    assert.equal(t.aplicado, true, JSON.stringify(t));
    assert.equal(await num(`select count(*) n from luna_privada.b1_eventos where tipo = 'revocacion_texto'`), 1);
    await quitarPausa();
    assert.notEqual((await pulsar(k2, z2, 'si', T + 8 * MIN)).resultado, 'aceptado');
    assert.equal(await todoLoQueSaldria(), 0);
  }
});
await prueba('C', 'C05', 'Diez ejecuciones concurrentes autorizadas → como máximo una transmisión', async () => {
  const { k } = await labAceptado();
  await b.reloj(LAB);
  const z = zernio();
  await Promise.all(Array.from({ length: 10 }, () => ejecutarSeguimientosLab({ servicio: srv, enviar: (x) => z.enviar(x), envioReal: true })));
  envios.seguimientos_laboratorio += z.llamadas;
  assert.equal(z.llamadas, 1);
  assert.equal(await num('select count(*) n from luna_privada.c_lab_seguimientos'), 1);
  // Diez controles sobre la misma reserva: uno solo la reclama.
  await preparar();
  const o = await labAceptado(); await b.reloj(LAB);
  const r = await srv('lab_reservar', { consentimiento: (await permiso(o.k)).id });
  const cs = await Promise.all(Array.from({ length: 10 }, () => srv('lab_control', { seguimiento: r.seguimiento, clave: r.clave })));
  assert.equal(cs.filter((c) => c.ok).length, 1);
  assert.equal((await srv('lab_control', { seguimiento: r.seguimiento, clave: 'otra' })).motivo, 'identidad_de_la_operacion_no_coincide');
  // Comercial: diez lotes a la vez.
  await preparar(); await comercialAceptado();
  await b.reloj(SEGUIMIENTO); await b.evaluar();
  const prov = proveedorFalso('ok');
  await Promise.all(Array.from({ length: 10 }, () => ejecutarLote({ rpc: (f, a) => b.rpcServicio(f, a), envioReal: true, enviar: (x) => prov.enviar(x), historial: (x) => prov.historial(x) }).catch(() => null)));
  envios.seguimientos_comerciales += prov.envios;
  assert.equal(prov.envios, 1);
  return { laboratorio: z.llamadas, controles_ganadores: 1, comercial: prov.envios };
});
await prueba('C', 'C06', 'Diez ejecuciones concurrentes con la autorización retirada → 0 transmisiones', async () => {
  const { k } = await labAceptado();
  await b.reloj(LAB);
  const z = zernio();
  // Los diez arrancan y, tras la única reserva posible, se retira el destinatario.
  await Promise.all(Array.from({ length: 10 }, () => ejecutarSeguimientosLab({ servicio: srv, enviar: (x) => z.enviar(x), envioReal: true, trasReservar: retirar })));
  assert.equal(z.llamadas, 0);
  await Promise.all(Array.from({ length: 10 }, () => ejecutarSeguimientosLab({ servicio: srv, enviar: (x) => z.enviar(x), envioReal: true })));
  assert.equal(z.llamadas, 0); assert.equal((await permiso(k)).estado, 'cancelado');
  assert.equal(await todoLoQueSaldria(), 0);
});
await prueba('C', 'C07', 'Resultado incierto y luego revocación → sin reenvío; conciliación solo de lectura', async () => {
  const { k } = await labAceptado();
  const z = zernio('excepcion');
  const r = await privada(LAB, {}, z);
  assert.equal(r.n, 1); assert.equal(r.inciertos, 1);
  await retirar();
  assert.equal((await seguimientoLab(k)).estado, 'incierto', 'se conserva como incierto');
  assert.equal(await todoLoQueSaldria(), 0);
  // La función se cayó a mitad (transmitiendo sin registro): el barrido la deja incierta, no la repite.
  await preparar();
  const o = await labAceptado(); await b.reloj(LAB);
  const s = await srv('lab_reservar', { consentimiento: (await permiso(o.k)).id });
  assert.equal((await srv('lab_control', { seguimiento: s.seguimiento, clave: s.clave })).ok, true);
  await b.reloj(LAB + 15 * MIN); await srv('barrer');
  assert.equal((await seguimientoLab(o.k)).estado, 'incierto'); assert.equal((await permiso(o.k)).estado, 'incierto');
  // Comercial: incierto + revocación.
  await preparar();
  const c = await comercialAceptado();
  const prov = proveedorFalso(() => { throw new Error('ECONNRESET'); });
  assert.equal((await comercial(SEGUIMIENTO, {}, prov)).n, 1);
  await pausar(); await quitarPausa();
  prov.modo = 'ok';
  assert.equal((await comercial(SEGUIMIENTO + 10 * MIN, {}, prov)).n, 0);
  assert.equal((await fila('select estado from luna_privada.intentos_27 where oportunidad = $1', [c.k.opp.id])).estado, 'incierto');
});

// ═══════════════ S — SEGURIDAD Y REVERSIÓN ══════════════════════════════════
console.log('S — permisos y reversión');
await prueba('S', 'S01', 'La app no puede llamar las funciones internas ni leer las tablas; otra empresa no ve nada; laboratorio y comercial son excluyentes', async () => {
  assert.equal(await num(`select count(*) n from pg_proc p, unnest(array['anon','authenticated']) r where p.pronamespace = 'luna_privada'::regnamespace and p.proname like 'c\\_%' and has_function_privilege(r, p.oid, 'execute')`), 0);
  assert.equal(await num(`select count(*) n from unnest(array['public.luna283c_servicio(uuid,text,jsonb)','public.luna283c_texto_webhook(jsonb)','public.luna283b2_boton_webhook(jsonb)']) f, unnest(array['anon','authenticated']) r where has_function_privilege(r, f, 'execute')`), 0);
  assert.equal(await num(`select count(*) n from pg_class c, unnest(array['anon','authenticated']) r where c.relnamespace = 'luna_privada'::regnamespace and c.relname ~ '^(c_|consentimiento_c)' and c.relkind = 'r' and (has_table_privilege(r, c.oid, 'select') or not c.relrowsecurity)`), 0);
  assert.equal(await num(`select count(*) n from pg_proc p where p.pronamespace in ('luna_privada'::regnamespace, 'public'::regnamespace) and p.prosecdef and p.proname ~ '^(c_|luna283c_|luna283b2_boton)' and not coalesce(array_to_string(p.proconfig, ',') ~ 'search_path', false)`), 0);
  await rechaza(() => config({ modo: 'laboratorio', laboratorio: true, solicitud_real: true, captura_real: true, seguimiento_piloto: false, emisor_hash: 'x', ...BASE() }), /consentimiento_c_entorno/);
  await labAceptado();
  const estB = await b.comoUsuario('0b000000-0000-0000-0000-00000000000b', `select public.luna283c_admin('estado', '{}'::jsonb) r`);
  assert.equal(estB.laboratorio.solicitudes, 0);
  // El registro técnico no contiene teléfonos.
  assert.equal(await num(`select count(*) n from luna_privada.b1_eventos where datos::text ~ '(809|829|849)[0-9]{7}'`), 0);
  // Retirar desde la administración.
  const r = await b.comoUsuario(ADMIN_A, `select public.luna283c_admin('retirar_prueba', '{}'::jsonb) r`);
  assert.equal(r.retirados, 1); assert.equal(await todoLoQueSaldria(), 0);
  void B;
});
await prueba('S', 'S02', 'Reversión con operaciones pendientes: nada se reactiva; reinstalar queda apagado', async () => {
  const lab = await labAceptado();
  await config({ laboratorio: false });
  const c = await comercialAceptado();
  await b.reloj(SEGUIMIENTO); await b.evaluar();
  await srvReservarComercial(c.k);
  assert.equal(await num(`select count(*) n from luna_privada.intentos_27 where estado = 'reservado'`), 1);
  await q(readFileSync('sql/luna_seguimiento_283c_revertir.sql', 'utf8'));
  await q(readFileSync('sql/luna_seguimiento_283c_revertir.sql', 'utf8'));   // idempotente
  assert.equal(await num(`select count(*) n from luna_privada.intentos_27 where estado = 'reservado'`), 0);
  assert.equal(await num(`select count(*) n from luna_privada.b1_consentimientos where estado in ('vigente', 'reservado')`), 0);
  assert.equal(await num(`select count(*) n from luna_privada.c_respaldo_lab_b1_consentimientos where oportunidad = $1`, [lab.k.opp.id]), 1, 'la evidencia de la prueba se conserva aparte');
  const prov = proveedorFalso('ok');
  await ejecutarLote({ rpc: (f, a) => b.rpcServicio(f, a), envioReal: true, enviar: (x) => prov.enviar(x), historial: (x) => prov.historial(x) });
  assert.equal(prov.envios, 0);
  assert.equal(await num(`select count(*) n from pg_trigger where tgname like 'luna283c%' or tgname like 'c\\_origen%'`), 0);
  // Las funciones restauradas son las de producción.
  const huella = async (f) => createHash('sha256').update((await fila(`select pg_get_functiondef($1::regprocedure) d`, [f])).d.replace(/\s+/g, ' ')).digest('hex').slice(0, 16);
  const restauradas = { boton: await huella('public.luna283b2_boton_webhook(jsonb)'), evento: await huella('luna_privada.b1_procesar_evento(jsonb)') };
  await q(readFileSync('sql/luna_seguimiento_283c.sql', 'utf8'));
  const x = await fila('select * from luna_privada.consentimiento_c where empresa = $1', [A]);
  assert.ok(!x.laboratorio && !x.solicitud_real && !x.captura_real && !x.seguimiento_piloto);
  assert.equal((await comercial(SEGUIMIENTO + 20 * MIN)).n, 0);
  return restauradas;
});
async function srvReservarComercial(k) { return b.rpcServicio('luna27_reservar', { p_oportunidad: k.opp.id }); }

// ═══════════════ D — REGRESIÓN COMERCIAL (evidencia de probar-luna283c.mjs) ═
const REGRESION = { D01: ['A02', 'Consentimiento válido mediante botón'], D02: ['A03', 'Rechazo del consentimiento'], D03: ['A07', 'Compra antes del seguimiento'],
  D04: ['A08', 'El cliente vuelve a escribir'], D05: ['A05', '«Sí» escrito no es consentimiento'], D06: ['D01', 'Flujo comercial completo con proveedor simulado'], D07: ['B02', 'Aislamiento entre empresas'] };
if (!SOLO) {
  console.log('D — regresión comercial (scripts/probar-luna283c.mjs)');
  const P = JSON.parse(readFileSync('docs/evidencias/luna283c/pruebas-283c.json', 'utf8'));
  const sha = createHash('sha256').update(readFileSync('sql/luna_seguimiento_283c.sql', 'utf8').replace(/\r\n/g, '\n')).digest('hex');
  for (const [id, [origen, nombre]] of Object.entries(REGRESION)) {
    const r = P.resultados.find((x) => x.id === origen);
    const ok = !!r?.ok && P.migracion_sha256 === sha;   // evidencia de ESTA versión de la migración
    resultados.push({ grupo: 'D', id, nombre, ok, detalle: { suite: 'probar-luna283c.mjs', prueba: origen, generado: P.generado } });
    console.log(`  ${ok ? '✓' : '✗'} ${id} ${nombre} (${origen})`);
  }
}

const ok = resultados.filter((r) => r.ok).length;
console.log(`\n${ok}/${resultados.length} pruebas · llamadas de red reales: ${llamadasReales} · ${Math.round((Date.now() - inicio) / 1000)} s`);
if (!SOLO) {
  mkdirSync('docs/evidencias/luna283c1', { recursive: true });
  writeFileSync('docs/evidencias/luna283c1/pruebas-283c1.json', JSON.stringify({
    etapa: '2.8.3-C.1', generado: new Date().toISOString(), banco: 'PostgreSQL 17 aislado y temporal; reloj controlado', proveedor: 'Zernio FALSO; red real bloqueada',
    gpt: 'ninguna llamada', costo_openai_usd: 0, llamadas_red_reales: llamadasReales,
    fallo_codex: { prueba: 'ENVIO_SIMULADO_TRAS_QUITAR_DESTINATARIO', antes: { commit: COMMIT_ANTERIOR, resultado: antes },
      despues: resultados.find((r) => r.id === 'A01')?.detalle?.ENVIO_SIMULADO_TRAS_QUITAR_DESTINATARIO ?? null },
    envios_al_proveedor_falso: envios, ok, total: resultados.length, resultados }, null, 2) + '\n');
}
await b.cerrar();
if (ok !== resultados.length || llamadasReales !== 0) process.exit(1);
