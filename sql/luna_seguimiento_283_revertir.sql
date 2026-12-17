-- Etapa 2.8.3-A/B — REVERSIÓN (vuelve a la 2.8.2.1 publicada el 16/12).
--
-- Orden completo (así nunca queda una función apuntando a otra que ya no existe):
--   1) volver a correr sql/luna_seguimiento_2821.sql: devuelve, con la misma
--      firma, todas las funciones que la 2.8.3 cambió (clasificador,
--      compra_277, evaluar_una_27, permisos y búsqueda/selección de caja,
--      panel y auditoría diaria);
--   2) este archivo: apaga la caja, cierra el piloto y quita lo propio de la
--      2.8.3 (disparador de aprobaciones, funciones *_283, RPC del piloto y de
--      respuestas, clasificador base).
-- La Edge Function luna-seguimiento NO cambió en la 2.8.3: no hay que volver
-- a publicarla.
--
-- NO borra datos: piloto, participantes, historial, la respuesta posterior
-- guardada en cada oportunidad y los eventos de caja se conservan como
-- evidencia. Los consentimientos «verificado_283» (la 2.8.2.1 no conoce ese
-- tipo) se copian a una tabla de respaldo y se retiran de la tabla principal
-- (retirar un permiso es siempre la dirección segura). Ninguna factura,
-- inventario, caja ni cuenta se toca. La bandera de caja se apaga en TODAS
-- las empresas.
begin;

-- Candado: sin el paso 1 las funciones de la 2.8.2.1 seguirían llamando a lo
-- que este archivo borra. Se detiene antes de cambiar nada.
do $$
begin
  if position('respuesta_posterior_283' in pg_get_functiondef('luna_privada.evaluar_una_27(uuid, boolean)'::regprocedure)) > 0
     or position('clasificar_base_2821' in pg_get_functiondef('luna_privada.clasificar_consentimiento_277(text)'::regprocedure)) > 0
     or position('base_valida_283' in pg_get_functiondef('luna_privada.compra_277(uuid, uuid, uuid, text, uuid[], uuid, timestamptz, uuid, timestamptz)'::regprocedure)) > 0 then
    raise exception 'Primero vuelva a correr sql/luna_seguimiento_2821.sql (paso 1 de la reversión)';
  end if;
end $$;

drop trigger if exists luna283_aprobacion_respuesta on luna_privada.aprobaciones_27;
update public.config_empresa set feat_luna_vinculacion_caja = false where feat_luna_vinculacion_caja;

-- El piloto queda cerrado (con su historial).
update luna_privada.piloto_caja_283 set estado = 'finalizado', inicio = coalesce(inicio, now()),
       fin = least(coalesce(fin, now()), now()), actualizado = now()
 where estado in ('configurado', 'activo', 'pausado');
insert into luna_privada.piloto_historial_283 (empresa, accion, motivo, datos)
select empresa, 'revertido', 'Reversión de la etapa 2.8.3', jsonb_build_object('estado', estado)
  from luna_privada.piloto_caja_283;

-- Consentimientos verificados: respaldo + retiro; la restricción vuelve a la de la 2.7.7.
create table if not exists luna_privada.consentimientos_verificados_283 (like luna_privada.consentimientos_27);
insert into luna_privada.consentimientos_verificados_283
select * from luna_privada.consentimientos_27 k where k.fuente_tipo = 'verificado_283'
   and not exists (select 1 from luna_privada.consentimientos_verificados_283 x where x.id = k.id);
delete from luna_privada.consentimientos_27 where fuente_tipo = 'verificado_283';
alter table luna_privada.consentimientos_27 drop constraint if exists consentimientos_27_fuente_tipo;
alter table luna_privada.consentimientos_27 add constraint consentimientos_27_fuente_tipo
  check (fuente_tipo in ('manual', 'conversacion'));

drop function if exists public.luna283_piloto(text, jsonb);
drop function if exists public.luna283_respuesta(uuid, text, jsonb);
drop function if exists luna_privada.resumen_piloto_283_html(date);
drop function if exists luna_privada.metricas_piloto_283(uuid, timestamptz, timestamptz, uuid, text, text);
drop function if exists luna_privada.es_contado_283(uuid, uuid);
drop function if exists luna_privada.participante_283(uuid, uuid);
drop function if exists luna_privada.ventas_explicita_283(uuid);
drop function if exists luna_privada.piloto_283(uuid);
drop function if exists luna_privada.aprobacion_respuesta_283();
drop function if exists luna_privada.base_valida_283(uuid);
drop function if exists luna_privada.respuesta_posterior_283(uuid, text, uuid, timestamptz);
drop function if exists luna_privada.tipo_respuesta_283(text, text);
drop function if exists luna_privada.clasificar_283_previo(text);
drop function if exists luna_privada.clasificar_base_2821(text);

commit;
SELECT public.registrar_migracion('luna_seguimiento_283_revertir.sql');
