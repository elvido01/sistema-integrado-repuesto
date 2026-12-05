-- =====================================================================
-- H-1307 pasa a I-7413 (Repuestos Morla, 05/12/2026)
-- ---------------------------------------------------------------------
-- Almonte le cambió el código a la pieza: misma referencia 96000-06045,
-- mismo precio (454 en OC-0168, 452 en OC-0400). El dueño confirmó en la
-- gaveta que es CABEZA 8 (la descripción vieja decía "CAB. 10").
-- Regla del dueño: el código es el de la factura. Se renombra el artículo
-- (no se crea otro: las 273 unidades siguen juntas); H-1307 queda en
-- codigos_anteriores para el buscador. Las ventas y OC-0168 siguen diciendo
-- H-1307 (cada documento dice lo que dijo); OC-0400 dice lo que dice su factura.
-- El espejo de Morla Vieja va por id (productos_espejo): copia solo.
-- =====================================================================
DO $r$
DECLARE v_n int;
BEGIN
  IF EXISTS (SELECT 1 FROM public.productos WHERE tenant_id = '00000000-0000-0000-0000-000000000001' AND upper(codigo) = 'I-7413') THEN
    RAISE EXCEPTION 'I-7413 ya existe';
  END IF;

  UPDATE public.productos
     SET codigo = 'I-7413',
         descripcion = 'TORNILLO 10 CAB. 8 NIQ. (100 PCS) RHYNO',
         codigos_anteriores = CASE WHEN COALESCE(btrim(codigos_anteriores), '') = '' THEN 'H-1307'
                                   ELSE codigos_anteriores || ', H-1307' END
   WHERE id = '54e16226-011f-40d1-8452-45b2230722ea' AND codigo = 'H-1307';
  GET DIAGNOSTICS v_n = ROW_COUNT; IF v_n <> 1 THEN RAISE EXCEPTION 'producto %', v_n; END IF;

  UPDATE public.compras_detalle
     SET codigo = 'I-7413', descripcion = 'TORNILLO 10 CAB. 8 NIQ. (100 PCS) RHYNO'
   WHERE id = '761d7e7b-fa80-4016-b863-4f9ec494d076' AND codigo = 'H-1307';
  GET DIAGNOSTICS v_n = ROW_COUNT; IF v_n <> 1 THEN RAISE EXCEPTION 'linea OC-0400 %', v_n; END IF;

  -- Ya empareja por código exacto: la pareja de la memoria sobra.
  DELETE FROM public.compras_codigos_suplidor
   WHERE tenant_id = '00000000-0000-0000-0000-000000000001'
     AND suplidor_id = '08984d08-81f9-4659-a7a9-fb85e9c098cb' AND upper(codigo_suplidor) = 'I-7413';
END $r$;

SELECT public.registrar_migracion('renombra_h1307_a_i7413.sql');

SELECT json_agg(json_build_object('emp', right(p.tenant_id::text, 1), 'cod', p.codigo, 'desc', p.descripcion, 'anteriores', p.codigos_anteriores,
         'existencia', (SELECT SUM(m.cantidad) FROM public.inventario_movimientos m WHERE m.producto_id = p.id),
         'linea_oc0400', (SELECT d.codigo FROM public.compras_detalle d WHERE d.id = '761d7e7b-fa80-4016-b863-4f9ec494d076')) ORDER BY p.tenant_id)
  FROM public.productos p
 WHERE p.id IN ('54e16226-011f-40d1-8452-45b2230722ea', '8d58cdff-e87b-4915-aec6-c6c4028a3150');
