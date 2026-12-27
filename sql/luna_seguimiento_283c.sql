-- ═══════════════════════════════════════════════════════════════════════
-- Luna 2.8.3-C — Consentimiento comercial REAL por botones de WhatsApp,
-- integrado con los seguimientos automáticos. Encima de luna_seguimiento_283b31.sql.
--
-- NO ACTIVA NADA. Al terminar, todo queda como estaba:
--   · consentimiento_c (controles nuevos, por empresa): todo en false.
--   · consentimiento_b1: envio_real_solicitudes y captura_real siguen en false;
--     el CHECK «sin real» se reemplaza por uno que solo admite Morla y por un
--     disparador que exige la activación explícita en consentimiento_c.
--   · No programa tareas (el cron va aparte: luna_seguimiento_283c_cron.sql).
--
-- Controles independientes (consentimiento_c):
--   solicitud_real, captura_real, seguimiento_piloto, pausa, modo
--   (laboratorio = solo la lista de prueba | piloto), canal (solo whatsapp),
--   limite_solicitudes_dia (≤ 5), limite_seguimientos_dia (≤ 3, ADEMÁS del
--   límite general de 20), inicio, excluir_antes_de (oportunidades históricas),
--   activado_por/activado_en. Ninguna variable global: cada empresa por separado
--   y, por CHECK, solo Morla puede encender algo.
--
-- Contratos nuevos:
--   public.luna283c_servicio(llave, accion, p)   (service_role; Edge Function)
--     candidatas → reservar {oportunidad} → control {solicitud, clave} → registrar {solicitud, clave, respuesta}
--   public.luna283c_texto_webhook(p)             (service_role; zernio-webhook)
--   public.luna283c_admin(accion, p)             (administrador de la empresa activa)
-- Reversión: sql/luna_seguimiento_283c_revertir.sql
-- ═══════════════════════════════════════════════════════════════════════
begin;

-- ── 1. Controles por empresa (todo apagado) ─────────────────────────────
create table if not exists luna_privada.consentimiento_c (
  empresa uuid primary key,
  solicitud_real boolean not null default false,
  captura_real boolean not null default false,
  seguimiento_piloto boolean not null default false,
  pausa boolean not null default false,
  pausa_motivo text check (pausa_motivo is null or length(pausa_motivo) <= 200),
  modo text not null default 'laboratorio' check (modo in ('laboratorio', 'piloto')),
  canal text not null default 'whatsapp' check (canal = 'whatsapp'),
  limite_solicitudes_dia int not null default 5 check (limite_solicitudes_dia between 1 and 5),
  limite_seguimientos_dia int not null default 3 check (limite_seguimientos_dia between 1 and 3),
  max_minutos_tras_cotizacion int not null default 90 check (max_minutos_tras_cotizacion between 5 and 180),
  nombre_comercial text not null default 'Repuestos Morla' check (length(nombre_comercial) between 3 and 40),
  inicio timestamptz,
  excluir_antes_de timestamptz,
  activado_por uuid,
  activado_en timestamptz,
  texto_version text not null default 'C1-v1' check (texto_version like 'C1-%'),
  actualizado timestamptz not null default now(),
  -- Nada se enciende sin fecha de inicio, corte de históricas y responsable.
  constraint consentimiento_c_activacion check ((not solicitud_real and not captura_real and not seguimiento_piloto)
    or (inicio is not null and excluir_antes_de is not null and activado_por is not null and activado_en is not null)),
  -- Pedir permiso sin poder registrar la respuesta perdería los «No»: prohibido.
  constraint consentimiento_c_captura check ((not solicitud_real or captura_real) and (not seguimiento_piloto or captura_real)),
  -- Sin variable global: en esta etapa solo Morla puede encender algo.
  constraint consentimiento_c_solo_morla check ((not solicitud_real and not captura_real and not seguimiento_piloto)
    or empresa = '00000000-0000-0000-0000-000000000001')
);
insert into luna_privada.consentimiento_c (empresa) values ('00000000-0000-0000-0000-000000000001') on conflict (empresa) do nothing;

-- Lista de destinatarios de la PRUEBA PRIVADA (modo laboratorio). Vacía y sin
-- alta desde la app: solo el procedimiento SQL (el teléfono nunca pasa por el navegador).
create table if not exists luna_privada.c_lista_prueba (
  empresa uuid not null,
  destinatario_hash text not null,
  mascara text not null,
  autorizado_por uuid not null,
  creado timestamptz not null default now(),
  vence timestamptz not null,
  activo boolean not null default false,
  primary key (empresa, destinatario_hash),
  check (vence > creado and vence <= creado + interval '7 days')
);

-- Rastro de cambios de controles y acciones del administrador.
create table if not exists luna_privada.c_historial (
  id bigserial primary key,
  empresa uuid not null,
  momento timestamptz not null default now(),
  usuario uuid,
  accion text not null,
  antes jsonb,
  despues jsonb,
  motivo text
);

alter table luna_privada.consentimiento_c enable row level security;
alter table luna_privada.c_lista_prueba enable row level security;
alter table luna_privada.c_historial enable row level security;
revoke all on luna_privada.consentimiento_c, luna_privada.c_lista_prueba, luna_privada.c_historial from public, anon, authenticated;

-- ── 2. Solicitudes reales: estado de transmisión e índices anti-duplicado ─
alter table luna_privada.b1_solicitudes add column if not exists reserva_vence timestamptz;
alter table luna_privada.b1_solicitudes add column if not exists chat_msg uuid;
alter table luna_privada.b1_solicitudes drop constraint if exists b1_solicitudes_envio_estado_check;
alter table luna_privada.b1_solicitudes add constraint b1_solicitudes_envio_estado_check
  check (envio_estado is null or envio_estado in ('reservado', 'transmitiendo', 'enviado', 'incierto', 'fallido'));
-- Una sola solicitud C por cotización, para siempre (aunque falle o venza).
create unique index if not exists b1_solicitudes_c_una_por_opp on luna_privada.b1_solicitudes (oportunidad)
  where version_texto like 'C1-%';
-- Una sola solicitud C pendiente por cliente.
create unique index if not exists b1_solicitudes_c_una_pendiente_tel on luna_privada.b1_solicitudes (empresa, telefono)
  where version_texto like 'C1-%' and estado = 'propuesta';
create unique index if not exists b1_solicitudes_envio_clave on luna_privada.b1_solicitudes (envio_clave) where envio_clave is not null;
create index if not exists b1_solicitudes_chat on luna_privada.b1_solicitudes (chat);

-- ── 3. Reemplazo del CHECK bloqueante de consentimiento_b1 ─────────────
-- Antes: CHECK (NOT envio_real_solicitudes AND NOT captura_real).
-- Ahora: solo Morla (CHECK) Y solo si consentimiento_c lo autoriza (disparador).
-- Las banderas de b1 son un REFLEJO de consentimiento_c: no se tocan a mano.
create or replace function luna_privada.c_proteger_b1() returns trigger
language plpgsql set search_path = '' as $$
declare c luna_privada.consentimiento_c%rowtype;
begin
  if new.envio_real_solicitudes or new.captura_real then
    select * into c from luna_privada.consentimiento_c where empresa = new.empresa;
    if c.empresa is null or c.activado_por is null
       or (new.envio_real_solicitudes and not c.solicitud_real)
       or (new.captura_real and not c.captura_real) then
      raise exception 'Envío/captura real de consentimiento solo desde luna_privada.consentimiento_c (2.8.3-C)' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

alter table luna_privada.consentimiento_b1 drop constraint if exists consentimiento_b1_sin_real;
alter table luna_privada.consentimiento_b1 drop constraint if exists consentimiento_b1_real_solo_morla;
alter table luna_privada.consentimiento_b1 add constraint consentimiento_b1_real_solo_morla
  check ((not envio_real_solicitudes and not captura_real) or empresa = '00000000-0000-0000-0000-000000000001');
drop trigger if exists consentimiento_b1_real_c on luna_privada.consentimiento_b1;
create trigger consentimiento_b1_real_c before insert or update on luna_privada.consentimiento_b1
  for each row execute function luna_privada.c_proteger_b1();

-- Cambios en consentimiento_c: responsable verificado, rastro y reflejo en b1.
create or replace function luna_privada.c_antes_cambio() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.actualizado := now();
  if (new.solicitud_real or new.captura_real or new.seguimiento_piloto) and not exists (
       select 1 from public.profiles p where p.id = new.activado_por and p.tenant_id = new.empresa and p.role in ('owner', 'admin')) then
    raise exception 'La activación exige un administrador de la empresa (activado_por)' using errcode = '42501';
  end if;
  return new;
end $$;
create or replace function luna_privada.c_despues_cambio() returns trigger
language plpgsql set search_path = '' as $$
begin
  insert into luna_privada.c_historial (empresa, usuario, accion, antes, despues)
  values (new.empresa, new.activado_por, 'controles', case when tg_op = 'UPDATE' then to_jsonb(old) end, to_jsonb(new));
  update luna_privada.consentimiento_b1 set envio_real_solicitudes = new.solicitud_real, captura_real = new.captura_real, actualizado = now()
   where empresa = new.empresa
     and (envio_real_solicitudes is distinct from new.solicitud_real or captura_real is distinct from new.captura_real);
  return null;
end $$;
drop trigger if exists consentimiento_c_antes on luna_privada.consentimiento_c;
create trigger consentimiento_c_antes before insert or update on luna_privada.consentimiento_c
  for each row execute function luna_privada.c_antes_cambio();
drop trigger if exists consentimiento_c_despues on luna_privada.consentimiento_c;
create trigger consentimiento_c_despues after insert or update on luna_privada.consentimiento_c
  for each row execute function luna_privada.c_despues_cambio();

-- ── 4. Estado efectivo, horario del seguimiento y texto ────────────────
create or replace function luna_privada.c_estado(p_empresa uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'existe', c.empresa is not null,
    'pausa', coalesce(c.pausa, false) or coalesce(k.pausa, false),
    'solicitud', coalesce(c.solicitud_real and c.captura_real and not c.pausa and not coalesce(k.pausa, false)
                          and c.inicio <= luna_privada.ahora()
                          and (c.modo = 'laboratorio' or c.seguimiento_piloto), false),
    'captura', coalesce(c.captura_real, false),
    'seguimiento', coalesce(c.seguimiento_piloto and c.captura_real and not c.pausa and c.inicio <= luna_privada.ahora(), false),
    'modo', coalesce(c.modo, 'laboratorio'),
    'limite_solicitudes_dia', coalesce(c.limite_solicitudes_dia, 0),
    'limite_seguimientos_dia', coalesce(c.limite_seguimientos_dia, 0),
    'max_minutos', coalesce(c.max_minutos_tras_cotizacion, 90),
    'nombre', coalesce(c.nombre_comercial, ''),
    'inicio', c.inicio, 'excluir_antes_de', c.excluir_antes_de,
    'version', coalesce(c.texto_version, 'C1-v1'))
  from (select 1) u
  left join luna_privada.consentimiento_c c on c.empresa = p_empresa
  left join luna_privada.config_27 k on k.empresa = p_empresa $$;

-- Primer momento en que el seguimiento podría salir (espera + días + horario).
create or replace function luna_privada.c_programado(p_empresa uuid, p_momento timestamptz) returns timestamptz
language plpgsql stable set search_path = '' as $$
declare
  cfg jsonb := luna_privada.cfg_27(p_empresa);
  v timestamp;
  hi int; hf int; i int;
begin
  if cfg is null or p_momento is null then return null; end if;
  hi := (cfg->>'hora_inicio')::int; hf := (cfg->>'hora_fin')::int;
  v := (p_momento + make_interval(hours => (cfg->>'horas_espera')::int)) at time zone 'America/Santo_Domingo';
  for i in 0..8 loop
    if (cfg->'dias') @> to_jsonb(extract(isodow from v)::int) then
      if extract(hour from v) < hi then v := date_trunc('day', v) + make_interval(hours => hi); end if;
      if extract(hour from v) < hf then return v at time zone 'America/Santo_Domingo'; end if;
    end if;
    v := date_trunc('day', v) + interval '1 day' + make_interval(hours => hi);
  end loop;
  return null;
end $$;

-- Temas que impiden pedir permiso comercial (pagos, devoluciones, garantías, pedidos, quejas, envíos con problema).
create or replace function luna_privada.c_tema_sensible(p_empresa uuid, p_chat uuid, p_desde timestamptz) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from public.sales_messages u
    where u.tenant_id = p_empresa and u.conversation_id = p_chat and u.sender_type = 'user'
      and coalesce(u.enviado_en, u.created_at) >= coalesce(p_desde, luna_privada.ahora()) - interval '30 days'
      and coalesce(u.enviado_en, u.created_at) <= luna_privada.ahora()
      and luna_privada.normalizar_277(u.message_text) ~
        '\m(comprobante|transferi\w*|deposit\w*|pague|pagu[eé]|ya pague|pago|devol\w*|garantia|reclam\w*|queja|no (me )?(ha )?llegad?o|no llego|se perdio|pedido|no me escrib\w*|no me mand\w*|no me molest\w*)\M') $$;

create or replace function luna_privada.c_texto(p_opp uuid) returns text
language plpgsql stable set search_path = '' as $$
declare
  o luna_privada.oportunidades_27%rowtype;
  e jsonb;
  v_prog timestamptz;
  v_dias int;
  v_cuando text;
  v_pieza text;
begin
  select * into o from luna_privada.oportunidades_27 where id = p_opp;
  e := luna_privada.c_estado(o.empresa);
  v_prog := luna_privada.c_programado(o.empresa, o.momento_precio);
  v_dias := (v_prog at time zone 'America/Santo_Domingo')::date - (luna_privada.ahora() at time zone 'America/Santo_Domingo')::date;
  -- Solo se promete «mañana» si el seguimiento cae mañana de verdad.
  v_cuando := case when v_dias = 1 then 'mañana' else 'más adelante' end;
  v_pieza := nullif(btrim(left(regexp_replace(coalesce(o.producto, ''), '[^[:alnum:] áéíóúüñÁÉÍÓÚÜÑ/.,-]', '', 'g'), 60)), '');
  if v_pieza ~ '(RD|\$|[0-9]{5,})' then v_pieza := null; end if;
  -- Debe reconocerla luna_privada.es_solicitud_consentimiento_277 («te parece bien que te escriba…»):
  -- así la solicitud no cuenta como actividad posterior que cancele su propio seguimiento.
  return '¿Te parece bien que te escribamos ' || v_cuando || ' por aquí, desde ' || (e->>'nombre')
      || ', para darle seguimiento a esta cotización' || coalesce(' de ' || v_pieza, '')
      || '? Es solo sobre esta cotización; si prefieres que no, te seguimos atendiendo igual.';
end $$;

-- ── 5. ¿Se puede pedir permiso para ESTA cotización ahora? ──────────────
-- null = sí. p_propia: la solicitud que se está controlando (no cuenta como previa).
create or replace function luna_privada.c_motivo_solicitud(p_opp uuid, p_propia uuid default null) returns text
language plpgsql stable set search_path = '' as $$
declare
  o luna_privada.oportunidades_27%rowtype;
  h public.sales_conversations%rowtype;
  e jsonb;
  cfg jsonb;
  v_ahora timestamptz := luna_privada.ahora();
  v_ult timestamptz;
  v_prog timestamptz;
  v_hash text;
  x text;
begin
  select * into o from luna_privada.oportunidades_27 where id = p_opp;
  if not found then return 'sin_oportunidad'; end if;
  e := luna_privada.c_estado(o.empresa);
  if not (e->>'solicitud')::boolean then
    return case when (e->>'pausa')::boolean then 'pausa' else 'solicitud_real_desactivada' end;
  end if;
  cfg := luna_privada.cfg_27(o.empresa);
  if e->>'modo' = 'piloto' and not luna_privada.envio_permitido(o.empresa) then return 'seguimiento_no_habilitado'; end if;
  -- Oportunidades históricas: nunca.
  if o.momento_precio is null or o.momento_precio < (e->>'excluir_antes_de')::timestamptz then return 'oportunidad_historica'; end if;
  if o.momento_precio > v_ahora then return 'fuera_de_orden'; end if;
  if o.momento_precio < v_ahora - make_interval(mins => (e->>'max_minutos')::int) then return 'cotizacion_antigua'; end if;
  -- Canal y destinatario verificables.
  select * into h from public.sales_conversations where id = o.chat and tenant_id = o.empresa;
  if h.id is null then return 'sin_conversacion'; end if;
  if h.platform <> 'whatsapp' or coalesce(h.metadata->>'source', '') <> 'zernio' or nullif(h.metadata->>'zernio_conversation_id', '') is null
     or not exists (select 1 from public.zernio_cuentas z where z.tenant_id = o.empresa and z.activo and z.platform = 'whatsapp'
                     and z.zernio_account_id = h.metadata->>'zernio_account_id') then
    return 'canal_no_soportado';
  end if;
  if coalesce(h.metadata->>'grupo', 'false') = 'true' then return 'grupo'; end if;
  if o.telefono is null or luna_privada.tel_rd(h.customer_phone) is distinct from o.telefono then return 'destinatario_no_verificado'; end if;
  -- Piloto: solo cotizaciones que Luna (motor nuevo) envió de verdad en esa conversación.
  if o.cotizador is distinct from 'luna' then return 'no_cotizo_luna'; end if;
  if not exists (select 1 from luna_prod.decisiones d where d.tenant_id = o.empresa and d.conversation_id = o.chat
                  and d.enviado and d.enviado_message_id = o.precio_msg and d.modo = 'nuevo') then
    return 'fuera_del_piloto';
  end if;
  -- Contactos que nunca reciben esta solicitud.
  x := (select m.modo from luna_prod.contacto_modo m
         where m.tenant_id = o.empresa and m.clave in ('tel:' || o.telefono, 'conv:' || o.chat::text)
           and (m.modo <> 'pausa' or m.pausa_hasta is null or m.pausa_hasta > v_ahora)
         order by (m.clave like 'tel:%') desc, m.cambiado_en desc limit 1);
  if x is not null and x <> 'cliente' then return 'contacto_' || x; end if;
  if public._ia_conversacion_excluida(o.chat) then return 'contacto_excluido'; end if;
  if coalesce(h.metadata->>'agente_pausado', 'false') = 'true' then return 'agente_pausado'; end if;
  if h.assigned_to is not null then return 'vendedor_asignado'; end if;
  if exists (select 1 from luna_privada.b3_sesiones s where s.empresa = o.empresa and s.chat = o.chat) then return 'conversacion_de_laboratorio'; end if;
  v_hash := luna_privada.b3_hash(o.telefono);
  if exists (select 1 from luna_privada.b3_config b where b.empresa = o.empresa and b.destinatario_hash = v_hash) then
    return 'numero_del_propietario';
  end if;
  if e->>'modo' = 'laboratorio' and not exists (select 1 from luna_privada.c_lista_prueba l where l.empresa = o.empresa
       and l.destinatario_hash = v_hash and l.activo and l.vence > v_ahora) then
    return 'fuera_de_la_lista_de_prueba';
  end if;
  -- La cotización.
  if o.clase_cotizacion is distinct from 'cotizacion_confirmada' then return 'sin_cotizacion_valida'; end if;
  if nullif(btrim(coalesce(o.producto, '')), '') is null then return 'pieza_sin_identificar'; end if;
  if o.estado not in ('nuevo', 'evaluado', 'pendiente_aprobacion', 'aprobado', 'pospuesto') then return 'oportunidad_cerrada'; end if;
  if o.resultado = 'compro' or o.compra_estado in ('confirmada', 'compra_confirmada', 'probable', 'compro_cotizado', 'compro_otro', 'compra_parcial') then
    return 'ya_compro';
  end if;
  if o.motivo in ('no_contacto', 'revocacion', 'negativo', 'exclusion_permanente', 'cliente_no_interesado', 'pidio_no_contacto', 'negativa_cliente') then
    return 'rechazo_del_cliente';
  end if;
  if exists (select 1 from luna_privada.vinculos_caja_28 k where k.oportunidad = o.id and k.estado in ('seleccionada', 'fallo', 'vinculada')) then
    return 'vinculo_caja';
  end if;
  if luna_privada.hay_reclamo_b2(o.empresa, o.telefono, o.chat, o.momento_precio) then return 'reclamacion'; end if;
  if luna_privada.c_tema_sensible(o.empresa, o.chat, o.momento_precio) then return 'tema_sensible'; end if;
  if coalesce((luna_privada.respuesta_posterior_283(o.empresa, o.telefono, o.chat, o.momento_precio)->>'hay')::boolean, false) then
    return 'cliente_respondio';
  end if;
  if exists (select 1 from public.sales_messages m where m.tenant_id = o.empresa and m.conversation_id = o.chat and m.sender_type = 'agent'
              and m.id <> o.precio_msg and coalesce(m.enviado_en, m.created_at) > o.momento_precio
              and coalesce(m.raw_data->>'origen', '') <> 'luna_consentimiento_c') then
    return 'actividad_posterior';
  end if;
  -- Nunca después de una despedida.
  if (select luna_privada.normalizar_277(u.message_text) from public.sales_messages u
       where u.tenant_id = o.empresa and u.conversation_id = o.chat and u.sender_type = 'user'
         and coalesce(u.enviado_en, u.created_at) <= o.momento_precio
       order by coalesce(u.enviado_en, u.created_at) desc, u.id desc limit 1)
     ~ '^\W*(ok |okey |bueno |dale |listo )?(gracias|muchas gracias|bye|chao|adios|hasta luego|nos vemos|bendiciones)\W*$' then
    return 'despedida';
  end if;
  x := luna_privada.b1_exclusion(o.empresa, o.telefono, null);
  if x is not null then return x; end if;
  -- Permisos y solicitudes: una por cotización, nunca repetir, nunca a quien dijo que no.
  if exists (select 1 from luna_privada.b1_consentimientos c where c.oportunidad = o.id and c.estado in ('vigente', 'reservado')) then return 'permiso_vigente'; end if;
  if exists (select 1 from luna_privada.b1_solicitudes s where s.oportunidad = o.id and s.id is distinct from p_propia) then return 'ya_se_pidio'; end if;
  if exists (select 1 from luna_privada.b1_solicitudes s where s.empresa = o.empresa and s.telefono = o.telefono and s.modo = 'real'
              and s.id is distinct from p_propia and s.estado = 'propuesta') then return 'solicitud_pendiente_cliente'; end if;
  if exists (select 1 from luna_privada.b1_consentimientos c where c.empresa = o.empresa and c.telefono = o.telefono and c.modo = 'real'
              and (c.opcion <> 'si' or c.estado in ('rechazado', 'revocado'))) then return 'rechazo_previo'; end if;
  if exists (select 1 from luna_privada.b1_solicitudes s where s.empresa = o.empresa and s.telefono = o.telefono and s.modo = 'real'
              and s.id is distinct from p_propia
              and s.creada > v_ahora - make_interval(days => (cfg->>'dias_entre_cliente')::int)) then return 'solicitud_reciente_cliente'; end if;
  -- Ventana de atención de WhatsApp (24 h desde el último mensaje del cliente).
  select max(coalesce(m.enviado_en, m.created_at)) into v_ult from public.sales_messages m
   where m.conversation_id = o.chat and m.tenant_id = o.empresa and m.sender_type = 'user' and coalesce(m.enviado_en, m.created_at) <= v_ahora;
  if v_ult is null or v_ult <= v_ahora - interval '24 hours' then return 'fuera_de_ventana'; end if;
  -- Pedir permiso para un seguimiento que no cabría en la ventana sería engañoso.
  v_prog := luna_privada.c_programado(o.empresa, o.momento_precio);
  if v_prog is null or v_prog > v_ahora + interval '24 hours' - make_interval(mins => (cfg->>'margen_ventana_min')::int + 30) then
    return 'seguimiento_fuera_de_ventana';
  end if;
  return null;
end $$;

-- ── 6. Seguimiento: el permiso real exige el flujo C completo ───────────
create or replace function luna_privada.c_motivo_seguimiento(p_cons uuid) returns text
language plpgsql stable set search_path = '' as $$
declare
  c luna_privada.b1_consentimientos%rowtype;
  s luna_privada.b1_solicitudes%rowtype;
  e jsonb;
  v_ahora timestamptz := luna_privada.ahora();
  v_hoy timestamptz;
  v_texto text;
begin
  select * into c from luna_privada.b1_consentimientos where id = p_cons;
  select * into s from luna_privada.b1_solicitudes where id = c.solicitud;
  if c.id is null or s.id is null or s.version_texto not like 'C1-%' or s.modo <> 'real'
     or s.envio_estado is distinct from 'enviado' or s.mensaje_proveedor_id is null then
    return 'permiso_sin_solicitud_enviada';
  end if;
  -- Un permiso sin el evento verificado del proveedor (p. ej. escrito a mano) no vale.
  if not exists (select 1 from luna_privada.b1_eventos ev where ev.id = c.evento and ev.empresa = c.empresa and ev.tipo = 'boton'
                  and ev.resultado = 'aceptado' and ev.modo = 'real' and ev.mensaje_id = c.mensaje_boton
                  and ev.solicitud = s.id) then
    return 'permiso_sin_evento_verificado';
  end if;
  e := luna_privada.c_estado(c.empresa);
  if (e->>'pausa')::boolean then return 'pausa'; end if;
  if not (e->>'seguimiento')::boolean then return 'seguimiento_piloto_desactivado'; end if;
  if s.creada < (e->>'excluir_antes_de')::timestamptz then return 'oportunidad_historica'; end if;
  -- Cualquier mensaje del cliente desde la solicitud (salvo la pulsación que dio el permiso) lo deja sin efecto.
  if exists (select 1 from public.sales_messages u where u.tenant_id = c.empresa and u.conversation_id = s.chat and u.sender_type = 'user'
              and u.id is distinct from c.mensaje_boton
              and coalesce(u.message_type, 'text') not in ('system', 'status', 'receipt', 'read', 'delivery', 'reaction_removed')
              and greatest(coalesce(u.enviado_en, u.created_at), u.created_at) > s.creada
              and least(coalesce(u.enviado_en, u.created_at), u.created_at) <= v_ahora) then
    return 'mensaje_del_cliente_despues_de_la_solicitud';
  end if;
  v_hoy := date_trunc('day', v_ahora at time zone 'America/Santo_Domingo') at time zone 'America/Santo_Domingo';
  if (select count(*) from luna_privada.intentos_27 i join luna_privada.b1_consentimientos k on k.intento = i.id
       where i.empresa = c.empresa and k.modo = 'real' and i.estado <> 'cancelado' and i.reservado >= v_hoy
         and i.id is distinct from c.intento) >= (e->>'limite_seguimientos_dia')::int then
    return 'limite_seguimientos_piloto';
  end if;
  return null;
end $$;

-- Copia de producción (2.8.3-B.2) + la compuerta C al principio.
create or replace function luna_privada.permiso_boton_estado_b2(p_opp uuid) returns jsonb
language plpgsql stable set search_path = '' as $$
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
  -- 2.8.3-C: solicitud real enviada, evento verificado, piloto encendido, sin pausa, límite propio.
  if v_m is null then v_m := luna_privada.c_motivo_seguimiento(c.id); end if;
  if v_m is null and luna_privada.hay_reclamo_b2(o.empresa, o.telefono, o.chat, o.momento_precio) then v_m := 'reclamacion'; end if;
  if v_m is null and coalesce((luna_privada.respuesta_posterior_283(o.empresa, o.telefono, o.chat, c.respondido_en)->>'hay')::boolean, false) then
    v_m := 'mensaje_posterior_al_permiso';
  end if;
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
end $$;

-- Copia de producción + candado por empresa: el límite diario del piloto no se rebasa con procesos simultáneos.
create or replace function luna_privada.permiso_reservar_b2(p_opp uuid, p_intento uuid) returns boolean
language plpgsql set search_path = '' as $$
declare v uuid; t uuid;
begin
  select empresa into t from luna_privada.oportunidades_27 where id = p_opp;
  if t is null then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended(t::text, 2830));
  v := luna_privada.permiso_boton_b2(p_opp);
  if v is null then return false; end if;
  update luna_privada.b1_consentimientos set estado = 'reservado', intento = p_intento, reservado_en = luna_privada.ahora()
   where id = v and estado = 'vigente' and intento is null;
  return found;
end $$;

-- ── 7. Envío de la solicitud: reservar → control → registrar ───────────
create or replace function luna_privada.c_uuid(t text) returns uuid
language sql immutable set search_path = '' as $$
  select case when t ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then t::uuid end $$;

create or replace function luna_privada.c_guardar_saliente(t uuid, p_chat uuid, p_texto text, p_clave text, p_ahora timestamptz) returns uuid
language sql security definer set search_path = '' as $$
  insert into public.sales_messages (tenant_id, conversation_id, platform, sender_type, message_type, message_text, status,
         external_message_id, raw_data, created_at)
  values (t, p_chat, 'whatsapp', 'agent', 'text', p_texto, 'queued', p_clave,
          jsonb_build_object('origen', 'luna_consentimiento_c', 'botones', true), p_ahora)
  returning id $$;

create or replace function luna_privada.c_evento(p_empresa uuid, p_tipo text, p_resultado text, p_motivo text, p_solicitud uuid, p_datos jsonb)
returns void language sql set search_path = '' as $$
  insert into luna_privada.b1_eventos (empresa, evento_id, modo, es_prueba, tipo, recibido, procesado, resultado, motivo, solicitud, datos)
  values (p_empresa, 'c-' || p_tipo || '-' || gen_random_uuid(), 'real', false, p_tipo, luna_privada.ahora(), luna_privada.ahora(),
          p_resultado, p_motivo, p_solicitud, p_datos) $$;

create or replace function luna_privada.c_invalidar(p_sol uuid, p_motivo text) returns boolean
language plpgsql set search_path = '' as $$
declare s luna_privada.b1_solicitudes%rowtype;
begin
  update luna_privada.b1_solicitudes set envio_estado = 'fallido', estado = 'cancelada', cancelada_motivo = p_motivo
   where id = p_sol and envio_estado = 'reservado' returning * into s;
  if s.id is null then return false; end if;
  update public.sales_messages set status = 'failed' where id = s.chat_msg and tenant_id = s.empresa;
  perform luna_privada.c_evento(s.empresa, 'solicitud_invalidada', 'bloqueado', p_motivo, s.id, '{}'::jsonb);
  return true;
end $$;

-- Reservas no reclamadas → canceladas. Transmisiones sin registro → INCIERTAS (retenidas, jamás se reenvían).
create or replace function luna_privada.c_barrer() returns jsonb
language plpgsql set search_path = '' as $$
declare a int := 0; b int := 0; r record; v_ahora timestamptz := luna_privada.ahora();
begin
  for r in select id from luna_privada.b1_solicitudes where version_texto like 'C1-%' and envio_estado = 'reservado' and reserva_vence <= v_ahora loop
    if luna_privada.c_invalidar(r.id, 'reserva_vencida') then a := a + 1; end if;
  end loop;
  with x as (update luna_privada.b1_solicitudes set envio_estado = 'incierto',
                    envio_resultado = jsonb_build_object('clasificacion', jsonb_build_object('estado', 'incierto', 'motivo', 'sin_registro'), 'registrado', v_ahora)
              where version_texto like 'C1-%' and envio_estado = 'transmitiendo' and reserva_vence + interval '5 minutes' <= v_ahora
              returning id, empresa)
  select count(*) into b from x;
  perform luna_privada.b1_vencer();
  return jsonb_build_object('reservas_vencidas', a, 'inciertas', b);
end $$;

create or replace function public.luna283c_servicio(p_llave uuid, p_accion text, p jsonb default '{}') returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  s luna_privada.b1_solicitudes%rowtype;
  o luna_privada.oportunidades_27%rowtype;
  h public.sales_conversations%rowtype;
  e jsonb;
  r jsonb;
  v_ahora timestamptz := luna_privada.ahora();
  v_hoy timestamptz;
  v_m text;
  v_id uuid;
  v_clave text;
  v_texto text;
  v_msg uuid;
  v_ref text;
  v_bot jsonb := '[]'::jsonb;
  v_t uuid;
  v_n int;
  b record;
begin
  perform luna_privada.validar_llave(p_llave);

  if p_accion = 'candidatas' then
    perform luna_privada.c_barrer();
    return jsonb_build_object('ok', true, 'oportunidades', coalesce((
      select jsonb_agg(x.id order by x.momento_precio) from (
        select o2.id, o2.momento_precio from luna_privada.oportunidades_27 o2
         where (luna_privada.c_estado(o2.empresa)->>'solicitud')::boolean
           and o2.momento_precio > v_ahora - interval '3 hours'
           and luna_privada.c_motivo_solicitud(o2.id) is null
         order by o2.momento_precio limit 5) x), '[]'::jsonb));
  end if;

  if p_accion = 'reservar' then
    select * into o from luna_privada.oportunidades_27 where id = luna_privada.c_uuid(p->>'oportunidad');
    if o.id is null then return jsonb_build_object('ok', false, 'motivo', 'sin_oportunidad'); end if;
    -- Todo lo de la empresa en fila: diez procesos a la vez = una sola solicitud.
    perform pg_advisory_xact_lock(hashtextextended(o.empresa::text, 2830));
    perform luna_privada.c_barrer();
    v_m := luna_privada.c_motivo_solicitud(o.id);
    e := luna_privada.c_estado(o.empresa);
    if v_m is null then
      v_hoy := date_trunc('day', v_ahora at time zone 'America/Santo_Domingo') at time zone 'America/Santo_Domingo';
      if (select count(*) from luna_privada.b1_solicitudes z where z.empresa = o.empresa and z.modo = 'real'
            and z.version_texto like 'C1-%' and z.creada >= v_hoy and z.envio_estado in ('reservado', 'transmitiendo', 'enviado', 'incierto'))
         >= (e->>'limite_solicitudes_dia')::int then
        v_m := 'limite_solicitudes_dia';
      end if;
    end if;
    if v_m is not null then return jsonb_build_object('ok', false, 'motivo', v_m); end if;
    select * into h from public.sales_conversations where id = o.chat;
    v_id := gen_random_uuid();
    v_clave := 'c1-' || replace(gen_random_uuid()::text, '-', '');
    v_texto := luna_privada.c_texto(o.id);
    v_msg := luna_privada.c_guardar_saliente(o.empresa, o.chat, v_texto, v_clave, v_ahora);
    insert into luna_privada.b1_solicitudes (id, empresa, oportunidad, cotizacion_msg, chat, cliente, telefono, cuenta_proveedor,
           canal, proposito, productos, texto, version_texto, modo, es_prueba, estado, creada, vence,
           zernio_conversation_id, envio_estado, envio_clave, reserva_vence, chat_msg)
    values (v_id, o.empresa, o.id, o.precio_msg, o.chat, o.cliente, o.telefono, h.metadata->>'zernio_account_id',
            'whatsapp', 'seguimiento_cotizacion', jsonb_build_object('producto', o.producto, 'producto_id', o.producto_id),
            v_texto, e->>'version', 'real', false, 'propuesta', v_ahora, v_ahora + interval '24 hours',
            h.metadata->>'zernio_conversation_id', 'reservado', v_clave, v_ahora + interval '2 minutes', v_msg);
    perform luna_privada.c_evento(o.empresa, 'solicitud_reservada', 'reservado', null, v_id, jsonb_build_object('oportunidad', o.id));
    return jsonb_build_object('ok', true, 'solicitud', v_id, 'clave', v_clave);
  end if;

  if p_accion in ('control', 'registrar') then
    select empresa into v_t from luna_privada.b1_solicitudes where id = luna_privada.c_uuid(p->>'solicitud');
    if v_t is null then return jsonb_build_object('ok', false, 'motivo', 'reserva_inexistente'); end if;
    perform pg_advisory_xact_lock(hashtextextended(v_t::text, 2830));
    select * into s from luna_privada.b1_solicitudes where id = luna_privada.c_uuid(p->>'solicitud') for update;
    if s.version_texto not like 'C1-%' or s.modo <> 'real' then return jsonb_build_object('ok', false, 'motivo', 'reserva_inexistente'); end if;
    if s.envio_clave is distinct from nullif(btrim(coalesce(p->>'clave', '')), '') then
      if p_accion = 'control' then perform luna_privada.c_invalidar(s.id, 'identidad_de_la_operacion_no_coincide'); end if;
      return jsonb_build_object('ok', false, 'motivo', 'identidad_de_la_operacion_no_coincide');
    end if;

    if p_accion = 'registrar' then
      if s.envio_estado is distinct from 'transmitiendo' then
        return jsonb_build_object('ok', false, 'repetido', true, 'estado', s.envio_estado, 'motivo', 'sin_operacion_en_curso');
      end if;
      r := luna_privada.b2_clasificar_envio(p->'respuesta');
      if r->>'estado' = 'enviado' and nullif(r->>'conversationId', '') is not null and r->>'conversationId' <> s.zernio_conversation_id then
        r := jsonb_build_object('estado', 'incierto', 'motivo', 'conversacion_de_la_respuesta_distinta');
      end if;
      perform luna_privada.b2_registrar_envio(s.id, case when r->>'estado' = 'incierto' then jsonb_build_object('timeout', true) else p->'respuesta' end);
      update public.sales_messages m
         set status = case r->>'estado' when 'enviado' then 'sent' when 'fallido' then 'failed' else m.status end,
             external_message_id = case when r->>'estado' = 'enviado'
                                         and not exists (select 1 from public.sales_messages z where z.tenant_id = s.empresa and z.external_message_id = r->>'messageId')
                                        then r->>'messageId' else m.external_message_id end
       where m.id = s.chat_msg and m.tenant_id = s.empresa;
      perform luna_privada.c_evento(s.empresa, 'solicitud_' || (r->>'estado'), r->>'estado', r->>'motivo', s.id, '{}'::jsonb);
      return r || jsonb_build_object('ok', r->>'estado' = 'enviado', 'solicitud', s.id);
    end if;

    -- control: re-verifica TODO y reclama la reserva una sola vez.
    if s.envio_estado is distinct from 'reservado' or s.estado <> 'propuesta' then
      return jsonb_build_object('ok', false, 'motivo', 'reserva_no_disponible', 'estado', s.envio_estado);
    end if;
    if s.reserva_vence <= v_ahora then
      perform luna_privada.c_invalidar(s.id, 'reserva_vencida');
      return jsonb_build_object('ok', false, 'motivo', 'reserva_vencida');
    end if;
    v_m := luna_privada.c_motivo_solicitud(s.oportunidad, s.id);
    if v_m is null then
      select * into o from luna_privada.oportunidades_27 where id = s.oportunidad;
      select * into h from public.sales_conversations where id = s.chat;
      v_m := case when o.chat is distinct from s.chat then 'chat_cambio'
                  when h.metadata->>'zernio_conversation_id' is distinct from s.zernio_conversation_id then 'conversacion_remota_cambio'
                  when h.metadata->>'zernio_account_id' is distinct from s.cuenta_proveedor then 'cuenta_cambio'
                  when luna_privada.tel_rd(h.customer_phone) is distinct from s.telefono or o.telefono is distinct from s.telefono then 'destinatario_cambio' end;
    end if;
    if v_m is not null then
      perform luna_privada.c_invalidar(s.id, v_m);
      return jsonb_build_object('ok', false, 'motivo', v_m);
    end if;
    update luna_privada.b1_solicitudes set envio_estado = 'transmitiendo' where id = s.id and envio_estado = 'reservado';
    get diagnostics v_n = row_count;
    if v_n <> 1 then return jsonb_build_object('ok', false, 'motivo', 'reserva_no_disponible'); end if;
    -- Los botones nacen al reclamar; el servidor guarda solo su hash.
    for b in select * from (values ('si', 'Sí, escríbeme', 1), ('no', 'No, gracias', 2)) z(op, tit, ord) order by ord loop
      v_ref := luna_privada.b1_nueva_ref();
      insert into luna_privada.b1_botones (solicitud, opcion, titulo, ref_hash) values (s.id, b.op, b.tit, luna_privada.b1_hash(v_ref));
      v_bot := v_bot || jsonb_build_object('titulo', b.tit, 'ref', v_ref);
    end loop;
    return jsonb_build_object('ok', true, 'solicitud', s.id, 'clave', s.envio_clave, 'conversacion', s.zernio_conversation_id,
                              'cuenta', s.cuenta_proveedor, 'texto', s.texto, 'botones', v_bot);
  end if;

  if p_accion = 'barrer' then return luna_privada.c_barrer(); end if;
  raise exception 'Acción desconocida: %', p_accion;
end $$;

-- ── 8. Texto libre en una conversación con solicitud C (zernio-webhook) ─
-- Registra revocaciones y negativas ANTES de cualquier envío pendiente.
-- Nunca crea permisos («sí», «dale», «ok» escritos no son consentimiento).
create or replace function public.luna283c_texto_webhook(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_t uuid;
  v_chat uuid;
  v_n int;
  v_tel text;
  v_ev uuid;
  r jsonb;
begin
  if nullif(p->>'evento_id', '') is null or nullif(p->>'mensaje_id', '') is null then return jsonb_build_object('aplicado', false, 'motivo', 'sin_ids'); end if;
  select z.tenant_id into v_t from public.zernio_cuentas z where z.zernio_account_id = p->>'cuenta' and z.activo;
  if v_t is null then return jsonb_build_object('aplicado', false, 'motivo', 'cuenta_sin_empresa'); end if;
  select count(*), min(h.id::text)::uuid into v_n, v_chat from public.sales_conversations h
   where h.tenant_id = v_t and h.platform = 'whatsapp' and h.metadata->>'zernio_conversation_id' = p->>'zernio_conversacion';
  if v_n <> 1 or v_chat is distinct from luna_privada.c_uuid(p->>'chat') then return jsonb_build_object('aplicado', false, 'motivo', 'conversacion_no_verificada'); end if;
  if not exists (select 1 from public.sales_messages m where m.id = luna_privada.c_uuid(p->>'mensaje_id') and m.tenant_id = v_t
                  and m.conversation_id = v_chat and m.sender_type = 'user') then
    return jsonb_build_object('aplicado', false, 'motivo', 'mensaje_no_verificado');
  end if;
  select s.telefono into v_tel from luna_privada.b1_solicitudes s
   where s.empresa = v_t and s.chat = v_chat and s.modo = 'real' and s.version_texto like 'C1-%'
     and s.creada > luna_privada.ahora() - interval '30 days'
   order by s.creada desc limit 1;
  if v_tel is null then return jsonb_build_object('aplicado', false, 'motivo', 'sin_solicitud_c'); end if;
  insert into luna_privada.b1_eventos (empresa, evento_id, modo, es_prueba, tipo, recibido, procesado, resultado, mensaje_id, datos)
  values (v_t, p->>'evento_id', 'real', false, 'texto_c', coalesce(nullif(p->>'recibido', '')::timestamptz, luna_privada.ahora()),
          luna_privada.ahora(), 'en_proceso', luna_privada.c_uuid(p->>'mensaje_id'), jsonb_build_object('telefono_hash', md5(v_tel)))
  on conflict (modo, evento_id) do nothing returning id into v_ev;
  if v_ev is null then
    update luna_privada.b1_eventos set repeticiones = repeticiones + 1 where modo = 'real' and evento_id = p->>'evento_id';
    return jsonb_build_object('aplicado', false, 'motivo', 'duplicado');
  end if;
  r := luna_privada.b1_aplicar_texto(v_t, v_tel, 'real', left(p->>'texto', 500), coalesce(p->>'tipo', 'text'),
                                     coalesce(nullif(p->>'recibido', '')::timestamptz, luna_privada.ahora()), v_ev, false);
  update luna_privada.b1_eventos set resultado = 'aplicado', motivo = r->>'clase' where id = v_ev;
  return jsonb_build_object('aplicado', true, 'clase', r->>'clase', 'efecto', r->>'efecto');
exception when others then
  return jsonb_build_object('aplicado', false, 'error', left(sqlerrm, 120));
end $$;

-- ── 9. Administración (solo dueño/administrador de la empresa activa) ──
-- Ver, suspender, revocar, pausar, revisar incidentes y bajar límites.
-- NINGUNA acción crea una aceptación ni reanuda: reanudar/activar es del procedimiento SQL.
create or replace function public.luna283c_admin(p_accion text, p jsonb default '{}') returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  t uuid := luna_privada.admin_27();
  u uuid := auth.uid();
  c luna_privada.consentimiento_c%rowtype;
  k luna_privada.b1_consentimientos%rowtype;
  v_n int;
  v_m int;
begin
  select * into c from luna_privada.consentimiento_c where empresa = t;
  if p_accion = 'estado' then
    return jsonb_build_object(
      'controles', luna_privada.c_estado(t) || jsonb_build_object('solicitud_real', coalesce(c.solicitud_real, false),
                   'captura_real', coalesce(c.captura_real, false), 'seguimiento_piloto', coalesce(c.seguimiento_piloto, false),
                   'pausa_motivo', c.pausa_motivo, 'activado_en', c.activado_en),
      'solicitudes', coalesce((select jsonb_object_agg(x.k, x.n) from (
          select case when s.estado = 'propuesta' and s.envio_estado = 'incierto' then 'incierta'
                      when s.estado = 'propuesta' then 'pendiente' else s.estado end k, count(*) n
            from luna_privada.b1_solicitudes s where s.empresa = t and s.version_texto like 'C1-%' group by 1) x), '{}'::jsonb),
      'respuestas', coalesce((select jsonb_object_agg(x.k, x.n) from (
          select kk.opcion || '/' || kk.estado k, count(*) n from luna_privada.b1_consentimientos kk
            join luna_privada.b1_solicitudes s on s.id = kk.solicitud
           where kk.empresa = t and s.version_texto like 'C1-%' group by 1) x), '{}'::jsonb),
      'seguimientos', jsonb_build_object(
          'autorizados', (select count(*) from luna_privada.oportunidades_27 o join luna_privada.b1_consentimientos kk on kk.id = o.consentimiento_id
                           where o.empresa = t and kk.modo = 'real' and o.decision = 'apto'),
          'bloqueados', (select count(*) from luna_privada.oportunidades_27 o
                          where o.empresa = t and o.decision = 'bloqueado'
                            and exists (select 1 from luna_privada.b1_solicitudes s where s.oportunidad = o.id and s.version_texto like 'C1-%')),
          'enviados', (select count(*) from luna_privada.intentos_27 i join luna_privada.b1_consentimientos kk on kk.intento = i.id
                        where i.empresa = t and kk.modo = 'real' and i.estado = 'enviado'),
          'inciertos', (select count(*) from luna_privada.intentos_27 i join luna_privada.b1_consentimientos kk on kk.intento = i.id
                         where i.empresa = t and kk.modo = 'real' and i.estado = 'incierto')),
      'motivos_bloqueo', coalesce((select jsonb_object_agg(x.motivo, x.n) from (
          select o.motivo, count(*) n from luna_privada.oportunidades_27 o
           where o.empresa = t and o.decision = 'bloqueado'
             and exists (select 1 from luna_privada.b1_solicitudes s where s.oportunidad = o.id and s.version_texto like 'C1-%')
           group by 1) x), '{}'::jsonb),
      'eventos_rechazados', coalesce((select jsonb_object_agg(x.motivo, x.n) from (
          select coalesce(e.motivo, '—') motivo, count(*) n from luna_privada.b1_eventos e
           where e.empresa = t and e.modo = 'real' and e.resultado in ('rechazado', 'bloqueado') group by 1) x), '{}'::jsonb),
      'duplicados_evitados', (select coalesce(sum(e.repeticiones), 0) + count(*) filter (where e.resultado = 'duplicado')
                                from luna_privada.b1_eventos e where e.empresa = t and e.modo = 'real'),
      'compras_antes_del_seguimiento', (select count(*) from luna_privada.oportunidades_27 o
          where o.empresa = t and (o.estado = 'comprado' or o.resultado = 'compro')
            and exists (select 1 from luna_privada.b1_solicitudes s where s.oportunidad = o.id and s.version_texto like 'C1-%')),
      'recientes', coalesce((select jsonb_agg(x order by x.creada desc) from (
          select s.id, s.creada, s.estado, s.envio_estado, s.productos->>'producto' producto, luna_privada.tel_oculto(s.telefono) destinatario,
                 (select kk.id from luna_privada.b1_consentimientos kk where kk.solicitud = s.id) consentimiento,
                 (select kk.opcion || '/' || kk.estado from luna_privada.b1_consentimientos kk where kk.solicitud = s.id) respuesta
            from luna_privada.b1_solicitudes s where s.empresa = t and s.version_texto like 'C1-%'
           order by s.creada desc limit 20) x), '[]'::jsonb));
  end if;
  if p_accion = 'evidencia' then
    select * into k from luna_privada.b1_consentimientos where id = luna_privada.c_uuid(p->>'consentimiento') and empresa = t;
    if k.id is null then raise exception 'Permiso inexistente en esta empresa' using errcode = '42501'; end if;
    insert into luna_privada.c_historial (empresa, usuario, accion, despues) values (t, u, 'ver_evidencia', jsonb_build_object('consentimiento', k.id));
    return jsonb_build_object('id', k.id, 'opcion', k.opcion, 'estado', k.estado, 'canal', k.canal, 'respondido_en', k.respondido_en,
                              'vence', k.vence, 'destinatario', luna_privada.tel_oculto(k.telefono), 'alcance', k.alcance - 'destinatario_hash',
                              'evidencia', k.evidencia, 'motivo_revocacion', k.motivo_revocacion);
  end if;
  if p_accion = 'suspender' then
    update luna_privada.b1_consentimientos set estado = 'suspendido', motivo_revocacion = 'suspendido_por_administrador', revocado_en = luna_privada.ahora()
     where empresa = t and oportunidad = luna_privada.c_uuid(p->>'oportunidad') and modo = 'real' and estado in ('vigente', 'reservado');
    get diagnostics v_n = row_count;
    insert into luna_privada.c_historial (empresa, usuario, accion, despues) values (t, u, 'suspender', jsonb_build_object('oportunidad', p->>'oportunidad', 'n', v_n));
    return jsonb_build_object('ok', true, 'suspendidos', v_n);
  end if;
  if p_accion = 'revocar' then
    update luna_privada.b1_consentimientos set estado = 'revocado', motivo_revocacion = 'revocado_por_administrador', revocado_en = luna_privada.ahora()
     where empresa = t and id = luna_privada.c_uuid(p->>'consentimiento') and modo = 'real' and estado in ('vigente', 'reservado', 'suspendido', 'yo_aviso')
     returning * into k;
    get diagnostics v_n = row_count;
    v_m := 0;
    if k.id is not null then
      update luna_privada.b1_solicitudes set estado = 'cancelada', cancelada_motivo = 'revocado_por_administrador'
       where empresa = t and telefono = k.telefono and modo = 'real' and estado = 'propuesta';
      get diagnostics v_m = row_count;
    end if;
    insert into luna_privada.c_historial (empresa, usuario, accion, despues) values (t, u, 'revocar', jsonb_build_object('consentimiento', p->>'consentimiento', 'n', v_n));
    return jsonb_build_object('ok', v_n = 1, 'revocados', v_n, 'solicitudes_canceladas', v_m);
  end if;
  if p_accion = 'pausar' then
    if c.empresa is null then raise exception 'Sin controles de consentimiento en esta empresa' using errcode = '42501'; end if;
    update luna_privada.consentimiento_c set pausa = true, pausa_motivo = left(coalesce(nullif(btrim(p->>'motivo'), ''), 'Pausa del administrador'), 200)
     where empresa = t;
    insert into luna_privada.c_historial (empresa, usuario, accion, motivo) values (t, u, 'pausar', p->>'motivo');
    return jsonb_build_object('ok', true, 'pausa', true);
  end if;
  if p_accion = 'limites' then
    if c.empresa is null then raise exception 'Sin controles de consentimiento en esta empresa' using errcode = '42501'; end if;
    update luna_privada.consentimiento_c
       set limite_solicitudes_dia = coalesce(nullif(p->>'limite_solicitudes_dia', '')::int, limite_solicitudes_dia),
           limite_seguimientos_dia = coalesce(nullif(p->>'limite_seguimientos_dia', '')::int, limite_seguimientos_dia)
     where empresa = t;
    insert into luna_privada.c_historial (empresa, usuario, accion, despues) values (t, u, 'limites', p);
    return jsonb_build_object('ok', true);
  end if;
  if p_accion = 'incidente' then
    return (select jsonb_build_object('id', e.id, 'tipo', e.tipo, 'resultado', e.resultado, 'motivo', e.motivo, 'recibido', e.recibido,
                                      'repeticiones', e.repeticiones, 'solicitud', e.solicitud, 'consentimiento', e.consentimiento)
              from luna_privada.b1_eventos e where e.id = luna_privada.c_uuid(p->>'evento') and e.empresa = t);
  end if;
  raise exception 'Acción desconocida: %', p_accion;
end $$;

-- ── 10. Permisos ────────────────────────────────────────────────────────
revoke all on function public.luna283c_servicio(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.luna283c_servicio(uuid, text, jsonb) to service_role;
revoke all on function public.luna283c_texto_webhook(jsonb) from public, anon, authenticated;
grant execute on function public.luna283c_texto_webhook(jsonb) to service_role;
revoke all on function public.luna283c_admin(text, jsonb) from public, anon;
grant execute on function public.luna283c_admin(text, jsonb) to authenticated;
revoke all on function luna_privada.c_guardar_saliente(uuid, uuid, text, text, timestamptz) from public, anon, authenticated;

commit;
SELECT public.registrar_migracion('luna_seguimiento_283c.sql');
