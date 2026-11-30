-- (30/11/2026) MOTOPRÉSTAMOS CAMINERO MORLA ya era tipo financiera, pero sin el
-- módulo 'vehiculos': la ficha de mercancía salía de repuestos (Código/Referencia/
-- Medida) en vez de Chasis/Motor/Color/Año/Condición/Kilometraje.
UPDATE public.config_empresa
   SET modulos = modulos || ARRAY['vehiculos']
 WHERE tenant_id = '64b0663a-349f-4c57-a906-0bb66c056e80' AND NOT ('vehiculos' = ANY (modulos));

-- Las motos que ya estaban: color y año salen de su propia descripción. Solo lo vacío.
-- El código y la referencia (ahora "Chasis" y "Motor") no se tocan.
UPDATE public.productos
   SET color = COALESCE(color, CASE
         WHEN descripcion ~* '\mNEGR[OA]\M' THEN 'NEGRO' WHEN descripcion ~* '\mBLANC[OA]\M' THEN 'BLANCO'
         WHEN descripcion ~* '\mAZUL\M' THEN 'AZUL' WHEN descripcion ~* '\mROJ[OA]\M' THEN 'ROJO'
         WHEN descripcion ~* '\mGRIS\M' THEN 'GRIS' END),
       anio = COALESCE(anio, substring(descripcion FROM '\m(20[2-3][0-9])\M')::int)
 WHERE tenant_id = '64b0663a-349f-4c57-a906-0bb66c056e80' AND length(codigo) >= 15
   AND (color IS NULL OR anio IS NULL);

SELECT public.registrar_migracion('vehiculos_caminero_morla.sql');

SELECT c.modulos, p.codigo, length(p.codigo) AS largo, p.referencia, p.descripcion, p.color, p.anio, p.condicion
  FROM public.config_empresa c JOIN public.productos p ON p.tenant_id = c.tenant_id
 WHERE c.tenant_id = '64b0663a-349f-4c57-a906-0bb66c056e80' ORDER BY p.created_at;
