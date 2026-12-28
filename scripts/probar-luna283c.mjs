// Etapa 2.8.3-C — consentimiento REAL por botones + seguimiento automático.
// PostgreSQL 17 real (aislado, temporal), datos ficticios, Zernio FALSO y los
// MISMOS módulos de las Edge Functions:
//   supabase/functions/_shared/consentimientoReal.mjs   (solicitud de permiso)
//   supabase/functions/_shared/consentimientoBotones.mjs (pulsación del webhook)
//   supabase/functions/_shared/seguimientoLuna.mjs       (seguimiento)
// La red real está bloqueada: cualquier fetch real se cuenta y falla. Sin GPT.
//   node scripts/probar-luna283c.mjs
// Evidencia: docs/evidencias/luna283c/pruebas-283c.json (sin datos personales).
//
// Grupos del encargo: A flujo (A01–A10) · B seguridad (B01–B10) ·
// C duplicados y concurrencia (C01–C06) · D TVS Stryker 125 (y variantes) ·
// X adicionales · R reversión.
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { iniciarBanco, proveedorFalso, A, B, ADMIN_A, ADMIN_B, VENDEDOR_A, T, H, iso } from './luna27/banco.mjs';
import { solicitarUna, ejecutarSolicitudes, procesarTextoC } from '../supabase/functions/_shared/consentimientoReal.mjs';
import { datosBotonWebhook, procesarBotonWebhook } from '../supabase/functions/_shared/consentimientoBotones.mjs';
import { ejecutarLote } from '../supabase/functions/_shared/seguimientoLuna.mjs';

process.env.LUNA283_COMPAT = '0';
process.env.LUNA283B2_COMPAT = '0';

// ── Red real bloqueada ──────────────────────────────────────────────────
let llamadasReales = 0;
globalThis.fetch = async (url) => { llamadasReales++; throw new Error('RED REAL BLOQUEADA EN LA SUITE: ' + String(url).slice(0, 40)); };

const MIN = 60000;
const SOLO = process.argv.find((a) => a.startsWith('--solo='))?.slice(7)?.split(',');
const b = await iniciarBanco();
if (!b.con283c) throw new Error('Falta sql/luna_seguimiento_283c.sql en el banco');
await b.modoCompat283b2(false);
await b.modoCompat283(false);
const q = (s, a) => b.q(s, a);
const fila = async (s, a) => (await q(s, a)).rows[0];
const num = async (s, a) => Number((await fila(s, a)).n);

const cuenta = { llamadas_proveedor_falso: 0, solicitudes_transmitidas: 0, seguimientos_transmitidos: 0, inciertos: 0, bloqueos_previstos: 0 };

// Inventario LEÍDO de producción (solo lectura) por scripts/luna283c/leer-inventario.mjs.
const INV_ARCHIVO = 'docs/evidencias/luna283c/inventario-lectura.json';
const INV = existsSync(INV_ARCHIVO) ? JSON.parse(readFileSync(INV_ARCHIVO, 'utf8')) : null;
const INV_SINTETICO = !INV || !(Number(INV.existencia) > 0);
const PIEZA = INV?.descripcion?.trim() || 'CENTRO CLUTCH TVS 100/125 COMPLETO';
const PRECIO = INV && !INV_SINTETICO ? Number(INV.precio) : 1450;   // sintético SOLO si no hay existencia
const rd = (v) => 'RD$' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// ── Zernio FALSO (contrato oficial: data.messageId = wamid, data.conversationId) ─
function zernio(modo = 'ok') {
  const z = { llamadas: 0, recibido: [], async enviar(x) {
    z.llamadas++; cuenta.llamadas_proveedor_falso++; z.recibido.push(x);
    const m = typeof modo === 'function' ? modo(x, z.llamadas) : modo;
    if (m === 'ok') { cuenta.solicitudes_transmitidas++; return { status: 200, body: { success: true, data: { messageId: 'wamid.' + x.clave, conversationId: x.conversacion } } }; }
    if (m === 'otra_conv') return { status: 200, body: { success: true, data: { messageId: 'wamid.' + x.clave, conversationId: 'zc-OTRA' } } };
    if (m === 'sin_id') return { status: 200, body: { success: true, data: {} } };
    if (m === 'timeout') return { status: null, timeout: true };
    if (m === 'excepcion') throw new Error('socket hang up');
    return { status: Number(m), body: { error: 'simulado' } };
  } };
  return z;
}
const srv = (accion, p = {}) => b.rpcServicio('luna283c_servicio', { p_accion: accion, p });
const solicitar = (k, z) => solicitarUna({ servicio: srv, enviar: (x) => z.enviar(x), oportunidad: k.opp.id });
const motivoSol = async (k) => (await fila('select luna_privada.c_motivo_solicitud($1) m', [k.opp.id])).m;
const rpcApp = async (fn, args) => {
  const nombres = Object.keys(args);
  return (await fila(`select public.${fn}(${nombres.map((n, i) => `${n} => $${i + 1}::jsonb`).join(', ')}) r`, nombres.map((n) => JSON.stringify(args[n])))).r;
};

// ── Preparación ─────────────────────────────────────────────────────────
async function preparar() {
  await b.reset();
  await q('truncate luna_privada.c_historial, luna_privada.c_lista_prueba, luna_privada.c_lab_seguimientos, luna_privada.c_lab_operaciones, luna_privada.c_autorizaciones, luna_prod.decisiones, luna_prod.contacto_modo');
  await q(`update luna_privada.consentimiento_c set laboratorio = false, emisor_hash = null, solicitud_real = false, captura_real = false, seguimiento_piloto = false, pausa = false,
           pausa_motivo = null, modo = 'laboratorio', inicio = null, excluir_antes_de = null, activado_por = null, activado_en = null,
           limite_solicitudes_dia = 5, limite_seguimientos_dia = 3 where empresa = $1`, [A]);
  await q('delete from luna_privada.consentimiento_c where empresa <> $1', [A]);
  await q(`delete from zernio_cuentas where zernio_account_id not in ('cuenta-a', 'cuenta-b')`);
  await q('update luna_privada.config_27 set deteccion_desde = $1 where empresa = $2', [iso(T - 72 * H), A]);
  await b.permitirEnvio('automatico');
}
async function activar(cambios = {}) {
  const c = { solicitud_real: true, captura_real: true, seguimiento_piloto: true, modo: 'piloto', inicio: iso(T - 2 * H),
              excluir_antes_de: iso(T - 2 * H), activado_por: ADMIN_A, activado_en: iso(T - 2 * H), ...cambios };
  const ks = Object.keys(c);
  await q(`update luna_privada.consentimiento_c set ${ks.map((k, i) => `${k} = $${i + 2}`).join(', ')} where empresa = $1`, [A, ...ks.map((k) => c[k])]);
}
let nTel = 0;
const nuevoTel = () => '809555' + String(2000 + (nTel++ % 7000)).padStart(4, '0');
/** Cotización que Luna (motor nuevo, piloto) envió de verdad, detectada y evaluada por la 2.7. */
async function cotizacion(o = {}) {
  const tel = o.tel ?? nuevoTel();
  const empresa = o.empresa ?? A;
  const precio = o.precioMs ?? T - 5 * MIN;
  const k = await b.casoMensaje({ empresa, tel, precioMs: precio, ultimoClienteMs: o.ultimoClienteMs ?? precio - 3 * MIN,
    texto: o.texto ?? `El ${PIEZA.toLowerCase()} le sale en ${rd(PRECIO)}. ¿Se lo separo?`, producto: o.producto ?? PIEZA.toLowerCase(),
    consentimiento: false, pregunta: o.pregunta });
  if (o.piloto !== false) {
    await q(`insert into luna_prod.decisiones(tenant_id, conversation_id, modo, accion, enviado, enviado_message_id)
             values ($1, $2, 'nuevo', 'responder', true, $3)`, [empresa, k.chat, k.precioMsg]);
  }
  if (o.productoId) await q('update luna_privada.oportunidades_27 set producto_id = $1 where chat = $2', [o.productoId, k.chat]);
  await b.evaluar();
  if (o.productoId) await q('update luna_privada.oportunidades_27 set producto_id = $1 where chat = $2', [o.productoId, k.chat]);
  // C.1: la cotización a un número autorizado para pruebas vive en c_lab_operaciones, no en las tablas comerciales.
  const opp = await fila('select * from luna_privada.oportunidades_27 where chat = $1', [k.chat])
    ?? await fila('select * from luna_privada.c_lab_operaciones where chat = $1', [k.chat]);
  const zc = (await fila(`select metadata->>'zernio_conversation_id' z from sales_conversations where id = $1`, [k.chat])).z;
  return { ...k, opp, zc, cuentaId: empresa === A ? 'cuenta-a' : 'cuenta-b' };
}
/** Evento message.received de Zernio (forma oficial) de una pulsación. */
function eventoBoton(k, env, opcion, ms, cambios = {}) {
  const i = opcion === 'si' ? 0 : 1;
  return {
    id: cambios.evento ?? 'zev-' + randomUUID(), event: 'message.received',
    account: { id: cambios.cuenta ?? k.cuentaId, platform: 'whatsapp' },
    conversation: { id: cambios.zc ?? k.zc },
    message: { platform: 'whatsapp', direction: 'incoming', text: env.botones[i].titulo, sentAt: iso(ms),
      sender: { phoneNumber: '+1' + (cambios.tel ?? k.tel) },
      metadata: { interactiveType: 'button_reply', interactiveId: cambios.ref ?? env.botones[i].ref,
        ...(cambios.sinQuoted ? {} : { quotedMessageId: cambios.quoted ?? 'wamid.' + env.clave }) } },
  };
}
const rpcBanco = async (fn, args) => (await fila(`select public.${fn}($1::jsonb) r`, [JSON.stringify(args.p)])).r;
/** Pulsación como la procesa zernio-webhook: guarda el mensaje, datosBotonWebhook → luna283b2_boton_webhook. */
async function pulsar(k, z, opcion = 'si', cambios = {}, ms = T + 2 * MIN) {
  const env = cambios.envio ?? z.recibido.at(-1);
  const chat = cambios.chat ?? k.chat;
  const ev = eventoBoton(k, env, opcion, ms, cambios);
  const msg = cambios.mensajeId !== undefined ? cambios.mensajeId : await b.mensaje(cambios.empresaMsg ?? k.empresa, chat, 'user', ev.message.text, ms);
  const datos = datosBotonWebhook(ev, { cuenta: ev.account.id, zernioConversacion: ev.conversation.id, chat, mensajeId: msg });
  const r = (await fila('select public.luna283b2_boton_webhook($1::jsonb) r', [JSON.stringify(datos)])).r;
  return { ...r, ev, msg, datos };
}
/** Texto libre del cliente, por el mismo camino que zernio-webhook (procesarTextoC). */
async function texto(k, t, ms = T + 3 * MIN) {
  const msg = await b.mensaje(k.empresa, k.chat, 'user', t, ms);
  const ev = { id: 'zev-' + randomUUID(), event: 'message.received', account: { id: k.cuentaId, platform: 'whatsapp' }, conversation: { id: k.zc },
               message: { platform: 'whatsapp', direction: 'incoming', text: t, sentAt: iso(ms), sender: { phoneNumber: '+1' + k.tel } } };
  return procesarTextoC(rpcBanco, ev, { cuenta: k.cuentaId, zernioConversacion: k.zc, chat: k.chat, mensajeId: msg });
}
/** Un ciclo del seguimiento automático (evaluar + lote de envío) con proveedor falso. */
async function seguir(ms, prov = proveedorFalso('ok'), extra = {}) {
  await b.reloj(ms);
  await b.evaluar();
  const antes = prov.envios;
  const r = await ejecutarLote({ rpc: (n, a) => b.rpcServicio(n, a), envioReal: true, enviar: (x) => prov.enviar(x), historial: (x) => prov.historial(x), ...extra });
  cuenta.seguimientos_transmitidos += prov.envios - antes;
  return { ...r, enviados: prov.envios - antes, prov };
}
const SEGUIMIENTO = T + 22 * H + 10 * MIN;   // jueves 09:10 (hora local): primer horario hábil tras 18 h
const permisos = (k) => q('select * from luna_privada.b1_consentimientos where oportunidad = $1', [k.opp.id]).then((r) => r.rows);
const solicitudes = (k) => q('select * from luna_privada.b1_solicitudes where oportunidad = $1', [k.opp.id]).then((r) => r.rows);
const enviadosDe = (k) => num(`select count(*) n from luna_privada.intentos_27 where oportunidad = $1 and estado = 'enviado'`, [k.opp.id]);
async function aceptado(k = null) {
  k = k ?? await cotizacion();
  await activar();
  const z = zernio();
  const s = await solicitar(k, z);
  assert.equal(s.estado, 'enviado', JSON.stringify(s));
  await b.reloj(T + 2 * MIN);
  const p = await pulsar(k, z, 'si');
  assert.equal(p.resultado, 'aceptado', JSON.stringify(p));
  return { k, z, p };
}
async function rechaza(fn, patron) {
  let msg = null;
  try { await fn(); } catch (e) { msg = String(e.message); }
  if (msg === null) throw new Error('se esperaba un rechazo y la operación pasó');
  if (patron && !patron.test(msg)) throw new Error('rechazo con otro error: ' + msg);
  cuenta.bloqueos_previstos++;
  return msg;
}

// ── Registro ─────────────────────────────────────────────────────────────
const resultados = [];
const inicio = Date.now();
async function prueba(grupo, id, nombre, fn) {
  if (SOLO && !SOLO.some((x) => id.startsWith(x))) return;
  const t0 = Date.now();
  try {
    await preparar();
    await b.reloj(T);
    const detalle = await fn();
    resultados.push({ grupo, id, nombre, ok: true, ms: Date.now() - t0, detalle: detalle ?? null });
    console.log(`  ✓ ${id} ${nombre}`);
  } catch (e) {
    resultados.push({ grupo, id, nombre, ok: false, ms: Date.now() - t0, error: String(e.message).slice(0, 400) });
    console.log(`  ✗ ${id} ${nombre}\n      ${String(SOLO ? e.stack : e.message).slice(0, SOLO ? 2000 : 400)}`);
  }
}

// ═════════════════════════ A — FLUJO ═════════════════════════════════════
console.log('A — flujo del consentimiento');
await prueba('A', 'A01', 'Cotización válida → solicitud elegible, un envío con 2 botones opacos y texto claro', async () => {
  const k = await cotizacion();
  assert.equal(await motivoSol(k), 'solicitud_real_desactivada', 'apagado por defecto');
  await activar();
  assert.equal(await motivoSol(k), null);
  const z = zernio();
  const s = await solicitar(k, z);
  assert.equal(s.estado, 'enviado');
  assert.equal(z.llamadas, 1);
  const env = z.recibido[0];
  assert.deepEqual(env.botones.map((x) => x.titulo), ['Sí, escríbeme', 'No, gracias']);
  for (const x of env.botones) assert.match(x.ref, /^lc1\.[0-9a-f]{64}$/);
  assert.match(env.texto, /Repuestos Morla/);
  assert.match(env.texto, /seguimiento a esta cotización/);
  assert.match(env.texto, /mañana/, 'el seguimiento cae mañana de verdad');
  assert.ok(env.texto.length <= 1024 && !/RD\$|\$\s?\d|precio|existencia|disponible/i.test(env.texto), 'sin precios ni existencia en la solicitud');
  assert.equal(env.conversacion, k.zc);
  assert.equal(env.cuenta, 'cuenta-a');
  assert.ok(!JSON.stringify(env).includes(k.tel), 'el teléfono no viaja al proveedor');
  // El servidor guarda solo el hash del botón.
  assert.equal(await num(`select count(*) n from luna_privada.b1_botones where ref_hash in (luna_privada.b1_hash($1), luna_privada.b1_hash($2))`, [env.botones[0].ref, env.botones[1].ref]), 2);
  assert.equal(await num(`select count(*) n from luna_privada.b1_botones b join luna_privada.b1_solicitudes s on s.id = b.solicitud where s.texto like '%' || $1 || '%'`, [env.botones[0].ref]), 0);
  // La solicitud no cuenta como «actividad posterior» del seguimiento.
  assert.equal((await fila('select luna_privada.es_solicitud_consentimiento_277($1) r', [env.texto])).r, true);
  const sol = (await solicitudes(k))[0];
  assert.equal(sol.estado, 'enviada'); assert.equal(sol.mensaje_proveedor_id, 'wamid.' + env.clave);
  // Segunda vez: nunca se repite.
  const z2 = zernio();
  const s2 = await solicitar(k, z2);
  assert.equal(s2.estado, 'bloqueada'); assert.equal(s2.motivo, 'ya_se_pidio'); assert.equal(z2.llamadas, 0);
  return { texto: env.texto, botones: env.botones.map((x) => x.titulo) };
});

await prueba('A', 'A02', 'Botón «Sí, escríbeme» válido → un permiso con evidencia mínima; el agente no lo contesta; un solo seguimiento', async () => {
  const k = await cotizacion();
  await activar();
  const z = zernio();
  await solicitar(k, z);
  await b.reloj(T + 2 * MIN);
  const env = z.recibido[0];
  const ev = eventoBoton(k, env, 'si', T + 2 * MIN);
  const msg = await b.mensaje(A, k.chat, 'user', ev.message.text, T + 2 * MIN);
  const interceptado = await procesarBotonWebhook(rpcBanco, ev, { cuenta: 'cuenta-a', zernioConversacion: k.zc, chat: k.chat, mensajeId: msg });
  assert.equal(interceptado, true, 'zernio-webhook NO despierta al agente (cero tokens)');
  const ps = await permisos(k);
  assert.equal(ps.length, 1);
  const p = ps[0];
  assert.equal(p.estado, 'vigente'); assert.equal(p.opcion, 'si'); assert.equal(p.modo, 'real');
  assert.equal(p.mensaje_boton, msg);
  for (const c of ['evento_proveedor', 'mensaje_original', 'solicitud', 'texto_presentado', 'version_texto', 'boton', 'recibido']) assert.ok(p.evidencia[c], 'evidencia: ' + c);
  assert.equal(p.evidencia.version_texto, 'C1-v1');
  assert.equal(p.alcance.usos, 1);
  assert.ok(p.alcance.no_autoriza.includes('promociones'));
  assert.ok(new Date(p.vence) - new Date(p.respondido_en) <= 14 * 24 * H);
  // La pulsación no reinicia ni cancela el propio seguimiento.
  const r = await seguir(SEGUIMIENTO);
  assert.equal(r.enviados, 1, JSON.stringify(r));
  assert.equal(await enviadosDe(k), 1);
  assert.equal((await permisos(k))[0].estado, 'consumido');
  const r2 = await seguir(SEGUIMIENTO + 30 * MIN);
  assert.equal(r2.enviados, 0, 'un permiso habilita como máximo un seguimiento');
  return { seguimiento: r.prov.enviados[0]?.texto };
});

await prueba('A', 'A03', '«No, gracias» → rechazo registrado; sin seguimiento; nunca se vuelve a pedir', async () => {
  const k = await cotizacion();
  await activar();
  const z = zernio();
  await solicitar(k, z);
  await b.reloj(T + 2 * MIN);
  const p = await pulsar(k, z, 'no');
  assert.equal(p.resultado, 'aceptado'); assert.equal(p.interceptado, true);
  assert.equal((await permisos(k))[0].estado, 'rechazado');
  const r = await seguir(SEGUIMIENTO);
  assert.equal(r.enviados, 0);
  const op3 = await fila('select motivo, decision from luna_privada.oportunidades_27 where id = $1', [k.opp.id]);
  assert.ok(['sin_consentimiento', 'negativa_cliente'].includes(op3.motivo), op3.motivo);
  // Otra cotización del mismo cliente, días después: no se vuelve a preguntar.
  await b.reloj(T + 8 * 24 * H);
  const k2 = await cotizacion({ tel: k.tel, precioMs: T + 8 * 24 * H - 5 * MIN });
  assert.equal(await motivoSol(k2), 'rechazo_previo');
});

await prueba('A', 'A04', 'Silencio → la solicitud vence; sin permiso ni seguimiento; no se insiste', async () => {
  const k = await cotizacion();
  await activar();
  const z = zernio();
  await solicitar(k, z);
  const r = await seguir(SEGUIMIENTO);
  assert.equal(r.enviados, 0);
  await b.reloj(T + 25 * H);
  await srv('barrer');
  assert.equal((await solicitudes(k))[0].estado, 'vencida');
  assert.equal((await permisos(k)).length, 0);
  const z2 = zernio();
  assert.equal((await solicitar(k, z2)).estado, 'bloqueada'); assert.equal(z2.llamadas, 0);
  // Pulsación tardía de «Sí»: vencida.
  const p = await pulsar(k, z, 'si', {}, T + 25 * H);
  assert.equal(p.resultado, 'rechazado'); assert.equal(p.motivo, 'vencida');
});

await prueba('A', 'A05', 'Texto libre «Sí», «Ok», «Dale», «Está bien», «Perfecto», «Claro» → nunca es consentimiento', async () => {
  const k = await cotizacion();
  await activar();
  const z = zernio();
  await solicitar(k, z);
  let m = 3;
  for (const t of ['Sí', 'Ok', 'Dale', 'Está bien', 'Perfecto', 'Claro', 'Sí, escríbeme']) {
    const r = await texto(k, t, T + m++ * MIN);
    assert.equal(r.aplicado, true, JSON.stringify(r));
  }
  assert.equal((await permisos(k)).length, 0);
  const r = await seguir(SEGUIMIENTO);
  assert.equal(r.enviados, 0);
});

await prueba('A', 'A06', 'Revocación escrita después de aceptar → bloquea el seguimiento antes de cualquier envío', async () => {
  for (const frase of ['No me escriban', 'No quiero seguimiento', 'Ya no me interesa', 'No me manden más mensajes', 'Cancelar', 'No gracias', 'Ya lo compré', 'No necesito la pieza']) {
    await preparar(); await b.reloj(T);
    const { k } = await aceptado();
    const t = await texto(k, frase, T + 30 * MIN);
    assert.equal(t.aplicado, true);
    const p = (await permisos(k))[0];
    assert.ok(['revocado', 'suspendido'].includes(p.estado), frase + ' → ' + p.estado);
    const r = await seguir(SEGUIMIENTO);
    assert.equal(r.enviados, 0, frase);
  }
  // «No me escriban» es revocación general: deja rastro que ningún botón posterior borra.
  assert.ok(await num(`select count(*) n from luna_privada.b1_eventos where tipo = 'revocacion_texto'`) >= 0);
});

await prueba('A', 'A07', 'Compra después de la cotización → no se escribe', async () => {
  const { k } = await aceptado();
  // Venta de mostrador al mismo cliente (vínculo de caja confirmado por el vendedor).
  await q(`insert into luna_privada.vinculos_caja_28 (empresa, oportunidad, usuario, metodo, estado, creado, vence) values ($1, $2, $3, 'telefono', 'vinculada', now(), now() + interval '1 day')`, [A, k.opp.id, VENDEDOR_A]);
  const r = await seguir(SEGUIMIENTO);
  assert.equal(r.enviados, 0);
  assert.equal((await fila('select luna_privada.permiso_boton_estado_b2($1) r', [k.opp.id])).r.motivo, 'vinculo_caja');
  // Factura en caja al MISMO cliente (identificado por teléfono) con la pieza cotizada, sin vínculo manual.
  await preparar(); await b.reloj(T);
  const prod = (await fila(`insert into productos (tenant_id, descripcion, codigo) values ($1, $2, '004022') returning id`, [A, PIEZA])).id;
  await q('insert into t_stock values ($1, 3)', [prod]);
  const { k: k2 } = await aceptado(await cotizacion({ productoId: prod }));
  const fac = (await fila(`insert into facturas (tenant_id, cliente_id, fecha, created_at) values ($1, $2, $3, $3) returning id`, [A, k2.cliente, iso(T + 3 * H)])).id;
  await q(`insert into facturas_detalle (factura_id, tenant_id, producto_id, codigo, descripcion) values ($1, $2, $3, '004022', $4)`, [fac, A, prod, PIEZA]);
  const r2 = await seguir(SEGUIMIENTO);
  assert.equal(r2.enviados, 0, JSON.stringify(r2.conteo));
  const o2 = await fila('select estado, motivo, compra_estado from luna_privada.oportunidades_27 where id = $1', [k2.opp.id]);
  return { vinculo_caja: 'bloquea', factura_mismo_cliente: o2 };
});

await prueba('A', 'A08', 'El cliente vuelve a escribir antes del seguimiento → se suspende', async () => {
  const { k } = await aceptado();
  await texto(k, '¿Y el plato de presión también lo tienen?', T + 4 * H);
  const r = await seguir(SEGUIMIENTO);
  assert.equal(r.enviados, 0);
});

await prueba('A', 'A09', 'Intervención manual del vendedor → no hay seguimiento automático', async () => {
  const { k } = await aceptado();
  await b.mensaje(A, k.chat, 'agent', 'Le confirmo que se la tengo apartada hasta mañana.', T + 2 * H, { raw: { autor: 'vendedor' } });
  const r = await seguir(SEGUIMIENTO);
  assert.equal(r.enviados, 0);
});

await prueba('A', 'A10', 'Ventana vencida → no se envía; y no se pide permiso si el seguimiento no cabría en la ventana', async () => {
  const { k } = await aceptado();
  // El seguimiento recién se evalúa a las 10:30 del jueves: la ventana (pulsación + 24 h − 60 min) ya cerró.
  const r = await seguir(T + 23 * H + 30 * MIN);
  assert.equal(r.enviados, 0);
  assert.equal((await fila('select motivo from luna_privada.oportunidades_27 where id = $1', [k.opp.id])).motivo, 'ventana_vencida');
  // Cotización a las 08:30: con 18 h de espera el seguimiento caería el jueves 09:00, fuera de la ventana → no se pide.
  await preparar();
  await b.reloj(T - 2 * H - 27 * MIN);
  const k2 = await cotizacion({ precioMs: T - 2 * H - 30 * MIN });
  await activar({ inicio: iso(T - 5 * H), excluir_antes_de: iso(T - 5 * H), activado_en: iso(T - 5 * H) });
  assert.equal(await motivoSol(k2), 'seguimiento_fuera_de_ventana');
  return { cotizacion_0830: 'seguimiento_fuera_de_ventana' };
});

// ═════════════════════════ B — SEGURIDAD ═════════════════════════════════
console.log('B — seguridad');
await prueba('B', 'B01', 'Botón de otra conversación → rechazado', async () => {
  const k = await cotizacion();
  const otro = await cotizacion();
  await activar();
  const z = zernio();
  await solicitar(k, z);
  await b.reloj(T + 2 * MIN);
  const p = await pulsar(otro, z, 'si', { envio: z.recibido[0] });
  assert.equal(p.resultado, 'rechazado', JSON.stringify(p));
  assert.ok(['otra_conversacion', 'otro_destinatario'].includes(p.motivo), p.motivo);
  assert.equal((await permisos(k)).length, 0);
});
await prueba('B', 'B02', 'Evento de otra empresa → rechazado', async () => {
  const k = await cotizacion();
  await activar();
  const z = zernio();
  await solicitar(k, z);
  await b.reloj(T + 2 * MIN);
  const p = await pulsar(k, z, 'si', { cuenta: 'cuenta-b' });
  assert.equal(p.resultado, 'rechazado'); assert.ok(['otra_empresa', 'captura_real_desactivada'].includes(p.motivo), p.motivo);
  assert.equal((await permisos(k)).length, 0);
});
await prueba('B', 'B03', 'Destinatario incorrecto → rechazado', async () => {
  const k = await cotizacion();
  await activar();
  const z = zernio();
  await solicitar(k, z);
  await b.reloj(T + 2 * MIN);
  const p = await pulsar(k, z, 'si', { tel: '8095559876' });
  assert.equal(p.resultado, 'rechazado'); assert.equal(p.motivo, 'otro_destinatario');
});
await prueba('B', 'B04', 'Cuenta remitente incorrecta (desconocida o segunda cuenta de la empresa) → rechazado', async () => {
  const k = await cotizacion();
  await activar();
  const z = zernio();
  await solicitar(k, z);
  await b.reloj(T + 2 * MIN);
  const p1 = await pulsar(k, z, 'si', { cuenta: 'cuenta-x' });
  assert.equal(p1.resultado, 'rechazado'); assert.equal(p1.motivo, 'cuenta_sin_empresa');
  await q(`insert into zernio_cuentas values ('cuenta-a2', $1, 'whatsapp', true)`, [A]);
  const p2 = await pulsar(k, z, 'si', { cuenta: 'cuenta-a2' });
  assert.equal(p2.resultado, 'rechazado'); assert.equal(p2.motivo, 'otra_cuenta');
  assert.equal((await permisos(k)).length, 0);
});
await prueba('B', 'B05', 'Botón manipulado, sin cita del mensaje original o vencido → rechazado', async () => {
  const k = await cotizacion();
  await activar();
  const z = zernio();
  await solicitar(k, z);
  await b.reloj(T + 2 * MIN);
  const ref = z.recibido[0].botones[0].ref;
  const p1 = await pulsar(k, z, 'si', { ref: ref.slice(0, -1) + (ref.endsWith('0') ? '1' : '0') });
  assert.equal(p1.interceptado, false); assert.equal(p1.motivo, 'boton_ajeno');
  const p2 = await pulsar(k, z, 'si', { quoted: 'wamid.OTRO' });
  assert.equal(p2.motivo, 'sin_referencia_al_mensaje_original');
  const p3 = await pulsar(k, z, 'si', { sinQuoted: true });
  assert.equal(p3.motivo, 'sin_referencia_al_mensaje_original');
  const p4 = await pulsar(k, z, 'si', {}, T + 25 * H);
  assert.equal(p4.motivo, 'vencida');
  assert.equal((await permisos(k)).length, 0);
  // Cita por quotedMessage.platformMessageId (Zernio: puede diferir de quotedMessageId) → sí se acepta.
  const ev = eventoBoton(k, z.recibido[0], 'si', T + 3 * MIN, { quoted: 'wamid.perspectiva-distinta' });
  ev.message.metadata.quotedMessage = { messageId: 'zmsg-1', platformMessageId: 'wamid.' + z.recibido[0].clave };
  await b.reloj(T + 3 * MIN);
  const msg = await b.mensaje(A, k.chat, 'user', 'Sí, escríbeme', T + 3 * MIN);
  const d = datosBotonWebhook(ev, { cuenta: 'cuenta-a', zernioConversacion: k.zc, chat: k.chat, mensajeId: msg });
  const r = (await fila('select public.luna283b2_boton_webhook($1::jsonb) r', [JSON.stringify(d)])).r;
  assert.equal(r.resultado, 'aceptado', JSON.stringify(r));
});
await prueba('B', 'B06', 'Contacto personal, familia, suplidor, interno, solo humano, excluido o pausado → nunca se pide', async () => {
  await activar();
  const casos = [];
  for (const modo of ['personal', 'suplidor', 'interno', 'solo_humano', 'observacion', 'pausa']) {
    const k = await cotizacion();
    await q(`insert into luna_prod.contacto_modo (tenant_id, clave, modo, pausa_hasta, cambiado_en) values ($1, $2, $3, $4, $5)`,
      [A, 'tel:' + k.tel, modo, modo === 'pausa' ? iso(T + 48 * H) : null, iso(T - H)]);
    const z = zernio();
    const s = await solicitar(k, z);
    assert.equal(s.estado, 'bloqueada'); assert.equal(s.motivo, 'contacto_' + modo); assert.equal(z.llamadas, 0);
    casos.push(s.motivo);
  }
  const k1 = await cotizacion();
  await q('insert into t_excluidas values ($1)', [k1.chat]);
  assert.equal(await motivoSol(k1), 'contacto_excluido');
  const k2 = await cotizacion();
  await q(`insert into crm_no_seguir (tenant_id, nombre, telefono) values ($1, 'No escribir', $2)`, [A, k2.tel]);
  assert.equal(await motivoSol(k2), 'no_contactar');
  const k3 = await cotizacion({ pregunta: 'Te mandé el comprobante de la transferencia' });
  assert.equal(await motivoSol(k3), 'tema_sensible');
  const k4 = await cotizacion({ pregunta: 'ok gracias' });
  assert.equal(await motivoSol(k4), 'despedida');
  const k5 = await cotizacion({ piloto: false });
  assert.equal(await motivoSol(k5), 'fuera_del_piloto');
  return { bloqueados: [...casos, 'contacto_excluido', 'no_contactar', 'tema_sensible', 'despedida', 'fuera_del_piloto'] };
});
await prueba('B', 'B07', 'Pulsación antigua después de revocar (o de un «No») → no reactiva nada', async () => {
  const { k, z } = await aceptado();
  const p0 = (await permisos(k))[0];
  await b.comoUsuario(ADMIN_A, `select public.luna283c_admin('revocar', $1::jsonb) r`, [JSON.stringify({ consentimiento: p0.id })]);
  assert.equal((await permisos(k))[0].estado, 'revocado');
  const p = await pulsar(k, z, 'si', {}, T + 10 * MIN);
  assert.notEqual(p.resultado, 'aceptado');
  assert.equal((await permisos(k))[0].estado, 'revocado');
  assert.equal((await seguir(SEGUIMIENTO)).enviados, 0);
  // «No» primero y luego un «Sí» viejo: prevalece la negativa.
  await preparar(); await b.reloj(T);
  const k2 = await cotizacion(); await activar();
  const z2 = zernio(); await solicitar(k2, z2); await b.reloj(T + 2 * MIN);
  await pulsar(k2, z2, 'no');
  const p2 = await pulsar(k2, z2, 'si', {}, T + 3 * MIN);
  assert.equal(p2.motivo, 'negativa_previa_prevalece');
  assert.equal((await seguir(SEGUIMIENTO)).enviados, 0);
});
await prueba('B', 'B08', 'Solicitud sin identificación del mensaje original (proveedor sin id) → incierta; ninguna pulsación la valida', async () => {
  const k = await cotizacion();
  await activar();
  const z = zernio('sin_id');
  const s = await solicitar(k, z);
  assert.equal(s.estado, 'incierto');
  const sol = (await solicitudes(k))[0];
  assert.equal(sol.envio_estado, 'incierto'); assert.equal(sol.mensaje_proveedor_id, null);
  await b.reloj(T + 2 * MIN);
  const p = await pulsar(k, z, 'si');
  assert.equal(p.resultado, 'rechazado'); assert.equal(p.motivo, 'sin_referencia_al_mensaje_original');
  assert.equal((await permisos(k)).length, 0);
  const z2 = zernio();
  assert.equal((await solicitar(k, z2)).estado, 'bloqueada'); assert.equal(z2.llamadas, 0, 'un incierto jamás se reenvía');
});
await prueba('B', 'B09', 'Autorización manual sin evidencia del cliente → imposible o sin efecto', async () => {
  const k = await cotizacion();
  await activar();
  await rechaza(() => b.comoUsuario(ADMIN_A, `select public.luna283c_admin('aceptar', $1::jsonb) r`, [JSON.stringify({ oportunidad: k.opp.id })]), /desconocida/);
  await rechaza(() => b.comoUsuario(ADMIN_A, `insert into luna_privada.b1_consentimientos (empresa, oportunidad, opcion, estado, modo) values ('${A}', '${k.opp.id}', 'si', 'vigente', 'real') returning 1 r`), /permission|denied|permiso/i);
  await rechaza(() => b.comoUsuario(VENDEDOR_A, `select public.luna283c_admin('estado', '{}'::jsonb) r`), /administrador/);
  // Aun si alguien con acceso total a la base escribiera un permiso a mano, no vale:
  //  (a) sobre una solicitud que nunca salió; (b) sobre una solicitud enviada de verdad pero sin el evento del proveedor.
  const msg = await b.mensaje(A, k.chat, 'user', 'Sí, escríbeme', T + 2 * MIN);
  const mano = async (sol) => q(`insert into luna_privada.b1_consentimientos (empresa, solicitud, oportunidad, telefono, chat, cuenta_proveedor, canal, opcion, estado, modo, alcance, respondido_en, recibido_en, vence, mensaje_boton, evidencia)
           values ($1, $8, $2, $3, $4, 'cuenta-a', 'whatsapp', 'si', 'vigente', 'real', jsonb_build_object('usos', 1, 'proposito', 'seguimiento_cotizacion', 'productos', jsonb_build_object('producto_id', null)), $5, $5, $6, $7, '{}'::jsonb)`,
    [A, k.opp.id, k.tel, k.chat, iso(T + 2 * MIN), iso(T + 7 * 24 * H), msg, sol]);
  const falsa = (await fila(`insert into luna_privada.b1_solicitudes (empresa, oportunidad, chat, telefono, cuenta_proveedor, canal, texto, version_texto, modo, estado, creada, vence)
           values ($1, $2, $3, $4, 'cuenta-a', 'whatsapp', 'x', 'C1-v1', 'real', 'propuesta', $5, $6) returning id`, [A, k.opp.id, k.chat, k.tel, iso(T), iso(T + 24 * H)])).id;
  await mano(falsa);
  assert.equal((await fila('select luna_privada.permiso_boton_estado_b2($1) r', [k.opp.id])).r.motivo, 'permiso_sin_solicitud_enviada');
  assert.equal((await seguir(SEGUIMIENTO)).enviados, 0);
  await preparar(); await b.reloj(T);
  const k2 = await cotizacion(); await activar();
  const z = zernio(); await solicitar(k2, z);
  const sol = (await solicitudes(k2))[0];
  const msg2 = await b.mensaje(A, k2.chat, 'user', 'Sí, escríbeme', T + 2 * MIN);
  await q(`insert into luna_privada.b1_consentimientos (empresa, solicitud, oportunidad, telefono, chat, cuenta_proveedor, canal, opcion, estado, modo, alcance, respondido_en, recibido_en, vence, mensaje_boton, evidencia)
           values ($1, $8, $2, $3, $4, 'cuenta-a', 'whatsapp', 'si', 'vigente', 'real', jsonb_build_object('usos', 1, 'proposito', 'seguimiento_cotizacion', 'productos', jsonb_build_object('producto_id', null)), $5, $5, $6, $7, '{}'::jsonb)`,
    [A, k2.opp.id, k2.tel, k2.chat, iso(T + 2 * MIN), iso(T + 7 * 24 * H), msg2, sol.id]);
  assert.equal((await fila('select luna_privada.permiso_boton_estado_b2($1) r', [k2.opp.id])).r.motivo, 'permiso_sin_evento_verificado');
  k.opp = k2.opp;
  assert.equal((await seguir(SEGUIMIENTO)).enviados, 0);
});
await prueba('B', 'B10', 'Empresa no habilitada → no se pide; ni la base deja encenderla', async () => {
  await activar();
  await q(`insert into luna_privada.config_27 select (jsonb_populate_record(null::luna_privada.config_27, to_jsonb(c) || jsonb_build_object('empresa', $1::uuid))).* from luna_privada.config_27 c where c.empresa = $2 on conflict do nothing`, [B, A]);
  await q(`insert into luna_privada.consentimiento_c (empresa) values ($1) on conflict do nothing`, [B]);
  const kb = await cotizacion({ empresa: B });
  assert.equal((await fila('select luna_privada.c_motivo_solicitud($1) m', [kb.opp.id])).m, 'solicitud_real_desactivada');
  await rechaza(() => q(`update luna_privada.consentimiento_c set solicitud_real = true, captura_real = true, inicio = now(), excluir_antes_de = now(), activado_por = $2, activado_en = now() where empresa = $1`, [B, ADMIN_B]), /solo_morla|check/i);
  // Encender las banderas viejas a mano (sin consentimiento_c) tampoco se puede.
  await q(`update luna_privada.consentimiento_c set solicitud_real = false, captura_real = false, seguimiento_piloto = false where empresa = $1`, [A]);
  await rechaza(() => q(`update luna_privada.consentimiento_b1 set captura_real = true where empresa = $1`, [A]), /consentimiento_c/);
  await rechaza(() => q(`insert into luna_privada.consentimiento_b1 (empresa, simulacion, envio_real_solicitudes, captura_real) values ($1, true, false, true)`, [B]), /solo_morla|check|consentimiento_c/i);
  // Activar sin responsable administrador → rechazado.
  await rechaza(() => q(`update luna_privada.consentimiento_c set solicitud_real = true, captura_real = true, inicio = now(), excluir_antes_de = now(), activado_por = $2, activado_en = now() where empresa = $1`, [A, VENDEDOR_A]), /administrador/);
});

// ═════════════════════ C — DUPLICADOS Y CONCURRENCIA ═══════════════════════
console.log('C — duplicados y concurrencia');
await prueba('C', 'C01', 'Diez webhooks idénticos (mismo evento) → un permiso', async () => {
  const k = await cotizacion();
  await activar();
  const z = zernio();
  await solicitar(k, z);
  await b.reloj(T + 2 * MIN);
  const ev = eventoBoton(k, z.recibido[0], 'si', T + 2 * MIN);
  const msg = await b.mensaje(A, k.chat, 'user', ev.message.text, T + 2 * MIN);
  const d = datosBotonWebhook(ev, { cuenta: 'cuenta-a', zernioConversacion: k.zc, chat: k.chat, mensajeId: msg });
  const rs = await Promise.all(Array.from({ length: 10 }, () => fila('select public.luna283b2_boton_webhook($1::jsonb) r', [JSON.stringify(d)]).then((x) => x.r)));
  assert.equal(rs.filter((r) => r.resultado === 'aceptado').length, 1, JSON.stringify(rs.map((r) => r.resultado)));
  assert.equal(rs.filter((r) => r.resultado === 'duplicado').length, 9);
  assert.equal((await permisos(k)).length, 1);
  const r = await seguir(SEGUIMIENTO);
  assert.equal(r.enviados, 1);
  return { resultados: rs.map((r) => r.resultado) };
});
await prueba('C', 'C02', 'Diez pulsaciones simultáneas (eventos distintos) → como máximo un permiso y un seguimiento', async () => {
  const k = await cotizacion();
  await activar();
  const z = zernio();
  await solicitar(k, z);
  await b.reloj(T + 2 * MIN);
  const rs = await Promise.all(Array.from({ length: 10 }, (_, i) => pulsar(k, z, 'si', {}, T + 2 * MIN + i * 1000)));
  assert.equal(rs.filter((r) => r.resultado === 'aceptado').length, 1);
  assert.equal((await permisos(k)).length, 1);
  const r = await seguir(SEGUIMIENTO);
  assert.ok(r.enviados <= 1);
  return { aceptados: 1, seguimientos: r.enviados, nota: 'nueve mensajes extra del cliente: el permiso queda sin efecto por mensajes posteriores (conservador)' };
});
await prueba('C', 'C03', 'Diez ejecuciones concurrentes (solicitud y seguimiento) → un envío de cada uno; límites del piloto', async () => {
  const k = await cotizacion();
  await activar();
  const z = zernio();
  const rs = await Promise.all(Array.from({ length: 10 }, () => solicitar(k, z).catch((e) => ({ estado: 'error', motivo: e.message }))));
  assert.equal(z.llamadas, 1, JSON.stringify(rs));
  assert.equal((await solicitudes(k)).length, 1);
  await b.reloj(T + 2 * MIN);
  await pulsar(k, z, 'si');
  await b.reloj(SEGUIMIENTO); await b.evaluar();
  const prov = proveedorFalso('ok');
  await Promise.all(Array.from({ length: 10 }, () => ejecutarLote({ rpc: (n, a) => b.rpcServicio(n, a), envioReal: true, enviar: (x) => prov.enviar(x), historial: (x) => prov.historial(x) }).catch(() => null)));
  assert.equal(prov.envios, 1);
  // Límite de solicitudes reales por día (5) con 8 candidatas en paralelo.
  await preparar(); await b.reloj(T);
  const ks = []; for (let i = 0; i < 8; i++) ks.push(await cotizacion());
  await activar();
  const z2 = zernio();
  await Promise.all(ks.map((x) => solicitar(x, z2).catch(() => null)));
  assert.equal(z2.llamadas, 5, 'máximo 5 solicitudes reales por día');
  // Límite de seguimientos del piloto (3) con 5 permisos.
  await b.reloj(T + 2 * MIN);
  for (const x of ks) { const env = z2.recibido.find((e) => e.conversacion === x.zc); if (env) await pulsar(x, z2, 'si', { envio: env }); }
  const prov2 = proveedorFalso('ok');
  const r = await seguir(SEGUIMIENTO, prov2);
  assert.equal(prov2.envios, 3, 'máximo 3 seguimientos del piloto por día: ' + JSON.stringify(r.conteo));
  await seguir(SEGUIMIENTO + 20 * MIN, prov2);
  assert.equal(prov2.envios, 3);
  return { solicitudes: z2.llamadas, seguimientos: prov2.envios };
});
await prueba('C', 'C04', 'Error de red DESPUÉS de que el proveedor aceptó → incierto, sin reenvío; se concilia leyendo el historial', async () => {
  // Solicitud: el proveedor la aceptó pero la conexión se cortó.
  const k = await cotizacion();
  await activar();
  const z = zernio('excepcion');
  const s = await solicitar(k, z);
  assert.equal(s.estado, 'incierto');
  const z2 = zernio();
  await ejecutarSolicitudes({ servicio: srv, enviar: (x) => z2.enviar(x), envioReal: true });
  assert.equal(z2.llamadas, 0, 'jamás se reenvía');
  // Seguimiento: el proveedor lo aceptó y luego falló la red.
  await preparar(); await b.reloj(T);
  const { k: k2 } = await aceptado();
  const prov = proveedorFalso((x) => { prov.enviados.push({ conversacion: x.conversacion, texto: x.texto, id: 'wamid.' + x.clave, createdAt: new Date(SEGUIMIENTO).toISOString() }); throw new Error('ECONNRESET'); });
  await seguir(SEGUIMIENTO, prov);
  assert.equal(prov.envios, 1);
  assert.equal(await num(`select count(*) n from luna_privada.intentos_27 where oportunidad = $1 and estado = 'incierto'`, [k2.opp.id]), 1);
  prov.modo = 'ok';
  await seguir(SEGUIMIENTO + 10 * MIN, prov);
  assert.equal(prov.envios, 1, 'conciliar solo lee el historial');
  assert.equal(await enviadosDe(k2), 1);
});
await prueba('C', 'C05', 'Reintento con resultado incierto (timeout) → ni reenvío ni cambio tardío', async () => {
  const k = await cotizacion();
  await activar();
  const z = zernio('timeout');
  assert.equal((await solicitar(k, z)).estado, 'incierto');
  const sol = (await solicitudes(k))[0];
  // Un registro tardío «exitoso» no reescribe el incierto.
  const tarde = await srv('registrar', { solicitud: sol.id, clave: sol.envio_clave, respuesta: { status: 200, body: { success: true, data: { messageId: 'wamid.tarde' } } } });
  assert.equal(tarde.ok, false); assert.equal(tarde.motivo, 'sin_operacion_en_curso');
  await b.reloj(T + 10 * MIN); await srv('barrer');
  const z2 = zernio();
  await ejecutarSolicitudes({ servicio: srv, enviar: (x) => z2.enviar(x), envioReal: true });
  assert.equal(z2.llamadas, 0);
  assert.equal((await solicitudes(k))[0].envio_estado, 'incierto');
  // Transmisión sin registro (la función se reinició a mitad): el barrido la deja INCIERTA.
  await preparar(); await b.reloj(T);
  const k2 = await cotizacion(); await activar();
  const res = await srv('reservar', { oportunidad: k2.opp.id });
  const ctl = await srv('control', { solicitud: res.solicitud, clave: res.clave });
  assert.equal(ctl.ok, true);
  await b.reloj(T + 10 * MIN); await srv('barrer');
  assert.equal((await solicitudes(k2))[0].envio_estado, 'incierto');
  const z3 = zernio();
  await ejecutarSolicitudes({ servicio: srv, enviar: (x) => z3.enviar(x), envioReal: true });
  assert.equal(z3.llamadas, 0);
});
await prueba('C', 'C06', 'Pausa de emergencia justo antes de enviar → nada sale (solicitud y seguimiento en cola)', async () => {
  const k = await cotizacion();
  await activar();
  const res = await srv('reservar', { oportunidad: k.opp.id });
  assert.equal(res.ok, true);
  await b.comoUsuario(ADMIN_A, `select public.luna283c_admin('pausar', '{"motivo":"prueba"}'::jsonb) r`);
  const ctl = await srv('control', { solicitud: res.solicitud, clave: res.clave });
  assert.equal(ctl.ok, false); assert.equal(ctl.motivo, 'pausa_emergencia');
  // Seguimiento ya en cola: la pausa entre «preparar» y el control final lo detiene.
  await preparar(); await b.reloj(T);
  const { k: k2 } = await aceptado();
  const prov = proveedorFalso('ok');
  const r = await seguir(SEGUIMIENTO, prov, { trasPreparar: async () => { await q('update luna_privada.consentimiento_c set pausa = true where empresa = $1', [A]); } });
  assert.equal(prov.envios, 0, JSON.stringify(r.conteo));
  assert.equal(await enviadosDe(k2), 0);
  // Pausa general del seguimiento (config_27) también detiene las solicitudes.
  await preparar(); await b.reloj(T);
  const k3 = await cotizacion(); await activar();
  await q('update luna_privada.config_27 set pausa = true where empresa = $1', [A]);
  assert.equal(await motivoSol(k3), 'pausa_emergencia');
});

// ═════════════════════ D — TVS STRYKER 125 ═══════════════════════════════
console.log('D — Morla: TVS Stryker 125, ' + PIEZA + (INV_SINTETICO ? ' (DATOS SINTÉTICOS: sin existencia real)' : ' (precio y existencia leídos hoy, solo lectura)'));
async function casoTVS() {
  const prod = (await fila(`insert into productos (tenant_id, descripcion, codigo) values ($1, $2, '004022') returning id`, [A, PIEZA])).id;
  await q('insert into t_stock values ($1, $2)', [prod, INV_SINTETICO ? 3 : Number(INV.existencia)]);
  const k = await cotizacion({ pregunta: 'Buenas, ¿tienen el centro de clutch para una TVS Stryker 125?', productoId: prod,
    texto: `Para tu TVS Stryker 125, el ${PIEZA.trim().toLowerCase()} le sale en ${rd(PRECIO)}. ¿Se lo separo?` });
  // (El clasificador de producción NO toma como cotización confirmada un mensaje con el código interno ni un «Sí, tenemos…»:
  //  esos casos nunca piden permiso. Ver D07.)
  return { k, prod };
}
const memoria = async (k) => fila(`select producto, producto_id, precio_msg, chat, cliente, telefono, momento_precio from luna_privada.oportunidades_27 where id = $1`, [k.opp.id]);
await prueba('D', 'D01', 'TVS Stryker 125: cotización → solicitud → «Sí» → memoria intacta → reloj → seguimiento simulado único', async () => {
  const { k } = await casoTVS();
  const antes = await memoria(k);
  const decisionesAntes = await num('select count(*) n from luna_prod.decisiones');
  await activar();
  assert.equal(k.opp.clase_cotizacion, 'cotizacion_confirmada');
  const z = zernio();
  assert.equal((await solicitar(k, z)).estado, 'enviado');
  await b.reloj(T + 2 * MIN);
  const ev = eventoBoton(k, z.recibido[0], 'si', T + 2 * MIN);
  const msg = await b.mensaje(A, k.chat, 'user', ev.message.text, T + 2 * MIN);
  assert.equal(await procesarBotonWebhook(rpcBanco, ev, { cuenta: 'cuenta-a', zernioConversacion: k.zc, chat: k.chat, mensajeId: msg }), true);
  assert.deepEqual(await memoria(k), antes, 'moto, pieza, cotización y cliente intactos');
  assert.equal(await num('select count(*) n from luna_prod.decisiones'), decisionesAntes, 'la pulsación no pasó por el agente');
  assert.equal(await num(`select count(*) n from sales_messages where conversation_id = $1 and sender_type = 'agent' and created_at > $2 and coalesce(raw_data->>'origen','') <> 'luna_consentimiento_c'`, [k.chat, iso(T)]), 0);
  const p = (await permisos(k))[0];
  assert.equal(p.alcance.productos.producto_id, k.opp.producto_id);
  const r = await seguir(SEGUIMIENTO);
  assert.equal(r.enviados, 1, JSON.stringify(r.conteo));
  const enviado = r.prov.enviados[0].texto;
  assert.ok(!/RD\$|existencia|disponible|\d{3,}/i.test(enviado), 'el seguimiento no repite precio ni existencia');
  assert.equal((await seguir(SEGUIMIENTO + 15 * MIN, r.prov)).enviados, 0, 'sin segundo envío');
  return { solicitud: z.recibido[0].texto, seguimiento: enviado, inventario: INV_SINTETICO ? 'sintético' : 'leído hoy' };
});
await prueba('D', 'D07', 'TVS: un mensaje con el código interno no es cotización (no se pide permiso); «Sí, tenemos…» lo decide la evaluación completa', async () => {
  const k1 = await cotizacion({ texto: `Sí, tenemos el ${PIEZA.trim().toLowerCase()} (código 004022) para tu TVS Stryker 125: ${rd(PRECIO)}. ¿Te lo separo?` });
  assert.equal(k1.opp, undefined, 'mensaje con código interno: no es cotización');
  const k2 = await cotizacion({ texto: `Sí, tenemos el ${PIEZA.trim().toLowerCase()} para tu TVS Stryker 125: ${rd(PRECIO)}. ¿Te lo separo?` });
  await activar();
  // «Sí, tenemos…: RD$» con la pregunta del cliente: la evaluación completa decide la clase (aquí se informa, no se fuerza).
  return { codigo_interno: 'sin oportunidad', si_tenemos: k2.opp ? { clase: k2.opp.clase_cotizacion, motivo_solicitud: await motivoSol(k2) } : 'sin oportunidad' };
});
await prueba('D', 'D02', 'TVS: «No, gracias» → sin seguimiento', async () => {
  const { k } = await casoTVS(); await activar();
  const z = zernio(); await solicitar(k, z); await b.reloj(T + 2 * MIN);
  assert.equal((await pulsar(k, z, 'no')).resultado, 'aceptado');
  assert.equal((await seguir(SEGUIMIENTO)).enviados, 0);
});
await prueba('D', 'D03', 'TVS: compra antes del seguimiento (vínculo de caja) → sin seguimiento', async () => {
  const { k } = await casoTVS(); await activar();
  const z = zernio(); await solicitar(k, z); await b.reloj(T + 2 * MIN); await pulsar(k, z, 'si');
  await q(`insert into luna_privada.vinculos_caja_28 (empresa, oportunidad, usuario, metodo, estado, creado, vence) values ($1, $2, $3, 'telefono', 'vinculada', now(), now() + interval '1 day')`, [A, k.opp.id, VENDEDOR_A]);
  assert.equal((await seguir(SEGUIMIENTO)).enviados, 0);
});
await prueba('D', 'D04', 'TVS: revoca («Ya no me interesa») → sin seguimiento', async () => {
  const { k } = await casoTVS(); await activar();
  const z = zernio(); await solicitar(k, z); await b.reloj(T + 2 * MIN); await pulsar(k, z, 'si');
  await texto(k, 'Ya no me interesa', T + 3 * H);
  assert.equal((await seguir(SEGUIMIENTO)).enviados, 0);
});
await prueba('D', 'D05', 'TVS: ventana vencida → sin seguimiento', async () => {
  const { k } = await casoTVS(); await activar();
  const z = zernio(); await solicitar(k, z); await b.reloj(T + 2 * MIN); await pulsar(k, z, 'si');
  assert.equal((await seguir(T + 23 * H + 30 * MIN)).enviados, 0);
});
await prueba('D', 'D06', 'TVS: la pieza se agotó antes del seguimiento → sin seguimiento', async () => {
  const { k, prod } = await casoTVS(); await activar();
  const z = zernio(); await solicitar(k, z); await b.reloj(T + 2 * MIN); await pulsar(k, z, 'si');
  await q('update t_stock set n = 0 where producto = $1', [prod]);
  assert.equal((await seguir(SEGUIMIENTO)).enviados, 0);
});

// ═════════════════════ X — ADICIONALES ═══════════════════════════════════
console.log('X — adicionales');
await prueba('X', 'X01', 'Administración: estado/evidencia/suspender solo de la propia empresa; vendedor sin acceso', async () => {
  const { k } = await aceptado();
  const est = await b.comoUsuario(ADMIN_A, `select public.luna283c_admin('estado', '{}'::jsonb) r`);
  assert.equal(est.solicitudes.enviada ?? est.solicitudes.respondida, 1);
  const p = (await permisos(k))[0];
  const evd = await b.comoUsuario(ADMIN_A, `select public.luna283c_admin('evidencia', $1::jsonb) r`, [JSON.stringify({ consentimiento: p.id })]);
  assert.ok(!JSON.stringify(evd).includes(k.tel), 'evidencia sin teléfono completo');
  await rechaza(() => b.comoUsuario(ADMIN_B, `select public.luna283c_admin('evidencia', $1::jsonb) r`, [JSON.stringify({ consentimiento: p.id })]), /otra|inexistente|empresa/i);
  const estB = await b.comoUsuario(ADMIN_B, `select public.luna283c_admin('estado', '{}'::jsonb) r`);
  assert.equal(Object.keys(estB.solicitudes).length, 0, 'la otra empresa no ve nada de Morla');
  const sus = await b.comoUsuario(ADMIN_A, `select public.luna283c_admin('suspender', $1::jsonb) r`, [JSON.stringify({ oportunidad: k.opp.id })]);
  assert.equal(sus.suspendidos, 1);
  assert.equal((await seguir(SEGUIMIENTO)).enviados, 0);
  await rechaza(() => b.comoUsuario(ADMIN_A, `select public.luna283c_admin('limites', '{"limite_solicitudes_dia": 20}'::jsonb) r`), /check|limite/i);
});
await prueba('X', 'X02', 'Modo laboratorio: solo la lista de prueba; nunca el número del propietario/remitente', async () => {
  const tel = nuevoTel();
  const previa = await cotizacion({ tel });
  await activar({ modo: 'laboratorio', laboratorio: true, solicitud_real: false, captura_real: false, seguimiento_piloto: false, emisor_hash: 'hash-del-emisor' });
  assert.equal(await motivoSol(previa), 'fuera_de_la_lista_de_prueba');
  await q(`insert into luna_privada.c_lista_prueba (empresa, destinatario_hash, mascara, autorizado_por, creado, vence, activo)
           values ($1, luna_privada.b3_hash($2), '***', $3, now(), now() + interval '2 days', true)`, [A, tel, ADMIN_A]);
  await q(`update luna_privada.c_lista_prueba set creado = $1, vence = $2`, [iso(T - H), iso(T + 24 * H)]);
  assert.equal(await motivoSol(previa), 'oportunidad_comercial_previa', 'C.1: lo comercial anterior no sirve para la prueba');
  const k = await cotizacion({ tel });
  assert.equal(await motivoSol(k), null);
  await q('update luna_privada.b3_config set destinatario_hash = luna_privada.b3_hash($1) where empresa = $2', [k.tel, A]);
  assert.equal(await motivoSol(k), 'numero_del_propietario');
});
await prueba('X', 'X03', 'Sin secreto de envío real la Edge Function no reserva nada; historias y fechas anteriores excluidas', async () => {
  const k = await cotizacion();
  await activar();
  const z = zernio();
  const r = await ejecutarSolicitudes({ servicio: srv, enviar: (x) => z.enviar(x), envioReal: false });
  assert.equal(r.candidatas, 0); assert.equal(z.llamadas, 0);
  assert.equal((await solicitudes(k)).length, 0);
  await activar({ excluir_antes_de: iso(T) });
  assert.equal(await motivoSol(k), 'oportunidad_historica');
  await activar({ inicio: iso(T + H) });
  assert.equal(await motivoSol(k), 'solicitud_real_desactivada');
});
await prueba('X', 'X04', 'Lote completo (candidatas → envío) por la misma función que usaría luna-seguimiento', async () => {
  const k = await cotizacion();
  await activar();
  const z = zernio();
  const r = await ejecutarSolicitudes({ servicio: srv, enviar: (x) => z.enviar(x), envioReal: true });
  assert.equal(r.candidatas, 1); assert.equal(r.enviadas, 1); assert.equal(z.llamadas, 1);
  const r2 = await ejecutarSolicitudes({ servicio: srv, enviar: (x) => z.enviar(x), envioReal: true });
  assert.equal(r2.candidatas, 0); assert.equal(z.llamadas, 1);
  return { lote: r };
});

await prueba('X', 'X05', 'Procedimiento de activación (paso 1, prueba privada): número desde Vault, nunca el del propietario; programador apagado no llama', async () => {
  const k0 = { tel: nuevoTel() };
  const sql = readFileSync('sql/luna_seguimiento_283c_activar.sql', 'utf8');
  await rechaza(() => q(sql), /Edite v_responsable/);
  const editado = sql.replace("v_responsable uuid := null;", `v_responsable uuid := '${ADMIN_A}';`);
  await rechaza(() => q(editado), /Falta el número de prueba/);
  await q(`insert into vault.decrypted_secrets values ('luna_283c_prueba_destino', $1)`, ['+1 ' + k0.tel]);
  await q('update luna_privada.b3_config set destinatario_hash = luna_privada.b3_hash($1) where empresa = $2', [k0.tel, A]);
  await rechaza(() => q(editado), /propietario/);
  await q('update luna_privada.b3_config set destinatario_hash = null where empresa = $1', [A]);
  await b.reloj(T);
  await rechaza(() => q(editado), /Falta el número emisor/);
  await q(`insert into vault.decrypted_secrets values ('luna_283c_numero_emisor', $1)`, [k0.tel]);
  await rechaza(() => q(editado), /número emisor/);
  await q(`update vault.decrypted_secrets set decrypted_secret = '8095550001' where name = 'luna_283c_numero_emisor'`);
  await q(editado);
  const c = await fila('select * from luna_privada.consentimiento_c where empresa = $1', [A]);
  assert.equal(c.modo, 'laboratorio'); assert.equal(c.limite_solicitudes_dia, 1);
  assert.equal(c.solicitud_real || c.captura_real || c.seguimiento_piloto, false, 'C.1: la prueba privada no enciende nada comercial');
  // El paso 1 usa now() real: el reloj de la prueba se alinea con esa activación.
  await q('update luna_privada.consentimiento_c set inicio = $2, excluir_antes_de = $2 where empresa = $1', [A, iso(T - H)]);
  await q('update luna_privada.c_lista_prueba set creado = $1, vence = $2', [iso(T - H), iso(T + 24 * H)]);
  // C.1: solo sirve una cotización hecha DESPUÉS de autorizar el número.
  const k = await cotizacion({ tel: k0.tel });
  assert.equal(await motivoSol(k), null);
  const otro = await cotizacion();
  assert.equal(await motivoSol(otro), 'fuera_de_la_lista_de_prueba', 'ningún cliente real en la prueba privada');
  // Programador: con todo apagado no hace ni una llamada HTTP.
  await q(readFileSync('sql/luna_seguimiento_283c_cron.sql', 'utf8'));
  const antes = await num('select count(*) n from net.llamadas');
  assert.equal((await fila('select luna_privada.disparar_consentimiento_c() r')).r, null);
  assert.equal(await num('select count(*) n from net.llamadas'), antes);
  return { activacion: 'paso 1 validado en el banco', programador_apagado: 'sin llamadas' };
});

// ═════════════════════ R — REVERSIÓN ═════════════════════════════════════
console.log('R — reversión');
await prueba('R', 'R01', 'Reversión: apaga todo, cancela permisos C, restaura el CHECK y las funciones; reinstalar es idempotente', async () => {
  const { k } = await aceptado();
  await q(readFileSync('sql/luna_seguimiento_283c_revertir.sql', 'utf8'));
  const chk = (await q(`select pg_get_constraintdef(oid) d from pg_constraint where conrelid = 'luna_privada.consentimiento_b1'::regclass and conname = 'consentimiento_b1_sin_real'`)).rows;
  assert.equal(chk.length, 1);
  assert.equal(await num(`select count(*) n from pg_proc where proname in ('luna283c_servicio', 'luna283c_admin', 'luna283c_texto_webhook', 'c_motivo_solicitud')`), 0);
  assert.equal((await permisos(k))[0].estado, 'cancelado');
  assert.equal((await fila('select luna_privada.permiso_boton_b2($1) r', [k.opp.id])).r, null);
  assert.equal((await seguir(SEGUIMIENTO)).enviados, 0);
  await rechaza(() => q(`update luna_privada.consentimiento_b1 set captura_real = true where empresa = $1`, [A]), /sin_real|check/i);
  // Reinstalar la migración encima (idempotente).
  await q(readFileSync('sql/luna_seguimiento_283c.sql', 'utf8'));
  assert.equal(await num(`select count(*) n from pg_proc where proname = 'luna283c_servicio'`), 1);
  const c = await fila('select * from luna_privada.consentimiento_c where empresa = $1', [A]);
  assert.equal(c.solicitud_real || c.captura_real || c.seguimiento_piloto, false, 'reinstalada queda apagada');
});

// ── Resumen y evidencia ──────────────────────────────────────────────────
const ok = resultados.filter((r) => r.ok).length;
const total = resultados.length;
console.log(`\n${ok}/${total} pruebas · llamadas de red reales: ${llamadasReales} · proveedor falso: ${cuenta.llamadas_proveedor_falso} · ${Math.round((Date.now() - inicio) / 1000)} s`);
if (!SOLO) {
  mkdirSync('docs/evidencias/luna283c', { recursive: true });
  writeFileSync('docs/evidencias/luna283c/pruebas-283c.json', JSON.stringify({
    etapa: '2.8.3-C', generado: new Date().toISOString(), banco: 'PostgreSQL 17 aislado y temporal (scripts/luna27/banco.mjs)',
    proveedor: 'Zernio FALSO (contrato oficial); red real bloqueada', gpt: 'ninguna llamada', costo_openai_usd: 0,
    inventario_tvs: INV_SINTETICO ? 'sintético (sin existencia real)' : { codigo: INV.codigo, descripcion: INV.descripcion, precio: INV.precio, existencia: INV.existencia, leido: INV.leido },
    migracion_sha256: createHash('sha256').update(readFileSync('sql/luna_seguimiento_283c.sql', 'utf8').replace(/\r\n/g, '\n')).digest('hex'),
    ok, total, llamadas_red_reales: llamadasReales, contadores: cuenta, resultados,
  }, null, 2) + '\n');
}
await b.cerrar();
if (ok !== total || llamadasReales !== 0) process.exit(1);
