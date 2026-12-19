-- (19/12/2026) Sales Hub: cotizar desde los chats del WhatsApp nuevo (Zernio / oficial).
-- El borrador (crm_whatsapp_quote_items) solo aceptaba chats de crm_whatsapp_conversations;
-- los de hoy viven en sales_conversations y daban
-- «violates foreign key constraint crm_whatsapp_quote_items_conversation_id_fkey».
-- Ahora vale un chat de cualquiera de las dos tablas, siempre de la MISMA empresa.
ALTER TABLE public.crm_whatsapp_quote_items
  DROP CONSTRAINT IF EXISTS crm_whatsapp_quote_items_conversation_id_fkey;

CREATE OR REPLACE FUNCTION public.trg_quote_item_chat_valido()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM sales_conversations s WHERE s.id = NEW.conversation_id AND s.tenant_id = NEW.tenant_id)
     AND NOT EXISTS (SELECT 1 FROM crm_whatsapp_conversations c WHERE c.id = NEW.conversation_id AND c.tenant_id = NEW.tenant_id) THEN
    RAISE EXCEPTION 'Ese chat no existe en esta empresa.' USING ERRCODE = 'foreign_key_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.trg_quote_item_chat_valido() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS quote_item_chat_valido ON public.crm_whatsapp_quote_items;
CREATE TRIGGER quote_item_chat_valido
  BEFORE INSERT OR UPDATE OF conversation_id, tenant_id ON public.crm_whatsapp_quote_items
  FOR EACH ROW EXECUTE FUNCTION public.trg_quote_item_chat_valido();

-- Al borrar un chat se borra su borrador (antes lo hacía el ON DELETE CASCADE).
CREATE OR REPLACE FUNCTION public.trg_borrar_borrador_del_chat()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  DELETE FROM crm_whatsapp_quote_items WHERE conversation_id = OLD.id;
  RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION public.trg_borrar_borrador_del_chat() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS borrar_borrador_cotizacion ON public.sales_conversations;
CREATE TRIGGER borrar_borrador_cotizacion AFTER DELETE ON public.sales_conversations
  FOR EACH ROW EXECUTE FUNCTION public.trg_borrar_borrador_del_chat();
DROP TRIGGER IF EXISTS borrar_borrador_cotizacion ON public.crm_whatsapp_conversations;
CREATE TRIGGER borrar_borrador_cotizacion AFTER DELETE ON public.crm_whatsapp_conversations
  FOR EACH ROW EXECUTE FUNCTION public.trg_borrar_borrador_del_chat();

CREATE INDEX IF NOT EXISTS crm_whatsapp_quote_items_conv_idx ON public.crm_whatsapp_quote_items (conversation_id);

SELECT public.registrar_migracion('sales_hub_cotizacion_items.sql');
