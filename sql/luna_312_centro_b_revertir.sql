-- Revertir sql/luna_312_centro_b.sql
begin;
drop function if exists public.luna312_ejemplos(uuid);
commit;
SELECT public.registrar_migracion('luna_312_centro_b_revertir.sql');
