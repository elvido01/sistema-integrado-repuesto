-- 01/12/2026: sugerencias de equivalentes de Repuestos Morla, revisadas con el dueño.
-- 28 grupos confirmados y 4 rechazados. Las fusiones y las 7 dudosas NO van aquí.
-- Deshacer un grupo: Productos Equivalentes -> Mis Grupos.
DO $$
DECLARE v_u uuid; v_r jsonb; v_ok int := 0; v_no int := 0; v_apag int := 0; k int;
BEGIN
  SELECT user_id INTO STRICT v_u FROM public.hermes_sombra_config WHERE tenant_id = '00000000-0000-0000-0000-000000000001' AND activo;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_u, 'role', 'authenticated')::text, true);
  IF public.get_user_tenant() IS DISTINCT FROM '00000000-0000-0000-0000-000000000001'::uuid THEN RAISE EXCEPTION 'empresa equivocada'; END IF;
  -- 10. CARBURADOR C90 HOSUYA
  v_r := public.confirmar_sugerencia_equivalentes('acee75be-ecf0-43a2-8218-1585fe697c13', NULL);  v_ok := v_ok + 1;
  -- 12. GOMA 130/70-12 AA
  v_r := public.confirmar_sugerencia_equivalentes('387b9a69-93b1-4ca0-9fc8-c3f245450662', NULL);  v_ok := v_ok + 1;
  -- 14. COIL CG200 AA
  v_r := public.confirmar_sugerencia_equivalentes('7feaade8-2404-4a09-a746-fc95b7fd7889', NULL);  v_ok := v_ok + 1;
  -- 15. TUBO 110/90-17
  v_r := public.confirmar_sugerencia_equivalentes('81a5dfc7-f5fc-457d-a5b2-5d33548dac0c', NULL);  v_ok := v_ok + 1;
  -- 16. GUSANO CLUTCH AX100 AA
  v_r := public.confirmar_sugerencia_equivalentes('d1f2e321-13b7-4456-b56c-845c0840687e', NULL);  v_ok := v_ok + 1;
  -- 18. BUJIA AX100 GTS
  v_r := public.confirmar_sugerencia_equivalentes('bab8295f-c398-44c4-ad9c-17ee9e0d1af0', NULL);  v_ok := v_ok + 1;
  -- 19. TUBO 2.50/2.75-18 GTS
  v_r := public.confirmar_sugerencia_equivalentes('19a98c7e-5036-4fbb-b147-5d2ca604d521', NULL);  v_ok := v_ok + 1;
  -- 20. GOMA 300-10 AA
  v_r := public.confirmar_sugerencia_equivalentes('a21adfcc-d1ba-42c1-9bee-9b6f39a4fa83', NULL);  v_ok := v_ok + 1;
  -- 21. TAMBOR TRASERO PRESS CUB
  v_r := public.confirmar_sugerencia_equivalentes('f5caf8eb-519f-4f0d-b651-83c6e2515398', NULL);  v_ok := v_ok + 1;
  -- 23. PALANCA CAMBIO UNIV. NEGRO RHYNO RACING
  v_r := public.confirmar_sugerencia_equivalentes('d3c1f780-7267-4c46-887b-7395bb25bc63', NULL);  v_ok := v_ok + 1;
  -- 24. BARRA ESTRIBO COMPLETA AX100 ONIDA
  v_r := public.confirmar_sugerencia_equivalentes('adbaec7e-c529-4ad9-baae-e6e8b09cdd44', NULL);  v_ok := v_ok + 1;
  -- 25. TORNILLO TIRAFONDO NEGRO ECOSPEED
  v_r := public.confirmar_sugerencia_equivalentes('a0781955-c886-4802-a0cc-827912afb2de', NULL);  v_ok := v_ok + 1;
  -- 26. FAROL DELANTERO SPORT100 ENDURIX
  v_r := public.confirmar_sugerencia_equivalentes('3288172a-7ff4-49cd-82fe-9259c49c8e5d', NULL);  v_ok := v_ok + 1;
  -- 27. AMORTIGUADOR GY200 PRUSS BUSHING GRANDE GTS
  v_r := public.confirmar_sugerencia_equivalentes('02bda12c-e6f7-4d49-96c3-78ae5d5f7cb2', NULL);  v_ok := v_ok + 1;
  -- 28. LLAVE GASOLINA ACG200 VINI
  v_r := public.confirmar_sugerencia_equivalentes('bd77de09-f12e-46d1-bba2-12f9a2a150ea', NULL);  v_ok := v_ok + 1;
  -- 29. GOMA 100/80-17 RACING YAMAKUMO
  v_r := public.confirmar_sugerencia_equivalentes('75cc895b-3ab0-4577-98ca-b53cc42ef592', NULL);  v_ok := v_ok + 1;
  -- 30. CENTRO CLUTCH COMP. XPRESS-125/BROSS-150
  v_r := public.confirmar_sugerencia_equivalentes('07dc97ee-c686-4c95-90b2-927e914353a4', NULL);  v_ok := v_ok + 1;
  -- 37. FAROL DIRECCIONAL AX100 RHYNO
  v_r := public.confirmar_sugerencia_equivalentes('7dfec29c-9103-4f61-9611-ae8e485000e5', NULL);  v_ok := v_ok + 1;
  -- 31. VOLTIMETRO BATERIA NEGRO RHYNO RACING
  v_r := public.confirmar_sugerencia_equivalentes('0a6350c9-6307-4719-ac50-cea1f4d29113', NULL);  v_ok := v_ok + 1;
  UPDATE public.producto_grupos SET combina_stock = false, updated_at = now() WHERE id = (v_r->>'grupo_id')::uuid AND combina_stock;  GET DIAGNOSTICS k = ROW_COUNT; v_apag := v_apag + k;
  -- 32. CONO DEL. MODERNO R3 NEGRO RHYNO
  v_r := public.confirmar_sugerencia_equivalentes('dbd64844-a199-476c-a168-4b4d17f9f3a8', NULL);  v_ok := v_ok + 1;
  UPDATE public.producto_grupos SET combina_stock = false, updated_at = now() WHERE id = (v_r->>'grupo_id')::uuid AND combina_stock;  GET DIAGNOSTICS k = ROW_COUNT; v_apag := v_apag + k;
  -- 33. GUARD. DEL. T-REX 150 NEGRO TAIWAN RHYNO
  v_r := public.confirmar_sugerencia_equivalentes('39a7eb14-01bd-412c-8609-ecde5c23fc4f', NULL);  v_ok := v_ok + 1;
  UPDATE public.producto_grupos SET combina_stock = false, updated_at = now() WHERE id = (v_r->>'grupo_id')::uuid AND combina_stock;  GET DIAGNOSTICS k = ROW_COUNT; v_apag := v_apag + k;
  -- 34. CASCO RACING NEGRO GATO
  v_r := public.confirmar_sugerencia_equivalentes('9b39ad0a-aa05-4507-a4b5-027b94a10e0f', NULL);  v_ok := v_ok + 1;
  UPDATE public.producto_grupos SET combina_stock = false, updated_at = now() WHERE id = (v_r->>'grupo_id')::uuid AND combina_stock;  GET DIAGNOSTICS k = ROW_COUNT; v_apag := v_apag + k;
  -- 35. CASCO ABATIBLE ROJO (L) RHYNO RACING
  v_r := public.confirmar_sugerencia_equivalentes('b5d36475-5799-4926-9ce7-afc793862207', NULL);  v_ok := v_ok + 1;
  UPDATE public.producto_grupos SET combina_stock = false, updated_at = now() WHERE id = (v_r->>'grupo_id')::uuid AND combina_stock;  GET DIAGNOSTICS k = ROW_COUNT; v_apag := v_apag + k;
  -- 36. CARETA GRAN AXIS NEGRA IDIFA
  v_r := public.confirmar_sugerencia_equivalentes('743a16e9-0b49-46bb-8390-d7332d1f5e05', NULL);  v_ok := v_ok + 1;
  UPDATE public.producto_grupos SET combina_stock = false, updated_at = now() WHERE id = (v_r->>'grupo_id')::uuid AND combina_stock;  GET DIAGNOSTICS k = ROW_COUNT; v_apag := v_apag + k;
  -- 38. ARO 1.40X17 AA
  v_r := public.confirmar_sugerencia_equivalentes('ebc597bb-6ca6-45ff-bd25-00830715b159', NULL);  v_ok := v_ok + 1;
  UPDATE public.producto_grupos SET combina_stock = false, updated_at = now() WHERE id = (v_r->>'grupo_id')::uuid AND combina_stock;  GET DIAGNOSTICS k = ROW_COUNT; v_apag := v_apag + k;
  -- 39. TANQUE CG200 R6 NEGRO X1000
  v_r := public.confirmar_sugerencia_equivalentes('f5a7ffa1-55e5-407b-9522-930ee8b09dd4', NULL);  v_ok := v_ok + 1;
  UPDATE public.producto_grupos SET combina_stock = false, updated_at = now() WHERE id = (v_r->>'grupo_id')::uuid AND combina_stock;  GET DIAGNOSTICS k = ROW_COUNT; v_apag := v_apag + k;
  -- 41. ASIENTO CG250 RACING GATO
  v_r := public.confirmar_sugerencia_equivalentes('4cabb34d-b96f-4b1a-b1ba-a7953a6c7c44', (SELECT array_agg(m.producto_id) FROM public.producto_grupo_sugerencia_miembros m JOIN public.productos p ON p.id = m.producto_id WHERE m.sugerencia_id = '4cabb34d-b96f-4b1a-b1ba-a7953a6c7c44' AND p.codigo NOT IN ('G-16814', 'I-9374')));  v_ok := v_ok + 1;
  UPDATE public.producto_grupos SET combina_stock = false, updated_at = now() WHERE id = (v_r->>'grupo_id')::uuid AND combina_stock;  GET DIAGNOSTICS k = ROW_COUNT; v_apag := v_apag + k;
  -- 42. PARRILLA TRASERA CG200 NEGRA GATO ORIG
  v_r := public.confirmar_sugerencia_equivalentes('6e54fc10-c64f-4fee-99ed-6d33a08d0d1c', NULL);  v_ok := v_ok + 1;
  UPDATE public.producto_grupos SET combina_stock = false, updated_at = now() WHERE id = (v_r->>'grupo_id')::uuid AND combina_stock;  GET DIAGNOSTICS k = ROW_COUNT; v_apag := v_apag + k;
  -- rechazo 6. FAROL DIRECCIONAL PRESS CUB 100 GATO ORIG
  PERFORM public.rechazar_sugerencia_equivalentes('375daf3d-4eb1-41fb-932c-75c540466d76');  v_no := v_no + 1;
  -- rechazo 8. PARRILLA CG COVER 88 NIQ. GATO ORIG
  PERFORM public.rechazar_sugerencia_equivalentes('7b3ad121-d40e-468f-b131-d1a74838378a');  v_no := v_no + 1;
  -- rechazo 13. LLAVE 12 VINI
  PERFORM public.rechazar_sugerencia_equivalentes('d02f54df-79ca-44bf-b2ae-6002669e2922');  v_no := v_no + 1;
  -- rechazo 22. PISTON STD AX100 RHYNO HQ
  PERFORM public.rechazar_sugerencia_equivalentes('93d56433-9722-448b-a825-53d074f2ecd7');  v_no := v_no + 1;
  IF v_ok <> 28 OR v_no <> 4 THEN RAISE EXCEPTION 'conteo % %', v_ok, v_no; END IF;
END $$;
SELECT public.registrar_migracion('confirmar_equivalentes_morla_1dic.sql');
