-- =====================================================================
-- SOLICITUD DE COMPRA "A VENCIMIENTO" EN LAS FINANCIERAS (03/12/2026)
-- =====================================================================
-- Pedido del dueño: Odalys (y las demás financieras con financiamiento propio)
-- pueden hacer la solicitud a vencimiento: el cliente paga solo el interés
-- (corriente, día a día) y el capital entero al final del plazo. Al facturar,
-- procesar_financiamiento_propio crea el préstamo igual que "Nuevo Préstamo →
-- A vencimiento" (una línea de capital en fecha_primera + plazo, es_solo_interes,
-- base 30). Frances/simple quedan exactamente igual. Tomado de prod.
-- =====================================================================

ALTER TABLE public.solicitudes_compras DROP CONSTRAINT IF EXISTS solicitudes_compras_tipo_financiamiento_check;
ALTER TABLE public.solicitudes_compras ADD CONSTRAINT solicitudes_compras_tipo_financiamiento_check
  CHECK (tipo_financiamiento = ANY (ARRAY['frances'::text, 'simple'::text, 'diario'::text, 'vencimiento'::text]));

CREATE OR REPLACE FUNCTION public.procesar_financiamiento_propio(p_factura_id uuid, p_solicitud_id uuid)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant      uuid := public.get_user_tenant();
  v_cfg_tipo    text;
  v_cfg_fin     boolean;
  sol           record;
  fac           record;
  v_inicial     numeric;
  v_capital     numeric;
  v_metodo      text;
  v_origen      text;
  buyer_codigo  text;
  buyer_nombre  text;
  v_cli         uuid;
  v_prestamo_id uuid;
  v_numero      text;
  v_seq         int;
  v_aseq        bigint;
  v_ad_numero   text;
  v_cuotas      json;
  c             jsonb;
  v_fecha1      date;
  v_mora        numeric := 0;
  v_adj         numeric := 0;
  v_adic        numeric := 0;
  v_cap         numeric;
  v_int         numeric;
  v_cuota_m     numeric;
  v_venc        boolean;
BEGIN
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'No se pudo determinar el tenant'; END IF;

  SELECT financiamiento_tipo, COALESCE(feat_financiera, false)
    INTO v_cfg_tipo, v_cfg_fin
  FROM public.config_empresa WHERE tenant_id = v_tenant;
  IF COALESCE(v_cfg_tipo, 'propio') <> 'propio' OR NOT v_cfg_fin THEN
    RAISE EXCEPTION 'La empresa no esta configurada para financiamiento propio (financiamiento_tipo=propio + feat_financiera)';
  END IF;

  SELECT * INTO sol FROM public.solicitudes_compras WHERE id = p_solicitud_id AND tenant_id = v_tenant;
  IF NOT FOUND THEN RAISE EXCEPTION 'Solicitud no encontrada'; END IF;
  SELECT * INTO fac FROM public.facturas WHERE id = p_factura_id AND tenant_id = v_tenant;
  IF NOT FOUND THEN RAISE EXCEPTION 'Factura no encontrada'; END IF;

  v_inicial := round(COALESCE(sol.inicial, 0), 2);
  v_adic    := round(COALESCE(sol.adicional, 0), 2);
  v_capital := round(COALESCE(NULLIF(sol.financiamiento, 0), COALESCE(fac.total, 0) - v_inicial), 2);
  IF v_capital <= 0 THEN
    RETURN json_build_object('ok', false, 'motivo', 'capital <= 0; no se crea financiamiento');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.prestamos
    WHERE tenant_id = v_tenant AND notas LIKE '%[FT:' || p_factura_id::text || ']%'
  ) THEN
    RETURN json_build_object('ok', true, 'motivo', 'ya procesado', 'factura_id', p_factura_id);
  END IF;

  buyer_codigo := NULLIF(btrim(COALESCE(sol.cliente_rnc, '')), '');
  buyer_nombre := COALESCE(NULLIF(btrim(COALESCE(sol.cliente_nombre, '')), ''), 'CLIENTE');

  SELECT id INTO v_cli FROM public.clientes
   WHERE tenant_id = v_tenant AND id = sol.cliente_id LIMIT 1;
  IF v_cli IS NULL AND buyer_codigo IS NOT NULL THEN
    SELECT id INTO v_cli FROM public.clientes
     WHERE tenant_id = v_tenant AND (codigo = buyer_codigo OR rnc = buyer_codigo)
     LIMIT 1;
  END IF;
  IF v_cli IS NULL THEN
    BEGIN
      INSERT INTO public.clientes (tenant_id, codigo, nombre, rnc, autorizar_credito, limite_credito, mora_pct, activo)
      VALUES (v_tenant, buyer_codigo, buyer_nombre, buyer_codigo, true, COALESCE(sol.total_pagares, 0), 0, true)
      RETURNING id INTO v_cli;
    EXCEPTION WHEN unique_violation THEN
      SELECT id INTO v_cli FROM public.clientes
       WHERE tenant_id = v_tenant AND (codigo = buyer_codigo OR rnc = buyer_codigo)
       LIMIT 1;
    END;
  END IF;
  IF v_cli IS NULL THEN
    RAISE EXCEPTION 'No se pudo crear/encontrar el cliente comprador (codigo=%, nombre=%)', buyer_codigo, buyer_nombre;
  END IF;

  SELECT COALESCE(mora_pct, 0) INTO v_mora
  FROM public.clientes WHERE id = v_cli;
  v_mora := COALESCE(v_mora, 0);

  -- (03/12/2026) A vencimiento: el cliente paga solo el interés (corre día a día)
  -- y el capital entero al final del plazo, igual que el préstamo a vencimiento
  -- de Nuevo Préstamo (crear_prestamo): es_solo_interes + mes comercial (30).
  v_metodo := CASE sol.tipo_financiamiento WHEN 'frances' THEN 'frances' WHEN 'vencimiento' THEN 'vencimiento' ELSE 'simple' END;
  v_venc   := (v_metodo = 'vencimiento');
  v_fecha1 := COALESCE(sol.fecha_vencimiento, (current_date + interval '1 month')::date);
  v_adj    := round(COALESCE(sol.cuota_ajustada, 0), 2);
  v_origen := 'Origen: factura #' || fac.numero || ' (financiamiento propio) | Comprador: ' || buyer_nombre
              || ' [FT:' || p_factura_id::text || ']';

  -- Prestamo + cuotas (secuencia a prueba de números legacy)
  SELECT COALESCE(MAX(t.n), 0) + 1 INTO v_seq
  FROM (
    SELECT substring(numero from 4)::bigint AS n
    FROM public.prestamos
    WHERE tenant_id = v_tenant AND numero ~ '^PT-\d+$'
  ) t
  WHERE t.n < 9000000;
  v_numero := 'PT-' || lpad(v_seq::text, 7, '0');

  INSERT INTO public.prestamos (
    tenant_id, numero, cliente_id, tipo, metodo_interes, monto_capital,
    tasa_interes, plazo_cuotas, frecuencia, mora_pct, fecha_primera_cuota, garantia, notas,
    es_solo_interes, base_interes_dias, fecha_inicio
  ) VALUES (
    v_tenant, v_numero, v_cli, 'financiamiento', v_metodo, v_capital,
    COALESCE(sol.tasa_interes, 0), GREATEST(COALESCE(sol.tiempo_meses, 1), 1),
    COALESCE(sol.frecuencia, 'mensual'), v_mora, v_fecha1,
    NULLIF(btrim(COALESCE(sol.chasis, '')), ''), v_origen,
    v_venc, CASE WHEN v_venc THEN 30 ELSE 365 END,  -- 365 = el valor por defecto de siempre
    -- Ancla del interés corriente (solo a vencimiento): el día de la factura en hora
    -- de RD, nunca futura. Frances/simple: CURRENT_DATE, el valor por defecto de siempre.
    CASE WHEN v_venc THEN LEAST(COALESCE((fac.fecha AT TIME ZONE 'America/Santo_Domingo')::date, current_date), current_date)
         ELSE current_date END
  ) RETURNING id INTO v_prestamo_id;

  v_cuotas := public.calc_amortizacion(
    v_capital, COALESCE(sol.tasa_interes, 0), GREATEST(COALESCE(sol.tiempo_meses, 1), 1),
    v_metodo, COALESCE(sol.frecuencia, 'mensual'), v_fecha1
  );
  FOR c IN SELECT * FROM jsonb_array_elements(v_cuotas::jsonb) LOOP
    v_cap := (c->>'capital')::numeric;
    -- En 'vencimiento' la única línea es capital puro: la cuota ajustada no aplica.
    IF v_adj > 0 AND NOT v_venc THEN
      -- Cuota ajustada: la cuota es la redondeada, el interés absorbe el ajuste
      v_cuota_m := v_adj;
      v_int     := round(v_adj - v_cap, 2);
    ELSE
      v_cuota_m := (c->>'monto_cuota')::numeric;
      v_int     := (c->>'interes')::numeric;
    END IF;
    INSERT INTO public.prestamo_cuotas (
      tenant_id, prestamo_id, numero_cuota, fecha_vencimiento, capital, interes, monto_cuota
    ) VALUES (
      v_tenant, v_prestamo_id, (c->>'numero_cuota')::int, (c->>'fecha_vencimiento')::date,
      v_cap, v_int, v_cuota_m
    );
  END LOOP;

  -- ADICIONAL (completivo del inicial): partida cobrable AD-
  IF v_adic > 0 THEN
    SELECT COALESCE(MAX((regexp_replace(numero, '\D','','g'))::bigint), 0) + 1
      INTO v_aseq
    FROM public.prestamo_cargos
    WHERE tenant_id = v_tenant AND numero ~ '^A[BD]-\d+$';
    v_ad_numero := 'AD-' || lpad(v_aseq::text, 7, '0');

    INSERT INTO public.prestamo_cargos (
      tenant_id, numero, cliente_id, prestamo_id, tipo, concepto, fecha, monto
    ) VALUES (
      v_tenant, v_ad_numero, v_cli, v_prestamo_id,
      'ADICIONAL', 'Completivo del inicial - factura #' || fac.numero,
      COALESCE(sol.adicional_fecha, v_fecha1), v_adic
    );
  END IF;

  UPDATE public.facturas
     SET monto_pendiente = 0,
         estado = 'PAGADA'
   WHERE id = p_factura_id AND tenant_id = v_tenant;

  UPDATE public.facturas_detalle
     SET descripcion = COALESCE(descripcion, '') || ' | FINANCIADO: ' || v_numero
   WHERE factura_id = p_factura_id;

  RETURN json_build_object(
    'ok', true,
    'prestamo_numero', v_numero,
    'capital', v_capital,
    'cuota_ajustada', v_adj,
    'adicional', v_adic,
    'adicional_numero', v_ad_numero,
    'cliente_id', v_cli,
    'comprador', buyer_nombre
  );
END;
$function$;

-- Comprobación (sin escribir nada): el cálculo a vencimiento da una sola línea.
SELECT public.calc_amortizacion(100000, 3, 12, 'vencimiento', 'mensual', DATE '2027-01-03') AS prueba_vencimiento;

SELECT public.registrar_migracion('solicitud_a_vencimiento.sql');
