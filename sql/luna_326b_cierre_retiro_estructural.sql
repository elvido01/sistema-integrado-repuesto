-- NIVEL 4 — RETIRO ESTRUCTURAL (excepcional). NO forma parte de la reversión normal y necesita su propia autorización escrita del dueño.
-- No borra: MUEVE las tablas de 3.2.6 a un esquema privado (luna_resguardo) con sus datos, índices y relaciones, cuenta antes y después y se deshace todo si no cuadra.
-- Requisitos: haber corrido antes luna_326b_cierre_revertir_plataforma.sql y, en la MISMA sesión:
--   set luna.autoriza_retiro_326 = 'AUTORIZADO <quién> <fecha>';
-- Recuperación: sql/luna_326b_cierre_restaurar_retiro.sql
begin;
do $r$
declare t text; v_aut text := coalesce(current_setting('luna.autoriza_retiro_326', true), ''); a bigint; b bigint; dep text;
begin
  if v_aut !~ '^AUTORIZADO \S+' then raise exception 'falta la autorización independiente del dueño'; end if;
  if to_regclass('luna_prod.canales') is null then raise exception 'no hay nada que retirar (o ya se retiró)'; end if;
  if position('3.2.6' in pg_get_functiondef('public.luna_prod_motor_para(uuid)'::regprocedure) || pg_get_functiondef('public.luna_prod_salud(uuid)'::regprocedure)) > 0 or exists (select 1 from luna_prod.canales where modo <> 'anterior' or not emergencia) then raise exception 'primero la reversión global de plataforma'; end if;
  -- Nada ajeno puede depender de estas tablas (vistas o llaves foráneas desde otras tablas).
  select string_agg(distinct c.conrelid::regclass::text, ', ') into dep from pg_constraint c where c.contype = 'f' and c.confrelid in ('luna_prod.oportunidades'::regclass, 'luna_conocimiento.publicaciones'::regclass, 'luna_conocimiento.publicacion_productos'::regclass)
    and c.conrelid not in ('luna_prod.oportunidades_historial'::regclass, 'luna_conocimiento.publicacion_productos'::regclass);
  if dep is not null then raise exception 'otras tablas dependen de estas: %', dep; end if;
  select string_agg(distinct r.ev_class::regclass::text, ', ') into dep from pg_depend d join pg_rewrite r on r.oid = d.objid and d.classid = 'pg_rewrite'::regclass
   where d.refobjid in (select c.oid from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname || '.' || c.relname in ('luna_prod.canales', 'luna_prod.canales_historial', 'luna_prod.oportunidades', 'luna_prod.oportunidades_historial', 'luna_prod.sombra_memoria', 'luna_prod.sombra_evaluaciones', 'luna_conocimiento.publicaciones', 'luna_conocimiento.publicacion_productos'));
  if dep is not null then raise exception 'hay vistas que dependen de estas tablas: %', dep; end if;
  create schema if not exists luna_resguardo; revoke all on schema luna_resguardo from public, anon, authenticated, service_role;
  create table if not exists luna_resguardo.actas (id bigint generated always as identity primary key, tabla text not null, origen text not null, filas bigint not null, columnas jsonb not null, autorizado text not null, movida_en timestamptz not null default now(), restaurada_en timestamptz);
  alter table luna_resguardo.actas enable row level security;
  foreach t in array array['luna_prod.canales', 'luna_prod.canales_historial', 'luna_prod.oportunidades', 'luna_prod.oportunidades_historial', 'luna_prod.sombra_memoria', 'luna_prod.sombra_evaluaciones', 'luna_conocimiento.publicaciones', 'luna_conocimiento.publicacion_productos'] loop
    if to_regclass(t) is null then continue; end if;
    execute 'lock table ' || t || ' in access exclusive mode'; execute 'select count(*) from ' || t into a;
    insert into luna_resguardo.actas (tabla, origen, filas, columnas, autorizado) select split_part(t, '.', 2), split_part(t, '.', 1), a, (select jsonb_agg(jsonb_build_array(c.column_name, c.data_type) order by c.ordinal_position) from information_schema.columns c where c.table_schema || '.' || c.table_name = t), v_aut;
    execute 'alter table ' || t || ' set schema luna_resguardo';
    execute 'select count(*) from luna_resguardo.' || split_part(t, '.', 2) into b;
    if a <> b then raise exception '%: había % y quedaron %', t, a, b; end if;
  end loop;
end $r$;
commit;
