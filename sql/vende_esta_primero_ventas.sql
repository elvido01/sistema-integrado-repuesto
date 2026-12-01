-- 01/12/2026: "Vende esta primero" en Ventas (paso 3 de relacionar productos).
-- Hoy el equivalente solo se ofrece cuando la pieza está AGOTADA: por eso se vende la
-- marca nueva y la vieja se queda. Aquí, si lo que se factura tiene en su grupo otra
-- pieza PARADA (6 meses sin salida y 90 días sin entrada) con existencia y precio por
-- encima del costo, se avisa. Solo lee. Los grupos de colores no cuentan: el que pide
-- el tanque azul no quiere el negro.
CREATE OR REPLACE FUNCTION public.get_vender_primero(p_ids uuid[], p_nivel int DEFAULT 1)
RETURNS TABLE (id uuid, codigo text, descripcion text, existencia numeric, precio numeric,
               con_id uuid, con_codigo text, con_descripcion text, meses int)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant();
  v_piso   numeric;
BEGIN
  IF v_tenant IS NULL OR COALESCE(cardinality(p_ids), 0) = 0 THEN RETURN; END IF;
  -- El mismo piso que el bloqueo bajo costo de Ventas.
  SELECT 1 + COALESCE(c.margen_minimo_pct, 0) / 100.0 INTO v_piso FROM public.config_empresa c WHERE c.tenant_id = v_tenant;

  RETURN QUERY
  WITH src AS (
    SELECT p.id, p.codigo, p.descripcion, max(u.pos)::int AS pos,
           COALESCE((SELECT x.precio1 FROM public.presentaciones x WHERE x.producto_id = p.id
                      ORDER BY x.afecta_ft DESC NULLS LAST, x.id LIMIT 1), p.precio, 0) AS pa
      FROM unnest(p_ids) WITH ORDINALITY u(pid, pos)
      JOIN public.productos p ON p.id = u.pid AND p.tenant_id = v_tenant
     GROUP BY p.id ORDER BY 4 DESC LIMIT 30
  ),
  par AS (
    SELECT DISTINCT src.id AS a, src.codigo AS ca, src.descripcion AS da, src.pos, src.pa, m2.producto_id AS b
      FROM src
      JOIN public.producto_grupo_miembros m1 ON m1.producto_id = src.id
      JOIN public.producto_grupos g ON g.id = m1.grupo_id AND g.tenant_id = v_tenant AND g.combina_stock
      JOIN public.producto_grupo_miembros m2 ON m2.grupo_id = g.id AND m2.producto_id <> src.id
     WHERE m2.producto_id <> ALL (p_ids)
       -- Si la que se está vendiendo también está parada, no hay por qué cambiarla.
       AND EXISTS (SELECT 1 FROM public.inventario_movimientos i
                    WHERE i.tenant_id = v_tenant AND i.producto_id = src.id AND i.tipo = 'SALIDA' AND i.cantidad < 0
                      AND i.fecha > now() - interval '180 days')
  ),
  cand AS (
    SELECT par.*, p.codigo AS cb, p.descripcion AS db, p.costo, mv.ex,
           COALESCE(mv.ult_salida, mv.primera) AS desde,
           CASE WHEN pr.id IS NULL THEN COALESCE(p.precio, 0)
                WHEN p_nivel = 3 AND COALESCE(pr.auto_precio3, false) AND COALESCE(pr.precio3, 0) > 0 THEN pr.precio3
                WHEN p_nivel IN (2, 3) AND COALESCE(pr.auto_precio2, false) AND COALESCE(pr.precio2, 0) > 0 THEN pr.precio2
                ELSE COALESCE(pr.precio1, 0) END::numeric AS pv
      FROM par
      JOIN public.productos p ON p.id = par.b AND p.tenant_id = v_tenant AND COALESCE(p.activo, true)
                             AND COALESCE(p.naturaleza, 'bien') = 'bien'
      CROSS JOIN LATERAL (
        SELECT sum(i.cantidad) AS ex,
               max(i.fecha) FILTER (WHERE i.tipo = 'SALIDA' AND i.cantidad < 0) AS ult_salida,
               min(i.fecha) FILTER (WHERE i.cantidad > 0) AS primera,
               max(i.fecha) FILTER (WHERE i.cantidad > 0) AS ult_entrada
          FROM public.inventario_movimientos i WHERE i.tenant_id = v_tenant AND i.producto_id = p.id) mv
      LEFT JOIN LATERAL (SELECT x.id, x.precio1, x.precio2, x.precio3, x.auto_precio2, x.auto_precio3
                           FROM public.presentaciones x WHERE x.producto_id = p.id
                          ORDER BY x.afecta_ft DESC NULLS LAST, x.id LIMIT 1) pr ON true
     WHERE mv.ex > 0
       AND (mv.ult_salida IS NULL OR mv.ult_salida < now() - interval '180 days')
       AND mv.ult_entrada < now() - interval '90 days'
  ),
  uno AS (
    -- Una por pieza que se vende: donde más dinero hay parado.
    SELECT DISTINCT ON (c.a) c.* FROM cand c
     WHERE c.pv > 0 AND COALESCE(c.costo, 0) > 0 AND c.pv >= c.costo * COALESCE(v_piso, 1)
       -- No se cambia un Motul de 1,100 por un Abro de 230 (baja la venta), ni por una 4 veces más cara.
       AND (c.pa <= 0 OR c.pv BETWEEN c.pa * 0.6 AND c.pa * 3.5)
     ORDER BY c.a, c.ex * c.costo DESC, c.cb
  )
  SELECT u.b, u.cb::text, u.db::text, u.ex, u.pv, u.a, u.ca::text, u.da::text,
         GREATEST(1, floor(extract(epoch FROM now() - u.desde) / 2629800))::int
    FROM uno u ORDER BY u.pos DESC LIMIT 2;
END $function$;

REVOKE ALL ON FUNCTION public.get_vender_primero(uuid[], int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_vender_primero(uuid[], int) TO authenticated;

SELECT public.registrar_migracion('vende_esta_primero_ventas.sql');
