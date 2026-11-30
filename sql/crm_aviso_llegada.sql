-- ============================================================
-- LLEGÓ LA PIEZA → SE LE AVISA AL CLIENTE SOLO
-- ============================================================
-- (30/11/2026) El detector de llegada (trg_detectar_llegada_stock) ya avisaba
-- a la EMPRESA (campanita, Hermes, pestaña "Llegaron"); al cliente había que
-- escribirle a mano. El dueño: "que le avise automáticamente al cliente".
--
-- La función crm-aviso-llegada (cada 10 min) toma de aquí los pendientes:
--   * encargos con conversación del CRM, en un canal con el agente encendido;
--   * la pieza llegó hace 10 min o más (la compra puede estar corrigiéndose)
--     y SIGUE habiendo; si llegó 1 y la esperan 3, se avisa al primero;
--   * de 8 am a 7 pm (domingo hasta la 1 pm); chats privados nunca.
-- Dentro de las 24 h se escribe normal; después, WhatsApp exige una plantilla
-- aprobada. Si no se puede, se avisa al dueño para que le escriba.
-- Idempotente. El cron está en crm_aviso_llegada_cron.sql (va al publicar).
-- ============================================================

ALTER TABLE public.solicitudes_clientes
  ADD COLUMN IF NOT EXISTS aviso_cliente_estado text,          -- enviando | enviado | manual
  ADD COLUMN IF NOT EXISTS aviso_cliente_at timestamptz,
  ADD COLUMN IF NOT EXISTS aviso_cliente_detalle text;

CREATE INDEX IF NOT EXISTS idx_solicitudes_por_avisar
  ON public.solicitudes_clientes (available_at)
  WHERE estado = 'notificada' AND customer_notified_at IS NULL AND aviso_cliente_estado IS NULL;

CREATE OR REPLACE FUNCTION public.crm_llegadas_tomar(p_limite integer DEFAULT 10)
RETURNS json
LANGUAGE plpgsql
VOLATILE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_loc  timestamp := now() AT TIME ZONE 'America/Santo_Domingo';
  v_hora int := extract(hour FROM v_loc);
  v_ids  uuid[];
  v_out  json;
  r      record;
BEGIN
  -- Se cayó a medio enviar: no se reintenta (podría salir dos veces); lo ve una persona.
  FOR r IN
    UPDATE public.solicitudes_clientes s
       SET aviso_cliente_estado = 'manual', aviso_cliente_detalle = 'Se cortó al enviar: revisa si le llegó'
     WHERE s.aviso_cliente_estado = 'enviando' AND s.aviso_cliente_at < now() - interval '1 hour'
    RETURNING s.source_conversation_id, s.producto_texto
  LOOP
    PERFORM public.crm_agente_avisar(r.source_conversation_id::uuid, '📦 Revisa el aviso: ' || COALESCE(r.producto_texto, 'pieza'),
      'El aviso de llegada se cortó al enviarse. Mira el chat: si no le llegó, escríbele tú.');
  END LOOP;

  IF v_hora < 8 OR v_hora >= 19 OR (extract(dow FROM v_loc) = 0 AND v_hora >= 13) THEN RETURN '[]'::json; END IF;

  WITH esperan AS (
    SELECT s.id, s.available_at, s.created_at,
           COALESCE(public.get_stock_actual(p.id), 0) AS hay,
           -- Los de la misma pieza ya avisados (o avisándose) y aún sin cerrar cuentan contra lo que hay.
           (SELECT COALESCE(sum(COALESCE(a.cantidad_solicitada, 1)), 0) FROM public.solicitudes_clientes a
             WHERE a.tenant_id = s.tenant_id AND a.producto_id = s.producto_id AND a.estado = 'notificada'
               AND (a.customer_notified_at > now() - interval '3 days'
                    OR (a.aviso_cliente_estado IS NOT NULL AND a.aviso_cliente_at > now() - interval '3 days'))) AS apartado,
           sum(COALESCE(s.cantidad_solicitada, 1)) OVER (PARTITION BY s.tenant_id, s.producto_id ORDER BY s.created_at, s.id) AS turno
      FROM public.solicitudes_clientes s
      JOIN public.productos p ON p.id = s.producto_id AND p.tenant_id = s.tenant_id AND COALESCE(p.activo, true)
      JOIN public.sales_conversations c ON c.id::text = s.source_conversation_id AND c.tenant_id = s.tenant_id
      JOIN public.config_empresa e ON e.tenant_id = s.tenant_id
     WHERE s.estado = 'notificada' AND s.customer_notified_at IS NULL AND s.aviso_cliente_estado IS NULL
       AND s.available_at BETWEEN now() - interval '7 days' AND now() - interval '10 minutes'
       AND e.crm_agente_modo IN ('auto_limitado', 'auto')
       AND c.platform = ANY (e.crm_agente_canales)
       AND public._crm_agente_plan_ok(s.tenant_id)
       AND NOT public._ia_conversacion_excluida(c.id)
  ), tomadas AS (
    UPDATE public.solicitudes_clientes s
       SET aviso_cliente_estado = 'enviando', aviso_cliente_at = now()
      FROM (SELECT id FROM esperan WHERE turno + apartado <= hay ORDER BY created_at LIMIT GREATEST(1, LEAST(p_limite, 20))) t
     WHERE s.id = t.id AND s.aviso_cliente_estado IS NULL
    RETURNING s.id)
  SELECT array_agg(id) INTO v_ids FROM tomadas;

  SELECT COALESCE(json_agg(json_build_object(
           'solicitud_id', s.id, 'tenant_id', s.tenant_id, 'conversation_id', c.id, 'platform', c.platform,
           'metadata', json_build_object('zernio_conversation_id', c.metadata->>'zernio_conversation_id',
                                         'zernio_account_id', c.metadata->>'zernio_account_id'),
           'cliente', COALESCE(NULLIF(btrim(c.customer_name), ''), 'el cliente'),
           'empresa', e.nombre, 'pieza', p.descripcion, 'precio', round(COALESCE(p.precio, 0)),
           'ventana', EXISTS (SELECT 1 FROM public.sales_messages m
                               WHERE m.conversation_id = c.id AND m.sender_type = 'user'
                                 AND COALESCE(m.message_type, 'text') <> 'comment'
                                 AND COALESCE(m.enviado_en, m.created_at) > now() - interval '23 hours 30 minutes'))), '[]'::json)
    INTO v_out
    FROM public.solicitudes_clientes s
    JOIN public.productos p ON p.id = s.producto_id
    JOIN public.sales_conversations c ON c.id::text = s.source_conversation_id AND c.tenant_id = s.tenant_id
    JOIN public.config_empresa e ON e.tenant_id = s.tenant_id
   WHERE s.id = ANY (COALESCE(v_ids, '{}'::uuid[]));
  RETURN v_out;
END $function$;

REVOKE ALL ON FUNCTION public.crm_llegadas_tomar(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crm_llegadas_tomar(integer) TO service_role;

-- Cómo quedó: enviado (queda "avisado" en la pestaña Llegaron) o manual.
CREATE OR REPLACE FUNCTION public.crm_llegada_cerrar(p_solicitud_id uuid, p_enviado boolean, p_detalle text)
RETURNS void
LANGUAGE plpgsql
VOLATILE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v record;
BEGIN
  UPDATE public.solicitudes_clientes s
     SET aviso_cliente_estado = CASE WHEN p_enviado THEN 'enviado' ELSE 'manual' END,
         aviso_cliente_at = now(), aviso_cliente_detalle = left(p_detalle, 300),
         customer_notified_at = CASE WHEN p_enviado THEN now() ELSE s.customer_notified_at END
   WHERE s.id = p_solicitud_id AND s.aviso_cliente_estado = 'enviando'
  RETURNING s.source_conversation_id, s.producto_texto, s.customer_name_snapshot INTO v;
  IF NOT FOUND THEN RETURN; END IF;
  PERFORM public.crm_agente_avisar(v.source_conversation_id::uuid,
    CASE WHEN p_enviado THEN '📦 Cliente avisado: ' ELSE '📦 Avísale tú: ' END || COALESCE(v.producto_texto, 'llegó la pieza'),
    CASE WHEN p_enviado
      THEN 'Le escribimos a ' || COALESCE(v.customer_name_snapshot, 'el cliente') || ' que ya llegó. Guárdasela si contesta que sí.'
      ELSE 'Llegó la pieza de ' || COALESCE(v.customer_name_snapshot, 'el cliente') || ' y no se le pudo escribir solo: ' || COALESCE(p_detalle, 'no se pudo') || '.' END);
END $function$;

REVOKE ALL ON FUNCTION public.crm_llegada_cerrar(uuid, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crm_llegada_cerrar(uuid, boolean, text) TO service_role;

SELECT public.registrar_migracion('crm_aviso_llegada.sql');
