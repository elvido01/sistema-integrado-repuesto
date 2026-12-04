-- =====================================================================
-- RESUMEN DE CARTERA: PRÉSTAMOS A INTERÉS (04/12/2026)
-- =====================================================================
-- El dueño: "la cartera está confundiendo el capital con el interés".
-- PT-0000021 (63,500 al 10% mensual, a vencimiento) salía con capital 1,763.89
-- e interés 61,736.11, y "Al día" con el interés de noviembre vencido.
--   1. Préstamo a interés: el capital es su cuota de capital entera (antes:
--      capital ÷ cuotas, una regla para los migrados del SiiF).
--   2. El interés que debe sale con la MISMA regla del recibo
--      (get_prestamos_cliente): misma ancla y misma base (30 o 365).
--   3. Atraso: cuenta desde el interés más viejo sin pagar (29/11 → 5 días).
--   4. La base (30 o 365) es la del préstamo para TODOS, como el recibo (antes la
--      cartera usaba 365 fijo: PT-0000002 salía 271.68 y el recibo 275.45).
-- Solo lectura: no cambia lo que se cobra ni la mora. También la usa
-- gestion_cartera_resumen (Gestión Empresarial): sus totales se corrigen igual.
-- Tomado de prod (get_resumen_cartera_financiera).
-- =====================================================================

CREATE OR REPLACE FUNCTION public.get_resumen_cartera_financiera(p_busqueda text DEFAULT NULL::text, p_tipo text DEFAULT NULL::text, p_atraso text DEFAULT 'todos'::text, p_desde date DEFAULT NULL::date, p_hasta date DEFAULT NULL::date)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant   uuid := public.get_user_tenant();
  v_today    date := (now() AT TIME ZONE 'America/Santo_Domingo')::date;
  v_emp_mora numeric := 0;
  v_result   json;
BEGIN
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'No se pudo determinar el tenant'; END IF;

  SELECT COALESCE(mora_pct_default, 0) INTO v_emp_mora
  FROM public.config_empresa WHERE tenant_id = v_tenant LIMIT 1;
  v_emp_mora := COALESCE(v_emp_mora, 0);

  WITH pf AS (  -- préstamos activos que pasan el filtro de préstamo/cliente
    SELECT p.id, p.numero, p.tipo, p.fecha_inicio, p.tasa_interes,
           p.monto_capital, p.plazo_cuotas,
           COALESCE(p.es_solo_interes, false) AS solo, p.base_interes_dias, p.interes_cobrado_hasta, p.frecuencia,
           COALESCE(p.mora_pct, 0) AS prestamo_mora, p.cliente_id,
           c.nombre AS cliente_nombre, c.codigo AS cliente_codigo,
           COALESCE(c.generar_mora, true) AS genmora,
           COALESCE(c.mora_pct, 0) AS cli_mora
    FROM public.prestamos p
    JOIN public.clientes c ON c.id = p.cliente_id AND c.tenant_id = v_tenant
    WHERE p.tenant_id = v_tenant
      AND p.estado = 'activo'
      AND (p_tipo IS NULL OR p_tipo = '' OR p_tipo = 'todos' OR p.tipo = p_tipo)
      AND (p_desde IS NULL OR p.fecha_inicio >= p_desde)
      AND (p_hasta IS NULL OR p.fecha_inicio <= p_hasta)
      AND (p_busqueda IS NULL OR p_busqueda = ''
           OR c.nombre  ILIKE '%' || p_busqueda || '%'
           OR c.codigo  ILIKE '%' || p_busqueda || '%'
           OR p.numero  ILIKE '%' || p_busqueda || '%')
  ),
  pflag AS (  -- ¿el préstamo separa el interés en ALGUNA cuota?
    SELECT pf.id AS prestamo_id, bool_or(q.interes > 0) AS tiene_interes
    FROM pf
    JOIN public.prestamo_cuotas q ON q.prestamo_id = pf.id AND q.tenant_id = v_tenant
    GROUP BY pf.id
  ),
  cu AS (  -- cuotas NO pagadas de esos préstamos
    SELECT pf.id AS prestamo_id, pf.numero, pf.tipo, pf.fecha_inicio,
           pf.cliente_id, pf.cliente_nombre, pf.cliente_codigo, pf.genmora,
           pf.monto_capital, pf.plazo_cuotas, pf.solo,
           q.capital, q.interes, q.mora_pagada, q.fecha_vencimiento,
           GREATEST(q.capital - q.capital_pagado, 0) AS cap_raw,
           GREATEST(q.interes - q.interes_pagado, 0) AS int_raw,
           GREATEST(0, (v_today - q.fecha_vencimiento))::int AS dias_atraso,
           CASE WHEN pf.cli_mora > 0 THEN pf.cli_mora
                WHEN pf.prestamo_mora > 0 THEN pf.prestamo_mora
                ELSE v_emp_mora END AS tasa_mora
    FROM pf
    JOIN public.prestamo_cuotas q ON q.prestamo_id = pf.id AND q.tenant_id = v_tenant
    WHERE COALESCE(q.estado, 'pendiente') <> 'pagada'
  ),
  cu2 AS (
    SELECT c.prestamo_id, c.numero, c.tipo, c.fecha_inicio,
           c.cliente_id, c.cliente_nombre, c.cliente_codigo,
           c.fecha_vencimiento, c.dias_atraso,
           (c.cap_raw + c.int_raw) AS pend,
           CASE
             -- (04/12/2026) Préstamo a interés: la única cuota sin pagar ES el capital.
             -- La fórmula de abajo (capital ÷ cuotas) es para los migrados del SiiF que
             -- mezclaban capital e interés; aquí dejaba 63,500 en 1,763.89.
             WHEN c.solo OR lf.tiene_interes THEN c.cap_raw
             WHEN COALESCE(c.monto_capital, 0) > 0 AND COALESCE(c.plazo_cuotas, 0) > 0
                  AND (c.capital + c.interes) > 0
               THEN round((c.cap_raw + c.int_raw)
                          * LEAST(c.capital, round(c.monto_capital / c.plazo_cuotas, 2))
                          / (c.capital + c.interes), 2)
             ELSE c.cap_raw
           END AS capital_pend,
           CASE WHEN c.genmora THEN
             GREATEST(round((c.cap_raw + c.int_raw) * (c.tasa_mora * 12.0 / 100.0)
                            * c.dias_atraso / 365.0, 2) - c.mora_pagada, 0)
           ELSE 0 END AS mora_pend
    FROM cu c
    JOIN pflag lf ON lf.prestamo_id = c.prestamo_id
  ),
  ic AS (  -- base del interés corriente por préstamo (todas las cuotas)
    SELECT pf.id AS prestamo_id,
           SUM(GREATEST(q.capital - q.capital_pagado, 0)) AS cap_base,
           -- Igual que get_prestamos_cliente: en los préstamos a interés el ancla es
           -- lo último cobrado (cuota de interés o interes_cobrado_hasta) o el inicio.
           CASE WHEN pf.solo
                THEN GREATEST(MAX(q.fecha_vencimiento) FILTER (WHERE q.interes > 0),
                              COALESCE(pf.interes_cobrado_hasta, pf.fecha_inicio),
                              pf.fecha_inicio)
                ELSE MAX(q.fecha_vencimiento) FILTER (WHERE q.interes > 0)
           END AS ult_int_venc,
           MAX(pf.tasa_interes) AS tasa,
           MAX(COALESCE(pf.base_interes_dias, 365)) AS base_dias,
           pf.solo, pf.frecuencia
    FROM pf
    JOIN public.prestamo_cuotas q ON q.prestamo_id = pf.id AND q.tenant_id = v_tenant
    GROUP BY pf.id, pf.solo, pf.interes_cobrado_hasta, pf.fecha_inicio, pf.frecuencia
  ),
  ic3 AS (
    -- Préstamo a interés: cada período cumplido desde el ancla es un interés que
    -- ya venció (29/10 → 29/11). El atraso cuenta desde el más viejo, con la
    -- frecuencia del préstamo, igual que interes_atrasado_prestamos (Gestión de
    -- Cobro). Sin interés que cobrar, no hay atraso.
    SELECT prestamo_id, int_corr,
      CASE WHEN solo AND int_corr > 0 THEN GREATEST(0, v_today - vence1) ELSE 0 END AS atraso_int,
      CASE WHEN solo AND int_corr > 0 AND vence1 < v_today THEN
        CASE WHEN dias_periodo IS NULL   -- mensual: meses cumplidos antes de hoy
             THEN n_meses - CASE WHEN v_today = (ult_int_venc + make_interval(months => n_meses))::date THEN 1 ELSE 0 END
             ELSE ceil((v_today - ult_int_venc)::numeric / dias_periodo)::int - 1
        END
      ELSE 0 END AS meses_venc
    FROM (
      SELECT prestamo_id, solo, ult_int_venc, n_meses, dias_periodo,
        public.interes_corriente(cap_base, tasa, ult_int_venc, v_today, base_dias, v_tenant) AS int_corr,
        (ult_int_venc + CASE frecuencia
                          WHEN 'diario'    THEN interval '1 day'
                          WHEN 'semanal'   THEN interval '7 days'
                          WHEN 'quincenal' THEN interval '15 days'
                          ELSE interval '1 month' END)::date AS vence1
      FROM (
        SELECT prestamo_id, cap_base, ult_int_venc, tasa, base_dias, solo, frecuencia,
          (date_part('year',  age(v_today, ult_int_venc)) * 12
           + date_part('month', age(v_today, ult_int_venc)))::int AS n_meses,
          CASE frecuencia WHEN 'diario' THEN 1 WHEN 'semanal' THEN 7 WHEN 'quincenal' THEN 15 END AS dias_periodo
        FROM ic
        WHERE ult_int_venc IS NOT NULL AND cap_base > 0 AND ult_int_venc < v_today
      ) z
    ) z2
  ),
  por_prestamo AS (  -- una fila por préstamo (cliente_id va en el GROUP BY:
                     -- depende del préstamo, no altera el agrupamiento)
    SELECT c.prestamo_id,
           c.cliente_id,
           MAX(c.numero)          AS numero,
           MAX(c.tipo)            AS tipo,
           MAX(c.fecha_inicio)    AS fecha_inicio,
           MAX(c.cliente_nombre)  AS cliente_nombre,
           MAX(c.cliente_codigo)  AS cliente_codigo,
           SUM(c.capital_pend)    AS capital_pend,
           SUM(c.pend - c.capital_pend) + COALESCE(MAX(i.int_corr), 0) AS interes_pend,
           SUM(c.mora_pend)       AS mora_pend,
           GREATEST(MAX(c.dias_atraso), COALESCE(MAX(i.atraso_int), 0)) AS dias_atraso,
           COUNT(*) FILTER (WHERE c.fecha_vencimiento < v_today) + COALESCE(MAX(i.meses_venc), 0) AS cuotas_vencidas
    FROM cu2 c
    LEFT JOIN ic3 i ON i.prestamo_id = c.prestamo_id
    GROUP BY c.prestamo_id, c.cliente_id
  ),
  filtrado AS (
    SELECT * FROM por_prestamo
    WHERE (p_atraso IS NULL OR p_atraso = 'todos'
           OR (p_atraso = 'al_dia'   AND dias_atraso = 0)
           OR (p_atraso = 'vencidos' AND cuotas_vencidas > 0)
           OR (p_atraso = 'con_mora' AND mora_pend > 0))
  )
  SELECT json_build_object(
    'capital_colocado',   COALESCE(SUM(capital_pend), 0),
    'interes_por_cobrar', COALESCE(SUM(interes_pend), 0),
    'mora_pendiente',     COALESCE(SUM(mora_pend), 0),
    'total_cxc',          COALESCE(SUM(capital_pend + interes_pend + mora_pend), 0),
    'prestamos_activos',  COUNT(*),
    'generado',           v_today,
    'prestamos', COALESCE(json_agg(json_build_object(
        'prestamo_id',     prestamo_id,
        'cliente_id',      cliente_id,
        'numero',          numero,
        'tipo',            tipo,
        'cliente',         cliente_nombre,
        'codigo',          cliente_codigo,
        'fecha_inicio',    fecha_inicio,
        'capital',         capital_pend,
        'interes',         interes_pend,
        'mora',            mora_pend,
        'total',           capital_pend + interes_pend + mora_pend,
        'dias_atraso',     dias_atraso,
        'cuotas_vencidas', cuotas_vencidas
      ) ORDER BY (capital_pend + interes_pend + mora_pend) DESC), '[]'::json)
  ) INTO v_result
  FROM filtrado;

  RETURN v_result;
END;
$function$;

NOTIFY pgrst, 'reload schema';

SELECT public.registrar_migracion('cartera_prestamos_a_interes.sql');
