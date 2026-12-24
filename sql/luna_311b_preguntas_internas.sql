-- (24/12/2026) Luna 3.1.1 — una pregunta SIN conversación (caso práctico, corrección o alta del administrador) no viene de un chat:
-- no puede ser privada, y antes quedaba OCULTA en «Luna me pregunta» porque _privada(null) = verdadero (así lo encontró la prueba integral:
-- la pregunta del caso TVS Stryker 125 no se veía en el Centro). _privada no cambia: para aprender de conversaciones, sin conversación
-- sigue contando como privada. Solo cambia el listado. Reversión: sql/luna_311b_preguntas_internas_revertir.sql
begin;
create or replace function public.luna31_preguntas(p_estado text default 'abiertas', p_tipo text default null, p_limite int default 50) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare t uuid := luna_conocimiento._admin();
begin
  return coalesce((select jsonb_agg(to_jsonb(q) - 'tenant_id' - 'conversation_id' - 'message_id' order by q.veces desc, q.actualizado_en desc) from (
    select * from luna_conocimiento.preguntas where tenant_id = t
      and (p_estado = 'todas' or (p_estado = 'abiertas' and estado in ('pendiente', 'en_revision', 'mas_informacion')) or estado = p_estado)
      and (p_tipo is null or tipo = p_tipo) and (conversation_id is null or not luna_conocimiento._privada(conversation_id))
    order by veces desc, actualizado_en desc limit least(greatest(coalesce(p_limite, 50), 1), 200)) q), '[]'::jsonb);
end $$;
commit;
SELECT public.registrar_migracion('luna_311b_preguntas_internas.sql');
