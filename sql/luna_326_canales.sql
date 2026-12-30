-- Luna 3.2.6 — piloto POR CANAL, memoria de publicaciones ↔ productos y oportunidades sin atender.
-- *** PREPARADO, NO APLICADO. Se corre solo si Codex y el dueño autorizan la etapa. No toca ventas, compras, productos ni existencias. ***
--
-- Compatibilidad: un canal SIN fila en luna_prod.canales sigue exactamente luna_prod.config (WhatsApp: 3.2.5, 50 %). Esta migración solo
-- crea la fila de TikTok, en «simulacion»: el selector sigue contestando «anterior», o sea que el flujo desplegado no cambia.
-- Reversión: sql/luna_326_canales_revertir.sql
begin;

-- ── 1. Configuración por canal ─────────────────────────────────────────────
create table if not exists luna_prod.canales (
  tenant_id uuid not null, canal text not null check (canal in ('whatsapp', 'tiktok', 'instagram', 'facebook')),
  modo text not null default 'anterior' check (modo in ('anterior', 'simulacion', 'sombra', 'controlado', 'activo')),
  porcentaje int not null default 0 check (porcentaje between 0 and 100),
  version text not null, tope_usd_dia numeric not null default 1 check (tope_usd_dia > 0 and tope_usd_dia <= 50),
  max_errores_30min int not null default 3 check (max_errores_30min between 1 and 50),
  ventana_agrupar_s int not null default 40 check (ventana_agrupar_s between 5 and 60),
  emergencia boolean not null default false,
  actualizado_por uuid, actualizado_en timestamptz not null default now(), motivo text,
  primary key (tenant_id, canal), check (modo <> 'controlado' or porcentaje >= 1));
create table if not exists luna_prod.canales_historial (
  id bigint generated always as identity primary key, tenant_id uuid not null, canal text not null, antes jsonb, despues jsonb, motivo text,
  automatico boolean not null default false, por uuid, creado_en timestamptz not null default now());

-- ── 2. Selector: primero la fila del canal; si no hay, lo de siempre ───────
create or replace function public._luna_canal_motor(p_tenant uuid, p_canal text, p_bucket int) returns jsonb
language sql stable security definer set search_path to '' as $f$
  select jsonb_build_object('motor', case when c.emergencia or c.modo in ('anterior', 'simulacion') then 'anterior' when c.modo = 'sombra' then 'sombra'
      when c.modo = 'activo' or p_bucket < c.porcentaje then 'nuevo' else 'anterior' end,
    'simulacion', c.modo = 'simulacion' and not c.emergencia, 'origen', 'canal', 'canal', c.canal, 'modo_canal', c.modo, 'porcentaje', c.porcentaje,
    'version_canal', c.version, 'tope_usd_dia', c.tope_usd_dia, 'ventana_agrupar_s', c.ventana_agrupar_s, 'bucket', p_bucket, 'tenant_id', c.tenant_id)
  from luna_prod.canales c where c.tenant_id = p_tenant and c.canal = p_canal
$f$;

do $patch$
declare d text := replace(pg_get_functiondef('public.luna_prod_motor_para(uuid)'::regprocedure), E'\r\n', E'\n');
  ancla text := E'  select * into v_cfg from luna_prod.config where tenant_id = v_conv.tenant_id;\n';
  nuevo text := E'  -- (3.2.6) piloto por canal: con fila propia manda ella; sin fila, todo igual que antes.\n'
    || E'  if exists (select 1 from luna_prod.canales k where k.tenant_id = v_conv.tenant_id and k.canal = v_conv.platform) then\n'
    || E'    return public._luna_canal_motor(v_conv.tenant_id, v_conv.platform, (((hashtext(p_conversation_id::text)::bigint % 100) + 100) % 100)::int);\n'
    || E'  end if;\n';
begin
  if position('(3.2.6)' in d) > 0 then raise notice 'motor_para: ya estaba'; return; end if;
  if (length(d) - length(replace(d, ancla, ''))) <> length(ancla) then raise exception 'luna_prod_motor_para cambió: revisar antes de aplicar'; end if;
  execute replace(d, ancla, nuevo || ancla);
end $patch$;

-- ── 3. Salud por canal: un problema en TikTok no revierte WhatsApp (ni al revés) ──
create or replace function public.luna_prod_salud_canal(p_tenant uuid, p_canal text) returns jsonb
language plpgsql security definer set search_path to '' as $f$
declare c luna_prod.canales%rowtype; v_err int; v_usd numeric; v_dup int; v_m text;
begin
  select * into c from luna_prod.canales where tenant_id = p_tenant and canal = p_canal for update;
  if not found or c.modo = 'anterior' then return jsonb_build_object('ok', true, 'modo', coalesce(c.modo, 'sin fila')); end if;
  select count(*) filter (where d.modo = 'nuevo' and d.error is not null and d.creado_en > now() - interval '30 minutes'),
         coalesce(sum(d.costo_usd) filter (where (d.creado_en at time zone 'America/Santo_Domingo')::date = (now() at time zone 'America/Santo_Domingo')::date), 0)
    into v_err, v_usd from luna_prod.decisiones d join public.sales_conversations s on s.id = d.conversation_id
   where d.tenant_id = p_tenant and s.platform = p_canal and d.creado_en > now() - interval '25 hours';
  select count(*) into v_dup from (select 1 from public.sales_messages m where m.tenant_id = p_tenant and m.platform = p_canal and m.sender_type = 'agent'
     and m.raw_data->>'motor' = 'luna-2924' and m.created_at > now() - interval '30 minutes' group by m.conversation_id, m.message_text, date_trunc('minute', m.created_at) having count(*) > 1) x;
  v_m := case when v_err >= c.max_errores_30min then v_err || ' errores en 30 minutos' when v_usd > c.tope_usd_dia then 'gasto del día US$' || round(v_usd, 4) || ' sobre el tope'
              when v_dup > 0 then 'respuestas duplicadas' end;
  if v_m is not null then
    update luna_prod.canales set emergencia = true, actualizado_en = now(), motivo = v_m where tenant_id = p_tenant and canal = p_canal;
    insert into luna_prod.canales_historial (tenant_id, canal, antes, despues, motivo, automatico) values (p_tenant, p_canal, to_jsonb(c), to_jsonb(c) || '{"emergencia": true}', v_m, true);
  end if;
  return jsonb_build_object('ok', v_m is null, 'errores_30min', v_err, 'usd_hoy', v_usd, 'duplicados', v_dup, 'reversion', v_m);
end $f$;

do $patch$
declare d text := replace(pg_get_functiondef('public.luna_prod_salud(uuid)'::regprocedure), E'\r\n', E'\n');
  a1 text := E'and error is not null and creado_en > now() - interval ''30 minutes'';';
  n1 text := E'and error is not null and creado_en > now() - interval ''30 minutes''\n    and not exists (select 1 from public.sales_conversations s join luna_prod.canales k on k.tenant_id = s.tenant_id and k.canal = s.platform where s.id = decisiones.conversation_id); -- (3.2.6)';
  a2 text := E'and dia = (now() at time zone ''America/Santo_Domingo'')::date;';
  n2 text := E'and dia = (now() at time zone ''America/Santo_Domingo'')::date;\n  -- (3.2.6) lo que gastan los canales con piloto propio lo vigila su propio tope.\n'
    || E'  v_usd := greatest(0, v_usd - coalesce((select sum(d.costo_usd) from luna_prod.decisiones d join public.sales_conversations s on s.id = d.conversation_id join luna_prod.canales k on k.tenant_id = s.tenant_id and k.canal = s.platform\n'
    || E'    where d.tenant_id = p_tenant and (d.creado_en at time zone ''America/Santo_Domingo'')::date = (now() at time zone ''America/Santo_Domingo'')::date), 0));';
  a3 text := E'and m.raw_data->>''motor'' = ''luna-2924''';
  n3 text := E'and m.raw_data->>''motor'' = ''luna-2924'' and not exists (select 1 from luna_prod.canales k where k.tenant_id = m.tenant_id and k.canal = m.platform) /* 3.2.6 */';
begin
  if position('(3.2.6)' in d) > 0 then raise notice 'salud: ya estaba'; return; end if;
  if (length(d) - length(replace(d, a1, ''))) <> length(a1) or (length(d) - length(replace(d, a2, ''))) <> length(a2) or (length(d) - length(replace(d, a3, ''))) <> length(a3) then raise exception 'luna_prod_salud cambió: revisar antes de aplicar'; end if;
  execute replace(replace(replace(d, a1, n1), a2, n2), a3, n3);
end $patch$;

-- Cambiar un canal: solo dueño/administrador, con motivo e historial. WhatsApp NO se maneja por aquí en esta etapa.
create or replace function public.luna_prod_canal_cambiar(p_canal text, p_modo text, p_porcentaje int default 0, p_emergencia boolean default false, p_motivo text default null) returns jsonb
language plpgsql security definer set search_path to '' as $f$
declare v_t uuid := public._luna_motor_admin(); v_a luna_prod.canales%rowtype; v_d luna_prod.canales%rowtype;
begin
  if v_t is null then raise exception 'solo el dueño o un administrador' using errcode = '42501'; end if;
  if p_canal is distinct from 'tiktok' then raise exception 'en esta etapa solo se configura TikTok'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'escribe el motivo'; end if;
  select * into v_a from luna_prod.canales where tenant_id = v_t and canal = p_canal for update;
  if not found then raise exception 'el canal no tiene piloto configurado'; end if;
  update luna_prod.canales set modo = p_modo, porcentaje = coalesce(p_porcentaje, 0), emergencia = coalesce(p_emergencia, false), motivo = left(p_motivo, 300), actualizado_por = auth.uid(), actualizado_en = now()
   where tenant_id = v_t and canal = p_canal returning * into v_d;
  insert into luna_prod.canales_historial (tenant_id, canal, antes, despues, motivo, por) values (v_t, p_canal, to_jsonb(v_a), to_jsonb(v_d), left(p_motivo, 300), auth.uid());
  return to_jsonb(v_d) - 'actualizado_por';
end $f$;

-- ── 4. Publicaciones ↔ productos (muchos a muchos). SIN precios ni existencias: eso siempre se consulta en el momento ──
create table if not exists luna_conocimiento.publicaciones (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null, canal text not null, cuenta text not null default '-', publicacion_id text not null,
  descripcion text check (length(descripcion) <= 1000), creado_en timestamptz not null default now(), unique (tenant_id, canal, publicacion_id));
create table if not exists luna_conocimiento.publicacion_productos (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null, publicacion uuid not null references luna_conocimiento.publicaciones(id) on delete cascade,
  producto_id uuid, codigo text, pieza text, marca text, modelo text, categoria text, variante text, presentacion text,
  estado text not null default 'propuesta' check (estado in ('propuesta', 'aprobada', 'rechazada', 'retirada')), evidencia jsonb not null default '{}',
  aprobado_por uuid, aprobado_en timestamptz, revisar_en timestamptz, creado_en timestamptz not null default now(),
  check (estado <> 'aprobada' or (aprobado_por is not null and aprobado_en is not null)), check (codigo is not null or pieza is not null));
create unique index if not exists publicacion_productos_uno on luna_conocimiento.publicacion_productos (publicacion, coalesce(codigo, ''), coalesce(pieza, ''), coalesce(modelo, ''));

-- Lo que lee Luna (servicio): asociaciones de ESA empresa y canal; y la publicación propia ligada a un producto (social_posts).
create or replace function public.luna326_video(p_tenant uuid, p_canal text, p_publicacion text) returns jsonb
language sql stable security definer set search_path to '' as $f$
  select jsonb_build_object(
    'propia', (select jsonb_build_object('producto_id', s.producto_id, 'codigo', p.codigo, 'descripcion', left(coalesce(s.description, s.title), 300)) from public.social_posts s join public.productos p on p.id = s.producto_id and p.tenant_id = s.tenant_id
                where s.tenant_id = p_tenant and s.platform = p_canal and (s.external_post_id = p_publicacion or s.external_url like '%/video/' || p_publicacion) and p_publicacion ~ '^[0-9]{8,25}$' order by s.created_at desc limit 1),
    'asociaciones', coalesce((select jsonb_agg(jsonb_build_object('tenant_id', x.tenant_id, 'canal', u.canal, 'estado', x.estado, 'codigo', x.codigo, 'pieza', x.pieza, 'marca', x.marca, 'modelo', x.modelo, 'variante', x.variante, 'revisar_en', x.revisar_en))
                from luna_conocimiento.publicaciones u join luna_conocimiento.publicacion_productos x on x.publicacion = u.id and x.tenant_id = u.tenant_id
                where u.tenant_id = p_tenant and u.canal = p_canal and u.publicacion_id = p_publicacion and x.estado in ('propuesta', 'aprobada')), '[]'::jsonb))
$f$;
-- Luna solo PROPONE; aprobar es de una persona.
create or replace function public.luna326_video_proponer(p_tenant uuid, p jsonb) returns uuid
language plpgsql security definer set search_path to '' as $f$
declare v uuid; r uuid;
begin
  if coalesce(p->>'publicacion_id', '') !~ '^[0-9]{8,25}$' then raise exception 'id de publicación inválido'; end if;
  insert into luna_conocimiento.publicaciones (tenant_id, canal, cuenta, publicacion_id) values (p_tenant, p->>'canal', coalesce(p->>'cuenta', '-'), p->>'publicacion_id')
  on conflict (tenant_id, canal, publicacion_id) do update set cuenta = excluded.cuenta returning id into v;
  insert into luna_conocimiento.publicacion_productos (tenant_id, publicacion, codigo, pieza, marca, modelo, evidencia) values (p_tenant, v, nullif(p->>'codigo', ''), nullif(p->>'pieza', ''), nullif(p->>'marca', ''), nullif(p->>'modelo', ''), coalesce(p->'evidencia', '{}'))
  on conflict do nothing returning id into r;
  return r;
end $f$;
create or replace function public.luna326_video_decidir(p_id uuid, p_estado text, p_datos jsonb default '{}') returns jsonb
language plpgsql security definer set search_path to '' as $f$
declare v_t uuid := public._luna_motor_admin(); r luna_conocimiento.publicacion_productos%rowtype; v_p record;
begin
  if v_t is null then raise exception 'solo el dueño o un administrador' using errcode = '42501'; end if;
  if p_estado not in ('aprobada', 'rechazada', 'retirada') then raise exception 'estado inválido'; end if;
  if nullif(p_datos->>'codigo', '') is not null then
    select id, codigo into v_p from public.productos where tenant_id = v_t and codigo = p_datos->>'codigo' order by id limit 1;
    if not found then raise exception 'ese código no es de tu empresa'; end if;
  end if;
  update luna_conocimiento.publicacion_productos set estado = p_estado, codigo = coalesce(nullif(p_datos->>'codigo', ''), codigo), producto_id = coalesce((select id from public.productos where tenant_id = v_t and codigo = p_datos->>'codigo' order by id limit 1), producto_id),
    pieza = coalesce(nullif(p_datos->>'pieza', ''), pieza), variante = coalesce(nullif(p_datos->>'variante', ''), variante), presentacion = coalesce(nullif(p_datos->>'presentacion', ''), presentacion),
    aprobado_por = case when p_estado = 'aprobada' then auth.uid() end, aprobado_en = case when p_estado = 'aprobada' then now() end, revisar_en = case when p_estado = 'aprobada' then now() + interval '180 days' end
   where id = p_id and tenant_id = v_t returning * into r;
  if not found then raise exception 'esa asociación no es de tu empresa'; end if;
  return jsonb_build_object('ok', true, 'id', r.id, 'estado', r.estado, 'codigo', r.codigo);
end $f$;

-- ── 5. Oportunidades: lo que pidió un cliente no desaparece porque se derivó, se omitió o estaba cerrado ──
create table if not exists luna_prod.oportunidades (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null, conversation_id uuid not null references public.sales_conversations(id) on delete cascade, canal text not null, message_id uuid,
  estado text not null, abierta boolean not null default true, prioridad text not null default 'media', solicitud text, solicitudes jsonb not null default '[]', moto text, informacion jsonb not null default '{}',
  motivo text, motivo_omision text, dato_faltante text[] not null default '{}', busquedas jsonb not null default '[]', hallazgos jsonb not null default '[]', accion_recomendada text, sugerencia jsonb,
  responsable uuid, fuera_de_horario boolean not null default false, creada_en timestamptz not null default now(), actualizada_en timestamptz not null default now(), resuelta_en timestamptz, resuelta_por uuid);
create unique index if not exists oportunidades_una_abierta on luna_prod.oportunidades (conversation_id) where abierta;
create index if not exists oportunidades_bandeja on luna_prod.oportunidades (tenant_id, abierta, canal, actualizada_en desc);

create or replace function public.luna326_oportunidad(p_tenant uuid, p_conversation_id uuid, p_message_id uuid, p jsonb) returns uuid
language plpgsql security definer set search_path to '' as $f$
declare v uuid; v_canal text;
begin
  select platform into v_canal from public.sales_conversations where id = p_conversation_id and tenant_id = p_tenant;
  if not found then raise exception 'la conversación no es de esa empresa'; end if;
  if p->>'estado' in ('resuelta', 'agradecimiento', 'despedida', 'reaccion', 'spam', 'personal', 'sin_solicitud') then
    update luna_prod.oportunidades set abierta = false, estado = 'resuelta', resuelta_en = now(), actualizada_en = now() where conversation_id = p_conversation_id and abierta and p->>'estado' = 'resuelta' returning id into v;
    return v;
  end if;
  insert into luna_prod.oportunidades as o (tenant_id, conversation_id, canal, message_id, estado, prioridad, solicitud, solicitudes, moto, informacion, motivo, motivo_omision, dato_faltante, busquedas, hallazgos, accion_recomendada, sugerencia, fuera_de_horario)
  values (p_tenant, p_conversation_id, v_canal, p_message_id, p->>'estado', coalesce(p->>'prioridad', 'media'), left(p->>'solicitud', 400), coalesce(p->'solicitudes', '[]'), p->>'moto', coalesce(p->'informacion_dada', '{}'), left(p->>'motivo', 300),
    left(p->>'motivo_omision', 300), coalesce(array(select jsonb_array_elements_text(p->'dato_faltante')), '{}'), coalesce(p->'busquedas', '[]'), coalesce(p->'hallazgos', '[]'), left(p->>'accion_recomendada', 300), nullif(p->'sugerencia', 'null'::jsonb), coalesce((p->>'fuera_de_horario')::boolean, false))
  on conflict (conversation_id) where abierta do update set message_id = excluded.message_id, estado = excluded.estado, prioridad = excluded.prioridad, solicitud = excluded.solicitud,
    solicitudes = case when jsonb_array_length(excluded.solicitudes) > 0 then excluded.solicitudes else o.solicitudes end, moto = coalesce(excluded.moto, o.moto), informacion = o.informacion || excluded.informacion, motivo = excluded.motivo,
    motivo_omision = excluded.motivo_omision, dato_faltante = excluded.dato_faltante, busquedas = case when jsonb_array_length(excluded.busquedas) > 0 then excluded.busquedas else o.busquedas end,
    hallazgos = case when jsonb_array_length(excluded.hallazgos) > 0 then excluded.hallazgos else o.hallazgos end, accion_recomendada = excluded.accion_recomendada, sugerencia = excluded.sugerencia, fuera_de_horario = excluded.fuera_de_horario, actualizada_en = now()
  returning id into v;
  return v;
end $f$;
create or replace function public.luna326_oportunidades(p_canal text default null, p_abiertas boolean default true) returns setof luna_prod.oportunidades
language sql stable security definer set search_path to '' as $f$
  select o.* from luna_prod.oportunidades o where public._luna_es_miembro() and o.tenant_id = public.get_user_tenant() and (p_canal is null or o.canal = p_canal) and (p_abiertas is null or o.abierta = p_abiertas)
  order by o.abierta desc, o.actualizada_en desc limit 200
$f$;
create or replace function public.luna326_oportunidad_accion(p_id uuid, p_accion text, p_responsable uuid default null) returns jsonb
language plpgsql security definer set search_path to '' as $f$
declare r luna_prod.oportunidades%rowtype; v_t uuid := public.get_user_tenant();
begin
  if not public._luna_es_miembro() or v_t is null then raise exception 'sin permiso' using errcode = '42501'; end if;
  if p_accion = 'asignar' then
    if not exists (select 1 from public.profiles x where x.id = p_responsable and x.tenant_id = v_t) then raise exception 'esa persona no es de tu empresa'; end if;
    update luna_prod.oportunidades set responsable = p_responsable, actualizada_en = now() where id = p_id and tenant_id = v_t returning * into r;
  elsif p_accion = 'resolver' then update luna_prod.oportunidades set abierta = false, estado = 'resuelta', resuelta_en = now(), resuelta_por = auth.uid(), actualizada_en = now() where id = p_id and tenant_id = v_t returning * into r;
  else raise exception 'acción inválida'; end if;
  if r.id is null then raise exception 'esa oportunidad no es de tu empresa'; end if;
  return jsonb_build_object('ok', true, 'id', r.id, 'estado', r.estado, 'abierta', r.abierta);
end $f$;

-- ── 6. Permisos: nada directo; las funciones de servicio solo para service_role ──
alter table luna_prod.canales enable row level security; alter table luna_prod.canales_historial enable row level security; alter table luna_prod.oportunidades enable row level security;
alter table luna_conocimiento.publicaciones enable row level security; alter table luna_conocimiento.publicacion_productos enable row level security;
revoke all on luna_prod.canales, luna_prod.canales_historial, luna_prod.oportunidades, luna_conocimiento.publicaciones, luna_conocimiento.publicacion_productos from public, anon, authenticated;
do $g$ declare f text; begin
  foreach f in array array['_luna_canal_motor(uuid,text,int)', 'luna_prod_salud_canal(uuid,text)', 'luna326_video(uuid,text,text)', 'luna326_video_proponer(uuid,jsonb)', 'luna326_oportunidad(uuid,uuid,uuid,jsonb)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated'; execute 'grant execute on function public.' || f || ' to service_role'; end loop;
  foreach f in array array['luna_prod_canal_cambiar(text,text,int,boolean,text)', 'luna326_video_decidir(uuid,text,jsonb)', 'luna326_oportunidades(text,boolean)', 'luna326_oportunidad_accion(uuid,text,uuid)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon'; execute 'grant execute on function public.' || f || ' to authenticated'; end loop;
end $g$;

-- ── 7. TikTok en simulación (cero envíos del motor nuevo). WhatsApp, Instagram y Messenger: sin fila = sin cambios ──
insert into luna_prod.canales (tenant_id, canal, modo, porcentaje, version, tope_usd_dia, motivo)
values ('00000000-0000-0000-0000-000000000001', 'tiktok', 'simulacion', 0, 'luna-3.2.6', 1, 'etapa 3.2.6: preparada, sin activar') on conflict do nothing;
commit;
