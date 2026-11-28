-- 28/11/2026: el dueño pidió pasar "Motoprestasmos Caminero Morla" (64b0663a,
-- creada 07/09, sin facturas, préstamos ni productos) a tipo FINANCIERA,
-- igual que MotoPréstamos Odalys: tipo_negocio, feat_financiera y
-- financiamiento propio.
DO $$
DECLARE v_n int;
BEGIN
  UPDATE public.config_empresa
     SET tipo_negocio = 'financiera', feat_financiera = true, financiamiento_tipo = 'propio'
   WHERE tenant_id = '64b0663a-349f-4c57-a906-0bb66c056e80';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN RAISE EXCEPTION 'config_empresa: % filas', v_n; END IF;
END $$;

SELECT public.registrar_migracion('motoprestamos_caminero_morla_financiera.sql');

SELECT tenant_id, tipo_negocio, feat_financiera, financiamiento_tipo
  FROM public.config_empresa WHERE tenant_id = '64b0663a-349f-4c57-a906-0bb66c056e80';
