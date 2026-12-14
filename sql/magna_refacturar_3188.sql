-- 14/12/2026 Magna extravió la factura #3188 (29/07/2026, B0100000001,
-- Cotización Magna #2, orden OC3500037901, RD$20,791.60) y nunca la pagó,
-- aunque quedó grabada CONTADO/PAGADA. El dueño pide anularla y volver a
-- facturar con fecha de hoy. Se anula (no se borra): el NCF B0100000001
-- tiene que salir en el 608 como anulado. La cotización vuelve a Pendiente
-- para facturarla de nuevo desde Cot. Facturas Magna (F5).

-- Las dos cosas van juntas: la cotización solo se reabre si la factura
-- se anuló en esta misma corrida (si no, se facturaría dos veces).
-- OJO DGII: el 607/608 se arma por facturas.fecha (29/07). La anulación
-- de B0100000001 solo sale regenerando JULIO; si el 607/608/IT-1 de julio
-- ya se presentaron, va rectificativa.
WITH anulada AS (
  UPDATE public.facturas
     SET estado = 'ANULADA',
         monto_pendiente = 0,
         notas = COALESCE(notas, '') || ' · ANULADA 14/12/2026: Magna la extravió y no la pagó; se refactura con fecha de hoy'
   WHERE id = '73c279e4-af00-4a15-bb97-111f5abc3ea7'
     AND tenant_id = '00000000-0000-0000-0000-000000000001'
     AND estado = 'PAGADA'
  RETURNING id
)
UPDATE public.cotizaciones_magna
   SET estado = 'Pendiente', updated_at = now()
 WHERE id = 'e2d9628f-2dbc-42d1-bf7e-5a5f07ef66e0'
   AND tenant_id = '00000000-0000-0000-0000-000000000001'
   AND estado = 'Facturada'
   AND EXISTS (SELECT 1 FROM anulada)
RETURNING numero, estado;

SELECT public.registrar_migracion('magna_refacturar_3188.sql');
