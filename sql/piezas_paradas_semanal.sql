-- 01/12/2026: paso 4 de relacionar productos. Lista de piezas PARADAS (6 meses en el
-- estante sin venta ni entrada) que tienen en su grupo una hermana que SÍ se vende, y
-- aviso en la campanita cada lunes. Solo lee; lo único que se puede hacer desde la
-- pantalla es "No pedir más" (productos.solo_por_encargo).
-- Mismas reglas de "parada" que get_vender_primero (sql/vende_esta_primero_ventas.sql),
-- menos las de precio: aquí también interesa la que está cara o bajo costo.

-- Faltaba: buscar el precio de una pieza recorría las 10,700 presentaciones.
CREATE INDEX IF NOT EXISTS idx_presentaciones_producto ON public.presentaciones (producto_id);

DROP FUNCTION IF EXISTS public._piezas_paradas(uuid);
CREATE OR REPLACE FUNCTION public._piezas_paradas(p_tenant uuid)
RETURNS TABLE (id uuid, codigo text, descripcion text, existencia numeric, costo numeric, precio numeric,
               valor numeric, meses int, solo_por_encargo boolean, grupo text,
               hermana_id uuid, hermana_codigo text, hermana_descripcion text, hermana_precio numeric,
               hermana_vendidas numeric, hermana_existencia numeric, minimo numeric)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
  WITH miem AS MATERIALIZED (
    SELECT m.grupo_id, g.nombre AS grupo, p.id, p.codigo, p.descripcion, COALESCE(p.costo, 0) AS costo,
           COALESCE((SELECT x.precio1 FROM public.presentaciones x WHERE x.producto_id = p.id
                      ORDER BY x.afecta_ft DESC NULLS LAST, x.id LIMIT 1), p.precio, 0)::numeric AS precio,
           COALESCE(p.solo_por_encargo, false) AS encargo
      FROM public.producto_grupo_miembros m
      JOIN public.producto_grupos g ON g.id = m.grupo_id AND g.tenant_id = p_tenant AND g.combina_stock
      JOIN public.productos p ON p.id = m.producto_id AND p.tenant_id = p_tenant
                             AND COALESCE(p.activo, true) AND COALESCE(p.naturaleza, 'bien') = 'bien'
  ),
  -- Cada pieza con su gemela de la empresa hermana (si comparten inventario).
  ids AS MATERIALIZED (
    SELECT DISTINCT miem.id, miem.id AS uno FROM miem
    UNION
    SELECT miem.id, e.par_id FROM miem JOIN public.productos_espejo e ON e.producto_id = miem.id
  ),
  mov AS MATERIALIZED (
    SELECT ids.id,
           COALESCE(sum(i.cantidad) FILTER (WHERE i.producto_id = ids.id AND i.tenant_id = p_tenant), 0) AS ex,
           max(i.fecha) FILTER (WHERE i.tipo = 'SALIDA' AND i.cantidad < 0) AS ult_salida,
           COALESCE(max(i.fecha) FILTER (WHERE i.cantidad > 0
                      AND (i.tipo <> 'AJUSTE' OR i.referencia_doc LIKE 'ENTRADA-EN-%')
                      AND COALESCE(i.referencia_doc, '') !~* '^(FT-EDIT-REV|FT-ANUL|DEVOLUCION)'), min(i.fecha)) AS ult_entrada
      FROM ids JOIN public.inventario_movimientos i ON i.producto_id = ids.uno
     GROUP BY ids.id
  ),
  -- Lo vendido de verdad en 90 días (facturas no anuladas), aquí y en la hermana.
  ven AS MATERIALIZED (
    SELECT ids.id, sum(d.cantidad) - COALESCE((
             -- Lo devuelto no se vendió.
             SELECT sum(dd.cantidad) FROM ids i2
               JOIN public.devoluciones_detalle dd ON dd.producto_id = i2.uno
               JOIN public.devoluciones dv ON dv.id = dd.devolucion_id AND dv.created_at > now() - interval '90 days'
              WHERE i2.id = ids.id), 0) AS v90
      FROM ids
      JOIN public.facturas_detalle d ON d.producto_id = ids.uno
      JOIN public.facturas f ON f.id = d.factura_id AND f.fecha > now() - interval '90 days' AND COALESCE(f.estado, '') !~* 'anul'
     GROUP BY ids.id
  ),
  par AS MATERIALIZED (
    SELECT a.*, ma.ex, GREATEST(ma.ult_salida, ma.ult_entrada) AS desde
      FROM miem a JOIN mov ma ON ma.id = a.id
     WHERE ma.ex > 0
       AND (ma.ult_salida IS NULL OR ma.ult_salida < now() - interval '180 days')
       AND ma.ult_entrada < now() - interval '180 days'
  ),
  her AS MATERIALIZED (
    SELECT m.grupo_id, m.id, m.codigo, m.descripcion, m.precio, ven.v90, mh.ex
      FROM miem m JOIN ven ON ven.id = m.id AND ven.v90 > 0 JOIN mov mh ON mh.id = m.id
  )
  SELECT DISTINCT ON (par.id) par.id, par.codigo::text, par.descripcion::text, par.ex, par.costo, par.precio,
         round(par.ex * par.costo, 2), GREATEST(6, round(extract(epoch FROM now() - par.desde) / 2629800))::int,
         par.encargo, par.grupo::text,
         h.id, h.codigo::text, h.descripcion::text, h.precio, h.v90, h.ex,
         -- El mismo piso que el bloqueo bajo costo de Ventas.
         round(par.costo * (1 + COALESCE((SELECT c.margen_minimo_pct FROM public.config_empresa c WHERE c.tenant_id = p_tenant), 0) / 100.0), 2)
    FROM par
    JOIN her h ON h.grupo_id = par.grupo_id AND h.id <> par.id
   ORDER BY par.id, h.v90 DESC, h.codigo
$function$;
REVOKE ALL ON FUNCTION public._piezas_paradas(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_piezas_paradas()
RETURNS json
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $$
  SELECT COALESCE(json_agg(x ORDER BY x.valor DESC, x.codigo), '[]'::json)
    FROM public._piezas_paradas(public.get_user_tenant()) x
   WHERE public.get_user_tenant() IS NOT NULL
$$;
REVOKE ALL ON FUNCTION public.get_piezas_paradas() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_piezas_paradas() TO authenticated;

-- Lunes 8:00 a.m. (RD): campanita a dueños y administradores.
CREATE OR REPLACE FUNCTION public.cron_piezas_paradas()
RETURNS int
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE t record; v_emp text; v_n int; v_valor numeric; v_top text; v_total int := 0; k int;
BEGIN
  FOR t IN
    SELECT DISTINCT g.tenant_id FROM public.producto_grupos g
     JOIN public.config_empresa c ON c.tenant_id = g.tenant_id AND NOT COALESCE(c.solo_consulta, false)
     WHERE g.combina_stock
  LOOP
    BEGIN
      SELECT count(*), COALESCE(sum(x.valor), 0),
             string_agg(x.codigo || ' ' || left(btrim(x.descripcion), 32) || ' (' || trim(to_char(x.existencia, 'FM999990.##'), '.') || ')', '; ' ORDER BY x.valor DESC) FILTER (WHERE x.rn <= 4)
        INTO v_n, v_valor, v_top
        FROM (SELECT y.*, row_number() OVER (ORDER BY y.valor DESC, y.codigo) AS rn
                FROM public._piezas_paradas(t.tenant_id) y WHERE NOT y.solo_por_encargo) x;
      SELECT c.nombre INTO v_emp FROM public.config_empresa c WHERE c.tenant_id = t.tenant_id LIMIT 1;
      IF v_n = 0 THEN CONTINUE; END IF;

      INSERT INTO public.notificaciones (tenant_id, user_id, tipo, titulo, mensaje)
      SELECT t.tenant_id, u.user_id, 'piezas_paradas',
             left('📦 ' || v_n || CASE WHEN v_n = 1 THEN ' pieza parada' ELSE ' piezas paradas' END || ': RD$ ' || to_char(v_valor, 'FM999,999,990'), 120),
             left(COALESCE(v_emp || ': ', '') || 'llevan 6 meses o más sin moverse y tienen otra igual que sí se vende. Las de más dinero: ' || v_top || '. Míralas en Productos Equivalentes → Paradas.', 500)
        FROM (SELECT p.id AS user_id FROM public.profiles p WHERE p.tenant_id = t.tenant_id AND p.role IN ('owner', 'admin')
              UNION
              SELECT ue.user_id FROM public.usuarios_empresas ue WHERE ue.tenant_id = t.tenant_id AND ue.rol IN ('owner', 'admin')) u
       WHERE NOT EXISTS (SELECT 1 FROM public.notificaciones n WHERE n.user_id = u.user_id AND n.tenant_id = t.tenant_id
                            AND n.tipo = 'piezas_paradas' AND n.created_at > now() - interval '5 days');
      GET DIAGNOSTICS k = ROW_COUNT;
      v_total := v_total + k;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING '[piezas_paradas] % %', t.tenant_id, SQLERRM; -- una empresa no frena a las demás
    END;
  END LOOP;
  RETURN v_total;
END $function$;
REVOKE ALL ON FUNCTION public.cron_piezas_paradas() FROM PUBLIC, anon, authenticated;

SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'piezas-paradas-semanal';
SELECT cron.schedule('piezas-paradas-semanal', '0 12 * * 1', 'SELECT public.cron_piezas_paradas();');

SELECT public.registrar_migracion('piezas_paradas_semanal.sql');
