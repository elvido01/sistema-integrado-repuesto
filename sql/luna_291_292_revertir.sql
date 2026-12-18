-- ============================================================
-- Luna 2.9.1 + 2.9.2 — REVERSIÓN de sql/luna_291_292.sql
-- ------------------------------------------------------------
-- Quita las funciones (el laboratorio deja de poder proponer o leer el
-- diccionario de la empresa; el motor sigue con el diccionario base del
-- código). Las tablas se borran SOLO si están vacías; si alguien ya aprobó
-- correcciones, se conservan sin acceso (revoke) para no perder ese trabajo.
-- No toca nada de etapas anteriores.
-- ============================================================
begin;

drop function if exists public.luna29_proponer(text, text, text, text, text, text, jsonb);
drop function if exists public.luna29_revisar(uuid, boolean, text);
drop function if exists public.luna29_desactivar(uuid);
drop function if exists public.luna29_diccionario();
drop function if exists public.luna29_guardar_estado(uuid, uuid, jsonb, integer, text);

do $r$
declare t text; n bigint;
begin
  foreach t in array array['luna_diccionario_historial', 'luna_diccionario', 'luna_aprendizaje', 'luna_estado_comercial', 'luna29_config'] loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('select count(*) from public.%I', t) into n;
    if n = 0 then
      execute format('drop table public.%I cascade', t);
    else
      execute format('revoke all on public.%I from public, anon, authenticated', t);
      raise notice 'luna29: % tiene % fila(s): se conserva sin acceso', t, n;
    end if;
  end loop;
end $r$;

drop function if exists public.luna29_diccionario_historial() cascade;
drop function if exists public.luna29_diccionario_norma() cascade;
drop function if exists public.luna29_es_admin() cascade;
drop function if exists public.luna29_es_miembro() cascade;

do $p$
begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'luna29\_%') then
    raise exception 'luna29: quedaron funciones sin quitar';
  end if;
end $p$;

commit;
SELECT public.registrar_migracion('luna_291_292_revertir.sql');
