-- 01/12/2026 (autorizado por el dueño): 12 aceites activos de Repuestos Morla estaban como
-- tipo CORREA. Solo cambia el tipo; las BOTELLAS/COVER que también están en CORREA no se tocan.
DO $$
DECLARE n int; v_t uuid := '00000000-0000-0000-0000-000000000001'; v_a uuid; v_c uuid;
BEGIN
  SELECT id INTO STRICT v_a FROM public.tipos_producto WHERE tenant_id = v_t AND nombre = 'ACEITE';
  SELECT id INTO STRICT v_c FROM public.tipos_producto WHERE tenant_id = v_t AND nombre = 'CORREA';
  UPDATE public.productos SET tipo_id = v_a
   WHERE tenant_id = v_t AND tipo_id = v_c AND activo AND descripcion ~* '^ *aceite';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n NOT IN (0, 12) THEN RAISE EXCEPTION 'Se esperaban 12 y son %', n; END IF;
END $$;
SELECT public.registrar_migracion('aceites_mal_tipados_correa.sql');
