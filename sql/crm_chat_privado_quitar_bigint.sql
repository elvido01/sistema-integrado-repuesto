-- 28/11/2026: omni_chats_excluidos.id es bigint, no uuid: quitar un privado
-- desde Agente IA daba "invalid input syntax for type uuid". Se reemplaza la
-- función (se borra la de uuid para no dejar dos con el mismo nombre).
-- Y, a pedido del dueño, se quita el número de prueba (Flota, 809-769-5965,
-- por teléfono y por nombre) para poder probar el agente con él.
DROP FUNCTION IF EXISTS public.crm_chat_privado_quitar(uuid);

CREATE OR REPLACE FUNCTION public.crm_chat_privado_quitar(p_id bigint)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_tenant uuid := public.get_user_tenant();
  v_admin boolean;
  v_n int;
BEGIN
  SELECT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.tenant_id = v_tenant AND p.role IN ('owner', 'admin'))
      OR EXISTS (SELECT 1 FROM public.usuarios_empresas ue WHERE ue.user_id = auth.uid() AND ue.tenant_id = v_tenant AND ue.rol IN ('owner', 'admin'))
      OR public.is_superadmin()
    INTO v_admin;
  IF NOT v_admin THEN RAISE EXCEPTION 'Solo el dueño o un administrador maneja los chats privados'; END IF;
  DELETE FROM public.omni_chats_excluidos WHERE id = p_id AND tenant_id = v_tenant;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN RAISE EXCEPTION 'No se encontró ese chat privado en tu empresa'; END IF;
  RETURN json_build_object('ok', true);
END $$;
REVOKE EXECUTE ON FUNCTION public.crm_chat_privado_quitar(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_chat_privado_quitar(bigint) TO authenticated;

DO $$
DECLARE v_n int;
BEGIN
  DELETE FROM public.omni_chats_excluidos
   WHERE tenant_id = '00000000-0000-0000-0000-000000000001'
     AND clave IN ('whatsapp:18097695965', 'whatsapp:name:flota-repuestos-morla-hig-ey');
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n NOT IN (1, 2) THEN RAISE EXCEPTION 'se esperaban 1 o 2 filas, hubo %', v_n; END IF;
END $$;

SELECT public.registrar_migracion('crm_chat_privado_quitar_bigint.sql');
SELECT json_agg(oid::regprocedure::text) FROM pg_proc WHERE proname = 'crm_chat_privado_quitar';
