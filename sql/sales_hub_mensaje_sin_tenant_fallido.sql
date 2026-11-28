-- 28/11/2026: el primer intento de respuesta por WhatsApp/Zernio desde el
-- Sales Hub quedó 'queued' para siempre (meta-send-queued daba sin_tenant al
-- superadmin; arreglado). El dueño lo reenvió y salió. Se marca fallido para
-- que no quede como "en cola" en la pantalla.
DO $$
DECLARE v_n int;
BEGIN
  UPDATE public.sales_messages
     SET status = 'failed', raw_data = COALESCE(raw_data, '{}'::jsonb) || '{"dispatch_error":"sin_tenant","nota":"reenviado 28/11 20:24"}'::jsonb
   WHERE conversation_id = 'a1a704ac-86cd-420b-9881-e1c863a7bc0a' AND status = 'queued'
     AND message_text = 'prueba de repuestos desde sale hub de motoflow';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN RAISE EXCEPTION 'se esperaba 1 fila, hubo %', v_n; END IF;
END $$;
SELECT public.registrar_migracion('sales_hub_mensaje_sin_tenant_fallido.sql');
