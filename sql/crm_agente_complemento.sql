-- 01/12/2026: el agente ofrece UN complemento cuando el cliente escoge una pieza.
-- Recibe lo que se le dijo al cliente ("careta negra azul…", 1658), encuentra ESA pieza y
-- devuelve la mejor pareja de get_complementos_venta, con frenos más duros que en Ventas:
-- aquí no hay un vendedor mirando. Si hay duda, no devuelve nada y no se ofrece.
CREATE OR REPLACE FUNCTION public.crm_agente_complemento(p_pieza text, p_monto numeric)
RETURNS json
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant();
  v_ids    uuid[];
  v_desc   text;
  v_nums   text[];
  r        record;
BEGIN
  IF v_tenant IS NULL OR COALESCE(p_monto, 0) <= 0 THEN RETURN NULL; END IF;

  -- La pieza: mismo precio (redondeado, como se le dijo), con existencia, y UNA sola que
  -- tenga las palabras. Se busca por palabras porque la IA le cambia el nombre.
  SELECT array_agg(x.id) INTO v_ids FROM (
    SELECT p.id, rank() OVER (ORDER BY (SELECT count(*) FROM unnest(w.pal) u WHERE p.descripcion ILIKE '%' || u || '%') DESC) AS rk,
           (SELECT count(*) FROM unnest(w.pal) u WHERE p.descripcion ILIKE '%' || u || '%') AS aciertos, cardinality(w.pal) AS de
      FROM public.productos p, (SELECT public._hermes_palabras(p_pieza) AS pal) w
     WHERE p.tenant_id = v_tenant AND COALESCE(p.activo, true) AND COALESCE(p.naturaleza, 'bien') = 'bien'
       AND cardinality(w.pal) > 0
       AND EXISTS (SELECT 1 FROM unnest(w.pal) u WHERE p.descripcion ILIKE '%' || u || '%')
       AND (round(p.precio) = round(p_monto) OR EXISTS (SELECT 1 FROM public.presentaciones pr WHERE pr.producto_id = p.id AND round(pr.precio1) = round(p_monto)))
       AND public.get_stock_actual(p.id) > 0
  ) x WHERE x.rk = 1 AND x.aciertos >= GREATEST(1, ceil(x.de * 0.6));
  IF COALESCE(cardinality(v_ids), 0) <> 1 THEN RETURN NULL; END IF;

  SELECT descripcion INTO v_desc FROM public.productos WHERE id = v_ids[1];
  SELECT array_agg(DISTINCT m[1]) INTO v_nums FROM regexp_matches(v_desc, '([0-9]{2,4})', 'g') m WHERE m[1]::int >= 70;

  FOR r IN
    SELECT c.*, p.descripcion AS d,
           EXISTS (SELECT 1 FROM regexp_matches(p.descripcion, '([0-9]{2,4})', 'g') m WHERE m[1]::int >= 70 AND m[1] = ANY (COALESCE(v_nums, '{}'))) AS mismo_num,
           EXISTS (SELECT 1 FROM regexp_matches(p.descripcion, '([0-9]{2,4})', 'g') m WHERE m[1]::int >= 70) AS con_num
      FROM public.get_complementos_venta(v_ids, 6, 1) WITH ORDINALITY
             AS c(id, codigo, descripcion, existencia, precio, con_id, con_codigo, con_descripcion, origen, veces, de, confirmar_moto, misma_moto, ord)
      JOIN public.productos p ON p.id = c.id
     ORDER BY c.ord
  LOOP
    CONTINUE WHEN r.confirmar_moto OR r.precio < 1 OR length(r.d) > 80;
    -- De memoria: 1 de cada 5 facturas. Por regla de la misma moto: que el número coincida (125 con 125).
    CONTINUE WHEN r.origen = 'historial' AND r.veces::numeric / NULLIF(r.de, 0) < 0.20;
    CONTINUE WHEN r.origen = 'regla' AND r.misma_moto AND NOT r.mismo_num;
    -- Las dos dicen número de moto y no es el mismo (banda 125 con banda 100): no.
    CONTINUE WHEN r.origen <> 'fijo' AND v_nums IS NOT NULL AND r.con_num AND NOT r.mismo_num;
    RETURN json_build_object('id', r.id, 'codigo', r.codigo, 'pieza', btrim(regexp_replace(r.d, '\s+', ' ', 'g')), 'monto', round(r.precio));
  END LOOP;
  RETURN NULL;
END $function$;

REVOKE ALL ON FUNCTION public.crm_agente_complemento(text, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_agente_complemento(text, numeric) TO authenticated;

SELECT public.registrar_migracion('crm_agente_complemento.sql');
