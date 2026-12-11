-- ============================================================
-- ventas_de_la_hermana_contado_dias.sql (11/12/2026)
-- ------------------------------------------------------------
-- Pedido del dueño: la TARJETA del flujo de REPUESTOS MORLA tambien suma las
-- ventas de contado de REPUESTOS MORLA #1 (flujo, hoy, promedio, comparacion
-- y grafica). Se agrega 'contado_dias': [{fecha, monto}] por dia RD desde el
-- 1ro de hace dos meses hasta hoy (cubre el cambio de mes a medianoche), misma regla que ingreso_venta_contado de
-- get_flujo_neto_dashboard. Lo demas no cambia.
-- ============================================================

CREATE OR REPLACE FUNCTION public.get_ventas_de_la_hermana(p_desde date DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant  uuid := public.get_user_tenant();
  v_hermana uuid;
  v_nombre  text;
  v_hoy     date := (now() AT TIME ZONE 'America/Santo_Domingo')::date;
  v_ini     timestamptz;
  v_desde   date;
  v_lunes   date;
  v_dia     numeric := 0;  v_dia_n int := 0;
  v_periodo numeric := 0;  v_periodo_n int := 0;
  v_semana  numeric := 0;
  v_contado numeric := 0;
  v_dias    jsonb := '[]'::jsonb;
BEGIN
  IF v_tenant IS NULL OR auth.uid() IS NULL THEN RETURN NULL; END IF;

  SELECT c.inventario_compartido_con INTO v_hermana
  FROM public.config_empresa c
  WHERE c.tenant_id = v_tenant AND COALESCE(c.compra_por_hermana, false);
  IF v_hermana IS NULL THEN RETURN NULL; END IF;

  SELECT h.nombre INTO v_nombre
  FROM public.config_empresa h
  WHERE h.tenant_id = v_hermana AND h.inventario_compartido_con = v_tenant
    AND NOT COALESCE(h.compra_por_hermana, false);
  IF NOT FOUND THEN RETURN NULL; END IF;

  v_ini   := v_hoy::timestamp AT TIME ZONE 'America/Santo_Domingo';
  -- Nunca más de un año atrás ni en el futuro.
  v_desde := LEAST(v_hoy, GREATEST(COALESCE(p_desde, date_trunc('month', v_hoy)::date), v_hoy - 366));
  v_lunes := date_trunc('week', v_hoy)::date;

  SELECT COUNT(*), COALESCE(SUM(f.total), 0) INTO v_dia_n, v_dia
  FROM public.facturas f
  WHERE f.tenant_id = v_hermana
    AND f.fecha >= v_ini AND f.fecha < v_ini + interval '1 day'
    AND upper(COALESCE(f.estado, '')) <> 'ANULADA';

  SELECT COUNT(*), COALESCE(SUM(f.total), 0) INTO v_periodo_n, v_periodo
  FROM public.facturas f
  WHERE f.tenant_id = v_hermana
    AND f.fecha >= (v_desde::timestamp AT TIME ZONE 'America/Santo_Domingo')
    AND f.fecha <  v_ini + interval '1 day'
    AND upper(COALESCE(f.estado, '')) <> 'ANULADA';

  SELECT COALESCE(SUM(f.total), 0) INTO v_semana
  FROM public.facturas f
  WHERE f.tenant_id = v_hermana
    AND f.fecha >= (v_lunes::timestamp AT TIME ZONE 'America/Santo_Domingo')
    AND f.fecha <  v_ini + interval '1 day'
    AND upper(COALESCE(f.estado, '')) <> 'ANULADA';

  -- Ventas de contado de la hermana, con la regla de get_flujo_neto_dashboard.
  SELECT COALESCE(SUM(f.total - COALESCE(f.retenido_no_cobrado, 0)), 0) INTO v_contado
  FROM public.facturas f
  WHERE f.tenant_id = v_hermana
    AND (f.fecha AT TIME ZONE 'America/Santo_Domingo')::date >= v_desde
    AND (f.fecha AT TIME ZONE 'America/Santo_Domingo')::date <= v_hoy
    AND f.forma_pago ILIKE 'contado'
    AND upper(COALESCE(f.estado, '')) <> 'ANULADA';

  -- Por dia, desde el 1ro de hace dos meses (grafica y comparacion; cubre la medianoche de fin de mes).
  SELECT COALESCE(jsonb_agg(jsonb_build_object('fecha', x.dia, 'monto', ROUND(x.m, 2)) ORDER BY x.dia), '[]'::jsonb)
    INTO v_dias
  FROM (
    SELECT (f.fecha AT TIME ZONE 'America/Santo_Domingo')::date AS dia,
           SUM(f.total - COALESCE(f.retenido_no_cobrado, 0)) AS m
    FROM public.facturas f
    WHERE f.tenant_id = v_hermana
      AND (f.fecha AT TIME ZONE 'America/Santo_Domingo')::date >= (date_trunc('month', v_hoy) - interval '2 month')::date
      AND (f.fecha AT TIME ZONE 'America/Santo_Domingo')::date <= v_hoy
      AND f.forma_pago ILIKE 'contado'
      AND upper(COALESCE(f.estado, '')) <> 'ANULADA'
    GROUP BY 1
  ) x;

  RETURN jsonb_build_object(
    'empresa',     v_nombre,
    'hoy',         ROUND(v_dia, 2),
    'hoy_cant',    v_dia_n,
    'desde',       v_desde,
    'periodo',     ROUND(v_periodo, 2),
    'periodo_cant', v_periodo_n,
    'semana',      ROUND(v_semana, 2),
    'contado',     ROUND(v_contado, 2),
    'contado_dias', v_dias
  );
END
$function$;
REVOKE ALL ON FUNCTION public.get_ventas_de_la_hermana(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_ventas_de_la_hermana(date) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

DO $$ BEGIN
  IF to_regprocedure('public.registrar_migracion(text)') IS NOT NULL THEN
    PERFORM public.registrar_migracion('ventas_de_la_hermana_contado_dias.sql');
  END IF;
END $$;
