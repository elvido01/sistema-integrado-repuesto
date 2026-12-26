-- Luna 3.2.2-A — las búsquedas comerciales quedan GUARDADAS en luna_prod.decisiones (antes el JS las generaba y luna_prod_guardar las ignoraba).
-- Idempotente (add column if not exists + create or replace con la MISMA firma: conserva permisos). Sin pérdida de datos: las
-- decisiones históricas quedan con auditoria_busqueda = null (no se reescriben). RLS de luna_prod.decisiones intacto (sin políticas: solo
-- el servicio). Se conservan: el candado por conversación (for update + bloqueo_msg), la deduplicación (message_id, modo), el consumo,
-- el aprendizaje y el resto de validaciones, sin cambios. tenant_id sale SIEMPRE de luna_prod.conversaciones (nunca del JSON).
-- Orden: después de sql/luna_322_preguntas.sql y ANTES de desplegar crm-agente 3.2.2-A. Reversión: sql/luna_322a_auditoria_busquedas_revertir.sql
alter table luna_prod.decisiones add column if not exists auditoria_busqueda jsonb;
comment on column luna_prod.decisiones.auditoria_busqueda is 'Luna 3.2.2-A: escenario A–G, consultas, términos, filtros, candidatos, descartados, motivo de no buscar, pieza activa (sin datos del cliente; ≤ 16 KB)';
create index if not exists decisiones_auditoria_escenario on luna_prod.decisiones ((auditoria_busqueda->>'escenario'), creado_en desc) where auditoria_busqueda is not null;
CREATE OR REPLACE FUNCTION public.luna_prod_guardar(p_conversation_id uuid, p_message_id uuid, p_estado jsonb, p_decision jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_tenant uuid; v_dueno boolean; v_id uuid; v_aviso_nuevo boolean := false; v_modo text := coalesce(p_decision->>'modo', 'nuevo');
  v_aviso text := nullif(p_decision->'aviso'->>'id', ''); a jsonb;
  v_envia boolean := coalesce(p_decision->>'modo', 'nuevo') = 'nuevo' and nullif(p_decision->>'texto', '') is not null and p_decision->>'error' is null;
begin
  select tenant_id, coalesce(bloqueo_msg = p_message_id, false) into v_tenant, v_dueno from luna_prod.conversaciones where conversation_id = p_conversation_id for update;
  if v_tenant is null then raise exception 'conversación sin asignación de motor'; end if;
  if v_modo not in ('nuevo', 'sombra') then raise exception 'modo inválido'; end if;
  insert into luna_prod.decisiones (tenant_id, conversation_id, message_id, modo, version, accion, texto, motivo, resumen_interno, intencion,
    supervisor, herramientas, busquedas, fotos, intervencion, aviso, correcciones, compromisos, motor_anterior, tokens, costo_usd, ms, error, envio_error, auditoria_busqueda)
  values (v_tenant, p_conversation_id, p_message_id, v_modo, p_decision->>'version', p_decision->>'accion', left(p_decision->>'texto', 2000),
    left(p_decision->>'motivo', 500), left(p_decision->>'resumen_interno', 1200), p_decision->>'intencion', p_decision->'supervisor', p_decision->'herramientas',
    p_decision->'busquedas', p_decision->'fotos', p_decision->'intervencion', p_decision->'aviso', p_decision->'correcciones', p_decision->'compromisos',
    p_decision->'motor_anterior', p_decision->'tokens', coalesce((p_decision->>'costo_usd')::numeric, 0), (p_decision->>'ms')::int, left(p_decision->>'error', 500),
    case when not v_dueno then 'otro proceso tomó la conversación: no se envía' end,
    -- 3.2.2-A: registro auditable de la búsqueda (≤ 16 KB; si se pasa, queda el resumen y la marca «truncado»).
    case when coalesce(jsonb_typeof(p_decision->'auditoria_busqueda'), '') <> 'object' then null
         when octet_length((p_decision->'auditoria_busqueda')::text) <= 16384 then p_decision->'auditoria_busqueda'
         else jsonb_build_object('v', p_decision->'auditoria_busqueda'->'v', 'escenario', p_decision->'auditoria_busqueda'->'escenario', 'escenarios', p_decision->'auditoria_busqueda'->'escenarios',
           'realizada', p_decision->'auditoria_busqueda'->'realizada', 'consultas', p_decision->'auditoria_busqueda'->'consultas', 'motivo_sin_busqueda', p_decision->'auditoria_busqueda'->'motivo_sin_busqueda', 'truncado', true) end)
  on conflict (message_id, modo) do nothing
  returning id into v_id;
  if v_id is null then
    -- Repetido: suelta el candado que tomó esta vuelta (salvo que el original esté enviándose).
    if v_dueno then update luna_prod.conversaciones set bloqueo_hasta = null, bloqueo_msg = null where conversation_id = p_conversation_id and pendiente_decision is null; end if;
    return jsonb_build_object('ok', false, 'motivo', 'decisión ya registrada para este mensaje', 'duplicado', true);
  end if;
  insert into luna_prod.consumo (dia, tenant_id, modo, llamadas, usd, tokens_entrada, tokens_salida)
  values ((now() at time zone 'America/Santo_Domingo')::date, v_tenant, v_modo, coalesce((p_decision->>'llamadas')::int, 0), coalesce((p_decision->>'costo_usd')::numeric, 0),
    coalesce((p_decision->'tokens'->>'entrada')::bigint, 0), coalesce((p_decision->'tokens'->>'salida')::bigint, 0))
  on conflict (dia, tenant_id, modo) do update set llamadas = luna_prod.consumo.llamadas + excluded.llamadas, usd = luna_prod.consumo.usd + excluded.usd,
    tokens_entrada = luna_prod.consumo.tokens_entrada + excluded.tokens_entrada, tokens_salida = luna_prod.consumo.tokens_salida + excluded.tokens_salida;
  for a in select * from jsonb_array_elements(coalesce(p_decision->'aprendizaje', '[]'::jsonb)) loop
    insert into luna_prod.aprendizaje (tenant_id, conversation_id, message_id, tipo, detalle)
    values (v_tenant, p_conversation_id, p_message_id, a->>'tipo', a->'detalle') on conflict do nothing;
  end loop;
  if not v_dueno then return jsonb_build_object('ok', false, 'sin_candado', true, 'decision_id', v_id, 'motivo', 'otro proceso tomó la conversación'); end if;
  if v_modo = 'sombra' then
    update luna_prod.conversaciones set estado_sombra = coalesce(p_estado, estado_sombra), bloqueo_hasta = null, bloqueo_msg = null, ultima_actividad = now(), actualizado_en = now()
     where conversation_id = p_conversation_id;
  elsif v_envia then
    update luna_prod.conversaciones set estado_pendiente = p_estado, pendiente_decision = v_id, version_motor = coalesce(p_decision->>'version', version_motor),
      bloqueo_hasta = now() + interval '90 seconds', ultima_actividad = now(), actualizado_en = now()
     where conversation_id = p_conversation_id;
  else
    update luna_prod.conversaciones set estado = coalesce(p_estado, estado), estado_pendiente = null, pendiente_decision = null, version_motor = coalesce(p_decision->>'version', version_motor),
      bloqueo_hasta = null, bloqueo_msg = null, ultima_actividad = now(), actualizado_en = now()
     where conversation_id = p_conversation_id;
  end if;
  if v_aviso is not null and v_modo = 'nuevo' then
    v_aviso_nuevo := not exists (select 1 from luna_prod.avisos where tenant_id = v_tenant and conversation_id = p_conversation_id and aviso_id = v_aviso);
  end if;
  return jsonb_build_object('ok', true, 'decision_id', v_id, 'aviso_nuevo', v_aviso_nuevo, 'pendiente_envio', v_envia);
end $function$;
