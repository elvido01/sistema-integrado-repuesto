-- (30/11/2026) MOTOPRÉSTAMOS CAMINERO MORLA usa la misma ficha de cliente que
-- Motopréstamos Los Naranjos (pestaña "Trabajo y Referencias"): es financiera.
UPDATE public.config_empresa
   SET feat_cliente_dealer = true
 WHERE tenant_id = '64b0663a-349f-4c57-a906-0bb66c056e80';

SELECT public.registrar_migracion('ficha_cliente_caminero_morla.sql');

SELECT c.tenant_id, c.nombre, c.feat_cliente_dealer, c.tipo_negocio, c.updated_at,
       (SELECT count(*) FROM public.clientes x WHERE x.tenant_id = c.tenant_id) AS clientes
  FROM public.config_empresa c
 WHERE c.tenant_id = '64b0663a-349f-4c57-a906-0bb66c056e80';
