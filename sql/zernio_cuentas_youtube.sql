-- ============================================================
-- zernio_cuentas acepta YouTube (16/12/2026)
-- ------------------------------------------------------------
-- Pedido del dueño: TikTok y YouTube se publican por Zernio (TikTok directo
-- y público, YouTube público, sin la auditoría de cada red). TikTok ya está
-- ligada; para YouTube se conecta el canal en Zernio y se liga aquí.
-- YouTube no tiene mensajes: el webhook de Zernio no lo escucha.
-- ============================================================

ALTER TABLE public.zernio_cuentas DROP CONSTRAINT IF EXISTS zernio_cuentas_platform_check;
ALTER TABLE public.zernio_cuentas ADD CONSTRAINT zernio_cuentas_platform_check
  CHECK (platform = ANY (ARRAY['instagram'::text, 'facebook'::text, 'whatsapp'::text, 'tiktok'::text, 'youtube'::text]));

SELECT public.registrar_migracion('zernio_cuentas_youtube.sql');
