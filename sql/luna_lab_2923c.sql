-- Luna 2.9.2.3-C — LABORATORIO PRIVADO en Supabase (exámenes simulados con GPT-6 Luna real).
--
-- AISLADO: esquema propio luna_lab. No crea llaves foráneas, triggers ni columnas en tablas comerciales, y
-- ninguna función de aquí escribe fuera de luna_lab (salvo encender/apagar SU propio despachador en pg_cron).
-- El inventario se lee con las mismas funciones de Ventas, dentro de una transacción de SOLO LECTURA.
-- Nadie entra a las tablas: RLS encendida y sin permisos; todo pasa por funciones:
--   · luna_lab_panel / luna_lab_privada → administrador de una empresa autorizada (hoy solo Repuestos Morla), con su sesión.
--   · las demás luna_lab_*              → solo service_role (la función luna-laboratorio) y con el boleto del trabajo.
-- Presupuesto: cada llamada pagada RESERVA su costo máximo bajo bloqueo de fila antes de salir.
-- Despachador: existe solo mientras hay un examen activo; se borra a sí mismo al terminar.
-- Reversión: sql/luna_lab_2923c_revertir.sql
begin;

create schema if not exists luna_lab;
revoke all on schema luna_lab from public, anon, authenticated;

create table luna_lab.empresas (           -- empresas con permiso de laboratorio
  tenant_id uuid primary key, creado_en timestamptz not null default now());
insert into luna_lab.empresas(tenant_id) values ('00000000-0000-0000-0000-000000000001'); -- Repuestos Morla

create table luna_lab.presupuestos (
  etapa text primary key,
  limite_usd numeric(10,6) not null check (limite_usd >= 0),
  gastado_usd numeric(12,8) not null default 0 check (gastado_usd >= 0),          -- conservador
  gastado_oficial_usd numeric(12,8) not null default 0 check (gastado_oficial_usd >= 0),
  llamadas integer not null default 0, actualizado_en timestamptz not null default now());
insert into luna_lab.presupuestos(etapa, limite_usd) values ('2.9.2.3-C', 2.00);

create table luna_lab.examenes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references luna_lab.empresas(tenant_id),
  codigo text not null unique check (codigo ~ '^EX-[0-9]{4}$'),
  tipo text not null check (tipo in ('verificacion','piloto','examen100','envio830','morla','memoria','privada')),
  etapa text not null references luna_lab.presupuestos(etapa),
  estado text not null default 'PENDIENTE' check (estado in ('PENDIENTE','VALIDANDO','PILOTO','EN_EJECUCION','PAUSADO','BLOQUEADO','CANCELADO','COMPLETADO','ERROR')),
  aprobado boolean, motivo text, despues_de uuid references luna_lab.examenes(id) on delete set null,
  huella text, version_motor text, config jsonb not null default '{}'::jsonb, resumen jsonb,
  boleto_hash text, trabajador uuid, ocupado_hasta timestamptz, despachado_en timestamptz,
  ejecuciones integer not null default 0, sin_avance integer not null default 0,
  creado_por uuid, creado_en timestamptz not null default now(), iniciado_en timestamptz, terminado_en timestamptz, vence_en timestamptz);
create index examenes_activos on luna_lab.examenes(estado, creado_en);
-- Como mucho un examen en marcha por empresa (la conversación privada no cuenta).
create unique index examenes_uno_en_marcha on luna_lab.examenes(tenant_id) where estado in ('VALIDANDO','PILOTO','EN_EJECUCION') and tipo <> 'privada';

create table luna_lab.unidades (           -- una conversación (o un paso de memoria) del examen
  id bigint generated always as identity primary key,
  examen_id uuid not null references luna_lab.examenes(id) on delete cascade,
  tenant_id uuid not null, orden integer not null, clave text not null,
  contacto text not null check (contacto ~ '^LAB-[A-Z]+-[0-9]{4}$'),   -- nunca un teléfono: no sirve como destinatario
  estado text not null default 'PENDIENTE' check (estado in ('PENDIENTE','EN_EJECUCION','COMPLETADO','ERROR')),
  intentos integer not null default 0, trabajador uuid, turno_actual integer,
  huella text, veredicto text, critica boolean not null default false, resultado jsonb, error text, actualizado_en timestamptz not null default now(),
  unique (examen_id, clave), unique (examen_id, orden));
create index unidades_pendientes on luna_lab.unidades(examen_id, estado, orden);

create table luna_lab.llamadas (           -- libro de costos y respuestas pagadas (para reanudar a US$0)
  id uuid primary key default gen_random_uuid(),
  etapa text not null references luna_lab.presupuestos(etapa),
  tenant_id uuid not null, examen_id uuid references luna_lab.examenes(id) on delete set null,
  trabajador uuid, clave text not null check (clave ~ '^[0-9a-f]{64}$'), fase text,
  estado text not null check (estado in ('reservada','cobrada','liberada','incierta','abandonada','archivada')), -- archivada = cobrada cuya respuesta ya se purgó
  reserva_usd numeric(12,8) not null check (reserva_usd > 0), costo_usd numeric(12,8) not null default 0, costo_oficial_usd numeric(12,8) not null default 0,
  modelo_pedido text, modelo_respuesta text, usage jsonb, respuesta text, meta jsonb,
  creado_en timestamptz not null default now(), cerrado_en timestamptz);
create unique index llamadas_respuesta_unica on luna_lab.llamadas(etapa, clave) where estado = 'cobrada';
create unique index llamadas_reserva_unica on luna_lab.llamadas(etapa, clave) where estado = 'reservada';
create index llamadas_examen on luna_lab.llamadas(examen_id);

create table luna_lab.memoria (            -- memoria comercial SIMULADA (no es la de los clientes)
  tenant_id uuid not null, ambito text not null, conversacion text not null check (conversacion ~ '^[A-Za-z0-9_-]{1,80}$'),
  empresa_simulada uuid not null, version integer not null default 1, estado jsonb not null, instancia text,
  actualizado_en timestamptz not null default now(), primary key (tenant_id, ambito, empresa_simulada, conversacion));

create table luna_lab.aprendizaje_pendiente (
  id bigint generated always as identity primary key, tenant_id uuid not null, examen_id uuid references luna_lab.examenes(id) on delete set null,
  unidad text, tipo text not null, pregunta text, correccion text,
  estado text not null default 'pendiente_revision' check (estado in ('pendiente_revision','descartada','aceptada_para_3_1')),
  creado_por uuid, creado_en timestamptz not null default now());

do $$ declare t text; begin
  foreach t in array array['empresas','presupuestos','examenes','unidades','llamadas','memoria','aprendizaje_pendiente'] loop
    execute format('alter table luna_lab.%I enable row level security', t);
    execute format('revoke all on luna_lab.%I from public, anon, authenticated, service_role', t);
  end loop; end $$;

-- ── Crear exámenes ─────────────────────────────────────────────────────────
create function luna_lab.crear_examen(p_tenant uuid, p_tipo text, p_claves text[], p_despues uuid default null, p_por uuid default null, p_config jsonb default '{}'::jsonb)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare v_id uuid; v_n integer; v_pref text := case when p_tenant = '00000000-0000-0000-0000-000000000001' then 'MORLA' else 'EMPRESA' end;
begin
  if not exists (select 1 from luna_lab.empresas where tenant_id = p_tenant) then raise exception 'Empresa sin laboratorio' using errcode = '42501'; end if;
  if coalesce(array_length(p_claves, 1), 0) not between 1 and 200 then raise exception 'Unidades inválidas'; end if;
  perform pg_advisory_xact_lock(hashtext('luna_lab_codigo'));
  select coalesce(max(substr(codigo, 4)::integer), 0) + 1 into v_n from luna_lab.examenes;
  insert into luna_lab.examenes(tenant_id, codigo, tipo, etapa, despues_de, creado_por, config)
    values (p_tenant, 'EX-' || lpad(v_n::text, 4, '0'), p_tipo, '2.9.2.3-C', p_despues, p_por, p_config) returning id into v_id;
  insert into luna_lab.unidades(examen_id, tenant_id, orden, clave, contacto)
    select v_id, p_tenant, i, c, 'LAB-' || v_pref || '-' || lpad(i::text, 4, '0') from unnest(p_claves) with ordinality as x(c, i);
  return v_id;
end $$;

-- ── Despachador: entrega un boleto de un solo uso y llama a la función. ────
create function luna_lab.despachar_examen(p_examen uuid) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare v_boleto text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  update luna_lab.examenes set boleto_hash = encode(sha256(convert_to(v_boleto, 'UTF8')), 'hex'), despachado_en = clock_timestamp(), trabajador = null, ocupado_hasta = null
   where id = p_examen and tipo <> 'privada' and estado in ('VALIDANDO','PILOTO','EN_EJECUCION') and (ocupado_hasta is null or ocupado_hasta < clock_timestamp());
  if not found then return false; end if;
  perform net.http_post(url := 'https://zdvxowpuklbypweyqqki.supabase.co/functions/v1/luna-laboratorio',
    body := jsonb_build_object('boleto', v_boleto), headers := jsonb_build_object('Content-Type', 'application/json'), timeout_milliseconds := 10000);
  return true;
end $$;

/* Arranca el siguiente PENDIENTE (si su predecesor terminó aprobado), revive los abandonados y, si no queda nada, se apaga. */
create function luna_lab.despachar() returns text
language plpgsql volatile security definer set search_path = '' as $$
declare e record; v_activo boolean := false;
begin
  if not pg_try_advisory_xact_lock(hashtext('luna_lab_despachar')) then return 'ocupado'; end if;
  -- Tiempo máximo y ejecuciones sin avance: se detiene, no insiste.
  update luna_lab.examenes set estado = 'ERROR', motivo = 'tiempo máximo del examen agotado', boleto_hash = null
   where tipo <> 'privada' and estado in ('VALIDANDO','PILOTO','EN_EJECUCION') and vence_en < clock_timestamp();
  update luna_lab.examenes set estado = 'BLOQUEADO', motivo = 'cinco ejecuciones seguidas sin avanzar', boleto_hash = null
   where tipo <> 'privada' and estado in ('VALIDANDO','PILOTO','EN_EJECUCION') and sin_avance >= 5 and (ocupado_hasta is null or ocupado_hasta < clock_timestamp());
  for e in select x.* from luna_lab.examenes x where x.estado = 'PENDIENTE' and x.tipo <> 'privada' order by x.creado_en, x.codigo loop
    if e.despues_de is not null then
      if exists (select 1 from luna_lab.examenes a where a.id = e.despues_de and a.estado = 'CANCELADO') then
        update luna_lab.examenes set estado = 'CANCELADO', motivo = 'se canceló el examen anterior de la cadena', terminado_en = now() where id = e.id; continue;
      end if;
      if not exists (select 1 from luna_lab.examenes a where a.id = e.despues_de and a.estado = 'COMPLETADO' and a.aprobado) then continue; end if;
    end if;
    if exists (select 1 from luna_lab.examenes a where a.tenant_id = e.tenant_id and a.tipo <> 'privada' and a.estado in ('VALIDANDO','PILOTO','EN_EJECUCION')) then continue; end if;
    update luna_lab.examenes set estado = case e.tipo when 'verificacion' then 'VALIDANDO' when 'piloto' then 'PILOTO' else 'EN_EJECUCION' end,
      iniciado_en = coalesce(iniciado_en, now()), vence_en = clock_timestamp() + interval '6 hours' where id = e.id;
  end loop;
  for e in select id, despachado_en, ocupado_hasta from luna_lab.examenes where tipo <> 'privada' and estado in ('VALIDANDO','PILOTO','EN_EJECUCION') loop
    v_activo := true;
    -- Solo si nadie lo tiene y el último boleto ya tuvo tiempo de usarse.
    if (e.ocupado_hasta is null or e.ocupado_hasta < clock_timestamp()) and (e.despachado_en is null or e.despachado_en < clock_timestamp() - interval '45 seconds') then
      -- Solo cuenta como intento perdido si el boleto anterior nunca se usó (los usados ya los contó luna_lab_tomar).
      update luna_lab.examenes set sin_avance = sin_avance + 1 where id = e.id and boleto_hash is not null;
      perform luna_lab.despachar_examen(e.id);
    end if;
  end loop;
  if not v_activo then
    if exists (select 1 from cron.job where jobname = 'luna-lab-despachador') then perform cron.unschedule('luna-lab-despachador'); end if;
    return 'apagado';
  end if;
  return 'activo';
end $$;

/* Único lugar que enciende el despachador. */
create function luna_lab.encender() returns text language plpgsql volatile security definer set search_path = '' as $$
begin
  perform cron.schedule('luna-lab-despachador', '* * * * *', 'select luna_lab.despachar()');
  return luna_lab.despachar();
end $$;

create function luna_lab.cambiar_estado(p_examen uuid, p_accion text) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare e luna_lab.examenes;
begin
  select * into e from luna_lab.examenes where id = p_examen and tipo <> 'privada' for update;
  if e.id is null then raise exception 'Examen inexistente'; end if;
  if p_accion = 'pausar' then
    if e.estado not in ('PENDIENTE','VALIDANDO','PILOTO','EN_EJECUCION') then raise exception 'No se puede pausar: está %', e.estado; end if;
    update luna_lab.examenes set estado = 'PAUSADO', boleto_hash = null, motivo = 'pausado' where id = p_examen;
  elsif p_accion = 'cancelar' then
    if e.estado in ('COMPLETADO','CANCELADO') then raise exception 'Ya está %', e.estado; end if;
    update luna_lab.examenes set estado = 'CANCELADO', boleto_hash = null, motivo = 'cancelado', terminado_en = now() where id = p_examen;
    perform luna_lab.despachar();   -- cancela los que dependían de este y, si no queda nada, apaga el despachador
  elsif p_accion = 'reanudar' then
    if e.estado not in ('PAUSADO','BLOQUEADO','ERROR') then raise exception 'No se puede reanudar: está %', e.estado; end if;
    update luna_lab.unidades set estado = 'PENDIENTE', trabajador = null, error = null, intentos = 0 where examen_id = p_examen and estado in ('ERROR','EN_EJECUCION');
    update luna_lab.examenes set estado = 'PENDIENTE', motivo = null, sin_avance = 0, despachado_en = null, trabajador = null, ocupado_hasta = null, terminado_en = null, aprobado = null where id = p_examen;
    return luna_lab.encender();
  else raise exception 'Acción inválida'; end if;
  return 'ok';
end $$;

-- ── Servicio (solo la función luna-laboratorio) ────────────────────────────
/* Cambia el boleto de un solo uso por el trabajo. p_huella = código desplegado: lo hecho con otro código
   se repite (las peticiones idénticas salen de las respuestas guardadas, a US$0). */
create function public.luna_lab_tomar(p_boleto text, p_huella text, p_version text, p_segundos integer default 170, p_unidades integer default 4) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare e luna_lab.examenes; v_trab uuid := gen_random_uuid(); v_un jsonb;
begin
  if coalesce(p_boleto, '') !~ '^[0-9a-f]{64}$' or coalesce(p_huella, '') !~ '^[0-9a-f]{64}$' then return jsonb_build_object('ok', false, 'motivo', 'no_autorizado'); end if;
  select * into e from luna_lab.examenes where boleto_hash = encode(sha256(convert_to(p_boleto, 'UTF8')), 'hex') and tipo <> 'privada' and estado in ('VALIDANDO','PILOTO','EN_EJECUCION') for update;
  if e.id is null then return jsonb_build_object('ok', false, 'motivo', 'no_autorizado'); end if;
  -- Primero el piloto: si falta, se bloquea SIN tocar los resultados que ya hay.
  if e.tipo in ('examen100','envio830','morla','memoria') and not exists (select 1 from luna_lab.examenes x where x.tenant_id = e.tenant_id and x.tipo = 'piloto' and x.estado = 'COMPLETADO' and x.aprobado and x.huella = p_huella) then
    update luna_lab.examenes set estado = 'BLOQUEADO', motivo = 'falta un piloto real aprobado con este mismo código', boleto_hash = null where id = e.id;
    return jsonb_build_object('ok', false, 'motivo', 'falta_piloto');
  end if;
  if e.huella is distinct from p_huella then
    if e.tipo = 'memoria' then delete from luna_lab.memoria where tenant_id = e.tenant_id and ambito = e.codigo; end if;
    update luna_lab.unidades set estado = 'PENDIENTE', resultado = null, veredicto = null, critica = false, intentos = 0, error = null, turno_actual = null, huella = null
     where examen_id = e.id and (e.tipo = 'memoria' or huella is distinct from p_huella);
  end if;
  if exists (select 1 from luna_lab.unidades where examen_id = e.id and critica and huella = p_huella) then
    update luna_lab.examenes set estado = 'BLOQUEADO', motivo = 'hay un error crítico con este mismo código: corregir antes de reanudar', boleto_hash = null where id = e.id;
    return jsonb_build_object('ok', false, 'motivo', 'bloqueado');
  end if;
  -- Lo que dejó a medias un trabajador muerto vuelve a la fila (máximo 4 intentos por unidad).
  update luna_lab.unidades set estado = case when intentos >= 4 then 'ERROR' else 'PENDIENTE' end, trabajador = null, error = case when intentos >= 4 then 'cuatro intentos sin terminar' end
   where examen_id = e.id and estado = 'EN_EJECUCION';
  with t as (select id from luna_lab.unidades where examen_id = e.id and estado = 'PENDIENTE' order by orden limit case when e.tipo = 'memoria' then 1 else greatest(1, least(p_unidades, 10)) end for update),
       u as (update luna_lab.unidades x set estado = 'EN_EJECUCION', trabajador = v_trab, intentos = x.intentos + 1, actualizado_en = clock_timestamp() from t where x.id = t.id returning x.clave, x.contacto, x.orden)
  select coalesce(jsonb_agg(jsonb_build_object('clave', clave, 'contacto', contacto) order by orden), '[]'::jsonb) into v_un from u;
  update luna_lab.examenes set boleto_hash = null, trabajador = v_trab, ocupado_hasta = clock_timestamp() + make_interval(secs => greatest(30, least(p_segundos, 380))),
    huella = p_huella, version_motor = left(p_version, 80), ejecuciones = ejecuciones + 1, sin_avance = sin_avance + 1 where id = e.id;
  return jsonb_build_object('ok', true, 'trabajador', v_trab, 'examen', e.id, 'codigo', e.codigo, 'tipo', e.tipo, 'tenant', e.tenant_id, 'unidades', v_un);
end $$;

/* ¿Sigue siendo mío y sigue activo? Pausar y cancelar surten efecto antes de la próxima llamada pagada. */
create function luna_lab.vigente(p_examen uuid, p_trabajador uuid) returns boolean language sql volatile security definer set search_path = '' as
$$ select exists (select 1 from luna_lab.examenes where id = p_examen and trabajador = p_trabajador and ocupado_hasta > clock_timestamp() and estado in ('VALIDANDO','PILOTO','EN_EJECUCION')) $$;

/* Reserva transaccional del costo máximo, o devuelve la respuesta ya pagada de esa MISMA petición. */
create function public.luna_lab_reservar(p_examen uuid, p_trabajador uuid, p_clave text, p_maximo numeric, p_fase text, p_modelo text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare e luna_lab.examenes; b luna_lab.presupuestos; c luna_lab.llamadas; v_res numeric; v_id uuid; v_s numeric; v_n integer;
begin
  select * into e from luna_lab.examenes where id = p_examen;
  if e.id is null or not luna_lab.vigente(p_examen, p_trabajador) then return jsonb_build_object('estado', 'detenido'); end if;
  if p_maximo is null or p_maximo <= 0 or p_maximo > 0.05 then return jsonb_build_object('estado', 'rechazada', 'motivo', 'costo máximo fuera de rango'); end if;
  perform 1 from luna_lab.presupuestos where etapa = e.etapa for update;   -- serializa las reservas de la etapa
  -- Reservas abandonadas (más de 10 min, o esta misma petición en manos de un trabajador que ya no tiene el
  -- examen): se cobran completas, nunca se devuelven.
  with v as (update luna_lab.llamadas set estado = 'abandonada', costo_usd = reserva_usd, costo_oficial_usd = reserva_usd, cerrado_en = now()
              where etapa = e.etapa and estado = 'reservada' and (creado_en < clock_timestamp() - interval '10 minutes' or (clave = p_clave
                and not exists (select 1 from luna_lab.examenes x where x.id = luna_lab.llamadas.examen_id and x.trabajador = luna_lab.llamadas.trabajador and x.ocupado_hasta > clock_timestamp()))) returning reserva_usd)
  select coalesce(sum(reserva_usd), 0), count(*) into v_s, v_n from v;
  if v_n > 0 then update luna_lab.presupuestos set gastado_usd = gastado_usd + v_s, gastado_oficial_usd = gastado_oficial_usd + v_s, llamadas = llamadas + v_n, actualizado_en = now() where etapa = e.etapa; end if;
  select * into c from luna_lab.llamadas where etapa = e.etapa and clave = p_clave and estado = 'cobrada' and respuesta is not null;
  if c.id is not null then return jsonb_build_object('estado', 'guardada', 'respuesta', c.respuesta, 'usage', c.usage, 'modelo', c.modelo_respuesta, 'meta', c.meta); end if;
  if exists (select 1 from luna_lab.llamadas where etapa = e.etapa and clave = p_clave and estado = 'reservada') then return jsonb_build_object('estado', 'en_curso'); end if;
  if (select count(*) from luna_lab.llamadas where etapa = e.etapa and clave = p_clave and estado in ('incierta','abandonada')) >= 3 then
    return jsonb_build_object('estado', 'rechazada', 'motivo', 'tres intentos cobrados sin respuesta para la misma petición'); end if;
  select * into b from luna_lab.presupuestos where etapa = e.etapa;
  select coalesce(sum(reserva_usd), 0) into v_res from luna_lab.llamadas where etapa = e.etapa and estado = 'reservada';
  if b.gastado_usd + v_res + p_maximo > b.limite_usd then return jsonb_build_object('estado', 'agotado', 'gastado', b.gastado_usd, 'reservado', v_res, 'limite', b.limite_usd); end if;
  insert into luna_lab.llamadas(etapa, tenant_id, examen_id, trabajador, clave, fase, estado, reserva_usd, modelo_pedido) values (e.etapa, e.tenant_id, p_examen, p_trabajador, p_clave, left(p_fase, 40), 'reservada', p_maximo, left(p_modelo, 60)) returning id into v_id;
  return jsonb_build_object('estado', 'reservada', 'id', v_id);
end $$;

/* Cierra una reserva: cobrada (con usage), liberada (el proveedor no cobró) o incierta (se carga el máximo). */
create function public.luna_lab_cerrar_llamada(p_id uuid, p_resultado text, p jsonb default '{}'::jsonb) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare c luna_lab.llamadas; v_c numeric := 0; v_o numeric := 0;
begin
  if p_resultado is null or p_resultado not in ('cobrada','liberada','incierta') then raise exception 'resultado inválido'; end if;
  select * into c from luna_lab.llamadas where id = p_id;
  if c.id is null then return false; end if;
  perform 1 from luna_lab.presupuestos where etapa = c.etapa for update;
  select * into c from luna_lab.llamadas where id = p_id for update;
  if c.estado <> 'reservada' then return c.estado = p_resultado; end if;   -- idempotente: no cobra dos veces; repetir el MISMO cierre (respuesta perdida) es correcto
  if p_resultado = 'cobrada' then
    v_c := (p->>'costo')::numeric; v_o := (p->>'costo_oficial')::numeric;
    if v_c is null or v_o is null or v_c < 0 or v_o < 0 or jsonb_typeof(p->'usage') is distinct from 'object' then raise exception 'consumo inválido'; end if;
  elsif p_resultado = 'incierta' then v_c := c.reserva_usd; v_o := c.reserva_usd; end if;
  update luna_lab.llamadas set estado = p_resultado, costo_usd = v_c, costo_oficial_usd = v_o, usage = p->'usage', modelo_respuesta = left(p->>'modelo', 80),
    respuesta = case when p_resultado = 'cobrada' then left(p->>'respuesta', 20000) end, meta = p->'meta', cerrado_en = clock_timestamp() where id = p_id;
  if p_resultado <> 'liberada' then
    update luna_lab.presupuestos set gastado_usd = gastado_usd + v_c, gastado_oficial_usd = gastado_oficial_usd + v_o, llamadas = llamadas + 1, actualizado_en = now() where etapa = c.etapa;
  end if;
  return true;
end $$;

create function public.luna_lab_avance(p_examen uuid, p_trabajador uuid, p_clave text, p_turno integer) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not luna_lab.vigente(p_examen, p_trabajador) then return false; end if;
  update luna_lab.unidades set turno_actual = p_turno, actualizado_en = clock_timestamp() where examen_id = p_examen and clave = p_clave and trabajador = p_trabajador and coalesce(turno_actual, -1) < p_turno;
  if found then update luna_lab.examenes set sin_avance = 0 where id = p_examen; end if;
  return true;
end $$;

/* Guarda el resultado de una unidad (solo quien la tiene) y, en la misma transacción, la memoria y las oportunidades. */
create function public.luna_lab_guardar(p_examen uuid, p_trabajador uuid, p_clave text, p_huella text, p_veredicto text, p_critica boolean, p_resultado jsonb, p_corte text default null, p_memoria jsonb default null) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare e luna_lab.examenes;
begin
  select * into e from luna_lab.examenes where id = p_examen for update;
  if e.trabajador is distinct from p_trabajador or p_trabajador is null then return false; end if;
  update luna_lab.unidades set estado = 'COMPLETADO', huella = p_huella, veredicto = p_veredicto, critica = coalesce(p_critica, false), resultado = p_resultado, trabajador = null, error = null, actualizado_en = clock_timestamp()
   where examen_id = p_examen and clave = p_clave and trabajador = p_trabajador and estado = 'EN_EJECUCION';
  if not found then return false; end if;
  if p_memoria is not null then
    insert into luna_lab.memoria as m (tenant_id, ambito, conversacion, empresa_simulada, estado, instancia)
      values (e.tenant_id, e.codigo, p_memoria->>'conversacion', (p_memoria->>'empresa')::uuid, p_memoria->'estado', p_memoria->>'instancia')
    on conflict (tenant_id, ambito, empresa_simulada, conversacion) do update set estado = excluded.estado, instancia = excluded.instancia, version = m.version + 1, actualizado_en = clock_timestamp();
  end if;
  insert into luna_lab.aprendizaje_pendiente(tenant_id, examen_id, unidad, tipo, pregunta)
    select distinct e.tenant_id, e.id, p_clave, a->>'tipo', left(a->>'pregunta', 200) from jsonb_path_query(p_resultado, '$.turnos[*].aprendizaje[*]') a where a->>'tipo' is not null;
  update luna_lab.examenes set sin_avance = 0, motivo = coalesce(left(p_corte, 300), motivo),
    estado = case when p_corte is not null and estado in ('VALIDANDO','PILOTO','EN_EJECUCION') then 'BLOQUEADO' else estado end where id = p_examen;
  return true;
end $$;

create function public.luna_lab_memoria(p_examen uuid, p_trabajador uuid, p_empresa uuid, p_conversacion text) returns jsonb
language sql stable security definer set search_path = '' as
$$ select m.estado from luna_lab.memoria m join luna_lab.examenes e on e.id = p_examen and e.trabajador = p_trabajador and m.tenant_id = e.tenant_id and m.ambito = e.codigo
    where m.empresa_simulada = p_empresa and m.conversacion = p_conversacion $$;

create function public.luna_lab_resultados(p_examen uuid, p_trabajador uuid) returns jsonb
language sql stable security definer set search_path = '' as
$$ select coalesce(jsonb_object_agg(u.clave, u.resultado), '{}'::jsonb) from luna_lab.unidades u join luna_lab.examenes e on e.id = u.examen_id and e.trabajador = p_trabajador where e.id = p_examen and u.estado = 'COMPLETADO' $$;

create function public.luna_lab_pendientes(p_examen uuid, p_trabajador uuid) returns integer
language sql stable security definer set search_path = '' as
$$ select count(*)::integer from luna_lab.unidades u join luna_lab.examenes e on e.id = u.examen_id and e.trabajador = p_trabajador where e.id = p_examen and u.estado <> 'COMPLETADO' $$;

/* Devuelve el trabajo. Si queda algo, encadena otra ejecución; si no, cierra el examen con su resumen. */
create function public.luna_lab_soltar(p_examen uuid, p_trabajador uuid, p_final jsonb default null, p_bloqueo text default null) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare e luna_lab.examenes; v_pend integer; v_err integer;
begin
  select * into e from luna_lab.examenes where id = p_examen for update;
  if e.trabajador is distinct from p_trabajador or p_trabajador is null then return 'ajeno'; end if;
  update luna_lab.unidades set estado = case when p_bloqueo is null then 'PENDIENTE' else 'ERROR' end, trabajador = null, error = left(p_bloqueo, 300),
    intentos = case when p_bloqueo is null then greatest(intentos - 1, 0) else intentos end where examen_id = p_examen and trabajador = p_trabajador and estado = 'EN_EJECUCION';
  update luna_lab.examenes set trabajador = null, ocupado_hasta = null where id = p_examen;
  if e.estado not in ('VALIDANDO','PILOTO','EN_EJECUCION') then return e.estado; end if;
  if p_bloqueo is not null or e.sin_avance >= 5 then
    update luna_lab.examenes set estado = 'BLOQUEADO', motivo = coalesce(left(p_bloqueo, 300), 'cinco ejecuciones seguidas sin avanzar') where id = p_examen; return 'BLOQUEADO'; end if;
  select count(*) filter (where estado in ('PENDIENTE','EN_EJECUCION')), count(*) filter (where estado = 'ERROR') into v_pend, v_err from luna_lab.unidades where examen_id = p_examen;
  if v_pend > 0 or (v_err = 0 and p_final is null) then
    -- Avanzando: sigue de inmediato. Sin avanzar (proveedor o base con fallas): espera al despachador del minuto.
    if e.sin_avance <= 1 then perform luna_lab.despachar_examen(p_examen); end if;
    return 'continua'; end if;
  if v_err > 0 then update luna_lab.examenes set estado = 'ERROR', motivo = v_err || ' unidades sin terminar', terminado_en = now() where id = p_examen; return 'ERROR'; end if;
  update luna_lab.examenes set estado = case when e.tipo in ('piloto','verificacion') and not coalesce((p_final->>'aprobado')::boolean, false) then 'BLOQUEADO' else 'COMPLETADO' end,
    aprobado = coalesce((p_final->>'aprobado')::boolean, false), resumen = p_final, motivo = nullif(left(p_final->>'motivo', 300), ''), terminado_en = now() where id = p_examen;
  perform luna_lab.despachar();   -- arranca de una vez el siguiente de la cadena, o se apaga
  return 'COMPLETADO';
end $$;

/* Inventario REAL, solo lectura: las funciones de Ventas con la identidad de un usuario cuya empresa activa es la del laboratorio.
   STABLE → PostgREST la corre en una transacción READ ONLY; además la función lo impone y lo comprueba. */
create function public.luna_lab_inventario(p_tenant uuid, p_op text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid; r jsonb;
begin
  perform set_config('transaction_read_only', 'on', true);
  if current_setting('transaction_read_only') <> 'on' then raise exception 'no es solo lectura'; end if;
  if not exists (select 1 from luna_lab.empresas where tenant_id = p_tenant) then raise exception 'Empresa sin laboratorio' using errcode = '42501'; end if;
  if p_op = 'solo_lectura' then return to_jsonb(current_setting('transaction_read_only')); end if;
  select user_id into v_uid from public.usuario_tenant_activo where tenant_id = p_tenant order by user_id limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', v_uid)::text, true);
  perform set_config('request.jwt.claim.sub', coalesce(v_uid::text, ''), true);
  if public.get_user_tenant() is distinct from p_tenant then raise exception 'la identidad de lectura no resolvió la empresa'; end if;
  if p_op = 'buscar' then
    select coalesce(jsonb_agg(to_jsonb(g)), '[]'::jsonb) into r
      from public.get_productos_paginados(least((p->>'limite')::integer, 100), 0, left(p->>'termino', 200), left(p->>'marca', 200), left(p->>'modelo', 200), coalesce((p->>'incluirCero')::boolean, true)) g;
  elsif p_op = 'presentaciones' then
    select coalesce(jsonb_agg(jsonb_build_object('producto_id', pr.producto_id, 'tipo', pr.tipo, 'cantidad', pr.cantidad, 'precio1', pr.precio1, 'afecta_ft', pr.afecta_ft)), '[]'::jsonb) into r
      from public.presentaciones pr join public.productos q on q.id = pr.producto_id where q.tenant_id = p_tenant and pr.producto_id in (select x::uuid from jsonb_array_elements_text(p->'ids') x);
  elsif p_op = 'equivalentes' then
    if not exists (select 1 from public.productos where id = (p->>'id')::uuid and tenant_id = p_tenant) then return '[]'::jsonb; end if;
    select coalesce(jsonb_agg(to_jsonb(g)), '[]'::jsonb) into r from public.sugerir_equivalentes_disponibles((p->>'id')::uuid) g;
  elsif p_op = 'suplidor' then
    select coalesce(jsonb_agg(distinct q.codigo), '[]'::jsonb) into r from public.productos q join public.producto_suplidor_equivalencias e on e.producto_id = q.id and e.tenant_id = q.tenant_id
      join public.suplidores_locales s on s.id = e.suplidor_local_id and s.tenant_id = q.tenant_id
      where q.tenant_id = p_tenant and q.codigo in (select jsonb_array_elements_text(p->'codigos')) and s.activo and e.disponible and e.existencia_suplidor >= 1 and e.actualizado_at > now() - interval '24 hours';
  elsif p_op = 'metadatos' then
    select jsonb_build_object('marcas', (select coalesce(jsonb_agg(nombre), '[]'::jsonb) from public.marcas where tenant_id = p_tenant), 'modelos', (select coalesce(jsonb_agg(nombre), '[]'::jsonb) from public.modelos where tenant_id = p_tenant),
      'tienda', (select jsonb_build_object('nombre', nombre, 'direccion1', direccion1, 'crm_agente_info', crm_agente_info) from public.config_empresa where tenant_id = p_tenant)) into r;
  else raise exception 'operación no permitida'; end if;
  return r;
end $$;

-- ── Administrador (con su sesión) ──────────────────────────────────────────
create function luna_lab.administrador() returns uuid language plpgsql stable security definer set search_path = '' as $$
declare t uuid := public.get_user_tenant(); u uuid := auth.uid();
begin
  if t is null or u is null then raise exception 'Sin empresa activa' using errcode = '42501'; end if;
  if not exists (select 1 from luna_lab.empresas where tenant_id = t) then raise exception 'El laboratorio no está disponible para esta empresa' using errcode = '42501'; end if;
  if not (exists (select 1 from public.profiles where id = u and tenant_id = t and role in ('owner','admin')) or exists (select 1 from public.usuarios_empresas where user_id = u and tenant_id = t and rol in ('owner','admin')))
    then raise exception 'Solo el dueño o administrador' using errcode = '42501'; end if;
  return t;
end $$;

create function public.luna_lab_panel(p_accion text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare t uuid := luna_lab.administrador(); v_ex uuid; v_id uuid; v_prev uuid; x text; r jsonb;
begin
  if p_accion = 'estado' then
    return jsonb_build_object('empresa', t,
      'presupuesto', (select jsonb_build_object('limite', b.limite_usd, 'gastado', b.gastado_usd, 'gastado_oficial', b.gastado_oficial_usd, 'llamadas', b.llamadas,
        'reservado', (select coalesce(sum(reserva_usd), 0) from luna_lab.llamadas where etapa = b.etapa and estado = 'reservada')) from luna_lab.presupuestos b where etapa = '2.9.2.3-C'),
      'examenes', (select coalesce(jsonb_agg(z order by z->>'codigo' desc), '[]'::jsonb) from (
        select jsonb_build_object('id', e.id, 'codigo', e.codigo, 'tipo', e.tipo, 'estado', e.estado, 'aprobado', e.aprobado, 'motivo', e.motivo, 'huella', left(e.huella, 12), 'creado', e.creado_en, 'iniciado', e.iniciado_en, 'terminado', e.terminado_en,
          'total', (select count(*) from luna_lab.unidades where examen_id = e.id), 'hechas', (select count(*) from luna_lab.unidades where examen_id = e.id and estado = 'COMPLETADO'),
          'veredictos', (select coalesce(jsonb_object_agg(v, n), '{}'::jsonb) from (select veredicto v, count(*) n from luna_lab.unidades where examen_id = e.id and veredicto is not null group by 1) q),
          'costo', (select coalesce(sum(costo_oficial_usd), 0) from luna_lab.llamadas where examen_id = e.id)) z
        from luna_lab.examenes e where e.tenant_id = t and e.tipo <> 'privada' order by e.creado_en desc limit 30) s));
  elsif p_accion in ('pausar','reanudar','cancelar','detalle') then
    select id into v_ex from luna_lab.examenes where id = (p->>'examen')::uuid and tenant_id = t and tipo <> 'privada';
    if v_ex is null then raise exception 'Examen inexistente'; end if;
    if p_accion <> 'detalle' then return jsonb_build_object('ok', true, 'estado', luna_lab.cambiar_estado(v_ex, p_accion)); end if;
    return jsonb_build_object('examen', (select to_jsonb(e) - 'boleto_hash' - 'trabajador' - 'creado_por' from luna_lab.examenes e where id = v_ex),
      'unidades', (select coalesce(jsonb_agg(jsonb_build_object('clave', clave, 'contacto', contacto, 'estado', estado, 'turno', turno_actual, 'veredicto', veredicto, 'critica', critica, 'error', error, 'resultado', resultado) order by orden), '[]'::jsonb) from luna_lab.unidades where examen_id = v_ex));
  elsif p_accion = 'nuevo' then
    -- p.cadena = [{tipo, claves[]}]: cada uno espera a que el anterior termine aprobado.
    if jsonb_typeof(p->'cadena') is distinct from 'array' or jsonb_array_length(p->'cadena') not between 1 and 6 then raise exception 'Cadena inválida'; end if;
    for r in select value from jsonb_array_elements(p->'cadena') loop
      if coalesce(r->>'tipo', '') not in ('verificacion','piloto','examen100','envio830','morla','memoria') then raise exception 'Tipo inválido'; end if;
      v_id := luna_lab.crear_examen(t, r->>'tipo', array(select jsonb_array_elements_text(r->'claves')), v_prev, auth.uid()); v_prev := v_id;
    end loop;
    perform luna_lab.encender();
    return jsonb_build_object('ok', true, 'ultimo', v_id);
  elsif p_accion = 'correccion' then
    x := left(btrim(p->>'correccion'), 500); if coalesce(x, '') = '' then raise exception 'Escribe la corrección'; end if;
    insert into luna_lab.aprendizaje_pendiente(tenant_id, tipo, pregunta, correccion, creado_por) values (t, 'correccion_humana', left(p->>'pregunta', 200), x, auth.uid());
    return jsonb_build_object('ok', true);
  elsif p_accion = 'aprendizaje' then
    return (select coalesce(jsonb_agg(to_jsonb(a) - 'creado_por' - 'tenant_id'), '[]'::jsonb) from (select * from luna_lab.aprendizaje_pendiente where tenant_id = t order by id desc limit 300) a);
  end if;
  raise exception 'Acción inválida';
end $$;

/* Conversación privada del administrador: un turno a la vez, con el mismo presupuesto. La función la llama con la SESIÓN del administrador. */
create function public.luna_lab_privada(p_conversacion text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare t uuid := luna_lab.administrador(); e luna_lab.examenes; v_trab uuid := gen_random_uuid(); v_id uuid;
begin
  if coalesce(p_conversacion, '') !~ '^LAB-[A-Z]+-([0-9]{4}|[0-9]{13})$' then raise exception 'Conversación inválida'; end if;
  perform pg_advisory_xact_lock(hashtext('luna_lab_privada'));
  select id into v_id from luna_lab.examenes where tenant_id = t and tipo = 'privada' order by creado_en limit 1;
  if v_id is null then v_id := luna_lab.crear_examen(t, 'privada', array['privada'], null, auth.uid()); end if;
  select * into e from luna_lab.examenes where id = v_id for update;
  if e.ocupado_hasta > clock_timestamp() then return jsonb_build_object('ok', false, 'motivo', 'ocupado'); end if;
  update luna_lab.examenes set estado = 'EN_EJECUCION', trabajador = v_trab, ocupado_hasta = clock_timestamp() + interval '140 seconds' where id = v_id;
  return jsonb_build_object('ok', true, 'examen', v_id, 'trabajador', v_trab, 'tenant', t,
    'estado', (select m.estado from luna_lab.memoria m where m.tenant_id = t and m.ambito = 'privada' and m.empresa_simulada = t and m.conversacion = p_conversacion));
end $$;
create function public.luna_lab_privada_guardar(p_examen uuid, p_trabajador uuid, p_conversacion text, p_estado jsonb) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare e luna_lab.examenes;
begin
  select * into e from luna_lab.examenes where id = p_examen and tipo = 'privada' and trabajador = p_trabajador for update;
  if e.id is null then return false; end if;
  if jsonb_typeof(p_estado) = 'object' then
    insert into luna_lab.memoria as m (tenant_id, ambito, conversacion, empresa_simulada, estado) values (e.tenant_id, 'privada', p_conversacion, e.tenant_id, p_estado)
    on conflict (tenant_id, ambito, empresa_simulada, conversacion) do update set estado = excluded.estado, version = m.version + 1, actualizado_en = clock_timestamp();
  end if;
  update luna_lab.examenes set trabajador = null, ocupado_hasta = null where id = p_examen;
  return true;
end $$;

/* Conservación: a mano (no hay tarea recurrente). Nunca borra el presupuesto ni exámenes activos. */
create function luna_lab.purgar(p_dias integer default 180) returns integer language plpgsql volatile security definer set search_path = '' as $$
declare n integer;
begin
  if p_dias is null or p_dias < 30 then raise exception 'mínimo 30 días'; end if;
  delete from luna_lab.memoria where actualizado_en < now() - make_interval(days => p_dias);
  update luna_lab.llamadas set respuesta = null, estado = case when estado = 'cobrada' then 'archivada' else estado end where cerrado_en < now() - make_interval(days => p_dias);
  delete from luna_lab.examenes where estado in ('COMPLETADO','CANCELADO','ERROR','BLOQUEADO') and creado_en < now() - make_interval(days => p_dias);
  get diagnostics n = row_count; return n;
end $$;

-- ── Permisos mínimos ───────────────────────────────────────────────────────
revoke all on all functions in schema luna_lab from public, anon, authenticated, service_role;
do $$ declare f record; begin
  for f in select p.oid::regprocedure::text s, p.proname n from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'luna\_lab\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f.s);
    execute format('grant execute on function %s to %I', f.s, case when f.n in ('luna_lab_panel','luna_lab_privada') then 'authenticated' else 'service_role' end);
  end loop; end $$;

commit;
SELECT public.registrar_migracion('luna_lab_2923c.sql');
