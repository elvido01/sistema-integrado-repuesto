-- 01/12/2026 (autorizado por el dueño): dos traslados desde la empresa vieja que repitieron
-- mercancía ya entrada. Junta tapa volanta Sport 100: 4029 se fusiona en 004029 (queda 5).
-- Catalina del. Press Cub 16T: 001815 ya había absorbido los 2 repetidos de V001815 el 06/09;
-- se quitan los 3 del traslado (la venta FT-3735 de 1 fue real): queda 2.
DO $$
DECLARE v_u uuid; v_s uuid; v_m uuid; v_costo numeric;
BEGIN
  SELECT user_id INTO STRICT v_u FROM public.hermes_sombra_config WHERE tenant_id = '00000000-0000-0000-0000-000000000001' AND activo;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_u, 'role', 'authenticated')::text, true);
  IF public.get_user_tenant() IS DISTINCT FROM '00000000-0000-0000-0000-000000000001'::uuid THEN RAISE EXCEPTION 'empresa equivocada'; END IF;

  SELECT id, costo INTO STRICT v_s, v_costo FROM public.productos WHERE tenant_id = '00000000-0000-0000-0000-000000000001' AND codigo = '004029' AND activo;
  SELECT id INTO STRICT v_m FROM public.productos WHERE tenant_id = '00000000-0000-0000-0000-000000000001' AND codigo = '4029' AND activo;
  IF public.get_stock_actual(v_s) <> 5 OR public.get_stock_actual(v_m) <> 6 THEN RAISE EXCEPTION '4029 cambió'; END IF;
  INSERT INTO public.inventario_movimientos (producto_id, tenant_id, tipo, cantidad, costo_unitario, referencia_doc, usuario_id, fecha)
  VALUES (v_s, '00000000-0000-0000-0000-000000000001', 'AJUSTE', -6, v_costo, 'Corrige traslado duplicado de empresa vieja', v_u, now());
  PERFORM public.fusionar_productos(v_s, v_m, NULL);
  IF public.get_stock_actual(v_s) <> 5 THEN RAISE EXCEPTION '004029 quedó en %', public.get_stock_actual(v_s); END IF;

  SELECT id, costo INTO STRICT v_s, v_costo FROM public.productos WHERE tenant_id = '00000000-0000-0000-0000-000000000001' AND codigo = '001815' AND activo;
  IF public.get_stock_actual(v_s) <> 5 THEN RAISE EXCEPTION '001815 cambió'; END IF;
  INSERT INTO public.inventario_movimientos (producto_id, tenant_id, tipo, cantidad, costo_unitario, referencia_doc, usuario_id, fecha)
  VALUES (v_s, '00000000-0000-0000-0000-000000000001', 'AJUSTE', -3, v_costo, 'Corrige traslado duplicado de empresa vieja', v_u, now());
  IF public.get_stock_actual(v_s) <> 2 THEN RAISE EXCEPTION '001815 quedó en %', public.get_stock_actual(v_s); END IF;
END $$;
SELECT public.registrar_migracion('traslados_duplicados_dos.sql');
