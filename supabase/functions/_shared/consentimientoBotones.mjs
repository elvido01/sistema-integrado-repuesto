// Luna 2.8.3-B.1 — Adaptador de respuestas INTERACTIVAS de WhatsApp (Zernio).
//
// NO está conectado a ningún webhook de producción: la captura real está
// desactivada (luna_privada.consentimiento_b1.captura_real = false, con CHECK).
// Lo usan las pruebas aisladas y, cuando el propietario lo autorice (2.8.3-C),
// lo llamará zernio-webhook ANTES de despertar al agente.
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
// PENDIENTE para la 2.8.3-C (no se usa en producción hasta entonces):
//   · `zernio_conversacion` es el id de Zernio; el motor compara con el id de
//     sales_conversations: el webhook debe resolverlo (metadata.zernio_conversation_id)
//     y pasarlo como `chat` antes de llamar a b1_procesar_evento.
//   · El propio mensaje del botón queda en sales_messages: b1_consumir debe
//     excluirlo de la «respuesta posterior al permiso» (hoy lo contaría).

/** Convierte un `message.received` de Zernio en el evento del motor (luna_privada.b1_procesar_evento). */
export function eventoDesdeZernio(payload, { modo = 'real' } = {}) {
  if (!payload || typeof payload !== 'object') return { ignorar: 'sin_cuerpo' };
  if (payload.test) return { ignorar: 'evento_de_prueba_de_zernio' };
  if (payload.event !== 'message.received') return { ignorar: 'no_es_mensaje_entrante' };
  const msg = payload.message || {};
  const meta = payload.metadata || msg.metadata || {};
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
