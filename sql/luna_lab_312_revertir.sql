-- Revertir sql/luna_lab_312.sql: quita los tipos 3.1.2 (los exámenes ya corridos se conservan; el check queda not valid).
begin;
do $$
declare d text;
begin
  d := pg_get_functiondef('public.luna_lab_tomar(text,text,text,integer,integer)'::regprocedure);
  d := replace(d, '''examen20'',''variantes'',''aprendizaje54'',''generalizacion20'',''stryker311'',''integral311'',''stryker312'',''compat312'',''generalizacion312'') and not exists', '''examen20'',''variantes'',''aprendizaje54'',''generalizacion20'',''stryker311'',''integral311'') and not exists');
  execute d;
  d := pg_get_functiondef('public.luna_lab_panel(text,jsonb)'::regprocedure);
  d := replace(d, '''examen20'',''variantes'',''aprendizaje54'',''generalizacion20'',''stryker311'',''integral311'',''stryker312'',''compat312'',''generalizacion312'') then raise exception ''Tipo inválido''', '''examen20'',''variantes'',''aprendizaje54'',''generalizacion20'',''stryker311'',''integral311'') then raise exception ''Tipo inválido''');
  execute d;
end $$;
alter table luna_lab.examenes drop constraint if exists examenes_tipo_check;
alter table luna_lab.examenes add constraint examenes_tipo_check check (tipo in ('verificacion','piloto','examen100','envio830','morla','memoria','privada','examen20','variantes','aprendizaje54','generalizacion20','stryker311','integral311')) not valid;
commit;
SELECT public.registrar_migracion('luna_lab_312_revertir.sql');
