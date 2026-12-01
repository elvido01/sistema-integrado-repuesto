-- (01/12/2026) El dueño: las Navi son 2026 (a la blanca le faltaba el año).
UPDATE public.productos SET anio = 2026
 WHERE id = '8fadb205-39df-4b47-92a6-640eb076b574' AND tenant_id = '64b0663a-349f-4c57-a906-0bb66c056e80' AND anio IS NULL;
SELECT public.registrar_migracion('navi_blanca_2026.sql');
SELECT codigo, referencia, descripcion, color, anio FROM public.productos WHERE tenant_id = '64b0663a-349f-4c57-a906-0bb66c056e80' ORDER BY created_at;
