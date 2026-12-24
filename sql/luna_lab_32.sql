-- (24/12/2026) Luna 3.2 — LABORATORIO PRIVADO: tipos de examen nuevos con GPT-6 Luna real.
-- Solo toca luna_lab (privado). Mismo presupuesto acumulado de US$2.00 (no se reinicia). Reversión: sql/luna_lab_32_revertir.sql
--   ineditas32       Examen D: 50 inéditas congeladas (A sin / B con conocimiento de prueba), inventario real en solo lectura
--   casos32          10 variantes Stryker + cotización múltiple Pruss 200
--   conocimiento100  Examen C columna «3.2 con conocimiento simulado» (las 100 de examen100, catálogo ficticio)
--   visual32         Examen F: 32 fotos reales del catálogo (públicas), visión de GPT-6 Luna
-- Todos exigen el piloto aprobado de la MISMA versión del paquete (como examen100).
begin;
alter table luna_lab.examenes drop constraint if exists examenes_tipo_check;
alter table luna_lab.examenes add constraint examenes_tipo_check check (tipo in ('verificacion','piloto','examen100','envio830','morla','memoria','privada','examen20','variantes','aprendizaje54','generalizacion20','stryker311','integral311','stryker312','compat312','generalizacion312','ineditas32','casos32','conocimiento100','visual32'));
do $$
declare d text;
begin
  d := pg_get_functiondef('public.luna_lab_tomar(text,text,text,integer,integer)'::regprocedure);
  if d not like '%''ineditas32''%' then
    if position('''examen20'',''variantes'',''aprendizaje54'',''generalizacion20'',''stryker311'',''integral311'',''stryker312'',''compat312'',''generalizacion312'') and not exists' in d) = 0 then raise exception 'luna_lab_tomar no tiene el texto esperado'; end if;
    d := replace(d, '''examen20'',''variantes'',''aprendizaje54'',''generalizacion20'',''stryker311'',''integral311'',''stryker312'',''compat312'',''generalizacion312'') and not exists', '''examen20'',''variantes'',''aprendizaje54'',''generalizacion20'',''stryker311'',''integral311'',''stryker312'',''compat312'',''generalizacion312'',''ineditas32'',''casos32'',''conocimiento100'',''visual32'') and not exists');
    execute d;
  end if;
  d := pg_get_functiondef('public.luna_lab_panel(text,jsonb)'::regprocedure);
  if d not like '%''ineditas32''%' then
    if position('''examen20'',''variantes'',''aprendizaje54'',''generalizacion20'',''stryker311'',''integral311'',''stryker312'',''compat312'',''generalizacion312'') then raise exception ''Tipo inválido''' in d) = 0 then raise exception 'luna_lab_panel no tiene el texto esperado'; end if;
    d := replace(d, '''examen20'',''variantes'',''aprendizaje54'',''generalizacion20'',''stryker311'',''integral311'',''stryker312'',''compat312'',''generalizacion312'') then raise exception ''Tipo inválido''', '''examen20'',''variantes'',''aprendizaje54'',''generalizacion20'',''stryker311'',''integral311'',''stryker312'',''compat312'',''generalizacion312'',''ineditas32'',''casos32'',''conocimiento100'',''visual32'') then raise exception ''Tipo inválido''');
    execute d;
  end if;
end $$;
commit;
SELECT public.registrar_migracion('luna_lab_32.sql');
