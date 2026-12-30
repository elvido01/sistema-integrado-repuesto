-- Luna 3.2.6 — piloto POR CANAL, memoria de publicaciones ↔ productos y oportunidades sin atender.
-- *** PREPARADO, NO APLICADO. Se corre solo si Codex y el dueño autorizan la etapa. No toca ventas, compras, productos ni existencias. ***
--
-- Compatibilidad: un canal SIN fila en luna_prod.canales sigue exactamente luna_prod.config (WhatsApp: 3.2.5, 50 %). Esta migración solo
-- crea la fila de TikTok, en «simulacion»: el selector sigue contestando «anterior», o sea que el flujo desplegado no cambia.
-- (3.2.6-B) Las funciones de oportunidades y videos viven solo en sql/luna_326a_cierre.sql: aquí quedaban versiones viejas que solo pedían ser miembro de la empresa.
-- Orden: este archivo → luna_326a_cierre.sql → luna_326b_cierre_sombra.sql. Se puede volver a correr. Volver atrás UN canal de UNA empresa (lo normal):
-- select public.luna_prod_canal_revertir('tiktok', 'motivo');  Retirar 3.2.6 de TODA la plataforma (excepcional): sql/luna_326b_cierre_revertir_plataforma.sql
begin;
do $x$ begin if to_regclass('luna_resguardo.canales') is not null then raise exception 'los datos de 3.2.6 están en luna_resguardo: primero luna_326b_cierre_restaurar_retiro.sql'; end if; end $x$;

-- ── 0. Sello: si otra persona cambió después una función de esta etapa, no se pisa: se detiene y dice cuál ──
create table if not exists luna_prod.sellos_326 (funcion text primary key, md5 text not null, sellado_en timestamptz not null default now());
alter table luna_prod.sellos_326 enable row level security; revoke all on luna_prod.sellos_326 from public, anon, authenticated;
create or replace function public._luna326_sellar(p text[], p_verificar boolean) returns void language plpgsql security definer set search_path to '' as $f$
declare f text; h text; s text;
begin
  foreach f in array p loop
    h := (select md5(replace(pg_get_functiondef(o), E'\r', '')) from (select to_regprocedure('public.' || f) o) x where o is not null);
    select md5 into s from luna_prod.sellos_326 where funcion = f;
    if p_verificar then
      if h is not null and s is not null and h <> s then raise exception 'la función % cambió después de instalarse: revisar antes de reemplazarla', f; end if;
    elsif h is null then raise exception 'falta la función %', f;
    else insert into luna_prod.sellos_326 values (f, h, now()) on conflict (funcion) do update set md5 = excluded.md5, sellado_en = now(); end if;
  end loop;
end $f$;
revoke all on function public._luna326_sellar(text[], boolean) from public, anon, authenticated, service_role;
select public._luna326_sellar(array['_luna_canal_motor(uuid,text,integer)', '_luna_canal_asignar(uuid,text,uuid)', 'luna_prod_salud_canal(uuid,text)', 'luna_prod_canal_cambiar(text,text,integer,boolean,text)', 'luna_prod_canal_revertir(text,text)', '_luna326_rol(uuid,uuid)', '_luna326_admin()'], true);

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

-- (3.2.6-B) Con motor «nuevo» la conversación tiene que existir en luna_prod.conversaciones: sin esa fila luna_prod_tomar nunca da el candado y TikTok no contestaría.
create or replace function public._luna_canal_asignar(p_tenant uuid, p_canal text, p_conversation_id uuid) returns jsonb
language plpgsql security definer set search_path to '' as $f$
declare v_b int := (((hashtext(p_conversation_id::text)::bigint % 100) + 100) % 100)::int; r jsonb := public._luna_canal_motor(p_tenant, p_canal, v_b);
begin
  if r->>'motor' = 'nuevo' then
    insert into luna_prod.conversaciones (conversation_id, tenant_id, asignado, asignado_en, bucket, ultima_actividad) values (p_conversation_id, p_tenant, 'nuevo', now(), v_b, now())
    on conflict (conversation_id) do update set asignado_en = case when luna_prod.conversaciones.asignado is distinct from 'nuevo' then now() else luna_prod.conversaciones.asignado_en end,
      asignado = 'nuevo', bucket = excluded.bucket, ultima_actividad = now(), actualizado_en = now();
  end if;
  return r;
end $f$;

do $patch$
declare d text := replace(pg_get_functiondef('public.luna_prod_motor_para(uuid)'::regprocedure), E'\r\n', E'\n');
  ancla text := E'  select * into v_cfg from luna_prod.config where tenant_id = v_conv.tenant_id;\n';
  nuevo text := E'  -- (3.2.6) piloto por canal: con fila propia manda ella; sin fila, todo igual que antes.\n'
    || E'  if exists (select 1 from luna_prod.canales k where k.tenant_id = v_conv.tenant_id and k.canal = v_conv.platform) then\n'
    || E'    return public._luna_canal_asignar(v_conv.tenant_id, v_conv.platform, p_conversation_id);\n'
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

-- (3.2.6-B.1) Administrador VIGENTE. Una sesión emitida antes no basta: se mira la cuenta, la membresía y el rol de ahora mismo.
-- No se refuerza _luna_motor_admin() porque también manda sobre WhatsApp (luna_motor_cambiar, luna_motor_regresar…): esta es propia de 3.2.6.
-- Qué rol manda: en la empresa de su perfil, profiles.role (es lo único que cambia la pantalla de Usuarios; usuarios_empresas.rol se queda viejo al
-- quitarle el cargo a alguien); en las demás empresas, usuarios_empresas.rol. Sin fila en usuarios_empresas no hay membresía. Lo que falte = nada.
create or replace function public._luna326_rol(p_user uuid, p_tenant uuid) returns text language sql stable security definer set search_path to '' as $f$
  select nullif(lower(trim(case when p.tenant_id = p_tenant then p.role else ue.rol end)), '')
  from auth.users a join public.profiles p on p.id = a.id join public.usuarios_empresas ue on ue.user_id = a.id and ue.tenant_id = p_tenant
  where a.id = p_user and a.deleted_at is null and (a.banned_until is null or a.banned_until <= now()) limit 1 $f$;
create or replace function public._luna326_admin() returns uuid language plpgsql stable security definer set search_path to '' as $f$
declare t uuid := public.get_user_tenant(); u uuid := auth.uid();
begin
  if t is null or u is null then raise exception 'Sin empresa activa' using errcode = '42501'; end if;
  if coalesce(public._luna326_rol(u, t), '') not in ('owner', 'admin') then raise exception 'Solo el dueño o un administrador con la cuenta activa' using errcode = '42501'; end if;
  return t;
end $f$;

-- Cambiar un canal: solo dueño/administrador, con motivo e historial. Si está en emergencia sigue apagado hasta decir p_emergencia => false. WhatsApp NO se maneja por aquí en esta etapa.
create or replace function public.luna_prod_canal_cambiar(p_canal text, p_modo text, p_porcentaje int default 0, p_emergencia boolean default null, p_motivo text default null) returns jsonb
language plpgsql security definer set search_path to '' as $f$
declare v_t uuid := public._luna326_admin(); v_a luna_prod.canales%rowtype; v_d luna_prod.canales%rowtype;
begin
  if p_canal is distinct from 'tiktok' then raise exception 'en esta etapa solo se configura TikTok'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'escribe el motivo'; end if;
  select * into v_a from luna_prod.canales where tenant_id = v_t and canal = p_canal for update;
  if not found then raise exception 'el canal no tiene piloto configurado'; end if;
  update luna_prod.canales set modo = p_modo, porcentaje = coalesce(p_porcentaje, 0), emergencia = coalesce(p_emergencia, emergencia), motivo = left(p_motivo, 300), actualizado_por = auth.uid(), actualizado_en = now()
   where tenant_id = v_t and canal = p_canal returning * into v_d;
  insert into luna_prod.canales_historial (tenant_id, canal, antes, despues, motivo, por) values (v_t, p_canal, to_jsonb(v_a), to_jsonb(v_d), left(p_motivo, 300), auth.uid());
  return to_jsonb(v_d) - 'actualizado_por';
end $f$;

-- (3.2.6-B.1) Volver atrás UN canal de la empresa activa: motor anterior, 0 %, sombra detenida y emergencia puesta. Es la reversión normal.
-- Solo toca la fila de ese canal: ni otras empresas, ni otros canales, ni funciones, ni permisos, ni la bandeja, ni un dato comercial.
-- Repetirla no hace nada. Para volver a encender: luna_prod_canal_cambiar(…, p_emergencia => false, …); la configuración anterior queda en el historial.
create or replace function public.luna_prod_canal_revertir(p_canal text, p_motivo text) returns jsonb
language plpgsql security definer set search_path to '' as $f$
declare v_t uuid := public._luna326_admin(); v_a luna_prod.canales%rowtype; v_d luna_prod.canales%rowtype;
begin
  if p_canal is distinct from 'tiktok' then raise exception 'en esta etapa solo se revierte TikTok'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'escribe el motivo'; end if;
  select * into v_a from luna_prod.canales where tenant_id = v_t and canal = p_canal for update;
  if not found then raise exception 'el canal no tiene piloto configurado'; end if;
  if v_a.modo = 'anterior' and v_a.porcentaje = 0 and v_a.emergencia then return jsonb_build_object('ok', true, 'canal', p_canal, 'ya_estaba', true, 'modo', v_a.modo); end if;
  update luna_prod.canales set modo = 'anterior', porcentaje = 0, emergencia = true, motivo = left('reversión: ' || trim(p_motivo), 300), actualizado_por = auth.uid(), actualizado_en = now()
   where tenant_id = v_t and canal = p_canal returning * into v_d;
  insert into luna_prod.canales_historial (tenant_id, canal, antes, despues, motivo, por) values (v_t, p_canal, to_jsonb(v_a), to_jsonb(v_d), v_d.motivo, auth.uid());
  return jsonb_build_object('ok', true, 'canal', p_canal, 'ya_estaba', false, 'modo', v_d.modo, 'antes', jsonb_build_object('modo', v_a.modo, 'porcentaje', v_a.porcentaje, 'emergencia', v_a.emergencia));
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

-- ── 5. Oportunidades: lo que pidió un cliente no desaparece porque se derivó, se omitió o estaba cerrado ──
create table if not exists luna_prod.oportunidades (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null, conversation_id uuid not null references public.sales_conversations(id) on delete cascade, canal text not null, message_id uuid,
  estado text not null, abierta boolean not null default true, prioridad text not null default 'media', solicitud text, solicitudes jsonb not null default '[]', moto text, informacion jsonb not null default '{}',
  motivo text, motivo_omision text, dato_faltante text[] not null default '{}', busquedas jsonb not null default '[]', hallazgos jsonb not null default '[]', accion_recomendada text, sugerencia jsonb,
  responsable uuid, fuera_de_horario boolean not null default false, creada_en timestamptz not null default now(), actualizada_en timestamptz not null default now(), resuelta_en timestamptz, resuelta_por uuid);
create index if not exists oportunidades_bandeja on luna_prod.oportunidades (tenant_id, abierta, canal, actualizada_en desc);

-- ── 6. Permisos: nada directo; las funciones de servicio solo para service_role ──
alter table luna_prod.canales enable row level security; alter table luna_prod.canales_historial enable row level security; alter table luna_prod.oportunidades enable row level security;
alter table luna_conocimiento.publicaciones enable row level security; alter table luna_conocimiento.publicacion_productos enable row level security;
revoke all on luna_prod.canales, luna_prod.canales_historial, luna_prod.oportunidades, luna_conocimiento.publicaciones, luna_conocimiento.publicacion_productos from public, anon, authenticated;
do $g$ declare f text; begin
  foreach f in array array['_luna_canal_motor(uuid,text,int)', '_luna_canal_asignar(uuid,text,uuid)', 'luna_prod_salud_canal(uuid,text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated'; execute 'grant execute on function public.' || f || ' to service_role'; end loop;
  foreach f in array array['luna_prod_canal_cambiar(text,text,int,boolean,text)', 'luna_prod_canal_revertir(text,text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon'; execute 'grant execute on function public.' || f || ' to authenticated'; end loop;
  revoke all on function public._luna326_rol(uuid, uuid), public._luna326_admin() from public, anon, authenticated, service_role;
end $g$;

-- ── 7. TikTok en simulación (cero envíos del motor nuevo). WhatsApp, Instagram y Messenger: sin fila = sin cambios ──
insert into luna_prod.canales (tenant_id, canal, modo, porcentaje, version, tope_usd_dia, motivo)
values ('00000000-0000-0000-0000-000000000001', 'tiktok', 'simulacion', 0, 'luna-3.2.6', 1, 'etapa 3.2.6: preparada, sin activar') on conflict do nothing;
select public._luna326_sellar(array['_luna_canal_motor(uuid,text,integer)', '_luna_canal_asignar(uuid,text,uuid)', 'luna_prod_salud_canal(uuid,text)', 'luna_prod_canal_cambiar(text,text,integer,boolean,text)', 'luna_prod_canal_revertir(text,text)', '_luna326_rol(uuid,uuid)', '_luna326_admin()'], false);
commit;
