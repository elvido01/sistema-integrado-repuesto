-- =====================================================================
-- RECIBO: UN INTERÉS POR MES, EL MÁS VIEJO PRIMERO (04/12/2026)
-- =====================================================================
-- El dueño (PT-0000021, Manuel, corte los 29): el recibo juntaba en una línea
-- ">>INTERES<<" de hoy los 6,350 de noviembre (vencidos el 29/11) y los 5 días
-- de diciembre. "Debería estar un mes de 6,350 y otra línea con el interés de
-- los 5 días que sigue acumulándose hasta la fecha de corte."
-- Regla del dueño: la compañía decide cuánto recibe; el abono NO va al capital
-- con interés pendiente, y el interés que se rebaja es el MÁS VIEJO.
--   1. get_prestamos_cliente: en los préstamos a interés, una línea por mes con
--      su fecha + los días corridos. Suma idéntica a la de antes.
--   2. registrar_pago_prestamo y registrar_nota_credito_prestamo: cada mes se
--      guarda con SU fecha (un abono parcial deja lo que falta con la fecha de su
--      mes). El pago exige el interés más viejo primero y no deja abonar capital
--      mientras quede interés vencido (antes solo miraba el de hoy).
-- FINANCIAMIENTO ABIERTO (decisión del dueño, 04/12): el mes cuenta desde el
-- último interés cobrado, igual que Gestión de Cobro (interes_atrasado_prestamos:
-- último interés + 1 mes, moroso a los 3 días) y la cartera. Pagar los días
-- corridos reinicia el mes, como siempre.
-- Un mes abonado A MEDIAS se junta con el interés que viene detrás (hasta hoy) y
-- se guarda con la FECHA DEL PAGO, como siempre: lo que falta queda con esa
-- fecha (3 días antes de salir moroso) y los días corridos no se pierden.
-- MORA DEL INTERÉS (el dueño, 04/12: "agrégale la mora, que se le pueda quitar
-- y poner"): cada mes vencido genera mora con la MISMA fórmula y tasa que las
-- cuotas (tasa del cliente → del préstamo → de la empresa; días desde su
-- vencimiento). Se quita y se pone con el switch "Genera mora" del cliente en el
-- Recibo (clientes.generar_mora), igual que la de las cuotas. Los días corridos
-- no generan mora (todavía no vencen). La cartera suma la misma mora.
-- La mora de un mes se cobra APARTE en una cuota de registro con la fecha del
-- mes (capital 0, interés 0, pagada): no mueve el ancla ni es deuda, y la mora
-- del mes descuenta lo pagado ahí (si se anula el pago, vuelve). Así se puede
-- cobrar o perdonar (NC) solo la mora. El interés de un mes exige su mora
-- cubierta, y un abono a medias exige la de los meses que se juntan: la mora
-- nunca se pierde sin cobrarla o apagar el switch.
-- Una nota de crédito tampoco puede saltarse un interés más viejo.
-- Vale para todas las financieras (las funciones no miran la empresa).
-- Tomado de prod (get_prestamos_cliente, registrar_pago_prestamo,
-- registrar_nota_credito_prestamo).
-- =====================================================================

CREATE OR REPLACE FUNCTION public.get_prestamos_cliente(p_cliente_id uuid)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant   uuid := public.get_user_tenant();
  v_today    date := (now() AT TIME ZONE 'America/Santo_Domingo')::date;
  v_genmora  boolean := true;
  v_cli_mora numeric := 0;
  v_emp_mora numeric := 0;
  v_dias_reales boolean := false;
  v_result   json;
  v_cargos   json;
  v_cargos_pend numeric := 0;
BEGIN
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'No se pudo determinar el tenant'; END IF;

  -- La mora se rige por el CLIENTE (cotejo + tasa) en tiempo real.
  SELECT COALESCE(generar_mora, true), COALESCE(mora_pct, 0)
    INTO v_genmora, v_cli_mora
  FROM public.clientes WHERE id = p_cliente_id AND tenant_id = v_tenant;
  v_genmora  := COALESCE(v_genmora, true);
  v_cli_mora := COALESCE(v_cli_mora, 0);

  -- Tasa default de la empresa (fallback cuando cliente y prestamo estan en 0)
  SELECT COALESCE(mora_pct_default, 0), COALESCE(interes_dias_reales, false) INTO v_emp_mora, v_dias_reales
  FROM public.config_empresa WHERE tenant_id = v_tenant LIMIT 1;
  v_emp_mora := COALESCE(v_emp_mora, 0);
  v_dias_reales := COALESCE(v_dias_reales, false);

  -- NOTA: aqui se buscaba el ultimo pago del cliente (en CUALQUIER prestamo)
  -- para usarlo de ancla del interes corriente. Por eso un pago a un prestamo
  -- borraba el interes de otro. Ya no se consulta: el ancla es
  -- prestamos.interes_cobrado_hasta, que solo avanza cuando el interes se
  -- cobra o se rebaja por nota de credito. Esta funcion ya no lee la tabla de
  -- pagos, y la verificacion del final lo comprueba.

  -- Cargos manuales pendientes (Otras Transacciones)
  SELECT
    COALESCE(json_agg(json_build_object(
      'cargo_id',    id,
      'numero',      numero,
      'prestamo_id', prestamo_id,
      'fecha',       fecha,
      'creado',      created_at::date,
      'tipo',        tipo,
      'concepto',    concepto,
      'descripcion', descripcion,
      'monto',       monto,
      'pagado',      monto_pagado,
      'pendiente',   GREATEST(monto - monto_pagado, 0)
    ) ORDER BY fecha, numero), '[]'::json),
    COALESCE(SUM(GREATEST(monto - monto_pagado, 0)), 0)
  INTO v_cargos, v_cargos_pend
  FROM public.prestamo_cargos
  WHERE tenant_id = v_tenant
    AND cliente_id = p_cliente_id
    AND COALESCE(anulado, false) = false
    AND estado <> 'pagado'
    AND GREATEST(monto - monto_pagado, 0) > 0;

  WITH cu AS (
    SELECT
      q.id, q.prestamo_id, p.numero AS prestamo_numero, q.numero_cuota, p.plazo_cuotas,
      p.fecha_inicio,
      q.fecha_vencimiento,
      q.capital, q.interes, q.monto_cuota,
      q.capital_pagado, q.interes_pagado, q.mora_pagada,
      GREATEST(q.capital - q.capital_pagado, 0) AS capital_pend,
      -- El interes que quedo a medias en una cuota materializada sigue vivo
      -- aqui, con SU fecha. Es la regla: abonar 600 de 700 deja 100 pendientes.
      GREATEST(q.interes - q.interes_pagado, 0) AS interes_pend,
      GREATEST(0, (v_today - q.fecha_vencimiento))::int AS dias_atraso,
      -- (04/12/2026) mora de este mes ya cobrada aparte (cuota de registro)
      COALESCE(CASE WHEN q.capital = 0 AND q.interes > 0 THEN
        (SELECT SUM(z.mora_pagada) FROM public.prestamo_cuotas z
          WHERE z.tenant_id = v_tenant AND z.prestamo_id = q.prestamo_id AND z.id <> q.id
            AND z.capital = 0 AND z.interes = 0
            -- por MES, igual que las líneas (el día se corre en cortes 29-31)
            AND date_trunc('month', z.fecha_vencimiento) = date_trunc('month', q.fecha_vencimiento)) END, 0) AS mora_registro,
      CASE WHEN v_cli_mora > 0 THEN v_cli_mora
           WHEN COALESCE(p.mora_pct, 0) > 0 THEN p.mora_pct
           ELSE v_emp_mora END AS tasa_mora
    FROM public.prestamo_cuotas q
    JOIN public.prestamos p ON p.id = q.prestamo_id AND p.tenant_id = v_tenant
    WHERE q.tenant_id = v_tenant
      AND p.cliente_id = p_cliente_id
      AND p.estado = 'activo'
      AND COALESCE(q.estado, 'pendiente') <> 'pagada'
  ),
  cu2 AS (
    SELECT *,
      CASE WHEN v_genmora THEN
        GREATEST(
          round((capital_pend + interes_pend) * (tasa_mora * 12.0 / 100.0)
                * dias_atraso / 365.0, 2) - mora_pagada - mora_registro,
          0
        )
      ELSE 0 END AS mora_pend
    FROM cu
  ),
  ic AS (
    SELECT
      p.id AS prestamo_id, p.numero AS prestamo_numero, p.fecha_inicio,
      SUM(GREATEST(q.capital - q.capital_pagado, 0)) AS cap_base,
      -- El ancla es la MAS RECIENTE entre el interes ya materializado (lo cobro
      -- un recibo o lo rebajo una NC) y la fecha hasta donde esta cobrado.
      -- GREATEST y no COALESCE a proposito: si algun dia se REPONE un interes
      -- viejo como cuota (para devolver lo que se esfumo antes del arreglo),
      -- esa cuota lleva la fecha del dia en que se perdio. Con COALESCE esa
      -- fecha vieja ganaria, el reloj retrocederia y se le cobraria al cliente
      -- otra vez el tramo que se decidio congelar. GREATEST lo impide: la
      -- cuota repuesta se cobra, pero no reabre el pasado.
      -- (GREATEST ignora los NULL; devuelve NULL solo si todos lo son.)
      CASE WHEN p.es_solo_interes
           THEN GREATEST(MAX(q.fecha_vencimiento) FILTER (WHERE q.interes > 0),
                         COALESCE(p.interes_cobrado_hasta, p.fecha_inicio),
                         p.fecha_inicio)
           ELSE MAX(q.fecha_vencimiento) FILTER (WHERE q.interes > 0)
      END AS ult_int_venc,
      MAX(p.tasa_interes) AS tasa,
      -- 30 = mes comercial (prestamos nuevos) · 365 = como siempre (los viejos)
      MAX(COALESCE(p.base_interes_dias, 365)) AS base_dias,
      -- (04/12/2026) Líneas por mes: préstamos a interés MENSUALES. Los de otra
      -- frecuencia siguen con su línea >>INTERES<< (Gestión de Cobro los mide
      -- con su frecuencia).
      COALESCE(p.es_solo_interes, false)
        AND COALESCE(p.frecuencia, 'mensual') NOT IN ('diario', 'semanal', 'quincenal') AS solo
    FROM public.prestamos p
    JOIN public.prestamo_cuotas q ON q.prestamo_id = p.id AND q.tenant_id = v_tenant
    WHERE p.tenant_id = v_tenant
      AND p.cliente_id = p_cliente_id
      AND p.estado = 'activo'
    GROUP BY p.id, p.numero, p.fecha_inicio, p.es_solo_interes, p.interes_cobrado_hasta, p.frecuencia
  ),
  ic2 AS (
    SELECT
      prestamo_id, prestamo_numero, fecha_inicio, cap_base, ult_int_venc, tasa, base_dias, solo,
      (date_part('year',  age(v_today, ult_int_venc)) * 12
       + date_part('month', age(v_today, ult_int_venc)))::int AS n_meses
    FROM ic
    WHERE ult_int_venc IS NOT NULL
      AND cap_base > 0
      AND ult_int_venc < v_today
  ),
  ic3 AS (
    SELECT
      prestamo_id, prestamo_numero, fecha_inicio, cap_base, ult_int_venc, n_meses, tasa, base_dias, solo,
      (v_today - (ult_int_venc + make_interval(months => n_meses))::date) AS dias_part,
      -- meses cumplidos a tasa completa + los dias sueltos prorrateados
      -- segun la base del prestamo (30 dias comerciales o 365/12).
      public.interes_corriente(cap_base, tasa, ult_int_venc, v_today, base_dias, v_tenant) AS int_corr
    FROM ic2
  ),
  -- (04/12/2026) El dueño: "debería estar un mes de 6,350 y otra línea con el
  -- interés de los 5 días que sigue acumulándose diariamente hasta llegar a la
  -- fecha de corte" (PT-0000021, corte el 29). En los préstamos a interés el
  -- interés corriente sale UNA LÍNEA POR MES, con su fecha de vencimiento, más
  -- los días corridos del mes en curso. Cada línea es la diferencia del
  -- interés acumulado entre dos cortes, así que la suma es EXACTAMENTE el
  -- int_corr de siempre (no cambia lo que se cobra). Los demás préstamos
  -- siguen con su línea >>INTERES<< de siempre.
  -- cuota_id: 'IC-<préstamo>-M<k>' el mes k; 'IC-<préstamo>' los días (como antes).
  -- Financiamiento abierto: el mes k vence ancla + k meses (el ancla es el
  -- último interés cobrado), como Gestión de Cobro.
  -- Cada mes vale UN MES COMPLETO (round(capital × tasa)), los mismos meses que
  -- cuenta interes_corriente (age): así un corte el 29/31 no sale prorrateado en
  -- febrero. Donde la empresa cobra por días reales (SiiF) el mes son sus días.
  -- El id lleva la FECHA del mes: si otro cobro mueve el ancla mientras la
  -- pantalla está abierta, el id viejo ya no existe y el cobro se rechaza.
  ic_lineas AS (
    SELECT i.prestamo_id, i.prestamo_numero,
           'IC-' || i.prestamo_id || '-M' || to_char((i.ult_int_venc + make_interval(months => k))::date, 'YYYYMMDD') AS cuota_id,
           (i.ult_int_venc + make_interval(months => k))::date AS vence,
           CASE WHEN v_dias_reales AND i.base_dias <> 30 THEN
             public.interes_corriente(i.cap_base, i.tasa, i.ult_int_venc, (i.ult_int_venc + make_interval(months => k))::date, i.base_dias, v_tenant)
           - public.interes_corriente(i.cap_base, i.tasa, i.ult_int_venc, (i.ult_int_venc + make_interval(months => k - 1))::date, i.base_dias, v_tenant)
           ELSE round(i.cap_base * i.tasa / 100.0, 2) END AS monto,
           'Interés ' || to_char((i.ult_int_venc + make_interval(months => k))::date, 'MM/YYYY') AS referencia,
           'mes'::text AS periodo,
           -- (04/12/2026) Columna Fecha: desde dónde corre (donde terminó el anterior).
           (i.ult_int_venc + make_interval(months => k - 1))::date AS desde
      FROM ic3 i
      CROSS JOIN LATERAL generate_series(1, GREATEST(i.n_meses, 0)) k
     WHERE i.solo
       AND (i.ult_int_venc + make_interval(months => k))::date <= v_today
    UNION ALL
    SELECT i.prestamo_id, i.prestamo_numero,
           'IC-' || i.prestamo_id,
           v_today,
           i.int_corr - CASE WHEN v_dias_reales AND i.base_dias <> 30
                             THEN public.interes_corriente(i.cap_base, i.tasa, i.ult_int_venc, (i.ult_int_venc + make_interval(months => m.n))::date, i.base_dias, v_tenant)
                             ELSE m.n * round(i.cap_base * i.tasa / 100.0, 2) END,
           -- El dueño: "5 DÍAS 12/2026". Cuenta como el interés: no el día de
           -- inicio, sí hoy (29/11 → 04/12 = 30/11, 1, 2, 3 y 4 = 5 días).
           (v_today - m2.inicio) || CASE WHEN v_today - m2.inicio = 1 THEN ' DÍA ' ELSE ' DÍAS ' END
             || to_char((i.ult_int_venc + make_interval(months => m.n + 1))::date, 'MM/YYYY'),
           'dias'::text,
           m2.inicio
      FROM ic3 i
      CROSS JOIN LATERAL (
        -- meses ya cerrados (los de arriba): los que vencen hoy o antes
        SELECT count(*)::int AS n FROM generate_series(1, GREATEST(i.n_meses, 0)) k
         WHERE (i.ult_int_venc + make_interval(months => k))::date <= v_today
      ) m
      -- desde dónde corren los días: donde cerró el último mes (o el ancla)
      CROSS JOIN LATERAL (SELECT (i.ult_int_venc + make_interval(months => m.n))::date AS inicio) m2
     WHERE i.solo
    UNION ALL
    SELECT prestamo_id, prestamo_numero, 'IC-' || prestamo_id, v_today, int_corr, '>>INTERES<<', NULL::text, v_today
      FROM ic3
     WHERE NOT solo
  ),
  filas AS (
    SELECT
      fecha_vencimiento AS sort_d, 0 AS sort_t,
      capital_pend, interes_pend, mora_pend,
      json_build_object(
        'cuota_id', id,
        'prestamo_id', prestamo_id,
        'prestamo_numero', prestamo_numero,
        'referencia', lpad(numero_cuota::text, 3, '0') || '/' || lpad(plazo_cuotas::text, 3, '0'),
        'fecha', CASE WHEN capital > 0 THEN fecha_inicio ELSE fecha_vencimiento END,
        'fecha_vencimiento', fecha_vencimiento,
        'monto_cuota', monto_cuota,
        'capital_pend', capital_pend,
        'interes_pend', interes_pend,
        'mora_pend', mora_pend,
        'pendiente', capital_pend + interes_pend + mora_pend,
        'vencida', fecha_vencimiento < v_today,
        'es_interes_corriente', false
      ) AS line
    FROM cu2
    UNION ALL
    SELECT
      vence AS sort_d, 1 AS sort_t,
      0::numeric, monto, mora,
      json_build_object(
        'cuota_id', cuota_id,
        'prestamo_id', prestamo_id,
        'prestamo_numero', prestamo_numero,
        'referencia', referencia,
        'fecha', desde,
        'fecha_vencimiento', vence,
        'monto_cuota', monto,
        'capital_pend', 0,
        'interes_pend', monto,
        'mora_pend', mora,
        'pendiente', monto + mora,
        'vencida', vence < v_today,
        'es_interes_corriente', true,
        'periodo', periodo
      ) AS line
    FROM (SELECT icm0.*, GREATEST(icm0.mora_bruta, 0) AS mora FROM (
      -- (04/12/2026) Mora del mes vencido: la fórmula de las cuotas (cu2), con la
      -- tasa del cliente, del préstamo o de la empresa. Apagada con el switch.
      SELECT l.*,
             CASE WHEN v_genmora AND l.periodo = 'mes' AND l.vence < v_today THEN
               round(l.monto * ((CASE WHEN v_cli_mora > 0 THEN v_cli_mora
                                      WHEN COALESCE(pm.mora_pct, 0) > 0 THEN pm.mora_pct
                                      ELSE v_emp_mora END) * 12.0 / 100.0)
                     * (v_today - l.vence) / 365.0, 2)
             ELSE 0 END - COALESCE(mp.pagada, 0) AS mora_bruta
        FROM ic_lineas l
        JOIN public.prestamos pm ON pm.id = l.prestamo_id
        -- lo ya cobrado de la mora de ese mes (cuotas de registro de mora)
        LEFT JOIN LATERAL (
          SELECT SUM(z.mora_pagada) AS pagada FROM public.prestamo_cuotas z
           WHERE z.tenant_id = v_tenant AND z.prestamo_id = l.prestamo_id
             AND z.capital = 0 AND z.interes = 0
             -- por MES: con corte el 29-31 el día del mes se corre (29/03 -> 28/03)
             AND date_trunc('month', z.fecha_vencimiento) = date_trunc('month', l.vence)
        ) mp ON l.periodo = 'mes'
    ) icm0
    ) icm
    WHERE monto > 0
  )
  SELECT json_build_object(
    'capital_pendiente',    COALESCE(SUM(capital_pend), 0),
    'intereses_pendientes', COALESCE(SUM(interes_pend), 0),
    'mora_pendiente',       COALESCE(SUM(mora_pend), 0),
    'cargos_pendientes',    v_cargos_pend,
    'balance_total',        COALESCE(SUM(capital_pend + interes_pend + mora_pend), 0) + v_cargos_pend,
    'cargos',               v_cargos,
    'cuotas',               COALESCE(json_agg(line ORDER BY sort_d, sort_t), '[]'::json)
  ) INTO v_result
  FROM filas;

  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.registrar_pago_prestamo(p_cliente_id uuid, p_monto numeric, p_fecha date DEFAULT NULL::date, p_cobrador text DEFAULT NULL::text, p_forma_pago text DEFAULT 'Efectivo'::text, p_cuenta text DEFAULT NULL::text, p_banco text DEFAULT NULL::text, p_comentarios text DEFAULT NULL::text, p_prestamo_id uuid DEFAULT NULL::uuid, p_abonos jsonb DEFAULT NULL::jsonb, p_cargos jsonb DEFAULT NULL::jsonb)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant   uuid := public.get_user_tenant();
  v_asof     date;
  v_restante numeric;
  v_total    numeric := round(COALESCE(p_monto,0), 2);
  v_bal_ant  numeric;
  v_bal_act  numeric;
  v_pago_id  uuid;
  v_numero   text;
  v_seq      int;
  v_estado   json;
  rec        record;
  a          jsonb;
  q          record;
  ab_mora    numeric;
  ab_int     numeric;
  ab_cap     numeric;
  cg         record;
  ab_cargo   numeric;
  v_ic_prestamo uuid;
  v_ic_monto    numeric;
  -- para la regla: cuanto se abona de cada cosa y cuanto queda pendiente
  v_ab_cap   numeric;
  v_ab_int   numeric;
  v_ab_mora  numeric;
  v_int_pend numeric;
  v_mor_pend numeric;
  v_falta_int  numeric;
  v_falta_mora numeric;
  v_bloq_numero text;
  v_bloq_ref    text;
  v_bloq_fecha  text;
  v_ic_fecha    date;
  v_ic_periodo  text;
  v_ic_mora      numeric;
  v_ic_mora_pend numeric;
  v_ic_vence     date;
  v_ic_ref       text;
  v_mora_cuota   uuid;
  v_falta_mora_m numeric;
  -- el día de hoy con el que get_prestamos_cliente calculó el interés
  v_hoy         date := (now() AT TIME ZONE 'America/Santo_Domingo')::date;
  v_otra     text;
  v_aplicado int := 0;
BEGIN
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'No se pudo determinar el tenant'; END IF;
  IF p_cliente_id IS NULL THEN RAISE EXCEPTION 'cliente_id es requerido'; END IF;
  IF v_total <= 0 THEN RAISE EXCEPTION 'El monto a pagar debe ser mayor que cero'; END IF;

  v_asof := COALESCE(p_fecha, (now() AT TIME ZONE 'America/Santo_Domingo')::date);

  -- (25/11/2026) BLINDAJE: un préstamo se cobra en SU empresa.
  IF p_prestamo_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.prestamos WHERE id = p_prestamo_id AND tenant_id = v_tenant) THEN
    SELECT t.nombre INTO v_otra FROM public.prestamos p JOIN public.tenants t ON t.id = p.tenant_id WHERE p.id = p_prestamo_id;
    RAISE EXCEPTION 'Este préstamo es de %: cambia a esa empresa para cobrarlo.', COALESCE(v_otra, 'otra empresa');
  END IF;

  v_estado := public.get_prestamos_cliente(p_cliente_id);
  v_bal_ant := COALESCE((v_estado->>'balance_total')::numeric, 0);

  -- ===================================================================
  -- REGLA: primero la mora y el interes, despues el capital
  -- ---------------------------------------------------------------
  -- Se valida ANTES de grabar nada. El camino de distribucion automatica
  -- no necesita este control: el ya reparte en ese orden.
  -- ===================================================================
  IF p_abonos IS NOT NULL AND jsonb_array_length(p_abonos) > 0 THEN
    -- >>> LA REGLA ES POR PRESTAMO, NO POR CLIENTE <<<
    -- (2026-08-18) ANDRES CARPIO no pudo pagar 700 de su PT-0026583. El
    -- sistema le exigia cobrar antes 124.51 de interes corriente... que eran
    -- de OTRO prestamo suyo, el PT-0026375 (12,624.07 al 5%, seis dias desde
    -- el 12/08). Los pagos son POR CLIENTE, y esta validacion heredo esa
    -- forma: sumaba los dos prestamos en un solo monton, asi que el interes
    -- de uno bloqueaba el capital del otro.
    --
    -- El interes de un prestamo no tiene nada que ver con el capital de otro.
    -- Se valida prestamo por prestamo: el que recibe abono a capital tiene
    -- que llevar cubiertos SU interes corriente y SU mora.
    --
    -- Y el mensaje dice CUAL prestamo. Con dos en la misma pantalla, leer
    -- "quedan 124.51" sin saber de cual no le sirve a nadie en la caja.
    WITH ab AS (
      SELECT
        CASE WHEN (x->>'cuota_id') LIKE 'IC-%'
             THEN substring(x->>'cuota_id' from 4 for 36)::uuid
             -- id::text a proposito: comparar sin castear evita que un
             -- cuota_id que no sea uuid reviente la validacion entera.
             ELSE (SELECT q4.prestamo_id FROM public.prestamo_cuotas q4
                    WHERE q4.tenant_id = v_tenant AND q4.id::text = (x->>'cuota_id'))
        END AS prestamo_id,
        round(COALESCE((x->>'capital')::numeric, 0), 2) AS cap,
        -- (04/12/2026) Solo el interés abonado a líneas de interés (las del
        -- corriente y las cuotas de solo interés): el de un pagaré normal no paga
        -- el interés que se debe aparte.
        CASE WHEN (x->>'cuota_id') LIKE 'IC-%'
               OR EXISTS (SELECT 1 FROM json_array_elements(v_estado->'cuotas') c5
                           WHERE (c5->>'cuota_id') = (x->>'cuota_id')
                             AND COALESCE((c5->>'capital_pend')::numeric, 0) <= 0)
             THEN round(COALESCE((x->>'interes')::numeric, 0), 2) ELSE 0 END AS abo_int,
        round(COALESCE((x->>'mora')::numeric,    0), 2) AS abo_mora
      FROM jsonb_array_elements(p_abonos) x
    ),
    ab_p AS (
      SELECT prestamo_id, SUM(cap) AS cap, SUM(abo_int) AS abo_int, SUM(abo_mora) AS abo_mora
      FROM ab WHERE prestamo_id IS NOT NULL GROUP BY prestamo_id
    ),
    pend_p AS (
      -- Lo que se evapora, por prestamo: el interes corriente (las filas
      -- >>INTERES<<) y la mora. El interes de la tabla de amortizacion NO
      -- entra: ese esta guardado y no desaparece al bajar el capital.
      SELECT (c->>'prestamo_id')::uuid AS prestamo_id,
             MAX(c->>'prestamo_numero') AS numero,
             -- (04/12/2026) Todo el interés que ya se debe: el corriente (sus
             -- líneas por mes), el que quedó a medias de un abono anterior
             -- (cuota de solo interés). Las cuotas con capital no entran: pagar una
             -- cuota completa con otra vencida sigue permitido. Las cuotas de solo
             -- interés que todavía no vencen (préstamos viejos a vencimiento con
             -- interés programado) tampoco: el capital se puede adelantar. Antes solo
             -- el corriente: con 2,408.33 de interés viejo pendiente, dejaba
             -- abonar al capital.
             SUM(CASE WHEN COALESCE(c->>'es_interes_corriente','false') = 'true'
                        OR (COALESCE((c->>'capital_pend')::numeric, 0) <= 0
                            AND (c->>'fecha_vencimiento')::date <= v_hoy)
                      THEN COALESCE((c->>'interes_pend')::numeric, 0) ELSE 0 END) AS int_corr,
             SUM(COALESCE((c->>'mora_pend')::numeric, 0)) AS mora
      FROM json_array_elements(v_estado->'cuotas') c
      WHERE (c->>'prestamo_id') IS NOT NULL
      GROUP BY (c->>'prestamo_id')::uuid
    )
    SELECT COALESCE(pp.numero, 'ese prestamo'),
           round(COALESCE(pp.int_corr, 0) - a.abo_int,  2),
           round(COALESCE(pp.mora,     0) - a.abo_mora, 2)
      INTO v_bloq_numero, v_falta_int, v_falta_mora
    FROM ab_p a
    LEFT JOIN pend_p pp ON pp.prestamo_id = a.prestamo_id
    WHERE a.cap > 0
      AND (round(COALESCE(pp.int_corr, 0) - a.abo_int,  2) > 0.01
        OR round(COALESCE(pp.mora,     0) - a.abo_mora, 2) > 0.01)
    ORDER BY 2 DESC, 3 DESC
    LIMIT 1;

    IF v_bloq_numero IS NOT NULL THEN
      RAISE EXCEPTION
        'No se puede abonar al capital del %: quedan % de interes y % de mora sin cobrar EN ESE prestamo. Cobrelos primero.',
        v_bloq_numero,
        to_char(GREATEST(v_falta_int,  0), 'FM999,999,990.00'),
        to_char(GREATEST(v_falta_mora, 0), 'FM999,999,990.00');
    END IF;

    -- (04/12/2026) EL INTERÉS MÁS VIEJO PRIMERO. Entre las líneas de solo interés
    -- de un préstamo (las del interés corriente y las que quedaron a medias), no
    -- se abona una mientras quede saldo en otra más vieja del mismo préstamo.
    WITH li AS (
      SELECT c->>'cuota_id' AS cuota_id, (c->>'prestamo_id')::uuid AS prestamo_id,
             c->>'prestamo_numero' AS numero, c->>'referencia' AS referencia,
             (c->>'fecha_vencimiento')::date AS vence, o AS orden,
             COALESCE((c->>'interes_pend')::numeric, 0) AS pend
        FROM json_array_elements(v_estado->'cuotas') WITH ORDINALITY AS e(c, o)
       WHERE (c->>'prestamo_id') IS NOT NULL
         AND COALESCE((c->>'interes_pend')::numeric, 0) > 0
         AND (COALESCE(c->>'es_interes_corriente','false') = 'true'
              OR (COALESCE((c->>'capital_pend')::numeric, 0) <= 0
                  AND (c->>'fecha_vencimiento')::date <= v_hoy))
    ),
    ab_i AS (
      SELECT x->>'cuota_id' AS cuota_id, SUM(round(COALESCE((x->>'interes')::numeric, 0), 2)) AS ab
        FROM jsonb_array_elements(p_abonos) x GROUP BY 1
    )
    SELECT n.numero, v.referencia, to_char(v.vence, 'DD/MM/YYYY'), round(v.pend - COALESCE(av.ab, 0), 2)
      INTO v_bloq_numero, v_bloq_ref, v_bloq_fecha, v_falta_int
      FROM li n
      JOIN ab_i an ON an.cuota_id = n.cuota_id AND an.ab > 0
      JOIN li v ON v.prestamo_id = n.prestamo_id AND v.orden < n.orden
      LEFT JOIN ab_i av ON av.cuota_id = v.cuota_id
     WHERE round(v.pend - COALESCE(av.ab, 0), 2) > 0.01
     ORDER BY v.orden
     LIMIT 1;

    IF v_bloq_ref IS NOT NULL THEN
      RAISE EXCEPTION 'Primero el interes mas viejo del %: quedan % del % (vence %).',
        v_bloq_numero, to_char(v_falta_int, 'FM999,999,990.00'), v_bloq_ref, v_bloq_fecha;
    END IF;
  END IF;

  -- (02/11/2026) Un solo contador para el pago y su recibo de ingreso: el
  -- número sigue al MAYOR de los dos, así el recibo RI-<número del pago>
  -- nunca repite uno que ya existe (antes: 0148837 <-> RI-148844).
  v_numero := public._siguiente_numero_pago(v_tenant);

  INSERT INTO public.prestamo_pagos (
    tenant_id, numero, cliente_id, fecha, cobrador, forma_pago, cuenta_numero, banco,
    total_pagado, balance_anterior, balance_actual, comentarios
  ) VALUES (
    v_tenant, v_numero, p_cliente_id, v_asof, p_cobrador,
    COALESCE(p_forma_pago,'Efectivo'), p_cuenta, p_banco, v_total, v_bal_ant, 0, p_comentarios
  ) RETURNING id INTO v_pago_id;

  -- ====== Abonos a cargos manuales (Otras Transacciones) ======
  IF p_cargos IS NOT NULL AND jsonb_array_length(p_cargos) > 0 THEN
    FOR a IN SELECT * FROM jsonb_array_elements(p_cargos) LOOP
      SELECT * INTO cg FROM public.prestamo_cargos
        WHERE id = (a->>'cargo_id')::uuid AND tenant_id = v_tenant
          AND COALESCE(anulado,false) = false;
      IF NOT FOUND THEN
        SELECT t.nombre INTO v_otra FROM public.prestamo_cargos c JOIN public.tenants t ON t.id = c.tenant_id
         WHERE c.id::text = (a->>'cargo_id') AND c.tenant_id <> v_tenant;
        IF v_otra IS NOT NULL THEN RAISE EXCEPTION 'Este cargo es de %: cambia a esa empresa para cobrarlo.', v_otra; END IF;
        CONTINUE;
      END IF;
      ab_cargo := LEAST(round(COALESCE((a->>'monto')::numeric,0),2), GREATEST(cg.monto - cg.monto_pagado, 0));
      IF ab_cargo > 0 THEN
        v_aplicado := v_aplicado + 1;
        UPDATE public.prestamo_cargos
           SET monto_pagado = monto_pagado + ab_cargo,
               estado = CASE WHEN (monto_pagado + ab_cargo) >= monto THEN 'pagado' ELSE 'parcial' END
         WHERE id = cg.id AND tenant_id = v_tenant;
      END IF;
    END LOOP;
  END IF;

  IF p_abonos IS NOT NULL AND jsonb_array_length(p_abonos) > 0 THEN
    -- ====== Abonos exactos por cuota (marcados/editados en cada fila) ======
    FOR a IN SELECT * FROM jsonb_array_elements(p_abonos) LOOP

      IF (a->>'cuota_id') LIKE 'IC-%' THEN
        -- Interés corriente (fila virtual >>INTERES<<): materializarlo como
        -- cuota real con el MISMO monto que mostró la pantalla y abonar ahí.
        v_ic_prestamo := substring(a->>'cuota_id' from 4 for 36)::uuid;
        IF NOT EXISTS (SELECT 1 FROM public.prestamos WHERE id = v_ic_prestamo AND tenant_id = v_tenant) THEN
          SELECT t.nombre INTO v_otra FROM public.prestamos p JOIN public.tenants t ON t.id = p.tenant_id WHERE p.id = v_ic_prestamo;
          RAISE EXCEPTION 'Este préstamo es de %: cambia a esa empresa para cobrarlo.', COALESCE(v_otra, 'otra empresa');
        END IF;
        -- El mes pagado completo se guarda con SU fecha de vencimiento; el abonado a
        -- medias y los días corridos, con la fecha de hoy (ver abajo).
        -- Sin abono de INTERÉS no se guarda nada: la cuota guardada mueve el
        -- ancla y se llevaría los meses más viejos (una línea de interés no
        -- tiene capital ni mora que abonar).
        -- Los días corridos: con la fecha HASTA DONDE SE CALCULARON (hoy), no la
        -- del recibo: un recibo con fecha atrasada cobraría otra vez esos días.
        SELECT (c->>'interes_pend')::numeric,
               CASE WHEN c->>'periodo' = 'mes' THEN (c->>'fecha_vencimiento')::date ELSE v_hoy END,
               c->>'periodo', COALESCE((c->>'mora_pend')::numeric, 0),
               (c->>'fecha_vencimiento')::date, c->>'referencia'
          INTO v_ic_monto, v_ic_fecha, v_ic_periodo, v_ic_mora_pend, v_ic_vence, v_ic_ref
          FROM json_array_elements(v_estado->'cuotas') c
         WHERE (c->>'cuota_id') = (a->>'cuota_id');
        IF NOT FOUND THEN
          RAISE EXCEPTION 'El interés de este préstamo cambió desde que se abrió la pantalla (otro cobro). Vuelva a buscar el cliente. No se grabó nada.';
        END IF;
        -- (04/12/2026) La MORA del mes se guarda APARTE: una cuota de registro con la
        -- fecha del mes, sin capital ni interés y pagada (no mueve el ancla ni es
        -- deuda). La mora del mes descuenta lo pagado ahí; si se anula, vuelve.
        IF round(COALESCE((a->>'mora')::numeric, 0), 2) > v_ic_mora_pend + 0.01 THEN
          RAISE EXCEPTION 'La mora del % cambió desde que se abrió la pantalla (otro cobro). Vuelva a buscar el cliente. No se grabó nada.', v_ic_ref;
        END IF;
        v_ic_mora := LEAST(GREATEST(round(COALESCE((a->>'mora')::numeric, 0), 2), 0), v_ic_mora_pend);
        IF v_ic_mora > 0 THEN
          INSERT INTO public.prestamo_cuotas
            (tenant_id, prestamo_id, numero_cuota, fecha_vencimiento,
             capital, interes, monto_cuota, capital_pagado, interes_pagado, mora_pagada, estado)
          VALUES (v_tenant, v_ic_prestamo,
            COALESCE((SELECT MAX(q3.numero_cuota) FROM public.prestamo_cuotas q3
                       WHERE q3.prestamo_id = v_ic_prestamo), 0) + 1,
            v_ic_vence, 0, 0, 0, 0, 0, v_ic_mora, 'pagada')
          RETURNING id INTO v_mora_cuota;
          INSERT INTO public.prestamo_pago_detalle (tenant_id, pago_id, cuota_id, abono_capital, abono_interes, abono_mora, abono_total)
          VALUES (v_tenant, v_pago_id, v_mora_cuota, 0, 0, v_ic_mora, v_ic_mora);
        END IF;
        -- Sin abono de INTERÉS no se guarda nada más: la cuota de interés mueve el
        -- ancla y se llevaría los meses más viejos.
        IF round(COALESCE((a->>'interes')::numeric, 0), 2) <= 0 THEN CONTINUE; END IF;
        -- Primero la mora del mes: si el interés lo salda, la mora se perdería.
        IF v_ic_mora < v_ic_mora_pend - 0.01 THEN
          RAISE EXCEPTION 'Primero la mora del %: quedan % de mora.', v_ic_ref,
            to_char(v_ic_mora_pend - v_ic_mora, 'FM999,999,990.00');
        END IF;
        -- Abono a medias: los meses que vienen detrás se juntan con fecha de hoy y
        -- su mora acumulada se perdería: tiene que venir en este mismo cobro.
        IF v_ic_periodo = 'mes'
           AND round(COALESCE((a->>'interes')::numeric, 0), 2) < round(v_ic_monto, 2) THEN
          SELECT SUM(l.mp - COALESCE(z.ab, 0)) INTO v_falta_mora_m
            FROM (SELECT c->>'cuota_id' AS id, COALESCE((c->>'mora_pend')::numeric, 0) AS mp
                    FROM json_array_elements(v_estado->'cuotas') c
                   WHERE COALESCE(c->>'es_interes_corriente','false') = 'true'
                     AND (c->>'prestamo_id')::uuid = v_ic_prestamo
                     AND (c->>'fecha_vencimiento')::date > v_ic_vence
                     AND COALESCE((c->>'mora_pend')::numeric, 0) > 0) l
            LEFT JOIN LATERAL (SELECT SUM(round(COALESCE((x->>'mora')::numeric, 0), 2)) AS ab
                                 FROM jsonb_array_elements(p_abonos) x WHERE (x->>'cuota_id') = l.id) z ON true
           WHERE l.mp - COALESCE(z.ab, 0) > 0.01;
          IF COALESCE(v_falta_mora_m, 0) > 0.01 THEN
            RAISE EXCEPTION 'Para abonar a medias el %, primero cubra la mora de los meses siguientes: quedan %.',
              v_ic_ref, to_char(v_falta_mora_m, 'FM999,999,990.00');
          END IF;
        END IF;
        -- (04/12/2026) Decisión del dueño: un mes abonado A MEDIAS se junta con el
        -- interés que viene detrás (hasta hoy) y se guarda con la fecha del pago,
        -- como siempre. Lo que falta queda con esa fecha y los días corridos no
        -- se pierden (la cuota guardada es el ancla nueva).
        IF v_ic_periodo = 'mes'
           AND round(COALESCE((a->>'interes')::numeric, 0), 2) < round(v_ic_monto, 2) THEN
          SELECT SUM((c->>'interes_pend')::numeric) INTO v_ic_monto
            FROM json_array_elements(v_estado->'cuotas') c
           WHERE COALESCE(c->>'es_interes_corriente','false') = 'true'
             AND (c->>'prestamo_id')::uuid = v_ic_prestamo
             AND (c->>'fecha_vencimiento')::date >= v_ic_fecha;
          v_ic_fecha := v_hoy;
        END IF;
        IF v_ic_monto IS NULL OR v_ic_monto <= 0 THEN CONTINUE; END IF;

        INSERT INTO public.prestamo_cuotas
          (tenant_id, prestamo_id, numero_cuota, fecha_vencimiento,
           capital, interes, monto_cuota, capital_pagado, interes_pagado, mora_pagada, estado)
        VALUES (
          v_tenant, v_ic_prestamo,
          COALESCE((SELECT MAX(q3.numero_cuota) FROM public.prestamo_cuotas q3
                     WHERE q3.prestamo_id = v_ic_prestamo), 0) + 1,
          COALESCE(v_ic_fecha, v_hoy), 0, v_ic_monto, v_ic_monto, 0, 0, 0, 'pendiente')
        RETURNING * INTO q;
      ELSE
        SELECT * INTO q FROM public.prestamo_cuotas
          WHERE id = (a->>'cuota_id')::uuid AND tenant_id = v_tenant;
        IF NOT FOUND THEN
          SELECT t.nombre INTO v_otra FROM public.prestamo_cuotas c JOIN public.tenants t ON t.id = c.tenant_id
           WHERE c.id::text = (a->>'cuota_id') AND c.tenant_id <> v_tenant;
          IF v_otra IS NOT NULL THEN RAISE EXCEPTION 'Esta cuota es de un préstamo de %: cambia a esa empresa para cobrarlo.', v_otra; END IF;
          CONTINUE;
        END IF;
      END IF;

      ab_cap  := LEAST(round(COALESCE((a->>'capital')::numeric,0),2), GREATEST(q.capital - q.capital_pagado, 0));
      ab_int  := LEAST(round(COALESCE((a->>'interes')::numeric,0),2), GREATEST(q.interes - q.interes_pagado, 0));
      -- (04/12/2026) La mora de las líneas de interés ya quedó en su cuota de registro.
      ab_mora := CASE WHEN (a->>'cuota_id') LIKE 'IC-%' THEN 0
                      ELSE GREATEST(round(COALESCE((a->>'mora')::numeric,0),2), 0) END;

      IF (ab_cap + ab_int + ab_mora) > 0 THEN
        INSERT INTO public.prestamo_pago_detalle (tenant_id, pago_id, cuota_id, abono_capital, abono_interes, abono_mora, abono_total)
        VALUES (v_tenant, v_pago_id, q.id, ab_cap, ab_int, ab_mora, ab_cap+ab_int+ab_mora);

        UPDATE public.prestamo_cuotas
           SET capital_pagado = capital_pagado + ab_cap,
               interes_pagado = interes_pagado + ab_int,
               mora_pagada    = mora_pagada + ab_mora,
               estado = CASE WHEN (capital_pagado + ab_cap) >= capital
                              AND (interes_pagado + ab_int) >= interes THEN 'pagada' ELSE 'parcial' END
         WHERE id = q.id AND tenant_id = v_tenant;
      END IF;
    END LOOP;
  ELSIF p_cargos IS NULL OR jsonb_array_length(p_cargos) = 0 THEN
    -- ====== Compatibilidad: distribuir p_monto (cuota mas vieja primero) ======
    -- (solo cuotas reales; las filas virtuales 'IC-' no se castean a uuid)
    -- Este camino YA respeta la regla: mora, luego interes, luego capital.
    v_restante := v_total;
    FOR rec IN
      SELECT (c->>'cuota_id')::uuid AS cuota_id,
             (c->>'mora_pend')::numeric AS mora_pend,
             (c->>'interes_pend')::numeric AS interes_pend,
             (c->>'capital_pend')::numeric AS capital_pend
      FROM json_array_elements(v_estado->'cuotas') c
      WHERE COALESCE(c->>'es_interes_corriente','false') <> 'true'
        AND (c->>'cuota_id') ~ '^[0-9a-fA-F-]{36}$'
        AND (p_prestamo_id IS NULL OR (c->>'prestamo_id')::uuid = p_prestamo_id)
      ORDER BY (c->>'fecha_vencimiento')::date
    LOOP
      EXIT WHEN v_restante <= 0;
      ab_mora := LEAST(v_restante, rec.mora_pend);    v_restante := round(v_restante - ab_mora, 2);
      ab_int  := LEAST(v_restante, rec.interes_pend); v_restante := round(v_restante - ab_int, 2);
      ab_cap  := LEAST(v_restante, rec.capital_pend); v_restante := round(v_restante - ab_cap, 2);
      IF (ab_mora + ab_int + ab_cap) > 0 THEN
        INSERT INTO public.prestamo_pago_detalle (tenant_id, pago_id, cuota_id, abono_capital, abono_interes, abono_mora, abono_total)
        VALUES (v_tenant, v_pago_id, rec.cuota_id, ab_cap, ab_int, ab_mora, (ab_cap+ab_int+ab_mora));
        UPDATE public.prestamo_cuotas q2
           SET capital_pagado = q2.capital_pagado + ab_cap,
               interes_pagado = q2.interes_pagado + ab_int,
               mora_pagada    = q2.mora_pagada + ab_mora,
               estado = CASE WHEN (q2.capital_pagado + ab_cap) >= q2.capital
                              AND (q2.interes_pagado + ab_int) >= q2.interes THEN 'pagada' ELSE 'parcial' END
         WHERE q2.id = rec.cuota_id AND q2.tenant_id = v_tenant;
      END IF;
    END LOOP;
  END IF;

  -- marcar prestamos saldados
  UPDATE public.prestamos p
     SET estado = 'saldado'
   WHERE p.tenant_id = v_tenant AND p.cliente_id = p_cliente_id AND p.estado = 'activo'
     AND NOT EXISTS (SELECT 1 FROM public.prestamo_cuotas q3 WHERE q3.prestamo_id = p.id AND q3.estado <> 'pagada');

  -- Un pago aceptado por la empresa libera automaticamente el estado SE BUSCA.
  UPDATE public.cobro_gestiones
     SET estado = 'cerrada',
         resultado = 'pago_recibido',
         metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
           'cerrado_por_pago', true,
           'pago_id', v_pago_id,
           'pago_numero', v_numero,
           'monto_pagado', v_total
         )
   WHERE tenant_id = v_tenant
     AND cliente_id = p_cliente_id
     AND tipo = 'mandado_buscar'
     AND estado = 'mandado_buscar';

  -- contabilidad: Recibo de Ingreso (caja / transacciones / dashboard)

  -- (25/11/2026) BLINDAJE: si no se aplicó nada (ni cuotas ni cargos) no hay
  -- cobro. Pasó dos veces (28/09 y 25/11): con otra empresa activa la función
  -- se saltaba las cuotas ajenas y grababa igual el pago y el recibo de caja
  -- (balance 0 → 0, "Cliente Genérico"). El RAISE deshace todo lo grabado.
  IF v_aplicado = 0 AND NOT EXISTS (SELECT 1 FROM public.prestamo_pago_detalle WHERE pago_id = v_pago_id) THEN
    SELECT string_agg(DISTINCT t.nombre, ', ') INTO v_otra
      FROM public.prestamos p JOIN public.tenants t ON t.id = p.tenant_id
     WHERE p.cliente_id = p_cliente_id AND p.tenant_id <> v_tenant AND p.estado = 'activo';
    IF v_otra IS NOT NULL THEN
      RAISE EXCEPTION 'Los préstamos de este cliente son de %: cambia a esa empresa para cobrarlo. No se grabó nada.', v_otra;
    END IF;
    RAISE EXCEPTION 'Este cobro no se aplicó a ninguna cuota ni cargo de esta empresa. No se grabó nada.';
  END IF;

  INSERT INTO public.recibos_ingreso (tenant_id, numero, cliente_id, fecha, monto_pagado, concepto, formas_pago, usuario_id)
  VALUES (
    v_tenant, public.get_next_recibo_ingreso_numero(), p_cliente_id, v_asof, v_total,
    'Pago de prestamo (financiera)',
    jsonb_build_array(jsonb_build_object('forma', COALESCE(p_forma_pago,'Efectivo'), 'monto', v_total,
      'referencia', COALESCE(NULLIF(btrim(p_cuenta),''), v_numero))),
    auth.uid()
  );

  v_bal_act := COALESCE((public.get_prestamos_cliente(p_cliente_id)->>'balance_total')::numeric, 0);
  UPDATE public.prestamo_pagos SET balance_actual = v_bal_act WHERE id = v_pago_id;

  RETURN json_build_object('pago_id', v_pago_id, 'numero', v_numero, 'total_pagado', v_total,
    'balance_anterior', v_bal_ant, 'balance_actual', v_bal_act);
END;
$function$;

CREATE OR REPLACE FUNCTION public.registrar_nota_credito_prestamo(p_cliente_id uuid, p_monto numeric, p_fecha date DEFAULT NULL::date, p_comentarios text DEFAULT NULL::text, p_prestamo_id uuid DEFAULT NULL::uuid, p_abonos jsonb DEFAULT NULL::jsonb, p_cargos jsonb DEFAULT NULL::jsonb)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant   uuid := public.get_user_tenant();
  v_rol      text;
  v_total    numeric := round(COALESCE(p_monto,0), 2);
  v_restante numeric;
  v_bal_ant  numeric;
  v_bal_act  numeric;
  v_nota_id  uuid;
  v_numero   text;
  v_seq      int;
  v_estado   json;
  v_asof     date := COALESCE(p_fecha, current_date);
  rec        record;
  a          jsonb;
  q          record;
  cg         record;
  ab_mora    numeric;
  ab_int     numeric;
  ab_cap     numeric;
  ab_cargo   numeric;
  v_ic_prestamo uuid;
  v_ic_monto    numeric;
  v_ic_fecha date;
  v_ic_periodo text;
  v_ic_mora      numeric;
  v_ic_mora_pend numeric;
  v_ic_vence     date;
  v_ic_ref       text;
  v_mora_cuota   uuid;
  v_falta_mora_m numeric;
  v_hoy      date := (now() AT TIME ZONE 'America/Santo_Domingo')::date;
  v_bloq_numero text;
  v_bloq_ref    text;
  v_bloq_fecha  text;
  v_falta_int   numeric;
BEGIN
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'No se pudo determinar el tenant'; END IF;
  IF p_cliente_id IS NULL THEN RAISE EXCEPTION 'cliente_id es requerido'; END IF;
  IF v_total <= 0 THEN RAISE EXCEPTION 'El monto acreditado debe ser mayor que cero'; END IF;

  -- Solo roles administrativos pueden condonar deuda
  SELECT role INTO v_rol FROM public.profiles WHERE id = auth.uid();
  IF COALESCE(v_rol,'') NOT IN ('admin','owner','manager','gerente') THEN
    RAISE EXCEPTION 'Solo un administrador o gerente puede grabar notas de credito';
  END IF;

  v_estado := public.get_prestamos_cliente(p_cliente_id);
  v_bal_ant := COALESCE((v_estado->>'balance_total')::numeric, 0);
  IF v_total > v_bal_ant + 0.01 THEN
    RAISE EXCEPTION 'El monto acreditado (%) excede el balance pendiente (%)', v_total, v_bal_ant;
  END IF;

  -- (04/12/2026) Una nota de crédito tampoco se salta un interés más viejo: la
  -- cuota que guarda mueve el ancla y los meses de atrás se borrarían sin pagar.
  IF p_abonos IS NOT NULL AND jsonb_array_length(p_abonos) > 0 THEN
    WITH li AS (
      SELECT c->>'cuota_id' AS cuota_id, (c->>'prestamo_id')::uuid AS prestamo_id,
             c->>'prestamo_numero' AS numero, c->>'referencia' AS referencia,
             (c->>'fecha_vencimiento')::date AS vence, o AS orden,
             COALESCE((c->>'interes_pend')::numeric, 0) AS pend
        FROM json_array_elements(v_estado->'cuotas') WITH ORDINALITY AS e(c, o)
       WHERE (c->>'prestamo_id') IS NOT NULL
         AND COALESCE((c->>'interes_pend')::numeric, 0) > 0
         AND (COALESCE(c->>'es_interes_corriente','false') = 'true'
              OR (COALESCE((c->>'capital_pend')::numeric, 0) <= 0
                  AND (c->>'fecha_vencimiento')::date <= v_hoy))
    ),
    ab_i AS (
      SELECT x->>'cuota_id' AS cuota_id, SUM(round(COALESCE((x->>'interes')::numeric, 0), 2)) AS ab
        FROM jsonb_array_elements(p_abonos) x GROUP BY 1
    )
    SELECT n.numero, v.referencia, to_char(v.vence, 'DD/MM/YYYY'), round(v.pend - COALESCE(av.ab, 0), 2)
      INTO v_bloq_numero, v_bloq_ref, v_bloq_fecha, v_falta_int
      FROM li n
      JOIN ab_i an ON an.cuota_id = n.cuota_id AND an.ab > 0
      JOIN li v ON v.prestamo_id = n.prestamo_id AND v.orden < n.orden
      LEFT JOIN ab_i av ON av.cuota_id = v.cuota_id
     WHERE round(v.pend - COALESCE(av.ab, 0), 2) > 0.01
     ORDER BY v.orden
     LIMIT 1;

    IF v_bloq_ref IS NOT NULL THEN
      RAISE EXCEPTION 'Primero el interes mas viejo del %: quedan % del % (vence %).',
        v_bloq_numero, to_char(v_falta_int, 'FM999,999,990.00'), v_bloq_ref, v_bloq_fecha;
    END IF;
  END IF;

  SELECT COALESCE(MAX((regexp_replace(numero, '\D','','g'))::int), 0) + 1
    INTO v_seq FROM public.prestamo_notas_credito WHERE tenant_id = v_tenant;
  v_numero := 'NC-' || lpad(v_seq::text, 7, '0');

  INSERT INTO public.prestamo_notas_credito (
    tenant_id, numero, cliente_id, fecha, monto, balance_anterior, balance_actual, comentarios
  ) VALUES (
    v_tenant, v_numero, p_cliente_id, v_asof, v_total, v_bal_ant, 0, p_comentarios
  ) RETURNING id INTO v_nota_id;

  -- ====== Abonos a cargos manuales (Otras Transacciones) ======
  IF p_cargos IS NOT NULL AND jsonb_array_length(p_cargos) > 0 THEN
    FOR a IN SELECT * FROM jsonb_array_elements(p_cargos) LOOP
      SELECT * INTO cg FROM public.prestamo_cargos
        WHERE id = (a->>'cargo_id')::uuid AND tenant_id = v_tenant
          AND COALESCE(anulado,false) = false;
      IF NOT FOUND THEN CONTINUE; END IF;
      ab_cargo := LEAST(round(COALESCE((a->>'monto')::numeric,0),2), GREATEST(cg.monto - cg.monto_pagado, 0));
      IF ab_cargo > 0 THEN
        INSERT INTO public.prestamo_nota_credito_detalle (tenant_id, nota_id, cargo_id, abono_total)
        VALUES (v_tenant, v_nota_id, cg.id, ab_cargo);
        UPDATE public.prestamo_cargos
           SET monto_pagado = monto_pagado + ab_cargo,
               estado = CASE WHEN (monto_pagado + ab_cargo) >= monto THEN 'pagado' ELSE 'parcial' END
         WHERE id = cg.id AND tenant_id = v_tenant;
      END IF;
    END LOOP;
  END IF;

  IF p_abonos IS NOT NULL AND jsonb_array_length(p_abonos) > 0 THEN
    -- ====== Abonos exactos por cuota (marcados/editados en cada fila) ======
    FOR a IN SELECT * FROM jsonb_array_elements(p_abonos) LOOP

      IF (a->>'cuota_id') LIKE 'IC-%' THEN
        -- >>INTERES<<: fila virtual. Se materializa como cuota real con el
        -- MISMO monto que mostró la pantalla y se acredita ahí. Mismo
        -- procedimiento que el recibo (fix_pago_interes_corriente.sql).
        v_ic_prestamo := substring(a->>'cuota_id' from 4 for 36)::uuid;
        -- (04/12/2026) El mes con SU fecha, como en el recibo.
        -- Sin abono de INTERÉS no se guarda nada: la cuota guardada mueve el
        -- ancla y se llevaría los meses más viejos (una línea de interés no
        -- tiene capital ni mora que abonar).
        -- Los días corridos: con la fecha HASTA DONDE SE CALCULARON (hoy), no la
        -- del recibo: un recibo con fecha atrasada cobraría otra vez esos días.
        SELECT (c->>'interes_pend')::numeric,
               CASE WHEN c->>'periodo' = 'mes' THEN (c->>'fecha_vencimiento')::date ELSE v_hoy END,
               c->>'periodo', COALESCE((c->>'mora_pend')::numeric, 0),
               (c->>'fecha_vencimiento')::date, c->>'referencia'
          INTO v_ic_monto, v_ic_fecha, v_ic_periodo, v_ic_mora_pend, v_ic_vence, v_ic_ref
          FROM json_array_elements(v_estado->'cuotas') c
         WHERE (c->>'cuota_id') = (a->>'cuota_id');
        IF NOT FOUND THEN
          RAISE EXCEPTION 'El interés de este préstamo cambió desde que se abrió la pantalla (otro cobro). Vuelva a buscar el cliente. No se grabó nada.';
        END IF;
        -- (04/12/2026) La MORA del mes se guarda APARTE: una cuota de registro con la
        -- fecha del mes, sin capital ni interés y pagada (no mueve el ancla ni es
        -- deuda). La mora del mes descuenta lo pagado ahí; si se anula, vuelve.
        IF round(COALESCE((a->>'mora')::numeric, 0), 2) > v_ic_mora_pend + 0.01 THEN
          RAISE EXCEPTION 'La mora del % cambió desde que se abrió la pantalla (otro cobro). Vuelva a buscar el cliente. No se grabó nada.', v_ic_ref;
        END IF;
        v_ic_mora := LEAST(GREATEST(round(COALESCE((a->>'mora')::numeric, 0), 2), 0), v_ic_mora_pend);
        IF v_ic_mora > 0 THEN
          INSERT INTO public.prestamo_cuotas
            (tenant_id, prestamo_id, numero_cuota, fecha_vencimiento,
             capital, interes, monto_cuota, capital_pagado, interes_pagado, mora_pagada, estado)
          VALUES (v_tenant, v_ic_prestamo,
            COALESCE((SELECT MAX(q3.numero_cuota) FROM public.prestamo_cuotas q3
                       WHERE q3.prestamo_id = v_ic_prestamo), 0) + 1,
            v_ic_vence, 0, 0, 0, 0, 0, v_ic_mora, 'pagada')
          RETURNING id INTO v_mora_cuota;
          INSERT INTO public.prestamo_nota_credito_detalle (tenant_id, nota_id, cuota_id, abono_capital, abono_interes, abono_mora, abono_total)
          VALUES (v_tenant, v_nota_id, v_mora_cuota, 0, 0, v_ic_mora, v_ic_mora);
        END IF;
        -- Sin abono de INTERÉS no se guarda nada más: la cuota de interés mueve el
        -- ancla y se llevaría los meses más viejos.
        IF round(COALESCE((a->>'interes')::numeric, 0), 2) <= 0 THEN CONTINUE; END IF;
        -- Primero la mora del mes: si el interés lo salda, la mora se perdería.
        IF v_ic_mora < v_ic_mora_pend - 0.01 THEN
          RAISE EXCEPTION 'Primero la mora del %: quedan % de mora.', v_ic_ref,
            to_char(v_ic_mora_pend - v_ic_mora, 'FM999,999,990.00');
        END IF;
        -- Abono a medias: los meses que vienen detrás se juntan con fecha de hoy y
        -- su mora acumulada se perdería: tiene que venir en este mismo cobro.
        IF v_ic_periodo = 'mes'
           AND round(COALESCE((a->>'interes')::numeric, 0), 2) < round(v_ic_monto, 2) THEN
          SELECT SUM(l.mp - COALESCE(z.ab, 0)) INTO v_falta_mora_m
            FROM (SELECT c->>'cuota_id' AS id, COALESCE((c->>'mora_pend')::numeric, 0) AS mp
                    FROM json_array_elements(v_estado->'cuotas') c
                   WHERE COALESCE(c->>'es_interes_corriente','false') = 'true'
                     AND (c->>'prestamo_id')::uuid = v_ic_prestamo
                     AND (c->>'fecha_vencimiento')::date > v_ic_vence
                     AND COALESCE((c->>'mora_pend')::numeric, 0) > 0) l
            LEFT JOIN LATERAL (SELECT SUM(round(COALESCE((x->>'mora')::numeric, 0), 2)) AS ab
                                 FROM jsonb_array_elements(p_abonos) x WHERE (x->>'cuota_id') = l.id) z ON true
           WHERE l.mp - COALESCE(z.ab, 0) > 0.01;
          IF COALESCE(v_falta_mora_m, 0) > 0.01 THEN
            RAISE EXCEPTION 'Para abonar a medias el %, primero cubra la mora de los meses siguientes: quedan %.',
              v_ic_ref, to_char(v_falta_mora_m, 'FM999,999,990.00');
          END IF;
        END IF;
        -- (04/12/2026) Decisión del dueño: un mes abonado A MEDIAS se junta con el
        -- interés que viene detrás (hasta hoy) y se guarda con la fecha del pago,
        -- como siempre. Lo que falta queda con esa fecha y los días corridos no
        -- se pierden (la cuota guardada es el ancla nueva).
        IF v_ic_periodo = 'mes'
           AND round(COALESCE((a->>'interes')::numeric, 0), 2) < round(v_ic_monto, 2) THEN
          SELECT SUM((c->>'interes_pend')::numeric) INTO v_ic_monto
            FROM json_array_elements(v_estado->'cuotas') c
           WHERE COALESCE(c->>'es_interes_corriente','false') = 'true'
             AND (c->>'prestamo_id')::uuid = v_ic_prestamo
             AND (c->>'fecha_vencimiento')::date >= v_ic_fecha;
          v_ic_fecha := v_hoy;
        END IF;
        IF v_ic_monto IS NULL OR v_ic_monto <= 0 THEN CONTINUE; END IF;

        INSERT INTO public.prestamo_cuotas
          (tenant_id, prestamo_id, numero_cuota, fecha_vencimiento,
           capital, interes, monto_cuota, capital_pagado, interes_pagado, mora_pagada, estado)
        VALUES (
          v_tenant, v_ic_prestamo,
          COALESCE((SELECT MAX(q3.numero_cuota) FROM public.prestamo_cuotas q3
                     WHERE q3.prestamo_id = v_ic_prestamo), 0) + 1,
          COALESCE(v_ic_fecha, v_hoy), 0, v_ic_monto, v_ic_monto, 0, 0, 0, 'pendiente')
        RETURNING * INTO q;
      ELSE
        SELECT * INTO q FROM public.prestamo_cuotas
          WHERE id = (a->>'cuota_id')::uuid AND tenant_id = v_tenant;
        IF NOT FOUND THEN CONTINUE; END IF;
      END IF;

      ab_cap  := LEAST(round(COALESCE((a->>'capital')::numeric,0),2), GREATEST(q.capital - q.capital_pagado, 0));
      ab_int  := LEAST(round(COALESCE((a->>'interes')::numeric,0),2), GREATEST(q.interes - q.interes_pagado, 0));
      -- (04/12/2026) La mora de las líneas de interés ya quedó en su cuota de registro.
      ab_mora := CASE WHEN (a->>'cuota_id') LIKE 'IC-%' THEN 0
                      ELSE GREATEST(round(COALESCE((a->>'mora')::numeric,0),2), 0) END;

      IF (ab_cap + ab_int + ab_mora) > 0 THEN
        INSERT INTO public.prestamo_nota_credito_detalle (tenant_id, nota_id, cuota_id, abono_capital, abono_interes, abono_mora, abono_total)
        VALUES (v_tenant, v_nota_id, q.id, ab_cap, ab_int, ab_mora, ab_cap+ab_int+ab_mora);

        UPDATE public.prestamo_cuotas
           SET capital_pagado = capital_pagado + ab_cap,
               interes_pagado = interes_pagado + ab_int,
               mora_pagada    = mora_pagada + ab_mora,
               estado = CASE WHEN (capital_pagado + ab_cap) >= capital
                              AND (interes_pagado + ab_int) >= interes THEN 'pagada' ELSE 'parcial' END
         WHERE id = q.id AND tenant_id = v_tenant;
      END IF;
    END LOOP;
  ELSIF p_cargos IS NULL OR jsonb_array_length(p_cargos) = 0 THEN
    -- ====== Reparto automatico: mora e intereses primero (mas viejo
    -- primero), el capital de ULTIMO — como la pantalla del sistema viejo ======
    -- Solo cuotas reales: las filas virtuales 'IC-' no se castean a uuid.
    v_restante := v_total;

    -- Pasada 1: mora + intereses
    FOR rec IN
      SELECT (c->>'cuota_id')::uuid AS cuota_id,
             (c->>'mora_pend')::numeric AS mora_pend,
             (c->>'interes_pend')::numeric AS interes_pend
      FROM json_array_elements(v_estado->'cuotas') c
      WHERE COALESCE(c->>'es_interes_corriente','false') <> 'true'
        AND (c->>'cuota_id') ~ '^[0-9a-fA-F-]{36}$'
        AND (p_prestamo_id IS NULL OR (c->>'prestamo_id')::uuid = p_prestamo_id)
      ORDER BY (c->>'fecha_vencimiento')::date
    LOOP
      EXIT WHEN v_restante <= 0;
      ab_mora := LEAST(v_restante, rec.mora_pend);    v_restante := round(v_restante - ab_mora, 2);
      ab_int  := LEAST(v_restante, rec.interes_pend); v_restante := round(v_restante - ab_int, 2);
      IF (ab_mora + ab_int) > 0 THEN
        INSERT INTO public.prestamo_nota_credito_detalle (tenant_id, nota_id, cuota_id, abono_interes, abono_mora, abono_total)
        VALUES (v_tenant, v_nota_id, rec.cuota_id, ab_int, ab_mora, (ab_int+ab_mora));
        UPDATE public.prestamo_cuotas q2
           SET interes_pagado = q2.interes_pagado + ab_int,
               mora_pagada    = q2.mora_pagada + ab_mora,
               estado = CASE WHEN q2.capital_pagado >= q2.capital
                              AND (q2.interes_pagado + ab_int) >= q2.interes THEN 'pagada' ELSE 'parcial' END
         WHERE q2.id = rec.cuota_id AND q2.tenant_id = v_tenant;
      END IF;
    END LOOP;

    -- Pasada 2: capital (mas viejo primero)
    FOR rec IN
      SELECT (c->>'cuota_id')::uuid AS cuota_id,
             (c->>'capital_pend')::numeric AS capital_pend
      FROM json_array_elements(v_estado->'cuotas') c
      WHERE COALESCE(c->>'es_interes_corriente','false') <> 'true'
        AND (c->>'cuota_id') ~ '^[0-9a-fA-F-]{36}$'
        AND (p_prestamo_id IS NULL OR (c->>'prestamo_id')::uuid = p_prestamo_id)
      ORDER BY (c->>'fecha_vencimiento')::date
    LOOP
      EXIT WHEN v_restante <= 0;
      ab_cap := LEAST(v_restante, rec.capital_pend); v_restante := round(v_restante - ab_cap, 2);
      IF ab_cap > 0 THEN
        INSERT INTO public.prestamo_nota_credito_detalle (tenant_id, nota_id, cuota_id, abono_capital, abono_total)
        VALUES (v_tenant, v_nota_id, rec.cuota_id, ab_cap, ab_cap);
        UPDATE public.prestamo_cuotas q2
           SET capital_pagado = q2.capital_pagado + ab_cap,
               estado = CASE WHEN (q2.capital_pagado + ab_cap) >= q2.capital
                              AND q2.interes_pagado >= q2.interes THEN 'pagada' ELSE 'parcial' END
         WHERE q2.id = rec.cuota_id AND q2.tenant_id = v_tenant;
      END IF;
    END LOOP;
  END IF;

  -- marcar prestamos saldados (una NC puede saldar el prestamo completo)
  UPDATE public.prestamos p
     SET estado = 'saldado'
   WHERE p.tenant_id = v_tenant AND p.cliente_id = p_cliente_id AND p.estado = 'activo'
     AND NOT EXISTS (SELECT 1 FROM public.prestamo_cuotas q3 WHERE q3.prestamo_id = p.id AND q3.estado <> 'pagada');

  -- NO se crea recibo de ingreso (no entra dinero a caja) y NO se tocan
  -- las gestiones de cobro (una NC no es un pago del cliente).

  v_bal_act := COALESCE((public.get_prestamos_cliente(p_cliente_id)->>'balance_total')::numeric, 0);
  UPDATE public.prestamo_notas_credito SET balance_actual = v_bal_act WHERE id = v_nota_id;

  RETURN json_build_object('nota_id', v_nota_id, 'numero', v_numero, 'monto', v_total,
    'balance_anterior', v_bal_ant, 'balance_actual', v_bal_act);
END;
$function$;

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
  v_dias_reales boolean := false;
  v_result   json;
BEGIN
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'No se pudo determinar el tenant'; END IF;

  SELECT COALESCE(mora_pct_default, 0), COALESCE(interes_dias_reales, false) INTO v_emp_mora, v_dias_reales
  FROM public.config_empresa WHERE tenant_id = v_tenant LIMIT 1;
  v_emp_mora := COALESCE(v_emp_mora, 0);
  v_dias_reales := COALESCE(v_dias_reales, false);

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
           COALESCE(CASE WHEN q.capital = 0 AND q.interes > 0 THEN
        (SELECT SUM(z.mora_pagada) FROM public.prestamo_cuotas z
          WHERE z.tenant_id = v_tenant AND z.prestamo_id = q.prestamo_id AND z.id <> q.id
            AND z.capital = 0 AND z.interes = 0
            -- por MES, igual que las líneas (el día se corre en cortes 29-31)
            AND date_trunc('month', z.fecha_vencimiento) = date_trunc('month', q.fecha_vencimiento)) END, 0) AS mora_registro,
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
                            * c.dias_atraso / 365.0, 2) - c.mora_pagada - c.mora_registro, 0)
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
  ic_mora AS (
    -- (04/12/2026) Mora del interés vencido de cada mes: la misma que el recibo
    -- (get_prestamos_cliente): préstamos a interés mensuales, un mes completo por
    -- línea, fórmula y tasa de las cuotas, apagada con "Genera mora" del cliente.
    SELECT ic.prestamo_id,
           SUM(GREATEST(round(x.monto * (t.tm * 12.0 / 100.0) * (v_today - x.vence) / 365.0, 2)
                        - COALESCE((SELECT SUM(z.mora_pagada) FROM public.prestamo_cuotas z
                                     WHERE z.tenant_id = v_tenant AND z.prestamo_id = ic.prestamo_id
                                       AND z.capital = 0 AND z.interes = 0
                                       AND date_trunc('month', z.fecha_vencimiento) = date_trunc('month', x.vence)), 0), 0)) AS mora_int
    FROM ic
    JOIN pf ON pf.id = ic.prestamo_id
    CROSS JOIN LATERAL (SELECT CASE WHEN pf.cli_mora > 0 THEN pf.cli_mora
                                    WHEN pf.prestamo_mora > 0 THEN pf.prestamo_mora
                                    ELSE v_emp_mora END AS tm) t
    CROSS JOIN LATERAL generate_series(1, GREATEST((date_part('year', age(v_today, ic.ult_int_venc)) * 12
                                                   + date_part('month', age(v_today, ic.ult_int_venc)))::int, 0)) k
    CROSS JOIN LATERAL (
      SELECT (ic.ult_int_venc + make_interval(months => k))::date AS vence,
             CASE WHEN v_dias_reales AND ic.base_dias <> 30 THEN
               public.interes_corriente(ic.cap_base, ic.tasa, ic.ult_int_venc, (ic.ult_int_venc + make_interval(months => k))::date, ic.base_dias, v_tenant)
             - public.interes_corriente(ic.cap_base, ic.tasa, ic.ult_int_venc, (ic.ult_int_venc + make_interval(months => k - 1))::date, ic.base_dias, v_tenant)
             ELSE round(ic.cap_base * ic.tasa / 100.0, 2) END AS monto
    ) x
    WHERE ic.solo AND COALESCE(ic.frecuencia, 'mensual') NOT IN ('diario', 'semanal', 'quincenal')
      AND pf.genmora AND ic.ult_int_venc IS NOT NULL AND ic.cap_base > 0 AND ic.ult_int_venc < v_today
      AND x.vence < v_today AND x.monto > 0
    GROUP BY ic.prestamo_id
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
           SUM(c.mora_pend) + COALESCE(MAX(im.mora_int), 0) AS mora_pend,
           GREATEST(MAX(c.dias_atraso), COALESCE(MAX(i.atraso_int), 0)) AS dias_atraso,
           COUNT(*) FILTER (WHERE c.fecha_vencimiento < v_today) + COALESCE(MAX(i.meses_venc), 0) AS cuotas_vencidas
    FROM cu2 c
    LEFT JOIN ic3 i ON i.prestamo_id = c.prestamo_id
    LEFT JOIN ic_mora im ON im.prestamo_id = c.prestamo_id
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

SELECT public.registrar_migracion('recibo_interes_por_mes.sql');
