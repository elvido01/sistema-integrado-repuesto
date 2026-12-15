-- Etapa 2.7 — sección "Seguimiento comercial" en la auditoría diaria de Luna.
-- Conserva TODO lo demás de sql/luna_auditoria_morla.sql: horario (11:59 UTC
-- = 7:59 hora dominicana, lo despacha el envío de las 8:00), destinatario
-- (Vault luna_morla_destino) y el resto del informe. El único cambio en
-- encolar() es un %s más con luna_privada.resumen_27_html(fecha); si la 2.7
-- no está instalada o falla, la sección se omite y el correo sale igual.
-- No se reprograma el cron ni se envían correos de prueba.
-- Reversión: correr de nuevo sql/luna_auditoria_morla.sql (sin la línea de cron.schedule) y
--   drop function luna_privada.resumen_27_html(date);
begin;

create or replace function luna_privada.resumen_27_html(dia date) returns text
language plpgsql stable security invoker set search_path = '' as $f$
declare
  e constant uuid := '00000000-0000-0000-0000-000000000001';
  d1 timestamptz := dia::timestamp at time zone 'America/Santo_Domingo';
  d2 timestamptz := (dia + 1)::timestamp at time zone 'America/Santo_Domingo';
  cfg record;
  m jsonb;
  bloqueos text;
begin
  select * into cfg from luna_privada.config_27 where empresa = e;
  if not found then return null; end if;
  m := luna_privada.metricas_27(e, d1, d2, null);
  select string_agg(motivo || ' ' || n, ' · ' order by n desc, motivo) into bloqueos from (
    select motivo, count(distinct oportunidad) n from luna_privada.eventos_27
     where empresa = e and creado >= d1 and creado < d2 and tipo in ('bloqueo', 'cierre', 'reserva_negada')
     group by motivo) x;
  return format('<h3>Seguimiento comercial (Luna 2.7)</h3>
    <p>Modo: <b>%s</b>%s · Envío real: <b>%s</b>.</p>
    <p>%s cotizaciones sin respuesta detectadas · %s seguimientos que Luna habría hecho · %s clientes que ya habían comprado.</p>
    <p>%s casos bloqueados por seguridad · %s duplicados evitados · %s conversaciones recuperadas · %s enviados.</p>
    <p>Ventas relacionadas: %s confirmadas · %s posibles (no se atribuyen a Luna sin el producto cotizado).</p>
    <p>%s casos esperan revisión humana (identidad dudosa, compra no verificable, agotado o pedido pendiente).</p>
    <p style="color:#5b6b7f">Motivos: %s</p>',
    cfg.modo, case when cfg.pausa then ' (EN PAUSA)' else '' end,
    case when cfg.envio_real_autorizado then 'autorizado' else 'NO autorizado' end,
    (select count(*) from luna_privada.oportunidades_27 where empresa = e and creado >= d1 and creado < d2),
    (select count(*) from luna_privada.oportunidades_27 where empresa = e and simulado_en >= d1 and simulado_en < d2),
    (select count(distinct oportunidad) from luna_privada.eventos_27 where empresa = e and creado >= d1 and creado < d2
       and motivo in ('compra_confirmada', 'compro_cotizado', 'compro_otro', 'compra_parcial')),
    (select count(distinct oportunidad) from luna_privada.eventos_27 where empresa = e and creado >= d1 and creado < d2
       and tipo in ('bloqueo', 'cierre', 'reserva_negada')),
    m->>'duplicados_bloqueados', m->>'respondieron', m->>'enviados',
    m->'ventas'->>'enviados_confirmadas', m->'ventas'->>'enviados_potenciales',
    (select count(*) from luna_privada.oportunidades_27 where empresa = e and estado in ('nuevo', 'evaluado')
       and motivo in ('identidad_ambigua', 'compra_no_verificable', 'sin_telefono', 'producto_agotado', 'pedido_pendiente')),
    coalesce(bloqueos, 'sin bloqueos registrados'));
exception when others then
  return null;  -- la sección nunca tumba el correo diario
end $f$;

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
end $$;
revoke all on all functions in schema luna_privada from public,anon,authenticated;
commit;
SELECT public.registrar_migracion('luna_seguimiento_27_auditoria.sql');
