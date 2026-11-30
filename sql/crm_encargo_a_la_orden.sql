-- ============================================================
-- EL CLIENTE ACEPTA ESPERAR → LA PIEZA VA A LA ORDEN DE COMPRA
-- ============================================================
-- (30/11/2026) El dueño: "si el cliente decide que lo quiere esperar, el
-- agente debería mandar el producto para orden de compra automáticamente".
-- Caso: filtro de aceite Address (002930). Se le ofreció conseguirlo, dijo
-- "Sí, hágame ese favor" y nadie lo anotó.
--
-- Usa lo que ya existía: solicitudes_clientes (el detector de llegada avisa
-- cuando entra) y el BORRADOR del suplidor. Nada se envía al suplidor solo.
--   * crm_encargo_contexto: ¿vale la pena mirar este mensaje? (sin IA)
--   * crm_encargo_registrar: lo corre el usuario Hermes de la empresa.
-- Reglas: no se pide lo que hay; no se pide dos veces lo que ya viene en una
-- orden abierta; un encargo por pieza y conversación; chats privados no.
-- Idempotente.
-- ============================================================

-- 1. Address se escribe de cuatro formas en el catálogo (ADDRESS, ADRESS,
--    ANDRESS, ADRRESS) y los clientes escriben las cuatro.
INSERT INTO public.busqueda_sinonimos (palabra, equivale_a)
SELECT a.w, b.w
  FROM (VALUES ('addres'), ('adres'), ('andres'), ('adrres')) a(w)
  JOIN (VALUES ('addres'), ('adres'), ('andres'), ('adrres')) b(w) ON a.w < b.w
 WHERE NOT EXISTS (SELECT 1 FROM public.busqueda_sinonimos s
                    WHERE s.tenant_id IS NULL AND s.palabra = a.w AND s.equivale_a = b.w);

-- 2. ¿Hay que mirar este mensaje?
CREATE OR REPLACE FUNCTION public.crm_encargo_contexto(p_conversation_id uuid, p_message_id uuid)
RETURNS json
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_conv   public.sales_conversations%ROWTYPE;
  v_cfg    public.config_empresa%ROWTYPE;
  v_msg    public.sales_messages%ROWTYPE;
  v_ult    uuid;
  v_hermes uuid;
  v_cuando timestamptz;
BEGIN
  SELECT * INTO v_conv FROM public.sales_conversations WHERE id = p_conversation_id;
  IF NOT FOUND THEN RETURN json_build_object('ok', false, 'motivo', 'sin conversación'); END IF;
  SELECT * INTO v_cfg FROM public.config_empresa WHERE tenant_id = v_conv.tenant_id;
  IF NOT FOUND OR v_cfg.crm_agente_modo NOT IN ('auto_limitado', 'auto')
     OR NOT public._crm_agente_plan_ok(v_conv.tenant_id)
     OR NOT (v_conv.platform = ANY (v_cfg.crm_agente_canales)) THEN
    RETURN json_build_object('ok', false, 'motivo', 'agente apagado');
  END IF;
  IF public._ia_conversacion_excluida(p_conversation_id) THEN
    RETURN json_build_object('ok', false, 'motivo', 'conversación privada');
  END IF;

  SELECT * INTO v_msg FROM public.sales_messages WHERE id = p_message_id AND conversation_id = p_conversation_id;
  IF NOT FOUND OR v_msg.sender_type <> 'user' OR COALESCE(btrim(v_msg.message_text), '') = '' THEN
    RETURN json_build_object('ok', false, 'motivo', 'no es un texto del cliente');
  END IF;
  v_cuando := COALESCE(v_msg.enviado_en, v_msg.created_at);
  IF v_cuando < now() - interval '15 minutes' THEN
    RETURN json_build_object('ok', false, 'motivo', 'mensaje viejo');
  END IF;
  SELECT m.id INTO v_ult FROM public.sales_messages m
   WHERE m.conversation_id = p_conversation_id AND m.sender_type = 'user'
   ORDER BY COALESCE(m.enviado_en, m.created_at) DESC, m.created_at DESC LIMIT 1;
  IF v_ult IS DISTINCT FROM p_message_id THEN
    RETURN json_build_object('ok', false, 'motivo', 'el cliente escribió después');
  END IF;

  -- Solo si ANTES le ofrecimos conseguirla, pedirla o avisarle (persona o agente).
  IF NOT EXISTS (
    SELECT 1 FROM public.sales_messages m
     WHERE m.conversation_id = p_conversation_id AND m.sender_type IN ('agent', 'assistant')
       AND NOT public._crm_msg_automatico(m.message_text)
       AND COALESCE(m.enviado_en, m.created_at) BETWEEN v_cuando - interval '5 days' AND v_cuando
       AND m.message_text ~* '(consig|consegu|suplidor|encarg|avis[eoa]|cuando llegue|desde que llegue|(te|se|le) l[oa]s? (pid|ped)|pedirl|mand(o|ar) a (buscar|pedir))') THEN
    RETURN json_build_object('ok', false, 'motivo', 'no se le ha ofrecido conseguir nada');
  END IF;

  SELECT h.user_id INTO v_hermes FROM public.hermes_sombra_config h
   WHERE h.tenant_id = v_conv.tenant_id AND h.activo LIMIT 1;
  IF v_hermes IS NULL THEN RETURN json_build_object('ok', false, 'motivo', 'sin usuario Hermes'); END IF;

  RETURN json_build_object(
    'ok', true, 'tenant_id', v_conv.tenant_id, 'hermes_user_id', v_hermes,
    'cliente', v_conv.customer_name, 'pregunta', v_msg.message_text,
    'historial', (
      SELECT COALESCE(json_agg(json_build_object('quien', x.quien, 'texto', x.texto) ORDER BY x.cuando, x.copiado), '[]'::json)
      FROM (SELECT CASE WHEN m.sender_type = 'user' THEN 'Cliente' ELSE 'Nosotros' END AS quien,
                   COALESCE(NULLIF(left(m.message_text, 300), ''), '[' || m.message_type || ']') AS texto,
                   COALESCE(m.enviado_en, m.created_at) AS cuando, m.created_at AS copiado
              FROM public.sales_messages m
             WHERE m.conversation_id = p_conversation_id
               AND COALESCE(m.enviado_en, m.created_at) > v_cuando - interval '5 days'
             ORDER BY COALESCE(m.enviado_en, m.created_at) DESC, m.created_at DESC
             LIMIT 20) x),
    'encargos', (
      SELECT COALESCE(json_agg(json_build_object('pieza', s.producto_texto, 'cantidad', s.cantidad_solicitada)), '[]'::json)
        FROM public.solicitudes_clientes s
       WHERE s.tenant_id = v_conv.tenant_id AND s.source_conversation_id = p_conversation_id::text
         AND s.estado IN ('abierta', 'solicitado')));
END $function$;

REVOKE ALL ON FUNCTION public.crm_encargo_contexto(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crm_encargo_contexto(uuid, uuid) TO service_role;

-- 3. Registrar el encargo y ponerlo en el borrador del suplidor.
--    Con la sesión del usuario Hermes: get_user_tenant() da la empresa y el
--    número de la orden nueva sale bien (con service_role salía ORD-0001).
CREATE OR REPLACE FUNCTION public.crm_encargo_registrar(
  p_conversation_id uuid, p_codigo text, p_cantidad numeric, p_texto text)
RETURNS json
LANGUAGE plpgsql
VOLATILE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant  uuid := public.get_user_tenant();
  v_conv    record;
  v_prod    record;
  v_cant    numeric := LEAST(GREATEST(1, CEIL(COALESCE(p_cantidad, 1))), 10);
  v_texto   text := left(NULLIF(btrim(COALESCE(p_texto, '')), ''), 200);
  v_sol     record;
  v_sol_id  uuid;
  v_orden   record;
  v_orden_id uuid;
  v_pend    numeric := 0;
  v_dem     numeric := 0;
  v_falta   numeric := 0;
  v_error   text;
  v_quien   text;
  v_canal   text;
  v_agrego  boolean := false;
  v_linea   record;
BEGIN
  IF v_tenant IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.hermes_sombra_config h
     WHERE h.tenant_id = v_tenant AND h.user_id = auth.uid() AND h.activo) THEN
    RAISE EXCEPTION 'Solo el agente de la empresa' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO v_conv FROM public.sales_conversations WHERE id = p_conversation_id AND tenant_id = v_tenant;
  IF v_conv.id IS NULL THEN RAISE EXCEPTION 'Conversación no encontrada'; END IF;
  IF public._ia_conversacion_excluida(p_conversation_id) THEN
    RETURN json_build_object('ok', false, 'motivo', 'conversación privada');
  END IF;

  -- Un record sin asignar revienta al leerlo (encargo sin código, orden fallida).
  SELECT NULL::uuid AS id, NULL::text AS codigo, NULL::text AS descripcion, NULL::uuid AS suplidor_id,
         false AS por_encargo, NULL::text AS suplidor INTO v_prod;
  SELECT NULL::uuid AS id, NULL::text AS numero, NULL::text AS estado, NULL::uuid AS detalle INTO v_orden;

  -- Dos mensajes seguidos del mismo cliente no abren dos encargos.
  PERFORM pg_advisory_xact_lock(hashtext('crm_encargo:' || p_conversation_id::text));
  v_quien := COALESCE(NULLIF(btrim(v_conv.customer_name), ''), 'un cliente');
  v_canal := CASE v_conv.platform WHEN 'whatsapp' THEN 'WhatsApp' WHEN 'instagram' THEN 'Instagram'
               WHEN 'facebook' THEN 'Messenger' WHEN 'tiktok' THEN 'TikTok' ELSE v_conv.platform END;

  IF NULLIF(btrim(COALESCE(p_codigo, '')), '') IS NOT NULL THEN
    SELECT p.id, p.codigo, p.descripcion, p.suplidor_id, COALESCE(p.solo_por_encargo, false) AS por_encargo,
           pr.nombre AS suplidor
      INTO v_prod
      FROM public.productos p
      LEFT JOIN public.proveedores pr ON pr.id = p.suplidor_id AND pr.tenant_id = p.tenant_id
     WHERE p.tenant_id = v_tenant AND p.codigo = btrim(p_codigo) AND COALESCE(p.activo, true)
     ORDER BY p.id LIMIT 1;
    IF v_prod.id IS NULL THEN RETURN json_build_object('ok', false, 'motivo', 'código no existe'); END IF;
    IF COALESCE(public.get_stock_actual(v_prod.id), 0) > 0 THEN
      RETURN json_build_object('ok', false, 'motivo', 'hay existencia', 'pieza', v_prod.descripcion);
    END IF;
    -- Dos clientes que piden la misma pieza a la vez: el segundo ve lo del primero.
    PERFORM pg_advisory_xact_lock(hashtext('crm_encargo_pieza:' || v_prod.id::text));
  ELSIF v_texto IS NULL THEN
    RETURN json_build_object('ok', false, 'motivo', 'sin pieza');
  END IF;

  SELECT s.id, s.orden_compra_id, o.numero INTO v_sol
    FROM public.solicitudes_clientes s
    LEFT JOIN public.ordenes_compra o ON o.id = s.orden_compra_id
   WHERE s.tenant_id = v_tenant AND s.source_conversation_id = p_conversation_id::text
     AND s.estado IN ('abierta', 'solicitado')
     AND ((v_prod.id IS NOT NULL AND s.producto_id = v_prod.id)
       OR (v_prod.id IS NULL AND s.producto_id IS NULL AND s.created_at > now() - interval '5 days'))
   ORDER BY s.created_at DESC LIMIT 1;
  IF v_sol.id IS NOT NULL THEN
    RETURN json_build_object('ok', true, 'ya_estaba', true, 'pieza', COALESCE(v_prod.descripcion, v_texto),
      'en_orden', v_sol.orden_compra_id IS NOT NULL, 'orden', v_sol.numero);
  END IF;

  INSERT INTO public.solicitudes_clientes (
    tenant_id, cliente_id, cliente_nombre, cliente_telefono, producto_id, producto_texto,
    cantidad_solicitada, estado, notas, creado_por, source_channel, source_conversation_id,
    external_contact_id, phone_normalized, customer_name_snapshot, created_from)
  VALUES (
    v_tenant, v_conv.cliente_id, v_quien, v_conv.customer_phone, v_prod.id, COALESCE(v_prod.descripcion, v_texto),
    v_cant, 'abierta', 'Encargo por ' || v_canal || ' (agente del CRM)', auth.uid(), v_conv.platform, p_conversation_id::text,
    v_conv.customer_external_id, NULLIF(regexp_replace(COALESCE(v_conv.customer_phone, ''), '\D', '', 'g'), ''), v_quien, 'crm_agente')
  RETURNING id INTO v_sol_id;

  IF v_prod.id IS NULL THEN
    v_error := 'No está en el catálogo';
  ELSIF v_prod.suplidor_id IS NULL THEN
    v_error := 'La pieza no tiene suplidor';
  ELSE
    BEGIN
      -- Lo que ya viene en camino (sin las líneas que se decidió no pedir).
      SELECT COALESCE(sum(CASE WHEN o.estado = 'Pendiente' THEN COALESCE(d.cantidad, 0)
                               ELSE COALESCE(d.cantidad_pendiente, d.cantidad, 0) END), 0)
        INTO v_pend
        FROM public.ordenes_compra_detalle d
        JOIN public.ordenes_compra o ON o.id = d.orden_compra_id
       WHERE o.tenant_id = v_tenant AND o.estado IN ('Pendiente', 'Enviada', 'Parcial')
         AND d.producto_id = v_prod.id AND d.cerrada_at IS NULL
         AND COALESCE(d.estado_linea, 'pendiente') <> 'recibida'
         AND COALESCE(d.decision_estado, 'pedir_hoy') NOT IN ('no_disponible', 'poca_rotacion', 'por_encargo', 'sustituido', 'pospuesto_presupuesto');
      SELECT COALESCE(sum(s.cantidad_solicitada), 0) INTO v_dem
        FROM public.solicitudes_clientes s
       WHERE s.tenant_id = v_tenant AND s.producto_id = v_prod.id AND s.estado IN ('abierta', 'solicitado');
      v_falta := LEAST(v_dem - v_pend, v_cant);

      IF v_falta > 0 THEN
        -- Si el borrador tiene la pieza en una línea que NO se iba a pedir, su
        -- cantidad vieja no cuenta: se pide lo del cliente y nada más.
        SELECT d.id INTO v_linea
          FROM public.ordenes_compra_detalle d
          JOIN public.ordenes_compra o ON o.id = d.orden_compra_id
         WHERE o.tenant_id = v_tenant AND o.suplidor_id = v_prod.suplidor_id AND COALESCE(o.estado, 'Pendiente') = 'Pendiente'
           AND d.producto_id = v_prod.id
           AND d.decision_estado IN ('no_disponible', 'poca_rotacion', 'por_encargo', 'sustituido', 'pospuesto_presupuesto')
         LIMIT 1;
        v_orden_id := public.poner_en_borrador_del_suplidor(v_tenant, v_prod.suplidor_id, v_prod.id, v_falta, 'pedir_hoy',
          left('Encargo de ' || v_quien || ' por ' || v_canal, 200));
        IF v_linea.id IS NOT NULL THEN
          UPDATE public.ordenes_compra_detalle SET cantidad = v_falta WHERE id = v_linea.id AND orden_compra_id = v_orden_id;
          PERFORM public._recalcular_totales_orden_compra(v_orden_id);
        END IF;
        -- Pedirla para un cliente no le quita la marca "solo por encargo".
        IF v_prod.por_encargo THEN
          UPDATE public.productos SET solo_por_encargo = true WHERE id = v_prod.id AND tenant_id = v_tenant AND NOT solo_por_encargo;
        END IF;
        v_agrego := v_orden_id IS NOT NULL;
      END IF;

      SELECT o.id, o.numero, o.estado, d.id AS detalle INTO v_orden
        FROM public.ordenes_compra_detalle d
        JOIN public.ordenes_compra o ON o.id = d.orden_compra_id
       WHERE o.tenant_id = v_tenant AND d.producto_id = v_prod.id AND d.cerrada_at IS NULL
         AND o.estado IN ('Pendiente', 'Enviada', 'Parcial')
         AND COALESCE(d.estado_linea, 'pendiente') <> 'recibida'
         AND COALESCE(d.decision_estado, 'pedir_hoy') NOT IN ('no_disponible', 'poca_rotacion', 'por_encargo', 'sustituido', 'pospuesto_presupuesto')
         AND (v_orden_id IS NULL OR o.id = v_orden_id)
       ORDER BY o.fecha_orden DESC NULLS LAST, o.id DESC LIMIT 1;
      IF v_orden.id IS NULL THEN RAISE EXCEPTION 'La pieza no quedó en ninguna orden'; END IF;
      UPDATE public.solicitudes_clientes
         SET orden_compra_id = v_orden.id, orden_compra_detalle_id = v_orden.detalle, purchase_order_added_at = now()
       WHERE id = v_sol_id;
    EXCEPTION WHEN OTHERS THEN
      -- El encargo del cliente no se pierde aunque la orden falle.
      v_error := SQLERRM; v_agrego := false;
    END;
  END IF;
  IF v_error IS NOT NULL THEN
    UPDATE public.solicitudes_clientes SET purchase_order_error = left(v_error, 300) WHERE id = v_sol_id;
  END IF;

  PERFORM public.crm_agente_avisar(p_conversation_id,
    CASE WHEN v_error IS NULL THEN '🛒 Encargo: ' ELSE '🛒 Encargo sin pedir: ' END || COALESCE(v_prod.descripcion, v_texto),
    v_quien || ' dijo que sí la espera (' || v_canal || '). Cantidad: ' || v_cant::int || '. '
      || CASE WHEN v_error IS NOT NULL THEN 'NO se puso en la orden: ' || v_error || '. Ponla tú.'
              WHEN v_agrego THEN 'La puse en el borrador ' || v_orden.numero || COALESCE(' de ' || v_prod.suplidor, '') || '. Si no va, quítala de la orden.'
              ELSE 'Ya viene en la orden ' || v_orden.numero || COALESCE(' de ' || v_prod.suplidor, '') || ': no agregué otra.' END);

  RETURN json_build_object('ok', true, 'ya_estaba', false, 'solicitud_id', v_sol_id,
    'pieza', COALESCE(v_prod.descripcion, v_texto), 'cantidad', v_cant,
    'en_orden', v_error IS NULL, 'agregado', v_agrego, 'orden', v_orden.numero, 'error', v_error);
END $function$;

REVOKE ALL ON FUNCTION public.crm_encargo_registrar(uuid, text, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_encargo_registrar(uuid, text, numeric, text) TO authenticated;

SELECT public.registrar_migracion('crm_encargo_a_la_orden.sql');
SELECT (SELECT count(*) FROM public.busqueda_sinonimos WHERE palabra IN ('addres','adres','andres','adrres')) AS sinonimos,
       public._hermes_palabras('suzuki address') AS palabras;
