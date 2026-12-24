-- (24/12/2026) Luna 3.1.1 — LABORATORIO PRIVADO: tipos de examen nuevos para medir el conocimiento con GPT-6 Luna real.
-- Solo toca luna_lab (privado). Mismo presupuesto acumulado de US$2.00 (no se reinicia). Reversión: sql/luna_lab_311_revertir.sql
--   aprendizaje54     las 54 consultas del examen de aprendizaje, modo A (sin conocimiento) y B (conocimiento DE PRUEBA en memoria)
--   generalizacion20  20 consultas nuevas congeladas antes de correrlas, A y B
--   stryker311        caso obligatorio TVS Stryker 125: sin / pendiente / aprobado / corregido / desactivado / por año / agotado / precio / escritura
--   integral311       recorrido de punta a punta: contrato SQL capturado de la base (transacción deshecha) → motor → GPT-6 Luna → supervisor
-- Todos exigen el piloto aprobado de la MISMA versión del paquete (como examen100).
begin;
alter table luna_lab.examenes drop constraint if exists examenes_tipo_check;
alter table luna_lab.examenes add constraint examenes_tipo_check check (tipo in ('verificacion','piloto','examen100','envio830','morla','memoria','privada','examen20','variantes','aprendizaje54','generalizacion20','stryker311','integral311'));
do $$
declare d text;
begin
  d := pg_get_functiondef('public.luna_lab_tomar(text,text,text,integer,integer)'::regprocedure);
  if d not like '%''aprendizaje54''%' then
    if position('''examen20'',''variantes'') and not exists' in d) = 0 then raise exception 'luna_lab_tomar no tiene el texto esperado'; end if;
    d := replace(d, '''examen20'',''variantes'') and not exists', '''examen20'',''variantes'',''aprendizaje54'',''generalizacion20'',''stryker311'',''integral311'') and not exists');
    execute d;
  end if;
  d := pg_get_functiondef('public.luna_lab_panel(text,jsonb)'::regprocedure);
  if d not like '%''aprendizaje54''%' then
    if position('''examen20'',''variantes'') then raise exception ''Tipo inválido''' in d) = 0 then raise exception 'luna_lab_panel no tiene el texto esperado'; end if;
    d := replace(d, '''examen20'',''variantes'') then raise exception ''Tipo inválido''', '''examen20'',''variantes'',''aprendizaje54'',''generalizacion20'',''stryker311'',''integral311'') then raise exception ''Tipo inválido''');
    execute d;
  end if;
end $$;
commit;
SELECT public.registrar_migracion('luna_lab_311.sql');
