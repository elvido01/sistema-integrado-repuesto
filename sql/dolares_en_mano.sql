-- ============================================================
-- EFECTIVO DE LA CAJA EN DÓLARES: QUE NO SE RESTE DOS VECES
-- ============================================================
-- (30/11/2026) Pagarle a un suplidor con los billetes de la caja en dólares
-- bajaba esa caja Y además el cierre en pesos (la forma decía "Efectivo"). El
-- dueño: arreglarlo de aquí en adelante; los cierres y pagos viejos no se tocan.
-- Ahora la pantalla guarda la forma 'Dólares en mano' (src/lib/saleDeLaCuenta.js):
-- el cierre y la caja de hoy del panel solo miran '%efectivo%'.
-- Aquí: corregir_forma_pago_suplidor (copiada de PRODUCCIÓN) la entiende.
-- ============================================================
CREATE OR REPLACE FUNCTION public.corregir_forma_pago_suplidor(p_pago_id uuid, p_formas_pago jsonb, p_cuenta_id uuid DEFAULT NULL::uuid)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant   uuid := public.get_user_tenant();
  v_yo       text;
  v_pago     record;
  v_suma     numeric := 0;
  v_pesos    numeric := 0;   -- lo que sale de la cuenta, en RD$
  v_monto    numeric := 0;   -- lo mismo, ya en la moneda de la cuenta
  v_moneda   text;
  v_cuenta   text;
  v_prov     text;
  v_borrados int := 0;
  v_mov      uuid;
BEGIN
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'Sin empresa'; END IF;
  SELECT nombre INTO v_yo FROM public.config_empresa WHERE tenant_id = v_tenant;

  SELECT * INTO v_pago FROM public.pagos_suplidores
  WHERE id = p_pago_id AND tenant_id = v_tenant;
  IF v_pago.id IS NULL THEN
    RETURN json_build_object('ok', false, 'motivo', 'Ese pago no es de esta empresa');
  END IF;
  IF COALESCE(v_pago.anulado, false) THEN
    RETURN json_build_object('ok', false, 'motivo', 'El pago esta anulado: no hay nada que corregir');
  END IF;

  IF jsonb_typeof(p_formas_pago) <> 'array' OR jsonb_array_length(p_formas_pago) = 0 THEN
    RETURN json_build_object('ok', false, 'motivo', 'Hace falta al menos una forma de pago');
  END IF;

  -- Las formas tienen que sumar lo que se pago. Si no, el pago quedaria
  -- diciendo una cosa y el detalle otra, que es peor que el error original.
  SELECT COALESCE(SUM((f ->> 'monto')::numeric), 0) INTO v_suma
  FROM jsonb_array_elements(p_formas_pago) f;

  IF abs(v_suma - COALESCE(v_pago.monto_pagado, 0)) > 0.01 THEN
    RETURN json_build_object('ok', false, 'motivo',
      format('Las formas suman %s y el pago fue de %s', v_suma, v_pago.monto_pagado));
  END IF;

  IF p_cuenta_id IS NOT NULL THEN
    SELECT c.moneda, c.banco || COALESCE(' — ' || c.alias, '')
      INTO v_moneda, v_cuenta
    FROM public.cuentas_bancarias c WHERE c.id = p_cuenta_id;
    IF v_moneda IS NULL THEN
      RETURN json_build_object('ok', false, 'motivo', 'Esa cuenta no existe');
    END IF;
  END IF;

  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_formas_pago) f WHERE f ->> 'forma' = 'Dólares en mano')
     AND COALESCE(v_moneda, 'DOP') = 'DOP' THEN
    RETURN json_build_object('ok', false, 'motivo', 'Los dolares en mano salen de una caja en dolares');
  END IF;

  -- Una pantalla abierta de antes manda 'Efectivo' con la cuenta en divisa: se
  -- guarda como dólares en mano para que el cierre no lo reste también.
  IF v_moneda IS NOT NULL AND v_moneda <> 'DOP' AND NOT EXISTS (
       SELECT 1 FROM jsonb_array_elements(p_formas_pago) f
        WHERE f ->> 'forma' NOT IN ('Efectivo', 'Dólares en mano')) THEN
    SELECT jsonb_agg(f || jsonb_build_object('forma', 'Dólares en mano')) INTO p_formas_pago
      FROM jsonb_array_elements(p_formas_pago) f;
  END IF;

  -- >>> LO QUE SALE DE LA CUENTA <<<
  -- Transferencia y cheque, siempre. Efectivo, solo si la cuenta no es en
  -- pesos: los dolares en mano salen de la caja en dolares, los pesos en
  -- mano los resta el cierre de caja. (src/lib/saleDeLaCuenta.js)
  SELECT COALESCE(SUM((f ->> 'monto')::numeric), 0) INTO v_pesos
  FROM jsonb_array_elements(p_formas_pago) f
  -- (30/11/2026) 'Dólares en mano' = efectivo de la caja en dólares: no lo resta el cierre.
  WHERE f ->> 'forma' IN ('Transferencia', 'Cheque', 'Dólares en mano');

  IF v_pesos > 0 AND p_cuenta_id IS NULL THEN
    RETURN json_build_object('ok', false, 'motivo', 'Dime de que cuenta sale el dinero');
  END IF;

  -- A una cuenta en divisa no se le restan pesos: le dejaria el saldo
  -- inventado, que es peor que no moverla.
  IF v_pesos > 0 AND v_moneda <> 'DOP' THEN
    IF COALESCE(v_pago.tasa_cambio, 0) <= 0 THEN
      RETURN json_build_object('ok', false, 'motivo',
        format('La cuenta esta en %s y el pago no tiene tasa guardada: no se sabe cuanto salio de ella', v_moneda));
    END IF;
    v_monto := round(v_pesos / v_pago.tasa_cambio, 2);
  ELSE
    v_monto := v_pesos;
  END IF;

  -- >>> FUERA EL MOVIMIENTO VIEJO <<<
  -- Por el id del pago, que no se repite. Y para los viejos que aun no estan
  -- atados, por el numero DENTRO del concepto: ademas se exige que la
  -- empresa cuadre —o el movimiento es de esta empresa, o su concepto dice
  -- "· via <esta empresa>"—. Sin eso, corregir el PS-000003 de una empresa
  -- le borraba el suyo a la otra, porque las cuentas son compartidas.
  DELETE FROM public.movimientos_bancarios mb
   WHERE mb.origen_tipo = 'pago_suplidor'
     AND (
       mb.origen_id = p_pago_id
       OR (
         mb.origen_id IS NULL
         AND mb.concepto LIKE '%(' || v_pago.numero || ')%'
         AND (mb.tenant_id = v_tenant OR mb.concepto LIKE '%· vía ' || v_yo)
       )
     );
  GET DIAGNOSTICS v_borrados = ROW_COUNT;

  UPDATE public.pagos_suplidores
     SET formas_pago = p_formas_pago
   WHERE id = p_pago_id AND tenant_id = v_tenant;

  IF v_monto > 0 THEN
    SELECT nombre INTO v_prov FROM public.proveedores WHERE id = v_pago.suplidor_id;
    v_mov := public.registrar_movimiento_bancario_compartido(
      p_cuenta_id  => p_cuenta_id,
      p_tipo       => 'SALIDA',
      p_monto      => v_monto,
      p_concepto   => format('Pago suplidor %s (%s)', COALESCE(v_prov, ''), v_pago.numero),
      p_referencia => COALESCE(NULLIF(btrim((p_formas_pago -> 0) ->> 'referencia'), ''), v_pago.numero),
      p_origen_tipo=> 'pago_suplidor',
      p_origen_id  => p_pago_id,
      p_fecha      => v_pago.fecha
    );
  END IF;

  RETURN json_build_object(
    'ok', true,
    'numero', v_pago.numero,
    'movimientos_borrados', v_borrados,
    'movimiento_nuevo', v_mov,
    'monto_banco', v_pesos,          -- se mantiene por compatibilidad
    'monto_cuenta', v_monto,
    'moneda_cuenta', v_moneda,
    'cuenta', v_cuenta
  );
END $function$;

SELECT public.registrar_migracion('dolares_en_mano.sql');
