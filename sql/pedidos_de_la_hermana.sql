-- ============================================================
-- pedidos_de_la_hermana.sql (08/12/2026)
-- ------------------------------------------------------------
-- Decisión del dueño: lo que pida REPUESTOS MORLA #1 llega a la Orden de
-- Compra de REPUESTOS MORLA (Morla compra por las dos: compra_por_hermana,
-- compras_cuentan_ventas_de_la_hermana.sql). Morla #1 no tiene órdenes
-- propias y sus piezas no tienen suplidor (1 de 7,435): el suplidor está en
-- la gemela de Morla.
--
-- 1) enviar_a_orden_de_la_hermana(producto, cantidad): el botón «Enviar a
--    orden de compra» de la hermana pone la GEMELA en la orden pendiente de
--    Morla con su suplidor. Si la empresa del producto no compra por medio
--    de su hermana, devuelve {hermana:false} y la pantalla sigue el camino de
--    siempre.
-- 2) El número de la orden nueva se saca de la empresa DE LA ORDEN, no de la
--    sesión: poner_en_borrador_del_suplidor usaba get_next_orden_compra_numero()
--    (empresa de la sesión). Una venta de Morla #1 que agotaba una pieza abría
--    la orden de Morla con el número de Morla #1: así salió la segunda
--    ORD-0001 de Morla (11/09/2026).
--
-- 3) La venta agotada de Morla #1 NUNCA llegó: la copia del movimiento en Morla
--    dispara fn_venta_alimenta_orden del lado de Morla, pero el recálculo de
--    totales (_recalcular_totales_orden_compra) compara la orden con la
--    empresa de la SESIÓN (Morla #1) y daba "Acceso denegado": 21 fallos en
--    venta_orden_fallos desde el 23/11 (FT-2 … FT-54 de Morla #1). El cálculo
--    pasa a _totales_orden_compra (sin chequeo, solo para funciones internas);
--    la de siempre conserva el chequeo para quien la llame desde la pantalla.
-- ============================================================

-- El cálculo de los totales, sin chequeo de sesión: solo lo llaman funciones
-- internas que ya decidieron la empresa (poner_en_borrador_del_suplidor).
CREATE OR REPLACE FUNCTION public._totales_orden_compra(p_orden_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_aplicar_itbis BOOLEAN;
  v_total_exento  NUMERIC := 0;
  v_total_gravado NUMERIC := 0;
  v_descuento     NUMERIC := 0;
  v_itbis         NUMERIC := 0;
  v_total         NUMERIC := 0;
  v_row           RECORD;
  v_subtotal      NUMERIC;
  v_desc_pct      NUMERIC;
  v_itbis_pct     NUMERIC;
  v_desc_monto    NUMERIC;
  v_base          NUMERIC;
BEGIN
  SELECT COALESCE(aplicar_itbis, true) INTO v_aplicar_itbis
  FROM public.ordenes_compra WHERE id = p_orden_id;

  FOR v_row IN
    SELECT * FROM public.ordenes_compra_detalle WHERE orden_compra_id = p_orden_id
  LOOP
    v_subtotal  := COALESCE(v_row.cantidad, 0) * COALESCE(v_row.precio, 0);
    v_desc_pct  := COALESCE(v_row.descuento_pct, 0) / 100.0;
    v_itbis_pct := COALESCE(v_row.itbis_pct, 0);
    IF v_itbis_pct > 1 THEN v_itbis_pct := v_itbis_pct / 100.0; END IF;

    v_desc_monto := v_subtotal * v_desc_pct;
    v_base       := v_subtotal - v_desc_monto;
    v_descuento  := v_descuento + v_desc_monto;

    IF v_itbis_pct > 0 AND v_aplicar_itbis THEN
      v_total_gravado := v_total_gravado + v_base;
      v_itbis         := v_itbis + (v_base * v_itbis_pct);
    ELSE
      v_total_exento := v_total_exento + v_base;
    END IF;
  END LOOP;

  v_total := v_total_gravado + v_total_exento + v_itbis;

  UPDATE public.ordenes_compra
     SET total_exento    = v_total_exento,
         total_gravado   = v_total_gravado,
         descuento_total = v_descuento,
         itbis_total     = v_itbis,
         total_orden     = v_total
   WHERE id = p_orden_id;
END;
$function$;
REVOKE ALL ON FUNCTION public._totales_orden_compra(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._totales_orden_compra(uuid) TO service_role;

-- La de siempre: con el chequeo de empresa de la sesión, y el cálculo de arriba.
CREATE OR REPLACE FUNCTION public._recalcular_totales_orden_compra(p_orden_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_caller_tenant UUID;
  v_orden_tenant  UUID;
BEGIN
  -- Defensa: validar tenant del caller vs tenant de la orden
  v_caller_tenant := public.get_user_tenant();
  SELECT tenant_id INTO v_orden_tenant
  FROM public.ordenes_compra WHERE id = p_orden_id;

  IF v_caller_tenant IS NOT NULL
     AND v_orden_tenant IS NOT NULL
     AND v_caller_tenant <> v_orden_tenant THEN
    RAISE EXCEPTION 'Acceso denegado: orden % no pertenece al tenant del usuario', p_orden_id
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  PERFORM public._totales_orden_compra(p_orden_id);
END;
$function$;

-- Siguiente número de orden de UNA empresa.
CREATE OR REPLACE FUNCTION public._siguiente_numero_orden(p_tenant uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _next BIGINT;
BEGIN
  SELECT COALESCE(MAX(
    CASE
      WHEN numero ~ '^\d+$' THEN numero::bigint
      WHEN numero ~ '^ORD-\d+$' THEN REPLACE(numero, 'ORD-', '')::bigint
      ELSE 0
    END
  ), 0) + 1 INTO _next
  FROM public.ordenes_compra
  WHERE tenant_id = p_tenant;

  RETURN 'ORD-' || LPAD(_next::text, 4, '0');
END;
$function$;
REVOKE ALL ON FUNCTION public._siguiente_numero_orden(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._siguiente_numero_orden(uuid) TO service_role;

-- La de siempre (pantalla): la empresa de la sesión. Misma lógica que la de
-- producción del 08/12/2026 (pg_get_functiondef), ahora en _siguiente_numero_orden;
-- 'ORD-' con algo que no sea número cuenta 0 en vez de reventar el ::bigint.
CREATE OR REPLACE FUNCTION public.get_next_orden_compra_numero()
RETURNS text
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT public._siguiente_numero_orden(public.get_user_tenant());
$function$;

-- Igual a producción, con el número de la empresa de la orden y desempate en la línea.
CREATE OR REPLACE FUNCTION public.poner_en_borrador_del_suplidor(p_tenant_id uuid, p_suplidor_id uuid, p_producto_id uuid, p_cantidad numeric, p_decision text, p_motivo text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant  uuid := p_tenant_id;
  v_orden   uuid;
  v_det     record;
  v_prod    record;
  v_numero  text;
  v_cant    numeric := GREATEST(1, CEIL(COALESCE(p_cantidad, 1)));
BEGIN
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'Sin empresa'; END IF;
  -- (08/12/2026) Uno a la vez por empresa: dos a la vez (una venta de Morla y un
  -- pedido de Morla #1) no abren dos órdenes ni sacan el mismo número.
  PERFORM pg_advisory_xact_lock(hashtextextended('orden_compra:' || v_tenant::text, 0));

  SELECT id, codigo, descripcion, costo, precio, itbis_pct
    INTO v_prod
  FROM public.productos
  WHERE id = p_producto_id AND tenant_id = v_tenant;
  IF v_prod.id IS NULL THEN RETURN NULL; END IF;

  SELECT id INTO v_orden
  FROM public.ordenes_compra
  WHERE tenant_id = v_tenant AND suplidor_id = p_suplidor_id
    AND COALESCE(estado, 'Pendiente') = 'Pendiente'
  ORDER BY fecha_orden DESC NULLS LAST, created_at DESC
  LIMIT 1;

  IF v_orden IS NULL THEN
    -- (08/12/2026) El número de ESTA empresa, no el de la sesión.
    v_numero := public._siguiente_numero_orden(v_tenant);
    INSERT INTO public.ordenes_compra (
      tenant_id, numero, suplidor_id, fecha_orden, fecha_vencimiento,
      estado, aplicar_itbis, itbis_incluido, notas
    ) VALUES (
      v_tenant, v_numero, p_suplidor_id, CURRENT_DATE, CURRENT_DATE + 30,
      'Pendiente', true, true, 'Abierta automaticamente.'
    ) RETURNING id INTO v_orden;
  ELSE
    -- (08/12/2026) Como la pantalla: la orden sube a hoy para que salga en la
    -- lista de los últimos 30 días y se vea lo que se le agregó.
    UPDATE public.ordenes_compra SET fecha_orden = CURRENT_DATE
     WHERE id = v_orden AND (fecha_orden IS NULL OR fecha_orden < CURRENT_DATE);
  END IF;

  SELECT id, cantidad, cantidad_pedida INTO v_det
  FROM public.ordenes_compra_detalle
  WHERE orden_compra_id = v_orden AND producto_id = p_producto_id
  ORDER BY id
  LIMIT 1;

  -- (08/12/2026) Pedida, pendiente, estado e importe al día (como la pantalla):
  -- con pendiente 0 la orden enviada no contaba "en camino" y se volvía a pedir.
  IF v_det.id IS NOT NULL THEN
    UPDATE public.ordenes_compra_detalle
    SET cantidad           = COALESCE(cantidad, 0) + v_cant,
        cantidad_pedida    = COALESCE(cantidad, 0) + v_cant,
        cantidad_pendiente = GREATEST(0, COALESCE(cantidad, 0) + v_cant - COALESCE(cantidad_recibida, 0)),
        estado_linea       = CASE WHEN COALESCE(cantidad, 0) + v_cant - COALESCE(cantidad_recibida, 0) <= 0 THEN 'recibida'
                                  WHEN COALESCE(cantidad_recibida, 0) > 0 THEN 'parcial' ELSE 'pendiente' END,
        importe            = ROUND((COALESCE(cantidad, 0) + v_cant) * COALESCE(precio, 0) * (1 - COALESCE(descuento_pct, 0) / 100.0), 2),
        decision_estado    = COALESCE(p_decision, decision_estado),
        decision_motivo    = COALESCE(p_motivo, decision_motivo)
    WHERE id = v_det.id;
  ELSE
    INSERT INTO public.ordenes_compra_detalle (
      tenant_id, orden_compra_id, producto_id, codigo, descripcion,
      cantidad, cantidad_pedida, cantidad_recibida, cantidad_pendiente, estado_linea,
      unidad, precio, descuento_pct, itbis_pct, importe,
      decision_estado, decision_motivo
    ) VALUES (
      v_tenant, v_orden, v_prod.id, v_prod.codigo, v_prod.descripcion,
      v_cant, v_cant, 0, v_cant, 'pendiente',
      'UND', COALESCE(NULLIF(v_prod.costo, 0), v_prod.precio, 0),
      0, COALESCE(v_prod.itbis_pct, 0),
      ROUND(v_cant * COALESCE(NULLIF(v_prod.costo, 0), v_prod.precio, 0), 2),
      COALESCE(p_decision, 'pendiente_ult_compra'), p_motivo
    );
  END IF;

  -- (08/12/2026) Sin el chequeo de sesión: la empresa ya la decidió quien llama
  -- (la venta de Morla #1 que agota una pieza de Morla daba "Acceso denegado").
  PERFORM public._totales_orden_compra(v_orden);
  RETURN v_orden;
END $function$;

-- El botón «Enviar a orden de compra» de la empresa que compra por medio de su hermana.
CREATE OR REPLACE FUNCTION public.enviar_a_orden_de_la_hermana(p_producto_id uuid, p_cantidad numeric DEFAULT 1)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_prod    record;
  v_cfg     record;
  v_par     record;
  v_orden   uuid;
  v_antes   uuid;
  v_ya      boolean := false;
  v_linea   record;
  v_numero  text;
  v_sup     text;
  v_empresa text;
  v_cant    numeric := LEAST(9999, GREATEST(1, CEIL(COALESCE(p_cantidad, 1))));
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501'; END IF;

  SELECT id, tenant_id, codigo, activo INTO v_prod
  FROM public.productos WHERE id = p_producto_id;
  IF v_prod.id IS NULL THEN RETURN jsonb_build_object('hermana', false); END IF;

  SELECT c.nombre, c.inventario_compartido_con AS hermana, COALESCE(c.compra_por_hermana, false) AS compra_ella
    INTO v_cfg
  FROM public.config_empresa c WHERE c.tenant_id = v_prod.tenant_id;
  -- La hermana tiene que comprar por las dos y apuntar de vuelta a esta empresa.
  IF v_cfg.hermana IS NULL OR v_cfg.compra_ella OR NOT EXISTS (
       SELECT 1 FROM public.config_empresa h
        WHERE h.tenant_id = v_cfg.hermana AND COALESCE(h.compra_por_hermana, false)
          AND h.inventario_compartido_con = v_prod.tenant_id) THEN
    RETURN jsonb_build_object('hermana', false);
  END IF;
  -- Solo quien entra a la empresa de ese producto (las demás empresas no llegan aquí).
  IF NOT COALESCE(public.usuario_alcanza_tenant(auth.uid(), v_prod.tenant_id), false) THEN
    RAISE EXCEPTION 'No autorizado: esa empresa no es la tuya' USING ERRCODE = '42501';
  END IF;
  SELECT nombre INTO v_empresa FROM public.config_empresa WHERE tenant_id = v_cfg.hermana;

  IF v_prod.activo = false THEN
    RETURN jsonb_build_object('hermana', true, 'ok', false,
      'mensaje', format('El producto %s está desactivado y no se envió a compra.', v_prod.codigo));
  END IF;

  SELECT m.id, m.codigo, m.suplidor_id, COALESCE(m.activo, true) AS activo
    INTO v_par
  FROM public.productos_espejo e
  JOIN public.productos m ON m.id = e.par_id
  WHERE e.producto_id = v_prod.id AND m.tenant_id = v_cfg.hermana
  ORDER BY COALESCE(m.activo, true) DESC, m.id
  LIMIT 1;

  IF v_par.id IS NULL THEN
    RETURN jsonb_build_object('hermana', true, 'ok', false,
      'mensaje', format('%s no está en el catálogo de %s: no se pudo pedir.', v_prod.codigo, v_empresa));
  END IF;
  IF NOT v_par.activo THEN
    RETURN jsonb_build_object('hermana', true, 'ok', false,
      'mensaje', format('%s está desactivado en %s y no se envió a compra.', v_par.codigo, v_empresa));
  END IF;
  IF v_par.suplidor_id IS NULL THEN
    RETURN jsonb_build_object('hermana', true, 'ok', false,
      'mensaje', format('%s no tiene suplidor en %s: que se lo asignen allá.', v_par.codigo, v_empresa));
  END IF;

  -- El mismo candado que poner_en_borrador_del_suplidor (por empresa): lo que se
  -- mira aquí no cambia antes de poner la pieza.
  PERFORM pg_advisory_xact_lock(hashtextextended('orden_compra:' || v_cfg.hermana::text, 0));

  SELECT id INTO v_antes FROM public.ordenes_compra
   WHERE tenant_id = v_cfg.hermana AND suplidor_id = v_par.suplidor_id
     AND COALESCE(estado, 'Pendiente') = 'Pendiente'
   ORDER BY fecha_orden DESC NULLS LAST, created_at DESC
   LIMIT 1;

  -- Si la pieza ya está en esa orden, solo se le suma: su decisión (pedido,
  -- no disponible, por encargo, pospuesto…) la tomó Morla y no se pisa.
  SELECT d.id, d.estado_linea, d.decision_estado INTO v_linea
  FROM public.ordenes_compra_detalle d
  WHERE d.orden_compra_id = v_antes AND d.producto_id = v_par.id
  ORDER BY d.id LIMIT 1;
  v_ya := v_linea.id IS NOT NULL;
  -- Morla decidió no pedirla (no disponible, pospuesta, por encargo…): no se
  -- revive a escondidas; se le dice a quien la pidió.
  IF v_ya AND (COALESCE(v_linea.estado_linea, '') = 'cancelada'
               OR COALESCE(v_linea.decision_estado, '') IN ('no_disponible', 'pospuesto_presupuesto', 'poca_rotacion', 'sustituido', 'por_encargo')) THEN
    RETURN jsonb_build_object('hermana', true, 'ok', false,
      'mensaje', format('%s ya está en la orden %s de %s, pero allá decidieron no pedirla por ahora (%s). Avísales si de verdad hace falta.',
                        v_par.codigo, (SELECT numero FROM public.ordenes_compra WHERE id = v_antes), v_empresa,
                        replace(COALESCE(NULLIF(v_linea.decision_estado, ''), v_linea.estado_linea), '_', ' ')));
  END IF;

  v_orden := public.poner_en_borrador_del_suplidor(
    v_cfg.hermana, v_par.suplidor_id, v_par.id, v_cant,
    CASE WHEN v_ya THEN NULL ELSE 'pedir_hoy' END,
    CASE WHEN v_ya THEN NULL ELSE left(format('Lo pidió %s', v_cfg.nombre), 200) END);
  IF v_orden IS NULL THEN
    RETURN jsonb_build_object('hermana', true, 'ok', false, 'mensaje', 'No se pudo poner en la orden.');
  END IF;

  SELECT numero INTO v_numero FROM public.ordenes_compra WHERE id = v_orden;
  SELECT nombre INTO v_sup FROM public.proveedores WHERE id = v_par.suplidor_id;

  RETURN jsonb_build_object('hermana', true, 'ok', true, 'numero', v_numero,
    'nueva', v_antes IS NULL, 'suplidor', COALESCE(v_sup, 'Desconocido'),
    'empresa', v_empresa, 'codigo', v_par.codigo, 'cantidad', v_cant);
END
$function$;
REVOKE ALL ON FUNCTION public.enviar_a_orden_de_la_hermana(uuid, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.enviar_a_orden_de_la_hermana(uuid, numeric) TO authenticated, service_role;

-- ¿La empresa de la sesión compra por medio de su hermana (Morla #1)? Entonces la
-- reposición automática de la pantalla de Ventas no hace nada: la venta agotada
-- la pone en la orden de Morla el trigger del lado de Morla (fn_venta_alimenta_orden).
CREATE OR REPLACE FUNCTION public.compra_la_hermana()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.config_empresa c
    JOIN public.config_empresa h ON h.tenant_id = c.inventario_compartido_con
   WHERE c.tenant_id = public.get_user_tenant()
     AND NOT COALESCE(c.compra_por_hermana, false)
     AND COALESCE(h.compra_por_hermana, false)
     -- Solo si el lado de Morla de verdad repone lo agotado; si no, Ventas avisa como antes.
     AND COALESCE(h.feat_venta_alimenta_orden, false)
     AND h.inventario_compartido_con = c.tenant_id);
$function$;
REVOKE ALL ON FUNCTION public.compra_la_hermana() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.compra_la_hermana() TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

DO $$ BEGIN
  IF to_regprocedure('public.registrar_migracion(text)') IS NOT NULL THEN
    PERFORM public.registrar_migracion('pedidos_de_la_hermana.sql');
  END IF;
END $$;
