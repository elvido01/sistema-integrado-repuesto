-- equipo_videos_propios_semana.sql (07/12/2026)
-- «Tu video de la semana» en el Paso 1 de Equipo IA: cuántas promociones se
-- encargaron ESTA semana (lunes a domingo, hora de RD) con videos propios
-- («Subir mi video» → la petición lleva «VIDEO DEL DUEÑO», ver
-- sql/reel_con_tus_videos.sql). Solo lee. La empresa sale de get_user_tenant().

CREATE OR REPLACE FUNCTION public.equipo_videos_propios_semana()
RETURNS integer
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT count(*)::integer
    FROM public.equipo_trabajos t
   WHERE t.tenant_id = public.get_user_tenant()
     AND t.peticion LIKE '%VIDEO DEL DUEÑO%'
     AND t.creado_en >= (date_trunc('week', now() AT TIME ZONE 'America/Santo_Domingo')
                         AT TIME ZONE 'America/Santo_Domingo');
$function$;

REVOKE ALL ON FUNCTION public.equipo_videos_propios_semana() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.equipo_videos_propios_semana() TO authenticated;

NOTIFY pgrst, 'reload schema';

DO $$ BEGIN
  IF to_regprocedure('public.registrar_migracion(text)') IS NOT NULL THEN
    PERFORM public.registrar_migracion('equipo_videos_propios_semana.sql');
  END IF;
END $$;
