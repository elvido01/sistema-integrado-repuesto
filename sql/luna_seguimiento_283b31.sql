-- ═══════════════════════════════════════════════════════════════════════
-- Luna 2.8.3-B.3.1 — Control final con IDENTIDAD DE LA OPERACIÓN
-- (laboratorio privado de WhatsApp). Encima de luna_seguimiento_283b23.sql.
--
-- Corrige los dos fallos de la auditoría de Codex:
--   1. El control final no comparaba el id REMOTO de la conversación de
--      Zernio: con el mismo chat local, teléfono y cuenta, «zc-d» → «zc-nueva»
--      seguía autorizando.
--   2. El control final era GENÉRICO («¿hay una sesión abierta?»): una reserva
--      de la sesión A cerrada quedaba autorizada al abrir la sesión B.
--
-- Contrato nuevo de public.luna283b3_servicio (solo service_role):
--   reservar  {tipo}                      → {ok, mensaje, sesion, clave, tipo, vence, restantes}
--   control   {mensaje, sesion, clave}    → RECLAMA esa reserva UNA vez (reservado → transmitiendo)
--                                            y devuelve los datos CANÓNICOS para transmitir
--   registrar {mensaje, sesion, clave, respuesta}
--   'solicitud' / 'seguimiento' (contrato B.3) → {ok:false, motivo:'contrato_obsoleto'}
-- Un control sin identificadores falla. Cualquier diferencia de identidad
-- invalida la reserva para siempre (y, si cambió el destinatario, la
-- conversación o la cuenta, apaga el laboratorio: exige NUEVA autorización).
--
-- NO habilita nada: el laboratorio sigue apagado; el seguimiento, en simulación.
-- Generado por scripts/luna283b31/armar-sql.mjs (no editar a mano).
-- ═══════════════════════════════════════════════════════════════════════
begin;

-- ── 1. Reservas: identidad completa y máquina de estados ────────────────
alter table luna_privada.b3_mensajes add column if not exists chat uuid;
alter table luna_privada.b3_mensajes add column if not exists autorizado_por uuid;
alter table luna_privada.b3_mensajes add column if not exists vence timestamptz;
alter table luna_privada.b3_mensajes add column if not exists reclamado timestamptz;
alter table luna_privada.b3_mensajes add column if not exists registrado timestamptz;
alter table luna_privada.b3_mensajes add column if not exists texto text;

alter table luna_privada.b3_mensajes drop constraint if exists b3_mensajes_estado_check;
alter table luna_privada.b3_mensajes add constraint b3_mensajes_estado_check
  check (estado in ('reservado', 'transmitiendo', 'enviado', 'incierto', 'fallido', 'cancelado', 'invalidado'));

-- Ninguna reserva anterior a la B.3.1 queda utilizable (producción: 0 filas).
update luna_privada.b3_mensajes set estado = 'invalidado', cerrado = coalesce(cerrado, now()),
       resultado = coalesce(resultado, '{}'::jsonb) || jsonb_build_object('motivo', 'migracion_b31_reserva_anterior')
 where estado = 'reservado';

-- Transiciones permitidas. Una reserva invalidada, cancelada, fallida o enviada
-- no vuelve jamás; un envío en curso no vuelve a «reservado»; la identidad de la
-- operación es inmutable.
create or replace function luna_privada.b3_mensajes_transicion() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.estado <> 'reservado' then raise exception 'Una operación nueva nace reservada'; end if;
    return new;
  end if;
  if (new.sesion, new.empresa, new.tipo, new.clave, new.chat, new.zernio_conversation_id, new.cuenta, new.destinatario_hash,
      new.autorizado_por, new.solicitud, new.consentimiento, new.creado)
     is distinct from
     (old.sesion, old.empresa, old.tipo, old.clave, old.chat, old.zernio_conversation_id, old.cuenta, old.destinatario_hash,
      old.autorizado_por, old.solicitud, old.consentimiento, old.creado) then
    raise exception 'La identidad de una operación del laboratorio es inmutable';
  end if;
  if new.estado is distinct from old.estado and not (
       (old.estado = 'reservado' and new.estado in ('transmitiendo', 'invalidado', 'cancelado'))
    or (old.estado = 'transmitiendo' and new.estado in ('enviado', 'fallido', 'incierto'))
    or (old.estado = 'incierto' and new.estado in ('enviado', 'fallido'))) then
    raise exception 'Transición no permitida en el laboratorio: % → %', old.estado, new.estado;
  end if;
  return new;
end $$;
drop trigger if exists b3_mensajes_transicion on luna_privada.b3_mensajes;
create trigger b3_mensajes_transicion before insert or update on luna_privada.b3_mensajes
  for each row execute function luna_privada.b3_mensajes_transicion();

-- ── 2. Utilidades ───────────────────────────────────────────────────────
create or replace function luna_privada.b3_uuid(p text) returns uuid
language plpgsql immutable set search_path = '' as $$
begin
  return nullif(btrim(coalesce(p, '')), '')::uuid;
exception when others then return null;
end $$;

-- Conversación del destinatario autorizado, resuelta SOLO en el servidor:
-- única, de la empresa, WhatsApp, con id remoto de Zernio único y cuenta
-- WhatsApp activa de ESA empresa (y de ninguna otra).
create or replace function luna_privada.b3_conversacion(p_empresa uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v text := luna_privada.b3_destinatario(p_empresa); n int; h public.sales_conversations%rowtype; v_ult timestamptz;
        v_zc text; v_cta text;
begin
  if v is null then return jsonb_build_object('motivo', 'destinatario_no_configurado'); end if;
  select count(*) into n from public.sales_conversations x
   where x.tenant_id = p_empresa and x.platform = 'whatsapp' and luna_privada.tel_rd(x.customer_phone) = v;
  if n = 0 then
    if exists (select 1 from public.sales_conversations x where x.tenant_id = p_empresa and luna_privada.tel_rd(x.customer_phone) = v) then
      return jsonb_build_object('motivo', 'plataforma_distinta');
    end if;
    return jsonb_build_object('motivo', 'sin_conversacion_del_destinatario');
  end if;
  if n > 1 then return jsonb_build_object('motivo', 'conversacion_ambigua'); end if;
  select * into h from public.sales_conversations x
   where x.tenant_id = p_empresa and x.platform = 'whatsapp' and luna_privada.tel_rd(x.customer_phone) = v;
  v_zc := nullif(btrim(coalesce(h.metadata->>'zernio_conversation_id', '')), '');
  v_cta := nullif(btrim(coalesce(h.metadata->>'zernio_account_id', '')), '');
  if v_zc is null then return jsonb_build_object('motivo', 'conversacion_remota_ausente'); end if;
  if v_cta is null then return jsonb_build_object('motivo', 'cuenta_ausente'); end if;
  if (select count(*) from public.sales_conversations x where x.metadata->>'zernio_conversation_id' = v_zc) > 1 then
    return jsonb_build_object('motivo', 'conversacion_remota_ambigua');
  end if;
  if exists (select 1 from public.zernio_cuentas z where z.zernio_account_id = v_cta and z.tenant_id is distinct from p_empresa) then
    return jsonb_build_object('motivo', 'cuenta_de_otra_empresa');
  end if;
  if not exists (select 1 from public.zernio_cuentas z where z.tenant_id = p_empresa and z.activo and z.platform = 'whatsapp'
                  and z.zernio_account_id = v_cta) then
    return jsonb_build_object('motivo', 'cuenta_no_verificada');
  end if;
  select max(coalesce(m.enviado_en, m.created_at)) into v_ult from public.sales_messages m
   where m.conversation_id = h.id and m.tenant_id = p_empresa and m.sender_type = 'user';
  return jsonb_build_object('chat', h.id, 'zernio_conversacion', v_zc, 'cuenta', v_cta, 'plataforma', h.platform,
    'destinatario_hash', luna_privada.b3_hash(v), 'ultimo_mensaje', v_ult,
    'ventana_abierta', v_ult is not null and v_ult > luna_privada.ahora() - interval '24 hours');
end $$;

-- Identidad ACTUAL (cv) frente a la registrada (sesión o reserva). null = coincide.
create or replace function luna_privada.b3_identidad_motivo(p_chat uuid, p_conv text, p_cuenta text, p_hash text, cv jsonb) returns text
language sql immutable set search_path = '' as $$
  select case
    when cv is null then 'sin_conversacion_del_destinatario'
    when cv->>'motivo' is not null then cv->>'motivo'
    when p_chat is null or p_conv is null or p_cuenta is null or p_hash is null then 'identidad_incompleta'
    when cv->>'destinatario_hash' is distinct from p_hash then 'destinatario_cambio'
    when cv->>'chat' is distinct from p_chat::text then 'chat_cambio'
    when cv->>'zernio_conversacion' is distinct from p_conv then 'conversacion_remota_cambio'
    when cv->>'cuenta' is distinct from p_cuenta then 'cuenta_cambio'
    when cv->>'plataforma' is distinct from 'whatsapp' then 'plataforma_distinta'
    when not coalesce((cv->>'ventana_abierta')::boolean, false) then 'fuera_de_ventana'
  end $$;

-- Invalida UNA reserva que nunca empezó a transmitirse. Para siempre: el
-- disparador impide que vuelva. Su solicitud/permiso y su mensaje del chat
-- quedan cerrados (con trazabilidad).
create or replace function luna_privada.b3_invalidar_reserva(p_msg uuid, p_motivo text) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare mm luna_privada.b3_mensajes%rowtype; v_ahora timestamptz := luna_privada.ahora();
begin
  update luna_privada.b3_mensajes set estado = 'invalidado', cerrado = v_ahora,
         resultado = coalesce(resultado, '{}'::jsonb) || jsonb_build_object('motivo', left(p_motivo, 80), 'invalidado', v_ahora)
   where id = p_msg and estado = 'reservado'
  returning * into mm;
  if mm.id is null then return false; end if;
  if mm.tipo = 'solicitud' then
    update luna_privada.b1_solicitudes set estado = 'cancelada', cancelada_motivo = left('reserva_invalidada:' || p_motivo, 120),
           envio_estado = 'fallido',
           envio_resultado = jsonb_build_object('motivo', 'reserva_invalidada_sin_transmitir', 'detalle', p_motivo, 'registrado', v_ahora)
     where id = mm.solicitud and envio_estado = 'reservado';
  else
    update luna_privada.b1_consentimientos set estado = 'cancelado', motivo_revocacion = left('reserva_invalidada:' || p_motivo, 120)
     where id = mm.consentimiento and intento = mm.id and estado = 'reservado';
  end if;
  update public.sales_messages set status = 'failed' where id = mm.chat_msg and tenant_id = mm.empresa and status = 'queued';
  return true;
end $$;

-- Lo que exige un motivo además de invalidar la reserva.
create or replace function luna_privada.b3_escalar(p_empresa uuid, p_motivo text) returns text
language plpgsql volatile security definer set search_path = '' as $$
begin
  -- Cambió (o ya no es único) el destinatario, el chat, la conversación remota o la
  -- cuenta: se APAGA el laboratorio. Volver exige una nueva autorización del propietario.
  if p_motivo in ('destinatario_cambio', 'chat_cambio', 'conversacion_remota_cambio', 'cuenta_cambio', 'plataforma_distinta',
                  'conversacion_ambigua', 'conversacion_remota_ambigua', 'cuenta_de_otra_empresa', 'conversacion_remota_ausente',
                  'cuenta_ausente', 'sin_conversacion_del_destinatario', 'destinatario_no_configurado', 'identidad_incompleta') then
    perform luna_privada.b3_desactivar(p_empresa, p_motivo);
    return 'laboratorio_desactivado';
  end if;
  if p_motivo in ('sesion_vencida', 'autorizacion_vencida', 'prueba_interna_desactivada', 'cuenta_no_verificada',
                  'identidad_de_la_operacion_no_coincide') then
    perform luna_privada.b3_cerrar(p_empresa, p_motivo);
    return 'sesion_cerrada';
  end if;
  return null;
end $$;

-- Cierre de sesión: lo NO reclamado se invalida (nunca salió); lo que estaba
-- transmitiéndose queda INCIERTO (retenido para conciliación, jamás se reenvía).
create or replace function luna_privada.b3_cerrar(p_empresa uuid, p_motivo text) returns int
language plpgsql volatile security definer set search_path = '' as $$
declare v_ahora timestamptz := luna_privada.ahora(); n int; rr record;
begin
  update luna_privada.b3_sesiones set estado = case when vence <= v_ahora then 'vencida' else 'cerrada' end,
         cerrada_en = v_ahora, cierre_motivo = left(p_motivo, 120)
   where empresa = p_empresa and estado = 'abierta';
  get diagnostics n = row_count;
  for rr in select id from luna_privada.b3_mensajes where empresa = p_empresa and estado = 'reservado' loop
    perform luna_privada.b3_invalidar_reserva(rr.id, 'sesion_cerrada:' || coalesce(p_motivo, ''));
  end loop;
  update luna_privada.b1_consentimientos k set estado = 'incierto', motivo_revocacion = 'sesion_cerrada_durante_el_envio'
    from luna_privada.b3_mensajes m
   where m.empresa = p_empresa and m.estado = 'transmitiendo' and k.id = m.consentimiento and k.intento = m.id and k.estado = 'reservado';
  update luna_privada.b3_mensajes set estado = 'incierto',
         resultado = coalesce(resultado, '{}'::jsonb) || jsonb_build_object('motivo', 'sesion_cerrada_durante_el_envio', 'retenido', v_ahora)
   where empresa = p_empresa and estado = 'transmitiendo';
  update luna_privada.b1_solicitudes set estado = 'cancelada', cancelada_motivo = 'sesion_cerrada'
   where empresa = p_empresa and modo = 'interno' and estado in ('propuesta', 'simulada', 'enviada');
  update luna_privada.b1_consentimientos set estado = 'cancelado', motivo_revocacion = 'sesion_cerrada'
   where empresa = p_empresa and modo = 'interno' and estado in ('vigente', 'reservado');
  return n;
end $$;

-- Mantenimiento en cada llamada: reservas vencidas → invalidadas; envíos sin
-- resultado registrado (la función se cayó) → incierto; sesión vencida → cerrada.
create or replace function luna_privada.b3_barrer(p_empresa uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare v_ahora timestamptz := luna_privada.ahora(); rr record;
begin
  for rr in select id from luna_privada.b3_mensajes where empresa = p_empresa and estado = 'reservado' and (vence is null or vence <= v_ahora) loop
    perform luna_privada.b3_invalidar_reserva(rr.id, 'reserva_vencida');
  end loop;
  update luna_privada.b1_consentimientos k set estado = 'incierto', motivo_revocacion = 'sin_registro_del_resultado'
    from luna_privada.b3_mensajes m
   where m.empresa = p_empresa and m.estado = 'transmitiendo' and m.reclamado <= v_ahora - interval '2 minutes'
     and k.id = m.consentimiento and k.intento = m.id and k.estado = 'reservado';
  update luna_privada.b3_mensajes set estado = 'incierto',
         resultado = coalesce(resultado, '{}'::jsonb) || jsonb_build_object('motivo', 'sin_registro_del_resultado', 'retenido', v_ahora)
   where empresa = p_empresa and estado = 'transmitiendo' and reclamado <= v_ahora - interval '2 minutes';
  if exists (select 1 from luna_privada.b3_sesiones where empresa = p_empresa and estado = 'abierta' and vence <= v_ahora) then
    perform luna_privada.b3_cerrar(p_empresa, 'vencida');
  end if;
end $$;

-- ── 3. Servicio (SOLO la Edge Function luna-prueba-interna, con el usuario de su JWT) ──
create or replace function public.luna283b3_servicio(p_accion text, p_usuario uuid, p jsonb default '{}') returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  t constant uuid := '00000000-0000-0000-0000-000000000001';
  s luna_privada.b3_sesiones%rowtype;
  mm luna_privada.b3_mensajes%rowtype;
  c luna_privada.b1_consentimientos%rowtype;
  x luna_privada.b1_solicitudes%rowtype;
  cv jsonb;
  r jsonb;
  v_m text;
  v_n int;
  v_tipo text;
  v_sol uuid := gen_random_uuid();
  v_msg uuid;
  v_ref text;
  v_bot jsonb := '[]'::jsonb;
  b record;
  v_clave text := 'b3-' || replace(gen_random_uuid()::text, '-', '');
  v_ahora timestamptz := luna_privada.ahora();
  v_id_msg uuid := luna_privada.b3_uuid(p->>'mensaje');
  v_id_ses uuid := luna_privada.b3_uuid(p->>'sesion');
  v_id_clave text := nullif(btrim(coalesce(p->>'clave', '')), '');
  v_texto_sol constant text := E'PRUEBA INTERNA MOTOFLOW\n\n¿Le gustaría que le escribamos más adelante para saber si pudo resolver con la pieza que le cotizamos?';
  v_texto_seg constant text := E'PRUEBA INTERNA MOTOFLOW\n\n¡Saludos! ¿Pudo resolver con la pieza que le cotizamos? Estamos a la orden para ayudarle.';
begin
  if p_usuario is null then return jsonb_build_object('ok', false, 'motivo', 'sin_usuario'); end if;
  -- Todas las operaciones de la empresa se serializan (dos pestañas, dos clics, 100 intentos).
  perform pg_advisory_xact_lock(hashtextextended(t::text, 2833));
  perform luna_privada.b3_barrer(t);

  -- Contrato B.3 retirado: una Edge Function vieja no puede reservar ni autorizar nada.
  if p_accion in ('solicitud', 'seguimiento') then
    return jsonb_build_object('ok', false, 'motivo', 'contrato_obsoleto');
  end if;

  -- ── control / registrar: SIEMPRE sobre una operación identificada ───────
  if p_accion in ('control', 'registrar') then
    if v_id_msg is null or v_id_ses is null or v_id_clave is null then
      return jsonb_build_object('ok', false, 'motivo', 'faltan_identificadores');
    end if;
    select * into mm from luna_privada.b3_mensajes where id = v_id_msg for update;
    if mm.id is null or mm.empresa <> t then return jsonb_build_object('ok', false, 'motivo', 'reserva_inexistente'); end if;
    if mm.sesion <> v_id_ses or mm.clave <> v_id_clave or mm.autorizado_por is distinct from p_usuario then
      if p_accion = 'control' and luna_privada.b3_invalidar_reserva(mm.id, 'identidad_de_la_operacion_no_coincide') then
        perform luna_privada.b3_escalar(t, 'identidad_de_la_operacion_no_coincide');
      end if;
      return jsonb_build_object('ok', false, 'motivo', 'identidad_de_la_operacion_no_coincide');
    end if;

    if p_accion = 'registrar' then
      -- Solo el resultado de un envío RECLAMADO, y una sola vez (un incierto
      -- retenido puede recibir su resultado real tardío; nada se reactiva).
      if not (mm.estado = 'transmitiendo' or (mm.estado = 'incierto' and mm.reclamado is not null and mm.registrado is null)) then
        return jsonb_build_object('ok', false, 'estado', mm.estado, 'repetido', true, 'motivo', 'sin_operacion_en_curso');
      end if;
      r := luna_privada.b2_clasificar_envio(p->'respuesta');
      -- Zernio contestó con OTRA conversación: no se da por bueno (se retiene).
      if r->>'estado' = 'enviado' and nullif(r->>'conversationId', '') is not null and r->>'conversationId' <> mm.zernio_conversation_id then
        r := r || jsonb_build_object('estado', 'incierto', 'motivo', 'conversacion_de_la_respuesta_distinta');
      end if;
      update luna_privada.b3_mensajes set estado = r->>'estado', cerrado = v_ahora, registrado = v_ahora,
             resultado = r || jsonb_build_object('registrado', v_ahora, 'tardio', mm.estado = 'incierto', 'previo', mm.resultado),
             zernio_message_id = case when r->>'estado' = 'enviado' then r->>'messageId' end,
             whatsapp_message_id = case when r->>'estado' = 'enviado' then r->>'messageId' end
       where id = mm.id;
      update public.sales_messages set status = case r->>'estado' when 'enviado' then 'sent' when 'fallido' then 'failed' else status end,
             external_message_id = case when r->>'estado' = 'enviado' then r->>'messageId' else external_message_id end
       where id = mm.chat_msg and tenant_id = t;
      if mm.tipo = 'solicitud' then
        perform luna_privada.b2_registrar_envio(mm.solicitud,
          case when r->>'estado' = 'incierto' and r->>'motivo' = 'conversacion_de_la_respuesta_distinta'
               then jsonb_build_object('timeout', true) else p->'respuesta' end);
      else
        -- Enviado → consumido. Incierto → retenido. Fallido → cancelado (sin reintentos).
        update luna_privada.b1_consentimientos set
               estado = case r->>'estado' when 'enviado' then 'consumido' when 'incierto' then 'incierto' else 'cancelado' end,
               consumido_en = case when r->>'estado' = 'enviado' then v_ahora end,
               motivo_revocacion = case when r->>'estado' = 'fallido' then 'envio_fallido' else motivo_revocacion end
         where id = mm.consentimiento and intento = mm.id and estado in ('reservado', 'incierto');
      end if;
      return r || jsonb_build_object('mensaje', mm.id);
    end if;

    -- control: RECLAMA esta reserva para transmitir (una sola vez).
    if mm.estado <> 'reservado' then
      return jsonb_build_object('ok', false, 'motivo', 'reserva_no_disponible', 'estado', mm.estado);
    end if;
    select * into s from luna_privada.b3_sesiones where id = mm.sesion for update;
    v_m := case
      when s.id is null or s.empresa <> t then 'sin_sesion'
      when s.estado <> 'abierta' then 'sesion_' || s.estado
      when s.vence <= v_ahora then 'sesion_vencida'
      when mm.vence is null or mm.vence <= v_ahora then 'reserva_vencida'
      when s.autorizado_por is distinct from p_usuario then 'usuario_no_autorizado'
      else luna_privada.b3_sesion_motivo(s.id, p_usuario) end;
    if v_m is null then
      cv := luna_privada.b3_conversacion(t);
      v_m := luna_privada.b3_identidad_motivo(s.chat, s.zernio_conversacion, s.cuenta, s.destinatario_hash, cv);
    end if;
    if v_m is null then   -- la reserva frente a la sesión (lo registrado al reservar)
      v_m := case when mm.chat is distinct from s.chat then 'chat_cambio'
                  when mm.zernio_conversation_id is distinct from s.zernio_conversacion then 'conversacion_remota_cambio'
                  when mm.cuenta is distinct from s.cuenta then 'cuenta_cambio'
                  when mm.destinatario_hash is distinct from s.destinatario_hash then 'destinatario_cambio' end;
    end if;
    if v_m is null and mm.tipo = 'solicitud' then
      select * into x from luna_privada.b1_solicitudes where id = mm.solicitud for update;
      v_m := case when x.id is null or x.empresa <> t then 'solicitud_inexistente'
                  when x.modo <> 'interno' then 'modo_distinto'
                  when x.sesion_b3 is distinct from s.id then 'solicitud_de_otra_sesion'
                  when x.estado <> 'propuesta' then 'solicitud_' || x.estado
                  when x.envio_clave is distinct from mm.clave or x.envio_estado is distinct from 'reservado' then 'solicitud_no_reservada'
                  when x.chat is distinct from s.chat then 'chat_cambio'
                  when x.zernio_conversation_id is distinct from s.zernio_conversacion then 'conversacion_remota_cambio'
                  when x.cuenta_proveedor is distinct from s.cuenta then 'cuenta_cambio'
                  when luna_privada.b3_hash(x.telefono) is distinct from s.destinatario_hash then 'destinatario_cambio' end;
    elsif v_m is null then
      select * into c from luna_privada.b1_consentimientos where id = mm.consentimiento for update;
      v_m := case when c.id is null or c.empresa <> t then 'sin_permiso_boton_valido'
                  when c.estado <> 'reservado' then 'permiso_' || c.estado
                  when c.intento is distinct from mm.id then 'permiso_de_otra_operacion'
                  when c.opcion <> 'si' or c.modo <> 'interno' or c.mensaje_boton is null then 'sin_permiso_boton_valido'
                  when c.sesion_b3 is distinct from s.id then 'permiso_de_otra_sesion'
                  when c.vence is null or c.vence <= v_ahora then 'permiso_vencido'
                  when exists (select 1 from luna_privada.b1_solicitudes z where z.id = c.solicitud and z.compra_en is not null)
                    then 'compra_posterior'
                  when c.chat is distinct from s.chat then 'chat_cambio'
                  when luna_privada.b3_hash(c.telefono) is distinct from s.destinatario_hash then 'destinatario_cambio'
                  when luna_privada.b1_exclusion(t, c.telefono, c.respondido_en) is not null then 'exclusion'
                  when luna_privada.hay_reclamo_b2(t, c.telefono, c.chat, c.respondido_en) then 'reclamacion'
                  when coalesce((luna_privada.respuesta_posterior_283(t, c.telefono, c.chat, c.respondido_en)->>'hay')::boolean, false)
                    then 'mensaje_posterior_al_permiso' end;
    end if;
    if v_m is not null then
      perform luna_privada.b3_invalidar_reserva(mm.id, v_m);
      return jsonb_build_object('ok', false, 'motivo', v_m, 'efecto', luna_privada.b3_escalar(t, v_m));
    end if;
    update luna_privada.b3_mensajes set estado = 'transmitiendo', reclamado = v_ahora where id = mm.id and estado = 'reservado';
    get diagnostics v_n = row_count;
    if v_n <> 1 then return jsonb_build_object('ok', false, 'motivo', 'reserva_no_disponible'); end if;
    if mm.tipo = 'solicitud' then
      -- Los botones nacen al reclamar: una reserva que nunca salió no tiene botón válido.
      for b in select * from (values ('si', 'Sí, escríbanme', 1), ('no', 'No, gracias', 2), ('yo_aviso', 'Yo les aviso', 3)) z(op, tit, ord) order by ord loop
        v_ref := luna_privada.b1_nueva_ref();
        insert into luna_privada.b1_botones (solicitud, opcion, titulo, ref_hash) values (mm.solicitud, b.op, b.tit, luna_privada.b1_hash(v_ref));
        v_bot := v_bot || jsonb_build_object('titulo', b.tit, 'ref', v_ref);
      end loop;
    end if;
    -- Datos CANÓNICOS: lo único que la Edge Function usa para transmitir.
    return jsonb_build_object('ok', true, 'mensaje', mm.id, 'sesion', mm.sesion, 'clave', mm.clave, 'tipo', mm.tipo,
                              'conversacion', mm.zernio_conversation_id, 'cuenta', mm.cuenta, 'texto', mm.texto,
                              'botones', case when mm.tipo = 'solicitud' then v_bot end);
  end if;

  if p_accion <> 'reservar' then raise exception 'Acción desconocida: %', p_accion; end if;

  -- ── reservar ─────────────────────────────────────────────────────────
  v_tipo := p->>'tipo';
  if v_tipo is null or v_tipo not in ('solicitud', 'seguimiento') then return jsonb_build_object('ok', false, 'motivo', 'tipo_invalido'); end if;
  select * into s from luna_privada.b3_sesiones where empresa = t and estado = 'abierta' for update;
  if s.id is null then return jsonb_build_object('ok', false, 'motivo', 'sin_sesion'); end if;
  v_m := case when s.autorizado_por is distinct from p_usuario then 'usuario_no_autorizado'
              else luna_privada.b3_sesion_motivo(s.id, p_usuario) end;
  if v_m is null then
    cv := luna_privada.b3_conversacion(t);
    v_m := luna_privada.b3_identidad_motivo(s.chat, s.zernio_conversacion, s.cuenta, s.destinatario_hash, cv);
  end if;
  if v_m is not null then
    return jsonb_build_object('ok', false, 'motivo', v_m, 'efecto', luna_privada.b3_escalar(t, v_m));
  end if;
  if s.usados >= s.max_mensajes then return jsonb_build_object('ok', false, 'motivo', 'limite_de_mensajes'); end if;
  if exists (select 1 from luna_privada.b3_mensajes where sesion = s.id and estado in ('reservado', 'transmitiendo')) then
    return jsonb_build_object('ok', false, 'motivo', 'operacion_en_curso');
  end if;

  if v_tipo = 'solicitud' then
    if exists (select 1 from luna_privada.b1_solicitudes z where z.sesion_b3 = s.id and z.estado in ('propuesta', 'enviada')) then
      return jsonb_build_object('ok', false, 'motivo', 'solicitud_pendiente_en_la_sesion');
    end if;
    update luna_privada.b3_sesiones set usados = usados + 1 where id = s.id;
    insert into luna_privada.b1_solicitudes (id, empresa, oportunidad, chat, telefono, cuenta_proveedor, canal, productos, texto,
           version_texto, modo, es_prueba, estado, creada, vence, sesion_b3, zernio_conversation_id, envio_estado, envio_clave)
    values (v_sol, t, gen_random_uuid(), s.chat, luna_privada.b3_destinatario(t), s.cuenta, 'whatsapp',
            jsonb_build_object('producto', 'PRUEBA INTERNA (ficticia)'), v_texto_sol, 'B3-v1', 'interno', false, 'propuesta',
            v_ahora, s.vence, s.id, s.zernio_conversacion, 'reservado', v_clave);
    insert into luna_privada.b3_mensajes (sesion, empresa, tipo, estado, clave, solicitud, zernio_conversation_id, cuenta, destinatario_hash,
           creado, chat, autorizado_por, vence, texto, chat_msg)
    values (s.id, t, 'solicitud', 'reservado', v_clave, v_sol, s.zernio_conversacion, s.cuenta, s.destinatario_hash,
            v_ahora, s.chat, p_usuario, least(v_ahora + interval '2 minutes', s.vence), v_texto_sol,
            luna_privada.b3_guardar_saliente(t, s.chat, v_texto_sol, v_clave, v_ahora))
    returning id into v_msg;
  else
    select k.* into c from luna_privada.b1_consentimientos k join luna_privada.b1_solicitudes z on z.id = k.solicitud
     where z.sesion_b3 = s.id and k.sesion_b3 = s.id and k.empresa = t and k.modo = 'interno' and k.opcion = 'si' and k.estado = 'vigente'
       and k.vence > v_ahora and k.mensaje_boton is not null
     order by k.respondido_en desc limit 1 for update of k;
    if c.id is null then return jsonb_build_object('ok', false, 'motivo', 'sin_permiso_boton_valido'); end if;
    if coalesce((luna_privada.respuesta_posterior_283(t, c.telefono, c.chat, c.respondido_en)->>'hay')::boolean, false) then
      update luna_privada.b1_consentimientos set estado = 'suspendido', motivo_revocacion = 'mensaje_posterior' where id = c.id;
      return jsonb_build_object('ok', false, 'motivo', 'mensaje_posterior_al_permiso');
    end if;
    update luna_privada.b3_sesiones set usados = usados + 1 where id = s.id;
    insert into luna_privada.b3_mensajes (sesion, empresa, tipo, estado, clave, consentimiento, zernio_conversation_id, cuenta, destinatario_hash,
           creado, chat, autorizado_por, vence, texto, chat_msg)
    values (s.id, t, 'seguimiento', 'reservado', v_clave, c.id, s.zernio_conversacion, s.cuenta, s.destinatario_hash,
            v_ahora, s.chat, p_usuario, least(v_ahora + interval '2 minutes', s.vence), v_texto_seg,
            luna_privada.b3_guardar_saliente(t, s.chat, v_texto_seg, v_clave, v_ahora))
    returning id into v_msg;
    update luna_privada.b1_consentimientos set estado = 'reservado', intento = v_msg, reservado_en = v_ahora where id = c.id;
  end if;
  return jsonb_build_object('ok', true, 'mensaje', v_msg, 'sesion', s.id, 'clave', v_clave, 'tipo', v_tipo,
                            'vence', least(v_ahora + interval '2 minutes', s.vence), 'restantes', s.max_mensajes - s.usados - 1);
end $$;

-- ── 4. Laboratorio y webhook: parches mínimos ───────────────────────────
-- Copia literal de la B.3 + barrido inicial.
create or replace function public.luna283b3_laboratorio(p_accion text, p jsonb default '{}') returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  t uuid := luna_privada.admin_27();
  c luna_privada.b3_config%rowtype;
  s luna_privada.b3_sesiones%rowtype;
  cv jsonb;
  v_ahora timestamptz := luna_privada.ahora();
  b1 luna_privada.consentimiento_b1%rowtype;
begin
  perform pg_advisory_xact_lock(hashtextextended(t::text, 2833));
  perform luna_privada.b3_barrer(t);   -- B.3.1
  select * into c from luna_privada.b3_config where empresa = t;
  if p_accion = 'iniciar' then
    if c.empresa is null or not c.habilitada then raise exception 'PRUEBA INTERNA desactivada: requiere autorización expresa del propietario' using errcode = '42501'; end if;
    if c.autorizacion_vence is null or c.autorizacion_vence <= v_ahora then raise exception 'La autorización temporal venció' using errcode = '42501'; end if;
    if auth.uid() is distinct from c.autorizado_usuario then raise exception 'Solo el usuario autorizado por el propietario inicia la prueba' using errcode = '42501'; end if;
    if exists (select 1 from luna_privada.b3_sesiones where empresa = t and estado = 'abierta' and vence > v_ahora) then
      raise exception 'Ya hay una sesión abierta';
    end if;
    perform luna_privada.b3_cerrar(t, 'vencida_al_iniciar_otra');
    cv := luna_privada.b3_conversacion(t);
    if cv->>'motivo' is not null then raise exception 'No se puede iniciar: %', cv->>'motivo'; end if;
    if not coalesce((cv->>'ventana_abierta')::boolean, false) then
      raise exception 'No se puede iniciar: escriba primero desde el WhatsApp autorizado (ventana de 24 h cerrada)';
    end if;
    insert into luna_privada.b3_sesiones (empresa, estado, creada, vence, max_mensajes, autorizado_por, destinatario_hash, cuenta, zernio_conversacion, chat)
    values (t, 'abierta', v_ahora, least(v_ahora + make_interval(mins => c.duracion_min), c.autorizacion_vence), c.max_mensajes, auth.uid(),
            c.destinatario_hash, cv->>'cuenta', cv->>'zernio_conversacion', (cv->>'chat')::uuid);
  elsif p_accion = 'cerrar' then
    perform luna_privada.b3_cerrar(t, coalesce(nullif(p->>'motivo', ''), 'cierre_manual'));
  elsif p_accion <> 'estado' then
    raise exception 'Acción desconocida: %', p_accion;
  end if;
  select * into s from luna_privada.b3_sesiones where empresa = t order by creada desc limit 1;
  b1 := luna_privada.b1_cfg(t);
  if s.estado = 'abierta' and s.vence <= v_ahora then perform luna_privada.b3_cerrar(t, 'vencida'); select * into s from luna_privada.b3_sesiones where id = s.id; end if;
  cv := case when c.destinatario_hash is not null then luna_privada.b3_conversacion(t) else jsonb_build_object('motivo', 'destinatario_no_configurado') end;
  return jsonb_build_object(
    'modos', jsonb_build_object(
      'simulacion', jsonb_build_object('activa', coalesce(b1.simulacion, false), 'texto', 'No se enviarán mensajes reales.'),
      'prueba_interna', jsonb_build_object('habilitada', coalesce(c.habilitada, false), 'texto', 'Solo número autorizado del propietario.'),
      'produccion_comercial', jsonb_build_object('bloqueada', true,
          'envio_real_solicitudes', coalesce(b1.envio_real_solicitudes, false), 'captura_real', coalesce(b1.captura_real, false),
          'seguimiento_real', coalesce((select x.envio_real_autorizado from luna_privada.config_27 x where x.empresa = t), false))),
    'zernio', jsonb_build_object('cuenta_whatsapp_conectada', exists (select 1 from public.zernio_cuentas z where z.tenant_id = t and z.activo and z.platform = 'whatsapp'),
                                 'webhook', 'zernio-webhook con firma HMAC; los botones de Luna se procesan en la base sin despertar al agente'),
    'destinatario', jsonb_build_object('configurado', c.destinatario_hash is not null, 'mascara', c.destinatario_mascara,
                                       'usted_es_el_autorizado', c.autorizado_usuario is not null and c.autorizado_usuario = auth.uid()),
    'autorizacion_vence', c.autorizacion_vence,
    'ventana', jsonb_build_object('abierta', coalesce((cv->>'ventana_abierta')::boolean, false), 'motivo', cv->>'motivo', 'ultimo_mensaje', cv->>'ultimo_mensaje'),
    'limites', jsonb_build_object('duracion_min', c.duracion_min, 'max_mensajes', c.max_mensajes, 'destinatarios', c.max_destinatarios, 'reintentos', 0),
    'sesion', case when s.id is null then null else jsonb_build_object('id', s.id, 'estado', s.estado, 'creada', s.creada, 'vence', s.vence,
        'usados', s.usados, 'restantes', s.max_mensajes - s.usados, 'cierre_motivo', s.cierre_motivo) end,
    'mensajes', coalesce((select jsonb_agg(jsonb_build_object('tipo', m.tipo, 'estado', m.estado, 'creado', m.creado,
        'id_confirmado', m.zernio_message_id is not null, 'resultado', m.resultado->>'motivo') order by m.creado desc)
        from luna_privada.b3_mensajes m where m.sesion = s.id), '[]'::jsonb),
    'eventos', coalesce((select jsonb_agg(jsonb_build_object('resultado', e.resultado, 'motivo', e.motivo, 'procesado', e.procesado,
        'repeticiones', e.repeticiones) order by e.procesado desc)
        from (select e.* from luna_privada.b1_eventos e join luna_privada.b1_solicitudes x on x.id = e.solicitud
               where x.sesion_b3 = s.id order by e.procesado desc limit 20) e), '[]'::jsonb),
    'consentimiento', (select jsonb_build_object('opcion', k.opcion, 'estado', k.estado, 'canal', k.canal, 'verificado', k.mensaje_boton is not null)
        from luna_privada.b1_consentimientos k join luna_privada.b1_solicitudes x on x.id = k.solicitud
        where x.sesion_b3 = s.id order by k.respondido_en desc limit 1));
end $$;

-- Copia literal de la B.3 + id remoto de la conversación para la prueba interna.
create or replace function luna_privada.b1_procesar_evento(ev jsonb) returns jsonb
language plpgsql volatile set search_path = '' as $$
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
end $$;

-- Copias literales de la B.3 + candado de la empresa.
create or replace function luna_privada.b3_registrar_destinatario(p_empresa uuid, p_tel text, p_usuario uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v text := luna_privada.tel_rd(p_tel); n text := 'luna_prueba_interna_destino_' || p_empresa::text; k uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_empresa::text, 2833));   -- B.3.1
  if v is null then raise exception 'Teléfono inválido (RD, 10 dígitos)'; end if;
  if not exists (select 1 from public.profiles pr where pr.id = p_usuario and pr.tenant_id = p_empresa)
     and not exists (select 1 from public.usuarios_empresas ue where ue.user_id = p_usuario and ue.tenant_id = p_empresa) then
    raise exception 'El usuario autorizado no pertenece a la empresa';
  end if;
  execute 'select id from vault.secrets where name = $1' into k using n;
  if k is null then execute 'select vault.create_secret($1, $2, $3)' using v, n, 'Destinatario único de la prueba interna de WhatsApp (Luna 2.8.3-B.3)';
  else execute 'select vault.update_secret($1, $2)' using k, v; end if;
  update luna_privada.b3_config set destinatario_hash = luna_privada.b3_hash(v), destinatario_mascara = '***-***-' || right(v, 4),
         autorizado_usuario = p_usuario, habilitada = false, autorizacion_vence = null, actualizado = now()
   where empresa = p_empresa;
  return jsonb_build_object('ok', true, 'mascara', '***-***-' || right(v, 4));
end $$;

create or replace function luna_privada.b3_autorizar(p_empresa uuid, p_minutos int) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_empresa::text, 2833));   -- B.3.1
  update luna_privada.b3_config set habilitada = true, autorizacion_vence = luna_privada.ahora() + make_interval(mins => least(greatest(p_minutos, 1), 120)),
         actualizado = now()
   where empresa = p_empresa and destinatario_hash is not null and autorizado_usuario is not null;
  if not found then raise exception 'Falta registrar el destinatario y el usuario autorizado'; end if;
  return jsonb_build_object('ok', true, 'vence', (select autorizacion_vence from luna_privada.b3_config where empresa = p_empresa));
end $$;

create or replace function luna_privada.b3_desactivar(p_empresa uuid, p_motivo text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare n int;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_empresa::text, 2833));   -- B.3.1
  update luna_privada.b3_config set habilitada = false, autorizacion_vence = null, actualizado = now() where empresa = p_empresa;
  n := luna_privada.b3_cerrar(p_empresa, coalesce(p_motivo, 'desactivacion'));
  return jsonb_build_object('ok', true, 'sesiones_cerradas', n);
end $$;

-- ── 5. Permisos ─────────────────────────────────────────────────────────
revoke all on function luna_privada.b3_mensajes_transicion(), luna_privada.b3_uuid(text), luna_privada.b3_conversacion(uuid),
  luna_privada.b3_identidad_motivo(uuid, text, text, text, jsonb), luna_privada.b3_invalidar_reserva(uuid, text),
  luna_privada.b3_escalar(uuid, text), luna_privada.b3_cerrar(uuid, text), luna_privada.b3_barrer(uuid)
  from public, anon, authenticated;
revoke all on function public.luna283b3_servicio(text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.luna283b3_servicio(text, uuid, jsonb) to service_role;
revoke all on function public.luna283b3_laboratorio(text, jsonb) from public, anon;
grant execute on function public.luna283b3_laboratorio(text, jsonb) to authenticated;
revoke all on luna_privada.b3_config, luna_privada.b3_sesiones, luna_privada.b3_mensajes from public, anon, authenticated;

-- ── 6. Verificación: nada real encendido, nada reutilizable ─────────────
do $v$
begin
  if exists (select 1 from luna_privada.b3_config where habilitada) then raise exception 'La prueba interna quedó habilitada'; end if;
  if exists (select 1 from luna_privada.consentimiento_b1 where envio_real_solicitudes or captura_real) then raise exception 'Algo real quedó encendido'; end if;
  if exists (select 1 from luna_privada.config_27 where modo <> 'simulacion' or envio_real_autorizado or consentimiento_auto) then
    raise exception 'El seguimiento no está en simulación';
  end if;
  if exists (select 1 from luna_privada.b3_mensajes where estado in ('reservado', 'transmitiendo')) then
    raise exception 'Quedó una reserva utilizable';
  end if;
  if has_function_privilege('anon', 'public.luna283b3_servicio(text, uuid, jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public.luna283b3_servicio(text, uuid, jsonb)', 'execute') then
    raise exception 'El servicio del laboratorio quedó expuesto';
  end if;
end $v$;

commit;
SELECT public.registrar_migracion('luna_seguimiento_283b31.sql');
