-- Revertir Luna 2.9.2.5 (privacidad y contexto). Devuelve las 5 funciones existentes EXACTAMENTE como estaban
-- en producción el 23/12/2026 antes de instalar 2.9.2.5, apaga la capa de contexto y quita las funciones nuevas.
-- CONSERVA las tablas (modos de contacto, historial, registro sin texto, correcciones): no se borra nada.
-- OJO: después de revertir, los modos guardados dejan de frenar al agente. Para seguir protegiendo un contacto,
-- ponerlo en la lista privada de siempre («No copiar» / contactos excluidos de la IA).

update luna_prod.config set contexto_activo = false where contexto_activo;

CREATE OR REPLACE FUNCTION public._ia_conversacion_excluida(p_conv uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.sales_conversations c
    JOIN public.ia_contactos_excluidos e ON e.tenant_id = c.tenant_id
    WHERE c.id = p_conv
      AND (
        COALESCE(c.customer_name, '')  ILIKE '%' || e.patron || '%'
        OR COALESCE(c.customer_phone, '') ILIKE '%' || e.patron || '%'
        OR COALESCE(c.customer_external_id, '') ILIKE '%' || e.patron || '%'
      )
  )
  -- (28/11/2026) La lista 'No copiar': por la clave con que entró, por el
  -- teléfono o por el nombre (clave whatsapp:name:… del espejo).
  OR EXISTS (
    SELECT 1 FROM public.sales_conversations c
     WHERE c.id = p_conv
       AND (EXISTS (SELECT 1 FROM public.omni_chats_excluidos x
                     WHERE x.tenant_id = c.tenant_id AND x.clave = c.external_conversation_id)
            OR public._crm_chat_privado(c.tenant_id,
                 COALESCE(NULLIF(c.customer_phone, ''),
                          CASE WHEN c.platform = 'whatsapp' AND c.customer_external_id ~ '^[0-9]{8,15}$' THEN c.customer_external_id END),
                 c.customer_name))
  );
$function$;

CREATE OR REPLACE FUNCTION public.crm_agente_puede(p_conversation_id uuid, p_message_id uuid, p_accion_id uuid DEFAULT NULL::uuid)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_conv  public.sales_conversations%ROWTYPE;
  v_cfg   public.config_empresa%ROWTYPE;
  v_msg   public.sales_messages%ROWTYPE;
  v_ult   uuid;
  v_hermes uuid;
  v_n     int;
  v_desde timestamptz := date_trunc('day', now() AT TIME ZONE 'America/Santo_Domingo') AT TIME ZONE 'America/Santo_Domingo';
BEGIN
  SELECT * INTO v_conv FROM public.sales_conversations WHERE id = p_conversation_id;
  IF NOT FOUND THEN RETURN json_build_object('actuar', false, 'motivo', 'conversación no existe'); END IF;
  SELECT * INTO v_cfg FROM public.config_empresa WHERE tenant_id = v_conv.tenant_id;
  IF NOT FOUND OR v_cfg.crm_agente_modo NOT IN ('auto_limitado', 'auto') THEN
    RETURN json_build_object('actuar', false, 'motivo', 'agente no está en automático', 'silencioso', true);
  END IF;
  -- (28/11) El plan manda también aquí, no solo en la pantalla.
  IF NOT public._crm_agente_plan_ok(v_conv.tenant_id) THEN
    RETURN json_build_object('actuar', false, 'motivo', 'el plan de la empresa no incluye el agente', 'silencioso', true);
  END IF;
  IF NOT (v_conv.platform = ANY (v_cfg.crm_agente_canales)) OR v_conv.platform NOT IN ('instagram', 'facebook', 'whatsapp', 'tiktok') THEN
    RETURN json_build_object('actuar', false, 'motivo', 'canal ' || v_conv.platform || ' sin agente', 'silencioso', true);
  END IF;
  -- (28/11/2026) WhatsApp solo si se puede ENVIAR por ahí: entró por Zernio
  -- o por la conexión oficial. Los del espejo no.
  -- (29/11/2026) TikTok: solo lo que entró por Zernio (el espejo no puede enviar).
  IF v_conv.platform = 'tiktok' AND COALESCE(v_conv.metadata->>'source', '') <> 'zernio' THEN
    RETURN json_build_object('actuar', false, 'motivo', 'TikTok del espejo: no se puede enviar', 'silencioso', true);
  END IF;
  IF v_conv.platform = 'whatsapp' AND COALESCE(v_conv.metadata->>'source', '') NOT IN ('zernio', 'whatsapp_oficial') THEN
    RETURN json_build_object('actuar', false, 'motivo', 'WhatsApp del espejo: no se puede enviar', 'silencioso', true);
  END IF;
  -- (28/11/2026) Conversaciones PRIVADAS (familia, proveedores, amigos: la
  -- lista 'No copiar' o la de Hermes): el agente no las toca nunca.
  IF public._ia_conversacion_excluida(p_conversation_id) THEN
    RETURN json_build_object('actuar', false, 'motivo', 'conversación privada', 'silencioso', true);
  END IF;

  SELECT * INTO v_msg FROM public.sales_messages WHERE id = p_message_id AND conversation_id = p_conversation_id;
  IF NOT FOUND OR v_msg.sender_type <> 'user' THEN
    RETURN json_build_object('actuar', false, 'motivo', 'no es un mensaje del cliente', 'silencioso', true);
  END IF;
  -- (28/11) Mensajes viejos no: al reconectar una cuenta, Zernio repasa el historial.
  IF COALESCE(v_msg.enviado_en, v_msg.created_at) < now() - interval '15 minutes' THEN
    RETURN json_build_object('actuar', false, 'motivo', 'mensaje viejo', 'silencioso', true);
  END IF;
  -- La reserva de la misma llamada (p_accion_id) no cuenta como 'ya procesado'.
  IF EXISTS (SELECT 1 FROM public.crm_agente_acciones a WHERE a.message_id = p_message_id AND a.decision <> 'simulacion'
               AND a.id IS DISTINCT FROM p_accion_id) THEN
    RETURN json_build_object('actuar', false, 'motivo', 'ya procesado', 'silencioso', true);
  END IF;

  -- Solo el último mensaje del cliente: si escribió otra vez, actúa la llamada de ese.
  SELECT m.id INTO v_ult FROM public.sales_messages m
   WHERE m.conversation_id = p_conversation_id AND m.sender_type = 'user'
   ORDER BY COALESCE(m.enviado_en, m.created_at) DESC, m.created_at DESC LIMIT 1;
  IF v_ult IS DISTINCT FROM p_message_id THEN
    RETURN json_build_object('actuar', false, 'motivo', 'el cliente escribió después', 'silencioso', true);
  END IF;
  IF EXISTS (SELECT 1 FROM public.sales_messages m
              WHERE m.conversation_id = p_conversation_id AND m.sender_type IN ('agent', 'assistant')
                AND NOT public._crm_msg_automatico(m.message_text)
                AND COALESCE(m.enviado_en, m.created_at) >= COALESCE(v_msg.enviado_en, v_msg.created_at)) THEN
    RETURN json_build_object('actuar', false, 'motivo', 'ya se le contestó');
  END IF;
  -- Una persona atendiendo: el agente no se mete.
  IF EXISTS (SELECT 1 FROM public.sales_messages m
              WHERE m.conversation_id = p_conversation_id AND m.sender_type = 'agent'
                AND COALESCE(m.raw_data->>'autor', '') <> 'agente'
                AND NOT public._crm_msg_automatico(m.message_text)
                AND COALESCE(m.enviado_en, m.created_at) > now() - interval '2 hours'
                -- (28/11/2026) "Devolver al agente": lo escrito por una persona ANTES ya no lo frena.
                AND COALESCE(m.enviado_en, m.created_at) > COALESCE((v_conv.metadata->>'agente_retomado_at')::timestamptz, '-infinity'::timestamptz)) THEN
    RETURN json_build_object('actuar', false, 'motivo', 'una persona está atendiendo esta conversación');
  END IF;
  IF COALESCE(v_conv.metadata->>'agente_pausado', 'false') = 'true' THEN
    RETURN json_build_object('actuar', false, 'motivo', 'agente pausado en esta conversación');
  END IF;

  SELECT count(*) INTO v_n FROM public.crm_agente_acciones a
   WHERE a.conversation_id = p_conversation_id AND a.decision = 'respondio' AND a.created_at > now() - interval '24 hours'
     -- (01/12/2026) "Devolver" reinicia el conteo de este chat.
     AND a.created_at > COALESCE((v_conv.metadata->>'agente_retomado_at')::timestamptz, '-infinity'::timestamptz);
  -- (01/12/2026) eran 6: una venta completa (foto, modelo, opción, entrega, ubicación) no cabía.
  IF v_n >= 10 THEN RETURN json_build_object('actuar', false, 'motivo', 'ya contestó 10 veces hoy en esta conversación'); END IF;

  SELECT count(*) INTO v_n FROM public.crm_agente_acciones a
   WHERE a.tenant_id = v_conv.tenant_id AND a.decision = 'respondio' AND a.created_at >= v_desde;
  IF v_n >= v_cfg.crm_agente_tope_dia THEN
    RETURN json_build_object('actuar', false, 'motivo', 'llegó al tope diario (' || v_cfg.crm_agente_tope_dia || ')');
  END IF;

  SELECT h.user_id INTO v_hermes FROM public.hermes_sombra_config h
   WHERE h.tenant_id = v_conv.tenant_id AND h.activo LIMIT 1;
  IF v_hermes IS NULL THEN RETURN json_build_object('actuar', false, 'motivo', 'la empresa no tiene usuario Hermes'); END IF;

  RETURN json_build_object(
    'actuar', true, 'tenant_id', v_conv.tenant_id, 'modo', v_cfg.crm_agente_modo,
    'platform', v_conv.platform, 'hermes_user_id', v_hermes,
    'tiene_info', v_cfg.crm_agente_info IS NOT NULL, 'cliente', v_conv.customer_name,
    'pregunta', v_msg.message_text, 'tipo_mensaje', v_msg.message_type);
END $function$;

CREATE OR REPLACE FUNCTION public.hermes_sombra_pendientes(p_limite integer DEFAULT 4)
 RETURNS TABLE(message_id uuid, conversation_id uuid, tenant_id uuid, user_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT t.message_id, t.conversation_id, t.tenant_id, c.user_id
    FROM public.sales_ai_training_logs t
    JOIN public.hermes_sombra_config c ON c.tenant_id = t.tenant_id AND c.activo
   WHERE t.message_id IS NOT NULL AND t.conversation_id IS NOT NULL
     AND t.created_at >= GREATEST(c.desde, now() - interval '6 hours')
     AND t.created_at <= now() - interval '60 seconds'
     AND NOT (COALESCE(t.metadata, '{}'::jsonb) ? 'sombra')
     AND COALESCE((t.metadata -> 'sombra_error' ->> 'n')::int, 0) < 2
     AND NOT EXISTS (SELECT 1 FROM public.sales_ai_training_logs t2
                      WHERE t2.conversation_id = t.conversation_id AND t2.id <> t.id
                        AND t2.created_at > t.created_at AND t2.created_at <= t.created_at + interval '3 minutes')
   ORDER BY t.created_at
   LIMIT GREATEST(1, LEAST(p_limite, 10));
$function$;

CREATE OR REPLACE FUNCTION public.crm_clasificar_pendientes(p_limite integer DEFAULT 25, p_dias integer DEFAULT 7)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(jsonb_agg(x ORDER BY x->>'last_user_message_at'), '[]'::jsonb)
  FROM (
    SELECT jsonb_build_object(
      'id', c.id, 'tenant_id', c.tenant_id, 'platform', c.platform,
      'cliente', c.customer_name, 'etapa', c.etapa,
      'last_user_message_at', c.last_user_message_at,
      'mensajes', (
        SELECT jsonb_agg(jsonb_build_object(
                 'de', CASE WHEN m.sender_type = 'user' THEN 'cliente' ELSE 'tienda' END,
                 'cuando', to_char(COALESCE(m.enviado_en, m.created_at) AT TIME ZONE 'America/Santo_Domingo', 'DD/MM HH24:MI'),
                 'texto', left(COALESCE(NULLIF(m.message_text, ''), '[' || COALESCE(m.message_type, 'adjunto') || ']'), 500))
               ORDER BY COALESCE(m.enviado_en, m.created_at), m.created_at)
        FROM (SELECT * FROM public.sales_messages m
               WHERE m.conversation_id = c.id AND m.sender_type IN ('user', 'agent', 'assistant')
               ORDER BY COALESCE(m.enviado_en, m.created_at) DESC, m.created_at DESC LIMIT 12) m)
    ) x
    FROM public.sales_conversations c
    JOIN public.config_empresa ce ON ce.tenant_id = c.tenant_id AND ce.feat_clasificador_crm
    WHERE c.last_user_message_at > now() - make_interval(days => p_dias)
      AND c.last_user_message_at < now() - interval '2 minutes'
      AND (c.clasificado_at IS NULL OR c.clasificado_at < c.last_user_message_at)
    ORDER BY c.last_user_message_at DESC
    LIMIT p_limite
  ) q
$function$;

CREATE OR REPLACE FUNCTION luna_privada.resumen_2924_html(dia date)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare r jsonb; e constant uuid := '00000000-0000-0000-0000-000000000001';
begin
  if to_regprocedure('public.luna_prod_resumen_dia(uuid,date)') is null then return null; end if;
  r := public.luna_prod_resumen_dia(e, dia);
  if r is null or r->>'motor' is null then return null; end if;
  return format('<h3>Motor comercial 2.9.2.4 (GPT-6 Luna)</h3>
    <p>Estado al enviar: <b>%s</b>%s · Versiones del día: %s.</p>
    <p><b>Decisiones</b>: %s del motor nuevo · %s en sombra (sin enviar) · %s mensajes enviados · %s conversaciones atendidas por el nuevo.</p>
    <p><b>Acciones del nuevo</b>: %s.</p>
    <p><b>Supervisor</b>: %s propuestas bloqueadas o sustituidas · <b>Errores</b>: %s · <b>Búsquedas</b>: %s · <b>Fotos</b>: %s.</p>
    <p><b>Intervenciones</b>: %s avisos a la tienda · %s derivaciones sin aviso nuevo (mismo caso ya avisado) · %s turnos con compromisos.</p>
    <p><b>Comparación con el anterior</b> (sombra): %s decisiones distintas.</p>
    <p><b>Aprendizaje para 3.1</b> (pendiente de revisión, nada se aplica solo): %s.</p>
    <p><b>Consumo</b>: %s.</p>
    <p><b>Eventos</b>: %s.</p>',
    r->>'motor', case when r->>'motor' = 'controlado' then ' al ' || (r->>'porcentaje') || ' %' else '' end,
    replace(replace(replace(coalesce(nullif((select string_agg(v, ', ') from jsonb_array_elements_text(r->'versiones') v), ''), '—'), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'),
    coalesce(r->'por_modo'->>'nuevo', '0'), coalesce(r->'por_modo'->>'sombra', '0'), r->>'enviadas', r->>'conversaciones',
    coalesce(nullif((select string_agg(k || ' ' || v, ' · ') from jsonb_each_text(r->'por_accion') x(k, v)), ''), 'ninguna'),
    r->>'bloqueadas', r->>'errores', r->>'busquedas',
    coalesce(nullif((select string_agg(k || ' ' || v, ' · ') from jsonb_each_text(r->'fotos') x(k, v)), ''), 'ninguna'),
    r->>'avisos', r->>'derivaciones_sin_aviso_nuevo', r->>'compromisos_recuperados', r->>'diferencias_con_anterior',
    coalesce(nullif((select string_agg(k || ' ' || v, ' · ') from jsonb_each_text(r->'aprendizaje') x(k, v)), ''), 'nada'),
    coalesce(nullif((select string_agg(k || ': ' || (v->>'llamadas') || ' llamadas, US$' || (v->>'usd'), ' · ') from jsonb_each(r->'consumo') x(k, v)), ''), 'sin consumo'),
    replace(replace(replace(coalesce(nullif((select string_agg((v->>'tipo') || coalesce(' → ' || (v->>'a'), '') || coalesce(' (' || (v->>'motivo') || ')', ''), ' · ') from jsonb_array_elements(r->'eventos') v), ''), 'ninguno'), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'));
end $function$;
revoke all on function luna_privada.resumen_2924_html(date) from public;

drop function if exists luna_privada.resumen_2925_html(date);
drop function if exists public.luna_privacidad_panel(text, int);
drop function if exists public.luna_retro_registrar(uuid, text, uuid, text);
drop function if exists public.luna_contacto_cambiar(uuid, text, int, text, boolean);
drop function if exists public.luna_contacto_estado(uuid);
drop function if exists public.luna_contexto_registrar(uuid, uuid, jsonb);
drop function if exists public.luna_contexto_previo(uuid, uuid);
drop function if exists public._luna_contacto_estado(uuid);
drop function if exists public._ia_contacto_modo_manual(uuid);
drop function if exists public._ia_contacto_claves(uuid);
drop function if exists public._luna_es_miembro();

SELECT public.registrar_migracion('luna_2925_privacidad_revertir.sql');
