-- Etapa 2.7.7 — REVERSIÓN (vuelve exactamente a la 2.7 publicada el 15/12).
--
-- Orden completo:
--   1) este archivo (quita lo propio de la 2.7.7);
--   2) sql/luna_seguimiento_27.sql, sql/luna_seguimiento_27_cron.sql y
--      sql/luna_seguimiento_27_auditoria.sql (devuelven las funciones de la 2.7);
--   3) npx supabase functions deploy luna-seguimiento desde el commit 5c7176e91
--      (la función de la 2.7 no llama a luna27_preparar).
-- Para quitar TODO (2.7 incluida), después de 1) correr sql/luna_seguimiento_27_revertir.sql.
--
-- Borra solo datos de simulación de la 2.7.7: oportunidades nacidas del mensaje
-- (sin ficha), aprobaciones, vínculos de venta y reservas canceladas (nunca
-- llegaron al proveedor). Las exclusiones en crm_no_seguir se conservan.
begin;

-- Se detienen también los dos de la 2.7: entre este archivo y volver a correr
-- luna_seguimiento_27*.sql, nada debe ejecutarse con funciones a medio cambiar.
-- luna_seguimiento_27_cron.sql los vuelve a programar.
select cron.unschedule(jobname) from cron.job
 where jobname in ('luna-277-detectar', 'luna-27-evaluar', 'luna-27-enviar');

drop trigger if exists luna277_config_version on luna_privada.config_27;
drop trigger if exists luna277_config_invalidar on luna_privada.config_27;

drop function if exists public.luna27_preparar(uuid, uuid);
drop function if exists public.luna27_sugerencias_venta(uuid);
drop function if exists public.luna27_panel(date, date, uuid, text, jsonb);

drop function if exists luna_privada.config_version_277();
drop function if exists luna_privada.config_invalidar_277();
drop function if exists luna_privada.liberar_reservas_277();
drop function if exists luna_privada.detectar_277();
drop function if exists luna_privada.es_cotizacion_277(text, text);
drop function if exists luna_privada.aprobacion_valida_277(uuid, text, text, bigint);
drop function if exists luna_privada.revocar_aprobaciones_277(uuid, uuid, text);
drop function if exists luna_privada.compra_277(uuid, uuid, uuid, text, uuid[], uuid, timestamptz, uuid, timestamptz);
drop function if exists luna_privada.sugerencias_venta_277(uuid);
drop function if exists luna_privada.productos_cotizados_277(uuid);
drop function if exists luna_privada.consentimiento_vigente_277(uuid, text, uuid, text);
drop function if exists luna_privada.consentimiento_conversacion_277(uuid, uuid, timestamptz);
drop function if exists luna_privada.es_solicitud_consentimiento_277(text);
drop function if exists luna_privada.clasificar_consentimiento_277(text);

-- texto_prohibido, pieza_ok, plantilla_ok, cfg_27, evaluar_*, metricas,
-- acciones y resumen vuelven a su versión 2.7 al correr luna_seguimiento_27*.sql.
drop function if exists luna_privada.construir_mensaje_277(jsonb, text, text);
drop function if exists luna_privada.supervisor_277(text, text);
drop function if exists luna_privada.pieza_segura_277(text);
drop function if exists luna_privada.es_seguimiento_277(text);
drop function if exists luna_privada.supervisor_categorias_277(text);
drop function if exists luna_privada.supervisor_patrones_277();
drop function if exists luna_privada.supervisor_reglas_277();
drop function if exists luna_privada.normalizar_277(text);

drop table if exists luna_privada.aprobaciones_27, luna_privada.vinculos_venta_27;

-- Una oportunidad sin ficha que llegó a reservar/transmitir NO se borra: su
-- intento es la prueba de que ya se le escribió (y bloquea un duplicado). Se le
-- pone como «ficha» su propio id: la 2.7 la ve como ficha cerrada y no la toca.
update luna_privada.oportunidades_27 o set ficha = o.id
 where o.ficha is null
   and exists (select 1 from luna_privada.intentos_27 i where i.oportunidad = o.id and i.estado <> 'cancelado');
delete from luna_privada.eventos_27 e
 where e.oportunidad in (select id from luna_privada.oportunidades_27 where ficha is null);
delete from luna_privada.intentos_27 i where i.estado = 'cancelado';      -- nunca llegaron al proveedor
delete from luna_privada.oportunidades_27 where ficha is null;
alter table luna_privada.oportunidades_27 alter column ficha set not null;
alter table luna_privada.oportunidades_27
  drop column if exists origen, drop column if exists cotizador, drop column if exists detectado_en,
  drop column if exists ficha_vinculada_en, drop column if exists producto_id, drop column if exists ventana_hasta,
  drop column if exists consentimiento, drop column if exists consentimiento_id, drop column if exists aprobacion_id,
  drop column if exists huella_aprobacion, drop column if exists supervisor;
drop index if exists luna_privada.luna277_opp_chat;

drop index if exists luna_privada.luna277_int_opp;
drop index if exists luna_privada.luna277_int_precio;
alter table luna_privada.intentos_27 drop constraint if exists intentos_27_estado_check;
update luna_privada.intentos_27 set estado = 'incierto' where estado = 'transmitiendo';  -- pudo salir: nunca se reenvía
alter table luna_privada.intentos_27 add constraint intentos_27_estado_check
  check (estado in ('reservado', 'enviado', 'incierto', 'rechazado_proveedor'));
alter table luna_privada.intentos_27 add constraint intentos_27_oportunidad_key unique (oportunidad);
alter table luna_privada.intentos_27 add constraint intentos_27_empresa_precio_msg_key unique (empresa, precio_msg);
alter table luna_privada.intentos_27
  drop column if exists aprobacion_id, drop column if exists transmitido_en, drop column if exists cancelado_motivo;

alter table luna_privada.consentimientos_27 drop constraint if exists consentimientos_27_alcance_ref;
alter table luna_privada.consentimientos_27 drop constraint if exists consentimientos_27_fuente_tipo;
alter table luna_privada.consentimientos_27 drop constraint if exists consentimientos_27_alcance_check;
update luna_privada.consentimientos_27 set revocado_en = coalesce(revocado_en, now()) where alcance = 'pieza';
-- La 2.7 no conoce vencimientos: un permiso con fecha de fin no puede volverse
-- permanente. Se revoca (prudente); se vuelve a registrar si hace falta.
update luna_privada.consentimientos_27 set revocado_en = coalesce(revocado_en, now()) where vigente_hasta is not null;
update luna_privada.consentimientos_27 set alcance = 'general' where alcance = 'pieza';  -- ya revocados arriba
alter table luna_privada.consentimientos_27 add constraint consentimientos_27_alcance_check
  check (alcance in ('general', 'cotizacion'));
alter table luna_privada.consentimientos_27 add constraint consentimientos_27_check
  check (alcance = 'general' or oportunidad is not null);
alter table luna_privada.consentimientos_27
  drop column if exists cliente, drop column if exists conversacion, drop column if exists msg_solicitud,
  drop column if exists msg_respuesta, drop column if exists clase_respuesta, drop column if exists pieza,
  drop column if exists vigente_hasta, drop column if exists fuente_tipo, drop column if exists revocado_motivo;

alter table luna_privada.config_27
  drop column if exists version, drop column if exists aprobacion_horas, drop column if exists margen_ventana_min,
  drop column if exists consentimiento_auto, drop column if exists deteccion_desde,
  drop column if exists propuesta_consentimiento;

drop index if exists public.luna277_sm_agente;
drop index if exists public.luna277_conv_tel;
drop index if exists public.luna277_cli_tel;
drop index if exists public.luna277_wa_tel;
drop index if exists public.luna277_sol_tel;

commit;
SELECT public.registrar_migracion('luna_seguimiento_277_revertir.sql');
