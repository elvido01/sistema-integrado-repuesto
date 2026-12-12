-- =====================================================================
-- Vencimiento de secuencias: APONTE y JOPAR al 31-12-2027 (11/12/2026)
-- ---------------------------------------------------------------------
-- Decisión del dueño. Al pasar la fecha a cada rango salieron:
--   • REPUESTOS APONTE E31 y E33 con 31-12-2028 (año de más, como BRIMAR);
--   • MULTISERVICIOS JOPAR E31 con 31-12-2026 (año de menos).
-- Se ponen al 31-12-2027, en los rangos y en la fecha general de la empresa
-- (la de respaldo). Ninguno de esos rangos ha emitido todavía.
-- =====================================================================
DO $$
DECLARE v_n int;
BEGIN
  UPDATE public.ecf_secuencias s
     SET fecha_vencimiento = DATE '2027-12-31', updated_at = now()
    FROM public.tenants t
   WHERE t.id = s.tenant_id
     AND s.ambiente = 'Produccion'
     AND ((t.nombre = 'REPUESTOS APONTE' AND s.tipo_ecf IN ('31','33') AND s.fecha_vencimiento = DATE '2028-12-31')
       OR (t.nombre = 'MULTISERVICIOS JOPAR SRL' AND s.tipo_ecf = '31' AND s.fecha_vencimiento = DATE '2026-12-31'));
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 3 THEN RAISE EXCEPTION 'Se esperaban 3 rangos y fueron %', v_n; END IF;

  UPDATE public.integraciones_fiscales i
     SET config = jsonb_set(i.config, '{fecha_vencimiento_secuencia}', '"31-12-2027"'), updated_at = now()
    FROM public.tenants t
   WHERE t.id = i.tenant_id AND i.proveedor = 'dgii_directo'
     AND t.nombre IN ('REPUESTOS APONTE', 'MULTISERVICIOS JOPAR SRL');
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 2 THEN RAISE EXCEPTION 'Se esperaban 2 empresas y fueron %', v_n; END IF;
END $$;

SELECT public.registrar_migracion('ecf_vencimiento_aponte_jopar_2027_2026_12_11.sql');
