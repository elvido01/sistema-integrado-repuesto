-- Proyección de la memoria persistente del hilo. No copia mensajes ni usa
-- coincidencias parciales de teléfono. Las bajas y exclusiones se ven al leer.
CREATE OR REPLACE FUNCTION public.crm_memoria_hermes_v2(p_conversation_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $mem$
  WITH permitido AS MATERIALIZED (
    SELECT c.id, c.tenant_id
    FROM public.sales_conversations c
    WHERE c.id = p_conversation_id
      AND c.tenant_id = public.get_user_tenant()
      AND NOT public._ia_conversacion_excluida(c.id)
  ), historial AS (
    SELECT m.id, coalesce(m.enviado_en,m.created_at) AS cuando,
      CASE m.sender_type WHEN 'user' THEN 'cliente' ELSE 'nosotros' END AS quien,
      left(m.message_text, 400) AS texto
    FROM permitido c JOIN public.sales_messages m
      ON m.conversation_id = c.id AND m.tenant_id = c.tenant_id
    WHERE m.sender_type IN ('user','agent')
      AND m.message_type = 'text'
      AND coalesce(m.enviado_en,m.created_at) >= now() - interval '180 days'
      AND coalesce(m.enviado_en,m.created_at) < now() - interval '1 day'
      AND m.message_text IS NOT NULL
      AND NOT public._crm_msg_automatico(m.message_text)
      AND (m.sender_type = 'user' OR m.message_text ~* '(\$|\mpesos\M)')
    ORDER BY cuando DESC,m.id DESC LIMIT 80
  )
  SELECT jsonb_build_object('lineas',coalesce(jsonb_agg(
    jsonb_build_object('cuando',cuando,'quien',quien,'texto',texto)
      ORDER BY cuando,id),'[]'::jsonb))
  FROM historial
$mem$;
REVOKE ALL ON FUNCTION public.crm_memoria_hermes_v2(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_memoria_hermes_v2(uuid) TO authenticated;
