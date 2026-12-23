-- Luna 2.9.2.5-B — política de fotos y audios SIN texto, por empresa (luna_prod.config.adjuntos_politica).
--   conservador (por defecto): solo pasan a IA (visión / transcripción) con contexto comercial, o de un contacto
--                que escribe por primera vez · estricto: solo con contexto comercial · abierto: como antes.
-- luna_contexto_previo devuelve la política para que crm-agente, zernio-webhook y whatsapp-oficial decidan igual
-- (supabase/functions/_shared/luna2925/contexto.mjs · adjuntoPermitido). Misma firma: CREATE OR REPLACE no duplica.
-- Revertir: sql/luna_2925b_adjuntos_revertir.sql
alter table luna_prod.config add column if not exists adjuntos_politica text not null default 'conservador';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'config_adjuntos_politica_chk') then
    alter table luna_prod.config add constraint config_adjuntos_politica_chk check (adjuntos_politica in ('conservador', 'estricto', 'abierto'));
  end if;
end $$;

create or replace function public.luna_contexto_previo(p_conversation_id uuid, p_message_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_est jsonb; v_conv public.sales_conversations%rowtype; v_activo boolean; v_hasta timestamptz;
begin
  select * into v_conv from public.sales_conversations where id = p_conversation_id;
  if not found then return jsonb_build_object('existe', false); end if;
  v_est := public._luna_contacto_estado(p_conversation_id);
  v_activo := coalesce((v_est->>'contexto_activo')::boolean, false);
  if v_est->>'modo' in ('personal', 'interno', 'solo_humano', 'pausa', 'observacion', 'suplidor') then
    return jsonb_build_object('existe', true, 'tenant_id', v_conv.tenant_id, 'activo', v_activo, 'protegido', true,
      'modo', v_est->>'modo', 'fuente', v_est->>'fuente');
  end if;
  if not v_activo then
    return jsonb_build_object('existe', true, 'tenant_id', v_conv.tenant_id, 'activo', false, 'protegido', false, 'modo', v_est->>'modo');
  end if;
  select coalesce(m.enviado_en, m.created_at) into v_hasta from public.sales_messages m
   where m.id = p_message_id and m.conversation_id = p_conversation_id;
  return jsonb_build_object('existe', true, 'tenant_id', v_conv.tenant_id, 'activo', true, 'protegido', false,
    'modo', v_est->>'modo', 'fuente', v_est->>'fuente',
    'adjuntos', coalesce((select c.adjuntos_politica from luna_prod.config c where c.tenant_id = v_conv.tenant_id), 'conservador'),
    'historial', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', h.id,
        'quien', case when h.sender_type = 'user' then 'cliente'
                      when h.sender_type = 'assistant' or coalesce(h.raw_data->>'autor', '') = 'agente' then 'luna'
                      else 'vendedor' end,
        'tipo', h.message_type, 'texto', left(coalesce(h.message_text, ''), 600),
        'cuando', (extract(epoch from h.t) * 1000)::bigint) order by h.t, h.created_at), '[]'::jsonb)
      from (select m.*, coalesce(m.enviado_en, m.created_at) t from public.sales_messages m
             where m.conversation_id = p_conversation_id and m.sender_type in ('user', 'agent', 'assistant')
               and coalesce(m.enviado_en, m.created_at) <= coalesce(v_hasta, now())
               and coalesce(m.enviado_en, m.created_at) > now() - interval '30 days'
             order by coalesce(m.enviado_en, m.created_at) desc, m.created_at desc limit 40) h));
end $$;

SELECT public.registrar_migracion('luna_2925b_adjuntos.sql');
