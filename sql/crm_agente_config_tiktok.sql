-- 16/12/2026 TikTok conectado por Zernio: el agente puede tenerlo entre sus canales.
-- crm_agente_puede ya lo aceptaba (solo lo que entra por Zernio); faltaba el guardado de la pantalla.
CREATE OR REPLACE FUNCTION public.crm_agente_config_guardar(p_modo text, p_canales text[], p_tope integer, p_info text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant();
  v_es_admin boolean;
  v_n int;
BEGIN
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'Sin empresa activa'; END IF;
  SELECT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.tenant_id = v_tenant AND p.role IN ('owner', 'admin'))
      OR EXISTS (SELECT 1 FROM public.usuarios_empresas ue WHERE ue.user_id = auth.uid() AND ue.tenant_id = v_tenant AND ue.rol IN ('owner', 'admin'))
    INTO v_es_admin;
  IF NOT v_es_admin THEN RAISE EXCEPTION 'Solo el dueño o un administrador puede cambiar el agente'; END IF;
  IF p_modo NOT IN ('apagado', 'sugerir', 'auto_limitado', 'auto') THEN RAISE EXCEPTION 'Modo inválido: %', p_modo; END IF;
  IF p_modo <> 'apagado' AND NOT public._crm_agente_plan_ok(v_tenant) THEN
    RAISE EXCEPTION 'El agente viene con el plan Pro o Enterprise';
  END IF;
  IF p_tope IS NULL OR p_tope < 0 OR p_tope > 1000 THEN RAISE EXCEPTION 'El tope diario va de 0 a 1000'; END IF;
  IF EXISTS (SELECT 1 FROM unnest(COALESCE(p_canales, '{}')) c WHERE c NOT IN ('instagram', 'facebook', 'whatsapp', 'tiktok')) THEN
    RAISE EXCEPTION 'El agente contesta en Instagram, Messenger, WhatsApp y TikTok';
  END IF;

  UPDATE public.config_empresa
     SET crm_agente_modo = p_modo,
         crm_agente_canales = COALESCE(p_canales, '{}'),
         crm_agente_tope_dia = p_tope,
         crm_agente_info = NULLIF(btrim(COALESCE(p_info, '')), '')
   WHERE tenant_id = v_tenant;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN RAISE EXCEPTION 'No se encontró la configuración de la empresa'; END IF;
  RETURN json_build_object('ok', true, 'modo', p_modo);
END $function$
;

SELECT public.registrar_migracion('crm_agente_config_tiktok.sql');
