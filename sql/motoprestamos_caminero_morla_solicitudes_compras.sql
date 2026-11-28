-- 28/11/2026: el dueño pidió la Solicitudes de Compras en MOTOPRÉSTAMOS CAMINERO MORLA
-- (módulo 'solicitudes_compras' en config_empresa.modulos, como Los Naranjos y Odalys).
DO $$
DECLARE v_n int;
BEGIN
  UPDATE public.config_empresa
     SET modulos = CASE WHEN 'solicitudes_compras' = ANY(COALESCE(modulos, '{}')) THEN modulos ELSE array_append(COALESCE(modulos, '{}'), 'solicitudes_compras') END
   WHERE tenant_id = '64b0663a-349f-4c57-a906-0bb66c056e80';
  GET DIAGNOSTICS v_n = ROW_COUNT; IF v_n <> 1 THEN RAISE EXCEPTION 'config_empresa: % filas', v_n; END IF;
END $$;
SELECT public.registrar_migracion('motoprestamos_caminero_morla_solicitudes_compras.sql');
SELECT modulos FROM public.config_empresa WHERE tenant_id = '64b0663a-349f-4c57-a906-0bb66c056e80';
