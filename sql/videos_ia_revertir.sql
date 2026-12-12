-- =====================================================================
-- Reversión de sql/videos_ia.sql (12/12/2026)
-- ---------------------------------------------------------------------
-- BORRA las motos, zonas, vínculos, narraciones y proyectos de Videos IA.
-- No toca productos, inventario ni nada publicado: lo que se mandó al Paso 3
-- vive en hermes_publication_jobs y sigue igual. Los archivos subidos
-- (ai-marketing/videos-ia/...) se quedan en el almacenamiento.
-- Solo si se decide quitar el módulo entero.
-- =====================================================================

DROP FUNCTION IF EXISTS hermes.videos_ia_tomar();
DROP FUNCTION IF EXISTS hermes.videos_ia_avance(uuid, text, integer, text);
DROP FUNCTION IF EXISTS hermes.videos_ia_narracion_buscar(uuid, text);
DROP FUNCTION IF EXISTS hermes.videos_ia_permiso(uuid, text);
DROP FUNCTION IF EXISTS hermes.videos_ia_narracion_guardar(uuid, text, text, text, text, text, jsonb, text, jsonb, numeric, integer, integer);
DROP FUNCTION IF EXISTS hermes.videos_ia_guardar(uuid, text, numeric);
DROP FUNCTION IF EXISTS hermes.videos_ia_error(uuid, text);
DROP FUNCTION IF EXISTS hermes.videos_ia_voces_tomar();
DROP FUNCTION IF EXISTS hermes.videos_ia_voces_guardar(uuid, jsonb, jsonb);

DROP FUNCTION IF EXISTS public.videos_ia_candidatos(uuid);
DROP FUNCTION IF EXISTS public.videos_ia_pedir(uuid, text);
DROP FUNCTION IF EXISTS public.videos_ia_cancelar(uuid);
DROP FUNCTION IF EXISTS public.videos_ia_enviado_paso3(uuid);
DROP FUNCTION IF EXISTS public.videos_ia_lista(integer);
DROP FUNCTION IF EXISTS public.videos_ia_duplicar_zonas(uuid, uuid);
DROP FUNCTION IF EXISTS public.videos_ia_pedir_voces();

DROP TABLE IF EXISTS public.videos_ia_proyectos;
DROP TABLE IF EXISTS public.videos_ia_narraciones;
DROP TABLE IF EXISTS public.videos_ia_voz_config;
DROP TABLE IF EXISTS public.videos_ia_zona_productos;
DROP TABLE IF EXISTS public.videos_ia_zonas;
DROP TABLE IF EXISTS public.videos_ia_fotos;
DROP TABLE IF EXISTS public.videos_ia_motos;
DROP TABLE IF EXISTS public.videos_ia_plantillas;

DROP FUNCTION IF EXISTS public.videos_ia_proyecto_proteger();
DROP FUNCTION IF EXISTS public.videos_ia_foto_version();
DROP FUNCTION IF EXISTS public.videos_ia_foto_revisar_zonas();
DROP FUNCTION IF EXISTS public.videos_ia_zona_al_dia();
DROP FUNCTION IF EXISTS public.videos_ia_vinculo_valido();
DROP FUNCTION IF EXISTS public.videos_ia_foto_valida();
DROP FUNCTION IF EXISTS public.videos_ia_url_valida(text);

-- Los permisos de subida vuelven a lo de antes (los de video_ia/audio_ia ya usados se borran).
DELETE FROM hermes.equipo_permisos_escena WHERE formato IN ('video_ia', 'audio_ia');
ALTER TABLE hermes.equipo_permisos_escena DROP CONSTRAINT IF EXISTS equipo_permisos_escena_formato_check;
ALTER TABLE hermes.equipo_permisos_escena ADD CONSTRAINT equipo_permisos_escena_formato_check
  CHECK (formato = ANY (ARRAY['feed', 'historia', 'toma', 'video', 'video_sup']));

NOTIFY pgrst, 'reload schema';
SELECT public.registrar_migracion('videos_ia_revertir.sql');
