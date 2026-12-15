-- Etapa 2.7. Instalación pasiva. No cambia el cron que crea fichas ni envía mensajes.
begin;
create schema if not exists luna_privada;
revoke all on schema luna_privada from public,anon,authenticated;
create table if not exists luna_privada.config_27(
 empresa uuid primary key, activo boolean not null default false,
 llave uuid not null default gen_random_uuid()
);
insert into luna_privada.config_27(empresa) values('00000000-0000-0000-0000-000000000001')
on conflict do nothing;
-- Consentimiento documentado para una sola cotización. Si no hay vínculo de
-- facturación se necesita además revisión humana posterior a la cotización.
create table if not exists luna_privada.permiso_27(
 empresa uuid not null, precio uuid not null, telefono text not null,
 registrado timestamptz not null default now(), sin_compra_verificada boolean not null default false,
 revocado boolean not null default false, primary key(empresa,precio)
);
create table if not exists luna_privada.intentos_27(
 id uuid primary key default gen_random_uuid(), empresa uuid not null, precio uuid not null,
 ficha uuid not null, chat uuid not null, telefono text not null, cliente uuid,
 reservado timestamptz not null default clock_timestamp(), externo text,
 unique(empresa,precio), unique(empresa,ficha), unique(empresa,externo)
);
create index if not exists luna27_tel on luna_privada.intentos_27(empresa,telefono,reservado);
revoke all on luna_privada.config_27,luna_privada.permiso_27,luna_privada.intentos_27 from public,anon,authenticated;

create or replace view luna_privada.candidatos_27 with (security_invoker=true) as
with fuente as (
 select s.id ficha,s.tenant_id empresa,c.id chat,c.metadata->>'zernio_conversation_id' conversacion,
 c.metadata->>'zernio_account_id' cuenta,coalesce(s.cliente_id,c.cliente_id) cliente,
 right(regexp_replace(c.customer_phone,'[^0-9]','','g'),10) telefono,
 p.id precio,p.momento, u.momento ultimo,c.assigned_to,
 public._ia_conversacion_excluida(c.id) excluido
 from public.crm_seguimiento s
 join luna_privada.config_27 cfg on cfg.empresa=s.tenant_id
 join public.config_empresa e on e.tenant_id=s.tenant_id and e.feat_seguimiento_auto and e.crm_agente_modo in ('auto','auto_limitado')
 join public.crm_ia_config ia on ia.tenant_id=s.tenant_id and ia.modo='luna'
 join public.sales_conversations c on c.id=s.conversation_id and c.tenant_id=s.tenant_id
 join public.zernio_cuentas z on z.tenant_id=c.tenant_id and z.activo and z.zernio_account_id=c.metadata->>'zernio_account_id'
 join lateral (
   select m.id,coalesce(m.enviado_en,m.created_at) momento from public.sales_messages m
   where m.tenant_id=c.tenant_id and m.conversation_id=c.id and m.sender_type='agent'
     and m.status in ('sent','delivered','read') and public.crm_texto_es_precio(m.message_text)
     and coalesce(m.enviado_en,m.created_at)<=s.creado_en
   order by coalesce(m.enviado_en,m.created_at) desc,m.created_at desc,m.id limit 1
 ) p on true
 join lateral (
   select max(coalesce(m.enviado_en,m.created_at)) momento from public.sales_messages m
   where m.tenant_id=c.tenant_id and m.conversation_id=c.id and m.sender_type='user' and m.status='received'
 ) u on u.momento is not null
 where s.creado_por='auto' and s.estado='precio_enviado' and s.actualizado_en=s.creado_en
   and s.factura_id is null and s.solicitud_id is null
   and c.platform='whatsapp' and c.metadata->>'source'='zernio'
   and nullif(c.metadata->>'zernio_conversation_id','') is not null
   and (s.cliente_id is null or c.cliente_id is null or s.cliente_id=c.cliente_id)
   and regexp_replace(c.customer_phone,'[^0-9]','','g') ~ '^1?(809|829|849)[0-9]{7}$'
   and p.momento>now()-interval '24 hours' and public._crm_agente_plan_ok(s.tenant_id)
)
select f.*,
 (perm.precio is not null and not perm.revocado and perm.registrado>=f.momento) consentimiento,
 ((f.cliente is null and not coalesce(perm.sin_compra_verificada,false))
   or exists(select from public.facturas v left join public.clientes cl on cl.tenant_id=v.tenant_id and cl.id=v.cliente_id
     where v.tenant_id=f.empresa and v.fecha>=date_trunc('day',f.momento at time zone 'America/Santo_Domingo') at time zone 'America/Santo_Domingo'
     and (v.cliente_id=f.cliente or right(regexp_replace(cl.telefono,'[^0-9]','','g'),10)=f.telefono))
   or exists(select from public.crm_seguimiento t where t.tenant_id=f.empresa and t.id<>f.ficha
     and (t.conversation_id=f.chat or t.cliente_id=f.cliente or right(regexp_replace(t.telefono,'[^0-9]','','g'),10)=f.telefono)
     and (t.factura_id is not null or t.estado='comprado') and t.actualizado_en>=f.momento)) compra,
 (f.ultimo>=f.momento or exists(select from public.sales_messages m join public.sales_conversations h
   on h.id=m.conversation_id and h.tenant_id=m.tenant_id where m.tenant_id=f.empresa and m.sender_type='user'
   and (h.id=f.chat or h.cliente_id=f.cliente or right(regexp_replace(h.customer_phone,'[^0-9]','','g'),10)=f.telefono)
   and (coalesce(m.enviado_en,m.created_at)>=f.momento or m.message_text ~* '(no me escrib|no me contact|no mas mensajes|no más mensajes|dar de baja|^stop$|no me interesa)'))) respuesta,
 exists(select from public.sales_messages m join public.sales_conversations h on h.id=m.conversation_id and h.tenant_id=m.tenant_id
   where m.tenant_id=f.empresa and m.sender_type='agent' and m.id<>f.precio
   and (h.id=f.chat or h.cliente_id=f.cliente or right(regexp_replace(h.customer_phone,'[^0-9]','','g'),10)=f.telefono)
   and (m.status='queued' or coalesce(m.enviado_en,m.created_at)>=f.momento)) pendiente,
 (f.assigned_to is not null or exists(select from public.crm_agente_acciones a where a.tenant_id=f.empresa
    and a.conversation_id=f.chat and a.decision='escalo' and a.created_at>=f.ultimo)) humano,
 exists(select from luna_privada.intentos_27 t where t.empresa=f.empresa and
   (t.precio=f.precio or t.ficha=f.ficha or ((t.telefono=f.telefono or t.cliente=f.cliente or t.chat=f.chat)
   and t.reservado>now()-interval '7 days'))) duplicado
from fuente f left join luna_privada.permiso_27 perm on perm.empresa=f.empresa and perm.precio=f.precio and perm.telefono=f.telefono;

create or replace function public.luna_seguimiento_27(p_llave uuid,p_ficha uuid default null,p_precio uuid default null,
 p_intento uuid default null,p_externo text default null,p_texto text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 cfg luna_privada.config_27%rowtype;
 f record;
 intento luna_privada.intentos_27%rowtype;
 reloj timestamptz;
begin
 select * into strict cfg from luna_privada.config_27 where empresa='00000000-0000-0000-0000-000000000001' and llave=p_llave;
 if p_intento is not null then
   if nullif(p_externo,'') is null or nullif(p_texto,'') is null then raise exception 'Falta comprobante';end if;
   update luna_privada.intentos_27 set externo=p_externo where id=p_intento and empresa=cfg.empresa and externo is null returning * into intento;
   if found and not exists(select from public.sales_messages where tenant_id=cfg.empresa and external_message_id=p_externo) then
     insert into public.sales_messages(tenant_id,conversation_id,platform,sender_type,message_type,message_text,status,external_message_id,raw_data)
     values(cfg.empresa,intento.chat,'whatsapp','agent','text',p_texto,'sent',p_externo,jsonb_build_object('autor','seguimiento_luna','intento',intento.id));
   end if;
   return jsonb_build_object('registrado',true);
 end if;
 if p_ficha is null then
   return jsonb_build_object('activo',cfg.activo,'filas',coalesce((select jsonb_agg(jsonb_build_object(
     'ficha',ficha,'precio',precio,'datos',jsonb_build_object('consentimiento',consentimiento,'excluido',excluido,
     'compra',compra,'pendiente',pendiente,'respuesta',respuesta,'humano',humano,'duplicado',duplicado,
     'precioMs',floor(extract(epoch from momento)*1000),'ultimoClienteMs',floor(extract(epoch from ultimo)*1000))))
     from luna_privada.candidatos_27 where empresa=cfg.empresa),'[]'::jsonb));
 end if;
 if not cfg.activo then return null; end if;
 -- Un solo escritor por empresa. Nueva lectura después del bloqueo.
 perform pg_advisory_xact_lock(hashtextextended(cfg.empresa::text,27));
 perform 1 from public.crm_seguimiento where id=p_ficha and tenant_id=cfg.empresa for update;
 select * into f from luna_privada.candidatos_27 where ficha=p_ficha and precio=p_precio and empresa=cfg.empresa
   and consentimiento and not (excluido or compra or respuesta or pendiente or humano or duplicado);
 if not found then return null; end if;
 reloj:=clock_timestamp();
 if (reloj at time zone 'America/Santo_Domingo')::time < time '09:00'
   or (reloj at time zone 'America/Santo_Domingo')::time >= time '18:00'
   or reloj-f.momento<interval '18 hours' or reloj-f.ultimo>=interval '24 hours' or f.ultimo>=f.momento then return null; end if;
 insert into luna_privada.intentos_27(empresa,precio,ficha,chat,telefono,cliente)
 values(cfg.empresa,f.precio,f.ficha,f.chat,f.telefono,f.cliente) on conflict do nothing returning * into intento;
 if not found then return null; end if;
 return jsonb_build_object('id',intento.id,'cuenta',f.cuenta,'conversacion',f.conversacion);
end $$;
revoke all on function public.luna_seguimiento_27(uuid,uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.luna_seguimiento_27(uuid,uuid,uuid,uuid,text,text) to service_role;
commit;
