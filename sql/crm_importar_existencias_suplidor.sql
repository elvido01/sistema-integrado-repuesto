-- Lista parcial de existencias confirmadas por un suplidor local. La fecha es
-- la de la confirmación y nunca se renueva por volver a importar el archivo.
create or replace function public.crm_importar_existencias_suplidor(
 p_empresa uuid,p_local uuid,p_filas jsonb,p_guardar boolean default false
) returns integer language plpgsql security invoker set search_path='' as $fn$
declare
 t uuid:=public.get_user_tenant(); u uuid:=auth.uid(); proveedor uuid;
 r record; producto uuid; n int:=0; ids uuid[]:='{}'; claves text[]:='{}';
begin
 if t is null or p_empresa is distinct from t or u is null or not (
  exists(select 1 from public.profiles where id=u and tenant_id=t and role in ('owner','admin'))
  or exists(select 1 from public.usuarios_empresas where user_id=u and tenant_id=t and rol in ('owner','admin'))
 ) then raise exception 'Solo administrador de la empresa activa' using errcode='42501'; end if;
 if jsonb_typeof(p_filas) is distinct from 'array' or jsonb_array_length(p_filas) not between 1 and 500
 then raise exception 'Se requieren entre 1 y 500 filas'; end if;
 select l.proveedor_id into proveedor from public.suplidores_locales l
 where l.tenant_id=t and l.id=p_local and l.activo for update;
 if not found then raise exception 'Suplidor inactivo o de otra empresa'; end if;
 for r in select * from jsonb_to_recordset(p_filas) as x(codigo text, externo text, cantidad integer, fecha timestamptz)
 loop
  n:=n+1;
  if nullif(btrim(r.codigo),'') is null or nullif(btrim(r.externo),'') is null
   or length(r.externo)>100 or r.cantidad is null or r.cantidad<0 or r.fecha is null
   or r.fecha not between now()-interval '24 hours' and now()
  then raise exception 'Fila % con valores inválidos o fecha fuera de vigencia',n; end if;
  select (array_agg(p.id))[1] into producto from public.productos p
    where p.tenant_id=t and p.activo and p.codigo=btrim(r.codigo) having count(*)=1;
  if producto is null or producto=any(ids) or upper(btrim(r.externo))=any(claves)
  then raise exception 'Fila % con producto ambiguo, desconocido o repetido',n; end if;
  ids:=array_append(ids,producto); claves:=array_append(claves,upper(btrim(r.externo)));
  if exists(select 1 from public.producto_suplidor_equivalencias e
    where e.tenant_id=t and e.suplidor_local_id=p_local and
    ((e.producto_id=producto and (upper(btrim(e.codigo_suplidor))<>upper(btrim(r.externo)) or e.actualizado_at>=r.fecha))
    or (e.producto_id<>producto and upper(btrim(e.codigo_suplidor))=upper(btrim(r.externo)))))
    or exists(select 1 from public.compras_codigos_suplidor a where a.tenant_id=t and a.suplidor_id=proveedor
      and upper(btrim(a.codigo_suplidor))=upper(btrim(r.externo)) and a.producto_id<>producto)
  then raise exception 'Fila % con equivalencia conflictiva o confirmación ya registrada',n; end if;
  if p_guardar then
    insert into public.producto_suplidor_equivalencias as e
      (tenant_id,producto_id,suplidor_local_id,codigo_suplidor,existencia_suplidor,disponible,actualizado_at)
      values(t,producto,p_local,btrim(r.externo),r.cantidad,r.cantidad>0,r.fecha)
    on conflict(tenant_id,producto_id,suplidor_local_id) do update set
      existencia_suplidor=excluded.existencia_suplidor, disponible=excluded.disponible,
      actualizado_at=excluded.actualizado_at, updated_at=now()
      where e.actualizado_at<excluded.actualizado_at and upper(btrim(e.codigo_suplidor))=upper(excluded.codigo_suplidor);
    if not found then raise exception 'Cambió la fila %, revise de nuevo',n; end if;
  end if;
 end loop;
 return n;
end $fn$;
revoke all on function public.crm_importar_existencias_suplidor(uuid,uuid,jsonb,boolean) from public,anon;
grant execute on function public.crm_importar_existencias_suplidor(uuid,uuid,jsonb,boolean) to authenticated;
