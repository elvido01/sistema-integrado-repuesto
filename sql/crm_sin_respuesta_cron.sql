-- (01/12/2026) Aviso "⏳ Sin contestar" cada 15 min (solo avisa con la tienda abierta).
SELECT cron.schedule('crm-sin-respuesta', '*/15 * * * *', 'SELECT public.crm_sin_respuesta_avisar()');
SELECT public.registrar_migracion('crm_sin_respuesta_cron.sql');
