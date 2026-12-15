-- 15/12/2026 Pago a TERUEL & COMPANIA SRL en MotoPréstamos los Naranjos.
-- Recibo de Teruel T02-00115767 (15-12-26), US$2,000.00, "ABONO NOV AL 62.50 DEP POP".
-- Sale de la CAJA CHICA — Dólares (la única cuenta en US$ de MotoPréstamos).
-- Se graba con las MISMAS funciones que usa la pantalla Pago a Suplidores
-- (procesar_pago_suplidor → registrar_movimiento_bancario_compartido →
-- sincronizar_pago_a_dealer → set_tasa_dia), como el usuario de MotoPréstamos.
--
-- EJECUTADO 15/12/2026 19:31 UTC (PS-000026). El bloque de duplicado impide
-- correrlo otra vez. Revisión code-review high 15/12: se endureció después
-- (nulos, cuenta en US$, fecha fija, resultado del dealer). Verificado en la
-- base: fechas 15/12, saldos correctos, sin duplicado; el dealer no aplica
-- (ningún pagaré tiene factura del dealer). Queda 1 centavo: encabezado
-- RD$125,000.00 y detalle RD$125,000.01 por redondeo línea a línea.
--
-- Reparto (decisión del dueño 15/12: según el recibo; los US$413 de la
-- F30000106841, que no existe en MotoFlow, al pagaré más viejo; tasa 62.50):
--   F30000106027  US$311.75 → pagaré 5/6 (le quedaban 79.36) + 232.39 al 4/6
--   F30000106772  US$931.00 → pagaré 4/15 (930.90) + 0.10 al 5/15
--   F30000107981  US$344.25 → pagaré 3/4
--   (F30000106841) US$413.00 → 0.48 al 6/6 de F30000104295 + 412.52 al 6/6 de F30000105109
--   Total US$2,000.00 = RD$125,000.00 a 62.50

SELECT set_config('request.jwt.claims', '{"sub":"ebb94ffc-9c5c-419a-889d-a354964f57bc","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  c_tasa constant numeric := 62.50;
  c_mp constant uuid := '766fe3d6-6885-4f2b-b2cc-1a91db696fb4';
  c_cuenta constant uuid := '3b66d449-dab9-4eee-9ec5-13524a7f93f7'; -- CAJA CHICA — Dólares
  c_suplidor constant uuid := '39f839dc-79e7-409e-bafc-9d9d60f6f3ba';
  c_ref constant text := 'T02-00115767 DEP POP';
  v_abonos jsonb := '[
    {"numero":"CAM-FIN-06027-05","usd":79.36},
    {"numero":"CAM-FIN-06027-04","usd":232.39},
    {"numero":"CAM-OC-0005-04","usd":930.90},
    {"numero":"CAM-OC-0005-05","usd":0.10},
    {"numero":"CAM-OC-0009-03","usd":344.25},
    {"numero":"CAM-FIN-04295-06","usd":0.48},
    {"numero":"CAM-FIN-05109-06","usd":412.52}
  ]';
  a jsonb;
  v_compra record;
  v_detalles jsonb := '[]';
  v_total_usd numeric := 0;
  v_num text;
  v_pago_id uuid;
  v_sync json;
BEGIN
  IF public.get_user_tenant() IS DISTINCT FROM c_mp THEN
    RAISE EXCEPTION 'El usuario no resuelve a MotoPréstamos';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.cuentas_bancarias
                 WHERE id = c_cuenta AND tenant_id = c_mp AND moneda = 'USD') THEN
    RAISE EXCEPTION 'La cuenta no es la caja en US$ de MotoPréstamos';
  END IF;
  -- No grabar dos veces el mismo recibo (ni el mismo monto hoy desde la pantalla).
  IF EXISTS (SELECT 1 FROM public.pagos_suplidores
             WHERE tenant_id = c_mp AND suplidor_id = c_suplidor AND fecha = '2026-12-15'
               AND NOT COALESCE(anulado, false)) THEN
    RAISE EXCEPTION 'Ya hay un pago a Teruel con fecha 15/12: revisar antes de grabar otro';
  END IF;
  IF EXISTS (SELECT 1 FROM public.pagos_suplidores
             WHERE tenant_id = c_mp AND formas_pago::text ILIKE '%T02-00115767%') THEN
    RAISE EXCEPTION 'El recibo T02-00115767 ya está grabado';
  END IF;

  FOR a IN SELECT * FROM jsonb_array_elements(v_abonos) LOOP
    SELECT id, COALESCE(pendiente_usd, total_usd) AS pendiente_usd, moneda INTO STRICT v_compra FROM public.compras
     WHERE tenant_id = c_mp AND suplidor_id = c_suplidor AND numero = a->>'numero' AND estado = 'PENDIENTE';
    IF v_compra.moneda IS DISTINCT FROM 'USD' OR v_compra.pendiente_usd IS NULL THEN
      RAISE EXCEPTION 'No encontré el pagaré % en US$', a->>'numero';
    END IF;
    IF (a->>'usd')::numeric > v_compra.pendiente_usd + 0.001 THEN
      RAISE EXCEPTION 'El pagaré % debe US$% y se le abonan US$%', a->>'numero', v_compra.pendiente_usd, a->>'usd';
    END IF;
    v_detalles := v_detalles || jsonb_build_array(jsonb_build_object(
      'compra_id', v_compra.id,
      'monto_abonado', round((a->>'usd')::numeric * c_tasa, 2),
      'abonado_usd', (a->>'usd')::numeric));
    v_total_usd := v_total_usd + (a->>'usd')::numeric;
  END LOOP;
  IF v_total_usd <> 2000.00 THEN
    RAISE EXCEPTION 'El reparto suma US$% y no US$2,000', v_total_usd;
  END IF;

  v_num := public.procesar_pago_suplidor(
    jsonb_build_object(
      'fecha', '2026-12-15',
      'suplidor_id', c_suplidor,
      'total_pagado', round(v_total_usd * c_tasa, 2),
      'concepto', 'Pago a suplidor',
      'formas_pago', jsonb_build_array(jsonb_build_object(
        'id', 1, 'forma', 'Transferencia', 'monto', round(v_total_usd * c_tasa, 2), 'referencia', c_ref)),
      'tasa_cambio', c_tasa,
      'total_usd', v_total_usd),
    v_detalles);

  SELECT id INTO v_pago_id FROM public.pagos_suplidores WHERE tenant_id = c_mp AND numero = v_num;

  PERFORM public.registrar_movimiento_bancario_compartido(
    c_cuenta, 'SALIDA', v_total_usd,
    'Pago suplidor TERUEL & COMPANIA SRL (' || v_num || ')',
    c_ref, 'pago_suplidor', v_pago_id, '2026-12-15'::date);

  v_sync := public.sincronizar_pago_a_dealer(v_pago_id, 'Efectivo');
  RAISE NOTICE 'Dealer: %', v_sync;
  IF (v_sync->>'ok') = 'false' AND v_sync->>'codigo' NOT IN ('no_aplica', 'sin_dealer') THEN
    RAISE WARNING 'El pago no llegó completo al dealer: %', v_sync;
  END IF;
  IF (now() AT TIME ZONE 'America/Santo_Domingo')::date = '2026-12-15' THEN
    PERFORM public.set_tasa_dia(c_tasa);
  END IF;

  RAISE NOTICE 'Grabado %', v_num;
END $$;

RESET ROLE;
SELECT public.registrar_migracion('pago_teruel_t02_00115767.sql');
