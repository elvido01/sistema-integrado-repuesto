-- Luna 3.2.5 — un mensaje que llegó MIENTRAS salía la respuesta del anterior no cuenta como «ya se le contestó».
-- *** PREPARADO, NO APLICADO: se corre solo junto con la publicación de crm-agente 3.2.5, si Codex la autoriza. ***
-- Caso real (29/12/2026): «…tvs 125» 8:19:27, «Y el timón de bajaj 125» 8:19:59, respuesta de Luna 8:20:00 (solo a lo primero). La
-- llamada del segundo mensaje veía una respuesta posterior y se omitía: el timón se perdía.
-- Cambia SOLO esa condición de crm_agente_puede, sobre la definición vigente (no pega una copia vieja). Todo lo demás queda igual:
-- persona atendiendo, pausa, modos de contacto, topes, último mensaje, «ya procesado».
-- Reversión: sql/luna_325_mensaje_simultaneo_revertir.sql
DO $patch$
DECLARE
  d text := pg_get_functiondef('public.crm_agente_puede(uuid,uuid,uuid)'::regprocedure);
  ancla text := $a$                AND COALESCE(m.enviado_en, m.created_at) >= COALESCE(v_msg.enviado_en, v_msg.created_at)) THEN
    RETURN json_build_object('actuar', false, 'motivo', 'ya se le contestó');$a$;
  nuevo text := $n$                AND COALESCE(m.enviado_en, m.created_at) >= COALESCE(v_msg.enviado_en, v_msg.created_at)
                -- (3.2.5) la respuesta de Luna a un mensaje ANTERIOR que salió mientras llegaba este no lo contesta.
                AND NOT (COALESCE(m.raw_data->>'autor', '') = 'agente' AND COALESCE(m.raw_data->>'motor', '') = 'luna-2924'
                         AND COALESCE(m.enviado_en, m.created_at) < COALESCE(v_msg.enviado_en, v_msg.created_at) + interval '3 minutes'
                         AND EXISTS (SELECT 1 FROM public.crm_agente_acciones a JOIN public.sales_messages o ON o.id = a.message_id
                                      WHERE a.id::text = m.raw_data->>'accion_id' AND o.id <> v_msg.id AND o.created_at < v_msg.created_at))) THEN
    RETURN json_build_object('actuar', false, 'motivo', 'ya se le contestó');$n$;
BEGIN
  IF position('(3.2.5)' in d) > 0 THEN RAISE NOTICE 'ya estaba aplicado'; RETURN; END IF;
  IF (length(d) - length(replace(d, ancla, ''))) <> length(ancla) THEN RAISE EXCEPTION 'crm_agente_puede cambió: revisar antes de aplicar'; END IF;
  EXECUTE replace(d, ancla, nuevo);
END $patch$;
