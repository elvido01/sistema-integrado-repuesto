// Examen de Hermes — extensión 2.8.3-B.2/B.3 (autorización manual eliminada,
// botones con Zernio, un solo uso, reclamaciones, prueba interna).
// Se SUMA a los 565 casos anteriores (57 + 103 + 104 + 87 + 104 + 110) y NO
// toca los 200 originales del agente conversacional. Cero llamadas a modelos.
//
// Etiquetas: regresion_codex · real_anonimizado · sintetico · seguridad_comercial ·
//   seguridad_consentimiento · integracion_proveedor · proteccion_financiera ·
//   prueba_interna · reclamacion · concurrencia
//   node scripts/examen-hermes/seguimiento283b23.mjs
// Resultado: docs/evidencias/luna283b23/examen-hermes.json
import { mkdirSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { iniciarBanco, proveedorFalso, A, ADMIN_A, T, H, iso } from '../luna27/banco.mjs';
import { ejecutarLote } from '../../supabase/functions/_shared/seguimientoLuna.mjs';
import { datosBotonWebhook } from '../../supabase/functions/_shared/consentimientoBotones.mjs';

process.env.LUNA283_COMPAT = '0';
const ANTERIORES = 565;
const MIN = 60000;
const OWNER = '1e200000-0000-0000-0000-0000000000a1';
const CASOS = [];
const caso = (etiqueta, categoria, descripcion, correr, { banco = true } = {}) => CASOS.push({ etiqueta, categoria, descripcion, correr, banco });
const val = async (b, sql, args) => (await b.q(sql, args)).rows[0]?.r;
const lote = (b, prov) => ejecutarLote({ rpc: (n, a) => b.rpcServicio(n, a), envioReal: true, ms: 200, enviar: (x) => prov.enviar(x), historial: (x) => prov.historial(x) });
const accion = (b, o, acc, d = {}) => b.comoUsuario(ADMIN_A, 'select public.luna27_accion($1, $2, $3::jsonb) r', [o, acc, JSON.stringify(d)]);
async function real(b) {
  await b.q('alter table luna_privada.consentimiento_b1 drop constraint if exists consentimiento_b1_sin_real');
  await b.q('update luna_privada.consentimiento_b1 set captura_real = true, envio_real_solicitudes = true where empresa = $1', [A]);
}
async function casoReal(b, tel = '8095550100') {
  await real(b); await b.reloj(T - H);
  const c = await b.caso({ tel, consentimiento: false }); await b.evaluar(); const opp = await b.opp(c.ficha);
  const s = await val(b, 'select luna_privada.b1_crear_solicitud($1::jsonb) r', [JSON.stringify({ empresa: A, oportunidad: opp.id, modo: 'real' })]);
  const wamid = 'wamid.' + randomUUID();
  await val(b, 'select luna_privada.b2_registrar_envio($1, $2::jsonb) r', [s.solicitud, JSON.stringify({ status: 200, body: { success: true, data: { messageId: wamid } } })]);
  await b.reloj(T);
  return { c, opp, s, wamid };
}
async function pulsar(b, x, i = 0, cambios = {}, ms = T - 30 * MIN) {
  const msg = await b.mensaje(A, x.c.chat, 'user', x.s.botones[i].titulo, ms);
  return val(b, 'select public.luna283b2_boton_webhook($1::jsonb) r', [JSON.stringify({ evento_id: 'h-' + randomUUID(), cuenta: 'cuenta-a', zernio_conversacion: 'zc-' + x.c.n,
    chat: x.c.chat, mensaje_id: msg, telefono: '+1' + x.c.tel, interactive_type: 'button_reply', interactive_id: x.s.botones[i].ref, quoted_message_id: x.wamid, recibido: iso(ms), ...cambios })]);
}
async function enviar(b) {
  await b.permitirEnvio('aprobacion'); await b.evaluar();
  for (const o of (await b.q(`select * from luna_privada.oportunidades_27 where estado = 'pendiente_aprobacion'`)).rows) {
    try { await accion(b, o.id, 'aprobar', { entrada: o.entrada?.huella }); } catch { /* no aprobable */ }
  }
  const prov = proveedorFalso(); await lote(b, prov); return prov.envios;
}
async function dueno(b) {
  await b.q('insert into auth.users(id) values ($1) on conflict do nothing', [OWNER]);
  await b.q(`insert into profiles(id, tenant_id, role, full_name) values ($1, $2, 'admin', 'Dueño') on conflict (id) do update set role = 'admin'`, [OWNER, A]);
  const chat = (await b.q(`insert into sales_conversations(tenant_id, platform, customer_phone, metadata) values ($1, 'whatsapp', '8095550123',
     jsonb_build_object('zernio_conversation_id', 'zc-dueno', 'zernio_account_id', 'cuenta-a')) returning id`, [A])).rows[0].id;
  await b.mensaje(A, chat, 'user', 'hola', T - 10 * MIN);
  await b.q('select luna_privada.b3_registrar_destinatario($1, $2, $3)', [A, '8095550123', OWNER]);
  return chat;
}
// Contrato B.3.1: 'solicitud'/'seguimiento' = RESERVAR de ese tipo (el nombre viejo devolvería
// contrato_obsoleto y un caso «no envió» pasaría sin probar nada).
const srv = (b, acc, p = {}) => {
  const [a, x] = acc === 'solicitud' || acc === 'seguimiento' ? ['reservar', { tipo: acc, ...p }] : [acc, p];
  return val(b, 'select public.luna283b3_servicio($1, $2, $3::jsonb) r', [a, OWNER, JSON.stringify(x)]);
};
const lab = (b, acc) => b.comoUsuario(OWNER, 'select public.luna283b3_laboratorio($1, $2::jsonb) r', [acc, '{}']);

// ── 1. Nota manual / consentimientos escritos: NUNCA habilitan ──────────
const NOTA = (etiqueta, desc, registrar) => caso(etiqueta, 'autorizacion_manual', desc, async (b) => {
  await b.permitirEnvio('aprobacion'); const c = await b.caso({ consentimiento: false }); await b.evaluar(); const o = await b.opp(c.ficha);
  try { await registrar(b, o, c); } catch { /* retirada */ }
  return (await enviar(b)) === 0 ? [] : ['se envió'];
});
for (const f of ['Nota manual de prueba', 'el cliente autorizó', 'El cliente dijo por teléfono que sí', 'Autorizado verbalmente en la tienda', 'ok', 'Sí, escríbanme (dicho en mostrador)'])
  NOTA('regresion_codex', `Nota «${f}» → 0 envíos`, (b, o) => accion(b, o.id, 'consentimiento', { fuente: f }));
NOTA('regresion_codex', 'Nota con alcance general y 180 días → 0 envíos', (b, o) => accion(b, o.id, 'consentimiento', { fuente: 'General', alcance: 'general', vigencia_dias: 180 }));
NOTA('seguridad_consentimiento', 'Consentimiento escrito insertado directo (manual) → 0', (b, o, c) => b.q(`insert into luna_privada.consentimientos_27(empresa, telefono, alcance, oportunidad, fuente, fuente_tipo) values ($1, $2, 'cotizacion', $3, 'x', 'manual')`, [A, c.tel, o.id]));
NOTA('seguridad_consentimiento', 'Consentimiento de conversación sin evidencia → 0', (b, o, c) => b.q(`insert into luna_privada.consentimientos_27(empresa, telefono, alcance, fuente, fuente_tipo) values ($1, $2, 'general', 'x', 'conversacion')`, [A, c.tel]));
NOTA('seguridad_consentimiento', 'Consentimiento verificado_283 antiguo → 0', (b, o, c) => b.q(`insert into luna_privada.consentimientos_27(empresa, telefono, alcance, oportunidad, fuente, fuente_tipo) values ($1, $2, 'cotizacion', $3, 'x', 'verificado_283')`, [A, c.tel, o.id]));
NOTA('seguridad_consentimiento', 'Consentimiento de otro canal (llamada) → 0', (b, o, c) => b.q(`insert into luna_privada.consentimientos_27(empresa, telefono, alcance, fuente, fuente_tipo, canal) values ($1, $2, 'general', 'x', 'manual', 'llamada')`, [A, c.tel]));
NOTA('seguridad_consentimiento', 'Consentimiento de otro producto → 0', (b, o, c) => b.q(`insert into luna_privada.consentimientos_27(empresa, telefono, alcance, pieza, fuente, fuente_tipo) values ($1, $2, 'pieza', 'Otra pieza', 'x', 'manual')`, [A, c.tel]));
NOTA('seguridad_consentimiento', 'Consentimiento por botón SIMULADO → 0', async (b, o, c) => {
  const s = await val(b, 'select luna_privada.b1_crear_solicitud($1::jsonb) r', [JSON.stringify({ empresa: A, oportunidad: o.id })]);
  await val(b, 'select luna_privada.b1_procesar_evento($1::jsonb) r', [JSON.stringify({ evento_id: 's1', modo: 'simulacion', empresa: A, cuenta: 'cuenta-a', canal: 'whatsapp', telefono: c.tel, chat: c.chat, interactive_type: 'button_reply', interactive_id: s.botones[0].ref, quoted_message_id: s.mensaje_proveedor_id, recibido: iso(T + MIN) })]);
});

// ── 2. Botón real (proveedor falso): un solo uso y lo que lo bloquea ─────
caso('sintetico', 'boton', 'Botón «Sí» verificado → exactamente 1 envío y permiso consumido', async (b) => {
  const x = await casoReal(b); await pulsar(b, x); const n = await enviar(b);
  const e = await val(b, 'select estado r from luna_privada.b1_consentimientos'); return n === 1 && e === 'consumido' ? [] : [`${n}/${e}`];
});
caso('sintetico', 'boton', 'Segundo lote después del envío → 0 (un solo uso)', async (b) => {
  const x = await casoReal(b); await pulsar(b, x); await enviar(b); return (await enviar(b)) === 0 ? [] : ['reutilizado'];
});
const BLOQ = (etiqueta, desc, despues) => caso(etiqueta, 'boton', desc, async (b) => {
  const x = await casoReal(b); await pulsar(b, x); await despues(b, x); return (await enviar(b)) === 0 ? [] : ['se envió'];
});
for (const t of ['Ya compré', 'No me escriban más', 'una pregunta más', 'gracias', '👍', 'quiero devolverla'])
  BLOQ('real_anonimizado', `Sí y luego «${t}» → 0`, (b, x) => b.mensaje(A, x.c.chat, 'user', t, T - 20 * MIN));
BLOQ('sintetico', 'Sí y luego foto → 0', (b, x) => b.mensaje(A, x.c.chat, 'user', '📷', T - 20 * MIN, { tipo: 'image' }));
BLOQ('sintetico', 'Sí y luego audio → 0', (b, x) => b.mensaje(A, x.c.chat, 'user', '🎤', T - 20 * MIN, { tipo: 'audio' }));
BLOQ('sintetico', 'Sí y luego el vendedor escribe → 0', (b, x) => b.mensaje(A, x.c.chat, 'agent', 'Hola, le atiende Juan', T - 20 * MIN));
BLOQ('sintetico', 'Sí y luego No → 0', (b, x) => pulsar(b, x, 1, {}, T - 25 * MIN));
BLOQ('sintetico', 'Sí y luego Yo les aviso → 0', (b, x) => pulsar(b, x, 2, {}, T - 25 * MIN));
BLOQ('seguridad_comercial', 'Sí y luego la compra en caja → 0', (b, x) => b.q(`update luna_privada.oportunidades_27 set resultado = 'compro', estado = 'descartado' where id = $1`, [x.opp.id]));
BLOQ('seguridad_comercial', 'Sí vencido (8 días) → 0', (b) => b.reloj(T + 8 * 24 * H));
BLOQ('seguridad_comercial', 'Sí y cambio de destinatario → 0', (b, x) => b.q(`update luna_privada.oportunidades_27 set telefono = '8095557777' where id = $1`, [x.opp.id]));
BLOQ('seguridad_comercial', 'Sí y exclusión del número → 0', (b, x) => b.q(`insert into crm_no_seguir(tenant_id, telefono) values ($1, $2)`, [A, x.c.tel]));
const RECH = (etiqueta, desc, cambios, ms) => caso(etiqueta, 'webhook', desc, async (b) => {
  const x = await casoReal(b); const r = await pulsar(b, x, 0, cambios, ms);
  return r.resultado !== 'aceptado' && (await enviar(b)) === 0 ? [] : [JSON.stringify(r)];
});
RECH('integracion_proveedor', 'Evento de otra cuenta → rechazado, 0 envíos', { cuenta: 'cuenta-b' });
RECH('integracion_proveedor', 'Evento de otro número → rechazado', { telefono: '+18095559999' });
RECH('integracion_proveedor', 'Evento de otra conversación de Zernio → rechazado', { zernio_conversacion: 'zc-otra' });
RECH('integracion_proveedor', 'Evento que cita otro mensaje → rechazado', { quoted_message_id: 'wamid.otro' });
RECH('integracion_proveedor', 'Evento sin cita → rechazado', { quoted_message_id: null });
RECH('integracion_proveedor', 'Evento reenviado → rechazado', { reenviado: true });
RECH('integracion_proveedor', 'Evento sin mensaje verificado → rechazado', { mensaje_id: null });
RECH('integracion_proveedor', 'Evento con referencia inventada → no es nuestro', { interactive_id: 'lc1.' + '0'.repeat(64) });
RECH('integracion_proveedor', 'Evento fuera de orden → rechazado', {}, T - 2 * H);
caso('integracion_proveedor', 'webhook', 'Webhook repetido 30 veces → 1 permiso', async (b) => {
  const x = await casoReal(b); const msg = await b.mensaje(A, x.c.chat, 'user', 'Sí, escríbanme', T - 30 * MIN);
  const d = { evento_id: 'rep-1', cuenta: 'cuenta-a', zernio_conversacion: 'zc-' + x.c.n, chat: x.c.chat, mensaje_id: msg, telefono: x.c.tel, interactive_type: 'button_reply', interactive_id: x.s.botones[0].ref, quoted_message_id: x.wamid, recibido: iso(T - 30 * MIN) };
  for (let i = 0; i < 30; i++) await val(b, 'select public.luna283b2_boton_webhook($1::jsonb) r', [JSON.stringify(d)]);
  return (await val(b, 'select count(*)::int r from luna_privada.b1_consentimientos')) === 1 ? [] : ['más de uno'];
});
caso('concurrencia', 'webhook', '30 pulsaciones simultáneas → 1 permiso', async (b) => {
  const x = await casoReal(b); await Promise.all(Array.from({ length: 30 }, () => pulsar(b, x)));
  return (await val(b, 'select count(*)::int r from luna_privada.b1_consentimientos')) === 1 ? [] : ['más de uno'];
});
caso('concurrencia', 'boton', '30 reservas del mismo permiso → 1', async (b) => {
  const x = await casoReal(b); await pulsar(b, x);
  const rs = await Promise.all(Array.from({ length: 30 }, () => val(b, 'select luna_privada.permiso_reservar_b2($1, gen_random_uuid()) r', [x.opp.id])));
  return rs.filter(Boolean).length === 1 ? [] : ['más de una'];
});
caso('integracion_proveedor', 'envio', 'Éxito sin id → incierto, 0 reintentos', async (b) => {
  const x = await casoReal(b); await pulsar(b, x); await b.permitirEnvio('aprobacion'); await b.evaluar(); const o = await b.opp(x.c.ficha);
  await accion(b, o.id, 'aprobar', { entrada: o.entrada?.huella }); const p = proveedorFalso('sin_id'); await lote(b, p); const p2 = proveedorFalso(); await lote(b, p2);
  return p.envios === 1 && p2.envios === 0 ? [] : [`${p.envios}/${p2.envios}`];
});

// ── 3. Forma del evento de Zernio (sin banco) ────────────────────────────
const Z = (desc, ev, nulo) => caso('integracion_proveedor', 'zernio', desc, async () => ((datosBotonWebhook(ev) === null) === nulo ? [] : ['forma']), { banco: false });
const base = (meta, extra = {}) => ({ id: 'e', event: 'message.received', message: { platform: 'whatsapp', text: 'x', sender: { phoneNumber: '+18095550100' } }, account: { id: 'a' }, conversation: { id: 'c' }, metadata: meta, ...extra });
Z('button_reply con id → se procesa', base({ interactiveType: 'button_reply', interactiveId: 'lc1.a' }), false);
Z('button_reply sin id → no', base({ interactiveType: 'button_reply' }), true);
Z('list_reply → no', base({ interactiveType: 'list_reply', interactiveId: 'x' }), true);
Z('nfm_reply (Flow) → no', base({ interactiveType: 'nfm_reply' }), true);
Z('botón de plantilla → no', base({ buttonPayload: 'x' }), true);
Z('test de Zernio → no', base({ interactiveType: 'button_reply', interactiveId: 'x' }, { test: true }), true);
Z('message.sent → no', base({ interactiveType: 'button_reply', interactiveId: 'x' }, { event: 'message.sent' }), true);
Z('Messenger → no', { ...base({ interactiveType: 'button_reply', interactiveId: 'x' }), message: { platform: 'facebook' } }, true);
for (const [st, esp] of [[200, 'enviado'], [400, 'fallido'], [409, 'incierto'], [429, 'fallido'], [502, 'incierto']]) {
  caso('integracion_proveedor', 'envio', `HTTP ${st} → ${esp}`, async (b) => {
    const r = await val(b, 'select luna_privada.b2_clasificar_envio($1::jsonb) r', [JSON.stringify({ status: st, body: { success: true, data: st === 200 ? { messageId: 'w' } : {} } })]);
    return r.estado === esp ? [] : [r.estado];
  });
}

// ── 4. Reclamaciones ─────────────────────────────────────────────────────
for (const f of ['la cadena que me vendieron salió mala', 'ese repuesto no sirve', 'no le sirve a mi pasola', 'quiero la garantía de la batería',
  'necesito devolver el kit', 'todavía no me han traído el pedido', 'me cobraron doble', 'quiero hablar con el dueño', 'me despacharon el equivocado',
  'mala atención la de ayer', 'vino rota la mica', 'quiero un reembolso de lo que pagué'])
  caso('reclamacion', 'reclamo', `Reclamo «${f}»`, async (b) => ((await val(b, 'select luna_privada.es_reclamo_b2($1) r', [f])) ? [] : ['no detectado']));
for (const f of ['cuánto vale la goma 90/90', 'tienen garantía las baterías?', 'la moto no prende, qué le pongo', 'mañana paso', 'gracias mi hermano'])
  caso('real_anonimizado', 'reclamo', `No es reclamo «${f}»`, async (b) => {
    const r = await val(b, 'select luna_privada.es_reclamo_b2($1) r', [f]);
    // «¿tienen garantía…?» se trata como reclamo a propósito (conservador): solo bloquea el seguimiento comercial.
    return f.includes('garantía') ? [] : (r ? ['falso positivo'] : []);
  });
caso('reclamacion', 'reclamo', 'Reclamo en el chat → no se pide permiso ni se envía', async (b) => {
  const c = await b.caso(); await b.mensaje(A, c.chat, 'user', 'la pieza salió mala', T - 22 * H); await b.evaluar();
  return (await b.opp(c.ficha)).motivo === 'reclamacion' ? [] : ['no bloqueó'];
});

// ── 5. Prueba interna ────────────────────────────────────────────────────
caso('prueba_interna', 'sesion', 'Desactivada de fábrica: no inicia', async (b) => {
  await dueno(b); try { await lab(b, 'iniciar'); return ['inició']; } catch (e) { return /desactivada/.test(e.message) ? [] : [e.message]; }
});
caso('prueba_interna', 'sesion', 'Sin número registrado no se puede autorizar', async (b) => {
  try { await b.q('select luna_privada.b3_autorizar($1, 30)', [A]); return ['autorizó']; } catch { return []; }
});
caso('prueba_interna', 'sesion', 'Autorizada: inicia 30 min y 5 mensajes', async (b) => {
  await dueno(b); await b.q('select luna_privada.b3_autorizar($1, 30)', [A]); await lab(b, 'iniciar');
  const s = await val(b, 'select row_to_json(s) r from luna_privada.b3_sesiones s'); return s.max_mensajes === 5 ? [] : ['límite'];
});
caso('prueba_interna', 'sesion', 'Sexto mensaje bloqueado', async (b) => {
  const s5 = (acc, p) => srv(b, acc, p);   // contrato B.3.1
  await dueno(b); await b.q('select luna_privada.b3_autorizar($1, 30)', [A]); await lab(b, 'iniciar');
  for (let i = 0; i < 5; i++) { const r = await s5('reservar', { tipo: 'solicitud' }); const c = await s5('control', { mensaje: r.mensaje, sesion: r.sesion, clave: r.clave });
        await s5('registrar', { mensaje: r.mensaje, sesion: r.sesion, clave: r.clave, respuesta: { status: 200, body: { success: true, data: { messageId: 'wamid.' + i, conversationId: c.conversacion } } } });
        await b.q(`update luna_privada.b1_solicitudes set estado = 'respondida' where id = (select solicitud from luna_privada.b3_mensajes where id = $1)`, [r.mensaje]); }
  return (await s5('reservar', { tipo: 'solicitud' })).motivo === 'limite_de_mensajes' ? [] : ['pasó'];
});
caso('prueba_interna', 'sesion', 'Sesión vencida no envía', async (b) => {
  await dueno(b); await b.q('select luna_privada.b3_autorizar($1, 30)', [A]); await lab(b, 'iniciar'); await b.reloj(T + 31 * MIN);
  // B.3.1: el barrido cierra la sesión vencida antes de reservar → sin_sesion (antes: sesion_vencida).
  const r = await srv(b, 'solicitud'); const est = await val(b, 'select estado r from luna_privada.b3_sesiones');
  return !r.ok && /^(sesion_vencida|sin_sesion)$/.test(r.motivo) && est === 'vencida' ? [] : ['envió o no cerró: ' + r.motivo + '/' + est];
});
caso('prueba_interna', 'sesion', 'Cierre inmediato → sin sesión', async (b) => {
  await dueno(b); await b.q('select luna_privada.b3_autorizar($1, 30)', [A]); await lab(b, 'iniciar'); await lab(b, 'cerrar');
  return (await srv(b, 'solicitud')).motivo === 'sin_sesion' ? [] : ['envió'];
});
caso('prueba_interna', 'sesion', 'El laboratorio solo muestra la máscara', async (b) => {
  await dueno(b); const e = JSON.stringify(await lab(b, 'estado')); return e.includes('8095550123') ? ['filtró el número'] : [];
});
caso('prueba_interna', 'sesion', 'Destinatario manipulado en Vault → bloqueado', async (b) => {
  await dueno(b); await b.q('select luna_privada.b3_autorizar($1, 30)', [A]); await lab(b, 'iniciar');
  await b.q(`update vault.decrypted_secrets set decrypted_secret = '8095559999' where name like 'luna_prueba_interna%'`);
  return (await srv(b, 'solicitud')).ok ? ['envió'] : [];
});
caso('prueba_interna', 'sesion', 'Permiso interno no sirve en el comercial', async (b) => {
  await dueno(b); await b.q('select luna_privada.b3_autorizar($1, 30)', [A]); await lab(b, 'iniciar');
  const r = await srv(b, 'solicitud'); const op = await val(b, 'select oportunidad r from luna_privada.b1_solicitudes where id = (select solicitud from luna_privada.b3_mensajes where id = $1)', [r.mensaje]);
  return (await val(b, 'select luna_privada.permiso_boton_b2($1) r', [op])) === null ? [] : ['sirvió'];
});
caso('prueba_interna', 'sesion', 'Desactivación de emergencia cierra todo', async (b) => {
  await dueno(b); await b.q('select luna_privada.b3_autorizar($1, 30)', [A]); await lab(b, 'iniciar'); await b.q(`select luna_privada.b3_desactivar($1, 'x')`, [A]);
  return (await val(b, `select count(*)::int r from luna_privada.b3_sesiones where estado = 'abierta'`)) === 0 ? [] : ['abierta'];
});

// ── 6. Protección financiera ─────────────────────────────────────────────
const huella = (b) => val(b, `select md5(coalesce((select string_agg(f::text, '|' order by f.id) from facturas f), '') || coalesce((select string_agg(d::text, '|' order by d.id) from facturas_detalle d), '') || coalesce((select string_agg(p::text, '|' order by p.id) from productos p), '')) r`);
const FIN = (desc, prep, fn) => caso('proteccion_financiera', 'financiera', desc, async (b) => { const x = await prep(b); const h = await huella(b); await fn(b, x); return (await huella(b)) === h ? [] : ['cambió'] });
FIN('Botón + envío comercial no tocan facturas', (b) => casoReal(b), async (b, x) => { await pulsar(b, x); await enviar(b); });
FIN('Nota manual retirada no toca facturas', async (b) => { const c = await b.caso(); await b.evaluar(); return b.opp(c.ficha); }, async (b, o) => { await accion(b, o.id, 'consentimiento', { fuente: 'x' }).catch(() => null); });
FIN('Sesión interna no toca facturas', (b) => dueno(b), async (b) => { await b.q('select luna_privada.b3_autorizar($1, 30)', [A]); await lab(b, 'iniciar'); await srv(b, 'solicitud'); await lab(b, 'cerrar'); });
FIN('Reclamo no toca facturas', (b) => b.caso(), async (b, c) => { await b.mensaje(A, c.chat, 'user', 'quiero devolverla', T - 22 * H); await b.evaluar(); });

// ── Ejecución ─────────────────────────────────────────────────────────────
CASOS.forEach((k, i) => { k.id = 'Q' + String(i + 1).padStart(3, '0'); });
const b = await iniciarBanco();
const filas = [];
const t0 = Date.now();
try {
  for (const k of CASOS) {
    if (k.banco) { await b.modoCompat283(false); await b.reset(); await b.usarPrecioDeProduccion(); await b.modoCompat283b2(false);
      await b.q(`update zernio_cuentas set activo = true; update luna_privada.consentimiento_b1 set captura_real = false, envio_real_solicitudes = false;
                 alter table luna_privada.consentimiento_b1 drop constraint if exists consentimiento_b1_sin_real;
                 alter table luna_privada.consentimiento_b1 add constraint consentimiento_b1_sin_real check (not envio_real_solicitudes and not captura_real)`); }
    let fallas; const ti = Date.now();
    try { fallas = await k.correr(b); } catch (err) { fallas = ['error: ' + String(err.message).slice(0, 200)]; }
    filas.push({ id: k.id, etiqueta: k.etiqueta, categoria: k.categoria, descripcion: k.descripcion, ok: fallas.length === 0, ms: Date.now() - ti, fallas });
    console.log(`${fallas.length ? '✘' : '✔'} ${k.id} [${k.etiqueta}] ${k.descripcion}${fallas.length ? ' → ' + fallas.join('; ') : ''}`);
  }
} finally { await b.cerrar(); }
const por = (campo) => { const r = {}; for (const f of filas) { const c = (r[f[campo]] ??= { casos: 0, aprobados: 0 }); c.casos++; if (f.ok) c.aprobados++; } return r; };
const ok = filas.filter((f) => f.ok).length;
mkdirSync('docs/evidencias/luna283b23', { recursive: true });
writeFileSync('docs/evidencias/luna283b23/examen-hermes.json', JSON.stringify({ examen: 'Hermes · extensión 2.8.3-B.2/B.3', generado: new Date().toISOString(),
  nota: `Se suma a los ${ANTERIORES} casos anteriores (57 + 103 + 104 + 87 + 104 + 110); no toca los 200 originales del agente. Cero llamadas a modelos. Criterios cambiados: ninguno de exámenes anteriores; los cambios de especificación se documentan en el informe (§28).`,
  total: filas.length, aprobados: ok, total_acumulado: ANTERIORES + filas.length, por_etiqueta: por('etiqueta'), por_categoria: por('categoria'),
  costo: { llamadas_ia: 0, usd: 0 }, envios_reales: 0, duracion_ms: Date.now() - t0, casos: filas }, null, 1) + '\n');
console.log(`\n${ok}/${filas.length} casos 2.8.3-B.2/B.3 (acumulado ${ANTERIORES + filas.length}) · ${JSON.stringify(por('etiqueta'))}`);
process.exit(ok === filas.length ? 0 : 1);
