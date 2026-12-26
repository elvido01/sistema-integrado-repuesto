-- Luna 3.2.2 — propuestas de aprendizaje con su pregunta (candidatos, diferencia texto/foto, motivo de la duda).
-- Cambia SOLO cómo se redacta la pregunta y el motivo: misma huella (deduplicación), mismos tipos, misma privacidad.
-- Probado con BEGIN/ROLLBACK (scripts/luna322/probar-sql.mjs). NO aplicado en producción.
CREATE OR REPLACE FUNCTION luna_conocimiento._desde_aprendizaje()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  -- 3.2.2: la propuesta trae su pregunta anonimizada (candidatos, foto, motivo); si no, la genérica de siempre.
  v_texto := coalesce(nullif(left(btrim(coalesce(d->>'pregunta', '')), 500), ''), case v_tipo_p
    when 'varios_candidatos' then format('Encontré una consulta de %s%s. Hay %s productos posibles. ¿Cuál debería ofrecer primero, o debo preguntar al cliente cuál necesita?', lower(v_pieza), case when v_moto <> '' then ' para ' || v_moto else '' end, greatest(jsonb_array_length(v_cands), 2))
    when 'producto_no_encontrado' then format('No encontré %s%s en el inventario. ¿Existe con otro nombre, otro código, una equivalencia confirmada, o no lo trabajamos?', lower(v_pieza), case when v_moto <> '' then ' para ' || v_moto else '' end)
    when 'compatibilidad' then format('Encontré %s (%s) pero su compatibilidad%s no está verificada. ¿Es compatible?', lower(v_pieza), coalesce(d->>'codigo', 's/c'), case when v_moto <> '' then ' con ' || v_moto else '' end)
    when 'moto' then format('Un cliente mencionó «%s» y no está en el registro de modelos. ¿A qué modelo corresponde?', left(v_moto, 40))
    else format('Derivé una consulta%s que quizá podía resolver. ¿Qué me faltó saber?', case when v_moto <> '' then ' de ' || v_moto else '' end) end);
  v_huella := md5(v_tipo_p || '|' || luna_conocimiento._norm(coalesce(d->>'concepto', v_pieza)) || '|' || luna_conocimiento._norm(coalesce(d->'moto'->>'modelo', v_moto)) || '|' ||
    coalesce((select string_agg(x->>'codigo', ',' order by x->>'codigo') from jsonb_array_elements(case when v_tipo_p = 'varios_candidatos' then v_cands else '[]'::jsonb end) x), ''));
  insert into luna_conocimiento.preguntas (tenant_id, tipo, pregunta, pieza, concepto, moto, candidatos, busquedas, motivo, confianza, tipo_conocimiento, origen, aprendizaje_id, conversation_id, message_id, huella)
  values (new.tenant_id, v_tipo_p, left(v_texto, 500), nullif(v_pieza, ''), d->>'concepto', d->'moto', v_cands, coalesce(d->'busquedas', '[]'::jsonb),
    coalesce(nullif(left(d->>'motivo_duda', 120), ''), case v_tipo_p when 'varios_candidatos' then 'varios productos posibles para la misma pieza' when 'producto_no_encontrado' then 'ninguna búsqueda encontró la pieza'
      when 'compatibilidad' then 'el producto no tiene la moto en su lista de modelos' when 'moto' then 'modelo no registrado' else 'derivación que el motor pudo resolver' end),
    case v_tipo_p when 'varios_candidatos' then 0.5 when 'compatibilidad' then 0.4 else 0.2 end,
    case v_tipo_p when 'varios_candidatos' then 'familia' when 'producto_no_encontrado' then 'asociacion' when 'compatibilidad' then 'compatibilidad' when 'moto' then 'moto' else 'familia' end,
    'motor', new.id, new.conversation_id, new.message_id, v_huella)
  on conflict on constraint preguntas_tenant_id_huella_key do update set veces = luna_conocimiento.preguntas.veces + 1, actualizado_en = now(),
    estado = case when luna_conocimiento.preguntas.estado in ('descartada', 'obsoleta') then luna_conocimiento.preguntas.estado else luna_conocimiento.preguntas.estado end;
  return new;
end $function$;
