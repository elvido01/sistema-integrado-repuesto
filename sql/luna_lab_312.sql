-- (24/12/2026) Luna 3.1.2 — LABORATORIO PRIVADO: tipos de examen nuevos con GPT-6 Luna real.
-- Solo toca luna_lab (privado). Mismo presupuesto acumulado de US$2.00 (no se reinicia). Reversión: sql/luna_lab_312_revertir.sql
--   stryker312         TVS Stryker 125 3.1.2: negaciones, agotados (pieza sola / conjunto / ambos), «strykers», precio nuevo, existencia
--   compat312          compatibilidades sintéticas sobre productos reales: marca, año, versión, exclusión, conflicto, seguridad
--   generalizacion312  20 consultas inéditas congeladas antes de correrlas (commit 957f9abe6), A y B
-- Todos exigen el piloto aprobado de la MISMA versión del paquete (como examen100).
begin;
alter table luna_lab.examenes drop constraint if exists examenes_tipo_check;
alter table luna_lab.examenes add constraint examenes_tipo_check check (tipo in ('verificacion','piloto','examen100','envio830','morla','memoria','privada','examen20','variantes','aprendizaje54','generalizacion20','stryker311','integral311','stryker312','compat312','generalizacion312'));
do $$
declare d text;
begin
  d := pg_get_functiondef('public.luna_lab_tomar(text,text,text,integer,integer)'::regprocedure);
  if d not like '%''stryker312''%' then
    if position('''examen20'',''variantes'',''aprendizaje54'',''generalizacion20'',''stryker311'',''integral311'') and not exists' in d) = 0 then raise exception 'luna_lab_tomar no tiene el texto esperado'; end if;
    d := replace(d, '''examen20'',''variantes'',''aprendizaje54'',''generalizacion20'',''stryker311'',''integral311'') and not exists', '''examen20'',''variantes'',''aprendizaje54'',''generalizacion20'',''stryker311'',''integral311'',''stryker312'',''compat312'',''generalizacion312'') and not exists');
    execute d;
  end if;
  d := pg_get_functiondef('public.luna_lab_panel(text,jsonb)'::regprocedure);
  if d not like '%''stryker312''%' then
    if position('''examen20'',''variantes'',''aprendizaje54'',''generalizacion20'',''stryker311'',''integral311'') then raise exception ''Tipo inválido''' in d) = 0 then raise exception 'luna_lab_panel no tiene el texto esperado'; end if;
    d := replace(d, '''examen20'',''variantes'',''aprendizaje54'',''generalizacion20'',''stryker311'',''integral311'') then raise exception ''Tipo inválido''', '''examen20'',''variantes'',''aprendizaje54'',''generalizacion20'',''stryker311'',''integral311'',''stryker312'',''compat312'',''generalizacion312'') then raise exception ''Tipo inválido''');
    execute d;
  end if;
end $$;
commit;
SELECT public.registrar_migracion('luna_lab_312.sql');
