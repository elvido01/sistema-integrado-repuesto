-- =====================================================================
-- DEVOLVER LA CONVERSACIÓN AL AGENTE (28/11/2026)
-- =====================================================================
-- El agente se aparta 6 h cuando una persona escribe. Ahora la persona puede
-- devolvérsela antes: crm_agente_pausar(conv, false) guarda
-- metadata.agente_retomado_at = now() y crm_agente_puede ignora lo que la
-- persona escribió antes de ese momento. Pausar sigue igual.
-- La conversación de prueba MOTOFLOW se devuelve ya (pedido del dueño: probar).
-- =====================================================================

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
                AND COALESCE(m.enviado_en, m.created_at) > now() - interval '6 hours'
                -- (28/11/2026) "Devolver al agente": lo escrito por una persona ANTES ya no lo frena.
                AND COALESCE(m.enviado_en, m.created_at) > COALESCE((v_conv.metadata->>'agente_retomado_at')::timestamptz, '-infinity'::timestamptz)) THEN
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

CREATE OR REPLACE FUNCTION public.crm_agente_pausar(p_conversation_id uuid, p_pausado boolean)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE v_n int;
BEGIN
  UPDATE public.sales_conversations
     SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('agente_pausado', p_pausado)
                    || CASE WHEN p_pausado THEN '{}'::jsonb ELSE jsonb_build_object('agente_retomado_at', now()) END
   WHERE id = p_conversation_id AND tenant_id = public.get_user_tenant();
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN RAISE EXCEPTION 'Conversación no encontrada en tu empresa'; END IF;
  RETURN json_build_object('ok', true, 'pausado', p_pausado);
END $$;
REVOKE EXECUTE ON FUNCTION public.crm_agente_pausar(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_agente_pausar(uuid, boolean) TO authenticated;

DO $$
DECLARE v_n int;
BEGIN
  UPDATE public.sales_conversations
     SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('agente_pausado', false, 'agente_retomado_at', now())
   WHERE id = 'a1a704ac-86cd-420b-9881-e1c863a7bc0a' AND tenant_id = '00000000-0000-0000-0000-000000000001';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN RAISE EXCEPTION 'conversación de prueba: % filas', v_n; END IF;
END $$;

SELECT public.registrar_migracion('crm_agente_devolver_conversacion.sql');
