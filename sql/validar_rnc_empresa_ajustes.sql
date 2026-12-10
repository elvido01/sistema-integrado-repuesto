-- =====================================================================
-- Validar el RNC de la empresa — ajustes de la revisión (10/12/2026)
-- ---------------------------------------------------------------------
-- 1. Configuración del Sistema e Integración Fiscal guardan con UPSERT: para
--    Postgres el BEFORE trigger corre como INSERT aunque la fila exista, así
--    que se validaba un RNC que nadie tocó. Ahora en INSERT se mira si ya hay
--    fila con ese mismo RNC (solo dígitos) y en UPDATE se comparan dígitos.
-- 2. La sincronía Perfil → Configuración DGII solo toca dgii_directo y solo
--    si NO está en producción (allí el certificado, las secuencias y la
--    autorización son del RNC viejo: cambiarlo a escondidas haría rechazar
--    todo). En producción el cambio de RNC se hace a propósito.
-- 3. También se valida al pasar una fila a dgii_directo.
-- 4. rnc_problema también para anon (registro de empresa nueva, paso 1).
-- =====================================================================

CREATE OR REPLACE FUNCTION private.validar_rnc_empresa()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_problema text;
  v_nuevo text := regexp_replace(COALESCE(NEW.rnc, ''), '\D', '', 'g');
  v_ya boolean := false;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF v_nuevo = regexp_replace(COALESCE(OLD.rnc, ''), '\D', '', 'g') THEN RETURN NEW; END IF;
  ELSE
    -- INSERT de un UPSERT sobre una fila que ya existe con el mismo RNC.
    IF TG_TABLE_NAME = 'config_empresa' THEN
      SELECT EXISTS (SELECT 1 FROM public.config_empresa c
                      WHERE c.tenant_id = NEW.tenant_id
                        AND regexp_replace(COALESCE(c.rnc, ''), '\D', '', 'g') = v_nuevo) INTO v_ya;
    ELSIF TG_TABLE_NAME = 'tenants' THEN
      SELECT EXISTS (SELECT 1 FROM public.tenants t
                      WHERE t.id = NEW.id
                        AND regexp_replace(COALESCE(t.rnc, ''), '\D', '', 'g') = v_nuevo) INTO v_ya;
    END IF;
    IF v_ya THEN RETURN NEW; END IF;
  END IF;
  v_problema := public.rnc_problema(NEW.rnc);
  IF v_problema IS NOT NULL THEN
    RAISE EXCEPTION '%', v_problema USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.rnc_perfil_a_config_dgii()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE v text := regexp_replace(COALESCE(NEW.rnc, ''), '\D', '', 'g');
BEGIN
  IF v = '' OR v = regexp_replace(COALESCE(OLD.rnc, ''), '\D', '', 'g') THEN RETURN NEW; END IF;
  UPDATE public.integraciones_fiscales i
     SET config = i.config || jsonb_build_object('rnc_emisor', v),
         updated_at = now()
   WHERE i.tenant_id = NEW.tenant_id
     AND i.proveedor = 'dgii_directo'
     AND COALESCE(i.modo, '') <> 'produccion'
     AND i.config IS NOT NULL
     AND regexp_replace(COALESCE(i.config->>'rnc_emisor', ''), '\D', '', 'g') <> v;
  RETURN NEW;
END;
$$;

-- Configuración DGII: definición de PRODUCCIÓN (validar_rnc_empresa.sql del
-- mismo día) con la condición de "cambió" corregida.
CREATE OR REPLACE FUNCTION private.dgii_emisor_razon_del_registro()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_rnc text := regexp_replace(COALESCE(NEW.config->>'rnc_emisor', ''), '\D', '', 'g');
  v_reg public.dgii_contribuyentes%ROWTYPE;
  v_escrito text := btrim(COALESCE(NEW.config->>'nombre_emisor', ''));
  v_razon text;
  v_problema text;
  v_cambio boolean;
BEGIN
  IF NEW.config IS NULL OR v_rnc = '' THEN RETURN NEW; END IF;

  -- (10/12/2026) RNC emisor mal escrito = la DGII rechaza todo el XML. Solo
  -- si el RNC cambia (o la fila pasa a dgii_directo); un UPSERT con el mismo
  -- RNC llega como INSERT y no cuenta como cambio.
  IF TG_OP = 'INSERT' THEN
    v_cambio := NOT EXISTS (
      SELECT 1 FROM public.integraciones_fiscales i
       WHERE i.tenant_id = NEW.tenant_id
         AND i.proveedor = NEW.proveedor
         AND regexp_replace(COALESCE(i.config->>'rnc_emisor', ''), '\D', '', 'g') = v_rnc);
  ELSE
    v_cambio := v_rnc IS DISTINCT FROM regexp_replace(COALESCE(OLD.config->>'rnc_emisor', ''), '\D', '', 'g')
                OR OLD.proveedor IS DISTINCT FROM NEW.proveedor;
  END IF;
  IF v_cambio THEN
    v_problema := public.rnc_problema(NEW.config->>'rnc_emisor');
    IF v_problema IS NOT NULL THEN
      RAISE EXCEPTION 'Configuración DGII: %', v_problema USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  NEW.config := NEW.config || jsonb_build_object('tipo_persona',
    CASE WHEN length(v_rnc) = 11 THEN 'fisica' ELSE 'juridica' END);

  -- Nombre puesto por soporte (la DGII lo cambió y el listado está viejo):
  -- gana siempre, también sobre lo que mande el formulario.
  IF btrim(COALESCE(NEW.config->>'razon_social_manual', '')) <> '' THEN
    NEW.config := NEW.config || jsonb_build_object('nombre_emisor', btrim(NEW.config->>'razon_social_manual'),
                                                   'razon_social_registro_dgii', false);
    RETURN NEW;
  END IF;

  SELECT * INTO v_reg FROM public.dgii_contribuyentes d WHERE d.rnc = v_rnc;
  v_razon := btrim(COALESCE(v_reg.razon_social, ''));
  IF NOT FOUND OR v_razon = '' THEN
    NEW.config := NEW.config || jsonb_build_object('razon_social_registro_dgii', false);
    RETURN NEW;
  END IF;

  IF v_escrito <> '' AND upper(regexp_replace(v_escrito, '\s+', ' ', 'g')) <> upper(regexp_replace(v_razon, '\s+', ' ', 'g'))
     AND btrim(COALESCE(NEW.config->>'nombre_comercial', '')) = '' THEN
    NEW.config := NEW.config || jsonb_build_object('nombre_comercial', v_escrito);
  END IF;

  NEW.config := NEW.config || jsonb_build_object('nombre_emisor', v_razon, 'razon_social_registro_dgii', true);
  RETURN NEW;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.rnc_problema(text) TO anon, authenticated;

SELECT registrar_migracion('validar_rnc_empresa_ajustes.sql');
