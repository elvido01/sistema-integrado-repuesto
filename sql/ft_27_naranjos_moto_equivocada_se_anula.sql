-- ============================================================
-- FT-0000027 DE MOTOPRESTAMOS LOS NARANJOS: SE FACTURO LA MOTO EQUIVOCADA
-- ============================================================
-- 16/12/2026 3:45 pm la solicitud #28 facturo la NIPPONIA BRIO 110 chasis
-- XF1NC1102TL533655 (RD$95,000 contado). La moto que se llevo el cliente era
-- otra: a las 4:22 pm se facturo la correcta en FT-0000028 (solicitud #29,
-- LONCIN X-SPEED 150 chasis LLCLPJ907VE101055). El dueno pidio anular FT-27.
--
-- >>> QUE HACE <<<
-- 1. FT-27 queda ANULADA (MAYUSCULAS: lo que excluyen cierre, 607, dashboard).
-- 2. La Nipponia vuelve al inventario: ENTRADA 'FT-ANUL-27' (queda en 1).
-- 3. La solicitud #28 queda Anulada y su pedido Anulado, para que la moto no
--    siga apareciendo como vendida a ese cliente.
--
-- >>> LO QUE NO TOCA <<<
-- · FT-28 (la venta buena) ni la solicitud #29.
-- · Ningun cierre: el 16/12 de esa empresa no se ha cerrado.
-- · DGII: FT-27 no tiene NCF. No hay recibo, comision, carta de ruta ni
--   prestamo atado a ella.
-- Es idempotente.
-- ============================================================

SELECT public.registrar_migracion('ft_27_naranjos_moto_equivocada_se_anula.sql');

UPDATE public.facturas
   SET estado          = 'ANULADA',
       monto_pendiente = 0,
       notas           = 'SOLICITUD #28 | ANULADA 16/12/2026: se facturo la moto equivocada; la venta correcta es FT-0000028',
       updated_at      = now()
 WHERE id = '305ec778-9bfb-4159-9df8-61dce74a9239'
   AND numero = 27
   AND tenant_id = '766fe3d6-6885-4f2b-b2cc-1a91db696fb4';

INSERT INTO public.inventario_movimientos
  (tenant_id, producto_id, tipo, cantidad, costo_unitario, referencia_doc, usuario_id, fecha)
SELECT f.tenant_id, d.producto_id, 'ENTRADA', d.cantidad,
       COALESCE(d.costo_unitario, 0), 'FT-ANUL-27', f.usuario_id, now()
  FROM public.facturas f
  JOIN public.facturas_detalle d ON d.factura_id = f.id
 WHERE f.id = '305ec778-9bfb-4159-9df8-61dce74a9239'
   AND d.producto_id IS NOT NULL
   AND COALESCE(d.cantidad, 0) <> 0
   AND NOT EXISTS (
     SELECT 1 FROM public.inventario_movimientos m
      WHERE m.tenant_id = f.tenant_id
        AND m.producto_id = d.producto_id
        AND m.referencia_doc = 'FT-ANUL-27');

UPDATE public.solicitudes_compras
   SET estado = 'Anulada', updated_at = now()
 WHERE id = 'ab5805ab-4d2e-46f6-9025-c849e1bd4f22'
   AND numero = 28
   AND tenant_id = '766fe3d6-6885-4f2b-b2cc-1a91db696fb4';

UPDATE public.pedidos
   SET estado = 'Anulado'
 WHERE id = 'a567eeda-c952-410a-aeec-64be4bab75bd'
   AND solicitud_compra_id = 'ab5805ab-4d2e-46f6-9025-c849e1bd4f22';

DO $prueba$
DECLARE
  v_estado text; v_neto numeric; v_sol text; v_ped text; v_ft28 text;
BEGIN
  SELECT estado INTO v_estado FROM public.facturas WHERE id = '305ec778-9bfb-4159-9df8-61dce74a9239';
  IF v_estado IS DISTINCT FROM 'ANULADA' THEN
    RAISE EXCEPTION 'FT-27 no quedo ANULADA (esta %)', v_estado;
  END IF;
  SELECT COALESCE(sum(cantidad), 0) INTO v_neto FROM public.inventario_movimientos
   WHERE tenant_id = '766fe3d6-6885-4f2b-b2cc-1a91db696fb4'
     AND producto_id = '4065fe70-2e33-4dbb-b4d4-03fd7d246058'
     AND referencia_doc IN ('FT-27', 'FT-ANUL-27');
  IF v_neto <> 0 THEN
    RAISE EXCEPTION 'FT-27 y su devolucion no dan cero (%)', v_neto;
  END IF;
  IF public.get_stock_actual('4065fe70-2e33-4dbb-b4d4-03fd7d246058') <> 1 THEN
    RAISE EXCEPTION 'La Nipponia no quedo con existencia 1';
  END IF;
  SELECT estado INTO v_sol FROM public.solicitudes_compras WHERE id = 'ab5805ab-4d2e-46f6-9025-c849e1bd4f22';
  SELECT estado INTO v_ped FROM public.pedidos WHERE id = 'a567eeda-c952-410a-aeec-64be4bab75bd';
  IF v_sol <> 'Anulada' OR v_ped <> 'Anulado' THEN
    RAISE EXCEPTION 'Solicitud % / pedido % no quedaron anulados', v_sol, v_ped;
  END IF;
  SELECT estado INTO v_ft28 FROM public.facturas WHERE id = '1779ef3d-505a-4c69-ad60-28afb361c5a0';
  IF v_ft28 <> 'PAGADA' THEN
    RAISE EXCEPTION 'FT-28 cambio de estado (%)', v_ft28;
  END IF;
END $prueba$;
