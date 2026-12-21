-- ============================================================================
-- Luna 2.9.2.4 — motor comercial nuevo (GPT-6 Luna + orquestador 2.9.2.3-D) en PRODUCCIÓN
-- con despliegue controlado y reversible. Solo Repuestos Morla queda habilitada, y ARRANCA
-- en «anterior»: instalar esto no cambia lo que reciben los clientes.
--
--   luna_prod.config          selector por empresa: anterior | sombra | controlado (porcentaje) | activo
--   luna_prod.conversaciones  asignación ESTABLE por conversación + memoria comercial persistente
--                             (estado del orquestador) + candado para que dos procesos no atiendan a la vez
--   luna_prod.decisiones      cada decisión del motor nuevo (enviada o en sombra) con su evidencia
--   luna_prod.avisos          un aviso por intervención y evento (índice único: nunca duplicado)
--   luna_prod.consumo         gasto por día y empresa (tope diario → reversión automática)
--   luna_prod.eventos         cambios de motor, reversiones (manuales y automáticas), pruebas de reversión
--   luna_prod.aprendizaje     oportunidades para la etapa 3.1 (pendiente_revision; nada se aprende solo)
--
-- Las tablas no tienen permisos para anon/authenticated (RLS activo y sin políticas): todo pasa por
-- funciones SECURITY DEFINER. Las del motor son solo para service_role (crm-agente); las del panel
-- exigen dueño/administrador de la empresa activa (get_user_tenant()).
-- Reversión inmediata: luna_motor_regresar() (botón del Administrador de IA) o
-- luna_prod_revertir(tenant, motivo, true) — vuelve TODO al motor anterior sin borrar memoria ni mensajes.
-- Desinstalar: sql/luna_2924_produccion_revertir.sql (conserva los datos).
-- ============================================================================

create schema if not exists luna_prod;
revoke all on schema luna_prod from public;
grant usage on schema luna_prod to service_role;

create table if not exists luna_prod.config (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  motor text not null default 'anterior' check (motor in ('anterior', 'sombra', 'controlado', 'activo')),
  porcentaje int not null default 0 check (porcentaje between 0 and 100),
  canales text[] not null default array['whatsapp']::text[],
  tope_usd_dia numeric(10,4) not null default 3.00 check (tope_usd_dia > 0 and tope_usd_dia <= 50),
  max_errores_30min int not null default 3 check (max_errores_30min between 1 and 50),
  ventana_agrupar_s int not null default 20 check (ventana_agrupar_s between 5 and 60), -- mensajes seguidos del cliente se atienden juntos
  actualizado_por uuid,
  actualizado_en timestamptz not null default now(),
  motivo text,
  check (motor <> 'controlado' or porcentaje between 1 and 100)
);

create table if not exists luna_prod.eventos (
  id bigserial primary key,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  tipo text not null check (tipo in ('cambio', 'reversion_manual', 'reversion_automatica', 'error', 'prueba_reversion', 'instalacion')),
  de text, a text, porcentaje int, motivo text, detalle jsonb, por uuid,
  creado_en timestamptz not null default now()
);
create index if not exists luna_prod_eventos_tenant on luna_prod.eventos (tenant_id, creado_en desc);

create table if not exists luna_prod.conversaciones (
  conversation_id uuid primary key references public.sales_conversations(id) on delete cascade,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  asignado text check (asignado in ('anterior', 'nuevo')),
  asignado_en timestamptz,
  bucket int check (bucket between 0 and 99),
  estado jsonb,          -- memoria del motor nuevo (lo que de verdad se le dijo al cliente)
  estado_sombra jsonb,   -- memoria de la sombra (propuestas NO enviadas): nunca se mezcla con la real
  estado_pendiente jsonb, -- memoria del turno cuyo mensaje todavía no salió (se confirma al enviarse)
  pendiente_decision uuid,
  version_motor text,
  bloqueo_hasta timestamptz,
  bloqueo_msg uuid,
  ultima_actividad timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);
alter table luna_prod.conversaciones add column if not exists estado_sombra jsonb;
alter table luna_prod.conversaciones add column if not exists estado_pendiente jsonb;
alter table luna_prod.conversaciones add column if not exists pendiente_decision uuid;
create index if not exists luna_prod_conv_tenant on luna_prod.conversaciones (tenant_id, ultima_actividad desc);

create table if not exists luna_prod.decisiones (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  conversation_id uuid not null,
  message_id uuid not null,
  modo text not null check (modo in ('nuevo', 'sombra')),
  version text,
  accion text,
  texto text,
  enviado boolean not null default false,
  enviado_message_id uuid,
  envio_error text,
  motivo text,
  resumen_interno text,
  intencion text,
  supervisor jsonb,
  herramientas jsonb,
  busquedas jsonb,
  fotos jsonb,
  intervencion jsonb,
  aviso jsonb,
  correcciones jsonb,
  compromisos jsonb,
  motor_anterior jsonb,
  tokens jsonb,
  costo_usd numeric(12,7) not null default 0,
  ms int,
  error text,
  creado_en timestamptz not null default now(),
  unique (message_id, modo)
);
create index if not exists luna_prod_dec_tenant on luna_prod.decisiones (tenant_id, creado_en desc);
create index if not exists luna_prod_dec_conv on luna_prod.decisiones (conversation_id, creado_en desc);

create table if not exists luna_prod.avisos (
  tenant_id uuid not null,
  conversation_id uuid not null,
  aviso_id text not null,
  intervencion text,
  evento text,
  decision_id uuid,
  creado_en timestamptz not null default now(),
  primary key (tenant_id, conversation_id, aviso_id)
);

create table if not exists luna_prod.consumo (
  dia date not null,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  modo text not null default 'nuevo' check (modo in ('nuevo', 'sombra')),
  llamadas int not null default 0,
  usd numeric(12,7) not null default 0,
  tokens_entrada bigint not null default 0,
  tokens_salida bigint not null default 0,
  primary key (dia, tenant_id, modo)
);

create table if not exists luna_prod.aprendizaje (
  id bigserial primary key,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  conversation_id uuid,
  message_id uuid,
  tipo text not null check (tipo in ('modelo_desconocido', 'pieza_no_identificada', 'sinonimo_desconocido', 'foto_no_reconocida',
    'compatibilidad_pendiente', 'producto_no_encontrado', 'correccion_vendedor', 'derivacion_evitable', 'conocimiento_vendedor')),
  detalle jsonb,
  estado text not null default 'pendiente_revision' check (estado in ('pendiente_revision', 'aceptado', 'rechazado')),
  creado_en timestamptz not null default now(),
  unique (message_id, tipo)
);

alter table luna_prod.config enable row level security;
alter table luna_prod.eventos enable row level security;
alter table luna_prod.conversaciones enable row level security;
alter table luna_prod.decisiones enable row level security;
alter table luna_prod.avisos enable row level security;
alter table luna_prod.consumo enable row level security;
alter table luna_prod.aprendizaje enable row level security;
revoke all on all tables in schema luna_prod from public, anon, authenticated;
revoke all on all sequences in schema luna_prod from public, anon, authenticated;

-- Morla: la única habilitada. Arranca en «anterior» (no cambia nada para los clientes).
insert into luna_prod.config (tenant_id, motor, porcentaje, motivo)
values ('00000000-0000-0000-0000-000000000001', 'anterior', 0, '2.9.2.4: empresa habilitada; motor anterior hasta activar')
on conflict (tenant_id) do nothing;
insert into luna_prod.eventos (tenant_id, tipo, a, motivo)
select '00000000-0000-0000-0000-000000000001', 'instalacion', 'anterior', 'migración 2.9.2.4 instalada'
where not exists (select 1 from luna_prod.eventos where tenant_id = '00000000-0000-0000-0000-000000000001' and tipo = 'instalacion');

-- ── ¿Qué motor atiende ESTA conversación? (estable por conversación) ──────────
-- anterior → nada cambia. sombra → el anterior contesta y el nuevo propone sin enviar (todas).
-- controlado → «nuevo» si el balde estable de la conversación (0-99) < porcentaje; la asignación se
--   conserva mientras la conversación tenga actividad en las últimas 12 h (no cambia de motor a mitad).
--   Las no elegidas van al anterior SIN sombra (no se paga una propuesta que nadie compara).
-- activo → nuevo para todas (de los canales habilitados).
create or replace function public.luna_prod_motor_para(p_conversation_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_conv record; v_cfg luna_prod.config%rowtype; v_fila luna_prod.conversaciones%rowtype; v_bucket int; v_asig text; v_motor text;
begin
  select id, tenant_id, platform into v_conv from public.sales_conversations where id = p_conversation_id;
  if not found then return jsonb_build_object('motor', 'anterior', 'motivo', 'conversación no existe'); end if;
  select * into v_cfg from luna_prod.config where tenant_id = v_conv.tenant_id;
  if not found or v_cfg.motor = 'anterior' then return jsonb_build_object('motor', 'anterior', 'motivo', 'empresa en motor anterior'); end if;
  if not (v_conv.platform = any (v_cfg.canales)) then return jsonb_build_object('motor', 'anterior', 'motivo', 'canal ' || v_conv.platform || ' sin motor nuevo'); end if;
  v_bucket := ((hashtext(p_conversation_id::text)::bigint % 100) + 100) % 100;
  select * into v_fila from luna_prod.conversaciones where conversation_id = p_conversation_id for update;
  if v_cfg.motor = 'sombra' then v_asig := 'anterior';
  elsif v_cfg.motor = 'activo' then v_asig := 'nuevo';
  elsif v_fila.asignado is not null and v_fila.ultima_actividad > now() - interval '12 hours'
        and (v_fila.asignado = 'anterior' or v_cfg.porcentaje > 0) then v_asig := v_fila.asignado;
  else v_asig := case when v_bucket < v_cfg.porcentaje then 'nuevo' else 'anterior' end;
  end if;
  insert into luna_prod.conversaciones (conversation_id, tenant_id, asignado, asignado_en, bucket, ultima_actividad)
  values (p_conversation_id, v_conv.tenant_id, v_asig, now(), v_bucket, now())
  on conflict (conversation_id) do update set
    asignado_en = case when luna_prod.conversaciones.asignado is distinct from excluded.asignado then now() else luna_prod.conversaciones.asignado_en end,
    asignado = excluded.asignado, bucket = excluded.bucket, ultima_actividad = now(), actualizado_en = now();
  v_motor := case when v_asig = 'nuevo' then 'nuevo' when v_cfg.motor = 'sombra' then 'sombra' else 'anterior' end;
  return jsonb_build_object('motor', v_motor, 'modo_empresa', v_cfg.motor, 'porcentaje', v_cfg.porcentaje, 'bucket', v_bucket,
    'tenant_id', v_conv.tenant_id, 'tope_usd_dia', v_cfg.tope_usd_dia, 'ventana_agrupar_s', v_cfg.ventana_agrupar_s);
end $$;

-- ── Candado por conversación (dos procesos nunca atienden a la vez) + memoria persistente ──
create or replace function public.luna_prod_tomar(p_conversation_id uuid, p_message_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_estado jsonb; v_sombra jsonb; v_ok boolean;
begin
  update luna_prod.conversaciones set bloqueo_hasta = now() + interval '150 seconds', bloqueo_msg = p_message_id, actualizado_en = now()
   where conversation_id = p_conversation_id and (bloqueo_hasta is null or bloqueo_hasta < now() or bloqueo_msg = p_message_id)
  returning estado, estado_sombra into v_estado, v_sombra;
  v_ok := found;
  return jsonb_build_object('ok', v_ok, 'estado', v_estado, 'estado_sombra', v_sombra);
end $$;

-- Guarda la decisión, el consumo y el aprendizaje. La MEMORIA:
--   sombra                  → estado_sombra (nunca se mezcla con la real); se libera el candado.
--   nuevo con texto a enviar → queda PENDIENTE (estado_pendiente) y el candado sigue tomado hasta
--                              luna_prod_marcar_envio: solo si el mensaje salió pasa a ser la memoria.
--   nuevo sin texto / error  → se guarda (o no se toca si p_estado es null) y se libera el candado.
-- Si otro proceso tomó la conversación mientras tanto (turno demasiado largo) no se toca la memoria y
-- se responde sin_candado: crm-agente NO envía. El aviso NO se registra aquí (solo se informa si sería
-- nuevo): se registra en luna_prod_marcar_envio después de que el aviso de verdad salió.
create or replace function public.luna_prod_guardar(p_conversation_id uuid, p_message_id uuid, p_estado jsonb, p_decision jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_tenant uuid; v_dueno boolean; v_id uuid; v_aviso_nuevo boolean := false; v_modo text := coalesce(p_decision->>'modo', 'nuevo');
  v_aviso text := nullif(p_decision->'aviso'->>'id', ''); a jsonb;
  v_envia boolean := coalesce(p_decision->>'modo', 'nuevo') = 'nuevo' and nullif(p_decision->>'texto', '') is not null and p_decision->>'error' is null;
begin
  select tenant_id, coalesce(bloqueo_msg = p_message_id, false) into v_tenant, v_dueno from luna_prod.conversaciones where conversation_id = p_conversation_id for update;
  if v_tenant is null then raise exception 'conversación sin asignación de motor'; end if;
  if v_modo not in ('nuevo', 'sombra') then raise exception 'modo inválido'; end if;
  insert into luna_prod.decisiones (tenant_id, conversation_id, message_id, modo, version, accion, texto, motivo, resumen_interno, intencion,
    supervisor, herramientas, busquedas, fotos, intervencion, aviso, correcciones, compromisos, motor_anterior, tokens, costo_usd, ms, error, envio_error)
  values (v_tenant, p_conversation_id, p_message_id, v_modo, p_decision->>'version', p_decision->>'accion', left(p_decision->>'texto', 2000),
    left(p_decision->>'motivo', 500), left(p_decision->>'resumen_interno', 1200), p_decision->>'intencion', p_decision->'supervisor', p_decision->'herramientas',
    p_decision->'busquedas', p_decision->'fotos', p_decision->'intervencion', p_decision->'aviso', p_decision->'correcciones', p_decision->'compromisos',
    p_decision->'motor_anterior', p_decision->'tokens', coalesce((p_decision->>'costo_usd')::numeric, 0), (p_decision->>'ms')::int, left(p_decision->>'error', 500),
    case when not v_dueno then 'otro proceso tomó la conversación: no se envía' end)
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
end $$;

-- Resultado del envío (y del aviso a la tienda). Salió → la memoria pendiente pasa a ser la memoria;
-- no salió (frenado o falló) → se descarta. El aviso solo cuenta si de verdad se mandó.
drop function if exists public.luna_prod_marcar_envio(uuid, boolean, uuid, text);
create or replace function public.luna_prod_marcar_envio(p_decision_id uuid, p_enviado boolean, p_message_id uuid, p_error text, p_avisado boolean default false)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare d luna_prod.decisiones%rowtype; v_mem boolean := false; v_aviso boolean := false;
begin
  update luna_prod.decisiones set enviado = coalesce(p_enviado, false), enviado_message_id = p_message_id, envio_error = coalesce(left(p_error, 300), envio_error)
   where id = p_decision_id returning * into d;
  if not found then return jsonb_build_object('ok', false, 'motivo', 'decisión no existe'); end if;
  if coalesce(p_avisado, false) and d.modo = 'nuevo' and nullif(d.aviso->>'id', '') is not null then
    insert into luna_prod.avisos (tenant_id, conversation_id, aviso_id, intervencion, evento, decision_id)
    values (d.tenant_id, d.conversation_id, d.aviso->>'id', d.aviso->>'intervencion', d.aviso->>'evento', d.id) on conflict do nothing;
    v_aviso := found;
  end if;
  update luna_prod.conversaciones set estado = case when p_enviado then coalesce(estado_pendiente, estado) else estado end,
    estado_pendiente = null, pendiente_decision = null,
    bloqueo_hasta = case when bloqueo_msg = d.message_id then null else bloqueo_hasta end,
    bloqueo_msg = case when bloqueo_msg = d.message_id then null else bloqueo_msg end, ultima_actividad = now(), actualizado_en = now()
   where conversation_id = d.conversation_id and pendiente_decision = d.id;
  v_mem := found and coalesce(p_enviado, false);
  return jsonb_build_object('ok', true, 'memoria', v_mem, 'aviso_registrado', v_aviso);
end $$;

-- ── Inventario real en SOLO LECTURA (las mismas funciones que Ventas; sin costo ni margen) ──
create or replace function public.luna_prod_inventario(p_tenant uuid, p_op text, p jsonb default '{}'::jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid; r jsonb;
begin
  perform set_config('transaction_read_only', 'on', true);
  if current_setting('transaction_read_only') <> 'on' then raise exception 'no es solo lectura'; end if;
  if not exists (select 1 from luna_prod.config where tenant_id = p_tenant) then raise exception 'Empresa sin motor nuevo' using errcode = '42501'; end if;
  if p_op = 'solo_lectura' then return to_jsonb(current_setting('transaction_read_only')); end if;
  -- Identidad de lectura: el usuario Hermes de la empresa (fijo); si no resuelve, alguien que la tenga activa.
  -- No depende de qué empresa tenga abierta una persona en este momento.
  for v_uid in select x.user_id from (select h.user_id, 0 o from public.hermes_sombra_config h where h.tenant_id = p_tenant and h.activo
                                        union all select u.user_id, 1 from public.usuario_tenant_activo u where u.tenant_id = p_tenant) x order by x.o, x.user_id loop
    perform set_config('request.jwt.claims', json_build_object('sub', v_uid)::text, true);
    perform set_config('request.jwt.claim.sub', v_uid::text, true);
    exit when public.get_user_tenant() is not distinct from p_tenant;
    v_uid := null;
  end loop;
  if v_uid is null then raise exception 'la identidad de lectura no resolvió la empresa'; end if;
  if p_op = 'buscar' then
    -- Sin costo ni margen, tampoco dentro de las presentaciones.
    select coalesce(jsonb_agg((to_jsonb(g) - 'costo' - 'margen_pct' - 'presentaciones') || jsonb_build_object('presentaciones',
        (select jsonb_agg(e - 'costo' - 'margen_pct') from jsonb_array_elements(case when jsonb_typeof(to_jsonb(g)->'presentaciones') = 'array' then to_jsonb(g)->'presentaciones' else '[]'::jsonb end) e))), '[]'::jsonb) into r
      from public.get_productos_paginados(least(coalesce((p->>'limite')::integer, 50), 100), 0, left(p->>'termino', 200), left(p->>'marca', 200), left(p->>'modelo', 200), coalesce((p->>'incluirCero')::boolean, true)) g;
  elsif p_op = 'presentaciones' then
    select coalesce(jsonb_agg(jsonb_build_object('producto_id', pr.producto_id, 'tipo', pr.tipo, 'cantidad', pr.cantidad, 'precio1', pr.precio1, 'afecta_ft', pr.afecta_ft)), '[]'::jsonb) into r
      from public.presentaciones pr join public.productos q on q.id = pr.producto_id where q.tenant_id = p_tenant and pr.producto_id in (select x::uuid from jsonb_array_elements_text(p->'ids') x);
  elsif p_op = 'equivalentes' then
    if not exists (select 1 from public.productos where id = (p->>'id')::uuid and tenant_id = p_tenant) then return '[]'::jsonb; end if;
    select coalesce(jsonb_agg(to_jsonb(g) - 'costo' - 'margen_pct'), '[]'::jsonb) into r from public.sugerir_equivalentes_disponibles((p->>'id')::uuid) g;
  elsif p_op = 'suplidor' then
    select coalesce(jsonb_agg(distinct q.codigo), '[]'::jsonb) into r from public.productos q join public.producto_suplidor_equivalencias e on e.producto_id = q.id and e.tenant_id = q.tenant_id
      join public.suplidores_locales s on s.id = e.suplidor_local_id and s.tenant_id = q.tenant_id
      where q.tenant_id = p_tenant and coalesce(q.activo, true) and q.codigo in (select jsonb_array_elements_text(p->'codigos')) and s.activo and e.disponible and e.existencia_suplidor >= 1 and e.actualizado_at > now() - interval '24 hours';
  elsif p_op = 'metadatos' then
    select jsonb_build_object('marcas', (select coalesce(jsonb_agg(nombre), '[]'::jsonb) from public.marcas where tenant_id = p_tenant), 'modelos', (select coalesce(jsonb_agg(nombre), '[]'::jsonb) from public.modelos where tenant_id = p_tenant),
      'tienda', (select jsonb_build_object('nombre', nombre, 'direccion1', direccion1, 'crm_agente_info', crm_agente_info, 'horario', crm_agente_horario) from public.config_empresa where tenant_id = p_tenant)) into r;
  else raise exception 'operación no permitida'; end if;
  return r;
end $$;

-- ── Reversión (manual o automática): todo vuelve al anterior; no se borra memoria ni mensajes ──
create or replace function public.luna_prod_revertir(p_tenant uuid, p_motivo text, p_automatico boolean default false, p_detalle jsonb default null, p_por uuid default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_antes text; v_pct int;
begin
  select motor, porcentaje into v_antes, v_pct from luna_prod.config where tenant_id = p_tenant for update;
  if not found then return jsonb_build_object('ok', false, 'motivo', 'empresa sin motor nuevo'); end if;
  if v_antes = 'anterior' then return jsonb_build_object('ok', true, 'cambio', false, 'motor', 'anterior'); end if;
  update luna_prod.config set motor = 'anterior', porcentaje = 0, actualizado_en = now(), actualizado_por = p_por, motivo = left(p_motivo, 300) where tenant_id = p_tenant;
  update luna_prod.conversaciones set asignado = null, asignado_en = now() where tenant_id = p_tenant and asignado is not null;
  insert into luna_prod.eventos (tenant_id, tipo, de, a, porcentaje, motivo, detalle, por)
  values (p_tenant, case when p_automatico then 'reversion_automatica' else 'reversion_manual' end, v_antes, 'anterior', v_pct, left(p_motivo, 300), p_detalle, p_por);
  return jsonb_build_object('ok', true, 'cambio', true, 'de', v_antes, 'motor', 'anterior');
end $$;

-- Salud del motor nuevo: errores de proceso en 30 min o gasto del día sobre el tope → reversión automática.
create or replace function public.luna_prod_salud(p_tenant uuid)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_cfg luna_prod.config%rowtype; v_err int; v_usd numeric; v_dup int; r jsonb;
begin
  select * into v_cfg from luna_prod.config where tenant_id = p_tenant;
  if not found or v_cfg.motor = 'anterior' then return jsonb_build_object('ok', true, 'motor', coalesce(v_cfg.motor, 'anterior')); end if;
  select count(*) into v_err from luna_prod.decisiones where tenant_id = p_tenant and modo = 'nuevo' and error is not null and creado_en > now() - interval '30 minutes';
  select coalesce(sum(usd), 0) into v_usd from luna_prod.consumo where tenant_id = p_tenant and dia = (now() at time zone 'America/Santo_Domingo')::date;
  -- Mensajes del agente repetidos (mismo texto, misma conversación, menos de 2 min): señal de duplicado.
  select count(*) into v_dup from (select m.conversation_id, m.message_text from public.sales_messages m
     where m.tenant_id = p_tenant and m.sender_type = 'agent' and m.raw_data->>'motor' = 'luna-2924' and m.created_at > now() - interval '30 minutes'
     group by m.conversation_id, m.message_text, date_trunc('minute', m.created_at) having count(*) > 1) x;
  if v_err >= v_cfg.max_errores_30min then r := public.luna_prod_revertir(p_tenant, v_err || ' errores de proceso en 30 minutos', true, jsonb_build_object('errores', v_err));
  elsif v_usd > v_cfg.tope_usd_dia then r := public.luna_prod_revertir(p_tenant, 'gasto del día US$' || round(v_usd, 4) || ' sobre el tope US$' || v_cfg.tope_usd_dia, true, jsonb_build_object('usd', v_usd));
  elsif v_dup > 0 then r := public.luna_prod_revertir(p_tenant, 'mensajes duplicados del motor nuevo', true, jsonb_build_object('duplicados', v_dup));
  end if;
  return jsonb_build_object('ok', r is null, 'errores_30min', v_err, 'usd_hoy', v_usd, 'duplicados', v_dup, 'reversion', r);
end $$;

-- Cambio de motor por servicio (scripts de despliegue). Mismas reglas que el panel.
create or replace function public.luna_prod_cambiar(p_tenant uuid, p_motor text, p_porcentaje int default null, p_motivo text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_antes luna_prod.config%rowtype; v_pct int;
begin
  select * into v_antes from luna_prod.config where tenant_id = p_tenant for update;
  if not found then raise exception 'Esta empresa no tiene habilitado el motor nuevo' using errcode = '42501'; end if;
  if p_motor not in ('anterior', 'sombra', 'controlado', 'activo') then raise exception 'Motor inválido'; end if;
  if p_motor = 'anterior' then return public.luna_prod_revertir(p_tenant, coalesce(p_motivo, 'regreso al motor anterior'), false); end if;
  if p_motor in ('controlado', 'activo') and not exists (select 1 from luna_prod.eventos where tenant_id = p_tenant and tipo = 'prueba_reversion' and creado_en > now() - interval '30 days') then
    raise exception 'Primero hay que probar la reversión (no hay prueba en los últimos 30 días)';
  end if;
  v_pct := case p_motor when 'sombra' then 0 when 'activo' then 100 else p_porcentaje end;
  if p_motor = 'controlado' and (v_pct is null or v_pct not between 1 and 100) then raise exception 'Porcentaje entre 1 y 100'; end if;
  update luna_prod.config set motor = p_motor, porcentaje = v_pct, actualizado_por = null, actualizado_en = now(), motivo = left(p_motivo, 300) where tenant_id = p_tenant;
  insert into luna_prod.eventos (tenant_id, tipo, de, a, porcentaje, motivo) values (p_tenant, 'cambio', v_antes.motor, p_motor, v_pct, left(p_motivo, 300));
  return jsonb_build_object('ok', true, 'de', v_antes.motor, 'motor', p_motor, 'porcentaje', v_pct);
end $$;

-- Prueba de reversión: en UNA transacción pone el motor nuevo al 100 %, comprueba que una conversación
-- real quedaría en el nuevo, revierte, comprueba que vuelve al anterior y deja la configuración como
-- estaba. Nadie fuera de esta transacción ve el estado intermedio (ningún cliente se entera).
create or replace function public.luna_prod_probar_reversion(p_tenant uuid, p_conversation_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_antes luna_prod.config%rowtype; v_fila luna_prod.conversaciones%rowtype; v_con jsonb; v_rev jsonb; v_sin jsonb; v_ok boolean; v_ms numeric; t0 timestamptz := clock_timestamp();
begin
  if not exists (select 1 from public.sales_conversations where id = p_conversation_id and tenant_id = p_tenant) then raise exception 'la conversación no es de esta empresa'; end if;
  select * into v_antes from luna_prod.config where tenant_id = p_tenant for update;
  if not found then raise exception 'Esta empresa no tiene habilitado el motor nuevo'; end if;
  -- Con conversaciones ya en el motor nuevo la prueba borraría sus asignaciones: se hace antes de activar.
  if v_antes.motor in ('controlado', 'activo') then raise exception 'La prueba de reversión se hace con el motor en anterior o sombra'; end if;
  select * into v_fila from luna_prod.conversaciones where conversation_id = p_conversation_id;
  update luna_prod.config set motor = 'activo', porcentaje = 100 where tenant_id = p_tenant;
  v_con := public.luna_prod_motor_para(p_conversation_id);
  v_rev := public.luna_prod_revertir(p_tenant, 'prueba de reversión', true, jsonb_build_object('prueba', true));
  v_sin := public.luna_prod_motor_para(p_conversation_id);
  v_ms := round(extract(epoch from clock_timestamp() - t0) * 1000, 1);
  v_ok := v_con->>'motor' = 'nuevo' and (v_rev->>'cambio')::boolean and v_sin->>'motor' = 'anterior';
  -- Deja todo como estaba (config, asignación de la conversación) y borra el evento interno de la prueba.
  update luna_prod.config set motor = v_antes.motor, porcentaje = v_antes.porcentaje, actualizado_en = v_antes.actualizado_en, motivo = v_antes.motivo where tenant_id = p_tenant;
  delete from luna_prod.eventos where tenant_id = p_tenant and tipo = 'reversion_automatica' and detalle->>'prueba' = 'true';
  if v_fila.conversation_id is null then delete from luna_prod.conversaciones where conversation_id = p_conversation_id;
  else update luna_prod.conversaciones set asignado = v_fila.asignado, asignado_en = v_fila.asignado_en, ultima_actividad = v_fila.ultima_actividad where conversation_id = p_conversation_id; end if;
  if not v_ok then raise exception 'la prueba de reversión FALLÓ: con=% rev=% sin=%', v_con, v_rev, v_sin; end if;
  insert into luna_prod.eventos (tenant_id, tipo, de, a, motivo, detalle)
  values (p_tenant, 'prueba_reversion', 'activo', 'anterior', 'prueba de reversión superada',
    jsonb_build_object('con_motor_nuevo', v_con->>'motor', 'tras_revertir', v_sin->>'motor', 'ms', v_ms, 'config_restaurada', v_antes.motor));
  return jsonb_build_object('ok', true, 'con_motor_nuevo', v_con->>'motor', 'tras_revertir', v_sin->>'motor', 'ms', v_ms, 'config', v_antes.motor);
end $$;

-- ── Panel (Administrador de IA): solo dueño/administrador de la empresa activa ──
create or replace function public._luna_motor_admin()
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare t uuid := public.get_user_tenant(); u uuid := auth.uid();
begin
  if t is null or u is null then raise exception 'Sin empresa activa' using errcode = '42501'; end if;
  if not (exists (select 1 from public.profiles where id = u and tenant_id = t and role in ('owner', 'admin'))
       or exists (select 1 from public.usuarios_empresas where user_id = u and tenant_id = t and rol in ('owner', 'admin'))) then
    raise exception 'Solo el dueño o un administrador' using errcode = '42501';
  end if;
  return t;
end $$;

create or replace function public.luna_motor_panel()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare t uuid := public._luna_motor_admin(); v_cfg luna_prod.config%rowtype; hoy date := (now() at time zone 'America/Santo_Domingo')::date;
begin
  select * into v_cfg from luna_prod.config where tenant_id = t;
  if not found then return jsonb_build_object('habilitada', false); end if;
  return jsonb_build_object(
    'habilitada', true, 'empresa', t,
    'config', jsonb_build_object('motor', v_cfg.motor, 'porcentaje', v_cfg.porcentaje, 'canales', v_cfg.canales, 'tope_usd_dia', v_cfg.tope_usd_dia,
      'max_errores_30min', v_cfg.max_errores_30min, 'ventana_agrupar_s', v_cfg.ventana_agrupar_s, 'actualizado_en', v_cfg.actualizado_en, 'motivo', v_cfg.motivo),
    'prueba_reversion', (select max(creado_en) from luna_prod.eventos where tenant_id = t and tipo = 'prueba_reversion'),
    'version', (select version from luna_prod.decisiones where tenant_id = t order by creado_en desc limit 1),
    'hoy', (select jsonb_build_object(
        'decisiones', count(*), 'enviadas', count(*) filter (where enviado),
        'nuevo', count(*) filter (where modo = 'nuevo'), 'sombra', count(*) filter (where modo = 'sombra'),
        'derivadas', count(*) filter (where accion = 'derivar' and modo = 'nuevo'),
        'cotizaciones', count(*) filter (where accion in ('cotizar', 'cotizar_parcial')),
        'bloqueadas', count(*) filter (where (supervisor->>'propuesta_autorizada')::boolean is false),
        'errores', count(*) filter (where error is not null),
        'conversaciones', count(distinct conversation_id) filter (where modo = 'nuevo'),
        'busquedas', coalesce(sum(jsonb_array_length(coalesce(busquedas, '[]'::jsonb))), 0),
        'fotos', coalesce(sum(jsonb_array_length(coalesce(fotos, '[]'::jsonb))), 0))
      from luna_prod.decisiones where tenant_id = t and (creado_en at time zone 'America/Santo_Domingo')::date = hoy),
    'consumo', (select coalesce(jsonb_agg(jsonb_build_object('dia', dia, 'modo', modo, 'llamadas', llamadas, 'usd', round(usd, 5)) order by dia desc, modo), '[]'::jsonb)
      from luna_prod.consumo where tenant_id = t and dia > hoy - 7),
    'avisos_hoy', (select count(*) from luna_prod.avisos where tenant_id = t and (creado_en at time zone 'America/Santo_Domingo')::date = hoy),
    'conversaciones_nuevo', (select count(*) from luna_prod.conversaciones where tenant_id = t and asignado = 'nuevo' and ultima_actividad > now() - interval '12 hours'),
    'eventos', (select coalesce(jsonb_agg(e order by e.creado_en desc), '[]'::jsonb) from (select tipo, de, a, porcentaje, motivo, creado_en from luna_prod.eventos where tenant_id = t order by creado_en desc limit 15) e),
    'errores', (select coalesce(jsonb_agg(x order by x.creado_en desc), '[]'::jsonb) from (select creado_en, modo, error, conversation_id from luna_prod.decisiones where tenant_id = t and error is not null order by creado_en desc limit 10) x),
    'aprendizaje', (select coalesce(jsonb_object_agg(tipo, n), '{}'::jsonb) from (select tipo, count(*) n from luna_prod.aprendizaje where tenant_id = t and estado = 'pendiente_revision' group by tipo) x),
    'seguimientos', (select jsonb_build_object('estado', 'simulacion', 'detalle', 'Los seguimientos automáticos siguen en simulación (2.7/2.8); el motor nuevo no los activa.')),
    'auditoria_diaria', (select jsonb_build_object('programada', exists (select 1 from cron.job where jobname ilike '%luna%auditor%' and active), 'hora', '8:00 a. m.'))
  );
end $$;

create or replace function public.luna_motor_decisiones(p_limite int default 40, p_solo text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare t uuid := public._luna_motor_admin();
begin
  return (select coalesce(jsonb_agg(d order by d.creado_en desc), '[]'::jsonb) from (
    select x.id, x.creado_en, x.modo, x.version, x.accion, x.texto, x.enviado, x.envio_error, x.motivo, x.resumen_interno, x.intencion, x.error,
      x.supervisor->'rechazadas' as rechazadas, (x.supervisor->>'propuesta_autorizada')::boolean as propuesta_autorizada, x.correcciones,
      x.busquedas, x.fotos, x.compromisos, x.motor_anterior, x.costo_usd, x.ms, c.customer_name as cliente, c.platform as canal,
      (select m.message_text from public.sales_messages m where m.id = x.message_id) as pregunta
    from luna_prod.decisiones x left join public.sales_conversations c on c.id = x.conversation_id
    where x.tenant_id = t
      and (p_solo is null or (p_solo = 'bloqueadas' and (x.supervisor->>'propuesta_autorizada')::boolean is false)
        or (p_solo = 'errores' and x.error is not null) or (p_solo = 'derivadas' and x.accion = 'derivar')
        or (p_solo = 'busquedas' and jsonb_array_length(coalesce(x.busquedas, '[]'::jsonb)) > 0)
        or (p_solo = 'compromisos' and jsonb_array_length(coalesce(x.compromisos, '[]'::jsonb)) > 0))
    order by x.creado_en desc limit least(greatest(coalesce(p_limite, 40), 1), 200)) d);
end $$;

create or replace function public.luna_motor_cambiar(p_motor text, p_porcentaje int default null, p_motivo text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t uuid := public._luna_motor_admin(); v_antes luna_prod.config%rowtype; v_pct int;
begin
  select * into v_antes from luna_prod.config where tenant_id = t for update;
  if not found then raise exception 'Esta empresa no tiene habilitado el motor nuevo' using errcode = '42501'; end if;
  if p_motor not in ('anterior', 'sombra', 'controlado', 'activo') then raise exception 'Motor inválido'; end if;
  if p_motor = 'anterior' then return public.luna_prod_revertir(t, coalesce(p_motivo, 'regreso manual al motor anterior'), false, null, auth.uid()); end if;
  -- Antes de activar (aunque sea un porcentaje) la reversión tiene que haberse probado.
  if p_motor in ('controlado', 'activo') and not exists (select 1 from luna_prod.eventos where tenant_id = t and tipo = 'prueba_reversion' and creado_en > now() - interval '30 days') then
    raise exception 'Primero hay que probar la reversión (no hay prueba en los últimos 30 días)';
  end if;
  v_pct := case p_motor when 'sombra' then 0 when 'activo' then 100 else p_porcentaje end;
  if p_motor = 'controlado' and (v_pct is null or v_pct not between 1 and 100) then raise exception 'Porcentaje entre 1 y 100'; end if;
  update luna_prod.config set motor = p_motor, porcentaje = v_pct, actualizado_por = auth.uid(), actualizado_en = now(), motivo = left(p_motivo, 300) where tenant_id = t;
  insert into luna_prod.eventos (tenant_id, tipo, de, a, porcentaje, motivo, por) values (t, 'cambio', v_antes.motor, p_motor, v_pct, left(p_motivo, 300), auth.uid());
  return jsonb_build_object('ok', true, 'motor', p_motor, 'porcentaje', v_pct);
end $$;

create or replace function public.luna_motor_regresar(p_motivo text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t uuid := public._luna_motor_admin();
begin
  return public.luna_prod_revertir(t, coalesce(nullif(trim(p_motivo), ''), 'botón REGRESAR AL MOTOR ANTERIOR'), false, null, auth.uid());
end $$;

-- Resumen de un día para la auditoría de las 8:00 (sin datos personales).
create or replace function public.luna_prod_resumen_dia(p_tenant uuid, p_dia date)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'motor', (select motor from luna_prod.config where tenant_id = p_tenant),
    'porcentaje', (select porcentaje from luna_prod.config where tenant_id = p_tenant),
    'versiones', (select coalesce(jsonb_agg(distinct version), '[]'::jsonb) from luna_prod.decisiones where tenant_id = p_tenant and (creado_en at time zone 'America/Santo_Domingo')::date = p_dia),
    'por_modo', (select coalesce(jsonb_object_agg(modo, n), '{}'::jsonb) from (select modo, count(*) n from luna_prod.decisiones where tenant_id = p_tenant and (creado_en at time zone 'America/Santo_Domingo')::date = p_dia group by modo) x),
    'por_accion', (select coalesce(jsonb_object_agg(accion, n), '{}'::jsonb) from (select coalesce(accion, 'sin_accion') accion, count(*) n from luna_prod.decisiones where tenant_id = p_tenant and modo = 'nuevo' and (creado_en at time zone 'America/Santo_Domingo')::date = p_dia group by 1) x),
    'conversaciones', (select count(distinct conversation_id) from luna_prod.decisiones where tenant_id = p_tenant and modo = 'nuevo' and (creado_en at time zone 'America/Santo_Domingo')::date = p_dia),
    'enviadas', (select count(*) from luna_prod.decisiones where tenant_id = p_tenant and enviado and (creado_en at time zone 'America/Santo_Domingo')::date = p_dia),
    'bloqueadas', (select count(*) from luna_prod.decisiones where tenant_id = p_tenant and (supervisor->>'propuesta_autorizada')::boolean is false and (creado_en at time zone 'America/Santo_Domingo')::date = p_dia),
    'errores', (select count(*) from luna_prod.decisiones where tenant_id = p_tenant and error is not null and (creado_en at time zone 'America/Santo_Domingo')::date = p_dia),
    'busquedas', (select coalesce(sum(jsonb_array_length(coalesce(busquedas, '[]'::jsonb))), 0) from luna_prod.decisiones where tenant_id = p_tenant and (creado_en at time zone 'America/Santo_Domingo')::date = p_dia),
    'fotos', (select coalesce(jsonb_object_agg(estado, n), '{}'::jsonb) from (select f->>'estado' estado, count(*) n from luna_prod.decisiones d, jsonb_array_elements(coalesce(d.fotos, '[]'::jsonb)) f where d.tenant_id = p_tenant and (d.creado_en at time zone 'America/Santo_Domingo')::date = p_dia group by 1) x),
    'avisos', (select count(*) from luna_prod.avisos where tenant_id = p_tenant and (creado_en at time zone 'America/Santo_Domingo')::date = p_dia),
    'derivaciones_sin_aviso_nuevo', (select count(*) from luna_prod.decisiones d where d.tenant_id = p_tenant and d.modo = 'nuevo' and d.accion = 'derivar' and (d.creado_en at time zone 'America/Santo_Domingo')::date = p_dia
       and not exists (select 1 from luna_prod.avisos a where a.decision_id = d.id)),
    'compromisos_recuperados', (select count(*) from luna_prod.decisiones where tenant_id = p_tenant and modo = 'nuevo' and jsonb_array_length(coalesce(compromisos, '[]'::jsonb)) > 0 and (creado_en at time zone 'America/Santo_Domingo')::date = p_dia),
    'diferencias_con_anterior', (select count(*) from luna_prod.decisiones where tenant_id = p_tenant and modo = 'sombra' and motor_anterior is not null
       and coalesce(motor_anterior->>'decision', '') <> case when accion in ('responder', 'cotizar', 'cotizar_parcial', 'aclarar') then 'respondio' when accion = 'derivar' then 'escalo' else 'no_responder' end
       and (creado_en at time zone 'America/Santo_Domingo')::date = p_dia),
    'aprendizaje', (select coalesce(jsonb_object_agg(tipo, n), '{}'::jsonb) from (select tipo, count(*) n from luna_prod.aprendizaje where tenant_id = p_tenant and (creado_en at time zone 'America/Santo_Domingo')::date = p_dia group by tipo) x),
    'consumo', (select coalesce(jsonb_object_agg(modo, jsonb_build_object('llamadas', llamadas, 'usd', round(usd, 5), 'tokens_entrada', tokens_entrada, 'tokens_salida', tokens_salida)), '{}'::jsonb) from luna_prod.consumo where tenant_id = p_tenant and dia = p_dia),
    'eventos', (select coalesce(jsonb_agg(jsonb_build_object('tipo', tipo, 'de', de, 'a', a, 'porcentaje', porcentaje, 'motivo', motivo)), '[]'::jsonb) from luna_prod.eventos where tenant_id = p_tenant and (creado_en at time zone 'America/Santo_Domingo')::date = p_dia)
  );
$$;

-- Permisos: el motor (crm-agente) con service_role; el panel con sesión de dueño/administrador.
revoke all on function public.luna_prod_motor_para(uuid), public.luna_prod_tomar(uuid, uuid), public.luna_prod_guardar(uuid, uuid, jsonb, jsonb),
  public.luna_prod_marcar_envio(uuid, boolean, uuid, text, boolean), public.luna_prod_inventario(uuid, text, jsonb), public.luna_prod_revertir(uuid, text, boolean, jsonb, uuid),
  public.luna_prod_salud(uuid), public.luna_prod_resumen_dia(uuid, date), public._luna_motor_admin(),
  public.luna_prod_cambiar(uuid, text, int, text), public.luna_prod_probar_reversion(uuid, uuid),
  public.luna_motor_panel(), public.luna_motor_decisiones(int, text), public.luna_motor_cambiar(text, int, text), public.luna_motor_regresar(text)
  from public, anon, authenticated;
grant execute on function public.luna_prod_motor_para(uuid), public.luna_prod_tomar(uuid, uuid), public.luna_prod_guardar(uuid, uuid, jsonb, jsonb),
  public.luna_prod_marcar_envio(uuid, boolean, uuid, text, boolean), public.luna_prod_inventario(uuid, text, jsonb), public.luna_prod_revertir(uuid, text, boolean, jsonb, uuid),
  public.luna_prod_salud(uuid), public.luna_prod_resumen_dia(uuid, date),
  public.luna_prod_cambiar(uuid, text, int, text), public.luna_prod_probar_reversion(uuid, uuid) to service_role;
grant execute on function public._luna_motor_admin(), public.luna_motor_panel(), public.luna_motor_decisiones(int, text), public.luna_motor_cambiar(text, int, text),
  public.luna_motor_regresar(text) to authenticated;

SELECT public.registrar_migracion('luna_2924_produccion.sql');
