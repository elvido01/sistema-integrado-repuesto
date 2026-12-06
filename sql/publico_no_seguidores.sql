-- publico_no_seguidores.sql (06/12/2026)
-- «¿Llega a gente que todavía no te sigue?» (video de tendencias 2027).
-- El medidor de publicar-promociones guarda, por publicación y día:
--   · vistas_seguidores / vistas_no_seguidores: Facebook (post_media_view con
--     breakdown=is_from_followers). Instagram NO lo da por publicación.
--   · followers_gained (ya existía): Instagram feed e historias («follows»).
-- La función devuelve, por promoción (bundle), la última foto de cada post sumada.
-- Solo lee (STABLE). La empresa sale de get_user_tenant().

ALTER TABLE public.social_post_metrics
  ADD COLUMN IF NOT EXISTS vistas_seguidores bigint,
  ADD COLUMN IF NOT EXISTS vistas_no_seguidores bigint;

CREATE OR REPLACE FUNCTION public.publico_no_seguidores(p_dias integer DEFAULT 60)
RETURNS TABLE(bundle_id uuid, vistas_seguidores bigint, vistas_no_seguidores bigint, seguidores_ganados bigint)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  WITH b AS (
    SELECT j.publication_bundle_id AS bundle_id, array_agg(j.id) AS jobs
      FROM hermes_publication_jobs j
     WHERE j.tenant_id = public.get_user_tenant()
       AND j.status = 'published'
       AND j.publication_bundle_id IS NOT NULL
       AND j.created_at > now() - make_interval(days => p_dias)
     GROUP BY j.publication_bundle_id
  )
  SELECT b.bundle_id,
         sum(m.vistas_seguidores)::bigint,
         sum(m.vistas_no_seguidores)::bigint,
         sum(m.followers_gained)::bigint
    FROM b
    JOIN social_posts sp ON sp.publication_job_id = ANY (b.jobs)
    JOIN LATERAL (SELECT x.vistas_seguidores, x.vistas_no_seguidores, x.followers_gained
                    FROM social_post_metrics x
                   WHERE x.post_id = sp.id AND x.origen = 'motoflow_api'
                   ORDER BY x.snapshot_date DESC NULLS LAST, x.captured_at DESC LIMIT 1) m ON true
   GROUP BY b.bundle_id
  HAVING count(m.vistas_seguidores) + count(m.vistas_no_seguidores) + count(m.followers_gained) > 0;
$function$;

REVOKE ALL ON FUNCTION public.publico_no_seguidores(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.publico_no_seguidores(integer) TO authenticated;

NOTIFY pgrst, 'reload schema';

DO $$ BEGIN
  IF to_regprocedure('public.registrar_migracion(text)') IS NOT NULL THEN
    PERFORM public.registrar_migracion('publico_no_seguidores.sql');
  END IF;
END $$;
