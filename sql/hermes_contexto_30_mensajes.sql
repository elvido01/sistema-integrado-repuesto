-- (30/11/2026) El agente y Hermes leen hasta 30 mensajes de la conversación (antes
-- 10): con 10 perdían de vista qué pieza pidió el cliente. Función tomada de
-- producción; solo cambia el historial.
BEGIN;
CREATE OR REPLACE FUNCTION public.hermes_contexto_sugerencia(p_conversation_id uuid, p_hasta_message uuid DEFAULT NULL::uuid)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant   uuid := public.get_user_tenant();
  v_conv     record;
  v_msg      record;
  v_palabras text[];
  v_prods    json;
  v_hist     json;
  v_ejem     json;
  v_fotos    json;
  v_empresa  text;
  v_consulta text;
  -- (22/11/2026) Modo sombra: todo se corta en la pregunta. Orden real =
  -- (hora de WhatsApp, hora de copia): el histórico trae la hora al minuto y
  -- la respuesta de la tienda puede tener la MISMA hora que la pregunta.
  v_hasta    timestamptz;
  v_hasta_c  timestamptz;
BEGIN
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'No se pudo determinar la empresa'; END IF;

  SELECT * INTO v_conv FROM public.sales_conversations
  WHERE id = p_conversation_id AND tenant_id = v_tenant;
  IF v_conv.id IS NULL THEN RAISE EXCEPTION 'Conversación no encontrada'; END IF;

  IF p_hasta_message IS NOT NULL THEN
    SELECT * INTO v_msg FROM public.sales_messages
    WHERE id = p_hasta_message AND conversation_id = p_conversation_id AND sender_type = 'user';
    IF v_msg.id IS NULL THEN RAISE EXCEPTION 'Ese mensaje no es una pregunta de esta conversación'; END IF;
    v_hasta   := COALESCE(v_msg.enviado_en, v_msg.created_at);
    v_hasta_c := v_msg.created_at;
  ELSE
    -- La última pregunta del cliente. Ahora una FOTO también es una pregunta:
    -- "¿tienen esto?" dicho sin escribir. Antes esta linea exigia texto y la
    -- foto no contaba, asi que se contestaba el ultimo "Buenas" o el mensaje
    -- de la vispera.
    SELECT * INTO v_msg FROM public.sales_messages
    WHERE conversation_id = p_conversation_id AND sender_type = 'user'
      AND (COALESCE(btrim(message_text), '') <> '' OR media_url IS NOT NULL)
    ORDER BY COALESCE(enviado_en, created_at) DESC
    LIMIT 1;
  END IF;

  IF v_msg.id IS NULL THEN
    RETURN json_build_object('ok', false, 'motivo', 'La conversación no tiene ninguna pregunta del cliente');
  END IF;

  SELECT nombre INTO v_empresa FROM public.config_empresa WHERE tenant_id = v_tenant;

  -- Las últimas líneas. Los adjuntos entran marcados: sin ellos, "mira esta"
  -- seguido de una foto se leia como una frase suelta sin sentido.
  SELECT COALESCE(json_agg(json_build_object('quien', x.quien, 'texto', x.texto, 'cuando', x.cuando) ORDER BY x.cuando, x.copiado), '[]'::json) INTO v_hist
  FROM (
    SELECT CASE WHEN sender_type = 'user' THEN 'cliente' ELSE 'nosotros' END AS quien,
           COALESCE(NULLIF(left(message_text, 300), ''),
                    CASE message_type
                      WHEN 'image'    THEN '[mandó una foto]'
                      WHEN 'audio'    THEN '[mandó un audio]'
                      WHEN 'video'    THEN '[mandó un video]'
                      WHEN 'document' THEN '[mandó un documento]'
                      WHEN 'sticker'  THEN '[mandó un sticker]'
                      ELSE '[adjunto]'
                    END) AS texto,
           COALESCE(enviado_en, created_at) AS cuando, created_at AS copiado,
           row_number() OVER (ORDER BY COALESCE(enviado_en, created_at) DESC, created_at DESC) AS rn
    FROM public.sales_messages
    WHERE conversation_id = p_conversation_id
      AND (COALESCE(btrim(message_text), '') <> '' OR message_type <> 'text')
      AND (v_hasta IS NULL OR (COALESCE(enviado_en, created_at), created_at) <= (v_hasta, v_hasta_c))
    ORDER BY COALESCE(enviado_en, created_at) DESC, created_at DESC
    LIMIT 30
  ) x
  -- (30/11/2026) Los 10 últimos siempre; hasta 30 si son de estos 3 días. Con 10,
  -- un cliente que pedía un asiento y siguió conversando dejaba fuera el asiento.
  WHERE x.rn <= 10
     OR x.cuando > COALESCE(v_hasta, COALESCE(v_msg.enviado_en, v_msg.created_at)) - interval '3 days';

  -- ---- LAS FOTOS QUE SE PUEDEN MIRAR ----
  -- Solo las del CLIENTE, solo las que de verdad tienen archivo y solo las
  -- ultimas: mandarle tres imagenes al modelo cuesta y confunde. Se limita a
  -- las 2 mas recientes de las ultimas 24 horas — una foto de hace una
  -- semana es de otra consulta.
  SELECT COALESCE(json_agg(f ORDER BY f.cuando DESC), '[]'::json) INTO v_fotos
  FROM (
    SELECT media_url AS url, COALESCE(enviado_en, created_at) AS cuando,
           NULLIF(btrim(message_text), '') AS pie
    FROM public.sales_messages
    WHERE conversation_id = p_conversation_id
      AND sender_type = 'user'
      AND message_type = 'image'
      AND media_url IS NOT NULL
      AND COALESCE(enviado_en, created_at) > COALESCE(v_hasta, now()) - interval '24 hours'
      AND (v_hasta IS NULL OR (COALESCE(enviado_en, created_at), created_at) <= (v_hasta, v_hasta_c))
    ORDER BY COALESCE(enviado_en, created_at) DESC
    LIMIT 2
  ) f;

  -- ---- LAS PIEZAS ----
  v_palabras := public._hermes_palabras(v_msg.message_text);

  IF array_length(v_palabras, 1) > 0 THEN
    SELECT COALESCE(json_agg(y), '[]'::json) INTO v_prods
    FROM (
      SELECT p.codigo,
             p.descripcion,
             round(COALESCE(p.precio, 0), 2) AS precio,
             COALESCE(public.get_stock_actual(p.id), 0) AS existencia,
             (SELECT COUNT(*) FROM unnest(v_palabras) w
               WHERE p.descripcion ILIKE '%' || w || '%'
                  OR COALESCE(p.codigo, '') ILIKE '%' || w || '%') AS aciertos
      FROM public.productos p
      WHERE p.tenant_id = v_tenant
        AND COALESCE(p.activo, true) = true
        AND EXISTS (
          SELECT 1 FROM unnest(v_palabras) w
          WHERE p.descripcion ILIKE '%' || w || '%'
             OR COALESCE(p.codigo, '') ILIKE '%' || w || '%'
        )
      ORDER BY aciertos DESC,
               COALESCE(public.get_stock_actual(p.id), 0) DESC,
               p.descripcion
      LIMIT 8
    ) y;
  ELSE
    v_prods := '[]'::json;
  END IF;

  -- ---- EL TONO ----
  -- (24/11/2026) Ejemplos PARECIDOS a lo que pregunta el cliente, no al azar:
  -- si pregunta por una goma, ve como contesto la tienda sobre gomas. El
  -- parecido sale de lo que dijo el cliente en sus ultimos mensajes (pg_trgm)
  -- mas un punto por cada palabra de la busqueda que aparezca. Fuera los
  -- mensajes automaticos ("Gracias por comunicarte..."): se copiarian.
  -- En sombra, nunca ejemplos de ESTA conversacion ni posteriores a la pregunta.
  SELECT left(string_agg(x.message_text, ' '), 400) INTO v_consulta
  FROM (
    SELECT m.message_text FROM public.sales_messages m
    WHERE m.conversation_id = p_conversation_id AND m.sender_type = 'user'
      AND NULLIF(btrim(m.message_text), '') IS NOT NULL
      AND (COALESCE(m.enviado_en, m.created_at), m.created_at)
          <= (COALESCE(v_msg.enviado_en, v_msg.created_at), v_msg.created_at)
    ORDER BY COALESCE(m.enviado_en, m.created_at) DESC, m.created_at DESC
    LIMIT 3
  ) x;
  v_consulta := lower(COALESCE(v_consulta, ''));

  SELECT COALESCE(json_agg(json_build_object('pregunta', z.pregunta, 'respuesta', z.respuesta)), '[]'::json) INTO v_ejem
  FROM (
    SELECT left(t.customer_message, 160) AS pregunta,
           left(t.human_reply, 220)      AS respuesta
    FROM public.sales_ai_training_logs t
    WHERE t.tenant_id = v_tenant
      AND t.human_reply IS NOT NULL
      AND length(t.human_reply) BETWEEN 8 AND 220
      AND t.human_reply !~* '(gracias por (comunicarte|tu mensaje|su mensaje|escribir)|no podemos responder|en este momento no estamos)'
      AND t.customer_message ~* '(precio|cu[aá]nto|tiene|hay |disponib|sirve|compatib|modelo|goma|filtro|aceite|buj[ií]a|cadena|pastilla|bater|kit|cilindro|parrilla|reten|corona|pi[ñn]on)'
      AND (p_hasta_message IS NULL OR (t.conversation_id IS DISTINCT FROM p_conversation_id AND t.created_at < v_hasta_c))
    ORDER BY public.similarity(lower(t.customer_message), v_consulta)
             + 0.15 * (SELECT count(*) FROM unnest(COALESCE(v_palabras, '{}'::text[])) w
                        WHERE t.customer_message ILIKE '%' || w || '%') DESC,
             t.created_at DESC
    LIMIT 6
  ) z;

  RETURN json_build_object(
    'ok', true,
    'empresa', v_empresa,
    'canal', v_conv.platform,
    'cliente', COALESCE(v_conv.customer_name, 'el cliente'),
    'message_id', v_msg.id,
    'pregunta', COALESCE(NULLIF(btrim(v_msg.message_text), ''),
                         CASE WHEN v_msg.media_url IS NOT NULL
                              THEN '(el cliente mandó una foto, sin escribir nada)'
                              ELSE '' END),
    -- Que la pantalla sepa si hubo foto aunque no se haya podido guardar:
    -- decir "no la veo" es infinitamente mejor que inventar.
    'hubo_foto', (v_msg.message_type = 'image'),
    'fotos', v_fotos,
    'historial', v_hist,
    'busqueda', v_palabras,
    'productos', v_prods,
    'ejemplos', v_ejem
  );
END $function$;
SELECT public.registrar_migracion('hermes_contexto_30_mensajes.sql');
COMMIT;
