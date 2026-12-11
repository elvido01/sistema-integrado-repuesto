-- PS-000025 (Teruel, Motoprestamos Los Naranjos, 11/12/2026, US$3,000 @62.50)
-- El abono de US$1,099.75 (RD$68,734.38) se grabó en CAM-OC-0019-01, pero el
-- recibo de Teruel T02-00115703 lo aplica a F3000010429506 = CAM-FIN-04295-06.
-- Se mueve la línea del detalle; el pago, su número y la salida del banco no cambian.
-- Aprobado por el dueño el 11/12/2026.
DO $$
DECLARE
  v_pago  uuid := '9233a41a-6a46-4ba2-9fb8-e61282992bc8';
  v_mal   uuid := '6008d97f-320d-4638-9588-dafc3652e3e4';  -- CAM-OC-0019-01
  v_bien  uuid := 'fb9ef4af-52ea-4d3d-9a38-ceeb05349d76';  -- CAM-FIN-04295-06
  n int;
  c record;
BEGIN
  -- Estado esperado antes de tocar nada
  SELECT * INTO c FROM compras WHERE id = v_mal;
  IF c.pendiente_usd <> 56.14 OR c.monto_pagado <> 68734.38 OR c.total_usd <> 1155.89 THEN
    RAISE EXCEPTION 'CAM-OC-0019-01 no está como se esperaba: pend_usd=% pagado=%', c.pendiente_usd, c.monto_pagado;
  END IF;
  SELECT * INTO c FROM compras WHERE id = v_bien;
  IF c.pendiente_usd <> 1890.89 OR COALESCE(c.monto_pagado,0) <> 0 OR c.estado <> 'PENDIENTE' THEN
    RAISE EXCEPTION 'CAM-FIN-04295-06 no está como se esperaba: pend_usd=% pagado=%', c.pendiente_usd, c.monto_pagado;
  END IF;

  -- 1) La línea del detalle pasa a 04295-06
  UPDATE pagos_suplidores_detalle SET compra_id = v_bien
   WHERE pago_id = v_pago AND compra_id = v_mal AND abonado_usd = 1099.75 AND monto_abonado = 68734.38;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'detalle: % filas', n; END IF;

  -- 2) CAM-OC-0019-01 vuelve a como estaba (sin abonos: pagado 0, pendiente = total)
  UPDATE compras SET pendiente_usd = 1155.89, monto_pagado = 0, monto_pendiente = total_compra,
         estado = 'PENDIENTE', updated_at = now()
   WHERE id = v_mal;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'OC-0019-01: % filas', n; END IF;

  -- 3) CAM-FIN-04295-06 recibe el abono (misma fórmula que procesar_pago_suplidor)
  UPDATE compras SET pendiente_usd = 791.14, monto_pagado = 68734.38,
         monto_pendiente = ROUND(791.14 * 62.5, 2), updated_at = now()
   WHERE id = v_bien;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'FIN-04295-06: % filas', n; END IF;

  -- 4) Diferencia cambiaria del pago: la línea pasa de tasa 62 a tasa 61.25
  --    antes 1099.75*(62.5-62)=549.88; ahora 1099.75*(62.5-61.25)=1374.69
  UPDATE pagos_suplidores SET diferencia_cambiaria = diferencia_cambiaria - 549.88 + 1374.69
   WHERE id = v_pago AND diferencia_cambiaria = 1733.59;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'diferencia cambiaria: % filas', n; END IF;
END $$;

SELECT registrar_migracion('teruel_ps25_abono_a_04295_06_2026_12_11.sql');
