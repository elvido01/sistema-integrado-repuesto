-- ig_publico_diario.sql (07/12/2026)
-- Instagram por DÍA, de toda la cuenta: seguidores vs NO seguidores (alcance y
-- vistas). Instagram no lo da por publicación (y en los reels, nada), así que
-- esto es lo más cerca. Lo llena el medidor de publicar-promociones (ronda :07,
-- hoy y ayer) con el service role; la pantalla lo lee con ig_publico_por_dia().

CREATE TABLE IF NOT EXISTS public.ig_publico_diario (
  tenant_id uuid NOT NULL,
  fecha date NOT NULL,
  alcance_seguidores bigint,
  alcance_no_seguidores bigint,
  vistas_seguidores bigint,
  vistas_no_seguidores bigint,
  raw_data jsonb,
  captured_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, fecha)
);

-- Sin políticas: nadie la lee ni la escribe directo; solo el service role y la función.
ALTER TABLE public.ig_publico_diario ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ig_publico_diario FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.ig_publico_por_dia(p_dias integer DEFAULT 30)
RETURNS TABLE(fecha date, alcance_seguidores bigint, alcance_no_seguidores bigint,
              vistas_seguidores bigint, vistas_no_seguidores bigint)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT d.fecha, d.alcance_seguidores, d.alcance_no_seguidores, d.vistas_seguidores, d.vistas_no_seguidores
    FROM public.ig_publico_diario d
   WHERE d.tenant_id = public.get_user_tenant()
     AND d.fecha > (now() AT TIME ZONE 'America/Santo_Domingo')::date - p_dias
   ORDER BY d.fecha DESC;
$function$;

REVOKE ALL ON FUNCTION public.ig_publico_por_dia(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ig_publico_por_dia(integer) TO authenticated;

NOTIFY pgrst, 'reload schema';

DO $$ BEGIN
  IF to_regprocedure('public.registrar_migracion(text)') IS NOT NULL THEN
    PERFORM public.registrar_migracion('ig_publico_diario.sql');
  END IF;
END $$;
