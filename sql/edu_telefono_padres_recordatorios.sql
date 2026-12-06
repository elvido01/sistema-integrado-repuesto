-- ============================================================
-- TELÉFONO DE LOS PADRES EN RECORDATORIOS Y REPORTES (06/12/2026)
-- ============================================================
-- El formulario tiene dos casillas por padre: «Celular» y «Teléfono». Los
-- recordatorios de pago (get_cobro_colegio_extension) y los reportes de la caja
-- solo miraban el celular: si la familia dio el número en «Teléfono», el
-- recordatorio salía sin número. Ahora: tutor → madre (celular, teléfono) →
-- padre (celular, teléfono). Mismo orden que telefonoFamilia() en src/lib/colegio.js.
--
-- Se injerta sobre la versión de PRODUCCIÓN (pg_get_functiondef), no sobre el
-- archivo del repo. No toca edu_cobrar ni edu_facturar_pagos (dinero).
-- Repetible: si ya tiene madre_telefono no hace nada.
-- ============================================================

SELECT public.registrar_migracion('edu_telefono_padres_recordatorios.sql');

DO $injerto$
DECLARE
  v_fn text; v_def text; v_nuevo text;
BEGIN
  FOREACH v_fn IN ARRAY ARRAY['get_cobro_colegio_extension', 'edu_reporte_pendientes', 'edu_reporte_reservas', 'edu_reporte_por_confirmar'] LOOP
    SELECT pg_get_functiondef(p.oid) INTO v_def
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = v_fn;
    IF v_def IS NULL THEN RAISE EXCEPTION 'No existe public.%', v_fn; END IF;
    IF position('madre_telefono' IN v_def) > 0 THEN CONTINUE; END IF;
    v_nuevo := regexp_replace(v_def,
      'NULLIF\((\w+)\.madre_celular, ''''\), NULLIF\(\1\.padre_celular, ''''\)',
      'NULLIF(\1.madre_celular, ''''), NULLIF(\1.madre_telefono, ''''), NULLIF(\1.padre_celular, ''''), NULLIF(\1.padre_telefono, '''')',
      'g');
    IF v_nuevo = v_def THEN RAISE EXCEPTION 'No se encontró dónde injertar en %', v_fn; END IF;
    EXECUTE v_nuevo;
  END LOOP;
END
$injerto$;

-- Comprobación: las 4 deben decir true.
SELECT p.proname, position('madre_telefono' IN pg_get_functiondef(p.oid)) > 0 AS con_telefono
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public'
   AND p.proname IN ('get_cobro_colegio_extension', 'edu_reporte_pendientes', 'edu_reporte_reservas', 'edu_reporte_por_confirmar')
 ORDER BY 1;
