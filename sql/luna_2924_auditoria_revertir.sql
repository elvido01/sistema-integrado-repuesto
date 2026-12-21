-- Luna 2.9.2.4 — deja la auditoría diaria EXACTAMENTE como estaba antes de 2.9.2.4 (encolar del 21/12/2026).
CREATE OR REPLACE FUNCTION luna_privada.encolar()
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
    <h3>Oportunidades de venta</h3><p>%s chats con posible falta de seguimiento. Revisar el pedido antes de contactar al cliente.</p>%s
    <p>Detección por reglas. Los indicadores no confirman por sí solos un error o una venta perdida. Se excluyen las conversaciones privadas.</p>
    <h3>Detalle de Luna</h3>%s</div>',
    fecha,case when fecha='2026-12-15' then ' · Desde las 13:28:40' else '' end,
    r->>'atendidos',r->>'mensajes',r->>'derivados',r->>'ambos',r->>'omitidas',r->>'sin_confirmar',r->>'otras',
    r->>'evitables',r->>'riesgos',r->>'oportunidades',coalesce(luna_privada.resumen_27_html(fecha),''),r->>'detalle'))
  returning id into correo;
  insert into luna_privada.informes(dia,correo_id) values(fecha,correo);
  n:=n+1;
 end loop;
 return n;
end $function$;
drop function if exists luna_privada.resumen_2924_html(date);

SELECT public.registrar_migracion('luna_2924_auditoria_revertir.sql');
