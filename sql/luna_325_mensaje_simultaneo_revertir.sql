-- Luna 3.2.5 — REVERSIÓN de sql/luna_325_mensaje_simultaneo.sql: crm_agente_puede vuelve a la condición anterior.
-- *** NO APLICADO (el cambio tampoco). ***
DO $patch$
DECLARE
  d text := pg_get_functiondef('public.crm_agente_puede(uuid,uuid,uuid)'::regprocedure);
  nuevo text := $n$                AND COALESCE(m.enviado_en, m.created_at) >= COALESCE(v_msg.enviado_en, v_msg.created_at)
                -- (3.2.5) la respuesta de Luna a un mensaje ANTERIOR que salió mientras llegaba este no lo contesta.
                AND NOT (COALESCE(m.raw_data->>'autor', '') = 'agente' AND COALESCE(m.raw_data->>'motor', '') = 'luna-2924'
                         AND COALESCE(m.enviado_en, m.created_at) < COALESCE(v_msg.enviado_en, v_msg.created_at) + interval '3 minutes'
                         AND EXISTS (SELECT 1 FROM public.crm_agente_acciones a JOIN public.sales_messages o ON o.id = a.message_id
                                      WHERE a.id::text = m.raw_data->>'accion_id' AND o.id <> v_msg.id AND o.created_at < v_msg.created_at))) THEN
    RETURN json_build_object('actuar', false, 'motivo', 'ya se le contestó');$n$;
  ancla text := $a$                AND COALESCE(m.enviado_en, m.created_at) >= COALESCE(v_msg.enviado_en, v_msg.created_at)) THEN
    RETURN json_build_object('actuar', false, 'motivo', 'ya se le contestó');$a$;
BEGIN
  IF position('(3.2.5)' in d) = 0 THEN RAISE NOTICE 'no estaba aplicado'; RETURN; END IF;
  IF position(nuevo in d) = 0 THEN RAISE EXCEPTION 'crm_agente_puede cambió: revisar antes de revertir'; END IF;
  EXECUTE replace(d, nuevo, ancla);
END $patch$;
