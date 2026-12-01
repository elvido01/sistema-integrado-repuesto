-- (01/12/2026) El dueño: la mora de MotoPréstamos Caminero Morla en 4%, como las demás financieras.
UPDATE public.config_empresa SET mora_pct_default = 4
 WHERE tenant_id = '64b0663a-349f-4c57-a906-0bb66c056e80' AND COALESCE(mora_pct_default, 0) = 0;
SELECT public.registrar_migracion('mora_caminero_morla.sql');
SELECT nombre, mora_pct_default,
       (SELECT count(*) FROM public.prestamos p WHERE p.tenant_id = c.tenant_id) AS prestamos,
       (SELECT count(*) FROM public.clientes p WHERE p.tenant_id = c.tenant_id) AS clientes,
       (SELECT count(*) FROM public.clientes p WHERE p.tenant_id = c.tenant_id AND NOT COALESCE(p.generar_mora, true)) AS sin_mora,
       (SELECT count(*) FROM public.clientes p WHERE p.tenant_id = c.tenant_id AND COALESCE(p.mora_pct, 0) > 0) AS mora_propia
  FROM public.config_empresa c WHERE tenant_id = '64b0663a-349f-4c57-a906-0bb66c056e80';
