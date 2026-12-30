-- Reversión de sql/luna_326_canales.sql. Deja el selector y la salud como estaban (quita SOLO lo marcado 3.2.6) y borra lo nuevo.
-- Las oportunidades y asociaciones registradas se pierden: exportarlas antes si hacen falta.
begin;
do $r$
declare d text; v text;
begin
  d := replace(pg_get_functiondef('public.luna_prod_motor_para(uuid)'::regprocedure), E'\r\n', E'\n');
  v := regexp_replace(d, '  -- \(3\.2\.6\) piloto por canal[^\n]*\n  if exists[^\n]*\n    return public\._luna_canal_motor[^\n]*\n  end if;\n', '');
  if v <> d then execute v; end if;
  d := replace(pg_get_functiondef('public.luna_prod_salud(uuid)'::regprocedure), E'\r\n', E'\n');
  v := regexp_replace(d, '\n    and not exists \(select 1 from public\.sales_conversations s join luna_prod\.canales[^\n]*; -- \(3\.2\.6\)', ';');
  v := regexp_replace(v, '\n  -- \(3\.2\.6\) lo que gastan[^\n]*\n  v_usd := greatest[^\n]*\n[^\n]*, 0\)\);', '');
  v := regexp_replace(v, ' and not exists \(select 1 from luna_prod\.canales k where k\.tenant_id = m\.tenant_id and k\.canal = m\.platform\) /\* 3\.2\.6 \*/', '');
  if v <> d then execute v; end if;
  if position('3.2.6' in pg_get_functiondef('public.luna_prod_motor_para(uuid)'::regprocedure) || pg_get_functiondef('public.luna_prod_salud(uuid)'::regprocedure)) > 0 then raise exception 'la reversión quedó incompleta'; end if;
end $r$;
drop function if exists public.luna326_oportunidad_accion(uuid,text,uuid), public.luna326_oportunidades(text,boolean), public.luna326_oportunidad(uuid,uuid,uuid,jsonb), public.luna326_video_decidir(uuid,text,jsonb),
  public.luna326_video_proponer(uuid,jsonb), public.luna326_video(uuid,text,text), public.luna_prod_canal_cambiar(text,text,int,boolean,text), public.luna_prod_salud_canal(uuid,text), public._luna_canal_motor(uuid,text,int);
drop table if exists luna_prod.oportunidades, luna_conocimiento.publicacion_productos, luna_conocimiento.publicaciones, luna_prod.canales_historial, luna_prod.canales;
commit;
