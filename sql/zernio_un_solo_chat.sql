-- ============================================================
-- WHATSAPP POR ZERNIO: UN SOLO CHAT POR CLIENTE
-- ============================================================
-- (01/12/2026) WhatsApp a veces da el número y a veces solo un id "DO.…". La
-- conversación de Zernio es la misma: una sola fila por conversación de Zernio, y
-- el número de cada una para reconocer los chats privados. Idempotente.
-- ============================================================
CREATE UNIQUE INDEX IF NOT EXISTS sales_conversations_un_chat_zernio
  ON public.sales_conversations (tenant_id, (metadata ->> 'zernio_conversation_id'))
  WHERE platform = 'whatsapp' AND metadata ->> 'source' = 'zernio' AND metadata ->> 'zernio_conversation_id' IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.zernio_conversacion_tel (
  tenant_id              uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  zernio_conversation_id text NOT NULL,
  telefono               text NOT NULL,
  creado_at              timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, zernio_conversation_id)
);
ALTER TABLE public.zernio_conversacion_tel ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.zernio_conversacion_tel FROM anon, authenticated;

INSERT INTO public.zernio_conversacion_tel (tenant_id, zernio_conversation_id, telefono)
SELECT DISTINCT ON (c.tenant_id, c.metadata ->> 'zernio_conversation_id') c.tenant_id, c.metadata ->> 'zernio_conversation_id',
       COALESCE(NULLIF(c.customer_phone, ''), c.customer_external_id)
  FROM public.sales_conversations c
 WHERE c.platform = 'whatsapp' AND c.metadata ->> 'zernio_conversation_id' IS NOT NULL
   AND COALESCE(NULLIF(c.customer_phone, ''), c.customer_external_id) ~ '^[+]?[0-9]{8,15}$'
ON CONFLICT DO NOTHING;

-- Lo que quedó apuntando al chat unido (sin llave foránea): nada se pierde.
UPDATE public.solicitudes_clientes SET source_conversation_id = '837aa3e3-8c2b-4e1c-845d-df842b6b9e17'
 WHERE source_conversation_id = 'b09966c6-cd63-4724-9cb7-2de5541596b6';
UPDATE public.crm_seguimiento SET conversation_id = '837aa3e3-8c2b-4e1c-845d-df842b6b9e17'
 WHERE conversation_id::text = 'b09966c6-cd63-4724-9cb7-2de5541596b6';

SELECT public.registrar_migracion('zernio_un_solo_chat.sql');
SELECT (SELECT count(*) FROM public.zernio_conversacion_tel) AS telefonos,
       (SELECT last_message_at FROM public.sales_conversations WHERE id = '837aa3e3-8c2b-4e1c-845d-df842b6b9e17') AS ultimo,
       (SELECT max(created_at) FROM public.sales_messages WHERE conversation_id = '837aa3e3-8c2b-4e1c-845d-df842b6b9e17') AS ultimo_msg;
