-- =====================================================================
-- CAMPANITA (3): AVISOS INFORMATIVOS SE LIMPIAN A LOS 7 DÍAS (03/12/2026)
-- =====================================================================
-- Aprobado por el dueño el 03/12: "crédito vencido" y "resumen diario" se
-- marcan vistos solos a los 7 días, en TODAS las empresas (llegan ~13
-- "crédito vencido" al día solo a caja1 de Morla; había 1,446 desde mayo).
-- Y una vez: los informativos viejos del Administrador de Morla (promo lista,
-- resumen del IA CEO, embudo) de más de 7 días. Marcar visto no borra nada.
-- =====================================================================

CREATE OR REPLACE FUNCTION public._avisos_informativos_viejos()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE n int;
BEGIN
  UPDATE public.notificaciones SET visto_at = now()
   WHERE visto_at IS NULL
     AND tipo IN ('credito_vencido', 'resumen_diario')
     AND created_at < now() - interval '7 days';
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $f$;
REVOKE ALL ON FUNCTION public._avisos_informativos_viejos() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  PERFORM cron.unschedule('avisos-informativos-viejos') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'avisos-informativos-viejos');
  PERFORM cron.schedule('avisos-informativos-viejos', '30 10 * * *', 'SELECT public._avisos_informativos_viejos()');
END $$;

-- Una vez: los viejos del Administrador (y demás usuarios) de Morla.
UPDATE public.notificaciones SET visto_at = now()
 WHERE tenant_id = '00000000-0000-0000-0000-000000000001'
   AND visto_at IS NULL
   AND tipo IN ('promo_lista', 'resumen_ai_ceo', 'crm_embudo')
   AND created_at < now() - interval '7 days';

SELECT public._avisos_informativos_viejos() AS informativos_limpiados;

SELECT public.registrar_migracion('campanita_informativos_7_dias.sql');
