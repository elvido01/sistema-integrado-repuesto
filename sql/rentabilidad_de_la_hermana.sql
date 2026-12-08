-- ============================================================
-- rentabilidad_de_la_hermana.sql (08/12/2026)
-- ------------------------------------------------------------
-- Segunda parte de "las métricas de REPUESTOS MORLA #1 llegan a REPUESTOS
-- MORLA": Rentabilidad Diaria con el filtro «Las dos juntas / Solo esta».
--
-- _hermana_de_compra(tenant): la hermana cuyas ventas cuenta esta empresa
-- (la empresa compra por ella: compra_por_hermana y la hermana apunta de
-- vuelta). NULL si no aplica. La usan las métricas que suman a la hermana.
--
-- get_rentabilidad_de_la_hermana(desde, hasta): facturas (con sus líneas) y
-- devoluciones de la hermana en ese rango, con la misma forma que lee la
-- pantalla. Solo para la empresa de la sesión que compra por la hermana;
-- rango de 62 días como mucho.
-- ============================================================

CREATE OR REPLACE FUNCTION public._hermana_de_compra(p_tenant uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT h.tenant_id
  FROM public.config_empresa c
  JOIN public.config_empresa h ON h.tenant_id = c.inventario_compartido_con
  WHERE c.tenant_id = p_tenant
    AND COALESCE(c.compra_por_hermana, false)
    AND NOT COALESCE(h.compra_por_hermana, false)
    AND h.inventario_compartido_con = c.tenant_id
  ORDER BY h.tenant_id
  LIMIT 1;
$function$;
REVOKE ALL ON FUNCTION public._hermana_de_compra(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._hermana_de_compra(uuid) TO service_role;

-- ¿El usuario de la sesión puede ver ese módulo en esa empresa? Dueño/admin de
-- la empresa, super admin, o el permiso del módulo. Para lo que muestra datos
-- de la hermana (costos, clientes, caja).
CREATE OR REPLACE FUNCTION public._puede_ver_modulo(p_tenant uuid, p_modulo text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT auth.uid() IS NOT NULL AND (
       EXISTS (SELECT 1 FROM public.profiles p
                WHERE p.id = auth.uid()
                  AND (COALESCE(p.is_superadmin, false)
                       OR (p.tenant_id = p_tenant AND lower(COALESCE(p.role, '')) IN ('admin', 'owner'))))
    OR EXISTS (SELECT 1 FROM public.usuarios_empresas ue
                WHERE ue.user_id = auth.uid() AND ue.tenant_id = p_tenant AND ue.rol IN ('owner', 'admin'))
    OR EXISTS (SELECT 1 FROM public.user_module_permissions m
                WHERE m.user_id = auth.uid() AND m.module_key = p_modulo AND m.can_view));
$function$;
REVOKE ALL ON FUNCTION public._puede_ver_modulo(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._puede_ver_modulo(uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.get_rentabilidad_de_la_hermana(p_desde timestamptz, p_hasta timestamptz)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant  uuid := public.get_user_tenant();
  v_hermana uuid;
  v_nombre  text;
  v_fd      date;
  v_fh      date;
  v_fact    jsonb;
  v_dev     jsonb;
BEGIN
  IF v_tenant IS NULL OR auth.uid() IS NULL OR p_desde IS NULL OR p_hasta IS NULL THEN RETURN NULL; END IF;
  v_hermana := public._hermana_de_compra(v_tenant);
  IF v_hermana IS NULL THEN RETURN NULL; END IF;
  -- Costos y clientes de otra empresa: solo quien puede ver Rentabilidad Diaria.
  IF NOT public._puede_ver_modulo(v_tenant, 'rentabilidad-diaria') THEN
    RAISE EXCEPTION 'No tienes permiso para ver la rentabilidad' USING ERRCODE = '42501';
  END IF;
  IF p_hasta < p_desde OR p_hasta - p_desde > interval '62 days' THEN
    RAISE EXCEPTION 'Rango de fechas muy grande (62 días como mucho)';
  END IF;
  SELECT nombre INTO v_nombre FROM public.config_empresa WHERE tenant_id = v_hermana;

  -- Días locales del rango, para las devoluciones (fecha sin hora).
  v_fd := (p_desde AT TIME ZONE 'America/Santo_Domingo')::date;
  v_fh := (p_hasta AT TIME ZONE 'America/Santo_Domingo')::date;

  SELECT COALESCE(jsonb_agg(x ORDER BY x->>'fecha'), '[]'::jsonb) INTO v_fact
  FROM (
    SELECT jsonb_build_object(
      'id', f.id, 'numero', f.numero, 'fecha', f.fecha,
      'subtotal', f.subtotal, 'descuento', f.descuento, 'recargo', f.recargo,
      'itbis', f.itbis, 'total', f.total, 'forma_pago', f.forma_pago,
      'tipo_pago', f.tipo_pago, 'vendedor', f.vendedor, 'estado', f.estado,
      'clientes', jsonb_build_object('nombre', cl.nombre),
      'facturas_detalle', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          'codigo', d.codigo, 'descripcion', d.descripcion, 'cantidad', d.cantidad,
          'precio', d.precio, 'descuento', d.descuento, 'itbis', d.itbis,
          'importe', d.importe, 'costo_unitario', d.costo_unitario,
          'productos', jsonb_build_object('costo', p.costo)) ORDER BY d.codigo)
        FROM public.facturas_detalle d
        LEFT JOIN public.productos p ON p.id = d.producto_id
        WHERE d.factura_id = f.id), '[]'::jsonb)
    ) AS x
    FROM public.facturas f
    LEFT JOIN public.clientes cl ON cl.id = f.cliente_id
    WHERE f.tenant_id = v_hermana
      AND f.fecha >= p_desde AND f.fecha <= p_hasta
      AND f.estado <> 'ANULADA'   -- igual que la pantalla (.neq): mismas facturas en las dos empresas
    ORDER BY f.fecha
    LIMIT 5000
  ) s;

  SELECT COALESCE(jsonb_agg(x), '[]'::jsonb) INTO v_dev
  FROM (
    SELECT jsonb_build_object(
      'id', dv.id, 'numero', dv.numero, 'fecha_devolucion', dv.fecha_devolucion,
      'subtotal', dv.subtotal, 'descuento_total', dv.descuento_total,
      'itbis_total', dv.itbis_total, 'total_devolucion', dv.total_devolucion,
      'clientes', jsonb_build_object('nombre', cl.nombre),
      'devoluciones_detalle', COALESCE((
        SELECT jsonb_agg(jsonb_build_object('cantidad', dd.cantidad,
                 'productos', jsonb_build_object('costo', p.costo)))
        FROM public.devoluciones_detalle dd
        LEFT JOIN public.productos p ON p.id = dd.producto_id
        WHERE dd.devolucion_id = dv.id), '[]'::jsonb)
    ) AS x
    FROM public.devoluciones dv
    LEFT JOIN public.clientes cl ON cl.id = dv.cliente_id
    WHERE dv.tenant_id = v_hermana
      AND dv.fecha_devolucion >= v_fd AND dv.fecha_devolucion <= v_fh
    ORDER BY dv.fecha_devolucion
    LIMIT 2000
  ) s;

  RETURN jsonb_build_object('empresa', v_nombre, 'facturas', v_fact, 'devoluciones', v_dev);
END
$function$;
REVOKE ALL ON FUNCTION public.get_rentabilidad_de_la_hermana(timestamptz, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_rentabilidad_de_la_hermana(timestamptz, timestamptz) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

DO $$ BEGIN
  IF to_regprocedure('public.registrar_migracion(text)') IS NOT NULL THEN
    PERFORM public.registrar_migracion('rentabilidad_de_la_hermana.sql');
  END IF;
END $$;
