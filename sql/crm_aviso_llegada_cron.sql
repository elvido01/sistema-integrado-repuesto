-- (30/11/2026) Enciende el aviso automático de llegada: correr DESPUÉS de
-- desplegar crm-aviso-llegada. La función no recibe datos: lo que se envía lo
-- decide crm_llegadas_tomar(). Usa la misma llamada que omni_avisos_ventana.
CREATE OR REPLACE FUNCTION public.crm_aviso_llegada_llamar()
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_id bigint; v_auth text;
BEGIN
  -- La llave pública (anon) sale de la función que ya la usa: no se repite en el repo.
  SELECT substring(pg_get_functiondef('public.omni_avisos_ventana_llamar()'::regprocedure) FROM '''(eyJ[A-Za-z0-9_.-]+)''') INTO v_auth;
  SELECT net.http_post(
    url     := 'https://zdvxowpuklbypweyqqki.supabase.co/functions/v1/crm-aviso-llegada',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_auth),
    body    := '{}'::jsonb,
    timeout_milliseconds := 8000) INTO v_id;
  RETURN v_id;
END $function$;

REVOKE ALL ON FUNCTION public.crm_aviso_llegada_llamar() FROM PUBLIC, anon, authenticated;

SELECT cron.schedule('crm-aviso-llegada', '*/10 * * * *', 'SELECT public.crm_aviso_llegada_llamar()');

SELECT public.registrar_migracion('crm_aviso_llegada_cron.sql');
