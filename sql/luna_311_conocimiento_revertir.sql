-- Revertir Luna 3.1.1 (sql/luna_311_conocimiento.sql). Vuelve al comportamiento de 3.1 SIN borrar lo que enseñaron las personas.
-- 1) El conocimiento queda APAGADO en producción (el motor responde sin conocimiento, como hoy).
-- 2) Se quitan el interruptor de 4 estados, la verificación de vigencia, el historial de compatibilidades (sus filas se conservan
--    hasta borrar la tabla a mano), el filtro de instrucciones y las funciones nuevas.
-- 3) Las funciones de 3.1 que se cambiaron vuelven a su texto original (copiado de sql/luna_31_aprendizaje.sql).
begin;
update luna_prod.config set conocimiento_modo = 'desactivado', conocimiento_activo = false, motivo = 'revertido 3.1.1', actualizado_en = now() where conocimiento_modo <> 'desactivado' or conocimiento_activo;
drop trigger if exists config_conocimiento_modo on luna_prod.config;
drop trigger if exists conocimientos_sin_instrucciones on luna_conocimiento.conocimientos;
drop trigger if exists compatibilidades_sin_instrucciones on luna_conocimiento.compatibilidades;
drop trigger if exists compatibilidades_version on luna_conocimiento.compatibilidades;
drop function if exists public.luna31_config_modo(text);
drop function if exists public.luna31_siguen_vigentes(uuid, text[]);
drop function if exists public.luna31_compat_historial(uuid);
drop function if exists public.luna31_conocimiento_detalle(uuid);
drop function if exists public.luna_lab_conocimiento(uuid);

create or replace function public.luna31_conocimiento_vigente(p_tenant uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'activo', coalesce((select conocimiento_activo from luna_prod.config where tenant_id = p_tenant), false),
    'conocimientos', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'tenant_id', tenant_id, 'tipo', tipo, 'version', version, 'estado', estado, 'datos', datos))
        from luna_conocimiento.conocimientos where tenant_id = p_tenant and estado = 'aprobada' and tipo <> 'politica' and (caduca_en is null or caduca_en > now())), '[]'::jsonb),
    'compatibilidades', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'producto_id', producto_id, 'codigo', codigo, 'modelo', modelo, 'variante', variante,
        'anio_desde', anio_desde, 'anio_hasta', anio_hasta, 'relacion', relacion, 'condicion', condicion, 'estado', estado))
        from luna_conocimiento.compatibilidades where tenant_id = p_tenant and estado = 'aprobada'), '[]'::jsonb))
$$;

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

create or replace function public.luna31_config(p_conocimiento_activo boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare t uuid := luna_conocimiento._admin(); n int;
begin
  update luna_prod.config set conocimiento_activo = p_conocimiento_activo, actualizado_por = auth.uid(), actualizado_en = now(),
    motivo = case when p_conocimiento_activo then 'conocimiento aprobado encendido (3.1)' else 'conocimiento aprobado apagado (3.1)' end where tenant_id = t;
  get diagnostics n = row_count;
  return jsonb_build_object('ok', n = 1, 'conocimiento_activo', p_conocimiento_activo);
end $$;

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

drop function if exists luna_conocimiento._vigente(uuid);
drop function if exists luna_conocimiento._con_conflicto(uuid, uuid);
drop function if exists luna_conocimiento._reales_aprobados(uuid);
drop function if exists luna_conocimiento._modo_espejo();
drop function if exists luna_conocimiento._sin_instrucciones();
drop function if exists luna_conocimiento._versionar_compat();
drop index if exists luna_conocimiento.utilizaciones_una_vez;
delete from luna_conocimiento.utilizaciones where uso = 'sombra';
alter table luna_conocimiento.utilizaciones drop constraint if exists utilizaciones_uso_check;
alter table luna_conocimiento.utilizaciones drop column if exists uso;
alter table luna_conocimiento.utilizaciones add constraint utilizaciones_decision_id_conocimiento_id_key unique (decision_id, conocimiento_id);
alter table luna_prod.config drop constraint if exists config_conocimiento_modo_check;
alter table luna_prod.config drop column if exists conocimiento_modo;
-- La columna preguntas.evidencia y la tabla compat_versiones se conservan (historial de auditoría).
revoke all on function public.luna31_conocimiento_vigente(uuid), public.luna31_detectar_vendedores(int), public.luna31_panel(), public.luna31_config(boolean) from public, anon, authenticated;
grant execute on function public.luna31_conocimiento_vigente(uuid), public.luna31_detectar_vendedores(int) to service_role;
grant execute on function public.luna31_panel(), public.luna31_config(boolean) to authenticated;
commit;
SELECT public.registrar_migracion('luna_311_conocimiento_revertir.sql');
