// ============================================================
// meta-messages-webhook - Recibe DMs de Facebook Messenger e Instagram
// ============================================================
// GET  -> handshake de Meta.
// POST -> guarda SIEMPRE el evento crudo en meta_webhook_events y,
//         cuando encuentra la cuenta conectada, crea conversacion/mensaje
//         en Sales Hub.
// ============================================================

// @ts-nocheck
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.3';

const GENERIC_REPLY = 'Gracias por escribirnos. Un vendedor verificara disponibilidad, precio y compatibilidad y te respondera en breve.';

Deno.serve(async (req: Request) => {
  const url = new URL(req.url);

  if (req.method === 'GET') {
    const mode = url.searchParams.get('hub.mode');
    const token = url.searchParams.get('hub.verify_token');
    const challenge = url.searchParams.get('hub.challenge');
    const expected = Deno.env.get('META_VERIFY_TOKEN') || Deno.env.get('SALES_HUB_VERIFY_TOKEN') || '';

    if (mode === 'subscribe' && token && token === expected) {
      console.log('[meta-webhook] handshake OK');
      return new Response(challenge || '', { status: 200 });
    }

    console.warn('[meta-webhook] handshake rechazado');
    return new Response('forbidden', { status: 403 });
  }

  if (req.method !== 'POST') return new Response('method', { status: 405 });

  let body: any = {};
  try {
    body = await req.json();
  } catch (error) {
    console.warn('[meta-webhook] JSON invalido', error?.message || error);
    return new Response('OK', { status: 200 });
  }

  try {
    await handleWebhook(body);
  } catch (error) {
    console.error('[meta-webhook] error general', error?.message || error);
  }

  // Meta debe recibir 200 rapido para no reintentar.
  return new Response('OK', { status: 200 });
});

async function handleWebhook(body: any) {
  const supabase = serviceClient();
  const objectType = String(body?.object || '').toLowerCase();
  const entries = Array.isArray(body?.entry) ? body.entry : [];

  console.log('[meta-webhook] POST', JSON.stringify({
    object: objectType,
    entries: entries.map((entry: any) => entry?.id),
    count: entries.length,
  }));

  if (!entries.length) {
    await logEvent(supabase, {
      object_type: objectType || null,
      platform: platformFromObject(objectType),
      event_type: 'empty_payload',
      status: 'ignored',
      payload: body,
    });
    return;
  }

  for (const entry of entries) {
    const entryId = String(entry?.id || '');
    const platform = platformFromObject(objectType);
    const events = [
      ...(Array.isArray(entry?.messaging) ? entry.messaging : []),
      ...(Array.isArray(entry?.standby) ? entry.standby : []),
    ];

    // COMENTARIOS. Llegaban desde siempre y se tiraban como
    // "entry_without_messaging": en la tabla quedaron guardados "Que precio
    // tiene ?" y "Tienen plástico del Frente lonci zxpro 150" — clientes
    // preguntando en público que nadie vio.
    //
    // Meta no los manda en entry.messaging sino en entry.changes, que es otra
    // forma con otro contenido. Por eso el bucle de mensajes no los tocaba.
    //
    // (30/09/2026) Facebook los manda distinto: field 'feed', y dentro
    // item='comment' con comment_id/message/post_id. Se traducen a la forma
    // de Instagram para que ambos sigan el mismo camino. Del feed solo
    // interesan los comentarios nuevos: reacciones, ediciones y publicaciones
    // propias también llegan por ahí y no son de nadie que esté preguntando.
    const comentarios = (Array.isArray(entry?.changes) ? entry.changes : [])
      .map((c: any) => {
        if (c?.field === 'comments' && c?.value) return c.value;
        const v = c?.value;
        if (c?.field === 'feed' && v?.item === 'comment' && v?.verb === 'add') {
          return { id: v.comment_id, from: v.from, text: v.message, media: { id: v.post_id }, parent_id: v.parent_id, feed: v };
        }
        return null;
      })
      .filter(Boolean);

    for (const valor of comentarios) {
      await handleCommentEvent(supabase, objectType, platform, entryId, valor);
    }

    if (!events.length && !comentarios.length) {
      await logEvent(supabase, {
        object_type: objectType,
        platform,
        entry_id: entryId,
        event_type: 'entry_without_messaging',
        status: 'ignored',
        payload: entry,
      });
      continue;
    }

    for (const event of events) {
      await handleMessagingEvent(supabase, objectType, platform, entryId, event);
    }
  }
}

// Un comentario público entra a la MISMA conversación que sus mensajes
// privados. Deliberado: es la misma persona, y quien atienda tiene que ver de
// una vez que comentó en el reel y después escribió por interno, no dos hilos
// sueltos que nadie relaciona.
//
// NO responde nada. Ni pública ni privadamente. Esta fase es solo para verlos
// llegar; contestar necesita el permiso instagram_manage_comments, que el
// token todavía no tiene.
async function handleCommentEvent(supabase: any, objectType: string, platform: 'instagram' | 'facebook', entryId: string, value: any) {
  const commentId = String(value?.id || '');
  const fromId    = String(value?.from?.id || '');
  const fromName  = String(value?.from?.username || value?.from?.name || '').trim();
  const texto     = String(value?.text || '').trim();

  const logId = await logEvent(supabase, {
    object_type: objectType,
    platform,
    entry_id: entryId,
    event_type: 'comment',
    sender_id: fromId || null,
    recipient_id: entryId || null,
    message_id: commentId || null,
    status: 'received',
    payload: value,
  });

  // Nuestros propios comentarios vuelven por el webhook. Sin esto, la tienda
  // se abriría una conversación consigo misma cada vez que contesta —
  // ya hay uno guardado de "repuestosmorla" respondiendo su propio reel.
  if (!fromId || fromId === entryId) {
    await markEvent(supabase, logId, { status: 'ignored', error_message: 'comentario_propio' });
    return;
  }
  if (!texto) {
    await markEvent(supabase, logId, { status: 'ignored', error_message: 'comentario_vacio' });
    return;
  }

  const account = await resolveAccount(supabase, platform, [entryId]);
  if (!account?.tenant_id) {
    await markEvent(supabase, logId, {
      status: 'unmatched_account',
      error_message: `No existe cuenta para ${platform} entry=${entryId}`,
    });
    return;
  }

  await markEvent(supabase, logId, {
    tenant_id: account.tenant_id,
    channel_id: account.channel_id || null,
    social_account_id: account.social_account_id || null,
  });

  const accountExternalId = account.external_account_id || entryId;
  // Misma fórmula que los mensajes: así el comentario cae en la conversación
  // que esa persona ya tenga abierta, en vez de crear una paralela.
  const externalConversationId = `${platform}:${accountExternalId}:${fromId}`;
  const intent = detectBasicIntent(texto);

  const { data: conversation, error: convError } = await supabase
    .from('sales_conversations')
    .upsert({
      tenant_id: account.tenant_id,
      channel_id: account.channel_id || null,
      platform,
      external_conversation_id: externalConversationId,
      customer_name: fromName || fromId,
      customer_external_id: fromId,
      status: 'nuevo',
      intent,
      bot_enabled: false,
      last_message_preview: `💬 ${texto}`.slice(0, 180),
      metadata: { source: 'meta_comments_webhook', entry_id: entryId },
    }, { onConflict: 'tenant_id,platform,external_conversation_id' })
    .select('id')
    .single();

  if (convError) {
    await markEvent(supabase, logId, { status: 'error', error_message: convError.message });
    return;
  }

  // El id del comentario es la clave de idempotencia: Meta reenvía el mismo
  // evento si no recibe 200 a tiempo, y sin esto el comentario aparecería
  // duplicado en la bandeja.
  const { data: nuevos, error: msgError } = await supabase
    .from('sales_messages')
    .upsert({
      tenant_id: account.tenant_id,
      conversation_id: conversation.id,
      platform,
      sender_type: 'user',
      message_type: 'comment',
      message_text: texto,
      external_message_id: commentId || `${externalConversationId}:${Date.now()}`,
      status: 'received',
      // Se guarda entero: de aquí salen el id de la publicación y el del
      // comentario, que son lo que hará falta para responder cuando llegue
      // el permiso. Sin ellos habría que volver a pedírselo a Meta.
      raw_data: value,
      // (16/12/2026) Un reenvío de Meta no trae fila: así el agente no lo atiende dos veces.
    }, { onConflict: 'tenant_id,platform,external_message_id', ignoreDuplicates: true }).select('id');

  if (msgError) {
    await markEvent(supabase, logId, { status: 'error', error_message: msgError.message });
    return;
  }

  await markEvent(supabase, logId, { status: 'processed' });
  // (16/12/2026) El agente del CRM también atiende comentarios (contesta por
  // privado). Los frenos (canal, modo, persona atendiendo, topes) los decide
  // crm_agente_puede; aquí solo se le avisa del comentario NUEVO.
  if (nuevos?.length) await despertarAgente(supabase, account.tenant_id, conversation.id, nuevos[0].id);
}

async function despertarAgente(supabase: any, tenantId: string, conversacionId: string, messageId: string) {
  try {
    const { data: cfg, error } = await supabase.from('config_empresa').select('crm_agente_modo, crm_agente_comentarios').eq('tenant_id', tenantId).maybeSingle();
    if (error) throw new Error(error.message);
    if (!['auto_limitado', 'auto'].includes(cfg?.crm_agente_modo)) return;
    // (16/12/2026) Apagado hasta quitar la respuesta automática de Business Suite (sql/crm_agente_comentarios_interruptor.sql).
    if (cfg?.crm_agente_comentarios !== true) return;
    const llave = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const r = await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/crm-agente`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${llave}`, apikey: llave },
      body: JSON.stringify({ conversation_id: conversacionId, message_id: messageId }),
    });
    if (!r.ok) console.warn('[meta-webhook] crm-agente', r.status);
  } catch (e) {
    // El comentario ya quedó guardado: un fallo del agente no lo pierde.
    console.warn('[meta-webhook] crm-agente', e?.message || e);
  }
}

async function handleMessagingEvent(supabase: any, objectType: string, platform: 'instagram' | 'facebook', entryId: string, event: any) {
  const senderId = String(event?.sender?.id || event?.from?.id || event?.sender_id || '');
  const recipientId = String(event?.recipient?.id || event?.to?.id || entryId || '');
  const message = event?.message || event?.postback || event;
  const messageId = String(message?.mid || message?.id || event?.message_id || '');
  const eventType = detectEventType(event);

  const logId = await logEvent(supabase, {
    object_type: objectType,
    platform,
    entry_id: entryId,
    event_type: eventType,
    sender_id: senderId || null,
    recipient_id: recipientId || null,
    message_id: messageId || null,
    status: eventType === 'message' || eventType === 'postback' ? 'received' : 'ignored',
    payload: event,
  });

  if (event?.read || event?.delivery) return;
  if (!senderId || senderId === entryId || senderId === recipientId) {
    await markEvent(supabase, logId, { status: 'ignored', error_message: 'echo_or_missing_sender' });
    return;
  }

  const text = extractText(message);
  const media = extractMedia(message);
  if (!text && !media.url && !media.label) {
    await markEvent(supabase, logId, { status: 'ignored', error_message: 'empty_message' });
    return;
  }

  const account = await resolveAccount(supabase, platform, [entryId, recipientId]);
  if (!account?.tenant_id) {
    await markEvent(supabase, logId, {
      status: 'unmatched_account',
      error_message: `No existe cuenta para ${platform} entry=${entryId} recipient=${recipientId}`,
    });
    console.warn('[meta-webhook] cuenta no configurada', { platform, entryId, recipientId, senderId });
    return;
  }

  await markEvent(supabase, logId, {
    tenant_id: account.tenant_id,
    channel_id: account.channel_id || null,
    social_account_id: account.social_account_id || null,
  });

  const accountExternalId = account.external_account_id || entryId || recipientId;
  const externalConversationId = `${platform}:${accountExternalId}:${senderId}`;
  const intent = detectBasicIntent(text);

  // (30/09/2026) El mensaje privado no trae el nombre, y aqui se escribia el
  // id numerico encima del que ya habia puesto el comentario ("Sander Arias"
  // pasaba a "28748689988102825"). Un nombre de verdad no se pisa; si no hay,
  // se le pide a Meta el del perfil, y el numero queda solo de ultimo recurso.
  const customerName = await nombreDelCliente(supabase, account, platform, externalConversationId, senderId);

  const { data: conversation, error: convError } = await supabase
    .from('sales_conversations')
    .upsert({
      tenant_id: account.tenant_id,
      channel_id: account.channel_id || null,
      platform,
      external_conversation_id: externalConversationId,
      customer_name: customerName,
      customer_external_id: senderId,
      status: 'nuevo',
      intent,
      bot_enabled: false,
      last_message_preview: (text || media.label || '').slice(0, 180),
      metadata: { source: 'meta_messages_webhook', entry_id: entryId, recipient_id: recipientId },
    }, { onConflict: 'tenant_id,platform,external_conversation_id' })
    .select('id, assigned_to')
    .single();

  if (convError) {
    await markEvent(supabase, logId, { status: 'error', error_message: convError.message });
    return;
  }

  const externalMessageId = messageId || `${platform}:${accountExternalId}:${senderId}:${event?.timestamp || Date.now()}`;

  // La copia propia del adjunto. La URL de Meta viene firmada y caduca; el
  // evento crudo la conserva en raw_data por si hiciera falta rastrearla.
  const urlPropia = media.url
    ? await guardarAdjunto(supabase, account.tenant_id, platform,
                           media.type || 'file', media.url, externalMessageId)
    : null;

  const { data: savedMessage, error: msgError } = await supabase
    .from('sales_messages')
    .upsert({
      tenant_id: account.tenant_id,
      conversation_id: conversation.id,
      platform,
      sender_type: 'user',
      message_type: media.type || 'text',
      message_text: text || media.label || '',
      media_url: urlPropia || media.url,
      external_message_id: externalMessageId,
      status: 'received',
      raw_data: event,
    }, { onConflict: 'tenant_id,platform,external_message_id' })
    .select('id')
    .single();

  if (msgError) {
    await markEvent(supabase, logId, { status: 'error', error_message: msgError.message });
    return;
  }

  const priority = ['precio_cotizacion', 'disponibilidad', 'compatibilidad'].includes(intent) ? 'alta' : 'media';
  const { data: lead } = await supabase
    .from('sales_leads')
    .insert({
      tenant_id: account.tenant_id,
      conversation_id: conversation.id,
      cliente_nombre: senderId,
      cliente_contacto: senderId,
      canal: platform,
      estado: 'nuevo',
      prioridad: priority,
      score: priority === 'alta' ? 70 : 30,
      resumen: (text || media.label || 'Mensaje recibido').slice(0, 240),
      metadata: { external_message_id: externalMessageId },
    })
    .select('id')
    .single();

  await supabase.from('sales_notifications').insert({
    tenant_id: account.tenant_id,
    conversation_id: conversation.id,
    lead_id: lead?.id || null,
    type: 'new_message',
    title: `Nuevo mensaje en ${platform === 'instagram' ? 'Instagram' : 'Facebook'}`,
    message: (text || media.label || 'Mensaje recibido').slice(0, 180),
    assigned_to: conversation.assigned_to,
  });

  await supabase.from('sales_ai_training_logs').insert({
    tenant_id: account.tenant_id,
    conversation_id: conversation.id,
    message_id: savedMessage?.id || null,
    platform,
    detected_intent: intent,
    customer_message: text || media.label || '',
    metadata: { source: 'meta_messages_webhook', beta_mode: true },
  });

  await markEvent(supabase, logId, { status: 'processed' });

  // El saludo automatico esta APAGADO salvo que se pida a proposito
  // (sales_channels.metadata.auto_reply = true). Antes bastaba con no decir
  // nada para que el bot contestara, asi que un canal nuevo nacia hablando.
  //
  // Se apago por decision, no por el permiso de Instagram: mientras Hermes
  // aprende, al cliente le contesta una persona. Un "Gracias por escribirnos"
  // delante de cada conversacion ensucia justo los pares pregunta→respuesta
  // que se estan recogiendo para entrenarlo, y de paso le avisa al cliente
  // que no hay nadie del otro lado.
  if (account.auto_reply !== true || !account.access_token) return;
  const reply = buildBetaReply(text, account.generic_reply || GENERIC_REPLY);
  if (!reply) return;

  // SOLO AL PRIMER MENSAJE. Antes se contestaba a CADA mensaje entrante: un
  // cliente que escribe "hola", "tienen el filtro", "de la AX100" recibia el
  // mismo "Gracias por escribirnos" tres veces seguidas. Parece un robot roto
  // y espanta justo a quien venia a comprar. Se responde una vez y, si el
  // cliente vuelve despues de 12 h de silencio, se le saluda de nuevo.
  const { data: saludoPrevio } = await supabase
    .from('sales_messages')
    .select('id, created_at')
    .eq('conversation_id', conversation.id)
    .eq('sender_type', 'assistant')
    .gte('created_at', new Date(Date.now() - 12 * 3600 * 1000).toISOString())
    .limit(1);

  if (saludoPrevio?.length) {
    console.log('[meta-webhook] ya se saludo en las ultimas 12h, no se repite');
    return;
  }

  // Instagram se responde por el id de la PAGINA, no por el de la cuenta de
  // Instagram: contra /{ig-id}/messages Meta contesta "(#3) Application does
  // not have the capability to make this API call". Si no hay pagina ligada
  // se intenta igual con el id de IG, que es mejor que no intentar.
  const sendId = (platform === 'instagram'
    ? await resolvePageId(supabase, account.tenant_id)
    : null) || accountExternalId;

  const sent = await sendMetaText(platform, sendId, senderId, reply, account.access_token);
  await supabase.from('sales_messages').insert({
    tenant_id: account.tenant_id,
    conversation_id: conversation.id,
    platform,
    sender_type: 'assistant',
    message_type: 'text',
    message_text: reply,
    external_message_id: sent.data?.message_id || sent.data?.recipient_id || null,
    status: sent.ok ? 'sent' : 'failed',
    // El motivo del fallo SE GUARDA. Antes aqui iba `provider_response: null`
    // y el error de Meta solo quedaba en un console.warn: la pantalla decia
    // "failed" sin decir por que, y habia que salir a preguntarselo a la API.
    raw_data: {
      provider_response: sent.data,
      error: sent.ok ? null : (sent.data?.error?.message || `HTTP ${sent.status}`),
      endpoint: sendId,
      beta_mode: true,
    },
  });

  if (!sent.ok) {
    await supabase.from('meta_webhook_events').update({
      error_message: `respuesta no enviada: ${sent.data?.error?.message || sent.status}`,
    }).eq('id', logId);
  }
}

// Id de la pagina de Facebook del mismo tenant (la que manda los DM de IG).
async function resolvePageId(supabase: any, tenantId: string) {
  const { data } = await supabase
    .from('sales_channels')
    .select('external_account_id')
    .eq('tenant_id', tenantId)
    .eq('platform', 'facebook')
    .eq('status', 'active')
    .maybeSingle();
  if (data?.external_account_id) return data.external_account_id;

  const { data: social } = await supabase
    .from('social_accounts')
    .select('external_account_id')
    .eq('tenant_id', tenantId)
    .eq('platform', 'facebook')
    .maybeSingle();
  return social?.external_account_id || null;
}

async function resolveAccount(supabase: any, platform: string, ids: string[]) {
  const candidates = [...new Set(ids.filter(Boolean))];

  for (const externalId of candidates) {
    const { data: channel } = await supabase
      .from('sales_channels')
      .select('id, tenant_id, account_name, external_account_id, access_token, metadata')
      .eq('platform', platform)
      .eq('external_account_id', externalId)
      .eq('status', 'active')
      .maybeSingle();

    if (channel?.tenant_id) {
      return {
        tenant_id: channel.tenant_id,
        channel_id: channel.id,
        external_account_id: channel.external_account_id,
        access_token: channel.access_token,
        auto_reply: channel.metadata?.auto_reply,
        generic_reply: channel.metadata?.generic_reply,
      };
    }
  }

  for (const externalId of candidates) {
    const { data: social } = await supabase
      .from('social_accounts')
      .select('id, tenant_id, account_name, external_account_id')
      .eq('platform', platform)
      .eq('external_account_id', externalId)
      .maybeSingle();

    if (!social?.tenant_id) continue;

    const { data: secret } = await supabase
      .from('social_account_secrets')
      .select('access_token')
      .eq('account_id', social.id)
      .maybeSingle();

    const { data: channel } = await supabase
      .from('sales_channels')
      .upsert({
        tenant_id: social.tenant_id,
        platform,
        account_name: social.account_name,
        external_account_id: social.external_account_id,
        access_token: secret?.access_token || null,
        status: 'active',
        // auto_reply en false: un canal que se arma solo NO debe nacer
        // hablandole a los clientes. Se enciende a proposito o no se enciende.
        metadata: { source: 'social_accounts', auto_reply: false },
      }, { onConflict: 'tenant_id,platform,external_account_id' })
      .select('id')
      .single();

    return {
      tenant_id: social.tenant_id,
      channel_id: channel?.id || null,
      social_account_id: social.id,
      external_account_id: social.external_account_id,
      access_token: secret?.access_token || null,
      auto_reply: false,
    };
  }

  return null;
}

async function logEvent(supabase: any, event: Record<string, unknown>) {
  try {
    const { data } = await supabase
      .from('meta_webhook_events')
      .insert(event)
      .select('id')
      .single();
    return data?.id || null;
  } catch (error) {
    console.warn('[meta-webhook] no se pudo guardar log', error?.message || error);
    return null;
  }
}

async function markEvent(supabase: any, id: string | null, patch: Record<string, unknown>) {
  if (!id) return;
  try {
    await supabase.from('meta_webhook_events').update(patch).eq('id', id);
  } catch (error) {
    console.warn('[meta-webhook] no se pudo actualizar log', error?.message || error);
  }
}

async function nombreDelCliente(supabase: any, account: any, platform: string, externalConversationId: string, senderId: string) {
  const { data: previa } = await supabase.from('sales_conversations')
    .select('customer_name')
    .eq('tenant_id', account.tenant_id).eq('platform', platform)
    .eq('external_conversation_id', externalConversationId)
    .maybeSingle();
  const actual = String(previa?.customer_name || '').trim();
  if (actual && actual !== senderId && !/^\d{6,}$/.test(actual)) return actual;

  if (account?.access_token) {
    try {
      const campos = platform === 'instagram' ? 'username,name' : 'name';
      const r = await fetch(`https://graph.facebook.com/v22.0/${encodeURIComponent(senderId)}?fields=${campos}`,
        { headers: { Authorization: `Bearer ${account.access_token}` } });
      const p = await r.json().catch(() => null);
      const nombre = String(p?.name || p?.username || '').trim();
      if (nombre) return nombre;
    } catch { /* sin nombre: el numero sirve igual para contestar */ }
  }
  return actual || senderId;
}

function platformFromObject(objectType: string): 'instagram' | 'facebook' {
  return String(objectType || '').includes('instagram') ? 'instagram' : 'facebook';
}

// ── QUE EL ADJUNTO NO SE EVAPORE ────────────────────────────
// (2026-08-29) La nota de voz de un cliente de Instagram se guardaba como la
// URL que manda Meta: lookaside.fbsbx.com/ig_messaging_cdn/?asset_id=…&
// signature=…  Esa direccion viene FIRMADA y es temporal. Mientras dura, el
// audio se oye; el dia que caduca, en la bandeja queda una linea que dice
// "[Audio]" y ya no hay archivo detras. Nadie se entera hasta que alguien va
// a buscar lo que dijo el cliente y no esta.
//
// El webhook de WhatsApp de mayo ya hacia esto bien (downloadWhatsAppMedia):
// se baja el archivo y se guarda en el bucket propio. Aqui faltaba.
//
// Si la copia falla se guarda la URL de Meta igual: un audio que se oye hoy
// y a lo mejor no en un mes es mucho mejor que ningun audio.
const BUCKET_MEDIOS = 'whatsapp-media';

function extensionDeMime(mime: string, tipo: string) {
  if (mime.includes('ogg')) return 'ogg';
  if (mime.includes('mpeg')) return 'mp3';
  if (mime.includes('webm')) return 'webm';
  if (mime.includes('mp4')) return tipo === 'audio' ? 'm4a' : 'mp4';
  if (mime.includes('jpeg')) return 'jpg';
  if (mime.includes('png')) return 'png';
  if (mime.includes('webp')) return 'webp';
  if (mime.includes('pdf')) return 'pdf';
  return tipo === 'audio' ? 'm4a' : 'bin';
}

async function guardarAdjunto(
  supabase: any, tenantId: string, plataforma: string,
  tipo: string, urlMeta: string, idMensaje: string,
): Promise<string | null> {
  try {
    const r = await fetch(urlMeta);
    if (!r.ok) return null;

    const mime = r.headers.get('content-type') || 'application/octet-stream';
    const bytes = new Uint8Array(await r.arrayBuffer());
    // Un adjunto vacio no es un adjunto, y uno enorme no cabe en una bandeja.
    if (!bytes.length || bytes.length > 25 * 1024 * 1024) return null;

    // Llave determinista: el webhook puede reintentar el mismo evento y no
    // tiene por que dejar dos copias del mismo audio.
    const llave = String(idMensaje || Date.now()).replace(/[^A-Za-z0-9._-]+/g, '_').slice(-100);
    const ruta = `${tenantId}/${plataforma}/${llave}.${extensionDeMime(mime, tipo)}`;

    const { error } = await supabase.storage
      .from(BUCKET_MEDIOS)
      .upload(ruta, bytes, { contentType: mime, upsert: true });
    if (error) return null;

    const { data } = supabase.storage.from(BUCKET_MEDIOS).getPublicUrl(ruta);
    return data?.publicUrl || null;
  } catch {
    // Copiar el adjunto NUNCA puede tumbar la entrada del mensaje: sin esto,
    // un fallo de red de Meta haria perder la conversacion entera.
    return null;
  }
}

function detectEventType(event: any) {
  if (event?.message) return 'message';
  if (event?.postback) return 'postback';
  if (event?.read) return 'read';
  if (event?.delivery) return 'delivery';
  return 'unknown';
}

function extractText(message: any) {
  return String(message?.text || message?.title || message?.message?.text || '').trim();
}

function extractMedia(message: any) {
  const attachment = Array.isArray(message?.attachments) ? message.attachments[0] : null;
  if (!attachment) return { type: null, url: null, label: null };
  const rawType = String(attachment.type || 'unknown');
  const labels: Record<string, string> = {
    image: '[Imagen]',
    audio: '[Audio]',
    video: '[Video]',
    file: '[Archivo]',
    sticker: '[Sticker]',
    share: '[Publicación compartida]',
    ig_reel: '[Reel compartido]',
    reel: '[Reel compartido]',
    story_mention: '[Te mencionó en su historia]',
    template: '[Mensaje con botones]',
  };
  // (30/09/2026) Un adjunto de tipo que el CHECK de sales_messages no conoce
  // (template, share, ig_reel…) hacía fallar el guardado y el mensaje se
  // perdía entero. Lo que no está en la lista entra como 'unknown' con su
  // etiqueta: mejor un mensaje raro en la bandeja que uno que no llega.
  const conocidos = ['image', 'audio', 'video', 'document', 'sticker'];
  const tipo = rawType === 'file' ? 'document' : rawType;
  // Las plantillas (bots tipo ManyChat) traen el texto en el título.
  const titulo = attachment?.payload?.generic?.elements?.[0]?.title;
  return {
    type: conocidos.includes(tipo) ? tipo : 'unknown',
    url: conocidos.includes(tipo) ? (attachment?.payload?.url || null) : null,
    // Del reel o la publicación compartida se guarda el enlace en el texto,
    // no se descarga: es lo que el vendedor necesita para ver qué le mandaron.
    label: [labels[rawType] || '[Adjunto]', titulo,
            conocidos.includes(tipo) ? null : attachment?.payload?.url].filter(Boolean).join(' '),
  };
}

function detectBasicIntent(text: string) {
  const t = String(text || '').toLowerCase();
  if (/precio|cu[a\u00e1]nto|cotiza|cotizaci[o\u00f3]n/.test(t)) return 'precio_cotizacion';
  if (/disponible|tiene|tienes|hay|existencia|stock/.test(t)) return 'disponibilidad';
  if (/compatible|le cae|sirve|modelo|a[n\u00f1]o/.test(t)) return 'compatibilidad';
  if (/env[i\u00ed]o|delivery|mandar|ubicaci[o\u00f3]n|direcci[o\u00f3]n/.test(t)) return 'envio_ubicacion';
  if (/garant[i\u00ed]a|cambio|devoluci[o\u00f3]n/.test(t)) return 'garantia';
  return 'general';
}

function buildBetaReply(text: string, configuredReply: string) {
  const value = String(text || '').trim();
  if (!value) return null;
  return String(configuredReply || GENERIC_REPLY).slice(0, 1000);
}

// Devuelve SIEMPRE {ok, status, data} para que quien llama pueda guardar el
// motivo del fallo. Antes devolvia null y el error de Meta se perdia.
async function sendMetaText(platform: string, accountId: string, recipientId: string, text: string, token: string) {
  const response = await fetch(`https://graph.facebook.com/v21.0/${accountId}/messages?access_token=${encodeURIComponent(token)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_type: 'RESPONSE',
      recipient: { id: recipientId },
      message: { text },
    }),
  });

  const data = await response.json().catch(() => null);
  if (!response.ok) {
    console.warn(`[meta-webhook] respuesta ${platform} fallo`, response.status, JSON.stringify(data));
  }
  return { ok: response.ok, status: response.status, data };
}

function serviceClient() {
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) throw new Error('Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY');
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}
