-- Luna 3.2.6-A — bandeja con persistencia real (una oportunidad por SOLICITUD, historial y permisos) y videos en el Centro de Aprendizaje.
-- *** PREPARADO, NO APLICADO. *** Va DESPUÉS de sql/luna_326_canales.sql (se reemplazan sus funciones de oportunidades y videos).
-- No toca ventas, compras, productos, existencias, consentimientos ni ningún canal. No envía nada.
-- Reversión (no borra datos): sql/luna_326b_cierre_revertir_funcional.sql
begin;
select public._luna326_sellar(array['luna326_oportunidad(uuid,uuid,uuid,jsonb)', 'luna326_oportunidades(text,text)', 'luna326_oportunidad_accion(uuid,text,jsonb)', 'luna326_video(uuid,text,text)', 'luna326_video_proponer(uuid,jsonb)', 'luna326_videos(text)', 'luna326_video_decidir(uuid,text,jsonb,text)', '_luna326a_papel()', '_luna326a_papel_de(uuid,uuid)', '_luna326a_edita(uuid,uuid)', '_luna326a_privada(uuid)'], true);

-- ── 1. Oportunidades: una por conversación + pieza + moto. Dos cosas distintas = dos filas; la misma cosa = la misma fila ──
alter table luna_prod.oportunidades add column if not exists pieza text, add column if not exists pieza_clave text, add column if not exists moto_clave text, add column if not exists estado_anterior text,
  add column if not exists motivo_resolucion text, add column if not exists evidencia jsonb not null default '{}', add column if not exists reabierta_en timestamptz, add column if not exists mensajes uuid[] not null default '{}';
drop index if exists luna_prod.oportunidades_una_abierta;
create unique index if not exists oportunidades_una_por_solicitud on luna_prod.oportunidades (conversation_id, coalesce(pieza_clave, ''), coalesce(moto_clave, '')) where abierta;
alter table luna_prod.oportunidades drop constraint if exists oportunidades_estado_ok;
alter table luna_prod.oportunidades add constraint oportunidades_estado_ok check (estado in ('pendiente_respuesta', 'esperando_vendedor', 'esperando_identificacion', 'esperando_precio', 'esperando_disponibilidad',
  'esperando_cliente', 'compromiso_pendiente', 'envio_fallido', 'resuelta', 'descartada') and (abierta = (estado not in ('resuelta', 'descartada'))));
create table if not exists luna_prod.oportunidades_historial (
  id bigint generated always as identity primary key, oportunidad_id uuid not null references luna_prod.oportunidades(id) on delete cascade, tenant_id uuid not null, accion text not null,
  estado_antes text, estado_despues text, responsable_antes uuid, responsable_despues uuid, motivo text, evidencia jsonb not null default '{}', por uuid, creado_en timestamptz not null default clock_timestamp());
create index if not exists oportunidades_historial_op on luna_prod.oportunidades_historial (oportunidad_id, id);
alter table luna_prod.oportunidades_historial enable row level security; revoke all on luna_prod.oportunidades_historial from public, anon, authenticated;

create or replace function public._luna326a_clave(t text) returns text language sql immutable set search_path to '' as $f$
  select nullif(trim(regexp_replace(translate(lower(coalesce(t, '')), 'áéíóúüñ', 'aeiouun'), '[^a-z0-9]+', ' ', 'g')), '') $f$;
create or replace function public._luna326a_estado(e text) returns text language sql immutable set search_path to '' as $f$
  select case when e in ('pendiente_respuesta', 'esperando_vendedor', 'esperando_identificacion', 'esperando_precio', 'esperando_disponibilidad', 'esperando_cliente', 'compromiso_pendiente', 'envio_fallido') then e
    when e in ('foto_pendiente', 'video_pendiente') then 'esperando_identificacion' when e in ('compromiso_vencido', 'esperando_confirmacion') then 'compromiso_pendiente' when e = 'atencion_humana' then 'esperando_vendedor' else 'pendiente_respuesta' end $f$;

-- p = la oportunidad que arma el turno (con `solicitudes`) + `mencionadas`: claves de las piezas que el cliente nombró EN ESTE mensaje.
-- Un webhook repetido o un cliente que insiste actualiza; una solicitud ya cerrada solo vuelve a abrirse si el cliente la vuelve a nombrar.
drop function if exists public.luna326_oportunidad(uuid, uuid, uuid, jsonb);
create function public.luna326_oportunidad(p_tenant uuid, p_conversation_id uuid, p_message_id uuid, p jsonb) returns uuid[]
language plpgsql security definer set search_path to '' as $f$
declare v_canal text; v_ids uuid[] := '{}'; s jsonb; o luna_prod.oportunidades%rowtype; k text; m text; est text; n int; pide text[]; vid uuid;
begin
  select platform into v_canal from public.sales_conversations where id = p_conversation_id and tenant_id = p_tenant;
  if not found then raise exception 'la conversación no es de esa empresa'; end if;
  perform pg_advisory_xact_lock(hashtextextended('luna326a:' || p_conversation_id::text, 0));
  -- «gracias», una despedida o una reacción no abren ni cierran nada: resolver es de una persona.
  if p->>'estado' in ('resuelta', 'agradecimiento', 'despedida', 'reaccion', 'spam', 'personal', 'sin_solicitud') then return v_ids; end if;
  est := public._luna326a_estado(p->>'estado');
  pide := coalesce(array(select public._luna326a_clave(x) from jsonb_array_elements_text(case jsonb_typeof(p->'mencionadas') when 'array' then p->'mencionadas' else '[]'::jsonb end) x), '{}');
  for s in select x from jsonb_array_elements(case when jsonb_typeof(p->'solicitudes') = 'array' and jsonb_array_length(p->'solicitudes') > 0 then p->'solicitudes' else '[{}]'::jsonb end) x loop
    if s ? 'asunto' and s->>'pieza' is null then continue; end if; -- la dirección se contesta: no es una venta pendiente
    k := case when s->>'resultado' = 'pieza_sin_identificar' then null else public._luna326a_clave(s->>'pieza') end;
    m := public._luna326a_clave(nullif(s->>'moto', '')); if s->>'moto' like '%(hipótesis)%' then m := null; end if;
    -- La misma solicitud: igual pieza y la misma moto (o una de las dos todavía sin moto); o una sin identificar que ahora ya se sabe qué es.
    select * into o from luna_prod.oportunidades x where x.conversation_id = p_conversation_id and x.abierta and ((x.pieza_clave is not distinct from k and (x.moto_clave is not distinct from m or x.moto_clave is null or m is null
        or x.moto_clave like m || ' %' or m like x.moto_clave || ' %' or m like '% ' || x.moto_clave)) or (x.pieza_clave is null and k is not null and not (x.id = any (v_ids))))
     order by (x.pieza_clave is not distinct from k) desc, (x.moto_clave is not distinct from m) desc, x.creada_en limit 1 for update;
    if not found then
      select count(*) into n from luna_prod.oportunidades x where x.conversation_id = p_conversation_id and not x.abierta and x.pieza_clave is not distinct from k;
      -- Ya se cerró una igual y en este mensaje no la nombró (o es el mismo mensaje): no se reabre sola.
      if n > 0 and (not exists (select 1 from unnest(pide) y where k = y or k like y || ' %' or y like k || ' %') or exists (select 1 from luna_prod.oportunidades x where x.conversation_id = p_conversation_id and not x.abierta and x.pieza_clave is not distinct from k and p_message_id = any (x.mensajes))) then continue; end if;
      insert into luna_prod.oportunidades (tenant_id, conversation_id, canal, message_id, estado, pieza, pieza_clave, moto_clave, moto, solicitud, mensajes)
        values (p_tenant, p_conversation_id, v_canal, p_message_id, est, s->>'pieza', k, m, nullif(s->>'moto', ''), left(p->>'solicitud', 400), '{}') returning * into o;
      insert into luna_prod.oportunidades_historial (oportunidad_id, tenant_id, accion, estado_despues, motivo, evidencia) values (o.id, p_tenant, 'creada', est, left(p->>'motivo', 300), jsonb_build_object('mensaje', p_message_id));
    end if;
    vid := o.id;
    update luna_prod.oportunidades x set message_id = coalesce(p_message_id, x.message_id), mensajes = case when p_message_id is null or p_message_id = any (x.mensajes) then x.mensajes else (x.mensajes || p_message_id)[greatest(1, cardinality(x.mensajes) - 18):] end,
      estado_anterior = case when x.estado <> est then x.estado else x.estado_anterior end, estado = est, prioridad = coalesce(p->>'prioridad', x.prioridad), solicitud = coalesce(left(p->>'solicitud', 400), x.solicitud),
      pieza = coalesce(case when k is not null then s->>'pieza' end, x.pieza, s->>'pieza'), pieza_clave = coalesce(k, x.pieza_clave), moto = coalesce(nullif(s->>'moto', ''), x.moto), moto_clave = coalesce(m, x.moto_clave),
      solicitudes = case when s = '{}'::jsonb then x.solicitudes else jsonb_build_array(s) end, informacion = x.informacion || coalesce(p->'informacion_dada', '{}'), motivo = left(p->>'motivo', 300), motivo_omision = left(p->>'motivo_omision', 300),
      dato_faltante = coalesce(array(select jsonb_array_elements_text(case jsonb_typeof(p->'dato_faltante') when 'array' then p->'dato_faltante' else '[]'::jsonb end)), '{}'),
      busquedas = coalesce(nullif((select jsonb_agg(b) from jsonb_array_elements(coalesce(p->'busquedas', '[]')) b where s->>'pieza' is null or b->>'pieza' is null or b->>'pieza' = s->>'pieza'), '[]'), x.busquedas),
      hallazgos = coalesce(nullif((select jsonb_agg(h) from jsonb_array_elements(coalesce(p->'hallazgos', '[]')) h where s->>'pieza' is null or h->>'pieza' = s->>'pieza'), '[]'), x.hallazgos),
      accion_recomendada = left(p->>'accion_recomendada', 300), sugerencia = coalesce(nullif(p->'sugerencia', 'null'::jsonb), x.sugerencia), fuera_de_horario = coalesce((p->>'fuera_de_horario')::boolean, false),
      evidencia = x.evidencia || jsonb_strip_nulls(jsonb_build_object('producto_anterior', nullif(p->'historico', 'null'::jsonb), 'fotos', nullif(p->'fotos', 'null'::jsonb))), actualizada_en = clock_timestamp()
     where x.id = vid;
    if o.estado <> est then insert into luna_prod.oportunidades_historial (oportunidad_id, tenant_id, accion, estado_antes, estado_despues, motivo, evidencia) values (vid, p_tenant, 'el cliente escribió', o.estado, est, left(p->>'motivo', 300), jsonb_build_object('mensaje', p_message_id)); end if;
    v_ids := v_ids || vid;
  end loop;
  return v_ids;
end $f$;

-- ── 2. Quién puede qué (3.2.6-B). Denegar por defecto: pertenecer a la empresa NO da acceso al CRM ──
-- La misma regla de la pantalla (RouteGuard/canAccess): dueño o administrador, o permiso explícito «whatsapp-crm» en user_module_permissions.
-- El papel sale de la empresa ACTIVA. usuarios_empresas.rol = 'vendedor' es el valor que se le pone a cualquiera: por sí solo no dice nada.
-- can_view = consultar · can_edit = tomar, cambiar estado, resolver. Módulo apagado para la empresa, cuenta suspendida o borrada: nada.
create or replace function public._luna326a_papel_de(p_user uuid, p_tenant uuid) returns text language sql stable security definer set search_path to '' as $f$
  select case
    when p_user is null or p_tenant is null or cardinality(r) = 0 then null
    when not exists (select 1 from auth.users a where a.id = p_user and a.deleted_at is null and (a.banned_until is null or a.banned_until <= now())) then null
    when exists (select 1 from public.config_empresa c where c.tenant_id = p_tenant and 'whatsapp-crm' = any (coalesce(c.modulos_deshabilitados, '{}'::text[]))) then null
    when r && array['owner', 'admin'] then 'administrador'
    when not exists (select 1 from public.user_module_permissions m where m.user_id = p_user and m.module_key = 'whatsapp-crm' and m.can_view) then null
    when r && array['gerente', 'supervisor'] then 'supervisor'
    else 'vendedor' end
  from (select array(select lower(coalesce(ue.rol, '')) from public.usuarios_empresas ue where ue.user_id = p_user and ue.tenant_id = p_tenant
                     union select lower(coalesce(p.role, '')) from public.profiles p where p.id = p_user and p.tenant_id = p_tenant) r) x $f$;
create or replace function public._luna326a_edita(p_user uuid, p_tenant uuid) returns boolean language sql stable security definer set search_path to '' as $f$
  select coalesce(p = 'administrador' or (p is not null and exists (select 1 from public.user_module_permissions m where m.user_id = p_user and m.module_key = 'whatsapp-crm' and m.can_view and m.can_edit)), false)
  from (select public._luna326a_papel_de(p_user, p_tenant) p) x $f$;
create or replace function public._luna326a_papel() returns text language sql stable security definer set search_path to '' as $f$ select public._luna326a_papel_de(auth.uid(), public.get_user_tenant()) $f$;
-- Conversación personal, interna o de un suplidor (la marcó una persona): solo la ve el dueño o administrador. Si no se sabe el modo, se trata como privada.
create or replace function public._luna326a_privada(p_conv uuid) returns boolean language sql stable security definer set search_path to '' as $f$
  select coalesce(public._luna_contacto_estado(p_conv)->>'modo', 'personal') in ('personal', 'interno', 'suplidor') $f$;

drop function if exists public.luna326_oportunidad_accion(uuid, text, uuid), public.luna326_oportunidades(text, boolean);
create or replace function public.luna326_oportunidades(p_canal text default null, p_cuales text default 'abiertas') returns jsonb
language plpgsql stable security definer set search_path to '' as $f$
declare v_t uuid := public.get_user_tenant(); v_p text := public._luna326a_papel();
begin
  if v_p is null then raise exception 'sin permiso' using errcode = '42501'; end if;
  if p_cuales is null or p_cuales not in ('abiertas', 'cerradas', 'todas') then raise exception 'filtro inválido'; end if;
  return jsonb_build_object('papel', v_p, 'yo', auth.uid(), 'edita', public._luna326a_edita(auth.uid(), v_t),
    -- Solo quien puede asignar recibe nombres, y solo de personas activas que pueden atender el CRM.
    'personas', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'nombre', coalesce(p.full_name, 'Sin nombre')) order by p.full_name), '[]') from public.profiles p
       where v_p in ('administrador', 'supervisor') and (p.tenant_id = v_t or exists (select 1 from public.usuarios_empresas ue where ue.user_id = p.id and ue.tenant_id = v_t)) and public._luna326a_edita(p.id, v_t)),
    'filas', (select coalesce(jsonb_agg(f order by abierta desc, orden, desde), '[]') from (select o.abierta, case o.prioridad when 'alta' then 0 when 'media' then 1 else 2 end orden, o.creada_en desde,
        to_jsonb(o) - 'tenant_id' || jsonb_build_object('cliente', coalesce(c.customer_name, 'Cliente'), 'responsable_nombre', r.full_name, 'resuelta_por_nombre', q.full_name,
          'historial', (select coalesce(jsonb_agg(jsonb_build_object('accion', h.accion, 'antes', h.estado_antes, 'despues', h.estado_despues, 'motivo', h.motivo, 'por', u.full_name, 'a', a.full_name, 'en', h.creado_en) order by h.id), '[]')
             from (select * from luna_prod.oportunidades_historial z where z.oportunidad_id = o.id order by z.id desc limit 20) h left join public.profiles u on u.id = h.por left join public.profiles a on a.id = h.responsable_despues and h.accion in ('asignar', 'tomar'))) f
      from luna_prod.oportunidades o join public.sales_conversations c on c.id = o.conversation_id left join public.profiles r on r.id = o.responsable left join public.profiles q on q.id = o.resuelta_por
      where o.tenant_id = v_t and (p_canal is null or o.canal = p_canal) and (p_cuales = 'todas' or o.abierta = (p_cuales = 'abiertas'))
        -- Vendedor: lo suyo y lo que está libre para tomar. Lo de otra persona no lo ve.
        and (v_p <> 'vendedor' or o.responsable = auth.uid() or (o.responsable is null and o.abierta))
        and (v_p = 'administrador' or not public._luna326a_privada(o.conversation_id)) order by o.abierta desc, o.actualizada_en desc limit 300) x));
end $f$;

-- Vendedor: toma lo que está libre y trabaja lo suyo. Supervisor y administrador: asignan, reabren y descartan. Nada escribe al cliente.
-- Lo que no puede ver contesta igual que lo que no existe: no se confirma que esté ahí.
create or replace function public.luna326_oportunidad_accion(p_id uuid, p_accion text, p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path to '' as $f$
declare o luna_prod.oportunidades%rowtype; v_t uuid := public.get_user_tenant(); v_p text := public._luna326a_papel(); yo uuid := auth.uid(); v_m text := nullif(trim(p->>'motivo'), ''); v_e text; v_r uuid; e0 text; r0 uuid; jefe boolean;
begin
  if v_p is null or not public._luna326a_edita(yo, v_t) then raise exception 'sin permiso' using errcode = '42501'; end if;
  jefe := v_p in ('administrador', 'supervisor');
  select * into o from luna_prod.oportunidades where id = p_id and tenant_id = v_t for update;
  if not found or (v_p <> 'administrador' and public._luna326a_privada(o.conversation_id)) then raise exception 'esa oportunidad no existe o no la puedes ver' using errcode = '42501'; end if;
  if not jefe and o.responsable is distinct from yo then
    if o.responsable is not null then raise exception 'la está atendiendo otra persona' using errcode = '42501'; end if;
    if p_accion is distinct from 'tomar' then raise exception 'primero tómala' using errcode = '42501'; end if;
  end if;
  v_e := o.estado; v_r := o.responsable; e0 := o.estado; r0 := o.responsable;
  if p_accion in ('asignar', 'tomar', 'estado', 'resolver', 'descartar') and not o.abierta then raise exception 'está cerrada: primero hay que reabrirla'; end if;
  if p_accion = 'tomar' then v_r := yo;
  elsif p_accion = 'asignar' then
    if not jefe then raise exception 'asignar a otra persona es del supervisor o el administrador' using errcode = '42501'; end if;
    v_r := nullif(p->>'responsable', '')::uuid;
    if v_r is not null and not public._luna326a_edita(v_r, v_t) then raise exception 'esa persona no puede atender el CRM de tu empresa' using errcode = '42501'; end if;
  elsif p_accion = 'estado' then
    v_e := p->>'estado'; if v_e is null or v_e not in ('pendiente_respuesta', 'esperando_vendedor', 'esperando_identificacion', 'esperando_precio', 'esperando_disponibilidad', 'esperando_cliente', 'compromiso_pendiente') then raise exception 'estado inválido'; end if;
  elsif p_accion in ('resolver', 'descartar') then
    if p_accion = 'descartar' and not jefe then raise exception 'descartar es del supervisor o el administrador' using errcode = '42501'; end if;
    if v_m is null then raise exception 'escribe el motivo'; end if;
    v_e := case p_accion when 'resolver' then 'resuelta' else 'descartada' end;
  elsif p_accion = 'reabrir' then
    if not jefe then raise exception 'reabrir es del supervisor o el administrador' using errcode = '42501'; end if;
    if o.abierta then raise exception 'ya está abierta'; end if;
    if exists (select 1 from luna_prod.oportunidades x where x.conversation_id = o.conversation_id and x.abierta and x.pieza_clave is not distinct from o.pieza_clave and x.moto_clave is not distinct from o.moto_clave) then raise exception 'el cliente ya volvió a pedirla: hay una abierta igual'; end if;
    v_e := case when o.estado_anterior in ('esperando_identificacion', 'esperando_precio', 'esperando_disponibilidad', 'compromiso_pendiente') then o.estado_anterior else 'esperando_vendedor' end;
  else raise exception 'acción inválida'; end if;
  -- Reabrir algo de quien ya no puede atender: vuelve a quedar libre.
  if p_accion = 'reabrir' and v_r is not null and not public._luna326a_edita(v_r, v_t) then v_r := null; end if;
  update luna_prod.oportunidades x set estado = v_e, abierta = v_e not in ('resuelta', 'descartada'), estado_anterior = case when v_e <> o.estado then o.estado else x.estado_anterior end, responsable = v_r, actualizada_en = clock_timestamp(),
    motivo_resolucion = case when p_accion in ('resolver', 'descartar') then left(v_m, 400) else x.motivo_resolucion end, resuelta_en = case when p_accion in ('resolver', 'descartar') then now() when p_accion = 'reabrir' then null else x.resuelta_en end,
    resuelta_por = case when p_accion in ('resolver', 'descartar') then yo when p_accion = 'reabrir' then null else x.resuelta_por end, reabierta_en = case when p_accion = 'reabrir' then now() else x.reabierta_en end where x.id = p_id returning * into o;
  insert into luna_prod.oportunidades_historial (oportunidad_id, tenant_id, accion, estado_antes, estado_despues, responsable_antes, responsable_despues, motivo, evidencia, por)
    values (p_id, v_t, p_accion, e0, o.estado, r0, v_r, left(v_m, 400), case when jsonb_typeof(p->'evidencia') = 'object' then p->'evidencia' else '{}' end, yo);
  return jsonb_build_object('ok', true, 'id', o.id, 'estado', o.estado, 'abierta', o.abierta, 'responsable', o.responsable, 'actualizada_en', o.actualizada_en);
end $f$;

-- ── 3. Videos: Luna pregunta «¿a qué producto corresponde?» y una persona decide. Sin precios ni existencias ──
alter table luna_conocimiento.publicaciones add column if not exists estado text not null default 'pendiente' check (estado in ('pendiente', 'identificada', 'insuficiente', 'rechazada')), add column if not exists veces int not null default 1,
  add column if not exists contexto jsonb not null default '[]', add column if not exists nota text, add column if not exists decidido_por uuid, add column if not exists decidido_en timestamptz, add column if not exists actualizado_en timestamptz not null default now();
alter table luna_conocimiento.publicacion_productos add column if not exists unidad text check (unidad in ('unidad', 'juego', 'kit')), add column if not exists compatibilidades text;

create or replace function public.luna326_video(p_tenant uuid, p_canal text, p_publicacion text) returns jsonb
language sql stable security definer set search_path to '' as $f$
  select jsonb_build_object(
    'propia', (select jsonb_build_object('producto_id', s.producto_id, 'codigo', p.codigo, 'descripcion', left(coalesce(s.description, s.title), 300)) from public.social_posts s join public.productos p on p.id = s.producto_id and p.tenant_id = s.tenant_id
                where s.tenant_id = p_tenant and s.platform = p_canal and (s.external_post_id = p_publicacion or s.external_url like '%/video/' || p_publicacion) and p_publicacion ~ '^[0-9]{8,25}$' order by s.created_at desc limit 1),
    -- El código vigente sale del producto (si lo renombraron, el de hoy); un producto que ya no existe no se recupera.
    'asociaciones', coalesce((select jsonb_agg(jsonb_build_object('tenant_id', x.tenant_id, 'canal', u.canal, 'estado', x.estado, 'codigo', coalesce(p.codigo, x.codigo), 'pieza', x.pieza, 'marca', x.marca, 'modelo', x.modelo, 'variante', x.variante, 'unidad', x.unidad, 'compatibilidades', x.compatibilidades, 'revisar_en', x.revisar_en) order by x.creado_en, x.id)
                from luna_conocimiento.publicaciones u join luna_conocimiento.publicacion_productos x on x.publicacion = u.id and x.tenant_id = u.tenant_id left join public.productos p on p.id = x.producto_id and p.tenant_id = x.tenant_id
                where u.tenant_id = p_tenant and u.canal = p_canal and u.publicacion_id = p_publicacion and x.estado in ('propuesta', 'aprobada') and (x.producto_id is null or p.id is not null)), '[]'::jsonb))
$f$;

-- Luna registra la duda (con o sin pieza) y, si el cliente dijo qué quería, una PROPUESTA. Nunca aprueba.
create or replace function public.luna326_video_proponer(p_tenant uuid, p jsonb) returns uuid
language plpgsql security definer set search_path to '' as $f$
declare v uuid; v_c jsonb := case when nullif(trim(p->>'dijo'), '') is null then '[]'::jsonb else jsonb_build_array(jsonb_build_object('dijo', left(p->>'dijo', 200), 'mensaje', p->'evidencia'->>'mensaje_id')) end;
begin
  if coalesce(p->>'publicacion_id', '') !~ '^[0-9]{8,25}$' then raise exception 'id de publicación inválido'; end if;
  insert into luna_conocimiento.publicaciones as u (tenant_id, canal, cuenta, publicacion_id, descripcion, contexto) values (p_tenant, p->>'canal', coalesce(p->>'cuenta', '-'), p->>'publicacion_id', left(p->>'descripcion', 1000), v_c)
  on conflict (tenant_id, canal, publicacion_id) do update set veces = u.veces + 1, descripcion = coalesce(u.descripcion, excluded.descripcion), actualizado_en = now(),
    contexto = case when v_c = '[]'::jsonb or u.contexto @> v_c or jsonb_array_length(u.contexto) >= 5 then u.contexto else u.contexto || v_c end returning id into v;
  if nullif(p->>'pieza', '') is not null or nullif(p->>'codigo', '') is not null then
    insert into luna_conocimiento.publicacion_productos (tenant_id, publicacion, codigo, pieza, marca, modelo, evidencia) values (p_tenant, v, nullif(p->>'codigo', ''), nullif(p->>'pieza', ''), nullif(p->>'marca', ''), nullif(p->>'modelo', ''), coalesce(p->'evidencia', '{}')) on conflict do nothing;
  end if;
  return v;
end $f$;

create or replace function public.luna326_videos(p_estado text default 'pendiente') returns jsonb
language plpgsql stable security definer set search_path to '' as $f$
declare v_t uuid := public._luna_motor_admin();
begin
  if public._luna326a_papel() is distinct from 'administrador' then raise exception 'sin permiso' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'canal', u.canal, 'publicacion_id', u.publicacion_id, 'enlace', case when u.canal = 'tiktok' then 'https://www.tiktok.com/player/v1/' || u.publicacion_id end, 'estado', u.estado, 'veces', u.veces, 'contexto', u.contexto, 'nota', u.nota, 'actualizado_en', u.actualizado_en,
      -- Miniatura y descripción: solo si la publicación es NUESTRA (social_posts); de un video ajeno no hay nada que mostrar.
      'propia', s.id is not null, 'miniatura', s.thumbnail_url, 'descripcion', coalesce(left(coalesce(s.description, s.title), 400), u.descripcion),
      'productos', (select coalesce(jsonb_agg(to_jsonb(x) - 'tenant_id' - 'publicacion' order by x.creado_en, x.id), '[]') from luna_conocimiento.publicacion_productos x where x.publicacion = u.id)) order by u.veces desc, u.actualizado_en desc), '[]')
    from luna_conocimiento.publicaciones u left join lateral (select * from public.social_posts s where s.tenant_id = v_t and s.platform = u.canal and s.external_post_id = u.publicacion_id order by s.created_at desc limit 1) s on true
    where u.tenant_id = v_t and (p_estado is null or u.estado = p_estado));
end $f$;

-- p_decision: aprobar (con uno o varios productos; corregir = volver a aprobar con otros) · rechazar · insuficiente
drop function if exists public.luna326_video_decidir(uuid, text, jsonb);
create or replace function public.luna326_video_decidir(p_publicacion uuid, p_decision text, p_productos jsonb default '[]', p_nota text default null) returns jsonb
language plpgsql security definer set search_path to '' as $f$
declare v_t uuid := public._luna_motor_admin(); u luna_conocimiento.publicaciones%rowtype; x jsonb; pr record; n int := 0; v uuid; ids uuid[] := '{}';
begin
  if public._luna326a_papel() is distinct from 'administrador' then raise exception 'sin permiso' using errcode = '42501'; end if;
  select * into u from luna_conocimiento.publicaciones where id = p_publicacion and tenant_id = v_t for update;
  if not found then raise exception 'ese video no es de tu empresa'; end if;
  if p_decision = 'aprobar' then
    if jsonb_typeof(p_productos) <> 'array' or jsonb_array_length(p_productos) = 0 then raise exception 'elige al menos un producto'; end if;
    if jsonb_array_length(p_productos) > 12 then raise exception 'máximo 12 productos por video'; end if;
    for x in select e from jsonb_array_elements(p_productos) e loop
      select id, codigo into pr from public.productos where tenant_id = v_t and codigo = x->>'codigo' order by id limit 1;
      if not found then raise exception 'el código % no es de tu empresa', coalesce(x->>'codigo', '(vacío)'); end if;
      if nullif(x->>'unidad', '') is not null and x->>'unidad' not in ('unidad', 'juego', 'kit') then raise exception 'unidad inválida'; end if;
      select id into v from luna_conocimiento.publicacion_productos where publicacion = u.id and (producto_id = pr.id or codigo = pr.codigo) order by (producto_id = pr.id) desc nulls last, id limit 1;
      if v is null then insert into luna_conocimiento.publicacion_productos (tenant_id, publicacion, producto_id, codigo, evidencia) values (v_t, u.id, pr.id, pr.codigo, '{"fuente":"persona"}') returning id into v; end if;
      update luna_conocimiento.publicacion_productos set producto_id = pr.id, codigo = pr.codigo, pieza = nullif(left(x->>'pieza', 80), ''), marca = nullif(left(x->>'marca', 60), ''), modelo = nullif(left(x->>'modelo', 80), ''), variante = nullif(left(x->>'variante', 80), ''),
        unidad = nullif(x->>'unidad', ''), compatibilidades = nullif(left(x->>'compatibilidades', 300), ''), estado = 'aprobada', aprobado_por = auth.uid(), aprobado_en = now(), revisar_en = now() + interval '180 days' where id = v;
      ids := ids || v; n := n + 1; v := null;
    end loop;
    update luna_conocimiento.publicacion_productos set estado = case estado when 'aprobada' then 'retirada' else 'rechazada' end, aprobado_por = null, aprobado_en = null where publicacion = u.id and not (id = any (ids)) and estado in ('propuesta', 'aprobada');
  elsif p_decision in ('rechazar', 'insuficiente') then
    update luna_conocimiento.publicacion_productos set estado = case estado when 'aprobada' then 'retirada' else 'rechazada' end, aprobado_por = null, aprobado_en = null where publicacion = u.id and estado in ('propuesta', 'aprobada');
  else raise exception 'decisión inválida'; end if;
  update luna_conocimiento.publicaciones set estado = case p_decision when 'aprobar' then 'identificada' when 'rechazar' then 'rechazada' else 'insuficiente' end, nota = left(p_nota, 400), decidido_por = auth.uid(), decidido_en = now(), actualizado_en = now() where id = u.id;
  return jsonb_build_object('ok', true, 'id', u.id, 'productos', n);
end $f$;

-- ── 4. Permisos ──
do $g$ declare f text; begin
  foreach f in array array['luna326_oportunidad(uuid,uuid,uuid,jsonb)', 'luna326_video(uuid,text,text)', 'luna326_video_proponer(uuid,jsonb)', '_luna326a_clave(text)', '_luna326a_estado(text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated'; execute 'grant execute on function public.' || f || ' to service_role'; end loop;
  foreach f in array array['luna326_oportunidades(text,text)', 'luna326_oportunidad_accion(uuid,text,jsonb)', 'luna326_videos(text)', 'luna326_video_decidir(uuid,text,jsonb,text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon'; execute 'grant execute on function public.' || f || ' to authenticated'; end loop;
  foreach f in array array['_luna326a_papel()', '_luna326a_papel_de(uuid,uuid)', '_luna326a_edita(uuid,uuid)', '_luna326a_privada(uuid)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated, service_role'; end loop;
end $g$;
update luna_prod.canales set version = 'luna-3.2.6-A' where canal = 'tiktok' and version = 'luna-3.2.6';
select public._luna326_sellar(array['luna326_oportunidad(uuid,uuid,uuid,jsonb)', 'luna326_oportunidades(text,text)', 'luna326_oportunidad_accion(uuid,text,jsonb)', 'luna326_video(uuid,text,text)', 'luna326_video_proponer(uuid,jsonb)', 'luna326_videos(text)', 'luna326_video_decidir(uuid,text,jsonb,text)', '_luna326a_papel()', '_luna326a_papel_de(uuid,uuid)', '_luna326a_edita(uuid,uuid)', '_luna326a_privada(uuid)'], false);
commit;
