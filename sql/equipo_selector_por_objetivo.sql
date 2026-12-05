-- =====================================================================
-- Equipo IA · selector por objetivo + memoria de propuestas (PRUEBA)
-- 05/12/2026 · rama revision/equipo-ia-selector-objetivo · NO APLICADA
-- ---------------------------------------------------------------------
-- Lo que NO cambia: _equipo_auto_del_dia, _equipo_candidatos_de, _equipo_reusable,
-- _equipo_auto_avanzar, _equipo_auto_encargar, el disparador del objetivo, precios,
-- horarios, modo automático ni el CRM. El selector actual sigue gobernando.
--
-- Lo que agrega:
--   1. equipo_auto_elegidas: motivo del descarte (columnas nuevas en el registro que
--      ya existe, no una tabla nueva). Hoy un rechazo solo deja la aprobación en
--      'rejected' y el trabajo en 'cancelled'; cancelar a mano no deja motivo.
--   2. equipo_descartar_propuesta(): anota el motivo (comercial / técnico / sin
--      determinar). Para que la pantalla lo pida en el futuro; nada la llama aún.
--   3. _equipo_memoria_propuestas(tenant, hasta): clasifica cada propuesta del día
--      con lo que ya está guardado, SOLO con hechos anteriores a `hasta` (sin mirar
--      el futuro). Un 'cancelled' sin motivo queda 'sin_determinar', no se vuelve
--      rechazo.
--   4. equipo_selector_datos(): lectura para el comparador (candidatos actuales,
--      objetivo de cada cupo, memoria y señales verificables). No escribe nada.
-- =====================================================================

-- 1) Motivo del descarte en el registro de la propuesta del día.
ALTER TABLE public.equipo_auto_elegidas
  ADD COLUMN IF NOT EXISTS descarte_tipo text,
  ADD COLUMN IF NOT EXISTS descarte_motivo text,
  ADD COLUMN IF NOT EXISTS descarte_at timestamptz,
  ADD COLUMN IF NOT EXISTS descarte_por uuid;
DO $$ BEGIN
  ALTER TABLE public.equipo_auto_elegidas
    ADD CONSTRAINT equipo_auto_elegidas_descarte_tipo_chk
    CHECK (descarte_tipo IS NULL OR descarte_tipo IN ('comercial', 'tecnico', 'sin_determinar'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 2) Anotar el motivo. Una sola vez por propuesta: la primera decisión no se pisa.
CREATE OR REPLACE FUNCTION public.equipo_descartar_propuesta(p_elegida_id uuid, p_tipo text, p_motivo text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid := public.get_user_tenant(); v_id uuid;
BEGIN
  IF NOT public.equipo_ia_permitido() THEN RAISE EXCEPTION 'Este módulo es del dueño.'; END IF;
  IF p_tipo NOT IN ('comercial', 'tecnico', 'sin_determinar') THEN RAISE EXCEPTION 'Tipo inválido: %', p_tipo; END IF;
  UPDATE public.equipo_auto_elegidas
     SET descarte_tipo = p_tipo, descarte_motivo = NULLIF(btrim(COALESCE(p_motivo, '')), ''),
         descarte_at = now(), descarte_por = auth.uid()
   WHERE id = p_elegida_id AND tenant_id = v_tenant AND producto_id IS NOT NULL AND descarte_tipo IS NULL
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    RETURN jsonb_build_object('ok', true, 'duplicado', true);  -- ya tenía motivo, o no es de esta empresa
  END IF;
  RETURN jsonb_build_object('ok', true, 'duplicado', false, 'id', v_id);
END $function$;

-- 3) Memoria: qué pasó con cada propuesta, con lo que ya está guardado.
--    Prioridad: motivo anotado > borrador rechazado por el dueño > fallo técnico >
--    cancelado sin motivo. Lo aprobado, pendiente o sin encargo no es descarte.
CREATE OR REPLACE FUNCTION public._equipo_memoria_propuestas(p_tenant uuid, p_hasta timestamptz DEFAULT now())
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  WITH base AS (
    SELECT e.id AS elegida_id, e.tenant_id, e.fecha, e.rango, e.producto_id, e.trabajo_id, e.reuso_bundle_id,
           e.descarte_tipo, e.descarte_motivo, e.descarte_at,
           p.codigo, p.descripcion,
           w.estado AS trabajo_estado, w.error AS trabajo_error, w.terminado_en,
           a.estado AS aprob_estado, a.comentario AS aprob_comentario, a.decidido_en,
           EXISTS (SELECT 1 FROM public.equipo_mensajes m WHERE m.trabajo_id = e.trabajo_id AND m.status = 'failed') AS mensaje_fallido
      FROM public.equipo_auto_elegidas e
      JOIN public.productos p ON p.id = e.producto_id AND p.tenant_id = e.tenant_id
      LEFT JOIN public.equipo_trabajos w ON w.id = e.trabajo_id AND w.tenant_id = e.tenant_id
      LEFT JOIN LATERAL (
        SELECT x.estado, x.comentario, x.decidido_en FROM public.equipo_aprobaciones x
         WHERE x.trabajo_id = e.trabajo_id AND x.tenant_id = e.tenant_id
           AND (x.decidido_en IS NULL OR x.decidido_en <= p_hasta)
         ORDER BY x.revision_num DESC NULLS LAST, x.creado_en DESC NULLS LAST LIMIT 1) a ON true
     WHERE e.tenant_id = p_tenant
       AND e.producto_id IS NOT NULL
       AND e.created_at <= p_hasta
       AND e.fecha >= (p_hasta AT TIME ZONE 'America/Santo_Domingo')::date - 30
  ),
  clasif AS (
    SELECT b.*,
      CASE
        WHEN b.descarte_tipo IS NOT NULL AND b.descarte_at <= p_hasta THEN b.descarte_tipo
        WHEN b.aprob_estado = 'rejected' AND b.decidido_en <= p_hasta THEN 'rechazo_borrador'
        WHEN (b.trabajo_estado = 'failed' OR (b.trabajo_estado = 'cancelled' AND b.trabajo_error IS NOT NULL))
             AND COALESCE(b.terminado_en, b.fecha::timestamptz) <= p_hasta THEN 'tecnico'
        WHEN b.trabajo_estado = 'cancelled' AND COALESCE(b.terminado_en, b.fecha::timestamptz) <= p_hasta THEN 'sin_determinar'
      END AS tipo,
      CASE
        WHEN b.descarte_tipo IS NOT NULL AND b.descarte_at <= p_hasta THEN b.descarte_at
        WHEN b.aprob_estado = 'rejected' THEN b.decidido_en
        ELSE COALESCE(b.terminado_en, b.fecha::timestamptz)
      END AS cuando
    FROM base b
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'tenant_id', c.tenant_id, 'elegida_id', c.elegida_id, 'producto_id', c.producto_id,
           'codigo', c.codigo, 'descripcion', c.descripcion, 'fecha', c.fecha, 'rango', c.rango,
           'tipo', c.tipo, 'cuando', c.cuando, 'trabajo_id', c.trabajo_id,
           -- El reintento que ya existe (equipo_trabajo_accion 'reintentar') solo
           -- revive mensajes 'failed': un trabajo cancelado no se reintenta solo.
           'reintentable', (c.tipo = 'tecnico' AND c.mensaje_fallido AND c.trabajo_estado <> 'cancelled'),
           'motivo', CASE c.tipo
              WHEN 'rechazo_borrador' THEN COALESCE('El dueño rechazó el borrador: ' || c.aprob_comentario, 'El dueño rechazó el borrador (sin comentario)')
              WHEN 'tecnico' THEN 'Falló al preparar el arte: ' || left(COALESCE(c.trabajo_error, 'mensaje fallido'), 120)
              WHEN 'sin_determinar' THEN 'Cancelado sin motivo guardado'
              ELSE c.descarte_motivo END
         ) ORDER BY c.cuando DESC), '[]'::jsonb)
    FROM clasif c WHERE c.tipo IS NOT NULL;
$function$;

-- 4) Lectura para el comparador. Solo la empresa activa; no escribe.
CREATE OR REPLACE FUNCTION public.equipo_selector_datos()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant();
  v_hoy date := (now() AT TIME ZONE 'America/Santo_Domingo')::date;
  cfg public.equipo_auto_publicacion;
  v_cands jsonb;
BEGIN
  IF NOT public.equipo_ia_permitido() THEN RAISE EXCEPTION 'Este módulo es del dueño.'; END IF;
  SELECT * INTO cfg FROM public.equipo_auto_publicacion WHERE tenant_id = v_tenant;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'motivo', 'sin publicación diaria configurada'); END IF;
  v_cands := public._equipo_candidatos_de(v_tenant, 1000);

  RETURN jsonb_build_object(
    'ok', true,
    'tenant_id', v_tenant,
    'fecha', v_hoy,
    'ahora', now(),
    'precio_minimo', cfg.precio_minimo,
    -- El objetivo de cada cupo ANTES de escoger (hoy lo pone el disparador después).
    'rangos', (SELECT jsonb_agg(t.r || jsonb_build_object('objetivo', public._equipo_auto_objetivo(v_tenant, v_hoy, t.r ->> 'nombre')) ORDER BY t.ord)
                 FROM jsonb_array_elements(cfg.rangos) WITH ORDINALITY t(r, ord)),
    'elegidas_hoy', (SELECT COALESCE(jsonb_agg(jsonb_build_object('rango', e.rango, 'producto_id', e.producto_id, 'objetivo', e.objetivo,
                       'codigo', p.codigo, 'descripcion', p.descripcion, 'nota', e.nota, 'reuso', e.reuso_bundle_id IS NOT NULL)), '[]'::jsonb)
                       FROM public.equipo_auto_elegidas e
                       LEFT JOIN public.productos p ON p.id = e.producto_id AND p.tenant_id = e.tenant_id
                      WHERE e.tenant_id = v_tenant AND e.fecha = v_hoy),
    'candidatos', v_cands,
    'memoria', public._equipo_memoria_propuestas(v_tenant, now()),
    'no_promocionar', (SELECT COALESCE(jsonb_agg(m.producto_id), '[]'::jsonb) FROM public.marketing_promocion_manual m
                        WHERE m.tenant_id = v_tenant AND m.permanente),
    -- Lo que producción ya saca de la lista ANTES de escoger (mismas reglas que
    -- _equipo_candidatos_de), con su motivo, para que la vista previa lo muestre.
    -- Solo piezas con foto, existencia y precio dentro de lo automático: sin foto o
    -- sin existencia serían cientos y ya se ven en el Paso 1.
    'excluidas_produccion', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('id', x.id, 'codigo', x.codigo, 'descripcion', x.descripcion,
                                                   'precio', x.precio, 'motivo', x.motivo) ORDER BY x.precio), '[]'::jsonb)
        FROM (
          SELECT p.id, p.codigo, p.descripcion, p.precio,
                 CASE
                   WHEN mm.permanente THEN 'No promocionar (permanente)'
                   WHEN mm.a_mano IS NOT NULL THEN format('Promocionada a mano el %s (60 días)', to_char(mm.a_mano, 'YYYY-MM-DD'))
                   WHEN jj.mandada IS NOT NULL THEN format('Mandada a publicar el %s (60 días)', to_char(jj.mandada, 'YYYY-MM-DD'))
                   WHEN ee.hoy THEN 'Ya elegida hoy por la publicación diaria'
                   WHEN ww.encargo IS NOT NULL THEN format('Encargo de arte del %s (14 días)', to_char(ww.encargo, 'YYYY-MM-DD'))
                 END AS motivo
            FROM public.productos p
            LEFT JOIN LATERAL (
              SELECT COALESCE(bool_or(m.permanente), false) AS permanente,
                     max(m.fecha) FILTER (WHERE NOT m.permanente AND m.fecha > now() - interval '60 days') AS a_mano
                FROM public.marketing_promocion_manual m
               WHERE m.tenant_id = v_tenant AND m.producto_id = p.id) mm ON true
            LEFT JOIN LATERAL (
              SELECT max(COALESCE(j.scheduled_for, j.created_at)) AS mandada
                FROM public.hermes_publication_jobs j
               WHERE j.tenant_id = v_tenant AND j.producto_id = p.id
                 AND j.status NOT IN ('draft', 'failed', 'cancelled', 'rejected')
                 AND COALESCE(j.scheduled_for, j.created_at) > now() - interval '60 days') jj ON true
            LEFT JOIN LATERAL (
              SELECT true AS hoy FROM public.equipo_auto_elegidas e
               WHERE e.tenant_id = v_tenant AND e.producto_id = p.id AND e.fecha >= v_hoy LIMIT 1) ee ON true
            LEFT JOIN LATERAL (
              SELECT max(w.creado_en) AS encargo FROM public.equipo_trabajos w
               WHERE w.tenant_id = v_tenant AND w.tipo = 'promocion' AND w.creado_en > now() - interval '14 days'
                 AND w.estado <> 'cancelled' AND w.peticion LIKE '%' || p.codigo || '%') ww ON true
           WHERE p.tenant_id = v_tenant AND COALESCE(p.activo, true)
             AND p.precio >= cfg.precio_minimo AND COALESCE(p.imagen_url, '') <> ''
        ) x
       WHERE x.motivo IS NOT NULL AND COALESCE(public.get_stock_actual(x.id), 0) >= 1),
    -- Señales verificables por pieza candidata. Sin chats ni teléfonos: solo cuentas.
    --   pedidos_30d: clientes que la encargaron (solicitudes_clientes con producto).
    --   sugerencias_30d: conversaciones donde el código APARECIÓ entre las sugerencias
    --     del agente (sales_ai_training_logs.metadata.sombra.piezas[].codigo), aunque
    --     fuera como alternativa. NO prueba que el cliente la pidiera: el selector la
    --     usa solo como dato complementario, nunca como único criterio.
    --   modelos: a cuántas motos sirve según el catálogo (productos.modelos_ids).
    -- Cada fuente se cuenta UNA vez (no una subconsulta por candidato: son hasta 1000).
    'senales', (
      WITH c AS (SELECT (x ->> 'id')::uuid AS id, x ->> 'codigo' AS codigo FROM jsonb_array_elements(v_cands) x),
      pedidos AS (
        SELECT s.producto_id, count(*) AS n FROM public.solicitudes_clientes s
         WHERE s.tenant_id = v_tenant AND s.producto_id IS NOT NULL AND s.created_at > now() - interval '30 days'
         GROUP BY s.producto_id),
      sugerencias AS (
        SELECT pz ->> 'codigo' AS codigo, count(DISTINCT l.conversation_id) AS n
          FROM public.sales_ai_training_logs l,
               LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(l.metadata -> 'sombra' -> 'piezas') = 'array'
                                                 THEN l.metadata -> 'sombra' -> 'piezas' ELSE '[]'::jsonb END) pz
         WHERE l.tenant_id = v_tenant AND l.created_at > now() - interval '30 days'
         GROUP BY 1)
      SELECT COALESCE(jsonb_object_agg(c.id, jsonb_build_object(
               'pedidos_30d', COALESCE(pe.n, 0),
               'sugerencias_30d', COALESCE(co.n, 0),
               'modelos', COALESCE(array_length(p.modelos_ids, 1), 0))), '{}'::jsonb)
        FROM c
        JOIN public.productos p ON p.id = c.id AND p.tenant_id = v_tenant
        LEFT JOIN pedidos pe ON pe.producto_id = c.id
        LEFT JOIN sugerencias co ON co.codigo = c.codigo)
  );
END $function$;

-- Permisos como sus hermanas: la interna recibe la empresa por parámetro, así que
-- NO se puede llamar desde la web (si no, cualquiera pediría la memoria de otra
-- empresa). Las públicas resuelven la empresa con get_user_tenant() y exigen al dueño.
REVOKE ALL ON FUNCTION public._equipo_memoria_propuestas(uuid, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.equipo_selector_datos() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.equipo_selector_datos() TO authenticated;
REVOKE ALL ON FUNCTION public.equipo_descartar_propuesta(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.equipo_descartar_propuesta(uuid, text, text) TO authenticated;

SELECT public.registrar_migracion('equipo_selector_por_objetivo.sql');
