-- 28/11/2026: el dueño pidió corregir el nombre ("Motoprestasmos" con una s de más).
DO $$
DECLARE v_n int;
BEGIN
  UPDATE public.tenants SET nombre = 'MOTOPRÉSTAMOS CAMINERO MORLA' WHERE id = '64b0663a-349f-4c57-a906-0bb66c056e80';
  GET DIAGNOSTICS v_n = ROW_COUNT; IF v_n <> 1 THEN RAISE EXCEPTION 'tenants: % filas', v_n; END IF;
  UPDATE public.config_empresa SET nombre = 'MOTOPRÉSTAMOS CAMINERO MORLA' WHERE tenant_id = '64b0663a-349f-4c57-a906-0bb66c056e80';
  GET DIAGNOSTICS v_n = ROW_COUNT; IF v_n <> 1 THEN RAISE EXCEPTION 'config_empresa: % filas', v_n; END IF;
END $$;
SELECT public.registrar_migracion('motoprestamos_caminero_morla_nombre.sql');
