-- Sin filas se mantiene el comportamiento anterior de cada empresa.
create table public.crm_ia_config (
  tenant_id uuid primary key,
  modo text not null check (modo in ('anterior','prueba','luna')),
  actualizado_por uuid not null,
  verificado_en timestamptz,
  actualizado_en timestamptz not null default now()
);
alter table public.crm_ia_config enable row level security;
revoke all on public.crm_ia_config from public, anon, authenticated;
grant select on public.crm_ia_config to service_role;
grant update(verificado_en) on public.crm_ia_config to service_role;

-- La empresa viene de la sesión incluso en cuentas con varias empresas.
create function public.crm_ia_modelos(p_modo text default null, p_empresa uuid default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  t uuid := public.get_user_tenant();
  u uuid := auth.uid();
  puede boolean;
  actual text;
  prueba timestamptz;
begin
  if t is null or u is null then raise exception 'Sin empresa activa'; end if;
  puede := exists(select 1 from public.profiles where id=u and tenant_id=t and role in ('owner','admin'))
        or exists(select 1 from public.usuarios_empresas where user_id=u and tenant_id=t and rol in ('owner','admin'));
  if p_modo is not null then
    perform 1 from public.crm_ia_config where tenant_id=t for update;
  end if;
  select modo,verificado_en into actual,prueba from public.crm_ia_config where tenant_id=t;
  if p_modo is not null then
    if not puede then raise exception 'Solo el dueño o administrador' using errcode='42501'; end if;
    if p_empresa is distinct from t then raise exception 'Cambió la empresa activa'; end if;
    if p_modo not in ('anterior','prueba','luna') then raise exception 'Modo inválido'; end if;
    if p_modo <> 'anterior' and public._crm_agente_plan_ok(t) is not true then raise exception 'Plan sin agente CRM'; end if;
    if p_modo='luna' and (actual is distinct from 'prueba' or prueba is null or prueba < now()-interval '24 hours')
      then raise exception 'Verifica Luna en modo prueba antes de activarlo'; end if;
    if p_modo<>'luna' then prueba := null; end if;
    insert into public.crm_ia_config(tenant_id,modo,actualizado_por) values(t,p_modo,u)
    on conflict (tenant_id) do update set modo=excluded.modo, actualizado_por=u, actualizado_en=now(), verificado_en=prueba;
    actual := p_modo;
  end if;
  return jsonb_build_object('modo',coalesce(actual,'anterior'),'puede',puede,'empresa',t,'verificado_en',prueba);
end;
$$;
revoke all on function public.crm_ia_modelos(text,uuid) from public, anon;
grant execute on function public.crm_ia_modelos(text,uuid) to authenticated;
