-- =====================================================================
-- SALES HUB: EL NOMBRE GUARDADO EN EL CELULAR
-- =====================================================================
-- (30/12/2026) WhatsApp (por Zernio) solo entrega el nombre que cada cliente
-- se puso en su perfil («Viviana Suarez», «.»); el del teléfono de la tienda
-- («Cristina Seguro») no llega. La extensión sí lo ve en WhatsApp Web y lo
-- manda aquí.
--   · Solo se guarda el nombre de números que YA tienen un chat de WhatsApp en
--     la empresa: la agenda personal no se copia.
--   · Los chats «No copiar» (omni_chats_excluidos) se saltan.
--   · Va aparte de sales_conversations.customer_name a propósito: el agente,
--     la privacidad y los clasificadores siguen usando lo de siempre.
--   · origen 'manual' = lo escribió una persona con el lápiz del Sales Hub: la
--     extensión no lo pisa.
-- Reversa: sql/crm_agenda_telefono_revertir.sql
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.crm_agenda_telefono (
  tenant_id   uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  telefono    text NOT NULL CHECK (telefono ~ '^\d{10}$'), -- últimos 10 dígitos
  nombre      text NOT NULL CHECK (length(nombre) BETWEEN 1 AND 120),
  origen      text NOT NULL DEFAULT 'celular' CHECK (origen IN ('celular', 'manual')),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, telefono)
);
ALTER TABLE public.crm_agenda_telefono ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS crm_agenda_telefono_ver ON public.crm_agenda_telefono;
CREATE POLICY crm_agenda_telefono_ver ON public.crm_agenda_telefono
  FOR SELECT TO authenticated USING (tenant_id = public.get_user_tenant());
REVOKE ALL ON public.crm_agenda_telefono FROM anon, authenticated;
GRANT SELECT ON public.crm_agenda_telefono TO authenticated;

-- p_contactos: [{telefono, nombre}]
CREATE OR REPLACE FUNCTION public.crm_agenda_registrar(p_contactos jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_tenant uuid := public.get_user_tenant();
  v_n int := 0;
BEGIN
  IF v_tenant IS NULL OR auth.uid() IS NULL THEN RETURN jsonb_build_object('ok', false); END IF;
  IF p_contactos IS NULL OR jsonb_typeof(p_contactos) <> 'array' THEN RETURN jsonb_build_object('ok', false); END IF;

  INSERT INTO public.crm_agenda_telefono AS a (tenant_id, telefono, nombre)
  SELECT DISTINCT ON (x.tel) v_tenant, x.tel, x.nombre
    FROM (SELECT right(regexp_replace(coalesce(r.telefono, ''), '\D', '', 'g'), 10) tel,
                 left(btrim(r.nombre), 120) nombre
            FROM jsonb_to_recordset(p_contactos) AS r(telefono text, nombre text)
           LIMIT 2000) x
   WHERE x.tel ~ '^\d{10}$' AND x.nombre <> ''
     AND EXISTS (SELECT 1 FROM public.sales_conversations s
                  WHERE s.tenant_id = v_tenant AND s.platform = 'whatsapp'
                    AND right(regexp_replace(coalesce(s.customer_phone, ''), '\D', '', 'g'), 10) = x.tel)
     AND NOT EXISTS (SELECT 1 FROM public.omni_chats_excluidos e
                      WHERE e.tenant_id = v_tenant
                        AND e.clave IN ('whatsapp:' || x.tel, 'whatsapp:1' || x.tel))
   ORDER BY x.tel, x.nombre
  ON CONFLICT (tenant_id, telefono) DO UPDATE
     SET nombre = EXCLUDED.nombre, updated_at = now()
   WHERE a.origen = 'celular' AND a.nombre IS DISTINCT FROM EXCLUDED.nombre;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN jsonb_build_object('ok', true, 'guardados', v_n);
END
$fn$;

-- El lápiz del Sales Hub: ese nombre manda sobre el del celular.
CREATE OR REPLACE FUNCTION public.crm_agenda_nombrar(p_telefono text, p_nombre text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_tenant uuid := public.get_user_tenant();
  v_tel text := right(regexp_replace(coalesce(p_telefono, ''), '\D', '', 'g'), 10);
BEGIN
  IF v_tenant IS NULL OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Sin sesión.'; END IF;
  IF v_tel !~ '^\d{10}$' OR btrim(coalesce(p_nombre, '')) = '' THEN RETURN; END IF;
  INSERT INTO public.crm_agenda_telefono (tenant_id, telefono, nombre, origen)
  VALUES (v_tenant, v_tel, left(btrim(p_nombre), 120), 'manual')
  ON CONFLICT (tenant_id, telefono) DO UPDATE
     SET nombre = EXCLUDED.nombre, origen = 'manual', updated_at = now();
END
$fn$;

REVOKE ALL ON FUNCTION public.crm_agenda_registrar(jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.crm_agenda_nombrar(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_agenda_registrar(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.crm_agenda_nombrar(text, text) TO authenticated;

SELECT public.registrar_migracion('crm_agenda_telefono.sql');
