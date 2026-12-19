-- ============================================================
-- Luna 2.9.2.2 — BORRADOR (NO APLICADO EN PRODUCCIÓN)
-- Memoria persistente de COMPROMISOS COMERCIALES, decisiones auditables y
-- configuración por empresa de la arquitectura GPT-6 Luna + herramientas.
-- ------------------------------------------------------------
-- Requiere sql/luna_291_292.sql (luna29_es_admin, luna29_es_miembro), que TAMPOCO
-- está aplicado. Probado solo en PostgreSQL aislado (scripts/luna2922/probar-sql.mjs).
--
-- Por qué una tabla nueva: public.compromisos ya existe y es de PAGOS de la empresa
-- (monto, forma_pago); public.promesas_clientes no se vincula con la conversación ni
-- guarda hora, evidencia ni versión. Se enlaza con ella (promesa_cliente_id) si se usa.
--
-- Reglas en la base:
--  · Idempotencia: (tenant_id, idempotencia) único → el mismo mensaje no crea dos.
--  · Concurrencia: cambiar_estado exige la versión que se leyó (optimista).
--  · Eventos fuera de orden: un compromiso más viejo que el abierto del mismo tipo
--    entra como «sustituido» (no pisa al más nuevo).
--  · Nada se marca «cumplido» por fecha. Lo vencido pide revisión.
--  · Sin datos personales: la evidencia se enmascara (cédula, teléfono, correo).
--  · Retención: las decisiones se purgan a los N días (luna2922_purgar).
-- Reversión: sql/luna_2922_compromisos_borrador_revertir.sql
-- ============================================================
begin;

create table if not exists public.luna_compromisos_comerciales (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  conversation_id uuid not null,
  cliente_id uuid null,                       -- solo si la conversación está vinculada (verificado)
  canal text null,
  tipo_compromiso text not null check (tipo_compromiso in ('despacho','enviar_recibo','enviar_factura','enviar_cotizacion','consultar_suplidor','averiguar',
    'avisar_llegada','llamar','reserva','pieza_pendiente','llegada_mercancia','retiro','intencion_compra')),
  clase text not null check (clase in ('promesa_vendedor','solicitud_cliente','intencion_cliente','estimacion_llegada','reserva_sistema','historica','pendiente_verificar')),
  descripcion text not null check (length(descripcion) <= 300),
  responsable_tipo text not null check (responsable_tipo in ('vendedor','luna','tienda','cliente')),
  responsable_usuario_id uuid null,
  fuente_mensaje_id text null,
  fecha_compromiso timestamptz not null,      -- fecha ORIGINAL del mensaje
  fecha_prevista date null,
  hora_prevista time null,
  zona_horaria text not null default 'America/Santo_Domingo',
  fecha_aproximada boolean not null default false,
  hora_inferida boolean not null default false,
  certeza text not null default 'sin_fecha' check (certeza in ('exacta','aproximada','ambigua','sin_fecha')),
  condicion text null check (condicion is null or length(condicion) <= 120),
  estado text not null check (estado in ('detectado','propuesto','confirmado','pendiente','en_proceso','proximo_a_vencer','vencido','cumplido','cancelado','sustituido','en_disputa','pendiente_verificacion')),
  prioridad text not null default 'media' check (prioridad in ('baja','media','alta')),
  confianza numeric(3,2) not null default 0.5 check (confianza between 0 and 1),
  origen text not null default 'detectado' check (origen in ('detectado','confirmado_por_persona')),
  requiere_revision boolean not null default false,
  producto_id uuid null, cotizacion_id uuid null, pedido_id uuid null, factura_id uuid null, despacho_id uuid null,
  promesa_cliente_id uuid null,
  evidencia jsonb not null default '{}'::jsonb check (pg_column_size(evidencia) < 4000),
  idempotencia text not null,
  sustituye_a uuid null references public.luna_compromisos_comerciales(id) on delete set null,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  cumplido_en timestamptz null, cancelado_en timestamptz null,
  motivo_cierre text null check (motivo_cierre is null or length(motivo_cierre) <= 300),
  version integer not null default 1 check (version >= 1),
  unique (tenant_id, idempotencia)
);
create index if not exists luna_compromisos_abiertos on public.luna_compromisos_comerciales (tenant_id, estado, fecha_prevista)
  where estado in ('detectado','propuesto','confirmado','pendiente','en_proceso','proximo_a_vencer','vencido','pendiente_verificacion','en_disputa');
create index if not exists luna_compromisos_conversacion on public.luna_compromisos_comerciales (tenant_id, conversation_id, creado_en desc);

create table if not exists public.luna_compromisos_historial (
  id bigserial primary key,
  tenant_id uuid not null,
  compromiso_id uuid not null references public.luna_compromisos_comerciales(id) on delete cascade,
  version integer not null,
  de text null, a text not null,
  motivo text null check (motivo is null or length(motivo) <= 300),
  por text not null,                           -- 'detector' | 'reloj' | uuid de la persona
  en timestamptz not null default now()
);
create index if not exists luna_compromisos_historial_c on public.luna_compromisos_historial (compromiso_id, version);

-- Decisiones auditables (panel «Ver decisiones de Luna»). Sin textos de clientes completos.
create table if not exists public.luna_decisiones (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  conversation_id uuid not null,
  mensaje_id text not null,
  version_orquestador text not null, version_prompt text not null, version_motor text not null, modelo text not null,
  intencion text null, accion text not null check (accion in ('responder','cotizar','cotizar_parcial','aclarar','derivar','omitir')),
  herramientas jsonb not null default '[]'::jsonb, supervisor jsonb not null default '{}'::jsonb,
  resumen_interno text null check (resumen_interno is null or length(resumen_interno) <= 1200),
  tokens_entrada integer null, tokens_salida integer null, costo_usd numeric(10,6) null, ms integer null,
  creado_en timestamptz not null default now(),
  unique (tenant_id, mensaje_id)
);
create index if not exists luna_decisiones_conv on public.luna_decisiones (tenant_id, conversation_id, creado_en desc);

-- Configuración por empresa (0 desactivado · 1 laboratorio · 2 sombra · 3 asistencia · 4 automático controlado).
create table if not exists public.luna2922_config (
  tenant_id uuid primary key,
  modo smallint not null default 0 check (modo between 0 and 4),
  pausado boolean not null default false,
  automatico_autorizado_por uuid null, automatico_autorizado_en timestamptz null,
  presupuesto_usd_dia numeric(8,4) not null default 0.50 check (presupuesto_usd_dia >= 0 and presupuesto_usd_dia <= 50),
  canales text[] not null default '{}'::text[],
  intenciones_auto text[] not null default '{}'::text[],
  version_prompt text not null default 'luna-prompt-2922.1',
  actualizado_por uuid null default auth.uid(), actualizado_en timestamptz not null default now(),
  constraint luna2922_config_automatico check (modo < 4 or automatico_autorizado_por is not null)
);

alter table public.luna_compromisos_comerciales enable row level security;
alter table public.luna_compromisos_historial enable row level security;
alter table public.luna_decisiones enable row level security;
alter table public.luna2922_config enable row level security;
revoke all on public.luna_compromisos_comerciales, public.luna_compromisos_historial, public.luna_decisiones, public.luna2922_config from public, anon, authenticated;
grant select on public.luna_compromisos_comerciales, public.luna_compromisos_historial, public.luna_decisiones, public.luna2922_config to authenticated;
revoke all on sequence public.luna_compromisos_historial_id_seq from public, anon, authenticated;

drop policy if exists luna_compromisos_leer on public.luna_compromisos_comerciales;
create policy luna_compromisos_leer on public.luna_compromisos_comerciales for select to authenticated using (tenant_id = public.get_user_tenant() and public.luna29_es_miembro());
drop policy if exists luna_compromisos_historial_leer on public.luna_compromisos_historial;
create policy luna_compromisos_historial_leer on public.luna_compromisos_historial for select to authenticated using (tenant_id = public.get_user_tenant() and public.luna29_es_miembro());
drop policy if exists luna_decisiones_leer on public.luna_decisiones;
create policy luna_decisiones_leer on public.luna_decisiones for select to authenticated using (tenant_id = public.get_user_tenant() and public.luna29_es_admin());
drop policy if exists luna2922_config_leer on public.luna2922_config;
create policy luna2922_config_leer on public.luna2922_config for select to authenticated using (tenant_id = public.get_user_tenant() and public.luna29_es_miembro());

-- ── Datos personales fuera de la evidencia ───────────────────────────────
create or replace function public.luna2922_sin_datos_personales(t text)
returns text language sql immutable set search_path = public as $f$
  select regexp_replace(regexp_replace(regexp_replace(coalesce(t, ''),
    '\m\d{3}-?\d{7}-?\d\M', '[cédula]', 'g'),
    '\m(\+?1[ -]?)?(809|829|849)[ -]?\d{3}[ -]?\d{4}\M', '[teléfono]', 'g'),
    '[[:alnum:]._+-]+@[[:alnum:]-]+\.[[:alnum:].]+', '[correo]', 'g')
$f$;

-- ── Registrar (solo el servidor). Idempotente; fuera de orden → sustituido. ──
create or replace function public.luna2922_registrar_compromiso(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $f$
declare v_id uuid; v_abierto_id uuid; v_abierto_fecha timestamptz; v_estado text; v_fecha timestamptz;
begin
  if p->>'tenant_id' is null or p->>'conversation_id' is null or coalesce(p->>'idempotencia', '') = '' then raise exception 'empresa, conversación e idempotencia obligatorias'; end if;
  select id into v_id from public.luna_compromisos_comerciales where tenant_id = (p->>'tenant_id')::uuid and idempotencia = p->>'idempotencia';
  if found then return jsonb_build_object('ok', true, 'id', v_id, 'duplicado', true); end if;
  v_fecha := coalesce((p->>'fecha_compromiso')::timestamptz, now());
  v_estado := coalesce(p->>'estado', 'pendiente');
  if v_estado = 'cumplido' then raise exception 'un compromiso no se registra ya cumplido'; end if;
  select id, fecha_compromiso into v_abierto_id, v_abierto_fecha from public.luna_compromisos_comerciales
   where tenant_id = (p->>'tenant_id')::uuid and conversation_id = (p->>'conversation_id')::uuid and tipo_compromiso = p->>'tipo_compromiso'
     and clase = coalesce(p->>'clase', 'promesa_vendedor')
     and estado in ('detectado','propuesto','confirmado','pendiente','en_proceso','proximo_a_vencer','vencido','pendiente_verificacion')
   order by fecha_compromiso desc limit 1 for update;
  if v_abierto_id is not null and v_abierto_fecha > v_fecha then v_estado := 'sustituido'; end if;  -- llegó tarde: no pisa al más nuevo
  insert into public.luna_compromisos_comerciales (tenant_id, conversation_id, cliente_id, canal, tipo_compromiso, clase, descripcion, responsable_tipo,
    fuente_mensaje_id, fecha_compromiso, fecha_prevista, hora_prevista, zona_horaria, fecha_aproximada, hora_inferida, certeza, condicion, estado, prioridad,
    confianza, evidencia, idempotencia)
  values ((p->>'tenant_id')::uuid, (p->>'conversation_id')::uuid, nullif(p->>'cliente_id', '')::uuid, p->>'canal', p->>'tipo_compromiso', coalesce(p->>'clase', 'promesa_vendedor'),
    left(public.luna2922_sin_datos_personales(p->>'descripcion'), 300), coalesce(p->>'responsable_tipo', 'vendedor'), p->>'fuente_mensaje_id', v_fecha,
    nullif(p->>'fecha_prevista', '')::date, nullif(p->>'hora_prevista', '')::time, coalesce(p->>'zona_horaria', 'America/Santo_Domingo'),
    coalesce((p->>'fecha_aproximada')::boolean, false), coalesce((p->>'hora_inferida')::boolean, false), coalesce(p->>'certeza', 'sin_fecha'), left(p->>'condicion', 120),
    v_estado, coalesce(p->>'prioridad', 'media'), coalesce((p->>'confianza')::numeric, 0.5),
    jsonb_build_object('mensaje_id', p->'evidencia'->>'mensaje_id', 'quien', p->'evidencia'->>'quien', 'fragmento', left(public.luna2922_sin_datos_personales(p->'evidencia'->>'fragmento'), 200)),
    p->>'idempotencia')
  returning id into v_id;
  insert into public.luna_compromisos_historial (tenant_id, compromiso_id, version, de, a, motivo, por) values ((p->>'tenant_id')::uuid, v_id, 1, null, v_estado, 'detectado', 'detector');
  if v_estado <> 'sustituido' and v_abierto_id is not null then
    update public.luna_compromisos_comerciales set estado = 'sustituido', version = version + 1, actualizado_en = now(), motivo_cierre = 'reemplazado por ' || v_id, sustituye_a = null
     where id = v_abierto_id;
    insert into public.luna_compromisos_historial (tenant_id, compromiso_id, version, de, a, motivo, por)
      select tenant_id, id, version, 'pendiente', 'sustituido', 'reemplazado por ' || v_id, 'detector' from public.luna_compromisos_comerciales where id = v_abierto_id;
  end if;
  return jsonb_build_object('ok', true, 'id', v_id, 'estado', v_estado);
end $f$;

-- ── Cambiar estado (personas de la empresa activa). Concurrencia optimista. ──
create or replace function public.luna2922_cambiar_estado(p_id uuid, p_estado text, p_version integer, p_motivo text default null)
returns jsonb language plpgsql security definer set search_path = public as $f$
declare v_tenant uuid := public.get_user_tenant(); v_c record; n int;
begin
  if not public.luna29_es_miembro() then raise exception 'no pertenece a la empresa activa'; end if;
  if p_estado not in ('confirmado','en_proceso','cumplido','pendiente_verificacion','cancelado','en_disputa') then raise exception 'estado no permitido'; end if;
  if p_estado in ('cancelado','en_disputa') and not public.luna29_es_admin() then raise exception 'solo un administrador puede cancelar o poner en disputa'; end if;
  select * into v_c from public.luna_compromisos_comerciales where id = p_id and tenant_id = v_tenant;
  if not found then raise exception 'compromiso no encontrado'; end if;
  update public.luna_compromisos_comerciales set estado = p_estado, version = version + 1, actualizado_en = now(),
    origen = case when p_estado = 'confirmado' then 'confirmado_por_persona' else origen end,
    responsable_usuario_id = coalesce(responsable_usuario_id, case when p_estado in ('confirmado','en_proceso') then auth.uid() end),
    requiere_revision = case when p_estado in ('cumplido','cancelado') then false else requiere_revision end,
    cumplido_en = case when p_estado = 'cumplido' then now() else cumplido_en end,
    cancelado_en = case when p_estado = 'cancelado' then now() else cancelado_en end,
    motivo_cierre = case when p_estado in ('cumplido','cancelado') then left(p_motivo, 300) else motivo_cierre end
   where id = p_id and tenant_id = v_tenant and version = p_version;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'version_desactualizada: otra persona lo cambió; vuelve a cargarlo'; end if;
  insert into public.luna_compromisos_historial (tenant_id, compromiso_id, version, de, a, motivo, por) values (v_tenant, p_id, p_version + 1, v_c.estado, p_estado, left(p_motivo, 300), auth.uid()::text);
  return jsonb_build_object('ok', true, 'version', p_version + 1);
end $f$;

-- ── Reloj (solo el servidor): vence lo pasado. Nunca «cumplido». ──
create or replace function public.luna2922_vencer(p_tenant uuid, p_ahora timestamptz default now())
returns integer language plpgsql security definer set search_path = public as $f$
declare n int;
begin
  with v as (
    update public.luna_compromisos_comerciales c set estado = 'vencido', requiere_revision = true, prioridad = 'alta', version = version + 1, actualizado_en = p_ahora
     where c.tenant_id = p_tenant and c.estado in ('pendiente','confirmado','en_proceso','proximo_a_vencer') and c.fecha_prevista is not null
       and ((c.fecha_prevista + coalesce(c.hora_prevista, time '23:59')) at time zone c.zona_horaria) + interval '90 minutes' < p_ahora
    returning c.id, c.tenant_id, c.version)
  insert into public.luna_compromisos_historial (tenant_id, compromiso_id, version, de, a, motivo, por)
    select tenant_id, id, version, 'pendiente', 'vencido', 'pasó la fecha prevista sin evidencia: requiere revisión', 'reloj' from v;
  get diagnostics n = row_count;
  return n;
end $f$;

-- ── Decisión auditable (solo el servidor), idempotente por mensaje. ──
create or replace function public.luna2922_guardar_decision(p jsonb)
returns boolean language plpgsql security definer set search_path = public as $f$
declare n int;
begin
  insert into public.luna_decisiones (tenant_id, conversation_id, mensaje_id, version_orquestador, version_prompt, version_motor, modelo, intencion, accion,
    herramientas, supervisor, resumen_interno, tokens_entrada, tokens_salida, costo_usd, ms)
  values ((p->>'tenant_id')::uuid, (p->>'conversation_id')::uuid, p->>'mensaje_id', p->>'version_orquestador', p->>'version_prompt', p->>'version_motor', p->>'modelo',
    p->>'intencion', p->>'accion', coalesce(p->'herramientas', '[]'), coalesce(p->'supervisor', '{}'), left(public.luna2922_sin_datos_personales(p->>'resumen_interno'), 1200),
    (p->>'tokens_entrada')::int, (p->>'tokens_salida')::int, (p->>'costo_usd')::numeric, (p->>'ms')::int)
  on conflict (tenant_id, mensaje_id) do nothing;
  get diagnostics n = row_count;
  return n = 1;
end $f$;

-- ── Retención (solo el servidor). ──
create or replace function public.luna2922_purgar(p_dias integer default 180)
returns integer language plpgsql security definer set search_path = public as $f$
declare n int;
begin
  if p_dias < 30 then raise exception 'la retención mínima es de 30 días'; end if;
  delete from public.luna_decisiones where creado_en < now() - make_interval(days => p_dias);
  get diagnostics n = row_count;
  return n;
end $f$;

-- ── Configuración (administrador de la empresa activa). El modo 4 no se pide desde la web. ──
create or replace function public.luna2922_cambiar_modo(p_modo smallint)
returns jsonb language plpgsql security definer set search_path = public as $f$
declare v_tenant uuid := public.get_user_tenant(); v_auto uuid;
begin
  if not public.luna29_es_admin() then raise exception 'solo un administrador de la empresa puede cambiar el modo'; end if;
  if p_modo is null or p_modo not between 0 and 4 then raise exception 'modo inválido'; end if;
  select automatico_autorizado_por into v_auto from public.luna2922_config where tenant_id = v_tenant;
  if p_modo = 4 and v_auto is null then raise exception 'el modo automático requiere autorización expresa registrada'; end if;
  insert into public.luna2922_config (tenant_id, modo, actualizado_por, actualizado_en) values (v_tenant, p_modo, auth.uid(), now())
  on conflict (tenant_id) do update set modo = excluded.modo, actualizado_por = auth.uid(), actualizado_en = now();
  return jsonb_build_object('ok', true, 'modo', p_modo);
end $f$;

create or replace function public.luna2922_pausar(p_pausado boolean)
returns jsonb language plpgsql security definer set search_path = public as $f$
declare v_tenant uuid := public.get_user_tenant();
begin
  if not public.luna29_es_admin() then raise exception 'solo un administrador de la empresa puede pausar'; end if;
  insert into public.luna2922_config (tenant_id, pausado, actualizado_por, actualizado_en) values (v_tenant, coalesce(p_pausado, true), auth.uid(), now())
  on conflict (tenant_id) do update set pausado = coalesce(p_pausado, true), actualizado_por = auth.uid(), actualizado_en = now();
  return jsonb_build_object('ok', true, 'pausado', coalesce(p_pausado, true));
end $f$;

revoke all on function public.luna2922_registrar_compromiso(jsonb), public.luna2922_cambiar_estado(uuid, text, integer, text), public.luna2922_vencer(uuid, timestamptz),
  public.luna2922_guardar_decision(jsonb), public.luna2922_purgar(integer), public.luna2922_cambiar_modo(smallint), public.luna2922_pausar(boolean) from public, anon, authenticated;
grant execute on function public.luna2922_cambiar_estado(uuid, text, integer, text), public.luna2922_cambiar_modo(smallint), public.luna2922_pausar(boolean) to authenticated;
grant execute on function public.luna2922_registrar_compromiso(jsonb), public.luna2922_vencer(uuid, timestamptz), public.luna2922_guardar_decision(jsonb), public.luna2922_purgar(integer) to service_role;

commit;
SELECT public.registrar_migracion('luna_2922_compromisos_borrador.sql');
