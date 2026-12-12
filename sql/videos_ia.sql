-- =====================================================================
-- Videos IA (12/12/2026) — pestaña nueva de Equipo IA
-- ---------------------------------------------------------------------
-- La moto completa en pantalla y, mientras la voz nombra cada repuesto,
-- esa pieza se ilumina y sale la foto REAL del artículo del inventario.
-- Prototipo: Documents\ChatGPT\motoflow promocion\Pruss (Codex).
--
--   motos → fotos (por vista, con versión) → zonas (polígonos 0..1)
--         → artículos vinculados a cada zona (confirmados por el dueño)
--   proyectos = cada video: piezas elegidas, guion por fragmentos, voz,
--         estado de la cola y el MP4 terminado.
--   narraciones = la voz grabada con sus marcas de tiempo: misma huella
--         (texto + voz + ajustes) = se reutiliza sin volver a pagar.
--
-- Quién hace qué:
--   · El navegador (el dueño, equipo_ia_permitido) edita motos, zonas,
--     vínculos y proyectos de SU empresa (RLS), y pide «voz» o «video».
--   · El worker de la PC (hermes_readonly) toma de la cola por funciones
--     hermes.videos_ia_*: graba la voz (ElevenLabs, llave cifrada en la
--     PC), arma el MP4 y lo sube por creativo-escena con un permiso de un
--     uso ('video_ia' / 'audio_ia'): no tiene la llave del almacenamiento.
--   · Publicar NO pasa por aquí: el video va al Paso 3 de siempre.
--
-- No toca inventario, precios ni existencias (solo los LEE).
-- Re-ejecutable. Reversión: sql/videos_ia_revertir.sql
-- =====================================================================

-- El prefijo de todo lo que se guarda (bucket público ai-marketing, carpeta videos-ia).
CREATE OR REPLACE FUNCTION public.videos_ia_url_valida(p_url text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT p_url IS NULL
      OR p_url LIKE 'https://zdvxowpuklbypweyqqki.supabase.co/storage/v1/object/public/ai-marketing/videos-ia/%';
$$;

-- ── Motos ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.videos_ia_motos (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL DEFAULT public.get_user_tenant(),
  marca       text NOT NULL CHECK (btrim(marca) <> ''),
  modelo      text NOT NULL CHECK (btrim(modelo) <> ''),
  cilindraje  integer CHECK (cilindraje IS NULL OR cilindraje BETWEEN 1 AND 3000),
  anio_desde  integer CHECK (anio_desde IS NULL OR anio_desde BETWEEN 1950 AND 2100),
  anio_hasta  integer CHECK (anio_hasta IS NULL OR anio_hasta BETWEEN 1950 AND 2100),
  -- El modelo del catálogo (modelos): de ahí sale la compatibilidad confirmada (productos.modelos_ids).
  modelo_id   uuid REFERENCES public.modelos(id) ON DELETE SET NULL,
  activa      boolean NOT NULL DEFAULT true,
  created_by  uuid DEFAULT auth.uid(),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (anio_desde IS NULL OR anio_hasta IS NULL OR anio_desde <= anio_hasta)
);
CREATE INDEX IF NOT EXISTS videos_ia_motos_tenant_idx ON public.videos_ia_motos (tenant_id, activa);

-- ── Fotos de cada moto (una por vista; la versión sube al cambiar la imagen) ──
CREATE TABLE IF NOT EXISTS public.videos_ia_fotos (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL DEFAULT public.get_user_tenant(),
  moto_id     uuid NOT NULL REFERENCES public.videos_ia_motos(id) ON DELETE CASCADE,
  vista       text NOT NULL DEFAULT 'lateral_der'
              CHECK (vista IN ('lateral_der', 'lateral_izq', 'frontal', 'trasera', 'principal', 'otra')),
  url         text NOT NULL CHECK (public.videos_ia_url_valida(url)),
  ancho       integer NOT NULL CHECK (ancho > 0),
  alto        integer NOT NULL CHECK (alto > 0),
  version     integer NOT NULL DEFAULT 1,
  activa      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS videos_ia_fotos_moto_idx ON public.videos_ia_fotos (moto_id);

-- ── Zonas: dónde está cada pieza en ESA foto (coordenadas de 0 a 1) ──
CREATE TABLE IF NOT EXISTS public.videos_ia_zonas (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL DEFAULT public.get_user_tenant(),
  foto_id      uuid NOT NULL REFERENCES public.videos_ia_fotos(id) ON DELETE CASCADE,
  foto_version integer NOT NULL,
  nombre       text NOT NULL CHECK (btrim(nombre) <> ''),
  -- [[[x,y],[x,y],...], [...]]: varios polígonos para una misma pieza (dos covers, dos espejos).
  poligonos    jsonb NOT NULL CHECK (jsonb_typeof(poligonos) = 'array' AND jsonb_array_length(poligonos) BETWEEN 1 AND 12),
  punto        jsonb CHECK (punto IS NULL OR (jsonb_typeof(punto) = 'array' AND jsonb_array_length(punto) = 2)),
  color        text NOT NULL DEFAULT '#ff8314' CHECK (color ~ '^#[0-9a-fA-F]{6}$'),
  intensidad   numeric NOT NULL DEFAULT 1 CHECK (intensidad BETWEEN 0.2 AND 2),
  orden        integer NOT NULL DEFAULT 0,
  -- Se cambió la foto: las coordenadas pueden no caer donde estaban. No se usa hasta revisarla.
  revisar      boolean NOT NULL DEFAULT false,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS videos_ia_zonas_foto_idx ON public.videos_ia_zonas (foto_id, orden);

-- ── Artículos de cada zona (los confirma el dueño; nada se vincula solo) ──
CREATE TABLE IF NOT EXISTS public.videos_ia_zona_productos (
  zona_id        uuid NOT NULL REFERENCES public.videos_ia_zonas(id) ON DELETE CASCADE,
  producto_id    uuid NOT NULL REFERENCES public.productos(id) ON DELETE CASCADE,
  tenant_id      uuid NOT NULL DEFAULT public.get_user_tenant(),
  confirmado_por uuid DEFAULT auth.uid(),
  created_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (zona_id, producto_id)
);
CREATE INDEX IF NOT EXISTS videos_ia_zona_productos_prod_idx ON public.videos_ia_zona_productos (producto_id);

-- ── Plantillas (globales) ────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.videos_ia_plantillas (
  clave       text PRIMARY KEY,
  nombre      text NOT NULL,
  descripcion text,
  config      jsonb NOT NULL DEFAULT '{}'::jsonb,
  activa      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.videos_ia_plantillas (clave, nombre, descripcion, config)
VALUES ('repuestos_iluminados', 'Repuestos iluminados',
        'La moto completa; la pieza que nombra la voz se ilumina en naranja y una línea la une con la foto real del artículo. Logo, colores azul/naranja/blanco, barra de avance, música suave y cierre con WhatsApp.',
        '{"formatos":["vertical","cuadrado","horizontal"],"max_piezas":8,"referencia":"Pruss-ElevenLabs.mp4"}'::jsonb)
ON CONFLICT (clave) DO UPDATE SET nombre = EXCLUDED.nombre, descripcion = EXCLUDED.descripcion, config = EXCLUDED.config;

-- ── La voz de cada empresa ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.videos_ia_voz_config (
  tenant_id        uuid PRIMARY KEY DEFAULT public.get_user_tenant(),
  proveedor        text NOT NULL DEFAULT 'elevenlabs' CHECK (proveedor IN ('elevenlabs', 'openai')),
  voz_id           text NOT NULL DEFAULT 'UcpB3f4Ne4RRTJYYSYto',
  voz_nombre       text NOT NULL DEFAULT 'Veronica - Warm Latin American Spanish',
  modelo           text NOT NULL DEFAULT 'eleven_multilingual_v2',
  stability        numeric NOT NULL DEFAULT 0.42 CHECK (stability BETWEEN 0 AND 1),
  similarity_boost numeric NOT NULL DEFAULT 0.78 CHECK (similarity_boost BETWEEN 0 AND 1),
  speed            numeric NOT NULL DEFAULT 0.97 CHECK (speed BETWEEN 0.7 AND 1.2),
  -- Lo que trae el worker de ElevenLabs (la llave nunca sale de la PC).
  voces            jsonb,
  creditos         jsonb,
  voces_at         timestamptz,
  pedir_voces      boolean NOT NULL DEFAULT false,
  updated_at       timestamptz NOT NULL DEFAULT now()
);

-- ── Narraciones grabadas (se reutilizan por huella) ──────────────────
CREATE TABLE IF NOT EXISTS public.videos_ia_narraciones (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL,
  huella      text NOT NULL,
  texto       text NOT NULL,
  proveedor   text NOT NULL,
  voz_id      text,
  modelo      text,
  ajustes     jsonb,
  audio_url   text NOT NULL CHECK (public.videos_ia_url_valida(audio_url)),
  alineacion  jsonb,
  duracion    numeric,
  caracteres  integer,
  creditos    integer NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, huella)
);

-- ── Proyectos (cada video) ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.videos_ia_proyectos (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid NOT NULL DEFAULT public.get_user_tenant(),
  titulo             text,
  moto_id            uuid REFERENCES public.videos_ia_motos(id) ON DELETE SET NULL,
  foto_id            uuid REFERENCES public.videos_ia_fotos(id) ON DELETE SET NULL,
  plantilla          text NOT NULL DEFAULT 'repuestos_iluminados' REFERENCES public.videos_ia_plantillas(clave),
  formato            text NOT NULL DEFAULT 'vertical' CHECK (formato IN ('vertical', 'cuadrado', 'horizontal')),
  -- [{zona_id, producto_id, nombre}] en el orden en que salen.
  escenas            jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(escenas) = 'array' AND jsonb_array_length(escenas) <= 8),
  -- {intro, piezas:[...], cierre}: un fragmento por pieza (src/lib/videosIA.js).
  guion              jsonb,
  ajustes            jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- {precios, codigos, subtitulos, musica, efectos, whatsapp, direccion, cta}
  opciones           jsonb NOT NULL DEFAULT '{}'::jsonb,
  voz                jsonb,
  accion             text CHECK (accion IS NULL OR accion IN ('narracion', 'video')),
  estado             text NOT NULL DEFAULT 'borrador' CHECK (estado IN ('borrador', 'pendiente', 'generando_guion',
                       'generando_narracion', 'narracion_lista', 'preparando_fotos', 'renderizando', 'completado',
                       'error', 'cancelado', 'pendiente_aprobacion', 'publicado')),
  progreso           integer NOT NULL DEFAULT 0 CHECK (progreso BETWEEN 0 AND 100),
  paso               text,
  error              text,
  intentos           integer NOT NULL DEFAULT 0,
  tomado_at          timestamptz,
  narracion_id       uuid REFERENCES public.videos_ia_narraciones(id) ON DELETE SET NULL,
  video_url          text CHECK (public.videos_ia_url_valida(video_url)),
  duracion           numeric,
  creditos_estimados integer,
  creditos_reales    integer NOT NULL DEFAULT 0,
  enviado_paso3_at   timestamptz,
  created_by         uuid DEFAULT auth.uid(),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS videos_ia_proyectos_tenant_idx ON public.videos_ia_proyectos (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS videos_ia_proyectos_cola_idx ON public.videos_ia_proyectos (estado, created_at)
  WHERE estado IN ('pendiente', 'generando_narracion', 'preparando_fotos', 'renderizando');

-- ── Lo que el navegador NO puede escribir directo ────────────────────
-- Estado, video y créditos solo los mueven las funciones (que corren como
-- dueño de la base). Cambiar el contenido de un video terminado lo vuelve
-- borrador: el MP4 viejo ya no dice lo que dice la pantalla.
CREATE OR REPLACE FUNCTION public.videos_ia_proyecto_proteger()
RETURNS trigger
LANGUAGE plpgsql
AS $fn$
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.estado := 'borrador'; NEW.accion := NULL; NEW.progreso := 0; NEW.paso := NULL; NEW.error := NULL;
      NEW.intentos := 0; NEW.tomado_at := NULL; NEW.narracion_id := NULL; NEW.video_url := NULL;
      NEW.duracion := NULL; NEW.creditos_reales := 0; NEW.enviado_paso3_at := NULL;
    ELSE
      IF OLD.estado IN ('pendiente', 'generando_guion', 'generando_narracion', 'preparando_fotos', 'renderizando') THEN
        RAISE EXCEPTION 'Ese video se está armando: espera a que termine o cancélalo.';
      END IF;
      NEW.estado := OLD.estado; NEW.accion := OLD.accion; NEW.progreso := OLD.progreso; NEW.paso := OLD.paso;
      NEW.error := OLD.error; NEW.intentos := OLD.intentos; NEW.tomado_at := OLD.tomado_at;
      NEW.narracion_id := OLD.narracion_id; NEW.video_url := OLD.video_url; NEW.duracion := OLD.duracion;
      NEW.creditos_reales := OLD.creditos_reales; NEW.enviado_paso3_at := OLD.enviado_paso3_at;
      NEW.tenant_id := OLD.tenant_id; NEW.created_by := OLD.created_by; NEW.created_at := OLD.created_at;
      IF (NEW.escenas, NEW.guion, NEW.ajustes, NEW.opciones, NEW.formato, NEW.foto_id, NEW.voz)
         IS DISTINCT FROM (OLD.escenas, OLD.guion, OLD.ajustes, OLD.opciones, OLD.formato, OLD.foto_id, OLD.voz)
         AND OLD.estado IN ('completado', 'narracion_lista', 'error', 'cancelado', 'pendiente_aprobacion') THEN
        NEW.estado := 'borrador';
      END IF;
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS videos_ia_proyecto_proteger ON public.videos_ia_proyectos;
CREATE TRIGGER videos_ia_proyecto_proteger BEFORE INSERT OR UPDATE ON public.videos_ia_proyectos
  FOR EACH ROW EXECUTE FUNCTION public.videos_ia_proyecto_proteger();

-- Cambiar la imagen de una foto sube su versión y manda a revisar sus zonas.
CREATE OR REPLACE FUNCTION public.videos_ia_foto_version()
RETURNS trigger
LANGUAGE plpgsql
AS $fn$
BEGIN
  IF NEW.url IS DISTINCT FROM OLD.url OR NEW.ancho IS DISTINCT FROM OLD.ancho OR NEW.alto IS DISTINCT FROM OLD.alto THEN
    NEW.version := OLD.version + 1;
  ELSE
    NEW.version := OLD.version;
  END IF;
  NEW.tenant_id := OLD.tenant_id;
  NEW.updated_at := now();
  RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS videos_ia_foto_version ON public.videos_ia_fotos;
CREATE TRIGGER videos_ia_foto_version BEFORE UPDATE ON public.videos_ia_fotos
  FOR EACH ROW EXECUTE FUNCTION public.videos_ia_foto_version();

CREATE OR REPLACE FUNCTION public.videos_ia_foto_revisar_zonas()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  IF NEW.version > OLD.version THEN
    UPDATE public.videos_ia_zonas SET revisar = true, updated_at = now()
     WHERE foto_id = NEW.id AND foto_version < NEW.version;
  END IF;
  RETURN NULL;
END $fn$;
DROP TRIGGER IF EXISTS videos_ia_foto_revisar_zonas ON public.videos_ia_fotos;
CREATE TRIGGER videos_ia_foto_revisar_zonas AFTER UPDATE ON public.videos_ia_fotos
  FOR EACH ROW EXECUTE FUNCTION public.videos_ia_foto_revisar_zonas();

-- Guardar una zona = queda revisada para la versión actual de su foto.
-- Sin SECURITY DEFINER a propósito: dentro de una así current_user deja de
-- ser 'authenticated' y no se distinguiría la pantalla de las funciones.
CREATE OR REPLACE FUNCTION public.videos_ia_zona_al_dia()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $fn$
DECLARE v_f public.videos_ia_fotos;
BEGIN
  SELECT * INTO v_f FROM public.videos_ia_fotos WHERE id = NEW.foto_id;
  IF v_f.id IS NULL OR v_f.tenant_id <> NEW.tenant_id THEN RAISE EXCEPTION 'Esa foto no es de esta empresa.'; END IF;
  IF current_user IN ('authenticated', 'anon') THEN
    NEW.foto_version := v_f.version;
    NEW.revisar := false;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS videos_ia_zona_al_dia ON public.videos_ia_zonas;
CREATE TRIGGER videos_ia_zona_al_dia BEFORE INSERT OR UPDATE ON public.videos_ia_zonas
  FOR EACH ROW EXECUTE FUNCTION public.videos_ia_zona_al_dia();

-- Un vínculo solo con artículos y zonas de la misma empresa.
CREATE OR REPLACE FUNCTION public.videos_ia_vinculo_valido()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.productos p WHERE p.id = NEW.producto_id AND p.tenant_id = NEW.tenant_id) THEN
    RAISE EXCEPTION 'Ese artículo no es de esta empresa.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.videos_ia_zonas z WHERE z.id = NEW.zona_id AND z.tenant_id = NEW.tenant_id) THEN
    RAISE EXCEPTION 'Esa zona no es de esta empresa.';
  END IF;
  RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS videos_ia_vinculo_valido ON public.videos_ia_zona_productos;
CREATE TRIGGER videos_ia_vinculo_valido BEFORE INSERT OR UPDATE ON public.videos_ia_zona_productos
  FOR EACH ROW EXECUTE FUNCTION public.videos_ia_vinculo_valido();

-- Una foto solo de una moto de la misma empresa.
CREATE OR REPLACE FUNCTION public.videos_ia_foto_valida()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.videos_ia_motos m WHERE m.id = NEW.moto_id AND m.tenant_id = NEW.tenant_id) THEN
    RAISE EXCEPTION 'Esa moto no es de esta empresa.';
  END IF;
  RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS videos_ia_foto_valida ON public.videos_ia_fotos;
CREATE TRIGGER videos_ia_foto_valida BEFORE INSERT ON public.videos_ia_fotos
  FOR EACH ROW EXECUTE FUNCTION public.videos_ia_foto_valida();

-- ── RLS: cada empresa lo suyo, y solo quien tiene Equipo IA ───────────
ALTER TABLE public.videos_ia_motos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.videos_ia_fotos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.videos_ia_zonas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.videos_ia_zona_productos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.videos_ia_plantillas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.videos_ia_voz_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.videos_ia_narraciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.videos_ia_proyectos ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['videos_ia_motos', 'videos_ia_fotos', 'videos_ia_zonas', 'videos_ia_zona_productos',
                           'videos_ia_voz_config', 'videos_ia_proyectos'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_empresa', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO authenticated
                      USING (tenant_id = public.get_user_tenant() AND public.equipo_ia_permitido())
                      WITH CHECK (tenant_id = public.get_user_tenant() AND public.equipo_ia_permitido())', t || '_empresa', t);
  END LOOP;
END $$;
DROP POLICY IF EXISTS videos_ia_narraciones_leer ON public.videos_ia_narraciones;
CREATE POLICY videos_ia_narraciones_leer ON public.videos_ia_narraciones FOR SELECT TO authenticated
  USING (tenant_id = public.get_user_tenant() AND public.equipo_ia_permitido());
DROP POLICY IF EXISTS videos_ia_plantillas_leer ON public.videos_ia_plantillas;
CREATE POLICY videos_ia_plantillas_leer ON public.videos_ia_plantillas FOR SELECT TO authenticated USING (true);

REVOKE ALL ON public.videos_ia_motos, public.videos_ia_fotos, public.videos_ia_zonas, public.videos_ia_zona_productos,
  public.videos_ia_plantillas, public.videos_ia_voz_config, public.videos_ia_narraciones, public.videos_ia_proyectos FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.videos_ia_motos, public.videos_ia_fotos, public.videos_ia_zonas,
  public.videos_ia_zona_productos, public.videos_ia_voz_config, public.videos_ia_proyectos TO authenticated;
GRANT SELECT ON public.videos_ia_plantillas, public.videos_ia_narraciones TO authenticated;

-- ── Lo que pide el navegador ─────────────────────────────────────────
-- Candidatas para un video: artículos vinculados a las zonas de la foto,
-- con lo que hace falta para elegir. Solo lee.
CREATE OR REPLACE FUNCTION public.videos_ia_candidatos(p_foto uuid)
RETURNS TABLE (zona_id uuid, zona text, revisar boolean, producto_id uuid, codigo text, descripcion text, precio numeric,
               imagen_url text, existencia numeric, activo boolean, compatible boolean, vendidos_30d numeric,
               dias_sin_venta integer, dias_sin_promo integer, no_promocionar boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE v_t uuid := public.get_user_tenant(); v_modelo uuid;
BEGIN
  IF NOT public.equipo_ia_permitido() THEN RAISE EXCEPTION 'Este módulo es del dueño.'; END IF;
  SELECT m.modelo_id INTO v_modelo FROM public.videos_ia_fotos f JOIN public.videos_ia_motos m ON m.id = f.moto_id
   WHERE f.id = p_foto AND f.tenant_id = v_t;
  RETURN QUERY
  SELECT z.id, z.nombre, z.revisar, p.id, p.codigo, p.descripcion, p.precio, p.imagen_url,
         COALESCE(public.get_stock_actual(p.id), 0)::numeric, p.activo,
         (v_modelo IS NOT NULL AND v_modelo = ANY (COALESCE(p.modelos_ids, '{}'::uuid[]))),
         COALESCE((SELECT SUM(fd.cantidad) FROM public.facturas_detalle fd JOIN public.facturas f ON f.id = fd.factura_id
                    WHERE fd.producto_id = p.id AND f.tenant_id = v_t AND f.estado <> 'Anulada'
                      AND f.fecha >= CURRENT_DATE - INTERVAL '30 days'), 0)::numeric,
         (SELECT (CURRENT_DATE - MAX(f.fecha)::date)::integer FROM public.facturas_detalle fd JOIN public.facturas f ON f.id = fd.factura_id
           WHERE fd.producto_id = p.id AND f.tenant_id = v_t AND f.estado <> 'Anulada'),
         (SELECT (CURRENT_DATE - MAX(j.created_at)::date)::integer FROM public.hermes_publication_jobs j
           WHERE j.producto_id = p.id AND j.tenant_id = v_t),
         EXISTS (SELECT 1 FROM hermes.productos_no_promocionar n WHERE n.producto_id = p.id AND n.permanente)
    FROM public.videos_ia_zonas z
    JOIN public.videos_ia_zona_productos zp ON zp.zona_id = z.id
    JOIN public.productos p ON p.id = zp.producto_id AND p.tenant_id = v_t
   WHERE z.foto_id = p_foto AND z.tenant_id = v_t
   ORDER BY z.orden, p.descripcion;
END $fn$;

-- Pedir la voz o el video. Revisa lo que se puede revisar antes de gastar.
CREATE OR REPLACE FUNCTION public.videos_ia_pedir(p_id uuid, p_accion text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE v public.videos_ia_proyectos; v_n int; v_piezas int; v_malas text;
BEGIN
  IF NOT public.equipo_ia_permitido() THEN RAISE EXCEPTION 'Este módulo es del dueño.'; END IF;
  IF p_accion NOT IN ('narracion', 'video') THEN RAISE EXCEPTION 'Acción no válida.'; END IF;
  SELECT * INTO v FROM public.videos_ia_proyectos WHERE id = p_id AND tenant_id = public.get_user_tenant() FOR UPDATE;
  IF v.id IS NULL THEN RAISE EXCEPTION 'Ese video no es de esta empresa.'; END IF;
  IF v.estado IN ('pendiente', 'generando_guion', 'generando_narracion', 'preparando_fotos', 'renderizando') THEN
    RETURN jsonb_build_object('ok', true, 'ya', true);
  END IF;
  v_n := jsonb_array_length(v.escenas);
  IF v_n = 0 THEN RAISE EXCEPTION 'Elige al menos una pieza.'; END IF;
  IF v.foto_id IS NULL THEN RAISE EXCEPTION 'Elige la foto de la moto.'; END IF;
  v_piezas := COALESCE(jsonb_array_length(v.guion -> 'piezas'), 0);
  IF v_piezas <> v_n THEN RAISE EXCEPTION 'El guion tiene % frase(s) de pieza y el video % pieza(s).', v_piezas, v_n; END IF;
  -- Zonas de otra foto o por revisar.
  SELECT string_agg(e ->> 'nombre', ', ') INTO v_malas
    FROM jsonb_array_elements(v.escenas) e
    LEFT JOIN public.videos_ia_zonas z ON z.id = (e ->> 'zona_id')::uuid AND z.foto_id = v.foto_id
   WHERE z.id IS NULL OR z.revisar;
  IF v_malas IS NOT NULL THEN RAISE EXCEPTION 'Revisa en el editor la zona de: %', v_malas; END IF;
  IF p_accion = 'video' THEN
    -- Agotados no se promocionan (el worker lo vuelve a mirar justo antes de armar).
    SELECT string_agg(p.descripcion, ', ') INTO v_malas
      FROM jsonb_array_elements(v.escenas) e
      JOIN public.productos p ON p.id = (e ->> 'producto_id')::uuid
     WHERE COALESCE(public.get_stock_actual(p.id), 0) <= 0 OR NOT p.activo OR p.tenant_id <> v.tenant_id;
    IF v_malas IS NOT NULL THEN RAISE EXCEPTION 'Agotado o inactivo, quítalo del video: %', v_malas; END IF;
  END IF;
  UPDATE public.videos_ia_proyectos
     SET accion = p_accion, estado = 'pendiente', progreso = 0, paso = NULL, error = NULL, intentos = 0, tomado_at = NULL
   WHERE id = v.id;
  RETURN jsonb_build_object('ok', true);
END $fn$;

CREATE OR REPLACE FUNCTION public.videos_ia_cancelar(p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  IF NOT public.equipo_ia_permitido() THEN RAISE EXCEPTION 'Este módulo es del dueño.'; END IF;
  UPDATE public.videos_ia_proyectos SET estado = 'cancelado', paso = NULL, progreso = 0
   WHERE id = p_id AND tenant_id = public.get_user_tenant()
     AND estado IN ('pendiente', 'generando_guion', 'generando_narracion', 'preparando_fotos', 'renderizando');
  RETURN jsonb_build_object('ok', FOUND);
END $fn$;

-- El video se mandó al Paso 3 (de ahí en adelante manda el flujo de publicar).
CREATE OR REPLACE FUNCTION public.videos_ia_enviado_paso3(p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  IF NOT public.equipo_ia_permitido() THEN RAISE EXCEPTION 'Este módulo es del dueño.'; END IF;
  UPDATE public.videos_ia_proyectos SET estado = 'pendiente_aprobacion', enviado_paso3_at = now()
   WHERE id = p_id AND tenant_id = public.get_user_tenant() AND video_url IS NOT NULL
     AND estado IN ('completado', 'pendiente_aprobacion', 'publicado');
  RETURN jsonb_build_object('ok', FOUND);
END $fn$;

-- El historial, con lo que pasó en el Paso 3 (por la URL del video).
CREATE OR REPLACE FUNCTION public.videos_ia_lista(p_limite integer DEFAULT 50)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE v_t uuid := public.get_user_tenant();
BEGIN
  IF NOT public.equipo_ia_permitido() THEN RAISE EXCEPTION 'Este módulo es del dueño.'; END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(x ORDER BY x.created_at DESC)
      FROM (
        SELECT v.id, v.titulo, v.formato, v.estado, v.progreso, v.paso, v.error, v.video_url, v.duracion,
               v.escenas, v.guion, v.ajustes, v.opciones, v.voz, v.moto_id, v.foto_id, v.plantilla,
               v.creditos_estimados, v.creditos_reales, v.created_at, v.updated_at, v.enviado_paso3_at, v.narracion_id, v.accion,
               trim(concat_ws(' ', m.marca, m.modelo)) AS moto,
               (SELECT p.email FROM public.profiles p WHERE p.id = v.created_by) AS creador,
               n.audio_url, n.duracion AS duracion_voz, n.alineacion IS NOT NULL AS con_tiempos,
               (SELECT j.status FROM public.hermes_publication_jobs j
                 WHERE j.tenant_id = v_t AND v.video_url IS NOT NULL AND j.media_url = v.video_url
                 ORDER BY (j.status = 'published') DESC, j.created_at DESC LIMIT 1) AS publicacion
          FROM public.videos_ia_proyectos v
          LEFT JOIN public.videos_ia_motos m ON m.id = v.moto_id
          LEFT JOIN public.videos_ia_narraciones n ON n.id = v.narracion_id
         WHERE v.tenant_id = v_t
         ORDER BY v.created_at DESC
         LIMIT LEAST(GREATEST(p_limite, 1), 200)) x), '[]'::jsonb);
END $fn$;

-- Pasar las zonas (y sus artículos) de una foto a otra de la misma moto: quedan «por revisar».
CREATE OR REPLACE FUNCTION public.videos_ia_duplicar_zonas(p_desde uuid, p_a uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE v_t uuid := public.get_user_tenant(); v_a public.videos_ia_fotos; z record; v_nueva uuid; v_n int := 0;
BEGIN
  IF NOT public.equipo_ia_permitido() THEN RAISE EXCEPTION 'Este módulo es del dueño.'; END IF;
  SELECT * INTO v_a FROM public.videos_ia_fotos WHERE id = p_a AND tenant_id = v_t;
  IF v_a.id IS NULL OR NOT EXISTS (SELECT 1 FROM public.videos_ia_fotos WHERE id = p_desde AND tenant_id = v_t) THEN
    RAISE EXCEPTION 'Esas fotos no son de esta empresa.';
  END IF;
  FOR z IN SELECT * FROM public.videos_ia_zonas WHERE foto_id = p_desde ORDER BY orden LOOP
    INSERT INTO public.videos_ia_zonas (tenant_id, foto_id, foto_version, nombre, poligonos, punto, color, intensidad, orden, revisar)
    VALUES (v_t, p_a, v_a.version, z.nombre, z.poligonos, z.punto, z.color, z.intensidad, z.orden, true)
    RETURNING id INTO v_nueva;
    INSERT INTO public.videos_ia_zona_productos (zona_id, producto_id, tenant_id, confirmado_por)
    SELECT v_nueva, zp.producto_id, v_t, auth.uid() FROM public.videos_ia_zona_productos zp WHERE zp.zona_id = z.id;
    v_n := v_n + 1;
  END LOOP;
  RETURN jsonb_build_object('ok', true, 'zonas', v_n);
END $fn$;

CREATE OR REPLACE FUNCTION public.videos_ia_pedir_voces()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  IF NOT public.equipo_ia_permitido() THEN RAISE EXCEPTION 'Este módulo es del dueño.'; END IF;
  INSERT INTO public.videos_ia_voz_config (tenant_id, pedir_voces) VALUES (public.get_user_tenant(), true)
  ON CONFLICT (tenant_id) DO UPDATE SET pedir_voces = true;
  RETURN jsonb_build_object('ok', true);
END $fn$;

REVOKE ALL ON FUNCTION public.videos_ia_candidatos(uuid), public.videos_ia_pedir(uuid, text), public.videos_ia_cancelar(uuid),
  public.videos_ia_enviado_paso3(uuid), public.videos_ia_lista(integer), public.videos_ia_duplicar_zonas(uuid, uuid),
  public.videos_ia_pedir_voces() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.videos_ia_candidatos(uuid), public.videos_ia_pedir(uuid, text), public.videos_ia_cancelar(uuid),
  public.videos_ia_enviado_paso3(uuid), public.videos_ia_lista(integer), public.videos_ia_duplicar_zonas(uuid, uuid),
  public.videos_ia_pedir_voces() TO authenticated;

-- ── El worker de la PC ───────────────────────────────────────────────
ALTER TABLE hermes.equipo_permisos_escena DROP CONSTRAINT IF EXISTS equipo_permisos_escena_formato_check;
ALTER TABLE hermes.equipo_permisos_escena ADD CONSTRAINT equipo_permisos_escena_formato_check
  CHECK (formato = ANY (ARRAY['feed', 'historia', 'toma', 'video', 'video_sup', 'video_ia', 'audio_ia']));

-- Toma un video de la cola y entrega TODO lo que hace falta (datos verificados ahora).
CREATE OR REPLACE FUNCTION hermes.videos_ia_tomar()
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE v public.videos_ia_proyectos; f public.videos_ia_fotos; m public.videos_ia_motos; ce record; vc public.videos_ia_voz_config;
BEGIN
  -- Atascados tres veces: error a la vista.
  UPDATE public.videos_ia_proyectos
     SET estado = 'error', error = COALESCE(error, 'No se pudo terminar en 3 intentos.'), paso = NULL
   WHERE estado IN ('generando_narracion', 'preparando_fotos', 'renderizando')
     AND tomado_at < now() - interval '20 minutes' AND intentos >= 3;

  SELECT * INTO v FROM public.videos_ia_proyectos
   WHERE estado = 'pendiente'
      OR (estado IN ('generando_narracion', 'preparando_fotos', 'renderizando') AND tomado_at < now() - interval '20 minutes')
   ORDER BY created_at
   LIMIT 1
   FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN NULL; END IF;

  UPDATE public.videos_ia_proyectos
     SET estado = 'generando_narracion', progreso = 1, paso = 'tomado', tomado_at = now(), intentos = intentos + 1, error = NULL
   WHERE id = v.id;

  SELECT * INTO f FROM public.videos_ia_fotos WHERE id = v.foto_id;
  SELECT * INTO m FROM public.videos_ia_motos WHERE id = f.moto_id;
  SELECT COALESCE(NULLIF(btrim(c.nombre), ''), 'nuestra tienda') AS nombre, c.logo_url, c.telefono,
         COALESCE(NULLIF(btrim(c.direccion), ''), NULLIF(btrim(c.direccion1), '')) AS direccion
    INTO ce FROM public.config_empresa c WHERE c.tenant_id = v.tenant_id;
  SELECT * INTO vc FROM public.videos_ia_voz_config WHERE tenant_id = v.tenant_id;

  RETURN json_build_object(
    'id', v.id, 'tenant_id', v.tenant_id, 'accion', v.accion, 'intento', v.intentos + 1,
    'formato', v.formato, 'plantilla', v.plantilla, 'guion', v.guion, 'ajustes', v.ajustes, 'opciones', v.opciones,
    'voz', COALESCE(v.voz, to_jsonb(vc) - 'voces' - 'creditos' - 'tenant_id' - 'pedir_voces' - 'voces_at' - 'updated_at'),
    'moto', json_build_object('marca', m.marca, 'modelo', m.modelo, 'cilindraje', m.cilindraje,
                              'foto', f.url, 'ancho', f.ancho, 'alto', f.alto),
    'empresa', json_build_object('nombre', ce.nombre, 'logo', ce.logo_url, 'telefono', ce.telefono, 'direccion', ce.direccion),
    'escenas', (SELECT json_agg(json_build_object(
                    'zona_id', z.id, 'nombre', COALESCE(NULLIF(btrim(e.value ->> 'nombre'), ''), z.nombre),
                    'poligonos', z.poligonos, 'punto', z.punto, 'color', z.color, 'intensidad', z.intensidad,
                    'revisar', z.revisar OR z.foto_id <> v.foto_id,
                    'producto_id', p.id, 'codigo', p.codigo, 'descripcion', p.descripcion, 'precio', p.precio,
                    'foto', p.imagen_url, 'activo', p.activo,
                    'existencia', COALESCE(public.get_stock_actual(p.id), 0)) ORDER BY e.ordinality)
                  FROM jsonb_array_elements(v.escenas) WITH ORDINALITY e
                  LEFT JOIN public.videos_ia_zonas z ON z.id = (e.value ->> 'zona_id')::uuid
                  LEFT JOIN public.productos p ON p.id = (e.value ->> 'producto_id')::uuid AND p.tenant_id = v.tenant_id));
END $fn$;

CREATE OR REPLACE FUNCTION hermes.videos_ia_avance(p_id uuid, p_estado text, p_progreso integer, p_paso text)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  IF p_estado NOT IN ('generando_narracion', 'preparando_fotos', 'renderizando') THEN
    RETURN json_build_object('ok', false, 'motivo', 'estado no válido');
  END IF;
  UPDATE public.videos_ia_proyectos
     SET estado = p_estado, progreso = LEAST(99, GREATEST(0, p_progreso)), paso = left(p_paso, 120), tomado_at = now()
   WHERE id = p_id AND estado IN ('generando_narracion', 'preparando_fotos', 'renderizando');
  -- Cancelado desde la pantalla: el worker para.
  RETURN json_build_object('ok', FOUND);
END $fn$;

CREATE OR REPLACE FUNCTION hermes.videos_ia_narracion_buscar(p_tenant uuid, p_huella text)
RETURNS json
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
  SELECT row_to_json(n) FROM public.videos_ia_narraciones n WHERE n.tenant_id = p_tenant AND n.huella = p_huella;
$fn$;

-- Permiso de un uso para subir el MP4 ('video_ia') o la voz ('audio_ia') por creativo-escena.
CREATE OR REPLACE FUNCTION hermes.videos_ia_permiso(p_id uuid, p_tipo text)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions', 'pg_temp'
AS $fn$
DECLARE v record; v_token text;
BEGIN
  IF p_tipo NOT IN ('video_ia', 'audio_ia') THEN RETURN json_build_object('ok', false, 'motivo', 'tipo no válido'); END IF;
  SELECT id, tenant_id, estado INTO v FROM public.videos_ia_proyectos WHERE id = p_id;
  IF v.id IS NULL OR v.estado NOT IN ('generando_narracion', 'preparando_fotos', 'renderizando') THEN
    RETURN json_build_object('ok', false, 'motivo', 'ese video no se está armando');
  END IF;
  DELETE FROM hermes.equipo_permisos_escena WHERE expira_en < now() - interval '1 day';
  v_token := encode(gen_random_bytes(24), 'hex');
  INSERT INTO hermes.equipo_permisos_escena (sha256, tenant_id, mensaje_id, formato)
  VALUES (encode(digest(v_token, 'sha256'), 'hex'), v.tenant_id, v.id, p_tipo);
  RETURN json_build_object('ok', true, 'token', v_token,
    'url', 'https://zdvxowpuklbypweyqqki.supabase.co/functions/v1/creativo-escena');
END $fn$;

-- La voz grabada (o reutilizada): queda para el próximo video con el mismo texto.
CREATE OR REPLACE FUNCTION hermes.videos_ia_narracion_guardar(p_id uuid, p_huella text, p_texto text, p_proveedor text,
  p_voz_id text, p_modelo text, p_ajustes jsonb, p_audio_url text, p_alineacion jsonb, p_duracion numeric,
  p_caracteres integer, p_creditos integer)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE v public.videos_ia_proyectos; v_n uuid;
BEGIN
  SELECT * INTO v FROM public.videos_ia_proyectos WHERE id = p_id;
  IF v.id IS NULL OR v.estado NOT IN ('generando_narracion', 'preparando_fotos', 'renderizando') THEN
    RETURN json_build_object('ok', false, 'motivo', 'ese video ya no se está armando');
  END IF;
  INSERT INTO public.videos_ia_narraciones (tenant_id, huella, texto, proveedor, voz_id, modelo, ajustes, audio_url,
                                            alineacion, duracion, caracteres, creditos)
  VALUES (v.tenant_id, p_huella, p_texto, p_proveedor, p_voz_id, p_modelo, p_ajustes, p_audio_url,
          p_alineacion, p_duracion, p_caracteres, COALESCE(p_creditos, 0))
  ON CONFLICT (tenant_id, huella) DO UPDATE SET huella = EXCLUDED.huella
  RETURNING id INTO v_n;
  UPDATE public.videos_ia_proyectos
     SET narracion_id = v_n, creditos_reales = creditos_reales + COALESCE(p_creditos, 0),
         estado = CASE WHEN accion = 'narracion' THEN 'narracion_lista' ELSE estado END,
         progreso = CASE WHEN accion = 'narracion' THEN 100 ELSE progreso END,
         paso = CASE WHEN accion = 'narracion' THEN NULL ELSE paso END
   WHERE id = v.id;
  RETURN json_build_object('ok', true, 'narracion_id', v_n);
END $fn$;

CREATE OR REPLACE FUNCTION hermes.videos_ia_guardar(p_id uuid, p_url text, p_duracion numeric)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  UPDATE public.videos_ia_proyectos
     SET estado = 'completado', video_url = p_url, duracion = p_duracion, progreso = 100, paso = NULL, error = NULL
   WHERE id = p_id AND estado IN ('generando_narracion', 'preparando_fotos', 'renderizando');
  RETURN json_build_object('ok', FOUND);
END $fn$;

CREATE OR REPLACE FUNCTION hermes.videos_ia_error(p_id uuid, p_error text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
  UPDATE public.videos_ia_proyectos
     SET estado = CASE WHEN intentos >= 3 OR p_error LIKE 'DEFINITIVO:%' THEN 'error' ELSE 'pendiente' END,
         error = left(regexp_replace(p_error, '^DEFINITIVO:\s*', ''), 400), paso = NULL
   WHERE id = p_id AND estado IN ('generando_narracion', 'preparando_fotos', 'renderizando');
$fn$;

-- Voces de ElevenLabs: la pantalla las pide, el worker las trae (con su llave) y las deja aquí.
CREATE OR REPLACE FUNCTION hermes.videos_ia_voces_tomar()
RETURNS json
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
  UPDATE public.videos_ia_voz_config SET pedir_voces = false
   WHERE tenant_id = (SELECT tenant_id FROM public.videos_ia_voz_config WHERE pedir_voces ORDER BY updated_at LIMIT 1)
  RETURNING json_build_object('tenant_id', tenant_id);
$fn$;

CREATE OR REPLACE FUNCTION hermes.videos_ia_voces_guardar(p_tenant uuid, p_voces jsonb, p_creditos jsonb)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
  UPDATE public.videos_ia_voz_config SET voces = p_voces, creditos = p_creditos, voces_at = now() WHERE tenant_id = p_tenant;
$fn$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['hermes.videos_ia_tomar()', 'hermes.videos_ia_avance(uuid, text, integer, text)',
    'hermes.videos_ia_narracion_buscar(uuid, text)', 'hermes.videos_ia_permiso(uuid, text)',
    'hermes.videos_ia_narracion_guardar(uuid, text, text, text, text, text, jsonb, text, jsonb, numeric, integer, integer)',
    'hermes.videos_ia_guardar(uuid, text, numeric)', 'hermes.videos_ia_error(uuid, text)',
    'hermes.videos_ia_voces_tomar()', 'hermes.videos_ia_voces_guardar(uuid, jsonb, jsonb)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO hermes_readonly', f);
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
SELECT public.registrar_migracion('videos_ia.sql');
