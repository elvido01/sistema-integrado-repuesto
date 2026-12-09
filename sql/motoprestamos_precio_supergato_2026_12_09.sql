-- ============================================================
-- Precio de la Super Gato CG200 Rancing 2026 negro (09/12/2026): 33,500 → 85,000,
-- indicado por el dueño. Mismo método que motoprestamos_precios_usadas_2026_12_09.sql.
-- ============================================================
DO $$
DECLARE
  v_mp  uuid := '766fe3d6-6885-4f2b-b2cc-1a91db696fb4';
  v_cam uuid := 'b39506c3-0000-0000-0000-000000000000';
  r record; v_n int; v_total int := 0; v_pres int := 0;
BEGIN
  SELECT tenant_id INTO v_cam FROM public.config_empresa WHERE left(tenant_id::text, 8) = 'b39506c3' LIMIT 1; -- revisado: un registro por tenant
  FOR r IN SELECT * FROM (VALUES
      ('LRPRPLB01TA200572', 85000::numeric)   -- Super Gato CG200 Rancing 2026 negro
    ) AS t(codigo, precio)
  LOOP
    UPDATE public.productos SET precio = r.precio, updated_at = now()
     WHERE tenant_id = v_mp AND codigo = r.codigo AND public.get_stock_actual(id) > 0;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n <> 1 THEN RAISE EXCEPTION 'Motoprestamos: % filas para %', v_n, r.codigo; END IF;
    v_total := v_total + v_n;

    -- La ficha gemela de Caminero la copia el espejo; se asegura igual.
    UPDATE public.productos SET precio = r.precio, updated_at = now()
     WHERE tenant_id = v_cam AND codigo = r.codigo AND precio IS DISTINCT FROM r.precio;

    -- Presentación principal de cada ficha (la que afecta la factura).
    UPDATE public.presentaciones s SET
      precio1      = r.precio,
      margen_pct   = CASE WHEN COALESCE(s.costo, 0) > 0 THEN round((r.precio / s.costo - 1) * 100, 2) ELSE 0 END,
      precio2      = CASE WHEN COALESCE(s.auto_precio2, false) AND COALESCE(s.precio1, 0) > 0
                          THEN round(r.precio * s.precio2 / s.precio1, 2) ELSE s.precio2 END,
      precio3      = CASE WHEN COALESCE(s.auto_precio3, false) AND COALESCE(s.precio1, 0) > 0
                          THEN round(r.precio * s.precio3 / s.precio1, 2) ELSE s.precio3 END,
      precio_final = round(r.precio * (1 - COALESCE(s.descuento_pct, 0) / 100), 2)
    WHERE s.id IN (
      SELECT DISTINCT ON (p.id) x.id
        FROM public.productos p JOIN public.presentaciones x ON x.producto_id = p.id
       WHERE p.tenant_id IN (v_mp, v_cam) AND p.codigo = r.codigo
       ORDER BY p.id, x.afecta_ft DESC NULLS LAST, x.created_at, x.id);
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_pres := v_pres + v_n;
  END LOOP;
  RAISE NOTICE 'Fichas: %, presentaciones: %', v_total, v_pres;
END $$;

DO $$ BEGIN
  IF to_regprocedure('public.registrar_migracion(text)') IS NOT NULL THEN
    PERFORM public.registrar_migracion('motoprestamos_precio_supergato_2026_12_09.sql');
  END IF;
END $$;
