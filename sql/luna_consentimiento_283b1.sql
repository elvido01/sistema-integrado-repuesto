-- ============================================================
-- Luna 2.8.3-B.1 — Consentimiento ESTRUCTURADO por botones de WhatsApp
-- (17/12/2026). Encima de la 2.8.3-A/B.
-- ------------------------------------------------------------
-- Hallazgo de Codex: «Descarta la idea de escribirme» y «En ningún momento
-- acepté que volvieran a contactarme» se clasificaban como permiso explícito
-- y el registro manual «consentimiento verificable» + aprobación humana
-- producía 1 envío simulado.
--
-- Corrección ESTRUCTURAL (no depende del clasificador):
--   1. El texto libre ya NO puede abrir una excepción a la suspensión posterior
--      a la cotización: base_valida_283 no devuelve nada y la acción
--      «consentimiento_verificable» queda retirada (el administrador solo
--      registra observación, negativa, revocación o pide reevaluar).
--   2. El único consentimiento positivo previsto para automatizar es la
--      pulsación de un BOTÓN legítimo: evento del proveedor con referencia
--      opaca aleatoria (solo su hash se guarda), atado a empresa, oportunidad,
--      cotización, conversación, destinatario, cuenta, canal, solicitud,
--      opción, fecha y vigencia; idempotente por id de evento.
--   3. Estos consentimientos viven en tablas PROPIAS (b1_*), separadas por
--      modo (simulacion/real) y por es_prueba; el envío comercial real NUNCA
--      los lee (consentimientos_27 sigue igual) y b1_consumir rechaza el modo
--      real en esta etapa.
--   4. Banderas en la base: simulación de botones (Morla), envío real de
--      solicitudes y captura real de respuestas APAGADAS con CHECK: para
--      encenderlas hace falta otra migración y la autorización del dueño.
-- El webhook de Zernio NO se toca: la captura real está desactivada.
-- Además: cierre programado del piloto de caja y correo diario ampliado.
-- ============================================================
begin;

-- ── 0. Banderas por empresa ─────────────────────────────────────────────
create table if not exists luna_privada.consentimiento_b1 (
  empresa uuid primary key,
  simulacion boolean not null default false,
  envio_real_solicitudes boolean not null default false,
  captura_real boolean not null default false,
  vigencia_solicitud_h int not null default 24 check (vigencia_solicitud_h between 1 and 24),
  vigencia_permiso_dias int not null default 7 check (vigencia_permiso_dias between 1 and 14),
  texto_version text not null default 'B1-v1',
  actualizado timestamptz not null default now(),
  -- 2.8.3-B.1: nada real. Cambiarlo exige una migración nueva y autorización expresa.
  constraint consentimiento_b1_sin_real check (not envio_real_solicitudes and not captura_real)
);
insert into luna_privada.consentimiento_b1 (empresa, simulacion)
values ('00000000-0000-0000-0000-000000000001', true)
on conflict (empresa) do nothing;

-- ── 1. Solicitudes, botones, eventos y consentimientos ──────────────────
create table if not exists luna_privada.b1_solicitudes (
  id uuid primary key default gen_random_uuid(),
  empresa uuid not null,
  oportunidad uuid not null,
  cotizacion_msg uuid,
  chat uuid,
  cliente uuid,
  telefono text not null,
  cuenta_proveedor text not null,
  canal text not null default 'whatsapp',
  proposito text not null default 'seguimiento_cotizacion',
  productos jsonb,
  texto text not null,
  version_texto text not null,
  modo text not null check (modo in ('simulacion', 'real')),
  es_prueba boolean not null default false,
  estado text not null check (estado in ('propuesta', 'simulada', 'enviada', 'respondida', 'vencida', 'cancelada')),
  mensaje_proveedor_id text,
  creada timestamptz not null,
  vence timestamptz not null,
  respondida_en timestamptz,
  opcion text,
  compra_en timestamptz,
  cancelada_motivo text,
  check (vence > creada)
);
-- Una solicitud activa por oportunidad y finalidad.
create unique index if not exists b1_solicitudes_una_activa
  on luna_privada.b1_solicitudes (empresa, oportunidad, proposito) where estado in ('propuesta', 'simulada', 'enviada');
create index if not exists b1_solicitudes_tel on luna_privada.b1_solicitudes (empresa, telefono);

create table if not exists luna_privada.b1_botones (
  id uuid primary key default gen_random_uuid(),
  solicitud uuid not null references luna_privada.b1_solicitudes (id) on delete cascade,
  opcion text not null check (opcion in ('si', 'no', 'yo_aviso')),
  titulo text not null check (length(titulo) <= 20),
  ref_hash bytea not null unique,
  unique (solicitud, opcion)
);

create table if not exists luna_privada.b1_eventos (
  id uuid primary key default gen_random_uuid(),
  empresa uuid,
  evento_id text not null,
  modo text not null check (modo in ('simulacion', 'real')),
  es_prueba boolean not null default false,
  tipo text not null,
  recibido timestamptz not null,
  procesado timestamptz not null,
  resultado text not null,
  motivo text,
  solicitud uuid,
  consentimiento uuid,
  repeticiones int not null default 0,
  datos jsonb,
  unique (modo, evento_id)
);

create table if not exists luna_privada.b1_consentimientos (
  id uuid primary key default gen_random_uuid(),
  empresa uuid not null,
  solicitud uuid not null unique references luna_privada.b1_solicitudes (id) on delete cascade,
  oportunidad uuid not null,
  telefono text not null,
  chat uuid,
  cuenta_proveedor text not null,
  canal text not null,
  opcion text not null check (opcion in ('si', 'no', 'yo_aviso')),
  estado text not null check (estado in ('vigente', 'rechazado', 'yo_aviso', 'revocado', 'vencido', 'consumido', 'suspendido')),
  modo text not null check (modo in ('simulacion', 'real')),
  es_prueba boolean not null default false,
  alcance jsonb not null,
  respondido_en timestamptz not null,
  recibido_en timestamptz not null,
  vence timestamptz,
  revocado_en timestamptz,
  motivo_revocacion text,
  consumido_en timestamptz,
  evento uuid,
  evidencia jsonb not null
);
create index if not exists b1_consentimientos_tel on luna_privada.b1_consentimientos (empresa, telefono, estado);

alter table luna_privada.b1_solicitudes enable row level security;
alter table luna_privada.b1_botones enable row level security;
alter table luna_privada.b1_eventos enable row level security;
alter table luna_privada.b1_consentimientos enable row level security;
alter table luna_privada.consentimiento_b1 enable row level security;

-- ── 2. Clasificador: más negativas (refuerzo; NO decide permisos) ───────
create or replace function luna_privada.clasificar_283_previo(x text) returns text
language sql immutable set search_path = '' as $$
  select case
    -- Exclusión / prohibición de contacto
    when x ~ '\m(me niego|nos negamos|me rehuso|nos rehusamos|me opongo|nos oponemos)\M'
      then 'no_contacto'
    -- «No estoy de acuerdo con que (me) vuelvan/sigan a contactarme» (no «…con el precio, mándame otra»).
    when x ~ '\mno (estoy|estamos) de acuerdo (con |en )?(que )?(me |nos )?(vuelv\w*|sig\w*|est\w*|anden|me )?( a)? ?(me )?(escri[bv]\w*|contact\w*|contat\w*|mand\w*|envi\w*|avis\w*|molest\w*|textea\w*|(ll|y)am\w*)\M'
      then 'no_contacto'
    -- «Olvídate de escribirme» (no «no te olvides de avisarme», que es lo contrario).
    when x ~ '\m(olvidate|olvidense|olvidese|olvidalo|olvida|olvidar) (de |que )?(me |nos )?(escri[bv]\w*|contact\w*|contat\w*|mand\w*|envi\w*|avis\w*|textea\w*|(ll|y)am\w*)\M'
         and x !~ '\mno (te |se |le |les )?olvid'
      then 'no_contacto'
    when x ~ '\mno (te |le |les |lo |la )?(doy|damos|di|dimos|he dado|daria|voy a dar) (la |mi |ningun\w* |el )?(autorizacion|permiso|consentimiento)\M'
      then 'no_contacto'
    -- Reclamo por el contacto («¿quién te autorizó a contactarme?»), no cualquier «¿quién le dijo eso?».
    when x ~ '\mquien (te |le |les |lo |la )?(autoriz\w*|dio (el )?permiso|dio (la )?autorizacion|dijo que (me |nos )?(podia\w* |pued\w* )?(escri[bv]\w*|contact\w*|avis\w*|(ll|y)am\w*|mand\w*))\M'
      then 'no_contacto'
    when x ~ '\mno (quiero|deseo|voy a) (autorizar|dar permiso|dar autorizacion|aceptar)\M'
      then 'no_contacto'
    when x ~ '\m(evitame|evitenme|eviteme|evitanos) (esos |estos |los |tus |sus |sus )?(mensaje\w*|whatsapp\w*|texto\w*|correo\w*|llamada\w*)\M'
      then 'no_contacto'
    when x ~ '\mno (quiero|deseo|me gusta) (que )?(me |nos )?insist\w*\M' or x ~ '\m(no|deja de|dejen de|dejes de|paren de) insist\w*\M'
      then 'no_contacto'
    when x ~ '\mpara que (me |nos )?(estas|esta|estan|sigue\w*|vuelve\w*) (escribiendo|contactando|llamando|mandando|textean\w*|molestando)\M'
      then 'no_contacto'
    when x ~ '\mno (estoy|estamos) interesad\w* en que (me |nos )?(escri[bv]\w*|contact\w*|avis\w*|mand\w*|envi\w*|(ll|y)am\w*)\M'
      then 'no_contacto'
    -- 2.8.3-B.1 (Codex): «Descarta la idea de escribirme», «Quita eso de avisarme».
    -- Exige «de» + un verbo de CONTACTO dirigido al cliente (no «borra lo que mandé»).
    when x ~ '\m(descart\w*|desech\w*|saca\w*|quita\w*|borra\w*|elimina\w*) (la idea|esa idea|eso|el plan) de (que )?(me |nos )?(escri[bv]\w*|contact\w*|contat\w*|avis\w*|textea\w*|(ll|y)am\w*|mandar?me\w*|mandar?nos\w*|enviar?me\w*|enviar?nos\w*)\M'
      then 'no_contacto'
    when x ~ '\m(borra\w*|elimina\w*|saca\w*|quita\w*) (mi numero|mi contacto|me de (la|tu|su|esa) lista)\M'
      then 'no_contacto'
    when x ~ '\mno (acepto|aceptamos|consiento|autorizo|autorizamos|permito) (que )?(me |nos )?(vuelv\w* a |volv\w* a |sig\w* )?(escri[bv]\w*|contact\w*|contat\w*|mand\w*|envi\w*|avis\w*|(ll|y)am\w*)\M'
      then 'no_contacto'
    -- «En ningún momento acepté que volvieran a contactarme», «nunca consentí que me escribieran».
    -- Exige el CONTACTO o el PERMISO después del verbo (no «nunca pedí esa pieza»).
    when x ~ '\m(en ningun momento|en ningun caso|nunca|jamas) (yo |nosotros )?(te |le |les |lo |la )?(acepte|aceptamos|consenti|consentimos|autorice|autorizamos|permiti|permitimos|pedi|pedimos|dije|dijimos|solicite) (eso de |lo de )?(que )?(me |nos )?(vuelv\w* a |volv\w* a |sig\w* )?(me |nos )?(escri[bv]\w*|contact\w*|contat\w*|avis\w*|(ll|y)am\w*|mand\w*me|envi\w*me)\M'
      then 'revocacion'
    when x ~ '\m(en ningun momento|en ningun caso|nunca|jamas) (yo |nosotros )?(te |le |les )?(di|dimos|he dado|otorgue) (ningun |el |mi )?(permiso|autorizacion|consentimiento)\M'
      then 'revocacion'
    -- Revocación / el cliente niega haber dado permiso
    when x ~ '\mno (recuerdo|me acuerdo de) (haber(te|le|les)? )?(dado|dar|haber dado) (ningun |el |la |mi )?(permiso|autorizacion|consentimiento)\M'
      then 'revocacion'
    when x ~ '\m(jamas|nunca) (te |le |les )?(dije|pedi|autorice|dimos|di|dije yo) (que )?(me |nos )?(escri[bv]\w*|contact\w*|avis\w*|(ll|y)am\w*|mand\w*)\M'
      then 'revocacion'
    -- Negativa comercial: ya compró / sigue por su cuenta / no ahora
    when x ~ '\mya (lo |la |los |las )?(resolvi|compre|consegui|tengo|compramos|resolvimos)\M'
      then 'negativo'
    when x ~ '\m(lo|la|los|las) (voy|vamos) a (conseguir|buscar|comprar) (en otro|por otro|en otra)\M'
      then 'negativo'
    when x ~ '\mya no (me |nos )?(hace|hacen) falta\M' or x ~ '\mme canse de esperar\M'
         or x ~ '\mdeja (eso|esto) (asi|ahi|quieto)\M' or x ~ '\mno tengo (dinero|cuarto\w*|chele\w*|presupuesto)\M'
         or x ~ '\m(yo|nosotros) (paso|pasamos|voy|vamos) por (alla|ahi|la tienda|el negocio)\M'
         or x ~ '\msi (me|nos) interesa (yo |nosotros )?(te |le |les )?(digo|aviso|escribo|llamo|dejo saber)\M'
      then 'negativo'
    else null end $$;

-- ── 3. El texto libre ya no abre la excepción posterior a la cotización ──
create or replace function luna_privada.base_valida_283(p_opp uuid) returns uuid
language sql stable set search_path = '' as $$
  -- 2.8.3-B.1: ningún texto libre (ni registrado por una persona) reabre una
  -- cotización con respuesta posterior. El consentimiento positivo previsto
  -- es el botón estructurado (b1_*), que hoy solo existe en simulación.
  select null::uuid $$;

create or replace function public.luna283_respuesta(p_oportunidad uuid, p_accion text, p jsonb default '{}')
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  t uuid := luna_privada.admin_27();
  u uuid := auth.uid();
  o luna_privada.oportunidades_27%rowtype;
  r jsonb;
  s public.sales_messages%rowtype;
  a public.sales_messages%rowtype;
  v_ahora timestamptz := luna_privada.ahora();
  v_cons uuid;
  v_nota text := nullif(btrim(coalesce(p->>'nota', '')), '');
begin
  perform pg_advisory_xact_lock(hashtextextended(t::text, 27));
  select * into o from luna_privada.oportunidades_27 where id = p_oportunidad and empresa = t for update;
  if not found then raise exception 'No existe en esta empresa' using errcode = '42501'; end if;
  r := luna_privada.respuesta_posterior_283(o.empresa, o.telefono, o.chat, o.momento_precio);

  if p_accion = 'resuelto' then
    if o.estado not in ('nuevo', 'evaluado', 'pendiente_aprobacion', 'aprobado', 'pospuesto') then
      raise exception 'Ya no está abierta (estado %): no se marca como resuelta', o.estado;
    end if;
    update luna_privada.oportunidades_27 set estado = 'descartado', decision = 'bloqueado', motivo = 'resuelto_tras_respuesta',
           resultado = coalesce(resultado, 'respondio'), resultado_en = coalesce(resultado_en, v_ahora), huella = null,
           nota = coalesce(left(v_nota, 300), nota)
     where id = o.id;
    perform luna_privada.revocar_aprobaciones_277(t, o.id, 'resuelto_tras_respuesta');
    update luna_privada.intentos_27 set estado = 'cancelado', cancelado_motivo = 'resuelto_tras_respuesta', cerrado = v_ahora
     where oportunidad = o.id and estado = 'reservado';
  elsif p_accion = 'consentimiento_verificable' then
    -- 2.8.3-B.1: retirado. Una persona no convierte un texto (ni una negativa mal
    -- clasificada) en permiso. El permiso positivo solo llega por un BOTÓN
    -- verificable del proveedor, que hoy está únicamente en simulación.
    raise exception 'Retirado en la 2.8.3-B.1: un texto libre no establece consentimiento, ni registrado por una persona. Use observación, negativa, revocación o reevaluar.'
      using errcode = '42501';
  elsif p_accion = 'observacion' then
    if v_nota is null then raise exception 'Escriba la observación'; end if;
    update luna_privada.oportunidades_27 set nota = left(v_nota, 300) where id = o.id;
  elsif p_accion = 'negativa' then
    -- Negativa a ESTA cotización (registrada por una persona): la cierra, nunca crea permisos.
    if exists (select 1 from luna_privada.intentos_27 i where i.oportunidad = o.id and i.estado in ('transmitiendo', 'enviado', 'incierto')) then
      raise exception 'Hay un envío en curso o incierto para esta cotización: concílielo antes de registrar la negativa';
    end if;
    perform luna_privada.revocar_aprobaciones_277(t, o.id, 'registro_negativa');
    update luna_privada.intentos_27 set estado = 'cancelado', cancelado_motivo = 'registro_negativa', cerrado = v_ahora
     where oportunidad = o.id and estado = 'reservado';
    update luna_privada.oportunidades_27
       set estado = 'descartado', decision = 'bloqueado', motivo = 'negativo', huella = null, nota = coalesce(left(v_nota, 300), nota)
     where id = o.id and estado in ('nuevo', 'evaluado', 'pendiente_aprobacion', 'aprobado', 'pospuesto', 'reservado');
    update luna_privada.consentimientos_27 set revocado_en = v_ahora, revocado_por = u, revocado_motivo = 'registro_humano_negativa'
     where empresa = t and revocado_en is null and oportunidad = o.id;
    update luna_privada.b1_consentimientos set estado = 'revocado', revocado_en = v_ahora, motivo_revocacion = 'negativa'
     where empresa = t and estado in ('vigente', 'suspendido', 'yo_aviso') and oportunidad = o.id;
    update luna_privada.b1_solicitudes set estado = 'cancelada', cancelada_motivo = 'registro_negativa'
     where empresa = t and oportunidad = o.id and estado in ('propuesta', 'simulada', 'enviada');
  elsif p_accion = 'revocacion' then
    -- Revocación de TODO contacto de seguimiento para el teléfono (igual que «excluir»):
    -- queda en la lista de no contactar, cierra todas sus cotizaciones abiertas y
    -- revoca todo permiso. No toca envíos en curso o inciertos (se concilian aparte).
    if o.telefono is null then raise exception 'Sin teléfono no se puede registrar la revocación por número'; end if;
    insert into public.crm_no_seguir (tenant_id, nombre, telefono, motivo, creado_por)
    select t, (select nullif(btrim(c.customer_name), '') from public.sales_conversations c where c.id = o.chat),
           o.telefono, coalesce('Revocación registrada: ' || left(v_nota, 180), 'Revocación registrada tras la respuesta del cliente'), 'luna_283b1:' || u
     where not exists (select 1 from public.crm_no_seguir n where n.tenant_id = t and luna_privada.tel_rd(n.telefono) = o.telefono);
    update luna_privada.consentimientos_27 set revocado_en = v_ahora, revocado_por = u, revocado_motivo = 'registro_humano_revocacion'
     where empresa = t and revocado_en is null and telefono = o.telefono;
    update luna_privada.b1_consentimientos set estado = 'revocado', revocado_en = v_ahora, motivo_revocacion = 'revocacion'
     where empresa = t and estado in ('vigente', 'suspendido', 'yo_aviso') and telefono = o.telefono;
    update luna_privada.b1_solicitudes set estado = 'cancelada', cancelada_motivo = 'registro_revocacion'
     where empresa = t and telefono = o.telefono and estado in ('propuesta', 'simulada', 'enviada');
    perform luna_privada.revocar_aprobaciones_277(t, x.id, 'registro_revocacion')
       from luna_privada.oportunidades_27 x where x.empresa = t and x.telefono = o.telefono;
    update luna_privada.intentos_27 set estado = 'cancelado', cancelado_motivo = 'registro_revocacion', cerrado = v_ahora
     where empresa = t and telefono = o.telefono and estado = 'reservado';
    update luna_privada.oportunidades_27 set estado = 'descartado', decision = 'bloqueado', motivo = 'revocacion', huella = null,
           nota = case when id = o.id then coalesce(left(v_nota, 300), nota) else nota end
     where empresa = t and telefono = o.telefono
       and estado in ('nuevo', 'evaluado', 'pendiente_aprobacion', 'aprobado', 'pospuesto', 'reservado')
       and not exists (select 1 from luna_privada.intentos_27 i where i.oportunidad = oportunidades_27.id
                        and i.estado in ('transmitiendo', 'enviado', 'incierto'));
  elsif p_accion = 'reevaluar' then
    null;  -- la evaluación de abajo vuelve a mirar la conversación; no reabre nada por sí sola
  else
    raise exception 'Acción desconocida: % (resuelto, observacion, negativa, revocacion, reevaluar; derivar, comprado y excluir están en las acciones normales)', p_accion;
  end if;

  insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo, usuario, datos)
  values (t, o.id, 'accion', 'respuesta_' || p_accion, u,
          jsonb_build_object('respuesta', r - 'tipos', 'consentimiento', v_cons, 'nota', left(v_nota, 200)));
  perform luna_privada.evaluar_una_27(o.id, false);
  return (select jsonb_build_object('estado', estado, 'motivo', motivo, 'consentimiento', v_cons)
            from luna_privada.oportunidades_27 where id = o.id);
end $$;

-- ── 4. Motor de consentimiento por botones ──────────────────────────────
create or replace function luna_privada.b1_cfg(t uuid) returns luna_privada.consentimiento_b1
language sql stable set search_path = '' as $$
  select c from luna_privada.consentimiento_b1 c where c.empresa = t $$;

create or replace function luna_privada.b1_nueva_ref() returns text
language sql volatile set search_path = '' as $$
  -- 244 bits aleatorios; sin datos personales; el servidor solo guarda su hash.
  select 'lc1.' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '') $$;

create or replace function luna_privada.b1_hash(ref text) returns bytea
language sql immutable set search_path = '' as $$ select sha256(convert_to(coalesce(ref, ''), 'UTF8')) $$;

-- Exclusiones que impiden pedir o usar un permiso para ese teléfono.
create or replace function luna_privada.b1_exclusion(t uuid, p_tel text, p_desde timestamptz) returns text
language sql stable set search_path = '' as $$
  select case
    when p_tel is null then 'sin_destinatario'
    when exists (select 1 from public.crm_no_seguir n where n.tenant_id = t and luna_privada.tel_rd(n.telefono) = p_tel)
      then 'no_contactar'
    -- revocaciones_28 también guarda negativas comerciales: solo cuentan las de contacto.
    when exists (select 1 from luna_privada.revocaciones_28 r where r.empresa = t and r.telefono = p_tel
                  and r.clase in ('no_contacto', 'revocacion', 'canal_prohibido')
                  and (p_desde is null or r.momento >= p_desde))
      then 'revocacion'
    -- La preferencia de WhatsApp MÁS RECIENTE (una temporal vencida ya no bloquea).
    when (select case when p.estado in ('permitido', 'preferido') then false
                      when p.no_antes_de is not null and p.no_antes_de <= luna_privada.ahora() then false else true end
            from luna_privada.preferencias_canal_2821 p where p.empresa = t and p.telefono = p_tel and p.canal = 'whatsapp'
           order by p.momento desc, p.registrado desc limit 1)
      then 'restriccion_canal'
    when exists (select 1 from luna_privada.b1_consentimientos c where c.empresa = t and c.telefono = p_tel
                  and not c.es_prueba and c.estado = 'revocado' and c.motivo_revocacion in ('no_contacto', 'revocacion')
                  and (p_desde is null or c.revocado_en >= p_desde))
      then 'revocacion_texto'
    -- Revocación escrita cuando todavía no había permiso: también cuenta.
    when exists (select 1 from luna_privada.b1_eventos e where e.empresa = t and e.tipo = 'revocacion_texto' and not e.es_prueba
                  and e.datos->>'telefono_hash' = md5(p_tel) and (p_desde is null or e.recibido >= p_desde))
      then 'revocacion_texto'
    else null end $$;

-- ¿Luna PROPONDRÍA pedir permiso en esta oportunidad? null = sí; si no, el motivo.
create or replace function luna_privada.b1_puede_solicitar(p_opp uuid, p_ahora timestamptz default null) returns text
language plpgsql stable set search_path = '' as $$
declare
  o luna_privada.oportunidades_27%rowtype;
  v_ahora timestamptz := coalesce(p_ahora, luna_privada.ahora());
  v_ultimo timestamptz;
  x text;
begin
  select * into o from luna_privada.oportunidades_27 where id = p_opp;
  if not found then return 'sin_oportunidad'; end if;
  if not coalesce((luna_privada.b1_cfg(o.empresa)).simulacion, false) then return 'funcion_no_autorizada'; end if;
  if o.clase_cotizacion is distinct from 'cotizacion_confirmada' then return 'sin_cotizacion_valida'; end if;
  if o.estado not in ('nuevo', 'evaluado', 'pendiente_aprobacion', 'aprobado', 'pospuesto') then return 'oportunidad_cerrada'; end if;
  if o.resultado = 'compro' or o.compra_estado in ('confirmada', 'compra_confirmada', 'probable') then return 'ya_compro'; end if;
  if o.motivo in ('no_contacto', 'revocacion', 'negativo', 'exclusion_permanente', 'cliente_no_interesado') then return 'rechazo_del_cliente'; end if;
  x := luna_privada.b1_exclusion(o.empresa, o.telefono, null);
  if x is not null then return x; end if;
  if exists (select 1 from luna_privada.b1_consentimientos c where c.oportunidad = o.id and c.estado = 'vigente') then return 'permiso_vigente'; end if;
  if exists (select 1 from luna_privada.b1_solicitudes s where s.oportunidad = o.id
              and s.estado in ('propuesta', 'simulada', 'enviada')) then return 'solicitud_pendiente'; end if;
  if exists (select 1 from luna_privada.b1_solicitudes s where s.oportunidad = o.id) then return 'ya_se_pidio'; end if;
  -- No pedir permiso repetidamente: una solicitud pendiente por cliente, aunque tenga otra cotización.
  if exists (select 1 from luna_privada.b1_solicitudes s where s.empresa = o.empresa and s.telefono = o.telefono
              and s.estado in ('propuesta', 'simulada', 'enviada')) then return 'solicitud_pendiente_cliente'; end if;
  -- Ventana de atención de WhatsApp: último mensaje del CLIENTE en las últimas 24 h.
  select max(coalesce(m.enviado_en, m.created_at)) into v_ultimo from public.sales_messages m
   where m.conversation_id = o.chat and m.tenant_id = o.empresa and m.sender_type = 'user';
  if v_ultimo is null or v_ultimo <= v_ahora - interval '24 hours' then return 'fuera_de_ventana'; end if;
  return null;
end $$;

-- Crea una solicitud (en esta etapa SOLO simulación) con sus tres botones.
-- Devuelve las referencias en claro UNA vez (para el proveedor o el simulador).
create or replace function luna_privada.b1_crear_solicitud(p jsonb) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare
  t uuid := (p->>'empresa')::uuid;
  v_modo text := coalesce(p->>'modo', 'simulacion');
  v_prueba boolean := coalesce((p->>'es_prueba')::boolean, false);
  v_ahora timestamptz := coalesce(nullif(p->>'ahora', '')::timestamptz, luna_privada.ahora());
  cfg luna_privada.consentimiento_b1;
  o luna_privada.oportunidades_27%rowtype;
  v_id uuid := gen_random_uuid();
  v_motivo text;
  v_texto text := '¿Le gustaría que le escribamos más adelante para saber si pudo resolver con la pieza que le cotizamos?';
  v_ref text;
  v_bot jsonb := '[]'::jsonb;
  b record;
begin
  cfg := luna_privada.b1_cfg(t);
  if cfg.empresa is null or not cfg.simulacion then
    raise exception 'Consentimiento por botones no autorizado en esta empresa' using errcode = '42501';
  end if;
  if v_modo <> 'simulacion' then
    -- La tabla impide encender el envío real; esto lo dice en claro.
    raise exception 'Envío real de solicitudes de permiso DESACTIVADO (2.8.3-B.1: solo simulación)' using errcode = '42501';
  end if;
  if not v_prueba then
    select * into o from luna_privada.oportunidades_27 where id = (p->>'oportunidad')::uuid and empresa = t;
    if not found then raise exception 'No existe la oportunidad en esta empresa' using errcode = '42501'; end if;
    v_motivo := luna_privada.b1_puede_solicitar(o.id, v_ahora);
    if v_motivo is not null then raise exception 'No se pide permiso: %', v_motivo; end if;
  end if;
  insert into luna_privada.b1_solicitudes (id, empresa, oportunidad, cotizacion_msg, chat, cliente, telefono, cuenta_proveedor,
         canal, productos, texto, version_texto, modo, es_prueba, estado, mensaje_proveedor_id, creada, vence)
  values (v_id, t, coalesce(o.id, (p->>'oportunidad')::uuid, gen_random_uuid()), o.precio_msg,
          coalesce(o.chat, nullif(p->>'chat', '')::uuid), o.cliente,
          coalesce(o.telefono, luna_privada.tel_rd(p->>'telefono')),
          coalesce(nullif(p->>'cuenta', ''), (select metadata->>'zernio_account_id' from public.sales_conversations where id = o.chat), 'sin_cuenta'),
          'whatsapp', jsonb_build_object('producto', coalesce(o.producto, p->>'producto'), 'producto_id', o.producto_id),
          v_texto, cfg.texto_version, 'simulacion', v_prueba, 'simulada',
          -- En simulación el «mensaje del proveedor» es un id ficticio; en real sería el id que devuelve Zernio.
          'sim-msg-' || replace(v_id::text, '-', ''), v_ahora, v_ahora + make_interval(hours => cfg.vigencia_solicitud_h));
  for b in select * from (values ('si', 'Sí, escríbanme', 1), ('no', 'No, gracias', 2), ('yo_aviso', 'Yo les aviso', 3)) x(op, tit, ord) order by ord loop
    v_ref := luna_privada.b1_nueva_ref();
    insert into luna_privada.b1_botones (solicitud, opcion, titulo, ref_hash) values (v_id, b.op, b.tit, luna_privada.b1_hash(v_ref));
    v_bot := v_bot || jsonb_build_object('opcion', b.op, 'titulo', b.tit, 'ref', v_ref);
  end loop;
  return jsonb_build_object('solicitud', v_id, 'modo', 'simulacion', 'texto', v_texto, 'version', cfg.texto_version,
    'mensaje_proveedor_id', 'sim-msg-' || replace(v_id::text, '-', ''), 'botones', v_bot,
    'vence', v_ahora + make_interval(hours => cfg.vigencia_solicitud_h));
end $$;

-- Texto libre / foto / audio / emoji: NUNCA crea un permiso. Sí aplica
-- negativas, revocaciones y suspensiones sobre permisos por botón.
create or replace function luna_privada.b1_aplicar_texto(t uuid, p_tel text, p_modo text, p_texto text, p_tipo text,
                                                        p_momento timestamptz, p_evento uuid, p_prueba boolean) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare
  v_clase text := case when lower(coalesce(p_tipo, 'text')) in ('text', 'texto') and btrim(coalesce(p_texto, '')) <> ''
                       then luna_privada.clasificar_consentimiento_277(p_texto) else 'no_texto' end;
  v_n int := 0;
  v_m int := 0;
  v_ahora timestamptz := luna_privada.ahora();
begin
  if v_clase in ('no_contacto', 'revocacion') then
    -- Prevalece sobre cualquier permiso anterior (aunque llegue fuera de orden).
    update luna_privada.b1_consentimientos set estado = 'revocado', revocado_en = v_ahora, motivo_revocacion = v_clase
     where empresa = t and telefono = p_tel and modo = p_modo and estado in ('vigente', 'suspendido', 'yo_aviso');
    get diagnostics v_n = row_count;
    update luna_privada.b1_solicitudes set estado = 'cancelada', cancelada_motivo = v_clase
     where empresa = t and telefono = p_tel and modo = p_modo and estado in ('propuesta', 'simulada', 'enviada');
    get diagnostics v_m = row_count;
    -- Rastro SIEMPRE (aunque no hubiera permisos): ningún botón posterior lo borra.
    insert into luna_privada.b1_eventos (empresa, evento_id, modo, es_prueba, tipo, recibido, procesado, resultado, motivo, datos)
    values (t, 'texto-revoca-' || gen_random_uuid(), p_modo, coalesce(p_prueba, false), 'revocacion_texto', p_momento, v_ahora, 'aplicado', v_clase,
            jsonb_build_object('telefono_hash', md5(p_tel)));
    return jsonb_build_object('clase', v_clase, 'efecto', 'revocado', 'consentimientos', v_n, 'solicitudes_canceladas', v_m);
  end if;
  -- Negativa o restricción escrita mientras la solicitud espera: se cancela (un «Sí» posterior ya no vale).
  if v_clase not in ('explicito', 'afirmativo', 'explicito_llamada', 'ambiguo', 'no_texto') then
    update luna_privada.b1_solicitudes set estado = 'cancelada', cancelada_motivo = v_clase
     where empresa = t and telefono = p_tel and modo = p_modo and estado in ('propuesta', 'simulada', 'enviada')
       and creada <= p_momento;
    get diagnostics v_m = row_count;
  end if;
  -- Cualquier otra respuesta POSTERIOR al permiso lo suspende (reevaluación humana):
  -- «ya compré», «yo te aviso», «mañana», «por Instagram», «ok», audios, fotos…
  update luna_privada.b1_consentimientos
     set estado = 'suspendido', motivo_revocacion = case when v_clase = 'negativo' then 'negativa_o_compra_reportada'
                                                         when v_clase = 'temporal' then 'restriccion_temporal'
                                                         else 'respuesta_posterior' end,
         revocado_en = v_ahora
   where empresa = t and telefono = p_tel and modo = p_modo and estado = 'vigente' and respondido_en < p_momento;
  get diagnostics v_n = row_count;
  return jsonb_build_object('clase', v_clase, 'efecto', case when v_n > 0 then 'suspendido' else 'sin_permiso_afectado' end,
                            'consentimientos', v_n, 'solicitudes_canceladas', v_m, 'permiso_creado', false);
end $$;

-- El MOTOR: procesa un evento (botón o texto) de forma idempotente.
-- ev: {evento_id, modo, es_prueba, empresa, cuenta, canal, telefono, chat,
--      interactive_type, interactive_id, quoted_message_id, texto, tipo,
--      reenviado, recibido}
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
  elsif v_modo = 'real' and not coalesce((luna_privada.b1_cfg(v_empresa)).captura_real, false) then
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
        when s.modo <> v_modo then 'modo_distinto'
        when s.es_prueba <> coalesce((ev->>'es_prueba')::boolean, false) then 'prueba_en_flujo_real'
        when s.cuenta_proveedor is distinct from ev->>'cuenta' then 'otra_cuenta'
        when s.canal is distinct from coalesce(ev->>'canal', '') then 'otro_canal'
        when v_tel is null or s.telefono <> v_tel then 'otro_destinatario'
        when s.chat is not null and s.chat is distinct from nullif(ev->>'chat', '')::uuid then 'otra_conversacion'
        when s.mensaje_proveedor_id is distinct from nullif(ev->>'quoted_message_id', '') then 'sin_referencia_al_mensaje_original'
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
            if v_motivo is null and not s.es_prueba then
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
                   estado, modo, es_prueba, alcance, respondido_en, recibido_en, vence, evento, evidencia)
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
                                       'boton', bt.titulo, 'solicitado_en', s.creada, 'recibido', v_recibido))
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
         consentimiento = nullif(v_res->>'consentimiento', '')::uuid
   where id = v_ev;
  return v_res;
end $$;

-- Uso del permiso: UN seguimiento, de esa cotización, en ese canal. Último
-- control antes de transmitir. En esta etapa el modo real está cerrado.
create or replace function luna_privada.b1_consumir(p_consent uuid, p_oportunidad uuid, p_modo text) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare
  c luna_privada.b1_consentimientos%rowtype;
  s luna_privada.b1_solicitudes%rowtype;
  o luna_privada.oportunidades_27%rowtype;
  v_ahora timestamptz := luna_privada.ahora();
  v_motivo text;
begin
  if p_modo = 'real' then
    return jsonb_build_object('ok', false, 'motivo', 'envio_real_desactivado_b1');
  end if;
  select * into c from luna_privada.b1_consentimientos where id = p_consent for update;
  if c.id is null then return jsonb_build_object('ok', false, 'motivo', 'sin_consentimiento'); end if;
  select * into s from luna_privada.b1_solicitudes where id = c.solicitud;
  v_motivo := case
    when c.modo <> p_modo then 'modo_distinto'
    when c.oportunidad <> p_oportunidad then 'otra_oportunidad'
    when c.estado = 'consumido' then 'ya_consumido'
    when c.estado <> 'vigente' then 'permiso_' || c.estado
    when c.vence <= v_ahora then 'permiso_vencido'
    when s.compra_en is not null then 'compra_posterior'
    else luna_privada.b1_exclusion(c.empresa, c.telefono, c.respondido_en) end;
  if v_motivo is null and not c.es_prueba then
    select * into o from luna_privada.oportunidades_27 where id = c.oportunidad;
    if o.id is null or o.estado not in ('nuevo', 'evaluado', 'pendiente_aprobacion', 'aprobado', 'pospuesto') then
      v_motivo := 'oportunidad_cerrada';
    elsif coalesce((luna_privada.respuesta_posterior_283(o.empresa, o.telefono, o.chat, c.respondido_en)->>'hay')::boolean, false) then
      v_motivo := 'respuesta_posterior_al_permiso';
    end if;
  end if;
  if v_motivo is not null then
    if v_motivo = 'permiso_vencido' then
      update luna_privada.b1_consentimientos set estado = 'vencido' where id = c.id and estado = 'vigente';
    end if;
    return jsonb_build_object('ok', false, 'motivo', v_motivo);
  end if;
  update luna_privada.b1_consentimientos set estado = 'consumido', consumido_en = v_ahora where id = c.id and estado = 'vigente';
  return jsonb_build_object('ok', true, 'consentimiento', c.id, 'consumido_en', v_ahora);
end $$;

-- Vencimientos (los llama el programador del cierre).
create or replace function luna_privada.b1_vencer() returns jsonb
language plpgsql volatile set search_path = '' as $$
declare a int; b int; v_ahora timestamptz := luna_privada.ahora();
begin
  update luna_privada.b1_solicitudes set estado = 'vencida' where estado in ('propuesta', 'simulada', 'enviada') and vence <= v_ahora;
  get diagnostics a = row_count;
  update luna_privada.b1_consentimientos set estado = 'vencido' where estado = 'vigente' and vence <= v_ahora;
  get diagnostics b = row_count;
  return jsonb_build_object('solicitudes', a, 'consentimientos', b);
end $$;

-- ── 5. Cierre programado del piloto de caja (desde Supabase) ────────────
create or replace function luna_privada.cierre_piloto_283() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare k record; n int := 0; v_ahora timestamptz := luna_privada.ahora(); v jsonb;
begin
  for k in select * from luna_privada.piloto_caja_283 where estado in ('activo', 'pausado') and fin <= v_ahora for update loop
    update luna_privada.piloto_caja_283 set estado = 'finalizado', actualizado = v_ahora where empresa = k.empresa;
    insert into luna_privada.piloto_historial_283 (empresa, accion, motivo, datos, creado)
    values (k.empresa, 'finalizar', 'Cierre automático al cumplirse la duración configurada',
            jsonb_build_object('estado_antes', k.estado, 'fin', k.fin, 'origen', 'programador'), v_ahora);
    n := n + 1;
  end loop;
  v := luna_privada.b1_vencer();
  return jsonb_build_object('pilotos_cerrados', n, 'vencimientos', v);
end $$;

-- ── 6. Administrador: estado y simulador (solo datos de prueba) ─────────
create or replace function public.luna283b1_estado() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  t uuid := luna_privada.admin_27();
  cfg luna_privada.consentimiento_b1;
  v_prop int;
  v_motivos jsonb;
begin
  cfg := luna_privada.b1_cfg(t);
  with x as (select luna_privada.b1_puede_solicitar(o.id) m from luna_privada.oportunidades_27 o
              where o.empresa = t and o.momento_precio > luna_privada.ahora() - interval '7 days'),
       g as (select m, count(*) n from x group by m)
  select coalesce((select n from g where m is null), 0),
         coalesce((select jsonb_object_agg(m, n) from g where m is not null), '{}'::jsonb)
    into v_prop, v_motivos;
  return jsonb_build_object(
    'aviso', 'SIMULACIÓN — No se enviarán mensajes a clientes.',
    'banderas', jsonb_build_object('simulacion', coalesce(cfg.simulacion, false),
                                   'envio_real_solicitudes', coalesce(cfg.envio_real_solicitudes, false),
                                   'captura_real', coalesce(cfg.captura_real, false),
                                   'seguimiento_real', coalesce((select c.envio_real_autorizado from luna_privada.config_27 c where c.empresa = t), false)),
    'proveedor', jsonb_build_object(
       'nombre', 'Zernio',
       'botones', 'documentado: hasta 3 botones de respuesta, título ≤ 20, id ≤ 256 (Meta)',
       'webhook', 'documentado: interactiveType=button_reply, interactiveId = id del botón, quotedMessageId = context.id; firma HMAC; id de evento para duplicados',
       'ventana', 'solo dentro de las 24 h de atención (mensaje de sesión)',
       'estado', 'integración real NO activada: probado solo con proveedor ficticio'),
    'propuestas_ultimos_7_dias', v_prop,
    'motivos_no_propuesta', v_motivos,
    'real', (select jsonb_build_object(
        'solicitudes', count(*) filter (where s.modo = 'real'),
        'solicitudes_simuladas', count(*) filter (where s.modo = 'simulacion'))
        from luna_privada.b1_solicitudes s where s.empresa = t and not s.es_prueba),
    'consentimientos', (select jsonb_build_object(
        'positivos', count(*) filter (where c.opcion = 'si' and c.estado in ('vigente', 'consumido')),
        'negativos', count(*) filter (where c.estado = 'rechazado'),
        'yo_aviso', count(*) filter (where c.estado = 'yo_aviso'),
        'vencidos', count(*) filter (where c.estado = 'vencido'),
        'revocados', count(*) filter (where c.estado = 'revocado'),
        'suspendidos_revision', count(*) filter (where c.estado = 'suspendido'),
        'consumidos', count(*) filter (where c.estado = 'consumido'),
        'reales', count(*) filter (where c.modo = 'real'))
        from luna_privada.b1_consentimientos c where c.empresa = t and not c.es_prueba),
    'eventos', (select jsonb_build_object(
        'duplicados_evitados', coalesce(sum(e.repeticiones), 0) + count(*) filter (where e.resultado = 'duplicado'),
        'rechazados', count(*) filter (where e.resultado = 'rechazado'),
        'texto_libre', count(*) filter (where e.resultado = 'texto_libre'))
        from luna_privada.b1_eventos e where e.empresa = t and not e.es_prueba),
    'pruebas_del_simulador', (select jsonb_build_object('solicitudes', count(*)) from luna_privada.b1_solicitudes s
                               where s.empresa = t and s.es_prueba),
    'ultimos_eventos_prueba', coalesce((select jsonb_agg(jsonb_build_object('tipo', e.tipo, 'resultado', e.resultado, 'motivo', e.motivo,
                                         'procesado', e.procesado, 'repeticiones', e.repeticiones) order by e.procesado desc)
                                         from (select * from luna_privada.b1_eventos e where e.empresa = t and e.es_prueba
                                                order by e.procesado desc limit 15) e), '[]'::jsonb));
end $$;

create or replace function public.luna283b1_simulador(p_accion text, p jsonb default '{}') returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  t uuid := luna_privada.admin_27();
  s luna_privada.b1_solicitudes%rowtype;
  v_ahora timestamptz := luna_privada.ahora();
  v_ev jsonb;
  v_var text := coalesce(p->>'variante', 'normal');
  v_r jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended(t::text, 2831));
  if p_accion = 'crear' then
    -- Cliente y cotización FICTICIOS (teléfono 555, oportunidad inventada): nada real.
    return luna_privada.b1_crear_solicitud(jsonb_build_object('empresa', t, 'es_prueba', true, 'modo', 'simulacion',
             'oportunidad', gen_random_uuid(), 'telefono', '809555' || lpad((floor(random() * 10000))::int::text, 4, '0'),
             'cuenta', 'simulacion', 'producto', coalesce(nullif(p->>'producto', ''), 'Pieza de prueba')));
  elsif p_accion = 'limpiar' then
    delete from luna_privada.b1_solicitudes where empresa = t and es_prueba;
    delete from luna_privada.b1_eventos where empresa = t and es_prueba;
    return jsonb_build_object('ok', true);
  end if;
  select * into s from luna_privada.b1_solicitudes where id = (p->>'solicitud')::uuid and empresa = t and es_prueba;
  if not found then raise exception 'El simulador solo usa sus propias solicitudes de prueba' using errcode = '42501'; end if;
  if p_accion = 'vencer' then
    update luna_privada.b1_solicitudes set creada = least(creada, v_ahora - interval '2 hours'), vence = v_ahora - interval '1 hour' where id = s.id;
    update luna_privada.b1_consentimientos set vence = v_ahora - interval '1 second' where solicitud = s.id and vence is not null;
    return luna_privada.b1_vencer();
  elsif p_accion = 'compra' then
    update luna_privada.b1_solicitudes set compra_en = v_ahora where id = s.id;
    update luna_privada.b1_consentimientos set estado = 'suspendido', motivo_revocacion = 'compra_posterior', revocado_en = v_ahora
     where solicitud = s.id and estado = 'vigente';
    return jsonb_build_object('ok', true, 'efecto', 'compra registrada: el seguimiento se suspende');
  elsif p_accion = 'consumir' then
    return luna_privada.b1_consumir((select id from luna_privada.b1_consentimientos where solicitud = s.id), s.oportunidad, 'simulacion');
  end if;
  v_ev := jsonb_build_object('evento_id', coalesce(nullif(p->>'evento_id', ''), 'sim-ev-' || gen_random_uuid()),
            'modo', 'simulacion', 'es_prueba', true, 'empresa', t, 'cuenta', s.cuenta_proveedor, 'canal', s.canal,
            'telefono', s.telefono, 'chat', s.chat, 'quoted_message_id', s.mensaje_proveedor_id, 'recibido', v_ahora);
  if p_accion = 'boton' then
    v_ev := v_ev || jsonb_build_object('interactive_type', 'button_reply', 'interactive_id', p->>'ref', 'tipo', 'interactive');
  elsif p_accion = 'texto' then
    v_ev := v_ev || jsonb_build_object('texto', p->>'texto', 'tipo', coalesce(nullif(p->>'tipo', ''), 'text'));
  else
    raise exception 'Acción del simulador desconocida: %', p_accion;
  end if;
  if v_var = 'otra_conversacion' then v_ev := v_ev || jsonb_build_object('quoted_message_id', 'sim-msg-otra');
  elsif v_var = 'otro_cliente' then v_ev := v_ev || jsonb_build_object('telefono', '8095559999');
  elsif v_var = 'otro_canal' then v_ev := v_ev || jsonb_build_object('canal', 'instagram');
  elsif v_var = 'fuera_de_orden' then v_ev := v_ev || jsonb_build_object('recibido', s.creada - interval '1 minute');
  end if;
  v_r := luna_privada.b1_procesar_evento(v_ev);
  return v_r || jsonb_build_object('evento_id', v_ev->>'evento_id');
end $$;

create or replace function luna_privada.resumen_piloto_283_html(dia date) returns text
language plpgsql stable security invoker set search_path = '' as $f$
declare
  e constant uuid := '00000000-0000-0000-0000-000000000001';
  d1 timestamptz := dia::timestamp at time zone 'America/Santo_Domingo';
  d2 timestamptz := (dia + 1)::timestamp at time zone 'America/Santo_Domingo';
  pl jsonb := luna_privada.piloto_283(e);
  m jsonb;
  ac jsonb;
  v_resp int;
  v_cierre boolean;
  v_html text;
begin
  select count(*) into v_resp from luna_privada.oportunidades_27 o
   where o.empresa = e and o.evaluado_en >= d1 and o.evaluado_en < d2
     and o.motivo in ('respuesta_posterior', 'contacto_posterior', 'negociando');
  v_html := format('<p><b>Respuestas posteriores (2.8.3-B)</b>: %s cotizaciones con respuesta del cliente después del precio: seguimiento suspendido (revisión humana).</p>', v_resp);
  v_html := v_html || format('<p><b>Consentimiento por botones (2.8.3-B.1)</b>: SIMULACIÓN — no se envían mensajes a clientes. Solicitudes reales: %s · permisos reales: %s · captura real: apagada.</p>',
    (select count(*) from luna_privada.b1_solicitudes s where s.empresa = e and s.modo = 'real'),
    (select count(*) from luna_privada.b1_consentimientos c where c.empresa = e and c.modo = 'real'));
  if not coalesce((pl->>'existe')::boolean, false) or pl->>'estado' = 'configurado' then
    return v_html || '<h4>Resultados del piloto de caja</h4><p>El piloto de caja no está activo.</p>';
  end if;
  m := luna_privada.metricas_piloto_283(e, d1, d2);
  v_cierre := (pl->>'fin')::timestamptz >= d1 and (pl->>'fin')::timestamptz < d2;
  v_html := v_html || format('<h4>Resultados del piloto de caja (día %s de %s · %s)</h4>
    <p>Participantes activos: %s · Búsquedas: %s (%s con resultado) · Ventas vinculadas: <b>%s</b> (%s completas, %s parciales, %s otra pieza, %s cantidad desconocida) · Monto vinculado RD$ %s (no es ingreso generado por Luna) · Clientes identificados: %s · Seguimientos potencialmente evitados: %s · Errores de caja: %s · Vínculos pendientes: %s.</p>',
    pl->>'dia', pl->>'dias', pl->>'estado', pl->>'participantes',
    m->>'busquedas', m->>'busquedas_con_coincidencias', m->>'ventas_vinculadas', m->>'compras_completas',
    m->>'compras_parciales', m->>'compras_diferentes', m->>'cantidades_desconocidas', m->>'monto_vinculado',
    m->>'clientes_identificados', m->>'seguimientos_potencialmente_evitados', m->>'vinculos_fallidos', m->>'vinculos_pendientes');
  v_html := v_html || format('<p>Días restantes: %s · Cajeros que usaron la función: %s · Selecciones: %s · Cancelaciones: %s · Duplicados evitados: %s · Búsqueda promedio: %s ms · Vinculación promedio: %s s · Origen de las cotizaciones vinculadas: Luna %s, vendedor en MotoFlow %s, vendedor desde el teléfono %s · <b>Ventas recuperadas por seguimiento real: 0</b> (los seguimientos reales están desactivados; una venta vinculada no es ingreso generado por Luna).</p>',
    coalesce(pl->>'dias_restantes', '—'), m->>'cajeros_que_usaron', m->>'seleccionadas', m->>'selecciones_canceladas',
    m->>'duplicados_evitados', coalesce(m->>'tiempo_busqueda_ms', '—'), coalesce(m->>'tiempo_vinculacion_s', '—'),
    m->'por_cotizador'->>'luna', m->'por_cotizador'->>'vendedor_panel', m->'por_cotizador'->>'vendedor_telefono');
  if (m->>'vinculos_fallidos')::int > 0 then
    v_html := v_html || format('<p style="color:#b91c1c"><b>Incidencia técnica</b>: %s fallos de vinculación registrados (quedan pendientes de reintento; no se creó ninguna venta).</p>', m->>'vinculos_fallidos');
  end if;
  if (m->>'busquedas')::int = 0 and (m->>'ventas_vinculadas')::int = 0 then
    v_html := v_html || '<p>Sin uso del piloto en el día: no hubo búsquedas ni vínculos. Esto es ausencia de uso, no un fallo técnico.</p>';
  end if;
  if (pl->>'participantes')::int = 0 then
    v_html := v_html || '<p style="color:#b45309"><b>Oportunidad de mejora</b>: el piloto no tiene participantes: nadie puede usarlo.</p>';
  elsif (m->>'busquedas')::int > 0 and (m->>'busquedas_con_coincidencias')::int = 0 then
    v_html := v_html || '<p style="color:#b45309"><b>Oportunidad de mejora</b>: hubo búsquedas sin ningún resultado: revisar si los clientes llegan con otro teléfono.</p>';
  end if;
  if v_cierre then
    ac := luna_privada.metricas_piloto_283(e, (pl->>'inicio')::timestamptz, (pl->>'fin')::timestamptz);
    v_html := v_html || format('<h4>Cierre del piloto: acumulado de %s días</h4>
      <p>Búsquedas %s · Selecciones %s · Ventas vinculadas %s (%s %% de las ventas de los participantes; %s %% de las de contado) · Completas %s · Parciales %s · Fallos %s · Anulados %s · Monto vinculado RD$ %s.</p>
      <p><b>Recomendación técnica</b>: %s</p>',
      pl->>'dias', ac->>'busquedas', ac->>'seleccionadas', ac->>'ventas_vinculadas',
      coalesce(ac->>'pct_ventas_vinculadas', '—'), coalesce(ac->>'pct_contado_identificadas', '—'),
      ac->>'compras_completas', ac->>'compras_parciales', ac->>'vinculos_fallidos', ac->>'vinculos_anulados', ac->>'monto_vinculado',
      case when (ac->>'ventas_vinculadas')::int = 0 then 'sin vínculos en el período: no hay evidencia para ampliar; revisar adopción con el cajero antes de prorrogar.'
           when (ac->>'vinculos_fallidos')::int > (ac->>'ventas_vinculadas')::int then 'más fallos que vínculos: corregir antes de continuar.'
           else 'el flujo funcionó sin incidentes financieros; continuar requiere nueva decisión del propietario (prórroga explícita).' end);
  end if;
  return v_html;
exception when others then
  return format('<p style="color:#b91c1c"><b>Piloto de caja: sección no disponible</b>: %s (%s).</p>', left(sqlerrm, 200), sqlstate);
end $f$;

-- ── 7. Permisos ─────────────────────────────────────────────────────────
revoke all on function luna_privada.b1_cfg(uuid), luna_privada.b1_nueva_ref(), luna_privada.b1_hash(text),
  luna_privada.b1_exclusion(uuid, text, timestamptz), luna_privada.b1_puede_solicitar(uuid, timestamptz),
  luna_privada.b1_crear_solicitud(jsonb), luna_privada.b1_aplicar_texto(uuid, text, text, text, text, timestamptz, uuid, boolean),
  luna_privada.b1_procesar_evento(jsonb), luna_privada.b1_consumir(uuid, uuid, text), luna_privada.b1_vencer(),
  luna_privada.cierre_piloto_283() from public, anon, authenticated;
revoke all on function public.luna283b1_estado(), public.luna283b1_simulador(text, jsonb) from public, anon;
grant execute on function public.luna283b1_estado(), public.luna283b1_simulador(text, jsonb) to authenticated;
revoke all on luna_privada.consentimiento_b1, luna_privada.b1_solicitudes, luna_privada.b1_botones,
  luna_privada.b1_eventos, luna_privada.b1_consentimientos from public, anon, authenticated;

-- ── 8. Programador: cierre del piloto y vencimientos cada hora ──────────
do $c$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    -- cron.schedule con el mismo nombre reemplaza (no duplica).
    perform cron.schedule('luna-283-cierre-piloto', '7 * * * *', 'select luna_privada.cierre_piloto_283()');
  end if;
end $c$;

-- ── 9. Verificación: nada real encendido ────────────────────────────────
do $v$
begin
  if exists (select 1 from luna_privada.consentimiento_b1 where envio_real_solicitudes or captura_real) then
    raise exception 'Algo real quedó encendido';
  end if;
  if exists (select 1 from luna_privada.consentimiento_b1 where simulacion and empresa <> '00000000-0000-0000-0000-000000000001') then
    raise exception 'La simulación de botones quedó fuera de Morla';
  end if;
  if exists (select 1 from luna_privada.config_27 where modo <> 'simulacion' or envio_real_autorizado or consentimiento_auto) then
    raise exception 'El seguimiento no está en simulación';
  end if;
end $v$;

commit;
SELECT public.registrar_migracion('luna_consentimiento_283b1.sql');
