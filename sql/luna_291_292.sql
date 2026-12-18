-- ============================================================
-- Luna 2.9.1 + 2.9.2 — conocimiento comercial por empresa (PREPARADA, NO APLICADA)
-- ------------------------------------------------------------
-- 1. luna_diccionario: sinónimos, alias, correcciones y nombres regionales de
--    CADA empresa (nunca globales), con confianza, fuente, estado y aprobación.
-- 2. luna_diccionario_historial: cada alta, cambio o desactivación queda escrita.
-- 3. luna_aprendizaje: correcciones del administrador desde el laboratorio. Son
--    PROPUESTAS: nada entra al diccionario sin que una persona la apruebe
--    (luna29_revisar). Una corrección no se vuelve regla universal: queda en su
--    empresa y en su ámbito. canal = 'foto' se reserva para la etapa 3.0
--    (memoria visual) para no tener dos sistemas de aprendizaje.
-- 4. luna_estado_comercial: estado estructurado por conversación con versión
--    (compare-and-set) para la modalidad 3. Nada la usa todavía.
-- 5. luna29_config: modo por empresa. La modalidad real NO existe en el CHECK:
--    activarla exige otra migración con autorización expresa.
--
-- No toca inventario, precios, facturas, conversaciones ni las protecciones de
-- 2.8.3-B.3.1. Orden de publicación: este SQL → web del laboratorio.
-- Reversión: sql/luna_291_292_revertir.sql
-- ============================================================
begin;

-- ── Quién administra la empresa activa ────────────────────────────────────
create or replace function public.luna29_es_admin()
returns boolean language sql stable security definer set search_path = public as $f$
  select auth.uid() is not null and public.get_user_tenant() is not null and (
    exists (select 1 from public.profiles p where p.id = auth.uid() and p.tenant_id = public.get_user_tenant() and p.role in ('owner', 'admin'))
    or exists (select 1 from public.usuarios_empresas ue where ue.user_id = auth.uid() and ue.tenant_id = public.get_user_tenant() and ue.rol in ('owner', 'admin')))
$f$;

create or replace function public.luna29_es_miembro()
returns boolean language sql stable security definer set search_path = public as $f$
  select auth.uid() is not null and public.get_user_tenant() is not null and (
    exists (select 1 from public.profiles p where p.id = auth.uid() and p.tenant_id = public.get_user_tenant())
    or exists (select 1 from public.usuarios_empresas ue where ue.user_id = auth.uid() and ue.tenant_id = public.get_user_tenant()))
$f$;

-- ── 1. Diccionario por empresa ────────────────────────────────────────────
create table if not exists public.luna_diccionario (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  expresion text not null check (length(btrim(expresion)) between 2 and 80),
  expresion_norm text not null,
  interpretacion text not null check (length(btrim(interpretacion)) between 1 and 120),
  ambito text not null check (ambito in ('texto', 'marca', 'modelo', 'pieza', 'posicion', 'lado', 'color')),
  tipo text not null check (tipo in ('sinonimo', 'alias', 'correccion', 'regional', 'equivalencia')),
  confianza numeric(3,2) not null default 0.90 check (confianza > 0 and confianza <= 1),
  ambiguo boolean not null default false,
  fuente text not null default 'administrador' check (fuente in ('administrador', 'aprendizaje', 'codex', 'importado')),
  estado text not null default 'propuesta' check (estado in ('propuesta', 'aprobada', 'rechazada', 'desactivada')),
  producto_id uuid null,
  aprendizaje_id uuid null,
  creado_por uuid null default auth.uid(),
  aprobado_por uuid null,
  aprobado_en timestamptz null,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  constraint luna_diccionario_aprobacion check (estado <> 'aprobada' or (aprobado_por is not null and aprobado_en is not null))
);
create unique index if not exists luna_diccionario_vigente_uq
  on public.luna_diccionario (tenant_id, expresion_norm, ambito) where estado in ('propuesta', 'aprobada');
create index if not exists luna_diccionario_tenant_idx on public.luna_diccionario (tenant_id, estado);

create or replace function public.luna29_diccionario_norma()
returns trigger language plpgsql set search_path = public as $f$
begin
  new.expresion_norm := lower(btrim(regexp_replace(translate(lower(new.expresion),
    'áéíóúüñàèìòùäëïöâêîôûç', 'aeiouunaeiouaeioaeiouc'), '\s+', ' ', 'g')));
  new.actualizado_en := now();
  if tg_op = 'UPDATE' and (new.tenant_id is distinct from old.tenant_id or new.creado_por is distinct from old.creado_por) then
    raise exception 'luna29: la empresa y el autor de una entrada no cambian';
  end if;
  return new;
end $f$;
drop trigger if exists luna_diccionario_norma on public.luna_diccionario;
create trigger luna_diccionario_norma before insert or update on public.luna_diccionario
  for each row execute function public.luna29_diccionario_norma();

-- ── 2. Historial ──────────────────────────────────────────────────────────
create table if not exists public.luna_diccionario_historial (
  id bigserial primary key,
  diccionario_id uuid not null,
  tenant_id uuid not null,
  accion text not null check (accion in ('alta', 'cambio', 'baja')),
  antes jsonb null,
  despues jsonb null,
  por uuid null default auth.uid(),
  en timestamptz not null default now()
);
create index if not exists luna_diccionario_historial_idx on public.luna_diccionario_historial (tenant_id, diccionario_id, en);

create or replace function public.luna29_diccionario_historial()
returns trigger language plpgsql security definer set search_path = public as $f$
begin
  insert into public.luna_diccionario_historial (diccionario_id, tenant_id, accion, antes, despues)
  values (coalesce(new.id, old.id), coalesce(new.tenant_id, old.tenant_id),
          case tg_op when 'INSERT' then 'alta' when 'UPDATE' then 'cambio' else 'baja' end,
          case when tg_op <> 'INSERT' then to_jsonb(old) end, case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $f$;
drop trigger if exists luna_diccionario_historial on public.luna_diccionario;
create trigger luna_diccionario_historial after insert or update or delete on public.luna_diccionario
  for each row execute function public.luna29_diccionario_historial();

-- ── 3. Propuestas de aprendizaje ──────────────────────────────────────────
create table if not exists public.luna_aprendizaje (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  canal text not null default 'texto' check (canal in ('texto', 'foto')),
  tipo_correccion text not null check (tipo_correccion in ('producto_correcto', 'producto_incorrecto', 'elegir_otro_producto',
    'corregir_modelo', 'agregar_sinonimo', 'corregir_interpretacion', 'confirmar_equivalencia', 'solicitar_revision', 'descartar_sugerencia')),
  expresion_original text not null check (length(btrim(expresion_original)) between 1 and 300),
  interpretacion_corregida text null check (interpretacion_corregida is null or length(interpretacion_corregida) <= 200),
  ambito text null check (ambito is null or ambito in ('texto', 'marca', 'modelo', 'pieza', 'posicion', 'lado', 'color')),
  producto_id uuid null,
  producto_codigo text null check (producto_codigo is null or length(producto_codigo) <= 60),
  sesion text null check (sesion is null or length(sesion) <= 80),
  evidencia jsonb not null default '{}'::jsonb check (pg_column_size(evidencia) < 8000),
  estado text not null default 'pendiente' check (estado in ('pendiente', 'aprobada', 'rechazada')),
  creado_por uuid not null default auth.uid(),
  creado_en timestamptz not null default now(),
  revisado_por uuid null,
  revisado_en timestamptz null,
  nota_revision text null check (nota_revision is null or length(nota_revision) <= 300),
  constraint luna_aprendizaje_revision check (estado = 'pendiente' or (revisado_por is not null and revisado_en is not null))
);
create index if not exists luna_aprendizaje_tenant_idx on public.luna_aprendizaje (tenant_id, estado, creado_en);

-- ── 4. Estado comercial por conversación (modalidad 3, sin uso todavía) ───
create table if not exists public.luna_estado_comercial (
  conversation_id uuid primary key,
  tenant_id uuid not null,
  estado jsonb not null check (pg_column_size(estado) < 64000),
  version integer not null check (version >= 1),
  motor text not null check (length(motor) <= 40),
  actualizado_en timestamptz not null default now()
);

-- ── 5. Configuración: la modalidad real no existe todavía ─────────────────
create table if not exists public.luna29_config (
  tenant_id uuid primary key,
  modo text not null default 'simulacion' check (modo in ('apagado', 'simulacion')),
  actualizado_por uuid null default auth.uid(),
  actualizado_en timestamptz not null default now()
);

-- ── Seguridad: lectura por empresa activa, escritura solo por funciones ───
alter table public.luna_diccionario enable row level security;
alter table public.luna_diccionario_historial enable row level security;
alter table public.luna_aprendizaje enable row level security;
alter table public.luna_estado_comercial enable row level security;
alter table public.luna29_config enable row level security;
revoke all on public.luna_diccionario, public.luna_diccionario_historial, public.luna_aprendizaje,
  public.luna_estado_comercial, public.luna29_config from public, anon, authenticated;
grant select on public.luna_diccionario, public.luna_diccionario_historial, public.luna_aprendizaje, public.luna29_config to authenticated;
revoke all on sequence public.luna_diccionario_historial_id_seq from public, anon, authenticated;

drop policy if exists luna_diccionario_leer on public.luna_diccionario;
create policy luna_diccionario_leer on public.luna_diccionario for select to authenticated
  using (tenant_id = public.get_user_tenant() and public.luna29_es_miembro());
drop policy if exists luna_diccionario_historial_leer on public.luna_diccionario_historial;
create policy luna_diccionario_historial_leer on public.luna_diccionario_historial for select to authenticated
  using (tenant_id = public.get_user_tenant() and public.luna29_es_admin());
drop policy if exists luna_aprendizaje_leer on public.luna_aprendizaje;
create policy luna_aprendizaje_leer on public.luna_aprendizaje for select to authenticated
  using (tenant_id = public.get_user_tenant() and public.luna29_es_admin());
drop policy if exists luna29_config_leer on public.luna29_config;
create policy luna29_config_leer on public.luna29_config for select to authenticated
  using (tenant_id = public.get_user_tenant() and public.luna29_es_miembro());
-- luna_estado_comercial: sin política para authenticated (solo service_role por función).

-- ── Funciones ─────────────────────────────────────────────────────────────
/** Propone una corrección desde el laboratorio. Nunca aprueba sola. */
create or replace function public.luna29_proponer(p_tipo text, p_expresion text, p_interpretacion text default null,
  p_ambito text default null, p_producto_codigo text default null, p_sesion text default null, p_evidencia jsonb default '{}'::jsonb)
returns uuid language plpgsql security definer set search_path = public as $f$
declare v_tenant uuid := public.get_user_tenant(); v_prod uuid; v_id uuid; v_pend int;
begin
  if not public.luna29_es_admin() then raise exception 'luna29: solo el dueño o un administrador de la empresa activa' using errcode = '42501'; end if;
  select count(*) into v_pend from public.luna_aprendizaje where tenant_id = v_tenant and estado = 'pendiente';
  if v_pend >= 500 then raise exception 'luna29: hay demasiadas propuestas pendientes; revisa las anteriores'; end if;
  if p_producto_codigo is not null then
    select p.id into v_prod from public.productos p where p.tenant_id = v_tenant and p.codigo = p_producto_codigo order by p.id limit 1;
    if v_prod is null then raise exception 'luna29: ese código no es de la empresa activa'; end if;
  end if;
  insert into public.luna_aprendizaje (tenant_id, tipo_correccion, expresion_original, interpretacion_corregida, ambito,
    producto_id, producto_codigo, sesion, evidencia)
  values (v_tenant, p_tipo, btrim(p_expresion), nullif(btrim(coalesce(p_interpretacion, '')), ''), p_ambito,
    v_prod, p_producto_codigo, p_sesion, coalesce(p_evidencia, '{}'::jsonb))
  returning id into v_id;
  return v_id;
end $f$;

/** Una persona aprueba o rechaza. Al aprobar un sinónimo/modelo/interpretación/equivalencia
    se crea la entrada del diccionario SOLO para esta empresa. */
create or replace function public.luna29_revisar(p_id uuid, p_aprobar boolean, p_nota text default null)
returns jsonb language plpgsql security definer set search_path = public as $f$
declare v_tenant uuid := public.get_user_tenant(); r public.luna_aprendizaje; v_dic uuid; v_ambito text; v_tipo text;
begin
  if not public.luna29_es_admin() then raise exception 'luna29: solo el dueño o un administrador de la empresa activa' using errcode = '42501'; end if;
  select * into r from public.luna_aprendizaje where id = p_id and tenant_id = v_tenant for update;
  if not found then raise exception 'luna29: propuesta no encontrada en la empresa activa'; end if;
  if r.estado <> 'pendiente' then raise exception 'luna29: la propuesta ya fue revisada (%)', r.estado; end if;
  update public.luna_aprendizaje set estado = case when p_aprobar then 'aprobada' else 'rechazada' end,
    revisado_por = auth.uid(), revisado_en = now(), nota_revision = p_nota where id = p_id;
  if p_aprobar and r.tipo_correccion in ('agregar_sinonimo', 'corregir_modelo', 'corregir_interpretacion', 'confirmar_equivalencia') then
    if r.interpretacion_corregida is null then raise exception 'luna29: falta la interpretación corregida'; end if;
    v_ambito := coalesce(r.ambito, case r.tipo_correccion when 'corregir_modelo' then 'modelo' else 'pieza' end);
    v_tipo := case r.tipo_correccion when 'agregar_sinonimo' then 'sinonimo' when 'corregir_modelo' then 'alias'
      when 'confirmar_equivalencia' then 'equivalencia' else 'correccion' end;
    insert into public.luna_diccionario (tenant_id, expresion, interpretacion, ambito, tipo, confianza, fuente, estado,
      producto_id, aprendizaje_id, creado_por, aprobado_por, aprobado_en)
    values (v_tenant, r.expresion_original, r.interpretacion_corregida, v_ambito, v_tipo, 0.90, 'aprendizaje', 'aprobada',
      r.producto_id, r.id, r.creado_por, auth.uid(), now())
    returning id into v_dic;
  end if;
  return jsonb_build_object('ok', true, 'estado', case when p_aprobar then 'aprobada' else 'rechazada' end, 'diccionario_id', v_dic);
exception when unique_violation then
  raise exception 'luna29: ya hay una entrada vigente para esa expresión en ese ámbito; desactívala antes';
end $f$;

/** Desactiva una entrada (no se borra: queda en el historial). */
create or replace function public.luna29_desactivar(p_id uuid)
returns boolean language plpgsql security definer set search_path = public as $f$
begin
  if not public.luna29_es_admin() then raise exception 'luna29: solo el dueño o un administrador de la empresa activa' using errcode = '42501'; end if;
  update public.luna_diccionario set estado = 'desactivada' where id = p_id and tenant_id = public.get_user_tenant() and estado <> 'desactivada';
  return found;
end $f$;

/** Lo que usa el motor: solo lo aprobado de la empresa activa. */
create or replace function public.luna29_diccionario()
returns table (expresion text, interpretacion text, ambito text, tipo text, confianza numeric, ambiguo boolean, fuente text, estado text)
language sql stable security definer set search_path = public as $f$
  select d.expresion, d.interpretacion, d.ambito, d.tipo, d.confianza, d.ambiguo, d.fuente, d.estado
    from public.luna_diccionario d
   where public.luna29_es_miembro() and d.tenant_id = public.get_user_tenant() and d.estado = 'aprobada'
   order by d.ambito, d.expresion_norm
$f$;

/** Guarda el estado de una conversación si nadie lo cambió entre medio (compare-and-set). */
create or replace function public.luna29_guardar_estado(p_conversation uuid, p_tenant uuid, p_estado jsonb, p_version_esperada integer, p_motor text)
returns jsonb language plpgsql security definer set search_path = public as $f$
declare v_actual integer; v_tenant uuid;
begin
  select version, tenant_id into v_actual, v_tenant from public.luna_estado_comercial where conversation_id = p_conversation for update;
  if found and v_tenant <> p_tenant then return jsonb_build_object('ok', false, 'motivo', 'otra_empresa'); end if;
  if coalesce(v_actual, 0) <> p_version_esperada then
    return jsonb_build_object('ok', false, 'motivo', 'version_en_conflicto', 'version_actual', coalesce(v_actual, 0));
  end if;
  insert into public.luna_estado_comercial (conversation_id, tenant_id, estado, version, motor)
  values (p_conversation, p_tenant, p_estado, p_version_esperada + 1, p_motor)
  on conflict (conversation_id) do update set estado = excluded.estado, version = excluded.version, motor = excluded.motor, actualizado_en = now();
  return jsonb_build_object('ok', true, 'version', p_version_esperada + 1);
end $f$;

revoke all on function public.luna29_es_admin(), public.luna29_es_miembro(), public.luna29_proponer(text, text, text, text, text, text, jsonb),
  public.luna29_revisar(uuid, boolean, text), public.luna29_desactivar(uuid), public.luna29_diccionario(),
  public.luna29_guardar_estado(uuid, uuid, jsonb, integer, text), public.luna29_diccionario_norma(), public.luna29_diccionario_historial()
  from public, anon, authenticated;
grant execute on function public.luna29_es_admin(), public.luna29_es_miembro(), public.luna29_proponer(text, text, text, text, text, text, jsonb),
  public.luna29_revisar(uuid, boolean, text), public.luna29_desactivar(uuid), public.luna29_diccionario() to authenticated;
grant execute on function public.luna29_guardar_estado(uuid, uuid, jsonb, integer, text) to service_role;

-- ── Pruebas mínimas al aplicar (no escriben datos) ────────────────────────
do $p$
begin
  if exists (select 1 from pg_policies where tablename = 'luna_estado_comercial') then raise exception 'luna29: estado comercial no debe tener políticas para usuarios'; end if;
  if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'luna29\_%') <> 9 then
    raise exception 'luna29: se esperaban 9 funciones';
  end if;
  begin
    insert into public.luna29_config (tenant_id, modo, actualizado_por) values ('00000000-0000-0000-0000-00000000ffff', 'real', null);
    raise exception 'luna29: el modo real no debía aceptarse';
  exception when check_violation then null;
  end;
end $p$;

commit;
SELECT public.registrar_migracion('luna_291_292.sql');
