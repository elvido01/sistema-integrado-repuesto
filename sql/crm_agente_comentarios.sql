-- 16/12/2026 — El agente del CRM atiende comentarios de Facebook/Instagram.
-- Al comentar, la respuesta automática de Business Suite manda por privado
-- «¡Hola! 👋 Gracias por tu interés. Escríbenos directamente por WhatsApp…».
-- Entra por Zernio como mensaje de la tienda y crm_agente_puede lo tomaba por
-- «una persona está atendiendo» (2 h sin agente). Es automático: no frena.
CREATE OR REPLACE FUNCTION public._crm_msg_automatico(p_texto text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
AS $function$
  SELECT COALESCE(p_texto, '') ~* '^\s*(gracias por comunicarte con|gracias por tu mensaje\. en este momento|se aceptó la solicitud de envío de mensajes|gracias por escribirnos\. ahora estamos cerrados|¡hola! 👋\s+gracias por tu interés\.\s+escríbenos directamente por whatsapp)'
$function$;

DO $$
BEGIN
  IF NOT public._crm_msg_automatico(E'¡Hola! 👋\n\nGracias por tu interés.\n\nEscríbenos directamente por WhatsApp para ayudarte con el precio') THEN
    RAISE EXCEPTION 'la respuesta automática de Business Suite no se reconoce';
  END IF;
  IF public._crm_msg_automatico('Sí, tengo la banda delantera para la Platina 125') THEN
    RAISE EXCEPTION 'una respuesta normal se tomó por automática';
  END IF;
END $$;

SELECT public.registrar_migracion('crm_agente_comentarios.sql');
