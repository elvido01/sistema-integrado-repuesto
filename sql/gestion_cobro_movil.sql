-- ════════════════════════════════════════════════════════════════════
-- Gestión de Cobro en la app móvil (01/12/2026)
-- ════════════════════════════════════════════════════════════════════
-- El dueño: "en la app móvil hay que poner una versión del módulo Gestión
-- de Cobro, para darle seguimiento a los clientes y enviarles los mensajes
-- después de los primeros 3 días de atraso".
--
-- Las MISMAS reglas de src/pages/GestionCobroPage.jsx, calculadas en la base
-- (el teléfono no puede bajar todas las cuotas): 3 días de gracia, domingo
-- cerrado, interés atrasado con el ancla del Recibo de Pago.
--
-- La empresa va de PARÁMETRO (p_tenant): la pantalla trae su propio selector
-- de financieras y no mueve la empresa activa, que también movería la web.
-- Por eso todo valida aquí: el usuario tiene que pertenecer a esa empresa y
-- tener rol de admin/owner o el permiso 'gestion-cobro'.
-- ════════════════════════════════════════════════════════════════════

-- Las financieras donde el usuario puede gestionar el cobro.
CREATE OR REPLACE FUNCTION public.cobro_movil_empresas()
RETURNS TABLE (tenant_id uuid, nombre text, activa boolean)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
  SELECT m.tenant_id, m.nombre, m.activa
  FROM public.get_mis_empresas() m
  JOIN public.config_empresa ce ON ce.tenant_id = m.tenant_id
  -- Lo mismo que la web: feat_financiera y el módulo sin apagar para la empresa.
  WHERE COALESCE(ce.feat_financiera, false)
    AND NOT ('gestion-cobro' = ANY (COALESCE(ce.modulos_deshabilitados, '{}'::text[])))
    AND EXISTS (SELECT 1 FROM public.prestamos p WHERE p.tenant_id = m.tenant_id AND p.estado = 'activo')
    AND (
      EXISTS (SELECT 1 FROM public.profiles pr
               WHERE pr.id = auth.uid()
                 AND (COALESCE(pr.is_superadmin, false) OR lower(COALESCE(pr.role, '')) IN ('admin', 'owner')))
      OR EXISTS (SELECT 1 FROM public.user_module_permissions u
                  WHERE u.user_id = auth.uid() AND u.module_key = 'gestion-cobro' AND u.can_view)
    )
  -- La activa primero; después la de más préstamos.
  ORDER BY m.activa DESC, (SELECT count(*) FROM public.prestamos p WHERE p.tenant_id = m.tenant_id AND p.estado = 'activo') DESC, m.nombre
$fn$;

CREATE OR REPLACE FUNCTION private.cobro_casos(p_tenant uuid, p_hoy date)
RETURNS TABLE (prestamo_id uuid, cliente_id uuid, numero text, tipo text, garantia text,
               recordatorio boolean, cuota_id uuid, cuota_vence date,
               cuotas integer, interes_eq integer, monto numeric, dias integer)
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $fn$
  WITH lunes AS (SELECT EXTRACT(ISODOW FROM p_hoy) = 1 AS si),
  pr AS (
    SELECT p.* FROM public.prestamos p
     WHERE p.tenant_id = p_tenant AND p.estado = 'activo' AND p.cliente_id IS NOT NULL
  ), q AS (
    SELECT q.*, pr.cliente_id AS cli, (p_hoy - q.fecha_vencimiento) AS d,
           GREATEST(COALESCE(q.capital,0) + COALESCE(q.interes,0) - COALESCE(q.capital_pagado,0) - COALESCE(q.interes_pagado,0), 0) AS pend
      FROM public.prestamo_cuotas q JOIN pr ON pr.id = q.prestamo_id
     WHERE q.tenant_id = p_tenant
  ), v AS (
    -- Vencidas de verdad. Los LUNES la de 4 días es todavía recordatorio
    -- (su aviso caía el domingo, que la financiera no abre).
    SELECT q.prestamo_id, count(*)::int AS n, sum(q.pend) AS monto, max(q.d) AS d
      FROM q, lunes
     WHERE q.pend > 0 AND COALESCE(q.estado,'pendiente') <> 'pagada'
       AND q.d > 3 AND NOT (lunes.si AND q.d = 4)
     GROUP BY 1
  ), r AS (
    SELECT q.prestamo_id, count(*)::int AS n, sum(q.pend) AS monto,
           (array_agg(q.id ORDER BY q.fecha_vencimiento, q.numero_cuota))[1] AS cuota_id,
           min(q.fecha_vencimiento) AS vence
      FROM q, lunes
     WHERE q.pend > 0 AND COALESCE(q.estado,'pendiente') <> 'pagada'
       AND (q.d = 3 OR (lunes.si AND q.d = 4))
       AND NOT EXISTS (
         SELECT 1 FROM public.cobro_gestiones g
          WHERE g.tenant_id = p_tenant AND g.cliente_id = q.cli
            AND g.tipo = 'mensaje_enviado'
            AND g.metadata->>'recordatorio_pago' = 'true'
            AND g.metadata->>'recordatorio_cuota_id' = q.id::text)
     GROUP BY 1
  ), ancla AS (
    -- Igual que interes_atrasado_prestamos: cuentan TODAS las cuotas, también
    -- las pagadas.
    SELECT pr.id, SUM(GREATEST(q.capital - q.capital_pagado, 0)) AS cap,
           CASE WHEN pr.es_solo_interes
                THEN GREATEST(MAX(q.fecha_vencimiento) FILTER (WHERE q.interes > 0),
                              COALESCE(pr.interes_cobrado_hasta, pr.fecha_inicio), pr.fecha_inicio)
                ELSE MAX(q.fecha_vencimiento) FILTER (WHERE q.interes > 0) END AS ult
      FROM pr JOIN q ON q.prestamo_id = pr.id
     GROUP BY pr.id, pr.es_solo_interes, pr.interes_cobrado_hasta, pr.fecha_inicio
  ), i AS (
    SELECT a.id,
           CASE WHEN a.ult < p_hoy AND a.cap > 0
                THEN public.interes_corriente(a.cap, pr.tasa_interes, a.ult, p_hoy, COALESCE(pr.base_interes_dias, 365)::int, p_tenant)
                ELSE 0 END AS corr,
           GREATEST(0, p_hoy - (a.ult + CASE pr.frecuencia
                     WHEN 'diario' THEN interval '1 day' WHEN 'semanal' THEN interval '7 days'
                     WHEN 'quincenal' THEN interval '15 days' ELSE interval '1 month' END)::date) AS d
      FROM ancla a JOIN pr ON pr.id = a.id
  ), c AS (
    SELECT pr.id, pr.cliente_id, pr.numero, pr.tipo, pr.garantia,
           COALESCE(v.n, 0) AS vn, COALESCE(v.monto, 0) AS vm, COALESCE(v.d, 0) AS vd,
           COALESCE(i.corr, 0) AS corr,
           CASE WHEN COALESCE(i.corr, 0) > 0 THEN COALESCE(i.d, 0) ELSE 0 END AS di,
           r.n AS rn, r.monto AS rm, r.cuota_id, r.vence
      FROM pr LEFT JOIN v ON v.prestamo_id = pr.id LEFT JOIN r ON r.prestamo_id = pr.id LEFT JOIN i ON i.id = pr.id
  ), k AS (
    SELECT c.*, (c.vn > 0 OR c.di > 3) AS es_caso FROM c
  )
  SELECT k.id, k.cliente_id, regexp_replace(k.numero, '^(PT-[0-9]+)-2[0-9]+$', '\1', 'i'), k.tipo, k.garantia,
         NOT k.es_caso,
         CASE WHEN k.es_caso THEN NULL ELSE k.cuota_id END,
         CASE WHEN k.es_caso THEN NULL ELSE k.vence END,
         CASE WHEN k.es_caso THEN k.vn ELSE k.rn END,
         CASE WHEN k.di > 3 THEN 1 ELSE 0 END,
         round(CASE WHEN k.es_caso THEN k.vm + k.corr ELSE k.rm END, 2),
         (CASE WHEN k.es_caso THEN GREATEST(k.vd, k.di) ELSE 3 END)::int
    FROM k
   WHERE k.es_caso OR k.rn > 0
$fn$;

REVOKE ALL ON FUNCTION private.cobro_casos(uuid, date) FROM PUBLIC, anon, authenticated;

-- La lista, con todo lo que la pantalla necesita.
CREATE OR REPLACE FUNCTION public.cobro_movil_lista(p_tenant uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE v_hoy date := (now() AT TIME ZONE 'America/Santo_Domingo')::date; v jsonb;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.cobro_movil_empresas() e WHERE e.tenant_id = p_tenant) THEN
    RAISE EXCEPTION 'No tienes Gestión de Cobro en esa empresa';
  END IF;

  WITH casos AS MATERIALIZED (SELECT * FROM private.cobro_casos(p_tenant, v_hoy)),
  g AS MATERIALIZED (
    SELECT g.* FROM public.cobro_gestiones g
     WHERE g.tenant_id = p_tenant AND g.cliente_id IN (SELECT casos.cliente_id FROM casos)
  ), pg AS MATERIALIZED (
    -- Una sola pasada por los pagos: el último y cuántos en 15 días.
    SELECT pp.cliente_id, count(*) FILTER (WHERE pp.fecha >= v_hoy - 15) AS n15,
           (array_agg(jsonb_build_object('fecha', pp.fecha, 'monto', pp.total_pagado) ORDER BY pp.fecha DESC, pp.created_at DESC))[1] AS ultimo
      FROM public.prestamo_pagos pp
     WHERE pp.tenant_id = p_tenant AND NOT COALESCE(pp.anulado, false)
       AND pp.cliente_id IN (SELECT casos.cliente_id FROM casos)
     GROUP BY 1
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'prestamo_id', c.prestamo_id, 'cliente_id', c.cliente_id, 'numero', c.numero, 'tipo', c.tipo, 'garantia', c.garantia,
    'recordatorio', c.recordatorio, 'cuota_id', c.cuota_id, 'cuota_vence', c.cuota_vence,
    'cuotas', c.cuotas, 'pagos_vencidos', c.cuotas + c.interes_eq, 'monto', c.monto, 'dias', c.dias,
    'nombre', cl.nombre, 'telefono', cl.telefono, 'cedula', cl.rnc, 'codigo', cl.codigo, 'direccion', cl.direccion,
    'ultimo_pago', pg.ultimo, 'pagos15', COALESCE(pg.n15, 0),
    -- Igual que la página: la última sin cerrar de cada clase.
    'promesa', (SELECT jsonb_build_object('fecha', g.fecha_promesa, 'monto', g.monto_promesa, 'nota', g.nota) FROM g
                 WHERE g.cliente_id = c.cliente_id AND g.tipo = 'promesa_pago' AND g.estado NOT IN ('cumplida', 'cancelada')
                 ORDER BY g.created_at DESC LIMIT 1),
    'fisica', (SELECT g.estado FROM g WHERE g.cliente_id = c.cliente_id AND g.tipo IN ('mandado_buscar', 'visita')
                 AND g.estado <> 'cerrada' ORDER BY g.created_at DESC LIMIT 1),
    'respuesta', (SELECT jsonb_build_object('estado', g.estado, 'nota', g.nota, 'fecha', g.created_at) FROM g
                   WHERE g.cliente_id = c.cliente_id AND g.tipo IN ('respuesta_cliente', 'llamada')
                   ORDER BY g.created_at DESC LIMIT 1),
    'robado', EXISTS (SELECT 1 FROM g WHERE g.cliente_id = c.cliente_id AND g.tipo = 'robado' AND g.estado <> 'cerrada'),
    'ultimo_mensaje', (SELECT max(g.created_at) FROM g WHERE g.cliente_id = c.cliente_id AND g.tipo = 'mensaje_enviado'
                        AND (g.prestamo_id = c.prestamo_id OR g.prestamo_id IS NULL)),
    'gestiones', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', x.id, 'tipo', x.tipo, 'estado', x.estado, 'nota', x.nota,
                           'fecha_promesa', x.fecha_promesa, 'monto_promesa', x.monto_promesa, 'fecha', x.created_at) ORDER BY x.created_at DESC), '[]'::jsonb)
                    FROM (SELECT g.* FROM g WHERE g.cliente_id = c.cliente_id ORDER BY g.created_at DESC LIMIT 8) x)
  ) ORDER BY c.dias DESC, c.monto DESC, cl.nombre), '[]'::jsonb)
    INTO v
    FROM casos c
    LEFT JOIN public.clientes cl ON cl.id = c.cliente_id AND cl.tenant_id = p_tenant
    LEFT JOIN pg ON pg.cliente_id = c.cliente_id;

  RETURN jsonb_build_object('hoy', v_hoy, 'casos', v);
END;
$fn$;

-- Guardar una gestión: mensaje, promesa, llamada, nota o mandado a buscar.
CREATE OR REPLACE FUNCTION public.cobro_movil_registrar(
  p_tenant uuid, p_prestamo_id uuid, p_tipo text, p_nota text DEFAULT NULL,
  p_fecha date DEFAULT NULL, p_monto numeric DEFAULT NULL, p_cuota_id uuid DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql
VOLATILE SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_hoy date := (now() AT TIME ZONE 'America/Santo_Domingo')::date;
  v_cliente uuid;
  v_nota text := NULLIF(btrim(COALESCE(p_nota, '')), '');
  v_meta jsonb := jsonb_build_object('origen', 'app');
  v_id uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.cobro_movil_empresas() e WHERE e.tenant_id = p_tenant) THEN
    RAISE EXCEPTION 'No tienes Gestión de Cobro en esa empresa';
  END IF;
  SELECT p.cliente_id INTO v_cliente FROM public.prestamos p WHERE p.id = p_prestamo_id AND p.tenant_id = p_tenant;
  IF v_cliente IS NULL THEN RAISE EXCEPTION 'Ese préstamo no es de esta empresa'; END IF;
  IF p_tipo IS NULL OR p_tipo NOT IN ('mensaje_enviado', 'promesa_pago', 'llamada', 'nota', 'mandado_buscar') THEN
    RAISE EXCEPTION 'Tipo de gestión inválido';
  END IF;
  IF length(COALESCE(v_nota, '')) > 2000 THEN RAISE EXCEPTION 'La nota es muy larga'; END IF;
  IF p_tipo IN ('llamada', 'nota', 'mensaje_enviado') AND v_nota IS NULL THEN RAISE EXCEPTION 'Escribe la nota'; END IF;
  IF p_tipo IN ('promesa_pago', 'mandado_buscar') THEN
    IF p_fecha IS NULL THEN RAISE EXCEPTION 'Escoge la fecha'; END IF;
    IF p_fecha < v_hoy OR p_fecha > v_hoy + 180 THEN RAISE EXCEPTION 'La fecha tiene que ser de hoy a 6 meses'; END IF;
  END IF;
  IF p_monto IS NOT NULL AND (p_monto <= 0 OR p_monto > 100000000) THEN RAISE EXCEPTION 'Monto inválido'; END IF;

  IF p_tipo = 'mensaje_enviado' AND p_cuota_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.prestamo_cuotas q WHERE q.id = p_cuota_id AND q.prestamo_id = p_prestamo_id AND q.tenant_id = p_tenant) THEN
      RAISE EXCEPTION 'Esa cuota no es de este préstamo';
    END IF;
    v_meta := v_meta || jsonb_build_object('recordatorio_pago', true, 'recordatorio_cuota_id', p_cuota_id,
      'recordatorio_fecha_vencimiento', (SELECT q.fecha_vencimiento FROM public.prestamo_cuotas q WHERE q.id = p_cuota_id),
      'dias_atraso', 3);
  ELSIF p_tipo = 'mandado_buscar' THEN
    v_meta := v_meta || jsonb_build_object('fecha_busqueda', p_fecha);
  ELSIF p_tipo = 'llamada' THEN
    v_meta := v_meta || jsonb_build_object('fecha_llamada', v_hoy);
  END IF;

  INSERT INTO public.cobro_gestiones (tenant_id, cliente_id, prestamo_id, tipo, estado, canal, fecha_promesa, monto_promesa, resultado, nota, metadata, created_by)
  VALUES (p_tenant, v_cliente, p_prestamo_id, p_tipo,
          CASE p_tipo WHEN 'mensaje_enviado' THEN 'enviado' WHEN 'promesa_pago' THEN 'pendiente'
                      WHEN 'mandado_buscar' THEN 'mandado_buscar' ELSE 'registrada' END,
          CASE p_tipo WHEN 'mensaje_enviado' THEN 'whatsapp' WHEN 'promesa_pago' THEN 'whatsapp' WHEN 'llamada' THEN 'telefono' END,
          CASE WHEN p_tipo = 'promesa_pago' THEN p_fecha END,
          CASE WHEN p_tipo = 'promesa_pago' THEN p_monto END,
          CASE p_tipo WHEN 'llamada' THEN 'respondio' WHEN 'mandado_buscar' THEN 'pendiente' END,
          COALESCE(v_nota, CASE WHEN p_tipo = 'mandado_buscar' THEN 'Cliente fue mandado a buscar dia ' || to_char(p_fecha, 'DD/MM/YYYY') || '.' END),
          v_meta, auth.uid())
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$fn$;

REVOKE ALL ON FUNCTION public.cobro_movil_empresas() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cobro_movil_lista(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cobro_movil_registrar(uuid, uuid, text, text, date, numeric, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cobro_movil_empresas() TO authenticated;
GRANT EXECUTE ON FUNCTION public.cobro_movil_lista(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cobro_movil_registrar(uuid, uuid, text, text, date, numeric, uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
SELECT public.registrar_migracion('gestion_cobro_movil.sql');
