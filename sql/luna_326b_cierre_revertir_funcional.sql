-- NIVEL 2 — REVERSIÓN FUNCIONAL de 3.2.6 / 3.2.6-A / 3.2.6-B. El sistema vuelve a comportarse como antes y NO se pierde ningún dato:
-- oportunidades, asignaciones, historial, motivos, videos, productos vinculados, aprobaciones, evaluaciones y auditoría se quedan donde están, protegidos.
-- Se puede repetir. Para volver a encender: correr otra vez luna_326_canales.sql → luna_326a_cierre.sql → luna_326b_cierre_sombra.sql
-- (los datos reaparecen; TikTok queda en emergencia hasta que un administrador lo cambie).
-- Si alguien modificó después luna_prod_motor_para o luna_prod_salud, su cambio se respeta: solo se quitan los trozos marcados «(3.2.6)»; si no se reconocen, se detiene sin hacer nada.
begin;
do $r$
declare d text; v text; f text; o regprocedure;
begin
  if to_regclass('luna_prod.canales') is null then raise notice '3.2.6 no está instalada: nada que revertir'; return; end if;
  -- 1. Todos los canales con piloto propio (hoy solo TikTok) quedan en el motor anterior.
  with a as (select * from luna_prod.canales where modo <> 'anterior' or not emergencia for update),
    c as (update luna_prod.canales k set modo = 'anterior', porcentaje = 0, emergencia = true, actualizado_en = now(), motivo = 'reversión funcional 3.2.6' from a where k.tenant_id = a.tenant_id and k.canal = a.canal returning k.*)
  insert into luna_prod.canales_historial (tenant_id, canal, antes, despues, motivo) select a.tenant_id, a.canal, to_jsonb(a), to_jsonb(c), c.motivo from a join c on c.tenant_id = a.tenant_id and c.canal = a.canal;
  -- 2. Selector y salud como estaban.
  d := replace(pg_get_functiondef('public.luna_prod_motor_para(uuid)'::regprocedure), E'\r\n', E'\n');
  v := regexp_replace(d, '  -- \(3\.2\.6\) piloto por canal[^\n]*\n  if exists[^\n]*\n    return public\._luna_canal_asignar[^\n]*\n  end if;\n', '');
  if v <> d then execute v; end if;
  d := replace(pg_get_functiondef('public.luna_prod_salud(uuid)'::regprocedure), E'\r\n', E'\n');
  v := regexp_replace(d, '\n    and not exists \(select 1 from public\.sales_conversations s join luna_prod\.canales[^\n]*; -- \(3\.2\.6\)', ';');
  v := regexp_replace(v, '\n  -- \(3\.2\.6\) lo que gastan[^\n]*\n  v_usd := greatest[^\n]*\n[^\n]*, 0\)\);', '');
  v := regexp_replace(v, ' and not exists \(select 1 from luna_prod\.canales k where k\.tenant_id = m\.tenant_id and k\.canal = m\.platform\) /\* 3\.2\.6 \*/', '');
  if v <> d then execute v; end if;
  if position('3.2.6' in pg_get_functiondef('public.luna_prod_motor_para(uuid)'::regprocedure) || pg_get_functiondef('public.luna_prod_salud(uuid)'::regprocedure)) > 0 then raise exception 'la reversión no reconoce el selector o la salud: alguien los cambió; revisar a mano'; end if;
  -- 3. Las funciones nuevas quedan guardadas pero nadie las puede llamar.
  foreach f in array array['_luna_canal_motor(uuid,text,integer)', '_luna_canal_asignar(uuid,text,uuid)', 'luna_prod_salud_canal(uuid,text)', 'luna_prod_canal_cambiar(text,text,integer,boolean,text)', 'luna326_oportunidad(uuid,uuid,uuid,jsonb)', 'luna326_oportunidades(text,text)',
      'luna326_oportunidad_accion(uuid,text,jsonb)', 'luna326_video(uuid,text,text)', 'luna326_video_proponer(uuid,jsonb)', 'luna326_videos(text)', 'luna326_video_decidir(uuid,text,jsonb,text)', 'luna326b_sombra_tomar(uuid,uuid)', 'luna326b_sombra_guardar(uuid,uuid,jsonb,jsonb)', 'luna326b_sombra_comparacion(date,date)'] loop
    o := to_regprocedure('public.' || f); if o is not null then execute 'revoke all on function ' || o || ' from public, anon, authenticated, service_role'; end if;
  end loop;
end $r$;
commit;
