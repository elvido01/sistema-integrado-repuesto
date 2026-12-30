-- Luna 3.2.6-B — sombra de un canal, AISLADA del motor que contesta.
-- *** PREPARADO, NO APLICADO. No activa nada: la fila de TikTok sigue en «simulacion» hasta que una persona autorizada la cambie. ***
-- Va DESPUÉS de luna_326_canales.sql y luna_326a_cierre.sql. Se puede volver a correr. Retiro de toda la plataforma: sql/luna_326b_cierre_revertir_plataforma.sql
--
-- Aislamiento: la sombra escribe SOLO en estas dos tablas. No usa luna_prod.decisiones, consumo, aprendizaje, avisos, conversaciones ni oportunidades:
-- ni su candado, ni su memoria, ni su gasto, ni sus errores tocan al motor activo ni a WhatsApp.
begin;
do $x$ begin if to_regprocedure('public._luna326_sellar(text[],boolean)') is null or to_regprocedure('public._luna326a_papel()') is null then raise exception 'primero luna_326_canales.sql y luna_326a_cierre.sql'; end if; end $x$;
select public._luna326_sellar(array['luna326b_sombra_tomar(uuid,uuid)', 'luna326b_sombra_guardar(uuid,uuid,jsonb,jsonb)', 'luna326b_sombra_comparacion(date,date)'], true);

-- Memoria propia de la sombra (lo que ELLA propuso). Nunca se lee desde el motor activo.
create table if not exists luna_prod.sombra_memoria (
  conversation_id uuid primary key, tenant_id uuid not null, estado jsonb, bloqueo_hasta timestamptz, bloqueo_msg uuid, actualizada_en timestamptz not null default now());
-- Una evaluación por mensaje y versión. Guarda referencias (ids), no copias de la conversación.
create table if not exists luna_prod.sombra_evaluaciones (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null, canal text not null, conversation_id uuid not null, message_id uuid not null, version text not null,
  estado text not null default 'en_proceso' check (estado in ('en_proceso', 'evaluada', 'omitida', 'error')), motivo_omision text,
  contexto jsonb, propuesta jsonb, activo jsonb, costo_usd numeric not null default 0, ms int, error text,
  enviado boolean not null default false check (not enviado), -- una sombra NUNCA envía: la base lo impide aunque alguien se equivoque
  creada_en timestamptz not null default now(), terminada_en timestamptz, unique (message_id, version));
create index if not exists sombra_evaluaciones_dia on luna_prod.sombra_evaluaciones (tenant_id, canal, creada_en desc);
alter table luna_prod.sombra_memoria enable row level security; alter table luna_prod.sombra_evaluaciones enable row level security;
revoke all on luna_prod.sombra_memoria, luna_prod.sombra_evaluaciones from public, anon, authenticated;

-- Reservar la evaluación. Contesta ok=false (y no se gasta) si: el canal no está en sombra, hay emergencia, es un comentario, el contacto está protegido,
-- ya se evaluó, el cliente escribió después, hay otra evaluación en curso o se llegó al tope PROPIO del día.
create or replace function public.luna326b_sombra_tomar(p_conversation_id uuid, p_message_id uuid) returns jsonb
language plpgsql security definer set search_path to '' as $f$
declare v_c public.sales_conversations%rowtype; k luna_prod.canales%rowtype; v_m record; v_id uuid; v_mem luna_prod.sombra_memoria%rowtype; v_no text; v_usd numeric; v_n int; v_hoy timestamptz;
begin
  select * into v_c from public.sales_conversations where id = p_conversation_id;
  if not found then return jsonb_build_object('ok', false, 'motivo', 'conversación no existe'); end if;
  select * into k from luna_prod.canales where tenant_id = v_c.tenant_id and canal = v_c.platform;
  if not found or k.emergencia or k.modo <> 'sombra' then return jsonb_build_object('ok', false, 'motivo', 'el canal no está en sombra'); end if;
  select id, created_at, sender_type, message_type into v_m from public.sales_messages where id = p_message_id and conversation_id = p_conversation_id;
  if not found or v_m.sender_type is distinct from 'user' or v_m.message_type = 'comment' then return jsonb_build_object('ok', false, 'motivo', 'no es un mensaje privado del cliente'); end if;
  if coalesce((public.luna_contexto_previo(p_conversation_id, p_message_id)->>'protegido')::boolean, true) then return jsonb_build_object('ok', false, 'motivo', 'contacto protegido'); end if;
  -- El tope se cuenta en fila: dos evaluaciones a la vez no lo pasan.
  perform pg_advisory_xact_lock(hashtextextended('luna326b:' || v_c.tenant_id::text || v_c.platform, 0));
  insert into luna_prod.sombra_evaluaciones (tenant_id, canal, conversation_id, message_id, version) values (v_c.tenant_id, v_c.platform, p_conversation_id, p_message_id, k.version)
    on conflict (message_id, version) do nothing returning id into v_id;
  if v_id is null then return jsonb_build_object('ok', false, 'duplicado', true, 'motivo', 'ese mensaje ya se evaluó'); end if;
  insert into luna_prod.sombra_memoria (conversation_id, tenant_id) values (p_conversation_id, v_c.tenant_id) on conflict (conversation_id) do nothing;
  select * into v_mem from luna_prod.sombra_memoria where conversation_id = p_conversation_id for update;
  v_hoy := date_trunc('day', now() at time zone 'America/Santo_Domingo') at time zone 'America/Santo_Domingo';
  -- Lo que está en curso (o murió sin decir cuánto gastó) cuenta US$0.01.
  select coalesce(sum(case when e.estado = 'en_proceso' and e.id <> v_id then 0.01 else e.costo_usd end), 0), count(*) filter (where e.estado <> 'omitida') into v_usd, v_n
    from luna_prod.sombra_evaluaciones e where e.tenant_id = v_c.tenant_id and e.canal = v_c.platform and e.creada_en >= v_hoy;
  v_no := case when exists (select 1 from public.sales_messages m where m.conversation_id = p_conversation_id and m.sender_type = 'user' and m.created_at > v_m.created_at) then 'el cliente escribió después: se evalúa el último mensaje'
    when v_mem.bloqueo_hasta > now() then 'otra evaluación de esta conversación en curso' when v_usd + 0.01 > k.tope_usd_dia then 'tope diario de la sombra' when v_n > 500 then 'tope de evaluaciones del día' end;
  if v_no is not null then
    update luna_prod.sombra_evaluaciones set estado = 'omitida', motivo_omision = v_no, terminada_en = now() where id = v_id;
    return jsonb_build_object('ok', false, 'motivo', v_no, 'evaluacion', v_id);
  end if;
  update luna_prod.sombra_memoria set bloqueo_hasta = now() + interval '3 minutes', bloqueo_msg = p_message_id where conversation_id = p_conversation_id;
  return jsonb_build_object('ok', true, 'evaluacion', v_id, 'estado_sombra', v_mem.estado);
end $f$;

-- Guardar lo que la sombra HABRÍA hecho y, después, lo que hizo el motor activo (la sombra ya propuso: no lo pudo usar de pista).
create or replace function public.luna326b_sombra_guardar(p_conversation_id uuid, p_message_id uuid, p_estado jsonb, p_decision jsonb) returns jsonb
language plpgsql security definer set search_path to '' as $f$
declare e luna_prod.sombra_evaluaciones%rowtype; a record; v_m record;
begin
  select * into e from luna_prod.sombra_evaluaciones where conversation_id = p_conversation_id and message_id = p_message_id order by creada_en desc limit 1 for update;
  if not found then raise exception 'esa evaluación no está reservada'; end if;
  if e.estado <> 'en_proceso' then return jsonb_build_object('ok', false, 'duplicado', true, 'motivo', 'esa evaluación ya se cerró'); end if;
  -- (3.2.6-B.1) Revirtieron o apagaron el canal mientras evaluaba: queda lo gastado, pero ni propuesta ni memoria.
  if not exists (select 1 from luna_prod.canales k where k.tenant_id = e.tenant_id and k.canal = e.canal and k.modo = 'sombra' and not k.emergencia) then
    update luna_prod.sombra_evaluaciones set estado = 'omitida', motivo_omision = 'el canal se apagó durante la evaluación', costo_usd = greatest(0, coalesce((p_decision->>'costo_usd')::numeric, 0)), ms = (p_decision->>'ms')::int, terminada_en = now() where id = e.id;
    update luna_prod.sombra_memoria set bloqueo_hasta = null, bloqueo_msg = null where conversation_id = p_conversation_id and bloqueo_msg = p_message_id;
    return jsonb_build_object('ok', false, 'duplicado', true, 'motivo', 'el canal se apagó durante la evaluación');
  end if;
  select created_at into v_m from public.sales_messages where id = p_message_id;
  select x.id, x.decision, x.intencion, x.motivo, x.respuesta, x.modelo, x.herramientas, x.enviado_message_id, x.created_at into a from public.crm_agente_acciones x where x.conversation_id = p_conversation_id and x.message_id = p_message_id order by x.created_at desc limit 1;
  update luna_prod.sombra_evaluaciones set estado = case when p_decision->>'error' is not null then 'error' else 'evaluada' end, error = left(p_decision->>'error', 300),
    -- Lista cerrada de campos: nada de razonamiento interno del modelo.
    propuesta = (select coalesce(jsonb_object_agg(x.key, x.value), '{}') from jsonb_each(p_decision) x where x.value <> 'null'::jsonb and x.key in ('version', 'accion', 'texto', 'motivo', 'intencion', 'supervisor', 'herramientas', 'busquedas', 'fotos', 'correcciones', 'compromisos', 'tokens', 'llamadas', 'sin_busqueda', 'consultas_inventario', 'auditoria_busqueda', 'pendientes', 'incidencias')),
    contexto = p_decision->'contexto',
    activo = case when a.id is null then jsonb_build_object('decision', 'sin_registro') else jsonb_strip_nulls(jsonb_build_object('accion_id', a.id, 'motor', 'anterior', 'modelo', a.modelo, 'decision', a.decision, 'intencion', a.intencion, 'motivo', left(a.motivo, 300),
      'envio', a.enviado_message_id, 'con_precio', a.decision = 'respondio' and coalesce(a.respuesta, '') ~* 'RD\$', 'uso_herramientas', a.herramientas is not null, 'segundos', round(extract(epoch from a.created_at - v_m.created_at))::int)) end,
    costo_usd = greatest(0, coalesce((p_decision->>'costo_usd')::numeric, 0)), ms = (p_decision->>'ms')::int, terminada_en = now() where id = e.id;
  update luna_prod.sombra_memoria set estado = coalesce(p_estado, estado), bloqueo_hasta = null, bloqueo_msg = null, actualizada_en = now() where conversation_id = p_conversation_id and bloqueo_msg = p_message_id;
  return jsonb_build_object('ok', true, 'decision_id', e.id, 'aviso_nuevo', false);
end $f$;

-- La comparación, para el dueño o un administrador. Las cifras a 25/50/75/100 % son ESTIMACIONES de costo y de casos: no son ventas.
create or replace function public.luna326b_sombra_comparacion(p_desde date, p_hasta date) returns jsonb
language plpgsql stable security definer set search_path to '' as $f$
declare v_t uuid := public._luna326_admin(); v_r jsonb;
begin
  if public._luna326a_papel() is distinct from 'administrador' then raise exception 'sin permiso' using errcode = '42501'; end if;
  if p_desde is null or p_hasta is null or p_hasta < p_desde or p_hasta - p_desde > 92 then raise exception 'rango de fechas inválido'; end if;
  with b as materialized (
    select e.*, e.propuesta->>'accion' acc, coalesce((e.propuesta->'supervisor'->>'propuesta_autorizada')::boolean, true) and e.propuesta->>'texto' is not null apta, e.activo->>'decision' dec,
      (select left(m.message_text, 300) from public.sales_messages m where m.id = e.message_id) mensaje, (select c.customer_name from public.sales_conversations c where c.id = e.conversation_id) cliente,
      exists (select 1 from public.sales_messages h join public.sales_messages m on m.id = e.message_id where h.conversation_id = e.conversation_id and h.sender_type = 'agent' and coalesce(h.raw_data->>'autor', '') <> 'agente'
        and h.created_at > m.created_at and h.created_at <= m.created_at + interval '2 hours') humano
    from luna_prod.sombra_evaluaciones e where e.tenant_id = v_t and e.creada_en >= p_desde::timestamp at time zone 'America/Santo_Domingo' and e.creada_en < (p_hasta + 1)::timestamp at time zone 'America/Santo_Domingo'),
  n as (select count(*) filter (where estado = 'evaluada') ev, count(*) filter (where estado = 'omitida') om, count(*) filter (where estado = 'error') er, count(*) filter (where estado = 'en_proceso') enp,
      count(*) filter (where dec = 'respondio' and estado = 'evaluada') a_resp, count(*) filter (where estado = 'evaluada' and apta and acc <> 'derivar') s_resp,
      count(*) filter (where estado = 'evaluada' and (activo->>'con_precio')::boolean) a_cot, count(*) filter (where estado = 'evaluada' and apta and acc in ('cotizar', 'cotizar_parcial')) s_cot,
      count(*) filter (where estado = 'evaluada' and dec = 'escalo') a_der, count(*) filter (where estado = 'evaluada' and acc = 'derivar') s_der,
      count(*) filter (where estado = 'evaluada' and dec = 'escalo' and apta and acc not in ('derivar', 'omitir')) der_ev,
      count(*) filter (where estado = 'evaluada' and coalesce(dec, '') <> 'respondio' and apta and acc in ('responder', 'cotizar', 'cotizar_parcial', 'aclarar')) opor,
      count(*) filter (where humano) hum, coalesce(sum(costo_usd), 0) usd, coalesce(avg(costo_usd) filter (where estado = 'evaluada'), 0) prom, coalesce(avg(ms) filter (where estado = 'evaluada'), 0) ms, count(*) filter (where estado <> 'omitida') cuenta from b)
  select jsonb_build_object('evaluados', ev, 'omitidos', om, 'errores', er, 'sin_terminar', enp, 'activo', jsonb_build_object('respondio', a_resp, 'con_precio', a_cot, 'derivo', a_der), 'sombra', jsonb_build_object('responderia', s_resp, 'cotizaria', s_cot, 'derivaria', s_der),
      'derivaciones_que_podrian_evitarse', der_ev, 'oportunidades_potenciales', opor, 'con_intervencion_humana', hum, 'costo_usd', round(usd, 5), 'costo_promedio_usd', round(prom, 6), 'ms_promedio', round(ms),
      'costo_diario_estimado', (select jsonb_object_agg(x::text || '%', round(prom * cuenta / (p_hasta - p_desde + 1) * x / 100, 5)) from unnest(array[25, 50, 75, 100]) x),
      'aviso', 'Estimaciones a partir de propuestas que no se enviaron: no son ventas recuperadas ni confirmadas.',
      'filas', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'cuando', f.creada_en, 'canal', f.canal, 'cliente', f.cliente, 'conversation_id', f.conversation_id, 'mensaje', f.mensaje, 'estado', f.estado, 'motivo_omision', f.motivo_omision, 'version', f.version,
         'contexto', f.contexto, 'propuesta', f.propuesta, 'activo', f.activo, 'humano', f.humano, 'costo_usd', f.costo_usd, 'ms', f.ms, 'error', f.error) order by f.creada_en desc), '[]') from (select * from b order by b.creada_en desc limit 100) f)) into v_r from n;
  return v_r;
end $f$;

do $g$ declare f text; begin
  foreach f in array array['luna326b_sombra_tomar(uuid,uuid)', 'luna326b_sombra_guardar(uuid,uuid,jsonb,jsonb)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated'; execute 'grant execute on function public.' || f || ' to service_role'; end loop;
  execute 'revoke all on function public.luna326b_sombra_comparacion(date,date) from public, anon'; execute 'grant execute on function public.luna326b_sombra_comparacion(date,date) to authenticated';
end $g$;
select public._luna326_sellar(array['luna326b_sombra_tomar(uuid,uuid)', 'luna326b_sombra_guardar(uuid,uuid,jsonb,jsonb)', 'luna326b_sombra_comparacion(date,date)'], false);
commit;
