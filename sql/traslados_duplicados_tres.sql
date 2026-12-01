-- 01/12/2026 (autorizado por el dueño): el traslado desde la empresa vieja repitió la
-- mercancía que ya estaba entrada con el código sin "m". Se quita esa entrada con un AJUSTE
-- y se fusiona. Las ventas hechas con el código "m" son reales y se descuentan.
DO $$
DECLARE v_u uuid; v_s uuid; v_m uuid; v_costo numeric;
BEGIN
  SELECT user_id INTO STRICT v_u FROM public.hermes_sombra_config WHERE tenant_id = '00000000-0000-0000-0000-000000000001' AND activo;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_u, 'role', 'authenticated')::text, true);
  IF public.get_user_tenant() IS DISTINCT FROM '00000000-0000-0000-0000-000000000001'::uuid THEN RAISE EXCEPTION 'empresa equivocada'; END IF;

  SELECT id INTO STRICT v_s FROM public.productos WHERE tenant_id = '00000000-0000-0000-0000-000000000001' AND codigo = 'Y-4185' AND activo;
  SELECT id, costo INTO STRICT v_m, v_costo FROM public.productos WHERE tenant_id = '00000000-0000-0000-0000-000000000001' AND codigo = 'mY-4185' AND activo;
  IF public.get_stock_actual(v_s) <> 3 OR public.get_stock_actual(v_m) <> 5 THEN RAISE EXCEPTION 'Y-4185 cambió: % y %', public.get_stock_actual(v_s), public.get_stock_actual(v_m); END IF;
  INSERT INTO public.inventario_movimientos (producto_id, tenant_id, tipo, cantidad, costo_unitario, referencia_doc, usuario_id, fecha)
  VALUES (v_m, '00000000-0000-0000-0000-000000000001', 'AJUSTE', -6, v_costo, 'Corrige traslado duplicado de empresa vieja', v_u, now());
  PERFORM public.fusionar_productos(v_s, v_m, 'd80f151a-0030-4dd2-a6d6-2d8e1d926dcb');
  IF public.get_stock_actual(v_s) <> 2 THEN RAISE EXCEPTION 'Y-4185 quedó en %', public.get_stock_actual(v_s); END IF;

  SELECT id INTO STRICT v_s FROM public.productos WHERE tenant_id = '00000000-0000-0000-0000-000000000001' AND codigo = '013878' AND activo;
  SELECT id, costo INTO STRICT v_m, v_costo FROM public.productos WHERE tenant_id = '00000000-0000-0000-0000-000000000001' AND codigo = 'm013878' AND activo;
  IF public.get_stock_actual(v_s) <> 13 OR public.get_stock_actual(v_m) <> 19 THEN RAISE EXCEPTION '013878 cambió: % y %', public.get_stock_actual(v_s), public.get_stock_actual(v_m); END IF;
  INSERT INTO public.inventario_movimientos (producto_id, tenant_id, tipo, cantidad, costo_unitario, referencia_doc, usuario_id, fecha)
  VALUES (v_m, '00000000-0000-0000-0000-000000000001', 'AJUSTE', -20, v_costo, 'Corrige traslado duplicado de empresa vieja', v_u, now());
  PERFORM public.fusionar_productos(v_s, v_m, NULL);
  IF public.get_stock_actual(v_s) <> 12 THEN RAISE EXCEPTION '013878 quedó en %', public.get_stock_actual(v_s); END IF;

  SELECT id INTO STRICT v_s FROM public.productos WHERE tenant_id = '00000000-0000-0000-0000-000000000001' AND codigo = 'RM387' AND activo;
  SELECT id, costo INTO STRICT v_m, v_costo FROM public.productos WHERE tenant_id = '00000000-0000-0000-0000-000000000001' AND codigo = 'mRM387' AND activo;
  IF public.get_stock_actual(v_s) <> 1 OR public.get_stock_actual(v_m) <> 1 THEN RAISE EXCEPTION 'RM387 cambió: % y %', public.get_stock_actual(v_s), public.get_stock_actual(v_m); END IF;
  INSERT INTO public.inventario_movimientos (producto_id, tenant_id, tipo, cantidad, costo_unitario, referencia_doc, usuario_id, fecha)
  VALUES (v_m, '00000000-0000-0000-0000-000000000001', 'AJUSTE', -1, v_costo, 'Corrige traslado duplicado de empresa vieja', v_u, now());
  PERFORM public.fusionar_productos(v_s, v_m, '0764f3a7-4559-4e96-a505-e6fc32ba981b');
  IF public.get_stock_actual(v_s) <> 1 THEN RAISE EXCEPTION 'RM387 quedó en %', public.get_stock_actual(v_s); END IF;
END $$;
SELECT public.registrar_migracion('traslados_duplicados_tres.sql');
