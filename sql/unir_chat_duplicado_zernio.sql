-- (01/12/2026) El mismo cliente en dos chats (uno por el id "DO.…" de WhatsApp y
-- otro por su número; la MISMA conversación de Zernio): se pasa todo al que tiene
-- el número y se borra el vacío. Idempotente.
DO $f$
DECLARE
  v_mala  constant uuid := 'b09966c6-cd63-4724-9cb7-2de5541596b6';
  v_buena constant uuid := '837aa3e3-8c2b-4e1c-845d-df842b6b9e17';
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.sales_conversations a JOIN public.sales_conversations b
        ON b.tenant_id = a.tenant_id AND b.platform = a.platform
       AND b.metadata ->> 'zernio_conversation_id' = a.metadata ->> 'zernio_conversation_id'
     WHERE a.id = v_mala AND b.id = v_buena) THEN RETURN; END IF;
  UPDATE public.sales_messages         SET conversation_id = v_buena WHERE conversation_id = v_mala;
  UPDATE public.crm_agente_acciones    SET conversation_id = v_buena WHERE conversation_id = v_mala;
  UPDATE public.sales_ai_training_logs SET conversation_id = v_buena WHERE conversation_id = v_mala;
  UPDATE public.crm_casos              SET conversation_id = v_buena WHERE conversation_id = v_mala;
  UPDATE public.crm_etapa_historial    SET conversation_id = v_buena WHERE conversation_id = v_mala;
  UPDATE public.sales_leads            SET conversation_id = v_buena WHERE conversation_id = v_mala;
  UPDATE public.notificaciones         SET conversation_id = v_buena WHERE conversation_id = v_mala;
  UPDATE public.sales_notifications    SET conversation_id = v_buena WHERE conversation_id = v_mala;
  UPDATE public.sales_conversations c
     SET created_at = LEAST(c.created_at, (SELECT x.created_at FROM public.sales_conversations x WHERE x.id = v_mala))
   WHERE c.id = v_buena;
  DELETE FROM public.sales_conversations WHERE id = v_mala
     AND NOT EXISTS (SELECT 1 FROM public.sales_messages m WHERE m.conversation_id = v_mala);
END $f$;
SELECT public.registrar_migracion('unir_chat_duplicado_zernio.sql');
SELECT (SELECT count(*) FROM public.sales_messages WHERE conversation_id = '837aa3e3-8c2b-4e1c-845d-df842b6b9e17') AS mensajes,
       (SELECT count(*) FROM public.sales_conversations WHERE id = 'b09966c6-cd63-4724-9cb7-2de5541596b6') AS queda_el_otro,
       (SELECT count(*) FROM (SELECT 1 FROM public.sales_conversations WHERE metadata ->> 'source' = 'zernio' AND platform = 'whatsapp'
          GROUP BY tenant_id, metadata ->> 'zernio_conversation_id' HAVING count(*) > 1) z) AS duplicados;
