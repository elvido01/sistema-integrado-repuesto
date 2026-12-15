-- El correo del dueño se configura en Vault como luna_morla_destino.
-- Las 11:59 UTC dejan el mensaje listo para el despachador de las 12:00 UTC.
begin;
create schema if not exists luna_privada;
revoke all on schema luna_privada from public,anon,authenticated;
create table if not exists luna_privada.informes (
  dia date primary key, correo_id bigint not null, generado timestamptz not null default now()
);
revoke all on luna_privada.informes from public,anon,authenticated;

create or replace function luna_privada.resumen(dia date)
returns jsonb language sql stable security invoker set search_path='' as $$
with periodo as (
 select '00000000-0000-0000-0000-000000000001'::uuid empresa,
 greatest(dia::timestamp at time zone 'America/Santo_Domingo','2026-12-15 13:28:40.321-04'::timestamptz) desde,
 (dia+1)::timestamp at time zone 'America/Santo_Domingo' hasta
), base as (
 select a.id,a.tenant_id,a.conversation_id chat,a.created_at,a.decision,a.intencion,a.motivo,a.pregunta,
 a.modelo, a.herramientas, c.cliente_id, p.hasta,
 coalesce(a.decision='respondio' and m.sender_type='agent' and m.status in ('sent','delivered','read'),false) enviado,
 coalesce(m.message_text,'') respuesta
 from periodo p join public.crm_agente_acciones a on a.tenant_id=p.empresa and a.created_at>=p.desde and a.created_at<p.hasta
 join public.sales_conversations c on c.tenant_id=p.empresa and c.id=a.conversation_id
 left join public.sales_messages m on m.tenant_id=p.empresa and m.id=a.enviado_message_id and m.conversation_id=a.conversation_id
 where not public._ia_conversacion_excluida(c.id)
), luna as (
 select b.*, decision='escalo' derivado,
 case when decision='escalo' then
   case when intencion in ('negociacion','reclamo','pago_financiamiento','pide_persona','cierre','duda_tecnica')
       or motivo ~* 'suplidor|disponibilidad reciente|validación comercial|foto|transcripci|descuento|rebaja|garantía|compatibilidad' then 'Justificada'
     when intencion in ('pedido','precio','existencia') and motivo ~* 'aclar|pieza|modelo|sin consultar|dato|pregunt'
       then 'Posiblemente evitable'
     else 'Revisar derivación' end end clase,
 case when enviado then
   case when respuesta ~* '(agotad[ao]|no (lo |la )?tenemos)' and respuesta ~* '(en stock|sí tenemos|hay disponible)' then 'Contrastar disponibilidad por variante'
     when pregunta ~* 'caja (de )?(cloche|clutch|embrague)' and pregunta !~* 'kit|reparaci' and respuesta ~* 'reparaci|kit' and respuesta like '%$%' then 'Verificar caja completa frente a reparación'
     when respuesta ~* 'te lo consigo|te la consigo|te llega|te garantizo' then 'Verificar promesa de entrega'
     when respuesta ~* '[$]|pesos|agotad[ao]|disponible|tenemos|en stock|compatible|le sirve' and coalesce(herramientas::text,'') in ('','[]','null','{}') then 'Afirmación comercial sin consulta registrada'
     when respuesta ~* '[$]|pesos|agotad[ao]|disponible|tenemos|en stock|compatible|le sirve' then 'Contrastar precio, variante y existencia histórica'
   end end riesgo
 from base b where modelo='gpt-6-luna'
), ultimas as (
 select distinct on(chat) * from luna where (enviado or derivado)
 order by chat,created_at desc,id
), pendientes as (
 select u.chat,case when derivado then 'Revisar atención del vendedor' else 'Revisar seguimiento de cotización' end accion
 from ultimas u where (intencion in ('pedido','precio','existencia','cierre','negociacion','escoge') or respuesta like '%$%')
 and u.created_at<=now()-interval '2 hours'
 and not exists(select from public.sales_messages m where m.tenant_id=u.tenant_id and m.conversation_id=u.chat
   and m.created_at>u.created_at and m.created_at<least(now(),u.hasta+interval '7 hours 59 minutes')
   and m.status in ('sent','delivered','read','received') and not exists(select from public.crm_agente_acciones z
     where z.tenant_id=u.tenant_id and z.enviado_message_id=m.id and z.id=u.id))
 and not exists(select from public.facturas f where f.tenant_id=u.tenant_id and f.cliente_id=u.cliente_id
   and f.fecha::date between dia and dia+1 and lower(coalesce(f.estado::text,'')) not in ('anulada','anulado','cancelada','cancelado'))
), chats as (
 select chat,bool_or(enviado) atendido,bool_or(derivado) derivado,
 bool_or(clase='Posiblemente evitable') evitable,
 bool_or(riesgo is not null) revisar,
 string_agg(to_char(created_at at time zone 'America/Santo_Domingo','HH24:MI')||' · '||
 case when enviado then 'Respuesta enviada' when derivado then clase when decision='respondio' then 'Envío sin verificar' else 'Omitido o sin respuesta' end||
 case when intencion in ('precio','existencia','pedido','negociacion','reclamo','envio','cierre','saludo','horario','ubicacion','duda_tecnica','pide_persona','pago_financiamiento') then ' ('||intencion||')' else '' end||
 coalesce(' · '||riesgo,''),'<br>' order by created_at) detalle
 from luna group by chat
)
select jsonb_build_object(
 'atendidos',count(*) filter(where atendido),'derivados',count(*) filter(where derivado),
 'ambos',count(*) filter(where atendido and derivado),'evitables',count(*) filter(where evitable),
 'riesgos',count(*) filter(where revisar),'oportunidades',count(p.chat),
 'mensajes',(select count(*) from luna where enviado),
 'omitidas',(select count(*) from luna where decision='omitido'),
 'sin_confirmar',(select count(*) from luna where decision='respondio' and not enviado),
 'otras',(select count(*) from base where modelo is distinct from 'gpt-6-luna'),
 'detalle',coalesce(string_agg('<p><b>Chat '||left(c.chat::text,10)||'</b><br>'||detalle||
 coalesce('<br><b>'||p.accion||'</b>','')||'</p>','' order by p.accion nulls last,revisar desc,evitable desc,c.chat),'Sin acciones de Luna registradas.'))
from chats c left join pendientes p using(chat);
$$;

create or replace function luna_privada.encolar()
returns integer language plpgsql security invoker set search_path='' as $$
declare
 fecha date; r jsonb; destino text; correo bigint; n int:=0;
 hoy date:=(now() at time zone 'America/Santo_Domingo')::date;
 empresa constant uuid:='00000000-0000-0000-0000-000000000001';
begin
 if not pg_try_advisory_xact_lock(hashtext('auditoria-luna-morla')) then return 0; end if;
 if not exists(select from public.config_empresa where tenant_id=empresa and nombre='REPUESTOS MORLA') then raise exception 'Empresa incorrecta'; end if;
 select decrypted_secret into strict destino from vault.decrypted_secrets where name='luna_morla_destino';
 for fecha in select date '2026-12-15'+i from generate_series(0,hoy-date '2026-12-15'-1) i
 where not exists(select from luna_privada.informes where dia=date '2026-12-15'+i) order by i limit 10 loop
  r:=luna_privada.resumen(fecha);
  insert into public.correos_pendientes(empresa_id,para,tipo,asunto,html)
  values(empresa,destino,'auditoria_luna','Auditoría de Luna · Repuestos Morla · '||fecha,
    format('<div style="font:16px/1.5 Arial;color:#162942;max-width:680px"><h2>Repuestos Morla · Luna</h2><p>%s · Hora dominicana%s</p>
    <h3>Atención</h3><p>%s chats atendidos · %s mensajes enviados · %s chats derivados · %s en ambos grupos.</p>
    <p>%s omisiones · %s envíos sin confirmar · %s acciones de otras fuentes.</p>
    <h3>Derivaciones</h3><p>%s chats con derivaciones posiblemente evitables. Revisar si bastaba pedir modelo, pieza o foto.</p>
    <h3>Errores comerciales</h3><p>%s chats para contrastar. Los importes y la existencia requieren evidencia del momento de la consulta.</p>
    <h3>Oportunidades de venta</h3><p>%s chats con posible falta de seguimiento. Revisar el pedido antes de contactar al cliente.</p>
    <p>Detección por reglas. Los indicadores no confirman por sí solos un error o una venta perdida. Se excluyen las conversaciones privadas.</p>
    <h3>Detalle de Luna</h3>%s</div>',
    fecha,case when fecha='2026-12-15' then ' · Desde las 13:28:40' else '' end,
    r->>'atendidos',r->>'mensajes',r->>'derivados',r->>'ambos',r->>'omitidas',r->>'sin_confirmar',r->>'otras',
    r->>'evitables',r->>'riesgos',r->>'oportunidades',r->>'detalle'))
  returning id into correo;
  insert into luna_privada.informes(dia,correo_id) values(fecha,correo);
  n:=n+1;
 end loop;
 return n;
end $$;
revoke all on all functions in schema luna_privada from public,anon,authenticated;
select cron.schedule('luna-morla-auditoria-diaria','59 11 * * *','select luna_privada.encolar()');
commit;
