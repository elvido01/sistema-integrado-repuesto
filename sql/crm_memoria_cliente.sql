-- 01/12/2026: el agente recuerda lo que habló con el cliente OTROS días.
-- hermes_contexto_sugerencia trae los 10 últimos mensajes (30 si son de 3 días): a un
-- cliente que vuelve a la semana no se le recordaba ni la moto. Esto trae lo de antes,
-- de esta conversación y de las otras del MISMO teléfono en la misma empresa, solo lo que
-- sirve (lo que pidió y los precios que se le dieron). Sin IA y sin guardar nada nuevo.
-- Los chats privados no se leen nunca.
CREATE OR REPLACE FUNCTION public.crm_memoria_cliente(p_conversation_id uuid)
RETURNS json
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant();
  v_tel    text;
  v_convs  uuid[];
  v_lineas json;
  v_motos  json;
  -- En los chats viejos hay cosas personales y de la empresa por dentro: solo pasan las
  -- líneas que nombran una pieza o una moto, y ninguna que hable de lo otro.
  v_pieza  text := '\m(careta|farol|foco|goma|neum[aá]tic|tubo|aceite|filtro|buj[ií]a|cadena|corona|pi[ñn][oó]n|pastilla|banda|freno|disco|bater[ií]a|cilindro|pist[oó]n|aros?\M|ring|ret[eé]n|amortigua|barra|espejo|asiento|tanque|manubrio|timon|gu[ií]a|cable|cloche|clutch|carburador|cdi\M|estator|bobina|bombillo|direccional|mica|tapa|pl[aá]stic|guardalodo|guardafango|parrilla|escape|mofle|rolinera|rodamiento|junta|empaque|kit\M|leva|v[aá]lvula|culata|biela|cig[uü]e|pedal|llav[ií]n|switch|veloc[ií]metro|casco|llanta|rin\M|rayos|calcoman|pieza|repuesto|platina|boxer|pulsar|discover|apache|tvs\M|bajaj|cg ?1|navi\M|address|adress|ax ?100|gixxer|xpress|express|dio\M|lead\M|jog\M|pasola|passola|loncin|haojue|honda|suzuki|yamaha|tauro)';
  v_fuera  text := '(pr[eé]stamo|deuda|\mdebe|cuotas?\M|n[oó]mina|sueldo|empleado|factura|nota de cr[eé]dito|dgii|\mitbis|banco|\mcuenta|cheque|cobr|suplidor|\mcosto|abogad|c[eé]dula|contrase|clave|jaja|\mamor\M|\mmami|\mpapi\M|co[ñn]o|pendej|dios|hospital|muert)';
BEGIN
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'No se pudo determinar la empresa'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.sales_conversations WHERE id = p_conversation_id AND tenant_id = v_tenant)
     OR public._ia_conversacion_excluida(p_conversation_id) THEN
    RETURN json_build_object('lineas', '[]'::json, 'motos', '[]'::json);
  END IF;

  SELECT right(regexp_replace(customer_phone, '\D', '', 'g'), 10) INTO v_tel
    FROM public.sales_conversations
   WHERE id = p_conversation_id AND length(regexp_replace(COALESCE(customer_phone, ''), '\D', '', 'g')) BETWEEN 10 AND 13;

  SELECT array_agg(c.id) INTO v_convs
    FROM public.sales_conversations c
   WHERE c.tenant_id = v_tenant
     AND (c.id = p_conversation_id
          OR (v_tel IS NOT NULL AND c.customer_phone IS NOT NULL
              AND length(regexp_replace(c.customer_phone, '\D', '', 'g')) BETWEEN 10 AND 13
              AND right(regexp_replace(c.customer_phone, '\D', '', 'g'), 10) = v_tel
              AND NOT public._ia_conversacion_excluida(c.id)));

  WITH propios AS (
    SELECT m.id, COALESCE(m.enviado_en, m.created_at) AS cuando,
           row_number() OVER (ORDER BY COALESCE(m.enviado_en, m.created_at) DESC, m.created_at DESC) AS rn
      FROM public.sales_messages m
     WHERE m.conversation_id = p_conversation_id
       AND (COALESCE(btrim(m.message_text), '') <> '' OR m.message_type <> 'text')
  ), ya AS ( -- lo que el contexto ya trae
    SELECT id FROM propios WHERE rn <= 10 OR (rn <= 30 AND cuando > now() - interval '3 days')
  ), utiles AS (
    SELECT COALESCE(m.enviado_en, m.created_at) AS cuando, m.created_at,
           CASE WHEN m.sender_type = 'user' THEN 'cliente' ELSE 'nosotros' END AS quien,
           left(regexp_replace(btrim(m.message_text), '\s+', ' ', 'g'), 150) AS texto
      FROM public.sales_messages m
     WHERE m.conversation_id = ANY (v_convs)
       AND m.sender_type IN ('user', 'agent', 'assistant')
       AND COALESCE(m.enviado_en, m.created_at) > now() - interval '180 days'
       AND length(btrim(COALESCE(m.message_text, ''))) >= 4
       AND NOT EXISTS (SELECT 1 FROM ya WHERE ya.id = m.id)
       AND m.message_text !~* '^\s*(\[.*\]|📎.*|https?://\S+)\s*$'
       AND m.message_text ~* v_pieza
       AND m.message_text !~* v_fuera
       AND CASE WHEN m.sender_type = 'user'
             THEN m.message_text !~* '^\W*(hola|buen[oa]s?( d[ií]as| tardes| noches)?|ok|okey|gracias|muchas gracias|dale|bien|perfecto|saludos|klk)\W*$'
             ELSE NOT public._crm_msg_automatico(m.message_text)
                  AND m.message_text ~* '(\$|\mrd\M|\d{3,}|no (la|lo|las|los)? ?(tengo|tenemos|hay)|agotad|disponible|consig|llega|separ)' END
  ), ult AS (
    SELECT * FROM utiles ORDER BY cuando DESC, created_at DESC LIMIT 24
  )
  SELECT COALESCE(json_agg(json_build_object(
           'cuando', to_char(cuando AT TIME ZONE 'America/Santo_Domingo', 'DD/MM/YYYY'),
           'quien', quien, 'texto', texto) ORDER BY cuando, created_at), '[]'::json)
    INTO v_lineas FROM ult;

  SELECT COALESCE(json_agg(moto), '[]'::json) INTO v_motos
    FROM (SELECT DISTINCT left(btrim(c.clasificacion->>'moto'), 40) AS moto
            FROM public.sales_conversations c
           WHERE c.id = ANY (v_convs)
             AND length(btrim(COALESCE(c.clasificacion->>'moto', ''))) > 3
             AND lower(btrim(c.clasificacion->>'moto')) NOT IN ('moto', 'motor', 'motocicleta', 'pasola', 'null')
           LIMIT 4) x;

  RETURN json_build_object('lineas', v_lineas, 'motos', v_motos);
END $function$;

REVOKE ALL ON FUNCTION public.crm_memoria_cliente(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_memoria_cliente(uuid) TO authenticated, service_role;

SELECT public.registrar_migracion('crm_memoria_cliente.sql');
