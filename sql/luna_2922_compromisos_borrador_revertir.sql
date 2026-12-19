-- ============================================================
-- Luna 2.9.2.2 — REVERSIÓN del borrador sql/luna_2922_compromisos_borrador.sql
-- ------------------------------------------------------------
-- Quita las funciones (el agente vuelve a no tener memoria de compromisos en la base).
-- Las tablas se borran solo si están vacías; con filas se conservan sin acceso
-- (no se pierde lo que confirmaron las personas). No toca etapas anteriores.
-- ============================================================
begin;

drop function if exists public.luna2922_registrar_compromiso(jsonb);
drop function if exists public.luna2922_cambiar_estado(uuid, text, integer, text);
drop function if exists public.luna2922_vencer(uuid, timestamptz);
drop function if exists public.luna2922_guardar_decision(jsonb);
drop function if exists public.luna2922_purgar(integer);
drop function if exists public.luna2922_cambiar_modo(smallint);
drop function if exists public.luna2922_pausar(boolean);
drop function if exists public.luna2922_sin_datos_personales(text);

do $r$
declare t text; n bigint;
begin
  foreach t in array array['luna_compromisos_historial', 'luna_decisiones', 'luna2922_config', 'luna_compromisos_comerciales'] loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('select count(*) from public.%I', t) into n;
    if n = 0 then execute format('drop table public.%I cascade', t);
    else
      execute format('revoke all on public.%I from public, anon, authenticated', t);
      raise notice 'luna2922: % tiene % fila(s): se conserva sin acceso', t, n;
    end if;
  end loop;
end $r$;

commit;
SELECT public.registrar_migracion('luna_2922_compromisos_borrador_revertir.sql');
