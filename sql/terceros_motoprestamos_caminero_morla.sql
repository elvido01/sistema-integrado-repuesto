-- =====================================================================
-- PAGO A TERCEROS EN MOTOPRÉSTAMOS CAMINERO MORLA (02/12/2026)
-- =====================================================================
-- El modo «Pago a terceros» del modal de Gastos Diarios aparece solo si la
-- empresa tiene catálogo en conceptos_terceros. Solo Caminero Motors lo
-- tenía; MotoPréstamos Caminero Morla registraba el GPS/seguro/casco como
-- gasto. Montos = los de su config_empresa (precio_gps/seguro/casco); placa
-- en 0: el monto se guarda la primera vez que se paga (igual que en Caminero).
-- Caja y cierre lo siguen restando; solo los reportes de gasto lo excluyen.
-- Ver sql/pagos_a_terceros.sql.
-- =====================================================================

INSERT INTO public.conceptos_terceros (tenant_id, nombre, monto, orden, activo)
SELECT '64b0663a-349f-4c57-a906-0bb66c056e80'::uuid, v.nombre, v.monto, v.orden, true
  FROM (VALUES ('GPS', 3500::numeric, 1), ('SEGURO', 1000::numeric, 2),
               ('CASCO', 500::numeric, 3), ('PLACA Y MATRICULA', 0::numeric, 4)) AS v(nombre, monto, orden)
 WHERE NOT EXISTS (SELECT 1 FROM public.conceptos_terceros c
                    WHERE c.tenant_id = '64b0663a-349f-4c57-a906-0bb66c056e80' AND c.nombre = v.nombre);

SELECT nombre, monto, orden FROM public.conceptos_terceros
 WHERE tenant_id = '64b0663a-349f-4c57-a906-0bb66c056e80' ORDER BY orden;

SELECT public.registrar_migracion('terceros_motoprestamos_caminero_morla.sql');
