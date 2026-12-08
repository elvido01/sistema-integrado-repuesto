-- ============================================================
-- equipo_ia_cuenta_la_hermana.sql (08/12/2026)
-- ------------------------------------------------------------
-- Tercera parte de "las métricas de REPUESTOS MORLA #1 llegan a REPUESTOS
-- MORLA": Equipo IA y publicaciones cuentan lo que se vende en las dos.
--
-- Cada pieza de Morla tiene su GEMELA en Morla #1 (productos_espejo, mismo
-- inventario). Lo vendido de una pieza = lo vendido de ella + su gemela
-- (_producto_y_gemelos, que solo trae la gemela si la empresa compra por la
-- hermana). La existencia NO se suma: es la misma mercancía.
--
--  · _equipo_candidatos_de (Paso 1: «se vende bien», «casi no se mueve»)
--  · _efectividad_de (medición 7 días antes / después de publicar)
--  · promo_ventas_de_promociones (vendidas durante la promoción)
--  · equipo_agotados_que_se_venden, equipo_fotos_pendientes,
--    equipo_videos_suplidor_lista, equipo_datos_arte (sello «vendidas»)
--
-- De paso: varias filtraban estado <> 'Anulada' y las facturas guardan
-- 'ANULADA': no excluían nada. Ahora upper(COALESCE(estado,'')) <> 'ANULADA'.
-- Requiere _hermana_de_compra (rentabilidad_de_la_hermana.sql).
-- Cambia SOLO las ventas; el resto es la definición de producción del 08/12.
-- ============================================================

-- Las empresas cuyas ventas cuenta esta: ella y, si compra por la hermana, la hermana.
CREATE OR REPLACE FUNCTION public._empresas_de_ventas(p_tenant uuid)
RETURNS uuid[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT ARRAY[p_tenant] || COALESCE(ARRAY(SELECT h FROM (SELECT public._hermana_de_compra(p_tenant) AS h) x WHERE h IS NOT NULL), '{}'::uuid[]);
$function$;
REVOKE ALL ON FUNCTION public._empresas_de_ventas(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._empresas_de_ventas(uuid) TO service_role;

-- Lo vendido por pieza en la hermana, ya puesto en la pieza de ESTA empresa.
CREATE OR REPLACE FUNCTION public._ventas_hermana_por_pieza(p_tenant uuid, p_desde timestamptz)
RETURNS TABLE(producto_id uuid, cantidad numeric, factura_id uuid, fecha timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT e.par_id, fd.cantidad, fd.factura_id, f.fecha
    FROM public.facturas f
    JOIN public.facturas_detalle fd ON fd.factura_id = f.id
    JOIN public.productos_espejo e ON e.producto_id = fd.producto_id
    JOIN public.productos pp ON pp.id = e.par_id AND pp.tenant_id = p_tenant
   WHERE f.tenant_id = public._hermana_de_compra(p_tenant)
     AND f.fecha >= p_desde
     AND upper(COALESCE(f.estado, '')) <> 'ANULADA';
$function$;
REVOKE ALL ON FUNCTION public._ventas_hermana_por_pieza(uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._ventas_hermana_por_pieza(uuid, timestamptz) TO service_role;

-- ── Paso 1: candidatos ────────────────────────────────────────
CREATE OR REPLACE FUNCTION public._equipo_candidatos_de(p_tenant uuid, p_limite integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH emp AS (SELECT public._empresas_de_ventas(p_tenant) AS ts),
  base AS (
    SELECT p.id, p.codigo, p.descripcion, p.precio, p.costo, p.imagen_url, p.created_at,
           COALESCE(public.get_stock_actual(p.id), 0) AS existencia,
           CASE WHEN p.precio > 0 AND p.costo > 0
                THEN ROUND(((p.precio - p.costo) / p.precio * 100)::numeric, 1) END AS margen_pct,
           CASE WHEN p.costo > 0 THEN p.precio - p.costo END AS ganancia_unidad,
           -- (08/12/2026) Con lo que vende la gemela en la hermana (Morla #1).
           COALESCE(vv.v30, 0) AS vendidos_30d,
           COALESCE(vv.v60, 0) AS vendidos_60d,
           -- Cuándo se subió la foto: la fecha del archivo en product-images.
           (SELECT o.created_at FROM storage.objects o
             WHERE o.bucket_id = 'product-images'
               AND o.name = regexp_replace(split_part(p.imagen_url, '?', 1), '^.*/product-images/', '')
             LIMIT 1) AS foto_at
    FROM public.productos p
    LEFT JOIN LATERAL (
      SELECT SUM(fd.cantidad) FILTER (WHERE f.fecha >= CURRENT_DATE - INTERVAL '30 days') AS v30,
             SUM(fd.cantidad) AS v60
        FROM public.facturas_detalle fd
        JOIN public.facturas f ON f.id = fd.factura_id
       WHERE fd.producto_id = ANY (public._producto_y_gemelos(p.id))
         AND f.tenant_id = ANY ((SELECT ts FROM emp)::uuid[])
         AND f.fecha >= CURRENT_DATE - INTERVAL '60 days'
         AND upper(COALESCE(f.estado, '')) <> 'ANULADA') vv ON true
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

-- ── Medición de publicaciones ────────────────────────────────
CREATE OR REPLACE FUNCTION public._efectividad_de(p_tenant uuid, p_dias integer DEFAULT 60)
 RETURNS TABLE(bundle_id uuid, producto_id uuid, codigo text, descripcion text, publicado_at timestamp with time zone, formato text, redes text[], con_descuento boolean, codigo_promo integer, costo_ia_usd numeric, alcance bigint, vistas bigint, interacciones bigint, clics bigint, dias_despues numeric, uds_antes numeric, uds_despues numeric, ventas_antes numeric, ventas_despues numeric, uds_dia_antes numeric, uds_dia_despues numeric, ventas_con_codigo bigint, objetivo text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH emp AS (
    SELECT p_tenant AS t, public._empresas_de_ventas(p_tenant) AS ts
     WHERE EXISTS (SELECT 1 FROM config_empresa c
                    WHERE c.tenant_id = p_tenant AND c.feat_medicion_publicaciones)
  ),
  b AS (
    SELECT j.publication_bundle_id                                   AS bundle_id,
           (array_agg(j.producto_id))[1]                             AS producto_id,
           min(coalesce(j.completed_at, j.scheduled_for, j.created_at)) AS publicado_at,
           CASE WHEN bool_or(j.media_type = 'video') THEN 'reel' ELSE 'imagen' END AS formato,
           array_agg(DISTINCT ch ORDER BY ch) FILTER (WHERE ch IS NOT NULL) AS redes,
           NOT bool_or(coalesce((j.channel_config->>'sin_descuento')::boolean, false)) AS con_descuento,
           array_agg(DISTINCT j.id)                                  AS jobs
      FROM hermes_publication_jobs j
      LEFT JOIN LATERAL unnest(j.channels) ch ON true
     WHERE j.tenant_id = (SELECT t FROM emp)
       AND j.status = 'published'
       AND j.publication_bundle_id IS NOT NULL
       AND j.producto_id IS NOT NULL
       AND j.created_at > now() - make_interval(days => p_dias)
     GROUP BY j.publication_bundle_id
  ),
  met AS (   -- última foto de métricas de cada post de la promoción
    SELECT b.bundle_id,
           sum(m.reach)       AS alcance,
           sum(m.views)       AS vistas,
           sum(coalesce(m.likes,0) + coalesce(m.comments,0) + coalesce(m.shares,0) + coalesce(m.saves,0)) AS interacciones,
           sum(m.clicks)      AS clics
      FROM b
      JOIN social_posts sp ON sp.publication_job_id = ANY (b.jobs)
      JOIN LATERAL (SELECT * FROM social_post_metrics x WHERE x.post_id = sp.id
                     ORDER BY x.snapshot_date DESC NULLS LAST, x.captured_at DESC LIMIT 1) m ON true
     GROUP BY b.bundle_id
  ),
  ven AS (
    -- (08/12/2026) La pieza y su gemela en la hermana (Morla #1).
    SELECT b.bundle_id,
           sum(d.cantidad) FILTER (WHERE f.fecha <  b.publicado_at)              AS uds_antes,
           sum(d.cantidad) FILTER (WHERE f.fecha >= b.publicado_at)              AS uds_despues,
           sum(d.importe)  FILTER (WHERE f.fecha <  b.publicado_at)              AS ventas_antes,
           sum(d.importe)  FILTER (WHERE f.fecha >= b.publicado_at)              AS ventas_despues
      FROM b
      JOIN facturas_detalle d ON d.producto_id = ANY (public._producto_y_gemelos(b.producto_id))
                              AND d.tenant_id = ANY ((SELECT ts FROM emp)::uuid[])
      JOIN facturas f ON f.id = d.factura_id
     WHERE upper(COALESCE(f.estado, '')) <> 'ANULADA'
       AND f.fecha >= b.publicado_at - interval '7 days'
       AND f.fecha <  b.publicado_at + interval '7 days'
     GROUP BY b.bundle_id
  )
  SELECT b.bundle_id, b.producto_id, p.codigo, p.descripcion, b.publicado_at, b.formato, b.redes,
         b.con_descuento,
         pc.numero                                                            AS codigo_promo,
         (CASE b.formato WHEN 'reel' THEN 0.21 ELSE 0.163 END)::numeric        AS costo_ia_usd,
         coalesce(met.alcance, 0)::bigint                                     AS alcance,
         coalesce(met.vistas, 0)::bigint                                      AS vistas,
         coalesce(met.interacciones, 0)::bigint                               AS interacciones,
         coalesce(met.clics, 0)::bigint                                       AS clics,
         round(least(7, extract(epoch FROM now() - b.publicado_at) / 86400)::numeric, 1) AS dias_despues,
         coalesce(ven.uds_antes, 0)                                           AS uds_antes,
         coalesce(ven.uds_despues, 0)                                         AS uds_despues,
         round(coalesce(ven.ventas_antes, 0), 2)                              AS ventas_antes,
         round(coalesce(ven.ventas_despues, 0), 2)                            AS ventas_despues,
         round(coalesce(ven.uds_antes, 0) / 7.0, 2)                           AS uds_dia_antes,
         round(coalesce(ven.uds_despues, 0)
               / greatest(1, least(7, extract(epoch FROM now() - b.publicado_at) / 86400))::numeric, 2) AS uds_dia_despues,
         (SELECT count(*) FROM facturas f2
           WHERE f2.promo_codigo_id = pc.id AND f2.estado IS DISTINCT FROM 'ANULADA') AS ventas_con_codigo,
         -- (19/10/2026) El objetivo con que la eligió la publicación diaria;
         -- antes de hoy todas eran de venta; 'manual' = encargada a mano en el Paso 1.
         COALESCE((SELECT COALESCE(e.objetivo, 'venta') FROM equipo_auto_elegidas e
                    WHERE e.tenant_id = (SELECT t FROM emp) AND e.producto_id = b.producto_id
                      AND e.fecha BETWEEN (b.publicado_at AT TIME ZONE 'America/Santo_Domingo')::date - 1
                                      AND (b.publicado_at AT TIME ZONE 'America/Santo_Domingo')::date
                    ORDER BY e.fecha DESC LIMIT 1), 'manual')                AS objetivo
    FROM b
    JOIN productos p ON p.id = b.producto_id
    LEFT JOIN promo_codigos pc ON pc.bundle_id = b.bundle_id
    LEFT JOIN met ON met.bundle_id = b.bundle_id
    LEFT JOIN ven ON ven.bundle_id = b.bundle_id
   ORDER BY b.publicado_at DESC;
$function$;

-- ── Vendidas durante la promoción ────────────────────────────
CREATE OR REPLACE FUNCTION public.promo_ventas_de_promociones(p_bundle_ids uuid[])
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant();
  v_ts     uuid[];
BEGIN
  IF v_tenant IS NULL OR p_bundle_ids IS NULL THEN RETURN '[]'::json; END IF;
  -- (08/12/2026) Con lo vendido de la gemela en la hermana (Morla #1).
  v_ts := public._empresas_de_ventas(v_tenant);

  RETURN COALESCE((
    SELECT json_agg(json_build_object(
             'bundle_id', x.bid,
             'desde', x.desde,
             'dias', round(extract(epoch FROM x.dur) / 86400.0, 1),
             'vendidas', x.despues,
             'monto', x.monto,
             'normal', round(x.antes30 / 30.0 * extract(epoch FROM x.dur) / 86400.0, 1)))
    FROM (
      SELECT b.bid, b.desde, b.dur,
             COALESCE((SELECT sum(d.cantidad) FROM public.facturas_detalle d
                        JOIN public.facturas f ON f.id = d.factura_id
                       WHERE f.tenant_id = ANY (v_ts) AND d.producto_id = ANY (b.pids)
                         AND upper(COALESCE(f.estado, '')) <> 'ANULADA'
                         AND f.created_at >= b.desde AND f.created_at < b.desde + b.dur), 0) AS despues,
             COALESCE((SELECT sum(d.importe) FROM public.facturas_detalle d
                        JOIN public.facturas f ON f.id = d.factura_id
                       WHERE f.tenant_id = ANY (v_ts) AND d.producto_id = ANY (b.pids)
                         AND upper(COALESCE(f.estado, '')) <> 'ANULADA'
                         AND f.created_at >= b.desde AND f.created_at < b.desde + b.dur), 0) AS monto,
             COALESCE((SELECT sum(d.cantidad) FROM public.facturas_detalle d
                        JOIN public.facturas f ON f.id = d.factura_id
                       WHERE f.tenant_id = ANY (v_ts) AND d.producto_id = ANY (b.pids)
                         AND upper(COALESCE(f.estado, '')) <> 'ANULADA'
                         AND f.created_at >= b.desde - interval '30 days' AND f.created_at < b.desde), 0) AS antes30
        FROM (
          SELECT g.bid, g.desde, g.dur, public._producto_y_gemelos(g.pid) AS pids
            FROM (
              SELECT j.publication_bundle_id AS bid,
                     (array_agg(j.producto_id) FILTER (WHERE j.producto_id IS NOT NULL))[1] AS pid,
                     min(t.published_at) AS desde,
                     least(now(), min(t.published_at) + interval '7 days') - min(t.published_at) AS dur
                FROM public.hermes_publication_jobs j
                JOIN public.hermes_publication_targets t
                  ON t.job_id = j.id AND t.status = 'published' AND t.published_at IS NOT NULL
               WHERE j.tenant_id = v_tenant
                 AND j.publication_bundle_id = ANY (p_bundle_ids)
               GROUP BY j.publication_bundle_id
            ) g
           WHERE g.pid IS NOT NULL
        ) b
    ) x
  ), '[]'::json);
END $function$;

-- ── Agotados que se venden ───────────────────────────────────
CREATE OR REPLACE FUNCTION public.equipo_agotados_que_se_venden(p_limite integer DEFAULT 30)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant();
  v_res jsonb;
BEGIN
  IF NOT public.equipo_ia_permitido() THEN
    RAISE EXCEPTION 'Este módulo es del dueño.';
  END IF;

  WITH lineas AS (
    SELECT fd.producto_id, fd.cantidad, fd.factura_id, f.fecha
    FROM public.facturas_detalle fd
    JOIN public.facturas f ON f.id = fd.factura_id
    WHERE f.tenant_id = v_tenant
      AND f.fecha >= CURRENT_DATE - 90
      AND upper(COALESCE(f.estado, '')) <> 'ANULADA'
      AND fd.producto_id IS NOT NULL
    -- (08/12/2026) Lo vendido en la hermana (Morla #1), en la pieza de aquí.
    UNION ALL
    SELECT h.producto_id, h.cantidad, h.factura_id, h.fecha
    FROM public._ventas_hermana_por_pieza(v_tenant, (CURRENT_DATE - 90)::timestamptz) h
  ), v AS (
    SELECT l.producto_id,
           COALESCE(SUM(l.cantidad) FILTER (WHERE l.fecha >= CURRENT_DATE - 30), 0) AS v30,
           SUM(l.cantidad) AS v90,
           COUNT(DISTINCT l.factura_id) AS fact90,
           MAX(l.fecha) AS ultima
    FROM lineas l
    GROUP BY l.producto_id
  ), prod AS (
    SELECT p.id, p.codigo, p.descripcion, p.precio, p.costo,
           v.v30, v.v90, v.fact90, v.ultima,
           (SELECT g.id FROM public.producto_grupo_miembros m
              JOIN public.producto_grupos g ON g.id = m.grupo_id
             WHERE m.producto_id = p.id AND g.combina_stock
             ORDER BY g.id LIMIT 1) AS grupo_id
    FROM v
    JOIN public.productos p ON p.id = v.producto_id
    WHERE p.tenant_id = v_tenant
      AND COALESCE(p.activo, true)
      AND p.reemplazado_por IS NULL
      AND NOT COALESCE(p.solo_por_encargo, false)
      AND COALESCE(p.stock_mode, 'auto') = 'auto'
      -- Mano de obra y servicios se facturan, pero no se compran.
      AND p.descripcion !~* '^\s*(MANO DE OBRA|SERVICIO)'
  ), unidad AS (
    -- Un grupo que suma existencia es UNA pieza para el cliente.
    SELECT COALESCE(pr.grupo_id, pr.id) AS uid,
           bool_or(pr.grupo_id IS NOT NULL) AS es_grupo,
           SUM(pr.v30) AS v30, SUM(pr.v90) AS v90, SUM(pr.fact90) AS fact90,
           MAX(pr.ultima) AS ultima,
           (array_agg(pr.id ORDER BY pr.v90 DESC))[1] AS rep_id
    FROM prod pr
    GROUP BY 1
  ), miembros AS (
    SELECT u.uid, u.rep_id,
           CASE WHEN u.es_grupo
                THEN ARRAY(SELECT m.producto_id FROM public.producto_grupo_miembros m WHERE m.grupo_id = u.uid)
                ELSE ARRAY[u.uid] END AS ids
    FROM unidad u
  ), con_stock AS (
    SELECT u.*, mi.ids,
           (SELECT COALESCE(SUM(COALESCE(public.get_stock_actual(x), 0)), 0) FROM unnest(mi.ids) x) AS existencia
    FROM unidad u JOIN miembros mi ON mi.uid = u.uid
    WHERE u.fact90 >= 4
  ), faltan AS (
    SELECT c.*,
           p.codigo, p.descripcion, p.precio, p.costo,
           -- Lo que se vende en un mes, menos lo que hay. Mínimo 1.
           GREATEST(CEIL(GREATEST(c.v30, c.v90 / 3.0) - GREATEST(c.existencia, 0)), 1) AS sugerido,
           ROUND(c.v90 / 3.0 * COALESCE(p.precio, 0)) AS venta_mes
    FROM con_stock c
    JOIN public.productos p ON p.id = c.rep_id
    WHERE c.existencia <= 0
       OR c.existencia < c.v30 / 2.0   -- se acaba en menos de 2 semanas
  ), marcado AS (
    SELECT f.*,
           -- La fecha viaja: una orden de hace 2 meses que no llega no es
           -- "ya pedido", es un reclamo pendiente al suplidor.
           (SELECT jsonb_build_object('numero', o.numero, 'fecha', o.fecha_orden, 'estado', o.estado)
              FROM public.ordenes_compra_detalle d
              JOIN public.ordenes_compra o ON o.id = d.orden_compra_id
             WHERE o.tenant_id = v_tenant
               AND o.estado IN ('Pendiente', 'Enviada', 'Parcial')
               AND o.fecha_orden >= CURRENT_DATE - 60
               AND d.cerrada_at IS NULL
               AND COALESCE(d.cantidad_pendiente, d.cantidad, 0) > 0
               AND d.producto_id = ANY(f.ids)
             ORDER BY o.fecha_orden DESC LIMIT 1) AS en_orden,
           EXISTS (SELECT 1 FROM public.suplidor_virtual_items s
                    WHERE s.tenant_id = v_tenant AND s.estado = 'pendiente'
                      AND s.orden_compra_pedida_id IS NULL
                      AND s.producto_id = ANY(f.ids)) AS en_suplidor_virtual
    FROM faltan f
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'producto_id', m.rep_id, 'codigo', m.codigo, 'descripcion', m.descripcion,
           'precio', m.precio, 'costo', m.costo,
           'existencia', m.existencia, 'vendidos_30d', m.v30, 'vendidos_90d', m.v90,
           'facturas_90d', m.fact90, 'ultima_venta', m.ultima,
           'estado', CASE WHEN m.existencia <= 0 THEN 'agotado' ELSE 'por_agotarse' END,
           'conteo_raro', m.existencia < 0,
           'es_grupo', m.es_grupo,
           'sugerido', m.sugerido, 'venta_mes', m.venta_mes,
           'en_orden', m.en_orden, 'en_suplidor_virtual', m.en_suplidor_virtual
         ) ORDER BY (m.en_orden IS NULL AND NOT m.en_suplidor_virtual) DESC, m.venta_mes DESC), '[]'::jsonb)
    INTO v_res
  FROM (SELECT * FROM marcado ORDER BY venta_mes DESC LIMIT GREATEST(1, LEAST(COALESCE(p_limite, 30), 100))) m;

  RETURN v_res;
END $function$;

-- ── Fotos pendientes ─────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.equipo_fotos_pendientes(p_limite integer DEFAULT 40)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant();
  v_desde  timestamptz := date_trunc('day', now() AT TIME ZONE 'America/Santo_Domingo')
                          AT TIME ZONE 'America/Santo_Domingo';
  v_lista  jsonb;
  v_hoy    jsonb;
  v_faltan int;
BEGIN
  IF NOT public.equipo_ia_permitido() THEN
    RAISE EXCEPTION 'Este módulo es del dueño.';
  END IF;

  WITH ventas AS (
    SELECT l.producto_id, SUM(l.cantidad) AS u
      FROM (
        SELECT fd.producto_id, fd.cantidad
          FROM public.facturas_detalle fd
          JOIN public.facturas f ON f.id = fd.factura_id
         WHERE f.tenant_id = v_tenant
           AND f.fecha >= CURRENT_DATE - 60
           AND upper(COALESCE(f.estado, '')) <> 'ANULADA'
        -- (08/12/2026) Con lo vendido en la hermana (Morla #1).
        UNION ALL
        SELECT h.producto_id, h.cantidad
          FROM public._ventas_hermana_por_pieza(v_tenant, (CURRENT_DATE - 60)::timestamptz) h
      ) l
     GROUP BY 1
  ),
  stock AS (
    SELECT im.producto_id, SUM(im.cantidad) AS st
      FROM public.inventario_movimientos im
     WHERE im.tenant_id = v_tenant
     GROUP BY 1
  ),
  base AS (
    SELECT p.id, p.codigo, p.descripcion, p.precio,
           COALESCE(s.st, 0)   AS existencia,
           COALESCE(v.u, 0)    AS vendidos_60d,
           ROUND((COALESCE(s.st, 0) * COALESCE(p.costo, 0))::numeric, 2) AS capital,
           upper(split_part(btrim(p.descripcion), ' ', 1)) AS familia
      FROM public.productos p
      LEFT JOIN stock  s ON s.producto_id = p.id
      LEFT JOIN ventas v ON v.producto_id = p.id
     WHERE p.tenant_id = v_tenant
       AND COALESCE(p.activo, true)
       AND p.precio > 0
       AND COALESCE(btrim(p.imagen_url), '') = ''
       AND COALESCE(s.st, 0) >= 2
  ),
  ordenado AS (
    SELECT b.*,
           row_number() OVER (PARTITION BY b.familia
                              ORDER BY b.vendidos_60d DESC, b.capital DESC) AS vez_familia
      FROM base b
  )
  SELECT COUNT(*)::int,
         COALESCE(jsonb_agg(fila ORDER BY vez_familia, vendidos_60d DESC, capital DESC)
                  FILTER (WHERE n <= p_limite), '[]'::jsonb)
    INTO v_faltan, v_lista
    FROM (
      SELECT o.vez_familia, o.vendidos_60d, o.capital,
             row_number() OVER (ORDER BY o.vez_familia, o.vendidos_60d DESC, o.capital DESC) AS n,
             jsonb_build_object(
               'id', o.id, 'codigo', o.codigo, 'descripcion', o.descripcion,
               'precio', o.precio, 'existencia', o.existencia,
               'vendidos_60d', o.vendidos_60d, 'capital', o.capital,
               'razon', CASE
                 WHEN o.vendidos_60d > 0 THEN format(
                   'Se vende (%s en 60 días). Con foto entra a las promociones.', o.vendidos_60d)
                 ELSE format(
                   'Tienes %s en el estante (RD$%s parados). Con foto se puede promocionar.',
                   o.existencia, to_char(o.capital, 'FM999G999G990'))
               END) AS fila
        FROM ordenado o
    ) x;

  -- Una por pieza (si la subieron dos veces hoy, la última).
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'producto_id', h.producto_id, 'imagen_url', p.imagen_url,
           'descripcion', p.descripcion, 'subido_en', h.subido_en)
           ORDER BY h.subido_en DESC), '[]'::jsonb)
    INTO v_hoy
    FROM (SELECT DISTINCT ON (producto_id) producto_id, subido_en
            FROM public.equipo_fotos_subidas
           WHERE tenant_id = v_tenant AND subido_en >= v_desde
           ORDER BY producto_id, subido_en DESC) h
    JOIN public.productos p ON p.id = h.producto_id
   WHERE COALESCE(btrim(p.imagen_url), '') <> '';

  RETURN jsonb_build_object('piezas', v_lista, 'hoy', jsonb_array_length(v_hoy),
                            'recientes', v_hoy, 'faltan', v_faltan);
END $function$;

-- ── Videos del suplidor ──────────────────────────────────────
CREATE OR REPLACE FUNCTION public.equipo_videos_suplidor_lista()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant();
  v_ts     uuid[] := public._empresas_de_ventas(public.get_user_tenant());
  v_res jsonb;
BEGIN
  IF NOT public.equipo_ia_permitido() THEN
    RAISE EXCEPTION 'Este módulo es del dueño.';
  END IF;

  SELECT COALESCE(jsonb_agg(x ORDER BY x.created_at DESC), '[]'::jsonb) INTO v_res
  FROM (
    SELECT v.id, v.url, v.estado, v.cuenta, v.pieza, v.busqueda, v.detalles, v.miniatura,
           v.candidatos, v.sin_catalogo, v.error, v.created_at, v.cierre_estado, v.cierre_url, v.cierre_error,
           v.created_at > now() - interval '14 days' AS fresco,
           v.pedido_sv_id IS NOT NULL AS pedido,
           CASE WHEN p.id IS NULL THEN NULL ELSE jsonb_build_object(
             'id', p.id, 'codigo', p.codigo, 'descripcion', p.descripcion, 'precio', p.precio,
             'foto', COALESCE(p.imagen_url, '') <> '',
             'existencia', COALESCE(public.get_stock_actual(p.id), 0),
             -- (08/12/2026) Con lo vendido de la gemela en la hermana (Morla #1).
             'vendidos_30d', (SELECT COALESCE(sum(fd.cantidad), 0) FROM public.facturas_detalle fd
                               JOIN public.facturas f ON f.id = fd.factura_id
                              WHERE fd.producto_id = ANY (public._producto_y_gemelos(p.id))
                                AND f.tenant_id = ANY (v_ts)
                                AND f.fecha >= CURRENT_DATE - 30 AND upper(COALESCE(f.estado, '')) <> 'ANULADA'),
             'en_orden', (SELECT o.numero FROM public.ordenes_compra_detalle d
                            JOIN public.ordenes_compra o ON o.id = d.orden_compra_id
                           WHERE o.tenant_id = v_tenant AND o.estado IN ('Pendiente', 'Enviada', 'Parcial')
                             AND d.cerrada_at IS NULL AND COALESCE(d.cantidad_pendiente, d.cantidad, 0) > 0
                             AND d.producto_id = p.id
                           ORDER BY o.fecha_orden DESC LIMIT 1),
             'en_suplidor_virtual', EXISTS (SELECT 1 FROM public.suplidor_virtual_items s
                                     WHERE s.tenant_id = v_tenant AND s.producto_id = p.id
                                       AND s.estado = 'pendiente' AND s.orden_compra_pedida_id IS NULL)
           ) END AS producto
      FROM public.equipo_videos_suplidor v
      LEFT JOIN public.productos p ON p.id = v.producto_id AND p.tenant_id = v.tenant_id
     WHERE v.tenant_id = v_tenant
       AND v.created_at > now() - interval '60 days'
  ) x;
  RETURN v_res;
END $function$;

-- ── Sello «vendidas» del arte ────────────────────────────────
CREATE OR REPLACE FUNCTION public.equipo_datos_arte(p_producto uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT jsonb_build_object(
    -- (08/12/2026) Con lo vendido de la gemela en la hermana (Morla #1).
    'vendidos_30d', COALESCE((
      SELECT SUM(fd.cantidad) FROM public.facturas_detalle fd
      JOIN public.facturas f ON f.id = fd.factura_id
      WHERE fd.producto_id = ANY (public._producto_y_gemelos(p.id))
        AND f.tenant_id = ANY (public._empresas_de_ventas(p.tenant_id))
        AND f.fecha >= CURRENT_DATE - INTERVAL '30 days'
        AND upper(COALESCE(f.estado, '')) <> 'ANULADA'), 0),
    'modelos', COALESCE((
      SELECT jsonb_agg(m.nombre ORDER BY m.nombre)
      FROM (SELECT DISTINCT trim(concat_ws(' ', ma.nombre, mo.nombre)) AS nombre
              FROM public.modelos mo
              LEFT JOIN public.marcas ma ON ma.id = mo.marca_id
             WHERE mo.id = ANY (p.modelos_ids)) m
      WHERE m.nombre <> ''), '[]'::jsonb)
  )
  FROM public.productos p
  WHERE p.id = p_producto AND p.tenant_id = public.get_user_tenant();
$function$;

NOTIFY pgrst, 'reload schema';

DO $$ BEGIN
  IF to_regprocedure('public.registrar_migracion(text)') IS NOT NULL THEN
    PERFORM public.registrar_migracion('equipo_ia_cuenta_la_hermana.sql');
  END IF;
END $$;
