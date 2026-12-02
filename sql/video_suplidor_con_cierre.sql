-- =====================================================================
-- El video del suplidor, con NUESTRO cierre (02/12/2026)
-- ---------------------------------------------------------------------
-- El dueño: "Pedro Racing es un mayorista, la mayoría de las tiendas
-- comparten su contenido. Antes en CapCut yo bajaba el video y al final le
-- ponía DISPONIBLE EN REPUESTOS MORLA con el logo entrando despacio, y una
-- voz en off: Disponible en Repuestos Morla".
--
-- Botón «Usar su video» en Lo que anuncia tu suplidor → el Comercial-Creativo
-- (worker de la PC) baja el reel, le pega ese cierre y lo sube por
-- creativo-escena con un permiso 'video_sup' (el worker no tiene la llave del
-- almacenamiento). El video queda en el renglón para verlo, bajarlo o llevarlo
-- al Paso 3 a publicar.
-- Re-ejecutable.
-- =====================================================================

ALTER TABLE public.equipo_videos_suplidor
  ADD COLUMN IF NOT EXISTS cierre_estado    text,
  ADD COLUMN IF NOT EXISTS cierre_url       text,
  ADD COLUMN IF NOT EXISTS cierre_error     text,
  ADD COLUMN IF NOT EXISTS cierre_tomado_at timestamptz,
  ADD COLUMN IF NOT EXISTS cierre_intentos  integer NOT NULL DEFAULT 0;

ALTER TABLE public.equipo_videos_suplidor DROP CONSTRAINT IF EXISTS equipo_videos_suplidor_cierre_estado_check;
ALTER TABLE public.equipo_videos_suplidor ADD CONSTRAINT equipo_videos_suplidor_cierre_estado_check
  CHECK (cierre_estado IS NULL OR cierre_estado IN ('pendiente', 'armando', 'listo', 'error'));
ALTER TABLE public.equipo_videos_suplidor DROP CONSTRAINT IF EXISTS equipo_videos_suplidor_cierre_url_check;
ALTER TABLE public.equipo_videos_suplidor ADD CONSTRAINT equipo_videos_suplidor_cierre_url_check
  CHECK (cierre_url IS NULL OR cierre_url LIKE 'https://zdvxowpuklbypweyqqki.supabase.co/storage/v1/object/public/ai-marketing/%');

-- El permiso de subida admite el video del suplidor (mensaje_id = el renglón).
ALTER TABLE hermes.equipo_permisos_escena DROP CONSTRAINT IF EXISTS equipo_permisos_escena_formato_check;
ALTER TABLE hermes.equipo_permisos_escena ADD CONSTRAINT equipo_permisos_escena_formato_check
  CHECK (formato = ANY (ARRAY['feed', 'historia', 'toma', 'video', 'video_sup']));

-- ── El dueño lo pide ────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.equipo_video_sup_usar(p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE v public.equipo_videos_suplidor;
BEGIN
  IF NOT public.equipo_ia_permitido() THEN RAISE EXCEPTION 'Este módulo es del dueño.'; END IF;
  SELECT * INTO v FROM public.equipo_videos_suplidor WHERE id = p_id AND tenant_id = public.get_user_tenant();
  IF v.id IS NULL THEN RAISE EXCEPTION 'Ese video no es de esta empresa.'; END IF;
  IF v.estado <> 'listo' THEN RAISE EXCEPTION 'Espera a que el Creativo termine de mirar el video.'; END IF;
  IF v.cierre_estado IN ('pendiente', 'armando') THEN RETURN jsonb_build_object('ok', true, 'ya', true); END IF;
  UPDATE public.equipo_videos_suplidor
     SET cierre_estado = 'pendiente', cierre_error = NULL, cierre_intentos = 0, cierre_tomado_at = NULL
   WHERE id = v.id;
  RETURN jsonb_build_object('ok', true);
END $fn$;

-- ── El worker ───────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION hermes.equipo_video_sup_cierre_tomar()
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE v public.equipo_videos_suplidor; ce record;
BEGIN
  UPDATE public.equipo_videos_suplidor
     SET cierre_estado = 'error', cierre_error = COALESCE(cierre_error, 'No se pudo armar en 3 intentos.')
   WHERE cierre_estado = 'armando' AND cierre_tomado_at < now() - interval '20 minutes' AND cierre_intentos >= 3;

  SELECT * INTO v FROM public.equipo_videos_suplidor
   WHERE cierre_estado = 'pendiente'
      OR (cierre_estado = 'armando' AND cierre_tomado_at < now() - interval '20 minutes')
   ORDER BY created_at
   LIMIT 1
   FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN NULL; END IF;

  UPDATE public.equipo_videos_suplidor
     SET cierre_estado = 'armando', cierre_tomado_at = now(), cierre_intentos = cierre_intentos + 1, cierre_error = NULL
   WHERE id = v.id;

  SELECT COALESCE(NULLIF(btrim(c.nombre), ''), 'nuestra tienda') AS nombre, c.logo_url, c.telefono INTO ce
    FROM public.config_empresa c WHERE c.tenant_id = v.tenant_id;
  RETURN json_build_object('id', v.id, 'url', v.url, 'intento', v.cierre_intentos + 1,
    'empresa', ce.nombre, 'logo_url', ce.logo_url, 'telefono', ce.telefono);
END $fn$;

-- Permiso de un solo uso para subir el MP4 por creativo-escena (5 minutos).
CREATE OR REPLACE FUNCTION hermes.equipo_video_sup_permiso(p_id uuid)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions', 'pg_temp'
AS $fn$
DECLARE v record; v_token text;
BEGIN
  SELECT id, tenant_id, cierre_estado INTO v FROM public.equipo_videos_suplidor WHERE id = p_id;
  IF v.id IS NULL OR v.cierre_estado <> 'armando' THEN
    RETURN json_build_object('ok', false, 'motivo', 'ese video no se está armando');
  END IF;
  DELETE FROM hermes.equipo_permisos_escena WHERE expira_en < now() - interval '1 day';
  v_token := encode(gen_random_bytes(24), 'hex');
  INSERT INTO hermes.equipo_permisos_escena (sha256, tenant_id, mensaje_id, formato)
  VALUES (encode(digest(v_token, 'sha256'), 'hex'), v.tenant_id, v.id, 'video_sup');
  RETURN json_build_object('ok', true, 'token', v_token,
    'url', 'https://zdvxowpuklbypweyqqki.supabase.co/functions/v1/creativo-escena');
END $fn$;

CREATE OR REPLACE FUNCTION hermes.equipo_video_sup_cierre_guardar(p_id uuid, p_url text)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  UPDATE public.equipo_videos_suplidor
     SET cierre_estado = 'listo', cierre_url = p_url, cierre_error = NULL
   WHERE id = p_id AND cierre_estado = 'armando';
  RETURN json_build_object('ok', FOUND);
END $fn$;

CREATE OR REPLACE FUNCTION hermes.equipo_video_sup_cierre_error(p_id uuid, p_error text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
  UPDATE public.equipo_videos_suplidor
     SET cierre_estado = CASE WHEN cierre_intentos >= 3 OR p_error LIKE 'DEFINITIVO:%' THEN 'error' ELSE 'pendiente' END,
         cierre_error = left(regexp_replace(p_error, '^DEFINITIVO:\s*', ''), 400)
   WHERE id = p_id AND cierre_estado = 'armando';
$fn$;

REVOKE ALL ON FUNCTION public.equipo_video_sup_usar(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.equipo_video_sup_usar(uuid) TO authenticated;
REVOKE ALL ON FUNCTION hermes.equipo_video_sup_cierre_tomar() FROM PUBLIC;
REVOKE ALL ON FUNCTION hermes.equipo_video_sup_permiso(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION hermes.equipo_video_sup_cierre_guardar(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION hermes.equipo_video_sup_cierre_error(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION hermes.equipo_video_sup_cierre_tomar() TO hermes_readonly;
GRANT EXECUTE ON FUNCTION hermes.equipo_video_sup_permiso(uuid) TO hermes_readonly;
GRANT EXECUTE ON FUNCTION hermes.equipo_video_sup_cierre_guardar(uuid, text) TO hermes_readonly;
GRANT EXECUTE ON FUNCTION hermes.equipo_video_sup_cierre_error(uuid, text) TO hermes_readonly;

-- ── La lista: lo de antes + el cierre ───────────────────────────────
DO $$
DECLARE v_src text;
BEGIN
  SELECT pg_get_functiondef('public.equipo_videos_suplidor_lista'::regproc) INTO v_src;
  IF position('cierre_estado' in v_src) = 0 THEN
    v_src := replace(v_src, 'v.candidatos, v.sin_catalogo, v.error, v.created_at,',
                            'v.candidatos, v.sin_catalogo, v.error, v.created_at, v.cierre_estado, v.cierre_url, v.cierre_error,');
    IF position('cierre_estado' in v_src) = 0 THEN RAISE EXCEPTION 'No se pudo enganchar la lista: revisar a mano.'; END IF;
    EXECUTE v_src;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
SELECT public.registrar_migracion('video_suplidor_con_cierre.sql');
