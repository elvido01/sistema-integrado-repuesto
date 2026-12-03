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

-- Montos leídos de config_empresa (única fuente). ON CONFLICT: el índice único es
-- (tenant_id, upper(btrim(nombre))); volver a correrlo no duplica ni revienta.
-- Revisión (code-review high 03/12): las solicitudes aprobadas ya pagadas como gasto
-- se revisaron a mano: solo la #1 (GPS+seguro del 30/11) → terceros_mpcm_reclasificar_3011.sql.
INSERT INTO public.conceptos_terceros (tenant_id, nombre, monto, orden, activo)
SELECT ce.tenant_id, v.nombre, COALESCE(v.monto, 0), v.orden, true
  FROM public.config_empresa ce
 CROSS JOIN LATERAL (VALUES ('GPS', ce.precio_gps, 1), ('SEGURO', ce.precio_seguro, 2),
                            ('CASCO', ce.precio_casco, 3), ('PLACA Y MATRICULA', ce.precio_placa, 4)) AS v(nombre, monto, orden)
 WHERE ce.tenant_id = '64b0663a-349f-4c57-a906-0bb66c056e80'
ON CONFLICT DO NOTHING;

SELECT nombre, monto, orden FROM public.conceptos_terceros
 WHERE tenant_id = '64b0663a-349f-4c57-a906-0bb66c056e80' ORDER BY orden;

SELECT public.registrar_migracion('terceros_motoprestamos_caminero_morla.sql');
