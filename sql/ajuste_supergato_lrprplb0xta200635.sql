-- ============================================================
-- Super Gato CG200 Rancing 2026, chasis LRPRPLB0XTA200635 (09/12/2026)
-- La migración la entró dos veces en Caminero (CM-0000731 y CM-0000732) y se
-- vendió una sola (FT-0003839, 18/02/2026): quedaba 1 en existencia que no
-- existe. El dueño confirmó que se vendió. AJUSTE −1 en Motoprestamos; el
-- espejo del inventario compartido lo copia a Caminero. Si alguna de las dos
-- no queda en 0, no se aplica nada.
-- ============================================================
DO $$
DECLARE
  v_mp uuid := '766fe3d6-6885-4f2b-b2cc-1a91db696fb4';
  v_prod uuid; v_cam_prod uuid; v_stock numeric; v_costo numeric;
BEGIN
  SELECT id, costo INTO v_prod, v_costo FROM public.productos
   WHERE tenant_id = v_mp AND codigo = 'LRPRPLB0XTA200635';
  IF v_prod IS NULL THEN RAISE EXCEPTION 'No encontré la moto en Motoprestamos'; END IF;
  IF public.get_stock_actual(v_prod) <> 1 THEN
    RAISE EXCEPTION 'Existencia en Motoprestamos no es 1: %', public.get_stock_actual(v_prod);
  END IF;

  INSERT INTO public.inventario_movimientos (producto_id, fecha, tipo, cantidad, costo_unitario, referencia_doc, tenant_id)
  VALUES (v_prod, now(), 'AJUSTE', -1, v_costo,
          'AJUSTE: chasis entrado dos veces en la migración (CM-0000731/732); vendido en FT-0003839', v_mp);

  SELECT p.id INTO v_cam_prod FROM public.productos p
   WHERE left(p.tenant_id::text, 8) = 'b39506c3' AND p.codigo = 'LRPRPLB0XTA200635';
  v_stock := public.get_stock_actual(v_prod);
  IF v_stock <> 0 THEN RAISE EXCEPTION 'Motoprestamos quedó en %', v_stock; END IF;
  IF v_cam_prod IS NOT NULL AND public.get_stock_actual(v_cam_prod) <> 0 THEN
    RAISE EXCEPTION 'Caminero quedó en % (el espejo no copió el ajuste)', public.get_stock_actual(v_cam_prod);
  END IF;
END $$;

DO $$ BEGIN
  IF to_regprocedure('public.registrar_migracion(text)') IS NOT NULL THEN
    PERFORM public.registrar_migracion('ajuste_supergato_lrprplb0xta200635.sql');
  END IF;
END $$;
