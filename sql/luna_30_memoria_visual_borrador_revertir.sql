-- ============================================================
-- Luna 3.0 — REVERSIÓN del borrador de memoria visual
-- ------------------------------------------------------------
-- Quita funciones y tablas luna_vis_*. Si alguna tabla tiene filas, NO la
-- borra: la deja sin acceso y avisa (las fotos verificadas son trabajo del
-- dueño). El bucket luna-vision solo se elimina si está vacío.
-- ============================================================
begin;
drop function if exists public.luna_vis_buscar(extensions.vector, text, text, integer);
drop function if exists public.luna_vis_resolver_revision(uuid, text, jsonb);
drop function if exists public.luna_vis_retirar_referencia(uuid);
drop function if exists public.luna_vis_revocar_archivo(uuid);

do $r$
declare t text; n bigint;
begin
  foreach t in array array['luna_vis_coincidencias', 'luna_vis_confirmaciones', 'luna_vis_revisiones', 'luna_vis_identificaciones', 'luna_vis_embeddings',
    'luna_vis_compatibilidades', 'luna_vis_referencia_archivos', 'luna_vis_referencias', 'luna_vis_cola', 'luna_vis_archivos', 'luna_vis_generaciones',
    'luna_vis_modelos', 'luna_vis_marcas', 'luna_vis_categorias', 'luna_vis_modelos_embedding', 'luna_vis_historial', 'luna_vis_evaluaciones',
    'luna_vis_costos', 'luna_vis_errores', 'luna_vis_config'] loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('select count(*) from public.%I', t) into n;
    if n = 0 then execute format('drop table public.%I cascade', t);
    else execute format('revoke all on public.%I from public, anon, authenticated', t); raise notice 'luna_vis: % conserva % fila(s) sin acceso', t, n; end if;
  end loop;
  -- SQL dinámico: así no falla donde no existe el esquema storage.
  if to_regclass('storage.objects') is not null then
    execute 'drop policy if exists luna_vision_leer on storage.objects';
    execute $q$ delete from storage.buckets b where b.id = 'luna-vision'
      and not exists (select 1 from storage.objects o where o.bucket_id = 'luna-vision') $q$;
  end if;
end $r$;

drop function if exists public.luna_vis_historial_ref() cascade;
drop function if exists public.luna_vis_es_experto() cascade;
drop function if exists public.luna_vis_es_miembro() cascade;
commit;
SELECT public.registrar_migracion('luna_30_memoria_visual_borrador_revertir.sql');
