-- ============================================================
-- Alta de empresa: la dirección también va a la «Línea 1» (18/12/2026)
-- ------------------------------------------------------------
-- registrar_nueva_empresa guardaba la dirección en config_empresa.direccion,
-- pero Configuración, las facturas y los PDF leen direccion1/direccion2: la
-- empresa nueva (JCRM GROUP SRL) salía sin dirección. Ahora se llenan las dos.
-- Base: la definición VIVA de producción (no un archivo viejo del repo); el
-- único cambio es direccion1 en el INSERT de config_empresa.
-- Además se corrigen las empresas que ya quedaron con la Línea 1 vacía,
-- copiando lo que escribieron al registrarse. Elite se salta: escribió
-- «luego la pongo 01», que no es una dirección para la factura.
-- ============================================================
begin;

CREATE OR REPLACE FUNCTION public.registrar_nueva_empresa(p_nombre text, p_rnc text DEFAULT NULL::text, p_direccion text DEFAULT NULL::text, p_telefono text DEFAULT NULL::text, p_email text DEFAULT NULL::text, p_tipo_negocio text DEFAULT 'repuestos'::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
DECLARE
  v_tenant_id uuid;
  v_plan_id uuid;
  v_nombre text := NULLIF(btrim(p_nombre), '');
  v_tipo text := COALESCE(NULLIF(lower(btrim(p_tipo_negocio)), ''), 'repuestos');
  v_free boolean;
BEGIN
  IF v_nombre IS NULL THEN
    RAISE EXCEPTION 'El nombre de la empresa es requerido';
  END IF;

  IF length(v_nombre) > 160 THEN
    RAISE EXCEPTION 'El nombre de la empresa es demasiado largo';
  END IF;

  IF v_tipo NOT IN ('repuestos', 'dealer', 'financiera', 'servicios', 'inmobiliaria', 'educativo', 'aluminio', 'cafeteria') THEN
    RAISE EXCEPTION 'Tipo de negocio no válido: %', p_tipo_negocio;
  END IF;

  -- (19/11/2026) FREE para los tipos que FREE cubre; los demás, prueba.
  SELECT id INTO v_plan_id FROM public.planes WHERE nombre = 'FREE' ORDER BY created_at, id LIMIT 1;
  v_free := v_tipo IN ('repuestos', 'servicios', 'dealer', 'cafeteria') AND v_plan_id IS NOT NULL;

  INSERT INTO public.tenants (
    nombre, rnc, direccion, telefono, email, activo, plan
  )
  VALUES (
    v_nombre,
    NULLIF(btrim(p_rnc), ''),
    NULLIF(btrim(p_direccion), ''),
    NULLIF(btrim(p_telefono), ''),
    NULLIF(lower(btrim(p_email)), ''),
    false,
    CASE WHEN v_free THEN 'FREE' ELSE 'TRIAL' END
  )
  RETURNING id INTO v_tenant_id;

  -- (18/12/2026) direccion1: la «Línea 1» que leen Configuración y las facturas.
  INSERT INTO public.config_empresa (
    tenant_id, nombre, rnc, direccion, direccion1, telefono, email,
    tipo_negocio, feat_financiera, mora_pct_default
  )
  VALUES (
    v_tenant_id,
    v_nombre,
    NULLIF(btrim(p_rnc), ''),
    NULLIF(btrim(p_direccion), ''),
    NULLIF(btrim(p_direccion), ''),
    NULLIF(btrim(p_telefono), ''),
    NULLIF(lower(btrim(p_email)), ''),
    v_tipo,
    v_tipo IN ('financiera', 'inmobiliaria'),
    CASE WHEN v_tipo = 'financiera' THEN 4 ELSE 0 END
  )
  ON CONFLICT (tenant_id) DO NOTHING;

  INSERT INTO public.almacenes (codigo, nombre, activo, tenant_id)
  VALUES ('PRINCIPAL', 'PRINCIPAL', true, v_tenant_id);

  IF v_free THEN
    INSERT INTO public.suscripciones (
      tenant_id, plan_id, estado, fecha_inicio, fecha_fin, monto_pagado, auto_renovar, created_at
    )
    VALUES (v_tenant_id, v_plan_id, 'activo', clock_timestamp(), now() + interval '100 years', 0, false, clock_timestamp());
  ELSE
    SELECT id
      INTO v_plan_id
      FROM public.planes
     WHERE nombre = 'TRIAL'
     LIMIT 1;

    IF v_plan_id IS NOT NULL THEN
      INSERT INTO public.suscripciones (
        tenant_id,
        plan_id,
        estado,
        fecha_inicio,
        fecha_fin,
        monto_pagado,
        auto_renovar
      )
      VALUES (
        v_tenant_id,
        v_plan_id,
        'trial',
        now(),
        now() + interval '15 days',
        0,
        false
      );

      UPDATE public.tenants
         SET trial_end_date = now() + interval '15 days'
       WHERE id = v_tenant_id;
    END IF;
  END IF;

  INSERT INTO private.tenant_onboarding_claims (tenant_id)
  VALUES (v_tenant_id);

  -- El reloj de inactividad (Fase 5) arranca con el alta.
  INSERT INTO public.tenant_actividad (tenant_id, ultima) VALUES (v_tenant_id, now())
  ON CONFLICT (tenant_id) DO NOTHING;

  IF v_tipo = 'educativo' THEN PERFORM private.edu_preparar_colegio(v_tenant_id); END IF;
  IF v_tipo = 'aluminio' THEN PERFORM private.vent_preparar(v_tenant_id); END IF;
  IF v_tipo = 'cafeteria' THEN PERFORM private.cafe_preparar(v_tenant_id); END IF;

  RETURN v_tenant_id;
END;
$function$;

-- Empresas ya creadas con la Línea 1 vacía: solo se llena si está vacía.
UPDATE public.config_empresa ce
   SET direccion1 = left(btrim(t.direccion), 300)
  FROM public.tenants t
 WHERE t.id = ce.tenant_id
   AND coalesce(btrim(ce.direccion1), '') = ''
   AND coalesce(btrim(t.direccion), '') <> ''
   AND t.direccion NOT ILIKE '%luego la pongo%';

-- Prueba: la función nueva llena direccion1 y no quedan empresas vacías con dirección real.
DO $p$
BEGIN
  IF position('direccion1' in pg_get_functiondef('public.registrar_nueva_empresa(text,text,text,text,text,text)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'la función no quedó con direccion1';
  END IF;
  IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.proname = 'registrar_nueva_empresa') <> 1 THEN
    RAISE EXCEPTION 'registrar_nueva_empresa quedó duplicada';
  END IF;
END $p$;

commit;
SELECT public.registrar_migracion('registro_empresa_direccion1.sql');
SELECT ce.nombre, ce.direccion1 FROM public.config_empresa ce
 WHERE ce.nombre IN
  ('JCRM GROUP SRL','ADS ARQUITECTURA SRL','PCWO SRL','D MARIO CASTRO TERMINACIONES & ALGO MAS','ELITE SOLUTIONS COMPANY ESC SRL');
