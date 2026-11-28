-- =====================================================================
-- AGENTE DEL CRM (28/11/2026)
-- =====================================================================
-- El agente vive en Supabase (función crm-agente): cuando entra un mensaje
-- de Instagram o Messenger por Zernio, redacta con hermes-sugerir (las mismas
-- reglas, herramientas y lecciones) y DECIDE si lo manda solo o lo pasa a
-- una persona. Lo que se vende: cada empresa escoge cómo trabaja su agente.
--
--   config_empresa.crm_agente_modo:
--     apagado        no hace nada (por defecto, todas las empresas)
--     sugerir        no envía nada (la persona usa la sugerencia del botón)
--     auto_limitado  contesta SOLO precio, existencia, horario, ubicación,
--                    envío y saludo; lo demás lo pasa a una persona
--     auto           contesta todo lo que sea seguro; pasa reclamos,
--                    negociación, pagos y lo que no sabe
--   crm_agente_canales: en qué redes actúa (hoy solo instagram/facebook:
--     son las que se envían por Zernio; WhatsApp del espejo no se envía).
--   crm_agente_tope_dia: respuestas automáticas máximas por día.
--   crm_agente_info: horario, envíos, formas de pago… lo que el agente puede
--     decir aparte del inventario. Sin esto NO contesta horario.
--
-- Frenos que no dependen de la IA (crm_agente_puede):
--   • solo el último mensaje del cliente, y solo si nadie contestó después;
--   • si una PERSONA contestó en las últimas 6 h, el agente no se mete;
--   • conversación pausada (metadata.agente_pausado) → nada;
--   • máx. 6 respuestas automáticas por conversación en 24 h;
--   • tope diario de la empresa;
--   • cada mensaje se procesa una sola vez.
-- Lo que manda el agente va como sender_type 'agent' con raw_data.autor =
-- 'agente': los triggers de aprendizaje no lo cuentan como respuesta humana.
-- =====================================================================

-- 1) Configuración por empresa -------------------------------------------
ALTER TABLE public.config_empresa
  ADD COLUMN IF NOT EXISTS crm_agente_modo text NOT NULL DEFAULT 'apagado',
  ADD COLUMN IF NOT EXISTS crm_agente_canales text[] NOT NULL DEFAULT ARRAY['instagram', 'facebook'],
  ADD COLUMN IF NOT EXISTS crm_agente_tope_dia integer NOT NULL DEFAULT 60,
  ADD COLUMN IF NOT EXISTS crm_agente_info text;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'config_empresa_crm_agente_modo_chk') THEN
    ALTER TABLE public.config_empresa ADD CONSTRAINT config_empresa_crm_agente_modo_chk
      CHECK (crm_agente_modo IN ('apagado', 'sugerir', 'auto_limitado', 'auto'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'config_empresa_crm_agente_tope_chk') THEN
    ALTER TABLE public.config_empresa ADD CONSTRAINT config_empresa_crm_agente_tope_chk
      CHECK (crm_agente_tope_dia BETWEEN 0 AND 1000);
  END IF;
END $$;

-- 2) Bitácora: qué hizo el agente con cada mensaje ------------------------
CREATE TABLE IF NOT EXISTS public.crm_agente_acciones (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  conversation_id uuid REFERENCES public.sales_conversations(id) ON DELETE CASCADE,
  message_id      uuid REFERENCES public.sales_messages(id) ON DELETE SET NULL,
  modo            text,
  decision        text NOT NULL CHECK (decision IN ('respondio', 'escalo', 'no_responder', 'omitido', 'error', 'simulacion')),
  intencion       text,
  motivo          text,
  pregunta        text,
  respuesta       text,
  enviado_message_id uuid REFERENCES public.sales_messages(id) ON DELETE SET NULL,
  herramientas    jsonb,
  modelo          text,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_agente_acciones_tenant_idx ON public.crm_agente_acciones (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS crm_agente_acciones_conv_idx ON public.crm_agente_acciones (conversation_id, created_at DESC);
-- Un mensaje se procesa una vez (las simulaciones no tienen mensaje).
CREATE UNIQUE INDEX IF NOT EXISTS crm_agente_acciones_mensaje_uq ON public.crm_agente_acciones (message_id)
  WHERE message_id IS NOT NULL AND decision <> 'simulacion';

ALTER TABLE public.crm_agente_acciones ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS crm_agente_acciones_select ON public.crm_agente_acciones;
CREATE POLICY crm_agente_acciones_select ON public.crm_agente_acciones
  FOR SELECT USING (tenant_id = public.get_user_tenant());
-- Sin políticas de escritura: solo escribe la función (service_role).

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

-- 4) Estado para la pantalla ----------------------------------------------
CREATE OR REPLACE FUNCTION public.crm_agente_estado()
RETURNS json
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT json_build_object(
    'modo', c.crm_agente_modo,
    'canales', c.crm_agente_canales,
    'tope_dia', c.crm_agente_tope_dia,
    'info', c.crm_agente_info,
    'tiene_hermes', EXISTS (SELECT 1 FROM public.hermes_sombra_config h WHERE h.tenant_id = c.tenant_id AND h.activo),
    'canales_conectados', (SELECT COALESCE(json_agg(DISTINCT z.platform), '[]'::json) FROM public.zernio_cuentas z WHERE z.tenant_id = c.tenant_id AND z.activo),
    'hoy', (SELECT json_build_object(
              'respondio', count(*) FILTER (WHERE a.decision = 'respondio'),
              'escalo', count(*) FILTER (WHERE a.decision = 'escalo'),
              'omitido', count(*) FILTER (WHERE a.decision IN ('omitido', 'no_responder')),
              'error', count(*) FILTER (WHERE a.decision = 'error'))
            FROM public.crm_agente_acciones a
           WHERE a.tenant_id = c.tenant_id
             AND a.created_at >= date_trunc('day', now() AT TIME ZONE 'America/Santo_Domingo') AT TIME ZONE 'America/Santo_Domingo')
  )
  FROM public.config_empresa c
  WHERE c.tenant_id = public.get_user_tenant();
$$;
REVOKE EXECUTE ON FUNCTION public.crm_agente_estado() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_agente_estado() TO authenticated;

-- 5) ¿Puede actuar el agente sobre este mensaje? (solo la función) ---------
CREATE OR REPLACE FUNCTION public.crm_agente_puede(p_conversation_id uuid, p_message_id uuid)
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
  IF NOT (v_conv.platform = ANY (v_cfg.crm_agente_canales)) OR v_conv.platform NOT IN ('instagram', 'facebook') THEN
    RETURN json_build_object('actuar', false, 'motivo', 'canal ' || v_conv.platform || ' sin agente', 'silencioso', true);
  END IF;

  SELECT * INTO v_msg FROM public.sales_messages WHERE id = p_message_id AND conversation_id = p_conversation_id;
  IF NOT FOUND OR v_msg.sender_type <> 'user' THEN
    RETURN json_build_object('actuar', false, 'motivo', 'no es un mensaje del cliente', 'silencioso', true);
  END IF;
  IF EXISTS (SELECT 1 FROM public.crm_agente_acciones a WHERE a.message_id = p_message_id AND a.decision <> 'simulacion') THEN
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
REVOKE EXECUTE ON FUNCTION public.crm_agente_puede(uuid, uuid) FROM PUBLIC, anon, authenticated;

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
                        AND n.titulo = left(p_titulo, 120) AND n.created_at > now() - interval '2 hours');
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING '[crm_agente_avisar] %', SQLERRM;
END $$;
REVOKE EXECUTE ON FUNCTION public.crm_agente_avisar(uuid, text, text) FROM PUBLIC, anon, authenticated;

-- 7) Pausar / reanudar el agente en una conversación ------------------------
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
   WHERE id = p_conversation_id AND tenant_id = public.get_user_tenant();
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN RAISE EXCEPTION 'Conversación no encontrada en tu empresa'; END IF;
  RETURN json_build_object('ok', true, 'pausado', p_pausado);
END $$;
REVOKE EXECUTE ON FUNCTION public.crm_agente_pausar(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_agente_pausar(uuid, boolean) TO authenticated;

-- 8) Lo que manda el agente no es "respuesta humana" para el aprendizaje ---
--    (versiones de producción + la salida temprana del agente)
CREATE OR REPLACE FUNCTION public._ia_captura_respuesta_humana()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.sender_type <> 'agent' OR NOT public._ia_sirve_de_ejemplo(NEW.message_text) THEN
    RETURN NEW;
  END IF;
  -- (28/11/2026) Lo que mandó el agente del CRM no enseña: es su propia voz.
  IF COALESCE(NEW.raw_data->>'autor', '') = 'agente' THEN
    RETURN NEW;
  END IF;
  IF public._ia_conversacion_excluida(NEW.conversation_id) THEN
    RETURN NEW;
  END IF;

  UPDATE public.sales_ai_training_logs t
  SET human_reply = btrim(COALESCE(t.human_reply || E'\n', '') || NEW.message_text),
      metadata    = COALESCE(t.metadata, '{}'::jsonb)
                    || jsonb_build_object('respondido_en', now(), 'via', 'trigger_v3')
  WHERE t.id = (
    SELECT t2.id FROM public.sales_ai_training_logs t2
    JOIN public.sales_messages cm ON cm.id = t2.message_id
    WHERE t2.conversation_id = NEW.conversation_id
      AND cm.enviado_en < COALESCE(NEW.enviado_en, NEW.created_at, now())
    ORDER BY cm.enviado_en DESC LIMIT 1
  );

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public._ia_cerrar_sugerencia_con_la_respuesta()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_id    uuid;
  v_bot   text;
BEGIN
  IF NEW.sender_type <> 'agent' OR COALESCE(btrim(NEW.message_text), '') = '' THEN
    RETURN NEW;
  END IF;

  -- La sugerencia viva de esta conversacion: ya redactada y sin resolver.
  -- Si la extension ya la marco (camino Omni), outcome no es NULL y aqui no
  -- se toca: lo que decidio quien estaba mirando manda sobre esta deduccion.
  SELECT t.id, t.bot_reply INTO v_id, v_bot
  FROM public.sales_ai_training_logs t
  WHERE t.conversation_id = NEW.conversation_id
    AND t.bot_reply IS NOT NULL
    AND t.outcome IS NULL
  ORDER BY t.created_at DESC
  LIMIT 1;

  IF v_id IS NULL THEN RETURN NEW; END IF;

  UPDATE public.sales_ai_training_logs
     SET outcome = CASE
                     -- (28/11/2026) La mandó el agente solo: no la "usó" ni la "editó" nadie.
                     WHEN COALESCE(NEW.raw_data->>'autor', '') = 'agente' THEN 'auto'
                     WHEN btrim(NEW.message_text) = btrim(v_bot) THEN 'usada'
                     ELSE 'editada'
                   END
   WHERE id = v_id;

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $function$;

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

  RAISE EXCEPTION 'PRUEBA_OK';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'PRUEBA_OK' THEN RAISE; END IF;
END $prueba$;

SELECT public.registrar_migracion('crm_agente.sql');
