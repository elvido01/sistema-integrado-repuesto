-- Luna 3.1 — correcciones comerciales del administrador.
-- Una persona marca una respuesta de Luna como equivocada (luna_prod.retro, de 2.9.2.5) y la corrección entra a
-- «Luna me pregunta» como propuesta: NO se convierte en conocimiento hasta que alguien la aprueba. Idempotente.
alter table luna_conocimiento.preguntas drop constraint if exists preguntas_tipo_check;
alter table luna_conocimiento.preguntas add constraint preguntas_tipo_check check (tipo in ('varios_candidatos', 'producto_no_encontrado', 'compatibilidad', 'moto', 'foto', 'vendedor', 'derivacion', 'caso_practico', 'sinonimo', 'correccion'));
alter table luna_conocimiento.preguntas drop constraint if exists preguntas_origen_check;
alter table luna_conocimiento.preguntas add constraint preguntas_origen_check check (origen in ('motor', 'vendedor', 'caso_practico', 'aprendizaje', 'correccion'));

create or replace function public.luna31_corregir(p_decision_id uuid, p_tipo text, p_nota text default null, p_codigo text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t uuid := luna_conocimiento._admin(); u uuid := auth.uid(); d record; pid uuid; desc_ text; rid uuid; q uuid; cod text := nullif(left(regexp_replace(coalesce(p_codigo, ''), '[^A-Za-z0-9-]', '', 'g'), 40), '');
begin
  if p_tipo not in ('producto_existe', 'modelo_mal_interpretado', 'respuesta_correcta', 'derivacion_innecesaria') then raise exception 'Tipo de corrección inválido'; end if;
  select id, conversation_id, busquedas, accion into d from luna_prod.decisiones where id = p_decision_id and tenant_id = t;
  if not found or luna_conocimiento._privada(d.conversation_id) then raise exception 'No existe' using errcode = '42501'; end if;
  if cod is not null then
    select id, btrim(descripcion) into pid, desc_ from public.productos where tenant_id = t and codigo = cod order by activo desc limit 1;
    if pid is null then raise exception 'Ese código no existe en el inventario'; end if;
  end if;
  insert into luna_prod.retro (tenant_id, conversation_id, decision_id, tipo, nota, estado, por)
  values (t, d.conversation_id, d.id, p_tipo, left(p_nota, 300), 'pendiente_validacion', u) returning id into rid;
  insert into luna_conocimiento.preguntas (tenant_id, tipo, pregunta, pieza, candidatos, busquedas, motivo, confianza, tipo_conocimiento, origen, decision_id, conversation_id, huella, respuesta)
  values (t, 'correccion', left(format('Un administrador corrigió una respuesta (%s)%s. ¿Qué debo aprender de esto?',
      case p_tipo when 'producto_existe' then 'el producto sí existe' when 'modelo_mal_interpretado' then 'interpreté mal el modelo'
        when 'derivacion_innecesaria' then 'no hacía falta pasar a una persona' else 'esta era la respuesta correcta' end,
      coalesce(': ' || nullif(left(p_nota, 200), ''), '')), 500),
    (select b->>'pieza' from jsonb_array_elements(coalesce(d.busquedas, '[]'::jsonb)) b limit 1),
    case when pid is not null then jsonb_build_array(jsonb_build_object('codigo', cod, 'producto_id', pid, 'descripcion', left(desc_, 90), 'motivo', 'indicado por el administrador')) else '[]'::jsonb end,
    coalesce(d.busquedas, '[]'::jsonb), 'corrección de un administrador', 0.7,
    case p_tipo when 'modelo_mal_interpretado' then 'moto' when 'producto_existe' then 'asociacion' else 'familia' end, 'correccion', d.id, d.conversation_id,
    md5('correccion|' || d.id || '|' || p_tipo || '|' || coalesce(cod, '')), jsonb_build_object('retro_id', rid))
  on conflict on constraint preguntas_tenant_id_huella_key do update set veces = luna_conocimiento.preguntas.veces + 1, actualizado_en = now()
  returning id into q;
  return jsonb_build_object('ok', true, 'retro_id', rid, 'pregunta_id', q);
end $$;

create or replace function public.luna31_correcciones() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare t uuid := luna_conocimiento._admin();
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'tipo', r.tipo, 'nota', r.nota, 'estado', r.estado, 'creado_en', r.creado_en,
      'por', (select coalesce(p.full_name, p.email) from public.profiles p where p.id = r.por),
      'pregunta', (select jsonb_build_object('id', q.id, 'estado', q.estado) from luna_conocimiento.preguntas q where q.tenant_id = t and q.respuesta->>'retro_id' = r.id::text limit 1)) order by r.creado_en desc)
    from luna_prod.retro r where r.tenant_id = t and r.tipo in ('producto_existe', 'modelo_mal_interpretado', 'respuesta_correcta', 'derivacion_innecesaria')), '[]'::jsonb);
end $$;

revoke all on function public.luna31_corregir(uuid, text, text, text), public.luna31_correcciones() from public, anon;
grant execute on function public.luna31_corregir(uuid, text, text, text), public.luna31_correcciones() to authenticated;

SELECT public.registrar_migracion('luna_31b_correcciones.sql');
