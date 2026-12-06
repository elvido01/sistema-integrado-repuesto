-- equipo_datos_arte.sql (06/12/2026)
-- Para el Arte gratis con plantilla y el Paso 3 de Equipo IA, a raíz del video de
-- tendencias 2027 (prueba social real + textos que digan para qué moto sirve):
--   · vendidos_30d: unidades vendidas en 30 días por ESTA empresa, con la misma
--     cuenta del Paso 1 («Gancho: se vende bien (N en 30 días)»).
--   · modelos: las motos de la pieza (productos.modelos_ids → modelos + marcas),
--     como «BAJAJ PLATINA».
-- Solo lee (STABLE, sin escribir). La empresa sale de get_user_tenant(): una pieza
-- de otra empresa devuelve null.

CREATE OR REPLACE FUNCTION public.equipo_datos_arte(p_producto uuid)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT jsonb_build_object(
    'vendidos_30d', COALESCE((
      SELECT SUM(fd.cantidad) FROM public.facturas_detalle fd
      JOIN public.facturas f ON f.id = fd.factura_id
      WHERE fd.producto_id = p.id AND f.tenant_id = p.tenant_id
        AND f.fecha >= CURRENT_DATE - INTERVAL '30 days'
        AND f.estado <> 'Anulada'), 0),
    'modelos', COALESCE((
      SELECT jsonb_agg(m.nombre ORDER BY m.nombre)
      FROM (SELECT DISTINCT trim(concat_ws(' ', ma.nombre, mo.nombre)) AS nombre
              FROM public.modelos mo
              LEFT JOIN public.marcas ma ON ma.id = mo.marca_id
             WHERE mo.id = ANY (p.modelos_ids)) m
      WHERE m.nombre <> ''), '[]'::jsonb)
  )
  FROM public.productos p
  WHERE p.id = p_producto AND p.tenant_id = public.get_user_tenant();
$function$;

REVOKE ALL ON FUNCTION public.equipo_datos_arte(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.equipo_datos_arte(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';

DO $$ BEGIN
  IF to_regprocedure('public.registrar_migracion(text)') IS NOT NULL THEN
    PERFORM public.registrar_migracion('equipo_datos_arte.sql');
  END IF;
END $$;
