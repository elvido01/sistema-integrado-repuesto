-- =====================================================================
-- Corrige OC-0411 (Repuestos Morla, Almonte FT-162259, 04/12/2026)
-- ---------------------------------------------------------------------
-- La lectura de la foto cambió códigos (memoria del suplidor aprendida por
-- parecido): X-0175 aro NATURAL entró como X-0180 MORADO (2) y X-0983 NEGRO
-- y X-0984 ROJO entraron los dos como X-0980 AMARILLO (6 + 6).
-- El dueño ya había compensado a mano los covers: SA-000489 (−12 X-0980) y
-- EN-001024 (+6 X-0984). Esos documentos NO se borran: se dejan y se
-- compensan con dos ajustes, para que el kardex de la compra diga lo que
-- dice la compra (si alguien la edita después, no se descuadra).
-- Resultado: X-0180 −2, X-0175 +2, X-0983 +6; X-0980 y X-0984 quedan igual.
-- Costos: X-0180 y X-0980 vuelven al de su compra anterior (OC-0303, OC-0343).
-- El espejo Morla ↔ Morla Vieja copia todo por sus triggers.
-- =====================================================================
DO $c$
DECLARE
  v_t   constant uuid := '00000000-0000-0000-0000-000000000001';
  v_usr constant uuid := 'a9a2d9fd-c408-4d33-b1c7-1f7f29e397fb';
  v_x0175 uuid; v_x0180 uuid; v_x0980 uuid; v_x0983 uuid; v_x0984 uuid; v_n int;
BEGIN
  SELECT id INTO v_x0180 FROM public.productos WHERE tenant_id = v_t AND codigo = 'X-0180';
  SELECT id INTO v_x0980 FROM public.productos WHERE tenant_id = v_t AND codigo = 'X-0980';
  SELECT id INTO v_x0983 FROM public.productos WHERE tenant_id = v_t AND codigo = 'X-0983';
  SELECT id INTO v_x0984 FROM public.productos WHERE tenant_id = v_t AND codigo = 'X-0984';
  IF v_x0180 IS NULL OR v_x0980 IS NULL OR v_x0983 IS NULL OR v_x0984 IS NULL THEN
    RAISE EXCEPTION 'falta un producto';
  END IF;

  -- 1) X-0175 (no existía): copia de la ficha del X-0180, otro color.
  SELECT id INTO v_x0175 FROM public.productos WHERE tenant_id = v_t AND codigo = 'X-0175';
  IF v_x0175 IS NULL THEN
    INSERT INTO public.productos (codigo, referencia, descripcion, tipo_id, marca_id, suplidor_id, garantia_meses,
      itbis_pct, min_stock, max_stock, activo, ubicacion, precio, costo, stock_mode, modelos_ids, tenant_id,
      condicion, medida, naturaleza)
    SELECT 'X-0175', referencia, 'ARO 1.40X17 SIN BORDE NATURAL RHYNO', tipo_id, marca_id, suplidor_id, garantia_meses,
      itbis_pct, 0, 0, true, ubicacion, precio, 1158.33, stock_mode, modelos_ids, tenant_id, condicion, medida, naturaleza
    FROM public.productos WHERE id = v_x0180
    RETURNING id INTO v_x0175;
  END IF;

  -- 2) Las líneas de la compra con el código de la factura.
  UPDATE public.compras_detalle SET producto_id = v_x0175, codigo = 'X-0175', descripcion = 'ARO 1.40X17 SIN BORDE NATURAL RHYNO'
   WHERE id = '53da8bae-6d16-4520-a796-55ee26c90112' AND producto_id = v_x0180;
  GET DIAGNOSTICS v_n = ROW_COUNT; IF v_n <> 1 THEN RAISE EXCEPTION 'linea aro %', v_n; END IF;
  UPDATE public.compras_detalle SET producto_id = v_x0983, codigo = 'X-0983', descripcion = 'COVER TIMON PRO TAPER NEGRO RHYNO RACING'
   WHERE id = '1c9d7c76-17b2-40ee-b77c-0674488bfd7d' AND producto_id = v_x0980;
  GET DIAGNOSTICS v_n = ROW_COUNT; IF v_n <> 1 THEN RAISE EXCEPTION 'linea negro %', v_n; END IF;
  UPDATE public.compras_detalle SET producto_id = v_x0984, codigo = 'X-0984', descripcion = 'COVER TIMON PRO TAPER ROJO RHYNO RACING'
   WHERE id = 'c4770549-4af8-4299-be69-7cfda7a9921d' AND producto_id = v_x0980;
  GET DIAGNOSTICS v_n = ROW_COUNT; IF v_n <> 1 THEN RAISE EXCEPTION 'linea rojo %', v_n; END IF;

  -- 3) Compensar las correcciones a mano del dueño (sus documentos se quedan).
  INSERT INTO public.inventario_movimientos (producto_id, fecha, tipo, cantidad, costo_unitario, referencia_doc, usuario_id, tenant_id)
  VALUES (v_x0980, '2026-12-04', 'AJUSTE', 12, 224.71, 'CORRIGE-SA-000489 (OC-0411 ya corregida)', v_usr, v_t),
         (v_x0984, '2026-12-04', 'AJUSTE', -6, 207, 'CORRIGE-EN-001024 (OC-0411 ya corregida)', v_usr, v_t);

  -- 4) El kardex de la compra a los artículos correctos (la copia de Morla Vieja sigue sola).
  UPDATE public.inventario_movimientos SET producto_id = v_x0175 WHERE id = '764c240c-2cec-4668-8a65-f4b011874c6a' AND producto_id = v_x0180;
  GET DIAGNOSTICS v_n = ROW_COUNT; IF v_n <> 1 THEN RAISE EXCEPTION 'kardex aro %', v_n; END IF;
  UPDATE public.inventario_movimientos SET producto_id = v_x0983 WHERE id = '44f450f6-276e-4a41-8c99-a78fa055ea98' AND producto_id = v_x0980;
  GET DIAGNOSTICS v_n = ROW_COUNT; IF v_n <> 1 THEN RAISE EXCEPTION 'kardex negro %', v_n; END IF;
  UPDATE public.inventario_movimientos SET producto_id = v_x0984 WHERE id = '3ff4135b-c2f8-42c8-8379-e99f6f316d9b' AND producto_id = v_x0980;
  GET DIAGNOSTICS v_n = ROW_COUNT; IF v_n <> 1 THEN RAISE EXCEPTION 'kardex rojo %', v_n; END IF;

  -- 5) Costos de antes de esta compra (no se compraron).
  UPDATE public.productos SET costo = 1102.97 WHERE id = v_x0180;  -- OC-0303: 1,016 −8% +18%
  UPDATE public.productos SET costo = 205.18 WHERE id = v_x0980;   -- OC-0343: 189 −8% +18%

  -- 6) La memoria mala del suplidor, fuera.
  DELETE FROM public.compras_codigos_suplidor
   WHERE tenant_id = v_t AND suplidor_id = '08984d08-81f9-4659-a7a9-fb85e9c098cb'
     AND upper(codigo_suplidor) IN ('X-0175', 'X-0983');
END $c$;

SELECT public.registrar_migracion('corrige_oc_0411_codigos.sql');

SELECT json_agg(json_build_object('cod', p.codigo, 'empresa', right(p.tenant_id::text, 1), 'costo', p.costo,
         'existencia', (SELECT SUM(m.cantidad) FROM public.inventario_movimientos m WHERE m.producto_id = p.id)) ORDER BY p.codigo, p.tenant_id)
  FROM public.productos p
 WHERE p.tenant_id IN ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002')
   AND p.codigo IN ('X-0175', 'X-0180', 'X-0980', 'X-0983', 'X-0984');
