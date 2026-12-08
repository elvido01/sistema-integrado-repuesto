-- ============================================================
-- ventas_de_la_hermana.sql (08/12/2026)
-- ------------------------------------------------------------
-- Decisión del dueño: las métricas de REPUESTOS MORLA #1 llegan a REPUESTOS
-- MORLA (Morla compra por las dos: compra_por_hermana). Primera parte: el
-- Inicio (Ventas del Día y la meta de ventas del mes).
--
-- get_ventas_de_la_hermana(p_desde): las ventas de la hermana para la empresa
-- de la sesión, SOLO si esa empresa compra por su hermana y la hermana apunta
-- de vuelta. Si no, NULL (las demás empresas no cambian). Solo sumas, nada de
-- facturas ni clientes. La caja, los gastos y el flujo NO se suman: el dinero
-- es de cada empresa.
--   hoy      = ventas de hoy (día RD), como get_stats_dashboard.
--   periodo  = ventas desde p_desde hasta hoy (el inicio que usa la meta de
--              ventas del Inicio; sin p_desde, el 1ro del mes), como
--              get_flujo_neto_dashboard.
--   semana   = desde el lunes, como get_sales_quality.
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

  RETURN jsonb_build_object(
    'empresa',     v_nombre,
    'hoy',         ROUND(v_dia, 2),
    'hoy_cant',    v_dia_n,
    'desde',       v_desde,
    'periodo',     ROUND(v_periodo, 2),
    'periodo_cant', v_periodo_n,
    'semana',      ROUND(v_semana, 2)
  );
END
$function$;
REVOKE ALL ON FUNCTION public.get_ventas_de_la_hermana(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_ventas_de_la_hermana(date) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

DO $$ BEGIN
  IF to_regprocedure('public.registrar_migracion(text)') IS NOT NULL THEN
    PERFORM public.registrar_migracion('ventas_de_la_hermana.sql');
  END IF;
END $$;
