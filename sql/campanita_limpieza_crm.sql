-- =====================================================================
-- CAMPANITA: LOS AVISOS DEL CRM SE LIMPIAN SOLOS (03/12/2026)
-- =====================================================================
-- Revisión del 03/12 (decisión del dueño): el dueño tenía 52 avisos del CRM
-- sin leer, TODOS ya inútiles (ventana de 24 h cerrada, repetidos ×3 en el
-- mismo minuto, fallas ya arregladas). Los demás usuarios de Morla, ~2,400
-- "crédito vencido" / "resumen diario" desde mayo que nadie lee. Lo urgente
-- quedaba enterrado.
--   1. crm_avisos_autolimpiar(): un aviso del CRM (Contesta tú / Sin contestar /
--      Cliente esperando / Dale seguimiento) se marca VISTO cuando ese chat ya se
--      contestó después del aviso o cuando pasaron las 24 h para escribirle.
--      Los "🛒 Encargo" no: esos son de la orden de compra, no de contestar.
--      Cron cada 15 min.
--   2. crm_agente_avisar: un solo aviso sin leer por chat y título cada 2 h
--      (antes solo si el texto era idéntico: 3 avisos del mismo chat en 1 min).
--   3. Una vez: "crédito vencido" y "resumen diario" de más de 7 días en Morla.
--   4. Un chat personal de WhatsApp (por su id) pasa a privado SIN borrar su
--      historial (el botón de Chats privados lo borra): el agente no lo contesta
--      ni avisa.
-- Marcar visto no borra nada. Tomado de prod (crm_agente_avisar).
-- =====================================================================

-- 1) Limpieza automática ------------------------------------------------
CREATE OR REPLACE FUNCTION public.crm_avisos_autolimpiar()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE n int;
BEGIN
  UPDATE public.notificaciones x
     SET visto_at = now()
   WHERE x.visto_at IS NULL
     AND x.tipo IN ('crm_agente', 'crm_caliente', 'crm_seguimiento')
     AND x.conversation_id IS NOT NULL
     AND COALESCE(x.titulo, '') !~ '^🛒'
     AND (
       -- Ya no se le puede escribir: pasaron 24 h desde su último mensaje.
       EXISTS (SELECT 1 FROM public.sales_conversations c
                WHERE c.id = x.conversation_id
                  AND COALESCE(c.last_user_message_at, c.created_at) < now() - interval '24 hours')
       -- O ya se le contestó (persona o agente) después del aviso.
       OR EXISTS (SELECT 1 FROM public.sales_messages m
                   WHERE m.conversation_id = x.conversation_id
                     AND m.sender_type IN ('agent', 'assistant')
                     AND COALESCE(m.status, '') <> 'failed'
                     AND NOT public._crm_msg_automatico(m.message_text)
                     AND COALESCE(m.enviado_en, m.created_at) > x.created_at)
       -- O el chat ya no existe / es privado.
       OR NOT EXISTS (SELECT 1 FROM public.sales_conversations c WHERE c.id = x.conversation_id)
       OR public._ia_conversacion_excluida(x.conversation_id)
     );
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $function$;

REVOKE ALL ON FUNCTION public.crm_avisos_autolimpiar() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  PERFORM cron.unschedule('crm-avisos-autolimpiar')
    WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'crm-avisos-autolimpiar');
  PERFORM cron.schedule('crm-avisos-autolimpiar', '*/15 * * * *', 'SELECT public.crm_avisos_autolimpiar()');
END $$;

-- 2) Un aviso por chat ---------------------------------------------------
CREATE OR REPLACE FUNCTION public.crm_agente_avisar(p_conversation_id uuid, p_titulo text, p_mensaje text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid;
BEGIN
  SELECT tenant_id INTO v_tenant FROM public.sales_conversations WHERE id = p_conversation_id;
  IF v_tenant IS NULL THEN RETURN; END IF;
  INSERT INTO public.notificaciones (tenant_id, user_id, tipo, titulo, mensaje, conversation_id)
  SELECT v_tenant, u.user_id, 'crm_agente', left(p_titulo, 120), left(p_mensaje, 500), p_conversation_id
    FROM (SELECT p.id AS user_id FROM public.profiles p WHERE p.tenant_id = v_tenant AND p.role IN ('owner', 'admin')
          UNION
          SELECT ue.user_id FROM public.usuarios_empresas ue WHERE ue.tenant_id = v_tenant AND ue.rol IN ('owner', 'admin')) u
   WHERE NOT EXISTS (SELECT 1 FROM public.notificaciones n
                      WHERE n.user_id = u.user_id AND n.tenant_id = v_tenant AND n.tipo = 'crm_agente'
                        AND n.titulo = left(p_titulo, 120)
                        -- (03/12/2026) Mismo texto, o mismo chat con un aviso aún sin leer.
                        AND (n.mensaje = left(p_mensaje, 500)
                             OR (n.conversation_id = p_conversation_id AND n.visto_at IS NULL))
                        AND n.created_at > now() - interval '2 hours');
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING '[crm_agente_avisar] %', SQLERRM;
END $function$;

-- 4) Chat personal → privado, sin borrar ----------------------------------
INSERT INTO public.omni_chats_excluidos (tenant_id, clave, nombre)
SELECT c.tenant_id,
       'whatsapp:' || CASE WHEN length(d.tel) = 10 THEN '1' || d.tel ELSE d.tel END,
       c.customer_name
  FROM public.sales_conversations c
 CROSS JOIN LATERAL (SELECT regexp_replace(COALESCE(NULLIF(c.customer_phone, ''), c.customer_external_id, ''), '\D', '', 'g') AS tel) d
 WHERE c.id = '4c722cc9-30a8-4bc6-a4ab-7cea8b7164c8'
   AND length(d.tel) BETWEEN 10 AND 15
   AND NOT EXISTS (SELECT 1 FROM public.omni_chats_excluidos x
                    WHERE x.tenant_id = c.tenant_id
                      AND x.clave = 'whatsapp:' || CASE WHEN length(d.tel) = 10 THEN '1' || d.tel ELSE d.tel END);

-- 3) Una vez: lo viejo informativo de Morla ---------------------------------
UPDATE public.notificaciones
   SET visto_at = now()
 WHERE tenant_id = '00000000-0000-0000-0000-000000000001'
   AND visto_at IS NULL
   AND tipo IN ('credito_vencido', 'resumen_diario')
   AND created_at < now() - interval '7 days';

-- 1) Primera pasada de la limpieza (incluye los 52 del dueño).
SELECT public.crm_avisos_autolimpiar() AS crm_limpiados,
       (SELECT public._ia_conversacion_excluida('4c722cc9-30a8-4bc6-a4ab-7cea8b7164c8')) AS chat_privado;

SELECT public.registrar_migracion('campanita_limpieza_crm.sql');
