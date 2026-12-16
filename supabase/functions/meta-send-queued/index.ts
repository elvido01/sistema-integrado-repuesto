// ============================================================
// meta-send-queued - Despacha respuestas agent/queued a Meta
// ============================================================
// Entrada normal: la UI inserta sales_messages.status='queued' y llama
// esta funcion con { message_id }. La funcion valida el JWT del usuario,
// confirma tenant_id y usa tokens guardados solo del lado backend.
// ============================================================

// @ts-nocheck
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.3';
import { hayZernio, cuentaZernio, conversacionZernio, enviarPorZernio, ventanaCerrada } from '../_shared/zernio.ts';
import { leerClaveConversacion, cuerpoTexto, motivoFalloEnvio } from '../_shared/whatsappCloud.mjs';

const WHATSAPP_GRAPH_VERSION = Deno.env.get('WHATSAPP_GRAPH_VERSION') || 'v23.0';

const META_GRAPH_VERSION = 'v21.0';
const META_PLATFORMS = new Set(['instagram', 'facebook']);
const SUPPORTED_TYPES = new Set(['text', 'comment']);

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== 'POST') return json({ ok: false, error: 'method' }, 405);

  let body: any = {};
  try {
    body = await req.json();
  } catch (_) {
    return json({ ok: false, error: 'json_invalido' }, 400);
  }

  const supabase = serviceClient();
  const auth = await authenticateCaller(supabase, req);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

  const messageId = String(body?.message_id || '').trim();
  if (!messageId) return json({ ok: false, error: 'message_id_requerido' }, 400);

  try {
    const result = await dispatchMessage(supabase, auth.tenant_id, messageId, auth.user_id);
    return json({ ok: result.status === 'sent', message: result });
  } catch (error) {
    console.error('[meta-send-queued] error', error?.message || error);
    return json({ ok: false, error: error?.message || String(error) }, 500);
  }
});

async function authenticateCaller(supabase: any, req: Request) {
  const token = req.headers.get('Authorization')?.replace('Bearer ', '').trim();
  if (!token) return { ok: false, status: 401, error: 'no_auth' };

  const { data: userData, error: userError } = await supabase.auth.getUser(token);
  if (userError || !userData?.user) return { ok: false, status: 401, error: 'invalid_token' };

  const userId = userData.user.id;
  const tenantId = await getTenantId(supabase, userId, token);
  if (!tenantId) return { ok: false, status: 403, error: 'sin_tenant' };

  return { ok: true, user_id: userId, tenant_id: tenantId };
}

// (28/11/2026) La empresa ACTIVA primero (get_user_tenant con la sesión del
// usuario), como el resto del sistema. Antes: profiles.tenant_id, que es NULL
// para el dueño/superadmin, y usuarios_empresas con maybeSingle, que falla si
// tiene varias empresas → 'sin_tenant' al contestar desde el Sales Hub.
async function getTenantId(supabase: any, userId: string, token?: string) {
  if (token) {
    try {
      const comoUsuario = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_ANON_KEY') ?? '', {
        global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false },
      });
      const { data: activa } = await comoUsuario.rpc('get_user_tenant');
      if (activa) return activa;
    } catch (_) { /* sigue con el respaldo de siempre */ }
  }
  const { data: profile } = await supabase
    .from('profiles')
    .select('tenant_id')
    .eq('id', userId)
    .maybeSingle();
  if (profile?.tenant_id) return profile.tenant_id;

  const { data: empresa } = await supabase
    .from('usuarios_empresas')
    .select('tenant_id')
    .eq('user_id', userId)
    .maybeSingle();
  return empresa?.tenant_id || null;
}

async function dispatchMessage(supabase: any, tenantId: string, messageId: string, userId: string) {
  const { data: message, error: messageError } = await supabase
    .from('sales_messages')
    .select('id, tenant_id, conversation_id, platform, sender_type, message_type, message_text, external_message_id, status, raw_data')
    .eq('id', messageId)
    .eq('tenant_id', tenantId)
    .single();

  if (messageError || !message) throw new Error(messageError?.message || 'mensaje_no_encontrado');
  if (message.status !== 'queued') return compactMessage(message);
  if (message.sender_type !== 'agent') return failMessage(supabase, message, 'sender_no_soportado');
  // (19/11/2026) WhatsApp oficial: el número de la empresa conectado en
  // Perfil Empresa → Conexiones (whatsapp_conexiones). El espejo no pasa por aquí.
  // (28/11/2026) Si la conversación entró por ZERNIO (número de la tienda en
  // coexistencia), la respuesta sale por Zernio; si no, por el oficial.
  if (message.platform === 'whatsapp') {
    const porZernio = await dispatchWhatsAppZernio(supabase, tenantId, message, userId);
    if (porZernio) return porZernio;
    return dispatchWhatsAppOficial(supabase, tenantId, message, userId);
  }
  // (29/11/2026) TikTok: solo por Zernio (la conversación tiene que haber entrado
  // por zernio-webhook). Lo que vino por el espejo de la extensión no se puede enviar.
  if (message.platform === 'tiktok') {
    const porZernio = await dispatchWhatsAppZernio(supabase, tenantId, message, userId);
    if (porZernio) return porZernio;
    return failMessage(supabase, message, 'tiktok_sin_zernio');
  }
  if (!META_PLATFORMS.has(message.platform)) return failMessage(supabase, message, 'canal_no_meta');
  if (!SUPPORTED_TYPES.has(message.message_type)) return failMessage(supabase, message, 'tipo_no_soportado');

  const text = String(message.message_text || '').trim();
  if (!text) return failMessage(supabase, message, 'texto_vacio');

  // Un comentario no se contesta por donde se contesta un mensaje: va a
  // /{comentario}/replies, sale publico debajo de la publicacion, y no
  // gasta la ventana de 24h porque no es mensajeria. Ademas es lo unico
  // que hoy se puede responder: el privado a un desconocido sigue
  // esperando el Acceso Avanzado de Meta.
  //
  // (30/09/2026) Salvo que el cliente haya escrito por PRIVADO despues: ahi
  // se le contesta por privado, que es donde esta esperando. La extension
  // vieja marcaba 'comment' igual y la respuesta salia en publico.
  if (message.message_type === 'comment' && !(await escribioPorPrivado(supabase, message.conversation_id))) {
    return await dispatchCommentReply(supabase, tenantId, message, text, userId);
  }

  const { data: conversation, error: conversationError } = await supabase
    .from('sales_conversations')
    .select('id, tenant_id, channel_id, platform, external_conversation_id, customer_external_id, metadata')
    .eq('id', message.conversation_id)
    .eq('tenant_id', tenantId)
    .single();

  if (conversationError || !conversation) {
    return failMessage(supabase, message, conversationError?.message || 'conversacion_no_encontrada');
  }
  if (conversation.platform !== message.platform) {
    return failMessage(supabase, message, 'canal_inconsistente');
  }

  const parsed = parseExternalConversationId(conversation.external_conversation_id);
  const recipientId = conversation.customer_external_id || parsed?.recipient_id;
  const accountId = parsed?.account_id || await accountIdFromChannel(supabase, tenantId, conversation.channel_id);
  if (!recipientId || !accountId) return failMessage(supabase, message, 'identidad_meta_incompleta');

  // (16/10/2026) Primero por ZERNIO, que tiene aprobado el permiso de mensajes
  // que nuestra app propia de Meta sigue esperando (Acceso Avanzado). Si la
  // cuenta no esta en Zernio o Zernio falla, se intenta por Meta como antes.
  let errorZernio = null;
  if (hayZernio()) {
    const zc = await cuentaZernio(supabase, tenantId, message.platform, accountId);
    const zConv = zc ? await conversacionZernio(supabase, conversation, zc.zernio_account_id, recipientId) : null;
    if (zConv) {
      let z = await enviarPorZernio({ conversationId: zConv, accountId: zc.zernio_account_id, texto: text.slice(0, 1000), idMensaje: message.id });
      // (18/10/2026) Pasadas las 24 h del último mensaje del cliente, una
      // respuesta escrita por una persona (todo lo que llega aquí: la manda
      // alguien con "Responder") puede salir hasta 7 días con la etiqueta
      // HUMAN_AGENT. Wil Arroyo Zamora preguntó el 16/10 a las 7:31 pm y la
      // respuesta del 18/10 10:01 am quedó "NO SALIÓ".
      // OJO 18/10: la app de Meta de Zernio NO tiene aprobado Human Agent
      // (403 "must be reviewed and approved by Facebook"): hoy este reintento
      // falla y sigue a Meta como antes. Se deja para el día que lo aprueben.
      let conEtiqueta = false;
      if (!z.ok && ventanaCerrada(z.body)) {
        z = await enviarPorZernio({ conversationId: zConv, accountId: zc.zernio_account_id, texto: text.slice(0, 1000), idMensaje: message.id, humano: true });
        conEtiqueta = true;
      }
      if (z.ok && z.body?.success !== false) {
        const { data: enviado, error: errEnv } = await supabase.from('sales_messages').update({
          status: 'sent',
          external_message_id: z.body?.data?.messageId || null,
          raw_data: { ...(message.raw_data || {}), source: 'meta_send_queued', via: 'zernio', sent_by: userId,
            provider_response: z.body, zernio_conversation_id: zConv, ...(conEtiqueta ? { etiqueta: 'HUMAN_AGENT' } : {}) },
        }).eq('id', message.id).eq('tenant_id', tenantId).select('id, status, external_message_id').single();
        if (errEnv) throw new Error(errEnv.message);
        return enviado;
      }
      errorZernio = { status: z.status, body: z.body };
    } else if (zc) {
      errorZernio = { motivo: 'conversacion_no_hallada_en_zernio' };
    }
  }

  const token = await resolveAccessToken(supabase, tenantId, message.platform, accountId, conversation.channel_id);
  if (!token) return failMessage(supabase, message, 'token_meta_no_configurado');

  // Instagram se responde por el id de la PAGINA cuando el token es de
  // pagina (EAG...). Contra /{ig-id}/messages Meta contesta "(#3) Application
  // does not have the capability to make this API call"; contra
  // /{page-id}/messages la llamada se reconoce. Verificado contra la API.
  const senderId = (message.platform === 'instagram' && !String(token).startsWith('IGAA'))
    ? (await pageIdDelTenant(supabase, tenantId)) || accountId
    : accountId;

  // Si la pantalla marco un comentario, el privado va por ahi. Es lo unico
  // que Meta deja hoy, y ademas no exige que el cliente haya escrito en las
  // ultimas 24h: el comentario mismo es el permiso.
  //
  // (30/09/2026) Salvo que DESPUES del comentario el cliente haya escrito por
  // privado: entonces hay ventana de 24h y se contesta como mensaje normal.
  // La extension marcaba el comentario igual, y la privada por comentario
  // ya estaba gastada (la respuesta automatica de Business Suite la usa al
  // comentar): Sander Arias pregunto por Messenger y la respuesta "NO SALIO".
  let privadoPorComentario = String(message.raw_data?.privado_por_comentario || '').trim() || null;
  if (privadoPorComentario && await escribioPorPrivado(supabase, message.conversation_id)) privadoPorComentario = null;

  const sent = await sendMetaText(message.platform, senderId, recipientId, text.slice(0, 1000), token, privadoPorComentario);
  if (!sent.ok) {
    // (16/10/2026) La gente comenta mucho más de lo que escribe por privado, y
    // cada comentario admite UNA sola respuesta privada en 7 días: si ya la
    // gastó la respuesta automática de Business Suite (2534023) o venció
    // (2534024), y no hay ventana de mensaje directo, se contesta EN PÚBLICO
    // debajo del comentario. Antes quedaba "NO SALIÓ" y el cliente sin nada
    // (prueba del dueño: "Cuanto cuesta ?" → "235" rechazado por los dos lados).
    const sub = Number(sent.body?.error?.error_subcode);
    if (privadoPorComentario && (sub === 2534023 || sub === 2534024)) {
      // (16/12/2026) Lo que redacta el agente para un comentario NO sale en público
      // (decisión del dueño: el precio no queda a la vista). Falla y crm-agente
      // avisa a una persona. Lo que manda una persona sigue cayendo a público.
      if (message.raw_data?.sin_publico) {
        return failMessage(supabase, message, sub === 2534023 ? 'privada_ya_usada' : 'privada_vencida', {
          meta: sent.body, zernio: errorZernio, privado_por_comentario: privadoPorComentario,
        });
      }
      return dispatchCommentReply(supabase, tenantId, {
        ...message,
        raw_data: { ...(message.raw_data || {}), responder_a: privadoPorComentario, salio_en_publico: true,
          motivo_publico: sub === 2534023 ? 'privada_ya_usada' : 'privada_vencida', zernio: errorZernio },
      }, text, userId);
    }
    return failMessage(supabase, message, `meta_${sent.status}`, {
      meta: sent.body,
      zernio: errorZernio,
      account_id: accountId,
      recipient_id: recipientId,
      privado_por_comentario: privadoPorComentario,
      sent_by: userId,
    });
  }

  const providerId = sent.body?.message_id || sent.body?.recipient_id || null;
  const rawData = {
    ...(message.raw_data || {}),
    source: 'meta_send_queued',
    sent_by: userId,
    provider_response: sent.body,
    account_id: accountId,
    recipient_id: recipientId,
  };

  const { data: updated, error: updateError } = await supabase
    .from('sales_messages')
    .update({
      status: 'sent',
      external_message_id: providerId,
      raw_data: rawData,
    })
    .eq('id', message.id)
    .eq('tenant_id', tenantId)
    .select('id, status, external_message_id')
    .single();

  if (updateError) throw new Error(updateError.message);
  return updated;
}

// ------------------------------------------------------------
// WhatsApp oficial (Cloud API). La conversación trae en su clave el número
// de la empresa y el del cliente (whatsapp:<phone_number_id>:<cliente>); el
// permiso es el que guardó whatsapp-conectar, nunca sale al navegador.
// Fuera de las 24 h del último mensaje del cliente Meta lo rechaza (131047):
// queda 'failed' con dispatch_error='ventana_24h_cerrada' y la pantalla lo
// explica. Plantillas: pendiente.
// WhatsApp (y TikTok, 29/11) por Zernio: solo si la conversación ya tiene su id de
// Zernio (entró por zernio-webhook). Devuelve null si no aplica, para seguir por el oficial.
async function dispatchWhatsAppZernio(supabase: any, tenantId: string, message: any, userId: string) {
  if (!hayZernio()) return null;
  const { data: conv } = await supabase.from('sales_conversations')
    .select('id, metadata').eq('id', message.conversation_id).eq('tenant_id', tenantId).maybeSingle();
  const zConv = conv?.metadata?.zernio_conversation_id;
  const zCuenta = conv?.metadata?.zernio_account_id;
  if (!zConv || !zCuenta) return null;
  // La cuenta tiene que seguir ligada y activa en ESTA empresa; si no, sigue por el oficial.
  const { data: ligada } = await supabase.from('zernio_cuentas').select('zernio_account_id')
    .eq('zernio_account_id', zCuenta).eq('tenant_id', tenantId).eq('activo', true).maybeSingle();
  if (!ligada) return null;
  if (message.message_type !== 'text') return failMessage(supabase, message, 'tipo_no_soportado');
  const text = String(message.message_text || '').trim();
  if (!text) return failMessage(supabase, message, 'texto_vacio');
  const z = await enviarPorZernio({ conversationId: zConv, accountId: zCuenta, texto: text.slice(0, 4000), idMensaje: message.id });
  if (z.ok && z.body?.success !== false) {
    const { data: enviado, error } = await supabase.from('sales_messages').update({
      status: 'sent',
      external_message_id: z.body?.data?.messageId || null,
      raw_data: { ...(message.raw_data || {}), source: 'meta_send_queued', via: 'zernio', sent_by: userId, provider_response: z.body, zernio_conversation_id: zConv },
    }).eq('id', message.id).eq('tenant_id', tenantId).select('id, status, external_message_id').single();
    if (error) throw new Error(error.message);
    return enviado;
  }
  // Fuera de las 24 h WhatsApp exige plantilla aprobada (Meta 131047).
  const b: any = z.body || {};
  const codigos = [b.code, b.errorCode, b.error?.code, b.platformError?.code, b.platformError?.subcode].map((x) => String(x ?? ''));
  const cerrada = codigos.some((c) => c === '131047' || c === 'TEMPLATE_REQUIRED');
  if (message.platform === 'tiktok') {
    // TikTok: hasta 10 mensajes en las 48 h después del último del cliente.
    return failMessage(supabase, message, 'zernio_tiktok', { zernio: { status: z.status, body: z.body }, nota: 'TikTok solo deja contestar 10 mensajes en las 48 h después del último del cliente' });
  }
  return failMessage(supabase, message, cerrada ? 'ventana_24h_whatsapp' : 'zernio_whatsapp', { zernio: { status: z.status, body: z.body } });
}

async function dispatchWhatsAppOficial(supabase: any, tenantId: string, message: any, userId: string) {
  if (message.message_type !== 'text') return failMessage(supabase, message, 'tipo_no_soportado');
  const text = String(message.message_text || '').trim();
  if (!text) return failMessage(supabase, message, 'texto_vacio');

  const { data: conversation, error: eConv } = await supabase
    .from('sales_conversations')
    .select('id, tenant_id, platform, external_conversation_id')
    .eq('id', message.conversation_id)
    .eq('tenant_id', tenantId)
    .single();
  if (eConv || !conversation) return failMessage(supabase, message, eConv?.message || 'conversacion_no_encontrada');

  const clave = leerClaveConversacion(conversation.external_conversation_id);
  if (!clave) return failMessage(supabase, message, 'whatsapp_sin_conexion_oficial');

  const { data: cx } = await supabase
    .from('whatsapp_conexiones')
    .select('id, estado')
    .eq('tenant_id', tenantId)
    .eq('phone_number_id', clave.phoneNumberId)
    .maybeSingle();
  if (!cx) return failMessage(supabase, message, 'whatsapp_sin_conexion_oficial');
  if (cx.estado !== 'conectado') return failMessage(supabase, message, 'whatsapp_desconectado');

  const { data: secreto } = await supabase
    .from('whatsapp_conexion_secretos')
    .select('access_token')
    .eq('conexion_id', cx.id)
    .maybeSingle();
  if (!secreto?.access_token) return failMessage(supabase, message, 'permiso_vencido');

  const responderA = String(message.raw_data?.responder_a || '').trim() || null;
  const response = await fetch(`https://graph.facebook.com/${WHATSAPP_GRAPH_VERSION}/${clave.phoneNumberId}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secreto.access_token}` },
    body: JSON.stringify(cuerpoTexto(clave.cliente, text, responderA)),
  });
  const body = await response.json().catch(() => null);
  const wamid = body?.messages?.[0]?.id || null;

  if (!response.ok || !wamid) {
    const motivo = motivoFalloEnvio(body, response.status);
    if (motivo === 'permiso_vencido') {
      await supabase.from('whatsapp_conexiones')
        .update({ ultimo_error: 'Meta rechazó el permiso (190): hay que reconectar', updated_at: new Date().toISOString() })
        .eq('id', cx.id).select('id');
    }
    return failMessage(supabase, message, motivo, { meta: body, conexion_id: cx.id, sent_by: userId });
  }

  const { data: updated, error: updateError } = await supabase
    .from('sales_messages')
    .update({
      status: 'sent',
      external_message_id: wamid,
      raw_data: { ...(message.raw_data || {}), source: 'meta_send_queued', via: 'whatsapp_oficial',
        conexion_id: cx.id, sent_by: userId, provider_response: body },
    })
    .eq('id', message.id)
    .eq('tenant_id', tenantId)
    .select('id, status, external_message_id')
    .single();
  if (updateError) throw new Error(updateError.message);
  return updated;
}

// ------------------------------------------------------------
// ¿Lo ultimo que escribio el cliente fue un mensaje privado de las ultimas
// 24h? Entonces hay ventana abierta y se le contesta por privado.
async function escribioPorPrivado(supabase: any, conversationId: string) {
  const { data: ultimo } = await supabase.from('sales_messages')
    .select('message_type, created_at')
    .eq('conversation_id', conversationId)
    .eq('sender_type', 'user')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  return !!ultimo && ultimo.message_type !== 'comment'
    && Date.now() - Date.parse(ultimo.created_at) < 24 * 3600 * 1000;
}

// Responder un comentario publico
// ------------------------------------------------------------
// A que comentario se contesta: si la pantalla lo dijo, a ese. Si no,
// al ultimo que escribio el cliente en esa conversacion. Nunca se
// adivina mas alla de eso — antes que publicar debajo de la
// publicacion equivocada, falla y lo dice.
async function dispatchCommentReply(supabase: any, tenantId: string, message: any, text: string, userId: string) {
  const { data: conversation, error: conversationError } = await supabase
    .from('sales_conversations')
    .select('id, tenant_id, channel_id, platform, external_conversation_id')
    .eq('id', message.conversation_id)
    .eq('tenant_id', tenantId)
    .single();

  if (conversationError || !conversation) {
    return failMessage(supabase, message, conversationError?.message || 'conversacion_no_encontrada');
  }

  let commentId = String(message.raw_data?.responder_a || '').trim();

  if (!commentId) {
    const { data: ultimo } = await supabase
      .from('sales_messages')
      .select('external_message_id, raw_data')
      .eq('tenant_id', tenantId)
      .eq('conversation_id', conversation.id)
      .eq('sender_type', 'user')
      .eq('message_type', 'comment')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    commentId = String(ultimo?.external_message_id || '').trim();
  }

  if (!commentId) return failMessage(supabase, message, 'sin_comentario_al_que_responder');

  const parsed = parseExternalConversationId(conversation.external_conversation_id);
  const accountId = parsed?.account_id || await accountIdFromChannel(supabase, tenantId, conversation.channel_id);
  if (!accountId) return failMessage(supabase, message, 'identidad_meta_incompleta');

  const token = await resolveAccessToken(supabase, tenantId, message.platform, accountId, conversation.channel_id);
  if (!token) return failMessage(supabase, message, 'token_meta_no_configurado');

  const isInstagramLoginToken = message.platform === 'instagram' && String(token || '').startsWith('IGAA');
  const host = isInstagramLoginToken ? 'graph.instagram.com' : 'graph.facebook.com';

  // Instagram responde en /replies; Facebook en /comments (con /replies
  // Facebook rechaza la llamada: no habia salido nunca una respuesta publica ahi).
  const ruta = message.platform === 'facebook' ? 'comments' : 'replies';
  const response = await fetch(`https://${host}/${META_GRAPH_VERSION}/${commentId}/${ruta}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: text.slice(0, 2200), access_token: token }),
  });
  const body = await response.json().catch(() => null);

  if (!response.ok) {
    return failMessage(supabase, message, `meta_${response.status}`, {
      meta: body,
      responder_a: commentId,
      sent_by: userId,
    });
  }

  const { data: updated, error: updateError } = await supabase
    .from('sales_messages')
    .update({
      status: 'sent',
      external_message_id: body?.id || null,
      raw_data: {
        ...(message.raw_data || {}),
        source: 'meta_send_queued',
        tipo: 'respuesta_a_comentario',
        responder_a: commentId,
        sent_by: userId,
        provider_response: body,
      },
    })
    .eq('id', message.id)
    .eq('tenant_id', tenantId)
    .select('id, status, external_message_id')
    .single();

  if (updateError) throw new Error(updateError.message);
  return updated;
}

function compactMessage(message: any) {
  return {
    id: message.id,
    status: message.status,
    external_message_id: message.external_message_id || null,
  };
}

async function failMessage(supabase: any, message: any, reason: string, extra: Record<string, unknown> = {}) {
  const rawData = {
    ...(message.raw_data || {}),
    source: 'meta_send_queued',
    dispatch_error: reason,
    ...extra,
  };

  const { data } = await supabase
    .from('sales_messages')
    .update({ status: 'failed', raw_data: rawData })
    .eq('id', message.id)
    .eq('tenant_id', message.tenant_id)
    .select('id, status, external_message_id, raw_data')
    .single();

  return data || { id: message.id, status: 'failed', error: reason };
}

function parseExternalConversationId(value: string) {
  const [platform, accountId, recipientId] = String(value || '').split(':');
  if (!META_PLATFORMS.has(platform) || !accountId || !recipientId) return null;
  return { platform, account_id: accountId, recipient_id: recipientId };
}

async function accountIdFromChannel(supabase: any, tenantId: string, channelId: string | null) {
  if (!channelId) return null;
  const { data: channel } = await supabase
    .from('sales_channels')
    .select('external_account_id')
    .eq('id', channelId)
    .eq('tenant_id', tenantId)
    .maybeSingle();
  return channel?.external_account_id || null;
}

// Id de la pagina de Facebook del tenant: es la que emite los DM de Instagram.
async function pageIdDelTenant(supabase: any, tenantId: string) {
  const { data: canal } = await supabase
    .from('sales_channels')
    .select('external_account_id')
    .eq('tenant_id', tenantId)
    .eq('platform', 'facebook')
    .eq('status', 'active')
    .maybeSingle();
  if (canal?.external_account_id) return canal.external_account_id;

  const { data: social } = await supabase
    .from('social_accounts')
    .select('external_account_id')
    .eq('tenant_id', tenantId)
    .eq('platform', 'facebook')
    .maybeSingle();
  return social?.external_account_id || null;
}

async function resolveAccessToken(supabase: any, tenantId: string, platform: string, accountId: string, channelId: string | null) {
  const { data: social } = await supabase
    .from('social_accounts')
    .select('id')
    .eq('tenant_id', tenantId)
    .eq('platform', platform)
    .eq('external_account_id', accountId)
    .maybeSingle();

  if (social?.id) {
    const { data: secret } = await supabase
      .from('social_account_secrets')
      .select('access_token')
      .eq('account_id', social.id)
      .maybeSingle();
    if (secret?.access_token) return secret.access_token;
  }

  if (!channelId) return null;
  const { data: channel } = await supabase
    .from('sales_channels')
    .select('access_token')
    .eq('id', channelId)
    .eq('tenant_id', tenantId)
    .maybeSingle();
  return channel?.access_token || null;
}

// Dos maneras de mandar el mismo privado.
//
// Por persona (recipient.id) es la normal, y hoy esta cerrada: Meta responde
// 200/2534048 porque el permiso sigue en Acceso Estandar y el cliente no
// tiene rol en la app.
//
// Por comentario (recipient.comment_id) es la "respuesta privada", y esa SI
// esta abierta -- verificado contra la API el 11/08/2026: ningun comentario
// fallo por permisos, solo por sus dos reglas propias (7 dias desde que se
// escribio, y una sola vez por comentario). Llega al mismo buzon y abre la
// ventana de 24h para seguir conversando. Es la unica puerta al privado
// mientras Meta no apruebe el Acceso Avanzado.
async function sendMetaText(
  platform: string,
  accountId: string,
  recipientId: string,
  text: string,
  token: string,
  commentId?: string | null,
) {
  const isInstagramLoginToken = platform === 'instagram' && String(token || '').startsWith('IGAA');
  const host = isInstagramLoginToken ? 'graph.instagram.com' : 'graph.facebook.com';
  const actorId = isInstagramLoginToken ? 'me' : accountId;

  // La respuesta privada no admite messaging_type: no es una respuesta dentro
  // de una conversacion, es la que la abre.
  const payload = commentId
    ? { recipient: { comment_id: commentId }, message: { text } }
    : { messaging_type: 'RESPONSE', recipient: { id: recipientId }, message: { text } };

  const response = await fetch(`https://${host}/${META_GRAPH_VERSION}/${actorId}/messages?access_token=${encodeURIComponent(token)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const body = await response.json().catch(() => null);
  return { ok: response.ok, status: response.status, body };
}

function serviceClient() {
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) throw new Error('Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY');
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}

function json(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}
