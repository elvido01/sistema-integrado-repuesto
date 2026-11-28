-- =====================================================================
-- WhatsApp por ZERNIO: el espejo se aparta y Hermes aprende de ahí (28/11/2026)
-- =====================================================================
-- El número de la tienda entra por Zernio (coexistencia). Igual que con el
-- WhatsApp oficial (whatsapp_oficial_aprende_y_apaga_espejo.sql), el espejo
-- de la extensión deja de copiar WhatsApp en esa empresa: omni_mirror_whatsapp
-- y omni_registrar_sin_leer responden sin insertar (oficial/zernio=true).
-- Instagram y TikTok del espejo no cambian.
-- La captura de preguntas para Hermes (sombra/sugerencias) ahora también toma
-- lo que el cliente escribe por Zernio (solo mensajes de la última hora).
-- Base: definiciones VIVAS de producción leídas el 28/11.
-- =====================================================================

CREATE OR REPLACE FUNCTION public._whatsapp_por_zernio(p_tenant uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (SELECT 1 FROM public.zernio_cuentas z
                  WHERE z.tenant_id = p_tenant AND z.platform = 'whatsapp' AND z.activo);
$$;
REVOKE EXECUTE ON FUNCTION public._whatsapp_por_zernio(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.omni_mirror_whatsapp(p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant     uuid := public.get_user_tenant();
  v_ext_conv   text := NULLIF(trim(p_payload->>'external_conversation_id'), '');
  v_phone      text := NULLIF(regexp_replace(COALESCE(p_payload->>'phone',''), '\D', '', 'g'), '');
  v_name       text := NULLIF(trim(p_payload->>'name'), '');
  v_conv_id    uuid;
  v_msg        jsonb;
  v_sender     text;
  v_ts         timestamptz;
  v_rowc       int;
  v_inserted   int := 0;
  v_fotos      int := 0;
  v_last_ts        timestamptz := NULL;
  v_last_preview   text := NULL;
  v_last_user_ts   timestamptz := NULL;
  v_last_agent_ts  timestamptz := NULL;
BEGIN
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'No se pudo determinar el tenant'; END IF;
  IF v_ext_conv IS NULL THEN RAISE EXCEPTION 'external_conversation_id requerido'; END IF;

  -- (19/11/2026) WhatsApp conectado oficialmente: ya entra todo por Meta.
  -- Copiarlo tambien desde la pestana lo duplicaria con otra clave.
  IF EXISTS (SELECT 1 FROM public.whatsapp_conexiones w
              WHERE w.tenant_id = v_tenant AND w.estado <> 'desconectado') THEN
    RETURN jsonb_build_object('ok', true, 'oficial', true, 'insertados', 0);
  END IF;

  -- (28/11/2026) WhatsApp de la empresa conectado por ZERNIO (coexistencia):
  -- también entra todo por ahí; copiarlo desde la pestaña lo duplicaría.
  IF public._whatsapp_por_zernio(v_tenant) THEN
    RETURN jsonb_build_object('ok', true, 'oficial', true, 'zernio', true, 'insertados', 0);
  END IF;

  -- (14/10/2026) Chats que el dueño marcó "No copiar" (personales): no entran.
  IF EXISTS (SELECT 1 FROM public.omni_chats_excluidos x
              WHERE x.tenant_id = v_tenant
                AND x.clave IN (v_ext_conv, NULLIF(trim(p_payload->>'name_key'), ''),
                                CASE WHEN v_phone IS NOT NULL THEN 'whatsapp:' || v_phone END)) THEN
    RETURN jsonb_build_object('ok', true, 'excluido', true, 'insertados', 0);
  END IF;

  INSERT INTO public.sales_conversations (
    tenant_id, platform, external_conversation_id, customer_name, customer_phone,
    status, bot_enabled, metadata
  ) VALUES (
    v_tenant, 'whatsapp', v_ext_conv, COALESCE(v_name, v_phone, v_ext_conv), v_phone,
    'nuevo', false, jsonb_build_object('source', 'motoflow_omni_extension_mirror')
  )
  ON CONFLICT (tenant_id, platform, external_conversation_id)
  DO UPDATE SET
    customer_name  = COALESCE(EXCLUDED.customer_name, sales_conversations.customer_name),
    customer_phone = COALESCE(EXCLUDED.customer_phone, sales_conversations.customer_phone),
    updated_at     = now()
  RETURNING id INTO v_conv_id;

  FOR v_msg IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'messages', '[]'::jsonb))
  LOOP
    CONTINUE WHEN NULLIF(trim(v_msg->>'external_message_id'), '') IS NULL;
    v_sender := CASE WHEN (v_msg->>'direction') = 'out' THEN 'agent' ELSE 'user' END;
    v_ts     := COALESCE(NULLIF(v_msg->>'ts','')::timestamptz, now());
    IF NULLIF(v_msg->>'media_url','') IS NOT NULL THEN v_fotos := v_fotos + 1; END IF;

    INSERT INTO public.sales_messages (
      tenant_id, conversation_id, platform, sender_type, message_type,
      message_text, media_url, external_message_id, status, raw_data, created_at
    ) VALUES (
      v_tenant, v_conv_id, 'whatsapp', v_sender,
      COALESCE(NULLIF(v_msg->>'message_type',''), 'text'),
      COALESCE(v_msg->>'text',''), NULLIF(v_msg->>'media_url',''),
      v_msg->>'external_message_id',
      CASE WHEN v_sender = 'agent' THEN 'sent' ELSE 'received' END,
      jsonb_build_object('source', 'mirror', 'pre', v_msg->>'pre'),
      v_ts
    )
    ON CONFLICT (tenant_id, platform, external_message_id) DO UPDATE SET
      sender_type  = EXCLUDED.sender_type,
      status       = EXCLUDED.status,
      message_type = EXCLUDED.message_type,
      message_text = CASE WHEN COALESCE(EXCLUDED.message_text,'') <> ''
                          THEN EXCLUDED.message_text ELSE sales_messages.message_text END,
      -- La foto puede llegar en una vuelta posterior (WhatsApp la descarga
      -- despues de pintar la fila). Nunca se BORRA una que ya estaba.
      media_url    = COALESCE(EXCLUDED.media_url, sales_messages.media_url);

    GET DIAGNOSTICS v_rowc = ROW_COUNT;
    IF v_rowc > 0 THEN v_inserted := v_inserted + 1; END IF;

    IF v_last_ts IS NULL OR v_ts >= v_last_ts THEN
      v_last_ts := v_ts;
      v_last_preview := left(COALESCE(NULLIF(v_msg->>'text',''),
        CASE WHEN COALESCE(v_msg->>'message_type','text') <> 'text'
             THEN '['||(v_msg->>'message_type')||']' ELSE '' END), 180);
    END IF;
    IF v_sender = 'user'  AND (v_last_user_ts  IS NULL OR v_ts >= v_last_user_ts)  THEN v_last_user_ts  := v_ts; END IF;
    IF v_sender = 'agent' AND (v_last_agent_ts IS NULL OR v_ts >= v_last_agent_ts) THEN v_last_agent_ts := v_ts; END IF;
  END LOOP;

  UPDATE public.sales_conversations SET
    last_message_at       = GREATEST(last_message_at, v_last_ts),
    last_user_message_at  = GREATEST(last_user_message_at, v_last_user_ts),
    last_agent_message_at = GREATEST(last_agent_message_at, v_last_agent_ts),
    last_message_preview  = COALESCE(v_last_preview, last_message_preview),
    updated_at            = now()
  WHERE id = v_conv_id;

  RETURN jsonb_build_object('ok', true, 'conversation_id', v_conv_id,
                            'mensajes', v_inserted, 'fotos', v_fotos);
END $function$;

CREATE OR REPLACE FUNCTION public.omni_registrar_sin_leer(p_chats jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant();
  c        record;
  v_ts     timestamptz;
  v_n      int := 0;
  v_excl   int := 0;
BEGIN
  IF v_tenant IS NULL OR auth.uid() IS NULL THEN RETURN jsonb_build_object('ok', false); END IF;
  IF jsonb_typeof(p_chats) <> 'array' THEN RETURN jsonb_build_object('ok', false); END IF;
  -- (28/11/2026) Con el WhatsApp conectado por Zernio los chats ya entran con
  -- sus mensajes: registrar los no leídos del espejo crearía duplicados.
  IF public._whatsapp_por_zernio(v_tenant) THEN
    RETURN jsonb_build_object('ok', true, 'registrados', 0, 'excluidos', 0, 'zernio', true);
  END IF;

  FOR c IN
    SELECT nullif(trim(x.external_conversation_id), '') ext, nullif(trim(x.name_key), '') nk,
           nullif(regexp_replace(coalesce(x.phone, ''), '\D', '', 'g'), '') phone,
           left(nullif(trim(x.nombre), ''), 120) nombre, x.cantidad, left(x.preview, 180) preview, x.t
      FROM jsonb_to_recordset(p_chats) AS x(external_conversation_id text, name_key text, phone text,
                                            nombre text, cantidad int, preview text, t bigint)
     LIMIT 50
  LOOP
    CONTINUE WHEN c.ext IS NULL OR c.ext !~ '^whatsapp:';
    IF EXISTS (SELECT 1 FROM public.omni_chats_excluidos e
                WHERE e.tenant_id = v_tenant
                  AND e.clave IN (c.ext, c.nk, CASE WHEN c.phone IS NOT NULL THEN 'whatsapp:' || c.phone END)) THEN
      v_excl := v_excl + 1;
      CONTINUE;
    END IF;

    -- Hora del último mensaje según WhatsApp; nunca en el futuro.
    v_ts := least(coalesce(to_timestamp(c.t), now()), now());

    INSERT INTO public.sales_conversations AS s (
      tenant_id, platform, external_conversation_id, customer_name, customer_phone,
      status, bot_enabled, last_message_at, last_user_message_at, last_message_preview, metadata
    ) VALUES (
      v_tenant, 'whatsapp', c.ext, coalesce(c.nombre, c.phone, c.ext), c.phone,
      'nuevo', false, v_ts, v_ts, c.preview,
      jsonb_build_object('source', 'motoflow_omni_sin_leer', 'sin_leer', c.cantidad)
    )
    ON CONFLICT (tenant_id, platform, external_conversation_id) DO UPDATE SET
      customer_name        = coalesce(s.customer_name, EXCLUDED.customer_name),
      customer_phone       = coalesce(s.customer_phone, EXCLUDED.customer_phone),
      last_message_at      = greatest(s.last_message_at, EXCLUDED.last_message_at),
      last_user_message_at = greatest(s.last_user_message_at, EXCLUDED.last_user_message_at),
      last_message_preview = CASE WHEN EXCLUDED.last_message_at >= coalesce(s.last_message_at, '-infinity')
                                  THEN coalesce(EXCLUDED.last_message_preview, s.last_message_preview)
                                  ELSE s.last_message_preview END,
      metadata             = coalesce(s.metadata, '{}'::jsonb) || jsonb_build_object('sin_leer', c.cantidad),
      updated_at           = now();
    v_n := v_n + 1;
  END LOOP;

  RETURN jsonb_build_object('ok', true, 'registrados', v_n, 'excluidos', v_excl);
END
$function$;

CREATE OR REPLACE FUNCTION public._ia_captura_pregunta_espejo()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_src text := COALESCE(NEW.raw_data ->> 'source', '');
  -- (28/11/2026) + lo que el cliente escribe por ZERNIO (WhatsApp de la tienda,
  -- Instagram, Messenger), solo si es reciente: el historial que Zernio repasa
  -- al reconectar llega desordenado y emparejaría mal.
  v_oficial boolean := (v_src = 'whatsapp_oficial' AND COALESCE(NEW.raw_data ->> 'origen', '') = 'cliente')
                    OR (v_src = 'zernio' AND COALESCE(NEW.created_at, now()) > now() - interval '1 hour');
BEGIN
  -- Preguntas de clientes que llegan por el espejo o por WhatsApp oficial.
  -- Lo que trae otro webhook ya crea su fila (y con intencion detectada).
  IF NEW.sender_type <> 'user' OR NOT (v_src = 'mirror' OR v_oficial) THEN
    RETURN NEW;
  END IF;

  -- En UPDATE solo interesa la transcripcion de un audio oficial.
  IF TG_OP = 'UPDATE' AND (NOT v_oficial OR OLD.message_text IS NOT DISTINCT FROM NEW.message_text) THEN
    RETURN NEW;
  END IF;

  -- Los mismos dos filtros que usa la captura de la respuesta, para que la
  -- basura no entre por un lado si se limpia por el otro: adjuntos sin
  -- contenido, el saludo del bot, los "ok" sueltos; y los contactos que el
  -- dueno excluyo a mano.
  IF NOT public._ia_sirve_de_ejemplo(NEW.message_text)
     OR public._ia_conversacion_excluida(NEW.conversation_id) THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.sales_ai_training_logs (
    tenant_id, conversation_id, message_id, platform, customer_message, metadata, created_at
  ) VALUES (
    NEW.tenant_id, NEW.conversation_id, NEW.id, NEW.platform, NEW.message_text,
    jsonb_build_object('source', CASE WHEN v_src = 'zernio' THEN 'trigger_zernio' WHEN v_oficial THEN 'trigger_whatsapp_oficial' ELSE 'trigger_espejo' END),
    COALESCE(NEW.enviado_en, NEW.created_at, now())
  )
  ON CONFLICT (tenant_id, message_id) WHERE message_id IS NOT NULL DO NOTHING;

  RETURN NEW;
-- Recoger material para entrenar NUNCA puede tumbar la entrada de un
-- mensaje: si esto falla, el mensaje entra igual y se pierde el ejemplo.
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $function$;

-- PRUEBA: en Morla (WhatsApp por Zernio) el espejo no inserta nada (se deshace).
DO $prueba$
DECLARE r jsonb;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', '0d59f35c-0ec9-49b1-b413-1dc9a167bbce', 'role', 'authenticated')::text, true);
  IF NOT public._whatsapp_por_zernio('00000000-0000-0000-0000-000000000001') THEN RAISE EXCEPTION 'Morla debería tener WhatsApp por Zernio'; END IF;
  r := public.omni_mirror_whatsapp(jsonb_build_object('external_conversation_id', 'whatsapp:18090000000', 'phone', '18090000000', 'name', 'PRUEBA ESPEJO', 'messages', '[]'::jsonb));
  IF COALESCE((r->>'zernio')::boolean, false) IS NOT TRUE THEN RAISE EXCEPTION 'el espejo no se apartó: %', r; END IF;
  RAISE EXCEPTION 'PRUEBA_OK';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'PRUEBA_OK' THEN RAISE; END IF;
END $prueba$;

SELECT public.registrar_migracion('whatsapp_zernio_apaga_espejo.sql');
