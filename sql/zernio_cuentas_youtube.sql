-- ============================================================
-- Publicar TikTok y YouTube por Zernio (16/12/2026)
-- ------------------------------------------------------------
-- Pedido del dueño: TikTok y YouTube se publican por Zernio (TikTok directo
-- y público, YouTube público, sin la auditoría de cada red). TikTok ya está
-- ligada; para YouTube se conecta el canal en Zernio y se liga aquí.
--
-- 1. zernio_cuentas acepta 'youtube'. YouTube NO tiene mensajes: lo que lee
--    zernio_cuentas para mensajes se limita a sus redes (punto 3).
-- 2. promo_zernio_resultado: lo que Zernio contesta DESPUÉS (salió con su id
--    y enlace, o falló) entra por el TRABAJO (external_results), igual que
--    promo_reportar. Así el disparador lo copia al destino y, para YouTube,
--    crea el social_posts que se mide. Escribir solo el destino no sirve:
--    la sincronía del trabajo lo devolvía a "publicado".
-- 3. omni_avisos_ventana_tomar y crm_agente_estado: solo redes de mensajes.
-- ============================================================

ALTER TABLE public.zernio_cuentas DROP CONSTRAINT IF EXISTS zernio_cuentas_platform_check;
ALTER TABLE public.zernio_cuentas ADD CONSTRAINT zernio_cuentas_platform_check
  CHECK (platform = ANY (ARRAY['instagram'::text, 'facebook'::text, 'whatsapp'::text, 'tiktok'::text, 'youtube'::text]));

CREATE OR REPLACE FUNCTION public.promo_zernio_resultado(
  p_target_id uuid, p_estado text, p_post_id text DEFAULT NULL, p_url text DEFAULT NULL, p_error text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
declare
  v_t      record;
  v_lista  jsonb;
  v_total  int;
  v_pub    int;
  v_fal    int;
begin
  select * into v_t from public.hermes_publication_targets where id = p_target_id;
  if v_t.id is null then return jsonb_build_object('ok', false, 'motivo', 'no_existe'); end if;
  perform 1 from public.hermes_publication_jobs where id = v_t.job_id for update;
  select coalesce(external_results -> 'platforms', '[]'::jsonb) into v_lista
    from public.hermes_publication_jobs where id = v_t.job_id;

  if not exists (select 1 from jsonb_array_elements(v_lista) e
                  where e ->> 'platform' = v_t.platform and e ->> 'placement' = v_t.placement) then
    return jsonb_build_object('ok', false, 'motivo', 'sin_resultado');
  end if;

  if p_estado = 'failed' then
    v_lista := (select jsonb_agg(case when e ->> 'platform' = v_t.platform and e ->> 'placement' = v_t.placement
                   then e || jsonb_build_object('status', 'failed', 'error', coalesce(p_error, 'Zernio: falló'), 'published_at', null)
                   else e end)
                  from jsonb_array_elements(v_lista) e);
    -- El destino se pasa a fallido aquí: la sincronía no baja un "published".
    update public.hermes_publication_targets
       set status = 'failed', privacidad = null, error_message = coalesce(p_error, 'Zernio: falló'), updated_at = now()
     where id = v_t.id;
    select count(*) into v_total from public.hermes_publication_targets
     where job_id = v_t.job_id and bloqueo_motivo is null;
    select count(*) filter (where e ->> 'status' = 'published'),
           count(*) filter (where e ->> 'status' = 'failed')
      into v_pub, v_fal from jsonb_array_elements(v_lista) e;
    update public.hermes_publication_jobs
       set external_results = jsonb_set(coalesce(external_results, '{}'::jsonb), '{platforms}', v_lista),
           status = case when v_pub = 0 then 'failed' else 'partially_published' end,
           completed_at = null,
           error_message = (select string_agg((e ->> 'platform') || ' ' || (e ->> 'placement') || ': '
                                              || coalesce(e ->> 'error', 'sin detalle'), ' | ')
                              from jsonb_array_elements(v_lista) e where e ->> 'status' = 'failed'),
           updated_at = now()
     where id = v_t.job_id;
    return jsonb_build_object('ok', true, 'estado', 'failed');
  end if;

  -- Salió: id y enlace solo se LLENAN si faltaban (nunca se reescriben).
  v_lista := (select jsonb_agg(case when e ->> 'platform' = v_t.platform and e ->> 'placement' = v_t.placement
                 then e || jsonb_strip_nulls(jsonb_build_object(
                        'platform_post_id', coalesce(nullif(e ->> 'platform_post_id', ''), p_post_id),
                        'platform_post_url', coalesce(nullif(e ->> 'platform_post_url', ''), p_url)))
                 else e end)
                from jsonb_array_elements(v_lista) e);
  update public.hermes_publication_jobs
     set external_results = jsonb_set(coalesce(external_results, '{}'::jsonb), '{platforms}', v_lista),
         updated_at = now()
   where id = v_t.job_id;
  return jsonb_build_object('ok', true, 'estado', 'published');
end;
$$;

REVOKE ALL ON FUNCTION public.promo_zernio_resultado(uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.promo_zernio_resultado(uuid, text, text, text, text) TO service_role;

-- 3. Solo redes de mensajes (se cambia el texto exacto; si no está, se avisa).
DO $$
DECLARE
  d text;
BEGIN
  d := pg_get_functiondef('public.omni_avisos_ventana_tomar'::regproc);
  IF position('FROM public.zernio_cuentas WHERE activo)' in d) > 0 THEN
    EXECUTE replace(d, 'FROM public.zernio_cuentas WHERE activo)',
                    'FROM public.zernio_cuentas WHERE activo AND platform IN (''instagram'', ''facebook''))');
  ELSIF position('platform IN (''instagram'', ''facebook''))' in d) = 0 THEN
    RAISE EXCEPTION 'omni_avisos_ventana_tomar cambió: revisar a mano';
  END IF;

  d := pg_get_functiondef('public.crm_agente_estado'::regproc);
  IF position('WHERE z.tenant_id = c.tenant_id AND z.activo)' in d) > 0 THEN
    EXECUTE replace(d, 'WHERE z.tenant_id = c.tenant_id AND z.activo)',
                    'WHERE z.tenant_id = c.tenant_id AND z.activo AND z.platform <> ''youtube'')');
  ELSIF position('z.platform <> ''youtube''' in d) = 0 THEN
    RAISE EXCEPTION 'crm_agente_estado cambió: revisar a mano';
  END IF;
END $$;

SELECT public.registrar_migracion('zernio_cuentas_youtube.sql');
