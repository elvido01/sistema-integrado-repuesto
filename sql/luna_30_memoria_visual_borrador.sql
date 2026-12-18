-- ============================================================
-- Luna 3.0 — MEMORIA VISUAL · BORRADOR DE MIGRACIÓN (NO APLICAR TODAVÍA)
-- ------------------------------------------------------------
-- Diseño: docs/CRM_LUNA_ETAPA_3_0_ARQUITECTURA.md (§ base de datos).
-- Estado: borrador para la auditoría de Codex y la autorización del dueño.
-- Probado en PostgreSQL aislado SIN pgvector (scripts/luna30/probar-sql.mjs):
-- los bloques <VECTOR> y <STORAGE> se sustituyen allí y NO quedan verificados
-- hasta tener un entorno con pgvector 0.8 (disponible en el proyecto, no instalado).
--
-- Principios:
--  * Nada se activa: luna_vis_config.activo solo admite false en este borrador.
--  * Privado por defecto: cada fila lleva tenant_id; lo «general» de MotoFlow
--    no tiene empresa ni producto; lo «compartido» exige permiso expreso.
--  * Las fotos NO van en la base: van a un bucket PRIVADO (URL firmadas).
--  * Una foto de cliente solo sirve para responder; para aprender necesita
--    base autorizada, y nunca se comparte con otra empresa.
--  * La búsqueda por similitud filtra por empresa ANTES de ordenar.
--  * Dimensión 768 = gemini-embedding-2 con output_dimensionality=768 (MRL,
--    recomendado por Google). Cambiar de modelo = nueva fila en
--    luna_vis_modelos_embedding y regenerar (no se mezclan espacios).
-- ============================================================
begin;

-- ── Permisos ──────────────────────────────────────────────────────────────
create or replace function public.luna_vis_es_miembro()
returns boolean language sql stable security definer set search_path = public as $f$
  select auth.uid() is not null and public.get_user_tenant() is not null and (
    exists (select 1 from public.profiles p where p.id = auth.uid() and p.tenant_id = public.get_user_tenant())
    or exists (select 1 from public.usuarios_empresas ue where ue.user_id = auth.uid() and ue.tenant_id = public.get_user_tenant()))
$f$;
-- Experto = dueño/admin de la empresa activa, o vendedor con permiso «luna_aprendizaje».
create or replace function public.luna_vis_es_experto()
returns boolean language sql stable security definer set search_path = public as $f$
  select public.luna_vis_es_miembro() and (
    exists (select 1 from public.profiles p where p.id = auth.uid() and p.tenant_id = public.get_user_tenant() and p.role in ('owner', 'admin'))
    or exists (select 1 from public.usuarios_empresas ue where ue.user_id = auth.uid() and ue.tenant_id = public.get_user_tenant() and ue.rol in ('owner', 'admin'))
    or exists (select 1 from public.user_module_permissions m where m.user_id = auth.uid() and m.module_key = 'luna_aprendizaje' and m.can_edit))
$f$;

-- ── Configuración (apagada) ───────────────────────────────────────────────
create table if not exists public.luna_vis_config (
  tenant_id uuid primary key,
  activo boolean not null default false check (activo = false),          -- borrador: no se puede encender
  compartir_por_defecto boolean not null default false check (compartir_por_defecto = false),
  retencion_cliente_dias integer not null default 30 check (retencion_cliente_dias between 1 and 365),
  actualizado_en timestamptz not null default now()
);

-- ── Catálogo de motos (general o por empresa) ─────────────────────────────
create table if not exists public.luna_vis_marcas (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid null,                                      -- null = conocimiento general de MotoFlow
  nombre text not null check (length(btrim(nombre)) between 1 and 60),
  fabricante text null, alias text[] not null default '{}',
  verificacion text not null default 'propuesta' check (verificacion in ('propuesta', 'verificada', 'retirada')),
  creado_en timestamptz not null default now()
);
create unique index if not exists luna_vis_marcas_uq on public.luna_vis_marcas (coalesce(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(nombre));

create table if not exists public.luna_vis_modelos (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid null,
  marca_id uuid not null references public.luna_vis_marcas(id) on delete restrict,
  nombre text not null check (length(btrim(nombre)) between 1 and 60),
  alias text[] not null default '{}',
  cilindraje integer null check (cilindraje is null or cilindraje between 49 and 2000),
  anio_desde smallint null, anio_hasta smallint null,
  tipo_motor text null, familia_motor text null, mercado text null,
  notas_experto text null check (notas_experto is null or length(notas_experto) <= 1000),
  verificacion text not null default 'propuesta' check (verificacion in ('propuesta', 'verificada', 'retirada')),
  check (anio_desde is null or anio_hasta is null or anio_desde <= anio_hasta)
);

create table if not exists public.luna_vis_generaciones (
  id uuid primary key default gen_random_uuid(),
  modelo_id uuid not null references public.luna_vis_modelos(id) on delete cascade,
  tenant_id uuid null,
  nombre text not null,
  anio_desde smallint null, anio_hasta smallint null,
  -- Diferencias visibles SOLO si las registró un experto con evidencia (nunca inventadas).
  rasgos_distintivos jsonb not null default '[]'::jsonb,
  verificacion text not null default 'propuesta' check (verificacion in ('propuesta', 'verificada', 'retirada'))
);

create table if not exists public.luna_vis_categorias (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid null,
  nombre_normalizado text not null,
  nombres_populares text[] not null default '{}',
  padre_id uuid null references public.luna_vis_categorias(id),
  electrica boolean not null default false
);

-- ── Archivos (la imagen vive en Storage privado; aquí solo su ficha) ──────
create table if not exists public.luna_vis_archivos (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  bucket text not null default 'luna-vision' check (bucket = 'luna-vision'),
  ruta text not null check (ruta ~ '^[0-9a-f-]{36}/'),        -- empieza con la empresa
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  phash text null check (phash is null or phash ~ '^[01]{64}$'),
  mime text not null check (mime in ('image/jpeg', 'image/png', 'image/webp')),   -- HEIC se convierte antes
  ancho integer not null check (ancho between 32 and 8192), alto integer not null check (alto between 32 and 8192),
  bytes integer not null check (bytes between 1 and 10485760),
  origen text not null check (origen in ('cliente', 'personal', 'suplidor_original', 'catalogo_recortada', 'referencia_tecnica', 'publicidad')),
  base_tratamiento text not null check (base_tratamiento in ('atencion_cliente', 'aprendizaje_autorizado', 'propio', 'licencia_suplidor', 'publico_motoflow')),
  permiso_aprendizaje boolean not null default false,
  permiso_compartir boolean not null default false,
  exif_eliminado boolean not null check (exif_eliminado),
  sensible jsonb not null default '{}'::jsonb,              -- {rostro, matricula, documento, tarjeta, telefono}
  retener_hasta timestamptz null,
  eliminado_en timestamptz null,
  creado_por uuid null default auth.uid(),
  creado_en timestamptz not null default now(),
  -- Una foto de cliente: solo para atender, salvo base autorizada; nunca para compartir.
  check (origen <> 'cliente' or permiso_compartir = false),
  check (origen <> 'cliente' or base_tratamiento in ('atencion_cliente', 'aprendizaje_autorizado')),
  check (permiso_aprendizaje = false or base_tratamiento <> 'atencion_cliente')
);
create unique index if not exists luna_vis_archivos_hash_uq on public.luna_vis_archivos (tenant_id, sha256) where eliminado_en is null;

-- ── Referencias verificadas ───────────────────────────────────────────────
create table if not exists public.luna_vis_referencias (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid null,
  empresa_origen uuid not null,
  nivel text not null default 'privado' check (nivel in ('general', 'privado', 'compartido')),
  tipo text not null check (tipo in ('moto', 'repuesto')),
  marca_id uuid null references public.luna_vis_marcas(id),
  modelo_id uuid null references public.luna_vis_modelos(id),
  generacion_id uuid null references public.luna_vis_generaciones(id),
  anio_desde smallint null, anio_hasta smallint null,
  categoria_id uuid null references public.luna_vis_categorias(id),
  producto_id uuid null,                                     -- solo en lo privado
  codigo_suplidor text null, codigo_oem text null,           -- separados: nunca se confunden con el interno
  color text null, material text null, lado text null check (lado is null or lado in ('izquierdo', 'derecho', 'par')),
  posicion text null check (posicion is null or posicion in ('delantero', 'trasero')),
  pines smallint null, conector text null, tornillos jsonb null,
  dimensiones_verificadas jsonb null,                        -- solo con referencia dimensional confiable
  rasgos jsonb not null default '[]'::jsonb,
  estado text not null default 'verificada' check (estado in ('verificada', 'retirada', 'en_disputa')),
  verificada_por uuid not null, verificada_en timestamptz not null default now(),
  usos integer not null default 0, aciertos integer not null default 0, correcciones integer not null default 0,
  check ((nivel = 'general') = (tenant_id is null)),
  check (nivel <> 'general' or producto_id is null),
  check (nivel = 'privado' or (codigo_suplidor is null and producto_id is null))
);
create index if not exists luna_vis_referencias_tenant_idx on public.luna_vis_referencias (tenant_id, tipo, estado);

create table if not exists public.luna_vis_referencia_archivos (
  referencia_id uuid not null references public.luna_vis_referencias(id) on delete cascade,
  archivo_id uuid not null references public.luna_vis_archivos(id) on delete cascade,
  perspectiva text not null default 'otro' check (perspectiva in ('frontal', 'trasera', 'lateral_izquierdo', 'lateral_derecho', 'motor', 'tanque',
    'aletas', 'farol', 'tablero', 'chasis', 'tapas_laterales', 'electrico', 'etiqueta', 'empaque', 'pieza_completa', 'detalle', 'otro')),
  principal boolean not null default false,
  primary key (referencia_id, archivo_id)
);

-- ── Compatibilidad (separada de la semejanza visual) ──────────────────────
create table if not exists public.luna_vis_compatibilidades (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  referencia_id uuid not null references public.luna_vis_referencias(id) on delete cascade,
  modelo_id uuid not null references public.luna_vis_modelos(id),
  generacion_id uuid null references public.luna_vis_generaciones(id),
  anio_desde smallint null, anio_hasta smallint null,
  producto_id uuid null,
  evidencia text not null check (evidencia in ('manual_fabricante', 'compra_verificada', 'instalada_por_tienda', 'experto', 'catalogo_suplidor')),
  verificada_por uuid not null, verificada_en timestamptz not null default now()
);

-- ── Modelos de embeddings (versionado; no se mezclan espacios) ────────────
create table if not exists public.luna_vis_modelos_embedding (
  id text primary key,                                       -- p. ej. 'gemini-embedding-2@768'
  proveedor text not null, dimensiones integer not null check (dimensiones between 64 and 4000),
  activo boolean not null default false, desde timestamptz not null default now()
);

-- <VECTOR>  (requiere: create extension vector — pgvector 0.8; NO probado en el banco aislado)
create extension if not exists vector with schema extensions;
create table if not exists public.luna_vis_embeddings (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  archivo_id uuid not null references public.luna_vis_archivos(id) on delete cascade,
  modelo_embedding text not null references public.luna_vis_modelos_embedding(id),
  embedding extensions.vector(768) not null,
  creado_en timestamptz not null default now(),
  unique (archivo_id, modelo_embedding)
);
-- HNSW por coseno: se crea con la tabla vacía y no requiere reentrenar (IVFFlat sí).
create index if not exists luna_vis_embeddings_hnsw on public.luna_vis_embeddings using hnsw (embedding extensions.vector_cosine_ops);
create index if not exists luna_vis_embeddings_tenant_idx on public.luna_vis_embeddings (tenant_id, modelo_embedding);

/** Búsqueda: filtra empresa/nivel ANTES de ordenar; el producto solo si es de la empresa activa. */
create or replace function public.luna_vis_buscar(p_embedding extensions.vector(768), p_modelo text, p_tipo text default null, p_k integer default 5)
returns table (referencia_id uuid, similitud real, nivel text, tipo text, modelo_id uuid, categoria_id uuid, producto_id uuid)
language sql stable security definer set search_path = public, extensions as $f$
  select r.id, (1 - (e.embedding <=> p_embedding))::real, r.nivel, r.tipo, r.modelo_id, r.categoria_id,
         case when r.tenant_id = public.get_user_tenant() then r.producto_id end
    from public.luna_vis_embeddings e
    join public.luna_vis_referencia_archivos ra on ra.archivo_id = e.archivo_id
    join public.luna_vis_referencias r on r.id = ra.referencia_id
   where public.luna_vis_es_miembro() and e.modelo_embedding = p_modelo and r.estado = 'verificada'
     and (p_tipo is null or r.tipo = p_tipo)
     and (r.tenant_id = public.get_user_tenant() or r.nivel in ('general', 'compartido'))
     and (e.tenant_id = public.get_user_tenant() or r.nivel in ('general', 'compartido'))
   order by e.embedding <=> p_embedding
   limit least(greatest(p_k, 1), 20)
$f$;
-- </VECTOR>

-- ── Identificaciones, coincidencias, revisión humana ──────────────────────
create table if not exists public.luna_vis_identificaciones (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  conversation_id uuid null, message_ids uuid[] not null default '{}',
  archivos uuid[] not null default '{}',
  resultado jsonb not null,                                  -- familia, modelo, ocr (como dato), calidad, perspectiva
  nivel char(1) not null check (nivel in ('A', 'B', 'C', 'D', 'E', 'F')),
  modelo_vision text null, modelo_embedding text null,
  costo_usd numeric(10,6) null, ms integer null,
  creado_en timestamptz not null default now()
);
create table if not exists public.luna_vis_coincidencias (
  identificacion_id uuid not null references public.luna_vis_identificaciones(id) on delete cascade,
  referencia_id uuid not null references public.luna_vis_referencias(id) on delete cascade,
  similitud real not null, rango smallint not null,
  primary key (identificacion_id, referencia_id)
);
create table if not exists public.luna_vis_revisiones (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  identificacion_id uuid null references public.luna_vis_identificaciones(id) on delete set null,
  archivo_id uuid not null references public.luna_vis_archivos(id) on delete cascade,
  propuesta jsonb null,
  motivo text not null, prioridad integer not null default 0,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'en_revision', 'resuelta')),
  grupo uuid null, segunda_revision boolean not null default false,
  creado_en timestamptz not null default now(), resuelta_en timestamptz null
);
create index if not exists luna_vis_revisiones_bandeja on public.luna_vis_revisiones (tenant_id, estado, prioridad desc, creado_en);
create table if not exists public.luna_vis_confirmaciones (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  revision_id uuid not null references public.luna_vis_revisiones(id) on delete cascade,
  accion text not null check (accion in ('confirmar', 'corregir', 'insuficiente', 'desconocida', 'duplicada', 'descartar', 'segunda_revision')),
  etiqueta jsonb null, referencia_id uuid null references public.luna_vis_referencias(id),
  experto uuid not null default auth.uid(), creado_en timestamptz not null default now()
);

-- ── Historial, evaluaciones, costos, cola, errores ────────────────────────
create table if not exists public.luna_vis_historial (
  id bigserial primary key, tenant_id uuid null, entidad text not null, entidad_id uuid not null,
  accion text not null, antes jsonb null, despues jsonb null, por uuid null default auth.uid(), en timestamptz not null default now()
);
create table if not exists public.luna_vis_evaluaciones (
  id uuid primary key default gen_random_uuid(), tenant_id uuid null, conjunto text not null,
  modelo_vision text null, modelo_embedding text null, metricas jsonb not null, umbrales jsonb null, creado_en timestamptz not null default now()
);
create table if not exists public.luna_vis_costos (
  id bigserial primary key, tenant_id uuid not null, fecha date not null default current_date,
  concepto text not null check (concepto in ('vision', 'ocr', 'embedding', 'almacenamiento', 'otro')),
  proveedor text not null, unidades numeric not null, usd numeric(12,6) not null
);
create table if not exists public.luna_vis_cola (
  id bigserial primary key, tenant_id uuid not null,
  tarea text not null check (tarea in ('embedding', 'ocr', 'regenerar', 'purgar')),
  archivo_id uuid null references public.luna_vis_archivos(id) on delete cascade,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'procesando', 'hecha', 'fallida')),
  intentos smallint not null default 0 check (intentos between 0 and 5),
  programada_para timestamptz not null default now(), ultimo_error text null
);
create table if not exists public.luna_vis_errores (
  id bigserial primary key, tenant_id uuid null, etapa text not null, detalle text not null check (length(detalle) <= 500), en timestamptz not null default now()
);

create or replace function public.luna_vis_historial_ref()
returns trigger language plpgsql security definer set search_path = public as $f$
begin
  insert into public.luna_vis_historial (tenant_id, entidad, entidad_id, accion, antes, despues)
  values (coalesce(new.tenant_id, old.tenant_id), 'referencia', coalesce(new.id, old.id), lower(tg_op),
          case when tg_op <> 'INSERT' then to_jsonb(old) end, case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $f$;
drop trigger if exists luna_vis_historial_ref on public.luna_vis_referencias;
create trigger luna_vis_historial_ref after insert or update or delete on public.luna_vis_referencias
  for each row execute function public.luna_vis_historial_ref();

-- ── Funciones de escritura (lo único que escribe) ─────────────────────────
/** Revisión resuelta por un experto. Confirmar/corregir crea una referencia PRIVADA. */
create or replace function public.luna_vis_resolver_revision(p_revision uuid, p_accion text, p_etiqueta jsonb default null)
returns jsonb language plpgsql security definer set search_path = public as $f$
declare v_t uuid := public.get_user_tenant(); r public.luna_vis_revisiones; a public.luna_vis_archivos; v_ref uuid; v_et jsonb;
begin
  if not public.luna_vis_es_experto() then raise exception 'luna_vis: solo un experto autorizado de la empresa activa' using errcode = '42501'; end if;
  select * into r from public.luna_vis_revisiones where id = p_revision and tenant_id = v_t for update;
  if not found then raise exception 'luna_vis: revisión no encontrada en la empresa activa'; end if;
  if r.estado = 'resuelta' then raise exception 'luna_vis: la revisión ya fue resuelta'; end if;
  select * into a from public.luna_vis_archivos where id = r.archivo_id;
  if p_accion in ('confirmar', 'corregir') then
    if a.eliminado_en is not null then raise exception 'luna_vis: el archivo fue eliminado'; end if;
    if a.origen = 'cliente' and not a.permiso_aprendizaje then raise exception 'luna_vis: foto de cliente sin base autorizada para aprender'; end if;
    v_et := case when p_accion = 'confirmar' then r.propuesta else p_etiqueta end;
    if v_et is null or v_et->>'tipo' not in ('moto', 'repuesto') then raise exception 'luna_vis: falta la identificación (tipo moto o repuesto)'; end if;
    insert into public.luna_vis_referencias (tenant_id, empresa_origen, nivel, tipo, modelo_id, categoria_id, producto_id, color, lado, posicion, rasgos, verificada_por)
    values (v_t, v_t, 'privado', v_et->>'tipo', nullif(v_et->>'modelo_id', '')::uuid, nullif(v_et->>'categoria_id', '')::uuid,
            nullif(v_et->>'producto_id', '')::uuid, v_et->>'color', v_et->>'lado', v_et->>'posicion', coalesce(v_et->'rasgos', '[]'::jsonb), auth.uid())
    returning id into v_ref;
    insert into public.luna_vis_referencia_archivos (referencia_id, archivo_id, perspectiva, principal)
    values (v_ref, a.id, coalesce(v_et->>'perspectiva', 'otro'), true);
  elsif p_accion not in ('insuficiente', 'desconocida', 'duplicada', 'descartar', 'segunda_revision') then
    raise exception 'luna_vis: acción no válida';
  end if;
  update public.luna_vis_revisiones set estado = case when p_accion = 'segunda_revision' then 'pendiente' else 'resuelta' end,
    segunda_revision = (p_accion = 'segunda_revision'), resuelta_en = case when p_accion = 'segunda_revision' then null else now() end
   where id = r.id;
  insert into public.luna_vis_confirmaciones (tenant_id, revision_id, accion, etiqueta, referencia_id) values (v_t, r.id, p_accion, p_etiqueta, v_ref);
  return jsonb_build_object('ok', true, 'referencia_id', v_ref);
end $f$;

/** Retirar una referencia incorrecta (queda en el historial; deja de usarse). */
create or replace function public.luna_vis_retirar_referencia(p_ref uuid)
returns boolean language plpgsql security definer set search_path = public as $f$
begin
  if not public.luna_vis_es_experto() then raise exception 'luna_vis: solo un experto autorizado' using errcode = '42501'; end if;
  update public.luna_vis_referencias set estado = 'retirada' where id = p_ref and tenant_id = public.get_user_tenant() and estado <> 'retirada';
  return found;
end $f$;

/** Revocar/eliminar una foto: se borran sus derivados y se encola la purga del archivo en Storage. */
create or replace function public.luna_vis_revocar_archivo(p_archivo uuid)
returns jsonb language plpgsql security definer set search_path = public as $f$
declare v_t uuid := public.get_user_tenant(); n int;
begin
  if not public.luna_vis_es_experto() then raise exception 'luna_vis: solo un experto autorizado' using errcode = '42501'; end if;
  update public.luna_vis_referencias r set estado = 'retirada'
   where r.tenant_id = v_t and r.estado <> 'retirada'
     and exists (select 1 from public.luna_vis_referencia_archivos ra where ra.referencia_id = r.id and ra.archivo_id = p_archivo)
     and not exists (select 1 from public.luna_vis_referencia_archivos ra2 where ra2.referencia_id = r.id and ra2.archivo_id <> p_archivo);
  get diagnostics n = row_count;
  update public.luna_vis_archivos set eliminado_en = now(), permiso_aprendizaje = false where id = p_archivo and tenant_id = v_t and eliminado_en is null;
  if not found then raise exception 'luna_vis: archivo no encontrado en la empresa activa'; end if;
  insert into public.luna_vis_cola (tenant_id, tarea, archivo_id) values (v_t, 'purgar', p_archivo);
  return jsonb_build_object('ok', true, 'referencias_retiradas', n);
end $f$;

-- ── Seguridad ─────────────────────────────────────────────────────────────
do $s$
declare t text;
begin
  foreach t in array array['luna_vis_config', 'luna_vis_marcas', 'luna_vis_modelos', 'luna_vis_generaciones', 'luna_vis_categorias', 'luna_vis_archivos',
    'luna_vis_referencias', 'luna_vis_referencia_archivos', 'luna_vis_compatibilidades', 'luna_vis_modelos_embedding', 'luna_vis_identificaciones',
    'luna_vis_coincidencias', 'luna_vis_revisiones', 'luna_vis_confirmaciones', 'luna_vis_historial', 'luna_vis_evaluaciones', 'luna_vis_costos',
    'luna_vis_cola', 'luna_vis_errores'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
  if to_regclass('public.luna_vis_embeddings') is not null then
    alter table public.luna_vis_embeddings enable row level security;
    revoke all on public.luna_vis_embeddings from public, anon, authenticated;
  end if;
end $s$;
grant select on public.luna_vis_marcas, public.luna_vis_modelos, public.luna_vis_generaciones, public.luna_vis_categorias,
  public.luna_vis_referencias, public.luna_vis_revisiones, public.luna_vis_archivos, public.luna_vis_historial to authenticated;

-- Catálogo: lo general lo ve cualquier miembro; lo de empresa, solo esa empresa.
drop policy if exists luna_vis_marcas_leer on public.luna_vis_marcas;
create policy luna_vis_marcas_leer on public.luna_vis_marcas for select to authenticated using (public.luna_vis_es_miembro() and (tenant_id is null or tenant_id = public.get_user_tenant()));
drop policy if exists luna_vis_modelos_leer on public.luna_vis_modelos;
create policy luna_vis_modelos_leer on public.luna_vis_modelos for select to authenticated using (public.luna_vis_es_miembro() and (tenant_id is null or tenant_id = public.get_user_tenant()));
drop policy if exists luna_vis_generaciones_leer on public.luna_vis_generaciones;
create policy luna_vis_generaciones_leer on public.luna_vis_generaciones for select to authenticated using (public.luna_vis_es_miembro() and (tenant_id is null or tenant_id = public.get_user_tenant()));
drop policy if exists luna_vis_categorias_leer on public.luna_vis_categorias;
create policy luna_vis_categorias_leer on public.luna_vis_categorias for select to authenticated using (public.luna_vis_es_miembro() and (tenant_id is null or tenant_id = public.get_user_tenant()));
-- Referencias: las propias; de otras empresas solo general/compartido verificadas.
drop policy if exists luna_vis_referencias_leer on public.luna_vis_referencias;
create policy luna_vis_referencias_leer on public.luna_vis_referencias for select to authenticated using (public.luna_vis_es_miembro() and
  (tenant_id = public.get_user_tenant() or (nivel in ('general', 'compartido') and estado = 'verificada')));
-- Fotos, bandeja e historial: solo expertos de la empresa.
drop policy if exists luna_vis_archivos_leer on public.luna_vis_archivos;
create policy luna_vis_archivos_leer on public.luna_vis_archivos for select to authenticated using (tenant_id = public.get_user_tenant() and public.luna_vis_es_experto());
drop policy if exists luna_vis_revisiones_leer on public.luna_vis_revisiones;
create policy luna_vis_revisiones_leer on public.luna_vis_revisiones for select to authenticated using (tenant_id = public.get_user_tenant() and public.luna_vis_es_experto());
drop policy if exists luna_vis_historial_leer on public.luna_vis_historial;
create policy luna_vis_historial_leer on public.luna_vis_historial for select to authenticated using (tenant_id = public.get_user_tenant() and public.luna_vis_es_experto());

revoke all on function public.luna_vis_es_miembro(), public.luna_vis_es_experto(), public.luna_vis_resolver_revision(uuid, text, jsonb),
  public.luna_vis_retirar_referencia(uuid), public.luna_vis_revocar_archivo(uuid), public.luna_vis_historial_ref() from public, anon, authenticated;
grant execute on function public.luna_vis_es_miembro(), public.luna_vis_es_experto(), public.luna_vis_resolver_revision(uuid, text, jsonb),
  public.luna_vis_retirar_referencia(uuid), public.luna_vis_revocar_archivo(uuid) to authenticated;
-- <VECTOR>
revoke all on function public.luna_vis_buscar(extensions.vector, text, text, integer) from public, anon;
grant execute on function public.luna_vis_buscar(extensions.vector, text, text, integer) to authenticated;
-- </VECTOR>

-- <STORAGE>  (no existe en el banco aislado)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('luna-vision', 'luna-vision', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
-- Leer: solo la carpeta de la empresa activa y solo expertos (URL firmadas desde la función).
drop policy if exists luna_vision_leer on storage.objects;
create policy luna_vision_leer on storage.objects for select to authenticated
  using (bucket_id = 'luna-vision' and (storage.foldername(name))[1] = public.get_user_tenant()::text and public.luna_vis_es_experto());
-- Escribir: solo las Edge Functions con service_role (no hay política de insert para authenticated).
-- </STORAGE>

commit;
SELECT public.registrar_migracion('luna_30_memoria_visual_borrador.sql');
