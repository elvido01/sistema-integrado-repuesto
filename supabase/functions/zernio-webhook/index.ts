// ============================================================
// zernio-webhook — los mensajes de Zernio entran al CRM
// ============================================================
// (16/10/2026) Zernio avisa cada mensaje de Instagram y Messenger
// (message.received) y cada respuesta que sale desde su panel o desde
// Hermes (message.sent). Aquí se guardan en sales_conversations y
// sales_messages con la MISMA clave que pone meta-messages-webhook
// ("plataforma:cuenta:cliente") y el mismo id de mensaje de la red: si un
// mensaje llega por los dos caminos, queda una sola vez.
//
// Sin JWT (lo llama Zernio): se verifica la firma HMAC-SHA256 del cuerpo con
// ZERNIO_WEBHOOK_SECRET (cabecera X-Zernio-Signature). Lo da de alta
// scripts/zernio-conectar.mjs, que también trae las conversaciones viejas.
// ============================================================
// @ts-nocheck
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.3';
import { procesarBotonWebhook } from '../_shared/consentimientoBotones.mjs';
import { procesarTextoC } from '../_shared/consentimientoReal.mjs';
import { adjuntoPermitido } from '../_shared/luna2925/contexto.mjs';

// (28/11/2026) + WhatsApp: el número de la tienda conectado por Zernio en
// coexistencia (sigue en la app WhatsApp Business). Lo que se manda desde el
// teléfono llega como message.sent y queda como respuesta de una persona: el
// agente no se mete.
// (29/11/2026) + TikTok (DM de una cuenta Business): solo se contesta a quien
// escribe primero, hasta 10 mensajes en 48 h.
const PLATAFORMAS = new Set(['instagram', 'facebook', 'whatsapp', 'tiktok']);
const NOMBRE_RED: Record<string, string> = { instagram: 'Instagram', facebook: 'Messenger', whatsapp: 'WhatsApp', tiktok: 'TikTok' };

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return new Response('method', { status: 405 });
  const crudo = await req.text();

  const secreto = Deno.env.get('ZERNIO_WEBHOOK_SECRET');
  if (!secreto) return new Response('sin secreto', { status: 500 });
  const firma = (req.headers.get('x-zernio-signature') || req.headers.get('x-late-signature') || '').trim();
  if (!(await firmaValida(crudo, firma, secreto))) return new Response('firma', { status: 401 });

  let ev: any;
  try { ev = JSON.parse(crudo); } catch { return new Response('json', { status: 400 }); }
  if (ev?.test) return json({ ok: true, test: true });
  if (!['message.received', 'message.sent'].includes(ev?.event)) return json({ ok: true, ignorado: ev?.event });

  try {
    const r = await guardar(servicio(), ev);
    return json({ ok: true, ...r });
  } catch (e) {
    console.error('[zernio-webhook]', e?.message || e);
    // 500: Zernio reintenta. Un error nuestro no debe perder el mensaje.
    return json({ ok: false, error: e?.message || String(e) }, 500);
  }
});

async function guardar(supabase: any, ev: any) {
  const msg = ev.message || {};
  const conv = ev.conversation || {};
  const acc = ev.account || {};
  const platform = String(msg.platform || acc.platform || '');
  if (!PLATAFORMAS.has(platform)) return { ignorado: `plataforma ${platform}` };

  const zernioAccountId = String(acc.id || acc.accountId || '');
  const { data: cuentas } = await supabase.from('zernio_cuentas')
    .select('tenant_id, platform, external_account_id').eq('zernio_account_id', zernioAccountId).eq('activo', true).limit(1);
  const cuenta = cuentas?.[0];
  if (!cuenta) return { ignorado: `cuenta ${zernioAccountId} sin empresa` };

  const entrante = msg.direction !== 'outgoing';
  // El aviso en vivo trae sender{}/text; la lista de mensajes (historial), senderId/message.
  let participante = String(conv.participantId || (entrante ? (msg.sender?.id || msg.senderId) : '') || '');
  // Una respuesta desde el teléfono (WhatsApp) puede no traer al cliente: se
  // reconoce la conversación por su id de Zernio.
  const zConvId = String(conv.id || msg.conversationId || '');
  if (!participante && zConvId) {
    const { data: porZ } = await supabase.from('sales_conversations').select('customer_external_id')
      .eq('tenant_id', cuenta.tenant_id).eq('platform', platform).eq('metadata->>zernio_conversation_id', zConvId)
      .order('created_at', { ascending: true }).limit(1);
    participante = String(porZ?.[0]?.customer_external_id || '');
  }
  if (!participante) return { ignorado: 'sin participante' };
  const claveConv = `${platform}:${cuenta.external_account_id}:${participante}`;
  const telefono = platform === 'whatsapp'
    // Solo de lo que ENTRA: en un message.sent el remitente es la tienda.
    ? (entrante ? (String(msg.sender?.phoneNumber || (/^\d{8,15}$/.test(participante) ? `+${participante}` : '')).trim() || null) : null)
    : null;

  // (28/11/2026) Chats PRIVADOS (lista 'No copiar': familia, proveedores…):
  // por WhatsApp no entran a MotoFlow, igual que con el espejo.
  // Por teléfono (solo si de verdad es un número) o por el nombre (clave
  // whatsapp:name:… del espejo). Una respuesta desde el teléfono no trae al
  // cliente: se mira la conversación que ya existe con ese id de Zernio.
  if (platform === 'whatsapp') {
    // (01/12/2026) El número de cada conversación de Zernio, para reconocer un chat
    // privado cuando WhatsApp manda solo el id "DO.…" (los privados no se guardan).
    if (zConvId && telefono) {
      await supabase.from('zernio_conversacion_tel').upsert({ zernio_conversation_id: zConvId, tenant_id: cuenta.tenant_id, telefono }, { onConflict: 'tenant_id,zernio_conversation_id' }).select('telefono');
    }
    let telPrivado = telefono || (/^\d{8,15}$/.test(participante) ? participante : null);
    let nombrePrivado = String(conv.participantName || (entrante ? (msg.sender?.name || '') : '') || '').trim() || null;
    // (01/12/2026) WhatsApp a veces no da el número (solo un id "DO.…"): el chat
    // privado se reconoce por la conversación que ya existe.
    if ((!entrante || !telPrivado) && zConvId) {
      const { data: c0 } = await supabase.from('sales_conversations').select('customer_phone, customer_name')
        .eq('tenant_id', cuenta.tenant_id).eq('platform', 'whatsapp').eq('metadata->>zernio_conversation_id', zConvId)
        .order('created_at', { ascending: true }).limit(1);
      telPrivado = telPrivado || c0?.[0]?.customer_phone || null;
      if (!telPrivado) {
        const { data: t0 } = await supabase.from('zernio_conversacion_tel').select('telefono')
          .eq('tenant_id', cuenta.tenant_id).eq('zernio_conversation_id', zConvId).maybeSingle();
        telPrivado = t0?.telefono || null;
      }
      nombrePrivado = nombrePrivado || c0?.[0]?.customer_name || null;
    }
    const { data: esPrivado } = await supabase.rpc('_crm_chat_privado', { p_tenant: cuenta.tenant_id, p_telefono: telPrivado, p_nombre: nombrePrivado });
    if (esPrivado === true) return { ignorado: 'chat privado' };
  }

  const texto = String(msg.text ?? msg.message ?? '').trim();
  const adj = Array.isArray(msg.attachments) ? msg.attachments[0] : null;
  const tipoAdj = adj ? String(adj.type || adj.originalType || 'file').toLowerCase() : null;
  const etiquetaAdj = adj ? ({ image: '📎 Imagen', video: '📎 Video', audio: '📎 Audio', share: '📎 Video compartido' }[tipoAdj] || '📎 Archivo') : '';
  if (!texto && !adj) return { ignorado: 'vacío' };
  // (28/11/2026) El remitente solo cuenta en lo que ENTRA: en un message.sent
  // es la tienda, y renombraba al cliente con el nombre del negocio.
  const nombre = String(conv.participantName || (entrante ? (msg.sender?.name || msg.senderName || msg.sender?.username) : '') || conv.participantUsername || '').trim();

  // La conversación: si ya existe (vino por Meta o por un mensaje anterior)
  // solo se le añade lo de Zernio y el nombre, si el que tenía era un número.
  const { data: porClave, error: errClave } = await supabase.from('sales_conversations')
    .select('id, customer_name, customer_phone, customer_external_id, metadata')
    .eq('tenant_id', cuenta.tenant_id).eq('platform', platform).eq('external_conversation_id', claveConv)
    .maybeSingle();
  // (01/12/2026) El mismo cliente puede llegar primero con un id "DO.…" y luego con
  // su número: es la MISMA conversación de Zernio. Sin esto salía en dos chats (el
  // saludo en uno y la venta en otro).
  // Un fallo al buscar no es "no existe": que Zernio reintente en vez de duplicar.
  if (errClave) throw new Error(`buscar conversación: ${errClave.message}`);
  let previa = porClave;
  if (!previa && zConvId && platform === 'whatsapp') {
    const { data: porZ, error: errZ } = await supabase.from('sales_conversations')
      .select('id, customer_name, customer_phone, customer_external_id, metadata')
      .eq('tenant_id', cuenta.tenant_id).eq('platform', platform)
      .eq('metadata->>zernio_conversation_id', zConvId).eq('metadata->>zernio_account_id', zernioAccountId)
      .order('created_at', { ascending: true }).limit(1);
    if (errZ) throw new Error(`buscar por Zernio: ${errZ.message}`);
    previa = porZ?.[0] || null;
  }
  let conversacionId = previa?.id;
  const metaZernio = { zernio_conversation_id: conv.id || msg.conversationId || null, zernio_account_id: zernioAccountId };
  if (previa) {
    const cambios: any = { metadata: { ...(previa.metadata || {}), ...metaZernio } };
    if (nombre && (!previa.customer_name || /^\d+$|^DO\./.test(previa.customer_name))) cambios.customer_name = nombre;
    if (telefono) cambios.customer_phone = telefono;
    // Ya se sabe el número: el id "DO.…" deja de ser su identidad.
    if (telefono && /^\d{8,15}$/.test(participante) && !/^\d{8,15}$/.test(String(previa.customer_external_id || ''))) cambios.customer_external_id = participante;
    const { data: act, error: errAct } = await supabase.from('sales_conversations').update(cambios).eq('id', previa.id).select('id');
    // Sin los ids de Zernio la respuesta no sabría por dónde salir: que se vea.
    if (errAct || !act?.length) console.error('[zernio-webhook] no se actualizó la conversación', previa.id, errAct?.message);
  } else {
    const { data: canal } = await supabase.from('sales_channels').select('id')
      .eq('tenant_id', cuenta.tenant_id).eq('platform', platform).limit(1);
    const { data: nueva, error } = await supabase.from('sales_conversations').upsert({
      tenant_id: cuenta.tenant_id,
      channel_id: canal?.[0]?.id || null,
      platform,
      external_conversation_id: claveConv,
      customer_name: nombre || participante,
      customer_external_id: participante,
      ...(telefono ? { customer_phone: telefono } : {}),
      status: 'nuevo',
      bot_enabled: false,
      last_message_preview: (texto || etiquetaAdj).slice(0, 180),
      metadata: { source: 'zernio', ...metaZernio },
    }, { onConflict: 'tenant_id,platform,external_conversation_id' }).select('id').single();
    if (error && error.code === '23505' && zConvId) {
      // Dos mensajes a la vez, uno con "DO.…" y otro con el número: ya la creó el otro.
      const { data: otra } = await supabase.from('sales_conversations').select('id')
        .eq('tenant_id', cuenta.tenant_id).eq('platform', platform).eq('metadata->>zernio_conversation_id', zConvId)
        .order('created_at', { ascending: true }).limit(1);
      if (!otra?.[0]) throw new Error(`conversación: ${error.message}`);
      conversacionId = otra[0].id;
    } else {
      if (error) throw new Error(`conversación: ${error.message}`);
      conversacionId = nueva.id;
    }
  }

  // El mensaje, con el id de la red (el mismo que pone el webhook de Meta).
  const idMensaje = String(msg.platformMessageId || msg.id || `${claveConv}:${msg.sentAt || Date.now()}`);
  // Una respuesta que salió desde el CRM (meta-send-queued por Zernio) ya está
  // guardada con el id que devolvió Zernio al enviar, que puede ser el suyo y
  // no el de la red: se busca por los dos para no ponerla dos veces.
  if (!entrante) {
    const ids = [msg.id, msg.platformMessageId].filter(Boolean).map(String);
    const { data: ya } = await supabase.from('sales_messages').select('id')
      .eq('conversation_id', conversacionId).in('external_message_id', ids).limit(1); // revisado: existencia, cualquier fila sirve
    if (ya?.length) return { conversacion: conversacionId, entrante, ya_estaba: true };
    // (28/11/2026) El eco puede llegar ANTES de que meta-send-queued cambie el id
    // provisional (p. ej. "agente:<id>"): mismo texto, en esta conversación, en
    // los últimos 5 min, ya en cola o enviado → es el mismo mensaje. Sin esto el
    // eco entraba como respuesta de una PERSONA y frenaba al agente 6 h.
    if (texto) {
      const { data: igual } = await supabase.from('sales_messages').select('id')
        .eq('conversation_id', conversacionId).eq('sender_type', 'agent').eq('message_text', texto)
        .in('status', ['queued', 'sent']).gte('created_at', new Date(Date.now() - 5 * 60_000).toISOString())
        .order('created_at', { ascending: false }).limit(1);
      if (igual?.length) return { conversacion: conversacionId, entrante, ya_estaba: true, por: 'texto' };
    }
  }
  const { data: guardados, error: errMsg } = await supabase.from('sales_messages').upsert({
    tenant_id: cuenta.tenant_id,
    conversation_id: conversacionId,
    platform,
    sender_type: entrante ? 'user' : 'agent',
    // Los tipos que acepta sales_messages (CHECK): un reel compartido o una
    // mención en historia entran como 'unknown' con su etiqueta.
    // (01/12/2026) Una foto CON texto es foto: como 'text' el agente no la veía.
    message_type: adj && texto && tipoAdj === 'image' ? 'image' : adj && !texto ? ({ image: 'image', video: 'video', audio: 'audio', file: 'document', document: 'document', sticker: 'sticker' }[tipoAdj] || 'unknown') : 'text',
    message_text: texto || etiquetaAdj,
    media_url: adj?.url || null,
    external_message_id: idMensaje,
    status: entrante ? 'received' : 'sent',
    raw_data: { source: 'zernio', event: ev.event, event_id: ev.id, zernio_message_id: msg.id, sent_via: msg.sentVia || null },
    created_at: msg.sentAt || undefined,
  }, { onConflict: 'tenant_id,platform,external_message_id', ignoreDuplicates: true }).select('id');
  if (errMsg) throw new Error(`mensaje: ${errMsg.message}`);

  // (28/11/2026) El agente del CRM: si la empresa lo tiene en automático, se le
  // avisa del mensaje NUEVO (un duplicado no trae fila). La función responde al
  // momento y trabaja por detrás; aquí no se espera a que conteste.
  let nuevoId = guardados?.[0]?.id;
  // Si el webhook de Meta lo guardó primero (mismo id de la red), igual se le
  // avisa al agente con esa fila: el índice único de crm_agente_acciones evita
  // que lo conteste dos veces.
  if (entrante && !nuevoId) {
    const { data: previo } = await supabase.from('sales_messages').select('id')
      .eq('tenant_id', cuenta.tenant_id).eq('platform', platform).eq('external_message_id', idMensaje).maybeSingle();
    nuevoId = previo?.id;
  }
  // (29/11/2026) TikTok/Meta "standby": otra app maneja ese hilo; el agente no se mete.
  const enEspera = msg.metadata?.standby === true;
  // (17/12/2026, Luna 2.8.3-B.2) Pulsación de un BOTÓN de consentimiento de Luna:
  // la procesa la base (reglas fijas, sin IA) y el agente NO la contesta como si
  // fuera una consulta. Cualquier otro mensaje (y cualquier fallo de esto) sigue
  // su flujo normal; un fallo nunca otorga permiso.
  const botonLuna = entrante && platform === 'whatsapp' && nuevoId
    ? await procesarBotonWebhook(async (fn: string, args: any) => {
        const { data, error } = await supabase.rpc(fn, args);
        if (error) throw new Error(error.message);
        return data;
      }, ev, { cuenta: zernioAccountId, zernioConversacion: zConvId, chat: conversacionId, mensajeId: nuevoId },
      (m: string) => console.warn('[zernio-webhook]', m))
    : false;
  // (27/12/2026, Luna 2.8.3-C) Texto libre en una conversación con solicitud de permiso C:
  // se registra ANTES de cualquier envío pendiente (revocación / negativa). Nunca crea permiso
  // y no frena al agente (el mensaje sigue su flujo normal).
  if (entrante && platform === 'whatsapp' && nuevoId && !botonLuna) {
    await procesarTextoC(async (fn: string, args: any) => {
      const { data, error } = await supabase.rpc(fn, args);
      if (error) throw new Error(error.message);
      return data;
    }, ev, { cuenta: zernioAccountId, zernioConversacion: zConvId, chat: conversacionId, mensajeId: nuevoId },
    (m: string) => console.warn('[zernio-webhook]', m));
  }
  if (entrante && nuevoId && !enEspera && !botonLuna) {
    // (28/11/2026) Nota de voz: se transcribe DESPUÉS de contestarle a Zernio y
    // solo entonces se despierta al agente, que ya la lee como texto ("🎤 …").
    // Si la transcripción falla, el agente igual se despierta y la escala.
    if (tipoAdj === 'audio' && !texto && adj?.url) {
      const tarea = transcribirAudio(supabase, cuenta.tenant_id, conversacionId, nuevoId, String(adj.url), etiquetaAdj)
        .catch((e) => console.warn('[zernio-webhook] audio', e?.message || e))
        .then(() => despertarAgente(supabase, cuenta.tenant_id, conversacionId, nuevoId));
      // @ts-ignore EdgeRuntime existe en Supabase
      try { EdgeRuntime.waitUntil(tarea); } catch { await tarea; }
    } else {
      await despertarAgente(supabase, cuenta.tenant_id, conversacionId, nuevoId);
    }
  }
  // (29/11/2026) El audio que manda la TIENDA (el dueño contesta de voz desde el
  // teléfono) también se transcribe: es lo que aprende Hermes. No despierta al agente.
  const salienteId = !entrante ? guardados?.[0]?.id : null;
  if (salienteId && tipoAdj === 'audio' && !texto && adj?.url) {
    const tarea = transcribirAudio(supabase, cuenta.tenant_id, conversacionId, salienteId, String(adj.url), etiquetaAdj, true)
      .catch((e) => console.warn('[zernio-webhook] audio de la tienda', e?.message || e));
    // @ts-ignore EdgeRuntime existe en Supabase
    try { EdgeRuntime.waitUntil(tarea); } catch { await tarea; }
  }

  if (entrante) {
    await supabase.from('sales_notifications').insert({
      tenant_id: cuenta.tenant_id,
      conversation_id: conversacionId,
      type: 'new_message',
      title: `Nuevo mensaje en ${NOMBRE_RED[platform] || platform}${nombre ? ` · ${nombre}` : ''}`,
      message: (texto || etiquetaAdj).slice(0, 180),
    }).then(() => {}, () => {});
  }
  return { conversacion: conversacionId, entrante };
}

// ── Notas de voz → texto ─────────────────────────────────────────────
// WhatsApp por Zernio da el audio en su API (https://zernio.com/api/v1/whatsapp/media/…)
// y hay que pedirlo con la llave de Zernio; Instagram/Messenger dan un enlace
// de Meta que se baja tal cual. El texto queda en el mismo mensaje como
// "🎤 …" (lo ven el Sales Hub, Hermes y el agente). Si algo falla se queda
// como "📎 Audio": nunca se pierde.
const MAX_AUDIO = 20 * 1024 * 1024;
const PISTA_TRANSCRIPCION = 'Cliente de una tienda de repuestos de motocicletas en República Dominicana. '
  + 'Habla de piezas y modelos: CG150, AX100, Boxer, GN125, Suzuki, Honda, Yamaha, TVS, Bajaj, '
  + 'cadena, piñón, cloche, carburador, bandas de freno, gomas, aros, RD$, pesos.';

async function transcribirAudio(supabase: any, tenantId: string, conversacionId: string, messageId: string, url: string, etiqueta: string, deTienda = false) {
  // (23/12/2026) Luna 2.9.2.5: el audio de un contacto protegido (personal, interno, solo atención humana) no sale
  // a ningún servicio externo. La lista privada de siempre también, donde la capa de contexto está encendida.
  // Si no se puede comprobar, tampoco se transcribe (queda como «📎 Audio» para que lo oiga una persona).
  const { data: pre, error: ep } = await supabase.rpc('luna_contexto_previo', { p_conversation_id: conversacionId, p_message_id: null });
  if (ep) { console.warn('[zernio-webhook] audio sin transcribir: no se pudo revisar la privacidad', ep.message); return; }
  // 2.9.2.5-B: además, un audio SIN contexto comercial (conocido con charla personal, sin venta) no sale a OpenAI
  // donde la capa está encendida. Misma regla que crm-agente (contexto.mjs · adjuntoPermitido).
  const ok = adjuntoPermitido({ pre, tipo: 'audio', messageId, deTienda });
  if (!ok.permitido) { console.log('[zernio-webhook] audio sin transcribir:', ok.motivo); return; }
  const clave = Deno.env.get('OPENAI_API_KEY');
  if (!clave) { console.warn('[zernio-webhook] sin OPENAI_API_KEY: audio sin transcribir'); return; }
  let u: URL;
  try { u = new URL(url); } catch { return; }
  if (u.protocol !== 'https:') return;
  const headers: Record<string, string> = {};
  // La llave de Zernio solo va a Zernio, nunca a otro dominio.
  if (u.hostname === 'zernio.com' || u.hostname.endsWith('.zernio.com')) {
    const llave = Deno.env.get('ZERNIO_API_KEY');
    if (!llave) { console.warn('[zernio-webhook] sin ZERNIO_API_KEY: audio sin transcribir'); return; }
    headers.Authorization = `Bearer ${llave}`;
  }
  const archivo = await fetch(u.toString(), { headers });
  if (!archivo.ok) { console.warn('[zernio-webhook] descarga del audio', archivo.status); return; }
  if (Number(archivo.headers.get('content-length') || 0) > MAX_AUDIO) return;
  const bytes = await archivo.arrayBuffer();
  if (!bytes.byteLength || bytes.byteLength > MAX_AUDIO) return;

  const mime = String(archivo.headers.get('content-type') || 'audio/ogg').split(';')[0].trim().toLowerCase();
  // Si devolvió JSON o HTML (un error con 200) no es un audio.
  if (/json|html|^text\//.test(mime)) { console.warn('[zernio-webhook] el audio vino como', mime); return; }
  const ext = mime.includes('mpeg') ? 'mp3' : mime.includes('mp4') || mime.includes('aac') || mime.includes('m4a') ? 'm4a'
    : mime.includes('wav') ? 'wav' : mime.includes('webm') ? 'webm' : mime.includes('amr') ? 'amr' : 'ogg';
  const modelo = Deno.env.get('WHATSAPP_TRANSCRIPCION_MODELO') || Deno.env.get('JARVIS_TRANSCRIPTION_MODEL') || 'gpt-4o-mini-transcribe';
  const form = new FormData();
  form.append('file', new Blob([bytes], { type: mime.startsWith('audio/') ? mime : 'audio/ogg' }), `nota.${ext}`);
  form.append('model', modelo);
  form.append('language', 'es');
  form.append('prompt', PISTA_TRANSCRIPCION);
  const r = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST', headers: { Authorization: `Bearer ${clave}` }, body: form,
  });
  const j = await r.json().catch(() => null);
  const texto = String(j?.text || '').trim();
  if (!r.ok || !texto) { console.warn('[zernio-webhook] transcripción', r.status, j?.error?.message); return; }

  const nuevo = `🎤 ${texto}`.slice(0, 4000);
  const { data: filas, error } = await supabase.from('sales_messages').update({ message_text: nuevo })
    .eq('id', messageId).eq('tenant_id', tenantId).eq('message_type', 'audio').select('id');
  if (error || !filas?.length) { console.warn('[zernio-webhook] no se guardó la transcripción', messageId, error?.message); return; }
  // La vista previa de la lista decía "📎 Audio": si sigue siendo ese, se cambia.
  await supabase.from('sales_conversations').update({ last_message_preview: nuevo.slice(0, 180) })
    .eq('id', conversacionId).eq('last_message_preview', etiqueta.slice(0, 180)).select('id');
}

async function despertarAgente(supabase: any, tenantId: string, conversacionId: string, messageId: string) {
  try {
    const { data: cfg } = await supabase.from('config_empresa').select('crm_agente_modo').eq('tenant_id', tenantId).maybeSingle();
    if (!['auto_limitado', 'auto'].includes(cfg?.crm_agente_modo)) return;
    const llave = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const r = await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/crm-agente`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${llave}`, apikey: llave },
      body: JSON.stringify({ conversation_id: conversacionId, message_id: messageId }),
    });
    if (!r.ok) console.warn('[zernio-webhook] crm-agente', r.status);
  } catch (e) {
    // El mensaje ya quedó guardado: un fallo del agente no lo pierde.
    console.warn('[zernio-webhook] crm-agente', e?.message || e);
  }
}

// HMAC-SHA256 del cuerpo crudo; Zernio la manda en hex (con o sin "sha256=").
async function firmaValida(cuerpo: string, firma: string, secreto: string) {
  if (!firma) return false;
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secreto), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(cuerpo)));
  const hex = Array.from(mac).map((b) => b.toString(16).padStart(2, '0')).join('');
  const b64 = btoa(String.fromCharCode(...mac));
  const f = firma.replace(/^sha256=/i, '');
  return iguales(f.toLowerCase(), hex) || iguales(f, b64);
}
function iguales(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

function servicio() {
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
}
function json(p: unknown, status = 200) {
  return new Response(JSON.stringify(p), { status, headers: { 'Content-Type': 'application/json' } });
}
