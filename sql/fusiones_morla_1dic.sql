-- 01/12/2026 (autorizado por el dueño): 3 piezas con código repetido, fusionadas, y la
-- referencia del aro I-5940, que decía 1.40X18 siendo 1.40 X 17.
DO $$
DECLARE v_u uuid; v_s uuid; v_a uuid; n int;
BEGIN
  SELECT user_id INTO STRICT v_u FROM public.hermes_sombra_config WHERE tenant_id = '00000000-0000-0000-0000-000000000001' AND activo;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_u, 'role', 'authenticated')::text, true);
  IF public.get_user_tenant() IS DISTINCT FROM '00000000-0000-0000-0000-000000000001'::uuid THEN RAISE EXCEPTION 'empresa equivocada'; END IF;
  SELECT id INTO STRICT v_s FROM public.productos WHERE tenant_id = '00000000-0000-0000-0000-000000000001' AND codigo = '150350021-0001' AND activo;
  SELECT id INTO STRICT v_a FROM public.productos WHERE tenant_id = '00000000-0000-0000-0000-000000000001' AND codigo = 'm150350021-0001' AND activo;
  PERFORM public.fusionar_productos(v_s, v_a, '93be721c-94f9-4f4a-8ab7-f6b01e1ea64e');
  SELECT id INTO STRICT v_s FROM public.productos WHERE tenant_id = '00000000-0000-0000-0000-000000000001' AND codigo = '150350021-0001' AND activo;
  SELECT id INTO STRICT v_a FROM public.productos WHERE tenant_id = '00000000-0000-0000-0000-000000000001' AND codigo = 'mm150350021-0001' AND activo;
  PERFORM public.fusionar_productos(v_s, v_a, '93be721c-94f9-4f4a-8ab7-f6b01e1ea64e');
  SELECT id INTO STRICT v_s FROM public.productos WHERE tenant_id = '00000000-0000-0000-0000-000000000001' AND codigo = 'TVS003485' AND activo;
  SELECT id INTO STRICT v_a FROM public.productos WHERE tenant_id = '00000000-0000-0000-0000-000000000001' AND codigo = 'mTVS003485' AND activo;
  PERFORM public.fusionar_productos(v_s, v_a, '567f31f1-7d1b-4b68-a12e-cc9f79b00d83');
  SELECT id INTO STRICT v_s FROM public.productos WHERE tenant_id = '00000000-0000-0000-0000-000000000001' AND codigo = 'G970' AND activo;
  SELECT id INTO STRICT v_a FROM public.productos WHERE tenant_id = '00000000-0000-0000-0000-000000000001' AND codigo = '320' AND activo;
  PERFORM public.fusionar_productos(v_s, v_a, 'c892aad6-3b6a-4f81-875a-ad741194e64d');
  UPDATE public.productos SET referencia = '1.40X17', updated_at = now()
   WHERE tenant_id = '00000000-0000-0000-0000-000000000001' AND codigo = 'I-5940' AND referencia = '1.40X18' AND descripcion ILIKE '%1.40 X 17%';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'I-5940: % filas', n; END IF;
END $$;
SELECT public.registrar_migracion('fusiones_morla_1dic.sql');
