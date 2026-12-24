-- Revertir sql/luna_311b_preguntas_internas.sql (vuelve el texto de 3.1: las preguntas sin conversación quedan ocultas).
begin;
create or replace function public.luna31_preguntas(p_estado text default 'abiertas', p_tipo text default null, p_limite int default 50) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare t uuid := luna_conocimiento._admin();
begin
  return coalesce((select jsonb_agg(to_jsonb(q) - 'tenant_id' - 'conversation_id' - 'message_id' order by q.veces desc, q.actualizado_en desc) from (
    select * from luna_conocimiento.preguntas where tenant_id = t
      and (p_estado = 'todas' or (p_estado = 'abiertas' and estado in ('pendiente', 'en_revision', 'mas_informacion')) or estado = p_estado)
      and (p_tipo is null or tipo = p_tipo) and not luna_conocimiento._privada(conversation_id) is true
    order by veces desc, actualizado_en desc limit least(greatest(coalesce(p_limite, 50), 1), 200)) q), '[]'::jsonb);
end $$;
commit;
SELECT public.registrar_migracion('luna_311b_preguntas_internas_revertir.sql');
