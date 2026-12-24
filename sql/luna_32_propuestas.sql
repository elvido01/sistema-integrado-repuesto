-- (24/12/2026) Luna 3.2 §10 — PREPARADA, NO APLICADA. Probada con BEGIN/ROLLBACK (scripts/luna32/probar-sql-produccion.mjs).
-- Registra una PROPUESTA de aprendizaje que viene de una conversación resuelta por un vendedor (módulo
-- supabase/functions/_shared/luna32/propuestas.mjs). Siempre queda PENDIENTE (o EN CONFLICTO si contradice lo aprobado):
-- nunca crea ni aprueba un conocimiento, nunca toca conocimientos/compatibilidades. Solo la llama el servidor (service_role).
-- Rechaza datos personales y precios en el texto. Duplicados: suma «veces» (misma huella por empresa).
-- Reversión: sql/luna_32_propuestas_revertir.sql
begin;
create or replace function public.luna32_propuesta_vendedor(p_tenant uuid, p jsonb)
returns jsonb language plpgsql security definer set search_path = public, luna_conocimiento as $$
declare
  v_tipo text := p->>'tipo';
  v_porque text := left(coalesce(p->>'porque', ''), 400);
  v_conf numeric := least(coalesce((p->>'confianza')::numeric, 0.4), 0.6);
  v_huella text := 'v32:' || md5(coalesce(p->>'huella', p::text));
  v_estado text := case when coalesce((p->>'contradice_aprobado')::boolean, false) then 'en_conflicto' else 'pendiente' end;
  v_texto text;
  v_id uuid;
begin
  if p_tenant is null or not exists (select 1 from tenants where id = p_tenant) then raise exception 'empresa inválida'; end if;
  if v_tipo not in ('asociacion', 'expresion', 'compatibilidad') then raise exception 'tipo de propuesta inválido'; end if;
  if coalesce((p->>'requiere_aprobacion_humana')::boolean, false) is not true then raise exception 'toda propuesta requiere aprobación humana'; end if;
  v_texto := v_porque || ' ' || coalesce((p->'datos')::text, '');
  if v_texto ~* '\m(809|829|849)[ -]?\d{3}[ -]?\d{4}\M|\m\d{3}-\d{7}-\d\M|[[:alnum:]._%+-]+@[[:alnum:].-]+\.[a-z]{2,}' then raise exception 'la propuesta trae datos personales'; end if;
  if v_texto ~* 'RD\$ ?\d|\m\d+ ?pesos\M|descuento|rebaja' then raise exception 'la propuesta trae un precio o descuento: no se memoriza'; end if;
  insert into luna_conocimiento.preguntas (tenant_id, estado, tipo, pregunta, concepto, candidatos, motivo, confianza, tipo_conocimiento, origen, huella, evidencia)
  values (p_tenant, v_estado, 'vendedor',
    left('Un vendedor resolvió una consulta: ' || v_porque || '. ¿Lo enseño a Luna?', 500),
    nullif(p->'datos'->>'concepto', ''), jsonb_build_array(p->'datos'), coalesce(p->>'clase', v_tipo), v_conf, v_tipo, 'vendedor', v_huella, 'codigo_en_mensaje')
  on conflict (tenant_id, huella) do update set veces = luna_conocimiento.preguntas.veces + 1, actualizado_en = now()
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'estado', v_estado, 'huella', v_huella);
end $$;
revoke all on function public.luna32_propuesta_vendedor(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.luna32_propuesta_vendedor(uuid, jsonb) to service_role;
commit;
SELECT public.registrar_migracion('luna_32_propuestas.sql');
