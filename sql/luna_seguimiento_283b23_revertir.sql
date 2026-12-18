-- ============================================================
-- REVERSIÓN de la 2.8.3-B.2/B.3 (generada junto con la migración).
-- ------------------------------------------------------------
-- Reversiones separadas:
--   A. Desactivar SOLO la prueba interna (emergencia):
--        select luna_privada.b3_desactivar('00000000-0000-0000-0000-000000000001', 'emergencia');
--   B. Webhook: volver a desplegar zernio-webhook del commit anterior (93c6aa6ba):
--        git show 93c6aa6ba:supabase/functions/zernio-webhook/index.ts > supabase/functions/zernio-webhook/index.ts
--        node scripts/desplegar-funcion.mjs zernio-webhook
--      (sin la B.2 en la base, la llamada nueva devolvería «no interceptado»: tampoco rompe).
--   C. Interfaz: revertir LunaLaboratorioWhatsApp.jsx y LunaSeguimiento.jsx y publicar.
--   D. ESTE archivo: restaura las funciones de la B.1/2.8.3 tal cual estaban, quita
--      disparadores, funciones y tablas de la B.2/B.3. Respalda antes en
--      luna_privada.b23_respaldo_* (no borra evidencia). No toca el piloto de caja.
-- Ojo: al revertir vuelve el comportamiento anterior (la nota manual vuelve a
-- autorizar). Solo si lo decide el propietario.
-- ============================================================
begin;

-- Respaldo
create table if not exists luna_privada.b23_respaldo_consentimientos as select * from luna_privada.b1_consentimientos with no data;
insert into luna_privada.b23_respaldo_consentimientos select * from luna_privada.b1_consentimientos where modo = 'interno' or estado in ('reservado', 'incierto', 'cancelado');
create table if not exists luna_privada.b23_respaldo_solicitudes as select * from luna_privada.b1_solicitudes with no data;
insert into luna_privada.b23_respaldo_solicitudes select * from luna_privada.b1_solicitudes where modo = 'interno';
do $r$ begin
  if to_regclass('luna_privada.b3_sesiones') is not null then
    create table if not exists luna_privada.b23_respaldo_sesiones as select * from luna_privada.b3_sesiones with no data;
    insert into luna_privada.b23_respaldo_sesiones select * from luna_privada.b3_sesiones;
    create table if not exists luna_privada.b23_respaldo_mensajes as select * from luna_privada.b3_mensajes with no data;
    insert into luna_privada.b23_respaldo_mensajes select * from luna_privada.b3_mensajes;
  end if;
end $r$;
-- Estados nuevos → los de antes (nunca vuelven a «vigente»: no se reutilizan)
update luna_privada.b1_consentimientos set estado = 'revocado', motivo_revocacion = coalesce(motivo_revocacion, 'reversion_b23')
 where estado in ('reservado', 'incierto', 'cancelado');
delete from luna_privada.b1_consentimientos where modo = 'interno';
delete from luna_privada.b1_botones where solicitud in (select id from luna_privada.b1_solicitudes where modo = 'interno');
delete from luna_privada.b1_eventos where solicitud in (select id from luna_privada.b1_solicitudes where modo = 'interno');
delete from luna_privada.b1_solicitudes where modo = 'interno';
alter table luna_privada.b1_consentimientos drop constraint if exists b1_consentimientos_estado_check;
alter table luna_privada.b1_consentimientos add constraint b1_consentimientos_estado_check
  check (estado in ('vigente', 'rechazado', 'yo_aviso', 'revocado', 'vencido', 'consumido', 'suspendido'));
alter table luna_privada.b1_consentimientos drop constraint if exists b1_consentimientos_modo_check;
alter table luna_privada.b1_consentimientos add constraint b1_consentimientos_modo_check check (modo in ('simulacion', 'real'));
alter table luna_privada.b1_solicitudes drop constraint if exists b1_solicitudes_modo_check;
alter table luna_privada.b1_solicitudes add constraint b1_solicitudes_modo_check check (modo in ('simulacion', 'real'));

drop trigger if exists luna283b2_intento_reserva on luna_privada.intentos_27;
drop trigger if exists luna283b2_intento_estado on luna_privada.intentos_27;
drop trigger if exists luna283b2_intento_reservado on luna_privada.intentos_27;

-- Funciones anteriores, literales
create or replace function luna_privada.respuesta_posterior_283(p_empresa uuid, p_tel text, p_chat uuid, p_desde timestamptz)
returns jsonb language sql stable set search_path = '' as $$
  with chats as (
    select p_chat id where p_chat is not null
    union
    select h.id from public.sales_conversations h
     where p_tel is not null and h.tenant_id = p_empresa and luna_privada.tel_rd(h.customer_phone) = p_tel),
  m as (
    select u.id, u.message_text, u.message_type, coalesce(u.enviado_en, u.created_at) momento, u.created_at registrado,
           u.conversation_id
      from public.sales_messages u join chats c on c.id = u.conversation_id
     where u.tenant_id = p_empresa and u.sender_type = 'user'
       and coalesce(u.message_type, 'text') not in ('system', 'status', 'receipt', 'read', 'delivery', 'reaction_removed')
       and p_desde is not null
       and (coalesce(u.enviado_en, u.created_at) > p_desde or u.created_at > p_desde)
       and least(coalesce(u.enviado_en, u.created_at), u.created_at) <= luna_privada.ahora())
  select case when count(*) = 0 then jsonb_build_object('hay', false, 'conteo', 0)
    else jsonb_build_object(
      'hay', true,
      'conteo', count(*),
      'ultimo_msg', (array_agg(m.id order by greatest(m.momento, m.registrado) desc, m.id desc))[1],
      'ultimo_momento', max(greatest(m.momento, m.registrado)),
      'primero_momento', min(least(m.momento, m.registrado)),
      'otro_chat', bool_or(m.conversation_id <> p_chat),
      'fuera_de_orden', bool_or(m.momento <= p_desde and m.registrado > p_desde),
      'tipo', (array_agg(luna_privada.tipo_respuesta_283(m.message_text, m.message_type)
                         order by greatest(m.momento, m.registrado) desc, m.id desc))[1],
      'tipos', (select jsonb_agg(distinct luna_privada.tipo_respuesta_283(z.message_text, z.message_type)) from m z))
    end
  from m $$;

create or replace function luna_privada.compra_277(
  p_opp uuid, p_empresa uuid, p_cliente uuid, p_tel text, p_chats uuid[], p_ficha uuid,
  p_desde timestamptz, p_cotizacion uuid, p_verificado timestamptz
) returns jsonb language plpgsql stable set search_path = '' as $$
declare
  q jsonb;
  r jsonb;
  sug jsonb;
  v_hasta timestamptz;
  v_solo_permiso boolean;
begin
  q := luna_privada.cantidades_2821(p_opp);
  if q is not null and q->>'estado' <> 'sin_vinculo' then
    return jsonb_build_object('fuente', 'vinculo_venta', 'cantidades', q,
      'estado', case q->>'estado'
                  when 'completa' then 'compro_cotizado'
                  when 'completa_adicional' then 'compro_cotizado'
                  when 'equivalente_revisada' then 'compro_cotizado'
                  when 'parcial' then 'compra_parcial_revision'
                  when 'diferente' then 'compra_diferente_revision'
                  when 'devolucion' then 'vinculo_con_devolucion'
                  when 'anulada' then 'vinculo_factura_anulada'
                  else 'compra_pendiente_confirmacion' end);
  end if;
  r := luna_privada.compra_27(p_empresa, p_cliente, p_tel, p_chats, p_ficha, p_desde, p_cotizacion, p_verificado);
  -- Si lo único que escribió el cliente después del precio fue un permiso
  -- (explícito, con horario o un «sí»), eso no es seguir negociando. (Igual
  -- que 2.8.1; la aprobación anterior a ese mensaje queda suspendida aparte.)
  if r->>'fuente' = 'conversacion' and r->>'estado' in ('contacto_posterior', 'negociando') then
    select max(coalesce(m.enviado_en, m.created_at)),
           bool_and(luna_privada.clasificar_consentimiento_277(m.message_text) in ('explicito', 'temporal', 'afirmativo'))
      into v_hasta, v_solo_permiso
      from public.sales_messages m
     where m.tenant_id = p_empresa and m.conversation_id = any (p_chats) and m.sender_type = 'user'
       and coalesce(m.enviado_en, m.created_at) > p_desde
       and coalesce(m.enviado_en, m.created_at) <= luna_privada.ahora();
    -- 2.8.3-B: el «permiso» del chat ya no basta: solo una base verificada.
    if v_solo_permiso and luna_privada.base_valida_283(p_opp) is not null then
      r := luna_privada.compra_27(p_empresa, p_cliente, p_tel, p_chats, p_ficha, v_hasta, p_cotizacion, p_verificado)
           || jsonb_build_object('permiso_en_chat', true);
    end if;
  end if;
  if r->>'estado' in ('no_verificable', 'sin_compra_detectada') and r->>'fuente' <> 'verificacion_humana' then
    sug := luna_privada.sugerencias_venta_277(p_opp);
    if jsonb_array_length(sug) > 0 then
      return jsonb_build_object('estado', 'compra_probable', 'fuente', 'venta_mostrador_parecida',
        'sugerencias', jsonb_array_length(sug), 'antes', r->>'estado');
    end if;
  end if;
  return r;
end $$;

create or replace function luna_privada.evaluar_una_27(p_id uuid, p_reserva boolean default false)
returns jsonb language plpgsql volatile set search_path = '' as $$
declare
  o luna_privada.oportunidades_27%rowtype;
  cfg jsonb;
  s record;
  c record;
  v_ahora timestamptz := luna_privada.ahora();
  v_loc timestamp;
  v_modo text;
  v_tel text;
  v_chats uuid[];
  v_ult timestamptz;
  v_ventana timestamptz;
  v_ident jsonb;
  v_compra jsonb;
  v_cli uuid;
  v_huella text;
  v_motivo text := null;
  v_terminal text := null;
  v_resultado text := null;
  v_mensaje text;
  v_construido jsonb;
  v_estado text;
  v_hoy timestamptz;
  v_stock numeric;
  v_apto boolean;
  v_prod uuid;
  v_cons uuid;
  v_cons_estado text;
  v_conv jsonb;
  v_haprob text;
  v_aprob uuid;
  v_propio uuid;
  v_clase text;
  v_no boolean;
  v_canal boolean;
  v_neg boolean;
  v_temp boolean;
  v_entrada jsonb;
  v_otro boolean;
  v_cond boolean;
  v_contra boolean;
  v_promo boolean;
  v_resp jsonb;
  v_base uuid;
begin
  -- 2.8.2.1-A: ANTES de evaluar, una aprobación anterior a un mensaje nuevo
  -- del cliente queda suspendida (sin depender del clasificador).
  perform luna_privada.suspender_2821(p_id, case when p_reserva then 'reserva' else 'evaluacion' end);
  select * into o from luna_privada.oportunidades_27 where id = p_id for update;
  if not found then return null; end if;
  if o.estado not in ('nuevo', 'evaluado', 'pendiente_aprobacion', 'aprobado', 'pospuesto')
     and not (p_reserva and o.estado = 'reservado') then
    return jsonb_build_object('apto', false, 'motivo', 'estado_' || o.estado, 'estado', o.estado);
  end if;
  cfg := luna_privada.cfg_27(o.empresa);
  if cfg is null then return null; end if;
  v_modo := cfg->>'modo';
  if p_reserva then
    -- 2.8.2.1: el control final evalúa con el intento ya «transmitiendo»: es el propio.
    select i.id into v_propio from luna_privada.intentos_27 i where i.oportunidad = o.id and i.estado in ('reservado', 'transmitiendo');
  end if;

  -- Clase de la cotización (las oportunidades anteriores a la 2.8.1 se clasifican ahora).
  v_clase := coalesce(o.clase_cotizacion, luna_privada.clase_cotizacion_msg_281(o.precio_msg), 'no_comercial');

  select * into s from public.crm_seguimiento where id = o.ficha and tenant_id = o.empresa;
  select * into c from public.sales_conversations where id = o.chat and tenant_id = o.empresa;
  v_tel := luna_privada.tel_rd(coalesce(nullif(c.customer_phone, ''), s.telefono,
          (select z.telefono from public.zernio_conversacion_tel z
            where z.tenant_id = o.empresa and z.zernio_conversation_id = c.metadata->>'zernio_conversation_id'
            order by z.creado_at desc limit 1)));
  select array_agg(x.id) into v_chats from (
    select o.chat id
    union
    select h.id from public.sales_conversations h
     where v_tel is not null and h.tenant_id = o.empresa and luna_privada.tel_rd(h.customer_phone) = v_tel) x;
  v_chats := coalesce(v_chats, array[o.chat]);
  v_entrada := luna_privada.entrada_2821(o.empresa, v_tel, o.chat);
  -- 2.8.3-B: ¿el cliente escribió después de la cotización? (sin clasificador)
  v_resp := luna_privada.respuesta_posterior_283(o.empresa, v_tel, o.chat, o.momento_precio);
  if coalesce((v_resp->>'hay')::boolean, false) then v_base := luna_privada.base_valida_283(o.id); end if;
  select max(coalesce(m.enviado_en, m.created_at)) into v_ult from public.sales_messages m
   where m.tenant_id = o.empresa and m.conversation_id = o.chat and m.sender_type = 'user'
     and coalesce(m.enviado_en, m.created_at) <= v_ahora;
  v_ventana := v_ult + interval '24 hours';
  v_prod := coalesce(o.producto_id, s.producto_id);

  v_huella := md5(concat_ws('|', v_tel, s.estado, s.actualizado_en, s.factura_id, s.cliente_id, c.cliente_id,
    (select max(coalesce(m.enviado_en, m.created_at)) from public.sales_messages m
      where m.tenant_id = o.empresa and m.conversation_id = any (v_chats)),
    (select max(f.created_at) from public.facturas f where f.tenant_id = o.empresa),
    (select max(p.updated_at) from public.pedidos p where p.tenant_id = o.empresa),
    (select max(q.created_at) from public.solicitudes_clientes q where q.tenant_id = o.empresa),
    (select max(greatest(l.creado, coalesce(l.anulado_en, l.creado))) from luna_privada.vinculos_27 l
      where l.empresa = o.empresa and l.telefono = v_tel),
    (select max(greatest(w.creado, coalesce(w.anulado_en, w.creado))) from luna_privada.vinculos_venta_27 w
      where w.oportunidad = o.id),
    -- 2.8.2: estado de las facturas vinculadas (anulación) y sus devoluciones.
    (select string_agg(coalesce(f.estado, 'x') || ':' ||
              (select count(*) from public.devoluciones dv where dv.factura_id = f.id and dv.tenant_id = f.tenant_id), ',')
       from luna_privada.vinculos_venta_27 w join public.facturas f on f.id = w.factura_id and f.tenant_id = w.empresa
      where w.oportunidad = o.id and w.anulado_en is null),
    (select max(k.updated_at) from public.clientes k where k.tenant_id = o.empresa),
    o.verificado_sin_compra));

  if v_huella is distinct from o.huella or p_reserva or o.ident is null then
    v_ident := luna_privada.identificar_27(o.empresa, v_tel, o.chat, s.cliente_id);
    v_cli := nullif(v_ident->>'cliente', '')::uuid;
    v_compra := luna_privada.compra_277(o.id, o.empresa, v_cli, v_tel, v_chats, o.ficha, o.momento_precio,
                                        c.cotizacion_id, o.verificado_sin_compra);
  else
    v_ident := o.ident; v_compra := o.compra; v_cli := o.cliente;
  end if;

  -- Lo que el cliente dijo sobre ser contactado (TODOS sus chats, todo el
  -- historial para exclusión/revocación/canal; negativa y horario desde la
  -- conversación de esta cotización).
  select coalesce(bool_or(cl in ('no_contacto', 'revocacion')), false),
         coalesce(bool_or(cl = 'canal_prohibido'), false),
         coalesce(bool_or(cl = 'negativo' and t >= o.momento_precio - interval '24 hours'), false),
         coalesce(bool_or(cl = 'temporal' and t >= o.momento_precio - interval '24 hours'), false),
         coalesce(bool_or(cl = 'otro_canal' and t >= o.momento_precio - interval '24 hours'), false),
         coalesce(bool_or(cl = 'condicionado' and t >= o.momento_precio - interval '24 hours'), false),
         coalesce(bool_or(cl = 'contradictorio' and t >= o.momento_precio - interval '24 hours'), false),
         coalesce(bool_or(cl = 'no_promociones' and t >= o.momento_precio - interval '24 hours'), false)
    into v_no, v_canal, v_neg, v_temp, v_otro, v_cond, v_contra, v_promo
    from (select luna_privada.clasificar_consentimiento_277(m.message_text) cl, coalesce(m.enviado_en, m.created_at) t
            from public.sales_messages m
           where m.tenant_id = o.empresa and m.conversation_id = any (v_chats) and m.sender_type = 'user'
             and coalesce(m.enviado_en, m.created_at) <= v_ahora) z;

  -- ── Bloqueos, del más grave al más leve ──
  if o.ficha is not null and s.id is null then
    v_terminal := 'descartado'; v_motivo := 'ficha_cerrada';
  elsif s.id is not null and (s.estado = 'comprado' or s.factura_id is not null) then
    v_terminal := 'comprado'; v_motivo := 'compra_confirmada'; v_resultado := 'compro';
  elsif s.id is not null and s.estado <> 'precio_enviado' then
    v_terminal := 'descartado'; v_motivo := 'ficha_' || s.estado;
  elsif c.id is null then
    v_terminal := 'descartado'; v_motivo := 'chat_inexistente';
  elsif v_clase not in ('cotizacion_confirmada', 'cotizacion_probable') then
    v_terminal := 'descartado'; v_motivo := 'no_es_cotizacion';
  elsif s.id is not null and s.actualizado_en <> s.creado_en then
    v_terminal := 'descartado'; v_motivo := 'intervencion_humana';
  elsif public._ia_conversacion_excluida(o.chat)
     or exists (select 1 from public.crm_no_seguir n where n.tenant_id = o.empresa and v_tel is not null
                 and luna_privada.tel_rd(n.telefono) = v_tel) then
    v_terminal := 'excluido'; v_motivo := 'excluido';
  elsif v_no then
    v_terminal := 'excluido'; v_motivo := 'pidio_no_contacto';
  elsif v_canal then
    v_terminal := 'excluido'; v_motivo := 'prohibio_whatsapp';
  elsif exists (select 1 from public.sales_messages m
                 where m.tenant_id = o.empresa and m.conversation_id = any (v_chats) and m.sender_type = 'agent'
                   and m.id <> o.precio_msg
                   and coalesce(m.raw_data->>'intento', '') is distinct from coalesce(v_propio::text, '-')
                   and not luna_privada.es_solicitud_consentimiento_277(m.message_text)
                   and (m.status = 'queued'
                        or (coalesce(m.enviado_en, m.created_at) > o.momento_precio
                            and coalesce(m.enviado_en, m.created_at) <= v_ahora))) then
    v_terminal := 'descartado'; v_motivo := 'actividad_posterior';
  elsif v_compra->>'estado' in ('compro_cotizado', 'compro_otro', 'compra_parcial') then
    v_terminal := 'comprado'; v_motivo := v_compra->>'estado'; v_resultado := 'compro';
  elsif v_compra->>'estado' in ('rechazo', 'contacto_posterior', 'negociando') then
    v_terminal := 'descartado'; v_motivo := v_compra->>'estado'; v_resultado := 'respondio';
  elsif v_neg then
    v_terminal := 'descartado'; v_motivo := 'negativa_cliente'; v_resultado := 'respondio';
  elsif v_promo then
    v_terminal := 'descartado'; v_motivo := 'rechazo_promociones'; v_resultado := 'respondio';
  elsif v_ult is null then
    v_terminal := 'descartado'; v_motivo := 'sin_mensaje_cliente';
  elsif v_ahora >= v_ventana - make_interval(mins => (cfg->>'margen_ventana_min')::int) then
    v_terminal := 'vencido'; v_motivo := 'ventana_vencida';
  elsif c.platform <> 'whatsapp' or coalesce(c.metadata->>'source', '') <> 'zernio'
     or nullif(c.metadata->>'zernio_conversation_id', '') is null
     or not exists (select 1 from public.zernio_cuentas z where z.tenant_id = o.empresa and z.activo
                     and z.zernio_account_id = c.metadata->>'zernio_account_id') then
    v_terminal := 'descartado'; v_motivo := 'canal_no_soportado';
  -- 2.8.2: una caja seleccionó esta cotización (o falló al vincularla).
  elsif exists (select 1 from luna_privada.vinculos_caja_28 k where k.oportunidad = o.id
                 and (k.estado = 'fallo' or (k.estado = 'seleccionada' and k.vence > v_ahora))) then
    v_motivo := 'vinculo_caja_pendiente';
  elsif o.revision_humana is not null then
    v_motivo := 'revision_' || o.revision_humana;
  elsif v_compra->>'estado' in ('compra_parcial_revision', 'compra_diferente_revision', 'compra_pendiente_confirmacion',
                                'vinculo_factura_anulada', 'vinculo_con_devolucion') then
    v_motivo := v_compra->>'estado';
  elsif v_clase = 'cotizacion_probable' then
    v_motivo := 'cotizacion_probable';
  elsif v_otro then
    v_motivo := 'prefiere_otro_canal';
  elsif v_cond then
    v_motivo := 'permiso_condicionado';
  elsif v_contra then
    v_motivo := 'consentimiento_contradictorio';
  elsif v_temp then
    v_motivo := 'restriccion_temporal';
  elsif v_tel is null then
    v_motivo := 'sin_telefono';
  elsif c.assigned_to is not null then
    v_motivo := 'asignado_vendedor';
  elsif exists (select 1 from public.crm_agente_acciones a where a.tenant_id = o.empresa
                 and a.conversation_id = any (v_chats) and a.decision = 'escalo'
                 and a.created_at >= o.momento_precio - interval '1 hour' and a.created_at <= v_ahora) then
    v_motivo := 'derivado_por_luna';
  elsif v_compra->>'estado' = 'pedido_pendiente' then
    v_motivo := 'pedido_pendiente';
  elsif v_ident->>'estado' = 'ambiguo' then
    v_motivo := 'identidad_ambigua';
  elsif v_compra->>'estado' = 'compra_probable' then
    v_motivo := 'compra_probable';
  elsif v_compra->>'estado' = 'no_verificable' then
    v_motivo := 'compra_no_verificable';
  elsif not public._crm_agente_plan_ok(o.empresa) then
    v_motivo := 'plan_inactivo';
  end if;

  -- 2.8.3-B: CUALQUIER respuesta auténtica del cliente posterior a la
  -- cotización suspende el seguimiento por abandono (antes y después de
  -- aprobar, con consentimiento anterior o sin él), salvo una base nueva
  -- verificada por una persona. Las salidas terminales de arriba (compra,
  -- exclusión, cierre) siguen mandando.
  if v_terminal is null and coalesce((v_resp->>'hay')::boolean, false) and v_base is null then
    v_motivo := 'respuesta_posterior';
  end if;

  if v_motivo is null and v_prod is not null then
    if exists (select 1 from public.productos p where p.id = v_prod and p.tenant_id = o.empresa) then
      v_stock := public.get_stock_actual(v_prod);
      if coalesce(v_stock, 0) <= 0 then v_motivo := 'producto_agotado'; end if;
    end if;
  end if;

  -- Consentimiento: canal WhatsApp, propósito seguimiento, sin negativa posterior.
  v_cons := luna_privada.consentimiento_vigente_277(o.empresa, v_tel, o.id, o.producto);
  if v_cons is not null then
    v_cons_estado := 'vigente';
  else
    v_conv := luna_privada.consentimiento_conversacion_277(o.empresa, o.chat, o.momento_precio);
    if v_conv is not null then
      insert into luna_privada.solicitudes_consentimiento_28 (empresa, oportunidad, chat, modo, msg_solicitud,
             msg_respuesta, clase_respuesta, creado, respondido_en)
      values (o.empresa, o.id, o.chat, 'observada', (v_conv->>'solicitud')::uuid, (v_conv->>'respuesta')::uuid,
              v_conv->>'clase', v_ahora, (v_conv->>'momento')::timestamptz)
      on conflict (oportunidad, msg_solicitud) where modo = 'observada' do nothing;
    end if;
    if v_conv->>'clase' = 'explicito' and v_tel is not null and not (v_no or v_canal or v_neg or v_otro or v_cond or v_contra or v_promo) then
      if (cfg->>'consentimiento_auto')::boolean and v_terminal is null then
        insert into luna_privada.consentimientos_27 (empresa, telefono, alcance, oportunidad, fuente, fuente_tipo,
               conversacion, msg_solicitud, msg_respuesta, clase_respuesta, registrado, vigente_hasta, cliente,
               canal, proposito)
        values (o.empresa, v_tel, 'cotizacion', o.id, 'Respuesta explícita del cliente en el chat', 'conversacion',
                o.chat, (v_conv->>'solicitud')::uuid, (v_conv->>'respuesta')::uuid, 'explicito', v_ahora,
                v_ahora + interval '30 days', v_cli, 'whatsapp', 'seguimiento_cotizacion')
        returning id into v_cons;
        v_cons_estado := 'vigente';
      else
        v_cons_estado := 'sugerido';
      end if;
    elsif v_conv->>'clase' = 'afirmativo' and not (v_no or v_canal or v_neg or v_otro or v_cond or v_contra or v_promo) then
      v_cons_estado := 'sugerido';            -- «sí» a la pregunta: lo confirma una persona
    elsif v_no or v_canal or v_neg or v_otro or v_contra or v_promo or exists (select 1 from luna_privada.consentimientos_27 k where k.empresa = o.empresa
                   and k.telefono = v_tel and k.revocado_en is not null) then
      v_cons_estado := 'revocado';
    else
      v_cons_estado := 'ninguno';
    end if;
  end if;
  if v_motivo is null and v_cons is null then
    v_motivo := 'sin_consentimiento';
    -- Mecanismo de solicitud de permiso: en simulación solo se ANOTA lo que
    -- Luna preguntaría (texto fijo), nunca se envía.
    if v_terminal is null and v_modo = 'simulacion' and not p_reserva then
      insert into luna_privada.solicitudes_consentimiento_28 (empresa, oportunidad, chat, modo, texto, creado)
      values (o.empresa, o.id, o.chat, 'simulacion', cfg->>'propuesta_consentimiento', v_ahora)
      on conflict (oportunidad) where modo = 'simulacion' do nothing;
    end if;
  end if;

  if v_motivo is null then
    if exists (select 1 from luna_privada.intentos_27 i where i.empresa = o.empresa and i.estado <> 'cancelado'
                and i.id is distinct from v_propio
                and (i.oportunidad = o.id or i.precio_msg = o.precio_msg)) then
      v_motivo := 'duplicado_cotizacion';
    elsif exists (select 1 from luna_privada.intentos_27 i where i.empresa = o.empresa and i.estado <> 'cancelado'
                   and i.id is distinct from v_propio
                   and (i.telefono = v_tel or (v_cli is not null and i.cliente = v_cli) or i.chat = any (v_chats))
                   and i.reservado > v_ahora - make_interval(days => (cfg->>'dias_entre_cliente')::int))
       or (v_modo = 'simulacion' and exists (
             select 1 from luna_privada.oportunidades_27 x where x.empresa = o.empresa and x.id <> o.id
               and x.simulado_en is not null
               and (x.telefono = v_tel or (v_cli is not null and x.cliente = v_cli) or x.chat = any (v_chats))
               and x.simulado_en > v_ahora - make_interval(days => (cfg->>'dias_entre_cliente')::int))) then
      v_motivo := 'duplicado_cliente';
    end if;
  end if;

  v_loc := v_ahora at time zone 'America/Santo_Domingo';
  if v_motivo is null then
    v_hoy := date_trunc('day', v_loc) at time zone 'America/Santo_Domingo';
    if (select count(*) from luna_privada.intentos_27 i where i.empresa = o.empresa and i.estado <> 'cancelado'
          and i.id is distinct from v_propio and i.reservado >= v_hoy)
       + (case when v_modo = 'simulacion' then (select count(*) from luna_privada.oportunidades_27 x
              where x.empresa = o.empresa and x.id <> o.id and x.simulado_en >= v_hoy) else 0 end)
       >= (cfg->>'limite_diario')::int then
      v_motivo := 'limite_diario';
    end if;
  end if;

  if v_motivo is null and (cfg->>'pausa')::boolean then v_motivo := 'pausa'; end if;
  if v_motivo is null and o.pospuesto_hasta is not null and o.pospuesto_hasta > v_ahora then
    v_motivo := 'pospuesto';
  end if;
  if v_motivo is null and v_ahora - o.momento_precio < make_interval(hours => (cfg->>'horas_espera')::int) then
    v_motivo := 'antes_de_espera';
  end if;
  if v_motivo is null and not (cfg->'dias') @> to_jsonb(extract(isodow from v_loc)::int) then
    v_motivo := 'dia_no_permitido';
  end if;
  if v_motivo is null and (extract(hour from v_loc) < (cfg->>'hora_inicio')::int
                           or extract(hour from v_loc) >= (cfg->>'hora_fin')::int) then
    v_motivo := 'fuera_horario';
  end if;
  if v_motivo is null and v_modo = 'desactivado' then v_motivo := 'modo_desactivado'; end if;

  -- Mensaje final: SOLO biblioteca cerrada, validado tras insertar la pieza.
  v_construido := luna_privada.construir_mensaje_277(cfg, btrim(o.producto), o.mensaje_editado);
  v_mensaje := v_construido->>'mensaje';
  if v_motivo is null and not (luna_privada.validar_mensaje_28(v_mensaje,
       case when v_construido->>'plantilla_id' in ('P2', 'P4') or v_construido->>'plantilla' = 'producto'
            then btrim(o.producto) end)->>'ok')::boolean then
    v_motivo := 'supervisor';
  end if;
  v_apto := v_motivo is null;

  v_haprob := md5(concat_ws('|', o.id, o.precio_msg, o.chat, v_tel, v_cli, v_mensaje, v_cons,
                            coalesce(btrim(o.producto), ''), v_prod,
                            -- 2.8.2.1-A: cualquier mensaje nuevo del cliente cambia la huella.
                            v_entrada->>'huella'));
  v_aprob := case when v_modo in ('aprobacion', 'automatico')
                  then luna_privada.aprobacion_valida_277(o.id, v_haprob, v_modo, (cfg->>'version')::bigint) end;

  if p_reserva then
    v_estado := coalesce(v_terminal, o.estado);
  elsif v_terminal is not null then
    v_estado := v_terminal;
  elsif v_apto then
    if v_modo = 'simulacion' then
      v_estado := 'evaluado';
    elsif v_modo = 'aprobacion' then
      v_estado := case when v_aprob is not null then 'aprobado' else 'pendiente_aprobacion' end;
    elsif v_modo = 'automatico' then
      if v_aprob is null and o.suspendida_en is not null then
        -- 2.8.2.1-D: tras suspender por un mensaje nuevo, la aprobación
        -- automática NO se regenera: hace falta una persona.
        v_estado := 'pendiente_aprobacion';
      else
        if v_aprob is null then
          insert into luna_privada.aprobaciones_27 (empresa, oportunidad, tipo, origen, creado, huella, mensaje,
                 telefono, cliente, precio_msg, consentimiento_id, modo, config_version, vence, entrada_huella)
          values (o.empresa, o.id, 'automatica', 'evaluacion_automatica', v_ahora, v_haprob, v_mensaje, v_tel, v_cli,
                  o.precio_msg, v_cons, 'automatico', (cfg->>'version')::bigint,
                  v_ahora + make_interval(hours => (cfg->>'aprobacion_horas')::int), v_entrada->>'huella')
          returning id into v_aprob;
          perform luna_privada.fijar_entrada_2821(v_aprob, v_entrada);
        end if;
        v_estado := 'aprobado';
      end if;
    else
      v_estado := o.estado;
    end if;
  else
    v_estado := case
      when o.estado in ('nuevo', 'pospuesto') and v_motivo <> 'pospuesto' then 'evaluado'
      when o.estado = 'aprobado' and v_aprob is null
        then case when v_modo = 'aprobacion' then 'pendiente_aprobacion' else 'evaluado' end
      else o.estado end;
  end if;

  if not p_reserva then
    update luna_privada.aprobaciones_27 set revocada_en = v_ahora,
           revocada_motivo = case when v_terminal is not null then 'cierre_' || v_motivo else 'cambio_de_datos' end
     where oportunidad = o.id and revocada_en is null and usada_en is null
       and (v_terminal is not null or huella <> v_haprob);
  end if;

  if coalesce(o.motivo, '') is distinct from coalesce(v_motivo, 'apto') or o.estado <> v_estado then
    insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo, datos)
    values (o.empresa, o.id,
            case when v_apto then 'apto' when v_terminal is not null then 'cierre' else 'bloqueo' end,
            coalesce(v_motivo, 'apto'), jsonb_build_object('estado', v_estado, 'reserva', p_reserva));
  end if;
  if jsonb_array_length(v_construido->'rechazos') > 0
     and (o.supervisor->'rechazos') is distinct from (v_construido->'rechazos') then
    insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo, datos)
    values (o.empresa, o.id, 'supervisor', 'plantilla_rechazada', v_construido->'rechazos');
  end if;

  update luna_privada.oportunidades_27 x set
    telefono = v_tel,
    cliente = v_cli,
    ident = v_ident,
    compra = v_compra,
    compra_estado = v_compra->>'estado',
    decision = case when v_apto then 'apto' else 'bloqueado' end,
    motivo = coalesce(v_motivo, 'apto'),
    mensaje = v_mensaje,
    estado = v_estado,
    apto_alguna_vez = x.apto_alguna_vez or v_apto,
    simulado_en = case when v_apto and v_modo = 'simulacion' and not p_reserva
                       then coalesce(x.simulado_en, v_ahora) else x.simulado_en end,
    resultado = coalesce(x.resultado, v_resultado),
    resultado_en = case when x.resultado is null and v_resultado is not null then v_ahora else x.resultado_en end,
    huella = v_huella,
    evaluado_en = v_ahora,
    ventana_hasta = v_ventana,
    producto_id = coalesce(x.producto_id, v_prod),
    consentimiento = v_cons_estado,
    consentimiento_id = v_cons,
    aprobacion_id = v_aprob,
    huella_aprobacion = v_haprob,
    supervisor = v_construido,
    clase_cotizacion = v_clase,
    entrada = v_entrada,
    respuesta_posterior = case when coalesce((v_resp->>'hay')::boolean, false)
                               then (v_resp - 'tipos') || jsonb_build_object('tipos', v_resp->'tipos', 'base', v_base) end,
    cantidades = case when v_compra ? 'cantidades' then v_compra->'cantidades' else x.cantidades end
  where x.id = o.id;

  return jsonb_build_object('apto', v_apto, 'motivo', coalesce(v_motivo, 'apto'), 'estado', v_estado,
    'mensaje', v_mensaje, 'telefono', v_tel, 'cliente', v_cli, 'huella_aprobacion', v_haprob,
    'aprobacion', v_aprob, 'consentimiento', v_cons, 'modo', v_modo, 'version', (cfg->>'version')::bigint,
    'aprobacion_horas', (cfg->>'aprobacion_horas')::int, 'plantilla_id', v_construido->>'plantilla_id',
    'entrada', v_entrada, 'suspendida', o.suspendida_en is not null,
    'respuesta_posterior', v_resp, 'base_nueva', v_base);
end $$;

create or replace function public.luna27_accion(p_oportunidad uuid, p_accion text, p_datos jsonb default '{}')
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  t uuid := luna_privada.admin_27();
  u uuid := auth.uid();
  o luna_privada.oportunidades_27%rowtype;
  abiertos text[] := array['nuevo', 'evaluado', 'pendiente_aprobacion', 'aprobado', 'pospuesto'];
  cli uuid;
  hasta timestamptz;
  txt text;
  r jsonb;
  v_ahora timestamptz := luna_privada.ahora();
  v_cfg jsonb;
  v_fac uuid;
  v_prods uuid[];
  v_comp uuid[];
  v_clase text;
  v_dias int;
  v_val jsonb;
  v_canal text;
  v_prop text;
  v_ap uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended(t::text, 27));
  select * into o from luna_privada.oportunidades_27 where id = p_oportunidad and empresa = t for update;
  if not found then raise exception 'No existe en esta empresa' using errcode = '42501'; end if;
  v_cfg := luna_privada.cfg_27(t);

  case p_accion
  when 'aprobar' then
    if v_cfg->>'modo' not in ('aprobacion', 'automatico') then
      raise exception 'En modo % no se aprueba: cambie a aprobación manual', v_cfg->>'modo';
    end if;
    if o.estado not in ('pendiente_aprobacion', 'evaluado') then
      raise exception 'Solo se aprueba lo que está pendiente (estado actual: %)', o.estado;
    end if;
    r := luna_privada.evaluar_una_27(o.id, false);
    if not coalesce((r->>'apto')::boolean, false) then
      raise exception 'No se puede aprobar: %', r->>'motivo';
    end if;
    -- 2.8.2.1-A: la persona aprueba lo que VIO. Si el cliente escribió después
    -- (la huella mostrada no coincide con la actual), hay que revisar de nuevo.
    -- (La bandeja manda la huella calculada al CARGARSE; un cliente viejo sin
    -- huella no se compara: la aprobación igual guarda la evidencia actual y
    -- cualquier mensaje posterior la suspende.)
    if nullif(p_datos->>'entrada', '') is not null and p_datos->>'entrada' is distinct from r->'entrada'->>'huella' then
      raise exception 'El cliente escribió después de que usted abrió esta tarjeta: revise la conversación y vuelva a aprobar';
    end if;
    perform luna_privada.revocar_aprobaciones_277(t, o.id, 'reemplazada');
    insert into luna_privada.aprobaciones_27 (empresa, oportunidad, tipo, origen, usuario, creado, huella, mensaje,
           telefono, cliente, precio_msg, consentimiento_id, alcance, modo, config_version, vence)
    values (t, o.id, 'humana', 'bandeja', u, v_ahora, r->>'huella_aprobacion', r->>'mensaje', r->>'telefono',
            nullif(r->>'cliente', '')::uuid, o.precio_msg, nullif(r->>'consentimiento', '')::uuid, 'oportunidad',
            r->>'modo', (r->>'version')::bigint, v_ahora + make_interval(hours => (v_cfg->>'aprobacion_horas')::int))
    returning id into v_ap;
    perform luna_privada.fijar_entrada_2821(v_ap, r->'entrada');
    -- Nueva aprobación humana con evidencia nueva: la suspensión anterior queda atendida.
    update luna_privada.oportunidades_27 set decidido_por = u, decidido_en = v_ahora,
           suspendida_en = null, suspendida_msg = null, suspendida_motivo = null where id = o.id;
  when 'revocar_aprobacion' then
    perform luna_privada.revocar_aprobaciones_277(t, o.id, 'revocada_por_persona');
    update luna_privada.oportunidades_27 set estado = case when estado = 'aprobado' then 'pendiente_aprobacion' else estado end,
           aprobacion_id = null where id = o.id;
  when 'rechazar' then
    if o.estado <> all (abiertos) then raise exception 'Ya no está abierta'; end if;
    perform luna_privada.revocar_aprobaciones_277(t, o.id, 'rechazada');
    update luna_privada.oportunidades_27 set estado = 'rechazado', decidido_por = u, decidido_en = v_ahora,
           nota = left(p_datos->>'nota', 300) where id = o.id;
  when 'editar' then
    -- 2.8.1: se elige una plantilla APROBADA (P1–P4) o se escribe un texto que
    -- sea exactamente una de ellas. Lo demás se rechaza (no se salta nada).
    txt := case when nullif(p_datos->>'plantilla', '') is not null
                then luna_privada.render_plantilla_28(p_datos->>'plantilla',
                       coalesce(nullif(btrim(p_datos->>'pieza'), ''), o.producto))
                else btrim(coalesce(p_datos->>'mensaje', '')) end;
    v_val := luna_privada.validar_mensaje_28(txt, coalesce(nullif(btrim(p_datos->>'pieza'), ''), o.producto));
    if txt is null or not (v_val->>'ok')::boolean then
      raise exception 'Mensaje rechazado: durante el piloto solo se usan las plantillas aprobadas (%)', v_val->'motivos';
    end if;
    if o.estado <> all (abiertos) then raise exception 'Ya no está abierta'; end if;
    perform luna_privada.revocar_aprobaciones_277(t, o.id, 'mensaje_editado');
    update luna_privada.oportunidades_27 set mensaje_editado = txt,
           estado = case when estado = 'aprobado' then 'pendiente_aprobacion' else estado end where id = o.id;
  when 'posponer' then
    hasta := (p_datos->>'hasta')::timestamptz;
    if hasta is null or hasta <= v_ahora or hasta > v_ahora + interval '7 days' then
      raise exception 'Posponer hasta una fecha dentro de los próximos 7 días';
    end if;
    if o.estado <> all (abiertos) then raise exception 'Ya no está abierta'; end if;
    perform luna_privada.revocar_aprobaciones_277(t, o.id, 'pospuesta');
    update luna_privada.oportunidades_27 set estado = 'pospuesto', pospuesto_hasta = hasta where id = o.id;
  when 'comprado' then
    perform luna_privada.revocar_aprobaciones_277(t, o.id, 'comprado');
    update luna_privada.oportunidades_27 set estado = 'comprado', resultado = 'compro', resultado_en = v_ahora,
           decidido_por = u, decidido_en = v_ahora where id = o.id and estado = any (abiertos);
    update public.crm_seguimiento set estado = 'comprado', actualizado_en = now()
     where id = o.ficha and tenant_id = t and estado = 'precio_enviado';
  when 'verificar_sin_compra' then
    if o.estado <> all (abiertos) then raise exception 'Ya no está abierta'; end if;
    update luna_privada.oportunidades_27 set verificado_sin_compra = v_ahora, huella = null, revision_humana = null,
           nota = left(coalesce(p_datos->>'nota', 'Verificado sin compra'), 300) where id = o.id;
  when 'reactivar' then
    -- Tras anular un vínculo o una factura: solo una persona vuelve a habilitar el contacto.
    if o.revision_humana is null then raise exception 'No está en revisión'; end if;
    if length(btrim(coalesce(p_datos->>'nota', ''))) < 5 then raise exception 'Indique por qué se reactiva'; end if;
    update luna_privada.oportunidades_27 set revision_humana = null, huella = null,
           nota = left(p_datos->>'nota', 300) where id = o.id;
  when 'vincular' then
    cli := (p_datos->>'cliente_id')::uuid;
    if o.telefono is null then raise exception 'Sin teléfono no se puede vincular'; end if;
    if not exists (select 1 from public.clientes k where k.id = cli and k.tenant_id = t) then
      raise exception 'Ese cliente no es de esta empresa' using errcode = '42501';
    end if;
    update luna_privada.vinculos_27 set anulado_por = u, anulado_en = v_ahora
     where empresa = t and telefono = o.telefono and anulado_en is null;
    insert into luna_privada.vinculos_27 (empresa, telefono, cliente_id, fuente, nota, creado_por, creado)
    values (t, o.telefono, cli, 'manual', left(p_datos->>'nota', 300), u, v_ahora);
    update luna_privada.oportunidades_27 set huella = null where empresa = t and telefono = o.telefono;
  when 'desvincular' then
    update luna_privada.vinculos_27 set anulado_por = u, anulado_en = v_ahora
     where empresa = t and telefono = o.telefono and anulado_en is null;
    update luna_privada.oportunidades_27 set huella = null where empresa = t and telefono = o.telefono;
  when 'vincular_venta' then
    v_fac := (p_datos->>'factura_id')::uuid;
    if not exists (select 1 from public.facturas f where f.id = v_fac and f.tenant_id = t
                    and upper(coalesce(f.estado, '')) not like 'ANULAD%') then
      raise exception 'Esa factura no es de esta empresa o está anulada' using errcode = '42501';
    end if;
    if (select f.fecha from public.facturas f where f.id = v_fac) < (o.momento_precio at time zone 'America/Santo_Domingo')::date then
      raise exception 'La factura es anterior a la cotización';
    end if;
    v_prods := luna_privada.productos_cotizados_277(o.id);
    select array_agg(distinct d.producto_id) into v_comp from public.facturas_detalle d
     where d.factura_id = v_fac and d.tenant_id = t and d.producto_id is not null;
    v_clase := case
      when p_datos->>'clase' = 'equivalente' then 'equivalente'
      when v_prods is null then coalesce(nullif(p_datos->>'clase', ''), 'pendiente')
      when v_prods <@ coalesce(v_comp, '{}') then 'confirmada'
      when v_prods && coalesce(v_comp, '{}') then 'parcial'
      else 'distinta' end;
    if v_clase not in ('confirmada', 'parcial', 'distinta', 'pendiente', 'equivalente') then raise exception 'Clase inválida'; end if;
    insert into luna_privada.vinculos_venta_27 (empresa, oportunidad, factura_id, clase, nota, creado_por, creado)
    values (t, o.id, v_fac, v_clase, left(p_datos->>'nota', 300), u, v_ahora)
    on conflict do nothing;
    -- 2.8.2.1-F: la clase sale de las CANTIDADES (no solo de qué productos).
    if v_clase <> 'equivalente' and v_prods is not null then
      update luna_privada.vinculos_venta_27 w set clase = case luna_privada.cantidades_2821(o.id)->>'estado'
          when 'completa' then 'confirmada' when 'completa_adicional' then 'confirmada' when 'parcial' then 'parcial'
          when 'diferente' then 'distinta' else 'pendiente' end
       where w.oportunidad = o.id and w.factura_id = v_fac and w.anulado_en is null;
    end if;
    update luna_privada.oportunidades_27 set huella = null where id = o.id;
  when 'desvincular_venta' then
    update luna_privada.vinculos_venta_27 set anulado_por = u, anulado_en = v_ahora,
           anulado_motivo = left(coalesce(p_datos->>'motivo', 'Vínculo incorrecto'), 200)
     where oportunidad = o.id and empresa = t and anulado_en is null
       and (p_datos->>'factura_id' is null or factura_id = (p_datos->>'factura_id')::uuid);
    -- 2.8.2: deshacer un vínculo NO reactiva el seguimiento: queda en revisión
    -- humana hasta que una persona lo reactive o verifique.
    if o.estado = 'comprado' and o.compra->>'fuente' = 'vinculo_venta' then
      update luna_privada.oportunidades_27 set estado = 'evaluado', resultado = null, resultado_en = null, huella = null,
             revision_humana = 'vinculo_anulado' where id = o.id;
    else
      update luna_privada.oportunidades_27 set huella = null, revision_humana = 'vinculo_anulado' where id = o.id;
    end if;
  when 'excluir' then
    if o.telefono is null then raise exception 'Sin teléfono no se puede excluir por número'; end if;
    insert into public.crm_no_seguir (tenant_id, nombre, telefono, motivo, creado_por)
    select t, (select nullif(btrim(c.customer_name), '') from public.sales_conversations c where c.id = o.chat),
           o.telefono, coalesce(left(p_datos->>'motivo', 200), 'Excluido de seguimientos de Luna'), 'luna_27:' || u
     where not exists (select 1 from public.crm_no_seguir n where n.tenant_id = t
                        and luna_privada.tel_rd(n.telefono) = o.telefono);
    update luna_privada.consentimientos_27 set revocado_por = u, revocado_en = v_ahora,
           revocado_motivo = 'exclusion_permanente'
     where empresa = t and telefono = o.telefono and revocado_en is null;
    perform luna_privada.revocar_aprobaciones_277(t, x.id, 'excluido')
       from luna_privada.oportunidades_27 x where x.empresa = t and x.telefono = o.telefono;
    update luna_privada.intentos_27 set estado = 'cancelado', cancelado_motivo = 'excluido', cerrado = v_ahora
     where empresa = t and telefono = o.telefono and estado = 'reservado';
    update luna_privada.oportunidades_27 set estado = 'excluido', motivo = 'excluido'
     where empresa = t and telefono = o.telefono and (estado = any (abiertos) or estado = 'reservado')
       and not exists (select 1 from luna_privada.intentos_27 i where i.oportunidad = oportunidades_27.id
                        and i.estado in ('transmitiendo', 'enviado', 'incierto'));
  when 'derivar' then
    if o.estado <> all (abiertos) then raise exception 'Ya no está abierta'; end if;
    perform luna_privada.revocar_aprobaciones_277(t, o.id, 'derivada');
    update luna_privada.oportunidades_27 set estado = 'derivado', decidido_por = u, decidido_en = v_ahora where id = o.id;
    update public.crm_seguimiento set prioridad = 'alta',
           proxima_accion = 'Luna lo pasó a un vendedor: contáctelo personalmente.', actualizado_en = now()
     where id = o.ficha and tenant_id = t;
  when 'consentimiento' then
    if o.telefono is null then raise exception 'Sin teléfono no hay consentimiento que registrar'; end if;
    if length(btrim(coalesce(p_datos->>'fuente', ''))) < 5 then
      raise exception 'Indique cómo dio el cliente su autorización';
    end if;
    v_canal := coalesce(nullif(p_datos->>'canal', ''), 'whatsapp');
    v_prop := coalesce(nullif(p_datos->>'proposito', ''), 'seguimiento_cotizacion');
    if v_canal not in ('whatsapp', 'llamada', 'correo', 'instagram', 'messenger') then raise exception 'Canal inválido'; end if;
    if v_prop not in ('seguimiento_cotizacion', 'promociones') then raise exception 'Propósito inválido'; end if;
    v_dias := least(greatest(coalesce((p_datos->>'vigencia_dias')::int, 30), 1), 180);
    insert into luna_privada.consentimientos_27 (empresa, telefono, alcance, oportunidad, pieza, fuente, fuente_tipo,
           registrado_por, registrado, vigente_hasta, cliente, conversacion, msg_solicitud, msg_respuesta, clase_respuesta,
           canal, proposito)
    values (t, o.telefono,
            case p_datos->>'alcance' when 'general' then 'general' when 'pieza' then 'pieza' else 'cotizacion' end,
            case when coalesce(p_datos->>'alcance', 'cotizacion') = 'cotizacion' then o.id end,
            case when p_datos->>'alcance' = 'pieza' then coalesce(nullif(btrim(p_datos->>'pieza'), ''), o.producto) end,
            left(p_datos->>'fuente', 300), 'manual', u, v_ahora,
            case when p_datos->>'alcance' = 'general' and p_datos->>'vigencia_dias' is null then null
                 else v_ahora + make_interval(days => v_dias) end,
            o.cliente, o.chat,
            nullif(p_datos->>'msg_solicitud', '')::uuid, nullif(p_datos->>'msg_respuesta', '')::uuid,
            nullif(p_datos->>'clase', ''), v_canal, v_prop);
  when 'revocar_consentimiento' then
    update luna_privada.consentimientos_27 set revocado_por = u, revocado_en = v_ahora,
           revocado_motivo = left(coalesce(p_datos->>'motivo', 'Revocado por una persona'), 200)
     where empresa = t and telefono = o.telefono and revocado_en is null;
    perform luna_privada.revocar_aprobaciones_277(t, x.id, 'consentimiento_revocado')
       from luna_privada.oportunidades_27 x where x.empresa = t and x.telefono = o.telefono;
    update luna_privada.intentos_27 set estado = 'cancelado', cancelado_motivo = 'consentimiento_revocado', cerrado = v_ahora
     where empresa = t and telefono = o.telefono and estado = 'reservado';
  else
    raise exception 'Acción desconocida: %', p_accion;
  end case;

  insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo, usuario, datos)
  values (t, o.id, 'accion', p_accion, u, p_datos - 'mensaje');
  if p_accion not in ('rechazar', 'comprado', 'excluir', 'derivar', 'aprobar') then
    perform luna_privada.evaluar_una_27(o.id, false);
  elsif p_accion = 'aprobar' then
    perform luna_privada.evaluar_una_27(o.id, false);
  end if;
  return (select jsonb_build_object('estado', estado, 'motivo', motivo, 'decision', decision,
                                    'aprobacion', aprobacion_id)
            from luna_privada.oportunidades_27 where id = o.id);
end $$;

create or replace function luna_privada.b1_puede_solicitar(p_opp uuid, p_ahora timestamptz default null) returns text
language plpgsql stable set search_path = '' as $$
declare
  o luna_privada.oportunidades_27%rowtype;
  v_ahora timestamptz := coalesce(p_ahora, luna_privada.ahora());
  v_ultimo timestamptz;
  x text;
begin
  select * into o from luna_privada.oportunidades_27 where id = p_opp;
  if not found then return 'sin_oportunidad'; end if;
  if not coalesce((luna_privada.b1_cfg(o.empresa)).simulacion, false) then return 'funcion_no_autorizada'; end if;
  if o.clase_cotizacion is distinct from 'cotizacion_confirmada' then return 'sin_cotizacion_valida'; end if;
  if o.estado not in ('nuevo', 'evaluado', 'pendiente_aprobacion', 'aprobado', 'pospuesto') then return 'oportunidad_cerrada'; end if;
  if o.resultado = 'compro' or o.compra_estado in ('confirmada', 'compra_confirmada', 'probable') then return 'ya_compro'; end if;
  if o.motivo in ('no_contacto', 'revocacion', 'negativo', 'exclusion_permanente', 'cliente_no_interesado') then return 'rechazo_del_cliente'; end if;
  x := luna_privada.b1_exclusion(o.empresa, o.telefono, null);
  if x is not null then return x; end if;
  if exists (select 1 from luna_privada.b1_consentimientos c where c.oportunidad = o.id and c.estado = 'vigente') then return 'permiso_vigente'; end if;
  if exists (select 1 from luna_privada.b1_solicitudes s where s.oportunidad = o.id
              and s.estado in ('propuesta', 'simulada', 'enviada')) then return 'solicitud_pendiente'; end if;
  if exists (select 1 from luna_privada.b1_solicitudes s where s.oportunidad = o.id) then return 'ya_se_pidio'; end if;
  -- No pedir permiso repetidamente: una solicitud pendiente por cliente, aunque tenga otra cotización.
  if exists (select 1 from luna_privada.b1_solicitudes s where s.empresa = o.empresa and s.telefono = o.telefono
              and s.estado in ('propuesta', 'simulada', 'enviada')) then return 'solicitud_pendiente_cliente'; end if;
  -- Ventana de atención de WhatsApp: último mensaje del CLIENTE en las últimas 24 h.
  select max(coalesce(m.enviado_en, m.created_at)) into v_ultimo from public.sales_messages m
   where m.conversation_id = o.chat and m.tenant_id = o.empresa and m.sender_type = 'user';
  if v_ultimo is null or v_ultimo <= v_ahora - interval '24 hours' then return 'fuera_de_ventana'; end if;
  return null;
end $$;

create or replace function luna_privada.b1_crear_solicitud(p jsonb) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare
  t uuid := (p->>'empresa')::uuid;
  v_modo text := coalesce(p->>'modo', 'simulacion');
  v_prueba boolean := coalesce((p->>'es_prueba')::boolean, false);
  v_ahora timestamptz := coalesce(nullif(p->>'ahora', '')::timestamptz, luna_privada.ahora());
  cfg luna_privada.consentimiento_b1;
  o luna_privada.oportunidades_27%rowtype;
  v_id uuid := gen_random_uuid();
  v_motivo text;
  v_texto text := '¿Le gustaría que le escribamos más adelante para saber si pudo resolver con la pieza que le cotizamos?';
  v_ref text;
  v_bot jsonb := '[]'::jsonb;
  b record;
begin
  cfg := luna_privada.b1_cfg(t);
  if cfg.empresa is null or not cfg.simulacion then
    raise exception 'Consentimiento por botones no autorizado en esta empresa' using errcode = '42501';
  end if;
  if v_modo <> 'simulacion' then
    -- La tabla impide encender el envío real; esto lo dice en claro.
    raise exception 'Envío real de solicitudes de permiso DESACTIVADO (2.8.3-B.1: solo simulación)' using errcode = '42501';
  end if;
  if not v_prueba then
    select * into o from luna_privada.oportunidades_27 where id = (p->>'oportunidad')::uuid and empresa = t;
    if not found then raise exception 'No existe la oportunidad en esta empresa' using errcode = '42501'; end if;
    v_motivo := luna_privada.b1_puede_solicitar(o.id, v_ahora);
    if v_motivo is not null then raise exception 'No se pide permiso: %', v_motivo; end if;
  end if;
  insert into luna_privada.b1_solicitudes (id, empresa, oportunidad, cotizacion_msg, chat, cliente, telefono, cuenta_proveedor,
         canal, productos, texto, version_texto, modo, es_prueba, estado, mensaje_proveedor_id, creada, vence)
  values (v_id, t, coalesce(o.id, (p->>'oportunidad')::uuid, gen_random_uuid()), o.precio_msg,
          coalesce(o.chat, nullif(p->>'chat', '')::uuid), o.cliente,
          coalesce(o.telefono, luna_privada.tel_rd(p->>'telefono')),
          coalesce(nullif(p->>'cuenta', ''), (select metadata->>'zernio_account_id' from public.sales_conversations where id = o.chat), 'sin_cuenta'),
          'whatsapp', jsonb_build_object('producto', coalesce(o.producto, p->>'producto'), 'producto_id', o.producto_id),
          v_texto, cfg.texto_version, 'simulacion', v_prueba, 'simulada',
          -- En simulación el «mensaje del proveedor» es un id ficticio; en real sería el id que devuelve Zernio.
          'sim-msg-' || replace(v_id::text, '-', ''), v_ahora, v_ahora + make_interval(hours => cfg.vigencia_solicitud_h));
  for b in select * from (values ('si', 'Sí, escríbanme', 1), ('no', 'No, gracias', 2), ('yo_aviso', 'Yo les aviso', 3)) x(op, tit, ord) order by ord loop
    v_ref := luna_privada.b1_nueva_ref();
    insert into luna_privada.b1_botones (solicitud, opcion, titulo, ref_hash) values (v_id, b.op, b.tit, luna_privada.b1_hash(v_ref));
    v_bot := v_bot || jsonb_build_object('opcion', b.op, 'titulo', b.tit, 'ref', v_ref);
  end loop;
  return jsonb_build_object('solicitud', v_id, 'modo', 'simulacion', 'texto', v_texto, 'version', cfg.texto_version,
    'mensaje_proveedor_id', 'sim-msg-' || replace(v_id::text, '-', ''), 'botones', v_bot,
    'vence', v_ahora + make_interval(hours => cfg.vigencia_solicitud_h));
end $$;

create or replace function luna_privada.b1_aplicar_texto(t uuid, p_tel text, p_modo text, p_texto text, p_tipo text,
                                                        p_momento timestamptz, p_evento uuid, p_prueba boolean) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare
  v_clase text := case when lower(coalesce(p_tipo, 'text')) in ('text', 'texto') and btrim(coalesce(p_texto, '')) <> ''
                       then luna_privada.clasificar_consentimiento_277(p_texto) else 'no_texto' end;
  v_n int := 0;
  v_m int := 0;
  v_ahora timestamptz := luna_privada.ahora();
begin
  if v_clase in ('no_contacto', 'revocacion') then
    -- Prevalece sobre cualquier permiso anterior (aunque llegue fuera de orden).
    update luna_privada.b1_consentimientos set estado = 'revocado', revocado_en = v_ahora, motivo_revocacion = v_clase
     where empresa = t and telefono = p_tel and modo = p_modo and estado in ('vigente', 'suspendido', 'yo_aviso');
    get diagnostics v_n = row_count;
    update luna_privada.b1_solicitudes set estado = 'cancelada', cancelada_motivo = v_clase
     where empresa = t and telefono = p_tel and modo = p_modo and estado in ('propuesta', 'simulada', 'enviada');
    get diagnostics v_m = row_count;
    -- Rastro SIEMPRE (aunque no hubiera permisos): ningún botón posterior lo borra.
    insert into luna_privada.b1_eventos (empresa, evento_id, modo, es_prueba, tipo, recibido, procesado, resultado, motivo, datos)
    values (t, 'texto-revoca-' || gen_random_uuid(), p_modo, coalesce(p_prueba, false), 'revocacion_texto', p_momento, v_ahora, 'aplicado', v_clase,
            jsonb_build_object('telefono_hash', md5(p_tel)));
    return jsonb_build_object('clase', v_clase, 'efecto', 'revocado', 'consentimientos', v_n, 'solicitudes_canceladas', v_m);
  end if;
  -- Negativa o restricción escrita mientras la solicitud espera: se cancela (un «Sí» posterior ya no vale).
  if v_clase not in ('explicito', 'afirmativo', 'explicito_llamada', 'ambiguo', 'no_texto') then
    update luna_privada.b1_solicitudes set estado = 'cancelada', cancelada_motivo = v_clase
     where empresa = t and telefono = p_tel and modo = p_modo and estado in ('propuesta', 'simulada', 'enviada')
       and creada <= p_momento;
    get diagnostics v_m = row_count;
  end if;
  -- Cualquier otra respuesta POSTERIOR al permiso lo suspende (reevaluación humana):
  -- «ya compré», «yo te aviso», «mañana», «por Instagram», «ok», audios, fotos…
  update luna_privada.b1_consentimientos
     set estado = 'suspendido', motivo_revocacion = case when v_clase = 'negativo' then 'negativa_o_compra_reportada'
                                                         when v_clase = 'temporal' then 'restriccion_temporal'
                                                         else 'respuesta_posterior' end,
         revocado_en = v_ahora
   where empresa = t and telefono = p_tel and modo = p_modo and estado = 'vigente' and respondido_en < p_momento;
  get diagnostics v_n = row_count;
  return jsonb_build_object('clase', v_clase, 'efecto', case when v_n > 0 then 'suspendido' else 'sin_permiso_afectado' end,
                            'consentimientos', v_n, 'solicitudes_canceladas', v_m, 'permiso_creado', false);
end $$;

create or replace function luna_privada.b1_procesar_evento(ev jsonb) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare
  v_modo text := ev->>'modo';
  v_evento text := nullif(btrim(coalesce(ev->>'evento_id', '')), '');
  v_ahora timestamptz := luna_privada.ahora();
  v_recibido timestamptz := coalesce(nullif(ev->>'recibido', '')::timestamptz, luna_privada.ahora());
  v_tel text := luna_privada.tel_rd(ev->>'telefono');
  v_empresa uuid;
  v_ev uuid;
  bt luna_privada.b1_botones%rowtype;
  s luna_privada.b1_solicitudes%rowtype;
  c luna_privada.b1_consentimientos%rowtype;
  o luna_privada.oportunidades_27%rowtype;
  v_motivo text;
  v_res jsonb;
  v_cons uuid;
  v_cfg luna_privada.consentimiento_b1;
begin
  if v_modo is null or v_modo not in ('simulacion', 'real') then raise exception 'Evento sin modo válido'; end if;
  if v_evento is null then raise exception 'Evento sin identificador del proveedor: no se procesa'; end if;
  -- Empresa: en real, SOLO por la cuenta conectada (nunca por lo que diga el cuerpo).
  if v_modo = 'real' then
    select z.tenant_id into v_empresa from public.zernio_cuentas z
     where z.zernio_account_id = ev->>'cuenta' and z.activo order by z.tenant_id limit 1;
  else
    v_empresa := nullif(ev->>'empresa', '')::uuid;
  end if;

  insert into luna_privada.b1_eventos (empresa, evento_id, modo, es_prueba, tipo, recibido, procesado, resultado, datos)
  values (v_empresa, v_evento, v_modo, coalesce((ev->>'es_prueba')::boolean, false),
          case when ev->>'interactive_type' = 'button_reply' then 'boton' else coalesce(nullif(ev->>'tipo', ''), 'text') end,
          v_recibido, v_ahora, 'en_proceso',
          jsonb_build_object('quoted', ev->>'quoted_message_id', 'canal', ev->>'canal', 'telefono_hash', md5(coalesce(v_tel, '')),
                             'texto', left(ev->>'texto', 120)))
  on conflict (modo, evento_id) do nothing
  returning id into v_ev;
  if v_ev is null then
    update luna_privada.b1_eventos set repeticiones = repeticiones + 1 where modo = v_modo and evento_id = v_evento;
    return jsonb_build_object('resultado', 'duplicado', 'motivo', 'evento_ya_procesado');
  end if;

  if v_empresa is null then
    v_res := jsonb_build_object('resultado', 'rechazado', 'motivo', 'cuenta_sin_empresa');
  elsif v_modo = 'real' and not coalesce((luna_privada.b1_cfg(v_empresa)).captura_real, false) then
    v_res := jsonb_build_object('resultado', 'rechazado', 'motivo', 'captura_real_desactivada');
  elsif ev->>'interactive_type' is distinct from 'button_reply' or nullif(ev->>'interactive_id', '') is null then
    -- No es una pulsación: jamás crea permiso (aunque diga «Sí, escríbanme»).
    v_res := luna_privada.b1_aplicar_texto(v_empresa, v_tel, v_modo, ev->>'texto', ev->>'tipo', v_recibido, v_ev,
                                           coalesce((ev->>'es_prueba')::boolean, false))
             || jsonb_build_object('resultado', 'texto_libre', 'motivo', 'no_es_evento_estructurado');
  else
    select * into bt from luna_privada.b1_botones where ref_hash = luna_privada.b1_hash(ev->>'interactive_id');
    if not found then
      v_res := jsonb_build_object('resultado', 'rechazado', 'motivo', 'referencia_desconocida');
    else
      select * into s from luna_privada.b1_solicitudes where id = bt.solicitud for update;
      v_cfg := luna_privada.b1_cfg(s.empresa);
      v_motivo := case
        when s.empresa <> v_empresa then 'otra_empresa'
        when s.modo <> v_modo then 'modo_distinto'
        when s.es_prueba <> coalesce((ev->>'es_prueba')::boolean, false) then 'prueba_en_flujo_real'
        when s.cuenta_proveedor is distinct from ev->>'cuenta' then 'otra_cuenta'
        when s.canal is distinct from coalesce(ev->>'canal', '') then 'otro_canal'
        when v_tel is null or s.telefono <> v_tel then 'otro_destinatario'
        when s.chat is not null and s.chat is distinct from nullif(ev->>'chat', '')::uuid then 'otra_conversacion'
        when s.mensaje_proveedor_id is distinct from nullif(ev->>'quoted_message_id', '') then 'sin_referencia_al_mensaje_original'
        when coalesce((ev->>'reenviado')::boolean, false) then 'reenviado'
        when v_recibido < s.creada then 'fuera_de_orden'
        when v_recibido > s.vence or s.estado = 'vencida' then 'vencida'
        when s.estado = 'cancelada' then 'solicitud_cancelada'
        else null end;
      -- Una NEGATIVA legítima vale aunque la solicitud ya haya vencido o se haya cancelado.
      if v_motivo in ('vencida', 'solicitud_cancelada') and bt.opcion <> 'si' then v_motivo := null; end if;
      if v_motivo is not null then
        v_res := jsonb_build_object('resultado', 'rechazado', 'motivo', v_motivo);
      else
        select * into c from luna_privada.b1_consentimientos where solicitud = s.id for update;
        if c.id is not null and c.opcion = bt.opcion then
          v_res := jsonb_build_object('resultado', 'duplicado', 'motivo', 'misma_opcion_ya_registrada', 'consentimiento', c.id);
        elsif c.id is not null and bt.opcion = 'si' then
          v_res := jsonb_build_object('resultado', 'rechazado', 'motivo', 'negativa_previa_prevalece', 'consentimiento', c.id);
        elsif c.id is not null and c.estado in ('revocado', 'rechazado') then
          -- Una revocación o un No ya registrados no se reemplazan por otro botón.
          v_res := jsonb_build_object('resultado', 'duplicado', 'motivo', 'negativa_ya_registrada', 'consentimiento', c.id);
        elsif c.id is not null then
          -- No / Yo les aviso DESPUÉS de un Sí: prevalece la negativa.
          update luna_privada.b1_consentimientos
             set opcion = bt.opcion, estado = case when bt.opcion = 'no' then 'rechazado' else 'yo_aviso' end,
                 revocado_en = v_ahora, motivo_revocacion = 'negativa_posterior_por_boton', evento = v_ev,
                 evidencia = evidencia || jsonb_build_object('cambio', jsonb_build_object('opcion', bt.opcion, 'evento', v_evento, 'recibido', v_recibido))
           where id = c.id;
          v_res := jsonb_build_object('resultado', 'aceptado', 'opcion', bt.opcion, 'motivo', 'negativa_prevalece', 'consentimiento', c.id);
        else
          v_motivo := null;
          if bt.opcion = 'si' then
            v_motivo := luna_privada.b1_exclusion(s.empresa, s.telefono, s.creada);
            if v_motivo is null and s.compra_en is not null then v_motivo := 'compra_posterior'; end if;
            if v_motivo is null and not s.es_prueba then
              select * into o from luna_privada.oportunidades_27 where id = s.oportunidad;
              if o.id is null or o.estado not in ('nuevo', 'evaluado', 'pendiente_aprobacion', 'aprobado', 'pospuesto') then
                v_motivo := 'oportunidad_cerrada';
              end if;
            end if;
          end if;
          if v_motivo is not null then
            v_res := jsonb_build_object('resultado', 'rechazado', 'motivo', v_motivo);
          else
            insert into luna_privada.b1_consentimientos (empresa, solicitud, oportunidad, telefono, chat, cuenta_proveedor, canal, opcion,
                   estado, modo, es_prueba, alcance, respondido_en, recibido_en, vence, evento, evidencia)
            values (s.empresa, s.id, s.oportunidad, s.telefono, s.chat, s.cuenta_proveedor, s.canal, bt.opcion,
                    case bt.opcion when 'si' then 'vigente' when 'no' then 'rechazado' else 'yo_aviso' end,
                    s.modo, s.es_prueba,
                    jsonb_build_object('usos', 1, 'proposito', s.proposito, 'oportunidad', s.oportunidad,
                                       'cotizacion_msg', s.cotizacion_msg, 'productos', s.productos, 'canal', s.canal,
                                       'destinatario_hash', md5(s.telefono),
                                       'no_autoriza', jsonb_build_array('publicidad', 'promociones', 'campañas', 'otros productos',
                                                                        'otros canales', 'llamadas', 'contacto indefinido',
                                                                        'seguimientos repetidos', 'otra empresa')),
                    v_recibido, v_ahora,
                    case when bt.opcion = 'si' then least(v_recibido + make_interval(days => coalesce(v_cfg.vigencia_permiso_dias, 7)), v_recibido + interval '14 days') end,
                    v_ev,
                    jsonb_build_object('evento_proveedor', v_evento, 'mensaje_original', s.mensaje_proveedor_id,
                                       'solicitud', s.id, 'texto_presentado', s.texto, 'version_texto', s.version_texto,
                                       'boton', bt.titulo, 'solicitado_en', s.creada, 'recibido', v_recibido))
            returning id into v_cons;
            update luna_privada.b1_solicitudes set estado = 'respondida', opcion = bt.opcion, respondida_en = v_recibido
             where id = s.id and estado not in ('cancelada', 'vencida');
            v_res := jsonb_build_object('resultado', 'aceptado', 'opcion', bt.opcion, 'consentimiento', v_cons);
          end if;
        end if;
      end if;
      v_res := v_res || jsonb_build_object('solicitud', s.id);
    end if;
  end if;

  update luna_privada.b1_eventos
     set resultado = v_res->>'resultado', motivo = v_res->>'motivo', solicitud = nullif(v_res->>'solicitud', '')::uuid,
         consentimiento = nullif(v_res->>'consentimiento', '')::uuid
   where id = v_ev;
  return v_res;
end $$;

create or replace function public.luna283b1_simulador(p_accion text, p jsonb default '{}') returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  t uuid := luna_privada.admin_27();
  s luna_privada.b1_solicitudes%rowtype;
  v_ahora timestamptz := luna_privada.ahora();
  v_ev jsonb;
  v_var text := coalesce(p->>'variante', 'normal');
  v_r jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended(t::text, 2831));
  if p_accion = 'crear' then
    -- Cliente y cotización FICTICIOS (teléfono 555, oportunidad inventada): nada real.
    return luna_privada.b1_crear_solicitud(jsonb_build_object('empresa', t, 'es_prueba', true, 'modo', 'simulacion',
             'oportunidad', gen_random_uuid(), 'telefono', '809555' || lpad((floor(random() * 10000))::int::text, 4, '0'),
             'cuenta', 'simulacion', 'producto', coalesce(nullif(p->>'producto', ''), 'Pieza de prueba')));
  elsif p_accion = 'limpiar' then
    delete from luna_privada.b1_solicitudes where empresa = t and es_prueba;
    delete from luna_privada.b1_eventos where empresa = t and es_prueba;
    return jsonb_build_object('ok', true);
  end if;
  select * into s from luna_privada.b1_solicitudes where id = (p->>'solicitud')::uuid and empresa = t and es_prueba;
  if not found then raise exception 'El simulador solo usa sus propias solicitudes de prueba' using errcode = '42501'; end if;
  if p_accion = 'vencer' then
    update luna_privada.b1_solicitudes set creada = least(creada, v_ahora - interval '2 hours'), vence = v_ahora - interval '1 hour' where id = s.id;
    update luna_privada.b1_consentimientos set vence = v_ahora - interval '1 second' where solicitud = s.id and vence is not null;
    return luna_privada.b1_vencer();
  elsif p_accion = 'compra' then
    update luna_privada.b1_solicitudes set compra_en = v_ahora where id = s.id;
    update luna_privada.b1_consentimientos set estado = 'suspendido', motivo_revocacion = 'compra_posterior', revocado_en = v_ahora
     where solicitud = s.id and estado = 'vigente';
    return jsonb_build_object('ok', true, 'efecto', 'compra registrada: el seguimiento se suspende');
  elsif p_accion = 'consumir' then
    return luna_privada.b1_consumir((select id from luna_privada.b1_consentimientos where solicitud = s.id), s.oportunidad, 'simulacion');
  end if;
  v_ev := jsonb_build_object('evento_id', coalesce(nullif(p->>'evento_id', ''), 'sim-ev-' || gen_random_uuid()),
            'modo', 'simulacion', 'es_prueba', true, 'empresa', t, 'cuenta', s.cuenta_proveedor, 'canal', s.canal,
            'telefono', s.telefono, 'chat', s.chat, 'quoted_message_id', s.mensaje_proveedor_id, 'recibido', v_ahora);
  if p_accion = 'boton' then
    v_ev := v_ev || jsonb_build_object('interactive_type', 'button_reply', 'interactive_id', p->>'ref', 'tipo', 'interactive');
  elsif p_accion = 'texto' then
    v_ev := v_ev || jsonb_build_object('texto', p->>'texto', 'tipo', coalesce(nullif(p->>'tipo', ''), 'text'));
  else
    raise exception 'Acción del simulador desconocida: %', p_accion;
  end if;
  if v_var = 'otra_conversacion' then v_ev := v_ev || jsonb_build_object('quoted_message_id', 'sim-msg-otra');
  elsif v_var = 'otro_cliente' then v_ev := v_ev || jsonb_build_object('telefono', '8095559999');
  elsif v_var = 'otro_canal' then v_ev := v_ev || jsonb_build_object('canal', 'instagram');
  elsif v_var = 'fuera_de_orden' then v_ev := v_ev || jsonb_build_object('recibido', s.creada - interval '1 minute');
  end if;
  v_r := luna_privada.b1_procesar_evento(v_ev);
  return v_r || jsonb_build_object('evento_id', v_ev->>'evento_id');
end $$;

create or replace function public.luna283b1_estado() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  t uuid := luna_privada.admin_27();
  cfg luna_privada.consentimiento_b1;
  v_prop int;
  v_motivos jsonb;
begin
  cfg := luna_privada.b1_cfg(t);
  with x as (select luna_privada.b1_puede_solicitar(o.id) m from luna_privada.oportunidades_27 o
              where o.empresa = t and o.momento_precio > luna_privada.ahora() - interval '7 days'),
       g as (select m, count(*) n from x group by m)
  select coalesce((select n from g where m is null), 0),
         coalesce((select jsonb_object_agg(m, n) from g where m is not null), '{}'::jsonb)
    into v_prop, v_motivos;
  return jsonb_build_object(
    'aviso', 'SIMULACIÓN — No se enviarán mensajes a clientes.',
    'banderas', jsonb_build_object('simulacion', coalesce(cfg.simulacion, false),
                                   'envio_real_solicitudes', coalesce(cfg.envio_real_solicitudes, false),
                                   'captura_real', coalesce(cfg.captura_real, false),
                                   'seguimiento_real', coalesce((select c.envio_real_autorizado from luna_privada.config_27 c where c.empresa = t), false)),
    'proveedor', jsonb_build_object(
       'nombre', 'Zernio',
       'botones', 'documentado: hasta 3 botones de respuesta, título ≤ 20, id ≤ 256 (Meta)',
       'webhook', 'documentado: interactiveType=button_reply, interactiveId = id del botón, quotedMessageId = context.id; firma HMAC; id de evento para duplicados',
       'ventana', 'solo dentro de las 24 h de atención (mensaje de sesión)',
       'estado', 'integración real NO activada: probado solo con proveedor ficticio'),
    'propuestas_ultimos_7_dias', v_prop,
    'motivos_no_propuesta', v_motivos,
    'real', (select jsonb_build_object(
        'solicitudes', count(*) filter (where s.modo = 'real'),
        'solicitudes_simuladas', count(*) filter (where s.modo = 'simulacion'))
        from luna_privada.b1_solicitudes s where s.empresa = t and not s.es_prueba),
    'consentimientos', (select jsonb_build_object(
        'positivos', count(*) filter (where c.opcion = 'si' and c.estado in ('vigente', 'consumido')),
        'negativos', count(*) filter (where c.estado = 'rechazado'),
        'yo_aviso', count(*) filter (where c.estado = 'yo_aviso'),
        'vencidos', count(*) filter (where c.estado = 'vencido'),
        'revocados', count(*) filter (where c.estado = 'revocado'),
        'suspendidos_revision', count(*) filter (where c.estado = 'suspendido'),
        'consumidos', count(*) filter (where c.estado = 'consumido'),
        'reales', count(*) filter (where c.modo = 'real'))
        from luna_privada.b1_consentimientos c where c.empresa = t and not c.es_prueba),
    'eventos', (select jsonb_build_object(
        'duplicados_evitados', coalesce(sum(e.repeticiones), 0) + count(*) filter (where e.resultado = 'duplicado'),
        'rechazados', count(*) filter (where e.resultado = 'rechazado'),
        'texto_libre', count(*) filter (where e.resultado = 'texto_libre'))
        from luna_privada.b1_eventos e where e.empresa = t and not e.es_prueba),
    'pruebas_del_simulador', (select jsonb_build_object('solicitudes', count(*)) from luna_privada.b1_solicitudes s
                               where s.empresa = t and s.es_prueba),
    'ultimos_eventos_prueba', coalesce((select jsonb_agg(jsonb_build_object('tipo', e.tipo, 'resultado', e.resultado, 'motivo', e.motivo,
                                         'procesado', e.procesado, 'repeticiones', e.repeticiones) order by e.procesado desc)
                                         from (select * from luna_privada.b1_eventos e where e.empresa = t and e.es_prueba
                                                order by e.procesado desc limit 15) e), '[]'::jsonb));
end $$;

drop function if exists public.luna283b3_laboratorio(text, jsonb);
drop function if exists public.luna283b3_servicio(text, uuid, jsonb);
drop function if exists public.luna283b2_boton_webhook(jsonb);
drop function if exists luna_privada.intentos_permiso_b2();
drop function if exists luna_privada.permiso_compat_b2();
drop function if exists luna_privada.b3_guardar_saliente(uuid, uuid, text, text, timestamptz);
drop function if exists luna_privada.permiso_transmitir_b2(uuid, uuid);
drop function if exists luna_privada.permiso_reservar_b2(uuid, uuid);
drop function if exists luna_privada.permiso_boton_b2(uuid);
drop function if exists luna_privada.permiso_boton_estado_b2(uuid);
drop function if exists luna_privada.b2_registrar_envio(uuid, jsonb);
drop function if exists luna_privada.b2_clasificar_envio(jsonb);
drop function if exists luna_privada.hay_reclamo_b2(uuid, text, uuid, timestamptz);
drop function if exists luna_privada.es_reclamo_b2(text);
drop function if exists luna_privada.b3_conversacion(uuid);
drop function if exists luna_privada.b3_sesion_motivo(uuid, uuid);
drop function if exists luna_privada.b3_es_admin(uuid, uuid);
drop function if exists luna_privada.b3_desactivar(uuid, text);
drop function if exists luna_privada.b3_cerrar(uuid, text);
drop function if exists luna_privada.b3_autorizar(uuid, int);
drop function if exists luna_privada.b3_registrar_destinatario(uuid, text, uuid);
drop function if exists luna_privada.b3_destinatario(uuid);
drop function if exists luna_privada.b3_hash(text);
drop table if exists luna_privada.b3_mensajes;
drop table if exists luna_privada.b3_sesiones;
drop table if exists luna_privada.b3_config;

commit;
SELECT public.registrar_migracion('luna_seguimiento_283b23_revertir.sql');
