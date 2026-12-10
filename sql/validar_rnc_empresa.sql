-- =====================================================================
-- Validar el RNC de la empresa (10/12/2026)
-- ---------------------------------------------------------------------
-- VILLAPOLONIATRAVEL tenía 13406335 (8 dígitos, faltaba un 1) en el Perfil
-- y en la Configuración DGII; la DGII rechazó la certificación ("RNCEmisor
-- ... Pattern constraint failed"). Corrigieron el Perfil y siguió fallando
-- porque la Configuración DGII guarda su propio RNC emisor.
--
-- 1. public.rnc_problema(texto) → NULL si sirve, o el porqué en palabras:
--      - tiene que tener 9 dígitos (RNC) u 11 (cédula);
--      - dígito verificador (RNC: pesos 7,9,8,6,5,4,3,2 módulo 11; cédula:
--        Luhn) — probado contra el listado DGII: fallan 5 de 505,437 RNC y
--        33 de 292,521 cédulas, así que si NO cuadra pero está en el listado
--        (dgii_contribuyentes) se acepta; si no cuadra y no está, se rechaza.
-- 2. config_empresa y tenants: no se guarda un RNC con problema.
-- 3. integraciones_fiscales (Configuración DGII): igual, dentro del trigger
--    que ya pone la razón social del registro.
-- 4. Cambiar el RNC del Perfil (config_empresa) lo pasa también a la
--    Configuración DGII de esa empresa (pasando por su validación).
-- Solo se valida cuando el RNC CAMBIA: guardar otra cosa no se frena.
-- =====================================================================

CREATE OR REPLACE FUNCTION public.rnc_problema(p_rnc text)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v text := regexp_replace(COALESCE(p_rnc, ''), '\D', '', 'g');
  s int := 0;
  p int;
  dv int;
  pesos int[] := ARRAY[7,9,8,6,5,4,3,2];
BEGIN
  IF btrim(COALESCE(p_rnc, '')) = '' THEN RETURN NULL; END IF;
  IF length(v) NOT IN (9, 11) THEN
    RETURN format('El RNC %s tiene %s dígitos: un RNC lleva 9 y una cédula 11. Revise que no falte ni sobre ningún número.',
                  btrim(p_rnc), length(v));
  END IF;
  IF length(v) = 9 THEN
    FOR i IN 1..8 LOOP s := s + substr(v, i, 1)::int * pesos[i]; END LOOP;
    s := s % 11;
    dv := CASE s WHEN 0 THEN 2 WHEN 1 THEN 1 ELSE 11 - s END;
  ELSE
    FOR i IN 1..10 LOOP
      p := substr(v, i, 1)::int * CASE WHEN i % 2 = 1 THEN 1 ELSE 2 END;
      s := s + CASE WHEN p > 9 THEN p / 10 + p % 10 ELSE p END;
    END LOOP;
    dv := (10 - s % 10) % 10;
  END IF;
  IF right(v, 1)::int <> dv
     AND NOT EXISTS (SELECT 1 FROM public.dgii_contribuyentes d WHERE d.rnc = v) THEN
    RETURN format('El %s %s no es válido (el último dígito no cuadra) y no aparece en el listado de la DGII. Revise que esté bien escrito.',
                  CASE WHEN length(v) = 9 THEN 'RNC' ELSE 'número de cédula' END, btrim(p_rnc));
  END IF;
  RETURN NULL;
END;
$$;

-- Perfil de empresa (config_empresa y tenants)
CREATE OR REPLACE FUNCTION private.validar_rnc_empresa()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE v_problema text;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.rnc IS NOT DISTINCT FROM OLD.rnc THEN RETURN NEW; END IF;
  v_problema := public.rnc_problema(NEW.rnc);
  IF v_problema IS NOT NULL THEN
    RAISE EXCEPTION '%', v_problema USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validar_rnc_empresa ON public.config_empresa;
CREATE TRIGGER trg_validar_rnc_empresa
  BEFORE INSERT OR UPDATE OF rnc ON public.config_empresa
  FOR EACH ROW EXECUTE FUNCTION private.validar_rnc_empresa();

DROP TRIGGER IF EXISTS trg_validar_rnc_empresa ON public.tenants;
CREATE TRIGGER trg_validar_rnc_empresa
  BEFORE INSERT OR UPDATE OF rnc ON public.tenants
  FOR EACH ROW EXECUTE FUNCTION private.validar_rnc_empresa();

-- El RNC nuevo del Perfil pasa a la Configuración DGII (si la empresa la tiene
-- y estaba distinta). El trigger de integraciones_fiscales lo valida y pone la
-- razón social del registro.
CREATE OR REPLACE FUNCTION private.rnc_perfil_a_config_dgii()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE v text := regexp_replace(COALESCE(NEW.rnc, ''), '\D', '', 'g');
BEGIN
  IF v = '' OR NEW.rnc IS NOT DISTINCT FROM OLD.rnc THEN RETURN NEW; END IF;
  UPDATE public.integraciones_fiscales i
     SET config = i.config || jsonb_build_object('rnc_emisor', v),
         updated_at = now()
   WHERE i.tenant_id = NEW.tenant_id
     AND i.config IS NOT NULL
     AND regexp_replace(COALESCE(i.config->>'rnc_emisor', ''), '\D', '', 'g') <> v;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_rnc_perfil_a_config_dgii ON public.config_empresa;
CREATE TRIGGER trg_rnc_perfil_a_config_dgii
  AFTER UPDATE OF rnc ON public.config_empresa
  FOR EACH ROW EXECUTE FUNCTION private.rnc_perfil_a_config_dgii();

-- Configuración DGII: la función de la razón social del registro (definición
-- tomada de PRODUCCIÓN el 10/12/2026) + validación del RNC al cambiar.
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
BEGIN
  IF NEW.config IS NULL OR v_rnc = '' THEN RETURN NEW; END IF;

  -- (10/12/2026) RNC emisor mal escrito = la DGII rechaza todo el XML.
  IF TG_OP = 'INSERT'
     OR v_rnc IS DISTINCT FROM regexp_replace(COALESCE(OLD.config->>'rnc_emisor', ''), '\D', '', 'g') THEN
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

GRANT EXECUTE ON FUNCTION public.rnc_problema(text) TO authenticated;

SELECT registrar_migracion('validar_rnc_empresa.sql');

-- Pruebas (no cambian nada): lo que dice cada caso.
SELECT jsonb_build_object(
  'villa_8_digitos', public.rnc_problema('13406335'),
  'villa_bien',      public.rnc_problema('131406335'),
  'villa_digito_mal', public.rnc_problema('131406336'),
  'morla_cedula',    public.rnc_problema('028-0099156-0'),
  'excepcion_listado', public.rnc_problema('101581601'),
  'vacio',           public.rnc_problema(''),
  'empresas_hoy_con_problema', (SELECT count(*) FROM config_empresa WHERE public.rnc_problema(rnc) IS NOT NULL),
  'config_dgii_hoy_con_problema', (SELECT count(*) FROM integraciones_fiscales WHERE public.rnc_problema(config->>'rnc_emisor') IS NOT NULL),
  'tenants_hoy_con_problema', (SELECT count(*) FROM tenants WHERE public.rnc_problema(rnc) IS NOT NULL)
) r;
