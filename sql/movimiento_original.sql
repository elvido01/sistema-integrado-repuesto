-- 14/12/2026 Transacciones de Inventario: clic derecho → "Reimprimir
-- movimiento original" (como el SiiF). Devuelve TODAS las líneas de una
-- transacción de inventario (misma referencia_doc) con los datos de la moto.
--
-- Los documentos del SiiF (FT-0000574, CM-0000076...) no se migraron como
-- facturas/compras, solo su kardex: la hoja se arma desde el kardex.
--
-- p_hermana = false → la empresa del usuario (get_user_tenant()).
-- p_hermana = true  → la empresa con la que comparte inventario
--                     (config_empresa.inventario_compartido_con); es la
--                     historia que Transacciones ya muestra con
--                     historial_inventario_compartido. Nada de otra empresa.

CREATE OR REPLACE FUNCTION public.movimiento_original(p_referencia text, p_hermana boolean DEFAULT false)
RETURNS TABLE (
  empresa text,
  fecha timestamptz,
  tipo text,
  referencia_doc text,
  codigo text,
  descripcion text,
  chasis text,
  motor text,
  color text,
  anio integer,
  suplidor text,
  cantidad numeric,
  costo_unitario numeric
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  WITH yo AS (
    SELECT public.get_user_tenant() AS t
  ), destino AS (
    SELECT CASE WHEN p_hermana
                THEN (SELECT ce.inventario_compartido_con FROM public.config_empresa ce, yo WHERE ce.tenant_id = yo.t)
                ELSE (SELECT t FROM yo) END AS t
  )
  SELECT tn.nombre, m.fecha, m.tipo::text, m.referencia_doc,
         p.codigo, p.descripcion, NULLIF(btrim(COALESCE(p.chasis, '')), ''),
         NULLIF(btrim(COALESCE(p.motor, '')), ''), p.color, p.anio, pr.nombre,
         m.cantidad, m.costo_unitario
    FROM destino d
    JOIN public.inventario_movimientos m ON m.tenant_id = d.t
    JOIN public.productos p ON p.id = m.producto_id
    JOIN public.tenants tn ON tn.id = m.tenant_id
    LEFT JOIN public.proveedores pr ON pr.id = p.suplidor_id
   WHERE d.t IS NOT NULL
     AND COALESCE(btrim(p_referencia), '') <> ''
     AND m.referencia_doc = p_referencia
   ORDER BY m.fecha, p.codigo
   LIMIT 500;
$function$;

REVOKE ALL ON FUNCTION public.movimiento_original(text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.movimiento_original(text, boolean) TO authenticated;

SELECT public.registrar_migracion('movimiento_original.sql');
