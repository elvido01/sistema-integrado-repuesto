-- Luna 2.9.2.5 — ajuste: la corrección del administrador puede venir de una DECISIÓN del motor (el panel no
-- conoce la conversación). Misma firma: CREATE OR REPLACE no duplica la función.
-- Revertir: volver a correr la definición de sql/luna_2925_privacidad.sql (sección 6).
create or replace function public.luna_retro_registrar(p_conversation_id uuid, p_tipo text, p_decision_id uuid default null, p_nota text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare t uuid := public._luna_motor_admin(); v_id uuid; v_conv uuid := p_conversation_id;
begin
  if v_conv is null and p_decision_id is not null then
    select conversation_id into v_conv from luna_prod.decisiones where id = p_decision_id and tenant_id = t;
  end if;
  if v_conv is null or not exists (select 1 from public.sales_conversations where id = v_conv and tenant_id = t) then
    raise exception 'Conversación de otra empresa' using errcode = '42501';
  end if;
  insert into luna_prod.retro (tenant_id, conversation_id, decision_id, tipo, nota, por)
  values (t, v_conv, p_decision_id, p_tipo, left(nullif(btrim(p_nota), ''), 300), auth.uid()) returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'estado', 'pendiente_validacion');
end $$;
revoke all on function public.luna_retro_registrar(uuid, text, uuid, text) from public, anon;
grant execute on function public.luna_retro_registrar(uuid, text, uuid, text) to authenticated;

SELECT public.registrar_migracion('luna_2925_ajustes.sql');
