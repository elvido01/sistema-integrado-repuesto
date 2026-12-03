-- =====================================================================
-- EQUIPO IA: NO PROPONER LO YA PUBLICADO + BOTÓN "NO PROMOCIONAR" (03/12/2026)
-- =====================================================================
-- El dueño: "el sistema tiene que dejar de proponer las mercancías ya
-- publicadas, esto confunde mucho; también hay productos tan comunes que no
-- vale la pena hacer sus promociones: quiero un botón para eso".
--   1. Paso 1 (y la elección diaria de Hermes) ya no propone la pieza que Hermes
--      eligió para hoy. Lo mandado a publicar ya salía 60 días.
--   2. "No promocionar": marca permanente en marketing_promocion_manual (la tabla
--      ya existía para "no lo propongas más" y el Paso 1, Hermes y la reutilización
--      ya la respetan). Con lista y "volver a proponer".
--   3. equipo_artes_publicados: qué artes aprobados ya se publicaron (la barra
--      "Artes aprobados" los esconde).
-- Tomado de prod (_equipo_candidatos_de).
-- =====================================================================

CREATE OR REPLACE FUNCTION public._equipo_candidatos_de(p_tenant uuid, p_limite integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH base AS (
    SELECT p.id, p.codigo, p.descripcion, p.precio, p.costo, p.imagen_url, p.created_at,
           COALESCE(public.get_stock_actual(p.id), 0) AS existencia,
           CASE WHEN p.precio > 0 AND p.costo > 0
                THEN ROUND(((p.precio - p.costo) / p.precio * 100)::numeric, 1) END AS margen_pct,
           CASE WHEN p.costo > 0 THEN p.precio - p.costo END AS ganancia_unidad,
           COALESCE((SELECT SUM(fd.cantidad) FROM public.facturas_detalle fd
                     JOIN public.facturas f ON f.id = fd.factura_id
                     WHERE fd.producto_id = p.id AND f.tenant_id = p_tenant
                       AND f.fecha >= CURRENT_DATE - INTERVAL '30 days'
                       AND f.estado <> 'Anulada'), 0) AS vendidos_30d,
           COALESCE((SELECT SUM(fd.cantidad) FROM public.facturas_detalle fd
                     JOIN public.facturas f ON f.id = fd.factura_id
                     WHERE fd.producto_id = p.id AND f.tenant_id = p_tenant
                       AND f.fecha >= CURRENT_DATE - INTERVAL '60 days'
                       AND f.estado <> 'Anulada'), 0) AS vendidos_60d,
           -- Cuándo se subió la foto: la fecha del archivo en product-images.
           (SELECT o.created_at FROM storage.objects o
             WHERE o.bucket_id = 'product-images'
               AND o.name = regexp_replace(split_part(p.imagen_url, '?', 1), '^.*/product-images/', '')
             LIMIT 1) AS foto_at
    FROM public.productos p
    WHERE p.tenant_id = p_tenant
      AND COALESCE(p.activo, true)
      AND p.precio > 0
      AND COALESCE(p.imagen_url, '') <> ''
  ),
  enr AS (
    SELECT b.*,
           ROUND((b.existencia * COALESCE(b.costo, 0))::numeric, 2) AS capital_inmovilizado,
           upper(split_part(btrim(b.descripcion), ' ', 1)) AS familia
    FROM base b
    -- (05/10/2026, noche) El dueño: "no soy mayorista, con que tenga 1 en
    -- existencia es candidato a publicar". Antes pedía 5 (3 con foto nueva).
    WHERE b.existencia >= 1
  ),
  elegibles AS (
    SELECT e.* FROM enr e
    WHERE NOT EXISTS (
            SELECT 1 FROM public.marketing_promocion_manual m
            WHERE m.tenant_id = p_tenant AND m.producto_id = e.id
              AND (m.permanente OR m.fecha > now() - interval '60 days'))
      -- (06/10/2026) El dueño: "cuando el producto sea mandado a publicar
      -- tiene que desaparecer de la lista por lo menos por 30 días".
      -- (26/11/2026) Subido a 60 días: "14 y 30 días son muy pocos".
      -- Mandado = programado, publicándose o publicado (no borrador ni fallido).
      AND NOT EXISTS (
            SELECT 1 FROM public.hermes_publication_jobs j
            WHERE j.tenant_id = p_tenant AND j.producto_id = e.id
              AND j.status NOT IN ('draft', 'failed', 'cancelled', 'rejected')
              AND COALESCE(j.scheduled_for, j.created_at) > now() - interval '60 days')
      -- (03/12/2026) El dueño: "tiene que dejar de proponer las ya publicadas, esto
      -- confunde". La que Hermes ya eligió para hoy (aunque salga más tarde) ya
      -- tiene su turno: no se propone otra vez en el Paso 1.
      AND NOT EXISTS (
            SELECT 1 FROM public.equipo_auto_elegidas ea
            WHERE ea.tenant_id = p_tenant AND ea.producto_id = e.id
              AND ea.fecha >= (now() AT TIME ZONE 'America/Santo_Domingo')::date)
      AND NOT EXISTS (
            SELECT 1 FROM public.equipo_trabajos w
            WHERE w.tenant_id = p_tenant AND w.tipo = 'promocion'
              AND w.creado_en > now() - interval '14 days'
              AND w.estado <> 'cancelled'
              AND w.peticion LIKE '%' || e.codigo || '%')
  ),
  cajones AS (
    -- (04/10/2026, tarde) Lo que el suplidor está anunciando en Instagram en
    -- los últimos 14 días va ANTES que todo: la gente la está buscando ahora.
    SELECT 'anuncio_suplidor' AS cajon, 0 AS prio, e.*,
           row_number() OVER (ORDER BY e.vendidos_30d DESC) AS pos
    FROM elegibles e
    WHERE EXISTS (SELECT 1 FROM public.equipo_videos_suplidor v
                   WHERE v.tenant_id = p_tenant AND v.producto_id = e.id
                     AND v.created_at > now() - interval '14 days')
    UNION ALL
    -- (05/10/2026) "Subí par de fotos y no se agregan": la que acabas de
    -- fotografiar sale justo detrás de lo que anuncia el suplidor.
    SELECT 'foto_nueva', 1, e.*,
           row_number() OVER (ORDER BY e.foto_at DESC)
    FROM elegibles e WHERE e.foto_at > now() - interval '7 days'
    UNION ALL
    -- (04/10/2026) Lo que se vende va PRIMERO: es el gancho que trae gente.
    SELECT 'mas_vendidos', 2, e.*,
           row_number() OVER (ORDER BY e.vendidos_30d DESC, e.vendidos_60d DESC) AS pos
    FROM elegibles e WHERE e.vendidos_30d > 0
    UNION ALL
    SELECT 'buen_margen', 3, e.*,
           row_number() OVER (ORDER BY e.ganancia_unidad DESC)
    FROM elegibles e WHERE e.margen_pct >= 30
    UNION ALL
    SELECT 'recien_llegados', 4, e.*,
           row_number() OVER (ORDER BY e.created_at DESC)
    FROM elegibles e WHERE e.created_at >= CURRENT_DATE - INTERVAL '21 days'
    UNION ALL
    SELECT 'alta_existencia', 5, e.*,
           row_number() OVER (ORDER BY e.capital_inmovilizado DESC)
    FROM elegibles e WHERE e.existencia > 10 AND e.existencia > 2 * e.vendidos_30d
    UNION ALL
    SELECT 'baja_rotacion', 6, e.*,
           row_number() OVER (ORDER BY e.capital_inmovilizado DESC)
    FROM elegibles e WHERE e.existencia > 5 AND e.vendidos_60d < 3
  ),
  -- Una pieza en varios cajones se queda en el de más prioridad.
  unico AS (
    SELECT DISTINCT ON (c.id) c.* FROM cajones c ORDER BY c.id, c.prio
  ),
  con_ronda AS (
    SELECT u.*, row_number() OVER (PARTITION BY u.cajon ORDER BY u.pos) AS ronda
    FROM unico u
  ),
  con_familia AS (
    SELECT r.*, row_number() OVER (PARTITION BY r.familia ORDER BY r.ronda, r.prio) AS vez_familia
    FROM con_ronda r
  ),
  ordenado AS (
    SELECT c.vez_familia, c.ronda, c.prio,
           CASE c.cajon WHEN 'anuncio_suplidor' THEN 0 WHEN 'foto_nueva' THEN 1 ELSE 2 END AS delante,
           jsonb_build_object(
             'id', c.id, 'codigo', c.codigo, 'descripcion', c.descripcion,
             'precio', c.precio, 'costo', c.costo, 'imagen_url', c.imagen_url,
             'created_at', c.created_at, 'existencia', c.existencia,
             'margen_pct', c.margen_pct, 'vendidos_30d', c.vendidos_30d,
             'vendidos_60d', c.vendidos_60d, 'tiene_imagen', true, 'modo', 'normal',
             'capital_inmovilizado', c.capital_inmovilizado, 'cajon', c.cajon,
             'razon', CASE c.cajon
               WHEN 'foto_nueva' THEN format('Le acabas de poner foto. Tienes %s en el estante: que la gente sepa que la tienes.',
                 c.existencia)
               WHEN 'anuncio_suplidor' THEN 'Tu suplidor la está anunciando en Instagram: la gente la está buscando esta semana.'
               WHEN 'mas_vendidos' THEN format('Gancho: se vende bien (%s en 30 días). La gente ya lo busca y, al venir, se lleva más cosas.',
                 c.vendidos_30d)
               WHEN 'baja_rotacion' THEN format('Casi no se mueve: %s vendidos en 60 días y tienes RD$%s dormidos ahí.',
                 c.vendidos_60d, to_char(c.capital_inmovilizado, 'FM999G999G990D00'))
               WHEN 'alta_existencia' THEN format('Tienes %s en el estante (RD$%s parados), más de lo que se vende.',
                 c.existencia, to_char(c.capital_inmovilizado, 'FM999G999G990D00'))
               WHEN 'buen_margen' THEN format('Te deja RD$%s por unidad (%s%% de margen).',
                 to_char(c.ganancia_unidad, 'FM999G999G990'), round(c.margen_pct))
               ELSE 'Acaba de entrar. Nadie sabe todavía que lo tienes.'
             END) AS fila
    FROM con_familia c
    ORDER BY delante, c.vez_familia, c.ronda, c.prio
    LIMIT p_limite
  )
  SELECT COALESCE(jsonb_agg(o.fila ORDER BY o.delante, o.vez_familia, o.ronda, o.prio), '[]'::jsonb)
  FROM ordenado o;
$function$;

-- 2) No promocionar ------------------------------------------------------
-- Una sola marca permanente por pieza (un doble clic no duplica).
CREATE UNIQUE INDEX IF NOT EXISTS ux_promocion_manual_permanente
  ON public.marketing_promocion_manual (tenant_id, producto_id) WHERE permanente;

CREATE OR REPLACE FUNCTION public.equipo_no_promocionar(p_producto_id uuid, p_nota text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE v_tenant uuid := public.get_user_tenant(); v_desc text;
BEGIN
  IF NOT public.equipo_ia_permitido() THEN RAISE EXCEPTION 'Este módulo es del dueño.'; END IF;
  SELECT descripcion INTO v_desc FROM public.productos WHERE id = p_producto_id AND tenant_id = v_tenant;
  IF v_desc IS NULL THEN RAISE EXCEPTION 'Producto no encontrado en esta empresa'; END IF;
  INSERT INTO public.marketing_promocion_manual (tenant_id, producto_id, permanente, nota, creado_por)
  SELECT v_tenant, p_producto_id, true, COALESCE(NULLIF(btrim(p_nota), ''), 'No promocionar (botón del Paso 1)'), auth.uid()
  ON CONFLICT (tenant_id, producto_id) WHERE permanente DO NOTHING;
  RETURN jsonb_build_object('ok', true, 'producto_id', p_producto_id, 'descripcion', v_desc);
END $f$;

CREATE OR REPLACE FUNCTION public.equipo_volver_a_promocionar(p_producto_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE v_tenant uuid := public.get_user_tenant(); n int;
BEGIN
  IF NOT public.equipo_ia_permitido() THEN RAISE EXCEPTION 'Este módulo es del dueño.'; END IF;
  -- Solo la marca permanente: lo hecho a mano con fecha (promoción por fuera) se queda.
  DELETE FROM public.marketing_promocion_manual
   WHERE tenant_id = v_tenant AND producto_id = p_producto_id AND permanente;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN jsonb_build_object('ok', n > 0, 'quitadas', n);
END $f$;

CREATE OR REPLACE FUNCTION public.equipo_no_promocionar_lista()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
BEGIN
  IF NOT public.equipo_ia_permitido() THEN RAISE EXCEPTION 'Este módulo es del dueño.'; END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object('producto_id', x.producto_id, 'codigo', x.codigo,
                     'descripcion', x.descripcion, 'desde', x.desde) ORDER BY x.desde DESC)
      FROM (SELECT DISTINCT ON (m.producto_id) m.producto_id, p.codigo, p.descripcion, m.created_at AS desde
              FROM public.marketing_promocion_manual m
              JOIN public.productos p ON p.id = m.producto_id
             WHERE m.tenant_id = public.get_user_tenant() AND m.permanente
             ORDER BY m.producto_id, m.created_at DESC) x), '[]'::jsonb);
END $f$;

-- 3) Artes aprobados ya publicados -----------------------------------------
-- De los trabajos dados, los que su pieza (el "(código X)" del pedido) ya se mandó
-- a publicar después de encargarse. Solo lectura.
CREATE OR REPLACE FUNCTION public.equipo_artes_publicados(p_trabajo_ids uuid[])
RETURNS uuid[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
BEGIN
  IF NOT public.equipo_ia_permitido() THEN RAISE EXCEPTION 'Este módulo es del dueño.'; END IF;
  RETURN COALESCE((
    SELECT array_agg(w.id)
      FROM public.equipo_trabajos w
     WHERE w.id = ANY(COALESCE(p_trabajo_ids, '{}'))
       AND w.tenant_id = public.get_user_tenant()
       AND EXISTS (
             SELECT 1 FROM public.hermes_publication_jobs j
               JOIN public.productos p ON p.id = j.producto_id
              WHERE j.tenant_id = w.tenant_id
                -- Todas las piezas del pedido (una promoción puede llevar dos).
                AND p.codigo IN (SELECT m[1] FROM regexp_matches(w.peticion, '\(código ([^)]+)\)', 'g') AS m)
                AND j.status NOT IN ('draft', 'failed', 'cancelled', 'rejected')
                AND COALESCE(j.scheduled_for, j.created_at) >= w.creado_en)), '{}');
END $f$;

REVOKE ALL ON FUNCTION public.equipo_no_promocionar(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.equipo_volver_a_promocionar(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.equipo_no_promocionar_lista() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.equipo_artes_publicados(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.equipo_no_promocionar(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.equipo_volver_a_promocionar(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.equipo_no_promocionar_lista() TO authenticated;
GRANT EXECUTE ON FUNCTION public.equipo_artes_publicados(uuid[]) TO authenticated;

NOTIFY pgrst, 'reload schema';

-- Comprobación: la MANECILLA plateado (elegida hoy en Morla) ya no sale en el Paso 1.
SELECT NOT (public._equipo_candidatos_de('00000000-0000-0000-0000-000000000001', 1000)::text LIKE '%"012744"%') AS manecilla_fuera;

SELECT public.registrar_migracion('equipo_no_proponer_publicadas.sql');
