-- =====================================================================
-- Agente del CRM: motos de la empresa hermana + aprender de los audios
-- (29/11/2026)
-- ---------------------------------------------------------------------
-- El dueño: los clientes de Repuestos Morla y de MotoPréstamos Caminero
-- Morla escriben al MISMO WhatsApp. Que el agente vaya aprendiendo a dar
-- los costos y el seguimiento para vender motocicletas.
--
-- 1) config_empresa.crm_motos_tenant_id: la empresa que vende las motos
--    (Morla → MotoPréstamos Caminero Morla). crm_motos_info: condiciones
--    de financiamiento que escribe el dueño (inicial, cuotas, requisitos).
-- 2) mcp_motos_disponibles(): herramienta del MCP. Motos con existencia de
--    esa empresa (modelo, color, año, precio de contado) + las condiciones.
--    Solo LEE (STABLE).
-- 3) Aprendizaje de los audios (zernio-webhook ahora transcribe también
--    los audios que manda la tienda):
--    · la pregunta del cliente: si se guardó "📎 Audio" y luego llega la
--      transcripción, se reemplaza (antes ON CONFLICT DO NOTHING la dejaba).
--    · la respuesta de la persona: la transcripción reemplaza el "📎 Audio"
--      que quedó en human_reply (antes solo se miraba el INSERT).
-- =====================================================================
BEGIN;

ALTER TABLE public.config_empresa
  ADD COLUMN IF NOT EXISTS crm_motos_tenant_id uuid REFERENCES public.tenants(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS crm_motos_info text;

-- Repuestos Morla → MotoPréstamos Caminero Morla.
UPDATE public.config_empresa SET crm_motos_tenant_id = '64b0663a-349f-4c57-a906-0bb66c056e80'
 WHERE tenant_id = '00000000-0000-0000-0000-000000000001' AND crm_motos_tenant_id IS NULL;

CREATE OR REPLACE FUNCTION public.mcp_motos_disponibles(p_texto text DEFAULT NULL, p_limite integer DEFAULT 10)
 RETURNS json
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_t uuid := public.get_user_tenant();
  v_m uuid;
  v_info text;
  v_empresa text;
  v_pal text[];
  v_motos json;
  v_filtro boolean := false;
BEGIN
  IF auth.uid() IS NULL OR v_t IS NULL THEN RAISE EXCEPTION 'Sin empresa activa'; END IF;
  SELECT crm_motos_tenant_id, NULLIF(btrim(COALESCE(crm_motos_info, '')), '') INTO v_m, v_info
    FROM public.config_empresa WHERE tenant_id = v_t;
  -- La propia empresa puede ser la que vende motos (dealer o financiera).
  IF v_m IS NULL AND EXISTS (SELECT 1 FROM public.config_empresa WHERE tenant_id = v_t AND tipo_negocio IN ('dealer', 'financiera')) THEN
    v_m := v_t;
  END IF;
  IF v_m IS NULL THEN
    RETURN json_build_object('motos', '[]'::json, 'nota', 'Esta empresa no vende motocicletas.');
  END IF;
  SELECT nombre INTO v_empresa FROM public.tenants WHERE id = v_m;

  v_pal := ARRAY(SELECT w FROM unnest(regexp_split_to_array(public._sin_tildes(lower(COALESCE(p_texto, ''))), '[^a-z0-9]+')) w
                  WHERE length(w) >= 3 AND w NOT IN ('moto', 'motos', 'motor', 'motores', 'motocicleta', 'motocicletas', 'una', 'las', 'los', 'del', 'que', 'tienen', 'hay', 'cuanto', 'precio'));

  WITH base AS (
    SELECT p.descripcion, ma.nombre AS marca, NULLIF(btrim(COALESCE(p.color, '')), '') AS color, p.anio,
           round(COALESCE(p.precio, 0)) AS precio_contado,
           COALESCE(public.get_stock_actual(p.id), 0) AS existencia,
           public._sin_tildes(lower(concat_ws(' ', p.descripcion, ma.nombre, p.color))) AS texto
      FROM public.productos p
      LEFT JOIN public.marcas ma ON ma.id = p.marca_id AND ma.tenant_id = p.tenant_id
     WHERE p.tenant_id = v_m AND COALESCE(p.activo, true)
  ), con AS (
    SELECT b.*, (SELECT count(*) FROM unnest(v_pal) w WHERE b.texto LIKE '%' || w || '%') AS aciertos
      FROM base b WHERE b.existencia > 0
  )
  SELECT COALESCE(json_agg(json_build_object('descripcion', descripcion, 'marca', marca, 'color', color, 'anio', anio,
                                             'precio_contado', precio_contado, 'disponible', true)
                           ORDER BY aciertos DESC, precio_contado), '[]'::json),
         bool_or(aciertos > 0)
    INTO v_motos, v_filtro
    FROM (SELECT * FROM con
           WHERE cardinality(v_pal) = 0 OR aciertos > 0
              OR NOT EXISTS (SELECT 1 FROM con c2 WHERE c2.aciertos > 0)
           ORDER BY aciertos DESC, precio_contado
           LIMIT LEAST(GREATEST(COALESCE(p_limite, 10), 1), 25)) x;

  RETURN json_build_object(
    'empresa', v_empresa,
    'motos', v_motos,
    'coincide_con_lo_pedido', COALESCE(v_filtro, false) OR cardinality(v_pal) = 0,
    'financiamiento', COALESCE(v_info, 'Sin condiciones escritas: no des inicial ni cuotas, di que se las confirmas.'),
    'nota', 'Precio de contado en pesos. No digas cuántas unidades quedan.');
END $function$;
REVOKE ALL ON FUNCTION public.mcp_motos_disponibles(text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mcp_motos_disponibles(text, integer) TO authenticated;

-- 3a) La pregunta del cliente: la transcripción reemplaza el "📎 Audio".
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
  v_antes text := CASE WHEN TG_OP = 'UPDATE' THEN OLD.message_text END;
BEGIN
  -- Preguntas de clientes que llegan por el espejo o por WhatsApp oficial.
  -- Lo que trae otro webhook ya crea su fila (y con intencion detectada).
  IF NEW.sender_type <> 'user' OR NOT (v_src = 'mirror' OR v_oficial) THEN
    RETURN NEW;
  END IF;

  -- En UPDATE solo interesa la transcripcion de un audio oficial.
  IF TG_OP = 'UPDATE' AND (NOT v_oficial OR v_antes IS NOT DISTINCT FROM NEW.message_text) THEN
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
  ON CONFLICT (tenant_id, message_id) WHERE message_id IS NOT NULL DO UPDATE
    -- (29/11/2026) Llegó la transcripción: reemplaza lo que había ("📎 Audio").
    SET customer_message = EXCLUDED.customer_message
    WHERE v_antes IS NOT NULL AND sales_ai_training_logs.customer_message IS NOT DISTINCT FROM v_antes;

  RETURN NEW;
-- Recoger material para entrenar NUNCA puede tumbar la entrada de un
-- mensaje: si esto falla, el mensaje entra igual y se pierde el ejemplo.
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $function$;

-- 3b) La respuesta de la persona: también cuando su audio se transcribe.
CREATE OR REPLACE FUNCTION public._ia_captura_respuesta_humana()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_antes text := CASE WHEN TG_OP = 'UPDATE' THEN OLD.message_text END;
  v_log uuid;
BEGIN
  IF NEW.sender_type <> 'agent' OR NOT public._ia_sirve_de_ejemplo(NEW.message_text) THEN
    RETURN NEW;
  END IF;
  -- (28/11/2026) Lo que mandó el agente del CRM no enseña: es su propia voz.
  IF COALESCE(NEW.raw_data->>'autor', '') = 'agente' THEN
    RETURN NEW;
  END IF;
  -- (29/11/2026) En UPDATE solo la transcripción de un audio.
  IF TG_OP = 'UPDATE' AND (NEW.message_type <> 'audio' OR v_antes IS NOT DISTINCT FROM NEW.message_text) THEN
    RETURN NEW;
  END IF;
  IF public._ia_conversacion_excluida(NEW.conversation_id) THEN
    RETURN NEW;
  END IF;

  SELECT t2.id INTO v_log
    FROM public.sales_ai_training_logs t2
    JOIN public.sales_messages cm ON cm.id = t2.message_id
   WHERE t2.conversation_id = NEW.conversation_id
     AND cm.enviado_en < COALESCE(NEW.enviado_en, NEW.created_at, now())
   ORDER BY cm.enviado_en DESC LIMIT 1;
  IF v_log IS NULL THEN RETURN NEW; END IF;

  UPDATE public.sales_ai_training_logs t
  SET human_reply = CASE
        -- La transcripción ocupa el lugar del "📎 Audio" que se guardó al entrar.
        WHEN v_antes IS NOT NULL AND position(v_antes IN COALESCE(t.human_reply, '')) > 0
          THEN overlay(t.human_reply PLACING NEW.message_text FROM position(v_antes IN t.human_reply) FOR length(v_antes))
        ELSE btrim(COALESCE(t.human_reply || E'\n', '') || NEW.message_text)
      END,
      metadata    = COALESCE(t.metadata, '{}'::jsonb)
                    || jsonb_build_object('respondido_en', now(), 'via', CASE WHEN TG_OP = 'UPDATE' THEN 'trigger_v3_audio' ELSE 'trigger_v3' END)
  WHERE t.id = v_log;

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $function$;

DROP TRIGGER IF EXISTS trg_ia_captura_respuesta ON public.sales_messages;
CREATE TRIGGER trg_ia_captura_respuesta
  AFTER INSERT OR UPDATE OF message_text ON public.sales_messages
  FOR EACH ROW EXECUTE FUNCTION public._ia_captura_respuesta_humana();

SELECT public.registrar_migracion('crm_agente_motos_y_audios.sql');
COMMIT;
