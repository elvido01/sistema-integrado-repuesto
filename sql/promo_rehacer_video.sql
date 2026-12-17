-- ============================================================
-- Rehacer el video vertical de un destino fallido y reintentar (16/12/2026)
-- ------------------------------------------------------------
-- El video de 8 s se grababa en tiempo real (MediaRecorder) y en una PC
-- ocupada salía a ~14 cuadros por segundo; TikTok por Zernio lo rechaza
-- ("frame rate between 23-60 FPS"). Ya se arma a 30 fijos, pero las
-- promociones viejas guardan el video malo: reintentar fallaría igual.
-- La pantalla rehace el video en el navegador, lo sube y llama esto:
-- cambia channel_config.video de ESE trabajo y lo reintenta.
-- Solo administradores de la empresa (promo_tenant_admin), solo TikTok o
-- YouTube fallidos sin publicar, y solo un video de promos/ de nuestro storage.
-- ============================================================

CREATE OR REPLACE FUNCTION public.promo_rehacer_video(p_target_id uuid, p_video text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
declare
  v_tenant uuid;
  v_t record;
  v_bundle uuid;
  v_n int;
begin
  v_tenant := public.promo_tenant_admin();
  if p_video is null or p_video not like 'https://zdvxowpuklbypweyqqki.supabase.co/storage/v1/object/public/ai-marketing/promos/%' then
    raise exception 'El video tiene que ser uno de promos/ de MotoFlow.';
  end if;
  select t.* into v_t from public.hermes_publication_targets t
   where t.id = p_target_id and t.tenant_id = v_tenant;
  if v_t.id is null then raise exception 'Ese destino no es de esta empresa.'; end if;
  if v_t.platform not in ('tiktok', 'youtube') or v_t.status <> 'failed'
     or v_t.external_post_id is not null or v_t.external_url is not null then
    raise exception 'Solo se rehace el video de un TikTok o YouTube que falló sin publicarse.';
  end if;

  update public.hermes_publication_jobs
     set channel_config = jsonb_set(coalesce(channel_config, '{}'::jsonb), '{video}', to_jsonb(p_video)),
         updated_at = now()
   where id = v_t.job_id and tenant_id = v_tenant
  returning publication_bundle_id into v_bundle;
  get diagnostics v_n = row_count;
  if v_n <> 1 then raise exception 'No se cambió el video (% filas).', v_n; end if;

  return public.promo_reintentar(v_bundle, p_target_id) || jsonb_build_object('video', p_video);
end;
$$;

REVOKE ALL ON FUNCTION public.promo_rehacer_video(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.promo_rehacer_video(uuid, text) TO authenticated, service_role;

SELECT public.registrar_migracion('promo_rehacer_video.sql');
