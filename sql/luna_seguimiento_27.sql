-- ════════════════════════════════════════════════════════════════════════
-- Etapa 2.7 — Seguimiento automático de Luna (cotizaciones sin respuesta)
-- 2.7.1 identificación · 2.7.2 detección de compra · 2.7.3 duplicados ·
-- 2.7.4 mensajes · 2.7.5 administrador · 2.7.6 métricas
--
-- INSTALACIÓN SEGURA. Nada de este archivo llama al proveedor de mensajería.
-- El envío real necesita TRES llaves independientes:
--   1) luna_privada.config_27.envio_real_autorizado = true  (solo por SQL;
--      ninguna función que la app pueda llamar la cambia)
--   2) modo 'aprobacion' o 'automatico' y sin pausa de emergencia
--   3) secreto LUNA_27_ENVIO_REAL = 'si' en la Edge Function luna-seguimiento
-- Sin las tres, el programador solo evalúa y registra (simulación).
--
-- Idempotente: se puede correr dos veces. Reversión:
--   sql/luna_seguimiento_27_revertir.sql
-- Reemplaza la primera versión del commit b6903b4fc, que nunca se instaló.
-- ════════════════════════════════════════════════════════════════════════
begin;

create schema if not exists luna_privada;
revoke all on schema luna_privada from public, anon, authenticated;

-- ── Utilidades ────────────────────────────────────────────────────────────
-- Reloj único (las pruebas lo sustituyen; en producción es el reloj real).
create or replace function luna_privada.ahora() returns timestamptz
language sql volatile set search_path = '' as $$ select clock_timestamp() $$;

-- Teléfono dominicano normalizado a 10 dígitos. 809XXXXXXX, 1809XXXXXXX,
-- +1 (809) XXX-XXXX y 001809XXXXXXX dan lo mismo. Cualquier otro → null.
create or replace function luna_privada.tel_rd(t text) returns text
language sql immutable set search_path = '' as $$
  select case when d ~ '^(00)?1?(809|829|849)[0-9]{7}$' then right(d, 10) end
  from (select regexp_replace(coalesce(t, ''), '[^0-9]', '', 'g') d) x $$;

create or replace function luna_privada.tel_oculto(t text) returns text
language sql immutable set search_path = '' as $$
  select case when t ~ '^[0-9]{10}$' then substr(t, 1, 3) || '-***-' || right(t, 4) else '—' end $$;

-- Lo que un seguimiento NUNCA dice: precios, existencia, descuentos,
-- promesas de entrega, suplidores, enlaces ni que es automático.
create or replace function luna_privada.texto_prohibido(t text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(t, '') ~* '(descuent|oferta|rebaj|gratis|garantiz|[uú]ltim[ao]s? |urgente|promo|stock|existencia|disponib|agotad|precio|pesos|llega|entreg|env[ií]o|suplidor|autom[aá]tic|\mbot\M|robot|inteligencia artificial|http|www\.|@|[$])' $$;

create or replace function luna_privada.plantilla_defecto(p_producto boolean) returns text
language sql immutable set search_path = '' as $$
  select case when p_producto
    then '¡Saludos! ¿Pudo resolver lo de {pieza}? Si todavía lo necesita, con gusto le ayudamos.'
    else '¡Saludos! 😊 ¿Pudo resolver con la pieza que le cotizamos? Si todavía la necesita, estamos a la orden para ayudarle.'
  end $$;

-- Plantilla válida: 20–280 caracteres, sin dígitos ni palabras prohibidas.
-- La de producto lleva {pieza} exactamente una vez; la general, ninguna llave.
create or replace function luna_privada.plantilla_ok(t text, p_producto boolean) returns boolean
language sql immutable set search_path = '' as $$
  select t is not null and length(btrim(t)) between 20 and 280 and t !~ '[0-9]'
    and not luna_privada.texto_prohibido(replace(t, '{pieza}', ''))
    and case when p_producto
      then (length(t) - length(replace(t, '{pieza}', ''))) = 7 and replace(t, '{pieza}', '') !~ '[{}]'
      else t !~ '[{}]' end $$;

-- La pieza que se nombra en el mensaje: corta, solo letras/números, sin
-- precios. Si no cumple, se usa la plantilla general.
create or replace function luna_privada.pieza_ok(p text) returns boolean
language sql immutable set search_path = '' as $$
  select p is not null and btrim(p) ~ '^[a-zA-ZáéíóúüñÁÉÍÓÚÜÑ0-9 ./-]{3,40}$'
    and btrim(p) ~ '[a-zA-ZáéíóúüñÁÉÍÓÚÜÑ]{3}'
    and coalesce(array_length(regexp_split_to_array(btrim(p), '\s+'), 1), 0) <= 6
    and not luna_privada.texto_prohibido(p) $$;

-- ── Tablas ────────────────────────────────────────────────────────────────
create table if not exists luna_privada.ajustes_27 (
  id boolean primary key default true check (id),
  llave uuid not null default gen_random_uuid()  -- programador → Edge Function
);
insert into luna_privada.ajustes_27 default values on conflict do nothing;

create table if not exists luna_privada.config_27 (
  empresa uuid primary key references public.tenants(id) on delete cascade,
  modo text not null default 'simulacion'
    check (modo in ('desactivado', 'simulacion', 'aprobacion', 'automatico')),
  horas_espera int not null default 18,
  hora_inicio int not null default 9,
  hora_fin int not null default 18,
  dias int[] not null default '{1,2,3,4,5,6}',   -- ISO: 1 lunes … 7 domingo
  dias_entre_cliente int not null default 7,
  limite_diario int not null default 20,
  plantilla_general text,
  plantilla_producto text,
  pausa boolean not null default false,
  pausa_motivo text,
  pausa_en timestamptz,
  envio_real_autorizado boolean not null default false,
  actualizado_por uuid,
  actualizado_en timestamptz not null default now()
);
-- Empresa piloto: Repuestos Morla, en simulación.
insert into luna_privada.config_27 (empresa) values ('00000000-0000-0000-0000-000000000001')
on conflict do nothing;

-- Vínculos teléfono → cliente confirmados por una persona (2.7.1).
create table if not exists luna_privada.vinculos_27 (
  id uuid primary key default gen_random_uuid(),
  empresa uuid not null,
  telefono text not null check (telefono ~ '^[0-9]{10}$'),
  cliente_id uuid not null,
  fuente text not null default 'manual',
  nota text,
  creado_por uuid,
  creado timestamptz not null default now(),
  anulado_por uuid,
  anulado_en timestamptz
);
create unique index if not exists luna27_vinculo_vivo
  on luna_privada.vinculos_27 (empresa, telefono) where anulado_en is null;

-- Consentimiento documentado (por teléfono, general o para una cotización).
create table if not exists luna_privada.consentimientos_27 (
  id uuid primary key default gen_random_uuid(),
  empresa uuid not null,
  telefono text not null check (telefono ~ '^[0-9]{10}$'),
  alcance text not null check (alcance in ('general', 'cotizacion')),
  oportunidad uuid,
  fuente text not null check (length(btrim(fuente)) >= 5),
  registrado_por uuid,
  registrado timestamptz not null default now(),
  revocado_por uuid,
  revocado_en timestamptz,
  check (alcance = 'general' or oportunidad is not null)
);
create index if not exists luna27_consent on luna_privada.consentimientos_27 (empresa, telefono);

-- Una fila por cotización sin respuesta: la bandeja.
create table if not exists luna_privada.oportunidades_27 (
  id uuid primary key default gen_random_uuid(),
  empresa uuid not null,
  ficha uuid not null,
  chat uuid not null,
  precio_msg uuid not null,
  momento_precio timestamptz not null,
  producto text,
  telefono text,
  cliente uuid,
  ident jsonb,
  compra jsonb,
  compra_estado text,
  decision text,                 -- apto | bloqueado
  motivo text,
  mensaje text,                  -- propuesta vigente (plantilla)
  mensaje_editado text,          -- propuesta corregida por una persona
  estado text not null default 'nuevo' check (estado in (
    'nuevo', 'evaluado', 'pendiente_aprobacion', 'aprobado', 'pospuesto', 'reservado',
    'enviado', 'incierto', 'fallido', 'rechazado', 'derivado', 'comprado',
    'descartado', 'vencido', 'excluido')),
  apto_alguna_vez boolean not null default false,
  simulado_en timestamptz,       -- cuándo Luna lo HABRÍA enviado (simulación)
  pospuesto_hasta timestamptz,
  verificado_sin_compra timestamptz,
  huella text,
  evaluado_en timestamptz,
  decidido_por uuid,
  decidido_en timestamptz,
  nota text,
  resultado text,                -- respondio | compro | sin_respuesta
  resultado_en timestamptz,
  creado timestamptz not null default now(),
  unique (empresa, precio_msg),
  unique (empresa, ficha)
);
create index if not exists luna27_opp_estado on luna_privada.oportunidades_27 (empresa, estado);
create index if not exists luna27_opp_tel on luna_privada.oportunidades_27 (empresa, telefono);

-- Intentos de envío. La fila ES la reserva: se crea antes de llamar al
-- proveedor y su id es la Idempotency-Key. Nunca se borra ni se reintenta.
create table if not exists luna_privada.intentos_27 (
  id uuid primary key default gen_random_uuid(),
  empresa uuid not null,
  oportunidad uuid not null unique,      -- máximo un seguimiento por cotización
  precio_msg uuid not null,
  chat uuid not null,
  telefono text not null,
  cliente uuid,
  texto text not null,
  reservado timestamptz not null default now(),
  estado text not null default 'reservado'
    check (estado in ('reservado', 'enviado', 'incierto', 'rechazado_proveedor')),
  externo text,
  detalle jsonb,
  conciliado_en timestamptz,
  cerrado timestamptz,
  unique (empresa, precio_msg)
);
create unique index if not exists luna27_int_externo
  on luna_privada.intentos_27 (empresa, externo) where externo is not null;
create index if not exists luna27_int_tel on luna_privada.intentos_27 (empresa, telefono, reservado);

-- Bitácora: cambios de decisión, acciones de personas, reservas negadas.
create table if not exists luna_privada.eventos_27 (
  id bigserial primary key,
  empresa uuid not null,
  oportunidad uuid,
  tipo text not null,
  motivo text,
  usuario uuid,
  datos jsonb,
  creado timestamptz not null default now()
);
create index if not exists luna27_ev on luna_privada.eventos_27 (empresa, creado);

revoke all on all tables in schema luna_privada from public, anon, authenticated;
revoke all on all sequences in schema luna_privada from public, anon, authenticated;

-- ── Configuración efectiva (2.7.5) ───────────────────────────────────────
-- Lo que se guarde, se aplica dentro de los límites de seguridad:
--   espera 18–23 h (WhatsApp solo deja escribir dentro de las 24 h del
--   último mensaje del cliente), horario dentro de 9:00–18:00,
--   7–90 días entre seguimientos al mismo cliente, 1–50 por día.
create or replace function luna_privada.cfg_27(p_empresa uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'modo', c.modo,
    'pausa', c.pausa,
    'envio_real', c.envio_real_autorizado,
    'horas_espera', least(greatest(c.horas_espera, 18), 23),
    'hora_inicio', least(greatest(c.hora_inicio, 9), 17),
    'hora_fin', greatest(least(c.hora_fin, 18), least(greatest(c.hora_inicio, 9), 17) + 1),
    'dias', coalesce((select jsonb_agg(distinct d order by d) from unnest(c.dias) d where d between 1 and 7),
                     '[1,2,3,4,5,6]'::jsonb),
    'dias_entre_cliente', least(greatest(c.dias_entre_cliente, 7), 90),
    'limite_diario', least(greatest(c.limite_diario, 1), 50),
    'plantilla_general', case when luna_privada.plantilla_ok(c.plantilla_general, false)
      then c.plantilla_general else luna_privada.plantilla_defecto(false) end,
    'plantilla_producto', case when luna_privada.plantilla_ok(c.plantilla_producto, true)
      then c.plantilla_producto else luna_privada.plantilla_defecto(true) end,
    'version', extract(epoch from c.actualizado_en))
  from luna_privada.config_27 c where c.empresa = p_empresa $$;

-- ── 2.7.1 Identificación del cliente ─────────────────────────────────────
-- Solo por teléfono normalizado y vínculos explícitos. Nunca por nombre.
-- Una persona puede fijar o anular el vínculo (vinculos_27) y manda.
-- Más de un cliente posible = ambiguo → revisión humana.
create or replace function luna_privada.identificar_27(
  p_empresa uuid, p_tel text, p_chat uuid, p_ficha_cliente uuid
) returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v record;
  n int;
  uno uuid;
  ev jsonb;
begin
  if p_tel is not null then
    select l.id, l.cliente_id into v
      from luna_privada.vinculos_27 l
      join public.clientes k on k.id = l.cliente_id and k.tenant_id = p_empresa
     where l.empresa = p_empresa and l.telefono = p_tel and l.anulado_en is null;
    if found then
      return jsonb_build_object('estado', 'identificado', 'cliente', v.cliente_id,
        'evidencia', jsonb_build_array(jsonb_build_object('cliente', v.cliente_id,
          'fuentes', jsonb_build_array('vinculo_manual'), 'vinculo', v.id)));
    end if;
  end if;

  with cand as (
    select p_ficha_cliente cli, 'ficha' fuente where p_ficha_cliente is not null
    union all
    select sc.cliente_id, 'chat' from public.sales_conversations sc
     where sc.id = p_chat and sc.tenant_id = p_empresa and sc.cliente_id is not null
    union all
    select w.cliente_id, 'contacto_crm' from public.crm_whatsapp_contacts w
     where p_tel is not null and w.tenant_id = p_empresa and w.cliente_id is not null
       and luna_privada.tel_rd(coalesce(w.phone, w.wa_id)) = p_tel
    union all
    select o.cliente_id, 'otro_chat' from public.sales_conversations o
     where p_tel is not null and o.tenant_id = p_empresa and o.cliente_id is not null
       and luna_privada.tel_rd(o.customer_phone) = p_tel
    union all
    select cl.id, 'cliente_telefono' from public.clientes cl
     where p_tel is not null and cl.tenant_id = p_empresa and coalesce(cl.activo, true)
       and luna_privada.tel_rd(cl.telefono) = p_tel
    union all
    select q.cliente_id, 'solicitud' from public.solicitudes_clientes q
     where p_tel is not null and q.tenant_id = p_empresa and q.cliente_id is not null
       and luna_privada.tel_rd(coalesce(q.phone_normalized, q.cliente_telefono)) = p_tel
  ), dist as (
    -- Jamás un cliente de otra empresa, aunque el vínculo apunte allí.
    select c.cli, jsonb_agg(distinct c.fuente) fuentes
      from cand c join public.clientes k on k.id = c.cli and k.tenant_id = p_empresa
     group by c.cli
  )
  select count(*), (array_agg(cli))[1],
         coalesce(jsonb_agg(jsonb_build_object('cliente', cli, 'fuentes', fuentes)), '[]'::jsonb)
    into n, uno, ev from dist;

  return jsonb_build_object(
    'estado', case when n = 1 then 'identificado' when n > 1 then 'ambiguo'
                   when p_tel is null then 'sin_telefono' else 'sin_coincidencia' end,
    'cliente', case when n = 1 then uno end,
    'evidencia', ev);
end $$;

-- ── 2.7.2 Detección de compra ────────────────────────────────────────────
-- Estados: compro_cotizado · compro_otro · compra_parcial · pedido_pendiente ·
-- rechazo · contacto_posterior · negociando · no_verificable ·
-- sin_compra_detectada. Solo el último permite contactar.
-- La falta de factura NO prueba que no compró: si el cliente no está
-- identificado, o la empresa vende mucho a "cliente de contado", el estado es
-- no_verificable hasta que una persona lo verifique.
create or replace function luna_privada.compra_27(
  p_empresa uuid, p_cliente uuid, p_tel text, p_chats uuid[], p_ficha uuid,
  p_desde timestamptz, p_cotizacion uuid, p_verificado timestamptz
) returns jsonb language plpgsql stable set search_path = '' as $$
declare
  prods uuid[];
  r record;
  t text;
  ratio numeric;
begin
  -- 1. El CRM ya lo sabe (ficha comprada o facturada, en cualquier chat del cliente).
  if exists (select 1 from public.crm_seguimiento s
              where s.tenant_id = p_empresa
                and (s.factura_id is not null or s.estado = 'comprado')
                and (s.id = p_ficha or (s.actualizado_en >= p_desde and (
                       s.conversation_id = any (p_chats)
                       or (p_cliente is not null and s.cliente_id = p_cliente)
                       or (p_tel is not null and luna_privada.tel_rd(s.telefono) = p_tel))))) then
    return jsonb_build_object('estado', 'compro_cotizado', 'fuente', 'crm_seguimiento');
  end if;

  -- 2. Productos cotizados: la cotización formal del chat o el producto de la ficha.
  select array_agg(distinct d.producto_id) into prods
    from public.cotizaciones_detalle d
   where p_cotizacion is not null and d.cotizacion_id = p_cotizacion
     and d.tenant_id = p_empresa and d.producto_id is not null;
  if prods is null then
    select array_agg(s.producto_id) into prods from public.crm_seguimiento s
     where s.id = p_ficha and s.tenant_id = p_empresa and s.producto_id is not null;
  end if;

  -- 3. Facturas del cliente identificado desde la cotización.
  if p_cliente is not null then
    select count(distinct v.id) n, coalesce(sum(distinct v.total), 0) total,
           array_agg(distinct d.producto_id) filter (where d.producto_id is not null) comprados
      into r
      from public.facturas v
      left join public.facturas_detalle d on d.factura_id = v.id and d.tenant_id = v.tenant_id
     where v.tenant_id = p_empresa and v.cliente_id = p_cliente and v.fecha >= p_desde
       and upper(coalesce(v.estado, '')) not like 'ANULAD%';
    if r.n > 0 then
      return jsonb_build_object('fuente', 'facturas', 'facturas', r.n,
        'estado', case
          when prods is null then 'compro_otro'
          when prods <@ coalesce(r.comprados, '{}') then 'compro_cotizado'
          when prods && coalesce(r.comprados, '{}') then 'compra_parcial'
          else 'compro_otro' end,
        'producto_cotizado', case when prods is null then 'desconocido' else 'conocido' end);
    end if;
    if exists (select 1 from public.pedidos p where p.tenant_id = p_empresa and p.cliente_id = p_cliente
                and p.created_at >= p_desde and p.estado not in ('Anulado', 'Facturado', 'Facturada')) then
      return jsonb_build_object('estado', 'pedido_pendiente', 'fuente', 'pedidos');
    end if;
    if exists (select 1 from public.cotizaciones q where q.tenant_id = p_empresa and q.cliente_id = p_cliente
                and q.created_at >= p_desde and q.estado = 'Facturando') then
      return jsonb_build_object('estado', 'pedido_pendiente', 'fuente', 'cotizaciones');
    end if;
  end if;
  if p_tel is not null and exists (
       select 1 from public.solicitudes_clientes q
        where q.tenant_id = p_empresa and q.created_at >= p_desde and q.estado in ('abierta', 'notificada')
          and luna_privada.tel_rd(coalesce(q.phone_normalized, q.cliente_telefono)) = p_tel) then
    return jsonb_build_object('estado', 'pedido_pendiente', 'fuente', 'solicitudes');
  end if;

  -- 4. El cliente escribió después del precio (en cualquier chat de su teléfono).
  select string_agg(m.message_text, ' ' order by coalesce(m.enviado_en, m.created_at)) into t
    from public.sales_messages m
   where m.tenant_id = p_empresa and m.conversation_id = any (p_chats)
     and m.sender_type = 'user' and coalesce(m.enviado_en, m.created_at) > p_desde;
  if t is not null then
    return jsonb_build_object('fuente', 'conversacion', 'estado', case
      when t ~* '(no,? gracias|ya (lo|la|las|los) (compr|consegu|resolv)|ya no (lo|la) necesit|no me interesa|(muy|est[aá]) car[oa]|lo compr[eé]|la compr[eé])' then 'rechazo'
      when t ~* '(le aviso|te aviso|despu[eé]s|ma[ñn]ana|m[aá]s tarde|luego|la semana|cuando cobre|cuando tenga|otro d[ií]a|lo pienso|d[eé]j[ae]me ver|deja ver)' then 'contacto_posterior'
      else 'negociando' end);
  end if;

  -- 5. Sin evidencia de compra. ¿Se puede confiar en esa ausencia?
  if p_verificado is not null and p_verificado >= p_desde then
    return jsonb_build_object('estado', 'sin_compra_detectada', 'fuente', 'verificacion_humana');
  end if;
  if p_cliente is null then
    return jsonb_build_object('estado', 'no_verificable', 'fuente', 'cliente_no_identificado');
  end if;
  select coalesce(avg(case when v.cliente_id is null
           or k.nombre ~* '(contado|gen[eé]rico|consumidor|mostrador|cliente final|varios)'
           then 1 else 0 end), 1)
    into ratio
    from public.facturas v left join public.clientes k on k.id = v.cliente_id
   where v.tenant_id = p_empresa and v.fecha > p_desde - interval '30 days'
     and upper(coalesce(v.estado, '')) not like 'ANULAD%';
  if ratio >= 0.2 then
    return jsonb_build_object('estado', 'no_verificable', 'fuente', 'ventas_de_mostrador',
      'ventas_sin_cliente_pct', round(ratio * 100));
  end if;
  return jsonb_build_object('estado', 'sin_compra_detectada', 'fuente', 'facturas_del_cliente');
end $$;

-- La pieza que Luna buscó para dar ese precio (texto de su herramienta).
create or replace function luna_privada.pieza_de_precio(p_precio uuid, p_empresa uuid) returns text
language sql stable set search_path = '' as $$
  select h->'argumentos'->>'texto'
    from public.crm_agente_acciones a,
         lateral jsonb_array_elements(case when jsonb_typeof(a.herramientas) = 'array'
                                           then a.herramientas else '[]'::jsonb end) with ordinality x(h, i)
   where a.tenant_id = p_empresa and a.enviado_message_id = p_precio
     and h->>'herramienta' = 'buscar_piezas' and coalesce((h->>'resultados')::int, 0) > 0
   order by a.created_at desc, x.i desc
   limit 1 $$;

-- ── Evaluación de UNA oportunidad ────────────────────────────────────────
-- Todo por SQL y reglas: ni una llamada a IA. Las verificaciones caras
-- (identidad y compra) solo se repiten si cambió algo (huella).
create or replace function luna_privada.evaluar_una_27(p_id uuid, p_reserva boolean default false)
returns jsonb language plpgsql volatile set search_path = '' as $$
declare
  o luna_privada.oportunidades_27%rowtype;
  cfg jsonb;
  s record;
  c record;
  v_ahora timestamptz := luna_privada.ahora();
  v_loc timestamp;
  v_tel text;
  v_chats uuid[];
  v_ult timestamptz;
  v_ident jsonb;
  v_compra jsonb;
  v_cli uuid;
  v_huella text;
  v_motivo text := null;
  v_terminal text := null;
  v_resultado text := null;
  v_pieza text;
  v_mensaje text;
  v_estado text;
  v_hoy timestamptz;
  v_stock numeric;
  v_apto boolean;
begin
  select * into o from luna_privada.oportunidades_27 where id = p_id for update;
  if not found then return null; end if;
  if o.estado not in ('nuevo', 'evaluado', 'pendiente_aprobacion', 'aprobado', 'pospuesto') then
    return jsonb_build_object('apto', false, 'motivo', 'estado_' || o.estado, 'estado', o.estado);
  end if;
  cfg := luna_privada.cfg_27(o.empresa);
  if cfg is null then return null; end if;

  select * into s from public.crm_seguimiento where id = o.ficha and tenant_id = o.empresa;
  select * into c from public.sales_conversations where id = o.chat and tenant_id = o.empresa;
  v_tel := luna_privada.tel_rd(coalesce(nullif(c.customer_phone, ''), s.telefono,
          (select z.telefono from public.zernio_conversacion_tel z
            where z.tenant_id = o.empresa and z.zernio_conversation_id = c.metadata->>'zernio_conversation_id'
            order by z.creado_at desc limit 1)));
  -- Todos los chats de esa persona en ESTA empresa (mismo teléfono normalizado).
  select array_agg(h.id) into v_chats from public.sales_conversations h
   where h.tenant_id = o.empresa
     and (h.id = o.chat or (v_tel is not null and luna_privada.tel_rd(h.customer_phone) = v_tel));
  v_chats := coalesce(v_chats, array[o.chat]);
  select max(coalesce(m.enviado_en, m.created_at)) into v_ult from public.sales_messages m
   where m.tenant_id = o.empresa and m.conversation_id = o.chat and m.sender_type = 'user';

  -- Huella de todo lo que puede cambiar la identidad o la compra: si no
  -- cambió nada, no se vuelve a analizar (procesamiento incremental).
  v_huella := md5(concat_ws('|', v_tel, s.estado, s.actualizado_en, s.factura_id, s.cliente_id, c.cliente_id,
    (select max(coalesce(m.enviado_en, m.created_at)) from public.sales_messages m
      where m.tenant_id = o.empresa and m.conversation_id = any (v_chats)),
    (select max(f.created_at) from public.facturas f where f.tenant_id = o.empresa),
    (select max(p.updated_at) from public.pedidos p where p.tenant_id = o.empresa),
    (select max(q.created_at) from public.solicitudes_clientes q where q.tenant_id = o.empresa),
    (select max(greatest(l.creado, coalesce(l.anulado_en, l.creado))) from luna_privada.vinculos_27 l
      where l.empresa = o.empresa and l.telefono = v_tel),
    (select max(k.updated_at) from public.clientes k where k.tenant_id = o.empresa),
    o.verificado_sin_compra));

  if v_huella is distinct from o.huella or p_reserva or o.ident is null then
    v_ident := luna_privada.identificar_27(o.empresa, v_tel, o.chat, s.cliente_id);
    v_cli := nullif(v_ident->>'cliente', '')::uuid;
    v_compra := luna_privada.compra_27(o.empresa, v_cli, v_tel, v_chats, o.ficha, o.momento_precio,
                                       c.cotizacion_id, o.verificado_sin_compra);
  else
    v_ident := o.ident; v_compra := o.compra; v_cli := o.cliente;
  end if;

  -- ── Bloqueos, del más grave al más leve ──
  if s.id is null then
    v_terminal := 'descartado'; v_motivo := 'ficha_cerrada';         -- el cliente volvió a escribir
  elsif s.estado = 'comprado' or s.factura_id is not null then
    v_terminal := 'comprado'; v_motivo := 'compra_confirmada'; v_resultado := 'compro';
  elsif s.estado <> 'precio_enviado' then
    v_terminal := 'descartado'; v_motivo := 'ficha_' || s.estado;
  elsif c.id is null then
    v_terminal := 'descartado'; v_motivo := 'chat_inexistente';
  elsif s.actualizado_en <> s.creado_en then
    v_terminal := 'descartado'; v_motivo := 'intervencion_humana';   -- alguien trabajó la ficha
  elsif public._ia_conversacion_excluida(o.chat)
     or exists (select 1 from public.crm_no_seguir n where n.tenant_id = o.empresa and v_tel is not null
                 and luna_privada.tel_rd(n.telefono) = v_tel) then
    v_terminal := 'excluido'; v_motivo := 'excluido';
  elsif exists (select 1 from public.sales_messages m
                 where m.tenant_id = o.empresa and m.conversation_id = any (v_chats) and m.sender_type = 'user'
                   and m.message_text ~* '(no me escrib|no me contact|no (me )?(mand|envi)en? m[aá]s|no m[aá]s mensajes|dar(me)? de baja|^\s*(stop|baja)\s*$|no quiero (m[aá]s )?mensajes|d[eé]j[ae]n?me tranquil)') then
    v_terminal := 'excluido'; v_motivo := 'pidio_no_contacto';
  elsif exists (select 1 from public.sales_messages m
                 where m.tenant_id = o.empresa and m.conversation_id = any (v_chats) and m.sender_type = 'agent'
                   and m.id <> o.precio_msg
                   and (m.status = 'queued' or coalesce(m.enviado_en, m.created_at) > o.momento_precio)) then
    v_terminal := 'descartado'; v_motivo := 'actividad_posterior';   -- Luna o un vendedor ya escribió
  elsif v_compra->>'estado' in ('compro_cotizado', 'compro_otro', 'compra_parcial') then
    v_terminal := 'comprado'; v_motivo := v_compra->>'estado'; v_resultado := 'compro';
  elsif v_compra->>'estado' in ('rechazo', 'contacto_posterior', 'negociando') then
    v_terminal := 'descartado'; v_motivo := v_compra->>'estado'; v_resultado := 'respondio';
  elsif v_ult is null then
    v_terminal := 'descartado'; v_motivo := 'sin_mensaje_cliente';
  elsif v_ahora - v_ult >= interval '24 hours' then
    v_terminal := 'vencido'; v_motivo := 'ventana_vencida';
  elsif c.platform <> 'whatsapp' or coalesce(c.metadata->>'source', '') <> 'zernio'
     or nullif(c.metadata->>'zernio_conversation_id', '') is null
     or not exists (select 1 from public.zernio_cuentas z where z.tenant_id = o.empresa and z.activo
                     and z.zernio_account_id = c.metadata->>'zernio_account_id') then
    v_terminal := 'descartado'; v_motivo := 'canal_no_soportado';
  elsif v_tel is null then
    v_motivo := 'sin_telefono';
  elsif c.assigned_to is not null then
    v_motivo := 'asignado_vendedor';
  elsif exists (select 1 from public.crm_agente_acciones a where a.tenant_id = o.empresa
                 and a.conversation_id = any (v_chats) and a.decision = 'escalo'
                 and a.created_at >= o.momento_precio - interval '1 hour') then
    v_motivo := 'derivado_por_luna';
  elsif v_compra->>'estado' = 'pedido_pendiente' then
    v_motivo := 'pedido_pendiente';
  elsif v_ident->>'estado' = 'ambiguo' then
    v_motivo := 'identidad_ambigua';
  elsif v_compra->>'estado' = 'no_verificable' then
    v_motivo := 'compra_no_verificable';
  elsif not public._crm_agente_plan_ok(o.empresa) then
    v_motivo := 'plan_inactivo';
  end if;

  -- Producto agotado: no se invita a comprar lo que no hay.
  if v_motivo is null and s.producto_id is not null then
    if exists (select 1 from public.productos p where p.id = s.producto_id and p.tenant_id = o.empresa) then
      v_stock := public.get_stock_actual(s.producto_id);
      if coalesce(v_stock, 0) <= 0 then v_motivo := 'producto_agotado'; end if;
    end if;
  end if;

  if v_motivo is null and not exists (
       select 1 from luna_privada.consentimientos_27 k
        where k.empresa = o.empresa and k.telefono = v_tel and k.revocado_en is null
          and (k.alcance = 'general' or k.oportunidad = o.id)) then
    v_motivo := 'sin_consentimiento';
  end if;

  if v_motivo is null then
    if exists (select 1 from luna_privada.intentos_27 i where i.empresa = o.empresa
                and (i.oportunidad = o.id or i.precio_msg = o.precio_msg)) then
      v_motivo := 'duplicado_cotizacion';
    elsif exists (select 1 from luna_privada.intentos_27 i where i.empresa = o.empresa
                   and (i.telefono = v_tel or (v_cli is not null and i.cliente = v_cli) or i.chat = any (v_chats))
                   and i.reservado > v_ahora - make_interval(days => (cfg->>'dias_entre_cliente')::int))
       or (cfg->>'modo' = 'simulacion' and exists (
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
    if (select count(*) from luna_privada.intentos_27 i where i.empresa = o.empresa and i.reservado >= v_hoy)
       + (case when cfg->>'modo' = 'simulacion' then (select count(*) from luna_privada.oportunidades_27 x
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
  v_apto := v_motivo is null;

  -- Mensaje propuesto (plantilla determinista; la persona puede corregirlo).
  v_pieza := btrim(coalesce(o.producto, ''));  -- tal como Luna la buscó (respeta «CG», «C50»)
  v_mensaje := case
    when o.mensaje_editado is not null and luna_privada.plantilla_ok(o.mensaje_editado, false) then o.mensaje_editado
    when luna_privada.pieza_ok(v_pieza) then replace(cfg->>'plantilla_producto', '{pieza}', v_pieza)
    else cfg->>'plantilla_general' end;

  if p_reserva then
    v_estado := coalesce(v_terminal, o.estado);
  elsif v_terminal is not null then
    v_estado := v_terminal;
  elsif v_apto then
    v_estado := case cfg->>'modo'
      when 'simulacion' then 'evaluado'
      when 'aprobacion' then case when o.estado = 'aprobado' then 'aprobado' else 'pendiente_aprobacion' end
      when 'automatico' then 'aprobado'
      else o.estado end;
  else
    v_estado := case when o.estado in ('nuevo', 'pospuesto') and v_motivo <> 'pospuesto' then 'evaluado' else o.estado end;
  end if;

  if coalesce(o.motivo, '') is distinct from coalesce(v_motivo, 'apto') or o.estado <> v_estado then
    insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo, datos)
    values (o.empresa, o.id,
            case when v_apto then 'apto' when v_terminal is not null then 'cierre' else 'bloqueo' end,
            coalesce(v_motivo, 'apto'), jsonb_build_object('estado', v_estado, 'reserva', p_reserva));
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
    simulado_en = case when v_apto and cfg->>'modo' = 'simulacion' and not p_reserva
                       then coalesce(x.simulado_en, v_ahora) else x.simulado_en end,
    resultado = coalesce(x.resultado, v_resultado),
    resultado_en = case when x.resultado is null and v_resultado is not null then v_ahora else x.resultado_en end,
    huella = v_huella,
    evaluado_en = v_ahora
  where x.id = o.id;

  return jsonb_build_object('apto', v_apto, 'motivo', coalesce(v_motivo, 'apto'), 'estado', v_estado,
                            'mensaje', v_mensaje, 'telefono', v_tel, 'cliente', v_cli);
end $$;

-- ── Evaluación periódica (programador, modo simulación incluido) ─────────
create or replace function luna_privada.evaluar_27() returns jsonb
language plpgsql volatile set search_path = '' as $$
declare
  e record;
  o record;
  n int := 0;
  nuevas int := 0;
  k int;
begin
  if not pg_try_advisory_xact_lock(hashtext('luna-27-evaluar')) then
    return jsonb_build_object('ocupado', true);
  end if;
  for e in
    select c.empresa from luna_privada.config_27 c
      join public.config_empresa ce on ce.tenant_id = c.empresa and ce.feat_seguimiento_auto
      join public.crm_ia_config ia on ia.tenant_id = c.empresa and ia.modo = 'luna'
     where c.modo <> 'desactivado'
  loop
    -- Un solo escritor por empresa a la vez (lo comparte con la reserva).
    perform pg_advisory_xact_lock(hashtextextended(e.empresa::text, 27));
    insert into luna_privada.oportunidades_27 (empresa, ficha, chat, precio_msg, momento_precio, producto)
    select s.tenant_id, s.id, s.conversation_id, p.id, p.momento,
           luna_privada.pieza_de_precio(p.id, s.tenant_id)
      from public.crm_seguimiento s
      join lateral (
        select m.id, coalesce(m.enviado_en, m.created_at) momento
          from public.sales_messages m
         where m.tenant_id = s.tenant_id and m.conversation_id = s.conversation_id
           and m.sender_type = 'agent' and m.status in ('sent', 'delivered', 'read')
           and public.crm_texto_es_precio(m.message_text)
           and coalesce(m.enviado_en, m.created_at) <= s.creado_en
         order by coalesce(m.enviado_en, m.created_at) desc, m.created_at desc, m.id
         limit 1) p on true
     where s.tenant_id = e.empresa and s.creado_por = 'auto' and s.estado = 'precio_enviado'
       and s.conversation_id is not null
    on conflict do nothing;
    get diagnostics k = row_count;
    nuevas := nuevas + k;
    for o in
      select id from luna_privada.oportunidades_27
       where empresa = e.empresa and estado in ('nuevo', 'evaluado', 'pendiente_aprobacion', 'aprobado', 'pospuesto')
       order by momento_precio, id
    loop
      perform luna_privada.evaluar_una_27(o.id, false);
      n := n + 1;
    end loop;
  end loop;
  return jsonb_build_object('evaluadas', n, 'nuevas', nuevas);
end $$;

-- ── 2.7.3 Reserva, resultado y conciliación (solo la Edge Function) ──────
create or replace function luna_privada.validar_llave(p_llave uuid) returns void
language plpgsql stable set search_path = '' as $$
begin
  if p_llave is null or not exists (select 1 from luna_privada.ajustes_27 where llave = p_llave) then
    raise exception 'Llave inválida' using errcode = '42501';
  end if;
end $$;

-- ¿Puede esta empresa enviar de verdad? (llaves 1 y 2; la 3 vive en la función)
create or replace function luna_privada.envio_permitido(p_empresa uuid) returns boolean
language sql stable set search_path = '' as $$
  select coalesce((select c.envio_real_autorizado and not c.pausa and c.modo in ('aprobacion', 'automatico')
                     from luna_privada.config_27 c where c.empresa = p_empresa), false) $$;

create or replace function public.luna27_por_enviar(p_llave uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform luna_privada.validar_llave(p_llave);
  return jsonb_build_object(
    'enviar', coalesce((select jsonb_agg(o.id order by o.momento_precio)
        from luna_privada.oportunidades_27 o
       where o.estado = 'aprobado' and o.decision = 'apto' and luna_privada.envio_permitido(o.empresa)), '[]'::jsonb),
    'conciliar', coalesce((select jsonb_agg(jsonb_build_object('intento', i.id, 'texto', i.texto,
          'reservado', i.reservado, 'conversacion', c.metadata->>'zernio_conversation_id',
          'cuenta', c.metadata->>'zernio_account_id') order by i.reservado)
        from luna_privada.intentos_27 i
        join public.sales_conversations c on c.id = i.chat and c.tenant_id = i.empresa
       where i.estado in ('reservado', 'incierto') and i.reservado < luna_privada.ahora() - interval '2 minutes'
         and i.reservado > luna_privada.ahora() - interval '48 hours'), '[]'::jsonb));
end $$;

create or replace function public.luna27_reservar(p_llave uuid, p_oportunidad uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  emp uuid;
  o luna_privada.oportunidades_27%rowtype;
  r jsonb;
  i luna_privada.intentos_27%rowtype;
  c record;
begin
  perform luna_privada.validar_llave(p_llave);
  select empresa into emp from luna_privada.oportunidades_27 where id = p_oportunidad;
  if emp is null then return null; end if;
  -- Un solo escritor por empresa: dos reservas no se cruzan nunca.
  perform pg_advisory_xact_lock(hashtextextended(emp::text, 27));
  select * into o from luna_privada.oportunidades_27 where id = p_oportunidad for update;
  if o.estado <> 'aprobado' or not luna_privada.envio_permitido(emp) then
    insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo)
    values (emp, o.id, 'reserva_negada', 'estado_' || o.estado);
    return null;
  end if;
  -- Todo se vuelve a comprobar con datos de ESTE momento.
  r := luna_privada.evaluar_una_27(o.id, true);
  if not coalesce((r->>'apto')::boolean, false) then
    insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo)
    values (emp, o.id, 'reserva_negada', r->>'motivo');
    return null;
  end if;
  select * into c from public.sales_conversations where id = o.chat and tenant_id = emp;
  insert into luna_privada.intentos_27 (empresa, oportunidad, precio_msg, chat, telefono, cliente, texto, reservado)
  values (emp, o.id, o.precio_msg, o.chat, r->>'telefono', nullif(r->>'cliente', '')::uuid, r->>'mensaje',
          luna_privada.ahora())
  on conflict do nothing
  returning * into i;
  if not found then
    insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo)
    values (emp, o.id, 'reserva_negada', 'duplicado_concurrente');
    return null;
  end if;
  update luna_privada.oportunidades_27 set estado = 'reservado' where id = o.id;
  insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo, datos)
  values (emp, o.id, 'reserva', 'apto', jsonb_build_object('intento', i.id));
  return jsonb_build_object('intento', i.id, 'texto', i.texto,
    'conversacion', c.metadata->>'zernio_conversation_id', 'cuenta', c.metadata->>'zernio_account_id');
end $$;

-- Resultado del proveedor: enviado | incierto | rechazado_proveedor.
-- Un incierto solo puede pasar a enviado (conciliación). Nada vuelve a
-- "aprobado": un mensaje de entrega incierta jamás se reenvía solo.
create or replace function public.luna27_resultado(
  p_llave uuid, p_intento uuid, p_resultado text, p_externo text default null, p_detalle jsonb default null
) returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare
  i luna_privada.intentos_27%rowtype;
begin
  perform luna_privada.validar_llave(p_llave);
  if p_resultado not in ('enviado', 'incierto', 'rechazado_proveedor') then
    raise exception 'Resultado inválido';
  end if;
  if p_resultado = 'enviado' and nullif(btrim(coalesce(p_externo, '')), '') is null then
    raise exception 'Un envío confirmado necesita el id del proveedor';
  end if;
  update luna_privada.intentos_27 set
    estado = p_resultado,
    externo = coalesce(p_externo, externo),
    detalle = coalesce(detalle, '{}'::jsonb) || coalesce(p_detalle, '{}'::jsonb),
    conciliado_en = case when estado = 'incierto' then luna_privada.ahora() else conciliado_en end,
    cerrado = luna_privada.ahora()
  where id = p_intento
    and (estado = 'reservado' or (estado = 'incierto' and p_resultado = 'enviado'))
  returning * into i;
  if not found then
    -- Solo se anota el intento de conciliación sin resultado.
    update luna_privada.intentos_27 set conciliado_en = luna_privada.ahora()
     where id = p_intento and estado = 'incierto' and p_resultado = 'incierto';
    return false;
  end if;
  update luna_privada.oportunidades_27 set estado = case p_resultado
      when 'enviado' then 'enviado' when 'incierto' then 'incierto' else 'fallido' end
   where id = i.oportunidad;
  if p_resultado = 'enviado' then
    -- El espejo del webhook puede traer el mismo mensaje: el índice único
    -- (tenant, plataforma, id externo) deja uno solo. autor=agente para que
    -- no se aprenda como respuesta humana.
    insert into public.sales_messages (tenant_id, conversation_id, platform, sender_type, message_type,
                                       message_text, status, external_message_id, raw_data)
    values (i.empresa, i.chat, 'whatsapp', 'agent', 'text', i.texto, 'sent', i.externo,
            jsonb_build_object('autor', 'agente', 'origen', 'luna_seguimiento_27', 'intento', i.id))
    on conflict (tenant_id, platform, external_message_id) do nothing;
  end if;
  insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo, datos)
  values (i.empresa, i.oportunidad, 'resultado', p_resultado, jsonb_build_object('intento', i.id));
  return true;
end $$;

-- ── 2.7.5 Administrador (llamado desde MotoFlow) ─────────────────────────
create or replace function luna_privada.admin_27() returns uuid
language plpgsql stable set search_path = '' as $$
declare
  t uuid := public.get_user_tenant();
  u uuid := auth.uid();
begin
  if t is null or u is null or not (
       exists (select 1 from public.profiles where id = u and tenant_id = t and role in ('owner', 'admin'))
    or exists (select 1 from public.usuarios_empresas where user_id = u and tenant_id = t and rol in ('owner', 'admin'))
  ) then
    raise exception 'Solo administrador de la empresa activa' using errcode = '42501';
  end if;
  return t;
end $$;

create or replace function public.luna27_panel(
  p_desde date default null, p_hasta date default null, p_vendedor uuid default null, p_estado text default null
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  t uuid := luna_privada.admin_27();
  d1 timestamptz;
  d2 timestamptz;
  cfg jsonb;
  bandeja jsonb;
  met jsonb;
begin
  d1 := coalesce(p_desde, (luna_privada.ahora() at time zone 'America/Santo_Domingo')::date - 30)::timestamp
        at time zone 'America/Santo_Domingo';
  d2 := (coalesce(p_hasta, (luna_privada.ahora() at time zone 'America/Santo_Domingo')::date) + 1)::timestamp
        at time zone 'America/Santo_Domingo';
  select jsonb_build_object(
      'existe', true, 'modo', c.modo, 'horas_espera', c.horas_espera, 'hora_inicio', c.hora_inicio,
      'hora_fin', c.hora_fin, 'dias', to_jsonb(c.dias), 'dias_entre_cliente', c.dias_entre_cliente,
      'limite_diario', c.limite_diario, 'plantilla_general', c.plantilla_general,
      'plantilla_producto', c.plantilla_producto, 'pausa', c.pausa, 'pausa_motivo', c.pausa_motivo,
      'envio_real_autorizado', c.envio_real_autorizado, 'efectiva', luna_privada.cfg_27(c.empresa),
      'defecto_general', luna_privada.plantilla_defecto(false),
      'defecto_producto', luna_privada.plantilla_defecto(true))
    into cfg from luna_privada.config_27 c where c.empresa = t;

  select coalesce(jsonb_agg(x order by x->>'momento_precio' desc), '[]'::jsonb) into bandeja from (
    select jsonb_build_object(
      'id', o.id, 'estado', o.estado, 'decision', o.decision, 'motivo', o.motivo,
      'cliente', coalesce(k.nombre, nullif(btrim(c.customer_name), ''), 'Sin nombre'),
      'cliente_vinculado', o.cliente is not null,
      'identificacion', o.ident->>'estado',
      'telefono', luna_privada.tel_oculto(o.telefono),
      'producto', o.producto, 'momento_precio', o.momento_precio,
      'horas', round(extract(epoch from luna_privada.ahora() - o.momento_precio) / 3600),
      'compra', o.compra_estado,
      'ultimo_mensaje', left(regexp_replace(coalesce(c.last_message_preview, ''), '\s+', ' ', 'g'), 140),
      'mensaje', coalesce(o.mensaje_editado, o.mensaje), 'editado', o.mensaje_editado is not null,
      'simulado_en', o.simulado_en, 'pospuesto_hasta', o.pospuesto_hasta,
      'envio', i.estado, 'resultado', o.resultado, 'nota', o.nota) x
      from luna_privada.oportunidades_27 o
      left join public.sales_conversations c on c.id = o.chat and c.tenant_id = o.empresa
      left join public.clientes k on k.id = o.cliente and k.tenant_id = o.empresa
      left join luna_privada.intentos_27 i on i.oportunidad = o.id
     where o.empresa = t and o.momento_precio >= d1 and o.momento_precio < d2
       and (p_estado is null or o.estado = p_estado)
     order by o.momento_precio desc
     limit 300) y;

  met := luna_privada.metricas_27(t, d1, d2, p_vendedor);
  return jsonb_build_object('config', coalesce(cfg, jsonb_build_object('existe', false)),
    'bandeja', bandeja, 'metricas', met,
    'vendedores', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'nombre', v.nombre) order by v.nombre)
                              from public.vendedores v where v.tenant_id = t and coalesce(v.activo, true)), '[]'::jsonb));
end $$;

-- ── 2.7.6 Métricas ───────────────────────────────────────────────────────
-- Venta CONFIRMADA relacionada: factura del cliente identificado, dentro de
-- 7 días después del seguimiento enviado, con el producto cotizado.
-- POTENCIAL: otra factura del mismo cliente en esa ventana. El resto no se
-- atribuye a Luna. Lo mismo se mide para los simulados, como línea base.
create or replace function luna_privada.metricas_27(t uuid, d1 timestamptz, d2 timestamptz, p_vendedor uuid)
returns jsonb language sql stable set search_path = '' as $$
  with o as (
    select o.*, i.estado envio, i.reservado, i.externo
      from luna_privada.oportunidades_27 o
      left join luna_privada.intentos_27 i on i.oportunidad = o.id
     where o.empresa = t and o.momento_precio >= d1 and o.momento_precio < d2
  ), ventas as (
    select o.id, coalesce(o.reservado, o.simulado_en) desde, o.envio,
           f.id factura, f.total,
           exists (select 1 from public.facturas_detalle d
                    join public.crm_seguimiento s on s.id = o.ficha and s.producto_id = d.producto_id
                   where d.factura_id = f.id) con_producto
      from o join public.facturas f on f.tenant_id = t and f.cliente_id = o.cliente
       and f.fecha >= coalesce(o.reservado, o.simulado_en)
       and f.fecha < coalesce(o.reservado, o.simulado_en) + interval '7 days'
       and upper(coalesce(f.estado, '')) not like 'ANULAD%'
       and (p_vendedor is null or f.vendedor_id = p_vendedor)
     where o.cliente is not null and coalesce(o.reservado, o.simulado_en) is not null
  )
  select jsonb_build_object(
    'cotizaciones', (select count(*) from public.sales_messages m
                      where m.tenant_id = t and m.sender_type = 'agent' and m.status in ('sent', 'delivered', 'read')
                        and coalesce(m.enviado_en, m.created_at) >= d1 and coalesce(m.enviado_en, m.created_at) < d2
                        and public.crm_texto_es_precio(m.message_text)),
    'sin_respuesta', (select count(*) from o),
    'elegibles', (select count(*) from o where apto_alguna_vez),
    'bloqueados', (select count(*) from o where not apto_alguna_vez),
    'bloqueos_por_motivo', coalesce((select jsonb_object_agg(motivo, n) from
        (select motivo, count(*) n from o where not apto_alguna_vez group by motivo) b), '{}'::jsonb),
    'revision_humana', (select count(*) from o where motivo in ('identidad_ambigua', 'compra_no_verificable',
        'sin_telefono', 'producto_agotado', 'pedido_pendiente') and estado in ('nuevo', 'evaluado')),
    'simulados', (select count(*) from o where simulado_en is not null),
    'pendientes_aprobacion', (select count(*) from o where estado = 'pendiente_aprobacion'),
    'aprobados', (select count(*) from o where decidido_por is not null and estado in ('aprobado', 'reservado', 'enviado', 'incierto', 'fallido')),
    'enviados', (select count(*) from o where envio = 'enviado'),
    'entregados', (select count(*) from o join public.sales_messages m on m.tenant_id = t and m.external_message_id = o.externo
                    where o.envio = 'enviado' and m.status in ('delivered', 'read')),
    'respondieron', (select count(*) from o where envio = 'enviado' and exists (
        select 1 from public.sales_messages m where m.tenant_id = t and m.conversation_id = o.chat
          and m.sender_type = 'user' and coalesce(m.enviado_en, m.created_at) > o.reservado)),
    'inciertos', (select count(*) from o where envio in ('incierto', 'reservado')),
    'errores_envio', (select count(*) from o where envio = 'rechazado_proveedor'),
    'compraron_antes', (select count(*) from o where estado = 'comprado'),
    'duplicados_bloqueados', (select count(*) from luna_privada.eventos_27 e
        where e.empresa = t and e.creado >= d1 and e.creado < d2
          and e.motivo in ('duplicado_cotizacion', 'duplicado_cliente', 'duplicado_concurrente')),
    'ventas', jsonb_build_object(
      'enviados_confirmadas', (select count(distinct id) from ventas where envio = 'enviado' and con_producto),
      'enviados_potenciales', (select count(distinct id) from ventas where envio = 'enviado' and not con_producto),
      'enviados_monto_confirmado', (select coalesce(sum(total), 0) from ventas where envio = 'enviado' and con_producto),
      'enviados_monto_potencial', (select coalesce(sum(total), 0) from ventas where envio = 'enviado' and not con_producto),
      'simulados_con_venta', (select count(distinct id) from ventas where envio is null),
      'simulados_monto', (select coalesce(sum(total), 0) from ventas where envio is null)),
    'conversion_pct', (select case when count(*) filter (where envio = 'enviado') = 0 then null
        else round(100.0 * (select count(distinct id) from ventas where envio = 'enviado' and con_producto)
                   / count(*) filter (where envio = 'enviado'), 1) end from o),
    'costos', jsonb_build_object('llamadas_ia', 0, 'mensajes', (select count(*) from o where envio = 'enviado'),
      'nota', 'Reglas y SQL: ninguna llamada a modelos. Los mensajes van dentro de la ventana de servicio de WhatsApp.'))
$$;

create or replace function public.luna27_config_guardar(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  t uuid := luna_privada.admin_27();
  u uuid := auth.uid();
  v_dias int[];
begin
  if p ? 'envio_real_autorizado' then
    raise exception 'El envío real no se autoriza desde la aplicación' using errcode = '42501';
  end if;
  if p ? 'modo' and p->>'modo' not in ('desactivado', 'simulacion', 'aprobacion', 'automatico') then
    raise exception 'Modo inválido';
  end if;
  if nullif(p->>'plantilla_general', '') is not null and not luna_privada.plantilla_ok(p->>'plantilla_general', false) then
    raise exception 'Plantilla general inválida: 20–280 letras, sin números, precios, descuentos, existencia ni promesas de entrega';
  end if;
  if nullif(p->>'plantilla_producto', '') is not null and not luna_privada.plantilla_ok(p->>'plantilla_producto', true) then
    raise exception 'Plantilla de producto inválida: debe llevar {pieza} una vez y cumplir las mismas reglas';
  end if;
  if p ? 'dias' then
    select array_agg(distinct x::int order by x::int) into v_dias
      from jsonb_array_elements_text(p->'dias') x where x ~ '^[1-7]$';
  end if;
  insert into luna_privada.config_27 (empresa) values (t) on conflict do nothing;
  update luna_privada.config_27 set
    modo = coalesce(p->>'modo', modo),
    horas_espera = coalesce((p->>'horas_espera')::int, horas_espera),
    hora_inicio = coalesce((p->>'hora_inicio')::int, hora_inicio),
    hora_fin = coalesce((p->>'hora_fin')::int, hora_fin),
    dias = case when p ? 'dias' then coalesce(v_dias, '{1,2,3,4,5,6}') else config_27.dias end,
    dias_entre_cliente = coalesce((p->>'dias_entre_cliente')::int, dias_entre_cliente),
    limite_diario = coalesce((p->>'limite_diario')::int, limite_diario),
    plantilla_general = case when p ? 'plantilla_general' then nullif(btrim(p->>'plantilla_general'), '') else plantilla_general end,
    plantilla_producto = case when p ? 'plantilla_producto' then nullif(btrim(p->>'plantilla_producto'), '') else plantilla_producto end,
    actualizado_por = u, actualizado_en = now()
  where empresa = t;
  insert into luna_privada.eventos_27 (empresa, tipo, motivo, usuario, datos)
  values (t, 'config', p->>'modo', u, p - 'plantilla_general' - 'plantilla_producto');
  return luna_privada.cfg_27(t);
end $$;

-- Pausa de emergencia: una sola llamada lo detiene todo en esa empresa.
create or replace function public.luna27_pausa(p_pausa boolean, p_motivo text default null) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  t uuid := luna_privada.admin_27();
begin
  insert into luna_privada.config_27 (empresa) values (t) on conflict do nothing;
  update luna_privada.config_27 set pausa = p_pausa, pausa_motivo = case when p_pausa then p_motivo end,
         pausa_en = case when p_pausa then now() end, actualizado_por = auth.uid(), actualizado_en = now()
   where empresa = t;
  insert into luna_privada.eventos_27 (empresa, tipo, motivo, usuario)
  values (t, case when p_pausa then 'pausa' else 'reanudar' end, p_motivo, auth.uid());
  return p_pausa;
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
begin
  perform pg_advisory_xact_lock(hashtextextended(t::text, 27));
  select * into o from luna_privada.oportunidades_27 where id = p_oportunidad and empresa = t for update;
  if not found then raise exception 'No existe en esta empresa' using errcode = '42501'; end if;

  case p_accion
  when 'aprobar' then
    if (select modo from luna_privada.config_27 where empresa = t) not in ('aprobacion', 'automatico') then
      raise exception 'En modo simulación no se aprueba: cambie a aprobación manual';
    end if;
    if o.estado not in ('pendiente_aprobacion', 'evaluado') or o.decision <> 'apto' then
      raise exception 'Solo se aprueba lo que está apto y pendiente (motivo actual: %)', o.motivo;
    end if;
    update luna_privada.oportunidades_27 set estado = 'aprobado', decidido_por = u, decidido_en = now() where id = o.id;
  when 'rechazar' then
    if o.estado <> all (abiertos) then raise exception 'Ya no está abierta'; end if;
    update luna_privada.oportunidades_27 set estado = 'rechazado', decidido_por = u, decidido_en = now(),
           nota = left(p_datos->>'nota', 300) where id = o.id;
  when 'editar' then
    txt := btrim(coalesce(p_datos->>'mensaje', ''));
    if not luna_privada.plantilla_ok(txt, false) then
      raise exception 'Mensaje inválido: 20–280 letras, sin números, precios, descuentos, existencia ni promesas de entrega';
    end if;
    if o.estado <> all (abiertos) then raise exception 'Ya no está abierta'; end if;
    -- Un mensaje nuevo necesita una aprobación nueva.
    update luna_privada.oportunidades_27 set mensaje_editado = txt,
           estado = case when estado = 'aprobado' then 'pendiente_aprobacion' else estado end where id = o.id;
  when 'posponer' then
    hasta := (p_datos->>'hasta')::timestamptz;
    if hasta is null or hasta <= now() or hasta > now() + interval '7 days' then
      raise exception 'Posponer hasta una fecha dentro de los próximos 7 días';
    end if;
    if o.estado <> all (abiertos) then raise exception 'Ya no está abierta'; end if;
    update luna_privada.oportunidades_27 set estado = 'pospuesto', pospuesto_hasta = hasta where id = o.id;
  when 'comprado' then
    update luna_privada.oportunidades_27 set estado = 'comprado', resultado = 'compro', resultado_en = now(),
           decidido_por = u, decidido_en = now() where id = o.id and estado = any (abiertos);
    update public.crm_seguimiento set estado = 'comprado', actualizado_en = now()
     where id = o.ficha and tenant_id = t and estado = 'precio_enviado';
  when 'verificar_sin_compra' then
    if o.estado <> all (abiertos) then raise exception 'Ya no está abierta'; end if;
    update luna_privada.oportunidades_27 set verificado_sin_compra = now(), huella = null,
           nota = left(coalesce(p_datos->>'nota', 'Verificado sin compra'), 300) where id = o.id;
  when 'vincular' then
    cli := (p_datos->>'cliente_id')::uuid;
    if o.telefono is null then raise exception 'Sin teléfono no se puede vincular'; end if;
    if not exists (select 1 from public.clientes k where k.id = cli and k.tenant_id = t) then
      raise exception 'Ese cliente no es de esta empresa' using errcode = '42501';
    end if;
    update luna_privada.vinculos_27 set anulado_por = u, anulado_en = now()
     where empresa = t and telefono = o.telefono and anulado_en is null;
    insert into luna_privada.vinculos_27 (empresa, telefono, cliente_id, fuente, nota, creado_por)
    values (t, o.telefono, cli, 'manual', left(p_datos->>'nota', 300), u);
    update luna_privada.oportunidades_27 set huella = null where empresa = t and telefono = o.telefono;
  when 'desvincular' then
    update luna_privada.vinculos_27 set anulado_por = u, anulado_en = now()
     where empresa = t and telefono = o.telefono and anulado_en is null;
    update luna_privada.oportunidades_27 set huella = null where empresa = t and telefono = o.telefono;
  when 'excluir' then
    if o.telefono is null then raise exception 'Sin teléfono no se puede excluir por número'; end if;
    insert into public.crm_no_seguir (tenant_id, nombre, telefono, motivo, creado_por)
    select t, (select nullif(btrim(c.customer_name), '') from public.sales_conversations c where c.id = o.chat),
           o.telefono, coalesce(left(p_datos->>'motivo', 200), 'Excluido de seguimientos de Luna'), 'luna_27:' || u
     where not exists (select 1 from public.crm_no_seguir n where n.tenant_id = t
                        and luna_privada.tel_rd(n.telefono) = o.telefono);
    update luna_privada.consentimientos_27 set revocado_por = u, revocado_en = now()
     where empresa = t and telefono = o.telefono and revocado_en is null;
    update luna_privada.oportunidades_27 set estado = 'excluido', motivo = 'excluido'
     where empresa = t and telefono = o.telefono and estado = any (abiertos);
  when 'derivar' then
    if o.estado <> all (abiertos) then raise exception 'Ya no está abierta'; end if;
    update luna_privada.oportunidades_27 set estado = 'derivado', decidido_por = u, decidido_en = now() where id = o.id;
    update public.crm_seguimiento set prioridad = 'alta',
           proxima_accion = 'Luna lo pasó a un vendedor: contáctelo personalmente.', actualizado_en = now()
     where id = o.ficha and tenant_id = t;
  when 'consentimiento' then
    if o.telefono is null then raise exception 'Sin teléfono no hay consentimiento que registrar'; end if;
    if length(btrim(coalesce(p_datos->>'fuente', ''))) < 5 then
      raise exception 'Indique cómo dio el cliente su autorización';
    end if;
    insert into luna_privada.consentimientos_27 (empresa, telefono, alcance, oportunidad, fuente, registrado_por)
    values (t, o.telefono, case when p_datos->>'alcance' = 'general' then 'general' else 'cotizacion' end,
            case when p_datos->>'alcance' = 'general' then null else o.id end, left(p_datos->>'fuente', 300), u);
  when 'revocar_consentimiento' then
    update luna_privada.consentimientos_27 set revocado_por = u, revocado_en = now()
     where empresa = t and telefono = o.telefono and revocado_en is null;
  else
    raise exception 'Acción desconocida: %', p_accion;
  end case;

  insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo, usuario, datos)
  values (t, o.id, 'accion', p_accion, u, p_datos - 'mensaje');
  if p_accion not in ('rechazar', 'comprado', 'excluir', 'derivar') then
    perform luna_privada.evaluar_una_27(o.id, false);
  end if;
  return (select jsonb_build_object('estado', estado, 'motivo', motivo, 'decision', decision)
            from luna_privada.oportunidades_27 where id = o.id);
end $$;

-- Clientes de la empresa para vincular (búsqueda por nombre o teléfono).
-- Buscar por nombre AYUDA a la persona a elegir; el vínculo lo decide ella.
create or replace function public.luna27_buscar_cliente(p_texto text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  t uuid := luna_privada.admin_27();
  q text := btrim(coalesce(p_texto, ''));
begin
  if length(q) < 3 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'nombre', k.nombre,
            'telefono', luna_privada.tel_oculto(luna_privada.tel_rd(k.telefono))) order by k.nombre)
      from (select * from public.clientes k where k.tenant_id = t and coalesce(k.activo, true)
              and (k.nombre ilike '%' || q || '%'
                   or (luna_privada.tel_rd(q) is not null and luna_privada.tel_rd(k.telefono) = luna_privada.tel_rd(q)))
             order by k.nombre limit 20) k), '[]'::jsonb);
end $$;

-- ── Permisos ─────────────────────────────────────────────────────────────
revoke all on all functions in schema luna_privada from public, anon, authenticated;
revoke all on function public.luna27_por_enviar(uuid), public.luna27_reservar(uuid, uuid),
  public.luna27_resultado(uuid, uuid, text, text, jsonb),
  public.luna27_panel(date, date, uuid, text), public.luna27_config_guardar(jsonb),
  public.luna27_pausa(boolean, text), public.luna27_accion(uuid, text, jsonb),
  public.luna27_buscar_cliente(text)
  from public, anon, authenticated;
grant execute on function public.luna27_por_enviar(uuid), public.luna27_reservar(uuid, uuid),
  public.luna27_resultado(uuid, uuid, text, text, jsonb) to service_role;
grant execute on function public.luna27_panel(date, date, uuid, text), public.luna27_config_guardar(jsonb),
  public.luna27_pausa(boolean, text), public.luna27_accion(uuid, text, jsonb),
  public.luna27_buscar_cliente(text) to authenticated;

commit;
SELECT public.registrar_migracion('luna_seguimiento_27.sql');
