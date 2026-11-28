-- =====================================================================
-- Avisos en la app con el cliente para contestarle (28/11/2026)
-- ---------------------------------------------------------------------
-- El dueño: "llega la notificación al móvil, abro la app y no la veo en
-- ningún lado (la queja del cliente, que atienda por WhatsApp). Debería
-- haber un módulo donde la vea y me mande al WhatsApp para responderle."
--
-- 1) notificaciones.conversation_id: el aviso sabe de qué conversación es.
-- 2) crm_agente_avisar lo llena (y los avisos viejos del agente se
--    enganchan con su acción 'escalo' más cercana en el tiempo).
-- 3) app_mis_avisos(): los avisos de la persona en la empresa activa, con
--    la red, el nombre y el teléfono del cliente (solo si la conversación
--    es de la misma empresa).
-- El push ya manda origen='notificacion': la app abre /avisos al tocarlo.
-- =====================================================================
BEGIN;

ALTER TABLE public.notificaciones
  ADD COLUMN IF NOT EXISTS conversation_id uuid REFERENCES public.sales_conversations(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS notificaciones_user_creado_idx ON public.notificaciones (user_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.crm_agente_avisar(p_conversation_id uuid, p_titulo text, p_mensaje text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid;
BEGIN
  SELECT tenant_id INTO v_tenant FROM public.sales_conversations WHERE id = p_conversation_id;
  IF v_tenant IS NULL THEN RETURN; END IF;
  INSERT INTO public.notificaciones (tenant_id, user_id, tipo, titulo, mensaje, conversation_id)
  SELECT v_tenant, u.user_id, 'crm_agente', left(p_titulo, 120), left(p_mensaje, 500), p_conversation_id
    FROM (SELECT p.id AS user_id FROM public.profiles p WHERE p.tenant_id = v_tenant AND p.role IN ('owner', 'admin')
          UNION
          SELECT ue.user_id FROM public.usuarios_empresas ue WHERE ue.tenant_id = v_tenant AND ue.rol IN ('owner', 'admin')) u
   WHERE NOT EXISTS (SELECT 1 FROM public.notificaciones n
                      WHERE n.user_id = u.user_id AND n.tenant_id = v_tenant AND n.tipo = 'crm_agente'
                        AND n.titulo = left(p_titulo, 120) AND n.mensaje = left(p_mensaje, 500)
                        AND n.created_at > now() - interval '2 hours');
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING '[crm_agente_avisar] %', SQLERRM;
END $function$;

-- Avisos viejos del agente: su acción 'escalo' de la misma empresa a menos de 2 min.
UPDATE public.notificaciones n
   SET conversation_id = (
     SELECT a.conversation_id FROM public.crm_agente_acciones a
      WHERE a.tenant_id = n.tenant_id AND a.decision = 'escalo'
        AND abs(extract(epoch FROM a.created_at - n.created_at)) < 120
      ORDER BY abs(extract(epoch FROM a.created_at - n.created_at)) LIMIT 1)
 WHERE n.tipo = 'crm_agente' AND n.conversation_id IS NULL;

-- Solo LEE (STABLE): marcar visto va por UPDATE directo (RLS: el suyo).
CREATE OR REPLACE FUNCTION public.app_mis_avisos(p_limite integer DEFAULT 60)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(jsonb_agg(x ORDER BY x.created_at DESC), '[]'::jsonb)
    FROM (
      SELECT n.id, n.tipo, n.titulo, n.mensaje, n.created_at, n.visto_at, n.conversation_id,
             c.platform, c.customer_name, c.customer_phone, c.customer_external_id
        FROM public.notificaciones n
        LEFT JOIN public.sales_conversations c ON c.id = n.conversation_id AND c.tenant_id = n.tenant_id
       WHERE n.user_id = auth.uid()
         AND (n.tenant_id IS NULL OR n.tenant_id = public.get_user_tenant())
       ORDER BY n.created_at DESC
       LIMIT LEAST(GREATEST(COALESCE(p_limite, 60), 1), 200)
    ) x;
$function$;
REVOKE ALL ON FUNCTION public.app_mis_avisos(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_mis_avisos(integer) TO authenticated;

-- Prueba: la función corre y los avisos del agente quedaron enganchados.
DO $$
DECLARE v_sin int;
BEGIN
  PERFORM public.app_mis_avisos(5);
  SELECT count(*) INTO v_sin FROM public.notificaciones WHERE tipo = 'crm_agente' AND conversation_id IS NULL;
  RAISE NOTICE 'avisos del agente sin conversación: %', v_sin;
END $$;

SELECT public.registrar_migracion('avisos_app_conversacion.sql');
COMMIT;
