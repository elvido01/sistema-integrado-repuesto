-- ============================================================================
-- Luna 2.9.2.4 — la auditoría diaria de las 8:00 (luna_privada.encolar, MISMO destinatario y horario)
-- suma un bloque «Motor comercial 2.9.2.4». No crea otro correo ni otro horario.
-- encolar() se toma TAL CUAL está en producción (21/12/2026) y solo se agrega el bloque nuevo.
-- Reversión: sql/luna_2924_auditoria_revertir.sql (deja encolar() exactamente como estaba).
-- ============================================================================
create or replace function luna_privada.resumen_2924_html(dia date) returns text
language plpgsql stable set search_path = '' as $f$
declare r jsonb; e constant uuid := '00000000-0000-0000-0000-000000000001';
begin
  if to_regprocedure('public.luna_prod_resumen_dia(uuid,date)') is null then return null; end if;
  r := public.luna_prod_resumen_dia(e, dia);
  if r is null or r->>'motor' is null then return null; end if;
  return format('<h3>Motor comercial 2.9.2.4 (GPT-6 Luna)</h3>
    <p>Estado al enviar: <b>%s</b>%s · Versiones del día: %s.</p>
    <p><b>Decisiones</b>: %s del motor nuevo · %s en sombra (sin enviar) · %s mensajes enviados · %s conversaciones atendidas por el nuevo.</p>
    <p><b>Acciones del nuevo</b>: %s.</p>
    <p><b>Supervisor</b>: %s propuestas bloqueadas o sustituidas · <b>Errores</b>: %s · <b>Búsquedas</b>: %s · <b>Fotos</b>: %s.</p>
    <p><b>Intervenciones</b>: %s avisos a la tienda · %s derivaciones sin aviso nuevo (mismo caso ya avisado) · %s turnos con compromisos.</p>
    <p><b>Comparación con el anterior</b> (sombra): %s decisiones distintas.</p>
    <p><b>Aprendizaje para 3.1</b> (pendiente de revisión, nada se aplica solo): %s.</p>
    <p><b>Consumo</b>: %s.</p>
    <p><b>Eventos</b>: %s.</p>',
    r->>'motor', case when r->>'motor' = 'controlado' then ' al ' || (r->>'porcentaje') || ' %' else '' end,
    replace(replace(replace(coalesce(nullif((select string_agg(v, ', ') from jsonb_array_elements_text(r->'versiones') v), ''), '—'), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'),
    coalesce(r->'por_modo'->>'nuevo', '0'), coalesce(r->'por_modo'->>'sombra', '0'), r->>'enviadas', r->>'conversaciones',
    coalesce(nullif((select string_agg(k || ' ' || v, ' · ') from jsonb_each_text(r->'por_accion') x(k, v)), ''), 'ninguna'),
    r->>'bloqueadas', r->>'errores', r->>'busquedas',
    coalesce(nullif((select string_agg(k || ' ' || v, ' · ') from jsonb_each_text(r->'fotos') x(k, v)), ''), 'ninguna'),
    r->>'avisos', r->>'derivaciones_sin_aviso_nuevo', r->>'compromisos_recuperados', r->>'diferencias_con_anterior',
    coalesce(nullif((select string_agg(k || ' ' || v, ' · ') from jsonb_each_text(r->'aprendizaje') x(k, v)), ''), 'nada'),
    coalesce(nullif((select string_agg(k || ': ' || (v->>'llamadas') || ' llamadas, US$' || (v->>'usd'), ' · ') from jsonb_each(r->'consumo') x(k, v)), ''), 'sin consumo'),
    replace(replace(replace(coalesce(nullif((select string_agg((v->>'tipo') || coalesce(' → ' || (v->>'a'), '') || coalesce(' (' || (v->>'motivo') || ')', ''), ' · ') from jsonb_array_elements(r->'eventos') v), ''), 'ninguno'), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'));
end $f$;
revoke all on function luna_privada.resumen_2924_html(date) from public;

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
    r->>'evitables',r->>'riesgos',r->>'oportunidades',coalesce(luna_privada.resumen_27_html(fecha),'')||coalesce(luna_privada.resumen_2924_html(fecha),''),r->>'detalle'))
  returning id into correo;
  insert into luna_privada.informes(dia,correo_id) values(fecha,correo);
  n:=n+1;
 end loop;
 return n;
end $function$;

SELECT public.registrar_migracion('luna_2924_auditoria.sql');
