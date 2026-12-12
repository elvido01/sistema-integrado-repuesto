-- =====================================================================
-- ITBIS en facturas de servicios: casilla general o por línea (11/12/2026)
-- ---------------------------------------------------------------------
-- Pedido del dueño: la casilla de arriba («Los montos que escribo incluyen
-- ITBIS») choca con elegir 18 % / Exento en cada línea (VILLAPOLONIA:
-- paneles exentos e instalación con ITBIS en la misma factura).
--   'general'   = como hasta hoy: la casilla de arriba, todas las líneas
--                 con la tasa de su servicio.
--   'por_linea' = sin casilla; el monto se escribe sin ITBIS y cada línea
--                 elige 18 % o Exento.
-- Las empresas de servicios que ya estaban se quedan en 'general';
-- VILLAPOLONIA pasa a 'por_linea'. Se cambia en Configuración del Sistema.
-- =====================================================================

ALTER TABLE public.config_empresa
  ADD COLUMN IF NOT EXISTS itbis_servicios_modo text NOT NULL DEFAULT 'general';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'config_empresa_itbis_servicios_modo_chk') THEN
    ALTER TABLE public.config_empresa
      ADD CONSTRAINT config_empresa_itbis_servicios_modo_chk CHECK (itbis_servicios_modo IN ('general', 'por_linea'));
  END IF;
END $$;

COMMENT ON COLUMN public.config_empresa.itbis_servicios_modo IS
  'Facturas de servicios: general = casilla «incluyen ITBIS» arriba; por_linea = cada línea 18 % o Exento (monto sin ITBIS).';

DO $$
DECLARE v_n int;
BEGIN
  UPDATE public.config_empresa c
     SET itbis_servicios_modo = 'por_linea'
    FROM public.tenants t
   WHERE t.id = c.tenant_id AND t.nombre ILIKE 'VILLAPOLONIA%';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN RAISE EXCEPTION 'Se esperaba 1 empresa VILLAPOLONIA y fueron %', v_n; END IF;
END $$;

SELECT public.registrar_migracion('itbis_servicios_modo.sql');
