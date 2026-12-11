-- =====================================================================
-- Vencimiento por rango e-NCF (11/12/2026)
-- ---------------------------------------------------------------------
-- Cada autorización de la DGII trae SU «Fecha Vencimiento» (VILLAPOLONIA:
-- E31 1–100 y E33 1–25, ambas al 31/12/2027). Hasta hoy el sistema guardaba
-- una sola fecha para toda la empresa (integraciones_fiscales.config
-- .fecha_vencimiento_secuencia), escrita aparte de los rangos: dos empresas
-- la teclearon mal y su primera factura salió rechazada (145).
--
-- Ahora la fecha va con el rango, y se pide AL CARGARLO:
--   • ecf_secuencias.fecha_vencimiento (date). NULL en E32 y E34: esos
--     e-CF no llevan FechaVencimientoSecuencia.
--   • Los rangos que ya están se llenan con la fecha que tiene hoy la
--     empresa (la misma que ya iba en sus facturas: no cambia nada).
--   • ecf_cargar_secuencia pide la fecha (obligatoria salvo E32/E34) y que
--     no haya pasado. Al cambiar de argumentos se BORRA la de 3: si no,
--     quedarían dos (CREATE OR REPLACE con otros argumentos crea otra).
--   • ecf_fecha_secuencia: corregir la fecha de un rango ya cargado.
--   • ecf_secuencias_mias devuelve la fecha (cambia lo que devuelve: DROP).
--   • El aviso de cada mañana (_aviso_vencimiento_ecf) lee la de cada rango.
-- ORDEN: correr este SQL ANTES de publicar emitir-fiscal.
-- emitir-fiscal toma la fecha del rango de producción del tipo que emite.
-- Partida: pg_get_functiondef de prod el 11/12/2026.
-- =====================================================================

ALTER TABLE public.ecf_secuencias ADD COLUMN IF NOT EXISTS fecha_vencimiento date;

COMMENT ON COLUMN public.ecf_secuencias.fecha_vencimiento IS
  'Fecha Vencimiento de la autorización DGII de este rango. NULL en E32/E34 (no la llevan).';

-- Relleno: la fecha de la empresa (DD-MM-AAAA) a sus rangos de PRODUCCIÓN
-- que la llevan, solo en empresas que ya emiten en producción (en una que
-- está certificándose esa fecha puede ser la de las pruebas: ahí se pedirá
-- al pasar a producción). Una fecha imposible (31-02) se salta.
DO $$
DECLARE r record; v_f date;
BEGIN
  FOR r IN
    SELECT s.tenant_id, s.tipo_ecf, s.serie, s.ambiente, i.config->>'fecha_vencimiento_secuencia' AS f
      FROM public.ecf_secuencias s
      JOIN public.integraciones_fiscales i ON i.tenant_id = s.tenant_id AND i.proveedor = 'dgii_directo'
     WHERE s.ambiente = 'Produccion'
       AND s.tipo_ecf NOT IN ('32','34')
       AND s.fecha_vencimiento IS NULL
       AND i.modo = 'produccion'
       AND coalesce(i.config->>'fecha_vencimiento_secuencia', '') ~ '^\d{2}-\d{2}-\d{4}$'
  LOOP
    BEGIN
      v_f := to_date(r.f, 'DD-MM-YYYY');
      IF to_char(v_f, 'DD-MM-YYYY') <> r.f THEN CONTINUE; END IF;
    EXCEPTION WHEN others THEN
      CONTINUE;
    END;
    UPDATE public.ecf_secuencias SET fecha_vencimiento = v_f
     WHERE tenant_id = r.tenant_id AND tipo_ecf = r.tipo_ecf AND serie = r.serie AND ambiente = r.ambiente;
  END LOOP;
END $$;

DROP FUNCTION IF EXISTS public.ecf_cargar_secuencia(text, bigint, bigint);

CREATE OR REPLACE FUNCTION public.ecf_cargar_secuencia(p_tipo text, p_desde bigint, p_hasta bigint, p_fecha_vencimiento date DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant();
  v_tipo   text := btrim(coalesce(p_tipo, ''));
  v_hoy    date := (now() AT TIME ZONE 'America/Santo_Domingo')::date;
  v_fecha  date;
  v_previo record;
  v_row    public.ecf_secuencias;
BEGIN
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'No hay empresa activa.'; END IF;
  IF NOT (public.es_usuario_admin() OR public.is_superadmin()) THEN
    RAISE EXCEPTION 'Solo un administrador de la empresa puede cargar secuencias.';
  END IF;
  IF v_tipo NOT IN ('31','32','33','34','41','43','44','45','46','47') THEN
    RAISE EXCEPTION 'Tipo de e-CF no válido: %', p_tipo;
  END IF;
  IF p_desde IS NULL OR p_hasta IS NULL OR p_desde < 1 OR p_hasta < p_desde OR p_hasta > 9999999999 THEN
    RAISE EXCEPTION 'Rango no válido: "desde" tiene que ser 1 o más y "hasta" igual o mayor que "desde".';
  END IF;

  -- NUEVO (11/12): la fecha de la autorización va con el rango.
  IF v_tipo IN ('32','34') THEN
    v_fecha := NULL;  -- E32/E34 no llevan FechaVencimientoSecuencia
  ELSE
    IF p_fecha_vencimiento IS NULL THEN
      RAISE EXCEPTION 'Falta la fecha de vencimiento de E%: es la «Fecha Vencimiento» de la autorización de la DGII.', v_tipo;
    END IF;
    IF p_fecha_vencimiento < v_hoy THEN
      RAISE EXCEPTION 'La fecha de vencimiento de E% (%) ya pasó. Revisa el año.', v_tipo, to_char(p_fecha_vencimiento, 'DD-MM-YYYY');
    END IF;
    IF p_fecha_vencimiento > v_hoy + interval '3 years' THEN
      RAISE EXCEPTION 'La fecha de vencimiento de E% (%) está muy lejos. Revisa el año.', v_tipo, to_char(p_fecha_vencimiento, 'DD-MM-YYYY');
    END IF;
    v_fecha := p_fecha_vencimiento;
  END IF;

  SELECT * INTO v_previo FROM public.ecf_secuencias
   WHERE tenant_id = v_tenant AND tipo_ecf = v_tipo AND serie = 'E' AND ambiente = 'Produccion'
   FOR UPDATE;

  IF FOUND AND p_hasta <= v_previo.ultimo THEN
    RAISE EXCEPTION 'Ya se usaron los e-NCF hasta el % de E%. El rango nuevo tiene que llegar más allá.',
      v_previo.ultimo, v_tipo;
  END IF;

  -- No montar una autorización sobre otra.
  IF FOUND AND p_desde <> v_previo.desde AND p_desde <= v_previo.hasta THEN
    RAISE EXCEPTION 'E% ya tiene autorizado hasta el %. El rango nuevo tiene que empezar después (o, para corregir el cargado, usar el mismo "desde": %).',
      v_tipo, v_previo.hasta, v_previo.desde;
  END IF;

  INSERT INTO public.ecf_secuencias (tenant_id, tipo_ecf, serie, desde, hasta, ultimo, ambiente, activo, fecha_vencimiento)
  VALUES (v_tenant, v_tipo, 'E', p_desde, p_hasta, p_desde - 1, 'Produccion', true, v_fecha)
  ON CONFLICT (tenant_id, tipo_ecf, serie, ambiente) DO UPDATE
     SET desde = EXCLUDED.desde,
         hasta = EXCLUDED.hasta,
         ultimo = greatest(ecf_secuencias.ultimo, EXCLUDED.desde - 1),
         activo = true,
         fecha_vencimiento = EXCLUDED.fecha_vencimiento,
         updated_at = now()
  RETURNING * INTO v_row;

  RETURN to_jsonb(v_row);
END
$function$;

REVOKE ALL ON FUNCTION public.ecf_cargar_secuencia(text, bigint, bigint, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ecf_cargar_secuencia(text, bigint, bigint, date) TO authenticated;

-- Corregir solo la fecha de un rango ya cargado (sin tocar números).
CREATE OR REPLACE FUNCTION public.ecf_fecha_secuencia(p_tipo text, p_fecha_vencimiento date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant();
  v_tipo   text := btrim(coalesce(p_tipo, ''));
  v_hoy    date := (now() AT TIME ZONE 'America/Santo_Domingo')::date;
  v_row    public.ecf_secuencias;
BEGIN
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'No hay empresa activa.'; END IF;
  IF NOT (public.es_usuario_admin() OR public.is_superadmin()) THEN
    RAISE EXCEPTION 'Solo un administrador de la empresa puede cambiar las secuencias.';
  END IF;
  IF v_tipo IN ('32','34') THEN
    RAISE EXCEPTION 'E% no lleva fecha de vencimiento.', v_tipo;
  END IF;
  IF p_fecha_vencimiento IS NULL THEN
    RAISE EXCEPTION 'Falta la fecha de vencimiento.';
  END IF;
  IF p_fecha_vencimiento < v_hoy THEN
    RAISE EXCEPTION 'Esa fecha (%) ya pasó. Revisa el año.', to_char(p_fecha_vencimiento, 'DD-MM-YYYY');
  END IF;
  IF p_fecha_vencimiento > v_hoy + interval '3 years' THEN
    RAISE EXCEPTION 'Esa fecha (%) está muy lejos. Revisa el año.', to_char(p_fecha_vencimiento, 'DD-MM-YYYY');
  END IF;

  UPDATE public.ecf_secuencias
     SET fecha_vencimiento = p_fecha_vencimiento, updated_at = now()
   WHERE tenant_id = v_tenant AND tipo_ecf = v_tipo AND serie = 'E' AND ambiente = 'Produccion'
  RETURNING * INTO v_row;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No hay rango E% cargado.', v_tipo;
  END IF;
  RETURN to_jsonb(v_row);
END
$function$;

REVOKE ALL ON FUNCTION public.ecf_fecha_secuencia(text, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ecf_fecha_secuencia(text, date) TO authenticated;

DROP FUNCTION IF EXISTS public.ecf_secuencias_mias();

CREATE FUNCTION public.ecf_secuencias_mias()
 RETURNS TABLE(tipo_ecf text, desde bigint, hasta bigint, ultimo bigint, quedan bigint, activo boolean, updated_at timestamp with time zone, fecha_vencimiento date)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT s.tipo_ecf, s.desde::bigint, s.hasta::bigint, s.ultimo::bigint,
         greatest(s.hasta - s.ultimo, 0)::bigint, s.activo, s.updated_at, s.fecha_vencimiento
    FROM public.ecf_secuencias s
   WHERE s.tenant_id = public.get_user_tenant() AND s.ambiente = 'Produccion'
   ORDER BY s.tipo_ecf
$function$;

REVOKE ALL ON FUNCTION public.ecf_secuencias_mias() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ecf_secuencias_mias() TO authenticated;

-- El aviso de cada mañana (sql/aviso_vencimiento_ecf.sql) leía la fecha de
-- la empresa; ahora lee la de cada rango con números (juntos por fecha).
-- Mismos escalones, misma regla de una vez por día y por empresa.
CREATE OR REPLACE FUNCTION private._aviso_vencimiento_ecf()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
DECLARE
  v_hoy   date := (now() AT TIME ZONE 'America/Santo_Domingo')::date;
  r       record;
  v_dias  integer;
  v_tit   text;
  v_msg   text;
  v_n     integer := 0;
BEGIN
  -- Rangos de producción con números, que llevan fecha, de integraciones
  -- encendidas en producción de empresas activas.
  FOR r IN
    SELECT s.tenant_id, s.fecha_vencimiento AS vence,
           to_char(s.fecha_vencimiento, 'DD-MM-YYYY') AS fecha,
           string_agg(DISTINCT 'E' || s.tipo_ecf, ', ' ORDER BY 'E' || s.tipo_ecf) AS tipos,
           max(COALESCE(NULLIF(btrim(c.nombre), ''), t.nombre, 'tu empresa')) AS empresa
      FROM public.ecf_secuencias s
      JOIN public.integraciones_fiscales i ON i.tenant_id = s.tenant_id AND i.proveedor = 'dgii_directo'
      JOIN public.tenants t ON t.id = s.tenant_id
      LEFT JOIN public.config_empresa c ON c.tenant_id = s.tenant_id
     WHERE s.ambiente = 'Produccion'
       AND s.activo
       AND s.tipo_ecf NOT IN ('32','34')
       AND s.fecha_vencimiento IS NOT NULL
       AND s.ultimo < s.hasta
       AND i.activo
       AND i.modo = 'produccion'
       AND i.config->>'ambiente' = 'Produccion'
       AND COALESCE(t.activo, true)
     GROUP BY s.tenant_id, s.fecha_vencimiento
     ORDER BY s.tenant_id, s.fecha_vencimiento
  LOOP
    v_dias := r.vence - v_hoy;
    IF NOT (
         v_dias IN (45, 30, 15, 7, 3, 1, 0)
      OR (v_dias < 0 AND v_dias >= -56 AND (-v_dias) % 7 = 0)
      -- Primer aviso de esa fecha aunque no sea día de escalón.
      OR (v_dias BETWEEN 0 AND 45 AND NOT EXISTS (
            SELECT 1 FROM public.notificaciones n
             WHERE n.tenant_id = r.tenant_id AND n.tipo = 'ecf_vencimiento' AND n.titulo LIKE '%' || r.fecha || '%'))
    ) THEN
      CONTINUE;
    END IF;
    -- Una vez por día, por empresa y por fecha (dos rangos con fechas
    -- distintas avisan cada uno).
    IF EXISTS (SELECT 1 FROM public.notificaciones n
                WHERE n.tenant_id = r.tenant_id AND n.tipo = 'ecf_vencimiento'
                  AND n.titulo LIKE '%' || r.fecha || '%'
                  AND (n.created_at AT TIME ZONE 'America/Santo_Domingo')::date = v_hoy) THEN
      CONTINUE;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.tenant_id = r.tenant_id AND p.role IN ('owner', 'admin'))
       AND NOT EXISTS (SELECT 1 FROM public.usuarios_empresas ue WHERE ue.tenant_id = r.tenant_id AND ue.rol IN ('owner', 'admin')) THEN
      CONTINUE;
    END IF;

    IF v_dias > 1 THEN
      v_tit := format('%s: las secuencias %s vencen en %s días (%s)', r.empresa, r.tipos, v_dias, r.fecha);
    ELSIF v_dias = 1 THEN
      v_tit := format('%s: las secuencias %s vencen MAÑANA (%s)', r.empresa, r.tipos, r.fecha);
    ELSIF v_dias = 0 THEN
      v_tit := format('%s: las secuencias %s vencen HOY (%s)', r.empresa, r.tipos, r.fecha);
    ELSE
      v_tit := format('%s: las secuencias %s VENCIERON el %s', r.empresa, r.tipos, r.fecha);
    END IF;
    v_msg := CASE WHEN v_dias >= 0 THEN
        'Pide las secuencias nuevas en la Oficina Virtual de la DGII (Solicitudes → Comprobantes Fiscales) antes de esa fecha. '
        || 'Cuando te las aprueben, cárgalas en MotoFlow (Configuración del Sistema → Facturación electrónica → Secuencias e-NCF) '
        || 'con la «Fecha Vencimiento» que trae cada autorización. Después de vencidas, la DGII rechaza las facturas.'
      ELSE
        'Desde el ' || r.fecha || ' la DGII rechaza las facturas con esas secuencias. Pide secuencias nuevas en la Oficina '
        || 'Virtual (Solicitudes → Comprobantes Fiscales) y, cuando te las aprueben, cárgalas en MotoFlow con su «Fecha Vencimiento».'
      END;
    PERFORM private._avisar_admins(r.tenant_id, 'ecf_vencimiento', v_tit, v_msg);
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END;
$function$;
REVOKE ALL ON FUNCTION private._aviso_vencimiento_ecf() FROM PUBLIC, anon, authenticated;

SELECT public.registrar_migracion('ecf_secuencia_vencimiento_por_rango.sql');
