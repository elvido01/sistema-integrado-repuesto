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
-- Incluye la corrección 2.8.3-C.1 (destinatario revalidado antes de cada envío, laboratorio
-- con tablas y ruta propias, revocación y pausa que invalidan lo pendiente).
-- Reversión: sql/luna_seguimiento_283c_revertir.sql
-- ═══════════════════════════════════════════════════════════════════════
begin;

-- ── 1. Controles por empresa (todo apagado) ─────────────────────────────
create table if not exists luna_privada.consentimiento_c (
  empresa uuid primary key,
  solicitud_real boolean not null default false,
  captura_real boolean not null default false,
  seguimiento_piloto boolean not null default false,
  -- C.1: la prueba privada tiene su PROPIA llave; nunca enciende las comerciales.
  laboratorio boolean not null default false,
  -- C.1: identidad de la autorización comercial; cambia al pausar, apagar o cambiar de modo.
  generacion uuid not null default gen_random_uuid(),
  -- C.1: hash del número EMISOR de la empresa (jamás puede ser destinatario de prueba).
  emisor_hash text,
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
  constraint consentimiento_c_activacion check ((not solicitud_real and not captura_real and not seguimiento_piloto and not laboratorio)
    or (inicio is not null and excluir_antes_de is not null and activado_por is not null and activado_en is not null)),
  -- Pedir permiso sin poder registrar la respuesta perdería los «No»: prohibido.
  constraint consentimiento_c_captura check ((not solicitud_real or captura_real) and (not seguimiento_piloto or captura_real)),
  -- Sin variable global: en esta etapa solo Morla puede encender algo.
  -- C.1: laboratorio y comercial son excluyentes.
  constraint consentimiento_c_entorno check (case modo when 'laboratorio' then not solicitud_real and not captura_real and not seguimiento_piloto else not laboratorio end),
  constraint consentimiento_c_lab_emisor check (not laboratorio or emisor_hash is not null),
  constraint consentimiento_c_solo_morla check ((not solicitud_real and not captura_real and not seguimiento_piloto and not laboratorio)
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
  autorizacion uuid not null default gen_random_uuid(),      -- C.1: cambia en cada alta; lo anterior no revive
  seguimiento_autorizado boolean not null default false,     -- C.1: permiso INDEPENDIENTE para un seguimiento privado
  seguimiento_vence timestamptz,
  cierre_motivo text,
  primary key (empresa, destinatario_hash),
  check (vence > creado and vence <= creado + interval '7 days'),
  check (not seguimiento_autorizado or (seguimiento_vence is not null and seguimiento_vence <= vence))
);
-- C.1: una sola identidad de prueba a la vez.
create unique index if not exists c_lista_prueba_una on luna_privada.c_lista_prueba (empresa) where activo;

-- C.1: historia de autorizaciones privadas (para reconocer una operación de prueba aunque ya se haya retirado).
create table if not exists luna_privada.c_autorizaciones (
  id uuid primary key,
  empresa uuid not null,
  destinatario_hash text not null,
  mascara text not null,
  autorizado_por uuid not null,
  desde timestamptz not null,
  vence timestamptz not null,
  hasta timestamptz,
  cierre_motivo text
);
create index if not exists c_autorizaciones_dest on luna_privada.c_autorizaciones (empresa, destinatario_hash);

-- C.1: operaciones de laboratorio. Fuera de oportunidades_27 / intentos_27: ninguna métrica comercial las lee.
create table if not exists luna_privada.c_lab_operaciones (
  id uuid primary key default gen_random_uuid(),
  empresa uuid not null,
  autorizacion uuid not null references luna_privada.c_autorizaciones(id),
  chat uuid not null,
  precio_msg uuid not null unique,
  momento_precio timestamptz not null,
  producto text,
  telefono text not null,
  zernio_conversation_id text,
  cuenta text,
  estado text not null default 'abierta' check (estado in ('abierta', 'cerrada', 'invalidada')),
  motivo_cierre text,
  creada timestamptz not null default now(),
  cerrada timestamptz
);
create index if not exists c_lab_operaciones_chat on luna_privada.c_lab_operaciones (chat);
create table if not exists luna_privada.c_lab_seguimientos (
  id uuid primary key default gen_random_uuid(),
  empresa uuid not null,
  consentimiento uuid not null unique,      -- un permiso de prueba = como máximo un seguimiento, para siempre
  solicitud uuid not null,
  autorizacion uuid not null,
  chat uuid not null,
  zernio_conversation_id text not null,
  cuenta text not null,
  destinatario_hash text not null,
  texto text not null,
  estado text not null check (estado in ('reservado', 'transmitiendo', 'enviado', 'incierto', 'fallido', 'cancelado')),
  clave text not null unique,
  motivo text,
  externo text,
  creado timestamptz not null,
  vence timestamptz not null,
  transmitido_en timestamptz,
  cerrado timestamptz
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
alter table luna_privada.c_autorizaciones enable row level security;
alter table luna_privada.c_lab_operaciones enable row level security;
alter table luna_privada.c_lab_seguimientos enable row level security;
revoke all on luna_privada.consentimiento_c, luna_privada.c_lista_prueba, luna_privada.c_historial, luna_privada.c_autorizaciones,
  luna_privada.c_lab_operaciones, luna_privada.c_lab_seguimientos from public, anon, authenticated;

-- ── 2. Solicitudes reales: estado de transmisión e índices anti-duplicado ─
alter table luna_privada.b1_solicitudes add column if not exists reserva_vence timestamptz;
alter table luna_privada.b1_solicitudes add column if not exists chat_msg uuid;
alter table luna_privada.b1_solicitudes drop constraint if exists b1_solicitudes_envio_estado_check;
alter table luna_privada.b1_solicitudes add constraint b1_solicitudes_envio_estado_check
  check (envio_estado is null or envio_estado in ('reservado', 'transmitiendo', 'enviado', 'incierto', 'fallido'));
-- C.1: entorno y autorización de origen, persistentes (c_origen_fijo impide cambiarlos).
alter table luna_privada.b1_solicitudes add column if not exists entorno text;
alter table luna_privada.b1_solicitudes add column if not exists autorizacion uuid;
alter table luna_privada.b1_consentimientos add column if not exists entorno text;
alter table luna_privada.b1_consentimientos add column if not exists autorizacion uuid;
alter table luna_privada.b1_solicitudes drop constraint if exists b1_solicitudes_modo_check;
alter table luna_privada.b1_solicitudes add constraint b1_solicitudes_modo_check check (modo in ('simulacion', 'real', 'interno', 'laboratorio'));
alter table luna_privada.b1_consentimientos drop constraint if exists b1_consentimientos_modo_check;
alter table luna_privada.b1_consentimientos add constraint b1_consentimientos_modo_check check (modo in ('simulacion', 'real', 'interno', 'laboratorio'));
alter table luna_privada.b1_eventos drop constraint if exists b1_eventos_modo_check;
alter table luna_privada.b1_eventos add constraint b1_eventos_modo_check check (modo in ('simulacion', 'real', 'laboratorio'));
alter table luna_privada.b1_solicitudes drop constraint if exists b1_solicitudes_entorno_check;
alter table luna_privada.b1_solicitudes add constraint b1_solicitudes_entorno_check check (
  case entorno when 'laboratorio' then modo = 'laboratorio' and es_prueba and autorizacion is not null
               when 'comercial' then modo = 'real' and not es_prueba and autorizacion is not null
               else entorno is null and modo <> 'laboratorio' end);
alter table luna_privada.b1_consentimientos drop constraint if exists b1_consentimientos_entorno_check;
alter table luna_privada.b1_consentimientos add constraint b1_consentimientos_entorno_check check (
  case entorno when 'laboratorio' then modo = 'laboratorio' and es_prueba and autorizacion is not null
               when 'comercial' then modo = 'real' and not es_prueba and autorizacion is not null
               else entorno is null and modo <> 'laboratorio' end);
-- Una sola solicitud C por cotización, para siempre (aunque falle o venza).
create unique index if not exists b1_solicitudes_c_una_por_opp on luna_privada.b1_solicitudes (oportunidad)
  where version_texto like 'C1-%';
-- Una sola solicitud C pendiente por cliente.
create unique index if not exists b1_solicitudes_c_una_pendiente_tel on luna_privada.b1_solicitudes (empresa, telefono, modo)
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
  -- C.1: apagar, pausar o cambiar de modo cierra la autorización comercial anterior; volver a encender crea otra.
  if tg_op = 'UPDATE' then
    new.generacion := case when new.modo <> old.modo or (new.pausa and not old.pausa) or (old.captura_real and not new.captura_real)
                                or (old.seguimiento_piloto and not new.seguimiento_piloto) then gen_random_uuid() else old.generacion end;
  end if;
  if (new.solicitud_real or new.captura_real or new.seguimiento_piloto or new.laboratorio) and not exists (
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
  if tg_op = 'UPDATE' then
    if new.pausa and not old.pausa then
      perform luna_privada.c_invalidar_operaciones(new.empresa, null, null, null, 'pausa_emergencia');
    elsif new.generacion <> old.generacion then
      perform luna_privada.c_invalidar_operaciones(new.empresa, 'comercial', null, null,
        case when new.modo <> old.modo then 'entorno_incorrecto' else 'autorizacion_reemplazada' end);
    end if;
    if old.laboratorio and not new.laboratorio then
      update luna_privada.c_lista_prueba set activo = false, cierre_motivo = 'laboratorio_desactivado' where empresa = new.empresa and activo;
      perform luna_privada.c_invalidar_operaciones(new.empresa, 'laboratorio', null, null, 'laboratorio_desactivado');
    end if;
  end if;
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
                          and c.modo = 'piloto' and c.seguimiento_piloto, false),
    'laboratorio', coalesce(c.laboratorio and c.modo = 'laboratorio' and not c.pausa and not coalesce(k.pausa, false)
                            and c.inicio <= luna_privada.ahora(), false),
    'captura', coalesce(c.captura_real, false),
    'seguimiento', coalesce(c.seguimiento_piloto and c.captura_real and c.modo = 'piloto' and not c.pausa and c.inicio <= luna_privada.ahora(), false),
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
  -- C.1: una operación de laboratorio tiene sus propias reglas.
  if exists (select 1 from luna_privada.c_lab_operaciones where id = p_opp) then return luna_privada.c_lab_motivo_solicitud(p_opp, p_propia); end if;
  select * into o from luna_privada.oportunidades_27 where id = p_opp;
  if not found then return 'sin_oportunidad'; end if;
  e := luna_privada.c_estado(o.empresa);
  if (e->>'pausa')::boolean then return 'pausa_emergencia'; end if;
  if (e->>'laboratorio')::boolean then
    -- C.1: con el laboratorio encendido ninguna oportunidad comercial sirve, ni siquiera la del número de prueba.
    return case when exists (select 1 from luna_privada.c_lista_prueba l where l.empresa = o.empresa and l.activo
                              and l.destinatario_hash = luna_privada.b3_hash(o.telefono)) then 'oportunidad_comercial_previa'
                else 'fuera_de_la_lista_de_prueba' end;
  end if;
  if not (e->>'solicitud')::boolean then return 'solicitud_real_desactivada'; end if;
  cfg := luna_privada.cfg_27(o.empresa);
  if not luna_privada.envio_permitido(o.empresa) then return 'seguimiento_no_habilitado'; end if;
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
  if exists (select 1 from luna_privada.c_autorizaciones a where a.empresa = o.empresa and a.destinatario_hash = v_hash
              and o.momento_precio >= a.desde and o.momento_precio < least(a.vence, coalesce(a.hasta, a.vence))) then
    return 'permiso_de_prueba_no_comercial';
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
  -- C.1: entorno de origen y destinatario, leídos otra vez de la base.
  if c.entorno is distinct from 'comercial' or s.entorno is distinct from 'comercial' or c.autorizacion is distinct from s.autorizacion then
    return 'entorno_incorrecto';
  end if;
  v_texto := luna_privada.c_destinatario_motivo(s.id);
  if v_texto is not null then return v_texto; end if;
  e := luna_privada.c_estado(c.empresa);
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
  if c.id is null then
    return jsonb_build_object('motivo', case when exists (select 1 from luna_privada.b1_consentimientos k where k.oportunidad = o.id and k.modo = 'laboratorio')
                                             then 'permiso_de_prueba_no_comercial' else 'sin_permiso_boton' end);
  end if;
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
  select p_empresa, 'c-' || p_tipo || '-' || gen_random_uuid(), case when x.lab then 'laboratorio' else 'real' end, x.lab, p_tipo,
         luna_privada.ahora(), luna_privada.ahora(), p_resultado, p_motivo, p_solicitud, p_datos
    from (select coalesce((select s.entorno = 'laboratorio' from luna_privada.b1_solicitudes s where s.id = p_solicitud), false) lab) x $$;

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
  -- C.1: autorizaciones privadas vencidas y seguimientos privados abandonados.
  update luna_privada.c_lista_prueba set activo = false, cierre_motivo = 'autorizacion_expirada' where activo and vence <= v_ahora;
  with x as (update luna_privada.c_lab_seguimientos set estado = 'cancelado', motivo = 'reserva_vencida', cerrado = v_ahora
              where estado = 'reservado' and vence <= v_ahora returning consentimiento)
  update luna_privada.b1_consentimientos k set estado = 'cancelado', motivo_revocacion = 'reserva_vencida', revocado_en = v_ahora
    from x where k.id = x.consentimiento and k.estado = 'reservado';
  with x as (update luna_privada.c_lab_seguimientos set estado = 'incierto', motivo = 'sin_registro', cerrado = v_ahora
              where estado = 'transmitiendo' and vence + interval '5 minutes' <= v_ahora returning consentimiento)
  update luna_privada.b1_consentimientos k set estado = 'incierto' from x where k.id = x.consentimiento and k.estado = 'reservado';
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

  if p_accion like 'lab\_%' then return luna_privada.c_lab_servicio(p_accion, p); end if;

  if p_accion = 'candidatas' and p->>'entorno' = 'laboratorio' then
    perform luna_privada.c_barrer();
    return jsonb_build_object('ok', true, 'oportunidades', coalesce((
      select jsonb_agg(x.id) from (select op.id from luna_privada.c_lab_operaciones op
        where op.estado = 'abierta' and luna_privada.c_lab_motivo_solicitud(op.id) is null order by op.momento_precio desc limit 1) x), '[]'::jsonb));
  end if;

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
    if o.id is null then
      select empresa into v_t from luna_privada.c_lab_operaciones where id = luna_privada.c_uuid(p->>'oportunidad');
      if v_t is null then return jsonb_build_object('ok', false, 'motivo', 'sin_oportunidad'); end if;
      if coalesce(p->>'entorno', 'laboratorio') <> 'laboratorio' then return jsonb_build_object('ok', false, 'motivo', 'entorno_incorrecto'); end if;
      perform pg_advisory_xact_lock(hashtextextended(v_t::text, 2830));
      perform luna_privada.c_barrer();
      return luna_privada.c_lab_reservar(luna_privada.c_uuid(p->>'oportunidad'));
    end if;
    if coalesce(p->>'entorno', 'comercial') <> 'comercial' then return jsonb_build_object('ok', false, 'motivo', 'entorno_incorrecto'); end if;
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
           zernio_conversation_id, envio_estado, envio_clave, reserva_vence, chat_msg, entorno, autorizacion)
    values (v_id, o.empresa, o.id, o.precio_msg, o.chat, o.cliente, o.telefono, h.metadata->>'zernio_account_id',
            'whatsapp', 'seguimiento_cotizacion', jsonb_build_object('producto', o.producto, 'producto_id', o.producto_id),
            v_texto, e->>'version', 'real', false, 'propuesta', v_ahora, v_ahora + interval '24 hours',
            h.metadata->>'zernio_conversation_id', 'reservado', v_clave, v_ahora + interval '2 minutes', v_msg,
            'comercial', (select c.generacion from luna_privada.consentimiento_c c where c.empresa = o.empresa));
    perform luna_privada.c_evento(o.empresa, 'solicitud_reservada', 'reservado', null, v_id, jsonb_build_object('oportunidad', o.id));
    return jsonb_build_object('ok', true, 'solicitud', v_id, 'clave', v_clave);
  end if;

  if p_accion in ('control', 'registrar') then
    select empresa into v_t from luna_privada.b1_solicitudes where id = luna_privada.c_uuid(p->>'solicitud');
    if v_t is null then return jsonb_build_object('ok', false, 'motivo', 'reserva_inexistente'); end if;
    perform pg_advisory_xact_lock(hashtextextended(v_t::text, 2830));
    select * into s from luna_privada.b1_solicitudes where id = luna_privada.c_uuid(p->>'solicitud') for update;
    if s.version_texto not like 'C1-%' or s.entorno is null then return jsonb_build_object('ok', false, 'motivo', 'reserva_inexistente'); end if;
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
      return jsonb_build_object('ok', false, 'motivo', case when s.estado = 'cancelada' then coalesce(s.cancelada_motivo, 'operacion_invalidada')
                                                            else 'reserva_no_disponible' end, 'estado', s.envio_estado);
    end if;
    if s.reserva_vence <= v_ahora then
      perform luna_privada.c_invalidar(s.id, 'reserva_vencida');
      return jsonb_build_object('ok', false, 'motivo', 'reserva_vencida');
    end if;
    v_m := luna_privada.c_motivo_solicitud(s.oportunidad, s.id);
    if v_m is null and s.entorno = 'comercial' then
      select * into o from luna_privada.oportunidades_27 where id = s.oportunidad;
      select * into h from public.sales_conversations where id = s.chat;
      v_m := case when o.chat is distinct from s.chat then 'chat_cambio'
                  when h.metadata->>'zernio_conversation_id' is distinct from s.zernio_conversation_id then 'conversacion_remota_cambio'
                  when h.metadata->>'zernio_account_id' is distinct from s.cuenta_proveedor then 'cuenta_cambio'
                  when luna_privada.tel_rd(h.customer_phone) is distinct from s.telefono or o.telefono is distinct from s.telefono then 'destinatario_cambio' end;
    end if;
    -- C.1: última revalidación del destinatario, inmediatamente antes de autorizar la transmisión.
    v_m := coalesce(v_m, luna_privada.c_destinatario_motivo(s.id));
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
                              'cuenta', s.cuenta_proveedor, 'texto', s.texto, 'botones', v_bot, 'entorno', s.entorno);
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
  v_lab boolean;
  v_com boolean;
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
  select s.telefono, exists (select 1 from luna_privada.b1_solicitudes x where x.empresa = v_t and x.chat = v_chat and x.entorno = 'laboratorio'),
         exists (select 1 from luna_privada.b1_solicitudes x where x.empresa = v_t and x.chat = v_chat and x.entorno = 'comercial')
    into v_tel, v_lab, v_com from luna_privada.b1_solicitudes s
   where s.empresa = v_t and s.chat = v_chat and s.entorno is not null and s.version_texto like 'C1-%'
     and s.creada > luna_privada.ahora() - interval '30 days'
   order by s.creada desc limit 1;
  if v_tel is null then return jsonb_build_object('aplicado', false, 'motivo', 'sin_solicitud_c'); end if;
  insert into luna_privada.b1_eventos (empresa, evento_id, modo, es_prueba, tipo, recibido, procesado, resultado, mensaje_id, datos)
  values (v_t, p->>'evento_id', 'real', not v_com, 'texto_c', coalesce(nullif(p->>'recibido', '')::timestamptz, luna_privada.ahora()),
          luna_privada.ahora(), 'en_proceso', luna_privada.c_uuid(p->>'mensaje_id'), jsonb_build_object('telefono_hash', md5(v_tel)))
  on conflict (modo, evento_id) do nothing returning id into v_ev;
  if v_ev is null then
    update luna_privada.b1_eventos set repeticiones = repeticiones + 1 where modo = 'real' and evento_id = p->>'evento_id';
    return jsonb_build_object('aplicado', false, 'motivo', 'duplicado');
  end if;
  -- Las negativas se procesan siempre, también en pausa y con todo apagado.
  if v_lab then
    r := luna_privada.b1_aplicar_texto(v_t, v_tel, 'laboratorio', left(p->>'texto', 500), coalesce(p->>'tipo', 'text'),
                                       coalesce(nullif(p->>'recibido', '')::timestamptz, luna_privada.ahora()), v_ev, true);
  end if;
  if v_com then
    r := luna_privada.b1_aplicar_texto(v_t, v_tel, 'real', left(p->>'texto', 500), coalesce(p->>'tipo', 'text'),
                                       coalesce(nullif(p->>'recibido', '')::timestamptz, luna_privada.ahora()), v_ev, false);
  end if;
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
      -- Prueba privada: auditoría técnica aparte, no suma en nada de lo comercial.
      'laboratorio', jsonb_build_object('encendido', coalesce(c.laboratorio, false),
          'autorizacion', (select jsonb_build_object('mascara', l.mascara, 'vence', l.vence, 'seguimiento', l.seguimiento_autorizado)
                             from luna_privada.c_lista_prueba l where l.empresa = t and l.activo),
          'solicitudes', (select count(*) from luna_privada.b1_solicitudes s where s.empresa = t and s.entorno = 'laboratorio'),
          'seguimientos', coalesce((select jsonb_object_agg(x.estado, x.n) from (select g.estado, count(*) n from luna_privada.c_lab_seguimientos g
                                     where g.empresa = t group by 1) x), '{}'::jsonb)),
      'solicitudes', coalesce((select jsonb_object_agg(x.k, x.n) from (
          select case when s.estado = 'propuesta' and s.envio_estado = 'incierto' then 'incierta'
                      when s.estado = 'propuesta' then 'pendiente' else s.estado end k, count(*) n
            from luna_privada.b1_solicitudes s where s.empresa = t and s.entorno = 'comercial' group by 1) x), '{}'::jsonb),
      'respuestas', coalesce((select jsonb_object_agg(x.k, x.n) from (
          select kk.opcion || '/' || kk.estado k, count(*) n from luna_privada.b1_consentimientos kk
            join luna_privada.b1_solicitudes s on s.id = kk.solicitud
           where kk.empresa = t and s.entorno = 'comercial' group by 1) x), '{}'::jsonb),
      'seguimientos', jsonb_build_object(
          'autorizados', (select count(*) from luna_privada.oportunidades_27 o join luna_privada.b1_consentimientos kk on kk.id = o.consentimiento_id
                           where o.empresa = t and kk.modo = 'real' and o.decision = 'apto'),
          'bloqueados', (select count(*) from luna_privada.oportunidades_27 o
                          where o.empresa = t and o.decision = 'bloqueado'
                            and exists (select 1 from luna_privada.b1_solicitudes s where s.oportunidad = o.id and s.entorno = 'comercial')),
          'enviados', (select count(*) from luna_privada.intentos_27 i join luna_privada.b1_consentimientos kk on kk.intento = i.id
                        where i.empresa = t and kk.modo = 'real' and i.estado = 'enviado'),
          'inciertos', (select count(*) from luna_privada.intentos_27 i join luna_privada.b1_consentimientos kk on kk.intento = i.id
                         where i.empresa = t and kk.modo = 'real' and i.estado = 'incierto')),
      'motivos_bloqueo', coalesce((select jsonb_object_agg(x.motivo, x.n) from (
          select o.motivo, count(*) n from luna_privada.oportunidades_27 o
           where o.empresa = t and o.decision = 'bloqueado'
             and exists (select 1 from luna_privada.b1_solicitudes s where s.oportunidad = o.id and s.entorno = 'comercial')
           group by 1) x), '{}'::jsonb),
      'eventos_rechazados', coalesce((select jsonb_object_agg(x.motivo, x.n) from (
          select coalesce(e.motivo, '—') motivo, count(*) n from luna_privada.b1_eventos e
           where e.empresa = t and e.modo = 'real' and not e.es_prueba and e.resultado in ('rechazado', 'bloqueado') group by 1) x), '{}'::jsonb),
      'duplicados_evitados', (select coalesce(sum(e.repeticiones), 0) + count(*) filter (where e.resultado = 'duplicado')
                                from luna_privada.b1_eventos e where e.empresa = t and e.modo = 'real' and not e.es_prueba),
      'compras_antes_del_seguimiento', (select count(*) from luna_privada.oportunidades_27 o
          where o.empresa = t and (o.estado = 'comprado' or o.resultado = 'compro')
            and exists (select 1 from luna_privada.b1_solicitudes s where s.oportunidad = o.id and s.entorno = 'comercial')),
      'recientes', coalesce((select jsonb_agg(x order by x.creada desc) from (
          select s.id, s.creada, s.estado, s.envio_estado, s.productos->>'producto' producto, luna_privada.tel_oculto(s.telefono) destinatario,
                 (select kk.id from luna_privada.b1_consentimientos kk where kk.solicitud = s.id) consentimiento,
                 (select kk.opcion || '/' || kk.estado from luna_privada.b1_consentimientos kk where kk.solicitud = s.id) respuesta
            from luna_privada.b1_solicitudes s where s.empresa = t and s.entorno = 'comercial'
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
     where empresa = t and oportunidad = luna_privada.c_uuid(p->>'oportunidad') and modo in ('real', 'laboratorio') and estado in ('vigente', 'reservado');
    get diagnostics v_n = row_count;
    insert into luna_privada.c_historial (empresa, usuario, accion, despues) values (t, u, 'suspender', jsonb_build_object('oportunidad', p->>'oportunidad', 'n', v_n));
    return jsonb_build_object('ok', true, 'suspendidos', v_n);
  end if;
  if p_accion = 'revocar' then
    update luna_privada.b1_consentimientos set estado = 'revocado', motivo_revocacion = 'revocado_por_administrador', revocado_en = luna_privada.ahora()
     where empresa = t and id = luna_privada.c_uuid(p->>'consentimiento') and modo in ('real', 'laboratorio') and estado in ('vigente', 'reservado', 'suspendido', 'yo_aviso')
     returning * into k;
    get diagnostics v_n = row_count;
    v_m := 0;
    if k.id is not null then
      update luna_privada.b1_solicitudes set estado = 'cancelada', cancelada_motivo = 'revocado_por_administrador'
       where empresa = t and telefono = k.telefono and modo = k.modo and estado = 'propuesta';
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
  if p_accion = 'retirar_prueba' then
    -- Retirar el número de prueba invalida al momento todo lo pendiente (disparador de la lista).
    update luna_privada.c_lista_prueba set activo = false, cierre_motivo = 'destinatario_retirado' where empresa = t and activo;
    get diagnostics v_n = row_count;
    insert into luna_privada.c_historial (empresa, usuario, accion) values (t, u, 'retirar_prueba');
    return jsonb_build_object('ok', true, 'retirados', v_n);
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

-- ═══════════════════════════════════════════════════════════════════════
-- C.1 — BLINDAJE DEL DESTINATARIO, LABORATORIO AISLADO Y REVOCACIÓN EFECTIVA
-- ═══════════════════════════════════════════════════════════════════════
-- · Validador ÚNICO del destinatario: c_destinatario_motivo(solicitud). Lee todo
--   de nuevo de la base y se llama al controlar la solicitud, al recibir el «Sí»,
--   al evaluar, al reservar, al preparar y en el último control del seguimiento.
-- · Laboratorio: tablas y ruta de envío propias (c_lab_*). Una cotización hecha a
--   un número autorizado para pruebas NO entra en oportunidades_27 ni intentos_27.
-- · Todo permiso guarda su entorno y la identidad de la autorización con que nació.
--   Retirar, vencer, reemplazar, pausar o cambiar de entorno lo invalida para siempre.

-- Invalida lo pendiente. No toca lo que el proveedor ya aceptó ni lo incierto (solo se concilia).
create or replace function luna_privada.c_invalidar_operaciones(p_empresa uuid, p_entorno text, p_autorizacion uuid, p_chat uuid, p_motivo text)
returns int language plpgsql set search_path = '' as $$
declare s record; k record; v_n int := 0; v_ahora timestamptz := luna_privada.ahora();
begin
  perform pg_advisory_xact_lock(hashtextextended(p_empresa::text, 2830));
  for k in
    update luna_privada.b1_consentimientos x
       set estado = 'cancelado', motivo_revocacion = p_motivo, revocado_en = v_ahora
     where x.empresa = p_empresa and x.entorno is not null
       and (p_entorno is null or x.entorno = p_entorno)
       and (p_autorizacion is null or x.autorizacion = p_autorizacion)
       and (p_chat is null or x.chat = p_chat)
       and x.estado in ('vigente', 'reservado', 'suspendido')
    returning x.id, x.solicitud, x.intento, x.entorno
  loop
    v_n := v_n + 1;
    if k.intento is not null and k.entorno = 'comercial' then
      -- Reserva todavía no transmitida: se cancela aquí. («transmitiendo» lo cierra el último control.)
      with i as (update luna_privada.intentos_27 set estado = 'cancelado', cancelado_motivo = p_motivo, cerrado = v_ahora
                  where id = k.intento and estado = 'reservado' returning oportunidad, aprobacion_id),
           a as (update luna_privada.aprobaciones_27 q set revocada_en = v_ahora, revocada_motivo = 'cancelada_' || p_motivo
                  from i where q.id = i.aprobacion_id and q.revocada_en is null)
      update luna_privada.oportunidades_27 o set estado = 'evaluado', aprobacion_id = null, huella = null
        from i where o.id = i.oportunidad and o.estado = 'reservado';
    end if;
    perform luna_privada.c_evento(p_empresa, 'permiso_invalidado', 'bloqueado', p_motivo, k.solicitud, '{}'::jsonb);
  end loop;
  for s in select x.id, x.envio_estado from luna_privada.b1_solicitudes x
            where x.empresa = p_empresa and x.entorno is not null and x.estado in ('propuesta', 'enviada')
              and (p_entorno is null or x.entorno = p_entorno)
              and (p_autorizacion is null or x.autorizacion = p_autorizacion)
              and (p_chat is null or x.chat = p_chat)
  loop
    v_n := v_n + 1;
    if s.envio_estado = 'reservado' then
      perform luna_privada.c_invalidar(s.id, p_motivo);
    else
      -- Ya salió (o su resultado es incierto): se conserva la evidencia; un «Sí» posterior ya no vale.
      update luna_privada.b1_solicitudes set estado = 'cancelada', cancelada_motivo = p_motivo where id = s.id;
      perform luna_privada.c_evento(p_empresa, 'operacion_invalidada', 'bloqueado', p_motivo, s.id, '{}'::jsonb);
    end if;
  end loop;
  if p_entorno is distinct from 'comercial' then
    update luna_privada.c_lab_seguimientos set estado = 'cancelado', motivo = p_motivo, cerrado = v_ahora
     where empresa = p_empresa and estado = 'reservado' and (p_autorizacion is null or autorizacion = p_autorizacion)
       and (p_chat is null or chat = p_chat);
    update luna_privada.c_lab_operaciones set estado = 'invalidada', motivo_cierre = p_motivo, cerrada = v_ahora
     where empresa = p_empresa and estado = 'abierta' and (p_autorizacion is null or autorizacion = p_autorizacion)
       and (p_chat is null or chat = p_chat);
  end if;
  return v_n;
end $$;

-- ── Lista de prueba: cada autorización tiene identidad propia ──────────
create or replace function luna_privada.c_lista_antes() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_nueva boolean := tg_op = 'INSERT';
begin
  if tg_op = 'UPDATE' then
    v_nueva := new.activo and (not old.activo or new.empresa <> old.empresa or new.destinatario_hash <> old.destinatario_hash
                               or new.autorizado_por <> old.autorizado_por or new.creado <> old.creado
                               or old.vence <= luna_privada.ahora());
    if v_nueva then
      new.cierre_motivo := null;
      -- El seguimiento privado nunca se hereda de la autorización anterior.
      if new.seguimiento_vence is not distinct from old.seguimiento_vence then
        new.seguimiento_autorizado := false; new.seguimiento_vence := null;
      end if;
    end if;
  end if;
  new.autorizacion := case when v_nueva then gen_random_uuid() else old.autorizacion end;
  if not new.activo then new.seguimiento_autorizado := false; new.seguimiento_vence := null; end if;
  if new.activo then
    if not exists (select 1 from public.profiles p where p.id = new.autorizado_por and p.tenant_id = new.empresa and p.role in ('owner', 'admin')) then
      raise exception 'La prueba privada exige un administrador de la empresa (autorizado_por)' using errcode = '42501';
    end if;
    if exists (select 1 from luna_privada.consentimiento_c c where c.empresa = new.empresa and c.emisor_hash = new.destinatario_hash) then
      raise exception 'El número de prueba no puede ser el número emisor de la empresa' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

create or replace function luna_privada.c_lista_despues() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_ahora timestamptz := luna_privada.ahora(); v_m text;
begin
  if tg_op <> 'INSERT' and old.activo then
    v_m := case when tg_op = 'DELETE' then 'destinatario_retirado'
                when not new.activo then coalesce(new.cierre_motivo, 'destinatario_retirado')
                when new.autorizacion <> old.autorizacion then 'autorizacion_reemplazada' end;
    if v_m is not null then
      update luna_privada.c_autorizaciones set hasta = v_ahora, cierre_motivo = v_m where id = old.autorizacion and hasta is null;
      perform luna_privada.c_invalidar_operaciones(old.empresa, 'laboratorio', old.autorizacion, null, v_m);
    end if;
  end if;
  if tg_op <> 'DELETE' and new.activo then
    insert into luna_privada.c_autorizaciones (id, empresa, destinatario_hash, mascara, autorizado_por, desde, vence)
    values (new.autorizacion, new.empresa, new.destinatario_hash, new.mascara, new.autorizado_por, new.creado, new.vence)
    on conflict (id) do update set vence = excluded.vence;
  end if;
  return null;
end $$;
drop trigger if exists c_lista_antes on luna_privada.c_lista_prueba;
create trigger c_lista_antes before insert or update on luna_privada.c_lista_prueba
  for each row execute function luna_privada.c_lista_antes();
drop trigger if exists c_lista_despues on luna_privada.c_lista_prueba;
create trigger c_lista_despues after insert or update or delete on luna_privada.c_lista_prueba
  for each row execute function luna_privada.c_lista_despues();

-- ── El origen de una operación no cambia nunca ─────────────────────────
create or replace function luna_privada.c_origen_fijo() returns trigger
language plpgsql set search_path = '' as $$
declare s luna_privada.b1_solicitudes%rowtype;
begin
  if tg_op = 'INSERT' then   -- solo b1_consentimientos: hereda el origen de su solicitud
    select * into s from luna_privada.b1_solicitudes where id = new.solicitud;
    new.entorno := s.entorno; new.autorizacion := s.autorizacion;
    if s.entorno is not null and (new.modo is distinct from s.modo or new.es_prueba is distinct from s.es_prueba or new.empresa is distinct from s.empresa) then
      raise exception 'El permiso no coincide con el entorno de su solicitud' using errcode = '42501';
    end if;
    return new;
  end if;
  if old.entorno is not null and (new.entorno is distinct from old.entorno or new.autorizacion is distinct from old.autorizacion
      or new.modo is distinct from old.modo or new.es_prueba is distinct from old.es_prueba or new.empresa is distinct from old.empresa
      or new.telefono is distinct from old.telefono or new.chat is distinct from old.chat or new.oportunidad is distinct from old.oportunidad) then
    raise exception 'El origen de una operación de consentimiento no se puede cambiar' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists c_origen_solicitud on luna_privada.b1_solicitudes;
create trigger c_origen_solicitud before update on luna_privada.b1_solicitudes for each row execute function luna_privada.c_origen_fijo();
drop trigger if exists c_origen_consentimiento on luna_privada.b1_consentimientos;
create trigger c_origen_consentimiento before insert or update on luna_privada.b1_consentimientos for each row execute function luna_privada.c_origen_fijo();

-- ── Validación centralizada del destinatario ───────────────────────────
-- Identidad ACTUAL de la conversación: empresa, canal, cuenta emisora, conversación remota y teléfono.
create or replace function luna_privada.c_identidad_motivo(p_empresa uuid, p_chat uuid, p_conversacion text, p_cuenta text, p_tel text) returns text
language plpgsql stable set search_path = '' as $$
declare h public.sales_conversations%rowtype; x text;
begin
  select * into h from public.sales_conversations where id = p_chat;
  if h.id is null then return 'sin_conversacion'; end if;
  if h.tenant_id is distinct from p_empresa then return 'empresa_no_coincide'; end if;
  if h.platform is distinct from 'whatsapp' then return 'canal_no_soportado'; end if;
  if coalesce(h.metadata->>'grupo', 'false') = 'true' then return 'grupo'; end if;
  if p_conversacion is null or h.metadata->>'zernio_conversation_id' is distinct from p_conversacion then return 'conversacion_no_coincide'; end if;
  if p_cuenta is null or h.metadata->>'zernio_account_id' is distinct from p_cuenta
     or not exists (select 1 from public.zernio_cuentas z where z.tenant_id = p_empresa and z.activo and z.platform = 'whatsapp' and z.zernio_account_id = p_cuenta) then
    return 'cuenta_no_coincide';
  end if;
  if p_tel is null or luna_privada.tel_rd(h.customer_phone) is distinct from p_tel then return 'destinatario_no_coincide'; end if;
  if exists (select 1 from luna_privada.consentimiento_c c where c.empresa = p_empresa and c.emisor_hash = luna_privada.b3_hash(p_tel)) then return 'numero_emisor'; end if;
  if exists (select 1 from luna_privada.b3_config b where b.empresa = p_empresa and b.destinatario_hash = luna_privada.b3_hash(p_tel)) then return 'numero_del_propietario'; end if;
  x := (select m.modo from luna_prod.contacto_modo m
         where m.tenant_id = p_empresa and m.clave in ('tel:' || p_tel, 'conv:' || p_chat::text)
           and (m.modo <> 'pausa' or m.pausa_hasta is null or m.pausa_hasta > luna_privada.ahora())
         order by (m.clave like 'tel:%') desc, m.cambiado_en desc limit 1);
  if x is not null and x <> 'cliente' then return 'contacto_' || x; end if;
  if public._ia_conversacion_excluida(p_chat) then return 'contacto_excluido'; end if;
  return null;
end $$;

-- ¿La autorización privada de ese número sigue siendo la misma, activa y vigente?
create or replace function luna_privada.c_autorizacion_motivo(p_empresa uuid, p_hash text, p_autorizacion uuid) returns text
language plpgsql stable set search_path = '' as $$
declare c luna_privada.consentimiento_c%rowtype; l luna_privada.c_lista_prueba%rowtype; v_ahora timestamptz := luna_privada.ahora();
begin
  select * into c from luna_privada.consentimiento_c where empresa = p_empresa;
  if c.empresa is null or not c.laboratorio or c.modo <> 'laboratorio' or c.inicio is null or c.inicio > v_ahora then return 'laboratorio_desactivado'; end if;
  if c.emisor_hash is null then return 'emisor_no_verificable'; end if;
  if c.emisor_hash = p_hash then return 'numero_emisor'; end if;
  select * into l from luna_privada.c_lista_prueba where empresa = p_empresa and destinatario_hash = p_hash;
  if l.empresa is null then return 'destinatario_retirado'; end if;
  if not l.activo then return coalesce(l.cierre_motivo, 'destinatario_retirado'); end if;
  if l.vence <= v_ahora then return 'autorizacion_expirada'; end if;
  if l.creado > v_ahora then return 'autorizacion_no_iniciada'; end if;
  if p_autorizacion is null or l.autorizacion <> p_autorizacion then return 'autorizacion_reemplazada'; end if;
  return null;
end $$;

-- null = el destinatario de ESTA operación sigue autorizado ahora mismo. Lo que falte o no cuadre, bloquea.
create or replace function luna_privada.c_destinatario_motivo(p_sol uuid) returns text
language plpgsql stable set search_path = '' as $$
declare
  s luna_privada.b1_solicitudes%rowtype;
  c luna_privada.consentimiento_c%rowtype;
  v_m text;
begin
  select * into s from luna_privada.b1_solicitudes where id = p_sol;
  if s.id is null then return 'operacion_invalidada'; end if;
  if s.entorno is null or s.autorizacion is null then return 'entorno_incorrecto'; end if;
  select * into c from luna_privada.consentimiento_c where empresa = s.empresa;
  if c.empresa is null then return 'entorno_incorrecto'; end if;
  if (luna_privada.c_estado(s.empresa)->>'pausa')::boolean then return 'pausa_emergencia'; end if;
  if s.canal is distinct from 'whatsapp' then return 'canal_no_soportado'; end if;
  if s.entorno = 'laboratorio' then
    v_m := luna_privada.c_autorizacion_motivo(s.empresa, luna_privada.b3_hash(s.telefono), s.autorizacion);
    if v_m is null and not exists (select 1 from luna_privada.c_lab_operaciones op where op.id = s.oportunidad and op.empresa = s.empresa
         and op.autorizacion = s.autorizacion and op.estado = 'abierta') then v_m := 'operacion_invalidada'; end if;
  else
    if c.modo <> 'piloto' then return 'entorno_incorrecto'; end if;
    if s.autorizacion <> c.generacion then return 'autorizacion_reemplazada'; end if;
    if not exists (select 1 from luna_privada.oportunidades_27 o where o.id = s.oportunidad and o.empresa = s.empresa
                    and o.chat = s.chat and o.telefono = s.telefono) then return 'destinatario_no_coincide'; end if;
  end if;
  return coalesce(v_m, luna_privada.c_identidad_motivo(s.empresa, s.chat, s.zernio_conversation_id, s.cuenta_proveedor, s.telefono));
end $$;

-- ── Cambios fuera de estas tablas que invalidan al momento ─────────────
create or replace function luna_privada.c_identidad_cambio() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_m text;
begin
  if not exists (select 1 from luna_privada.b1_solicitudes x where x.chat = old.id and x.entorno is not null)
     and not exists (select 1 from luna_privada.c_lab_operaciones x where x.chat = old.id) then return null; end if;
  v_m := case when new.tenant_id is distinct from old.tenant_id then 'empresa_no_coincide'
              when luna_privada.tel_rd(new.customer_phone) is distinct from luna_privada.tel_rd(old.customer_phone) then 'destinatario_no_coincide'
              when new.metadata->>'zernio_account_id' is distinct from old.metadata->>'zernio_account_id' then 'cuenta_no_coincide'
              when new.metadata->>'zernio_conversation_id' is distinct from old.metadata->>'zernio_conversation_id' then 'conversacion_no_coincide' end;
  if v_m is not null then perform luna_privada.c_invalidar_operaciones(old.tenant_id, null, null, old.id, v_m); end if;
  return null;
exception when others then
  return null;   -- nunca interrumpe el CRM: el validador vuelve a comprobarlo antes de cada envío
end $$;
drop trigger if exists luna283c_identidad on public.sales_conversations;
create trigger luna283c_identidad after update on public.sales_conversations for each row
  when (old.customer_phone is distinct from new.customer_phone or old.tenant_id is distinct from new.tenant_id
        or old.metadata->>'zernio_account_id' is distinct from new.metadata->>'zernio_account_id'
        or old.metadata->>'zernio_conversation_id' is distinct from new.metadata->>'zernio_conversation_id')
  execute function luna_privada.c_identidad_cambio();

-- La pausa general del seguimiento (config_27) también invalida lo pendiente de este flujo.
create or replace function luna_privada.c_pausa_general() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform luna_privada.c_invalidar_operaciones(new.empresa, null, null, null, 'pausa_emergencia');
  return null;
end $$;
drop trigger if exists luna283c_pausa_general on luna_privada.config_27;
create trigger luna283c_pausa_general after update of pausa on luna_privada.config_27 for each row
  when (new.pausa and not old.pausa) execute function luna_privada.c_pausa_general();

-- ── Laboratorio: la cotización de prueba nunca entra en las tablas comerciales ─
create or replace function luna_privada.c_separar_laboratorio() returns trigger
language plpgsql security definer set search_path = '' as $$
declare h public.sales_conversations%rowtype; a luna_privada.c_autorizaciones%rowtype; v_tel text;
begin
  if exists (select 1 from luna_privada.c_lab_operaciones x where x.precio_msg = new.precio_msg) then return null; end if;
  if not exists (select 1 from luna_privada.c_autorizaciones x where x.empresa = new.empresa) then return new; end if;
  select * into h from public.sales_conversations where id = new.chat and tenant_id = new.empresa;
  v_tel := luna_privada.tel_rd(h.customer_phone);
  if v_tel is null then return new; end if;
  select * into a from luna_privada.c_autorizaciones x
   where x.empresa = new.empresa and x.destinatario_hash = luna_privada.b3_hash(v_tel)
     and new.momento_precio >= x.desde and new.momento_precio < least(x.vence, coalesce(x.hasta, x.vence))
   order by x.desde desc limit 1;
  if a.id is null then return new; end if;
  insert into luna_privada.c_lab_operaciones (empresa, autorizacion, chat, precio_msg, momento_precio, producto, telefono,
         zernio_conversation_id, cuenta, estado, motivo_cierre, creada, cerrada)
  values (new.empresa, a.id, new.chat, new.precio_msg, new.momento_precio, new.producto, v_tel,
          h.metadata->>'zernio_conversation_id', h.metadata->>'zernio_account_id',
          case when a.hasta is null then 'abierta' else 'invalidada' end, a.cierre_motivo, luna_privada.ahora(), a.hasta)
  on conflict do nothing;
  return null;
end $$;
drop trigger if exists luna283c_separar_laboratorio on luna_privada.oportunidades_27;
create trigger luna283c_separar_laboratorio before insert on luna_privada.oportunidades_27
  for each row execute function luna_privada.c_separar_laboratorio();

create or replace function luna_privada.c_lab_motivo_solicitud(p_op uuid, p_propia uuid default null) returns text
language plpgsql stable set search_path = '' as $$
declare
  op luna_privada.c_lab_operaciones%rowtype;
  e jsonb;
  v_ahora timestamptz := luna_privada.ahora();
  v_ult timestamptz;
  v_m text;
begin
  select * into op from luna_privada.c_lab_operaciones where id = p_op;
  if op.id is null then return 'sin_oportunidad'; end if;
  e := luna_privada.c_estado(op.empresa);
  if (e->>'pausa')::boolean then return 'pausa_emergencia'; end if;
  if op.estado <> 'abierta' then return coalesce(op.motivo_cierre, 'operacion_invalidada'); end if;
  v_m := coalesce(luna_privada.c_autorizacion_motivo(op.empresa, luna_privada.b3_hash(op.telefono), op.autorizacion),
                  luna_privada.c_identidad_motivo(op.empresa, op.chat, op.zernio_conversation_id, op.cuenta, op.telefono),
                  luna_privada.b1_exclusion(op.empresa, op.telefono, null));
  if v_m is not null then return v_m; end if;
  if op.momento_precio > v_ahora then return 'fuera_de_orden'; end if;
  if op.momento_precio < v_ahora - make_interval(mins => (e->>'max_minutos')::int) then return 'cotizacion_antigua'; end if;
  -- Una sola solicitud por autorización privada.
  if exists (select 1 from luna_privada.b1_solicitudes s where s.autorizacion = op.autorizacion and s.id is distinct from p_propia) then return 'ya_se_pidio'; end if;
  select max(coalesce(m.enviado_en, m.created_at)) into v_ult from public.sales_messages m
   where m.conversation_id = op.chat and m.tenant_id = op.empresa and m.sender_type = 'user' and coalesce(m.enviado_en, m.created_at) <= v_ahora;
  if v_ult is null or v_ult <= v_ahora - interval '24 hours' then return 'fuera_de_ventana'; end if;
  return null;
end $$;

-- Reserva de la solicitud de prueba (la llama luna283c_servicio, ya con el candado de la empresa).
create or replace function luna_privada.c_lab_reservar(p_op uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare
  op luna_privada.c_lab_operaciones%rowtype;
  v_ahora timestamptz := luna_privada.ahora();
  v_m text := luna_privada.c_lab_motivo_solicitud(p_op);
  v_id uuid := gen_random_uuid();
  v_clave text := 'c1-' || replace(gen_random_uuid()::text, '-', '');
  e jsonb;
begin
  if v_m is not null then return jsonb_build_object('ok', false, 'motivo', v_m); end if;
  select * into op from luna_privada.c_lab_operaciones where id = p_op;
  e := luna_privada.c_estado(op.empresa);
  -- Sin chat_msg: la prueba no escribe en el historial comercial (sales_messages).
  insert into luna_privada.b1_solicitudes (id, empresa, oportunidad, cotizacion_msg, chat, telefono, cuenta_proveedor, canal, proposito,
         productos, texto, version_texto, modo, es_prueba, estado, creada, vence, zernio_conversation_id, envio_estado, envio_clave,
         reserva_vence, entorno, autorizacion)
  values (v_id, op.empresa, op.id, op.precio_msg, op.chat, op.telefono, op.cuenta, 'whatsapp', 'seguimiento_cotizacion',
          jsonb_build_object('producto', op.producto),
          '¿Te parece bien que te escribamos más adelante por aquí, desde ' || (e->>'nombre')
            || ', para darle seguimiento a esta cotización? Es solo sobre esta cotización; si prefieres que no, te seguimos atendiendo igual.',
          e->>'version', 'laboratorio', true, 'propuesta', v_ahora, v_ahora + interval '24 hours', op.zernio_conversation_id,
          'reservado', v_clave, v_ahora + interval '2 minutes', 'laboratorio', op.autorizacion);
  perform luna_privada.c_evento(op.empresa, 'solicitud_reservada', 'reservado', null, v_id, jsonb_build_object('operacion', op.id));
  return jsonb_build_object('ok', true, 'solicitud', v_id, 'clave', v_clave, 'entorno', 'laboratorio');
end $$;

-- ¿Puede salir AHORA el seguimiento privado de este permiso de prueba?
create or replace function luna_privada.c_lab_motivo_seguimiento(p_cons uuid) returns text
language plpgsql stable set search_path = '' as $$
declare
  k luna_privada.b1_consentimientos%rowtype;
  s luna_privada.b1_solicitudes%rowtype;
  l luna_privada.c_lista_prueba%rowtype;
  v_ahora timestamptz := luna_privada.ahora();
  v_m text;
  v_ult timestamptz;
begin
  select * into k from luna_privada.b1_consentimientos where id = p_cons;
  if k.id is null then return 'operacion_invalidada'; end if;
  if k.entorno is distinct from 'laboratorio' or k.modo <> 'laboratorio' or not k.es_prueba then return 'entorno_incorrecto'; end if;
  select * into s from luna_privada.b1_solicitudes where id = k.solicitud;
  if k.estado not in ('vigente', 'reservado') or k.opcion <> 'si' then
    return case when k.estado = 'cancelado' then coalesce(k.motivo_revocacion, 'operacion_invalidada')
                when k.estado in ('revocado', 'rechazado', 'yo_aviso') then 'autorizacion_revocada' else 'permiso_' || k.estado end;
  end if;
  v_m := luna_privada.c_destinatario_motivo(s.id);
  if v_m is not null then return v_m; end if;
  if k.vence is null or k.vence <= v_ahora then return 'autorizacion_expirada'; end if;
  if k.telefono <> s.telefono or k.chat is distinct from s.chat or k.cuenta_proveedor <> s.cuenta_proveedor then return 'destinatario_no_coincide'; end if;
  if s.envio_estado is distinct from 'enviado' or s.mensaje_proveedor_id is null
     or not exists (select 1 from luna_privada.b1_eventos ev where ev.id = k.evento and ev.empresa = k.empresa and ev.tipo = 'boton'
                     and ev.resultado = 'aceptado' and ev.es_prueba and ev.mensaje_id = k.mensaje_boton and ev.solicitud = s.id) then
    return 'permiso_sin_evento_verificado';
  end if;
  select * into l from luna_privada.c_lista_prueba where empresa = k.empresa and destinatario_hash = luna_privada.b3_hash(k.telefono);
  if not coalesce(l.seguimiento_autorizado and l.seguimiento_vence > v_ahora, false) then return 'seguimiento_privado_no_autorizado'; end if;
  v_m := luna_privada.b1_exclusion(k.empresa, k.telefono, k.respondido_en);
  if v_m is not null then return v_m; end if;
  if exists (select 1 from public.sales_messages u where u.tenant_id = k.empresa and u.conversation_id = s.chat and u.sender_type = 'user'
              and u.id is distinct from k.mensaje_boton and coalesce(u.message_type, 'text') not in ('system', 'status', 'receipt', 'read', 'delivery', 'reaction_removed')
              and greatest(coalesce(u.enviado_en, u.created_at), u.created_at) > s.creada) then
    return 'mensaje_del_cliente_despues_de_la_solicitud';
  end if;
  select max(coalesce(m.enviado_en, m.created_at)) into v_ult from public.sales_messages m
   where m.conversation_id = s.chat and m.tenant_id = k.empresa and m.sender_type = 'user' and coalesce(m.enviado_en, m.created_at) <= v_ahora;
  if v_ult is null or v_ult <= v_ahora - interval '23 hours' then return 'fuera_de_ventana'; end if;
  return null;
end $$;

-- Seguimiento privado: pendientes → reservar → control → UNA transmisión → registrar.
create or replace function luna_privada.c_lab_servicio(p_accion text, p jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  k luna_privada.b1_consentimientos%rowtype;
  s luna_privada.b1_solicitudes%rowtype;
  g luna_privada.c_lab_seguimientos%rowtype;
  v_ahora timestamptz;
  v_t uuid;
  v_m text;
  r jsonb;
begin
  if p_accion = 'lab_pendientes' then
    perform luna_privada.c_barrer();
    return jsonb_build_object('ok', true, 'permisos', coalesce((select jsonb_agg(x.id) from luna_privada.b1_consentimientos x
       where x.entorno = 'laboratorio' and x.estado = 'vigente' and luna_privada.c_lab_motivo_seguimiento(x.id) is null), '[]'::jsonb));
  end if;
  if p_accion = 'lab_reservar' then
    select empresa into v_t from luna_privada.b1_consentimientos where id = luna_privada.c_uuid(p->>'consentimiento');
    if v_t is null then return jsonb_build_object('ok', false, 'motivo', 'operacion_invalidada'); end if;
    perform pg_advisory_xact_lock(hashtextextended(v_t::text, 2830));
    perform luna_privada.c_barrer();
    v_ahora := luna_privada.ahora();
    select * into k from luna_privada.b1_consentimientos where id = luna_privada.c_uuid(p->>'consentimiento') for update;
    v_m := luna_privada.c_lab_motivo_seguimiento(k.id);
    if v_m is null and k.estado <> 'vigente' then v_m := 'reserva_no_disponible'; end if;
    if v_m is not null then return jsonb_build_object('ok', false, 'motivo', v_m); end if;
    select * into s from luna_privada.b1_solicitudes where id = k.solicitud;
    insert into luna_privada.c_lab_seguimientos (empresa, consentimiento, solicitud, autorizacion, chat, zernio_conversation_id, cuenta,
           destinatario_hash, texto, estado, clave, creado, vence)
    values (k.empresa, k.id, s.id, k.autorizacion, k.chat, s.zernio_conversation_id, s.cuenta_proveedor, luna_privada.b3_hash(k.telefono),
            'Hola, le escribimos de ' || (luna_privada.c_estado(k.empresa)->>'nombre')
              || ' para darle seguimiento a su cotización. ¿Desea que le ayudemos con algo más? (Prueba privada)',
            'reservado', 'c1lab-' || replace(gen_random_uuid()::text, '-', ''), v_ahora, v_ahora + interval '2 minutes')
    on conflict do nothing returning * into g;
    if g.id is null then return jsonb_build_object('ok', false, 'motivo', 'duplicado'); end if;
    update luna_privada.b1_consentimientos set estado = 'reservado', intento = g.id, reservado_en = v_ahora where id = k.id;
    return jsonb_build_object('ok', true, 'seguimiento', g.id, 'clave', g.clave);
  end if;

  select empresa into v_t from luna_privada.c_lab_seguimientos where id = luna_privada.c_uuid(p->>'seguimiento');
  if v_t is null then return jsonb_build_object('ok', false, 'motivo', 'reserva_inexistente'); end if;
  perform pg_advisory_xact_lock(hashtextextended(v_t::text, 2830));
  v_ahora := luna_privada.ahora();
  select * into g from luna_privada.c_lab_seguimientos where id = luna_privada.c_uuid(p->>'seguimiento') for update;
  if g.clave is distinct from p->>'clave' then return jsonb_build_object('ok', false, 'motivo', 'identidad_de_la_operacion_no_coincide'); end if;

  if p_accion = 'lab_control' then
    if g.estado <> 'reservado' then return jsonb_build_object('ok', false, 'motivo', coalesce(g.motivo, 'reserva_no_disponible'), 'estado', g.estado); end if;
    v_m := case when g.vence <= v_ahora then 'reserva_vencida' else luna_privada.c_lab_motivo_seguimiento(g.consentimiento) end;
    if v_m is not null then
      update luna_privada.c_lab_seguimientos set estado = 'cancelado', motivo = v_m, cerrado = v_ahora where id = g.id;
      update luna_privada.b1_consentimientos set estado = 'cancelado', motivo_revocacion = v_m, revocado_en = v_ahora where id = g.consentimiento and estado = 'reservado';
      return jsonb_build_object('ok', false, 'motivo', v_m);
    end if;
    -- Reclamado UNA vez, con el candado de la empresa: es el último paso antes de llamar al proveedor.
    update luna_privada.c_lab_seguimientos set estado = 'transmitiendo', transmitido_en = v_ahora where id = g.id;
    return jsonb_build_object('ok', true, 'seguimiento', g.id, 'clave', g.clave, 'conversacion', g.zernio_conversation_id, 'cuenta', g.cuenta, 'texto', g.texto);
  end if;

  if p_accion = 'lab_registrar' then
    if g.estado <> 'transmitiendo' then return jsonb_build_object('ok', false, 'repetido', true, 'estado', g.estado, 'motivo', 'sin_operacion_en_curso'); end if;
    r := luna_privada.b2_clasificar_envio(p->'respuesta');
    update luna_privada.c_lab_seguimientos set estado = r->>'estado', motivo = r->>'motivo', externo = r->>'messageId', cerrado = v_ahora where id = g.id;
    update luna_privada.b1_consentimientos set estado = case r->>'estado' when 'enviado' then 'consumido' when 'incierto' then 'incierto' else 'cancelado' end,
           consumido_en = case when r->>'estado' = 'enviado' then v_ahora end
     where id = g.consentimiento and estado = 'reservado';
    if r->>'estado' = 'enviado' then
      update luna_privada.c_lab_operaciones op set estado = 'cerrada', motivo_cierre = 'prueba_completada', cerrada = v_ahora
        from luna_privada.b1_solicitudes x where x.id = g.solicitud and op.id = x.oportunidad and op.estado = 'abierta';
    end if;
    return r || jsonb_build_object('ok', r->>'estado' = 'enviado');
  end if;
  raise exception 'Acción desconocida: %', p_accion;
end $$;

-- ── Pulsaciones: copias de producción (2.8.3-B.3.1) con los cambios marcados C.1 ─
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
  -- C.1: en fila con retiros, pausas y envíos de la misma empresa.
  perform pg_advisory_xact_lock(hashtextextended(s.empresa::text, 2830)) from luna_privada.b1_solicitudes s where s.id = bt.solicitud and s.entorno is not null;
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
                         where b2.ref_hash = luna_privada.b1_hash(ev->>'interactive_id')
                           -- C.1: el laboratorio tiene su propia llave; un «No» se registra siempre.
                           and (s2.modo = 'interno' or (s2.entorno is not null and s2.empresa = v_empresa and (s2.entorno = 'laboratorio' or b2.opcion <> 'si')))) then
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
        when not (s.modo = v_modo or (v_modo = 'real' and s.modo in ('interno', 'laboratorio'))) then 'modo_distinto'
        when s.modo = 'interno' and luna_privada.b3_sesion_motivo(s.sesion_b3, null) is not null
          then luna_privada.b3_sesion_motivo(s.sesion_b3, null)
        when s.modo in ('interno', 'real', 'laboratorio') and nullif(ev->>'mensaje_id', '') is null then 'sin_mensaje_verificado'
        when s.modo <> 'laboratorio' and s.es_prueba <> coalesce((ev->>'es_prueba')::boolean, false) then 'prueba_en_flujo_real'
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
        -- C.1: el «Sí» solo vale si el destinatario sigue autorizado AHORA (pausa, retiro, vencimiento, cambio de entorno).
        when bt.opcion = 'si' and s.entorno is not null then luna_privada.c_destinatario_motivo(s.id)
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
         consentimiento = nullif(v_res->>'consentimiento', '')::uuid,
         es_prueba = es_prueba or coalesce(s.entorno = 'laboratorio', false)
   where id = v_ev;
  return v_res;
end $function$;

-- ── 10. Permisos ────────────────────────────────────────────────────────
revoke all on function public.luna283c_servicio(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.luna283c_servicio(uuid, text, jsonb) to service_role;
revoke all on function public.luna283c_texto_webhook(jsonb) from public, anon, authenticated;
grant execute on function public.luna283c_texto_webhook(jsonb) to service_role;
revoke all on function public.luna283c_admin(text, jsonb) from public, anon;
grant execute on function public.luna283c_admin(text, jsonb) to authenticated;
revoke all on function public.luna283b2_boton_webhook(jsonb) from public, anon, authenticated;
grant execute on function public.luna283b2_boton_webhook(jsonb) to service_role;
-- Ninguna función interna c_* se puede llamar desde la app.
do $p$
declare r record;
begin
  for r in select p.oid::regprocedure f from pg_proc p where p.pronamespace = 'luna_privada'::regnamespace and p.proname like 'c\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', r.f);
  end loop;
end $p$;

commit;
SELECT public.registrar_migracion('luna_seguimiento_283c.sql');
