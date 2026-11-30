-- (30/11/2026) El dueño: PS-000021 (RD$40,930.88 = US$678.79, SUPER GATO) va al
-- pagaré 3/6 de la 5329, no al 6/6 de la 5207. Ni el monto ni la caja cambian.
-- Solo si sigue donde estaba (idempotente).
DO $f$
DECLARE
  v_pago constant uuid := '6422e79d-f63e-4a3d-840f-5268219a3243';
  v_t    constant uuid := '766fe3d6-6885-4f2b-b2cc-1a91db696fb4';
  v_usd  constant numeric := 678.79;
  v_tasa constant numeric := 60.3;
  v_rd   numeric;
  v_de   record;
  v_a    record;
BEGIN
  SELECT c.*, d.id AS det, d.monto_abonado INTO v_de
    FROM public.pagos_suplidores_detalle d
    JOIN public.compras c ON c.id = d.compra_id
   WHERE d.pago_id = v_pago AND c.numero = 'CAM-FIN-5207-06' AND c.tenant_id = v_t AND d.abonado_usd = v_usd;
  IF v_de.id IS NULL THEN RETURN; END IF;
  SELECT * INTO v_a FROM public.compras
   WHERE numero = 'CAM-FIN-5329-03' AND tenant_id = v_t AND suplidor_id = v_de.suplidor_id AND estado = 'PENDIENTE';
  IF v_a.id IS NULL OR v_a.pendiente_usd < v_usd THEN RAISE EXCEPTION 'La 5329-03 no admite ese abono'; END IF;
  v_rd := v_de.monto_abonado;

  UPDATE public.pagos_suplidores_detalle SET compra_id = v_a.id WHERE id = v_de.det;
  UPDATE public.pagos_suplidores
     SET concepto = 'Pago factura CAM-FIN-5329-03',
         diferencia_cambiaria = ROUND(v_usd * (v_tasa - COALESCE(v_a.tasa_cambio, v_tasa)), 2)
   WHERE id = v_pago;
  -- La 5207-06 vuelve a como estaba antes del pago (a su tasa de compra).
  UPDATE public.compras
     SET pendiente_usd = v_de.pendiente_usd + v_usd,
         monto_pagado = GREATEST(COALESCE(monto_pagado, 0) - v_rd, 0),
         monto_pendiente = ROUND((v_de.pendiente_usd + v_usd) * COALESCE(tasa_cambio, v_tasa), 2),
         estado = 'PENDIENTE'
   WHERE id = v_de.id;
  UPDATE public.compras
     SET pendiente_usd = v_a.pendiente_usd - v_usd,
         monto_pagado = COALESCE(monto_pagado, 0) + v_rd,
         monto_pendiente = ROUND((v_a.pendiente_usd - v_usd) * v_tasa, 2)
   WHERE id = v_a.id;
END $f$;

SELECT public.registrar_migracion('mover_ps21_super_gato_a_5329.sql');

SELECT c.numero, c.total_usd, c.pendiente_usd, c.monto_pagado, c.monto_pendiente, c.estado,
       (SELECT string_agg(ps.numero || ' US$' || d.abonado_usd, ', ') FROM public.pagos_suplidores_detalle d
          JOIN public.pagos_suplidores ps ON ps.id = d.pago_id WHERE d.compra_id = c.id) AS pagos,
       (SELECT round(sum(z.pendiente_usd), 2) FROM public.compras z
         WHERE z.tenant_id = c.tenant_id AND z.suplidor_id = c.suplidor_id AND z.estado = 'PENDIENTE') AS balance_usd
  FROM public.compras c
 WHERE c.tenant_id = '766fe3d6-6885-4f2b-b2cc-1a91db696fb4' AND c.numero IN ('CAM-FIN-5207-06', 'CAM-FIN-5329-03');
