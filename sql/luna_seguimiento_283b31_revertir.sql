-- ═══════════════════════════════════════════════════════════════════════
-- REVERSIÓN de Luna 2.8.3-B.3.1 → vuelve a las funciones LITERALES de la B.3.
-- La B.3 sola es vulnerable (fallos 1 y 2 de Codex): por eso esta reversión
-- deja el laboratorio BLOQUEADO con un CHECK que impide habilitarlo. Solo una
-- nueva migración aprobada puede quitar ese candado.
-- Conserva todo el historial (no borra filas ni columnas).
-- Generado por scripts/luna283b31/armar-sql.mjs (no editar a mano).
-- ═══════════════════════════════════════════════════════════════════════
begin;

-- 1. Apagado y candado ANTES de tocar nada.
update luna_privada.b3_config set habilitada = false, autorizacion_vence = null, actualizado = now() where habilitada;
alter table luna_privada.b3_config drop constraint if exists b3_config_bloqueo_b31_revertido;
alter table luna_privada.b3_config add constraint b3_config_bloqueo_b31_revertido check (not habilitada);
update luna_privada.b3_sesiones set estado = case when vence <= now() then 'vencida' else 'cerrada' end,
       cerrada_en = now(), cierre_motivo = 'reversion_b31'
 where estado = 'abierta';

-- 2. Estados nuevos → los de la B.3 (nada queda utilizable).
drop trigger if exists b3_mensajes_transicion on luna_privada.b3_mensajes;
update luna_privada.b3_mensajes set estado = 'cancelado',
       resultado = coalesce(resultado, '{}'::jsonb) || jsonb_build_object('reversion_b31', 'reservado→cancelado')
 where estado = 'reservado';
update luna_privada.b3_mensajes set estado = 'incierto',
       resultado = coalesce(resultado, '{}'::jsonb) || jsonb_build_object('reversion_b31', 'transmitiendo→incierto')
 where estado = 'transmitiendo';
update luna_privada.b3_mensajes set estado = 'cancelado',
       resultado = coalesce(resultado, '{}'::jsonb) || jsonb_build_object('reversion_b31', 'invalidado→cancelado')
 where estado = 'invalidado';
alter table luna_privada.b3_mensajes drop constraint if exists b3_mensajes_estado_check;
alter table luna_privada.b3_mensajes add constraint b3_mensajes_estado_check
  check (estado in ('reservado', 'enviado', 'incierto', 'fallido', 'cancelado'));
update luna_privada.b1_consentimientos set estado = 'cancelado', motivo_revocacion = 'reversion_b31'
 where modo = 'interno' and estado in ('vigente', 'reservado');

-- 3. Funciones de la B.3 (literales).
create or replace function luna_privada.b3_cerrar(p_empresa uuid, p_motivo text) returns int
language plpgsql volatile security definer set search_path = '' as $$
declare v_ahora timestamptz := luna_privada.ahora(); n int;
begin
  update luna_privada.b3_sesiones set estado = case when vence <= v_ahora then 'vencida' else 'cerrada' end,
         cerrada_en = v_ahora, cierre_motivo = left(p_motivo, 120)
   where empresa = p_empresa and estado = 'abierta';
  get diagnostics n = row_count;
  -- Nada queda pendiente: solicitudes canceladas; permisos internos sin usar, cancelados.
  update luna_privada.b1_solicitudes set estado = 'cancelada', cancelada_motivo = 'sesion_cerrada'
   where empresa = p_empresa and modo = 'interno' and estado in ('propuesta', 'simulada', 'enviada');
  update luna_privada.b1_consentimientos set estado = 'cancelado', motivo_revocacion = 'sesion_cerrada'
   where empresa = p_empresa and modo = 'interno' and estado = 'vigente';
  -- Un envío podría estar en curso: NO se da por cancelado (queda incierto y su resultado real se registra al llegar).
  update luna_privada.b1_consentimientos set estado = 'incierto', motivo_revocacion = 'sesion_cerrada_durante_el_envio'
   where empresa = p_empresa and modo = 'interno' and estado = 'reservado';
  update luna_privada.b3_mensajes set estado = 'incierto', resultado = jsonb_build_object('motivo', 'sesion_cerrada_durante_el_envio')
   where empresa = p_empresa and estado = 'reservado';
  return n;
end $$;

create or replace function luna_privada.b3_registrar_destinatario(p_empresa uuid, p_tel text, p_usuario uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v text := luna_privada.tel_rd(p_tel); n text := 'luna_prueba_interna_destino_' || p_empresa::text; k uuid;
begin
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
  update luna_privada.b3_config set habilitada = false, autorizacion_vence = null, actualizado = now() where empresa = p_empresa;
  n := luna_privada.b3_cerrar(p_empresa, coalesce(p_motivo, 'desactivacion'));
  return jsonb_build_object('ok', true, 'sesiones_cerradas', n);
end $$;

create or replace function luna_privada.b3_conversacion(p_empresa uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v text := luna_privada.b3_destinatario(p_empresa); n int; h public.sales_conversations%rowtype; v_ult timestamptz;
begin
  if v is null then return jsonb_build_object('motivo', 'destinatario_no_configurado'); end if;
  select count(*) into n from public.sales_conversations x
   where x.tenant_id = p_empresa and x.platform = 'whatsapp' and luna_privada.tel_rd(x.customer_phone) = v;
  if n = 0 then return jsonb_build_object('motivo', 'sin_conversacion_del_destinatario'); end if;
  if n > 1 then return jsonb_build_object('motivo', 'conversacion_ambigua'); end if;
  select * into h from public.sales_conversations x
   where x.tenant_id = p_empresa and x.platform = 'whatsapp' and luna_privada.tel_rd(x.customer_phone) = v;
  if nullif(h.metadata->>'zernio_conversation_id', '') is null or not exists (
       select 1 from public.zernio_cuentas z where z.tenant_id = p_empresa and z.activo and z.zernio_account_id = h.metadata->>'zernio_account_id') then
    return jsonb_build_object('motivo', 'cuenta_no_verificada');
  end if;
  select max(coalesce(m.enviado_en, m.created_at)) into v_ult from public.sales_messages m
   where m.conversation_id = h.id and m.tenant_id = p_empresa and m.sender_type = 'user';
  return jsonb_build_object('chat', h.id, 'zernio_conversacion', h.metadata->>'zernio_conversation_id',
    'cuenta', h.metadata->>'zernio_account_id', 'ultimo_mensaje', v_ult,
    'ventana_abierta', v_ult is not null and v_ult > luna_privada.ahora() - interval '24 hours');
end $$;

create or replace function public.luna283b3_servicio(p_accion text, p_usuario uuid, p jsonb default '{}') returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  t uuid := '00000000-0000-0000-0000-000000000001';
  s luna_privada.b3_sesiones%rowtype;
  cv jsonb;
  v_m text;
  v_sol uuid := gen_random_uuid();
  v_msg uuid;
  v_clave text := 'b3-' || replace(gen_random_uuid()::text, '-', '');
  v_ref text;
  v_bot jsonb := '[]'::jsonb;
  b record;
  c luna_privada.b1_consentimientos%rowtype;
  mm luna_privada.b3_mensajes%rowtype;
  r jsonb;
  v_ahora timestamptz := luna_privada.ahora();
  v_texto_sol constant text := E'PRUEBA INTERNA MOTOFLOW\n\n¿Le gustaría que le escribamos más adelante para saber si pudo resolver con la pieza que le cotizamos?';
  v_texto_seg constant text := E'PRUEBA INTERNA MOTOFLOW\n\n¡Saludos! ¿Pudo resolver con la pieza que le cotizamos? Estamos a la orden para ayudarle.';
begin
  perform pg_advisory_xact_lock(hashtextextended(t::text, 2833));
  if p_accion = 'registrar' then
    select * into mm from luna_privada.b3_mensajes where id = (p->>'mensaje')::uuid for update;
    if mm.id is null then raise exception 'No existe el mensaje de la prueba'; end if;
    if not (mm.estado = 'reservado' or (mm.estado = 'incierto' and mm.resultado->>'motivo' = 'sesion_cerrada_durante_el_envio')) then
      return jsonb_build_object('estado', mm.estado, 'repetido', true);
    end if;
    r := luna_privada.b2_clasificar_envio(p->'respuesta');
    update luna_privada.b3_mensajes set estado = r->>'estado', cerrado = v_ahora, resultado = r,
           zernio_message_id = r->>'messageId', whatsapp_message_id = r->>'messageId',
           zernio_conversation_id = coalesce(r->>'conversationId', zernio_conversation_id)
     where id = mm.id;
    update public.sales_messages set status = case r->>'estado' when 'enviado' then 'sent' when 'fallido' then 'failed' else status end,
           external_message_id = coalesce(r->>'messageId', external_message_id)
     where id = mm.chat_msg and tenant_id = t;
    if mm.tipo = 'solicitud' then
      perform luna_privada.b2_registrar_envio(mm.solicitud, p->'respuesta');
    else
      update luna_privada.b1_consentimientos k set estado = case r->>'estado' when 'enviado' then 'consumido' when 'incierto' then 'incierto'
               else case when exists (select 1 from luna_privada.b3_sesiones z where z.id = mm.sesion and z.estado = 'abierta') then 'vigente' else 'cancelado' end end,
             consumido_en = case when r->>'estado' = 'enviado' then v_ahora end,
             intento = case when r->>'estado' = 'fallido' then null else intento end
       where id = mm.consentimiento and estado in ('reservado', 'incierto');
    end if;
    return r;
  end if;

  select * into s from luna_privada.b3_sesiones where empresa = t and estado = 'abierta' for update;
  if s.id is null then return jsonb_build_object('ok', false, 'motivo', 'sin_sesion'); end if;
  v_m := luna_privada.b3_sesion_motivo(s.id, p_usuario);
  if v_m is null then
    cv := luna_privada.b3_conversacion(t);
    v_m := case when cv->>'motivo' is not null then cv->>'motivo'
                when (cv->>'chat')::uuid is distinct from s.chat or cv->>'cuenta' is distinct from s.cuenta then 'conversacion_o_cuenta_cambio'
                when not coalesce((cv->>'ventana_abierta')::boolean, false) then 'fuera_de_ventana' end;
  end if;
  if v_m is not null then
    if v_m in ('sesion_vencida', 'prueba_interna_desactivada', 'autorizacion_vencida', 'destinatario_cambio') then
      perform luna_privada.b3_cerrar(t, v_m);
    end if;
    return jsonb_build_object('ok', false, 'motivo', v_m);
  end if;
  if p_accion = 'control' then return jsonb_build_object('ok', true); end if;
  if s.usados >= s.max_mensajes then return jsonb_build_object('ok', false, 'motivo', 'limite_de_mensajes'); end if;

  if p_accion = 'solicitud' then
    if exists (select 1 from luna_privada.b1_solicitudes x where x.sesion_b3 = s.id and x.estado in ('propuesta', 'enviada')) then
      return jsonb_build_object('ok', false, 'motivo', 'solicitud_pendiente_en_la_sesion');
    end if;
    update luna_privada.b3_sesiones set usados = usados + 1 where id = s.id;
    insert into luna_privada.b1_solicitudes (id, empresa, oportunidad, chat, telefono, cuenta_proveedor, canal, productos, texto,
           version_texto, modo, es_prueba, estado, creada, vence, sesion_b3, zernio_conversation_id, envio_estado, envio_clave)
    values (v_sol, t, gen_random_uuid(), s.chat, luna_privada.b3_destinatario(t), s.cuenta, 'whatsapp',
            jsonb_build_object('producto', 'PRUEBA INTERNA (ficticia)'), v_texto_sol, 'B3-v1', 'interno', false, 'propuesta',
            v_ahora, s.vence, s.id, s.zernio_conversacion, 'reservado', v_clave);
    for b in select * from (values ('si', 'Sí, escríbanme', 1), ('no', 'No, gracias', 2), ('yo_aviso', 'Yo les aviso', 3)) x(op, tit, ord) order by ord loop
      v_ref := luna_privada.b1_nueva_ref();
      insert into luna_privada.b1_botones (solicitud, opcion, titulo, ref_hash) values (v_sol, b.op, b.tit, luna_privada.b1_hash(v_ref));
      v_bot := v_bot || jsonb_build_object('titulo', b.tit, 'ref', v_ref);
    end loop;
    insert into luna_privada.b3_mensajes (sesion, empresa, tipo, estado, clave, solicitud, zernio_conversation_id, cuenta, destinatario_hash, creado, chat_msg)
    values (s.id, t, 'solicitud', 'reservado', v_clave, v_sol, s.zernio_conversacion, s.cuenta, s.destinatario_hash, v_ahora,
            luna_privada.b3_guardar_saliente(t, s.chat, v_texto_sol, v_clave, v_ahora))
    returning id into v_msg;
    return jsonb_build_object('ok', true, 'mensaje', v_msg, 'clave', v_clave, 'conversacion', s.zernio_conversacion, 'cuenta', s.cuenta,
                              'texto', v_texto_sol, 'botones', v_bot, 'restantes', s.max_mensajes - s.usados - 1);
  elsif p_accion = 'seguimiento' then
    select k.* into c from luna_privada.b1_consentimientos k join luna_privada.b1_solicitudes x on x.id = k.solicitud
     where x.sesion_b3 = s.id and k.modo = 'interno' and k.opcion = 'si' and k.estado = 'vigente' and k.vence > v_ahora
       and k.mensaje_boton is not null
     order by k.respondido_en desc limit 1 for update of k;
    if c.id is null then return jsonb_build_object('ok', false, 'motivo', 'sin_permiso_boton_valido'); end if;
    if coalesce((luna_privada.respuesta_posterior_283(t, c.telefono, c.chat, c.respondido_en)->>'hay')::boolean, false) then
      update luna_privada.b1_consentimientos set estado = 'suspendido', motivo_revocacion = 'mensaje_posterior' where id = c.id;
      return jsonb_build_object('ok', false, 'motivo', 'mensaje_posterior_al_permiso');
    end if;
    update luna_privada.b3_sesiones set usados = usados + 1 where id = s.id;
    insert into luna_privada.b3_mensajes (sesion, empresa, tipo, estado, clave, consentimiento, zernio_conversation_id, cuenta, destinatario_hash, creado, chat_msg)
    values (s.id, t, 'seguimiento', 'reservado', v_clave, c.id, s.zernio_conversacion, s.cuenta, s.destinatario_hash, v_ahora,
            luna_privada.b3_guardar_saliente(t, s.chat, v_texto_seg, v_clave, v_ahora))
    returning id into v_msg;
    update luna_privada.b1_consentimientos set estado = 'reservado', intento = v_msg, reservado_en = v_ahora where id = c.id;
    return jsonb_build_object('ok', true, 'mensaje', v_msg, 'clave', v_clave, 'conversacion', s.zernio_conversacion, 'cuenta', s.cuenta,
                              'texto', v_texto_seg, 'restantes', s.max_mensajes - s.usados - 1);
  end if;
  raise exception 'Acción desconocida: %', p_accion;
end $$;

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

-- 4. Funciones nuevas de la B.3.1.
drop function if exists luna_privada.b3_mensajes_transicion();
drop function if exists luna_privada.b3_barrer(uuid);
drop function if exists luna_privada.b3_escalar(uuid, text);
drop function if exists luna_privada.b3_invalidar_reserva(uuid, text);
drop function if exists luna_privada.b3_identidad_motivo(uuid, text, text, text, jsonb);
drop function if exists luna_privada.b3_uuid(text);

-- 5. Permisos como en la B.3.
revoke all on function luna_privada.b3_cerrar(uuid, text), luna_privada.b3_conversacion(uuid) from public, anon, authenticated;
revoke all on function public.luna283b3_servicio(text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.luna283b3_servicio(text, uuid, jsonb) to service_role;
revoke all on function public.luna283b3_laboratorio(text, jsonb) from public, anon;
grant execute on function public.luna283b3_laboratorio(text, jsonb) to authenticated;

do $v$
begin
  if exists (select 1 from luna_privada.b3_config where habilitada) then raise exception 'La prueba interna quedó habilitada'; end if;
  if not exists (select 1 from pg_constraint where conname = 'b3_config_bloqueo_b31_revertido') then raise exception 'Falta el candado'; end if;
  if exists (select 1 from luna_privada.b3_sesiones where estado = 'abierta') then raise exception 'Quedó una sesión abierta'; end if;
end $v$;

commit;
SELECT public.registrar_migracion('luna_seguimiento_283b31_revertir.sql');
