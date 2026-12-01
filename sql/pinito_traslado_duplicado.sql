-- 01/12/2026 (lo dijo el dueño): mPP-10189 se mandó a buscar cuando el inventario estaba
-- compartido; sus 64 son la misma mercancía que ya tenía PP-10189. Se quita esa entrada
-- con un AJUSTE (la venta FT-4435 de 3 sí fue real) y se fusiona en PP-10189.
DO $$
DECLARE v_u uuid; v_s uuid; v_m uuid; v_costo numeric; v_ex numeric;
BEGIN
  SELECT user_id INTO STRICT v_u FROM public.hermes_sombra_config WHERE tenant_id = '00000000-0000-0000-0000-000000000001' AND activo;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_u, 'role', 'authenticated')::text, true);
  IF public.get_user_tenant() IS DISTINCT FROM '00000000-0000-0000-0000-000000000001'::uuid THEN RAISE EXCEPTION 'empresa equivocada'; END IF;
  SELECT id INTO STRICT v_s FROM public.productos WHERE tenant_id = '00000000-0000-0000-0000-000000000001' AND codigo = 'PP-10189' AND activo;
  SELECT id, costo INTO STRICT v_m, v_costo FROM public.productos WHERE tenant_id = '00000000-0000-0000-0000-000000000001' AND codigo = 'mPP-10189' AND activo;
  IF public.get_stock_actual(v_s) <> 59 OR public.get_stock_actual(v_m) <> 61 THEN RAISE EXCEPTION 'la existencia cambió: % y %', public.get_stock_actual(v_s), public.get_stock_actual(v_m); END IF;
  INSERT INTO public.inventario_movimientos (producto_id, tenant_id, tipo, cantidad, costo_unitario, referencia_doc, usuario_id, fecha)
  VALUES (v_m, '00000000-0000-0000-0000-000000000001', 'AJUSTE', -64, v_costo, 'Corrige traslado duplicado de empresa vieja (15/10/2026)', v_u, now());
  PERFORM public.fusionar_productos(v_s, v_m, '87666b8b-8292-4e27-b6d2-c9dfa2e2d8a3');
  v_ex := public.get_stock_actual(v_s);
  IF v_ex <> 56 THEN RAISE EXCEPTION 'quedó en %', v_ex; END IF;
END $$;
SELECT public.registrar_migracion('pinito_traslado_duplicado.sql');
