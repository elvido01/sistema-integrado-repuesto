-- =====================================================================
-- AGENTE DEL CRM: AJUSTES DE LA REVISIÓN (28/11/2026)
-- =====================================================================
-- • crm_agente_puede(conv, msg, accion): la segunda revisión (justo antes de
--   enviar) ignora la reserva de su propia llamada; antes 'ya procesado'
--   la dejaba pasar sin mirar si contestó una persona.
-- • No contesta mensajes de más de 15 min (historial que repasa Zernio).
-- • El plan (Pro/Enterprise/Trial…) se exige en la base, no solo en la pantalla.
-- • Avisos: un aviso distinto del mismo cliente ya no se pierde.
-- =====================================================================

-- Plan con CRM (igual que puedeCrm en src/lib/planes.js): la suscripción
-- vigente (la creada más reciente) en TRIAL/PRO/ENTERPRISE/EDUCA PRO/EDUCA TOTAL,
-- activa, y sin precio especial que quite el CRM.
CREATE OR REPLACE FUNCTION public._crm_agente_plan_ok(p_tenant uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  WITH v AS (
    SELECT upper(btrim(p.nombre)) AS plan, s.estado, s.fecha_fin
      FROM public.suscripciones s JOIN public.planes p ON p.id = s.plan_id
     WHERE s.tenant_id = p_tenant
     ORDER BY s.created_at DESC, s.fecha_fin DESC LIMIT 1)
  SELECT EXISTS (SELECT 1 FROM v WHERE v.plan IN ('TRIAL', 'PRO', 'ENTERPRISE', 'EDUCA PRO', 'EDUCA TOTAL')
                   AND v.estado IN ('trial', 'activo') AND v.fecha_fin > now())
     AND NOT EXISTS (SELECT 1 FROM public.tenants t, v WHERE t.id = p_tenant AND COALESCE(t.precio_especial, 0) > 0
                       AND (t.plan_especial IS NULL OR upper(btrim(t.plan_especial)) = v.plan));
$$;
REVOKE EXECUTE ON FUNCTION public._crm_agente_plan_ok(uuid) FROM PUBLIC, anon, authenticated;

-- 3) Guardar la configuración (dueño/administrador) -----------------------
CREATE OR REPLACE FUNCTION public.crm_agente_config_guardar(
  p_modo text, p_canales text[], p_tope integer, p_info text)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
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
  IF EXISTS (SELECT 1 FROM unnest(COALESCE(p_canales, '{}')) c WHERE c NOT IN ('instagram', 'facebook')) THEN
    RAISE EXCEPTION 'Por ahora el agente solo contesta en Instagram y Messenger';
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
END $$;
REVOKE EXECUTE ON FUNCTION public.crm_agente_config_guardar(text, text[], integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_agente_config_guardar(text, text[], integer, text) TO authenticated;

-- 5) ¿Puede actuar el agente sobre este mensaje? (solo la función) ---------
DROP FUNCTION IF EXISTS public.crm_agente_puede(uuid, uuid);
CREATE OR REPLACE FUNCTION public.crm_agente_puede(p_conversation_id uuid, p_message_id uuid, p_accion_id uuid DEFAULT NULL)
RETURNS json
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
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
  IF NOT (v_conv.platform = ANY (v_cfg.crm_agente_canales)) OR v_conv.platform NOT IN ('instagram', 'facebook') THEN
    RETURN json_build_object('actuar', false, 'motivo', 'canal ' || v_conv.platform || ' sin agente', 'silencioso', true);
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
END $$;
REVOKE EXECUTE ON FUNCTION public.crm_agente_puede(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;

-- 6) Avisar a dueño/administradores cuando el agente pasa una conversación --
CREATE OR REPLACE FUNCTION public.crm_agente_avisar(p_conversation_id uuid, p_titulo text, p_mensaje text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE v_tenant uuid;
BEGIN
  SELECT tenant_id INTO v_tenant FROM public.sales_conversations WHERE id = p_conversation_id;
  IF v_tenant IS NULL THEN RETURN; END IF;
  INSERT INTO public.notificaciones (tenant_id, user_id, tipo, titulo, mensaje)
  SELECT v_tenant, u.user_id, 'crm_agente', left(p_titulo, 120), left(p_mensaje, 500)
    FROM (SELECT p.id AS user_id FROM public.profiles p WHERE p.tenant_id = v_tenant AND p.role IN ('owner', 'admin')
          UNION
          SELECT ue.user_id FROM public.usuarios_empresas ue WHERE ue.tenant_id = v_tenant AND ue.rol IN ('owner', 'admin')) u
   WHERE NOT EXISTS (SELECT 1 FROM public.notificaciones n
                      WHERE n.user_id = u.user_id AND n.tenant_id = v_tenant AND n.tipo = 'crm_agente'
                        AND n.titulo = left(p_titulo, 120) AND n.mensaje = left(p_mensaje, 500)
                        AND n.created_at > now() - interval '2 hours');
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING '[crm_agente_avisar] %', SQLERRM;
END $$;
REVOKE EXECUTE ON FUNCTION public.crm_agente_avisar(uuid, text, text) FROM PUBLIC, anon, authenticated;

-- 9) PRUEBA: el freno funciona y la configuración se guarda (se deshace) ---
DO $prueba$
DECLARE
  v_t uuid := '00000000-0000-0000-0000-000000000001';
  v_conv uuid; v_m1 uuid; v_m2 uuid; r json;
BEGIN
  INSERT INTO public.sales_conversations (tenant_id, platform, external_conversation_id, customer_name, status, bot_enabled)
  VALUES (v_t, 'instagram', 'prueba-agente:' || gen_random_uuid(), 'PRUEBA AGENTE', 'nuevo', false) RETURNING id INTO v_conv;
  INSERT INTO public.sales_messages (tenant_id, conversation_id, platform, sender_type, message_type, message_text, external_message_id, status)
  VALUES (v_t, v_conv, 'instagram', 'user', 'text', 'precio de la banda de freno cg150', 'prueba-agente-1:' || gen_random_uuid(), 'received') RETURNING id INTO v_m1;

  -- Apagado: no actúa.
  UPDATE public.config_empresa SET crm_agente_modo = 'apagado' WHERE tenant_id = v_t;
  r := public.crm_agente_puede(v_conv, v_m1);
  IF (r->>'actuar')::boolean THEN RAISE EXCEPTION 'apagado y actuó: %', r; END IF;

  -- Automático limitado: actúa.
  UPDATE public.config_empresa SET crm_agente_modo = 'auto_limitado', crm_agente_canales = ARRAY['instagram', 'facebook'] WHERE tenant_id = v_t;
  r := public.crm_agente_puede(v_conv, v_m1);
  IF NOT (r->>'actuar')::boolean THEN RAISE EXCEPTION 'debió actuar: %', r; END IF;

  -- El cliente escribe otra vez: el primero ya no.
  INSERT INTO public.sales_messages (tenant_id, conversation_id, platform, sender_type, message_type, message_text, external_message_id, status, created_at)
  VALUES (v_t, v_conv, 'instagram', 'user', 'text', 'y la de atras?', 'prueba-agente-2:' || gen_random_uuid(), 'received', now() + interval '1 second') RETURNING id INTO v_m2;
  r := public.crm_agente_puede(v_conv, v_m1);
  IF (r->>'actuar')::boolean THEN RAISE EXCEPTION 'actuó sobre un mensaje viejo: %', r; END IF;

  -- Una persona contesta: el agente no se mete.
  INSERT INTO public.sales_messages (tenant_id, conversation_id, platform, sender_type, message_type, message_text, external_message_id, status, created_at)
  VALUES (v_t, v_conv, 'instagram', 'agent', 'text', 'Hola, sí la tenemos', 'prueba-agente-3:' || gen_random_uuid(), 'sent', now() + interval '2 seconds');
  INSERT INTO public.sales_messages (tenant_id, conversation_id, platform, sender_type, message_type, message_text, external_message_id, status, created_at)
  VALUES (v_t, v_conv, 'instagram', 'user', 'text', 'gracias, cuanto es?', 'prueba-agente-4:' || gen_random_uuid(), 'received', now() + interval '3 seconds') RETURNING id INTO v_m2;
  r := public.crm_agente_puede(v_conv, v_m2);
  IF (r->>'actuar')::boolean OR r->>'motivo' NOT LIKE '%persona%' THEN RAISE EXCEPTION 'con persona atendiendo: %', r; END IF;

  -- WhatsApp nunca (no se puede enviar por ahí).
  UPDATE public.sales_conversations SET platform = 'whatsapp' WHERE id = v_conv;
  r := public.crm_agente_puede(v_conv, v_m2);
  IF (r->>'actuar')::boolean THEN RAISE EXCEPTION 'actuó en WhatsApp: %', r; END IF;

  -- Mensaje viejo: no.
  UPDATE public.sales_conversations SET platform = 'instagram' WHERE id = v_conv;
  UPDATE public.sales_messages SET created_at = now() - interval '1 hour', enviado_en = now() - interval '1 hour' WHERE conversation_id = v_conv;
  r := public.crm_agente_puede(v_conv, v_m2);
  IF (r->>'actuar')::boolean OR r->>'motivo' <> 'mensaje viejo' THEN RAISE EXCEPTION 'mensaje viejo: %', r; END IF;

  RAISE EXCEPTION 'PRUEBA_OK';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'PRUEBA_OK' THEN RAISE; END IF;
END $prueba$;

SELECT public.registrar_migracion('crm_agente_ajustes.sql');
