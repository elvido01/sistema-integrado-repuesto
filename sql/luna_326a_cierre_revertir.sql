-- Reversión de sql/luna_326a_cierre.sql: vuelve a dejar 3.2.6 (una abierta por conversación y sus funciones). Para quitar todo, correr después
-- sql/luna_326_canales_revertir.sql. El historial de la bandeja y los datos agregados a los videos se pierden: exportarlos antes si hacen falta.
begin;
drop function if exists public.luna326_oportunidad_accion(uuid,text,jsonb), public.luna326_oportunidades(text,text), public.luna326_oportunidad(uuid,uuid,uuid,jsonb), public.luna326_videos(text), public.luna326_video_decidir(uuid,text,jsonb,text), public._luna326a_papel(), public._luna326a_clave(text), public._luna326a_estado(text);
drop table if exists luna_prod.oportunidades_historial;
drop index if exists luna_prod.oportunidades_una_por_solicitud;
alter table luna_prod.oportunidades drop constraint if exists oportunidades_estado_ok;
-- 3.2.6 admite UNA abierta por conversación: queda la más reciente; las demás se cierran con el motivo (no se borran).
update luna_prod.oportunidades o set abierta = false, estado = 'resuelta', motivo = 'cerrada al revertir 3.2.6-A: había otra más reciente abierta' where abierta and exists (select 1 from luna_prod.oportunidades x where x.conversation_id = o.conversation_id and x.abierta and (x.actualizada_en, x.id) > (o.actualizada_en, o.id));
alter table luna_prod.oportunidades drop column if exists pieza, drop column if exists pieza_clave, drop column if exists moto_clave, drop column if exists estado_anterior, drop column if exists motivo_resolucion, drop column if exists evidencia, drop column if exists reabierta_en, drop column if exists mensajes;
create unique index if not exists oportunidades_una_abierta on luna_prod.oportunidades (conversation_id) where abierta;
alter table luna_conocimiento.publicaciones drop column if exists estado, drop column if exists veces, drop column if exists contexto, drop column if exists nota, drop column if exists decidido_por, drop column if exists decidido_en, drop column if exists actualizado_en;
alter table luna_conocimiento.publicacion_productos drop column if exists unidad, drop column if exists compatibilidades;
create or replace function public.luna326_video(p_tenant uuid, p_canal text, p_publicacion text) returns jsonb
language sql stable security definer set search_path to '' as $f$
  select jsonb_build_object(
    'propia', (select jsonb_build_object('producto_id', s.producto_id, 'codigo', p.codigo, 'descripcion', left(coalesce(s.description, s.title), 300)) from public.social_posts s join public.productos p on p.id = s.producto_id and p.tenant_id = s.tenant_id
                where s.tenant_id = p_tenant and s.platform = p_canal and (s.external_post_id = p_publicacion or s.external_url like '%/video/' || p_publicacion) and p_publicacion ~ '^[0-9]{8,25}$' order by s.created_at desc limit 1),
    'asociaciones', coalesce((select jsonb_agg(jsonb_build_object('tenant_id', x.tenant_id, 'canal', u.canal, 'estado', x.estado, 'codigo', x.codigo, 'pieza', x.pieza, 'marca', x.marca, 'modelo', x.modelo, 'variante', x.variante, 'revisar_en', x.revisar_en))
                from luna_conocimiento.publicaciones u join luna_conocimiento.publicacion_productos x on x.publicacion = u.id and x.tenant_id = u.tenant_id
                where u.tenant_id = p_tenant and u.canal = p_canal and u.publicacion_id = p_publicacion and x.estado in ('propuesta', 'aprobada')), '[]'::jsonb))
$f$;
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
do $g$ declare f text; begin
  foreach f in array array['luna326_video(uuid,text,text)', 'luna326_video_proponer(uuid,jsonb)', 'luna326_oportunidad(uuid,uuid,uuid,jsonb)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated'; execute 'grant execute on function public.' || f || ' to service_role'; end loop;
  foreach f in array array['luna326_video_decidir(uuid,text,jsonb)', 'luna326_oportunidades(text,boolean)', 'luna326_oportunidad_accion(uuid,text,uuid)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon'; execute 'grant execute on function public.' || f || ' to authenticated'; end loop;
end $g$;
update luna_prod.canales set version = 'luna-3.2.6' where canal = 'tiktok' and version = 'luna-3.2.6-A';
commit;
