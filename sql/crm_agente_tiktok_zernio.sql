-- =====================================================================
-- Agente del CRM en TikTok por Zernio (29/11/2026)
-- ---------------------------------------------------------------------
-- Zernio maneja los DM de TikTok (cuenta Business, fuera de la UE/UK/CH):
-- solo se contesta a quien escribe primero, hasta 10 mensajes en 48 h.
-- 1) zernio_cuentas acepta 'tiktok'.
-- 2) _red_por_zernio(tenant, red): ¿esa red de la empresa entra por Zernio?
-- 3) omni_mirror_hilo: con TikTok por Zernio, el espejo de la extensión no
--    copia TikTok (mismo criterio que WhatsApp con _whatsapp_por_zernio).
-- 4) crm_agente_puede: TikTok es canal del agente, solo si entró por Zernio.
-- Funciones tomadas de producción el 29/11 y cambiadas solo en lo marcado.
-- =====================================================================
BEGIN;

ALTER TABLE public.zernio_cuentas DROP CONSTRAINT IF EXISTS zernio_cuentas_platform_check;
ALTER TABLE public.zernio_cuentas ADD CONSTRAINT zernio_cuentas_platform_check
  CHECK (platform = ANY (ARRAY['instagram'::text, 'facebook'::text, 'whatsapp'::text, 'tiktok'::text]));

CREATE OR REPLACE FUNCTION public._red_por_zernio(p_tenant uuid, p_red text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.zernio_cuentas z
                  WHERE z.tenant_id = p_tenant AND z.platform = p_red AND z.activo);
$function$;
REVOKE EXECUTE ON FUNCTION public._red_por_zernio(uuid, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.omni_mirror_hilo(p_plataforma text, p_payload jsonb)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant   uuid := public.get_user_tenant();
  v_plat     text := lower(btrim(COALESCE(p_plataforma, '')));
  v_cuenta   text;
  v_thread   text := NULLIF(btrim(p_payload ->> 'thread_id'), '');
  v_user     text := NULLIF(btrim(p_payload ->> 'user_id'), '');
  v_handle   text := NULLIF(btrim(p_payload ->> 'handle'), '');
  v_nombre   text := NULLIF(btrim(p_payload ->> 'nombre'), '');
  -- El nombre DE VERDAD, que puede perfectamente no venir. Se separa del
  -- identificador a proposito: ver el ON CONFLICT de mas abajo.
  v_bueno    text := COALESCE(NULLIF(btrim(p_payload ->> 'nombre'), ''),
                              NULLIF(btrim(p_payload ->> 'handle'), ''));
  v_ext      text;
  v_conv     uuid;
  v_msgs     jsonb := COALESCE(p_payload -> 'messages', '[]'::jsonb);
  m          jsonb;
  v_nuevos   int := 0;
  v_ultimo   text := '';
  v_id       text;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'No se pudo determinar la empresa del usuario';
  END IF;

  -- La plataforma la decide el código, no el payload: una lista cerrada
  -- evita que una llamada suelta escriba un canal inventado.
  IF v_plat NOT IN ('instagram', 'facebook', 'tiktok') THEN
    RAISE EXCEPTION 'Canal no admitido para el espejo: %', p_plataforma;
  END IF;

  -- (29/11/2026) TikTok por ZERNIO: los mensajes entran por zernio-webhook
  -- (y se pueden contestar). El espejo de la extensión no copia nada para no
  -- duplicar las conversaciones.
  IF v_plat = 'tiktok' AND public._red_por_zernio(v_tenant, 'tiktok') THEN
    RETURN json_build_object('ok', true, 'zernio', true, 'nuevos', 0);
  END IF;

  -- Sin con quién ni con qué, no hay nada que espejar.
  IF COALESCE(v_user, v_handle, v_thread) IS NULL OR jsonb_array_length(v_msgs) = 0 THEN
    RETURN json_build_object('ok', false, 'motivo', 'payload incompleto');
  END IF;

  -- La cuenta del negocio en esa red, para armar el id igual que el webhook.
  SELECT external_account_id INTO v_cuenta
  FROM public.social_accounts
  WHERE tenant_id = v_tenant AND platform = v_plat
    AND external_account_id IS NOT NULL
  -- (02/10) SIEMPRE la misma: la conectada y, entre varias, la más nueva.
  -- Sin ORDER BY, con dos filas de TikTok (la manual vieja y la conexión
  -- del 30/09) cada lote podía caer en una distinta y el 30/09 se abrieron
  -- 430 conversaciones repetidas. Ver sql/espejo_tiktok_una_sola_cuenta.sql.
  ORDER BY (status = 'connected') DESC, connected_at DESC NULLS LAST, id
  LIMIT 1;
  v_cuenta := COALESCE(v_cuenta, 'mirror');

  v_ext := v_plat || ':' || v_cuenta || ':' || COALESCE(v_user, v_handle, v_thread);

  -- Preview: el texto del último mensaje del lote.
  SELECT COALESCE(x ->> 'texto', '') INTO v_ultimo
  FROM jsonb_array_elements(v_msgs) x
  ORDER BY COALESCE(x ->> 'ts', '') DESC
  LIMIT 1;

  INSERT INTO public.sales_conversations (
    tenant_id, platform, external_conversation_id,
    customer_name, customer_external_id, status, bot_enabled,
    last_message_preview, metadata
  ) VALUES (
    v_tenant, v_plat, v_ext,
    COALESCE(v_bueno, v_user, v_thread), COALESCE(v_user, v_handle),
    'nuevo', false,
    left(COALESCE(v_ultimo, ''), 180),
    jsonb_build_object('source', 'omni_mirror_' || v_plat, 'handle', v_handle, 'thread_id', v_thread)
  )
  ON CONFLICT (tenant_id, platform, external_conversation_id) DO UPDATE SET
    -- >>> EL NOMBRE SOLO MEJORA <<<
    -- Aquí NO se puede mirar EXCLUDED.customer_name: ese valor nunca viene
    -- vacío, porque cuando no hay nombre lleva el identificador dentro. Con
    -- EXCLUDED, un lote sin nombre le pisaba "Juan Motos" y dejaba la
    -- conversación llamándose "7123456789012345678" — comprobado el
    -- 2026-08-19 con una prueba en producción y ROLLBACK. Venía heredado
    -- del espejo de Instagram.
    --
    -- En TikTok esto pasa TODO el rato, no de vez en cuando: los mensajes
    -- llegan en binario y los nombres en otra respuesta aparte, así que hay
    -- lotes enteros sin nombre. Por eso se mira v_bueno, que es el nombre
    -- de verdad y vale NULL cuando no lo hay.
    customer_name        = COALESCE(v_bueno, public.sales_conversations.customer_name),
    customer_external_id = COALESCE(public.sales_conversations.customer_external_id, EXCLUDED.customer_external_id),
    -- La vista previa NO se toca aquí. La pone el disparador de cada
    -- mensaje, que es el único que sabe cuál es el más nuevo. Poniéndola
    -- aquí, subir a leer la historia de marzo dejaba la lista de
    -- conversaciones enseñando textos de hace medio año — comprobado el
    -- 2026-08-19 con una prueba en producción y ROLLBACK.
    metadata             = public.sales_conversations.metadata || EXCLUDED.metadata
  RETURNING id INTO v_conv;

  IF v_conv IS NULL THEN
    SELECT id INTO v_conv FROM public.sales_conversations
    WHERE tenant_id = v_tenant AND platform = v_plat AND external_conversation_id = v_ext;
  END IF;

  FOR m IN SELECT * FROM jsonb_array_elements(v_msgs) LOOP
    -- El id real que manda la red. Si no viniera, se arma uno
    -- determinístico para que releer el hilo no duplique.
    v_id := NULLIF(btrim(m ->> 'id'), '');
    IF v_id IS NULL THEN
      v_id := 'mirror:' || md5(v_ext || COALESCE(m ->> 'ts', '') || COALESCE(m ->> 'texto', ''));
    END IF;

    INSERT INTO public.sales_messages (
      tenant_id, conversation_id, platform, sender_type, message_type,
      message_text, media_url, external_message_id, status, raw_data
    ) VALUES (
      v_tenant, v_conv, v_plat,
      CASE WHEN COALESCE(m ->> 'de', 'user') = 'agent' THEN 'agent' ELSE 'user' END,
      COALESCE(NULLIF(m ->> 'tipo', ''), 'text'),
      COALESCE(m ->> 'texto', ''),
      CASE WHEN m ->> 'media_url' LIKE 'http%' THEN m ->> 'media_url' END,
      v_id,
      CASE WHEN COALESCE(m ->> 'de', 'user') = 'agent' THEN 'sent' ELSE 'received' END,
      jsonb_build_object('source', 'mirror', 'ts', m ->> 'ts')
    )
    ON CONFLICT (tenant_id, platform, external_message_id) DO UPDATE SET
      media_url    = COALESCE(
        CASE WHEN EXCLUDED.media_url LIKE 'http%' THEN EXCLUDED.media_url END,
        CASE WHEN sales_messages.media_url LIKE 'http%' THEN sales_messages.media_url END);

    IF FOUND THEN v_nuevos := v_nuevos + 1; END IF;
  END LOOP;

  RETURN json_build_object(
    'ok', true,
    'canal', v_plat,
    'conversacion', v_conv,
    'external_id', v_ext,
    'recibidos', jsonb_array_length(v_msgs),
    'nuevos', v_nuevos
  );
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

-- Prueba: sin TikTok en Zernio todavía, el espejo sigue igual y la función compila.
DO $prueba$
BEGIN
  IF public._red_por_zernio('00000000-0000-0000-0000-000000000001', 'tiktok') THEN
    RAISE NOTICE 'Morla ya tiene TikTok por Zernio: el espejo de TikTok queda apagado';
  END IF;
  IF NOT public._red_por_zernio('00000000-0000-0000-0000-000000000001', 'whatsapp') THEN
    RAISE EXCEPTION 'Morla debería tener WhatsApp por Zernio';
  END IF;
END $prueba$;

SELECT public.registrar_migracion('crm_agente_tiktok_zernio.sql');
COMMIT;
