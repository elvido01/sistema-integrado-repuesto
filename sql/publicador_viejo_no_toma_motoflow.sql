-- 01/12/2026: el publicador viejo de Hermes (hermes-publication-worker-v1) le quitaba trabajos
-- al de MotoFlow: el supervisor los pasaba a queued y avisaba por pg_notify. El viejo no sabe
-- de reels (Approved job has no image_url) y Zernio le rechaza el segundo post (409). Los que
-- lleva MotoFlow (con bundle y textos) ya no pasan por ahi; promo_reclamar los toma desde scheduled.
CREATE OR REPLACE FUNCTION hermes.notify_publication_job()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
begin
  if new.tenant_id = '00000000-0000-0000-0000-000000000001'::uuid
     and new.approval_status = 'approved'
     and new.status = 'queued'
     and not (new.publication_bundle_id is not null and new.textos <> '{}'::jsonb)
     and (
       tg_op = 'INSERT'
       or old.status is distinct from new.status
       or old.approval_status is distinct from new.approval_status
     )
  then
    perform pg_notify(
      'hermes_publication_jobs',
      json_build_object(
        'job_id', new.id,
        'tenant_id', new.tenant_id,
        'channels', new.channels,
        'placement', new.placement,
        'queued_at', now()
      )::text
    );
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION hermes.renotify_pending_publication_jobs()
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  pending_job record;
  notified_count integer := 0;
begin
  for pending_job in
    select id, tenant_id, channels, placement, created_at
    from public.hermes_publication_jobs
    where tenant_id = '00000000-0000-0000-0000-000000000001'::uuid
      and approval_status = 'approved'
      and status = 'queued'
      and claimed_at is null
      and not (publication_bundle_id is not null and textos <> '{}'::jsonb)
      and created_at <= now() - interval '15 seconds'
    order by created_at
    limit 50
  loop
    perform pg_notify(
      'hermes_publication_jobs',
      json_build_object(
        'job_id', pending_job.id,
        'tenant_id', pending_job.tenant_id,
        'channels', pending_job.channels,
        'placement', pending_job.placement,
        'queued_at', pending_job.created_at,
        'recovery', true,
        'renotified_at', now()
      )::text
    );
    notified_count := notified_count + 1;
  end loop;

  return notified_count;
end;
$function$;

CREATE OR REPLACE FUNCTION hermes.supervise_publications()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'hermes'
AS $function$
declare
  v_expired integer := 0;
  v_released integer := 0;
  v_queued integer := 0;
  v_stalled integer := 0;
  v_synced integer := 0;
  r record;
begin
  -- Never publish content that missed its time by more than 12 hours.
  update public.hermes_publication_jobs
     set status = 'failed', completed_at = null,
         error_message = 'Programacion vencida: requiere nueva fecha para evitar una publicacion fuera de hora.',
         updated_at = now()
   where status = 'scheduled' and scheduled_for < now() - interval '12 hours';
  get diagnostics v_expired = row_count;

  -- Release due jobs only when they are approved and have media.
  update public.hermes_publication_jobs
     set status = 'queued', claimed_by = null, claimed_at = null,
         error_message = null, updated_at = now()
   where status = 'scheduled'
     and scheduled_for <= now()
     and scheduled_for >= now() - interval '12 hours'
     and approval_status = 'approved'
     and coalesce(media_url, image_url) is not null
     -- Los de MotoFlow los toma promo_reclamar directo desde scheduled.
     and not (publication_bundle_id is not null and textos <> '{}'::jsonb);
  get diagnostics v_queued = row_count;

  -- A claim with no provider submission is safe to release for another attempt.
  update public.hermes_publication_jobs
     set claimed_by = null, claimed_at = null, updated_at = now()
   where status = 'queued'
     and claimed_at < now() - interval '10 minutes'
     and external_results = '{}'::jsonb;
  get diagnostics v_released = row_count;

  -- Do not retry an ambiguous provider call: flag it for review to avoid duplicates.
  update public.hermes_publication_jobs
     set status = 'failed', completed_at = null,
         error_message = 'Publicacion sin confirmacion del proveedor. Revisar antes de reintentar para evitar duplicados.',
         updated_at = now()
   where status = 'processing'
     and claimed_at < now() - interval '30 minutes'
     and external_results = '{}'::jsonb;
  get diagnostics v_stalled = row_count;

  for r in
    select id from public.hermes_publication_jobs
    where updated_at >= now() - interval '35 days'
       or status in ('scheduled','queued','processing','partially_published')
  loop
    perform hermes.sync_publication_job(r.id);
    v_synced := v_synced + 1;
  end loop;

  -- Completion is derived from every destination, never from a worker timeout.
  update public.hermes_publication_jobs j
     set status = case
           when s.total > 0 and s.published = s.total then 'published'
           when s.published > 0 then 'partially_published'
           when s.active = 0 and s.failed > 0 then 'failed'
           else j.status
         end,
         completed_at = case
           when s.total > 0 and s.published = s.total then coalesce(j.completed_at, now())
           else null
         end,
         error_message = case
           when s.total > 0 and s.published = s.total then null
           when s.published > 0 and s.published < s.total
             then 'Publicacion parcial: faltan destinos por confirmar.'
           else j.error_message
         end,
         updated_at = now()
  from (
    select job_id, count(*) total,
      count(*) filter (where status = 'published') published,
      count(*) filter (where status in ('scheduled','queued','processing','awaiting_confirmation')) active,
      count(*) filter (where status = 'failed') failed
    from public.hermes_publication_targets group by job_id
  ) s
  where j.id = s.job_id
    and j.status not in ('draft','awaiting_upload','awaiting_connector','cancelled','scheduled','queued')
    and (
      (s.total > 0 and s.published = s.total and j.status <> 'published')
      or (s.published > 0 and s.published < s.total and j.status <> 'partially_published')
      or (s.active = 0 and s.failed > 0 and s.published = 0 and j.status <> 'failed')
      or (j.status = 'partially_published' and j.completed_at is not null)
    );

  return jsonb_build_object(
    'ok', true, 'queued', v_queued, 'expired_safely', v_expired,
    'claims_released', v_released, 'stalled_flagged', v_stalled,
    'jobs_synced', v_synced, 'checked_at', now()
  );
end;
$function$;

SELECT public.registrar_migracion('publicador_viejo_no_toma_motoflow.sql');
