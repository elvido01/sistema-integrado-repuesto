-- (21/12/2026) Luna 2.9.2.3-D — LABORATORIO PRIVADO: correcciones pequeñas, independientes, repetibles y reversibles.
-- Solo toca el esquema privado luna_lab y funciones public.luna_lab_*. Nada comercial. Mismo presupuesto (etapa 2.9.2.3-C, US$2): no se reinicia.
--   1. Tipos de examen nuevos: 'examen20' (20 inéditas) y 'variantes' (caso 96, envío 8:30 y avisos).
--   2. luna_lab.avisos: libro de avisos SIMULADOS al vendedor. Índice único = la misma intervención no se avisa dos veces,
--      aunque dos trabajadores corran a la vez o el turno se repita.
--   3. Inventario: el laboratorio ya no recibe costo ni margen; la consulta de suplidor exige producto activo.
--      (La relación producto↔suplidor va por producto_id + empresa, nunca por código: un código igual de otro suplidor no se mezcla.)
--   4. Una prueba independiente (p. ej. memoria) solo espera al piloto, no a la anterior de la fila.
-- Reversión: sql/luna_lab_2923d_revertir.sql
begin;

alter table luna_lab.examenes drop constraint if exists examenes_tipo_check;
alter table luna_lab.examenes add constraint examenes_tipo_check check (tipo in ('verificacion','piloto','examen100','envio830','morla','memoria','privada','examen20','variantes'));

create table if not exists luna_lab.avisos (
  id bigint generated always as identity primary key,
  tenant_id uuid not null, examen_id uuid references luna_lab.examenes(id) on delete cascade, ambito text not null,
  conversacion text not null check (conversacion ~ '^[A-Za-z0-9_-]{1,80}$'), aviso_id text not null check (aviso_id ~ '^aviso-[a-z0-9]{1,16}$'),
  intervencion_id text not null, evento text not null, asunto text not null, intentos integer not null default 1,
  trabajador uuid, creado_en timestamptz not null default now());
create unique index if not exists avisos_una_vez on luna_lab.avisos(tenant_id, ambito, conversacion, aviso_id);
alter table luna_lab.avisos enable row level security;
revoke all on luna_lab.avisos from public, anon, authenticated, service_role;

/* Registra un aviso SIMULADO (no se manda nada). true = es el primero; false = ya estaba (se cuenta el intento). */
create or replace function public.luna_lab_aviso(p_examen uuid, p_trabajador uuid, p_conversacion text, p_aviso jsonb) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare e luna_lab.examenes; v_n integer;
begin
  select * into e from luna_lab.examenes where id = p_examen;
  if e.id is null or not luna_lab.vigente(p_examen, p_trabajador) then return false; end if;
  insert into luna_lab.avisos as a (tenant_id, examen_id, ambito, conversacion, aviso_id, intervencion_id, evento, asunto, trabajador)
    values (e.tenant_id, e.id, e.codigo, p_conversacion, p_aviso->>'id', left(p_aviso->>'intervencion', 60), left(p_aviso->>'evento', 40), left(p_aviso->>'asunto', 40), p_trabajador)
  on conflict (tenant_id, ambito, conversacion, aviso_id) do update set intentos = a.intentos + 1 returning a.intentos into v_n;
  return v_n = 1;
end $$;

-- Parche mínimo de tres funciones: se cambia SOLO el fragmento; si no está (y no estaba ya cambiado), se detiene.
do $$
declare d text;
begin
  -- tomar: el piloto también es obligatorio para los tipos nuevos; los avisos simulados se rehacen junto con los resultados.
  d := pg_get_functiondef('public.luna_lab_tomar(text,text,text,integer,integer)'::regprocedure);
  if d not like '%''examen20''%' then
    if position('if e.tipo in (''examen100'',''envio830'',''morla'',''memoria'') and not exists' in d) = 0 then raise exception 'luna_lab_tomar no tiene el texto esperado'; end if;
    d := replace(d, 'if e.tipo in (''examen100'',''envio830'',''morla'',''memoria'') and not exists', 'if e.tipo in (''examen100'',''envio830'',''morla'',''memoria'',''examen20'',''variantes'') and not exists');
    d := replace(d, 'if e.huella is distinct from p_huella then', 'if e.huella is distinct from p_huella then
    delete from luna_lab.avisos where tenant_id = e.tenant_id and ambito = e.codigo;');
    execute d;
  end if;
  -- panel: tipos nuevos y dependencia solo del piloto.
  d := pg_get_functiondef('public.luna_lab_panel(text,jsonb)'::regprocedure);
  if d not like '%''examen20''%' then
    if position('not in (''verificacion'',''piloto'',''examen100'',''envio830'',''morla'',''memoria'')' in d) = 0 or position('v_prev := v_id;' in d) = 0 then raise exception 'luna_lab_panel no tiene el texto esperado'; end if;
    d := replace(d, 'not in (''verificacion'',''piloto'',''examen100'',''envio830'',''morla'',''memoria'')', 'not in (''verificacion'',''piloto'',''examen100'',''envio830'',''morla'',''memoria'',''examen20'',''variantes'')');
    d := replace(d, 'v_prev := v_id;', 'if r->>''tipo'' in (''verificacion'',''piloto'') then v_prev := v_id; end if;');
    execute d;
  end if;
  -- inventario: sin costo ni margen; suplidor solo de productos activos.
  d := pg_get_functiondef('public.luna_lab_inventario(uuid,text,jsonb)'::regprocedure);
  if d not like '%- ''costo''%' then
    if (length(d) - length(replace(d, 'jsonb_agg(to_jsonb(g))', ''))) / length('jsonb_agg(to_jsonb(g))') <> 2 or position('q.tenant_id = p_tenant and q.codigo in' in d) = 0 then raise exception 'luna_lab_inventario no tiene el texto esperado'; end if;
    d := replace(d, 'jsonb_agg(to_jsonb(g))', 'jsonb_agg(to_jsonb(g) - ''costo'' - ''margen_pct'')');
    d := replace(d, 'q.tenant_id = p_tenant and q.codigo in', 'q.tenant_id = p_tenant and coalesce(q.activo, true) and q.codigo in');
    execute d;
  end if;
end $$;

revoke all on function public.luna_lab_aviso(uuid,uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.luna_lab_aviso(uuid,uuid,text,jsonb) to service_role;
commit;
SELECT public.registrar_migracion('luna_lab_2923d.sql');
