-- ============================================================
-- LA NÓMINA, UNA SOLA VEZ EN LA CAJA
-- ============================================================
-- (30/11/2026) MotoPréstamos: la nómina #32 (65,000, módulo Nómina) es "solo
-- administrador"; la RLS se la esconde al gerente y su cierre no la restaba, así
-- que la tecleó como gasto "NOMINAS" y la caja quedó en -64,273.34.
--   1. Ese gasto se amarra a la nómina #32: cuenta una vez (por el gasto).
--      El cierre ya guardado no se toca.
--   2. cierre_compromisos_ocultos: el TOTAL en efectivo de lo que el cajero no
--      puede ver. Sin nombres ni sueldos. Lo usan el cierre y el aviso al
--      teclear un gasto de nómina.
-- Idempotente.
-- ============================================================
UPDATE public.nomina_detalle
   SET gasto_id = '432e4654-a091-45b0-8027-e5120b55edf5'
 WHERE nomina_id = '19d272d7-f4d9-45f0-9075-7c83ec66b9bc' AND gasto_id IS NULL
   -- Solo si lo que falta por amarrar es exactamente el gasto.
   AND (SELECT sum(z.neto) FROM public.nomina_detalle z
         WHERE z.nomina_id = '19d272d7-f4d9-45f0-9075-7c83ec66b9bc' AND z.gasto_id IS NULL) = 65000
   AND EXISTS (SELECT 1 FROM public.gastos_diarios g
                WHERE g.id = '432e4654-a091-45b0-8027-e5120b55edf5' AND NOT COALESCE(g.anulado, false) AND g.monto = 65000);

DROP FUNCTION IF EXISTS public.cierre_compromisos_ocultos(timestamptz, timestamptz);

CREATE OR REPLACE FUNCTION public.cierre_compromisos_ocultos(p_tenant uuid, p_desde timestamptz, p_hasta timestamptz)
RETURNS json
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'private'
AS $function$
BEGIN
  -- La empresa de la PANTALLA tiene que ser la activa: si se cambió en otra
  -- pestaña o en la app, se restaría la nómina de otra.
  IF p_tenant IS NULL OR p_tenant IS DISTINCT FROM public.get_user_tenant() THEN
    RAISE EXCEPTION 'La empresa activa cambió: recarga la pantalla';
  END IF;
  -- Solo quien cuadra la caja, y solo lo reciente: no es un historial de sueldos.
  IF NOT (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid()
                   AND (p.role IN ('admin', 'owner', 'gerente', 'manager') OR COALESCE(p.is_superadmin, false)))
       OR EXISTS (SELECT 1 FROM public.usuarios_empresas ue WHERE ue.user_id = auth.uid() AND ue.tenant_id = p_tenant AND ue.rol IN ('owner', 'admin'))
       OR EXISTS (SELECT 1 FROM public.user_module_permissions m WHERE m.user_id = auth.uid() AND m.module_key = 'cierre-caja' AND m.can_view)) THEN
    RETURN '[]'::json;
  END IF;
  IF p_hasta - p_desde > interval '73 hours' OR p_desde < now() - interval '10 days' THEN RETURN '[]'::json; END IF;
  -- Con varias cajas la nómina sale empleado por empleado con su gasto: nada oculto.
  IF private._modo_caja(p_tenant) = 'varias' THEN RETURN '[]'::json; END IF;

  RETURN (
  SELECT COALESCE(json_agg(json_build_object(
           'id', c.id, 'tipo', c.tipo, 'fecha_pago', c.fecha_pago,
           'monto_efectivo', public.compromiso_efectivo_pendiente(c.id, c.monto)) ORDER BY c.fecha_pago), '[]'::json)
    FROM public.compromisos c
   WHERE c.tenant_id = p_tenant
     AND c.activo = false
     AND (c.solo_admin OR lower(COALESCE(c.tipo, '')) = 'nomina')
     AND COALESCE(c.forma_pago, 'Efectivo') ILIKE '%efectivo%'
     AND c.fecha_pago BETWEEN p_desde AND p_hasta
     AND public.compromiso_efectivo_pendiente(c.id, c.monto) > 0);
END $function$;

REVOKE ALL ON FUNCTION public.cierre_compromisos_ocultos(uuid, timestamptz, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cierre_compromisos_ocultos(uuid, timestamptz, timestamptz) TO authenticated;

SELECT public.registrar_migracion('nomina_una_vez_en_caja.sql');
