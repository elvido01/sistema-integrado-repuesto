-- VILLAPOLONIATRAVEL.SRL (tenant 86a5f7a0): la Configuración DGII tenía el RNC
-- emisor con un dígito de menos (13406335) y la DGII rechazaba la certificación
-- ("RNCEmisor ... Pattern constraint failed"). Se corrige al del registro DGII
-- (dgii_contribuyentes: 131406335, VILLA POLONIA TRAVEL SRL, ACTIVO).
-- Pedido por el dueño el 10/12/2026.
DO $$
DECLARE n int;
BEGIN
  UPDATE integraciones_fiscales
     SET config = config
                  || jsonb_build_object('rnc_emisor', '131406335', 'nombre_emisor', 'VILLA POLONIA TRAVEL SRL'),
         updated_at = now()
   WHERE id = 'ad9c6032-1bb4-40f7-a372-703cd1fcc912'
     AND tenant_id = '86a5f7a0-c35a-4bc9-88ff-4dafe358668d'
     AND proveedor = 'dgii_directo';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Se esperaba 1 fila, fueron %', n; END IF;
END $$;

SELECT registrar_migracion('villapolonia_rnc_emisor_2026_12_10.sql');

SELECT config->>'rnc_emisor' rnc_emisor, config->>'nombre_emisor' nombre_emisor, modo, updated_at
  FROM integraciones_fiscales WHERE id = 'ad9c6032-1bb4-40f7-a372-703cd1fcc912';
