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
    -- C.1: primero la prueba privada (el disparador invalida lo pendiente y cierra la autorización).
    update luna_privada.consentimiento_c set laboratorio = false;
    update luna_privada.consentimiento_c set solicitud_real = false, captura_real = false, seguimiento_piloto = false,
           pausa = true, pausa_motivo = 'reversion_283c';
  end if;
end $r$;
update luna_privada.b1_consentimientos k set estado = 'cancelado', motivo_revocacion = 'reversion_283c', revocado_en = now()
  from luna_privada.b1_solicitudes s
 where s.id = k.solicitud and s.version_texto like 'C1-%' and k.estado in ('vigente', 'reservado', 'suspendido', 'yo_aviso');
update luna_privada.b1_solicitudes set estado = 'cancelada', cancelada_motivo = 'reversion_283c'
 where version_texto like 'C1-%' and estado in ('propuesta', 'enviada');
update luna_privada.b1_solicitudes set envio_estado = 'incierto' where envio_estado = 'transmitiendo';

-- Reservas comerciales tomadas con un permiso de este flujo: no se transmiten.
update luna_privada.intentos_27 i set estado = 'cancelado', cancelado_motivo = 'reversion_283c', cerrado = now()
  from luna_privada.b1_consentimientos k join luna_privada.b1_solicitudes s on s.id = k.solicitud
 where k.intento = i.id and s.version_texto like 'C1-%' and i.estado = 'reservado';

-- C.1: disparadores fuera; la evidencia de la prueba privada pasa a tablas de respaldo y sale de las b1_*.
drop trigger if exists luna283c_identidad on public.sales_conversations;
drop trigger if exists luna283c_pausa_general on luna_privada.config_27;
drop trigger if exists luna283c_separar_laboratorio on luna_privada.oportunidades_27;
drop trigger if exists c_origen_solicitud on luna_privada.b1_solicitudes;
drop trigger if exists c_origen_consentimiento on luna_privada.b1_consentimientos;
do $r$
declare t text;
begin
  foreach t in array array['b1_consentimientos', 'b1_eventos', 'b1_solicitudes'] loop
    execute format('create table if not exists luna_privada.%I as select * from luna_privada.%I with no data', 'c_respaldo_lab_' || t, t);
    execute format('revoke all on luna_privada.%I from public, anon, authenticated', 'c_respaldo_lab_' || t);
    execute format('insert into luna_privada.%I select * from luna_privada.%I where modo = ''laboratorio''', 'c_respaldo_lab_' || t, t);
  end loop;
end $r$;
delete from luna_privada.b1_consentimientos where modo = 'laboratorio';
delete from luna_privada.b1_eventos where modo = 'laboratorio';
delete from luna_privada.b1_solicitudes where modo = 'laboratorio';
alter table luna_privada.b1_solicitudes drop constraint if exists b1_solicitudes_entorno_check;
alter table luna_privada.b1_consentimientos drop constraint if exists b1_consentimientos_entorno_check;
alter table luna_privada.b1_solicitudes drop constraint if exists b1_solicitudes_modo_check;
alter table luna_privada.b1_solicitudes add constraint b1_solicitudes_modo_check check (modo in ('simulacion', 'real', 'interno'));
alter table luna_privada.b1_consentimientos drop constraint if exists b1_consentimientos_modo_check;
alter table luna_privada.b1_consentimientos add constraint b1_consentimientos_modo_check check (modo in ('simulacion', 'real', 'interno'));
alter table luna_privada.b1_eventos drop constraint if exists b1_eventos_modo_check;
alter table luna_privada.b1_eventos add constraint b1_eventos_modo_check check (modo in ('simulacion', 'real'));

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

CREATE OR REPLACE FUNCTION public.luna283b2_boton_webhook(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  bt luna_privada.b1_botones%rowtype;
  v_t uuid;
  v_chat uuid;
  v_n int;
  v_msg uuid;
  r jsonb;
begin
  if p->>'interactive_type' is distinct from 'button_reply' or nullif(p->>'interactive_id', '') is null then
    return jsonb_build_object('interceptado', false, 'motivo', 'no_es_boton');
  end if;
  select * into bt from luna_privada.b1_botones where ref_hash = luna_privada.b1_hash(p->>'interactive_id');
  if bt.id is null then return jsonb_build_object('interceptado', false, 'motivo', 'boton_ajeno'); end if;
  -- Empresa: SOLO por la cuenta conectada.
  select z.tenant_id into v_t from public.zernio_cuentas z
   where z.zernio_account_id = p->>'cuenta' and z.activo order by z.tenant_id limit 1;
  -- Conversación: empresa + conversación de Zernio, y debe ser ÚNICA y la misma que guardó el webhook.
  select count(*), min(h.id::text)::uuid into v_n, v_chat from public.sales_conversations h
   where h.tenant_id = v_t and h.platform = 'whatsapp' and h.metadata->>'zernio_conversation_id' = p->>'zernio_conversacion';
  if v_n <> 1 or (nullif(p->>'chat', '') is not null and v_chat <> (p->>'chat')::uuid) then v_chat := null; end if;
  select m.id into v_msg from public.sales_messages m
   where m.tenant_id = v_t and m.id = nullif(p->>'mensaje_id', '')::uuid and m.conversation_id = v_chat and m.sender_type = 'user';
  r := luna_privada.b1_procesar_evento(jsonb_build_object(
         'evento_id', p->>'evento_id', 'modo', 'real', 'cuenta', p->>'cuenta', 'canal', 'whatsapp',
         'telefono', p->>'telefono', 'chat', v_chat, 'chat_ambiguo', v_n > 1,
         'interactive_type', 'button_reply', 'interactive_id', p->>'interactive_id',
         'quoted_message_id', p->>'quoted_message_id', 'quoted_platform_id', p->>'quoted_platform_id',
         'quoted_zernio_id', p->>'quoted_zernio_id', 'reenviado', coalesce((p->>'reenviado')::boolean, false),
         'recibido', p->>'recibido', 'mensaje_id', v_msg, 'texto', left(p->>'texto', 40), 'tipo', 'interactive'));
  return jsonb_build_object('interceptado', true, 'resultado', r->>'resultado', 'motivo', r->>'motivo');
exception when others then
  return jsonb_build_object('interceptado', false, 'error', left(sqlerrm, 120));
end $function$;

CREATE OR REPLACE FUNCTION luna_privada.b1_procesar_evento(ev jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_modo text := ev->>'modo';
  v_evento text := nullif(btrim(coalesce(ev->>'evento_id', '')), '');
  v_ahora timestamptz := luna_privada.ahora();
  v_recibido timestamptz := coalesce(nullif(ev->>'recibido', '')::timestamptz, luna_privada.ahora());
  v_tel text := luna_privada.tel_rd(ev->>'telefono');
  v_empresa uuid;
  v_ev uuid;
  bt luna_privada.b1_botones%rowtype;
  s luna_privada.b1_solicitudes%rowtype;
  c luna_privada.b1_consentimientos%rowtype;
  o luna_privada.oportunidades_27%rowtype;
  v_motivo text;
  v_res jsonb;
  v_cons uuid;
  v_cfg luna_privada.consentimiento_b1;
begin
  if v_modo is null or v_modo not in ('simulacion', 'real') then raise exception 'Evento sin modo válido'; end if;
  if v_evento is null then raise exception 'Evento sin identificador del proveedor: no se procesa'; end if;
  -- Empresa: en real, SOLO por la cuenta conectada (nunca por lo que diga el cuerpo).
  if v_modo = 'real' then
    select z.tenant_id into v_empresa from public.zernio_cuentas z
     where z.zernio_account_id = ev->>'cuenta' and z.activo order by z.tenant_id limit 1;
  else
    v_empresa := nullif(ev->>'empresa', '')::uuid;
  end if;

  insert into luna_privada.b1_eventos (empresa, evento_id, modo, es_prueba, tipo, recibido, procesado, resultado, datos)
  values (v_empresa, v_evento, v_modo, coalesce((ev->>'es_prueba')::boolean, false),
          case when ev->>'interactive_type' = 'button_reply' then 'boton' else coalesce(nullif(ev->>'tipo', ''), 'text') end,
          v_recibido, v_ahora, 'en_proceso',
          jsonb_build_object('quoted', ev->>'quoted_message_id', 'canal', ev->>'canal', 'telefono_hash', md5(coalesce(v_tel, '')),
                             'texto', left(ev->>'texto', 120)))
  on conflict (modo, evento_id) do nothing
  returning id into v_ev;
  if v_ev is null then
    update luna_privada.b1_eventos set repeticiones = repeticiones + 1 where modo = v_modo and evento_id = v_evento;
    return jsonb_build_object('resultado', 'duplicado', 'motivo', 'evento_ya_procesado');
  end if;

  if v_empresa is null then
    v_res := jsonb_build_object('resultado', 'rechazado', 'motivo', 'cuenta_sin_empresa');
  elsif v_modo = 'real' and not coalesce((luna_privada.b1_cfg(v_empresa)).captura_real, false)
        and not exists (select 1 from luna_privada.b1_botones b2 join luna_privada.b1_solicitudes s2 on s2.id = b2.solicitud
                         where b2.ref_hash = luna_privada.b1_hash(ev->>'interactive_id') and s2.modo = 'interno') then
    v_res := jsonb_build_object('resultado', 'rechazado', 'motivo', 'captura_real_desactivada');
  elsif ev->>'interactive_type' is distinct from 'button_reply' or nullif(ev->>'interactive_id', '') is null then
    -- No es una pulsación: jamás crea permiso (aunque diga «Sí, escríbanme»).
    v_res := luna_privada.b1_aplicar_texto(v_empresa, v_tel, v_modo, ev->>'texto', ev->>'tipo', v_recibido, v_ev,
                                           coalesce((ev->>'es_prueba')::boolean, false))
             || jsonb_build_object('resultado', 'texto_libre', 'motivo', 'no_es_evento_estructurado');
  else
    select * into bt from luna_privada.b1_botones where ref_hash = luna_privada.b1_hash(ev->>'interactive_id');
    if not found then
      v_res := jsonb_build_object('resultado', 'rechazado', 'motivo', 'referencia_desconocida');
    else
      select * into s from luna_privada.b1_solicitudes where id = bt.solicitud for update;
      v_cfg := luna_privada.b1_cfg(s.empresa);
      v_motivo := case
        when s.empresa <> v_empresa then 'otra_empresa'
        when coalesce((ev->>'chat_ambiguo')::boolean, false) then 'destinatario_ambiguo'
        when not (s.modo = v_modo or (v_modo = 'real' and s.modo = 'interno')) then 'modo_distinto'
        when s.modo = 'interno' and luna_privada.b3_sesion_motivo(s.sesion_b3, null) is not null
          then luna_privada.b3_sesion_motivo(s.sesion_b3, null)
        when s.modo in ('interno', 'real') and nullif(ev->>'mensaje_id', '') is null then 'sin_mensaje_verificado'
        when s.es_prueba <> coalesce((ev->>'es_prueba')::boolean, false) then 'prueba_en_flujo_real'
        when s.cuenta_proveedor is distinct from ev->>'cuenta' then 'otra_cuenta'
        when s.canal is distinct from coalesce(ev->>'canal', '') then 'otro_canal'
        when v_tel is null or s.telefono <> v_tel then 'otro_destinatario'
        when s.chat is not null and s.chat is distinct from nullif(ev->>'chat', '')::uuid then 'otra_conversacion'
        -- B.3.1: luna283b2_boton_webhook ya resolvió el chat POR el id remoto del evento; aquí ese chat debe
        -- seguir teniendo el MISMO id remoto con el que salió la solicitud interna.
        when s.modo = 'interno' and s.zernio_conversation_id is distinct from
             (select h.metadata->>'zernio_conversation_id' from public.sales_conversations h where h.id = s.chat) then 'otra_conversacion'
        when s.mensaje_proveedor_id is null
             or not (s.mensaje_proveedor_id = coalesce(ev->>'quoted_message_id', '') or s.mensaje_proveedor_id = coalesce(ev->>'quoted_platform_id', ''))
          then 'sin_referencia_al_mensaje_original'
        when coalesce((ev->>'reenviado')::boolean, false) then 'reenviado'
        when v_recibido < s.creada then 'fuera_de_orden'
        when v_recibido > s.vence or s.estado = 'vencida' then 'vencida'
        when s.estado = 'cancelada' then 'solicitud_cancelada'
        else null end;
      -- Una NEGATIVA legítima vale aunque la solicitud ya haya vencido o se haya cancelado.
      if v_motivo in ('vencida', 'solicitud_cancelada') and bt.opcion <> 'si' then v_motivo := null; end if;
      if v_motivo is not null then
        v_res := jsonb_build_object('resultado', 'rechazado', 'motivo', v_motivo);
      else
        select * into c from luna_privada.b1_consentimientos where solicitud = s.id for update;
        if c.id is not null and c.opcion = bt.opcion then
          v_res := jsonb_build_object('resultado', 'duplicado', 'motivo', 'misma_opcion_ya_registrada', 'consentimiento', c.id);
        elsif c.id is not null and bt.opcion = 'si' then
          v_res := jsonb_build_object('resultado', 'rechazado', 'motivo', 'negativa_previa_prevalece', 'consentimiento', c.id);
        elsif c.id is not null and c.estado in ('revocado', 'rechazado') then
          -- Una revocación o un No ya registrados no se reemplazan por otro botón.
          v_res := jsonb_build_object('resultado', 'duplicado', 'motivo', 'negativa_ya_registrada', 'consentimiento', c.id);
        elsif c.id is not null then
          -- No / Yo les aviso DESPUÉS de un Sí: prevalece la negativa.
          update luna_privada.b1_consentimientos
             set opcion = bt.opcion, estado = case when bt.opcion = 'no' then 'rechazado' else 'yo_aviso' end,
                 revocado_en = v_ahora, motivo_revocacion = 'negativa_posterior_por_boton', evento = v_ev,
                 evidencia = evidencia || jsonb_build_object('cambio', jsonb_build_object('opcion', bt.opcion, 'evento', v_evento, 'recibido', v_recibido))
           where id = c.id;
          v_res := jsonb_build_object('resultado', 'aceptado', 'opcion', bt.opcion, 'motivo', 'negativa_prevalece', 'consentimiento', c.id);
        else
          v_motivo := null;
          if bt.opcion = 'si' then
            v_motivo := luna_privada.b1_exclusion(s.empresa, s.telefono, s.creada);
            if v_motivo is null and s.compra_en is not null then v_motivo := 'compra_posterior'; end if;
            if v_motivo is null and not s.es_prueba and s.modo <> 'interno' then
              select * into o from luna_privada.oportunidades_27 where id = s.oportunidad;
              if o.id is null or o.estado not in ('nuevo', 'evaluado', 'pendiente_aprobacion', 'aprobado', 'pospuesto') then
                v_motivo := 'oportunidad_cerrada';
              end if;
            end if;
          end if;
          if v_motivo is not null then
            v_res := jsonb_build_object('resultado', 'rechazado', 'motivo', v_motivo);
          else
            insert into luna_privada.b1_consentimientos (empresa, solicitud, oportunidad, telefono, chat, cuenta_proveedor, canal, opcion,
                   estado, modo, es_prueba, alcance, respondido_en, recibido_en, vence, evento, evidencia, mensaje_boton, sesion_b3)
            values (s.empresa, s.id, s.oportunidad, s.telefono, s.chat, s.cuenta_proveedor, s.canal, bt.opcion,
                    case bt.opcion when 'si' then 'vigente' when 'no' then 'rechazado' else 'yo_aviso' end,
                    s.modo, s.es_prueba,
                    jsonb_build_object('usos', 1, 'proposito', s.proposito, 'oportunidad', s.oportunidad,
                                       'cotizacion_msg', s.cotizacion_msg, 'productos', s.productos, 'canal', s.canal,
                                       'destinatario_hash', md5(s.telefono),
                                       'no_autoriza', jsonb_build_array('publicidad', 'promociones', 'campañas', 'otros productos',
                                                                        'otros canales', 'llamadas', 'contacto indefinido',
                                                                        'seguimientos repetidos', 'otra empresa')),
                    v_recibido, v_ahora,
                    case when bt.opcion = 'si' then least(v_recibido + make_interval(days => coalesce(v_cfg.vigencia_permiso_dias, 7)), v_recibido + interval '14 days') end,
                    v_ev,
                    jsonb_build_object('evento_proveedor', v_evento, 'mensaje_original', s.mensaje_proveedor_id,
                                       'solicitud', s.id, 'texto_presentado', s.texto, 'version_texto', s.version_texto,
                                       'boton', bt.titulo, 'solicitado_en', s.creada, 'recibido', v_recibido),
                    nullif(ev->>'mensaje_id', '')::uuid, s.sesion_b3)
            returning id into v_cons;
            update luna_privada.b1_solicitudes set estado = 'respondida', opcion = bt.opcion, respondida_en = v_recibido
             where id = s.id and estado not in ('cancelada', 'vencida');
            v_res := jsonb_build_object('resultado', 'aceptado', 'opcion', bt.opcion, 'consentimiento', v_cons);
          end if;
        end if;
      end if;
      v_res := v_res || jsonb_build_object('solicitud', s.id);
    end if;
  end if;

  update luna_privada.b1_eventos
     set resultado = v_res->>'resultado', motivo = v_res->>'motivo', solicitud = nullif(v_res->>'solicitud', '')::uuid,
         mensaje_id = nullif(ev->>'mensaje_id', '')::uuid,
         consentimiento = nullif(v_res->>'consentimiento', '')::uuid
   where id = v_ev;
  return v_res;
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
  foreach t in array array['consentimiento_c', 'c_lista_prueba', 'c_historial', 'c_lab_seguimientos', 'c_lab_operaciones', 'c_autorizaciones'] loop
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
drop function if exists luna_privada.c_invalidar_operaciones(uuid, text, uuid, uuid, text);
drop function if exists luna_privada.c_lista_antes();
drop function if exists luna_privada.c_lista_despues();
drop function if exists luna_privada.c_origen_fijo();
drop function if exists luna_privada.c_identidad_motivo(uuid, uuid, text, text, text);
drop function if exists luna_privada.c_autorizacion_motivo(uuid, text, uuid);
drop function if exists luna_privada.c_destinatario_motivo(uuid);
drop function if exists luna_privada.c_identidad_cambio();
drop function if exists luna_privada.c_pausa_general();
drop function if exists luna_privada.c_separar_laboratorio();
drop function if exists luna_privada.c_lab_motivo_solicitud(uuid, uuid);
drop function if exists luna_privada.c_lab_reservar(uuid);
drop function if exists luna_privada.c_lab_motivo_seguimiento(uuid);
drop function if exists luna_privada.c_lab_servicio(text, jsonb);

commit;
SELECT public.registrar_migracion('luna_seguimiento_283c_revertir.sql');
