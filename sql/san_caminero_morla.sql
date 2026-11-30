-- (30/11/2026) El dueño: activar SAN Ahorro en MotoPréstamos Caminero Morla.
UPDATE public.config_empresa SET modulos = modulos || ARRAY['san']
 WHERE tenant_id = '64b0663a-349f-4c57-a906-0bb66c056e80' AND NOT ('san' = ANY (modulos));
SELECT public.registrar_migracion('san_caminero_morla.sql');
