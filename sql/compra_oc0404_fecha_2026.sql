-- 01/12/2026: OC-0404 (Rudo Motors FA3-073352). El OCR leyó 27/11/2020; la factura dice
-- "Registrado ... 27/Nov/2026". Se corrige la fecha de la compra y la de sus entradas.
DO $$
DECLARE n int; m int; v_t uuid := '00000000-0000-0000-0000-000000000001';
BEGIN
  UPDATE public.compras SET fecha = '2026-11-27'
   WHERE id = '33ef53cb-fae1-4a12-9993-72dbbb0a12b1' AND tenant_id = v_t AND numero = 'OC-0404' AND fecha = '2020-11-27' AND monto_pagado = 0;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'compra: % filas', n; END IF;
  UPDATE public.inventario_movimientos SET fecha = '2026-11-27T00:00:00+00:00'
   WHERE fecha = '2020-11-27T00:00:00+00:00' AND tipo = 'ENTRADA'
     AND ((tenant_id = v_t AND referencia_doc = 'COMPRA-OC-0404')
       OR (tenant_id = '00000000-0000-0000-0000-000000000002' AND referencia_doc = 'REPUESTOS MORLA · COMPRA-OC-0404'));
  GET DIAGNOSTICS m = ROW_COUNT;
  -- 3 aquí + 3 en la hermana (si el disparador del espejo ya las movió, quedan menos).
  IF m NOT IN (3, 6) THEN RAISE EXCEPTION 'movimientos: %', m; END IF;
END $$;
SELECT public.registrar_migracion('compra_oc0404_fecha_2026.sql');
