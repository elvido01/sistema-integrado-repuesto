-- Solo antecedentes. No se deriva stock, precio ni plazo de una compra.
create or replace function public.crm_antecedentes_suplidores(empresa uuid, productos_ids uuid[])
returns table(producto_id uuid, compra_anterior boolean, codigo_conocido boolean)
language sql stable security invoker set search_path=''
as $consulta$
with fuentes as (
  select d.producto_id, c.suplidor_id, 'compra' as fuente
  from public.compras c join public.compras_detalle d on d.compra_id=c.id and d.tenant_id=c.tenant_id
  where c.tenant_id = empresa and d.producto_id = any(productos_ids)
    and c.estado in ('PAGADA','PENDIENTE') and d.cantidad>0
  union all
  select a.producto_id,a.suplidor_id,'codigo'
  from public.compras_codigos_suplidor a
  where a.tenant_id = empresa and a.producto_id = any(productos_ids)
    and nullif(btrim(a.codigo_suplidor),'') is not null
    and not exists (select 1 from public.compras_codigos_suplidor b
      where b.tenant_id=a.tenant_id and b.suplidor_id=a.suplidor_id
        and upper(btrim(b.codigo_suplidor))=upper(btrim(a.codigo_suplidor)) and b.producto_id<>a.producto_id)
)
select f.producto_id, bool_or(f.fuente='compra') as compra_anterior,
  bool_or(f.fuente='codigo') as codigo_conocido
from fuentes f
join public.proveedores v on v.id=f.suplidor_id and v.tenant_id=empresa and v.activo
join public.productos p on p.id=f.producto_id and p.tenant_id=empresa and p.activo
where empresa=public.get_user_tenant() and cardinality(productos_ids) between 1 and 50
group by f.producto_id
$consulta$;
revoke all on function public.crm_antecedentes_suplidores(uuid,uuid[]) from public,anon;
grant execute on function public.crm_antecedentes_suplidores(uuid,uuid[]) to authenticated;
