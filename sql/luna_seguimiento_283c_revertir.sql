-- ═══════════════════════════════════════════════════════════════════════
-- Reversión de Luna 2.8.3-C (sql/luna_seguimiento_283c.sql).
-- 1) Apaga todo y deja SIN EFECTO cualquier permiso o solicitud del flujo C
--    (sin la compuerta C, un permiso real no puede quedar vigente).
-- 2) Restaura el CHECK original de consentimiento_b1 y las funciones de
--    producción (copias literales del 27/12/2026: permiso_boton_estado_b2,
--    permiso_reservar_b2).
-- 3) Retira las funciones nuevas. Las tablas nuevas se conservan con otro
--    nombre (respaldo de la evidencia); las filas C de b1_* quedan como historial.
-- Idempotente: se puede correr dos veces.
-- ═══════════════════════════════════════════════════════════════════════
begin;

do $r$
begin
  if to_regclass('luna_privada.consentimiento_c') is not null then
    update luna_privada.consentimiento_c set solicitud_real = false, captura_real = false, seguimiento_piloto = false,
           pausa = true, pausa_motivo = 'reversion_283c';
  end if;
end $r$;
update luna_privada.b1_consentimientos k set estado = 'cancelado', motivo_revocacion = 'reversion_283c', revocado_en = now()
  from luna_privada.b1_solicitudes s
 where s.id = k.solicitud and s.version_texto like 'C1-%' and k.estado in ('vigente', 'reservado', 'suspendido', 'yo_aviso');
update luna_privada.b1_solicitudes set estado = 'cancelada', cancelada_motivo = 'reversion_283c'
 where version_texto like 'C1-%' and estado = 'propuesta';
update luna_privada.b1_solicitudes set envio_estado = 'incierto' where envio_estado = 'transmitiendo';

-- CHECK original.
drop trigger if exists consentimiento_b1_real_c on luna_privada.consentimiento_b1;
alter table luna_privada.consentimiento_b1 drop constraint if exists consentimiento_b1_real_solo_morla;
update luna_privada.consentimiento_b1 set envio_real_solicitudes = false, captura_real = false
 where envio_real_solicitudes or captura_real;
alter table luna_privada.consentimiento_b1 drop constraint if exists consentimiento_b1_sin_real;
alter table luna_privada.consentimiento_b1 add constraint consentimiento_b1_sin_real
  check ((not envio_real_solicitudes) and (not captura_real));

alter table luna_privada.b1_solicitudes drop constraint if exists b1_solicitudes_envio_estado_check;
alter table luna_privada.b1_solicitudes add constraint b1_solicitudes_envio_estado_check
  check (envio_estado is null or envio_estado in ('reservado', 'enviado', 'incierto', 'fallido'));
drop index if exists luna_privada.b1_solicitudes_c_una_por_opp;
drop index if exists luna_privada.b1_solicitudes_c_una_pendiente_tel;
drop index if exists luna_privada.b1_solicitudes_envio_clave;
drop index if exists luna_privada.b1_solicitudes_chat;

-- Funciones de producción (copias literales).
CREATE OR REPLACE FUNCTION luna_privada.permiso_boton_estado_b2(p_opp uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  o luna_privada.oportunidades_27%rowtype;
  c luna_privada.b1_consentimientos%rowtype;
  v_ahora timestamptz := luna_privada.ahora();
  v_m text;
begin
  select * into o from luna_privada.oportunidades_27 where id = p_opp;
  if not found then return jsonb_build_object('motivo', 'sin_oportunidad'); end if;
  select * into c from luna_privada.b1_consentimientos k
   where k.oportunidad = o.id and k.empresa = o.empresa and k.opcion = 'si' and k.modo = 'real' and not k.es_prueba
   order by k.respondido_en desc limit 1;
  if c.id is null then return jsonb_build_object('motivo', 'sin_permiso_boton'); end if;
  v_m := case
    when c.estado not in ('vigente', 'reservado') then 'permiso_' || c.estado
    when c.vence is null or c.vence <= v_ahora then 'permiso_vencido'
    when c.canal <> 'whatsapp' or c.alcance->>'proposito' is distinct from 'seguimiento_cotizacion' then 'alcance_distinto'
    when o.telefono is null or c.telefono <> o.telefono then 'otro_destinatario'
    when o.chat is null or c.chat is distinct from o.chat then 'otra_conversacion'
    when (c.alcance->'productos'->>'producto_id') is distinct from o.producto_id::text then 'cambio_de_producto'
    when c.mensaje_boton is null then 'sin_evento_verificado'
    else luna_privada.b1_exclusion(c.empresa, c.telefono, c.respondido_en) end;
  if v_m is null and luna_privada.hay_reclamo_b2(o.empresa, o.telefono, o.chat, o.momento_precio) then v_m := 'reclamacion'; end if;
  -- Cualquier mensaje del cliente posterior a la pulsación (salvo la propia pulsación verificada).
  if v_m is null and coalesce((luna_privada.respuesta_posterior_283(o.empresa, o.telefono, o.chat, c.respondido_en)->>'hay')::boolean, false) then
    v_m := 'mensaje_posterior_al_permiso';
  end if;
  -- Un vendedor (o el agente) escribió después: la conversación se retomó.
  if v_m is null and exists (select 1 from public.sales_messages m where m.tenant_id = o.empresa and m.conversation_id = o.chat
                               and m.sender_type = 'agent' and coalesce(m.enviado_en, m.created_at) > c.respondido_en
                               and coalesce(m.raw_data->>'origen', '') not like 'luna_seguimiento%') then
    v_m := 'intervencion_vendedor';
  end if;
  if v_m is null and exists (select 1 from luna_privada.vinculos_caja_28 k where k.oportunidad = o.id
                               and k.estado in ('seleccionada', 'fallo', 'vinculada')) then
    v_m := 'vinculo_caja';
  end if;
  if v_m is not null then return jsonb_build_object('motivo', v_m, 'consentimiento', c.id); end if;
  return jsonb_build_object('id', c.id);
end $function$;

CREATE OR REPLACE FUNCTION luna_privada.permiso_reservar_b2(p_opp uuid, p_intento uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v uuid := luna_privada.permiso_boton_b2(p_opp);
begin
  if v is null then return false; end if;
  update luna_privada.b1_consentimientos set estado = 'reservado', intento = p_intento, reservado_en = luna_privada.ahora()
   where id = v and estado = 'vigente' and intento is null;
  return found;
end $function$;

-- Funciones nuevas.
drop function if exists public.luna283c_servicio(uuid, text, jsonb);
drop function if exists public.luna283c_texto_webhook(jsonb);
drop function if exists public.luna283c_admin(text, jsonb);
drop function if exists luna_privada.c_motivo_seguimiento(uuid);
drop function if exists luna_privada.c_motivo_solicitud(uuid, uuid);
drop function if exists luna_privada.c_texto(uuid);
drop function if exists luna_privada.c_tema_sensible(uuid, uuid, timestamptz);
drop function if exists luna_privada.c_programado(uuid, timestamptz);
drop function if exists luna_privada.c_barrer();
drop function if exists luna_privada.c_invalidar(uuid, text);
drop function if exists luna_privada.c_evento(uuid, text, text, text, uuid, jsonb);
drop function if exists luna_privada.c_guardar_saliente(uuid, uuid, text, text, timestamptz);
drop function if exists luna_privada.c_uuid(text);
drop function if exists luna_privada.c_proteger_b1();

-- Tablas nuevas: su contenido se conserva en tablas de respaldo (sin índices ni disparadores) y se retiran.
do $r$
declare t text;
begin
  foreach t in array array['consentimiento_c', 'c_lista_prueba', 'c_historial'] loop
    if to_regclass('luna_privada.' || t) is not null then
      execute format('create table if not exists luna_privada.%I as select * from luna_privada.%I with no data', 'c_respaldo_' || t, t);
      execute format('insert into luna_privada.%I select * from luna_privada.%I', 'c_respaldo_' || t, t);
      execute format('drop table luna_privada.%I', t);
    end if;
  end loop;
end $r$;
drop function if exists luna_privada.c_antes_cambio();
drop function if exists luna_privada.c_despues_cambio();
drop function if exists luna_privada.c_estado(uuid);

commit;
SELECT public.registrar_migracion('luna_seguimiento_283c_revertir.sql');
