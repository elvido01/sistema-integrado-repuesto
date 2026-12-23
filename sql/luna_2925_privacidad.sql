-- ============================================================================
-- Luna 2.9.2.5 — privacidad y control de conversaciones (Repuestos Morla, mismo WhatsApp
-- para negocio y vida personal del dueño).
--
--   luna_prod.contacto_modo            modo de atención por contacto (lo pone UNA PERSONA; la IA nunca)
--   luna_prod.contacto_modo_historial  quién cambió qué y cuándo
--   luna_prod.contexto                 cada mensaje clasificado ANTES del motor: categoría, decisión,
--                                      señales (nombres), motor. SIN TEXTO del mensaje.
--   luna_prod.retro                    botones de corrección del administrador (pendiente de validación, para 3.1)
--   luna_prod.config.contexto_activo   la capa de contexto solo corre donde está encendida (Morla)
--
-- Efecto en las rutas que ya existen:
--   · _ia_conversacion_excluida(): un contacto «personal» o «interno» cuenta como conversación privada →
--     lo respetan memoria, avisos, encargos, fuera de horario, llegadas, Luna 2.7 y crm_agente_puede.
--   · crm_agente_puede(): «solo atención humana», «suplidor», «pausa» y «observación» frenan el envío
--     (también justo antes de enviar, en los dos motores).
--   · hermes_sombra_pendientes() y crm_clasificar_pendientes(): ya no mandan a la IA conversaciones privadas.
--   · Auditoría diaria de las 8:00: se añaden CONTEOS de privacidad dentro del mismo correo (mismo
--     destinatario, mismo horario, mismo encolado).
-- Sin cambios al porcentaje del piloto ni al motor. Revertir: sql/luna_2925_privacidad_revertir.sql
-- (conserva los modos guardados; la reversión del motor tampoco los toca).
-- ============================================================================

-- ── 1. Tablas ───────────────────────────────────────────────────────────────
create table if not exists luna_prod.contacto_modo (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  clave text not null check (clave ~ '^(tel:[0-9]{7,10}|conv:[0-9a-f-]{36})$'),
  modo text not null check (modo in ('cliente', 'solo_humano', 'personal', 'observacion', 'suplidor', 'interno', 'pausa')),
  pausa_hasta timestamptz,
  motivo text check (length(motivo) <= 200),
  conversation_id uuid,
  cambiado_por uuid,
  cambiado_en timestamptz not null default now(),
  primary key (tenant_id, clave),
  check (modo <> 'pausa' or pausa_hasta is null or pausa_hasta > cambiado_en)
);
create table if not exists luna_prod.contacto_modo_historial (
  id bigserial primary key,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  clave text not null,
  de text, a text not null, pausa_hasta timestamptz, motivo text, conversation_id uuid, por uuid,
  creado_en timestamptz not null default now()
);
create index if not exists luna_prod_cmh_tenant on luna_prod.contacto_modo_historial (tenant_id, creado_en desc);

create table if not exists luna_prod.contexto (
  id bigserial primary key,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  conversation_id uuid not null,
  message_id uuid not null unique,
  categoria text not null,
  decision text not null check (decision in ('comercial', 'silencio', 'humano', 'protegido')),
  confianza numeric(3,2),
  senales text[] not null default '{}',
  fuente text,          -- contacto | lista_privada | determinista
  proteccion text,      -- modo del contacto si lo hubo
  motor text,           -- nuevo | anterior | sombra | ninguno
  revision text,        -- resultado de la revisión compartida antes de enviar (tipo), si frenó algo
  version text,
  creado_en timestamptz not null default now()
);
create index if not exists luna_prod_contexto_tenant on luna_prod.contexto (tenant_id, creado_en desc);

create table if not exists luna_prod.retro (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  conversation_id uuid not null,
  decision_id uuid,
  tipo text not null check (tipo in ('no_debio_responder', 'es_personal', 'si_era_comercial', 'producto_existe',
                                     'modelo_mal_interpretado', 'respuesta_correcta', 'derivacion_innecesaria')),
  nota text check (length(nota) <= 300),
  estado text not null default 'pendiente_validacion' check (estado in ('pendiente_validacion', 'validado', 'descartado')),
  por uuid,
  creado_en timestamptz not null default now()
);
create index if not exists luna_prod_retro_tenant on luna_prod.retro (tenant_id, creado_en desc);

alter table luna_prod.contacto_modo enable row level security;
alter table luna_prod.contacto_modo_historial enable row level security;
alter table luna_prod.contexto enable row level security;
alter table luna_prod.retro enable row level security;

alter table luna_prod.config add column if not exists contexto_activo boolean not null default false;
update luna_prod.config set contexto_activo = true where tenant_id = '00000000-0000-0000-0000-000000000001';

-- ── 2. Modo del contacto ────────────────────────────────────────────────────
-- Claves: el teléfono (últimos 10 dígitos: «1809…» y «809…» son el mismo) y la conversación.
-- Si hay modo por teléfono manda ese (sigue al contacto en cualquier conversación nueva).
create or replace function public._ia_contacto_claves(p_conv uuid)
returns text[] language sql stable security definer set search_path = '' as $$
  select array_remove(array[
    case when length(d) >= 7 then 'tel:' || right(d, 10) end,
    'conv:' || x.id::text], null)
  from (select c.id, regexp_replace(coalesce(nullif(c.customer_phone, ''),
                 case when c.platform = 'whatsapp' and c.customer_external_id ~ '^[0-9]{8,15}$' then c.customer_external_id end, ''), '\D', '', 'g') d
          from public.sales_conversations c where c.id = p_conv) x;
$$;

-- Modo vigente puesto por una persona (null = automático). Una pausa vencida ya no cuenta.
create or replace function public._ia_contacto_modo_manual(p_conv uuid)
returns text language sql stable security definer set search_path = '' as $$
  select m.modo
    from public.sales_conversations c
    join luna_prod.contacto_modo m on m.tenant_id = c.tenant_id and m.clave = any (public._ia_contacto_claves(c.id))
   where c.id = p_conv
     and (m.modo <> 'pausa' or m.pausa_hasta is null or m.pausa_hasta > now())
   order by (m.clave like 'tel:%') desc, m.cambiado_en desc
   limit 1;
$$;

-- La lista privada de siempre + «personal» e «interno» (misma definición anterior, más una condición).
CREATE OR REPLACE FUNCTION public._ia_conversacion_excluida(p_conv uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.sales_conversations c
    JOIN public.ia_contactos_excluidos e ON e.tenant_id = c.tenant_id
    WHERE c.id = p_conv
      AND (
        COALESCE(c.customer_name, '')  ILIKE '%' || e.patron || '%'
        OR COALESCE(c.customer_phone, '') ILIKE '%' || e.patron || '%'
        OR COALESCE(c.customer_external_id, '') ILIKE '%' || e.patron || '%'
      )
  )
  -- (28/11/2026) La lista 'No copiar': por la clave con que entró, por el
  -- teléfono o por el nombre (clave whatsapp:name:… del espejo).
  OR EXISTS (
    SELECT 1 FROM public.sales_conversations c
     WHERE c.id = p_conv
       AND (EXISTS (SELECT 1 FROM public.omni_chats_excluidos x
                     WHERE x.tenant_id = c.tenant_id AND x.clave = c.external_conversation_id)
            OR public._crm_chat_privado(c.tenant_id,
                 COALESCE(NULLIF(c.customer_phone, ''),
                          CASE WHEN c.platform = 'whatsapp' AND c.customer_external_id ~ '^[0-9]{8,15}$' THEN c.customer_external_id END),
                 c.customer_name))
  )
  -- (23/12/2026) Luna 2.9.2.5: contacto marcado por una persona como personal o interno.
  OR COALESCE(public._ia_contacto_modo_manual(p_conv), '') IN ('personal', 'interno');
$function$;

-- Estado completo para pantallas y para crm-agente.
create or replace function public._luna_contacto_estado(p_conv uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_conv public.sales_conversations%rowtype; v_m luna_prod.contacto_modo%rowtype; v_modo text; v_fuente text;
        v_cfg luna_prod.config%rowtype; v_agente text;
begin
  select * into v_conv from public.sales_conversations where id = p_conv;
  if not found then return null; end if;
  select m.* into v_m from luna_prod.contacto_modo m
   where m.tenant_id = v_conv.tenant_id and m.clave = any (public._ia_contacto_claves(p_conv))
     and (m.modo <> 'pausa' or m.pausa_hasta is null or m.pausa_hasta > now())
   order by (m.clave like 'tel:%') desc, m.cambiado_en desc limit 1;
  if found then v_modo := v_m.modo; v_fuente := 'contacto';
  elsif public._ia_conversacion_excluida(p_conv) then v_modo := 'personal'; v_fuente := 'lista_privada';
  elsif coalesce(v_conv.metadata->>'agente_pausado', 'false') = 'true' then v_modo := 'pausa'; v_fuente := 'bot_off';
  else v_modo := 'automatico'; v_fuente := 'predeterminado';
  end if;
  select * into v_cfg from luna_prod.config where tenant_id = v_conv.tenant_id;
  select crm_agente_modo into v_agente from public.config_empresa where tenant_id = v_conv.tenant_id;
  return jsonb_build_object(
    'modo', v_modo, 'fuente', v_fuente, 'pausa_hasta', v_m.pausa_hasta, 'motivo', v_m.motivo,
    'cambiado_en', v_m.cambiado_en,
    'cambiado_por', (select coalesce(nullif(p.full_name, ''), p.email) from public.profiles p where p.id = v_m.cambiado_por),
    'clave', case when v_m.clave like 'tel:%' then 'telefono' when v_m.clave is not null then 'conversacion' end,
    'agente_encendido', coalesce(v_agente in ('auto', 'auto_limitado'), false),
    'contexto_activo', coalesce(v_cfg.contexto_activo, false),
    'luna_activa', coalesce(v_agente in ('auto', 'auto_limitado'), false) and v_modo in ('automatico', 'cliente'));
end $$;

-- ── 3. crm_agente_puede: los modos frenan el envío (también la revisión de antes de enviar) ──
-- (cuerpo idéntico al vigente + el bloque «Luna 2.9.2.5»; ver sql/luna_2925_privacidad_revertir.sql)
CREATE OR REPLACE FUNCTION public.crm_agente_puede(p_conversation_id uuid, p_message_id uuid, p_accion_id uuid DEFAULT NULL::uuid)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_conv  public.sales_conversations%ROWTYPE;
  v_cfg   public.config_empresa%ROWTYPE;
  v_msg   public.sales_messages%ROWTYPE;
  v_ult   uuid;
  v_hermes uuid;
  v_n     int;
  v_modo  text;
  v_desde timestamptz := date_trunc('day', now() AT TIME ZONE 'America/Santo_Domingo') AT TIME ZONE 'America/Santo_Domingo';
BEGIN
  SELECT * INTO v_conv FROM public.sales_conversations WHERE id = p_conversation_id;
  IF NOT FOUND THEN RETURN json_build_object('actuar', false, 'motivo', 'conversación no existe'); END IF;
  SELECT * INTO v_cfg FROM public.config_empresa WHERE tenant_id = v_conv.tenant_id;
  IF NOT FOUND OR v_cfg.crm_agente_modo NOT IN ('auto_limitado', 'auto') THEN
    RETURN json_build_object('actuar', false, 'motivo', 'agente no está en automático', 'silencioso', true);
  END IF;
  -- (28/11) El plan manda también aquí, no solo en la pantalla.
  IF NOT public._crm_agente_plan_ok(v_conv.tenant_id) THEN
    RETURN json_build_object('actuar', false, 'motivo', 'el plan de la empresa no incluye el agente', 'silencioso', true);
  END IF;
  IF NOT (v_conv.platform = ANY (v_cfg.crm_agente_canales)) OR v_conv.platform NOT IN ('instagram', 'facebook', 'whatsapp', 'tiktok') THEN
    RETURN json_build_object('actuar', false, 'motivo', 'canal ' || v_conv.platform || ' sin agente', 'silencioso', true);
  END IF;
  -- (28/11/2026) WhatsApp solo si se puede ENVIAR por ahí: entró por Zernio
  -- o por la conexión oficial. Los del espejo no.
  -- (29/11/2026) TikTok: solo lo que entró por Zernio (el espejo no puede enviar).
  IF v_conv.platform = 'tiktok' AND COALESCE(v_conv.metadata->>'source', '') <> 'zernio' THEN
    RETURN json_build_object('actuar', false, 'motivo', 'TikTok del espejo: no se puede enviar', 'silencioso', true);
  END IF;
  IF v_conv.platform = 'whatsapp' AND COALESCE(v_conv.metadata->>'source', '') NOT IN ('zernio', 'whatsapp_oficial') THEN
    RETURN json_build_object('actuar', false, 'motivo', 'WhatsApp del espejo: no se puede enviar', 'silencioso', true);
  END IF;
  -- (28/11/2026) Conversaciones PRIVADAS (familia, proveedores, amigos: la
  -- lista 'No copiar' o la de Hermes): el agente no las toca nunca.
  IF public._ia_conversacion_excluida(p_conversation_id) THEN
    RETURN json_build_object('actuar', false, 'motivo', 'conversación privada', 'silencioso', true);
  END IF;
  -- (23/12/2026) Luna 2.9.2.5: el modo que una persona le puso al contacto. Se mira también justo
  -- antes de enviar: si lo protegen mientras Luna prepara la respuesta, no sale.
  v_modo := public._ia_contacto_modo_manual(p_conversation_id);
  IF v_modo IN ('solo_humano', 'suplidor', 'observacion', 'pausa') THEN
    RETURN json_build_object('actuar', false, 'silencioso', true, 'proteccion', v_modo,
      'motivo', CASE v_modo WHEN 'pausa' THEN 'Luna pausada en este contacto' WHEN 'observacion' THEN 'contacto en modo observación'
                            WHEN 'suplidor' THEN 'contacto marcado como suplidor' ELSE 'contacto en atención humana' END);
  END IF;

  SELECT * INTO v_msg FROM public.sales_messages WHERE id = p_message_id AND conversation_id = p_conversation_id;
  IF NOT FOUND OR v_msg.sender_type <> 'user' THEN
    RETURN json_build_object('actuar', false, 'motivo', 'no es un mensaje del cliente', 'silencioso', true);
  END IF;
  -- (28/11) Mensajes viejos no: al reconectar una cuenta, Zernio repasa el historial.
  IF COALESCE(v_msg.enviado_en, v_msg.created_at) < now() - interval '15 minutes' THEN
    RETURN json_build_object('actuar', false, 'motivo', 'mensaje viejo', 'silencioso', true);
  END IF;
  -- La reserva de la misma llamada (p_accion_id) no cuenta como 'ya procesado'.
  IF EXISTS (SELECT 1 FROM public.crm_agente_acciones a WHERE a.message_id = p_message_id AND a.decision <> 'simulacion'
               AND a.id IS DISTINCT FROM p_accion_id) THEN
    RETURN json_build_object('actuar', false, 'motivo', 'ya procesado', 'silencioso', true);
  END IF;

  -- Solo el último mensaje del cliente: si escribió otra vez, actúa la llamada de ese.
  SELECT m.id INTO v_ult FROM public.sales_messages m
   WHERE m.conversation_id = p_conversation_id AND m.sender_type = 'user'
   ORDER BY COALESCE(m.enviado_en, m.created_at) DESC, m.created_at DESC LIMIT 1;
  IF v_ult IS DISTINCT FROM p_message_id THEN
    RETURN json_build_object('actuar', false, 'motivo', 'el cliente escribió después', 'silencioso', true);
  END IF;
  IF EXISTS (SELECT 1 FROM public.sales_messages m
              WHERE m.conversation_id = p_conversation_id AND m.sender_type IN ('agent', 'assistant')
                AND NOT public._crm_msg_automatico(m.message_text)
                AND COALESCE(m.enviado_en, m.created_at) >= COALESCE(v_msg.enviado_en, v_msg.created_at)) THEN
    RETURN json_build_object('actuar', false, 'motivo', 'ya se le contestó');
  END IF;
  -- Una persona atendiendo: el agente no se mete.
  IF EXISTS (SELECT 1 FROM public.sales_messages m
              WHERE m.conversation_id = p_conversation_id AND m.sender_type = 'agent'
                AND COALESCE(m.raw_data->>'autor', '') <> 'agente'
                AND NOT public._crm_msg_automatico(m.message_text)
                AND COALESCE(m.enviado_en, m.created_at) > now() - interval '2 hours'
                -- (28/11/2026) "Devolver al agente": lo escrito por una persona ANTES ya no lo frena.
                AND COALESCE(m.enviado_en, m.created_at) > COALESCE((v_conv.metadata->>'agente_retomado_at')::timestamptz, '-infinity'::timestamptz)) THEN
    RETURN json_build_object('actuar', false, 'motivo', 'una persona está atendiendo esta conversación');
  END IF;
  IF COALESCE(v_conv.metadata->>'agente_pausado', 'false') = 'true' THEN
    RETURN json_build_object('actuar', false, 'motivo', 'agente pausado en esta conversación');
  END IF;

  SELECT count(*) INTO v_n FROM public.crm_agente_acciones a
   WHERE a.conversation_id = p_conversation_id AND a.decision = 'respondio' AND a.created_at > now() - interval '24 hours'
     -- (01/12/2026) "Devolver" reinicia el conteo de este chat.
     AND a.created_at > COALESCE((v_conv.metadata->>'agente_retomado_at')::timestamptz, '-infinity'::timestamptz);
  -- (01/12/2026) eran 6: una venta completa (foto, modelo, opción, entrega, ubicación) no cabía.
  IF v_n >= 10 THEN RETURN json_build_object('actuar', false, 'motivo', 'ya contestó 10 veces hoy en esta conversación'); END IF;

  SELECT count(*) INTO v_n FROM public.crm_agente_acciones a
   WHERE a.tenant_id = v_conv.tenant_id AND a.decision = 'respondio' AND a.created_at >= v_desde;
  IF v_n >= v_cfg.crm_agente_tope_dia THEN
    RETURN json_build_object('actuar', false, 'motivo', 'llegó al tope diario (' || v_cfg.crm_agente_tope_dia || ')');
  END IF;

  SELECT h.user_id INTO v_hermes FROM public.hermes_sombra_config h
   WHERE h.tenant_id = v_conv.tenant_id AND h.activo LIMIT 1;
  IF v_hermes IS NULL THEN RETURN json_build_object('actuar', false, 'motivo', 'la empresa no tiene usuario Hermes'); END IF;

  RETURN json_build_object(
    'actuar', true, 'tenant_id', v_conv.tenant_id, 'modo', v_cfg.crm_agente_modo,
    'platform', v_conv.platform, 'hermes_user_id', v_hermes,
    'tiene_info', v_cfg.crm_agente_info IS NOT NULL, 'cliente', v_conv.customer_name,
    'pregunta', v_msg.message_text, 'tipo_mensaje', v_msg.message_type, 'modo_contacto', COALESCE(v_modo, 'automatico'));
END $function$;

-- ── 4. Otras rutas que mandaban conversaciones a la IA sin mirar la lista privada ──
CREATE OR REPLACE FUNCTION public.hermes_sombra_pendientes(p_limite integer DEFAULT 4)
 RETURNS TABLE(message_id uuid, conversation_id uuid, tenant_id uuid, user_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- (23/12/2026) Luna 2.9.2.5: primero los candidatos (los mismos filtros de siempre), después se quita
  -- lo privado (no va a la IA). En dos pasos para no evaluar la lista privada sobre toda la tabla.
  WITH cand AS MATERIALIZED (
    SELECT t.message_id, t.conversation_id, t.tenant_id, c.user_id, t.created_at
      FROM public.sales_ai_training_logs t
      JOIN public.hermes_sombra_config c ON c.tenant_id = t.tenant_id AND c.activo
     WHERE t.message_id IS NOT NULL AND t.conversation_id IS NOT NULL
       AND t.created_at >= GREATEST(c.desde, now() - interval '6 hours')
       AND t.created_at <= now() - interval '60 seconds'
       AND NOT (COALESCE(t.metadata, '{}'::jsonb) ? 'sombra')
       AND COALESCE((t.metadata -> 'sombra_error' ->> 'n')::int, 0) < 2
       AND NOT EXISTS (SELECT 1 FROM public.sales_ai_training_logs t2
                        WHERE t2.conversation_id = t.conversation_id AND t2.id <> t.id
                          AND t2.created_at > t.created_at AND t2.created_at <= t.created_at + interval '3 minutes')
  )
  SELECT x.message_id, x.conversation_id, x.tenant_id, x.user_id
    FROM cand x
   WHERE NOT public._ia_conversacion_excluida(x.conversation_id)
   ORDER BY x.created_at
   LIMIT GREATEST(1, LEAST(p_limite, 10));
$function$;

CREATE OR REPLACE FUNCTION public.crm_clasificar_pendientes(p_limite integer DEFAULT 25, p_dias integer DEFAULT 7)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(jsonb_agg(x ORDER BY x->>'last_user_message_at'), '[]'::jsonb)
  FROM (
    SELECT jsonb_build_object(
      'id', c.id, 'tenant_id', c.tenant_id, 'platform', c.platform,
      'cliente', c.customer_name, 'etapa', c.etapa,
      'last_user_message_at', c.last_user_message_at,
      'mensajes', (
        SELECT jsonb_agg(jsonb_build_object(
                 'de', CASE WHEN m.sender_type = 'user' THEN 'cliente' ELSE 'tienda' END,
                 'cuando', to_char(COALESCE(m.enviado_en, m.created_at) AT TIME ZONE 'America/Santo_Domingo', 'DD/MM HH24:MI'),
                 'texto', left(COALESCE(NULLIF(m.message_text, ''), '[' || COALESCE(m.message_type, 'adjunto') || ']'), 500))
               ORDER BY COALESCE(m.enviado_en, m.created_at), m.created_at)
        FROM (SELECT * FROM public.sales_messages m
               WHERE m.conversation_id = c.id AND m.sender_type IN ('user', 'agent', 'assistant')
               ORDER BY COALESCE(m.enviado_en, m.created_at) DESC, m.created_at DESC LIMIT 12) m)
    ) x
    FROM public.sales_conversations c
    JOIN public.config_empresa ce ON ce.tenant_id = c.tenant_id AND ce.feat_clasificador_crm
    WHERE c.last_user_message_at > now() - make_interval(days => p_dias)
      AND c.last_user_message_at < now() - interval '2 minutes'
      AND (c.clasificado_at IS NULL OR c.clasificado_at < c.last_user_message_at)
      -- (23/12/2026) Luna 2.9.2.5: lo privado no va a la IA.
      AND NOT public._ia_conversacion_excluida(c.id)
    ORDER BY c.last_user_message_at DESC
    LIMIT p_limite
  ) q
$function$;

-- ── 5. Para crm-agente y zernio-webhook (service_role) ─────────────────────
-- Antes de cualquier IA: ¿está protegido? Si NO lo está y la capa está encendida, devuelve el historial
-- reciente para clasificar (si lo está, no se lee ni un texto).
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

-- Registro mínimo: SIN texto. Solo campos permitidos.
create or replace function public.luna_contexto_registrar(p_conversation_id uuid, p_message_id uuid, p_r jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v_tenant uuid;
begin
  select tenant_id into v_tenant from public.sales_conversations where id = p_conversation_id;
  if v_tenant is null or p_message_id is null then return; end if;
  insert into luna_prod.contexto (tenant_id, conversation_id, message_id, categoria, decision, confianza, senales, fuente, proteccion, motor, revision, version)
  values (v_tenant, p_conversation_id, p_message_id, left(coalesce(p_r->>'categoria', 'DESCONOCIDA'), 40),
    case when p_r->>'decision' in ('comercial', 'silencio', 'humano', 'protegido') then p_r->>'decision' else 'silencio' end,
    least(1, greatest(0, coalesce((p_r->>'confianza')::numeric, 0))),
    coalesce((select array_agg(left(s, 40)) from jsonb_array_elements_text(coalesce(p_r->'senales', '[]'::jsonb)) s where s ~ '^[a-z_:]+$'), '{}'),
    left(p_r->>'fuente', 30), left(p_r->>'proteccion', 30), left(p_r->>'motor', 20), left(p_r->>'revision', 40), left(p_r->>'version', 40))
  on conflict (message_id) do update set
    motor = coalesce(excluded.motor, luna_prod.contexto.motor),
    revision = coalesce(excluded.revision, luna_prod.contexto.revision);
end $$;

-- Usuario de la empresa activa (perfil o membresía).
create or replace function public._luna_es_miembro()
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and public.get_user_tenant() is not null and (
    exists (select 1 from public.profiles p where p.id = auth.uid() and p.tenant_id = public.get_user_tenant())
    or exists (select 1 from public.usuarios_empresas ue where ue.user_id = auth.uid() and ue.tenant_id = public.get_user_tenant()))
$$;
revoke all on function public._luna_es_miembro() from public, anon, authenticated;

-- ── 6. Pantallas: Sales Hub (cualquier usuario de la empresa) y Administrador de IA (dueño/administrador) ──
create or replace function public.luna_contacto_estado(p_conversation_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public._luna_es_miembro() then raise exception 'Sin permiso' using errcode = '42501'; end if;
  if not exists (select 1 from public.sales_conversations where id = p_conversation_id and tenant_id = public.get_user_tenant()) then
    raise exception 'Conversación de otra empresa' using errcode = '42501';
  end if;
  return public._luna_contacto_estado(p_conversation_id);
end $$;

-- Proteger lo puede cualquier usuario de la empresa; QUITAR una protección personal o interna, solo dueño/administrador.
create or replace function public.luna_contacto_cambiar(p_conversation_id uuid, p_modo text, p_horas int default null,
  p_motivo text default null, p_por_telefono boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare t uuid := public.get_user_tenant(); u uuid := auth.uid(); v_claves text[]; v_clave text; v_antes text; v_hasta timestamptz;
        v_admin boolean;
begin
  if not public._luna_es_miembro() then raise exception 'Sin permiso' using errcode = '42501'; end if;
  if not exists (select 1 from public.sales_conversations where id = p_conversation_id and tenant_id = t) then
    raise exception 'Conversación de otra empresa' using errcode = '42501';
  end if;
  if p_modo not in ('automatico', 'cliente', 'solo_humano', 'personal', 'observacion', 'suplidor', 'interno', 'pausa') then
    raise exception 'Modo no válido: %', p_modo using errcode = '22023';
  end if;
  if p_modo = 'pausa' and p_horas is not null and p_horas not in (1, 6, 12, 24, 168) then
    raise exception 'Pausa: 1, 6, 12, 24 horas, 7 días o hasta reactivar' using errcode = '22023';
  end if;
  v_admin := exists (select 1 from public.profiles where id = u and tenant_id = t and role in ('owner', 'admin'))
          or exists (select 1 from public.usuarios_empresas where user_id = u and tenant_id = t and rol in ('owner', 'admin'));
  v_antes := public._ia_contacto_modo_manual(p_conversation_id);
  if v_antes in ('personal', 'interno') and p_modo not in ('personal', 'interno') and not v_admin then
    raise exception 'Solo el dueño o un administrador puede quitar una protección personal' using errcode = '42501';
  end if;
  if p_modo in ('automatico', 'cliente', 'suplidor') and not v_admin and v_antes is not null and v_antes <> 'cliente' then
    raise exception 'Solo el dueño o un administrador puede reactivar a Luna en este contacto' using errcode = '42501';
  end if;
  v_claves := public._ia_contacto_claves(p_conversation_id);
  v_clave := case when p_por_telefono and v_claves[1] like 'tel:%' then v_claves[1] else 'conv:' || p_conversation_id end;
  v_hasta := case when p_modo = 'pausa' and p_horas is not null then now() + make_interval(hours => p_horas) end;
  if p_modo = 'automatico' then
    -- Reactivar quita el modo por teléfono Y por conversación (que no quede uno escondido).
    delete from luna_prod.contacto_modo where tenant_id = t and clave = any (v_claves);
  else
    insert into luna_prod.contacto_modo (tenant_id, clave, modo, pausa_hasta, motivo, conversation_id, cambiado_por, cambiado_en)
    values (t, v_clave, p_modo, v_hasta, left(nullif(btrim(p_motivo), ''), 200), p_conversation_id, u, now())
    on conflict (tenant_id, clave) do update set modo = excluded.modo, pausa_hasta = excluded.pausa_hasta, motivo = excluded.motivo,
      conversation_id = excluded.conversation_id, cambiado_por = excluded.cambiado_por, cambiado_en = excluded.cambiado_en;
  end if;
  insert into luna_prod.contacto_modo_historial (tenant_id, clave, de, a, pausa_hasta, motivo, conversation_id, por)
  values (t, v_clave, coalesce(v_antes, 'automatico'), p_modo, v_hasta, left(nullif(btrim(p_motivo), ''), 200), p_conversation_id, u);
  return public._luna_contacto_estado(p_conversation_id) || jsonb_build_object('ok', true,
    'sigue_en_lista_privada', p_modo in ('automatico', 'cliente') and public._ia_conversacion_excluida(p_conversation_id));
end $$;

create or replace function public.luna_retro_registrar(p_conversation_id uuid, p_tipo text, p_decision_id uuid default null, p_nota text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare t uuid := public._luna_motor_admin(); v_id uuid;
begin
  if not exists (select 1 from public.sales_conversations where id = p_conversation_id and tenant_id = t) then
    raise exception 'Conversación de otra empresa' using errcode = '42501';
  end if;
  insert into luna_prod.retro (tenant_id, conversation_id, decision_id, tipo, nota, por)
  values (t, p_conversation_id, p_decision_id, p_tipo, left(nullif(btrim(p_nota), ''), 300), auth.uid()) returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'estado', 'pendiente_validacion');
end $$;

create or replace function public.luna_privacidad_panel(p_buscar text default null, p_dias int default 7)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare t uuid := public._luna_motor_admin(); v_desde timestamptz := now() - make_interval(days => least(greatest(coalesce(p_dias, 7), 1), 60));
        q text := nullif(btrim(coalesce(p_buscar, '')), ''); qd text;
begin
  qd := nullif(regexp_replace(coalesce(q, ''), '\D', '', 'g'), '');
  return jsonb_build_object(
    'contexto_activo', coalesce((select contexto_activo from luna_prod.config where tenant_id = t), false),
    'indicadores', (select jsonb_build_object(
        'protegidos', (select count(*) from luna_prod.contacto_modo where tenant_id = t and modo in ('personal', 'interno')),
        'atencion_humana', (select count(*) from luna_prod.contacto_modo where tenant_id = t and modo in ('solo_humano', 'suplidor')),
        'observacion', (select count(*) from luna_prod.contacto_modo where tenant_id = t and modo = 'observacion'),
        'pausados', (select count(*) from luna_prod.contacto_modo where tenant_id = t and modo = 'pausa' and (pausa_hasta is null or pausa_hasta > now())),
        'lista_privada', (select count(*) from public.ia_contactos_excluidos where tenant_id = t) + (select count(*) from public.omni_chats_excluidos where tenant_id = t),
        'personales_omitidas', count(*) filter (where decision = 'silencio' and categoria in ('PERSONAL', 'FAMILIAR', 'AMISTAD', 'SALUD_PERSONAL', 'GESTION_PRIVADA')),
        'protegidas_omitidas', count(*) filter (where decision = 'protegido'),
        'comerciales', count(*) filter (where decision = 'comercial'),
        'ambiguas', count(*) filter (where categoria in ('AMBIGUA', 'DESCONOCIDA') and decision <> 'comercial'),
        'confusiones', count(*) filter (where categoria = 'CONFUSION'),
        'a_una_persona', count(*) filter (where decision = 'humano'),
        'frenadas_antes_de_enviar', count(*) filter (where revision is not null),
        'falsos_positivos_reportados', (select count(*) from luna_prod.retro where tenant_id = t and tipo = 'si_era_comercial' and creado_en >= v_desde),
        'retro_pendiente', (select count(*) from luna_prod.retro where tenant_id = t and estado = 'pendiente_validacion'))
      from luna_prod.contexto where tenant_id = t and creado_en >= v_desde),
    'por_categoria', (select coalesce(jsonb_object_agg(categoria, n), '{}'::jsonb) from (
        select categoria, count(*) n from luna_prod.contexto where tenant_id = t and creado_en >= v_desde group by categoria) x),
    'frenos', (select coalesce(jsonb_object_agg(revision, n), '{}'::jsonb) from (
        select revision, count(*) n from luna_prod.contexto where tenant_id = t and creado_en >= v_desde and revision is not null group by revision) x),
    'contactos', (select coalesce(jsonb_agg(x order by x.cambiado_en desc), '[]'::jsonb) from (
        select m.clave, m.modo, m.pausa_hasta, m.motivo, m.cambiado_en, m.conversation_id,
               (select coalesce(nullif(p.full_name, ''), p.email) from public.profiles p where p.id = m.cambiado_por) cambiado_por,
               c.customer_name nombre, c.customer_phone telefono, c.platform canal
          from luna_prod.contacto_modo m left join public.sales_conversations c on c.id = m.conversation_id
         where m.tenant_id = t and (m.modo <> 'pausa' or m.pausa_hasta is null or m.pausa_hasta > now() - interval '1 day')
         order by m.cambiado_en desc limit 200) x),
    'pausas_por_vencer', (select count(*) from luna_prod.contacto_modo where tenant_id = t and modo = 'pausa' and pausa_hasta between now() and now() + interval '24 hours'),
    'resultados', case when q is null then '[]'::jsonb else (select coalesce(jsonb_agg(r order by r.ultimo desc nulls last), '[]'::jsonb) from (
        select c.id conversation_id, c.customer_name nombre, c.customer_phone telefono, c.platform canal, c.last_user_message_at ultimo,
               public._luna_contacto_estado(c.id)->>'modo' modo, public._luna_contacto_estado(c.id)->>'fuente' fuente
          from public.sales_conversations c
         where c.tenant_id = t
           and (c.customer_name ilike '%' || q || '%'
                or (qd is not null and length(qd) >= 4 and (regexp_replace(coalesce(c.customer_phone, ''), '\D', '', 'g') like '%' || qd || '%'
                                                           or coalesce(c.customer_external_id, '') like '%' || qd || '%')))
         order by c.last_user_message_at desc nulls last limit 25) r) end,
    'historial', (select coalesce(jsonb_agg(h order by h.creado_en desc), '[]'::jsonb) from (
        select x.de, x.a, x.pausa_hasta, x.creado_en, c.customer_name nombre,
               (select coalesce(nullif(p.full_name, ''), p.email) from public.profiles p where p.id = x.por) por
          from luna_prod.contacto_modo_historial x left join public.sales_conversations c on c.id = x.conversation_id
         where x.tenant_id = t order by x.creado_en desc limit 30) h),
    'retro', (select coalesce(jsonb_object_agg(tipo, n), '{}'::jsonb) from (
        select tipo, count(*) n from luna_prod.retro where tenant_id = t and estado = 'pendiente_validacion' group by tipo) x),
    'costo_clasificacion_usd', 0
  );
end $$;

-- ── 7. Auditoría diaria: conteos (sin textos) dentro del MISMO correo ──
create or replace function luna_privada.resumen_2925_html(dia date) returns text
language plpgsql stable set search_path = '' as $f$
declare e constant uuid := '00000000-0000-0000-0000-000000000001'; r record; v_frenos text; v_retro text;
begin
  if to_regclass('luna_prod.contexto') is null then return null; end if;
  select count(*) total,
         count(*) filter (where decision = 'comercial') comerciales,
         count(*) filter (where decision = 'protegido') protegidas,
         count(*) filter (where decision = 'silencio' and categoria in ('PERSONAL', 'FAMILIAR', 'AMISTAD', 'SALUD_PERSONAL', 'GESTION_PRIVADA')) personales,
         count(*) filter (where categoria in ('AMBIGUA', 'DESCONOCIDA') and decision <> 'comercial') ambiguas,
         count(*) filter (where categoria = 'CONFUSION') confusiones,
         count(*) filter (where decision = 'humano') humano,
         count(*) filter (where motor = 'nuevo') nuevo, count(*) filter (where motor in ('anterior', 'sombra')) anterior
    into r from luna_prod.contexto where tenant_id = e and (creado_en at time zone 'America/Santo_Domingo')::date = dia;
  select string_agg(revision || ' ' || n, ' · ') into v_frenos from (select revision, count(*) n from luna_prod.contexto
    where tenant_id = e and revision is not null and (creado_en at time zone 'America/Santo_Domingo')::date = dia group by revision) x;
  select string_agg(tipo || ' ' || n, ' · ') into v_retro from (select tipo, count(*) n from luna_prod.retro
    where tenant_id = e and (creado_en at time zone 'America/Santo_Domingo')::date = dia group by tipo) x;
  return format('<h3>Privacidad y contexto (2.9.2.5)</h3>
    <p>%s mensajes revisados antes del motor · %s comerciales · %s de contactos protegidos (sin IA) · %s personales omitidos · %s ambiguos en silencio · %s desconciertos · %s pasados a una persona.</p>
    <p>Motor que atendió lo comercial: nuevo %s · anterior %s. Frenados antes de enviar: %s. Correcciones del administrador: %s.</p>
    <p>Contactos protegidos hoy: %s personales o internos · %s en atención humana · %s en pausa · %s en observación. Clasificación sin costo de IA.</p>',
    r.total, r.comerciales, r.protegidas, r.personales, r.ambiguas, r.confusiones, r.humano, r.nuevo, r.anterior,
    coalesce(v_frenos, 'ninguno'), coalesce(v_retro, 'ninguna'),
    (select count(*) from luna_prod.contacto_modo where tenant_id = e and modo in ('personal', 'interno')),
    (select count(*) from luna_prod.contacto_modo where tenant_id = e and modo in ('solo_humano', 'suplidor')),
    (select count(*) from luna_prod.contacto_modo where tenant_id = e and modo = 'pausa' and (pausa_hasta is null or pausa_hasta > now())),
    (select count(*) from luna_prod.contacto_modo where tenant_id = e and modo = 'observacion'));
end $f$;
revoke all on function luna_privada.resumen_2925_html(date) from public;
-- El resumen 2.9.2.4 (ya dentro del correo de las 8:00) añade al final la sección 2.9.2.5.
CREATE OR REPLACE FUNCTION luna_privada.resumen_2924_html(dia date)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare r jsonb; e constant uuid := '00000000-0000-0000-0000-000000000001';
begin
  if to_regprocedure('public.luna_prod_resumen_dia(uuid,date)') is null then return null; end if;
  r := public.luna_prod_resumen_dia(e, dia);
  if r is null or r->>'motor' is null then return null; end if;
  return format('<h3>Motor comercial 2.9.2.4 (GPT-6 Luna)</h3>
    <p>Estado al enviar: <b>%s</b>%s · Versiones del día: %s.</p>
    <p><b>Decisiones</b>: %s del motor nuevo · %s en sombra (sin enviar) · %s mensajes enviados · %s conversaciones atendidas por el nuevo.</p>
    <p><b>Acciones del nuevo</b>: %s.</p>
    <p><b>Supervisor</b>: %s propuestas bloqueadas o sustituidas · <b>Errores</b>: %s · <b>Búsquedas</b>: %s · <b>Fotos</b>: %s.</p>
    <p><b>Intervenciones</b>: %s avisos a la tienda · %s derivaciones sin aviso nuevo (mismo caso ya avisado) · %s turnos con compromisos.</p>
    <p><b>Comparación con el anterior</b> (sombra): %s decisiones distintas.</p>
    <p><b>Aprendizaje para 3.1</b> (pendiente de revisión, nada se aplica solo): %s.</p>
    <p><b>Consumo</b>: %s.</p>
    <p><b>Eventos</b>: %s.</p>',
    r->>'motor', case when r->>'motor' = 'controlado' then ' al ' || (r->>'porcentaje') || ' %' else '' end,
    replace(replace(replace(coalesce(nullif((select string_agg(v, ', ') from jsonb_array_elements_text(r->'versiones') v), ''), '—'), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'),
    coalesce(r->'por_modo'->>'nuevo', '0'), coalesce(r->'por_modo'->>'sombra', '0'), r->>'enviadas', r->>'conversaciones',
    coalesce(nullif((select string_agg(k || ' ' || v, ' · ') from jsonb_each_text(r->'por_accion') x(k, v)), ''), 'ninguna'),
    r->>'bloqueadas', r->>'errores', r->>'busquedas',
    coalesce(nullif((select string_agg(k || ' ' || v, ' · ') from jsonb_each_text(r->'fotos') x(k, v)), ''), 'ninguna'),
    r->>'avisos', r->>'derivaciones_sin_aviso_nuevo', r->>'compromisos_recuperados', r->>'diferencias_con_anterior',
    coalesce(nullif((select string_agg(k || ' ' || v, ' · ') from jsonb_each_text(r->'aprendizaje') x(k, v)), ''), 'nada'),
    coalesce(nullif((select string_agg(k || ': ' || (v->>'llamadas') || ' llamadas, US$' || (v->>'usd'), ' · ') from jsonb_each(r->'consumo') x(k, v)), ''), 'sin consumo'),
    replace(replace(replace(coalesce(nullif((select string_agg((v->>'tipo') || coalesce(' → ' || (v->>'a'), '') || coalesce(' (' || (v->>'motivo') || ')', ''), ' · ') from jsonb_array_elements(r->'eventos') v), ''), 'ninguno'), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'))
    -- (23/12/2026) Luna 2.9.2.5: conteos de privacidad en el mismo correo.
    || coalesce(luna_privada.resumen_2925_html(dia), '');
end $function$;
revoke all on function luna_privada.resumen_2924_html(date) from public;

-- ── 8. Permisos ─────────────────────────────────────────────────────────────
revoke all on function public._ia_contacto_claves(uuid), public._ia_contacto_modo_manual(uuid), public._luna_contacto_estado(uuid),
  public.luna_contexto_previo(uuid, uuid), public.luna_contexto_registrar(uuid, uuid, jsonb),
  public.luna_contacto_estado(uuid), public.luna_contacto_cambiar(uuid, text, int, text, boolean),
  public.luna_retro_registrar(uuid, text, uuid, text), public.luna_privacidad_panel(text, int)
  from public, anon, authenticated;
grant execute on function public._ia_contacto_claves(uuid), public._ia_contacto_modo_manual(uuid), public._luna_contacto_estado(uuid),
  public.luna_contexto_previo(uuid, uuid), public.luna_contexto_registrar(uuid, uuid, jsonb) to service_role;
grant execute on function public.luna_contacto_estado(uuid), public.luna_contacto_cambiar(uuid, text, int, text, boolean),
  public.luna_retro_registrar(uuid, text, uuid, text), public.luna_privacidad_panel(text, int) to authenticated;

SELECT public.registrar_migracion('luna_2925_privacidad.sql');
