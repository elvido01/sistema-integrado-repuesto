-- =====================================================================
-- ORDEN DE COMPRA: UNA SOLA REGLA DE REPOSICION (31/12/2026)
-- ---------------------------------------------------------------------
-- La venta, la Orden Automatica y el borrador reponian cada uno a su manera.
-- Ahora los tres salen de _calculo_reposicion. Ademas: piezas lentas y caras
-- las decide una persona; de un grupo de equivalentes se pide una sola pieza;
-- el presupuesto cuenta lo enviado que no ha llegado; aviso de piezas
-- parecidas con existencia. Idempotente. Partio de las definiciones vigentes
-- en produccion el 31/12/2026, no de los archivos viejos del repo.
-- =====================================================================

-- 1. La entrega del suplidor se cuenta desde que se ENVIO la orden.
CREATE OR REPLACE FUNCTION public._impl_get_suplidor_lead_time(p_suplidor_id uuid)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant       UUID;
  v_lead_raw     NUMERIC;
  v_ciclo_raw    NUMERIC;
  v_lead         INT;
  v_ciclo        INT;
  v_muestras_l   INT := 0;
  v_muestras_c   INT := 0;
  v_cob_reorden  INT;
  v_cob_objetivo INT;
BEGIN
  SELECT tenant_id INTO v_tenant FROM public.proveedores WHERE id = p_suplidor_id;
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'Suplidor no encontrado'; END IF;

  -- LEAD: dias orden -> compra (ultimo año)
  WITH directas AS (
    SELECT (c.fecha - COALESCE((oc.fecha_enviada AT TIME ZONE 'America/Santo_Domingo')::date, oc.fecha_orden)) AS dias
    FROM public.compras c
    JOIN public.ordenes_compra oc ON oc.id = c.id_orden_origen
    WHERE c.tenant_id = v_tenant AND c.suplidor_id = p_suplidor_id
      AND COALESCE(c.estado,'') NOT ILIKE '%anul%'
      AND c.fecha >= CURRENT_DATE - 365
      AND (c.fecha - COALESCE((oc.fecha_enviada AT TIME ZONE 'America/Santo_Domingo')::date, oc.fecha_orden)) BETWEEN 0 AND 30
  ),
  aproximadas AS (
    SELECT (c.fecha - oc.fecha_orden) AS dias
    FROM public.compras c
    JOIN LATERAL (
      SELECT COALESCE((o.fecha_enviada AT TIME ZONE 'America/Santo_Domingo')::date, o.fecha_orden) AS fecha_orden
      FROM public.ordenes_compra o
      WHERE o.tenant_id = v_tenant AND o.suplidor_id = p_suplidor_id
        AND COALESCE((o.fecha_enviada AT TIME ZONE 'America/Santo_Domingo')::date, o.fecha_orden) <= c.fecha AND COALESCE((o.fecha_enviada AT TIME ZONE 'America/Santo_Domingo')::date, o.fecha_orden) >= c.fecha - 21
        AND COALESCE(o.estado, 'Pendiente') <> 'Anulada'
      ORDER BY 1 DESC, o.id
      LIMIT 1
    ) oc ON true
    WHERE c.tenant_id = v_tenant AND c.suplidor_id = p_suplidor_id
      AND c.id_orden_origen IS NULL
      AND COALESCE(c.estado,'') NOT ILIKE '%anul%'
      AND c.fecha >= CURRENT_DATE - 365
  ),
  todas AS (SELECT dias FROM directas UNION ALL SELECT dias FROM aproximadas)
  SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY dias), COUNT(*)
    INTO v_lead_raw, v_muestras_l
  FROM todas;

  -- CICLO: dias entre compras sucesivas (ultimo año)
  WITH fechas AS (
    SELECT DISTINCT fecha FROM public.compras
    WHERE tenant_id = v_tenant AND suplidor_id = p_suplidor_id
      AND COALESCE(estado,'') NOT ILIKE '%anul%'
      AND fecha >= CURRENT_DATE - 365
  ),
  difs AS (
    SELECT (fecha - LAG(fecha) OVER (ORDER BY fecha)) AS d FROM fechas
  )
  SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY d), COUNT(*)
    INTO v_ciclo_raw, v_muestras_c
  FROM difs WHERE d BETWEEN 1 AND 60;

  v_lead  := LEAST(21, GREATEST(1, COALESCE(ROUND(v_lead_raw), 7)))::INT;
  v_ciclo := LEAST(30, GREATEST(3, COALESCE(ROUND(v_ciclo_raw), 7)))::INT;
  v_cob_reorden  := LEAST(21, GREATEST(5, v_lead + 3));
  v_cob_objetivo := LEAST(30, GREATEST(8, v_lead + v_ciclo + 2));

  RETURN json_build_object(
    'suplidor_id',        p_suplidor_id,
    'lead_dias',          v_lead,
    'ciclo_dias',         v_ciclo,
    'cobertura_reorden',  v_cob_reorden,
    'cobertura_objetivo', v_cob_objetivo,
    'muestras_lead',      v_muestras_l,
    'muestras_ciclo',     v_muestras_c,
    'calibrado',          (v_muestras_l >= 2 OR v_muestras_c >= 2)
  );
END;
$function$;

-- 2. EL calculo, en un solo sitio: lo usan la Orden Automatica, la venta y el
--    aviso de "ya repuesto" al abrir un borrador.
CREATE OR REPLACE FUNCTION public._calculo_reposicion(p_suplidor_id uuid, p_solo uuid[] DEFAULT NULL)
 RETURNS TABLE(id uuid, codigo text, descripcion text, existencia numeric, min_stock numeric, max_stock numeric, precio numeric, costo numeric, itbis_pct numeric, ventas_90d numeric, ventas_15d numeric, ventas_30d numeric, stock_grupo numeric, en_camino numeric, en_borrador numeric, punto_reorden numeric, stock_objetivo numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
AS $function$
DECLARE
  v_lt           JSON;
  v_lead_dias    NUMERIC := 7;
  v_ciclo_dias   NUMERIC := 13;
  v_caduca_dias  INT     := 21;
  v_cob_reorden  NUMERIC := 15.0;
  v_cob_objetivo NUMERIC := 22.0;
BEGIN
  -- Calibracion por suplidor (lead time + ciclo de compra reales)
  BEGIN
    v_lt := public.get_suplidor_lead_time(p_suplidor_id);
    v_cob_reorden  := COALESCE((v_lt->>'cobertura_reorden')::NUMERIC, 15.0);
    v_cob_objetivo := COALESCE((v_lt->>'cobertura_objetivo')::NUMERIC, 22.0);
  EXCEPTION WHEN OTHERS THEN
    v_cob_reorden := 15.0; v_cob_objetivo := 22.0;
  END;

  -- Cuando una linea deja de contar como mercancia en camino. La regla
  -- vive en UNA sola funcion porque tambien la usa el cierre automatico
  -- de ordenes: si estuviera escrita dos veces, un dia dirian cosas
  -- distintas y nadie se enteraria.
  v_caduca_dias := public.dias_caducidad_orden(p_suplidor_id);

  RETURN QUERY
  WITH productos_suplidor AS (
    SELECT
      p.id,
      p.codigo,
      p.descripcion,
      p.suplidor_id,
      public.get_stock_actual(p.id)::NUMERIC AS existencia,
      COALESCE(p.min_stock, 0)::NUMERIC AS min_stock,
      COALESCE(p.max_stock, 0)::NUMERIC AS max_stock,
      COALESCE(p.precio, 0)::NUMERIC AS precio,
      COALESCE(
        NULLIF(p.costo, 0),
        (
          SELECT NULLIF(pr.costo, 0)
          FROM public.presentaciones pr
          WHERE pr.producto_id = p.id
          ORDER BY pr.id
          LIMIT 1
        ),
        NULLIF(p.precio, 0),
        0
      )::NUMERIC AS costo,
      COALESCE(p.itbis_pct, 0)::NUMERIC AS itbis_pct,
      gm.grupo_id
    FROM public.productos p
    LEFT JOIN public.producto_grupo_miembros gm ON gm.producto_id = p.id
      AND EXISTS (SELECT 1 FROM public.producto_grupos g0
                   WHERE g0.id = gm.grupo_id AND g0.combina_stock)
    WHERE p.suplidor_id = p_suplidor_id
      AND (p_solo IS NULL OR p.id = ANY (p_solo))
      AND COALESCE(p.activo, true) = true
      AND NOT public.producto_en_suplidor_virtual(p.id)
      -- Solo por encargo: se pide cuando un cliente la encarga, no por rotacion.
      AND NOT COALESCE(p.solo_por_encargo, false)
  ),
  grupo_base AS (
    SELECT
      ps.*,
      COALESCE(ps.grupo_id::TEXT, ps.id::TEXT) AS bucket_id
    FROM productos_suplidor ps
  ),
  -- Miembros de esos buckets en TODO el catálogo (incluye equivalentes
  -- de otros suplidores, igual que la versión anterior)
  miembros AS (
    SELECT px.id AS producto_id,
           COALESCE(gmx.grupo_id::TEXT, px.id::TEXT) AS bucket_id
    FROM public.productos px
    LEFT JOIN public.producto_grupo_miembros gmx ON gmx.producto_id = px.id
      AND EXISTS (SELECT 1 FROM public.producto_grupos g1
                   WHERE g1.id = gmx.grupo_id AND g1.combina_stock)
    WHERE COALESCE(px.activo, true) = true
      AND COALESCE(gmx.grupo_id::TEXT, px.id::TEXT) IN (SELECT gb.bucket_id FROM grupo_base gb)
  ),
  stock_bucket_agg AS (
    -- Minimo y maximo del GRUPO: si el minimo lo tiene puesto el sustituto,
    -- tambien vale para el preferido, que es quien se pide.
    SELECT mi.bucket_id, SUM(public.get_stock_actual(mi.producto_id))::NUMERIC AS stock_bucket,
           MAX(COALESCE(pl.min_stock, 0))::NUMERIC AS min_bucket,
           MAX(COALESCE(pl.max_stock, 0))::NUMERIC AS max_bucket
    FROM miembros mi
    JOIN public.productos pl ON pl.id = mi.producto_id
    GROUP BY mi.bucket_id
  ),
  ventas_bucket_agg AS (
    SELECT mi.bucket_id,
      COALESCE(SUM(fd.cantidad) FILTER (WHERE f.fecha >= NOW() - INTERVAL '15 days'), 0)::NUMERIC AS v15,
      COALESCE(SUM(fd.cantidad) FILTER (WHERE f.fecha >= NOW() - INTERVAL '30 days'), 0)::NUMERIC AS v30,
      COALESCE(SUM(fd.cantidad) FILTER (WHERE f.fecha >= NOW() - INTERVAL '90 days'), 0)::NUMERIC AS v90,
      COALESCE(SUM(fd.cantidad), 0)::NUMERIC AS v180,
      COUNT(DISTINCT f.id) AS facturas
    FROM miembros mi
    -- (24/11/2026) Las ventas de la pieza GEMELA de la empresa hermana
    -- cuentan si ESTA empresa compra por las dos (compra_por_hermana).
    CROSS JOIN LATERAL unnest(public._producto_y_gemelos(mi.producto_id)) AS g(pid)
    JOIN public.facturas_detalle fd ON fd.producto_id = g.pid
    JOIN public.facturas f ON f.id = fd.factura_id
    WHERE upper(COALESCE(f.estado, '')) <> 'ANULADA'
      AND f.fecha >= NOW() - INTERVAL '180 days'
    GROUP BY mi.bucket_id
  ),
  camino_bucket_agg AS (
    SELECT mi.bucket_id,
      SUM(COALESCE(ocd.cantidad_pendiente, GREATEST(COALESCE(ocd.cantidad, 0) - COALESCE(ocd.cantidad_recibida, 0), 0)))::NUMERIC AS en_camino
    FROM miembros mi
    CROSS JOIN LATERAL unnest(public._producto_y_gemelos(mi.producto_id)) AS g(pid)
    JOIN public.ordenes_compra_detalle ocd ON ocd.producto_id = g.pid
    JOIN public.ordenes_compra oc ON oc.id = ocd.orden_compra_id
    WHERE COALESCE(oc.estado, 'Pendiente') IN ('Enviada', 'Parcial')
      AND COALESCE(ocd.estado_linea, 'pendiente') IN ('pendiente', 'parcial')
      -- >>> LO QUE NO LLEGO DEJA DE CONTAR <<<
      -- Una orden vieja con lineas nunca recibidas dejaba al producto
      -- fuera de la orden automatica para siempre: agotarse no bastaba,
      -- habia que agotarse Y que no quedara ninguna linea abierta.
      -- La linea NO se toca: sigue viva para el boton 'no suplido' y para
      -- el historial. Solo deja de contarse como inventario que va
      -- llegando, que es lo unico que aqui se esta calculando.
      AND COALESCE((oc.fecha_enviada AT TIME ZONE 'America/Santo_Domingo')::date, oc.fecha_orden) >= CURRENT_DATE - v_caduca_dias
    GROUP BY mi.bucket_id
  ),
  borrador_prod_agg AS (
    -- Por GRUPO y de cualquier suplidor (un_solo_preferido_por_grupo.sql)
    SELECT mi.bucket_id, SUM(ocd.cantidad)::NUMERIC AS en_borrador
    FROM miembros mi
    CROSS JOIN LATERAL unnest(public._producto_y_gemelos(mi.producto_id)) AS g(pid)
    JOIN public.ordenes_compra_detalle ocd ON ocd.producto_id = g.pid
    JOIN public.ordenes_compra oc ON oc.id = ocd.orden_compra_id
    WHERE COALESCE(oc.estado, 'Pendiente') = 'Pendiente'
      AND COALESCE(ocd.decision_estado, 'pedir_hoy') IN ('pedir_hoy', 'pedido', 'pendiente_ult_compra', 'agotado_en_venta')
      AND (oc.suplidor_id = p_suplidor_id OR oc.fecha_orden >= CURRENT_DATE - v_caduca_dias)
    GROUP BY mi.bucket_id
  ),
  metricas AS (
    SELECT
      gb.*,
      COALESCE(sb.stock_bucket, 0) AS stock_bucket,
      COALESCE(sb.min_bucket, 0) AS min_bucket,
      COALESCE(sb.max_bucket, 0) AS max_bucket,
      COALESCE(vb.v15, 0) AS ventas_15d_bucket,
      COALESCE(vb.v30, 0) AS ventas_30d_bucket,
      COALESCE(vb.v90, 0) AS ventas_90d_bucket,
      COALESCE(vb.v180, 0) AS ventas_180d_bucket,
      COALESCE(vb.facturas, 0) AS facturas_bucket,
      COALESCE(cb.en_camino, 0) AS cantidad_en_camino_bucket,
      COALESCE(bp.en_borrador, 0) AS cantidad_borrador_producto
    FROM grupo_base gb
    LEFT JOIN stock_bucket_agg sb ON sb.bucket_id = gb.bucket_id
    LEFT JOIN ventas_bucket_agg vb ON vb.bucket_id = gb.bucket_id
    LEFT JOIN camino_bucket_agg cb ON cb.bucket_id = gb.bucket_id
    LEFT JOIN borrador_prod_agg bp ON bp.bucket_id = gb.bucket_id
  ),
  calculado AS (
    SELECT
      m.*,
      GREATEST(m.ventas_15d_bucket / 15.0, m.ventas_30d_bucket / 30.0, m.ventas_90d_bucket / 90.0, m.ventas_180d_bucket / 180.0) AS demanda_diaria,
      -- Se vendio en UNA sola factura en 180 dias: eso no es un ritmo. Se repone
      -- al acabarse (o en su minimo), no antes, y no se multiplica la venta.
      CASE WHEN m.facturas_bucket <= 1 THEN m.min_bucket ELSE GREATEST(
        m.min_bucket,
        CEIL(GREATEST(m.ventas_15d_bucket / 15.0, m.ventas_30d_bucket / 30.0, m.ventas_90d_bucket / 90.0, m.ventas_180d_bucket / 180.0) * v_cob_reorden),
        CASE WHEN m.ventas_180d_bucket > 0 AND m.stock_bucket <= 0 THEN 1 ELSE 0 END
      ) END AS punto_reorden,
      CASE
        WHEN m.facturas_bucket <= 1
        THEN GREATEST(1, m.max_bucket, CASE WHEN m.min_bucket > 0 THEN m.min_bucket + 1 ELSE 1 END)
        WHEN m.ventas_30d_bucket <= 0
          AND m.ventas_180d_bucket > 0
          AND m.stock_bucket <= 0
        THEN GREATEST(1, m.min_bucket)
        ELSE GREATEST(
          CASE WHEN m.max_bucket > 0 THEN m.max_bucket ELSE 0 END,
          CEIL(GREATEST(m.ventas_15d_bucket / 15.0, m.ventas_30d_bucket / 30.0, m.ventas_90d_bucket / 90.0, m.ventas_180d_bucket / 180.0) * v_cob_objetivo),
          CASE WHEN m.ventas_180d_bucket > 0 AND m.stock_bucket <= 0 THEN 1 ELSE 0 END,
          m.min_bucket + 1
        )
      END AS stock_objetivo
    FROM metricas m
    WHERE GREATEST(m.ventas_15d_bucket, m.ventas_30d_bucket, m.ventas_90d_bucket, m.ventas_180d_bucket) > 0
  )
  SELECT
    c.id, c.codigo, c.descripcion, c.existencia, c.min_stock, c.max_stock,
    c.precio, c.costo, c.itbis_pct,
    c.ventas_90d_bucket, c.ventas_15d_bucket, c.ventas_30d_bucket,
    c.stock_bucket, c.cantidad_en_camino_bucket, c.cantidad_borrador_producto,
    c.punto_reorden::numeric, c.stock_objetivo::numeric
  FROM calculado c;
END;
$function$;
REVOKE ALL ON FUNCTION public._calculo_reposicion(uuid, uuid[]) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._propuesta_reposicion(p_suplidor_id uuid, p_solo uuid[] DEFAULT NULL)
 RETURNS TABLE(id uuid, codigo text, descripcion text, existencia numeric, min_stock numeric, max_stock numeric, precio numeric, costo numeric, itbis_pct numeric, ventas_90d numeric, cantidad_sugerida integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT c.id, c.codigo, c.descripcion, c.existencia, c.min_stock, c.max_stock,
         c.precio, c.costo, c.itbis_pct, c.ventas_90d,
         CEIL(c.stock_objetivo - c.stock_grupo - c.en_camino - c.en_borrador)::int
  FROM public._calculo_reposicion(p_suplidor_id, p_solo) c
  WHERE c.stock_grupo + c.en_camino + c.en_borrador <= c.punto_reorden
    AND c.stock_objetivo - c.stock_grupo - c.en_camino - c.en_borrador > 0
  ORDER BY (c.punto_reorden - (c.stock_grupo + c.en_camino + c.en_borrador)) DESC,
           c.ventas_15d DESC, c.ventas_30d DESC, c.codigo ASC;
$function$;
REVOKE ALL ON FUNCTION public._propuesta_reposicion(uuid, uuid[]) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._impl_get_productos_para_orden_automatica(p_suplidor_id uuid)
 RETURNS TABLE(id uuid, codigo text, descripcion text, existencia numeric, min_stock numeric, max_stock numeric, precio numeric, costo numeric, itbis_pct numeric, ventas_90d numeric, cantidad_sugerida integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT * FROM public._propuesta_reposicion(p_suplidor_id);
$function$;

-- 3. De un grupo de equivalentes se pide UNA pieza, no el preferido y ademas el 30%.
CREATE OR REPLACE FUNCTION public._pieza_a_pedir_del_grupo(p_grupo uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT p.id
  FROM public.producto_grupo_miembros m
  JOIN public.productos p ON p.id = m.producto_id
  WHERE m.grupo_id = p_grupo
    AND COALESCE(p.activo, true)
    AND p.suplidor_id IS NOT NULL
    AND NOT COALESCE(p.solo_por_encargo, false)
    AND NOT public.producto_en_suplidor_virtual(p.id)
    AND NOT EXISTS (
      SELECT 1 FROM public.ordenes_compra_detalle d
      WHERE d.producto_id = p.id
        AND ((d.decision_estado = 'no_disponible' AND d.created_at >= now() - interval '30 days')
          OR (d.cerrada_motivo LIKE 'no_suplida%' AND d.cerrada_at >= now() - interval '30 days'))
        -- Si despues llego, vuelve a estar disponible.
        AND NOT EXISTS (SELECT 1 FROM public.inventario_movimientos im
                         WHERE im.producto_id = p.id AND im.cantidad > 0
                           AND im.created_at > COALESCE(d.cerrada_at, d.created_at)))
  ORDER BY m.prioridad NULLS LAST, m.score_ultimo DESC NULLS LAST, p.codigo, p.id
  LIMIT 1;
$function$;
REVOKE ALL ON FUNCTION public._pieza_a_pedir_del_grupo(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._propuesta_por_grupos(p_suplidor_id uuid, p_solo uuid[] DEFAULT NULL)
 RETURNS TABLE(id uuid, codigo text, descripcion text, existencia numeric, min_stock numeric, max_stock numeric, precio numeric, costo numeric, itbis_pct numeric, ventas_90d numeric, cantidad_sugerida integer, grupo_id uuid, grupo_nombre text, es_preferido boolean, grupo_miembros integer, grupo_stock_combinado numeric, grupo_ventas_30d_combinada numeric, cantidad_ajustada integer, razon_ajuste text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
AS $function$
DECLARE
  v_row             RECORD;
  v_grupo_id        UUID;
  v_es_pref         BOOLEAN;
  v_grupo_nombre    TEXT;
  v_miembros        INT;
  v_stock_combo     NUMERIC;
  v_demand_combo    NUMERIC;
  v_ajustada        INT;
  v_razon           TEXT;
  v_deficit         NUMERIC;
  v_ya_viene        NUMERIC;
  v_min_grupo       NUMERIC;
  v_elegido         UUID;   -- la pieza del grupo que se pide esta vez
  v_caduca_dias     INT := public.dias_caducidad_orden(p_suplidor_id);
BEGIN
  FOR v_row IN
    SELECT * FROM public._propuesta_reposicion(p_suplidor_id, p_solo)
  LOOP
    v_grupo_id     := NULL;
    v_es_pref      := NULL;
    v_grupo_nombre := NULL;
    v_miembros     := NULL;
    v_stock_combo  := NULL;
    v_demand_combo := NULL;
    v_ajustada     := v_row.cantidad_sugerida;
    v_razon        := NULL;

    SELECT m.grupo_id, (m.prioridad = 1), g.nombre
      INTO v_grupo_id, v_es_pref, v_grupo_nombre
    FROM public.producto_grupo_miembros m
    JOIN public.producto_grupos g ON g.id = m.grupo_id
    WHERE m.producto_id = v_row.id
      AND g.combina_stock   -- un grupo de colores no ajusta nada
    LIMIT 1;  -- producto_id es llave: una pieza vive en un solo grupo

    IF v_grupo_id IS NOT NULL THEN
      SELECT
        COUNT(*),
        COALESCE(SUM(public.get_stock_actual(p.id)), 0),
        COALESCE(MAX(p.min_stock), 0)
      INTO v_miembros, v_stock_combo, v_min_grupo
      FROM public.producto_grupo_miembros m
      JOIN public.productos p ON p.id = m.producto_id
      WHERE m.grupo_id = v_grupo_id;

      SELECT COALESCE(SUM(fd.cantidad), 0)
        INTO v_demand_combo
      -- (24/11/2026) + ventas de las gemelas de la empresa hermana.
      FROM public.producto_grupo_miembros m
      CROSS JOIN LATERAL unnest(public._producto_y_gemelos(m.producto_id)) AS g(pid)
      JOIN public.facturas_detalle fd ON fd.producto_id = g.pid
      JOIN public.facturas f ON f.id = fd.factura_id
      WHERE m.grupo_id = v_grupo_id
        AND upper(COALESCE(f.estado, '')) <> 'ANULADA'
        AND f.fecha >= CURRENT_DATE - 30;

      -- En su minimo o por debajo se repone aunque se venda poco.
      IF v_demand_combo > 0 AND v_stock_combo >= v_demand_combo * 1.5 AND v_stock_combo > v_min_grupo THEN
        v_ajustada := 0;
        v_razon := 'Grupo ya tiene ' ||
          ROUND((v_stock_combo / NULLIF(v_demand_combo, 0) * 30)::NUMERIC, 0)::TEXT ||
          ' dias de stock';
      ELSE
        -- Se pide UNA pieza del grupo: el preferido; si el suplidor no lo tuvo en
        -- los ultimos 30 dias (o no se puede comprar), el sustituto que sigue.
        v_elegido := public._pieza_a_pedir_del_grupo(v_grupo_id);
       IF v_row.id = v_elegido OR (v_elegido IS NULL AND v_es_pref) THEN
        -- >>> LO NUEVO <<< Lo que ya viene para el grupo: en camino (mismas
        -- reglas de la v1) + borradores que van en la orden.
        SELECT
          COALESCE((
            SELECT SUM(COALESCE(ocd.cantidad_pendiente,
                     GREATEST(COALESCE(ocd.cantidad, 0) - COALESCE(ocd.cantidad_recibida, 0), 0)))
            FROM public.producto_grupo_miembros m
            CROSS JOIN LATERAL unnest(public._producto_y_gemelos(m.producto_id)) AS g(pid)
            JOIN public.ordenes_compra_detalle ocd ON ocd.producto_id = g.pid
            JOIN public.ordenes_compra oc ON oc.id = ocd.orden_compra_id
            WHERE m.grupo_id = v_grupo_id
              AND COALESCE(oc.estado, 'Pendiente') IN ('Enviada', 'Parcial')
              AND COALESCE(ocd.estado_linea, 'pendiente') IN ('pendiente', 'parcial')
              AND COALESCE((oc.fecha_enviada AT TIME ZONE 'America/Santo_Domingo')::date, oc.fecha_orden) >= CURRENT_DATE - v_caduca_dias
          ), 0)
          + COALESCE((
            SELECT SUM(ocd.cantidad)
            FROM public.producto_grupo_miembros m
            CROSS JOIN LATERAL unnest(public._producto_y_gemelos(m.producto_id)) AS g(pid)
            JOIN public.ordenes_compra_detalle ocd ON ocd.producto_id = g.pid
            JOIN public.ordenes_compra oc ON oc.id = ocd.orden_compra_id
            WHERE m.grupo_id = v_grupo_id
              AND COALESCE(oc.estado, 'Pendiente') = 'Pendiente'
              AND COALESCE(ocd.decision_estado, 'pedir_hoy') IN ('pedir_hoy', 'pedido', 'pendiente_ult_compra', 'agotado_en_venta')
              AND (oc.suplidor_id = p_suplidor_id OR oc.fecha_orden >= CURRENT_DATE - v_caduca_dias)
          ), 0)
        INTO v_ya_viene;

        -- El preferido cubre el deficit del grupo, menos lo que ya viene
        v_deficit := GREATEST(0, v_demand_combo - v_stock_combo - v_ya_viene);
        IF v_deficit > v_row.cantidad_sugerida THEN
          v_ajustada := CEIL(v_deficit)::INT;
          v_razon := 'Aumentado: cubre deficit del grupo ('
            || ROUND(v_deficit, 0)::TEXT || ' und.)';
        END IF;
        IF NOT v_es_pref THEN
          v_razon := 'Sustituto: el preferido del grupo no esta disponible';
        END IF;
       ELSE
        v_ajustada := 0;
        v_razon := 'No pedido: el grupo se repone con otra pieza equivalente';
       END IF;
      END IF;
    END IF;

    id                         := v_row.id;
    codigo                     := v_row.codigo;
    descripcion                := v_row.descripcion;
    existencia                 := v_row.existencia;
    min_stock                  := v_row.min_stock;
    max_stock                  := v_row.max_stock;
    precio                     := v_row.precio;
    costo                      := v_row.costo;
    itbis_pct                  := v_row.itbis_pct;
    ventas_90d                 := v_row.ventas_90d;
    cantidad_sugerida          := v_row.cantidad_sugerida;
    grupo_id                   := v_grupo_id;
    grupo_nombre               := v_grupo_nombre;
    es_preferido               := v_es_pref;
    grupo_miembros             := v_miembros;
    grupo_stock_combinado      := v_stock_combo;
    grupo_ventas_30d_combinada := v_demand_combo;
    cantidad_ajustada          := v_ajustada;
    razon_ajuste               := v_razon;

    RETURN NEXT;
  END LOOP;
END;
$function$;

REVOKE ALL ON FUNCTION public._propuesta_por_grupos(uuid, uuid[]) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._impl_get_productos_para_orden_automatica_v2(p_suplidor_id uuid)
 RETURNS TABLE(id uuid, codigo text, descripcion text, existencia numeric, min_stock numeric, max_stock numeric, precio numeric, costo numeric, itbis_pct numeric, ventas_90d numeric, cantidad_sugerida integer, grupo_id uuid, grupo_nombre text, es_preferido boolean, grupo_miembros integer, grupo_stock_combinado numeric, grupo_ventas_30d_combinada numeric, cantidad_ajustada integer, razon_ajuste text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT * FROM public._propuesta_por_grupos(p_suplidor_id);
$function$;

-- 4. Piezas lentas y piezas cubiertas por una equivalente.
CREATE OR REPLACE FUNCTION public._pieza_lenta(p_producto uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- Cuesta RD$1,000 o mas y se vendio en una factura o ninguna en 180 dias
  -- (contando sus equivalentes). Con minimo puesto a mano no es lenta: ya
  -- decidieron tenerla. En un dealer cada moto es unica: la regla no aplica.
  SELECT EXISTS (
    SELECT 1 FROM public.productos p
    LEFT JOIN public.config_empresa ce ON ce.tenant_id = p.tenant_id
    WHERE p.id = p_producto
      AND COALESCE(NULLIF(p.costo, 0), p.precio, 0) >= 1000
      AND COALESCE(p.min_stock, 0) <= 0
      AND NOT EXISTS (SELECT 1 FROM public.producto_grupo_miembros a
                        JOIN public.producto_grupos ga ON ga.id = a.grupo_id AND ga.combina_stock
                        JOIN public.producto_grupo_miembros b ON b.grupo_id = a.grupo_id
                        JOIN public.productos pb ON pb.id = b.producto_id AND COALESCE(pb.activo, true)
                       WHERE a.producto_id = p.id AND COALESCE(pb.min_stock, 0) > 0)
      AND NOT ('vehiculos' = ANY (COALESCE(ce.modulos, '{}')))
      AND (SELECT count(DISTINCT f.id)
             FROM (SELECT p.id AS pid
                   UNION
                   SELECT m2.producto_id
                     FROM public.producto_grupo_miembros m1
                     JOIN public.producto_grupos g ON g.id = m1.grupo_id AND g.combina_stock
                     JOIN public.producto_grupo_miembros m2 ON m2.grupo_id = m1.grupo_id
                    WHERE m1.producto_id = p.id) b
             CROSS JOIN LATERAL unnest(public._producto_y_gemelos(b.pid)) AS ge(pid)
             JOIN public.facturas_detalle fd ON fd.producto_id = ge.pid
             JOIN public.facturas f ON f.id = fd.factura_id
            WHERE upper(COALESCE(f.estado, '')) <> 'ANULADA'
              AND f.fecha >= now() - interval '180 days') <= 1);
$function$;
REVOKE ALL ON FUNCTION public._pieza_lenta(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.piezas_lentas(p_ids uuid[])
 RETURNS TABLE(producto_id uuid, ultima_venta date)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT p.id,
         (SELECT max(f.fecha)::date FROM public.facturas_detalle fd
            JOIN public.facturas f ON f.id = fd.factura_id
           WHERE fd.producto_id = ANY (public._producto_y_gemelos(p.id))
             AND upper(COALESCE(f.estado, '')) <> 'ANULADA')
  FROM public.productos p
  WHERE p.id = ANY (p_ids) AND p.tenant_id = public.get_user_tenant()
    AND public._pieza_lenta(p.id);
$function$;
REVOKE ALL ON FUNCTION public.piezas_lentas(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.piezas_lentas(uuid[]) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public._cubierta_por_equivalente(p_producto uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE((
    SELECT sum(public.get_stock_actual(m2.producto_id)) > 0
      FROM public.producto_grupo_miembros m1
      JOIN public.producto_grupos g ON g.id = m1.grupo_id AND g.combina_stock
      JOIN public.producto_grupo_miembros m2 ON m2.grupo_id = m1.grupo_id
      JOIN public.productos p ON p.id = m2.producto_id AND COALESCE(p.activo, true)
     WHERE m1.producto_id = p_producto), false);
$function$;
REVOKE ALL ON FUNCTION public._cubierta_por_equivalente(uuid) FROM PUBLIC, anon, authenticated;

-- 5. La venta repone con la MISMA regla. Descuenta lo que ya esta en la orden:
--    antes sumaba otra vez todo lo que faltaba en cada venta.
CREATE OR REPLACE FUNCTION public.reposicion_por_venta(p_ids uuid[])
 RETURNS TABLE(producto_id uuid, codigo text, cantidad integer, motivo text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
DECLARE
  v_tenant uuid := public.get_user_tenant();
  v_dealer boolean;
  v_ids    uuid[];
  v_sup    uuid;
BEGIN
  IF v_tenant IS NULL THEN RETURN; END IF;
  SELECT 'vehiculos' = ANY (COALESCE(ce.modulos, '{}')) INTO v_dealer
    FROM public.config_empresa ce WHERE ce.tenant_id = v_tenant;

  SELECT array_agg(p.id) INTO v_ids
    FROM public.productos p
   WHERE p.id = ANY (p_ids) AND p.tenant_id = v_tenant
     AND COALESCE(p.activo, true) AND p.traido_de IS NULL
     AND NOT COALESCE(p.solo_por_encargo, false)
     AND COALESCE(p.naturaleza, 'bien') = 'bien';
  IF v_ids IS NULL THEN RETURN; END IF;

  RETURN QUERY
  SELECT p.id, p.codigo::text, 0, 'sin_suplidor'::text
    FROM public.productos p
   WHERE p.id = ANY (v_ids) AND p.suplidor_id IS NULL
     AND public.get_stock_actual(p.id) <= GREATEST(COALESCE(p.min_stock, 0), 0);

  IF COALESCE(v_dealer, false) THEN
    -- Dealer: como siempre (minimo/maximo), pero sin repetir lo ya pedido.
    RETURN QUERY
    SELECT x.id, x.codigo, x.falta::int, 'pedir'::text
      FROM (SELECT p.id, p.codigo::text AS codigo,
                   CEIL(GREATEST(COALESCE(p.max_stock, 0), COALESCE(p.min_stock, 0), 1)
                        - public.get_stock_actual(p.id)
                        - COALESCE((SELECT sum(CASE WHEN oc.estado = 'Pendiente' THEN d.cantidad ELSE COALESCE(d.cantidad_pendiente, 0) END)
                                      FROM public.ordenes_compra_detalle d
                                      JOIN public.ordenes_compra oc ON oc.id = d.orden_compra_id
                                     WHERE d.producto_id = p.id
                                       AND oc.estado IN ('Pendiente', 'Enviada', 'Parcial')
                                       AND (oc.estado = 'Pendiente'
                                         OR COALESCE((oc.fecha_enviada AT TIME ZONE 'America/Santo_Domingo')::date, oc.fecha_orden::date) >= CURRENT_DATE - public.dias_caducidad_orden(p.suplidor_id))
                                       AND COALESCE(d.estado_linea, 'pendiente') IN ('pendiente', 'parcial')), 0)) AS falta
              FROM public.productos p
             WHERE p.id = ANY (v_ids) AND p.suplidor_id IS NOT NULL
               AND public.get_stock_actual(p.id) <= GREATEST(COALESCE(p.min_stock, 0), 0)) x
     WHERE x.falta > 0;
    RETURN;
  END IF;

  -- Se vendio un sustituto: lo que se repone puede ser su preferido.
  SELECT array_agg(DISTINCT y.id) INTO v_ids FROM (
    SELECT unnest(v_ids) AS id
    UNION
    SELECT m2.producto_id
      FROM public.producto_grupo_miembros m1
      JOIN public.producto_grupos g ON g.id = m1.grupo_id AND g.combina_stock AND g.tenant_id = v_tenant
      JOIN public.producto_grupo_miembros m2 ON m2.grupo_id = m1.grupo_id
     WHERE m1.producto_id = ANY (v_ids)) y;

  FOR v_sup IN
    SELECT DISTINCT p.suplidor_id FROM public.productos p
     WHERE p.id = ANY (v_ids) AND p.suplidor_id IS NOT NULL AND p.tenant_id = v_tenant
  LOOP
    RETURN QUERY
    SELECT x.id, x.codigo, x.cantidad_ajustada,
           CASE WHEN public._pieza_lenta(x.id) THEN 'lenta' ELSE 'pedir' END
      FROM public._propuesta_por_grupos(v_sup, v_ids) x
     WHERE x.id = ANY (v_ids) AND x.cantidad_ajustada > 0;
  END LOOP;
END $function$;
REVOKE ALL ON FUNCTION public.reposicion_por_venta(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reposicion_por_venta(uuid[]) TO authenticated, service_role;

-- 6. Al abrir un borrador: que lineas YA estan cubiertas segun la misma regla.
CREATE OR REPLACE FUNCTION public.borrador_ya_repuesto(p_orden_id uuid)
 RETURNS TABLE(producto_id uuid, cubierta boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
DECLARE
  v_sup uuid;
BEGIN
  PERFORM public._exigir_acceso_empresa((SELECT o.tenant_id FROM public.ordenes_compra o WHERE o.id = p_orden_id));
  FOR v_sup IN
    SELECT DISTINCT p.suplidor_id FROM public.ordenes_compra_detalle d
      JOIN public.productos p ON p.id = d.producto_id
     WHERE d.orden_compra_id = p_orden_id AND p.suplidor_id IS NOT NULL
  LOOP
    RETURN QUERY
    SELECT c.id, c.stock_grupo + c.en_camino > c.punto_reorden
      FROM public._calculo_reposicion(v_sup, ARRAY(SELECT d.producto_id FROM public.ordenes_compra_detalle d
                                                   WHERE d.orden_compra_id = p_orden_id AND d.producto_id IS NOT NULL)) c;
  END LOOP;
END $function$;
REVOKE ALL ON FUNCTION public.borrador_ya_repuesto(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.borrador_ya_repuesto(uuid) TO authenticated, service_role;

-- 7. En un borrador, lo pedido ES la cantidad de la linea (venga de donde venga:
--    pantalla, celular, venta). Antes se quedaba con el numero viejo.
CREATE OR REPLACE FUNCTION public.fn_linea_borrador_al_dia()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_va boolean;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.ordenes_compra o
                  WHERE o.id = NEW.orden_compra_id AND COALESCE(o.estado, 'Pendiente') = 'Pendiente') THEN
    RETURN NEW;
  END IF;
  v_va := COALESCE(NEW.decision_estado, 'pedir_hoy') IN ('pedir_hoy', 'pedido', 'pendiente_ult_compra', 'agotado_en_venta');
  NEW.cantidad_recibida  := COALESCE(NEW.cantidad_recibida, 0);
  NEW.cantidad_pedida    := CASE WHEN v_va THEN COALESCE(NEW.cantidad, 0) ELSE 0 END;
  NEW.cantidad_pendiente := GREATEST(0, NEW.cantidad_pedida - NEW.cantidad_recibida);
  NEW.estado_linea := CASE WHEN NOT v_va THEN 'cancelada'
                           WHEN NEW.cantidad_recibida <= 0 THEN 'pendiente'
                           WHEN NEW.cantidad_pendiente <= 0 THEN 'recibida'
                           ELSE 'parcial' END;
  RETURN NEW;
END $function$;
DROP TRIGGER IF EXISTS trg_linea_borrador_al_dia ON public.ordenes_compra_detalle;
CREATE TRIGGER trg_linea_borrador_al_dia
  BEFORE INSERT OR UPDATE OF cantidad, decision_estado, orden_compra_id ON public.ordenes_compra_detalle
  FOR EACH ROW EXECUTE FUNCTION public.fn_linea_borrador_al_dia();
-- Los borradores que ya existen, al dia (el trigger hace la cuenta).
UPDATE public.ordenes_compra_detalle d SET cantidad = d.cantidad
  FROM public.ordenes_compra o
 WHERE o.id = d.orden_compra_id AND COALESCE(o.estado, 'Pendiente') = 'Pendiente'
   AND (d.cantidad_pedida IS DISTINCT FROM CASE WHEN COALESCE(d.decision_estado, 'pedir_hoy') IN ('pedir_hoy', 'pedido', 'pendiente_ult_compra', 'agotado_en_venta')
                                                THEN COALESCE(d.cantidad, 0) ELSE 0 END
     OR d.cantidad_pendiente IS NULL);

-- 8. Confirmar / no suplida: solo la empresa propia, y sin revivir lo descartado.
CREATE OR REPLACE FUNCTION public.confirmar_orden_compra_enviada(p_orden_id uuid)
 RETURNS ordenes_compra
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_orden public.ordenes_compra;
  v_borrador boolean;
BEGIN
  PERFORM public._exigir_acceso_empresa((SELECT o.tenant_id FROM public.ordenes_compra o WHERE o.id = p_orden_id));
  SELECT COALESCE(o.estado, 'Pendiente') = 'Pendiente' INTO v_borrador
    FROM public.ordenes_compra o WHERE o.id = p_orden_id FOR UPDATE;

  -- Lo que espera aprobacion (o se rechazo) no sale para el suplidor.
  IF v_borrador AND EXISTS (SELECT 1 FROM public.ordenes_compra o
                             WHERE o.id = p_orden_id AND o.estado_aprobacion IN ('pendiente', 'rechazada')) THEN
    RAISE EXCEPTION 'Esta orden no tiene la aprobacion del supervisor. Si la rechazo, corrigela y grabala, o pide la aprobacion otra vez.';
  END IF;

  -- Del borrador sale lo que dice la linea; lo descartado no viaja.
  IF v_borrador THEN
    UPDATE public.ordenes_compra_detalle
       SET cantidad_pedida = CASE WHEN COALESCE(decision_estado, 'pedir_hoy') IN ('pedir_hoy', 'pedido', 'pendiente_ult_compra', 'agotado_en_venta')
                                  THEN COALESCE(cantidad, 0) ELSE 0 END
     WHERE orden_compra_id = p_orden_id;
  END IF;

  UPDATE public.ordenes_compra_detalle
  SET
    cantidad_pedida = COALESCE(cantidad_pedida, cantidad, 0),
    cantidad_pendiente = GREATEST(COALESCE(cantidad_pedida, cantidad, 0) - COALESCE(cantidad_recibida, 0), 0),
    estado_linea = CASE
      WHEN COALESCE(cantidad_recibida, 0) <= 0 THEN 'pendiente'
      WHEN COALESCE(cantidad_recibida, 0) >= COALESCE(cantidad_pedida, cantidad, 0) THEN 'recibida'
      ELSE 'parcial'
    END
  WHERE orden_compra_id = p_orden_id
    -- Lo descartado y lo 'no suplido' no revive al confirmar otra vez.
    AND COALESCE(estado_linea, 'pendiente') <> 'cancelada';

  UPDATE public.ordenes_compra
  SET
    estado = 'Enviada',
    fecha_enviada = COALESCE(fecha_enviada, NOW()),
    updated_at = NOW()
  WHERE id = p_orden_id
    AND estado IN ('Pendiente', 'Parcial', 'Enviada')
  RETURNING * INTO v_orden;

  IF v_orden.id IS NULL THEN
    RAISE EXCEPTION 'No se pudo confirmar la orden %', p_orden_id;
  END IF;

  RETURN v_orden;
END;
$function$;

CREATE OR REPLACE FUNCTION public.cancelar_linea_orden_compra_no_suplida(p_detalle_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_orden_id UUID;
  v_estado TEXT;
BEGIN
  SELECT orden_compra_id INTO v_orden_id
  FROM public.ordenes_compra_detalle WHERE id = p_detalle_id;

  IF v_orden_id IS NULL THEN
    RAISE EXCEPTION 'No se encontro la linea de orden %', p_detalle_id;
  END IF;

  PERFORM public._exigir_acceso_empresa((SELECT o.tenant_id FROM public.ordenes_compra o WHERE o.id = v_orden_id));

  UPDATE public.ordenes_compra_detalle
  SET cantidad_pedida    = COALESCE(cantidad_pedida, cantidad, 0),
      cantidad_recibida  = COALESCE(cantidad_recibida, 0),
      cantidad_pendiente = 0,
      estado_linea       = 'cancelada',
      cerrada_motivo     = 'no_suplida_manual',
      cerrada_at         = NOW()
  WHERE id = p_detalle_id
    AND COALESCE(estado_linea, 'pendiente') IN ('pendiente', 'parcial');

  v_estado := public.recalcular_estado_recepcion_orden(v_orden_id);
  RETURN v_estado;
END $function$;

-- 9. Totales del borrador como los de la pantalla.
CREATE OR REPLACE FUNCTION public._totales_orden_compra(p_orden_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_aplicar_itbis BOOLEAN;
  v_incluido      BOOLEAN;
  v_total_exento  NUMERIC := 0;
  v_total_gravado NUMERIC := 0;
  v_descuento     NUMERIC := 0;
  v_itbis         NUMERIC := 0;
  v_total         NUMERIC := 0;
  v_row           RECORD;
  v_subtotal      NUMERIC;
  v_desc_pct      NUMERIC;
  v_itbis_pct     NUMERIC;
  v_desc_monto    NUMERIC;
  v_base          NUMERIC;
BEGIN
  SELECT COALESCE(aplicar_itbis, true), COALESCE(itbis_incluido, false)
    INTO v_aplicar_itbis, v_incluido
  FROM public.ordenes_compra WHERE id = p_orden_id;

  FOR v_row IN
    SELECT * FROM public.ordenes_compra_detalle WHERE orden_compra_id = p_orden_id
      -- Lo descartado no se compra: no suma (igual que la pantalla).
      AND COALESCE(decision_estado, 'pedir_hoy') IN ('pedir_hoy', 'pedido', 'pendiente_ult_compra', 'agotado_en_venta')
  LOOP
    v_subtotal  := COALESCE(v_row.cantidad, 0) * COALESCE(v_row.precio, 0);
    v_desc_pct  := COALESCE(v_row.descuento_pct, 0) / 100.0;
    v_itbis_pct := COALESCE(v_row.itbis_pct, 0);
    IF v_itbis_pct > 1 THEN v_itbis_pct := v_itbis_pct / 100.0; END IF;

    v_desc_monto := v_subtotal * v_desc_pct;
    v_base       := v_subtotal - v_desc_monto;
    v_descuento  := v_descuento + v_desc_monto;

    IF v_itbis_pct > 0 AND v_aplicar_itbis THEN
      -- El costo ya trae el ITBIS: se extrae, no se suma encima.
      IF v_incluido THEN v_base := v_base / (1 + v_itbis_pct); END IF;
      v_total_gravado := v_total_gravado + v_base;
      v_itbis         := v_itbis + (v_base * v_itbis_pct);
    ELSE
      v_total_exento := v_total_exento + v_base;
    END IF;
  END LOOP;

  v_total := v_total_gravado + v_total_exento + v_itbis;

  UPDATE public.ordenes_compra
     SET total_exento    = v_total_exento,
         total_gravado   = v_total_gravado,
         descuento_total = v_descuento,
         itbis_total     = v_itbis,
         total_orden     = v_total
   WHERE id = p_orden_id;
END;
$function$;

-- 10. El presupuesto resta tambien lo ENVIADO que aun no ha llegado. Lo que quedo
--     de una orden a medio recibir NO: es casi siempre lo que el suplidor no trajo.
CREATE OR REPLACE FUNCTION public._compras_enviadas_sin_llegar(p_tenant uuid, p_suplidor uuid DEFAULT NULL, p_orden uuid DEFAULT NULL)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(ROUND(SUM(
           COALESCE(d.cantidad_pendiente, d.cantidad, 0) * COALESCE(d.precio, 0)
           * (1 - COALESCE(d.descuento_pct, 0) / 100.0)
           * CASE WHEN COALESCE(oc.aplicar_itbis, true) AND NOT COALESCE(oc.itbis_incluido, false)
                  THEN 1 + CASE WHEN COALESCE(d.itbis_pct, 0) > 1 THEN d.itbis_pct / 100.0 ELSE COALESCE(d.itbis_pct, 0) END
                  ELSE 1 END), 2), 0)
  FROM public.ordenes_compra oc
  JOIN public.ordenes_compra_detalle d ON d.orden_compra_id = oc.id
  WHERE oc.tenant_id = p_tenant AND oc.estado = 'Enviada'
    AND (p_suplidor IS NULL OR oc.suplidor_id = p_suplidor)
    AND (p_orden IS NULL OR oc.id = p_orden)
    AND COALESCE(d.estado_linea, 'pendiente') = 'pendiente'
    AND COALESCE((oc.fecha_enviada AT TIME ZONE 'America/Santo_Domingo')::date, oc.fecha_orden) >= CURRENT_DATE - 21;
$function$;
REVOKE ALL ON FUNCTION public._compras_enviadas_sin_llegar(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;

-- Cuanto de ese monto es de ESTA orden: al editarla no se resta a si misma.
CREATE OR REPLACE FUNCTION public.enviado_sin_llegar_de_orden(p_orden_id uuid)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT public._compras_enviadas_sin_llegar(public.get_user_tenant(), NULL, p_orden_id);
$function$;
REVOKE ALL ON FUNCTION public.enviado_sin_llegar_de_orden(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.enviado_sin_llegar_de_orden(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public._impl_get_presupuesto_compras_v2(p_tenant_id uuid DEFAULT NULL::uuid, p_mes date DEFAULT (date_trunc('month'::text, (CURRENT_DATE)::timestamp with time zone))::date)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant UUID; v_config public.presupuesto_config%ROWTYPE;
  v_monto_base NUMERIC := 0; v_meses_desde INT := 0;
  v_comprado_mes NUMERIC := 0; v_disponible NUMERIC := 0;
  v_modo TEXT; v_salud TEXT; v_color TEXT;
  v_legacy JSON; v_caja JSON;
  v_incr_max NUMERIC := 0; v_incr_aplicado NUMERIC := 0;
  v_factor_salud NUMERIC := 1.0; v_ratio_cxp NUMERIC := 0;
  v_v30 NUMERIC := 0; v_cxp NUMERIC := 0;
  v_empresas uuid[];
  v_enviado NUMERIC := 0;
BEGIN
  v_tenant := COALESCE(p_tenant_id, public.get_user_tenant());
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'Sin tenant'; END IF;
  SELECT * INTO v_config FROM public.presupuesto_config WHERE tenant_id = v_tenant;
  IF v_config.monto_base_mensual IS NOT NULL AND v_config.monto_base_mensual > 0 THEN
    v_modo := 'manual';
    -- (24/11/2026) + lo que vende la empresa hermana si esta compra por ella.
    v_empresas := public._empresas_que_venden_para(v_tenant);
    SELECT COALESCE(SUM(fd.cantidad * fd.precio), 0) INTO v_v30
    FROM public.facturas_detalle fd JOIN public.facturas f ON f.id = fd.factura_id
    WHERE f.tenant_id = ANY(v_empresas) AND upper(COALESCE(f.estado, '')) <> 'ANULADA' AND f.fecha >= CURRENT_DATE - 30;
    SELECT COALESCE(SUM(monto_pendiente), 0) INTO v_cxp FROM public.compras
    WHERE tenant_id = v_tenant AND monto_pendiente > 0;
    v_ratio_cxp := CASE WHEN v_v30 > 0 THEN v_cxp / v_v30 ELSE 99 END;
    v_factor_salud := CASE WHEN v_ratio_cxp > 1.5 THEN 0.0 WHEN v_ratio_cxp > 1.0 THEN 0.4
      WHEN v_ratio_cxp > 0.6 THEN 0.7 ELSE 1.0 END;
    v_incr_max := COALESCE(v_config.incremento_mensual_pct, 0);
    v_incr_aplicado := v_incr_max * v_factor_salud;
    v_meses_desde := GREATEST(0,
      EXTRACT(YEAR FROM AGE(p_mes, COALESCE(v_config.fecha_base, CURRENT_DATE)))::INT * 12 +
      EXTRACT(MONTH FROM AGE(p_mes, COALESCE(v_config.fecha_base, CURRENT_DATE)))::INT);
    v_monto_base := v_config.monto_base_mensual * (1 + v_incr_aplicado / 100.0 * v_meses_desde);
  ELSE
    v_modo := 'auto';
    v_legacy := public.get_presupuesto_compras(v_tenant, 30, 0);
    v_monto_base := (v_legacy->>'presupuesto_sugerido')::NUMERIC;
  END IF;
  SELECT COALESCE(SUM(total_compra), 0) INTO v_comprado_mes FROM public.compras
  WHERE tenant_id = v_tenant AND fecha >= p_mes AND fecha < (p_mes + INTERVAL '1 month')
    AND COALESCE(estado, '') NOT ILIKE '%anul%';
  v_enviado := public._compras_enviadas_sin_llegar(v_tenant);
  v_disponible := GREATEST(0, v_monto_base - v_comprado_mes - v_enviado - COALESCE(v_config.caja_minima, 0));
  IF v_monto_base = 0 THEN v_color := 'gris'; v_salud := 'sin_datos';
  ELSIF v_disponible <= 0 THEN v_color := 'rojo'; v_salud := 'agotado';
  ELSIF v_disponible / v_monto_base < 0.25 THEN v_color := 'amarillo'; v_salud := 'limite_cerca';
  ELSE v_color := 'verde'; v_salud := 'sano'; END IF;
  v_caja := public.get_caja_disponible(v_tenant, NOW());
  RETURN json_build_object(
    'mes', p_mes, 'modo', v_modo, 'monto_base_mensual', ROUND(v_monto_base, 2),
    'comprado_mes', ROUND(v_comprado_mes, 2), 'caja_minima', COALESCE(v_config.caja_minima, 0),
    'disponible', ROUND(v_disponible, 2), 'enviado_sin_llegar', v_enviado,
    'disponible_bruto', ROUND(v_monto_base - v_comprado_mes - v_enviado - COALESCE(v_config.caja_minima, 0), 2), 'incremento_pct', v_incr_aplicado,
    'incremento_maximo_pct', v_incr_max, 'incremento_aplicado_pct', v_incr_aplicado,
    'factor_salud', v_factor_salud, 'ratio_cxp_ventas', ROUND(v_ratio_cxp, 2),
    'meses_desde_base', v_meses_desde, 'control_estricto', COALESCE(v_config.control_estricto, false),
    'workflow_aprobacion', COALESCE(v_config.workflow_aprobacion, false),
    'limite_aprobacion', COALESCE(v_config.limite_aprobacion_manual, 0),
    'distribuir_por', COALESCE(v_config.distribuir_por, 'total'),
    'salud', v_salud, 'color', v_color, 'caja_disponible', v_caja, 'legacy_calculo', v_legacy);
END; $function$;

CREATE OR REPLACE FUNCTION public._impl_get_presupuesto_suplidor_auto(p_suplidor_id uuid, p_tenant_id uuid DEFAULT NULL::uuid, p_mes date DEFAULT (date_trunc('month'::text, (CURRENT_DATE)::timestamp with time zone))::date)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant              UUID;
  v_config              public.presupuesto_config%ROWTYPE;
  v_factor              NUMERIC := 0.85;
  v_modelo              TEXT := 'recuperacion';
  v_presup_total_json   JSON;
  v_global_disponible   NUMERIC := 0;
  v_monto_base_global   NUMERIC := 0;
  v_asignado_manual     NUMERIC := NULL;

  v_deuda_suplidor      NUMERIC := 0;
  v_pagos_sup_30d       NUMERIC := 0;
  v_comprado_sup_30d    NUMERIC := 0;
  v_fondo_liberado      NUMERIC := 0;
  v_disponible_sup      NUMERIC := 0;
  v_bruto_sup           NUMERIC := 0;   -- sin tope en 0
  v_bruto_global        NUMERIC := 0;
  v_presup_suplidor     NUMERIC := 0;
  v_modo                TEXT;
  v_enviado_sup         NUMERIC := 0;
  v_color               TEXT;
BEGIN
  v_tenant := COALESCE(p_tenant_id, public.get_user_tenant());
  IF v_tenant IS NULL OR p_suplidor_id IS NULL THEN
    RAISE EXCEPTION 'tenant_id y suplidor_id son requeridos';
  END IF;

  SELECT * INTO v_config FROM public.presupuesto_config WHERE tenant_id = v_tenant;
  v_factor := COALESCE(v_config.factor_recuperacion, 0.85);
  v_modelo := COALESCE(v_config.modelo_presupuesto, 'recuperacion');

  -- Presupuesto/caja global
  v_presup_total_json := public.get_presupuesto_compras_v2(v_tenant, p_mes);
  v_global_disponible := COALESCE((v_presup_total_json->>'disponible')::NUMERIC, 0);
  v_bruto_global := COALESCE((v_presup_total_json->>'disponible_bruto')::NUMERIC, v_global_disponible);
  v_monto_base_global := COALESCE((v_presup_total_json->>'monto_base_mensual')::NUMERIC, 0);

  -- Deuda actual con este suplidor
  SELECT COALESCE(SUM(
           COALESCE(c.monto_pendiente, c.total_compra - COALESCE(c.monto_pagado,0), 0)
         ), 0)
    INTO v_deuda_suplidor
  FROM public.compras c
  WHERE c.tenant_id = v_tenant
    AND c.suplidor_id = p_suplidor_id
    AND COALESCE(c.estado,'') NOT ILIKE '%anul%'
    AND COALESCE(c.monto_pendiente, c.total_compra - COALESCE(c.monto_pagado,0), 0) > 0.01;

  -- Pagos a este suplidor en 30 dias rodante
  SELECT COALESCE(SUM(monto_pagado), 0) INTO v_pagos_sup_30d
  FROM public.pagos_suplidores
  WHERE tenant_id = v_tenant
    AND suplidor_id = p_suplidor_id
    AND COALESCE(anulado, false) = false
    AND fecha >= CURRENT_DATE - 30;

  -- Compras (nueva deuda) a este suplidor en 30 dias rodante
  SELECT COALESCE(SUM(total_compra), 0) INTO v_comprado_sup_30d
  FROM public.compras
  WHERE tenant_id = v_tenant
    AND suplidor_id = p_suplidor_id
    AND COALESCE(estado,'') NOT ILIKE '%anul%'
    AND fecha >= CURRENT_DATE - 30;

  v_enviado_sup := public._compras_enviadas_sin_llegar(v_tenant, p_suplidor_id);

  -- Asignacion manual (override de mayor prioridad, en cualquier modelo)
  SELECT monto_asignado INTO v_asignado_manual
  FROM public.presupuesto_asignaciones_suplidor
  WHERE tenant_id = v_tenant AND suplidor_id = p_suplidor_id AND mes = p_mes;

  IF v_asignado_manual IS NOT NULL THEN
    v_modo := 'manual';
    v_presup_suplidor := v_asignado_manual;
    v_bruto_sup       := v_asignado_manual - v_comprado_sup_30d - v_enviado_sup;
    v_disponible_sup  := GREATEST(0, v_bruto_sup);

  ELSIF v_modelo = 'fijo' THEN
    -- PRESUPUESTO FIJO: el monto base mensual mande, tenga o no deuda el
    -- suplidor. Es un pozo compartido: disponible global (ya neto de las
    -- compras del mes y la caja minima). No se resta 2 veces por suplidor.
    v_modo := 'presupuesto_fijo';
    v_presup_suplidor := v_monto_base_global;
    v_bruto_sup       := v_bruto_global;
    v_disponible_sup  := v_global_disponible;

  ELSIF v_deuda_suplidor > 0.01 THEN
    -- MODO RECUPERACION: liberar fondos segun lo pagado
    v_modo := 'recuperacion';
    v_fondo_liberado  := v_pagos_sup_30d * v_factor;
    v_presup_suplidor := v_fondo_liberado;
    v_bruto_sup       := v_fondo_liberado - v_comprado_sup_30d - v_enviado_sup;
    v_disponible_sup  := GREATEST(0, v_bruto_sup);

  ELSE
    -- SIN DEUDA (al dia o suplidor nuevo): limita la caja global
    v_modo := 'sin_deuda';
    v_presup_suplidor := v_global_disponible;
    v_bruto_sup       := v_bruto_global - v_comprado_sup_30d;
    v_disponible_sup  := GREATEST(0, v_global_disponible - v_comprado_sup_30d);
  END IF;

  v_color := CASE
    WHEN v_presup_suplidor <= 0 THEN 'gris'
    WHEN v_disponible_sup <= 0 THEN 'rojo'
    WHEN v_disponible_sup / NULLIF(v_presup_suplidor, 0) < 0.25 THEN 'amarillo'
    ELSE 'verde'
  END;

  RETURN json_build_object(
    'suplidor_id',           p_suplidor_id,
    'mes',                   p_mes,
    'modo_distribucion',     v_modo,
    'modelo_presupuesto',    v_modelo,
    'presupuesto_total',     ROUND(v_global_disponible, 2),
    'presupuesto_suplidor',  ROUND(v_presup_suplidor, 2),
    'comprado_suplidor',     ROUND(v_comprado_sup_30d, 2),
    'enviado_sin_llegar',    v_enviado_sup,
    'disponible_suplidor',   ROUND(v_disponible_sup, 2),
    'disponible_bruto',      ROUND(v_bruto_sup, 2),
    'color',                 v_color,
    'presupuesto_total_json', v_presup_total_json,
    'deuda_suplidor',        ROUND(v_deuda_suplidor, 2),
    'pagos_suplidor_30d',    ROUND(v_pagos_sup_30d, 2),
    'fondo_liberado',        ROUND(v_fondo_liberado, 2),
    'factor_recuperacion',   v_factor,
    'ventana_dias',          30
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_presupuesto_por_suplidor(p_tenant_id uuid DEFAULT NULL::uuid, p_suplidor_id uuid DEFAULT NULL::uuid, p_mes date DEFAULT (date_trunc('month'::text, (CURRENT_DATE)::timestamp with time zone))::date)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant     UUID;
  v_asignado   NUMERIC;
  v_comprado   NUMERIC := 0;
  v_disponible NUMERIC;
  v_color      TEXT;
BEGIN
  v_tenant := COALESCE(p_tenant_id, public.get_user_tenant());
  IF v_tenant IS NULL OR p_suplidor_id IS NULL THEN
    RAISE EXCEPTION 'tenant_id y suplidor_id son requeridos';
  END IF;

  PERFORM public._exigir_acceso_empresa(v_tenant);

  SELECT monto_asignado INTO v_asignado
  FROM public.presupuesto_asignaciones_suplidor
  WHERE tenant_id = v_tenant
    AND suplidor_id = p_suplidor_id
    AND mes = p_mes;

  -- Comprado este mes a este suplidor
  SELECT COALESCE(SUM(total_compra), 0) INTO v_comprado
  FROM public.compras
  WHERE tenant_id = v_tenant
    AND suplidor_id = p_suplidor_id
    AND fecha >= p_mes
    AND fecha < (p_mes + INTERVAL '1 month');

  IF v_asignado IS NULL THEN
    -- Sin asignacion = sin limite. Devolvemos info igual para mostrar comprado.
    RETURN json_build_object(
      'tiene_asignacion', false,
      'asignado',         NULL,
      'comprado',         ROUND(v_comprado, 2),
      'disponible',       NULL,
      'color',            'sin_limite'
    );
  END IF;

  v_disponible := GREATEST(0, v_asignado - v_comprado);

  v_color := CASE
    WHEN v_disponible <= 0 THEN 'rojo'
    WHEN v_disponible / NULLIF(v_asignado, 0) < 0.25 THEN 'amarillo'
    ELSE 'verde'
  END;

  RETURN json_build_object(
    'tiene_asignacion', true,
    'asignado',         ROUND(v_asignado, 2),
    'comprado',         ROUND(v_comprado, 2),
    'disponible',       ROUND(v_disponible, 2),
    'color',            v_color,
    'mes',              p_mes
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.get_presupuesto_por_suplidor(uuid, uuid, date) FROM PUBLIC, anon;

-- 11. Optimizar: una pieza en negativo es tan urgente como una en cero.
CREATE OR REPLACE FUNCTION public.optimizar_orden_compra(p_tenant_id uuid, p_items jsonb, p_presupuesto numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
AS $function$
DECLARE
  v_tenant      UUID;
  v_total       NUMERIC := 0;
  v_acc         NUMERIC := 0;
  v_item        RECORD;
  v_resultado   JSONB := '[]'::JSONB;
  v_urgencia    TEXT;
  v_ratio_keep  NUMERIC;
BEGIN
  v_tenant := COALESCE(p_tenant_id, public.get_user_tenant());
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'Sin tenant'; END IF;
  -- (24/11/2026) Solo la empresa propia (o una a la que el usuario tiene acceso).
  PERFORM public._exigir_acceso_empresa(v_tenant);
  IF p_presupuesto IS NULL OR p_presupuesto <= 0 THEN
    RAISE EXCEPTION 'presupuesto invalido';
  END IF;

  SELECT COALESCE(SUM((value->>'subtotal')::NUMERIC), 0) INTO v_total
  FROM jsonb_array_elements(p_items);

  IF v_total <= p_presupuesto THEN
    RETURN jsonb_build_object(
      'optimizada', false,
      'razon', 'la_orden_no_excede_presupuesto',
      'total_actual', v_total,
      'presupuesto', p_presupuesto,
      'items', p_items
    );
  END IF;

  FOR v_item IN
    WITH base AS (
      SELECT
        (it.value->>'producto_id')::UUID  AS producto_id,
        (it.value->>'cantidad')::NUMERIC  AS cantidad,
        (it.value->>'subtotal')::NUMERIC  AS subtotal
      FROM jsonb_array_elements(p_items) it
    ),
    enriquecido AS (
      SELECT
        b.*,
        COALESCE(public.get_stock_actual(b.producto_id), 0) AS existencia,
        COALESCE(p.precio, 0) AS precio_venta,
        COALESCE(NULLIF(p.costo, 0), NULLIF(p.precio, 0), 0) AS costo_u,
        COALESCE((
          SELECT SUM(fd.cantidad)
          FROM public.facturas_detalle fd
          JOIN public.facturas f ON f.id = fd.factura_id
          -- (24/11/2026) + ventas de la gemela de la empresa hermana; la pieza
          -- tiene que ser de esta empresa (p.tenant_id abajo).
          WHERE fd.producto_id = ANY(public._producto_y_gemelos(b.producto_id))
            AND p.tenant_id = v_tenant
            AND f.fecha >= NOW() - INTERVAL '90 days'
            AND upper(COALESCE(f.estado, '')) <> 'ANULADA'
        ), 0) AS ventas_90d
      FROM base b
      LEFT JOIN public.productos p ON p.id = b.producto_id AND p.tenant_id = v_tenant
    ),
    scored AS (
      SELECT
        e.*,
        CASE WHEN e.costo_u > 0
          THEN ROUND(((e.precio_venta - e.costo_u) / e.costo_u) * 100, 1)
          ELSE 0 END AS margen_pct,
        -- Retorno por peso invertido: margen relativo x velocidad de venta
        CASE WHEN e.costo_u > 0
          THEN ROUND(((e.precio_venta - e.costo_u) / e.costo_u) * (e.ventas_90d / 90.0), 4)
          ELSE 0 END AS score_retorno
      FROM enriquecido e
    )
    SELECT * FROM scored
    ORDER BY
      -- 1ro: urgentes (sin stock y con ventas) SIEMPRE primero
      CASE WHEN existencia <= 0 AND ventas_90d > 0 THEN 0 ELSE 1 END,
      -- 2do: lo que mas genera por peso invertido
      score_retorno DESC,
      -- 3ro: desempate por movimiento
      ventas_90d DESC
  LOOP
    v_urgencia := CASE
      WHEN v_item.existencia <= 0 AND v_item.ventas_90d > 0 THEN 'urgente'
      WHEN v_item.ventas_90d > 0 THEN 'proxima'
      ELSE 'puede_esperar'
    END;

    IF v_acc + v_item.subtotal <= p_presupuesto THEN
      v_resultado := v_resultado || jsonb_build_object(
        'producto_id',     v_item.producto_id,
        'urgencia',        v_urgencia,
        'accion',          'mantener',
        'cantidad_nueva',  v_item.cantidad,
        'subtotal_nuevo',  v_item.subtotal,
        'margen_pct',      v_item.margen_pct,
        'score_retorno',   v_item.score_retorno
      );
      v_acc := v_acc + v_item.subtotal;
    ELSIF v_urgencia = 'urgente' THEN
      v_resultado := v_resultado || jsonb_build_object(
        'producto_id',     v_item.producto_id,
        'urgencia',        v_urgencia,
        'accion',          'mantener',
        'cantidad_nueva',  v_item.cantidad,
        'subtotal_nuevo',  v_item.subtotal,
        'margen_pct',      v_item.margen_pct,
        'score_retorno',   v_item.score_retorno,
        'forzado_urgente', true
      );
      v_acc := v_acc + v_item.subtotal;
    ELSE
      v_ratio_keep := GREATEST(0, p_presupuesto - v_acc) / NULLIF(v_item.subtotal, 0);
      IF v_ratio_keep >= 0.5 THEN
        v_resultado := v_resultado || jsonb_build_object(
          'producto_id',    v_item.producto_id,
          'urgencia',       v_urgencia,
          'accion',         'reducir',
          'cantidad_nueva', ROUND(v_item.cantidad * v_ratio_keep, 0),
          'subtotal_nuevo', ROUND(v_item.subtotal * v_ratio_keep, 2),
          'margen_pct',     v_item.margen_pct,
          'score_retorno',  v_item.score_retorno
        );
        v_acc := v_acc + (v_item.subtotal * v_ratio_keep);
      ELSE
        v_resultado := v_resultado || jsonb_build_object(
          'producto_id',    v_item.producto_id,
          'urgencia',       v_urgencia,
          'accion',         'quitar',
          'cantidad_nueva', 0,
          'subtotal_nuevo', 0,
          'margen_pct',     v_item.margen_pct,
          'score_retorno',  v_item.score_retorno
        );
      END IF;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'optimizada',  true,
    'criterio',    'retorno_por_peso_invertido',
    'total_antes', ROUND(v_total, 2),
    'total_despues', ROUND(v_acc, 2),
    'presupuesto', p_presupuesto,
    'ahorro',      ROUND(v_total - v_acc, 2),
    'items',       v_resultado
  );
END;
$function$;

-- 11b. Cerrar una orden por vieja se cuenta desde que se ENVIO, igual que el
-- calculo: un borrador de hace un mes enviado ayer no esta vencido.
CREATE OR REPLACE FUNCTION public.cerrar_ordenes_vencidas_del_suplidor(p_suplidor_id uuid)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant     uuid := public.get_user_tenant();
  v_dias       int;
  v_ordenes    int := 0;
  v_lineas     int := 0;
  v_unidades   numeric := 0;
  v_reclamadas int := 0;
  v_nums       text[] := ARRAY[]::text[];
  v_borrador   uuid;
  r            record;
  d            record;
BEGIN
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'Sin empresa'; END IF;
  v_dias := public.dias_caducidad_orden(p_suplidor_id);

  FOR r IN
    SELECT oc.id, oc.numero
    FROM public.ordenes_compra oc
    WHERE oc.tenant_id = v_tenant
      AND oc.suplidor_id = p_suplidor_id
      -- Solo ordenes YA PEDIDAS. El borrador no se cierra nunca: es la
      -- canasta donde se juntan los productos entre visita y visita.
      AND COALESCE(oc.estado, 'Pendiente') IN ('Enviada', 'Parcial')
      AND COALESCE((oc.fecha_enviada AT TIME ZONE 'America/Santo_Domingo')::date, oc.fecha_orden::date) < CURRENT_DATE - v_dias
      AND EXISTS (SELECT 1 FROM public.ordenes_compra_detalle x
                   WHERE x.orden_compra_id = oc.id
                     AND COALESCE(x.estado_linea, 'pendiente') IN ('pendiente', 'parcial'))
  LOOP
    -- Linea por linea: primero se devuelve al borrador lo que falto, y
    -- despues se cierra. En ese orden, porque al cerrar la cantidad
    -- pendiente se pone en cero y ya no habria que devolver.
    FOR d IN
      SELECT x.id, x.producto_id,
             GREATEST(COALESCE(x.cantidad_pendiente,
               COALESCE(x.cantidad_pedida, x.cantidad, 0) - COALESCE(x.cantidad_recibida, 0)), 0) AS falto
      FROM public.ordenes_compra_detalle x
      WHERE x.orden_compra_id = r.id
        AND COALESCE(x.estado_linea, 'pendiente') IN ('pendiente', 'parcial')
        AND x.reclamada_at IS NULL
    LOOP
      IF d.falto > 0 AND d.producto_id IS NOT NULL THEN
        v_borrador := public.poner_en_borrador_del_suplidor(
          p_suplidor_id, d.producto_id, d.falto,
          'pendiente_ult_compra',
          format('Quedo debiendo %s und. de la orden %s', ROUND(d.falto, 0), r.numero));

        IF v_borrador IS NOT NULL THEN
          UPDATE public.ordenes_compra_detalle
          SET reclamada_at = NOW(), reclamada_en_orden = v_borrador
          WHERE id = d.id;
          v_reclamadas := v_reclamadas + 1;
        END IF;
      END IF;

      v_lineas   := v_lineas + 1;
      v_unidades := v_unidades + COALESCE(d.falto, 0);
    END LOOP;

    UPDATE public.ordenes_compra_detalle x
    SET cantidad_pedida    = COALESCE(x.cantidad_pedida, x.cantidad, 0),
        cantidad_recibida  = COALESCE(x.cantidad_recibida, 0),
        cantidad_pendiente = 0,
        estado_linea       = 'cancelada',
        cerrada_motivo     = 'no_suplida_vencida',
        cerrada_at         = NOW()
    WHERE x.orden_compra_id = r.id
      AND COALESCE(x.estado_linea, 'pendiente') IN ('pendiente', 'parcial');

    PERFORM public.recalcular_estado_recepcion_orden(r.id);

    v_ordenes := v_ordenes + 1;
    v_nums    := array_append(v_nums, r.numero);
  END LOOP;

  RETURN json_build_object(
    'ok', true, 'ordenes', v_ordenes, 'lineas', v_lineas,
    'unidades', v_unidades, 'reclamadas', v_reclamadas,
    'numeros', v_nums, 'ventana_dias', v_dias);
END $function$;

CREATE OR REPLACE FUNCTION public.centinela_camino_fantasma(p_tenant_id uuid)
 RETURNS TABLE(huella text, titulo text, detalle text, monto numeric, datos jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT
    oc.id::text,
    format('%s lleva %s dias sin completarse', oc.numero,
           (CURRENT_DATE - COALESCE((oc.fecha_enviada AT TIME ZONE 'America/Santo_Domingo')::date, oc.fecha_orden::date))),
    format('%s: %s lineas (%s und.) siguen contando como "en camino" desde el %s. Mientras esten asi, la reposicion automatica no vuelve a pedir esas piezas.',
           COALESCE(pr.nombre, 'Suplidor sin nombre'),
           count(*), round(SUM(x.falto), 0),
           to_char(COALESCE((oc.fecha_enviada AT TIME ZONE 'America/Santo_Domingo')::date, oc.fecha_orden::date), 'DD/MM/YYYY')),
    round(SUM(x.falto * COALESCE(x.precio, 0)), 2),
    jsonb_build_object(
      'orden_id', oc.id, 'numero', oc.numero,
      'suplidor_id', oc.suplidor_id, 'suplidor', pr.nombre,
      'fecha_orden', oc.fecha_orden, 'lineas', count(*),
      'unidades', round(SUM(x.falto), 0),
      'ventana_dias', public.dias_caducidad_orden(oc.suplidor_id))
  FROM public.ordenes_compra oc
  JOIN public.proveedores pr ON pr.id = oc.suplidor_id
  JOIN LATERAL (
    SELECT d.precio,
           GREATEST(COALESCE(d.cantidad_pedida, d.cantidad, 0)
                    - COALESCE(d.cantidad_recibida, 0), 0) AS falto
    FROM public.ordenes_compra_detalle d
    WHERE d.orden_compra_id = oc.id
      AND COALESCE(d.estado_linea, 'pendiente') IN ('pendiente', 'parcial')
      AND d.reclamada_at IS NULL
  ) x ON true
  WHERE oc.tenant_id = p_tenant_id
    AND COALESCE(oc.estado, 'Pendiente') IN ('Enviada', 'Parcial')
    AND COALESCE((oc.fecha_enviada AT TIME ZONE 'America/Santo_Domingo')::date, oc.fecha_orden::date) < CURRENT_DATE - public.dias_caducidad_orden(oc.suplidor_id)
  GROUP BY oc.id, oc.numero, oc.suplidor_id, oc.fecha_orden, oc.fecha_enviada, pr.nombre
  HAVING SUM(x.falto) > 0;
$function$;

-- 11c. Un solo pedido de aprobacion vivo por orden.
CREATE OR REPLACE FUNCTION public.solicitar_aprobacion_orden(p_orden_id uuid, p_motivo_gate text, p_monto numeric, p_presupuesto_dispo numeric, p_razon text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE
  v_tenant UUID;
  v_user   UUID;
  v_aprob  UUID;
BEGIN
  v_tenant := public.get_user_tenant();
  v_user   := auth.uid();
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'sin tenant'; END IF;

  UPDATE public.ordenes_compra
     SET estado_aprobacion = 'pendiente'
   WHERE id = p_orden_id AND tenant_id = v_tenant;

  -- Un solo pedido de aprobacion vivo por orden: aprobar el viejo dejaba pasar el
  -- monto nuevo.
  UPDATE public.compras_aprobaciones SET estado = 'cancelada', resuelta_at = now()
   WHERE orden_id = p_orden_id AND tenant_id = v_tenant AND estado = 'pendiente';

  INSERT INTO public.compras_aprobaciones
    (tenant_id, orden_id, solicitante_id, monto, presupuesto_dispo, motivo_gate, razon_solicitante, estado)
  VALUES
    (v_tenant, p_orden_id, v_user, p_monto, p_presupuesto_dispo, p_motivo_gate, p_razon, 'pendiente')
  RETURNING id INTO v_aprob;

  RETURN v_aprob;
END;
$function$;

-- 11d. Registrar una compra pasaba a Enviada los borradores del suplidor que no tocaba.
CREATE OR REPLACE FUNCTION public._impl_recalcular_estado_recepcion_orden(p_orden_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE
  v_total INT;
  v_pendientes INT;
  v_recibidas INT;
  v_estado TEXT;
BEGIN
  UPDATE public.ordenes_compra_detalle
  SET
    cantidad_pedida = COALESCE(cantidad_pedida, cantidad, 0),
    cantidad_pendiente = GREATEST(COALESCE(cantidad_pedida, cantidad, 0) - COALESCE(cantidad_recibida, 0), 0),
    estado_linea = CASE
      WHEN COALESCE(cantidad_recibida, 0) <= 0 THEN 'pendiente'
      WHEN COALESCE(cantidad_recibida, 0) >= COALESCE(cantidad_pedida, cantidad, 0) THEN 'recibida'
      ELSE 'parcial'
    END
  WHERE orden_compra_id = p_orden_id
    AND estado_linea <> 'cancelada';

  SELECT
    COUNT(*),
    COUNT(*) FILTER (WHERE COALESCE(cantidad_pendiente, cantidad, 0) > 0 AND estado_linea <> 'cancelada'),
    COUNT(*) FILTER (WHERE COALESCE(cantidad_recibida, 0) > 0)
  INTO v_total, v_pendientes, v_recibidas
  FROM public.ordenes_compra_detalle
  WHERE orden_compra_id = p_orden_id;

  IF COALESCE(v_total, 0) = 0 THEN
    v_estado := 'Anulada';
  ELSIF COALESCE(v_recibidas, 0) = 0 AND EXISTS (SELECT 1 FROM public.ordenes_compra o WHERE o.id = p_orden_id AND COALESCE(o.estado, 'Pendiente') = 'Pendiente') THEN
    v_estado := 'Pendiente';  -- un borrador del que no llego nada sigue siendo borrador
  ELSIF COALESCE(v_pendientes, 0) = 0 THEN
    v_estado := 'Recibida';
  ELSIF COALESCE(v_recibidas, 0) > 0 THEN
    v_estado := 'Parcial';
  ELSE
    v_estado := 'Enviada';
  END IF;

  UPDATE public.ordenes_compra
  SET
    estado = v_estado,
    fecha_recibida = CASE WHEN v_estado = 'Recibida' THEN COALESCE(fecha_recibida, NOW()) ELSE fecha_recibida END,
    updated_at = NOW()
  WHERE id = p_orden_id;

  RETURN v_estado;
END;
$function$;

-- 12. La venta que agota una pieza, y los centinelas, con las mismas excepciones.
CREATE OR REPLACE FUNCTION public.fn_venta_alimenta_orden()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_stock    numeric;
  v_suplidor uuid;
  v_codigo   text;
  v_ajeno    boolean;
BEGIN
  BEGIN
    -- Solo donde este encendido.
    IF NOT EXISTS (SELECT 1 FROM public.config_empresa ce
                    WHERE ce.tenant_id = NEW.tenant_id
                      AND COALESCE(ce.feat_venta_alimenta_orden, false)) THEN
      RETURN NEW;
    END IF;

    -- Todavia queda: no hay nada que reponer.
    v_stock := public.get_stock_actual(NEW.producto_id);
    IF v_stock > 0 THEN RETURN NEW; END IF;

    SELECT p.suplidor_id, p.codigo INTO v_suplidor, v_codigo
    FROM public.productos p
    WHERE p.id = NEW.producto_id AND p.tenant_id = NEW.tenant_id
      AND COALESCE(p.activo, true)
      -- Pieza que solo se pide por encargo: que se acabe es lo normal.
      AND NOT COALESCE(p.solo_por_encargo, false);

    -- Sin suplidor no hay borrador donde ponerlo. No es un fallo: es el
    -- centinela `sin_suplidor` el que se encarga de eso.
    IF v_suplidor IS NULL THEN RETURN NEW; END IF;

    -- Lenta y cara: la decide una persona ("Lentas: decide tu"). Con una
    -- equivalente en existencia: la repone el calculo cuando toque.
    IF public._pieza_lenta(NEW.producto_id)
       OR public._cubierta_por_equivalente(NEW.producto_id) THEN
      RETURN NEW;
    END IF;

    -- Si ya esta pedido por otro motivo, no se toca. El calculo de
    -- reposicion ya decidio una cantidad mirando la rotacion.
    SELECT EXISTS (
      SELECT 1 FROM public.ordenes_compra_detalle d
      JOIN public.ordenes_compra oc ON oc.id = d.orden_compra_id
      WHERE oc.tenant_id = NEW.tenant_id
        AND d.producto_id = NEW.producto_id
        AND COALESCE(oc.estado, 'Pendiente') IN ('Pendiente', 'Enviada', 'Parcial')
        AND COALESCE(d.estado_linea, 'pendiente') IN ('pendiente', 'parcial')
        AND COALESCE(d.decision_estado, '') <> 'agotado_en_venta'
    ) INTO v_ajeno;
    IF v_ajeno THEN RETURN NEW; END IF;

    PERFORM public.poner_en_borrador_del_suplidor(
      NEW.tenant_id, v_suplidor, NEW.producto_id, abs(NEW.cantidad),
      'agotado_en_venta',
      format('Se acabo al vender %s', COALESCE(NEW.referencia_doc, 'una factura')));

  EXCEPTION WHEN OTHERS THEN
    -- LA VENTA MANDA. Pase lo que pase aqui, la factura se graba.
    BEGIN
      INSERT INTO public.venta_orden_fallos
        (tenant_id, producto_id, movimiento, referencia, error)
      VALUES (NEW.tenant_id, NEW.producto_id, NEW.id, NEW.referencia_doc, SQLERRM);
    EXCEPTION WHEN OTHERS THEN NULL;   -- ni anotando el fallo se tumba una venta
    END;
  END;

  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.centinela_agotado_sin_pedir(p_tenant_id uuid)
 RETURNS TABLE(huella text, titulo text, detalle text, monto numeric, datos jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH vend AS (
    SELECT fd.producto_id, SUM(fd.cantidad) AS und, SUM(fd.importe) AS fact
    FROM public.facturas_detalle fd
    JOIN public.facturas f ON f.id = fd.factura_id
    WHERE fd.tenant_id = p_tenant_id
      AND f.fecha >= now() - interval '60 days'
      AND COALESCE(f.estado, '') <> 'ANULADA'
      AND fd.producto_id IS NOT NULL
    GROUP BY 1
  ),
  en_orden AS (
    -- Cualquier orden viva cuenta, incluido el BORRADOR: si ya esta
    -- apuntado para la proxima visita del suplidor, no hay nada que avisar.
    SELECT DISTINCT d.producto_id
    FROM public.ordenes_compra_detalle d
    JOIN public.ordenes_compra oc ON oc.id = d.orden_compra_id
    WHERE oc.tenant_id = p_tenant_id
      AND COALESCE(oc.estado, 'Pendiente') IN ('Pendiente', 'Enviada', 'Parcial')
      AND COALESCE(d.estado_linea, 'pendiente') IN ('pendiente', 'parcial')
      AND d.producto_id IS NOT NULL
  )
  SELECT
    p.id::text,
    format('%s sin existencia y sin pedir', COALESCE(p.codigo, '?')),
    format('%s — vendio %s und. en 60 dias (RD$%s) y esta en cero. No aparece en ninguna orden%s.',
           left(COALESCE(p.descripcion, ''), 48),
           round(v.und, 0),
           to_char(round(v.fact, 0), 'FM999,999,999'),
           CASE WHEN pr.nombre IS NULL THEN ', y ademas no tiene suplidor asignado'
                ELSE format('. Suplidor: %s', pr.nombre) END),
    round(v.fact, 2),
    jsonb_build_object(
      'producto_id', p.id, 'codigo', p.codigo, 'descripcion', p.descripcion,
      'und_60d', v.und, 'facturado_60d', round(v.fact, 2),
      'suplidor_id', p.suplidor_id, 'suplidor', pr.nombre)
  FROM public.productos p
  JOIN vend v ON v.producto_id = p.id
  LEFT JOIN public.proveedores pr ON pr.id = p.suplidor_id
  WHERE p.tenant_id = p_tenant_id
    AND COALESCE(p.activo, true)
    AND NOT COALESCE(p.solo_por_encargo, false)
    AND public.get_stock_actual(p.id) <= 0
    AND NOT public._pieza_lenta(p.id)
    AND NOT public._cubierta_por_equivalente(p.id)
    AND NOT EXISTS (SELECT 1 FROM en_orden e WHERE e.producto_id = p.id)
    AND EXISTS (SELECT 1 FROM public.inventario_movimientos im
                 WHERE im.producto_id = p.id AND im.tipo::text = 'ENTRADA')
  ORDER BY v.fact DESC;
$function$;

CREATE OR REPLACE FUNCTION public.centinela_orden_automatica_muda(p_tenant_id uuid)
 RETURNS TABLE(huella text, titulo text, detalle text, monto numeric, datos jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH activos AS (
    -- Solo suplidores con los que se trabaja de verdad. Preguntarle al
    -- calculo por uno al que no se le compra desde hace un ano no dice
    -- nada del sistema.
    SELECT DISTINCT c.suplidor_id AS sid
    FROM public.compras c
    WHERE c.tenant_id = p_tenant_id
      AND c.fecha >= now() - interval '120 days'
      AND c.suplidor_id IS NOT NULL
  ),
  en_orden AS (
    SELECT DISTINCT d.producto_id AS pid
    FROM public.ordenes_compra_detalle d
    JOIN public.ordenes_compra oc ON oc.id = d.orden_compra_id
    WHERE oc.tenant_id = p_tenant_id
      AND COALESCE(oc.estado, 'Pendiente') IN ('Pendiente', 'Enviada', 'Parcial')
      AND COALESCE(d.estado_linea, 'pendiente') IN ('pendiente', 'parcial')
      AND d.producto_id IS NOT NULL
  ),
  duelen AS (
    SELECT p.suplidor_id AS sid, p.id AS pid, p.codigo
    FROM public.productos p
    WHERE p.tenant_id = p_tenant_id
      AND COALESCE(p.activo, true)
      AND p.suplidor_id IS NOT NULL
      -- Solo por encargo: el calculo no la propone a proposito, no es el bug.
      AND NOT COALESCE(p.solo_por_encargo, false)
      AND public.get_stock_actual(p.id) <= 0
      AND NOT public._cubierta_por_equivalente(p.id)
      AND NOT EXISTS (SELECT 1 FROM en_orden e WHERE e.pid = p.id)
      AND EXISTS (SELECT 1 FROM public.facturas_detalle fd
                  JOIN public.facturas f ON f.id = fd.factura_id
                  WHERE fd.producto_id = p.id AND f.fecha >= now() - interval '90 days')
  ),
  juicio AS (
    SELECT d.sid, count(*) AS duelen,
           count(*) FILTER (WHERE NOT EXISTS (
             SELECT 1 FROM public.get_productos_para_orden_automatica(d.sid) g
             WHERE g.id = d.pid)) AS invisibles,
           (array_agg(d.codigo) FILTER (WHERE NOT EXISTS (
             SELECT 1 FROM public.get_productos_para_orden_automatica(d.sid) g
             WHERE g.id = d.pid)))[1:8] AS codigos
    FROM duelen d
    JOIN activos a ON a.sid = d.sid
    GROUP BY d.sid
  )
  SELECT
    j.sid::text,
    format('La orden automatica no esta proponiendo %s pieza(s) de %s', j.invisibles, pr.nombre),
    format('%s de %s producto(s) suyos estan en cero, se vendieron en los ultimos 90 dias, no estan en ninguna orden — y aun asi el calculo de reposicion no los propone: %s. Esto es el bug del cilindro: no es que falte la pieza, es que el sistema no la esta pidiendo.',
           j.invisibles, j.duelen, array_to_string(j.codigos, ', ')),
    NULL::numeric,
    jsonb_build_object('suplidor_id', j.sid, 'suplidor', pr.nombre,
                       'agotados_con_venta', j.duelen, 'invisibles', j.invisibles,
                       'codigos', to_jsonb(j.codigos))
  FROM juicio j
  JOIN public.proveedores pr ON pr.id = j.sid
  WHERE j.invisibles > 0
  ORDER BY j.invisibles DESC;
$function$;

-- 13. Las sugerencias de equivalentes de cada noche, para TODAS las empresas.
CREATE OR REPLACE FUNCTION public.cron_sugerencias_equivalentes()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  r      RECORD;
  res    JSONB;
  total  JSONB := '[]'::jsonb;
BEGIN
  FOR r IN
    SELECT t.id, t.nombre
    FROM public.tenants t
    WHERE EXISTS (SELECT 1 FROM public.productos p
                   WHERE p.tenant_id = t.id AND p.activo LIMIT 1)
      -- Las empresas VIEJAS son catalogo congelado de solo consulta: ahi no se
      -- compra nada, asi que agrupar equivalentes no le sirve a nadie.
      AND NOT EXISTS (SELECT 1 FROM public.config_empresa c
                       WHERE c.tenant_id = t.id AND c.solo_consulta)
  LOOP
    BEGIN
      -- Las tablas temporales duran toda la transaccion: sin borrarlas, la
      -- segunda empresa en adelante fallaba callada (desde octubre).
      DROP TABLE IF EXISTS pg_temp._eq_tok, pg_temp._eq_clave, pg_temp._eq_par,
        pg_temp._eq_lider, pg_temp._eq_bi, pg_temp._eq_malo;
      res := public.recalcular_sugerencias_equivalentes(r.id);
      total := total || jsonb_build_object('empresa', r.nombre, 'resultado', res);
    EXCEPTION WHEN OTHERS THEN
      -- Que una empresa falle no puede dejar a las demas sin recalcular.
      total := total || jsonb_build_object('empresa', r.nombre, 'error', SQLERRM);
    END;
  END LOOP;
  RETURN total;
END;
$function$;

-- 14. Piezas parecidas, sin grupo, con existencia: avisa, no decide.
CREATE OR REPLACE FUNCTION public._numeros_de(p_texto text)
 RETURNS text[]
 LANGUAGE sql IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(array_agg(DISTINCT x.m[1] ORDER BY x.m[1]), '{}')
  FROM regexp_matches(COALESCE(p_texto, ''), '([0-9]+)', 'g') AS x(m);
$function$;

CREATE OR REPLACE FUNCTION public._lados_de(p_texto text, p_tenant uuid)
 RETURNS text[]
 LANGUAGE sql STABLE
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(array_agg(DISTINCT o.familia || ':' || o.lado ORDER BY o.familia || ':' || o.lado), '{}')
  FROM public.equivalencia_opuestos o
  WHERE (o.tenant_id IS NULL OR o.tenant_id = p_tenant)
    AND upper(o.palabra) = ANY (regexp_split_to_array(upper(public._sin_tildes(p_texto)), '[^A-Z0-9]+'));
$function$;

CREATE OR REPLACE FUNCTION public.piezas_parecidas_con_existencia(p_ids uuid[])
 RETURNS TABLE(producto_id uuid, parecida_id uuid, parecida_codigo text, parecida_descripcion text, parecida_existencia numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT a.id, q.id, q.codigo::text, q.descripcion::text, q.stock
  FROM public.productos a
  CROSS JOIN LATERAL (
    SELECT b.id, b.codigo, b.descripcion, s.stock
    FROM public.productos b
    CROSS JOIN LATERAL (SELECT public.get_stock_actual(b.id) AS stock) s
    WHERE b.descripcion % a.descripcion AND similarity(b.descripcion, a.descripcion) >= 0.7
      AND b.tenant_id = a.tenant_id AND b.id <> a.id AND COALESCE(b.activo, true)
      -- Otra medida, otro color u otro lado: no es la misma pieza.
      AND public._numeros_de(b.descripcion) = public._numeros_de(a.descripcion)
      AND public._eq_colores(b.descripcion, b.tenant_id) IS NOT DISTINCT FROM public._eq_colores(a.descripcion, a.tenant_id)
      AND public._lados_de(b.descripcion, b.tenant_id) = public._lados_de(a.descripcion, a.tenant_id)
      AND NOT EXISTS (SELECT 1 FROM public.producto_grupo_rechazos r
                       WHERE r.tenant_id = a.tenant_id
                         AND ((r.producto_a = a.id AND r.producto_b = b.id) OR (r.producto_a = b.id AND r.producto_b = a.id)))
      AND s.stock > 0
    ORDER BY similarity(b.descripcion, a.descripcion) DESC, s.stock DESC, b.id
    LIMIT 1) q
  WHERE a.id = ANY (p_ids) AND a.tenant_id = public.get_user_tenant()
    AND NOT EXISTS (SELECT 1 FROM public.producto_grupo_miembros m WHERE m.producto_id = a.id);
$function$;
REVOKE ALL ON FUNCTION public.piezas_parecidas_con_existencia(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.piezas_parecidas_con_existencia(uuid[]) TO authenticated, service_role;

-- "Es la misma" las agrupa; "Es distinta" se recuerda y no se vuelve a preguntar.
CREATE OR REPLACE FUNCTION public.decidir_pieza_parecida(p_a uuid, p_b uuid, p_misma boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant();
  v_ga uuid; v_gb uuid; v_grupo uuid; v_nombre text;
BEGIN
  IF v_tenant IS NULL OR p_a = p_b OR p_misma IS NULL
     OR (SELECT count(*) FROM public.productos WHERE id IN (p_a, p_b) AND tenant_id = v_tenant) <> 2 THEN
    RAISE EXCEPTION 'Esas piezas no son de esta empresa.' USING ERRCODE = '42501';
  END IF;

  IF NOT p_misma THEN
    INSERT INTO public.producto_grupo_rechazos (tenant_id, producto_a, producto_b, motivo, created_by)
    VALUES (v_tenant, LEAST(p_a::text, p_b::text)::uuid, GREATEST(p_a::text, p_b::text)::uuid, 'es distinta (orden de compra)', auth.uid())
    ON CONFLICT DO NOTHING;
    RETURN jsonb_build_object('ok', true, 'misma', false);
  END IF;

  SELECT grupo_id INTO v_ga FROM public.producto_grupo_miembros WHERE producto_id = p_a;
  SELECT grupo_id INTO v_gb FROM public.producto_grupo_miembros WHERE producto_id = p_b;
  IF v_ga IS NOT NULL AND v_gb IS NOT NULL AND v_ga <> v_gb THEN
    RAISE EXCEPTION 'Cada pieza ya esta en un grupo distinto: unelos en Equivalentes.';
  END IF;
  v_grupo := COALESCE(v_ga, v_gb);
  IF v_grupo IS NULL THEN
    SELECT left('EQ ' || string_agg(codigo, ' + ' ORDER BY codigo), 60) INTO v_nombre
      FROM public.productos WHERE id IN (p_a, p_b);
    INSERT INTO public.producto_grupos (tenant_id, nombre, descripcion)
    VALUES (v_tenant, v_nombre, 'Confirmado desde Orden de Compra')
    RETURNING id INTO v_grupo;
  END IF;
  INSERT INTO public.producto_grupo_miembros (grupo_id, producto_id, prioridad)
  VALUES (v_grupo, p_a, 2), (v_grupo, p_b, 2)
  ON CONFLICT (producto_id) DO NOTHING;
  IF public.grupo_mezcla_colores(v_grupo) THEN
    UPDATE public.producto_grupos SET combina_stock = false, updated_at = now() WHERE id = v_grupo AND combina_stock;
  END IF;
  PERFORM public._elegir_preferido_por_ventas(v_grupo);
  RETURN jsonb_build_object('ok', true, 'misma', true, 'grupo_id', v_grupo,
    'combina_stock', (SELECT combina_stock FROM public.producto_grupos WHERE id = v_grupo));
END $function$;
REVOKE ALL ON FUNCTION public.decidir_pieza_parecida(uuid, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decidir_pieza_parecida(uuid, uuid, boolean) TO authenticated, service_role;

SELECT public.registrar_migracion('sql/orden_compra_regla_unica.sql');
