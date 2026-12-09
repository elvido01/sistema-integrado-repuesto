-- ============================================================
-- Gestión Empresarial: el ITBIS se resta del margen solo en facturas con NCF (09/12/2026)
-- Decisión del dueño: las empresas que venden sin NCF (Motoprestamos los
-- Naranjos, Grupo Pamphile) no pagan ITBIS; ese monto es parte del precio.
-- Con NCF (Morla, la parte fiscal de Caminero) el ITBIS es de la DGII y sale.
-- Base: sql/gestion_margen_sin_itbis.sql (producción 09/12/2026), misma firma.
-- ============================================================

CREATE OR REPLACE FUNCTION public.get_gestion_empresarial_ia(p_meses integer DEFAULT 6)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant   uuid := public.get_user_tenant();
  v_hoy      date := (now() AT TIME ZONE 'America/Santo_Domingo')::date;
  v_mes_ini  date := date_trunc('month', (now() AT TIME ZONE 'America/Santo_Domingo')::date)::date;
  v_mes_fin  date;
  v_n        int  := GREATEST(COALESCE(p_meses, 6), 1);
  v_grupo      uuid[];
  v_dealer     uuid;
  v_dealer_nom text;
  v_financiera uuid;
  v_gasto_d  numeric := 0;
  v_hay_empleados boolean := false;
  v_margen   numeric;
  v_ventas   numeric := 0;
  v_costo    numeric := 0;
  v_tasa     numeric := 1;
  -- posición
  v_bancos      numeric := 0;
  v_caja_dop    numeric := 0;
  v_caja_usd    numeric := 0;
  v_motos_cant  int := 0;
  v_motos_valor numeric := 0;
  v_cartera     numeric := 0;
  v_cartera_int numeric := 0;
  v_cartera_mora numeric := 0;
  v_cartera_json json;
  v_cartera_n   int := 0;
  v_cxc         numeric := 0;
  v_cxc_n       int := 0;
  v_cxp         numeric := 0;
  v_cxp_n       int := 0;
  v_inter       numeric := 0;
  v_comp        numeric := 0;
  v_personales  numeric := 0;
  v_personales_n int := 0;
  v_comp_n      int := 0;
  v_ventas_mes  numeric := 0;
  -- INGRESOS DEL MES: lo que entro a la caja, por empresa.
  v_dealer_id   uuid;
  v_fin_id      uuid;
  v_contado     numeric := 0;   v_contado_n   int := 0;
  v_iniciales   numeric := 0;   v_iniciales_n int := 0;
  v_abonos      numeric := 0;   v_abonos_n    int := 0;
  v_recibos     numeric := 0;   v_recibos_n   int := 0;
  v_result   json;
  -- (08/12/2026) El grupo sin la hermana: solo para el inventario (es el mismo).
  v_grupo_inv uuid[];
  v_hermana   uuid;
  v_dealer_ids uuid[];
BEGIN
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'No se pudo determinar el tenant'; END IF;
  v_mes_fin := (v_mes_ini + interval '1 month - 1 day')::date;

  -- EL GRUPO: las empresas que en la vida real son una sola.
  SELECT ce.tenant_id, ce.nombre INTO v_dealer, v_dealer_nom
  FROM public.config_empresa ce
  WHERE ce.financiera_tenant_id = v_tenant
    AND COALESCE(ce.financiamiento_tipo, 'propio') = 'terceros'
  -- Si un día hay dos dealers con la misma financiera, siempre el mismo (no al azar).
  ORDER BY ce.tenant_id
  LIMIT 1;

  SELECT ce.financiera_tenant_id INTO v_financiera
  FROM public.config_empresa ce
  WHERE ce.tenant_id = v_tenant
    AND COALESCE(ce.financiamiento_tipo, 'propio') = 'terceros'
    AND ce.financiera_tenant_id IS NOT NULL
  LIMIT 1;

  v_grupo := ARRAY[v_tenant];
  IF v_dealer IS NOT NULL AND NOT (v_dealer = ANY(v_grupo)) THEN v_grupo := v_grupo || v_dealer; END IF;
  IF v_financiera IS NOT NULL AND NOT (v_financiera = ANY(v_grupo)) THEN v_grupo := v_grupo || v_financiera; END IF;
  -- (08/12/2026) La hermana por la que esta empresa compra (Morla #1) es parte del
  -- grupo: sus ventas, gastos, nómina, compromisos y caja. El inventario NO (es el mismo).
  v_grupo_inv := v_grupo;
  v_hermana := public._hermana_de_compra(v_tenant);
  -- La caja y las cuentas de otra empresa: solo quien puede ver Gestión Empresarial.
  IF v_hermana IS NOT NULL AND NOT public._puede_ver_modulo(v_tenant, 'gestion-empresarial') THEN v_hermana := NULL; END IF;
  IF v_hermana IS NOT NULL AND NOT (v_hermana = ANY(v_grupo)) THEN v_grupo := v_grupo || v_hermana; END IF;

  -- Tasa del día, para las cuentas en dólares
  SELECT t.tasa INTO v_tasa FROM public.tasas_cambio t
   WHERE t.tenant_id = ANY(v_grupo) ORDER BY t.fecha DESC LIMIT 1;
  v_tasa := COALESCE(NULLIF(v_tasa, 0), 1);

  -- Gasto operativo por día — de TODO el grupo (real, 90 días)
  -- (09/12/2026) Hay empleados activos = la nómina ya entra en Compromisos
  -- (nomina_monto). Entonces la nómina anotada como gasto "Operativo" con la
  -- palabra en la descripción también se cuenta dos veces y sale de aquí.
  v_hay_empleados := EXISTS (SELECT 1 FROM public.empleados e
                              WHERE e.tenant_id = ANY(v_grupo) AND e.activo = true);
  SELECT COALESCE(SUM(g.monto), 0) / 90.0 INTO v_gasto_d
  FROM public.gastos_diarios g
  WHERE g.tenant_id = ANY(v_grupo)
    AND g.fecha >= (v_hoy - 90) AND g.fecha <= v_hoy
    AND COALESCE(g.anulado, false) = false
    -- (03/12/2026) Pago a terceros (GPS/seguro/casco/placa) es cobro por cuenta ajena, no gasto.
    AND COALESCE(g.es_tercero, false) = false
    AND COALESCE(g.tipo_gasto, '') <> 'Terceros'
    -- La nómina ya se proyecta aparte desde empleados (nomina_monto): aquí se contaba dos veces.
    AND lower(translate(COALESCE(g.tipo_gasto, ''), 'ó', 'o')) <> 'nomina'
    -- (09/12/2026) Lo que se anota como gasto y no es gasto (Motoprestamos los Naranjos):
    -- comprar dólares (es pagar a un suplidor), la "entrada" de una moto incautada
    -- (asiento sin efectivo, con su recibo "saldo para dar entrada") y depositar
    -- efectivo en el banco o a otra financiera (el dinero no se gasta, se mueve).
    AND lower(public._sin_tildes(COALESCE(g.descripcion, ''))) !~ '(dolar|deposit|entrada[^a-z]+(de[^a-z]+)?(motor|moto|pasola|bajaj|bajac)[^.]*incautad|incautad[^.]*entrada)'
    AND NOT (v_hay_empleados
             AND lower(public._sin_tildes(COALESCE(g.descripcion, ''))) ~ '(nomina|regalia|sueldo|\mtss\M|^\s*seman)');

  -- Margen bruto de los últimos 90 días (quien factura es el dealer)
  -- (09/12/2026) El ITBIS de la línea se resta SOLO si la factura lleva NCF:
  -- ese es el que se declara y se le paga a la DGII. Sin NCF (Motoprestamos,
  -- Grupo Pamphile) no se paga ITBIS, así que es parte del precio.
  SELECT COALESCE(SUM(d.importe - CASE WHEN btrim(COALESCE(f.ncf, '')) <> ''
                                       THEN COALESCE(d.itbis, 0) ELSE 0 END), 0),
         COALESCE(SUM(COALESCE(NULLIF(d.costo_unitario, 0), pr.costo, 0) * d.cantidad), 0)
    INTO v_ventas, v_costo
  FROM public.facturas f
  JOIN public.facturas_detalle d ON d.factura_id = f.id
  -- (08/12/2026) Sin costo en la línea, el de la ficha (como Rentabilidad Diaria).
  LEFT JOIN public.productos pr ON pr.id = d.producto_id
  WHERE f.tenant_id = ANY(v_grupo)
    AND f.fecha >= (v_hoy - 90)
    AND upper(COALESCE(f.estado, '')) <> 'ANULADA';
  v_margen := CASE WHEN v_ventas > 0 AND v_costo > 0 AND v_costo < v_ventas
                   THEN (v_ventas - v_costo) / v_ventas ELSE NULL END;

  -- Ventas del MES en curso: contra qué se compara la facturación necesaria.
  -- (09/12/2026) Misma base que el margen: sin ITBIS solo las facturas con NCF.
  SELECT COALESCE(SUM(f.total - CASE WHEN btrim(COALESCE(f.ncf, '')) <> ''
                                     THEN COALESCE(f.itbis, 0) ELSE 0 END), 0) INTO v_ventas_mes
  FROM public.facturas f
  WHERE f.tenant_id = ANY(v_grupo)
    AND f.fecha >= v_mes_ini AND f.fecha < (v_mes_fin + 1)
    AND upper(COALESCE(f.estado, '')) <> 'ANULADA';

  -- ============ LO QUE TENEMOS ============
  -- Caja y bancos: saldo inicial + movimientos. Los dólares a la tasa del día.
  SELECT COALESCE(SUM(
           (c.saldo_inicial + COALESCE(m.neto, 0))
           * CASE WHEN upper(COALESCE(c.moneda, 'DOP')) = 'USD' THEN v_tasa ELSE 1 END), 0),
         COALESCE(SUM(c.saldo_inicial + COALESCE(m.neto, 0))
           FILTER (WHERE upper(COALESCE(c.moneda, 'DOP')) <> 'USD'), 0),
         COALESCE(SUM(c.saldo_inicial + COALESCE(m.neto, 0))
           FILTER (WHERE upper(COALESCE(c.moneda, 'DOP')) = 'USD'), 0)
    INTO v_bancos, v_caja_dop, v_caja_usd
  FROM public.cuentas_bancarias c
  LEFT JOIN LATERAL (
    SELECT SUM(CASE WHEN mb.tipo = 'ENTRADA' THEN mb.monto ELSE -mb.monto END) AS neto
    FROM public.movimientos_bancarios mb WHERE mb.cuenta_id = c.id
  ) m ON true
  WHERE c.tenant_id = ANY(v_grupo) AND COALESCE(c.activo, true);

  -- Motocicletas en inventario (el dealer serializa cada unidad por chasis)
  SELECT COUNT(*), COALESCE(SUM(COALESCE(p.costo, 0)), 0)
    INTO v_motos_cant, v_motos_valor
  FROM public.productos p
  WHERE p.tenant_id = ANY(v_grupo_inv)
    AND COALESCE(p.activo, true)
    AND p.chasis IS NOT NULL AND btrim(p.chasis) <> ''
    AND public.get_stock_actual(p.id) > 0;

  -- Cartera: CAPITAL COLOCADO en préstamos vivos. No es el saldo pendiente
  -- exacto (eso exige recorrer la amortización de cada préstamo), por eso la
  -- pantalla lo dice con esas palabras y no lo llama "por cobrar".
  -- La cartera sale del MISMO resumen que muestra el módulo de cartera:
  -- reescribir aquí su fórmula (interés corriente, mora prorrateada, reparto
  -- capital/interés) garantizaría que un día digan números distintos.
  v_cartera_json := public.gestion_cartera_resumen();
  v_cartera      := COALESCE((v_cartera_json->>'capital')::numeric, 0);
  v_cartera_int  := COALESCE((v_cartera_json->>'interes')::numeric, 0);
  v_cartera_mora := COALESCE((v_cartera_json->>'mora')::numeric, 0);
  v_cartera_n    := COALESCE((v_cartera_json->>'prestamos')::int, 0);

  -- POR COBRAR: de las FACTURAS que quedan sin cobrar, no del balance del
  -- cliente. El balance no distingue una venta fiada de una financiada, y en
  -- la financiada el préstamo ya cuenta ese dinero: sumar los dos lo duplica.
  SELECT COALESCE(SUM(fa.monto_pendiente), 0), COUNT(*) INTO v_cxc, v_cxc_n
  FROM public.facturas fa
  WHERE fa.tenant_id = ANY(v_grupo)
    AND COALESCE(fa.monto_pendiente, 0) > 0
    AND COALESCE(fa.estado, '') <> 'ANULADA'
    -- Las que se convirtieron en préstamo las cuenta la cartera. El vínculo
    -- es exacto: el préstamo guarda "[FT:<id>]" en sus notas.
    AND NOT EXISTS (
      SELECT 1 FROM public.prestamos pp
      WHERE pp.tenant_id = ANY(v_grupo)
        AND pp.estado = 'activo'
        AND pp.notas LIKE '%[FT:' || fa.id::text || '%')
    -- Y si el "cliente" fuera otra empresa del grupo, tampoco cuenta.
    AND NOT EXISTS (
      SELECT 1 FROM public.clientes cl
      JOIN public.config_empresa ce2 ON ce2.tenant_id = ANY(v_grupo)
      WHERE cl.id = fa.cliente_id
        AND NULLIF(btrim(COALESCE(cl.rnc, '')), '') = NULLIF(btrim(COALESCE(ce2.rnc, '')), '')
        AND cl.tenant_id <> ce2.tenant_id);

  -- ============ LO QUE DEBEMOS ============
  -- Suplidores REALES: se dejan fuera las compras a una empresa del grupo.
  SELECT COUNT(*), COALESCE(SUM(co.monto_pendiente), 0) INTO v_cxp_n, v_cxp
  FROM public.compras co
  LEFT JOIN public.proveedores pv ON pv.id = co.suplidor_id
  WHERE co.tenant_id = ANY(v_grupo)
    AND co.estado = 'PENDIENTE'
    AND co.forma_pago ILIKE '%credito%'
    AND COALESCE(co.monto_pendiente, 0) > 0
    AND (pv.empresa_grupo_tenant_id IS NULL OR NOT (pv.empresa_grupo_tenant_id = ANY(v_grupo)));

  -- Lo eliminado, para poder mostrarlo y que nadie crea que se perdió.
  SELECT COALESCE(SUM(co.monto_pendiente), 0) INTO v_inter
  FROM public.compras co
  JOIN public.proveedores pv ON pv.id = co.suplidor_id
  WHERE co.tenant_id = ANY(v_grupo)
    AND co.estado = 'PENDIENTE'
    AND co.forma_pago ILIKE '%credito%'
    AND COALESCE(co.monto_pendiente, 0) > 0
    AND pv.empresa_grupo_tenant_id = ANY(v_grupo);

  -- Compromisos VIVOS (no la proyección a 6 meses: eso es carga futura,
  -- no deuda contraída).
  SELECT COUNT(*), COALESCE(SUM(c.monto), 0) INTO v_comp_n, v_comp
  FROM public.compromisos c
  WHERE c.tenant_id = ANY(v_grupo) AND COALESCE(c.activo, true);

  -- DEUDAS PERSONALES (módulo SAN). Es plata que hay que devolver, así que
  -- pesa en la posición igual que un suplidor. Sin esto el panel ignoraba la
  -- deuda más grande del grupo.
  SELECT COUNT(*), COALESCE(SUM(d.monto), 0) INTO v_personales_n, v_personales
  FROM public.san_deudas d
  WHERE d.tenant_id = ANY(v_grupo) AND COALESCE(d.activo, true);

  -- ---- INGRESOS DEL MES ----
  -- El dealer vende (contado, y la inicial de las financiadas) y la
  -- financiera cobra las cuotas. Quien es quien sale del enlace de
  -- config_empresa, nunca del nombre.
  v_dealer_id := COALESCE(v_dealer, v_tenant);
  v_fin_id    := COALESCE(v_financiera, v_tenant);
  -- (08/12/2026) Si quien vende es esta empresa, también lo que cobró su hermana (Morla #1).
  v_dealer_ids := ARRAY[v_dealer_id] || CASE WHEN v_dealer_id = v_tenant AND v_hermana IS NOT NULL
                                              AND v_hermana <> v_dealer_id THEN ARRAY[v_hermana] ELSE '{}'::uuid[] END;

  SELECT COUNT(*), COALESCE(SUM(fa.total - COALESCE(fa.retenido_no_cobrado, 0)), 0) INTO v_contado_n, v_contado
  FROM public.facturas fa
  WHERE fa.tenant_id = ANY (v_dealer_ids)
    AND fa.fecha >= v_mes_ini AND fa.fecha < (v_mes_fin + 1)
    AND fa.forma_pago ILIKE '%contado%'
    AND COALESCE(fa.estado, '') <> 'ANULADA';

  -- Una factura de contado no deja recibo de ingreso, asi que estas dos
  -- lineas no se pisan. Iniciales = el abono del dia de la venta; el resto
  -- son abonos posteriores a facturas a credito, que tambien es plata que
  -- entro.
  SELECT COUNT(*)            FILTER (WHERE ri.concepto ILIKE '%momento de la venta%'),
         COALESCE(SUM(ri.monto_pagado) FILTER (WHERE ri.concepto ILIKE '%momento de la venta%'), 0),
         COUNT(*)            FILTER (WHERE COALESCE(ri.concepto, '') NOT ILIKE '%momento de la venta%'),
         COALESCE(SUM(ri.monto_pagado) FILTER (WHERE COALESCE(ri.concepto, '') NOT ILIKE '%momento de la venta%'), 0)
    INTO v_iniciales_n, v_iniciales, v_abonos_n, v_abonos
  FROM public.recibos_ingreso ri
  WHERE ri.tenant_id = ANY (v_dealer_ids)
    AND ri.fecha >= v_mes_ini AND ri.fecha < (v_mes_fin + 1)
    AND COALESCE(ri.anulado, false) = false;

  -- Si el grupo es una sola empresa, esto seria contar los mismos recibos
  -- dos veces.
  IF v_fin_id IS DISTINCT FROM v_dealer_id THEN
    SELECT COUNT(*), COALESCE(SUM(ri.monto_pagado), 0) INTO v_recibos_n, v_recibos
    FROM public.recibos_ingreso ri
    WHERE ri.tenant_id = v_fin_id
      AND ri.fecha >= v_mes_ini AND ri.fecha < (v_mes_fin + 1)
      AND COALESCE(ri.anulado, false) = false;
  END IF;

  WITH meses AS (
    SELECT (v_mes_ini + (n || ' month')::interval)::date AS mes
    FROM generate_series(0, v_n - 1) n
  ),
  comp_activos AS (
    SELECT c.monto,
           date_trunc('month', c.fecha)::date AS mes_origen,
           COALESCE(c.recurrente, false) AS repite
    FROM public.compromisos c
    WHERE c.tenant_id = ANY(v_grupo)
      AND COALESCE(c.activo, true) = true
      AND NOT EXISTS (SELECT 1 FROM public.nominas n WHERE n.compromiso_id = c.id)
      AND COALESCE(c.tipo, '') <> 'nomina'
  ),
  compromisos_mes AS (
    SELECT m.mes, COALESCE(SUM(ca.monto), 0) AS monto, COUNT(ca.monto) AS cant
    FROM meses m
    LEFT JOIN comp_activos ca
      ON (ca.repite AND m.mes >= CASE
            WHEN ca.mes_origen <= (v_mes_ini + interval '1 month')::date THEN v_mes_ini
            ELSE ca.mes_origen END)
      OR (NOT ca.repite AND m.mes = ca.mes_origen)
    GROUP BY m.mes
  ),
  emp AS (
    SELECT e.frecuencia_pago,
           COALESCE(e.dia_pago_semanal, 6)::smallint AS dow,
           (e.sueldo_mensual
              - CASE WHEN e.cotiza_tss
                     THEN round(LEAST(e.sueldo_mensual, 464460) * 0.0287, 2)
                        + round(LEAST(e.sueldo_mensual, 232230) * 0.0304, 2)
                        + public.nomina_isr_mensual(
                            e.sueldo_mensual
                            - round(LEAST(e.sueldo_mensual, 464460) * 0.0287, 2)
                            - round(LEAST(e.sueldo_mensual, 232230) * 0.0304, 2))
                     ELSE 0 END) AS neto_mes
    FROM public.empleados e
    WHERE e.tenant_id = ANY(v_grupo) AND e.activo = true
  ),
  nomina_monto AS (
    SELECT m.mes,
           COALESCE(SUM(
             CASE WHEN e.frecuencia_pago = 'semanal'
                  THEN round(e.neto_mes / 4.0, 2)
                       * public.nomina_pagos_en_periodo(
                           m.mes, (m.mes + interval '1 month - 1 day')::date, e.dow)
                  ELSE e.neto_mes END), 0) AS monto
    FROM meses m LEFT JOIN emp e ON true
    GROUP BY m.mes
  ),
  nomina_dias AS (
    SELECT m.mes, count(*) AS cant
    FROM meses m
    CROSS JOIN LATERAL (
      SELECT DISTINCT e.frecuencia_pago, d::date AS fecha
      FROM public.empleados e
      CROSS JOIN generate_series(m.mes::timestamp,
                                 (m.mes + interval '1 month - 1 day')::timestamp,
                                 interval '1 day') d
      WHERE e.tenant_id = ANY(v_grupo) AND e.activo = true
        AND ((e.frecuencia_pago = 'semanal'
              AND extract(dow FROM d)::int = COALESCE(e.dia_pago_semanal, 6))
          OR (e.frecuencia_pago = 'quincenal'
              AND extract(day FROM d)::int IN (
                    15, LEAST(30, extract(day FROM (m.mes + interval '1 month - 1 day'))::int)))
          OR (e.frecuencia_pago = 'mensual'
              AND d::date = (m.mes + interval '1 month - 1 day')::date))
    ) pagos
    GROUP BY m.mes
  ),
  cxp AS (
    -- También aquí fuera lo de entre empresas del grupo.
    SELECT (co.fecha + COALESCE(co.dias_credito, 0))::date AS vence,
           COALESCE(co.total_compra, 0) AS total,
           COALESCE(co.monto_pagado, 0) AS pagado,
           COALESCE(co.monto_pendiente, 0) AS pendiente
    FROM public.compras co
    LEFT JOIN public.proveedores pv ON pv.id = co.suplidor_id
    WHERE co.tenant_id = ANY(v_grupo)
      AND co.forma_pago ILIKE '%credito%'
      AND COALESCE(co.estado, '') <> 'ANULADA'
      AND COALESCE(co.total_compra, 0) > 0
      AND NOT COALESCE(co.es_saldo_inicial, false)
      AND (pv.empresa_grupo_tenant_id IS NULL OR NOT (pv.empresa_grupo_tenant_id = ANY(v_grupo)))
  ),
  cumplimiento AS (
    SELECT
      COALESCE(SUM(x.total), 0)  AS suplidores_debia,
      COALESCE(SUM(x.pagado), 0) AS suplidores_pagado,
      COUNT(*)                   AS suplidores_cuotas,
      -- la carga real del mes: los fijos + la nomina. Es la misma fila de
      -- este mes en "mes por mes", asi que los dos paneles no pueden diferir.
      ((SELECT COALESCE(SUM(cm.monto), 0) FROM compromisos_mes cm WHERE cm.mes = v_mes_ini)
       + (SELECT COALESCE(SUM(nm.monto), 0) FROM nomina_monto nm WHERE nm.mes = v_mes_ini)) AS compromisos_debia,
      -- la meta del mes menos lo que sigue pendiente. Contar las filas con
      -- fecha_pago daba 292,400 y dejaba un "falta" de 373,564 que no es
      -- real: nueve de los fijos no dejan fila en el mes en curso —su
      -- proxima fecha ya es del mes siguiente— y aun asi este mes no los
      -- debe. Lo firme es lo PENDIENTE: las filas del mes sin fecha_pago,
      -- las mismas que se ven en el modulo de compromisos.
      GREATEST(((SELECT COALESCE(SUM(cm.monto), 0) FROM compromisos_mes cm WHERE cm.mes = v_mes_ini)
       + (SELECT COALESCE(SUM(nm.monto), 0) FROM nomina_monto nm WHERE nm.mes = v_mes_ini))
        - (SELECT COALESCE(SUM(c.monto), 0) FROM public.compromisos c
            WHERE c.tenant_id = ANY(v_grupo) AND c.fecha BETWEEN v_mes_ini AND v_mes_fin
              AND c.fecha_pago IS NULL
              AND NOT EXISTS (SELECT 1 FROM public.nominas nx
                               WHERE nx.compromiso_id = c.id AND nx.estado = 'anulada')), 0) AS compromisos_pagado,
      ((SELECT COALESCE(SUM(cm.cant), 0) FROM compromisos_mes cm WHERE cm.mes = v_mes_ini)
       + (SELECT COALESCE(SUM(nd.cant), 0) FROM nomina_dias nd WHERE nd.mes = v_mes_ini))::int AS compromisos_cant
    FROM cxp x WHERE x.vence BETWEEN v_mes_ini AND v_mes_fin
  ),
  suplidores_mes AS (
    -- la fila del mes = lo que vence, completo: el mismo numero que
    -- "se debia pagar" del cumplimiento. Cuanto de eso ya se cubrio se
    -- ve arriba, en Estado actual.
    SELECT m.mes,
           COALESCE(SUM(x.total), 0) AS monto,
           COUNT(x.total) AS cant
    FROM meses m
    LEFT JOIN cxp x ON date_trunc('month', x.vence)::date = m.mes
    GROUP BY m.mes
  ),
  -- Lo que la cartera debe recaudar en cada mes. Caminero vende la moto y
  -- MotoPrestamos la financia: la cuota entra COMPLETA, capital + interes.
  -- No deja margen porque el margen ya lo dejo la venta cuando se hizo, asi
  -- que baja peso a peso lo que hay que facturar.
  -- Solo cuotas con saldo, y de prestamos sin castigar: los castigados se
  -- castigaron justamente porque no se espera cobrarlos.
  cobros_mes AS (
    SELECT m.mes,
           COALESCE(SUM(GREATEST(
             COALESCE(q.capital, 0) + COALESCE(q.interes, 0)
             - COALESCE(q.capital_pagado, 0) - COALESCE(q.interes_pagado, 0), 0)), 0) AS monto,
           COUNT(q.id) AS cant
    FROM meses m
    LEFT JOIN public.prestamo_cuotas q
           ON date_trunc('month', q.fecha_vencimiento)::date = m.mes
          AND q.tenant_id = ANY(v_grupo)
          AND COALESCE(q.capital, 0) + COALESCE(q.interes, 0)
              > COALESCE(q.capital_pagado, 0) + COALESCE(q.interes_pagado, 0)
          AND EXISTS (SELECT 1 FROM public.prestamos pp
                       WHERE pp.id = q.prestamo_id
                         AND COALESCE(pp.estado, '') <> 'castigado')
    GROUP BY m.mes
  ),
  filas AS (
    SELECT m.mes,
      -- misma formula todos los meses, el actual incluido: "se debia pagar"
      -- de arriba sale de estos mismos CTEs.
      COALESCE(cm.monto, 0) + COALESCE(nm.monto, 0) AS compromisos,
      COALESCE(cm.cant, 0)  + COALESCE(nd.cant, 0)  AS compromisos_cant,
      COALESCE(sm.monto, 0) AS suplidores,
      COALESCE(sm.cant, 0)  AS suplidores_cant,
      ROUND(v_gasto_d * EXTRACT(day FROM (m.mes + interval '1 month - 1 day'))::numeric, 2) AS gastos,
      COALESCE(cb.monto, 0) AS cobros,
      COALESCE(cb.cant, 0)  AS cobros_cant
    FROM meses m
    LEFT JOIN compromisos_mes cm ON cm.mes = m.mes
    LEFT JOIN nomina_monto    nm ON nm.mes = m.mes
    LEFT JOIN nomina_dias     nd ON nd.mes = m.mes
    LEFT JOIN suplidores_mes  sm ON sm.mes = m.mes
    LEFT JOIN cobros_mes      cb ON cb.mes = m.mes
  ),
  hist AS (
    SELECT date_trunc('month', g.fecha)::date AS mes,
           SUM(g.monto) AS monto, COUNT(*) AS cant
    FROM public.gastos_diarios g
    WHERE g.tenant_id = ANY(v_grupo)
      AND g.fecha >= (v_mes_ini - interval '6 months')::date
      AND g.fecha < v_mes_ini
      AND COALESCE(g.anulado, false) = false
      AND COALESCE(g.es_tercero, false) = false
      AND COALESCE(g.tipo_gasto, '') <> 'Terceros'
    GROUP BY 1
  )
  SELECT json_build_object(
    'generado',        v_hoy,
    'gasto_diario',    ROUND(v_gasto_d, 2),
    'margen_pct',      CASE WHEN v_margen IS NULL THEN NULL ELSE ROUND(v_margen * 100, 2) END,
    'suplidores_de',   v_dealer_nom,
    'empresas_grupo',  array_length(v_grupo, 1),
    'tasa_usd',        v_tasa,
    'ventas_mes',      ROUND(v_ventas_mes, 2),

    -- INGRESOS DEL MES: la plata que entro, contra lo que el mes pide. Es la
    -- otra cara de "Estado actual": alli se ve cuanto se debe, aqui con que
    -- se esta pagando.
    'ingresos_mes', (
      SELECT json_build_object(
        'mes',            to_char(v_mes_ini, 'YYYY-MM'),
        'dealer_nombre',  COALESCE((SELECT ce.nombre FROM public.config_empresa ce
                                     WHERE ce.tenant_id = v_dealer_id LIMIT 1), 'Ventas'),
        'contado',        ROUND(v_contado, 2),
        'contado_cant',   v_contado_n,
        'iniciales',      ROUND(v_iniciales, 2),
        'iniciales_cant', v_iniciales_n,
        'abonos',         ROUND(v_abonos, 2),
        'abonos_cant',    v_abonos_n,
        'dealer_total',   ROUND(v_contado + v_iniciales + v_abonos, 2),
        'fin_nombre',     COALESCE((SELECT ce.nombre FROM public.config_empresa ce
                                     WHERE ce.tenant_id = v_fin_id LIMIT 1), 'Cobros'),
        'recibos',        ROUND(v_recibos, 2),
        'recibos_cant',   v_recibos_n,
        'total',          ROUND(v_contado + v_iniciales + v_abonos + v_recibos, 2),
        'meta',           ROUND(c.compromisos_debia + c.suplidores_debia, 2),
        'falta',          ROUND(GREATEST(c.compromisos_debia + c.suplidores_debia
                                         - (v_contado + v_iniciales + v_abonos + v_recibos), 0), 2),
        'pct',            CASE WHEN (c.compromisos_debia + c.suplidores_debia) > 0
                               THEN ROUND((v_contado + v_iniciales + v_abonos + v_recibos) * 100
                                          / (c.compromisos_debia + c.suplidores_debia), 1) END
      ) FROM cumplimiento c
    ),
    'suplidores_fuera_ventana', (
      SELECT ROUND(COALESCE(SUM(pendiente), 0), 2) FROM cxp
       WHERE pendiente > 0
         AND (vence < v_mes_ini OR vence >= (v_mes_ini + (v_n || ' month')::interval)::date)
    ),

    -- POSICIÓN: lo que tenemos contra lo que debemos. Es lo único de esta
    -- pantalla que no se puede deducir de la tabla de abajo.
    'posicion', json_build_object(
      'caja_bancos',      ROUND(v_bancos, 2),
      'caja_dop',         ROUND(v_caja_dop, 2),
      'caja_usd',         ROUND(v_caja_usd, 2),
      'motos_unidades',   v_motos_cant,
      'motos_valor',      ROUND(v_motos_valor, 2),
      'cartera_cantidad', v_cartera_n,
      'cartera_capital',  ROUND(v_cartera, 2),
      'cartera_interes',  ROUND(v_cartera_int, 2),
      'cartera_mora',     ROUND(v_cartera_mora, 2),
      'cartera_total',    ROUND(v_cartera + v_cartera_int + v_cartera_mora, 2),
      'por_cobrar',       ROUND(v_cxc, 2),
      'por_cobrar_cant',  v_cxc_n,
      'activos',          ROUND(v_bancos + v_motos_valor + v_cartera + v_cartera_int + v_cartera_mora + v_cxc, 2),
      'suplidores',       ROUND(v_cxp, 2),
      'suplidores_cuotas', v_cxp_n,
      'compromisos',      ROUND(v_comp, 2),
      'compromisos_cant', v_comp_n,
      'intercompania',    ROUND(v_inter, 2),
      'deudas_personales',      ROUND(v_personales, 2),
      'deudas_personales_cant', v_personales_n,
      'pasivos',          ROUND(v_cxp + v_comp + v_personales, 2),
      'neta',             ROUND(v_bancos + v_motos_valor + v_cartera + v_cartera_int + v_cartera_mora + v_cxc - v_cxp - v_comp - v_personales, 2)
    ),

    'estado_actual', (
      SELECT json_build_object(
        'mes',                to_char(v_mes_ini, 'YYYY-MM'),
        'compromisos_debia',  ROUND(c.compromisos_debia, 2),
        'compromisos_pagado', ROUND(c.compromisos_pagado, 2),
        'compromisos_cant',   c.compromisos_cant,
        'compromisos_pct',    CASE WHEN c.compromisos_debia > 0
                                   THEN ROUND(c.compromisos_pagado * 100 / c.compromisos_debia, 1) END,
        'suplidores_debia',   ROUND(c.suplidores_debia, 2),
        'suplidores_pagado',  ROUND(c.suplidores_pagado, 2),
        'suplidores_cant',    c.suplidores_cuotas,
        'suplidores_pct',     CASE WHEN c.suplidores_debia > 0
                                   THEN ROUND(c.suplidores_pagado * 100 / c.suplidores_debia, 1) END,
        'total_debia',        ROUND(c.compromisos_debia + c.suplidores_debia, 2),
        'total_pagado',       ROUND(c.compromisos_pagado + c.suplidores_pagado, 2),
        'total_pct',          CASE WHEN (c.compromisos_debia + c.suplidores_debia) > 0
                                   THEN ROUND((c.compromisos_pagado + c.suplidores_pagado) * 100
                                              / (c.compromisos_debia + c.suplidores_debia), 1) END,
        -- Vencida = paso la fecha y TODAVIA SE DEBE. Con "total > pagado"
        -- entraban 7 facturas de TERUEL ya saldadas: en dolares se pagaron
        -- completas, pero a una tasa mas baja que la de la compra, asi que
        -- costaron menos pesos. Esa diferencia es ganancia cambiaria, no
        -- deuda. Es el mismo criterio del detalle que abre con doble clic.
        'cuotas_vencidas_cant',  (SELECT COUNT(*) FROM cxp WHERE vence < v_hoy AND pendiente > 0),
        'cuotas_vencidas_monto', (SELECT ROUND(COALESCE(SUM(pendiente), 0), 2)
                                    FROM cxp WHERE vence < v_hoy AND pendiente > 0)
      ) FROM cumplimiento c
    ),
    'meses', COALESCE((
      SELECT json_agg(json_build_object(
        'mes',              to_char(f.mes, 'YYYY-MM'),
        'compromisos',      ROUND(f.compromisos, 2),
        'compromisos_cant', f.compromisos_cant,
        'suplidores',       ROUND(f.suplidores, 2),
        'suplidores_cant',  f.suplidores_cant,
        'gastos',           f.gastos,
        'total_cubrir',     ROUND(f.compromisos + f.suplidores + f.gastos, 2),
        'cobros',           ROUND(f.cobros, 2),
        'cobros_cant',      f.cobros_cant,
        -- los cobros entran completos; solo lo que sobra hay que venderlo, y
        -- de cada venta queda su margen.
        'facturacion_necesaria',
          CASE WHEN (f.compromisos + f.suplidores + f.gastos - f.cobros) <= 0 THEN 0
               WHEN v_margen IS NULL
                 THEN ROUND(f.compromisos + f.suplidores + f.gastos - f.cobros, 2)
               ELSE ROUND((f.compromisos + f.suplidores + f.gastos - f.cobros) / v_margen, 2) END
      ) ORDER BY f.mes) FROM filas f
    ), '[]'::json),
    'totales', (
      SELECT json_build_object(
        'compromisos',  ROUND(COALESCE(SUM(compromisos), 0), 2),
        'suplidores',   ROUND(COALESCE(SUM(suplidores), 0), 2),
        'gastos',       ROUND(COALESCE(SUM(gastos), 0), 2),
        'total_cubrir', ROUND(COALESCE(SUM(compromisos + suplidores + gastos), 0), 2),
        'cobros',       ROUND(COALESCE(SUM(cobros), 0), 2),
        'falta_cubrir', ROUND(GREATEST(COALESCE(SUM(compromisos + suplidores + gastos - cobros), 0), 0), 2),
        'facturacion_necesaria',
          CASE WHEN COALESCE(SUM(compromisos + suplidores + gastos - cobros), 0) <= 0 THEN 0
               WHEN v_margen IS NULL
                 THEN ROUND(COALESCE(SUM(compromisos + suplidores + gastos - cobros), 0), 2)
               ELSE ROUND(COALESCE(SUM(compromisos + suplidores + gastos - cobros), 0) / v_margen, 2) END
      ) FROM filas
    ),
    'historial_gastos', COALESCE((
      SELECT json_agg(json_build_object(
        'mes', to_char(h.mes, 'YYYY-MM'), 'monto', ROUND(h.monto, 2), 'cant', h.cant
      ) ORDER BY h.mes) FROM hist h
    ), '[]'::json)
  ) INTO v_result;

  RETURN v_result;
END;
$function$;

NOTIFY pgrst, 'reload schema';

DO $$ BEGIN
  IF to_regprocedure('public.registrar_migracion(text)') IS NOT NULL THEN
    PERFORM public.registrar_migracion('gestion_margen_itbis_solo_ncf.sql');
  END IF;
END $$;
