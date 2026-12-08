-- ============================================================
-- tienda_mi_moto.sql (08/12/2026) — PENDIENTE DE APROBACIÓN
-- ------------------------------------------------------------
-- Tienda en línea (Repuestos Morla primero, sirve a toda empresa con
-- feat_tienda):
--   · «Mi moto»: marca → modelo, SOLO los modelos de la propia empresa que
--     tienen al menos una pieza publicada (ecommerce_visible). Un modelo con
--     todas sus piezas agotadas sale igual. Nada de listas genéricas ni de
--     modelos de otra empresa (mo.tenant_id = la empresa de la tienda).
--     No se agrupan versiones: PRUSS y PRUSS 200 son modelos distintos; solo
--     se juntan los que se escriben IGUAL (mismo slug) dentro de la marca.
--   · Catálogo filtrado por modelo exacto (antes: ILIKE '%nombre%', que
--     mezclaba PRUSS con PRUSS 200), con o sin agotados, y la ficha con sus
--     modelos compatibles.
--   · Carrito: revisar precio y existencia en el servidor antes de mandar la
--     solicitud por WhatsApp (solo LEE: no reserva, no cobra, no descuenta).
--   · «Avísame cuando vuelva»: entra a solicitudes_clientes (el mismo aviso
--     de reposición: detector de llegada, panel Solicitudes, orden de compra)
--     sin duplicar por pieza + teléfono. Sin conversación de CRM, el aviso al
--     cliente NO sale solo (crm_llegadas_tomar exige el chat): lo da una persona.
--   · mcp_tienda_enlaces: para el agente. Enlaces SOLO de lo publicado.
--
-- No toca get_productos_tienda / get_filtros_tienda / registrar_lead_tienda
-- (la tienda publicada hoy las usa): estas son funciones nuevas.
-- Todo lo que ve un visitante (anon) es lo publicado de esa empresa.
-- ============================================================

-- Slug para URLs: "TVS Stryker 125" → "tvs-stryker-125".
CREATE OR REPLACE FUNCTION public._tienda_slug(p text)
RETURNS text
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $function$
  SELECT btrim(regexp_replace(lower(public._sin_tildes(COALESCE(p, ''))), '[^a-z0-9]+', '-', 'g'), '-');
$function$;
REVOKE ALL ON FUNCTION public._tienda_slug(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._tienda_slug(text) TO service_role;

-- La empresa de la tienda por su dominio (activa y con tienda encendida).
CREATE OR REPLACE FUNCTION public._tienda_tenant(p_dominio text)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT t.id FROM public.tenants t
   WHERE t.dominio = p_dominio AND t.activo = true AND COALESCE(t.feat_tienda, false) = true
   ORDER BY t.id
   LIMIT 1;
$function$;
REVOKE ALL ON FUNCTION public._tienda_tenant(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._tienda_tenant(text) TO service_role;

-- Las piezas PUBLICADAS de una empresa, con existencia y modelos compatibles
-- (modelos_ids y también modelo_id, como el buscador del agente).
CREATE OR REPLACE FUNCTION public._tienda_piezas(p_tenant uuid)
RETURNS TABLE(id uuid, codigo text, descripcion text, ecommerce_descripcion text, precio numeric,
              imagen_url text, slug text, referencia text, marca_nombre text, tipo_nombre text,
              orden integer, existencia numeric, modelos uuid[])
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT p.id, p.codigo, p.descripcion, p.ecommerce_descripcion,
         round(COALESCE(p.precio, 0), 2),
         NULLIF(btrim(COALESCE(p.imagen_url, '')), ''),
         p.ecommerce_slug, p.referencia, m.nombre, tp.nombre,
         COALESCE(p.ecommerce_orden, 0),
         GREATEST(COALESCE(public.get_stock_actual(p.id), 0), 0),
         ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(p.modelos_ids, '{}'::uuid[])
                 || CASE WHEN p.modelo_id IS NULL THEN '{}'::uuid[] ELSE ARRAY[p.modelo_id] END) x)
  FROM public.productos p
  LEFT JOIN public.marcas m ON m.id = p.marca_id
  LEFT JOIN public.tipos_producto tp ON tp.id = p.tipo_id
  WHERE p.tenant_id = p_tenant
    AND p.ecommerce_visible = true
    AND COALESCE(p.activo, true)
    AND NULLIF(btrim(COALESCE(p.ecommerce_slug, '')), '') IS NOT NULL;
$function$;
REVOKE ALL ON FUNCTION public._tienda_piezas(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._tienda_piezas(uuid) TO service_role;

-- Los modelos de la tienda: de la empresa, activos, con alguna pieza publicada.
-- Fuera los que a la vista no son una moto (restos de la migración): el que se
-- llama igual que su marca ("HAO" de HAO) o es el principio de ella ("PC" de PC
-- RACING), igual que un tipo de pieza de la empresa ("ACEITE"), una
-- especificación de aceite ("4T", "10W40") o "UNIVERSAL"/"GENERICO".
-- Se juntan solo los que se escriben igual sin contar espacios ni guiones
-- ("hlx 125" y "HLX125"); PRUSS y PRUSS 200 siguen separados.
CREATE OR REPLACE FUNCTION public._tienda_modelos(p_tenant uuid)
RETURNS TABLE(marca text, marca_slug text, modelo text, modelo_slug text, ids uuid[],
              disponibles integer, total integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  WITH pz AS (SELECT * FROM public._tienda_piezas(p_tenant)),
  mm AS (
    SELECT mo.id, mo.nombre, ma.nombre AS marca,
           public._tienda_slug(ma.nombre) AS ms, public._tienda_slug(mo.nombre) AS ss,
           replace(public._tienda_slug(mo.nombre), '-', '') AS sk
    FROM public.modelos mo
    JOIN public.marcas ma ON ma.id = mo.marca_id
    WHERE mo.tenant_id = p_tenant
      AND COALESCE(mo.activo, true)
      AND (ma.tenant_id = p_tenant OR ma.tenant_id IS NULL)
  ),
  ok AS (
    SELECT * FROM mm
    WHERE ss <> '' AND ms <> '' AND ss <> ms AND left(ms, length(ss) + 1) <> ss || '-'
      AND sk !~ '^([0-9]+w[0-9]+|[24]t)$'
      AND sk NOT IN ('universal', 'generico', 'generica', 'varios', 'todas', 'todos')
      AND NOT EXISTS (SELECT 1 FROM public.tipos_producto t
                       WHERE t.tenant_id = p_tenant AND public._tienda_slug(t.nombre) = mm.ss)
  )
  -- El nombre que se muestra: el escrito en mayúsculas si hay varios ("HLX125", no "hlx 125").
  SELECT min(ok.marca), ok.ms,
         (array_agg(ok.nombre ORDER BY (upper(ok.nombre) = ok.nombre) DESC, ok.nombre))[1],
         public._tienda_slug((array_agg(ok.nombre ORDER BY (upper(ok.nombre) = ok.nombre) DESC, ok.nombre))[1]),
         array_agg(DISTINCT ok.id),
         count(DISTINCT pz.id) FILTER (WHERE pz.existencia > 0)::int,
         count(DISTINCT pz.id)::int
  FROM ok
  JOIN pz ON ok.id = ANY (pz.modelos)
  GROUP BY ok.ms, ok.sk;
$function$;
REVOKE ALL ON FUNCTION public._tienda_modelos(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._tienda_modelos(uuid) TO service_role;

-- «Mi moto»: [{marca, slug, modelos: [{nombre, slug, disponibles, total}]}]
CREATE OR REPLACE FUNCTION public.get_tienda_motos(p_dominio text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public._tienda_tenant(p_dominio);
BEGIN
  IF v_tenant IS NULL THEN RETURN '[]'::jsonb; END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object('marca', b.marca, 'slug', b.marca_slug, 'modelos', b.modelos) ORDER BY b.marca)
    FROM (
      SELECT min(marca) AS marca, marca_slug,
             jsonb_agg(jsonb_build_object('nombre', modelo, 'slug', modelo_slug,
                                          'disponibles', disponibles, 'total', total) ORDER BY modelo) AS modelos
      FROM public._tienda_modelos(v_tenant)
      GROUP BY marca_slug
    ) b), '[]'::jsonb);
END
$function$;
REVOKE ALL ON FUNCTION public.get_tienda_motos(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_tienda_motos(text) TO anon, authenticated, service_role;

-- Catálogo: por moto exacta (marca + modelo por slug), texto, tipo; con o sin agotados.
-- Devuelve también cuántas hay disponibles y agotadas con esos filtros, y los
-- tipos que hay (para los chips).
CREATE OR REPLACE FUNCTION public.get_catalogo_tienda(
  p_dominio  text,
  p_marca    text DEFAULT NULL,
  p_modelo   text DEFAULT NULL,
  p_buscar   text DEFAULT NULL,
  p_tipo     text DEFAULT NULL,
  p_agotados boolean DEFAULT false,
  p_limit    integer DEFAULT 24,
  p_offset   integer DEFAULT 0)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant  uuid := public._tienda_tenant(p_dominio);
  v_ids     uuid[];
  v_moto    jsonb;
  v_pal     text[];
  v_lim     int := GREATEST(1, LEAST(COALESCE(p_limit, 24), 60));
  v_off     int := GREATEST(0, LEAST(COALESCE(p_offset, 0), 5000));
  v_out     jsonb;
BEGIN
  IF v_tenant IS NULL THEN RETURN jsonb_build_object('ok', false, 'productos', '[]'::jsonb); END IF;

  IF NULLIF(btrim(COALESCE(p_modelo, '')), '') IS NOT NULL THEN
    SELECT m.ids, jsonb_build_object('marca', m.marca, 'marca_slug', m.marca_slug,
                                     'modelo', m.modelo, 'modelo_slug', m.modelo_slug)
      INTO v_ids, v_moto
      FROM public._tienda_modelos(v_tenant) m
     WHERE replace(m.modelo_slug, '-', '') = replace(public._tienda_slug(p_modelo), '-', '')
       AND (NULLIF(btrim(COALESCE(p_marca, '')), '') IS NULL OR m.marca_slug = public._tienda_slug(p_marca))
     ORDER BY m.marca_slug
     LIMIT 1;
    IF v_ids IS NULL THEN
      RETURN jsonb_build_object('ok', true, 'moto_no_encontrada', true, 'productos', '[]'::jsonb,
                                'disponibles', 0, 'agotadas', 0, 'tipos', '[]'::jsonb);
    END IF;
  END IF;

  -- Cada palabra tiene que estar (sin tildes, sin mayúsculas). strpos: sin comodines.
  v_pal := ARRAY(SELECT w FROM regexp_split_to_table(lower(public._sin_tildes(btrim(COALESCE(p_buscar, '')))), '\s+') w
                  WHERE length(w) > 0 LIMIT 8);

  WITH base AS (
    SELECT pz.* FROM public._tienda_piezas(v_tenant) pz
    WHERE (v_ids IS NULL OR pz.modelos && v_ids)
      AND (cardinality(v_pal) = 0 OR NOT EXISTS (
            SELECT 1 FROM unnest(v_pal) w
             WHERE strpos(lower(public._sin_tildes(concat_ws(' ', pz.descripcion, pz.codigo, pz.referencia, pz.marca_nombre, pz.tipo_nombre))), w) = 0))
  ),
  con_tipo AS (
    SELECT * FROM base
    WHERE NULLIF(btrim(COALESCE(p_tipo, '')), '') IS NULL OR public._tienda_slug(tipo_nombre) = public._tienda_slug(p_tipo)
  ),
  vista AS (
    SELECT * FROM con_tipo WHERE COALESCE(p_agotados, false) OR existencia > 0
  )
  SELECT jsonb_build_object(
    'ok', true,
    'moto', v_moto,
    'disponibles', (SELECT count(*) FROM con_tipo WHERE existencia > 0),
    'agotadas', (SELECT count(*) FROM con_tipo WHERE existencia <= 0),
    'total', (SELECT count(*) FROM vista),
    'tipos', COALESCE((SELECT jsonb_agg(jsonb_build_object('nombre', t.nombre, 'slug', t.slug, 'n', t.n) ORDER BY t.nombre)
                         FROM (SELECT min(tipo_nombre) AS nombre, public._tienda_slug(tipo_nombre) AS slug, count(*) AS n
                                 FROM base WHERE tipo_nombre IS NOT NULL
                                  AND (COALESCE(p_agotados, false) OR existencia > 0)
                                GROUP BY 2) t), '[]'::jsonb),
    'productos', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                    'id', v.id, 'codigo', v.codigo, 'descripcion', v.descripcion, 'precio', v.precio,
                    'imagen_url', v.imagen_url, 'slug', v.slug, 'referencia', v.referencia,
                    'marca_nombre', v.marca_nombre, 'tipo_nombre', v.tipo_nombre,
                    'existencia', v.existencia) ORDER BY v.existencia <= 0, v.orden, v.descripcion, v.id)
                  FROM (SELECT * FROM vista ORDER BY existencia <= 0, orden, descripcion, id LIMIT v_lim OFFSET v_off) v), '[]'::jsonb))
  INTO v_out;
  RETURN v_out;
END
$function$;
REVOKE ALL ON FUNCTION public.get_catalogo_tienda(text, text, text, text, text, boolean, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_catalogo_tienda(text, text, text, text, text, boolean, integer, integer) TO anon, authenticated, service_role;

-- Ficha: la pieza publicada y los modelos de la tienda con los que es compatible.
CREATE OR REPLACE FUNCTION public.get_ficha_tienda(p_dominio text, p_slug text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public._tienda_tenant(p_dominio);
  v_out    jsonb;
BEGIN
  IF v_tenant IS NULL OR NULLIF(btrim(COALESCE(p_slug, '')), '') IS NULL THEN RETURN NULL; END IF;
  SELECT jsonb_build_object(
           'id', pz.id, 'codigo', pz.codigo, 'descripcion', pz.descripcion,
           'ecommerce_descripcion', pz.ecommerce_descripcion, 'precio', pz.precio,
           'imagen_url', pz.imagen_url, 'slug', pz.slug, 'referencia', pz.referencia,
           'marca_nombre', pz.marca_nombre, 'tipo_nombre', pz.tipo_nombre, 'existencia', pz.existencia,
           'compatibles', COALESCE((SELECT jsonb_agg(jsonb_build_object('marca', m.marca, 'marca_slug', m.marca_slug,
                                                                        'modelo', m.modelo, 'modelo_slug', m.modelo_slug)
                                                     ORDER BY m.marca, m.modelo)
                                      FROM public._tienda_modelos(v_tenant) m
                                     WHERE m.ids && pz.modelos), '[]'::jsonb))
    INTO v_out
    FROM public._tienda_piezas(v_tenant) pz
   WHERE pz.slug = p_slug
   ORDER BY pz.id
   LIMIT 1;
  RETURN v_out;
END
$function$;
REVOKE ALL ON FUNCTION public.get_ficha_tienda(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_ficha_tienda(text, text) TO anon, authenticated, service_role;

-- Carrito: precio y existencia de HOY de lo que el cliente tiene en la lista.
-- p_items: [{id, cantidad, precio}] (el precio es el que vio). Solo lee.
CREATE OR REPLACE FUNCTION public.revisar_carrito_tienda(p_dominio text, p_items jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public._tienda_tenant(p_dominio);
  v_out    jsonb;
BEGIN
  IF v_tenant IS NULL THEN RETURN jsonb_build_object('ok', false, 'items', '[]'::jsonb); END IF;
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' THEN RETURN jsonb_build_object('ok', false, 'items', '[]'::jsonb); END IF;

  WITH pedidos AS (
    SELECT DISTINCT ON (x.id) x.id, x.cantidad, x.precio
    FROM (
      SELECT CASE WHEN e->>'id' ~* '^[0-9a-f-]{36}$' THEN (e->>'id')::uuid END AS id,
             GREATEST(1, LEAST(COALESCE(CASE WHEN e->>'cantidad' ~ '^[0-9]{1,4}$' THEN (e->>'cantidad')::int END, 1), 999)) AS cantidad,
             CASE WHEN e->>'precio' ~ '^[0-9]+(\.[0-9]+)?$' THEN round((e->>'precio')::numeric, 2) END AS precio
      FROM (SELECT e FROM jsonb_array_elements(p_items) e LIMIT 40) s
    ) x
    WHERE x.id IS NOT NULL
    ORDER BY x.id
  ),
  r AS (
    SELECT d.id, d.cantidad, d.precio AS precio_visto,
           pz.id IS NOT NULL AS publicado, pz.codigo, pz.descripcion, pz.precio, pz.existencia, pz.slug, pz.imagen_url
    FROM pedidos d
    LEFT JOIN public._tienda_piezas(v_tenant) pz ON pz.id = d.id
  )
  SELECT jsonb_build_object(
    'ok', true,
    'hay_cambios', COALESCE(bool_or(NOT r.publicado OR r.existencia < r.cantidad
                                    OR (r.precio_visto IS NOT NULL AND r.precio <> r.precio_visto)), false),
    'items', COALESCE(jsonb_agg(jsonb_build_object(
               'id', r.id, 'publicado', r.publicado, 'codigo', r.codigo, 'descripcion', r.descripcion,
               'precio', r.precio, 'precio_visto', r.precio_visto,
               'cambio_precio', r.publicado AND r.precio_visto IS NOT NULL AND r.precio <> r.precio_visto,
               'existencia', r.existencia, 'cantidad', r.cantidad,
               'alcanza', r.publicado AND r.existencia >= r.cantidad,
               'slug', r.slug, 'imagen_url', r.imagen_url)), '[]'::jsonb))
  INTO v_out
  FROM r;
  RETURN v_out;
END
$function$;
REVOKE ALL ON FUNCTION public.revisar_carrito_tienda(text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.revisar_carrito_tienda(text, jsonb) TO anon, authenticated, service_role;

-- «Avísame cuando vuelva»: una solicitud de cliente (el aviso de reposición).
-- Una sola por pieza + teléfono mientras siga abierta. Solo para lo publicado
-- y agotado. Topes contra abuso (es público).
CREATE OR REPLACE FUNCTION public.avisar_cuando_vuelva_tienda(
  p_dominio text, p_producto_id uuid, p_nombre text, p_telefono text)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public._tienda_tenant(p_dominio);
  v_nombre text := left(btrim(regexp_replace(COALESCE(p_nombre, ''), '\s+', ' ', 'g')), 80);
  v_dig    text := regexp_replace(COALESCE(p_telefono, ''), '\D', '', 'g');
  v_tel    text;
  v_pz     record;
  v_id     uuid;
  v_admin  uuid;
BEGIN
  IF v_tenant IS NULL OR p_producto_id IS NULL THEN RETURN jsonb_build_object('ok', false, 'motivo', 'tienda'); END IF;
  IF length(v_nombre) < 2 THEN RETURN jsonb_build_object('ok', false, 'motivo', 'nombre'); END IF;

  -- Teléfono de RD: 809/829/849 + 7 dígitos, guardado como 1XXXXXXXXXX (igual que el CRM).
  IF length(v_dig) = 10 AND v_dig ~ '^(809|829|849)' THEN v_tel := '1' || v_dig;
  ELSIF length(v_dig) = 11 AND v_dig ~ '^1(809|829|849)' THEN v_tel := v_dig;
  ELSE RETURN jsonb_build_object('ok', false, 'motivo', 'telefono');
  END IF;

  SELECT pz.id, pz.descripcion, pz.existencia INTO v_pz
    FROM public._tienda_piezas(v_tenant) pz WHERE pz.id = p_producto_id;
  IF v_pz.id IS NULL THEN RETURN jsonb_build_object('ok', false, 'motivo', 'pieza'); END IF;
  IF v_pz.existencia > 0 THEN RETURN jsonb_build_object('ok', false, 'motivo', 'hay'); END IF;

  -- Dos clics seguidos no hacen dos avisos.
  PERFORM pg_advisory_xact_lock(hashtextextended('tienda_aviso:' || v_tenant || ':' || p_producto_id || ':' || v_tel, 0));

  SELECT s.id INTO v_id
    FROM public.solicitudes_clientes s
   WHERE s.tenant_id = v_tenant AND s.producto_id = p_producto_id AND s.phone_normalized = v_tel
     AND s.estado IN ('abierta', 'solicitado', 'notificada') AND s.customer_notified_at IS NULL
   ORDER BY s.created_at DESC
   LIMIT 1;
  IF v_id IS NOT NULL THEN RETURN jsonb_build_object('ok', true, 'duplicado', true); END IF;

  -- creado_por es obligatorio y el visitante no tiene usuario: queda a nombre del
  -- administrador de la empresa (el primero), que es quien la ve en Solicitudes.
  SELECT u INTO v_admin FROM (
    SELECT p.id AS u, 1 AS o, p.created_at AS c FROM public.profiles p
     WHERE p.tenant_id = v_tenant AND lower(COALESCE(p.role, '')) IN ('owner', 'admin')
    UNION ALL
    SELECT ue.user_id, 2, NULL FROM public.usuarios_empresas ue
     WHERE ue.tenant_id = v_tenant AND ue.rol IN ('owner', 'admin')
  ) a ORDER BY o, c NULLS LAST, u LIMIT 1;
  IF v_admin IS NULL THEN RETURN jsonb_build_object('ok', false, 'motivo', 'tienda'); END IF;

  IF (SELECT count(*) FROM public.solicitudes_clientes s
       WHERE s.tenant_id = v_tenant AND s.created_from = 'tienda' AND s.phone_normalized = v_tel
         AND s.created_at > now() - interval '1 day') >= 10
     OR (SELECT count(*) FROM public.solicitudes_clientes s
          WHERE s.tenant_id = v_tenant AND s.created_from = 'tienda'
            AND s.created_at > now() - interval '1 hour') >= 60 THEN
    RETURN jsonb_build_object('ok', false, 'motivo', 'limite');
  END IF;

  INSERT INTO public.solicitudes_clientes (
    tenant_id, cliente_nombre, cliente_telefono, producto_id, producto_texto, cantidad_solicitada,
    notas, estado, creado_por, source_channel, created_from, phone_normalized, customer_name_snapshot)
  VALUES (
    v_tenant, v_nombre, v_tel, p_producto_id, v_pz.descripcion, 1,
    'Tienda en línea: «Avísame cuando vuelva». Avisar por WhatsApp; no es compra ni reserva.',
    'abierta', v_admin, 'tienda', 'tienda', v_tel, v_nombre)
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('ok', true, 'duplicado', false);
END
$function$;
REVOKE ALL ON FUNCTION public.avisar_cuando_vuelva_tienda(text, uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.avisar_cuando_vuelva_tienda(text, uuid, text, text) TO anon, authenticated, service_role;

-- La dirección pública de la tienda de una empresa. repuestosmorla.com sirve la
-- tienda de repuestos-morla.pages.dev (igual que src/lib/sitioNegocio.js).
CREATE OR REPLACE FUNCTION public._tienda_url_base(p_tenant uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT CASE t.dominio WHEN 'repuestos-morla.pages.dev' THEN 'https://repuestosmorla.com'
                        ELSE 'https://' || t.dominio END || '/tienda'
  FROM public.tenants t
  WHERE t.id = p_tenant AND t.activo = true AND COALESCE(t.feat_tienda, false) = true
    AND NULLIF(btrim(COALESCE(t.dominio, '')), '') IS NOT NULL;
$function$;
REVOKE ALL ON FUNCTION public._tienda_url_base(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._tienda_url_base(uuid) TO service_role;

-- Herramienta del agente: enlaces de la tienda en línea, SOLO de lo publicado.
--  · p_codigo: la ficha de esa pieza (y el enlace del aviso si está agotada).
--  · p_moto: el catálogo de esa moto y hasta 3 piezas disponibles. Si la moto
--    puede ser varias versiones (PRUSS / PRUSS 200) o el número que dijo no
--    está en ningún modelo, devuelve las opciones para preguntar: no adivina.
-- Nunca devuelve cuántas unidades hay: solo si hay o no.
CREATE OR REPLACE FUNCTION public.mcp_tienda_enlaces(p_moto text DEFAULT NULL, p_codigo text DEFAULT NULL)
RETURNS json
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant();
  v_base   text;
  v_qn     text := public._moto_norm(p_moto);
  v_q      text := lower(public._sin_tildes(btrim(COALESCE(p_moto, ''))));
  v_nums   text[] := ARRAY(SELECT m[1] FROM regexp_matches(COALESCE(p_moto, ''), '([0-9]{1,4})', 'g') m);
  v_qk     text := replace(public._tienda_slug(p_moto), '-', '');
  v_pz     record;
  v_cands  jsonb;
  v_n      int;
  v_m      record;
  v_piezas json;
BEGIN
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'Sin sesión: no se pudo determinar la empresa'; END IF;
  v_base := public._tienda_url_base(v_tenant);
  IF v_base IS NULL THEN
    RETURN json_build_object('ok', false, 'tienda', false, 'nota', 'Esta empresa no tiene tienda en línea: no mandes enlaces.');
  END IF;

  -- Una pieza por su código.
  IF NULLIF(btrim(COALESCE(p_codigo, '')), '') IS NOT NULL THEN
    SELECT pz.* INTO v_pz FROM public._tienda_piezas(v_tenant) pz
     WHERE lower(pz.codigo) = lower(btrim(p_codigo)) ORDER BY pz.id LIMIT 1;
    IF v_pz.id IS NULL THEN
      RETURN json_build_object('ok', false, 'publicada', false,
        'nota', 'Esa pieza no está publicada en la tienda en línea: no mandes enlace.');
    END IF;
    RETURN json_build_object('ok', true, 'publicada', true,
      'pieza', json_build_object('codigo', v_pz.codigo, 'descripcion', v_pz.descripcion, 'precio', v_pz.precio,
                                 'disponible', v_pz.existencia > 0, 'enlace', v_base || '/' || v_pz.slug),
      'aviso', CASE WHEN v_pz.existencia <= 0 THEN v_base || '/' || v_pz.slug || '?avisar=1' END,
      'nota', CASE WHEN v_pz.existencia <= 0
                   THEN 'Agotada: ofrece el enlace del aviso, sin prometer cuándo llega.'
                   ELSE 'Contesta primero lo que pidió y después manda la ficha.' END);
  END IF;

  IF length(v_q) < 2 THEN
    RETURN json_build_object('ok', false, 'nota', 'Falta la moto o el código de la pieza.');
  END IF;

  -- Los modelos de la tienda que se parecen a lo que dijo.
  WITH m AS (
    SELECT tm.*, btrim(concat_ws(' ', tm.marca, tm.modelo)) AS nombre,
           GREATEST(public.similarity(public._moto_norm(concat_ws(' ', tm.marca, tm.modelo)), v_qn),
                    public.similarity(public._moto_norm(tm.modelo), v_qn),
                    CASE WHEN length(v_qn) >= 3 AND length(public._moto_norm(tm.modelo)) >= 3
                              AND (strpos(v_qn, public._moto_norm(tm.modelo)) > 0
                                   OR strpos(public._moto_norm(tm.modelo), v_qn) > 0) THEN 0.9 ELSE 0 END) AS sim,
           (SELECT count(*) FROM unnest(v_nums) n WHERE tm.modelo ~ ('(^|[^0-9])' || n || '([^0-9]|$)')) AS nums_ok,
           -- Lo escribió tal cual ("sx2", "tvs stryker 125"): sin espacios ni guiones.
           v_qk IN (replace(tm.modelo_slug, '-', ''), replace(tm.marca_slug || tm.modelo_slug, '-', '')) AS exacto
    FROM public._tienda_modelos(v_tenant) tm
  ), buenos AS (
    SELECT * FROM m WHERE sim >= 0.45
  ), mejor0 AS (
    SELECT * FROM buenos
    WHERE sim >= (SELECT max(sim) FROM buenos) - 0.1
      AND (cardinality(v_nums) = 0 OR nums_ok = (SELECT max(nums_ok) FROM buenos))
  ), mejor AS (
    -- Con número y escrito tal cual, ese modelo ("sx2" es SX2, no GY3-SX2). Sin número,
    -- "stryker" puede ser STRYKER o STRYKER 125: se pregunta.
    SELECT * FROM mejor0
    WHERE NOT (cardinality(v_nums) > 0 AND EXISTS (SELECT 1 FROM mejor0 x WHERE x.exacto)) OR exacto
  )
  SELECT jsonb_agg(jsonb_build_object('nombre', nombre, 'marca_slug', marca_slug, 'modelo_slug', modelo_slug,
                                      'disponibles', disponibles, 'nums_ok', nums_ok, 'ids', ids) ORDER BY sim DESC, nombre),
         count(*)
    INTO v_cands, v_n
    FROM mejor;

  IF COALESCE(v_n, 0) = 0 THEN
    -- ¿La moto existe en la empresa pero no tiene nada publicado?
    IF EXISTS (SELECT 1 FROM public.modelos mo JOIN public.marcas ma ON ma.id = mo.marca_id
                WHERE mo.tenant_id = v_tenant AND COALESCE(mo.activo, true) AND length(v_qn) >= 3
                  AND public.similarity(public._moto_norm(concat_ws(' ', ma.nombre, mo.nombre)), v_qn) >= 0.45) THEN
      RETURN json_build_object('ok', true, 'sin_piezas_en_tienda', true,
        'nota', 'La tienda en línea no tiene piezas publicadas para esa moto: no mandes enlace. Puedes buscar con buscar_piezas.');
    END IF;
    RETURN json_build_object('ok', true, 'sin_piezas', true,
      'nota', 'No hay piezas de esa moto en la tienda en línea: dilo claro, no mandes enlace.');
  END IF;

  -- Dijo un número que no está en ninguno de los modelos parecidos, o hay varias versiones: preguntar.
  IF (cardinality(v_nums) > 0 AND (v_cands->0->>'nums_ok')::int = 0) OR v_n > 1 THEN
    RETURN json_build_object('ok', true, 'preguntar', true,
      'opciones', (SELECT json_agg(c->>'nombre') FROM jsonb_array_elements(v_cands) c),
      'nota', 'Puede ser cualquiera de estas versiones y no todas usan las mismas piezas: pregunta cuál es (sin pedir el año). No mandes enlace todavía.');
  END IF;

  SELECT c->>'nombre' AS nombre, c->>'marca_slug' AS ms, c->>'modelo_slug' AS ss, (c->>'disponibles')::int AS disp,
         ARRAY(SELECT jsonb_array_elements_text(c->'ids'))::uuid[] AS ids
    INTO v_m FROM jsonb_array_elements(v_cands) c LIMIT 1;

  SELECT COALESCE(json_agg(json_build_object('codigo', y.codigo, 'descripcion', y.descripcion, 'precio', y.precio,
                                             'disponible', true, 'enlace', v_base || '/' || y.slug)), '[]'::json)
    INTO v_piezas
    FROM (SELECT pz.codigo, pz.descripcion, pz.precio, pz.slug
            FROM public._tienda_piezas(v_tenant) pz
           WHERE pz.modelos && v_m.ids AND pz.existencia > 0
           ORDER BY pz.orden, pz.descripcion, pz.id
           LIMIT 3) y;

  RETURN json_build_object('ok', true, 'moto', v_m.nombre,
    'enlace', v_base || '?marca=' || v_m.ms || '&moto=' || v_m.ss || CASE WHEN v_m.disp = 0 THEN '&agotados=1' ELSE '' END,
    'hay_disponibles', v_m.disp > 0,
    'piezas', v_piezas,
    'nota', CASE WHEN v_m.disp = 0
                 THEN 'Todas las piezas de esa moto están agotadas: manda el enlace (ahí pueden pedir el aviso), sin prometer cuándo llegan.'
                 ELSE 'Manda el enlace y nombra hasta 3 de estas piezas con su precio.' END);
END
$function$;
REVOKE ALL ON FUNCTION public.mcp_tienda_enlaces(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mcp_tienda_enlaces(text, text) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

DO $$ BEGIN
  IF to_regprocedure('public.registrar_migracion(text)') IS NOT NULL THEN
    PERFORM public.registrar_migracion('tienda_mi_moto.sql');
  END IF;
END $$;
