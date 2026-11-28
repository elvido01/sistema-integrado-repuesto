-- 28/11/2026: el número de WhatsApp de la tienda se conecta por Zernio
-- (coexistencia con la app WhatsApp Business). zernio_cuentas acepta whatsapp.
DO $$
DECLARE v_con text;
BEGIN
  SELECT conname INTO v_con FROM pg_constraint
   WHERE conrelid = 'public.zernio_cuentas'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) ILIKE '%platform%';
  IF v_con IS NOT NULL THEN EXECUTE format('ALTER TABLE public.zernio_cuentas DROP CONSTRAINT %I', v_con); END IF;
  ALTER TABLE public.zernio_cuentas ADD CONSTRAINT zernio_cuentas_platform_check
    CHECK (platform IN ('instagram', 'facebook', 'whatsapp'));
END $$;
SELECT public.registrar_migracion('zernio_cuentas_whatsapp.sql');
