-- ============================================================
-- AGENTE DEL CRM: DE NOCHE AVISA, Y NADIE SE QUEDA SIN RESPUESTA
-- ============================================================
-- (01/12/2026) Reginald escribió a las 8:42 pm por una careta y llevaba 12 horas
-- sin respuesta; Yordanii ("quiero el de alante y el de atrás"), 18.
--   * crm_agente_horario: a qué hora abre y cierra cada día (0 = domingo). Vacío
--     = la empresa no usa ni el aviso de cerrado ni el de sin respuesta.
--   * crm_agente_fuera_de_horario: el texto para el cliente, una vez cada 12 h.
--   * crm_sin_respuesta_avisar (cada 15 min, con la tienda abierta): a las 2 h sin
--     contestar le avisa al dueño. Lo de la noche sale al abrir.
-- El cron está en crm_sin_respuesta_cron.sql (va al publicar). Idempotente.
-- ============================================================

ALTER TABLE public.config_empresa ADD COLUMN IF NOT EXISTS crm_agente_horario jsonb;

UPDATE public.config_empresa
   SET crm_agente_horario = '{"1":["08:00","19:00"],"2":["08:00","19:00"],"3":["08:00","19:00"],"4":["08:00","19:00"],"5":["08:00","19:00"],"6":["08:00","19:00"],"0":["08:00","13:00"]}'::jsonb
 WHERE tenant_id = '00000000-0000-0000-0000-000000000001' AND crm_agente_horario IS NULL;

-- ¿Está abierta? ¿Cuándo abre? (hora de aquí)
CREATE OR REPLACE FUNCTION public._crm_horario(p_tenant uuid, p_ahora timestamptz DEFAULT now())
RETURNS json
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_h   jsonb;
  v_loc timestamp := p_ahora AT TIME ZONE 'America/Santo_Domingo';
  v_dia jsonb;
  v_abre time;
  i     int;
BEGIN
  SELECT crm_agente_horario INTO v_h FROM public.config_empresa WHERE tenant_id = p_tenant;
  IF v_h IS NULL OR jsonb_typeof(v_h) <> 'object' THEN RETURN NULL; END IF;
  v_dia := v_h -> extract(dow FROM v_loc)::int::text;
  IF jsonb_typeof(v_dia) = 'array' AND v_loc::time >= (v_dia ->> 0)::time AND v_loc::time < (v_dia ->> 1)::time THEN
    RETURN json_build_object('abierta', true);
  END IF;
  FOR i IN 0..7 LOOP
    v_dia := v_h -> extract(dow FROM v_loc + make_interval(days => i))::int::text;
    CONTINUE WHEN jsonb_typeof(v_dia) IS DISTINCT FROM 'array';
    v_abre := (v_dia ->> 0)::time;
    CONTINUE WHEN i = 0 AND v_loc::time >= v_abre;
    RETURN json_build_object('abierta', false, 'abre',
      CASE i WHEN 0 THEN 'hoy' WHEN 1 THEN 'mañana'
        ELSE 'el ' || (ARRAY['domingo','lunes','martes','miércoles','jueves','viernes','sábado'])[extract(dow FROM v_loc + make_interval(days => i))::int + 1] END
      || ' a las ' || to_char(v_abre, 'FMHH12:MI') || CASE WHEN v_abre < TIME '12:00' THEN ' a.m.' ELSE ' p.m.' END);
  END LOOP;
  RETURN NULL;
END $function$;

REVOKE ALL ON FUNCTION public._crm_horario(uuid, timestamptz) FROM PUBLIC, anon, authenticated;

-- El aviso de cerrado es automático: no cuenta como "ya se le contestó".
CREATE OR REPLACE FUNCTION public._crm_msg_automatico(p_texto text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $function$
  SELECT COALESCE(p_texto, '') ~* '^\s*(gracias por comunicarte con|gracias por tu mensaje\. en este momento|se aceptó la solicitud de envío de mensajes|gracias por escribirnos\. ahora estamos cerrados)'
$function$;

CREATE OR REPLACE FUNCTION public.crm_agente_fuera_de_horario(p_conversation_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_t uuid; h json;
BEGIN
  SELECT tenant_id INTO v_t FROM public.sales_conversations WHERE id = p_conversation_id;
  IF v_t IS NULL OR public._ia_conversacion_excluida(p_conversation_id) THEN RETURN NULL; END IF;
  h := public._crm_horario(v_t);
  IF h IS NULL OR (h ->> 'abierta')::boolean OR h ->> 'abre' IS NULL THEN RETURN NULL; END IF;
  IF EXISTS (SELECT 1 FROM public.sales_messages m
              WHERE m.conversation_id = p_conversation_id AND m.sender_type = 'agent'
                AND m.raw_data ->> 'tipo' = 'fuera_de_horario' AND m.created_at > now() - interval '12 hours') THEN
    RETURN NULL;
  END IF;
  RETURN 'Gracias por escribirnos. Ahora estamos cerrados; ' || (h ->> 'abre')
    || ' te contestamos. Si quieres, déjanos dicho la pieza y el modelo de la moto para irlo buscando.';
END $function$;

REVOKE ALL ON FUNCTION public.crm_agente_fuera_de_horario(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crm_agente_fuera_de_horario(uuid) TO service_role;

CREATE TABLE IF NOT EXISTS public.crm_sin_respuesta_avisos (
  conversation_id uuid NOT NULL REFERENCES public.sales_conversations(id) ON DELETE CASCADE,
  mensaje_id      uuid NOT NULL,
  avisado_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, mensaje_id)
);
ALTER TABLE public.crm_sin_respuesta_avisos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.crm_sin_respuesta_avisos FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.crm_sin_respuesta_avisar(p_limite integer DEFAULT 12)
RETURNS integer
LANGUAGE plpgsql
VOLATILE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE r record; n int := 0; v_h numeric;
BEGIN
  FOR r IN
    SELECT c.id, c.platform, COALESCE(NULLIF(btrim(c.customer_name), ''), c.customer_phone, 'un cliente') AS cliente,
           u.id AS msg, u.cuando, u.texto, u.tipo
      FROM public.sales_conversations c
      JOIN public.config_empresa e ON e.tenant_id = c.tenant_id
      JOIN LATERAL (
        SELECT m.id, COALESCE(m.enviado_en, m.created_at) AS cuando, btrim(COALESCE(m.message_text, '')) AS texto, m.message_type AS tipo
          FROM public.sales_messages m
         WHERE m.conversation_id = c.id AND m.sender_type = 'user' AND COALESCE(m.message_type, 'text') <> 'comment'
         ORDER BY COALESCE(m.enviado_en, m.created_at) DESC, m.created_at DESC LIMIT 1) u ON true
     WHERE e.crm_agente_modo IN ('auto_limitado', 'auto')
       AND c.platform = ANY (e.crm_agente_canales)
       AND c.last_user_message_at > now() - interval '26 hours'
       AND public._crm_agente_plan_ok(c.tenant_id)
       AND (public._crm_horario(c.tenant_id) ->> 'abierta')::boolean
       AND u.cuando BETWEEN now() - interval '24 hours' AND now() - interval '2 hours'
       AND COALESCE(u.tipo, 'text') <> 'sticker'
       AND COALESCE(c.etapa, '') NOT IN ('ganado', 'spam')
       AND NOT public._ia_conversacion_excluida(c.id)
       -- Despedidas y "ok" no esperan respuesta.
       AND u.texto !~* '^(🎤 *)?(ok+(ey|i|s)?|okay|dale( pues)?|(muchas |mil )?gracias.{0,25}|bien|est[aá] bien|perfecto|listo|bueno|de nada|amen|am[eé]n|bendiciones|igual(mente)?|[^[:alnum:]]+)[[:space:].!¡,]*$'
       AND NOT EXISTS (SELECT 1 FROM public.sales_messages a
                        WHERE a.conversation_id = c.id AND a.sender_type IN ('agent', 'assistant')
                          AND COALESCE(a.status, '') <> 'failed'
                          AND NOT public._crm_msg_automatico(a.message_text)
                          AND COALESCE(a.enviado_en, a.created_at) >= u.cuando)
       AND NOT EXISTS (SELECT 1 FROM public.crm_agente_acciones x WHERE x.message_id = u.id AND x.decision = 'no_responder')
       AND NOT EXISTS (SELECT 1 FROM public.crm_sin_respuesta_avisos v WHERE v.conversation_id = c.id AND v.mensaje_id = u.id)
     ORDER BY u.cuando
     LIMIT GREATEST(1, LEAST(p_limite, 30))
  LOOP
    INSERT INTO public.crm_sin_respuesta_avisos (conversation_id, mensaje_id) VALUES (r.id, r.msg) ON CONFLICT DO NOTHING;
    CONTINUE WHEN NOT FOUND;
    v_h := floor(extract(epoch FROM now() - r.cuando) / 3600);
    PERFORM public.crm_agente_avisar(r.id, '⏳ Sin contestar: ' || r.cliente,
      'Escribió hace ' || v_h || ' horas' || ' (' || initcap(CASE r.platform WHEN 'facebook' THEN 'messenger' ELSE r.platform END) || '): '
      || COALESCE(NULLIF(left(r.texto, 160), ''), '[' || COALESCE(r.tipo, 'mensaje') || ']')
      || '. Le quedan ' || GREATEST(0, 24 - v_h) || ' h para poder escribirle.');
    n := n + 1;
  END LOOP;
  RETURN n;
END $function$;

REVOKE ALL ON FUNCTION public.crm_sin_respuesta_avisar(integer) FROM PUBLIC, anon, authenticated;

SELECT public.registrar_migracion('crm_agente_horario_y_sin_respuesta.sql');
