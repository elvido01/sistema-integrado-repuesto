-- (28/11/2026) crm_agente_estado dice si el plan incluye el agente (lo usa el simulador).
CREATE OR REPLACE FUNCTION public.crm_agente_estado()
RETURNS json
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT json_build_object(
    'modo', c.crm_agente_modo,
    'canales', c.crm_agente_canales,
    'tope_dia', c.crm_agente_tope_dia,
    'info', c.crm_agente_info,
    'plan_ok', public._crm_agente_plan_ok(c.tenant_id),
    'tiene_hermes', EXISTS (SELECT 1 FROM public.hermes_sombra_config h WHERE h.tenant_id = c.tenant_id AND h.activo),
    'canales_conectados', (SELECT COALESCE(json_agg(DISTINCT z.platform), '[]'::json) FROM public.zernio_cuentas z WHERE z.tenant_id = c.tenant_id AND z.activo),
    'hoy', (SELECT json_build_object(
              'respondio', count(*) FILTER (WHERE a.decision = 'respondio'),
              'escalo', count(*) FILTER (WHERE a.decision = 'escalo'),
              'omitido', count(*) FILTER (WHERE a.decision IN ('omitido', 'no_responder')),
              'error', count(*) FILTER (WHERE a.decision = 'error'))
            FROM public.crm_agente_acciones a
           WHERE a.tenant_id = c.tenant_id
             AND a.created_at >= date_trunc('day', now() AT TIME ZONE 'America/Santo_Domingo') AT TIME ZONE 'America/Santo_Domingo')
  )
  FROM public.config_empresa c
  WHERE c.tenant_id = public.get_user_tenant();
$$;
REVOKE EXECUTE ON FUNCTION public.crm_agente_estado() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_agente_estado() TO authenticated;
SELECT public.registrar_migracion('crm_agente_estado_plan.sql');
