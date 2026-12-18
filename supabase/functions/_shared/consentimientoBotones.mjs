// Luna 2.8.3-B.1/B.2 — Adaptador de respuestas INTERACTIVAS de WhatsApp (Zernio).
//
// 2.8.3-B.2: zernio-webhook llama a procesarBotonWebhook SOLO para pulsaciones
// de botón; la base (luna283b2_boton_webhook) resuelve empresa (por cuenta),
// conversación (empresa + conversación de Zernio, única) y el mensaje exacto.
// La captura comercial real sigue apagada (CHECK); la prueba interna (B.3)
// solo con una sesión autorizada.
// Envío: POST /v1/inbox/conversations/{conversationId}/messages con `buttons`
// (type postback, title ≤ 20, payload = nuestro id) e Idempotency-Key;
// 200 → data.messageId (= wamid en WhatsApp) y data.conversationId.
//
// Forma del evento según la documentación oficial de Zernio (OpenAPI
// https://zernio.com/openapi.json, consultada el 17/12/2026, versión
// 1.20261216.194558), evento `message.received`:
//   id (id del evento, el mismo en cada reintento) · account.id · conversation.id
//   message.sender.phoneNumber / sender.id · message.text · message.platformMessageId
//   metadata.interactiveType = 'button_reply' · metadata.interactiveId (= el id
//   que pusimos en el botón) · metadata.quotedMessageId (= context.id de Meta)
//   metadata.forwarded / frequentlyForwarded · metadata.standby · test
// Firma: HMAC-SHA256 del cuerpo crudo en la cabecera X-Zernio-Signature.
//
// Resuelto en la 2.8.3-B.2: la conversación de MotoFlow la resuelve la base;
// la pulsación verificada (ese mensaje exacto) no cuenta como respuesta posterior.

/** Convierte un `message.received` de Zernio en el evento del motor (luna_privada.b1_procesar_evento). */
export function eventoDesdeZernio(payload, { modo = 'real' } = {}) {
  if (!payload || typeof payload !== 'object') return { ignorar: 'sin_cuerpo' };
  if (payload.test) return { ignorar: 'evento_de_prueba_de_zernio' };
  if (payload.event !== 'message.received') return { ignorar: 'no_es_mensaje_entrante' };
  const msg = payload.message || {};
  const meta = { ...(msg.metadata || {}), ...(payload.metadata || {}) };
  const acc = payload.account || {};
  const conv = payload.conversation || {};
  if (String(msg.platform || acc.platform || '') !== 'whatsapp') return { ignorar: 'no_es_whatsapp' };
  if (msg.direction === 'outgoing') return { ignorar: 'saliente' };
  const idEvento = String(payload.id || '').trim();
  if (!idEvento) return { ignorar: 'sin_id_de_evento' };
  // Teléfono: el E.164 si viene; si solo llega el BSUID no hay destinatario verificable.
  const tel = msg.sender?.phoneNumber || (/^\d{10,15}$/.test(String(msg.sender?.id || '')) ? msg.sender.id : null);
  const boton = meta.interactiveType === 'button_reply' && meta.interactiveId;
  return {
    evento: {
      evento_id: idEvento,
      modo,
      cuenta: String(acc.id || acc.accountId || ''),
      canal: 'whatsapp',
      telefono: tel,
      zernio_conversacion: String(conv.id || msg.conversationId || ''),
      interactive_type: boton ? 'button_reply' : null,
      interactive_id: boton ? String(meta.interactiveId) : null,
      quoted_message_id: meta.quotedMessageId ? String(meta.quotedMessageId) : null,
      texto: msg.text ?? null,
      tipo: boton ? 'interactive' : (msg.attachments?.[0]?.type || 'text'),
      reenviado: !!(meta.forwarded || meta.frequentlyForwarded),
      recibido: msg.sentAt || new Date().toISOString(),
    },
    // En la 2.8.3-C: si es un botón de consentimiento válido, el agente NO responde.
    esBoton: !!boton,
    enEspera: meta.standby === true,
  };
}

/** HMAC-SHA256 del cuerpo crudo (hex, con o sin «sha256=»), igual que zernio-webhook. */
export async function firmaValida(cuerpo, firma, secreto) {
  if (!firma || !secreto) return false;
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey('raw', enc.encode(secreto), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(cuerpo)));
  const hex = Array.from(mac, (b) => b.toString(16).padStart(2, '0')).join('');
  const dada = String(firma).trim().toLowerCase().replace(/^sha256=/, '');
  if (dada.length !== hex.length) return false;
  let d = 0;
  for (let i = 0; i < hex.length; i++) d |= hex.charCodeAt(i) ^ dada.charCodeAt(i);
  return d === 0;
}

/** Cuerpo del envío (POST /v1/inbox/conversations/{id}/messages) — SOLO para mostrar y probar; no se envía. */
export function cuerpoSolicitud({ cuenta, texto, botones }) {
  if (!Array.isArray(botones) || botones.length < 1 || botones.length > 3) throw new Error('WhatsApp admite de 1 a 3 botones');
  for (const b of botones) {
    if (!b.titulo || b.titulo.length > 20) throw new Error('Título de botón de 1 a 20 caracteres');
    if (!b.ref || b.ref.length > 256) throw new Error('Id de botón de 1 a 256 caracteres');
  }
  if (!texto || texto.length > 1024) throw new Error('Texto de 1 a 1024 caracteres');
  return { accountId: cuenta, message: texto, buttons: botones.map((b) => ({ type: 'postback', title: b.titulo, payload: b.ref })) };
}

/** Datos para public.luna283b2_boton_webhook, o null si NO es una pulsación de botón de WhatsApp. */
export function datosBotonWebhook(ev, { cuenta, zernioConversacion, chat, mensajeId } = {}) {
  const msg = ev?.message || {};
  const meta = { ...(msg.metadata || {}), ...(ev?.metadata || {}) };
  if (!ev || ev.test || ev.event !== 'message.received' || msg.direction === 'outgoing') return null;
  if (String(msg.platform || ev.account?.platform || '') !== 'whatsapp') return null;
  if (meta.interactiveType !== 'button_reply' || !meta.interactiveId) return null;
  const tel = msg.sender?.phoneNumber || (/^\d{10,15}$/.test(String(msg.sender?.id || '')) ? msg.sender.id : null);
  return {
    evento_id: String(ev.id || ''),
    cuenta: String(cuenta || ev.account?.id || ev.account?.accountId || ''),
    zernio_conversacion: String(zernioConversacion || ev.conversation?.id || msg.conversationId || ''),
    chat: chat || null,
    mensaje_id: mensajeId || null,
    telefono: tel,
    interactive_type: 'button_reply',
    interactive_id: String(meta.interactiveId),
    quoted_message_id: meta.quotedMessageId ? String(meta.quotedMessageId) : null,
    quoted_platform_id: meta.quotedMessage?.platformMessageId ? String(meta.quotedMessage.platformMessageId) : null,
    quoted_zernio_id: meta.quotedMessage?.messageId ? String(meta.quotedMessage.messageId) : null,
    reenviado: !!(meta.forwarded || meta.frequentlyForwarded),
    recibido: msg.sentAt || null,
    texto: msg.text ?? null,
  };
}

/**
 * La llama zernio-webhook DESPUÉS de guardar el mensaje. Devuelve true si la
 * pulsación es de un botón de Luna (aunque se rechace): el agente NO la contesta.
 * Ante cualquier fallo devuelve false (el mensaje sigue su flujo normal) y no
 * otorga nada.
 */
export async function procesarBotonWebhook(rpc, ev, ctx, avisar = () => {}) {
  const datos = datosBotonWebhook(ev, ctx);
  if (!datos || !datos.evento_id) return false;
  try {
    const r = await rpc('luna283b2_boton_webhook', { p: datos });
    if (r?.error) avisar('[boton Luna] ' + r.error);
    return r?.interceptado === true;
  } catch (e) {
    avisar('[boton Luna] ' + (e?.message || e));
    return false;
  }
}

/**
 * Envío real a Zernio (botones o texto). SOLO lo usa la prueba interna (B.3),
 * después de que la base autorizó ESE mensaje. Sin reintentos: un timeout o un
 * 5xx devuelven lo que haya y la base lo clasifica (incierto).
 */
export async function enviarZernio({ fetchImpl = fetch, base = 'https://zernio.com/api/v1', apiKey, conversacion, cuenta, texto, botones, clave, ms = 15000 }) {
  // Sin clave NO se llama a nadie: es un fallo DEFINITIVO (nada salió), no un incierto.
  if (!apiKey) return { status: 400, body: { error: 'sin_clave' }, error: 'sin_clave' };
  const cuerpo = botones?.length ? cuerpoSolicitud({ cuenta, texto, botones }) : { accountId: cuenta, message: texto };
  try {
    const r = await fetchImpl(`${base}/inbox/conversations/${encodeURIComponent(conversacion)}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': clave },
      body: JSON.stringify(cuerpo),
      signal: AbortSignal.timeout(ms),
    });
    const t = await r.text();
    let body; try { body = JSON.parse(t); } catch { body = { raw: t.slice(0, 200) }; }
    return { status: r.status, body };
  } catch (e) {
    return { status: null, timeout: true, error: String(e?.name || e?.message || e).slice(0, 80) };
  }
}
