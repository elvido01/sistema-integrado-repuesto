-- ============================================================================
-- Luna 2.9.2.4 — REPASO EN SOMBRA: el motor nuevo propone (SIN ENVIAR NI AVISAR) sobre mensajes reales
-- recientes de Morla que el motor anterior ya atendió, para comparar ambos con evidencia antes de
-- activar un porcentaje. La base elige los mensajes; crm-agente solo recibe un boleto de un solo uso.
--   select public.luna_prod_repaso_lanzar(8, 72);   -- 8 mensajes de las últimas 72 h (cada llamada, un lote)
-- Lo que se guarda: luna_prod.decisiones (modo 'sombra') y la memoria de sombra (estado_sombra).
-- Reversión: sql/luna_2924_repaso_revertir.sql
-- ============================================================================
create table if not exists luna_prod.repasos (
  id bigserial primary key,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  boleto_hash text not null unique,
  mensajes jsonb not null,
  creado_en timestamptz not null default now(),
  usado_en timestamptz
);
alter table luna_prod.repasos enable row level security;
revoke all on luna_prod.repasos from public, anon, authenticated;

create or replace function public.luna_prod_repaso_lanzar(p_limite int default 8, p_horas int default 72)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare e constant uuid := '00000000-0000-0000-0000-000000000001'; v_boleto text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_lista jsonb; v_auth text; v_n int;
begin
  if not exists (select 1 from luna_prod.config where tenant_id = e) then raise exception 'Morla sin motor nuevo'; end if;
  -- Mensajes de cliente por WhatsApp que el anterior atendió (contestó, derivó o decidió no contestar), sin repaso previo.
  select coalesce(jsonb_agg(jsonb_build_object('message_id', x.message_id, 'conversation_id', x.conversation_id, 'cuando', x.created_at,
           'anterior', jsonb_build_object('decision', x.decision, 'motivo', left(x.motivo, 200), 'respuesta', left(x.respuesta, 600))) order by x.created_at), '[]'::jsonb), count(*)
    into v_lista, v_n
    from (select a.message_id, a.conversation_id, a.decision, a.motivo, a.respuesta, m.created_at
            from public.crm_agente_acciones a
            join public.sales_messages m on m.id = a.message_id and m.sender_type = 'user'
            join public.sales_conversations c on c.id = a.conversation_id and c.platform = 'whatsapp'
           where a.tenant_id = e and a.decision in ('respondio', 'escalo', 'no_responder') and a.created_at > now() - make_interval(hours => least(greatest(p_horas, 1), 168))
             and not exists (select 1 from luna_prod.decisiones d where d.message_id = a.message_id and d.modo = 'sombra')
             and not exists (select 1 from luna_prod.repasos r, jsonb_array_elements(r.mensajes) j where j->>'message_id' = a.message_id::text and r.creado_en > now() - interval '15 minutes')
           order by a.created_at desc limit least(greatest(p_limite, 1), 10)) x;
  if v_n = 0 then return jsonb_build_object('ok', true, 'mensajes', 0); end if;
  -- La conversación necesita su fila (la sombra guarda ahí su memoria, nunca en la real).
  insert into luna_prod.conversaciones (conversation_id, tenant_id, asignado, asignado_en, bucket)
  select distinct (j->>'conversation_id')::uuid, e, null::text, now(), ((hashtext(j->>'conversation_id')::bigint % 100) + 100) % 100 from jsonb_array_elements(v_lista) j
  on conflict (conversation_id) do nothing;
  insert into luna_prod.repasos (tenant_id, boleto_hash, mensajes) values (e, encode(sha256(convert_to(v_boleto, 'UTF8')), 'hex'), v_lista);
  -- La llave pública (anon) sale de la función que ya la usa: no se repite en el repo.
  select substring(pg_get_functiondef('public.omni_avisos_ventana_llamar()'::regprocedure) from '''(eyJ[A-Za-z0-9_.-]+)''') into v_auth;
  perform net.http_post(url := 'https://zdvxowpuklbypweyqqki.supabase.co/functions/v1/crm-agente',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_auth),
    body := jsonb_build_object('luna_repaso', v_boleto), timeout_milliseconds := 10000);
  return jsonb_build_object('ok', true, 'mensajes', v_n);
end $$;

-- crm-agente canjea el boleto (una vez, 10 minutos): recibe la lista que eligió la base.
create or replace function public.luna_prod_repaso_tomar(p_boleto text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v luna_prod.repasos%rowtype;
begin
  update luna_prod.repasos set usado_en = now()
   where boleto_hash = encode(sha256(convert_to(coalesce(p_boleto, ''), 'UTF8')), 'hex') and usado_en is null and creado_en > now() - interval '10 minutes'
  returning * into v;
  if not found then return jsonb_build_object('ok', false); end if;
  return jsonb_build_object('ok', true, 'mensajes', v.mensajes);
end $$;

revoke all on function public.luna_prod_repaso_lanzar(int, int), public.luna_prod_repaso_tomar(text) from public, anon, authenticated;
grant execute on function public.luna_prod_repaso_tomar(text) to service_role;

SELECT public.registrar_migracion('luna_2924_repaso.sql');
