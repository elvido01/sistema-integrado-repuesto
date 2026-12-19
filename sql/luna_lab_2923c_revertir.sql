-- Revierte sql/luna_lab_2923c.sql por completo. Exportar antes la evidencia (scripts/luna2923c/nube.mjs --exportar).
-- No toca ninguna tabla comercial: el laboratorio vive solo en luna_lab y en funciones public.luna_lab_*.
begin;
select cron.unschedule(jobname) from cron.job where jobname = 'luna-lab-despachador';
do $$ declare f record; begin
  for f in select p.oid::regprocedure::text s from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'luna\_lab\_%' loop execute 'drop function ' || f.s; end loop; end $$;
drop schema if exists luna_lab cascade;
commit;
SELECT public.registrar_migracion('luna_lab_2923c_revertir.sql');
