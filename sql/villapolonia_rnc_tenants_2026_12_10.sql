-- VILLAPOLONIATRAVEL.SRL: tenants.rnc seguía con 13406335 (8 dígitos); el
-- Perfil (config_empresa) y la Configuración DGII ya tienen 131406335.
-- Mismo RNC del registro DGII (indicado por el dueño el 10/12/2026).
DO $$
DECLARE n int;
BEGIN
  UPDATE tenants SET rnc = '131406335'
   WHERE id = '86a5f7a0-c35a-4bc9-88ff-4dafe358668d' AND rnc = '13406335';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Se esperaba 1 fila, fueron %', n; END IF;
END $$;

SELECT registrar_migracion('villapolonia_rnc_tenants_2026_12_10.sql');

SELECT (SELECT count(*) FROM tenants WHERE public.rnc_problema(rnc) IS NOT NULL) AS tenants_con_problema,
       (SELECT rnc FROM tenants WHERE id = '86a5f7a0-c35a-4bc9-88ff-4dafe358668d') AS rnc_villapolonia;
