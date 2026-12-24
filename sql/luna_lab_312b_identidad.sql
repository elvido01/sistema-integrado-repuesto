-- (24/12/2026) Luna 3.1.2-B §3.3 — IDENTIDAD TÉCNICA DEL LABORATORIO (solo el esquema privado luna_lab).
--
-- Antes: luna_lab_inventario se hacía pasar por el primer usuario con la empresa ACTIVA en usuario_tenant_activo.
-- Si nadie tenía Morla activa en ese momento, la lectura fallaba («la identidad de lectura no resolvió la empresa»):
-- el examen EX-0122 se cortó así en 60/105.
-- Ahora: no se usa ninguna persona ni sesión. El laboratorio lee con COPIAS PRIVADAS del buscador de Ventas
-- (get_productos_paginados) y de sugerir_equivalentes_disponibles, idénticas salvo UNA cosa: la empresa no sale de
-- get_user_tenant() sino del parámetro de la ejecución (validado contra luna_lab.empresas), puesto por esta función
-- en un ajuste local de la transacción (luna_lab.tenant).
--   · Mismo resultado que ve un vendedor (es el mismo código, copiado de la base al aplicar este archivo).
--   · Si alguien cambia el buscador de Ventas, la huella (md5) ya no coincide y el laboratorio se DETIENE (falla cerrado)
--     hasta volver a correr este archivo: nunca lee con una copia vieja sin saberlo.
--   · Las copias no las puede ejecutar nadie desde la API (ni anon ni authenticated ni service_role): solo esta función.
--   · Transacción de solo lectura (como antes). RLS no se toca. Las funciones de producción no se tocan.
create table if not exists luna_lab.copias (
  nombre text primary key, origen text not null, md5_origen text not null, copiado_en timestamptz not null default now()
);
revoke all on luna_lab.copias from public, anon, authenticated;

do $$
declare
  v_src text; v_def text; v_n int;
  c record;
begin
  for c in select * from (values
    ('productos_paginados', 'public.get_productos_paginados(integer,integer,text,text,text,boolean,text)'),
    ('equivalentes_disponibles', 'public.sugerir_equivalentes_disponibles(uuid)')) t(nombre, origen)
  loop
    v_src := pg_get_functiondef(c.origen::regprocedure);
    v_n := (length(v_src) - length(replace(v_src, 'get_user_tenant()', ''))) / length('get_user_tenant()');
    if v_n <> 1 then raise exception 'copia %: se esperaba 1 uso de get_user_tenant() y hay %', c.nombre, v_n; end if;
    v_def := regexp_replace(v_src, 'CREATE OR REPLACE FUNCTION public\.[a-z_]+\(', 'CREATE OR REPLACE FUNCTION luna_lab.' || c.nombre || '(');
    if v_def = v_src then raise exception 'copia %: no se pudo renombrar', c.nombre; end if;
    v_def := replace(v_def, 'public.get_user_tenant()', $r$nullif(current_setting('luna_lab.tenant', true), '')::uuid$r$);
    if position('get_user_tenant' in v_def) > 0 then raise exception 'copia %: quedó get_user_tenant', c.nombre; end if;
    execute v_def;
    execute format('alter function luna_lab.%I set search_path = public', c.nombre);
    execute format('revoke all on function %s from public, anon, authenticated, service_role',
      (select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'luna_lab' and p.proname = c.nombre));
    insert into luna_lab.copias(nombre, origen, md5_origen) values (c.nombre, c.origen, md5(v_src))
      on conflict (nombre) do update set origen = excluded.origen, md5_origen = excluded.md5_origen, copiado_en = now();
  end loop;
end $$;

create or replace function public.luna_lab_inventario(p_tenant uuid, p_op text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb; c record;
begin
  perform set_config('transaction_read_only', 'on', true);
  if current_setting('transaction_read_only') <> 'on' then raise exception 'no es solo lectura'; end if;
  if p_tenant is null or not exists (select 1 from luna_lab.empresas where tenant_id = p_tenant) then raise exception 'Empresa sin laboratorio' using errcode = '42501'; end if;
  if p_op = 'solo_lectura' then return to_jsonb(current_setting('transaction_read_only')); end if;
  -- La copia del buscador tiene que ser la del código vigente de Ventas.
  for c in select * from luna_lab.copias loop
    if md5(pg_get_functiondef(c.origen::regprocedure)) <> c.md5_origen then
      raise exception 'el buscador de Ventas cambió (%): volver a correr sql/luna_lab_312b_identidad.sql', c.origen;
    end if;
  end loop;
  -- Identidad técnica: la empresa de ESTA ejecución, sin usuario ni sesión. Ajuste local de la transacción.
  perform set_config('luna_lab.tenant', p_tenant::text, true);
  if p_op = 'identidad' then
    return jsonb_build_object('tenant', current_setting('luna_lab.tenant', true), 'usuario', null, 'sesion_humana', false,
      'copias', (select jsonb_agg(jsonb_build_object('nombre', nombre, 'copiado_en', copiado_en)) from luna_lab.copias));
  elsif p_op = 'buscar' then
    select coalesce(jsonb_agg(to_jsonb(g)), '[]'::jsonb) into r
      from luna_lab.productos_paginados(least(coalesce((p->>'limite')::integer, 50), 100), 0, left(p->>'termino', 200), left(p->>'marca', 200), left(p->>'modelo', 200), coalesce((p->>'incluirCero')::boolean, true)) g;
  elsif p_op = 'presentaciones' then
    select coalesce(jsonb_agg(jsonb_build_object('producto_id', pr.producto_id, 'tipo', pr.tipo, 'cantidad', pr.cantidad, 'precio1', pr.precio1, 'afecta_ft', pr.afecta_ft)), '[]'::jsonb) into r
      from public.presentaciones pr join public.productos q on q.id = pr.producto_id where q.tenant_id = p_tenant and pr.producto_id in (select x::uuid from jsonb_array_elements_text(p->'ids') x);
  elsif p_op = 'equivalentes' then
    if not exists (select 1 from public.productos where id = (p->>'id')::uuid and tenant_id = p_tenant) then return '[]'::jsonb; end if;
    select coalesce(jsonb_agg(to_jsonb(g)), '[]'::jsonb) into r from luna_lab.equivalentes_disponibles((p->>'id')::uuid) g;
  elsif p_op = 'suplidor' then
    select coalesce(jsonb_agg(distinct q.codigo), '[]'::jsonb) into r from public.productos q join public.producto_suplidor_equivalencias e on e.producto_id = q.id and e.tenant_id = q.tenant_id
      join public.suplidores_locales s on s.id = e.suplidor_local_id and s.tenant_id = q.tenant_id
      where q.tenant_id = p_tenant and q.codigo in (select jsonb_array_elements_text(p->'codigos')) and s.activo and e.disponible and e.existencia_suplidor >= 1 and e.actualizado_at > now() - interval '24 hours';
  elsif p_op = 'metadatos' then
    select jsonb_build_object('marcas', (select coalesce(jsonb_agg(nombre), '[]'::jsonb) from public.marcas where tenant_id = p_tenant), 'modelos', (select coalesce(jsonb_agg(nombre), '[]'::jsonb) from public.modelos where tenant_id = p_tenant),
      'tienda', (select jsonb_build_object('nombre', nombre, 'direccion1', direccion1, 'crm_agente_info', crm_agente_info) from public.config_empresa where tenant_id = p_tenant)) into r;
  else raise exception 'operación no permitida'; end if;
  return r;
end $$;
revoke all on function public.luna_lab_inventario(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.luna_lab_inventario(uuid, text, jsonb) to service_role;

SELECT public.registrar_migracion('luna_lab_312b_identidad.sql');

-- Pruebas: sin ninguna sesión humana, la identidad resuelve la empresa del laboratorio y el buscador devuelve filas.
select (select count(*) from public.usuario_tenant_activo u join luna_lab.empresas e using (tenant_id)) as sesiones_con_la_empresa_activa,
       public.luna_lab_inventario((select tenant_id from luna_lab.empresas order by creado_en limit 1), 'identidad') as identidad,
       jsonb_array_length(public.luna_lab_inventario((select tenant_id from luna_lab.empresas order by creado_en limit 1), 'buscar', '{"termino":"centro clutch tvs","limite":5}')) as filas_buscar;
