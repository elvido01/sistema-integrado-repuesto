-- 14/12/2026 Transacciones de Inventario en empresas con inventario
-- compartido (MotoPréstamos ↔ Caminero, Morla ↔ Morla Vieja).
-- Al compartir, la empresa nueva recibió fichas gemelas con un AJUSTE
-- "SALDO INICIAL INVENTARIO COMPARTIDO"; la historia de antes (compras y
-- ventas migradas del SiiF) se quedó en la otra empresa. Consultando un
-- chasis desde MotoPréstamos salía "sin movimientos".
--
-- Esta función devuelve, solo para lectura, los movimientos de la ficha
-- gemela en la empresa hermana ANTERIORES al saldo inicial compartido.
-- No copia nada entre empresas. La empresa sale de get_user_tenant() y la
-- hermana de config_empresa.inventario_compartido_con: un usuario solo ve
-- la historia de las fichas de su propia empresa.

CREATE OR REPLACE FUNCTION public.historial_inventario_compartido(p_producto_ids uuid[])
RETURNS TABLE (
  id uuid,
  producto_local uuid,
  fecha timestamptz,
  tipo text,
  cantidad numeric,
  costo_unitario numeric,
  referencia_doc text,
  empresa text,
  corte timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  WITH yo AS (
    SELECT public.get_user_tenant() AS t
  ), hermana AS (
    SELECT ce.inventario_compartido_con AS o
      FROM public.config_empresa ce, yo
     WHERE ce.tenant_id = yo.t
       AND ce.inventario_compartido_con IS NOT NULL
  ), corte AS (
    SELECT min(m.fecha) AS c
      FROM public.inventario_movimientos m, yo
     WHERE m.tenant_id = yo.t
       AND m.referencia_doc = 'SALDO INICIAL INVENTARIO COMPARTIDO'
  ), pares AS (
    SELECT p.id AS local_id, e.par_id
      FROM public.productos p
      JOIN yo ON p.tenant_id = yo.t
      JOIN public.productos_espejo e ON e.producto_id = p.id
      JOIN public.productos q ON q.id = e.par_id
      JOIN hermana h ON q.tenant_id = h.o
     WHERE p.id = ANY (p_producto_ids[1:20])
  )
  SELECT m.id, pa.local_id, m.fecha, m.tipo::text, m.cantidad, m.costo_unitario,
         m.referencia_doc, t.nombre, corte.c
    FROM pares pa
    JOIN public.inventario_movimientos m ON m.producto_id = pa.par_id
    JOIN public.tenants t ON t.id = m.tenant_id
    CROSS JOIN corte
   WHERE corte.c IS NOT NULL
     AND m.fecha < corte.c
     AND m.espejo_de IS NULL
   ORDER BY m.fecha, m.id;
$function$;

REVOKE ALL ON FUNCTION public.historial_inventario_compartido(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.historial_inventario_compartido(uuid[]) TO authenticated;

SELECT public.registrar_migracion('historial_inventario_compartido.sql');
