-- 28/11/2026: los mensajes AUTOMÁTICOS de WhatsApp Business / Messenger
-- ("Gracias por comunicarte con…", ausencia) no son "una persona atendiendo":
-- el saludo automático llegaba 3 s después del "Hola" del cliente y el agente
-- se apartaba 6 h. _crm_msg_automatico ya los reconoce (lo usa la medición).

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
  IF NOT (v_conv.platform = ANY (v_cfg.crm_agente_canales)) OR v_conv.platform NOT IN ('instagram', 'facebook', 'whatsapp') THEN
    RETURN json_build_object('actuar', false, 'motivo', 'canal ' || v_conv.platform || ' sin agente', 'silencioso', true);
  END IF;
  -- (28/11/2026) WhatsApp solo si se puede ENVIAR por ahí: entró por Zernio
  -- o por la conexión oficial. Los del espejo no.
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
                AND COALESCE(m.enviado_en, m.created_at) > now() - interval '6 hours') THEN
    RETURN json_build_object('actuar', false, 'motivo', 'una persona está atendiendo esta conversación');
  END IF;
  IF COALESCE(v_conv.metadata->>'agente_pausado', 'false') = 'true' THEN
    RETURN json_build_object('actuar', false, 'motivo', 'agente pausado en esta conversación');
  END IF;

  SELECT count(*) INTO v_n FROM public.crm_agente_acciones a
   WHERE a.conversation_id = p_conversation_id AND a.decision = 'respondio' AND a.created_at > now() - interval '24 hours';
  IF v_n >= 6 THEN RETURN json_build_object('actuar', false, 'motivo', 'ya contestó 6 veces hoy en esta conversación'); END IF;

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

-- PRUEBA (se deshace): con solo el saludo automático, el agente sí actúa.
DO $prueba$
DECLARE v_t uuid := '00000000-0000-0000-0000-000000000001'; v_c uuid; v_m uuid; r json;
BEGIN
  INSERT INTO public.sales_conversations (tenant_id, platform, external_conversation_id, customer_name, customer_phone, status, bot_enabled, metadata)
  VALUES (v_t, 'whatsapp', 'whatsapp:753223645498941:18090002222', 'PRUEBA AUTO', '+18090002222', 'nuevo', false, '{"source":"zernio"}') RETURNING id INTO v_c;
  INSERT INTO public.sales_messages (tenant_id, conversation_id, platform, sender_type, message_type, message_text, external_message_id, status, created_at)
  VALUES (v_t, v_c, 'whatsapp', 'user', 'text', 'Hola, tienen banda de freno cg150?', 'prueba-auto-1:' || gen_random_uuid(), 'received', now() - interval '5 seconds') RETURNING id INTO v_m;
  INSERT INTO public.sales_messages (tenant_id, conversation_id, platform, sender_type, message_type, message_text, external_message_id, status, created_at)
  VALUES (v_t, v_c, 'whatsapp', 'agent', 'text', 'Gracias por comunicarte con Repuestos Morla. ¿Cómo podemos ayudarte?', 'prueba-auto-2:' || gen_random_uuid(), 'sent', now() - interval '2 seconds');
  r := public.crm_agente_puede(v_c, v_m);
  IF NOT (r->>'actuar')::boolean THEN RAISE EXCEPTION 'el saludo automático frenó al agente: %', r; END IF;
  RAISE EXCEPTION 'PRUEBA_OK';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'PRUEBA_OK' THEN RAISE; END IF;
END $prueba$;

SELECT public.registrar_migracion('crm_agente_ignora_automaticos.sql');
