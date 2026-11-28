-- 28/11/2026: el dueño pidió encender el Agente IA en Repuestos Morla
-- (ya agregó a su mamá en Conversaciones privadas): automático limitado en
-- WhatsApp (Zernio), Instagram y Messenger; tope 60 al día.
DO $$
DECLARE v_n int;
BEGIN
  UPDATE public.config_empresa
     SET crm_agente_modo = 'auto_limitado',
         crm_agente_canales = ARRAY['whatsapp', 'instagram', 'facebook']
   WHERE tenant_id = '00000000-0000-0000-0000-000000000001';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN RAISE EXCEPTION 'config_empresa: % filas', v_n; END IF;
  IF NOT public._crm_agente_plan_ok('00000000-0000-0000-0000-000000000001') THEN RAISE EXCEPTION 'el plan no incluye el agente'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.hermes_sombra_config WHERE tenant_id = '00000000-0000-0000-0000-000000000001' AND activo) THEN
    RAISE EXCEPTION 'sin usuario Hermes activo';
  END IF;
END $$;
SELECT public.registrar_migracion('morla_agente_encender.sql');
SELECT crm_agente_modo, crm_agente_canales, crm_agente_tope_dia FROM public.config_empresa WHERE tenant_id = '00000000-0000-0000-0000-000000000001';
