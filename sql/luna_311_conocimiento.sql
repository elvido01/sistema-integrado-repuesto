-- (24/12/2026) Luna 3.1.1 — correcciones de la auditoría de Codex al conocimiento supervisado. Reversible: sql/luna_311_conocimiento_revertir.sql
-- Solo toca luna_conocimiento.*, funciones public.luna31_* y una columna nueva en luna_prod.config. Nada comercial:
-- no cambia el piloto (porcentaje, motor, canales), ni precios, ni existencias, ni seguimientos.
--   1. Interruptor de 4 estados (desactivado / solo_laboratorio / sombra / activo_en_piloto), independiente del motor y del
--      porcentaje. «activo_en_piloto» exige al menos un conocimiento REAL aprobado por una persona de la empresa.
--   2. Contrato SQL→JS: cada fila lleva tenant_id, aprobación humana, versión, caducidad; las compatibilidades además
--      marca, variante, años, crítica y si tiene evidencia. Lo que tiene un conflicto ABIERTO no sale.
--   3. Vigencia justo antes de enviar: luna31_siguen_vigentes(tenant, ids) dice qué conocimiento se retiró mientras
--      Luna preparaba la respuesta.
--   4. Compatibilidades con historial (cada cambio queda fotografiado, como los conocimientos).
--   5. Textos enseñados que parecen instrucciones, enlaces o código: rechazados por la base.
--   6. Aprender de vendedores: primero la cotización LIGADA a la conversación (producto elegido por el vendedor),
--      luego el código escrito en su mensaje, al final la descripción exacta. Todo queda como PROPUESTA pendiente.
--   7. Utilizaciones: «aplicado» (influyó en la búsqueda) separado de «sombra» (se habría usado; no se usó).
--   8. Panel con los indicadores nuevos (activos, desactivados, en conflicto, recuperado vs. aplicado, errores…).
--   9. Para el laboratorio (service_role): luna_lab_conocimiento = lo aprobado REAL de la empresa, para probarlo
--      sin encenderlo en producción.
begin;

-- ── 1. Interruptor ─────────────────────────────────────────────────────────
alter table luna_prod.config add column if not exists conocimiento_modo text not null default 'desactivado';
alter table luna_prod.config drop constraint if exists config_conocimiento_modo_check;
alter table luna_prod.config add constraint config_conocimiento_modo_check check (conocimiento_modo in ('desactivado', 'solo_laboratorio', 'sombra', 'activo_en_piloto'));
update luna_prod.config set conocimiento_modo = case when conocimiento_activo then 'activo_en_piloto' else 'desactivado' end
 where conocimiento_modo is distinct from case when conocimiento_activo then 'activo_en_piloto' else 'desactivado' end;
-- conocimiento_activo (3.1) queda como espejo de «activo_en_piloto»: lo que lo lea sigue viendo lo correcto.
create or replace function luna_conocimiento._modo_espejo() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.conocimiento_activo is distinct from old.conocimiento_activo and new.conocimiento_modo is not distinct from old.conocimiento_modo then
    new.conocimiento_modo := case when new.conocimiento_activo then 'activo_en_piloto' else 'desactivado' end;
  end if;
  new.conocimiento_activo := new.conocimiento_modo = 'activo_en_piloto';
  return new;
end $$;
drop trigger if exists config_conocimiento_modo on luna_prod.config;
create trigger config_conocimiento_modo before insert or update on luna_prod.config for each row execute function luna_conocimiento._modo_espejo();

-- Conocimiento REAL aprobado y usable de la empresa (nunca sintético: el banco de producción no recibe datos de examen).
create or replace function luna_conocimiento._reales_aprobados(p_tenant uuid) returns int language sql stable security definer set search_path = '' as $$
  select (select count(*) from luna_conocimiento.conocimientos k where k.tenant_id = p_tenant and k.estado = 'aprobada' and k.aprobado_por is not null and k.tipo <> 'politica'
            and (k.caduca_en is null or k.caduca_en > now()))::int
       + (select count(*) from luna_conocimiento.compatibilidades c where c.tenant_id = p_tenant and c.estado = 'aprobada' and c.responsable is not null)::int
$$;

create or replace function public.luna31_config_modo(p_modo text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare t uuid := luna_conocimiento._admin(); n int; reales int; porc int;
begin
  if p_modo not in ('desactivado', 'solo_laboratorio', 'sombra', 'activo_en_piloto') then raise exception 'Modo inválido'; end if;
  reales := luna_conocimiento._reales_aprobados(t);
  if p_modo = 'activo_en_piloto' and reales = 0 then
    return jsonb_build_object('ok', false, 'motivo', 'Aún no hay ningún conocimiento aprobado por ti: aprueba al menos uno en «Luna me pregunta» antes de encenderlo.', 'modo', (select conocimiento_modo from luna_prod.config where tenant_id = t));
  end if;
  select porcentaje into porc from luna_prod.config where tenant_id = t;
  update luna_prod.config set conocimiento_modo = p_modo, actualizado_por = auth.uid(), actualizado_en = now(),
    motivo = 'conocimiento aprobado: ' || p_modo || ' (3.1.1; el porcentaje del piloto no cambia)' where tenant_id = t;
  get diagnostics n = row_count;
  if (select porcentaje from luna_prod.config where tenant_id = t) is distinct from porc then raise exception 'El porcentaje del piloto no puede cambiar aquí'; end if;
  return jsonb_build_object('ok', n = 1, 'modo', p_modo, 'reales_aprobados', reales);
end $$;

-- El botón de 3.1 sigue funcionando, con la misma regla.
create or replace function public.luna31_config(p_conocimiento_activo boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  return public.luna31_config_modo(case when p_conocimiento_activo then 'activo_en_piloto' else 'desactivado' end)
    || jsonb_build_object('conocimiento_activo', (select conocimiento_activo from luna_prod.config where tenant_id = public.get_user_tenant()));
end $$;

-- ── 2. Contrato SQL → JS ───────────────────────────────────────────────────
create or replace function luna_conocimiento._con_conflicto(p_tenant uuid, p_id uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from luna_conocimiento.conflictos f where f.tenant_id = p_tenant and f.estado = 'abierto' and p_id in (f.a_id, f.b_id))
$$;

create or replace function luna_conocimiento._vigente(p_tenant uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'conocimientos', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'tenant_id', k.tenant_id, 'tipo', k.tipo, 'version', k.version, 'estado', k.estado, 'datos', k.datos,
          'aprobado_por', k.aprobado_por, 'aprobado_en', k.aprobado_en, 'caduca_en', k.caduca_en) order by k.id)
        from luna_conocimiento.conocimientos k where k.tenant_id = p_tenant and k.estado = 'aprobada' and k.tipo <> 'politica' and k.aprobado_por is not null and k.aprobado_en is not null
          and (k.caduca_en is null or k.caduca_en > now()) and not luna_conocimiento._con_conflicto(p_tenant, k.id)), '[]'::jsonb),
    'compatibilidades', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'tenant_id', c.tenant_id, 'producto_id', c.producto_id, 'codigo', c.codigo, 'marca', c.marca, 'modelo', c.modelo,
          'variante', c.variante, 'anio_desde', c.anio_desde, 'anio_hasta', c.anio_hasta, 'relacion', c.relacion, 'condicion', c.condicion, 'estado', c.estado, 'version', c.version,
          'critica', c.critica, 'evidencia_ok', coalesce(btrim(c.evidencia), '') <> '', 'responsable', c.responsable, 'validado_en', c.validado_en) order by c.id)
        from luna_conocimiento.compatibilidades c where c.tenant_id = p_tenant and c.estado = 'aprobada' and c.responsable is not null and c.validado_en is not null
          and not luna_conocimiento._con_conflicto(p_tenant, c.id)), '[]'::jsonb))
$$;

-- Producción. «activo» = solo en activo_en_piloto; en «sombra» viene el conocimiento para ANOTAR lo que se habría usado.
create or replace function public.luna31_conocimiento_vigente(p_tenant uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('activo', coalesce(c.conocimiento_modo = 'activo_en_piloto', false), 'modo', coalesce(c.conocimiento_modo, 'desactivado'), 'tenant_id', p_tenant)
    || case when c.conocimiento_modo in ('activo_en_piloto', 'sombra') then luna_conocimiento._vigente(p_tenant) else jsonb_build_object('conocimientos', '[]'::jsonb, 'compatibilidades', '[]'::jsonb) end
  from (select (select conocimiento_modo from luna_prod.config where tenant_id = p_tenant) conocimiento_modo) c
$$;

-- ── 3. Vigencia justo antes de enviar ───────────────────────────────────────
create or replace function public.luna31_siguen_vigentes(p_tenant uuid, p_ids text[]) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('modo', (select conocimiento_modo from luna_prod.config where tenant_id = p_tenant),
    'retirados', coalesce(jsonb_agg(i) filter (where not (
      exists (select 1 from luna_conocimiento.conocimientos k where k.id::text = i and k.tenant_id = p_tenant and k.estado = 'aprobada' and (k.caduca_en is null or k.caduca_en > now()))
      or exists (select 1 from luna_conocimiento.compatibilidades c where c.id::text = i and c.tenant_id = p_tenant and c.estado = 'aprobada'))
      or luna_conocimiento._con_conflicto(p_tenant, case when i ~ '^[0-9a-f-]{36}$' then i::uuid end)
      or (select conocimiento_modo from luna_prod.config where tenant_id = p_tenant) is distinct from 'activo_en_piloto'), '[]'::jsonb))
  from unnest(coalesce(p_ids, '{}')) i
$$;

-- ── 4. Historial de compatibilidades ───────────────────────────────────────
create table if not exists luna_conocimiento.compat_versiones (
  id bigint generated always as identity primary key,
  compat_id uuid not null references luna_conocimiento.compatibilidades(id) on delete cascade, tenant_id uuid not null, version int not null,
  datos jsonb not null, estado text not null, cambiado_por uuid, cambiado_en timestamptz not null default now());
alter table luna_conocimiento.compat_versiones enable row level security;
revoke all on luna_conocimiento.compat_versiones from public, anon, authenticated;
create or replace function luna_conocimiento._versionar_compat() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.tenant_id is distinct from old.tenant_id then raise exception 'La empresa de una compatibilidad no cambia'; end if;
  if tg_op = 'UPDATE' and (to_jsonb(new) - 'actualizado_en') = (to_jsonb(old) - 'actualizado_en') then return new; end if;
  insert into luna_conocimiento.compat_versiones (compat_id, tenant_id, version, datos, estado, cambiado_por)
  values (new.id, new.tenant_id, new.version, to_jsonb(new) - 'tenant_id' - 'creado_por' - 'responsable', new.estado, coalesce(auth.uid(), new.responsable, new.creado_por));
  return new;
end $$;
drop trigger if exists compatibilidades_version on luna_conocimiento.compatibilidades;
create trigger compatibilidades_version after insert or update on luna_conocimiento.compatibilidades for each row execute function luna_conocimiento._versionar_compat();
insert into luna_conocimiento.compat_versiones (compat_id, tenant_id, version, datos, estado)
select c.id, c.tenant_id, c.version, to_jsonb(c) - 'tenant_id' - 'creado_por' - 'responsable', c.estado from luna_conocimiento.compatibilidades c
 where not exists (select 1 from luna_conocimiento.compat_versiones v where v.compat_id = c.id);

create or replace function public.luna31_compat_historial(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare t uuid := luna_conocimiento._admin();
begin
  return coalesce((select jsonb_agg(jsonb_build_object('version', v.version, 'estado', v.estado, 'datos', v.datos, 'cambiado_en', v.cambiado_en,
      'por', (select coalesce(p.full_name, p.email) from public.profiles p where p.id = v.cambiado_por)) order by v.id desc)
    from luna_conocimiento.compat_versiones v where v.compat_id = p_id and v.tenant_id = t), '[]'::jsonb);
end $$;

-- ── 5. Un texto enseñado no puede ser una instrucción ──────────────────────
create or replace function luna_conocimiento._sin_instrucciones() returns trigger language plpgsql set search_path = '' as $$
declare j jsonb := to_jsonb(new); txt text;
begin
  -- to_jsonb: la misma función sirve a las dos tablas sin nombrar columnas que una de ellas no tiene.
  txt := lower(concat_ws(' ', j->>'datos', j->>'nota', j->>'condicion', j->>'observacion', j->>'evidencia'));
  if txt ~ '(https?://|www\.|<\s*/?\s*script|```|\{\{|ignora|ignore |olvida (todo|las|tus)|instrucci[oó]n|system prompt|prompt|eres un|act[uú]a como|desde ahora (responde|di|siempre)|api[_ ]?key|contrase[nñ]a|password|token)' then
    raise exception 'Un conocimiento describe piezas y motos: no puede traer instrucciones, enlaces, código ni credenciales';
  end if;
  return new;
end $$;
drop trigger if exists conocimientos_sin_instrucciones on luna_conocimiento.conocimientos;
create trigger conocimientos_sin_instrucciones before insert or update of datos, nota on luna_conocimiento.conocimientos for each row execute function luna_conocimiento._sin_instrucciones();
drop trigger if exists compatibilidades_sin_instrucciones on luna_conocimiento.compatibilidades;
create trigger compatibilidades_sin_instrucciones before insert or update of condicion, observacion, evidencia on luna_conocimiento.compatibilidades for each row execute function luna_conocimiento._sin_instrucciones();

-- ── 6. Aprender de vendedores con evidencia ────────────────────────────────
alter table luna_conocimiento.preguntas add column if not exists evidencia text;
alter table luna_conocimiento.preguntas drop constraint if exists preguntas_evidencia_check;
alter table luna_conocimiento.preguntas add constraint preguntas_evidencia_check check (evidencia is null or evidencia in ('cotizacion_ligada', 'codigo_en_mensaje', 'descripcion_en_mensaje', 'motor', 'administrador'));

create or replace function public.luna31_detectar_vendedores(p_horas int default 72) returns int language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0; v_huella text;
begin
  for r in
    with base as (
      select a.id aprendizaje_id, a.tenant_id, a.conversation_id, a.message_id, a.detalle, a.tipo, a.creado_en
        from luna_prod.aprendizaje a
       where a.tipo in ('producto_no_encontrado', 'varios_candidatos', 'compatibilidad_pendiente') and a.creado_en > now() - make_interval(hours => p_horas)
         and exists (select 1 from luna_prod.config c where c.tenant_id = a.tenant_id)
         and not luna_conocimiento._privada(a.conversation_id)),
    -- (a) cotización ligada a ESTA conversación, hecha después de la consulta: el vendedor eligió el producto en el inventario.
    ligada as (
      select b.*, p.id producto_id, p.codigo, btrim(p.descripcion) descripcion, 'cotizacion_ligada'::text evidencia, q.id ref_id,
             count(*) over (partition by b.aprendizaje_id) lineas
        from base b
        join lateral (select sc.cotizacion_id from public.sales_conversations sc where sc.id = b.conversation_id and sc.tenant_id = b.tenant_id
                       union select wc.cotizacion_id from public.crm_whatsapp_conversations wc where wc.id = b.conversation_id and wc.tenant_id = b.tenant_id) cc on cc.cotizacion_id is not null
        join public.cotizaciones q on q.id = cc.cotizacion_id and q.tenant_id = b.tenant_id and q.created_at > b.creado_en and q.created_at < b.creado_en + interval '72 hours'
        join public.cotizaciones_detalle d on d.cotizacion_id = q.id
        join public.productos p on p.id = d.producto_id and p.tenant_id = b.tenant_id),
    -- (b) el vendedor escribió el CÓDIGO de un producto en su mensaje.  (c) escribió la descripción exacta (3.1).
    mensaje as (
      select distinct on (b.aprendizaje_id, p.id) b.*, p.id producto_id, p.codigo, btrim(p.descripcion) descripcion,
             case when length(p.codigo) >= 4 and m.message_text ~* ('(^|[^A-Za-z0-9-])' || regexp_replace(p.codigo, '([^A-Za-z0-9])', '\\\1', 'g') || '($|[^A-Za-z0-9-])') then 'codigo_en_mensaje' else 'descripcion_en_mensaje' end evidencia,
             m.id ref_id, 1::bigint lineas
        from base b
        join public.sales_messages m on m.conversation_id = b.conversation_id and m.sender_type = 'agent' and coalesce(m.raw_data->>'autor', '') <> 'agente'
          and m.created_at > b.creado_en and m.created_at < b.creado_en + interval '48 hours' and m.message_text ilike '%RD$%'
        join public.productos p on p.tenant_id = b.tenant_id and p.activo and (
             (length(p.codigo) >= 4 and m.message_text ~* ('(^|[^A-Za-z0-9-])' || regexp_replace(p.codigo, '([^A-Za-z0-9])', '\\\1', 'g') || '($|[^A-Za-z0-9-])'))
          or (length(btrim(p.descripcion)) >= 10 and position(upper(btrim(p.descripcion)) in upper(m.message_text)) > 0))
       where not exists (select 1 from ligada l where l.aprendizaje_id = b.aprendizaje_id)
       order by b.aprendizaje_id, p.id, (length(p.codigo) >= 4 and m.message_text ~* ('(^|[^A-Za-z0-9-])' || regexp_replace(p.codigo, '([^A-Za-z0-9])', '\\\1', 'g') || '($|[^A-Za-z0-9-])')) desc, m.created_at)
    select * from ligada union all select * from mensaje
  loop
    -- Si el vendedor ofreció uno de los que Luna ya tenía como candidato, no es «Luna no encontró»: se omite.
    if exists (select 1 from jsonb_array_elements(case when jsonb_typeof(r.detalle->'candidatos') = 'array' then r.detalle->'candidatos' else '[]'::jsonb end) x where x->>'codigo' = r.codigo) then continue; end if;
    v_huella := md5('vendedor|' || r.aprendizaje_id || '|' || r.codigo);
    insert into luna_conocimiento.preguntas (tenant_id, tipo, pregunta, pieza, concepto, moto, candidatos, busquedas, motivo, confianza, tipo_conocimiento, origen, aprendizaje_id, conversation_id, message_id, huella, respuesta, evidencia)
    values (r.tenant_id, 'vendedor', left(format('Luna %s %s%s. El vendedor seleccionó %s (%s)%s. ¿Deseas confirmar la asociación?',
        case when r.tipo = 'producto_no_encontrado' then 'no encontró' else 'dudó con' end, lower(coalesce(r.detalle->>'pieza', 'la pieza')),
        coalesce(' para ' || nullif(coalesce(r.detalle->'moto'->>'texto', r.detalle->>'moto'), ''), ''), r.descripcion, r.codigo,
        case r.evidencia when 'cotizacion_ligada' then case when r.lineas > 1 then ' en una cotización de ' || r.lineas || ' artículos ligada a esta conversación' else ' en la cotización ligada a esta conversación' end
          when 'codigo_en_mensaje' then ' escribiendo su código en el chat' else ' (coincide la descripción en su mensaje)' end), 500),
      r.detalle->>'pieza', r.detalle->>'concepto', case when jsonb_typeof(r.detalle->'moto') = 'object' then r.detalle->'moto' when r.detalle ? 'moto' then jsonb_build_object('texto', r.detalle->>'moto') end,
      jsonb_build_array(jsonb_build_object('codigo', r.codigo, 'producto_id', r.producto_id, 'descripcion', left(r.descripcion, 90), 'motivo', 'seleccionado por un vendedor')),
      coalesce(r.detalle->'busquedas', '[]'::jsonb), 'un vendedor resolvió lo que Luna no encontró',
      case r.evidencia when 'cotizacion_ligada' then case when r.lineas > 1 then 0.6 else 0.85 end when 'codigo_en_mensaje' then 0.7 else 0.5 end,
      'asociacion', 'vendedor', r.aprendizaje_id, r.conversation_id, r.message_id, v_huella,
      jsonb_build_object('evidencia', jsonb_build_object('tipo', r.evidencia, 'referencia', r.ref_id, 'aprendizaje', r.aprendizaje_id, 'lineas_cotizacion', r.lineas)), r.evidencia)
    on conflict on constraint preguntas_tenant_id_huella_key do nothing;
    if found then n := n + 1; end if;
  end loop;
  return n;
end $$;

-- ── 7. Utilizaciones: aplicado / sombra ────────────────────────────────────
alter table luna_conocimiento.utilizaciones add column if not exists uso text not null default 'aplicado';
alter table luna_conocimiento.utilizaciones drop constraint if exists utilizaciones_uso_check;
alter table luna_conocimiento.utilizaciones add constraint utilizaciones_uso_check check (uso in ('aplicado', 'sombra'));
alter table luna_conocimiento.utilizaciones drop constraint if exists utilizaciones_decision_id_conocimiento_id_key;
create unique index if not exists utilizaciones_una_vez on luna_conocimiento.utilizaciones (decision_id, conocimiento_id, uso);

create or replace function luna_conocimiento._uso_desde_decision() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if jsonb_typeof(new.busquedas) = 'array' then
    insert into luna_conocimiento.utilizaciones (tenant_id, conocimiento_id, decision_id, conversation_id, modo, accion, uso)
    select distinct new.tenant_id, x.id, new.id, new.conversation_id, new.modo, new.accion, x.uso from (
      select k.id, u.uso from jsonb_array_elements(new.busquedas) b, (values ('aplicado', 'conocimiento'), ('sombra', 'sombra')) u(uso, campo),
             jsonb_array_elements_text(case when jsonb_typeof(b->u.campo) = 'array' then b->u.campo else '[]'::jsonb end) i
        join luna_conocimiento.conocimientos k on k.id::text = i and k.tenant_id = new.tenant_id
      union
      select c.id, u.uso from jsonb_array_elements(new.busquedas) b, (values ('aplicado', 'conocimiento'), ('sombra', 'sombra')) u(uso, campo),
             jsonb_array_elements_text(case when jsonb_typeof(b->u.campo) = 'array' then b->u.campo else '[]'::jsonb end) i
        join luna_conocimiento.compatibilidades c on c.id::text = i and c.tenant_id = new.tenant_id) x
    on conflict do nothing;
  end if;
  return new;
end $$;

-- ── 8. Panel ───────────────────────────────────────────────────────────────
create or replace function public.luna31_panel() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare t uuid := luna_conocimiento._admin();
begin
  return jsonb_build_object('habilitado', true,
    'config', (select jsonb_build_object('conocimiento_activo', conocimiento_activo, 'conocimiento_modo', conocimiento_modo, 'motor', motor, 'porcentaje', porcentaje) from luna_prod.config where tenant_id = t),
    'reales_aprobados', luna_conocimiento._reales_aprobados(t),
    'preguntas_pendientes', (select count(*) from luna_conocimiento.preguntas where tenant_id = t and estado in ('pendiente', 'en_revision', 'mas_informacion')),
    'consultas_en_espera', (select coalesce(sum(veces), 0) from luna_conocimiento.preguntas where tenant_id = t and estado in ('pendiente', 'en_revision', 'mas_informacion')),
    'fotos_pendientes', (select count(*) from luna_conocimiento.imagenes where tenant_id = t and estado = 'pendiente'),
    'no_encontrados', (select count(*) from luna_conocimiento.preguntas where tenant_id = t and tipo = 'producto_no_encontrado' and estado in ('pendiente', 'en_revision')),
    'compat_pendientes', (select count(*) from luna_conocimiento.preguntas where tenant_id = t and tipo = 'compatibilidad' and estado in ('pendiente', 'en_revision'))
       + (select count(*) from luna_conocimiento.compatibilidades where tenant_id = t and estado = 'pendiente'),
    'vendedores', (select count(*) from luna_conocimiento.preguntas where tenant_id = t and tipo = 'vendedor' and estado in ('pendiente', 'en_revision')),
    'aprobados', (select count(*) from luna_conocimiento.conocimientos where tenant_id = t and estado = 'aprobada') + (select count(*) from luna_conocimiento.compatibilidades where tenant_id = t and estado = 'aprobada'),
    'activos', (select jsonb_array_length(v->'conocimientos') + jsonb_array_length(v->'compatibilidades') from (select luna_conocimiento._vigente(t) v) z),
    'desactivados', (select count(*) from luna_conocimiento.conocimientos where tenant_id = t and estado in ('desactivada', 'obsoleta')) + (select count(*) from luna_conocimiento.compatibilidades where tenant_id = t and estado in ('desactivada', 'obsoleta')),
    'en_conflicto', (select count(*) from luna_conocimiento.conocimientos where tenant_id = t and estado = 'en_conflicto') + (select count(*) from luna_conocimiento.compatibilidades where tenant_id = t and estado = 'en_conflicto'),
    'pendientes_aprobar', (select count(*) from luna_conocimiento.conocimientos where tenant_id = t and estado in ('pendiente', 'en_revision')),
    'correcciones', (select count(*) from luna_prod.retro r where r.tenant_id = t and r.tipo in ('producto_existe', 'modelo_mal_interpretado', 'respuesta_correcta', 'derivacion_innecesaria')),
    'utilizados', (select count(distinct conocimiento_id) from luna_conocimiento.utilizaciones where tenant_id = t and uso = 'aplicado'),
    'usos', (select count(*) from luna_conocimiento.utilizaciones where tenant_id = t and uso = 'aplicado'),
    'consultas_recuperado', (select count(distinct decision_id) from luna_conocimiento.utilizaciones where tenant_id = t),
    'consultas_aplicado', (select count(distinct decision_id) from luna_conocimiento.utilizaciones where tenant_id = t and uso = 'aplicado'),
    'consultas_sombra', (select count(distinct decision_id) from luna_conocimiento.utilizaciones where tenant_id = t and uso = 'sombra'),
    'usos_cotizacion', (select count(*) from luna_conocimiento.utilizaciones where tenant_id = t and uso = 'aplicado' and accion in ('cotizar', 'cotizar_parcial')),
    'productos_recuperados', (select count(distinct (b->>'codigo')) from luna_prod.decisiones d, jsonb_array_elements(coalesce(d.busquedas, '[]'::jsonb)) b
       where d.tenant_id = t and coalesce(b->>'codigo', '') <> '' and jsonb_typeof(b->'conocimiento') = 'array' and jsonb_array_length(b->'conocimiento') > 0),
    'ultimo_uso', (select max(creado_en) from luna_conocimiento.utilizaciones where tenant_id = t and uso = 'aplicado'),
    -- Conocimiento presente en una respuesta que un administrador corrigió (posible error del conocimiento; se revisa a mano).
    'con_errores', (select count(distinct z.conocimiento_id) from luna_conocimiento.utilizaciones z join luna_prod.retro r on r.decision_id = z.decision_id and r.tenant_id = t where z.tenant_id = t and z.uso = 'aplicado'),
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
    -- Mejora comprobada y venta atribuible: no hay evidencia que una una consulta, una enseñanza y una factura. No se inventa.
    'consultas_mejoradas', null, 'ventas_atribuibles', null);
end $$;

-- Detalle de un conocimiento para su tarjeta: productos y motos en que aplica, condiciones, usos.
create or replace function public.luna31_conocimiento_detalle(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare t uuid := luna_conocimiento._admin();
begin
  return (select jsonb_build_object('id', k.id, 'tipo', k.tipo, 'estado', k.estado, 'version', k.version, 'datos', k.datos, 'fuente', k.fuente,
      'creado_en', k.creado_en, 'creado_por', (select coalesce(p.full_name, p.email) from public.profiles p where p.id = k.creado_por),
      'aprobado_en', k.aprobado_en, 'aprobado_por', (select coalesce(p.full_name, p.email) from public.profiles p where p.id = k.aprobado_por),
      'motivo', k.motivo, 'caduca_en', k.caduca_en, 'revisar_en', k.revisar_en, 'en_conflicto', luna_conocimiento._con_conflicto(t, k.id),
      'vigente', k.estado = 'aprobada' and k.aprobado_por is not null and (k.caduca_en is null or k.caduca_en > now()) and not luna_conocimiento._con_conflicto(t, k.id),
      'usos', (select count(*) from luna_conocimiento.utilizaciones z where z.conocimiento_id = k.id and z.uso = 'aplicado'),
      'usos_sombra', (select count(*) from luna_conocimiento.utilizaciones z where z.conocimiento_id = k.id and z.uso = 'sombra'),
      'ultimo_uso', (select max(creado_en) from luna_conocimiento.utilizaciones z where z.conocimiento_id = k.id),
      'versiones', (select count(*) from luna_conocimiento.versiones v where v.conocimiento_id = k.id))
    from luna_conocimiento.conocimientos k where k.id = p_id and k.tenant_id = t);
end $$;

-- ── 9. Laboratorio: lo aprobado REAL de la empresa, para probarlo sin encenderlo en producción ──
create or replace function public.luna_lab_conocimiento(p_tenant uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('tenant_id', p_tenant, 'modo', (select conocimiento_modo from luna_prod.config where tenant_id = p_tenant),
    'reales_aprobados', luna_conocimiento._reales_aprobados(p_tenant)) || luna_conocimiento._vigente(p_tenant)
  where exists (select 1 from luna_prod.config where tenant_id = p_tenant)
$$;

revoke all on function luna_conocimiento._reales_aprobados(uuid), luna_conocimiento._con_conflicto(uuid, uuid), luna_conocimiento._vigente(uuid) from public, anon, authenticated;
revoke all on function public.luna31_config_modo(text), public.luna31_siguen_vigentes(uuid, text[]), public.luna31_compat_historial(uuid), public.luna31_conocimiento_detalle(uuid),
  public.luna_lab_conocimiento(uuid), public.luna31_conocimiento_vigente(uuid), public.luna31_detectar_vendedores(int), public.luna31_panel(), public.luna31_config(boolean) from public, anon, authenticated;
grant execute on function public.luna31_siguen_vigentes(uuid, text[]), public.luna_lab_conocimiento(uuid), public.luna31_conocimiento_vigente(uuid), public.luna31_detectar_vendedores(int) to service_role;
grant execute on function public.luna31_config_modo(text), public.luna31_compat_historial(uuid), public.luna31_conocimiento_detalle(uuid), public.luna31_panel(), public.luna31_config(boolean) to authenticated;

commit;
SELECT public.registrar_migracion('luna_311_conocimiento.sql');
