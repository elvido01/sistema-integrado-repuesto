-- (30/11/2026) PS-000020 y PS-000021 de MotoPréstamos (SUPER GATO, RD$98,000 en
-- efectivo) se hicieron en el panel principal minutos antes de publicar el
-- arreglo: bajaron pesos y no dólares. Se les pone lo que habría puesto
-- procesar_pago_suplidor con la tasa que enseñó el panel (946.42 × 60.30 =
-- 57,069.126). No cambia ni el monto pagado ni la caja. Idempotente.
DO $f$
DECLARE
  r record;
  v_tasa constant numeric := 60.3;
BEGIN
  FOR r IN
    SELECT ps.id AS pago, d.id AS det, d.compra_id, x.usd, c.pendiente_usd, c.tasa_cambio AS tc
      FROM (VALUES ('0b6d0f4b-3295-431b-a1cb-f3fe6d0a1b43'::uuid, 946.42::numeric),
                   ('6422e79d-f63e-4a3d-840f-5268219a3243'::uuid, 678.79::numeric)) x(pago, usd)
      JOIN public.pagos_suplidores ps ON ps.id = x.pago AND NOT COALESCE(ps.anulado, false)
      JOIN public.pagos_suplidores_detalle d ON d.pago_id = ps.id AND d.abonado_usd IS NULL
      JOIN public.compras c ON c.id = d.compra_id AND c.moneda = 'USD'
  LOOP
    UPDATE public.pagos_suplidores_detalle SET abonado_usd = r.usd WHERE id = r.det;
    UPDATE public.pagos_suplidores
       SET tasa_cambio = v_tasa, total_usd = r.usd,
           diferencia_cambiaria = ROUND(r.usd * (v_tasa - COALESCE(r.tc, v_tasa)), 2)
     WHERE id = r.pago;
    UPDATE public.compras
       SET pendiente_usd = GREATEST(r.pendiente_usd - r.usd, 0),
           monto_pendiente = ROUND(GREATEST(r.pendiente_usd - r.usd, 0) * v_tasa, 2),
           estado = CASE WHEN r.pendiente_usd - r.usd <= 0.01 THEN 'PAGADA' ELSE 'PENDIENTE' END
     WHERE id = r.compra_id;
  END LOOP;
END $f$;

SELECT public.registrar_migracion('reparar_pagos_super_gato_30nov.sql');

SELECT ps.numero, ps.monto_pagado, ps.total_usd, ps.tasa_cambio, ps.diferencia_cambiaria, c.numero AS factura,
       c.total_usd AS factura_usd, c.pendiente_usd, c.monto_pendiente, c.estado,
       (SELECT round(sum(z.pendiente_usd), 2) FROM public.compras z
         WHERE z.tenant_id = c.tenant_id AND z.suplidor_id = c.suplidor_id AND z.estado = 'PENDIENTE') AS balance_usd
  FROM public.pagos_suplidores ps
  JOIN public.pagos_suplidores_detalle d ON d.pago_id = ps.id
  JOIN public.compras c ON c.id = d.compra_id
 WHERE ps.id IN ('0b6d0f4b-3295-431b-a1cb-f3fe6d0a1b43', '6422e79d-f63e-4a3d-840f-5268219a3243');
