-- Revertir sql/luna_lab_32.sql: quita los tipos 3.2 (los exámenes ya corridos se conservan; el check queda not valid).
begin;
do $$
declare d text;
begin
  d := pg_get_functiondef('public.luna_lab_tomar(text,text,text,integer,integer)'::regprocedure);
  if d like '%''ineditas32''%' then
    if position('''examen20'',''variantes'',''aprendizaje54'',''generalizacion20'',''stryker311'',''integral311'',''stryker312'',''compat312'',''generalizacion312'',''ineditas32'',''casos32'',''conocimiento100'',''visual32'') and not exists' in d) = 0 then raise exception 'luna_lab_tomar no tiene el texto esperado'; end if;
    d := replace(d, '''examen20'',''variantes'',''aprendizaje54'',''generalizacion20'',''stryker311'',''integral311'',''stryker312'',''compat312'',''generalizacion312'',''ineditas32'',''casos32'',''conocimiento100'',''visual32'') and not exists', '''examen20'',''variantes'',''aprendizaje54'',''generalizacion20'',''stryker311'',''integral311'',''stryker312'',''compat312'',''generalizacion312'') and not exists');
    execute d;
  end if;
  d := pg_get_functiondef('public.luna_lab_panel(text,jsonb)'::regprocedure);
  if d like '%''ineditas32''%' then
    if position('''examen20'',''variantes'',''aprendizaje54'',''generalizacion20'',''stryker311'',''integral311'',''stryker312'',''compat312'',''generalizacion312'',''ineditas32'',''casos32'',''conocimiento100'',''visual32'') then raise exception ''Tipo inválido''' in d) = 0 then raise exception 'luna_lab_panel no tiene el texto esperado'; end if;
    d := replace(d, '''examen20'',''variantes'',''aprendizaje54'',''generalizacion20'',''stryker311'',''integral311'',''stryker312'',''compat312'',''generalizacion312'',''ineditas32'',''casos32'',''conocimiento100'',''visual32'') then raise exception ''Tipo inválido''', '''examen20'',''variantes'',''aprendizaje54'',''generalizacion20'',''stryker311'',''integral311'',''stryker312'',''compat312'',''generalizacion312'') then raise exception ''Tipo inválido''');
    execute d;
  end if;
end $$;
alter table luna_lab.examenes drop constraint if exists examenes_tipo_check;
alter table luna_lab.examenes add constraint examenes_tipo_check check (tipo in ('verificacion','piloto','examen100','envio830','morla','memoria','privada','examen20','variantes','aprendizaje54','generalizacion20','stryker311','integral311','stryker312','compat312','generalizacion312')) not valid;
commit;
SELECT public.registrar_migracion('luna_lab_32_revertir.sql');
