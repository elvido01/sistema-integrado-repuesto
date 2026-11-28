-- =====================================================================
-- CHATS PRIVADOS: AJUSTES DE LA REVISIÓN (28/11/2026)
-- =====================================================================
-- • Las exclusiones POR NOMBRE del espejo ("whatsapp:name:papi-caminero-1")
--   también cuentan: _crm_slug_espejo arma la misma clave desde el nombre.
-- • _crm_chat_privado(tenant, telefono, nombre): una sola regla para el
--   webhook de Zernio y para _ia_conversacion_excluida.
-- • Agregar un privado BORRA su conversación de WhatsApp que ya estaba en el
--   Sales Hub (con sus mensajes y lo que Hermes aprendió de ella, en cascada).
-- • Agregar un número que ya estaba le pone el nombre nuevo.
-- =====================================================================

-- La clave por nombre que guardaba la extensión: minúsculas, todo lo que no
-- sea letra o número → guion ("Cuñao" → "cu-ao").
CREATE OR REPLACE FUNCTION public._crm_slug_espejo(p_nombre text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $$
  SELECT NULLIF(btrim(regexp_replace(lower(COALESCE(p_nombre, '')), '[^a-z0-9]+', '-', 'g'), '-'), '');
$$;

CREATE OR REPLACE FUNCTION public._crm_chat_privado(p_tenant uuid, p_telefono text, p_nombre text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.omni_chats_excluidos x
     WHERE x.tenant_id = p_tenant
       AND (
         (NULLIF(regexp_replace(COALESCE(p_telefono, ''), '\D', '', 'g'), '') IS NOT NULL
          AND x.clave = 'whatsapp:' || regexp_replace(p_telefono, '\D', '', 'g'))
         OR (public._crm_slug_espejo(p_nombre) IS NOT NULL
          AND x.clave = 'whatsapp:name:' || public._crm_slug_espejo(p_nombre))
       )
  );
$$;
REVOKE EXECUTE ON FUNCTION public._crm_chat_privado(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._crm_chat_privado(uuid, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public._ia_conversacion_excluida(p_conv uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.sales_conversations c
    JOIN public.ia_contactos_excluidos e ON e.tenant_id = c.tenant_id
    WHERE c.id = p_conv
      AND (
        COALESCE(c.customer_name, '')  ILIKE '%' || e.patron || '%'
        OR COALESCE(c.customer_phone, '') ILIKE '%' || e.patron || '%'
        OR COALESCE(c.customer_external_id, '') ILIKE '%' || e.patron || '%'
      )
  )
  -- (28/11/2026) La lista 'No copiar': por la clave con que entró, por el
  -- teléfono o por el nombre (clave whatsapp:name:… del espejo).
  OR EXISTS (
    SELECT 1 FROM public.sales_conversations c
     WHERE c.id = p_conv
       AND (EXISTS (SELECT 1 FROM public.omni_chats_excluidos x
                     WHERE x.tenant_id = c.tenant_id AND x.clave = c.external_conversation_id)
            OR public._crm_chat_privado(c.tenant_id,
                 COALESCE(NULLIF(c.customer_phone, ''),
                          CASE WHEN c.platform = 'whatsapp' AND c.customer_external_id ~ '^[0-9]{8,15}$' THEN c.customer_external_id END),
                 c.customer_name))
  );
$function$;

CREATE OR REPLACE FUNCTION public.crm_chat_privado_agregar(p_nombre text, p_telefono text)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_tenant uuid := public.get_user_tenant();
  v_tel text := regexp_replace(COALESCE(p_telefono, ''), '\D', '', 'g');
  v_nombre text := NULLIF(btrim(COALESCE(p_nombre, '')), '');
  v_admin boolean;
  v_borradas int := 0;
BEGIN
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'Sin empresa activa'; END IF;
  SELECT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.tenant_id = v_tenant AND p.role IN ('owner', 'admin'))
      OR EXISTS (SELECT 1 FROM public.usuarios_empresas ue WHERE ue.user_id = auth.uid() AND ue.tenant_id = v_tenant AND ue.rol IN ('owner', 'admin'))
      OR public.is_superadmin()
    INTO v_admin;
  IF NOT v_admin THEN RAISE EXCEPTION 'Solo el dueño o un administrador maneja los chats privados'; END IF;
  IF length(v_tel) = 10 THEN v_tel := '1' || v_tel; END IF;  -- 809/829/849 sin el 1
  IF length(v_tel) < 11 OR length(v_tel) > 15 THEN RAISE EXCEPTION 'Teléfono inválido: escribe los 10 dígitos (ej. 8095551234)'; END IF;

  UPDATE public.omni_chats_excluidos SET nombre = COALESCE(v_nombre, nombre)
   WHERE tenant_id = v_tenant AND clave = 'whatsapp:' || v_tel;
  IF NOT FOUND THEN
    INSERT INTO public.omni_chats_excluidos (tenant_id, created_by, clave, nombre)
    VALUES (v_tenant, auth.uid(), 'whatsapp:' || v_tel, v_nombre);
  END IF;

  -- Lo que ya había entrado de ese número sale del Sales Hub (mensajes y
  -- aprendizaje de Hermes se van en cascada).
  DELETE FROM public.sales_conversations c
   WHERE c.tenant_id = v_tenant AND c.platform = 'whatsapp'
     AND (regexp_replace(COALESCE(c.customer_phone, ''), '\D', '', 'g') = v_tel
          OR c.customer_external_id = v_tel
          OR c.external_conversation_id = 'whatsapp:' || v_tel
          OR c.external_conversation_id LIKE 'whatsapp:%:' || v_tel);
  GET DIAGNOSTICS v_borradas = ROW_COUNT;

  RETURN json_build_object('ok', true, 'clave', 'whatsapp:' || v_tel, 'conversaciones_borradas', v_borradas);
END $$;
REVOKE EXECUTE ON FUNCTION public.crm_chat_privado_agregar(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_chat_privado_agregar(text, text) TO authenticated;

-- PRUEBA (se deshace): la clave por nombre cuenta; agregar borra lo que había.
DO $prueba$
DECLARE v_t uuid := '00000000-0000-0000-0000-000000000001'; v_c uuid; r json;
BEGIN
  IF public._crm_slug_espejo('Heidy Edwin Del Castillo Cuñao') <> 'heidy-edwin-del-castillo-cu-ao' THEN RAISE EXCEPTION 'slug distinto'; END IF;
  IF NOT public._crm_chat_privado(v_t, NULL, 'Papi Caminero 1') THEN RAISE EXCEPTION 'por nombre no cuenta'; END IF;
  INSERT INTO public.sales_conversations (tenant_id, platform, external_conversation_id, customer_name, customer_phone, status, bot_enabled, metadata)
  VALUES (v_t, 'whatsapp', 'whatsapp:753223645498941:18090001111', 'PRUEBA PRIVADO', '+18090001111', 'nuevo', false, '{"source":"zernio"}') RETURNING id INTO v_c;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', (SELECT id FROM auth.users WHERE email = 'elvidocaminero@gmail.com'), 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', (SELECT id::text FROM auth.users WHERE email = 'elvidocaminero@gmail.com'), true);
  r := public.crm_chat_privado_agregar('Prueba', '8090001111');
  IF (r->>'conversaciones_borradas')::int <> 1 OR EXISTS (SELECT 1 FROM public.sales_conversations WHERE id = v_c) THEN RAISE EXCEPTION 'no borró: %', r; END IF;
  RAISE EXCEPTION 'PRUEBA_OK';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'PRUEBA_OK' THEN RAISE; END IF;
END $prueba$;

SELECT public.registrar_migracion('crm_chats_privados_ajustes.sql');
