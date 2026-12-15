-- Etapa 2.7 — REVERSIÓN COMPLETA (retira todo lo que instalaron
-- luna_seguimiento_27.sql, luna_seguimiento_27_cron.sql y
-- luna_seguimiento_27_auditoria.sql). No toca Luna ni la auditoría diaria:
-- devuelve encolar() exactamente a la versión de sql/luna_auditoria_morla.sql.
--
-- PARADA INMEDIATA SIN BORRAR NADA (preferible primero):
--   update luna_privada.config_27 set pausa = true, envio_real_autorizado = false;
--   select cron.unschedule('luna-27-enviar');
--
-- Después de correr este archivo, retirar la función:
--   npx supabase functions delete luna-seguimiento --project-ref zdvxowpuklbypweyqqki
-- Las exclusiones que se hayan anotado en public.crm_no_seguir se conservan
-- (son decisiones de clientes, no de la 2.7).
begin;

select cron.unschedule(jobname) from cron.job where jobname in ('luna-27-evaluar', 'luna-27-enviar');

-- Auditoría diaria: versión original, sin la sección 2.7.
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
drop function if exists luna_privada.resumen_27_html(date);

drop function if exists public.luna27_por_enviar(uuid);
drop function if exists public.luna27_reservar(uuid, uuid);
drop function if exists public.luna27_resultado(uuid, uuid, text, text, jsonb);
drop function if exists public.luna27_panel(date, date, uuid, text);
drop function if exists public.luna27_config_guardar(jsonb);
drop function if exists public.luna27_pausa(boolean, text);
drop function if exists public.luna27_accion(uuid, text, jsonb);
drop function if exists public.luna27_buscar_cliente(text);

drop function if exists luna_privada.disparar_envio_27();
drop function if exists luna_privada.evaluar_27();
drop function if exists luna_privada.evaluar_una_27(uuid, boolean);
drop function if exists luna_privada.metricas_27(uuid, timestamptz, timestamptz, uuid);
drop function if exists luna_privada.compra_27(uuid, uuid, text, uuid[], uuid, timestamptz, uuid, timestamptz);
drop function if exists luna_privada.identificar_27(uuid, text, uuid, uuid);
drop function if exists luna_privada.pieza_de_precio(uuid, uuid);
drop function if exists luna_privada.cfg_27(uuid);
drop function if exists luna_privada.envio_permitido(uuid);
drop function if exists luna_privada.validar_llave(uuid);
drop function if exists luna_privada.admin_27();
drop function if exists luna_privada.plantilla_ok(text, boolean);
drop function if exists luna_privada.plantilla_defecto(boolean);
drop function if exists luna_privada.pieza_ok(text);
drop function if exists luna_privada.texto_prohibido(text);
drop function if exists luna_privada.tel_oculto(text);
drop function if exists luna_privada.tel_rd(text);
drop function if exists luna_privada.ahora();

drop table if exists luna_privada.eventos_27, luna_privada.intentos_27, luna_privada.oportunidades_27,
  luna_privada.consentimientos_27, luna_privada.vinculos_27, luna_privada.config_27, luna_privada.ajustes_27;

revoke all on all functions in schema luna_privada from public,anon,authenticated;
commit;
SELECT public.registrar_migracion('luna_seguimiento_27_revertir.sql');
