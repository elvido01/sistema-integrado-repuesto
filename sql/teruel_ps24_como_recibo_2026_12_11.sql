-- PS-000024 (Teruel, Motoprestamos Los Naranjos, 08/12/2026, US$4,999.52 @61.50)
-- Se reparte como el recibo de Teruel T02-00115626 (07/12, US$5,000):
--   F30000106772 cuota 15 = 930.00  -> CAM-OC-0005-15 929.02 + los 0.90 que ya cerraban CAM-OC-0005-03
--                                      (misma factura; 0.08 menos que el recibo)
--   F30000107981 cuota 02 = 476.34  -> CAM-OC-0009-02
--   F30000108136 cuota 01 = 2803.00 -> CAM-OC-0010-02 2802.60 (la cuota 1 ya está saldada por PS-000014;
--                                      misma factura, mismo monto y tasa; 2802.60 es todo lo que admite, 0.40 menos)
--   El pago se grabó por 4,999.52: los 0.48 que faltan son esos 0.08 + 0.40. Por eso
--   CAM-FIN-04295-06 queda con 0.48 pendiente (790.66 + 1,099.75 del PS-000025).
--   Tasa del pago verificada antes de correr: 61.50; todas las compras tienen tasa.
--   F30000104295 cuota 06 = 790.66  -> CAM-FIN-04295-06
-- CAM-FIN-06027-04 deja de recibir los 1,146.28 (el recibo no la toca).
-- No cambian: total del pago, RD$, forma de pago ni banco. Aprobado por el dueño el 11/12/2026.
DO $$
DECLARE
  v_ten  uuid := '766fe3d6-6885-4f2b-b2cc-1a91db696fb4';
  v_pago uuid := 'd9211fea-dc57-4e8a-95d5-8f219c49531d';
  n int; s numeric; r record; v_tasa numeric; v_pend numeric; v_pag numeric; v_dif numeric;
  v_ids uuid[];
BEGIN
  -- Estado esperado
  SELECT count(*), sum(abonado_usd) INTO n, s FROM pagos_suplidores_detalle WHERE pago_id = v_pago;
  IF n <> 4 OR s <> 4999.52 THEN RAISE EXCEPTION 'PS-000024 no está como se esperaba: % líneas, US$%', n, s; END IF;
  IF (SELECT diferencia_cambiaria FROM pagos_suplidores WHERE id = v_pago) <> 8278.27 THEN
    RAISE EXCEPTION 'diferencia cambiaria inesperada';
  END IF;

  SELECT array_agg(id) INTO v_ids FROM compras WHERE tenant_id = v_ten AND numero IN
    ('CAM-OC-0005-03','CAM-OC-0005-15','CAM-OC-0009-02','CAM-OC-0010-02','CAM-FIN-04295-06','CAM-FIN-06027-04');
  IF array_length(v_ids, 1) <> 6 THEN RAISE EXCEPTION 'no se encontraron las 6 compras'; END IF;

  -- Nuevo detalle
  DELETE FROM pagos_suplidores_detalle WHERE pago_id = v_pago;
  INSERT INTO pagos_suplidores_detalle (tenant_id, pago_id, compra_id, monto_abonado, abonado_usd)
  SELECT v_ten, v_pago, c.id, x.rd, x.usd
  FROM (VALUES ('CAM-OC-0005-03',    0.90,     55.35),
               ('CAM-OC-0005-15',  929.02,  57134.73),
               ('CAM-OC-0009-02',  476.34,  29294.91),
               ('CAM-OC-0010-02', 2802.60, 172359.90),
               ('CAM-FIN-04295-06', 790.66, 48625.59)) AS x(num, usd, rd)
  JOIN compras c ON c.tenant_id = v_ten AND c.numero = x.num;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 5 THEN RAISE EXCEPTION 'insertadas % líneas', n; END IF;
  SELECT sum(abonado_usd), sum(monto_abonado) INTO s, v_pag FROM pagos_suplidores_detalle WHERE pago_id = v_pago;
  IF s <> 4999.52 OR v_pag <> 307470.48 THEN RAISE EXCEPTION 'totales: US$% RD$%', s, v_pag; END IF;

  -- Saldos de las 6 compras desde TODOS sus abonos vigentes
  -- (misma regla que procesar_pago_suplidor: RD$ pendiente a la tasa del último pago)
  FOR r IN SELECT * FROM compras WHERE id = ANY(v_ids) LOOP
    SELECT COALESCE(sum(d.abonado_usd), 0), COALESCE(sum(d.monto_abonado), 0) INTO s, v_pag
    FROM pagos_suplidores_detalle d JOIN pagos_suplidores p ON p.id = d.pago_id
    WHERE d.compra_id = r.id AND NOT p.anulado;
    SELECT p.tasa_cambio INTO v_tasa
    FROM pagos_suplidores_detalle d JOIN pagos_suplidores p ON p.id = d.pago_id
    WHERE d.compra_id = r.id AND NOT p.anulado ORDER BY p.fecha DESC, p.created_at DESC LIMIT 1;
    v_pend := GREATEST(round(r.total_usd - s, 2), 0);
    IF v_pend <= 0.01 THEN
      UPDATE compras SET pendiente_usd = 0, monto_pendiente = 0, monto_pagado = v_pag,
             estado = 'PAGADA', updated_at = now() WHERE id = r.id;
    ELSE
      UPDATE compras SET pendiente_usd = v_pend, monto_pagado = v_pag,
             monto_pendiente = CASE WHEN s = 0 THEN total_compra ELSE round(v_pend * v_tasa, 2) END,
             estado = 'PENDIENTE', updated_at = now() WHERE id = r.id;
    END IF;
  END LOOP;

  -- Comprobación de saldos esperados
  FOR r IN SELECT numero, pendiente_usd FROM compras WHERE id = ANY(v_ids) LOOP
    IF r.pendiente_usd IS DISTINCT FROM (CASE r.numero
         WHEN 'CAM-OC-0005-03' THEN 0      WHEN 'CAM-OC-0005-15' THEN 1.88
         WHEN 'CAM-OC-0009-02' THEN 1055.00 WHEN 'CAM-OC-0010-02' THEN 0
         WHEN 'CAM-FIN-04295-06' THEN 0.48 WHEN 'CAM-FIN-06027-04' THEN 1146.28 END) THEN
      RAISE EXCEPTION '% quedó con pendiente US$%', r.numero, r.pendiente_usd;
    END IF;
  END LOOP;

  -- Diferencia cambiaria del pago, línea por línea como la función
  SELECT sum(round(d.abonado_usd * (61.5 - c.tasa_cambio), 2)) INTO v_dif
  FROM pagos_suplidores_detalle d JOIN compras c ON c.id = d.compra_id WHERE d.pago_id = v_pago;
  UPDATE pagos_suplidores SET diferencia_cambiaria = v_dif WHERE id = v_pago;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'pago: % filas', n; END IF;
END $$;

SELECT registrar_migracion('teruel_ps24_como_recibo_2026_12_11.sql');
