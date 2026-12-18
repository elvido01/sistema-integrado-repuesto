-- ============================================================
-- Luna 2.9.2.1 — REVERSIÓN del borrador sql/luna_2921_modos_borrador.sql
-- ------------------------------------------------------------
-- Quita las funciones (el agente vuelve a no poder usar el motor 2.9: modo 0
-- implícito). Las tablas se borran solo si están vacías; si tienen filas se
-- conservan sin acceso. No toca nada de etapas anteriores.
-- ============================================================
begin;

drop function if exists public.luna29_cambiar_modo(smallint);
drop function if exists public.luna29_pausar(boolean);
drop function if exists public.luna29_marcar_procesado(uuid, text, text, smallint, text);

do $r$
declare t text; n bigint;
begin
  foreach t in array array['luna29_procesados', 'luna29_integracion'] loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('select count(*) from public.%I', t) into n;
    if n = 0 then execute format('drop table public.%I cascade', t);
    else
      execute format('revoke all on public.%I from public, anon, authenticated', t);
      raise notice 'luna29: % tiene % fila(s): se conserva sin acceso', t, n;
    end if;
  end loop;
end $r$;

commit;
SELECT public.registrar_migracion('luna_2921_modos_borrador_revertir.sql');
