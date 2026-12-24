-- Reversión de sql/luna_lab_312b_identidad.sql: vuelve a la identidad por usuario activo (2.9.2.3-C) y quita las copias.
create or replace function public.luna_lab_inventario(p_tenant uuid, p_op text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid; r jsonb;
begin
  perform set_config('transaction_read_only', 'on', true);
  if current_setting('transaction_read_only') <> 'on' then raise exception 'no es solo lectura'; end if;
  if not exists (select 1 from luna_lab.empresas where tenant_id = p_tenant) then raise exception 'Empresa sin laboratorio' using errcode = '42501'; end if;
  if p_op = 'solo_lectura' then return to_jsonb(current_setting('transaction_read_only')); end if;
  select user_id into v_uid from public.usuario_tenant_activo where tenant_id = p_tenant order by user_id limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', v_uid)::text, true);
  perform set_config('request.jwt.claim.sub', coalesce(v_uid::text, ''), true);
  if public.get_user_tenant() is distinct from p_tenant then raise exception 'la identidad de lectura no resolvió la empresa'; end if;
  if p_op = 'buscar' then
    select coalesce(jsonb_agg(to_jsonb(g)), '[]'::jsonb) into r
      from public.get_productos_paginados(least((p->>'limite')::integer, 100), 0, left(p->>'termino', 200), left(p->>'marca', 200), left(p->>'modelo', 200), coalesce((p->>'incluirCero')::boolean, true)) g;
  elsif p_op = 'presentaciones' then
    select coalesce(jsonb_agg(jsonb_build_object('producto_id', pr.producto_id, 'tipo', pr.tipo, 'cantidad', pr.cantidad, 'precio1', pr.precio1, 'afecta_ft', pr.afecta_ft)), '[]'::jsonb) into r
      from public.presentaciones pr join public.productos q on q.id = pr.producto_id where q.tenant_id = p_tenant and pr.producto_id in (select x::uuid from jsonb_array_elements_text(p->'ids') x);
  elsif p_op = 'equivalentes' then
    if not exists (select 1 from public.productos where id = (p->>'id')::uuid and tenant_id = p_tenant) then return '[]'::jsonb; end if;
    select coalesce(jsonb_agg(to_jsonb(g)), '[]'::jsonb) into r from public.sugerir_equivalentes_disponibles((p->>'id')::uuid) g;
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
drop function if exists luna_lab.productos_paginados(integer,integer,text,text,text,boolean,text);
drop function if exists luna_lab.equivalentes_disponibles(uuid);
drop table if exists luna_lab.copias;
SELECT public.registrar_migracion('luna_lab_312b_identidad_revertir.sql');
