-- =====================================================================
-- AGENTE EN WHATSAPP + CONVERSACIONES PRIVADAS (28/11/2026)
-- =====================================================================
-- El dueño: activar el agente, pero bloquearle los chats de su papá, su mamá
-- y su esposa (eso ya estaba con Hermes: lista 'No copiar' del espejo,
-- omni_chats_excluidos). Con el WhatsApp entrando por Zernio esa lista no se
-- miraba: el chat de la esposa entró al Sales Hub.
--   • _ia_conversacion_excluida mira TAMBIÉN omni_chats_excluidos (por el
--     teléfono): vale para Hermes (aprender, sombra, sugerir) y el agente.
--   • crm_agente_puede: nunca en una conversación privada; WhatsApp como
--     canal, solo si entró por Zernio o la conexión oficial.
--   • crm_agente_config_guardar acepta 'whatsapp'.
--   • crm_chat_privado_agregar / _quitar: manejar la lista desde MotoFlow
--     (con el espejo apagado ya no hay botón 'No copiar' para WhatsApp).
--   • zernio-webhook ya no guarda los chats de la lista (en la función).
-- =====================================================================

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
  -- (28/11/2026) Y la lista 'No copiar' (omni_chats_excluidos), por teléfono
  -- o por la clave con que entró la conversación.
  OR EXISTS (
    SELECT 1
    FROM public.sales_conversations c
    JOIN public.omni_chats_excluidos x ON x.tenant_id = c.tenant_id
    WHERE c.id = p_conv
      AND (x.clave = c.external_conversation_id
        OR (NULLIF(regexp_replace(COALESCE(c.customer_phone, ''), '\D', '', 'g'), '') IS NOT NULL
            AND x.clave = 'whatsapp:' || regexp_replace(c.customer_phone, '\D', '', 'g'))
        OR (c.platform = 'whatsapp' AND c.customer_external_id ~ '^[0-9]{8,15}$'
            AND x.clave = 'whatsapp:' || c.customer_external_id))
  );
$function$;

CREATE OR REPLACE FUNCTION public.crm_agente_config_guardar(p_modo text, p_canales text[], p_tope integer, p_info text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant();
  v_es_admin boolean;
  v_n int;
BEGIN
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'Sin empresa activa'; END IF;
  SELECT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.tenant_id = v_tenant AND p.role IN ('owner', 'admin'))
      OR EXISTS (SELECT 1 FROM public.usuarios_empresas ue WHERE ue.user_id = auth.uid() AND ue.tenant_id = v_tenant AND ue.rol IN ('owner', 'admin'))
    INTO v_es_admin;
  IF NOT v_es_admin THEN RAISE EXCEPTION 'Solo el dueño o un administrador puede cambiar el agente'; END IF;
  IF p_modo NOT IN ('apagado', 'sugerir', 'auto_limitado', 'auto') THEN RAISE EXCEPTION 'Modo inválido: %', p_modo; END IF;
  IF p_modo <> 'apagado' AND NOT public._crm_agente_plan_ok(v_tenant) THEN
    RAISE EXCEPTION 'El agente viene con el plan Pro o Enterprise';
  END IF;
  IF p_tope IS NULL OR p_tope < 0 OR p_tope > 1000 THEN RAISE EXCEPTION 'El tope diario va de 0 a 1000'; END IF;
  IF EXISTS (SELECT 1 FROM unnest(COALESCE(p_canales, '{}')) c WHERE c NOT IN ('instagram', 'facebook', 'whatsapp')) THEN
    RAISE EXCEPTION 'El agente contesta en Instagram, Messenger y WhatsApp';
  END IF;

  UPDATE public.config_empresa
     SET crm_agente_modo = p_modo,
         crm_agente_canales = COALESCE(p_canales, '{}'),
         crm_agente_tope_dia = p_tope,
         crm_agente_info = NULLIF(btrim(COALESCE(p_info, '')), '')
   WHERE tenant_id = v_tenant;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN RAISE EXCEPTION 'No se encontró la configuración de la empresa'; END IF;
  RETURN json_build_object('ok', true, 'modo', p_modo);
END $function$;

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
                AND COALESCE(m.enviado_en, m.created_at) >= COALESCE(v_msg.enviado_en, v_msg.created_at)) THEN
    RETURN json_build_object('actuar', false, 'motivo', 'ya se le contestó');
  END IF;
  -- Una persona atendiendo: el agente no se mete.
  IF EXISTS (SELECT 1 FROM public.sales_messages m
              WHERE m.conversation_id = p_conversation_id AND m.sender_type = 'agent'
                AND COALESCE(m.raw_data->>'autor', '') <> 'agente'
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

CREATE OR REPLACE FUNCTION public.crm_chat_privado_agregar(p_nombre text, p_telefono text)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_tenant uuid := public.get_user_tenant();
  v_tel text := regexp_replace(COALESCE(p_telefono, ''), '\D', '', 'g');
  v_admin boolean;
BEGIN
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'Sin empresa activa'; END IF;
  SELECT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.tenant_id = v_tenant AND p.role IN ('owner', 'admin'))
      OR EXISTS (SELECT 1 FROM public.usuarios_empresas ue WHERE ue.user_id = auth.uid() AND ue.tenant_id = v_tenant AND ue.rol IN ('owner', 'admin'))
      OR public.is_superadmin()
    INTO v_admin;
  IF NOT v_admin THEN RAISE EXCEPTION 'Solo el dueño o un administrador maneja los chats privados'; END IF;
  IF length(v_tel) = 10 THEN v_tel := '1' || v_tel; END IF;  -- 809/829/849 sin el 1
  IF length(v_tel) < 11 OR length(v_tel) > 15 THEN RAISE EXCEPTION 'Teléfono inválido: escribe los 10 dígitos (ej. 8095551234)'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.omni_chats_excluidos WHERE tenant_id = v_tenant AND clave = 'whatsapp:' || v_tel) THEN
    INSERT INTO public.omni_chats_excluidos (tenant_id, created_by, clave, nombre)
    VALUES (v_tenant, auth.uid(), 'whatsapp:' || v_tel, NULLIF(btrim(COALESCE(p_nombre, '')), ''));
  END IF;
  RETURN json_build_object('ok', true, 'clave', 'whatsapp:' || v_tel);
END $$;
REVOKE EXECUTE ON FUNCTION public.crm_chat_privado_agregar(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_chat_privado_agregar(text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.crm_chat_privado_quitar(p_id uuid)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_tenant uuid := public.get_user_tenant();
  v_admin boolean;
  v_n int;
BEGIN
  SELECT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.tenant_id = v_tenant AND p.role IN ('owner', 'admin'))
      OR EXISTS (SELECT 1 FROM public.usuarios_empresas ue WHERE ue.user_id = auth.uid() AND ue.tenant_id = v_tenant AND ue.rol IN ('owner', 'admin'))
      OR public.is_superadmin()
    INTO v_admin;
  IF NOT v_admin THEN RAISE EXCEPTION 'Solo el dueño o un administrador maneja los chats privados'; END IF;
  DELETE FROM public.omni_chats_excluidos WHERE id = p_id AND tenant_id = v_tenant;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN RAISE EXCEPTION 'No se encontró ese chat privado en tu empresa'; END IF;
  RETURN json_build_object('ok', true);
END $$;
REVOKE EXECUTE ON FUNCTION public.crm_chat_privado_quitar(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_chat_privado_quitar(uuid) TO authenticated;

-- PRUEBA: el chat de la esposa (en la lista) queda privado; un cliente no.
DO $prueba$
BEGIN
  IF NOT public._ia_conversacion_excluida('42663cba-4624-41d0-b2f8-2434e9d29bdd') THEN RAISE EXCEPTION 'My Love Herrera debería ser privado'; END IF;
  IF public._ia_conversacion_excluida((SELECT id FROM public.sales_conversations WHERE tenant_id = '00000000-0000-0000-0000-000000000001' AND external_conversation_id = 'whatsapp:753223645498941:18493526137')) THEN RAISE EXCEPTION 'JM (cliente) no debería ser privado'; END IF;
  RAISE EXCEPTION 'PRUEBA_OK';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'PRUEBA_OK' THEN RAISE; END IF;
END $prueba$;

SELECT public.registrar_migracion('crm_agente_whatsapp_y_privados.sql');
