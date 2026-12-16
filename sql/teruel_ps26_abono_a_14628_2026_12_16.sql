-- PS-000026 (Teruel, Motoprestamos Los Naranjos, 15/12/2026, US$2,000 @62.50)
-- El recibo de Teruel T02-00115767 le pone US$413.00 a la F30000106841. Al
-- grabarlo no se encontro en MotoFlow y se repartio: 0.48 a CAM-FIN-04295-06
-- y 412.52 a CAM-FIN-05109-06. El 16/12/2026 el dueno mostro que F30000106841
-- es la remision de la e-NCF E310000014628 = "Factura 14628" = compra OC-0004.
-- Se mueve la linea de 412.52 al primer pagare pendiente de esa factura,
-- CAM-OC-0004-04. Los 0.48 se quedan saldando el residuo de la 04295.
-- El pago, su numero y la salida de la caja en dolares no cambian.
DO $$
DECLARE
  v_pago  uuid := '355087fe-96d8-43a0-a706-636db712b388';  -- PS-000026
  v_det   uuid := 'cefc4d4a-82c1-4140-a446-7e0cd9e06b7b';
  v_mal   uuid := '2a778446-e24b-444c-b706-5ded358125c3';  -- CAM-FIN-05109-06
  v_bien  uuid := '46d16b60-1492-4959-a512-863ec1a77841';  -- CAM-OC-0004-04
  n int;
  c record;
BEGIN
  SELECT * INTO c FROM compras WHERE id = v_mal;
  IF c.pendiente_usd <> 420.83 OR c.monto_pagado <> 25782.50 OR c.total_usd <> 833.35 THEN
    RAISE EXCEPTION 'CAM-FIN-05109-06 no esta como se esperaba: pend_usd=% pagado=%', c.pendiente_usd, c.monto_pagado;
  END IF;
  IF (SELECT count(*) FROM pagos_suplidores_detalle WHERE compra_id = v_mal) <> 1 THEN
    RAISE EXCEPTION 'CAM-FIN-05109-06 tiene otros abonos';
  END IF;
  SELECT * INTO c FROM compras WHERE id = v_bien;
  IF c.pendiente_usd <> 826.96 OR COALESCE(c.monto_pagado,0) <> 0 OR c.estado <> 'PENDIENTE' THEN
    RAISE EXCEPTION 'CAM-OC-0004-04 no esta como se esperaba: pend_usd=% pagado=%', c.pendiente_usd, c.monto_pagado;
  END IF;

  -- 1) La linea del detalle pasa a OC-0004-04
  UPDATE pagos_suplidores_detalle SET compra_id = v_bien
   WHERE id = v_det AND pago_id = v_pago AND compra_id = v_mal
     AND abonado_usd = 412.52 AND monto_abonado = 25782.50;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'detalle: % filas', n; END IF;

  -- 2) CAM-FIN-05109-06 vuelve a como estaba (sin abonos)
  UPDATE compras SET pendiente_usd = 833.35, monto_pagado = 0, monto_pendiente = total_compra,
         estado = 'PENDIENTE', updated_at = now()
   WHERE id = v_mal;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'FIN-05109-06: % filas', n; END IF;

  -- 3) CAM-OC-0004-04 recibe el abono (misma formula que procesar_pago_suplidor)
  UPDATE compras SET pendiente_usd = 414.44, monto_pagado = 25782.50,
         monto_pendiente = ROUND(414.44 * 62.5, 2), updated_at = now()
   WHERE id = v_bien;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'OC-0004-04: % filas', n; END IF;

  -- 4) Diferencia cambiaria: la linea pasa de tasa 63 a tasa 61
  --    antes 412.52*(62.5-63)=-206.26; ahora 412.52*(62.5-61)=618.78
  UPDATE pagos_suplidores SET diferencia_cambiaria = diferencia_cambiaria + 206.26 + 618.78
   WHERE id = v_pago AND diferencia_cambiaria = 2691.22;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'diferencia cambiaria: % filas', n; END IF;
END $$;

SELECT registrar_migracion('teruel_ps26_abono_a_14628_2026_12_16.sql');
