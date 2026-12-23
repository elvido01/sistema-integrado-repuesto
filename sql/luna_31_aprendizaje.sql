-- Luna 3.1 — Centro de Aprendizaje Comercial Supervisado.
--
-- Luna detecta lo que no sabe (preguntas), una PERSONA (dueño o administrador) enseña y aprueba, y el motor usa
-- solo lo APROBADO de SU empresa. Nada se aprende solo, nada cambia instrucciones de sistema, nada guarda precios ni
-- existencias (se leen del inventario en cada turno), nada sale de conversaciones privadas.
--
--   luna_conocimiento.conocimientos     expresion | moto | familia | asociacion | politica  (versionado)
--   luna_conocimiento.versiones         foto de cada cambio (quién, cuándo, por qué) → revertir
--   luna_conocimiento.preguntas         «Luna me pregunta» (desde el motor, vendedores, casos prácticos)
--   luna_conocimiento.compatibilidades  producto × modelo (compatible, con condición, no compatible, pendiente…)
--   luna_conocimiento.imagenes          bandeja de fotos comerciales (almacén privado luna-referencias)
--   luna_conocimiento.utilizaciones     qué conocimiento usó Luna y en qué decisión
--   luna_conocimiento.conflictos        dos conocimientos que se contradicen (se bloquean hasta revisar)
-- Correcciones del administrador: luna_prod.retro (2.9.2.5), ya existente.
-- Recuperación en producción: luna_prod.config.conocimiento_activo (APAGADO al instalar).
-- Revertir: sql/luna_31_aprendizaje_revertir.sql
create schema if not exists luna_conocimiento;
revoke all on schema luna_conocimiento from public, anon, authenticated;
grant usage on schema luna_conocimiento to service_role;

alter table luna_prod.config add column if not exists conocimiento_activo boolean not null default false;

-- ── 1. Tablas ─────────────────────────────────────────────────────────────
create table if not exists luna_conocimiento.conocimientos (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  tipo text not null check (tipo in ('expresion', 'moto', 'familia', 'asociacion', 'politica')),
  grupo text not null,              -- de qué trata (para contradicciones): «expresion:guardafango|pieza»
  clave text not null,              -- grupo + contenido (para duplicados)
  datos jsonb not null,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'en_revision', 'aprobada', 'rechazada', 'en_conflicto', 'desactivada', 'obsoleta')),
  version int not null default 1,
  fuente text not null default 'administrador' check (fuente in ('administrador', 'vendedor', 'luna', 'caso_practico')),
  pregunta_id uuid,
  nota text check (nota is null or length(nota) <= 400),
  motivo text check (motivo is null or length(motivo) <= 300),
  creado_por uuid, creado_en timestamptz not null default now(),
  aprobado_por uuid, aprobado_en timestamptz,
  actualizado_por uuid, actualizado_en timestamptz not null default now(),
  revisar_en timestamptz, caduca_en timestamptz,
  constraint conocimientos_aprobacion check (estado <> 'aprobada' or (aprobado_por is not null and aprobado_en is not null)),
  constraint conocimientos_sin_precios check (not (datos ?| array['precio', 'precios', 'existencia', 'existencias', 'stock', 'costo']))
);
create unique index if not exists conocimientos_clave_uq on luna_conocimiento.conocimientos (tenant_id, clave)
  where estado in ('pendiente', 'en_revision', 'aprobada', 'en_conflicto');
create index if not exists conocimientos_vigentes_idx on luna_conocimiento.conocimientos (tenant_id, estado, tipo);
create index if not exists conocimientos_grupo_idx on luna_conocimiento.conocimientos (tenant_id, grupo);

create table if not exists luna_conocimiento.versiones (
  id bigserial primary key,
  conocimiento_id uuid not null references luna_conocimiento.conocimientos(id) on delete cascade,
  tenant_id uuid not null, version int not null, tipo text not null, datos jsonb not null, estado text not null,
  cambiado_por uuid, cambiado_en timestamptz not null default now(), motivo text
);
create index if not exists versiones_conocimiento_idx on luna_conocimiento.versiones (conocimiento_id, version);

create table if not exists luna_conocimiento.preguntas (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'en_revision', 'respondida', 'aprobada', 'rechazada', 'en_conflicto', 'desactivada', 'obsoleta', 'descartada', 'mas_informacion')),
  tipo text not null check (tipo in ('varios_candidatos', 'producto_no_encontrado', 'compatibilidad', 'moto', 'foto', 'vendedor', 'derivacion', 'caso_practico', 'sinonimo')),
  pregunta text not null check (length(pregunta) between 5 and 500),
  pieza text, concepto text, moto jsonb, candidatos jsonb not null default '[]'::jsonb, busquedas jsonb not null default '[]'::jsonb,
  motivo text, confianza numeric(3,2), tipo_conocimiento text,
  origen text not null default 'motor' check (origen in ('motor', 'vendedor', 'caso_practico', 'aprendizaje')),
  aprendizaje_id bigint, decision_id uuid, conversation_id uuid, message_id uuid, imagen_id uuid,
  huella text not null, veces int not null default 1,
  respuesta jsonb, respondida_por uuid, respondida_en timestamptz, conocimiento_ids uuid[] not null default '{}',
  creado_en timestamptz not null default now(), actualizado_en timestamptz not null default now(),
  unique (tenant_id, huella)
);
create index if not exists preguntas_estado_idx on luna_conocimiento.preguntas (tenant_id, estado, tipo, actualizado_en desc);

create table if not exists luna_conocimiento.compatibilidades (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  producto_id uuid, codigo text not null check (length(codigo) between 1 and 40),
  marca text, modelo text not null check (length(modelo) between 1 and 60), modelo_id uuid, variante text,
  anio_desde int check (anio_desde is null or anio_desde between 1950 and 2100), anio_hasta int check (anio_hasta is null or anio_hasta between 1950 and 2100),
  relacion text not null check (relacion in ('compatible', 'compatible_condicion', 'segun_anio', 'segun_version', 'segun_medida', 'requiere_adaptacion', 'no_compatible', 'pendiente')),
  condicion text check (condicion is null or length(condicion) <= 200), observacion text check (observacion is null or length(observacion) <= 300),
  fuente text not null default 'administrador' check (fuente in ('administrador', 'vendedor', 'luna', 'caso_practico')),
  evidencia text check (evidencia is null or length(evidencia) <= 300), critica boolean not null default false,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'aprobada', 'rechazada', 'en_conflicto', 'desactivada', 'obsoleta')),
  version int not null default 1, pregunta_id uuid,
  responsable uuid, validado_en timestamptz, creado_por uuid, creado_en timestamptz not null default now(), actualizado_en timestamptz not null default now(),
  constraint compat_validacion check (estado <> 'aprobada' or (responsable is not null and validado_en is not null)),
  -- Frenos, dirección, suspensión, ruedas: no se confirma sin evidencia escrita.
  constraint compat_critica_evidencia check (not (critica and estado = 'aprobada' and relacion <> 'no_compatible' and coalesce(btrim(evidencia), '') = ''))
);
create unique index if not exists compat_uq on luna_conocimiento.compatibilidades (tenant_id, codigo, lower(modelo), coalesce(lower(variante), ''), coalesce(anio_desde, 0), relacion)
  where estado in ('pendiente', 'aprobada', 'en_conflicto');
create index if not exists compat_vigentes_idx on luna_conocimiento.compatibilidades (tenant_id, estado);

create table if not exists luna_conocimiento.imagenes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'referencia', 'rechazada', 'eliminada')),
  message_id uuid not null, conversation_id uuid not null, aprendizaje_id bigint,
  clase text, propuesta jsonb not null default '{}'::jsonb, motivo text,
  ruta text,                         -- almacén privado luna-referencias (nunca público)
  producto_id uuid, codigo text, pieza text, moto jsonb, recortada boolean not null default false,
  revisado_por uuid, revisado_en timestamptz, creado_en timestamptz not null default now(),
  unique (tenant_id, message_id)
);

create table if not exists luna_conocimiento.utilizaciones (
  id bigserial primary key,
  tenant_id uuid not null, conocimiento_id uuid not null, decision_id uuid, conversation_id uuid,
  modo text, accion text, creado_en timestamptz not null default now(),
  unique (decision_id, conocimiento_id)
);
create index if not exists utilizaciones_idx on luna_conocimiento.utilizaciones (tenant_id, conocimiento_id, creado_en desc);

create table if not exists luna_conocimiento.conflictos (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  tipo text not null check (tipo in ('conocimiento', 'compatibilidad', 'inventario')),
  a_id uuid not null, b_id uuid, detalle jsonb not null default '{}'::jsonb,
  estado text not null default 'abierto' check (estado in ('abierto', 'resuelto')),
  creado_en timestamptz not null default now(), resuelto_por uuid, resuelto_en timestamptz
);
create unique index if not exists conflictos_abiertos_uq on luna_conocimiento.conflictos (tenant_id, tipo, a_id, coalesce(b_id, '00000000-0000-0000-0000-000000000000'::uuid)) where estado = 'abierto';

alter table luna_conocimiento.conocimientos enable row level security;
alter table luna_conocimiento.versiones enable row level security;
alter table luna_conocimiento.preguntas enable row level security;
alter table luna_conocimiento.compatibilidades enable row level security;
alter table luna_conocimiento.imagenes enable row level security;
alter table luna_conocimiento.utilizaciones enable row level security;
alter table luna_conocimiento.conflictos enable row level security;
revoke all on all tables in schema luna_conocimiento from public, anon, authenticated;
revoke all on all sequences in schema luna_conocimiento from public, anon, authenticated;

-- Almacén privado de referencias visuales (nadie lo lee directo: URLs firmadas de 10 min desde luna-aprendizaje).
insert into storage.buckets (id, name, public) values ('luna-referencias', 'luna-referencias', false) on conflict (id) do update set public = false;

-- ── 2. Ayudantes internos ────────────────────────────────────────────────
create or replace function luna_conocimiento._norm(x text) returns text language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(regexp_replace(translate(lower(coalesce(x, '')), 'áéíóúüñàèìòùäëïöâêîôû', 'aeiouunaeiouaeioaeiou'), '[^a-z0-9 ]', ' ', 'g'), '\s+', ' ', 'g'))
$$;

-- Dueño o administrador de SU empresa, y la empresa tiene el Centro (solo las que tienen motor Luna configurado).
create or replace function luna_conocimiento._admin() returns uuid language plpgsql stable security definer set search_path = '' as $$
declare t uuid := public.get_user_tenant(); u uuid := auth.uid();
begin
  if u is null or t is null then raise exception 'Sin permiso' using errcode = '42501'; end if;
  if not (exists (select 1 from public.profiles where id = u and tenant_id = t and role in ('owner', 'admin'))
       or exists (select 1 from public.usuarios_empresas where user_id = u and tenant_id = t and rol in ('owner', 'admin'))) then
    raise exception 'Solo el dueño o un administrador' using errcode = '42501';
  end if;
  if not exists (select 1 from luna_prod.config where tenant_id = t) then raise exception 'El Centro de Aprendizaje no está habilitado en esta empresa' using errcode = '42501'; end if;
  return t;
end $$;

-- Conversación privada (lista privada, personal, interno, solo humano): nunca entra al aprendizaje.
create or replace function luna_conocimiento._privada(c uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select c is null or coalesce(public._ia_conversacion_excluida(c), false) or coalesce(public._luna_contacto_estado(c)->>'modo', '') in ('personal', 'interno', 'solo_humano')
$$;

-- Limpia una lista de palabras (sin órdenes, enlaces ni símbolos).
create or replace function luna_conocimiento._palabras(j jsonb, maximo int default 12) returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(distinct w), '[]'::jsonb) from (
    select left(luna_conocimiento._norm(x), 60) w from jsonb_array_elements_text(case when jsonb_typeof(j) = 'array' then j else '[]'::jsonb end) x limit maximo
  ) s where w <> ''
$$;

-- Valida y normaliza los datos de un conocimiento; devuelve (datos, grupo, clave). Rechaza precios y texto libre peligroso.
create or replace function luna_conocimiento._validar(p_tipo text, d jsonb, out datos jsonb, out grupo text, out clave text)
language plpgsql immutable set search_path = '' as $$
declare r text; amb text; con text;
begin
  if d is null or jsonb_typeof(d) <> 'object' then raise exception 'Datos inválidos'; end if;
  if d ?| array['precio', 'precios', 'existencia', 'existencias', 'stock', 'costo'] then raise exception 'Un conocimiento no guarda precios ni existencias (se leen del inventario en cada consulta)'; end if;
  if p_tipo = 'expresion' then
    r := coalesce(d->>'relacion', 'sinonimo_exacto');
    if r not in ('sinonimo_exacto', 'nombre_alternativo', 'error_escritura', 'coloquial', 'componente_relacionado', 'conjunto_completo', 'variante', 'compatibilidad') then raise exception 'Relación inválida'; end if;
    amb := coalesce(d->>'ambito', 'pieza');
    if amb not in ('texto', 'marca', 'modelo', 'pieza', 'posicion', 'lado', 'color') then raise exception 'Ámbito inválido'; end if;
    datos := jsonb_build_object('expresion', left(luna_conocimiento._norm(d->>'expresion'), 60), 'interpretacion', left(luna_conocimiento._norm(d->>'interpretacion'), 60),
      'relacion', r, 'ambito', amb, 'categoria', left(luna_conocimiento._norm(d->>'categoria'), 40), 'producto_codigo', left(regexp_replace(coalesce(d->>'producto_codigo', ''), '[^A-Za-z0-9-]', '', 'g'), 30));
    if length(datos->>'expresion') < 2 or length(datos->>'interpretacion') < 1 or datos->>'expresion' = datos->>'interpretacion' then raise exception 'La expresión y su significado deben ser distintos y no vacíos'; end if;
    grupo := 'expresion:' || (datos->>'expresion') || '|' || amb;
    clave := grupo || '|' || r || '|' || (datos->>'interpretacion');
  elsif p_tipo = 'moto' then
    datos := jsonb_build_object('marca', left(luna_conocimiento._norm(d->>'marca'), 30), 'modelo', left(luna_conocimiento._norm(d->>'modelo'), 40),
      'modelo_id', case when coalesce(d->>'modelo_id', '') ~ '^[0-9a-f-]{36}$' then d->>'modelo_id' end,
      'familia', left(luna_conocimiento._norm(d->>'familia'), 40), 'variante', left(luna_conocimiento._norm(d->>'variante'), 40),
      'cc', case when coalesce(d->>'cc', '') ~ '^\d{2,4}$' then (d->>'cc')::int end,
      'anio_desde', case when coalesce(d->>'anio_desde', '') ~ '^\d{4}$' then (d->>'anio_desde')::int end, 'anio_hasta', case when coalesce(d->>'anio_hasta', '') ~ '^\d{4}$' then (d->>'anio_hasta')::int end,
      'codigo_fabricante', left(regexp_replace(coalesce(d->>'codigo_fabricante', ''), '[^A-Za-z0-9 -]', '', 'g'), 30), 'nombre_comercial', left(luna_conocimiento._norm(d->>'nombre_comercial'), 50),
      'alias', luna_conocimiento._palabras(d->'alias'), 'errores', luna_conocimiento._palabras(d->'errores'), 'relacionados', luna_conocimiento._palabras(d->'relacionados'));
    if length(datos->>'modelo') < 2 then raise exception 'Falta el modelo'; end if;
    grupo := 'moto:' || (datos->>'modelo'); clave := grupo;
  elsif p_tipo in ('familia', 'asociacion') then
    con := left(replace(luna_conocimiento._norm(d->>'concepto'), ' ', '_'), 30);
    if con = '' then raise exception 'Falta la pieza (concepto)'; end if;
    datos := jsonb_build_object('concepto', con, 'exigir', luna_conocimiento._palabras(d->'exigir', 4), 'expresiones', luna_conocimiento._palabras(d->'expresiones'),
      'modelos', luna_conocimiento._palabras(d->'modelos', 20), 'nombre', left(coalesce(d->>'nombre', ''), 80));
    if p_tipo = 'familia' then
      datos := datos || jsonb_build_object('buscar', luna_conocimiento._palabras(d->'buscar', 6),
        'regla', case when d->>'regla' in ('preguntar_variante', 'ofrecer_ambas', 'solo_buscar') then d->>'regla' else 'solo_buscar' end,
        'variantes', luna_conocimiento._palabras(d->'variantes', 6));
      if jsonb_array_length(datos->'buscar') = 0 and jsonb_array_length(datos->'exigir') = 0 then raise exception 'Indica qué buscar o qué palabra debe decir la pieza'; end if;
    else
      datos := datos || jsonb_build_object('productos', (select coalesce(jsonb_agg(jsonb_build_object('codigo', left(regexp_replace(p->>'codigo', '[^A-Za-z0-9-]', '', 'g'), 30),
          'producto_id', case when coalesce(p->>'producto_id', '') ~ '^[0-9a-f-]{36}$' then p->>'producto_id' end, 'descripcion', left(coalesce(p->>'descripcion', ''), 90))), '[]'::jsonb)
        from (select p from jsonb_array_elements(case when jsonb_typeof(d->'productos') = 'array' then d->'productos' else '[]'::jsonb end) p where coalesce(p->>'codigo', '') <> '' limit 6) x));
      if jsonb_array_length(datos->'productos') = 0 then raise exception 'Selecciona al menos un producto del inventario'; end if;
    end if;
    grupo := p_tipo || ':' || con || '|' || (datos->>'exigir') || '|' || (datos->>'modelos');
    clave := grupo || '|' || md5((datos - 'nombre')::text);
  elsif p_tipo = 'politica' then
    -- Política comercial aprobada: texto para personas. El motor NO la lee como instrucción.
    datos := jsonb_build_object('titulo', left(coalesce(d->>'titulo', ''), 80), 'texto', left(coalesce(d->>'texto', ''), 400));
    if length(btrim(datos->>'texto')) < 5 then raise exception 'Escribe la política'; end if;
    grupo := 'politica:' || md5(datos->>'titulo'); clave := grupo || '|' || md5(datos->>'texto');
  else raise exception 'Tipo inválido'; end if;
end $$;

-- Versión: cada alta o cambio de contenido/estado queda fotografiado.
create or replace function luna_conocimiento._versionar() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.datos is not distinct from old.datos and new.estado is not distinct from old.estado then return new; end if;
  if tg_op = 'UPDATE' and new.tenant_id is distinct from old.tenant_id then raise exception 'La empresa de un conocimiento no cambia'; end if;
  insert into luna_conocimiento.versiones (conocimiento_id, tenant_id, version, tipo, datos, estado, cambiado_por, motivo)
  values (new.id, new.tenant_id, new.version, new.tipo, new.datos, new.estado, coalesce(auth.uid(), new.actualizado_por, new.creado_por), new.motivo);
  return new;
end $$;
drop trigger if exists conocimientos_version on luna_conocimiento.conocimientos;
create trigger conocimientos_version after insert or update on luna_conocimiento.conocimientos for each row execute function luna_conocimiento._versionar();

-- Contradicciones: otro conocimiento APROBADO del mismo grupo con otro contenido → los dos quedan en conflicto.
create or replace function luna_conocimiento._revisar_conflicto(p_id uuid) returns boolean language plpgsql security definer set search_path = '' as $$
declare k record; o record; hay boolean := false;
begin
  select * into k from luna_conocimiento.conocimientos where id = p_id;
  if k.tipo not in ('expresion', 'moto') or k.estado <> 'aprobada' then return false; end if;
  for o in select * from luna_conocimiento.conocimientos where tenant_id = k.tenant_id and grupo = k.grupo and id <> k.id and estado in ('aprobada', 'en_conflicto') and clave <> k.clave loop
    -- Mismo grupo de expresión con otro significado (o una relación exacta contra una no exacta): contradicción.
    hay := true;
    update luna_conocimiento.conocimientos set estado = 'en_conflicto', motivo = 'contradice a otro conocimiento aprobado', actualizado_en = now() where id in (k.id, o.id);
    insert into luna_conocimiento.conflictos (tenant_id, tipo, a_id, b_id, detalle) values (k.tenant_id, 'conocimiento', k.id, o.id,
      jsonb_build_object('grupo', k.grupo, 'a', k.datos, 'b', o.datos)) on conflict do nothing;
  end loop;
  return hay;
end $$;

create or replace function luna_conocimiento._revisar_conflicto_compat(p_id uuid) returns boolean language plpgsql security definer set search_path = '' as $$
declare k record; o record; hay boolean := false;
begin
  select * into k from luna_conocimiento.compatibilidades where id = p_id;
  if k.estado <> 'aprobada' then return false; end if;
  for o in select * from luna_conocimiento.compatibilidades where tenant_id = k.tenant_id and codigo = k.codigo and lower(modelo) = lower(k.modelo)
      and coalesce(lower(variante), '') = coalesce(lower(k.variante), '') and id <> k.id and estado in ('aprobada', 'en_conflicto') and relacion <> k.relacion
      and (k.anio_desde is null or anio_hasta is null or anio_hasta >= k.anio_desde) and (k.anio_hasta is null or anio_desde is null or anio_desde <= k.anio_hasta) loop
    hay := true;
    update luna_conocimiento.compatibilidades set estado = 'en_conflicto', actualizado_en = now() where id in (k.id, o.id);
    insert into luna_conocimiento.conflictos (tenant_id, tipo, a_id, b_id, detalle) values (k.tenant_id, 'compatibilidad', k.id, o.id,
      jsonb_build_object('codigo', k.codigo, 'modelo', k.modelo, 'a', k.relacion, 'b', o.relacion)) on conflict do nothing;
  end loop;
  return hay;
end $$;

-- ── 3. Del motor a «Luna me pregunta» (automático, en la base: funciona con la PC apagada) ──
create or replace function luna_conocimiento._desde_aprendizaje() returns trigger language plpgsql security definer set search_path = '' as $$
declare d jsonb := coalesce(new.detalle, '{}'::jsonb); v_tipo_p text; v_texto text; v_huella text; v_pieza text := left(coalesce(d->>'pieza', ''), 80);
  v_moto text := coalesce(d->'moto'->>'texto', d->>'texto', ''); v_cands jsonb := coalesce(d->'candidatos', '[]'::jsonb); v_foto uuid;
begin
  if luna_conocimiento._privada(new.conversation_id) then return new; end if;
  if not exists (select 1 from luna_prod.config where tenant_id = new.tenant_id) then return new; end if;
  if new.tipo = 'foto_no_reconocida' then
    v_foto := case when coalesce(d->>'foto_message_id', '') ~ '^[0-9a-f-]{36}$' then (d->>'foto_message_id')::uuid else new.message_id end;
    if v_foto is null or coalesce(d->>'clase', 'repuesto') not in ('repuesto', 'moto_completa') then return new; end if;
    if not exists (select 1 from public.sales_messages where id = v_foto and conversation_id = new.conversation_id and message_type = 'image') then return new; end if;
    insert into luna_conocimiento.imagenes (tenant_id, message_id, conversation_id, aprendizaje_id, clase, propuesta, motivo, moto)
    values (new.tenant_id, v_foto, new.conversation_id, new.id, d->>'clase',
      jsonb_build_object('pieza', d->>'pieza', 'familia', d->>'familia', 'marca', d->>'marca', 'modelo', d->>'modelo', 'certeza', d->>'certeza'),
      case when d->>'clase' = 'moto_completa' then 'foto de una moto: ¿qué modelo es?' else 'no reconocí la pieza con suficiente certeza' end, d->'moto')
    on conflict (tenant_id, message_id) do nothing;
    return new;
  end if;
  v_tipo_p := case new.tipo when 'producto_no_encontrado' then 'producto_no_encontrado' when 'compatibilidad_pendiente' then 'compatibilidad'
    when 'varios_candidatos' then 'varios_candidatos' when 'modelo_desconocido' then 'moto' when 'derivacion_evitable' then 'derivacion' else null end;
  if v_tipo_p is null then return new; end if;
  v_texto := case v_tipo_p
    when 'varios_candidatos' then format('Encontré una consulta de %s%s. Hay %s productos posibles. ¿Cuál debería ofrecer primero, o debo preguntar al cliente cuál necesita?', lower(v_pieza), case when v_moto <> '' then ' para ' || v_moto else '' end, greatest(jsonb_array_length(v_cands), 2))
    when 'producto_no_encontrado' then format('No encontré %s%s en el inventario. ¿Existe con otro nombre, otro código, una equivalencia confirmada, o no lo trabajamos?', lower(v_pieza), case when v_moto <> '' then ' para ' || v_moto else '' end)
    when 'compatibilidad' then format('Encontré %s (%s) pero su compatibilidad%s no está verificada. ¿Es compatible?', lower(v_pieza), coalesce(d->>'codigo', 's/c'), case when v_moto <> '' then ' con ' || v_moto else '' end)
    when 'moto' then format('Un cliente mencionó «%s» y no está en el registro de modelos. ¿A qué modelo corresponde?', left(v_moto, 40))
    else format('Derivé una consulta%s que quizá podía resolver. ¿Qué me faltó saber?', case when v_moto <> '' then ' de ' || v_moto else '' end) end;
  v_huella := md5(v_tipo_p || '|' || luna_conocimiento._norm(coalesce(d->>'concepto', v_pieza)) || '|' || luna_conocimiento._norm(coalesce(d->'moto'->>'modelo', v_moto)) || '|' ||
    coalesce((select string_agg(x->>'codigo', ',' order by x->>'codigo') from jsonb_array_elements(case when v_tipo_p = 'varios_candidatos' then v_cands else '[]'::jsonb end) x), ''));
  insert into luna_conocimiento.preguntas (tenant_id, tipo, pregunta, pieza, concepto, moto, candidatos, busquedas, motivo, confianza, tipo_conocimiento, origen, aprendizaje_id, conversation_id, message_id, huella)
  values (new.tenant_id, v_tipo_p, left(v_texto, 500), nullif(v_pieza, ''), d->>'concepto', d->'moto', v_cands, coalesce(d->'busquedas', '[]'::jsonb),
    case v_tipo_p when 'varios_candidatos' then 'varios productos posibles para la misma pieza' when 'producto_no_encontrado' then 'ninguna búsqueda encontró la pieza'
      when 'compatibilidad' then 'el producto no tiene la moto en su lista de modelos' when 'moto' then 'modelo no registrado' else 'derivación que el motor pudo resolver' end,
    case v_tipo_p when 'varios_candidatos' then 0.5 when 'compatibilidad' then 0.4 else 0.2 end,
    case v_tipo_p when 'varios_candidatos' then 'familia' when 'producto_no_encontrado' then 'asociacion' when 'compatibilidad' then 'compatibilidad' when 'moto' then 'moto' else 'familia' end,
    'motor', new.id, new.conversation_id, new.message_id, v_huella)
  on conflict on constraint preguntas_tenant_id_huella_key do update set veces = luna_conocimiento.preguntas.veces + 1, actualizado_en = now(),
    estado = case when luna_conocimiento.preguntas.estado in ('descartada', 'obsoleta') then luna_conocimiento.preguntas.estado else luna_conocimiento.preguntas.estado end;
  return new;
end $$;
drop trigger if exists aprendizaje_a_preguntas on luna_prod.aprendizaje;
create trigger aprendizaje_a_preguntas after insert on luna_prod.aprendizaje for each row execute function luna_conocimiento._desde_aprendizaje();

-- Qué conocimiento usó Luna: cada línea de luna_prod.decisiones.busquedas trae sus ids ('conocimiento'). Sin texto.
create or replace function luna_conocimiento._uso_desde_decision() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if jsonb_typeof(new.busquedas) = 'array' then
    insert into luna_conocimiento.utilizaciones (tenant_id, conocimiento_id, decision_id, conversation_id, modo, accion)
    select distinct new.tenant_id, x.id, new.id, new.conversation_id, new.modo, new.accion from (
      select k.id from jsonb_array_elements(new.busquedas) b, jsonb_array_elements_text(case when jsonb_typeof(b->'conocimiento') = 'array' then b->'conocimiento' else '[]'::jsonb end) i
        join luna_conocimiento.conocimientos k on k.id::text = i and k.tenant_id = new.tenant_id
      union
      select c.id from jsonb_array_elements(new.busquedas) b, jsonb_array_elements_text(case when jsonb_typeof(b->'conocimiento') = 'array' then b->'conocimiento' else '[]'::jsonb end) i
        join luna_conocimiento.compatibilidades c on c.id::text = i and c.tenant_id = new.tenant_id) x
    on conflict do nothing;
  end if;
  return new;
end $$;
drop trigger if exists decisiones_conocimiento on luna_prod.decisiones;
create trigger decisiones_conocimiento after insert on luna_prod.decisiones for each row execute function luna_conocimiento._uso_desde_decision();

-- ── 4. Para el motor (service_role) ──────────────────────────────────────
create or replace function public.luna31_conocimiento_vigente(p_tenant uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'activo', coalesce((select conocimiento_activo from luna_prod.config where tenant_id = p_tenant), false),
    'conocimientos', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'tenant_id', tenant_id, 'tipo', tipo, 'version', version, 'estado', estado, 'datos', datos))
        from luna_conocimiento.conocimientos where tenant_id = p_tenant and estado = 'aprobada' and tipo <> 'politica' and (caduca_en is null or caduca_en > now())), '[]'::jsonb),
    'compatibilidades', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'producto_id', producto_id, 'codigo', codigo, 'modelo', modelo, 'variante', variante,
        'anio_desde', anio_desde, 'anio_hasta', anio_hasta, 'relacion', relacion, 'condicion', condicion, 'estado', estado))
        from luna_conocimiento.compatibilidades where tenant_id = p_tenant and estado = 'aprobada'), '[]'::jsonb))
$$;

-- Aprender de vendedores: el motor no encontró (o dudó) y una PERSONA cotizó después un producto real en la misma
-- conversación. Se propone la asociación; nada se aprende sin aprobación. Lo corre pg_cron cada hora.
create or replace function public.luna31_detectar_vendedores(p_horas int default 72) returns int language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0; v_huella text;
begin
  for r in
    select distinct on (a.id, p.id) a.id aprendizaje_id, a.tenant_id, a.conversation_id, a.message_id, a.detalle, a.tipo, p.id producto_id, p.codigo, btrim(p.descripcion) descripcion, m.id vendedor_msg
      from luna_prod.aprendizaje a
      join public.sales_messages m on m.conversation_id = a.conversation_id and m.sender_type = 'agent' and coalesce(m.raw_data->>'autor', '') <> 'agente'
        and m.created_at > a.creado_en and m.created_at < a.creado_en + interval '48 hours' and m.message_text ilike '%RD$%'
      join public.productos p on p.tenant_id = a.tenant_id and p.activo and length(btrim(p.descripcion)) >= 10
        and position(upper(btrim(p.descripcion)) in upper(m.message_text)) > 0
     where a.tipo in ('producto_no_encontrado', 'varios_candidatos', 'compatibilidad_pendiente') and a.creado_en > now() - make_interval(hours => p_horas)
       and exists (select 1 from luna_prod.config c where c.tenant_id = a.tenant_id)
       and not luna_conocimiento._privada(a.conversation_id)
  loop
    -- Si el vendedor ofreció uno de los que Luna ya tenía, no es una pieza que Luna no encontró: es una preferencia.
    v_huella := md5('vendedor|' || r.aprendizaje_id || '|' || r.codigo);
    insert into luna_conocimiento.preguntas (tenant_id, tipo, pregunta, pieza, concepto, moto, candidatos, busquedas, motivo, confianza, tipo_conocimiento, origen, aprendizaje_id, conversation_id, message_id, huella, respuesta)
    values (r.tenant_id, 'vendedor', left(format('Luna %s %s%s, pero un vendedor cotizó %s (%s). ¿Deseas enseñarle esta asociación? Confirma que es la pieza pedida y no una alternativa.',
        case when r.tipo = 'producto_no_encontrado' then 'no encontró' else 'dudó con' end, lower(coalesce(r.detalle->>'pieza', 'la pieza')),
        coalesce(' para ' || nullif(r.detalle->'moto'->>'texto', ''), ''), r.descripcion, r.codigo), 500),
      r.detalle->>'pieza', r.detalle->>'concepto', r.detalle->'moto',
      jsonb_build_array(jsonb_build_object('codigo', r.codigo, 'producto_id', r.producto_id, 'descripcion', left(r.descripcion, 90), 'motivo', 'cotizado por un vendedor')),
      coalesce(r.detalle->'busquedas', '[]'::jsonb), 'un vendedor resolvió lo que Luna no encontró', 0.6, 'asociacion', 'vendedor', r.aprendizaje_id, r.conversation_id, r.message_id, v_huella,
      jsonb_build_object('evidencia', jsonb_build_object('mensaje_vendedor', r.vendedor_msg, 'aprendizaje', r.aprendizaje_id)))
    on conflict on constraint preguntas_tenant_id_huella_key do nothing;
    if found then n := n + 1; end if;
  end loop;
  return n;
end $$;

-- ── 5. Pantallas (dueño o administrador; la empresa la pone la base) ────────
create or replace function public.luna31_panel() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare t uuid := luna_conocimiento._admin();
begin
  return jsonb_build_object('habilitado', true,
    'config', (select jsonb_build_object('conocimiento_activo', conocimiento_activo, 'motor', motor, 'porcentaje', porcentaje) from luna_prod.config where tenant_id = t),
    'preguntas_pendientes', (select count(*) from luna_conocimiento.preguntas where tenant_id = t and estado in ('pendiente', 'en_revision', 'mas_informacion')),
    'fotos_pendientes', (select count(*) from luna_conocimiento.imagenes where tenant_id = t and estado = 'pendiente'),
    'no_encontrados', (select count(*) from luna_conocimiento.preguntas where tenant_id = t and tipo = 'producto_no_encontrado' and estado in ('pendiente', 'en_revision')),
    'compat_pendientes', (select count(*) from luna_conocimiento.preguntas where tenant_id = t and tipo = 'compatibilidad' and estado in ('pendiente', 'en_revision'))
       + (select count(*) from luna_conocimiento.compatibilidades where tenant_id = t and estado = 'pendiente'),
    'vendedores', (select count(*) from luna_conocimiento.preguntas where tenant_id = t and tipo = 'vendedor' and estado in ('pendiente', 'en_revision')),
    'aprobados', (select count(*) from luna_conocimiento.conocimientos where tenant_id = t and estado = 'aprobada') + (select count(*) from luna_conocimiento.compatibilidades where tenant_id = t and estado = 'aprobada'),
    'pendientes_aprobar', (select count(*) from luna_conocimiento.conocimientos where tenant_id = t and estado in ('pendiente', 'en_revision')),
    'utilizados', (select count(distinct conocimiento_id) from luna_conocimiento.utilizaciones where tenant_id = t),
    'usos', (select count(*) from luna_conocimiento.utilizaciones where tenant_id = t),
    'usos_cotizacion', (select count(*) from luna_conocimiento.utilizaciones where tenant_id = t and accion in ('cotizar', 'cotizar_parcial')),
    'derivaciones_evitables', (select count(*) from luna_conocimiento.preguntas where tenant_id = t and tipo = 'derivacion' and estado in ('pendiente', 'en_revision')),
    'oportunidades', (select count(*) from luna_prod.aprendizaje a where a.tenant_id = t and a.estado = 'pendiente_revision' and a.tipo in ('producto_no_encontrado', 'derivacion_evitable', 'varios_candidatos')),
    'conflictos', (select count(*) from luna_conocimiento.conflictos where tenant_id = t and estado = 'abierto'),
    'rechazados', (select count(*) from luna_conocimiento.conocimientos where tenant_id = t and estado = 'rechazada'),
    'sinonimos', (select count(*) from luna_conocimiento.conocimientos where tenant_id = t and tipo = 'expresion' and estado = 'aprobada'),
    'fotos_identificadas', (select count(*) from luna_conocimiento.imagenes where tenant_id = t and estado = 'referencia'),
    'compat_verificadas', (select count(*) from luna_conocimiento.compatibilidades where tenant_id = t and estado = 'aprobada' and relacion <> 'pendiente'),
    'preguntas_total', (select count(*) from luna_conocimiento.preguntas where tenant_id = t),
    'preguntas_resueltas', (select count(*) from luna_conocimiento.preguntas where tenant_id = t and estado in ('respondida', 'aprobada')),
    'revisar_pronto', (select count(*) from luna_conocimiento.conocimientos where tenant_id = t and estado = 'aprobada' and revisar_en < now() + interval '15 days'),
    -- Venta atribuible al aprendizaje: hoy NO hay evidencia que la una a una factura; no se inventa.
    'ventas_atribuibles', null);
end $$;

create or replace function public.luna31_preguntas(p_estado text default 'abiertas', p_tipo text default null, p_limite int default 50) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare t uuid := luna_conocimiento._admin();
begin
  return coalesce((select jsonb_agg(to_jsonb(q) - 'tenant_id' - 'conversation_id' - 'message_id' order by q.veces desc, q.actualizado_en desc) from (
    select * from luna_conocimiento.preguntas where tenant_id = t
      and (p_estado = 'todas' or (p_estado = 'abiertas' and estado in ('pendiente', 'en_revision', 'mas_informacion')) or estado = p_estado)
      and (p_tipo is null or tipo = p_tipo) and not luna_conocimiento._privada(conversation_id) is true
    order by veces desc, actualizado_en desc limit least(greatest(coalesce(p_limite, 50), 1), 200)) q), '[]'::jsonb);
end $$;

-- Guarda (o actualiza con nueva versión) un conocimiento. p_aprobar = queda aprobado (con conflicto si contradice).
create or replace function public.luna31_conocimiento_guardar(p_id uuid, p_tipo text, p_datos jsonb, p_aprobar boolean default false, p_nota text default null, p_pregunta uuid default null, p_fuente text default 'administrador')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare t uuid := luna_conocimiento._admin(); u uuid := auth.uid(); v record; k luna_conocimiento.conocimientos%rowtype; dup uuid; conflicto boolean := false;
begin
  select * into v from luna_conocimiento._validar(p_tipo, p_datos);
  if p_fuente not in ('administrador', 'vendedor', 'luna', 'caso_practico') then p_fuente := 'administrador'; end if;
  if p_id is null then
    select id into dup from luna_conocimiento.conocimientos where tenant_id = t and clave = v.clave and estado in ('pendiente', 'en_revision', 'aprobada', 'en_conflicto') order by creado_en limit 1;
    if dup is not null then return jsonb_build_object('ok', false, 'duplicado', true, 'id', dup, 'motivo', 'Ese conocimiento ya existe'); end if;
    insert into luna_conocimiento.conocimientos (tenant_id, tipo, grupo, clave, datos, estado, fuente, pregunta_id, nota, creado_por, actualizado_por, aprobado_por, aprobado_en, revisar_en)
    values (t, p_tipo, v.grupo, v.clave, v.datos, case when p_aprobar then 'aprobada' else 'pendiente' end, p_fuente, p_pregunta, left(p_nota, 400), u, u,
      case when p_aprobar then u end, case when p_aprobar then now() end, case when p_aprobar then now() + interval '180 days' end)
    returning * into k;
  else
    select * into k from luna_conocimiento.conocimientos where id = p_id and tenant_id = t for update;
    if not found then raise exception 'No existe' using errcode = '42501'; end if;
    if k.tipo <> p_tipo then raise exception 'El tipo no cambia'; end if;
    update luna_conocimiento.conocimientos set datos = v.datos, grupo = v.grupo, clave = v.clave, version = version + 1, nota = coalesce(left(p_nota, 400), nota),
      estado = case when p_aprobar then 'aprobada' else 'pendiente' end, aprobado_por = case when p_aprobar then u end, aprobado_en = case when p_aprobar then now() end,
      revisar_en = case when p_aprobar then now() + interval '180 days' end, actualizado_por = u, actualizado_en = now(), motivo = 'corregido'
     where id = p_id returning * into k;
  end if;
  if p_aprobar then conflicto := luna_conocimiento._revisar_conflicto(k.id); end if;
  return jsonb_build_object('ok', true, 'id', k.id, 'version', k.version, 'estado', (select estado from luna_conocimiento.conocimientos where id = k.id), 'conflicto', conflicto);
end $$;

create or replace function public.luna31_conocimiento_estado(p_id uuid, p_estado text, p_motivo text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare t uuid := luna_conocimiento._admin(); u uuid := auth.uid(); n int; conflicto boolean := false;
begin
  if p_estado not in ('aprobada', 'rechazada', 'desactivada', 'obsoleta', 'pendiente', 'en_revision') then raise exception 'Estado inválido'; end if;
  update luna_conocimiento.conocimientos set estado = p_estado, motivo = left(p_motivo, 300), actualizado_por = u, actualizado_en = now(),
    aprobado_por = case when p_estado = 'aprobada' then u else aprobado_por end, aprobado_en = case when p_estado = 'aprobada' then now() else aprobado_en end,
    revisar_en = case when p_estado = 'aprobada' then now() + interval '180 days' else revisar_en end
   where id = p_id and tenant_id = t;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'No existe' using errcode = '42501'; end if;
  if p_estado = 'aprobada' then conflicto := luna_conocimiento._revisar_conflicto(p_id); end if;
  return jsonb_build_object('ok', true, 'estado', (select estado from luna_conocimiento.conocimientos where id = p_id), 'conflicto', conflicto);
end $$;

-- Vuelve el contenido a una versión anterior (queda como versión nueva, PENDIENTE: una persona la vuelve a aprobar).
create or replace function public.luna31_conocimiento_revertir(p_id uuid, p_version int) returns jsonb language plpgsql security definer set search_path = '' as $$
declare t uuid := luna_conocimiento._admin(); u uuid := auth.uid(); v record; x record;
begin
  select * into v from luna_conocimiento.versiones where conocimiento_id = p_id and tenant_id = t and version = p_version order by id desc limit 1;
  if not found then raise exception 'Esa versión no existe' using errcode = '42501'; end if;
  select * into x from luna_conocimiento._validar(v.tipo, v.datos);
  update luna_conocimiento.conocimientos set datos = x.datos, grupo = x.grupo, clave = x.clave, version = version + 1, estado = 'pendiente', aprobado_por = null, aprobado_en = null,
    actualizado_por = u, actualizado_en = now(), motivo = 'revertido a la versión ' || p_version where id = p_id and tenant_id = t;
  return jsonb_build_object('ok', true, 'version', (select version from luna_conocimiento.conocimientos where id = p_id), 'estado', 'pendiente');
end $$;

create or replace function public.luna31_conocimientos(p_tipo text default null, p_estado text default null, p_buscar text default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare t uuid := luna_conocimiento._admin();
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'tipo', k.tipo, 'datos', k.datos, 'estado', k.estado, 'version', k.version, 'fuente', k.fuente, 'nota', k.nota, 'motivo', k.motivo,
      'creado_en', k.creado_en, 'aprobado_en', k.aprobado_en, 'revisar_en', k.revisar_en, 'aprobado_por', (select coalesce(p.full_name, p.email) from public.profiles p where p.id = k.aprobado_por),
      'usos', (select count(*) from luna_conocimiento.utilizaciones z where z.conocimiento_id = k.id),
      'ultimo_uso', (select max(creado_en) from luna_conocimiento.utilizaciones z where z.conocimiento_id = k.id)) order by k.actualizado_en desc)
    from luna_conocimiento.conocimientos k where k.tenant_id = t and (p_tipo is null or k.tipo = p_tipo) and (p_estado is null or k.estado = p_estado)
      and (p_buscar is null or k.datos::text ilike '%' || p_buscar || '%') limit 300), '[]'::jsonb);
end $$;

create or replace function public.luna31_historial(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare t uuid := luna_conocimiento._admin();
begin
  return coalesce((select jsonb_agg(jsonb_build_object('version', v.version, 'estado', v.estado, 'datos', v.datos, 'cambiado_en', v.cambiado_en, 'motivo', v.motivo,
      'por', (select coalesce(p.full_name, p.email) from public.profiles p where p.id = v.cambiado_por)) order by v.id desc)
    from luna_conocimiento.versiones v where v.conocimiento_id = p_id and v.tenant_id = t), '[]'::jsonb);
end $$;

-- Responder una pregunta: estado y, opcionalmente, conocimientos y compatibilidades nuevos (aprobados o pendientes).
create or replace function public.luna31_pregunta_responder(p_id uuid, p_accion text, p_respuesta text default null, p_conocimientos jsonb default '[]'::jsonb, p_aprobar boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare t uuid := luna_conocimiento._admin(); u uuid := auth.uid(); q luna_conocimiento.preguntas%rowtype; c jsonb; r jsonb; ids uuid[] := '{}'; res jsonb := '[]'::jsonb;
begin
  select * into q from luna_conocimiento.preguntas where id = p_id and tenant_id = t for update;
  if not found then raise exception 'No existe' using errcode = '42501'; end if;
  if p_accion not in ('responder', 'en_revision', 'pendiente', 'mas_informacion', 'descartar') then raise exception 'Acción inválida'; end if;
  if p_accion = 'responder' then
    for c in select * from jsonb_array_elements(case when jsonb_typeof(p_conocimientos) = 'array' then p_conocimientos else '[]'::jsonb end) loop
      if c->>'tipo' = 'compatibilidad' then
        r := public.luna31_compat_guardar(null, c->'datos', p_aprobar, p_id);
      else
        r := public.luna31_conocimiento_guardar(null, c->>'tipo', c->'datos', p_aprobar, c->>'nota', p_id, case when q.origen = 'vendedor' then 'vendedor' when q.origen = 'caso_practico' then 'caso_practico' else 'administrador' end);
      end if;
      res := res || jsonb_build_array(r);
      if (r->>'id') is not null then ids := ids || (r->>'id')::uuid; end if;
    end loop;
  end if;
  update luna_conocimiento.preguntas set
    estado = case p_accion when 'responder' then case when p_aprobar and cardinality(ids) > 0 then 'aprobada' else 'respondida' end
      when 'descartar' then 'descartada' else p_accion end,
    respuesta = coalesce(respuesta, '{}'::jsonb) || jsonb_build_object('texto', left(p_respuesta, 600)),
    respondida_por = u, respondida_en = now(), conocimiento_ids = conocimiento_ids || ids, actualizado_en = now()
   where id = p_id;
  return jsonb_build_object('ok', true, 'resultados', res, 'estado', (select estado from luna_conocimiento.preguntas where id = p_id));
end $$;

create or replace function public.luna31_compat_guardar(p_id uuid, p_datos jsonb, p_aprobar boolean default false, p_pregunta uuid default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare t uuid := luna_conocimiento._admin(); u uuid := auth.uid(); k luna_conocimiento.compatibilidades%rowtype; cod text; mod text; rel text; crit boolean; conflicto boolean := false; dup uuid; pid uuid;
begin
  cod := left(regexp_replace(coalesce(p_datos->>'codigo', ''), '[^A-Za-z0-9-]', '', 'g'), 40);
  mod := left(btrim(upper(coalesce(p_datos->>'modelo', ''))), 60);
  rel := coalesce(p_datos->>'relacion', 'pendiente');
  if cod = '' or mod = '' then raise exception 'Producto y modelo son obligatorios'; end if;
  select id into pid from public.productos where tenant_id = t and codigo = cod order by activo desc limit 1;
  if pid is null then raise exception 'Ese código no existe en el inventario de la empresa'; end if;
  -- Piezas de seguridad: frenos, dirección, suspensión, ruedas → exigen evidencia escrita para aprobarse.
  crit := luna_conocimiento._norm((select descripcion from public.productos where id = pid)) ~ '(freno|banda|pastilla|disco|caliper|bomba de freno|direccion|timon|manubrio|horquilla|barra|amortiguador|suspension|aro|rin|goma|llanta|rayo|eje|rodamiento|balinera|cadena|catalina|pinon)';
  if p_id is null then
    select id into dup from luna_conocimiento.compatibilidades where tenant_id = t and codigo = cod and lower(modelo) = lower(mod) and coalesce(lower(variante), '') = coalesce(lower(p_datos->>'variante'), '')
      and relacion = rel and estado in ('pendiente', 'aprobada', 'en_conflicto') limit 1;
    if dup is not null then return jsonb_build_object('ok', false, 'duplicado', true, 'id', dup); end if;
    insert into luna_conocimiento.compatibilidades (tenant_id, producto_id, codigo, marca, modelo, modelo_id, variante, anio_desde, anio_hasta, relacion, condicion, observacion, fuente, evidencia, critica, estado, pregunta_id, responsable, validado_en, creado_por)
    values (t, pid, cod, left(p_datos->>'marca', 30), mod, case when coalesce(p_datos->>'modelo_id', '') ~ '^[0-9a-f-]{36}$' then (p_datos->>'modelo_id')::uuid end, left(p_datos->>'variante', 40),
      case when coalesce(p_datos->>'anio_desde', '') ~ '^\d{4}$' then (p_datos->>'anio_desde')::int end, case when coalesce(p_datos->>'anio_hasta', '') ~ '^\d{4}$' then (p_datos->>'anio_hasta')::int end,
      rel, left(p_datos->>'condicion', 200), left(p_datos->>'observacion', 300), case when p_datos->>'fuente' in ('vendedor', 'luna', 'caso_practico') then p_datos->>'fuente' else 'administrador' end,
      left(p_datos->>'evidencia', 300), crit, case when p_aprobar then 'aprobada' else 'pendiente' end, p_pregunta, case when p_aprobar then u end, case when p_aprobar then now() end, u)
    returning * into k;
  else
    update luna_conocimiento.compatibilidades set relacion = rel, condicion = left(p_datos->>'condicion', 200), observacion = left(p_datos->>'observacion', 300), evidencia = left(p_datos->>'evidencia', 300),
      anio_desde = case when coalesce(p_datos->>'anio_desde', '') ~ '^\d{4}$' then (p_datos->>'anio_desde')::int end, anio_hasta = case when coalesce(p_datos->>'anio_hasta', '') ~ '^\d{4}$' then (p_datos->>'anio_hasta')::int end,
      estado = case when p_aprobar then 'aprobada' else 'pendiente' end, responsable = case when p_aprobar then u end, validado_en = case when p_aprobar then now() end, version = version + 1, actualizado_en = now()
     where id = p_id and tenant_id = t returning * into k;
    if not found then raise exception 'No existe' using errcode = '42501'; end if;
  end if;
  if p_aprobar then conflicto := luna_conocimiento._revisar_conflicto_compat(k.id); end if;
  return jsonb_build_object('ok', true, 'id', k.id, 'critica', k.critica, 'estado', (select estado from luna_conocimiento.compatibilidades where id = k.id), 'conflicto', conflicto);
end $$;

create or replace function public.luna31_compat_estado(p_id uuid, p_estado text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare t uuid := luna_conocimiento._admin(); u uuid := auth.uid(); n int; conflicto boolean := false;
begin
  if p_estado not in ('aprobada', 'rechazada', 'desactivada', 'obsoleta', 'pendiente') then raise exception 'Estado inválido'; end if;
  update luna_conocimiento.compatibilidades set estado = p_estado, responsable = case when p_estado = 'aprobada' then u else responsable end,
    validado_en = case when p_estado = 'aprobada' then now() else validado_en end, actualizado_en = now() where id = p_id and tenant_id = t;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'No existe' using errcode = '42501'; end if;
  if p_estado = 'aprobada' then conflicto := luna_conocimiento._revisar_conflicto_compat(p_id); end if;
  return jsonb_build_object('ok', true, 'estado', (select estado from luna_conocimiento.compatibilidades where id = p_id), 'conflicto', conflicto);
end $$;

create or replace function public.luna31_compatibilidades(p_buscar text default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare t uuid := luna_conocimiento._admin();
begin
  return coalesce((select jsonb_agg(to_jsonb(c) - 'tenant_id' || jsonb_build_object('descripcion', (select btrim(descripcion) from public.productos p where p.id = c.producto_id),
      'responsable_nombre', (select coalesce(p.full_name, p.email) from public.profiles p where p.id = c.responsable)) order by c.actualizado_en desc)
    from luna_conocimiento.compatibilidades c where c.tenant_id = t and (p_buscar is null or c.codigo ilike '%' || p_buscar || '%' or c.modelo ilike '%' || p_buscar || '%') limit 300), '[]'::jsonb);
end $$;

create or replace function public.luna31_conflictos() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare t uuid := luna_conocimiento._admin();
begin
  return coalesce((select jsonb_agg(to_jsonb(c) - 'tenant_id' order by c.creado_en desc) from luna_conocimiento.conflictos c where c.tenant_id = t and c.estado = 'abierto'), '[]'::jsonb);
end $$;

-- Resolver: el que queda vuelve a aprobado, el otro queda obsoleto.
create or replace function public.luna31_conflicto_resolver(p_id uuid, p_ganador uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare t uuid := luna_conocimiento._admin(); u uuid := auth.uid(); c record; perdedor uuid;
begin
  select * into c from luna_conocimiento.conflictos where id = p_id and tenant_id = t and estado = 'abierto' for update;
  if not found then raise exception 'No existe' using errcode = '42501'; end if;
  if p_ganador not in (c.a_id, c.b_id) then raise exception 'El ganador debe ser uno de los dos'; end if;
  perdedor := case when p_ganador = c.a_id then c.b_id else c.a_id end;
  if c.tipo = 'conocimiento' then
    update luna_conocimiento.conocimientos set estado = 'obsoleta', motivo = 'perdió un conflicto', actualizado_por = u, actualizado_en = now() where id = perdedor and tenant_id = t;
    update luna_conocimiento.conocimientos set estado = 'aprobada', aprobado_por = u, aprobado_en = now(), motivo = 'ganó un conflicto', actualizado_por = u, actualizado_en = now() where id = p_ganador and tenant_id = t;
  else
    update luna_conocimiento.compatibilidades set estado = 'obsoleta', actualizado_en = now() where id = perdedor and tenant_id = t;
    update luna_conocimiento.compatibilidades set estado = 'aprobada', responsable = u, validado_en = now(), actualizado_en = now() where id = p_ganador and tenant_id = t;
  end if;
  update luna_conocimiento.conflictos set estado = 'resuelto', resuelto_por = u, resuelto_en = now() where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.luna31_imagenes(p_estado text default 'pendiente') returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare t uuid := luna_conocimiento._admin();
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'estado', i.estado, 'clase', i.clase, 'propuesta', i.propuesta, 'motivo', i.motivo, 'producto_id', i.producto_id,
      'codigo', i.codigo, 'pieza', i.pieza, 'moto', i.moto, 'recortada', i.recortada, 'tiene_archivo', i.ruta is not null, 'creado_en', i.creado_en, 'revisado_en', i.revisado_en) order by i.creado_en desc)
    from luna_conocimiento.imagenes i where i.tenant_id = t and (p_estado = 'todas' or i.estado = p_estado) and not luna_conocimiento._privada(i.conversation_id) limit 100), '[]'::jsonb);
end $$;

-- Decide una foto: referencia (con producto/pieza/moto), corregir, rechazar o eliminar. La copia del archivo la hace luna-aprendizaje.
create or replace function public.luna31_imagen_decidir(p_id uuid, p_accion text, p_datos jsonb default '{}'::jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare t uuid := luna_conocimiento._admin(); u uuid := auth.uid(); i luna_conocimiento.imagenes%rowtype; pid uuid; cod text;
begin
  select * into i from luna_conocimiento.imagenes where id = p_id and tenant_id = t for update;
  if not found or luna_conocimiento._privada(i.conversation_id) then raise exception 'No existe' using errcode = '42501'; end if;
  if p_accion not in ('referencia', 'corregir', 'rechazar', 'eliminar') then raise exception 'Acción inválida'; end if;
  cod := nullif(left(regexp_replace(coalesce(p_datos->>'codigo', ''), '[^A-Za-z0-9-]', '', 'g'), 40), '');
  if cod is not null then
    select id into pid from public.productos where tenant_id = t and codigo = cod order by activo desc limit 1;
    if pid is null then raise exception 'Ese código no existe en el inventario'; end if;
  end if;
  update luna_conocimiento.imagenes set
    estado = case p_accion when 'referencia' then 'referencia' when 'rechazar' then 'rechazada' when 'eliminar' then 'eliminada' else estado end,
    codigo = coalesce(cod, codigo), producto_id = coalesce(pid, producto_id), pieza = coalesce(nullif(left(p_datos->>'pieza', 80), ''), pieza),
    moto = case when jsonb_typeof(p_datos->'moto') = 'object' then p_datos->'moto' else moto end, recortada = coalesce((p_datos->>'recortada')::boolean, recortada),
    ruta = case when p_accion in ('rechazar', 'eliminar') then null else ruta end, revisado_por = u, revisado_en = now()
   where id = p_id returning * into i;
  return jsonb_build_object('ok', true, 'estado', i.estado, 'borrar_archivo', p_accion in ('rechazar', 'eliminar'));
end $$;

-- Buscar en el inventario para vincular (solo lectura; el precio y la existencia se muestran, no se guardan).
create or replace function public.luna31_productos(p_buscar text, p_modelo text default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare t uuid := luna_conocimiento._admin();
begin
  if length(btrim(coalesce(p_buscar, ''))) < 2 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('producto_id', g.id, 'codigo', g.codigo, 'descripcion', btrim(g.descripcion), 'precio', g.precio, 'existencia', g.existencia, 'modelos', g.modelo_nombre))
    from public.get_productos_paginados(25, 0, left(p_buscar, 120), null, left(p_modelo, 60), true) g), '[]'::jsonb);
end $$;

create or replace function public.luna31_motos(p_buscar text default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare t uuid := luna_conocimiento._admin();
begin
  return jsonb_build_object(
    'registro', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'nombre', m.nombre, 'marca', (select b.nombre from public.marcas b where b.id = m.marca_id),
        'productos', (select count(*) from public.productos p where p.tenant_id = t and p.activo and m.id = any(p.modelos_ids))) order by m.nombre)
      from public.modelos m where m.tenant_id = t and coalesce(m.activo, true) and (p_buscar is null or m.nombre ilike '%' || p_buscar || '%')), '[]'::jsonb),
    'conocimiento', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'datos', k.datos, 'estado', k.estado, 'version', k.version))
      from luna_conocimiento.conocimientos k where k.tenant_id = t and k.tipo = 'moto' and k.estado not in ('obsoleta')), '[]'::jsonb));
end $$;

-- Encender o apagar la recuperación de conocimiento en producción (independiente del motor y del porcentaje).
create or replace function public.luna31_config(p_conocimiento_activo boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare t uuid := luna_conocimiento._admin(); n int;
begin
  update luna_prod.config set conocimiento_activo = p_conocimiento_activo, actualizado_por = auth.uid(), actualizado_en = now(),
    motivo = case when p_conocimiento_activo then 'conocimiento aprobado encendido (3.1)' else 'conocimiento aprobado apagado (3.1)' end where tenant_id = t;
  get diagnostics n = row_count;
  return jsonb_build_object('ok', n = 1, 'conocimiento_activo', p_conocimiento_activo);
end $$;

-- ── 6. Para luna-aprendizaje (service_role): la foto de una imagen y su archivo ──
create or replace function public.luna31_imagen_interna(p_id uuid, p_tenant uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', i.id, 'estado', i.estado, 'ruta', i.ruta, 'media_url', m.media_url, 'tenant_id', i.tenant_id)
    from luna_conocimiento.imagenes i join public.sales_messages m on m.id = i.message_id and m.conversation_id = i.conversation_id
   where i.id = p_id and i.tenant_id = p_tenant and i.estado in ('pendiente', 'referencia') and not luna_conocimiento._privada(i.conversation_id)
$$;
create or replace function public.luna31_imagen_ruta(p_id uuid, p_tenant uuid, p_ruta text) returns void language sql security definer set search_path = '' as $$
  update luna_conocimiento.imagenes set ruta = p_ruta where id = p_id and tenant_id = p_tenant and (p_ruta is null or p_ruta like 'pendientes/' || p_tenant || '/%' or p_ruta like 'referencias/' || p_tenant || '/%')
$$;

-- ── 7. Permisos ───────────────────────────────────────────────────────────
revoke all on all functions in schema luna_conocimiento from public, anon, authenticated;
revoke all on function public.luna31_conocimiento_vigente(uuid), public.luna31_detectar_vendedores(int), public.luna31_imagen_interna(uuid, uuid), public.luna31_imagen_ruta(uuid, uuid, text),
  public.luna31_panel(), public.luna31_preguntas(text, text, int), public.luna31_conocimiento_guardar(uuid, text, jsonb, boolean, text, uuid, text),
  public.luna31_conocimiento_estado(uuid, text, text), public.luna31_conocimiento_revertir(uuid, int), public.luna31_conocimientos(text, text, text), public.luna31_historial(uuid),
  public.luna31_pregunta_responder(uuid, text, text, jsonb, boolean), public.luna31_compat_guardar(uuid, jsonb, boolean, uuid), public.luna31_compat_estado(uuid, text),
  public.luna31_compatibilidades(text), public.luna31_conflictos(), public.luna31_conflicto_resolver(uuid, uuid), public.luna31_imagenes(text), public.luna31_imagen_decidir(uuid, text, jsonb),
  public.luna31_productos(text, text), public.luna31_motos(text), public.luna31_config(boolean) from public, anon, authenticated;
grant execute on function public.luna31_conocimiento_vigente(uuid), public.luna31_detectar_vendedores(int), public.luna31_imagen_interna(uuid, uuid), public.luna31_imagen_ruta(uuid, uuid, text) to service_role;
grant execute on function public.luna31_panel(), public.luna31_preguntas(text, text, int), public.luna31_conocimiento_guardar(uuid, text, jsonb, boolean, text, uuid, text),
  public.luna31_conocimiento_estado(uuid, text, text), public.luna31_conocimiento_revertir(uuid, int), public.luna31_conocimientos(text, text, text), public.luna31_historial(uuid),
  public.luna31_pregunta_responder(uuid, text, text, jsonb, boolean), public.luna31_compat_guardar(uuid, jsonb, boolean, uuid), public.luna31_compat_estado(uuid, text),
  public.luna31_compatibilidades(text), public.luna31_conflictos(), public.luna31_conflicto_resolver(uuid, uuid), public.luna31_imagenes(text), public.luna31_imagen_decidir(uuid, text, jsonb),
  public.luna31_productos(text, text), public.luna31_motos(text), public.luna31_config(boolean) to authenticated;

-- ── 8. Cada hora: propuestas desde lo que resolvieron los vendedores (sin enviar nada a nadie) ──
select cron.unschedule(jobid) from cron.job where jobname = 'luna31-aprender-vendedores';
select cron.schedule('luna31-aprender-vendedores', '17 * * * *', $c$select public.luna31_detectar_vendedores(72)$c$);

-- ── 9. Lo que ya estaba pendiente (2.9.2.4) pasa a «Luna me pregunta» (sin conversaciones privadas) ──
insert into luna_conocimiento.preguntas (tenant_id, tipo, pregunta, pieza, moto, motivo, confianza, tipo_conocimiento, origen, aprendizaje_id, conversation_id, message_id, huella, veces)
select distinct on (tenant_id, huella) tenant_id, tipo, pregunta, pieza, moto, motivo, confianza, tipo_conocimiento, origen, aprendizaje_id, conversation_id, message_id, huella, count(*) over (partition by tenant_id, huella) from (
select a.tenant_id, case a.tipo when 'producto_no_encontrado' then 'producto_no_encontrado' when 'compatibilidad_pendiente' then 'compatibilidad' when 'modelo_desconocido' then 'moto' else 'derivacion' end tipo,
  left(case a.tipo when 'producto_no_encontrado' then format('No encontré %s%s en el inventario. ¿Existe con otro nombre, otro código, una equivalencia confirmada, o no lo trabajamos?', lower(coalesce(a.detalle->>'pieza', 'una pieza')), coalesce(' para ' || nullif(a.detalle->>'moto', ''), ''))
    when 'compatibilidad_pendiente' then format('La compatibilidad de %s (%s) no está verificada. ¿Es compatible?', lower(coalesce(a.detalle->>'pieza', 'una pieza')), coalesce(a.detalle->>'codigo', 's/c'))
    when 'modelo_desconocido' then format('Un cliente mencionó «%s» y no está en el registro de modelos. ¿A qué modelo corresponde?', left(coalesce(a.detalle->>'texto', '?'), 40))
    else 'Derivé una consulta que quizá podía resolver. ¿Qué me faltó saber?' end, 500) pregunta,
  a.detalle->>'pieza' pieza, case when a.detalle ? 'moto' and jsonb_typeof(a.detalle->'moto') = 'string' then jsonb_build_object('texto', a.detalle->>'moto') end moto,
  'pendiente desde 2.9.2.4' motivo, 0.2 confianza, case a.tipo when 'compatibilidad_pendiente' then 'compatibilidad' when 'modelo_desconocido' then 'moto' else 'asociacion' end tipo_conocimiento, 'aprendizaje' origen, a.id aprendizaje_id, a.conversation_id, a.message_id,
  md5('aprendizaje|' || a.tipo || '|' || luna_conocimiento._norm(coalesce(a.detalle->>'pieza', a.detalle->>'texto', '')) || '|' || luna_conocimiento._norm(coalesce(a.detalle->>'moto', ''))) huella, a.creado_en
  from luna_prod.aprendizaje a
 where a.estado = 'pendiente_revision' and a.tipo in ('producto_no_encontrado', 'compatibilidad_pendiente', 'modelo_desconocido', 'derivacion_evitable')
   and exists (select 1 from luna_prod.config c where c.tenant_id = a.tenant_id) and not luna_conocimiento._privada(a.conversation_id)
) x order by tenant_id, huella, creado_en desc
on conflict (tenant_id, huella) do update set veces = luna_conocimiento.preguntas.veces + 1;

insert into luna_conocimiento.imagenes (tenant_id, message_id, conversation_id, aprendizaje_id, clase, propuesta, motivo)
select a.tenant_id, a.message_id, a.conversation_id, a.id, null, '{}'::jsonb, 'foto no reconocida (pendiente desde 2.9.2.4)'
  from luna_prod.aprendizaje a join public.sales_messages m on m.id = a.message_id and m.conversation_id = a.conversation_id and m.message_type = 'image'
 where a.tipo = 'foto_no_reconocida' and a.estado = 'pendiente_revision' and exists (select 1 from luna_prod.config c where c.tenant_id = a.tenant_id)
   and not luna_conocimiento._privada(a.conversation_id) and coalesce(a.detalle->>'resumen', '') !~* '(comprobante|documento|persona)'
on conflict (tenant_id, message_id) do nothing;

SELECT public.registrar_migracion('luna_31_aprendizaje.sql');
