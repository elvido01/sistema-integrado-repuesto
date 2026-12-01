-- ============================================================
-- EL CAMBIO DE MES NO CAMBIA EL EXCEDENTE
-- ============================================================
-- (01/12/2026) El día 1 rodar_ancla_caja congela el excedente como saldo inicial,
-- pero con una fórmula VIEJA: no restaba los préstamos en efectivo ni el efectivo
-- movido a cuentas, y restaba completa la nómina ya pagada como gasto. A
-- MotoPréstamos Los Naranjos le aparecieron RD$851,968.86 de la noche a la mañana.
--   1. Una sola cuenta (private._excedente_tramo, copiada de la del panel en
--      PRODUCCIÓN) para el panel y para el cambio de mes.
--   2. Se corrige el saldo inicial de diciembre de las cuatro financieras, solo
--      por noviembre y solo si sigue siendo el que dejó el cambio de mes.
-- Idempotente.
-- ============================================================

CREATE OR REPLACE FUNCTION private._excedente_tramo(p_tenant uuid, p_desde date, p_hasta date)
RETURNS numeric
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'private'
AS $function$
DECLARE
  v_a timestamptz := (p_desde::timestamp AT TIME ZONE 'America/Santo_Domingo');
  v_b timestamptz := COALESCE((p_hasta::timestamp AT TIME ZONE 'America/Santo_Domingo'), 'infinity'::timestamptz);
BEGIN
  RETURN
    COALESCE((SELECT SUM(total - COALESCE(retenido_no_cobrado, 0)) FROM public.facturas
        WHERE tenant_id = p_tenant AND created_at >= v_a AND created_at < v_b
          AND forma_pago ILIKE 'contado' AND COALESCE(estado, '') <> 'ANULADA'), 0)
    + COALESCE((SELECT SUM(monto_pagado) FROM public.recibos_ingreso
        WHERE tenant_id = p_tenant AND created_at >= v_a AND created_at < v_b
          AND COALESCE(anulado, false) = false), 0)
    - COALESCE((SELECT SUM(public.compromiso_efectivo_pendiente(id, monto)) FROM public.compromisos
        WHERE tenant_id = p_tenant AND fecha_pago >= v_a AND fecha_pago < v_b
          AND activo = false), 0)
    - COALESCE((SELECT SUM(monto_pagado) FROM public.pagos_suplidores
        WHERE tenant_id = p_tenant AND created_at >= v_a AND created_at < v_b
          AND COALESCE(anulado, false) = false), 0)
    -- compra de contado: solo lo que salio de la gaveta. Las lineas de
    -- "Monto Pagado" dicen de donde salio; sin lineas se asume efectivo,
    -- que es como se venia tratando.
    - COALESCE((
        SELECT SUM(
          CASE WHEN jsonb_typeof(COALESCE(co.pagos, '[]'::jsonb)) = 'array'
                AND jsonb_array_length(COALESCE(co.pagos, '[]'::jsonb)) > 0
               THEN COALESCE((SELECT SUM((f->>'monto')::numeric)
                              FROM jsonb_array_elements(co.pagos) f
                              WHERE COALESCE(f->>'tipo', '01') = '01'
                                 OR lower(COALESCE(f->>'forma','')) LIKE '%efectivo%'), 0)
               ELSE COALESCE(co.total_compra, 0) END)
        FROM public.compras co
        WHERE co.tenant_id = p_tenant AND co.created_at >= v_a AND co.created_at < v_b
          AND co.forma_pago ILIKE 'contado' AND COALESCE(co.estado, '') <> 'ANULADA'
      ), 0)
    - COALESCE((SELECT SUM(monto) FROM public.gastos_diarios
        WHERE tenant_id = p_tenant AND fecha >= p_desde AND (p_hasta IS NULL OR fecha < p_hasta)
          AND COALESCE(anulado, false) = false
          AND cuenta_bancaria_id IS NULL
          AND COALESCE(afecta_caja, true) = true), 0)
    -- (04/11/2026) La comision pagada por TRANSFERENCIA ya no se resta aqui:
    -- sale de la cuenta bancaria (movimientos_bancarios, origen 'comision'),
    -- no de la caja. La de EFECTIVO sigue entrando como gasto diario.
    - COALESCE((SELECT SUM(monto_capital) FROM public.prestamos
        WHERE tenant_id = p_tenant AND created_at >= v_a AND created_at < v_b
          AND desembolso IS NOT NULL), 0)
    -- (24/10/2026) efectivo movido de la caja a una cuenta (compra de dólares, depósito)
    - COALESCE((SELECT SUM(monto_caja) FROM public.caja_depositos
        WHERE tenant_id = p_tenant AND fecha >= p_desde AND (p_hasta IS NULL OR fecha < p_hasta) AND NOT anulado), 0);
END $function$;

REVOKE ALL ON FUNCTION private._excedente_tramo(uuid, date, date) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_caja_excedente_dashboard()
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant      uuid := public.get_user_tenant();
  v_seed        numeric := 0;
  v_anchor_date date := DATE '1970-01-01';
  v_anchor_ts   timestamptz;
  v_today       date := (now() AT TIME ZONE 'America/Santo_Domingo')::date;
  v_today_ts    timestamptz;
  v_mes_ini     date := date_trunc('month', (now() AT TIME ZONE 'America/Santo_Domingo')::date)::date;
  v_excedente   numeric := 0;
  v_caja_hoy    numeric := 0;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'No se pudo determinar el tenant del usuario';
  END IF;

  SELECT COALESCE(saldo_inicial_caja, 0),
         COALESCE(caja_historial_desde, DATE '1970-01-01')
    INTO v_seed, v_anchor_date
  FROM public.config_empresa
  WHERE tenant_id = v_tenant
  LIMIT 1;

  -- >>> EL ANCLA NUNCA PUEDE SER DE MAÑANA <<<
  -- (2026-08-19) A REPUESTOS MORLA se le quedo `caja_historial_desde` en
  -- 2026-08-20 estando a 19, tecleada por error. El campo aceptaba fechas
  -- que todavia no han llegado y nada avisaba de lo que eso provocaba.
  --
  -- El resultado fue un dashboard entero en cero: el periodo quedaba
  -- "20/08 → 19/08", un rango al reves donde no cabe ni un movimiento. Y no
  -- decia que estuviera roto — decia "Sin movimientos registrados en este
  -- periodo", que es exactamente lo que uno leeria si el negocio no hubiera
  -- vendido nada. Ese dia se habian facturado RD$9,838.25.
  --
  -- Ignorar lo anterior a una fecha que todavia no llego no significa nada.
  -- Se recorta a hoy: con un ancla mala se ve el dia de hoy, que es poco
  -- pero es verdad, en vez de un cero que miente.
  v_anchor_date := LEAST(v_anchor_date, v_today);

  v_anchor_ts := (v_anchor_date::timestamp AT TIME ZONE 'America/Santo_Domingo');
  v_today_ts  := (v_today::timestamp     AT TIME ZONE 'America/Santo_Domingo');

  -- ---------- EXCEDENTE (efectivo + banco acumulado; NO se toca) ----------
  -- (01/12/2026) La MISMA cuenta que usa rodar_ancla_caja al cambiar de mes.
  v_excedente := v_seed + private._excedente_tramo(v_tenant, v_anchor_date, NULL);

  -- ---------- CAJA DE HOY (efectivo físico del día = "Efectivo en Caja") ----------
  v_caja_hoy :=
      COALESCE((SELECT SUM(total - COALESCE(retenido_no_cobrado, 0)) FROM public.facturas
        WHERE tenant_id = v_tenant AND created_at >= v_today_ts
          AND forma_pago ILIKE 'contado' AND COALESCE(estado, '') <> 'ANULADA'), 0)
    -- recibos: SOLO la porción en efectivo y por FECHA real (igual que el cierre)
    + COALESCE((
        SELECT SUM(
          CASE
            WHEN jsonb_typeof(COALESCE(ri.formas_pago, '[]'::jsonb)) = 'array'
                 AND jsonb_array_length(COALESCE(ri.formas_pago, '[]'::jsonb)) > 0
            THEN COALESCE((
                   SELECT SUM((f->>'monto')::numeric)
                   FROM jsonb_array_elements(COALESCE(ri.formas_pago, '[]'::jsonb)) f
                   WHERE lower(COALESCE(f->>'forma','')) LIKE '%efectivo%'
                 ), 0)
            ELSE COALESCE(ri.monto_pagado, 0)
          END
        )
        FROM public.recibos_ingreso ri
        WHERE ri.tenant_id = v_tenant
          AND ri.fecha = v_today
          AND COALESCE(ri.anulado, false) = false
      ), 0)
    - COALESCE((SELECT SUM(monto) FROM public.gastos_diarios
        WHERE tenant_id = v_tenant AND fecha = v_today
          AND COALESCE(anulado, false) = false
          AND cuenta_bancaria_id IS NULL
          AND COALESCE(afecta_caja, true) = true), 0)
    -- LO QUE FALTABA: la compra de contado pagada en efectivo sale de la
    -- gaveta el mismo dia. Sin esto el cierre pedia un efectivo que ya no
    -- estaba: OC-0007, 31/07, RD$50,000.
    - COALESCE((
        SELECT SUM(
          CASE WHEN jsonb_typeof(COALESCE(co.pagos, '[]'::jsonb)) = 'array'
                AND jsonb_array_length(COALESCE(co.pagos, '[]'::jsonb)) > 0
               THEN COALESCE((SELECT SUM((f->>'monto')::numeric)
                              FROM jsonb_array_elements(co.pagos) f
                              WHERE COALESCE(f->>'tipo', '01') = '01'
                                 OR lower(COALESCE(f->>'forma','')) LIKE '%efectivo%'), 0)
               ELSE COALESCE(co.total_compra, 0) END)
        FROM public.compras co
        WHERE co.tenant_id = v_tenant AND co.created_at >= v_today_ts
          AND co.forma_pago ILIKE 'contado' AND COALESCE(co.estado, '') <> 'ANULADA'
      ), 0)
    - COALESCE((
        SELECT SUM((f->>'monto')::numeric)
        FROM public.pagos_suplidores ps,
             jsonb_array_elements(COALESCE(ps.formas_pago, '[]'::jsonb)) f
        WHERE ps.tenant_id = v_tenant
          AND ps.created_at >= v_today_ts
          AND COALESCE(ps.anulado, false) = false
          AND (f->>'forma') ILIKE '%efectivo%'
      ), 0)
    - COALESCE((SELECT SUM(public.compromiso_efectivo_pendiente(id, monto)) FROM public.compromisos
        WHERE tenant_id = v_tenant AND activo = false
          AND fecha_pago >= v_today_ts
          AND COALESCE(forma_pago, 'Efectivo') ILIKE '%efectivo%'), 0)
    - COALESCE((SELECT SUM(monto_capital) FROM public.prestamos
        WHERE tenant_id = v_tenant AND created_at >= v_today_ts
          AND desembolso ILIKE 'efectivo'), 0)
    -- (24/10/2026) efectivo movido hoy de la caja a una cuenta
    - COALESCE((SELECT SUM(monto_caja) FROM public.caja_depositos
        WHERE tenant_id = v_tenant AND fecha = v_today AND NOT anulado), 0);

  RETURN json_build_object(
    'excedente',     ROUND(v_excedente, 2),
    'caja_hoy',      ROUND(v_caja_hoy, 2),
    'saldo_inicial', ROUND(v_seed, 2),
    'anchor',        v_anchor_date,
    'debe_rodar',    (v_anchor_date < v_mes_ini)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.rodar_ancla_caja()
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant      uuid := public.get_user_tenant();
  v_seed        numeric := 0;
  v_anchor_date date := DATE '1970-01-01';
  v_corte       date := date_trunc('month', (now() AT TIME ZONE 'America/Santo_Domingo')::date)::date;
  v_fold        numeric := 0;
  v_nuevo_saldo numeric := 0;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'No se pudo determinar el tenant del usuario';
  END IF;

  -- FOR UPDATE: dos pantallas abiertas a la vez el día 1 no lo ruedan dos veces.
  SELECT COALESCE(saldo_inicial_caja, 0),
         COALESCE(caja_historial_desde, DATE '1970-01-01')
    INTO v_seed, v_anchor_date
  FROM public.config_empresa
  WHERE tenant_id = v_tenant
  LIMIT 1
  FOR UPDATE;

  IF v_anchor_date >= v_corte THEN
    RETURN json_build_object('rodada', false, 'anchor', v_anchor_date, 'saldo_inicial', ROUND(v_seed, 2));
  END IF;

  -- La misma cuenta del panel: el excedente del 31 y el del 1 tienen que ser iguales.
  v_fold := private._excedente_tramo(v_tenant, v_anchor_date, v_corte);
  v_nuevo_saldo := v_seed + v_fold;

  UPDATE public.config_empresa
     SET saldo_inicial_caja   = v_nuevo_saldo,
         caja_historial_desde = v_corte
   WHERE tenant_id = v_tenant;

  RETURN json_build_object(
    'rodada',        true,
    'anchor',        v_corte,
    'saldo_inicial', ROUND(v_nuevo_saldo, 2),
    'congelado',     ROUND(v_fold, 2)
  );
END;
$function$;

-- Lo que noviembre trajo de más (o de menos) al rodar hoy. El saldo esperado
-- evita corregir dos veces o pisar uno puesto a mano.
UPDATE public.config_empresa c
   SET saldo_inicial_caja = c.saldo_inicial_caja - x.de_mas
  FROM (VALUES ('766fe3d6-6885-4f2b-b2cc-1a91db696fb4'::uuid, 2076863.984, 851968.86),
               ('c07a1d07-1e2f-4b3c-9d4a-107a10500007'::uuid,  824016.76,  337200.00),
               ('160f0230-ed68-4d43-a569-8abafa8134a3'::uuid,  335145.00,  208450.00),
               ('c05a1d05-0d1e-4a2b-8c3f-0da1e5000005'::uuid,  790509.27,  -68200.00)) x(tenant, era, de_mas)
 WHERE c.tenant_id = x.tenant AND c.caja_historial_desde = DATE '2026-12-01'
   AND abs(c.saldo_inicial_caja - x.era) < 0.01;

SELECT public.registrar_migracion('excedente_cambio_de_mes.sql');

SELECT nombre, round(saldo_inicial_caja, 2) AS saldo_inicial, caja_historial_desde
  FROM public.config_empresa
 WHERE tenant_id IN ('766fe3d6-6885-4f2b-b2cc-1a91db696fb4', 'c07a1d07-1e2f-4b3c-9d4a-107a10500007',
                     '160f0230-ed68-4d43-a569-8abafa8134a3', 'c05a1d05-0d1e-4a2b-8c3f-0da1e5000005');
