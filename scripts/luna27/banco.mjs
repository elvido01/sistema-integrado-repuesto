// Banco de pruebas de la etapa 2.7: PostgreSQL 17 real, aislado, temporal.
// Instala los mismos archivos SQL que producción sobre un esquema mínimo de
// MotoFlow (solo las columnas que la 2.7 lee). Sin red, sin datos reales.
//
// Requisito (Windows, una vez):
//   npm install --prefix node_modules/bench/pg27 --ignore-scripts --no-save \
//     @embedded-postgres/windows-x64@17.12.0-beta.19 pg@8
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, unlinkSync, rmSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from '../../node_modules/bench/pg27/node_modules/pg/lib/index.js';

export const A = '00000000-0000-0000-0000-000000000001'; // empresa piloto (simulada)
export const B = '00000000-0000-0000-0000-0000000000b2'; // otra empresa
export const ADMIN_A = '0a000000-0000-0000-0000-00000000000a';
export const ADMIN_B = '0b000000-0000-0000-0000-00000000000b';
export const VENDEDOR_A = '0c000000-0000-0000-0000-00000000000c';
export const H = 3600000;
// Miércoles 16/12/2026 11:00 hora dominicana.
export const T = Date.parse('2026-12-16T15:00:00Z');
export const iso = (ms) => new Date(ms).toISOString();

const ESQUEMA = `
create role anon; create role authenticated; create role service_role;
create schema auth;
-- 2.8.2.1: usuarios de Auth (bloqueado / eliminado = sin acceso).
create table auth.users(id uuid primary key, banned_until timestamptz, deleted_at timestamptz);
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claims', true)::jsonb->>'sub','')::uuid $$;
create schema cron; create table cron.llamadas(nombre text, horario text, comando text);
create table cron.job(jobname text primary key, schedule text, command text);
create function cron.schedule(a text, b text, c text) returns bigint language sql as
  $$ insert into cron.llamadas values (a,b,c);
     insert into cron.job values (a,b,c) on conflict (jobname) do update set schedule = b, command = c; select 1::bigint $$;
create function cron.unschedule(a text) returns boolean language sql as $$ delete from cron.job where jobname = a returning true $$;
create schema net; create table net.llamadas(id bigserial, url text, headers jsonb);
create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds int) returns bigint
  language sql as $$ insert into net.llamadas(url, headers) values (url, headers) returning id $$;

create table t_reloj(ahora timestamptz not null);
create table t_stock(producto uuid primary key, n numeric);
create table t_excluidas(chat uuid primary key);

create table tenants(id uuid primary key, nombre text);
create table profiles(id uuid primary key, tenant_id uuid, role text, full_name text);
create table usuarios_empresas(id uuid default gen_random_uuid(), user_id uuid, tenant_id uuid, rol text);
-- Empresa activa: la del perfil, o la elegida con el selector (claim «tenant» de la prueba).
create function get_user_tenant() returns uuid language sql stable security definer as
  $$ select coalesce(nullif(current_setting('request.jwt.claims', true)::jsonb->>'tenant', '')::uuid,
                   (select tenant_id from public.profiles where id = auth.uid())) $$;
create table config_empresa(tenant_id uuid primary key, feat_seguimiento_auto boolean, crm_agente_modo text, nombre text);
create schema vault; create table vault.decrypted_secrets(name text, decrypted_secret text);
create table correos_pendientes(id bigserial primary key, empresa_id uuid, para text, tipo text, asunto text, html text);
create table crm_ia_config(tenant_id uuid primary key, modo text);
create table zernio_cuentas(zernio_account_id text, tenant_id uuid, platform text, activo boolean);
create table zernio_conversacion_tel(tenant_id uuid, zernio_conversation_id text, telefono text, creado_at timestamptz default now());
create table clientes(id uuid primary key default gen_random_uuid(), tenant_id uuid, nombre text, telefono text,
  activo boolean default true, updated_at timestamptz default now());
create table vendedores(id uuid primary key default gen_random_uuid(), tenant_id uuid, nombre text, activo boolean default true);
create table sales_conversations(id uuid primary key default gen_random_uuid(), tenant_id uuid, platform text,
  customer_name text, customer_phone text, assigned_to uuid, cliente_id uuid, cotizacion_id uuid,
  last_message_preview text, metadata jsonb);
create table sales_messages(id uuid primary key default gen_random_uuid(), tenant_id uuid, conversation_id uuid,
  platform text default 'whatsapp', sender_type text, message_type text default 'text', message_text text,
  status text, external_message_id text, raw_data jsonb, enviado_en timestamptz,
  created_at timestamptz not null default now(), unique (tenant_id, platform, external_message_id));
create table crm_whatsapp_contacts(id uuid default gen_random_uuid(), tenant_id uuid, cliente_id uuid, phone text, wa_id text);
create table solicitudes_clientes(id uuid default gen_random_uuid(), tenant_id uuid, cliente_id uuid, phone_normalized text,
  cliente_telefono text, estado text, created_at timestamptz default now());
create table crm_seguimiento(id uuid primary key default gen_random_uuid(), tenant_id uuid, conversation_id uuid,
  cliente_id uuid, cliente_nombre text, telefono text, producto_id uuid, estado text, prioridad text, proxima_accion text,
  factura_id uuid, solicitud_id uuid, creado_por text, creado_en timestamptz, actualizado_en timestamptz);
create table productos(id uuid primary key default gen_random_uuid(), tenant_id uuid, descripcion text, codigo text, medida text);
-- 2.8.2.1: permisos por módulo (misma forma que producción).
create table user_module_permissions(id bigserial primary key, user_id uuid, module_key text,
  can_view boolean default true, can_edit boolean default false);
create function get_stock_actual(producto_uuid uuid) returns numeric language sql stable as
  $$ select coalesce((select n from public.t_stock where producto = producto_uuid), 5) $$;
create table facturas(id uuid primary key default gen_random_uuid(), tenant_id uuid, cliente_id uuid, fecha timestamptz,
  total numeric default 1000, estado text default 'PAGADA', vendedor_id uuid, created_at timestamptz default now(),
  numero text, canal_origen text, usuario_id uuid);
create table facturas_detalle(id uuid default gen_random_uuid(), factura_id uuid, tenant_id uuid, producto_id uuid,
  cantidad numeric default 1, precio numeric default 1000, importe numeric default 1000, codigo text, descripcion text);
create table devoluciones(id uuid primary key default gen_random_uuid(), tenant_id uuid, factura_id uuid, total_devolucion numeric,
  created_at timestamptz default now());
create table devoluciones_detalle(id uuid default gen_random_uuid(), devolucion_id uuid, tenant_id uuid, producto_id uuid, cantidad numeric);
create table pedidos(id uuid default gen_random_uuid(), tenant_id uuid, cliente_id uuid, estado text,
  created_at timestamptz default now(), updated_at timestamptz default now());
create table cotizaciones(id uuid primary key default gen_random_uuid(), tenant_id uuid, cliente_id uuid, estado text,
  created_at timestamptz default now());
create table cotizaciones_detalle(id uuid default gen_random_uuid(), cotizacion_id uuid, tenant_id uuid, producto_id uuid,
  cantidad numeric, unidad text);
create table crm_agente_acciones(id uuid default gen_random_uuid(), tenant_id uuid, conversation_id uuid, decision text,
  intencion text, motivo text, pregunta text, modelo text,
  enviado_message_id uuid, herramientas jsonb, created_at timestamptz default now());
create table crm_no_seguir(id uuid primary key default gen_random_uuid(), tenant_id uuid, nombre text, telefono text,
  motivo text, creado_por text, creado_at timestamptz default now());
create function _ia_conversacion_excluida(p_conv uuid) returns boolean language sql stable as
  $$ select exists(select 1 from public.t_excluidas where chat = p_conv) $$;
create function _crm_agente_plan_ok(p_tenant uuid) returns boolean language sql stable as 'select true';
create function crm_texto_es_precio(p_texto text) returns boolean language sql immutable as
  $$ select p_texto ~ 'RD\\$' $$;
create function registrar_migracion(p text) returns text language sql as $$ select p $$;
grant usage on schema public to authenticated, anon, service_role;
`;

// 2.8.3-C: forma mínima de luna_prod (lo único que lee la migración 283c).
const LUNA_PROD_MIN = `
create schema if not exists luna_prod;
create table if not exists luna_prod.decisiones(id uuid primary key default gen_random_uuid(), tenant_id uuid, conversation_id uuid,
  message_id uuid, modo text, accion text, enviado boolean, enviado_message_id uuid, creado_en timestamptz default now());
create table if not exists luna_prod.contacto_modo(tenant_id uuid, clave text, modo text, pausa_hasta timestamptz, motivo text,
  conversation_id uuid, cambiado_por uuid, cambiado_en timestamptz default now(), primary key (tenant_id, clave));
`;
// Copia exacta de public.crm_texto_es_precio de producción (lectura del 15/12/2026).
const PRECIO_PRODUCCION = `create or replace function public.crm_texto_es_precio(p_texto text) returns boolean
  language sql immutable as $f$ SELECT COALESCE(p_texto, '') ~* (
       'rd\\$|\\$\\s*\\d|cotizaci'
    || '|(^|[^0-9])\\d{1,3},\\d{3}([^0-9]|$)'
    || '|(^|\\s)(a|en|por|los|son|vale|cuesta|precio|sale)\\s+\\d{3,6}([^0-9]|$)'
    || '|^\\s*\\d{3,6}([.,]\\d+)?\\s*$') $f$`;

const DATOS_BASE = `
insert into tenants values ('${A}','EMPRESA PILOTO'), ('${B}','OTRA EMPRESA');
insert into profiles values ('${ADMIN_A}','${A}','admin'), ('${ADMIN_B}','${B}','admin'), ('${VENDEDOR_A}','${A}','vendedor');
insert into config_empresa values ('${A}', true, 'auto_limitado', 'REPUESTOS MORLA'), ('${B}', true, 'auto_limitado', 'OTRA');
insert into vault.decrypted_secrets values ('luna_morla_destino', 'destino-de-prueba@invalid');
insert into crm_ia_config values ('${A}','luna'), ('${B}','luna');
insert into zernio_cuentas values ('cuenta-a','${A}','whatsapp',true), ('cuenta-b','${B}','whatsapp',true);
`;

export async function iniciarBanco({ silencioso = true, sinInstalar = false, sin277 = false, sin2812 = false, sin2821 = false, sin283 = false, sin283b1 = false, sin283b23 = false, sin283b31 = false, sin283c = false, sql283c = null } = {}) {
  const root = resolve('node_modules/bench/pg27');
  const dir = mkdtempSync(root + '/test-');
  const port = 49000 + Math.floor(Math.random() * 10000);
  const password = randomUUID();
  const stdio = silencioso ? 'ignore' : 'inherit';
  const run = (cmd, ...args) => execFileSync(resolve(root, 'node_modules/@embedded-postgres/windows-x64/native/bin', cmd + '.exe'),
    ['-D', dir + '/data', ...args], { windowsHide: true, stdio });
  writeFileSync(dir + '/pw', password + '\n');
  try { run('initdb', '-U', 'postgres', '-A', 'scram-sha-256', '--pwfile=' + dir + '/pw', '-E', 'UTF8', '--locale=C'); }
  finally { unlinkSync(dir + '/pw'); }
  run('pg_ctl', '-l', dir + '/log', '-o', `-h 127.0.0.1 -p ${port} -F -c max_connections=150`, '-w', 'start');
  // Si el proceso termina sin cerrar el banco (fallo no previsto), se detiene
  // igual: no quedan PostgreSQL huérfanos. Un fallo al detener se informa.
  let cerrado = false;
  process.on('exit', () => {
    if (cerrado) return;
    try { run('pg_ctl', '-m', 'immediate', '-w', 'stop'); rmSync(dir, { recursive: true, force: true }); }
    catch (e) { console.error('No se pudo detener el banco de pruebas:', dir, e.message); }
  });
  // Un corte por señal (timeout, Ctrl+C) también pasa por 'exit'.
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(s, () => process.exit(130));
  const pool = new pg.Pool({ host: '127.0.0.1', port, user: 'postgres', database: 'postgres', password, max: 120 });
  // Conexiones que mueren con un reinicio de la base: se CUENTAN (no se ocultan).
  const erroresPool = [];
  pool.on('error', (e) => { erroresPool.push(String(e.code || e.message)); });
  const q = (sql, args) => pool.query(sql, args);
  await q(ESQUEMA);
  await q(DATOS_BASE);

  const migracion = readFileSync('sql/luna_seguimiento_27.sql', 'utf8');
  const cron = readFileSync('sql/luna_seguimiento_27_cron.sql', 'utf8');
  // 2.7.7 se instala encima de la 2.7, igual que en producción.
  const m277 = sin277 ? null : readFileSync('sql/luna_seguimiento_277.sql', 'utf8');
  // 2.8.1/2.8.2 encima de la 2.7.7, igual que en producción.
  const m2812 = sin277 || sin2812 ? null : readFileSync('sql/luna_seguimiento_2812.sql', 'utf8');
  // 2.8.2.1 encima de la 2.8.1/2.8.2 (si el archivo existe), igual que en producción.
  const m2821 = !m2812 || sin2821 || !existsSync('sql/luna_seguimiento_2821.sql') ? null
    : readFileSync('sql/luna_seguimiento_2821.sql', 'utf8');
  // 2.8.3-A/B encima de la 2.8.2.1 (si el archivo existe), igual que en producción.
  const m283 = !m2821 || sin283 || !existsSync('sql/luna_seguimiento_283.sql') ? null
    : readFileSync('sql/luna_seguimiento_283.sql', 'utf8');
  // 2.8.3-B.1 encima de la 2.8.3 (si el archivo existe), igual que en producción.
  const m283b1 = !m283 || sin283b1 || !existsSync('sql/luna_consentimiento_283b1.sql') ? null
    : readFileSync('sql/luna_consentimiento_283b1.sql', 'utf8');
  // 2.8.3-B.2/B.3 encima de la B.1 (si el archivo existe), igual que en producción.
  const m283b23 = !m283b1 || sin283b23 || !existsSync('sql/luna_seguimiento_283b23.sql') ? null
    : readFileSync('sql/luna_seguimiento_283b23.sql', 'utf8');
  // 2.8.3-B.3.1 (identidad de la operación en el control final) encima de la B.2/B.3.
  const m283b31 = !m283b23 || sin283b31 || !existsSync('sql/luna_seguimiento_283b31.sql') ? null
    : readFileSync('sql/luna_seguimiento_283b31.sql', 'utf8');
  // 2.8.3-C (consentimiento real por botones) encima de la B.3.1. Lee luna_prod (decisiones y modos de contacto):
  // el banco crea su forma mínima.
  const m283c = !m283b31 || sin283c || !existsSync('sql/luna_seguimiento_283c.sql') ? null
    : (sql283c ?? readFileSync('sql/luna_seguimiento_283c.sql', 'utf8'));   // sql283c: texto de otra versión (prueba «antes» de la C.1)
  // Suites ANTERIORES (hasta la B.1) prueban flujos con consentimientos ESCRITOS; desde la B.2
  // solo el botón autoriza. Modo compatible (SOLO del banco): el permiso efectivo vuelve a ser el
  // consentimiento escrito. La suite B.2/B.3 lo apaga y prueba el control real.
  const compat283b2 = !!m283b23 && process.env.LUNA283B2_COMPAT !== '0';
  // Suites ANTERIORES con la 2.8.3 instalada: el piloto de caja queda activo
  // en la empresa A y todo usuario de A con ventas (y los administradores de
  // prueba) participa. Andamiaje SOLO del banco (fuera de las funciones de
  // producción); la suite 2.8.3 lo apaga y prueba el control real.
  const compat283 = !!m283 && process.env.LUNA283_COMPAT !== '0';
  const instalar = async () => {
    await q(migracion);
    await q(cron);
    if (m277) await q(m277);
    if (m2812) await q(m2812);
    if (m2821) await q(m2821);
    if (m283) await q(m283);
    if (m283b1) await q(m283b1);
    // El permiso de tel_rd que producción tiene desde el 16/12 (sql/luna_tel_rd_permiso.sql).
    if (existsSync('sql/luna_tel_rd_permiso.sql')) await q(readFileSync('sql/luna_tel_rd_permiso.sql', 'utf8'));
    if (m283b23) { await q(m283b23); if (m283b31) await q(m283b31); if (m283c) { await q(LUNA_PROD_MIN); await q(m283c); } await andamiajeB2(); }
    // El reloj de la base pasa a ser el de la prueba.
    await q(`create or replace function luna_privada.ahora() returns timestamptz language sql volatile
             set search_path = '' as $$ select ahora from public.t_reloj $$`);
  };
  // Andamiaje del modo compatible B.2 (renombra y envuelve; no toca la lógica real).
  const andamiajeB2 = async () => {
    // Vault mínimo como el de Supabase (solo en el banco): secretos con fecha y create/update_secret.
    await q(`alter table vault.decrypted_secrets add column if not exists created_at timestamptz not null default now();
      create table if not exists vault.secrets(id uuid primary key default gen_random_uuid(), name text unique, secret text);
      create or replace function vault.create_secret(s text, n text, d text default null) returns uuid language plpgsql as $c$
        declare k uuid; begin insert into vault.secrets(name, secret) values (n, s) returning id into k;
          insert into vault.decrypted_secrets(name, decrypted_secret) values (n, s); return k; end $c$;
      create or replace function vault.update_secret(k uuid, s text) returns void language plpgsql as $c$
        begin update vault.secrets set secret = s where id = k;
          update vault.decrypted_secrets set decrypted_secret = s where name = (select name from vault.secrets where id = k); end $c$;`);
    await q(`create table if not exists public.t_compat283b2(on_ boolean not null);
      insert into public.t_compat283b2 select ${compat283b2} where not exists (select 1 from public.t_compat283b2);
      drop function if exists luna_privada.permiso_boton_b2_real(uuid);
      alter function luna_privada.permiso_boton_b2(uuid) rename to permiso_boton_b2_real;
      create function luna_privada.permiso_boton_b2(p_opp uuid) returns uuid language sql stable set search_path = '' as $c$
        select case when (select on_ from public.t_compat283b2 limit 1)
          then (select luna_privada.consentimiento_vigente_277(o.empresa,
                  coalesce(o.telefono, (select luna_privada.tel_rd(f.telefono) from public.crm_seguimiento f where f.id = o.ficha),
                           (select luna_privada.tel_rd(h.customer_phone) from public.sales_conversations h where h.id = o.chat)),
                  o.id, o.producto) from luna_privada.oportunidades_27 o where o.id = p_opp)
          else luna_privada.permiso_boton_b2_real(p_opp) end $c$;
      create or replace function luna_privada.t_compat_b2() returns boolean language sql stable as $c$ select coalesce((select on_ from public.t_compat283b2 limit 1), false) $c$;
      create or replace function luna_privada.permiso_compat_b2() returns boolean language sql stable set search_path = '' as $c$ select luna_privada.t_compat_b2() $c$;
      drop function if exists luna_privada.permiso_reservar_b2_real(uuid, uuid);
      alter function luna_privada.permiso_reservar_b2(uuid, uuid) rename to permiso_reservar_b2_real;
      create function luna_privada.permiso_reservar_b2(p_opp uuid, p_intento uuid) returns boolean language sql volatile set search_path = '' as $c$
        select case when luna_privada.t_compat_b2() then true else luna_privada.permiso_reservar_b2_real(p_opp, p_intento) end $c$;
      drop function if exists luna_privada.permiso_transmitir_b2_real(uuid, uuid);
      alter function luna_privada.permiso_transmitir_b2(uuid, uuid) rename to permiso_transmitir_b2_real;
      create function luna_privada.permiso_transmitir_b2(p_opp uuid, p_intento uuid) returns boolean language sql stable set search_path = '' as $c$
        select case when luna_privada.t_compat_b2() then true else luna_privada.permiso_transmitir_b2_real(p_opp, p_intento) end $c$;`);
  };
  if (!sinInstalar) await instalar();
  if (m283) {
    // Andamiaje del modo compatible: quien recibe ventas en la empresa A pasa a
    // participar (solo mientras banco.compat283 esté encendido).
    await q(`create table if not exists public.t_compat283(on_ boolean not null);
      insert into public.t_compat283 values (${compat283});
      create or replace function public.t_compat283_permiso() returns trigger language plpgsql as $c$
      begin
        if (select on_ from public.t_compat283 limit 1) and new.module_key = 'ventas' and new.can_edit then
          insert into luna_privada.piloto_participantes_283(empresa, usuario, incorporado_en, incorporado_por)
          select p.tenant_id, new.user_id, now(), new.user_id from public.profiles p
           where p.id = new.user_id and p.tenant_id = '${A}'
             and not exists (select 1 from luna_privada.piloto_participantes_283 x where x.usuario = new.user_id and x.estado = 'activo')
          union select ue.tenant_id, new.user_id, now(), new.user_id from public.usuarios_empresas ue
           where ue.user_id = new.user_id and ue.tenant_id = '${A}'
             and not exists (select 1 from luna_privada.piloto_participantes_283 x where x.usuario = new.user_id and x.estado = 'activo');
        end if;
        return null;
      end $c$;
      drop trigger if exists t_compat283 on public.user_module_permissions;
      create trigger t_compat283 after insert on public.user_module_permissions for each row execute function public.t_compat283_permiso();`);
  }
  await q('insert into t_reloj values ($1)', [iso(T)]);

  const banco = {
    q, pool, instalar, con277: !!m277, con2812: !!m2812, con2821: !!m2821, con283: !!m283, con283b1: !!m283b1, con283b23: !!m283b23, con283b31: !!m283b31, con283c: !!m283c, compat283b2,
    async modoCompat283b2(v) { banco.compat283b2 = v; if (m283b23) await q('update public.t_compat283b2 set on_ = $1', [v]); }, erroresPool,
    /** Reinicio real de PostgreSQL (prueba de caída temporal de la base). */
    reiniciar: () => run('pg_ctl', '-m', 'fast', '-w', 'restart'),
    async cerrar() {
      cerrado = true;
      await pool.end();
      try { run('pg_ctl', '-m', 'fast', '-w', 'stop'); } finally { rmSync(dir, { recursive: true, force: true }); }
    },
    compat283,
    async modoCompat283(v) { banco.compat283 = v; if (m283) await q('update public.t_compat283 set on_ = $1', [v]); },
    reloj: (ms) => q('update t_reloj set ahora = $1', [iso(ms)]),
    async reset() {
      await q(`truncate luna_privada.oportunidades_27, luna_privada.intentos_27, luna_privada.eventos_27,
               luna_privada.vinculos_27, luna_privada.consentimientos_27, sales_conversations, sales_messages,
               crm_seguimiento, clientes, facturas, facturas_detalle, pedidos, cotizaciones, cotizaciones_detalle,
               crm_agente_acciones, crm_no_seguir, crm_whatsapp_contacts, solicitudes_clientes, zernio_conversacion_tel,
               productos, t_stock, t_excluidas, vendedores, net.llamadas`);
      if (m277) await q('truncate luna_privada.aprobaciones_27, luna_privada.vinculos_venta_27');
      if (m2812) {
        await q(`truncate luna_privada.vinculos_caja_28, luna_privada.revocaciones_28, luna_privada.solicitudes_consentimiento_28,
                 devoluciones, devoluciones_detalle`);
        await q("delete from luna_privada.plantillas_28 where origen = 'empresa'");
        await q('update config_empresa set feat_luna_vinculacion_caja = false');
        await q('update luna_privada.config_27 set revocacion_desde = null, solo_plantillas_sistema = true');
      }
      if (m2821) await q('truncate luna_privada.suspensiones_2821, luna_privada.preferencias_canal_2821');
      if (m283) {
        await q('truncate luna_privada.piloto_caja_283, luna_privada.piloto_participantes_283, luna_privada.piloto_historial_283');
        if (m283b23) {
          await q('truncate luna_privada.b3_mensajes, luna_privada.b3_sesiones');
          await q(`delete from vault.decrypted_secrets where name like 'luna_prueba_interna%'; delete from vault.secrets where name like 'luna_prueba_interna%'`);
          await q(`update luna_privada.b3_config set habilitada = false, destinatario_hash = null, destinatario_mascara = null, autorizado_usuario = null, autorizacion_vence = null`);
        }
        if (m283b1) {
          await q('truncate luna_privada.b1_consentimientos, luna_privada.b1_botones, luna_privada.b1_eventos, luna_privada.b1_solicitudes');
          await q(`delete from luna_privada.consentimiento_b1 where empresa <> '${A}'`);
          await q(`update luna_privada.consentimiento_b1 set simulacion = true where empresa = '${A}'`);
        }
        if (banco.compat283) {
          await q(`insert into luna_privada.piloto_caja_283(empresa, estado, dias, inicio, fin) values
                   ('${A}', 'activo', 60, $1::timestamptz - interval '30 days', $1::timestamptz + interval '30 days')`, [iso(T)]);
          await q(`insert into luna_privada.piloto_participantes_283(empresa, usuario, incorporado_en, incorporado_por)
                   values ('${A}', '${ADMIN_A}', now(), '${ADMIN_A}'), ('${A}', '${VENDEDOR_A}', now(), '${ADMIN_A}')`);
        }
      }
      await q('truncate user_module_permissions');
      await q('delete from auth.users');
      await q(`delete from luna_privada.config_27 where empresa <> '${A}'`);
      await q(`update luna_privada.config_27 set modo = 'simulacion', horas_espera = 18, hora_inicio = 9, hora_fin = 18,
               dias = '{1,2,3,4,5,6}', dias_entre_cliente = 7, limite_diario = 20, plantilla_general = null,
               plantilla_producto = null, pausa = false, pausa_motivo = null, envio_real_autorizado = false`);
      // 2.7.7: detección desde el mensaje APAGADA por defecto (las suites de la
      // 2.7 prueban el camino de la ficha tal cual); la suite 2.7.7 la enciende.
      if (m277) await q(`update luna_privada.config_27 set deteccion_desde = null, aprobacion_horas = 4,
               margen_ventana_min = 60, consentimiento_auto = false, propuesta_consentimiento = null`);
      await banco.reloj(T);
      // Historial de ventas "con cliente": así la ausencia de factura es
      // verificable (menos de 20 % a cliente de contado) salvo que la prueba
      // diga lo contrario.
      await q(`with k as (insert into clientes(tenant_id, nombre, telefono) values ('${A}','Cliente Habitual','8295559999') returning id)
               insert into facturas(tenant_id, cliente_id, fecha) select '${A}', k.id, $1::timestamptz - (i || ' days')::interval
               from k, generate_series(1, 10) i`, [iso(T)]);
    },
    /**
     * Una cotización sin respuesta, como la deja el proceso viejo del CRM.
     * o: { empresa, tel, telFmt, cliente:'telefono'|'ninguno'|'ficha', consentimiento:true,
     *      precioMs, ultimoClienteMs, producto:'texto pieza', productoId, chats:1 }
     */
    async caso(o = {}) {
      const empresa = o.empresa ?? A;
      const tel = o.tel ?? '8095550100';
      const precio = o.precioMs ?? T - 20 * H;
      const ultimo = o.ultimoClienteMs ?? T - 21 * H;
      const n = randomUUID().slice(0, 8);
      let cliente = null;
      if ((o.cliente ?? 'telefono') === 'telefono') {
        cliente = (await q(`insert into clientes(tenant_id, nombre, telefono) values ($1,'Cliente '||$2,$3) returning id`,
          [empresa, n, o.telefonoCliente ?? tel])).rows[0].id;
      }
      const chat = (await q(`insert into sales_conversations(tenant_id, platform, customer_name, customer_phone, cliente_id,
          cotizacion_id, last_message_preview, metadata) values ($1,'whatsapp','Cliente chat',$2,$3,$4,'último',
          jsonb_build_object('source','zernio','zernio_conversation_id','zc-'||$5::text,'zernio_account_id',$6::text))
          returning id`, [empresa, o.telFmt === undefined ? tel : o.telFmt, o.clienteEnChat ? cliente : null,
          o.cotizacion ?? null, n, empresa === A ? 'cuenta-a' : 'cuenta-b'])).rows[0].id;
      await q(`insert into sales_messages(tenant_id, conversation_id, sender_type, status, message_text, created_at)
               values ($1,$2,'user','received',$3,$4)`, [empresa, chat, o.pregunta ?? 'buenas, cuánto vale el kit de arrastre', iso(ultimo)]);
      const precioMsg = (await q(`insert into sales_messages(tenant_id, conversation_id, sender_type, status, message_text, created_at)
               values ($1,$2,'agent','sent','Le sale en RD$ 1,450. ¿Se lo separo?',$3) returning id`, [empresa, chat, iso(precio)])).rows[0].id;
      if (o.producto !== null) {
        await q(`insert into crm_agente_acciones(tenant_id, conversation_id, decision, enviado_message_id, herramientas, created_at)
                 values ($1,$2,'respondio',$3,$4,$5)`, [empresa, chat, precioMsg,
          JSON.stringify([{ herramienta: 'buscar_piezas', argumentos: { texto: o.producto ?? 'kit de arrastre CG', limite: 8 }, resultados: 3 }]),
          iso(precio)]);
      }
      const ficha = (await q(`insert into crm_seguimiento(tenant_id, conversation_id, cliente_id, telefono, producto_id, estado,
               creado_por, creado_en, actualizado_en) values ($1,$2,$3,$4,$5,'precio_enviado','auto',$6,$6) returning id`,
        [empresa, chat, o.cliente === 'ficha' ? cliente : null, o.telFmt === undefined ? tel : o.telFmt,
         o.productoId ?? null, iso(precio + 18 * H + 300000)])).rows[0].id;
      const telNorm = (await q('select luna_privada.tel_rd($1) t', [o.telFmt === undefined ? tel : o.telFmt])).rows[0].t;
      if ((o.consentimiento ?? true) && telNorm) {
        await q(`insert into luna_privada.consentimientos_27(empresa, telefono, alcance, fuente)
                 values ($1,$2,'general','El cliente pidió que le escribieran (prueba)')`, [empresa, telNorm]);
      }
      return { chat, ficha, precioMsg, cliente, tel: telNorm, n, empresa };
    },
    /** 2.7.7: la regla de «mensaje con precio» de producción (copiada el 15/12/2026). */
    usarPrecioDeProduccion: () => q(PRECIO_PRODUCCION),
    /** Mensaje en un chat (sender 'user' | 'agent'). */
    async mensaje(empresa, chat, sender, texto, ms, extra = {}) {
      return (await q(`insert into sales_messages(tenant_id, conversation_id, sender_type, status, message_text, message_type, raw_data, created_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
        [empresa, chat, sender, extra.status ?? (sender === 'user' ? 'received' : 'sent'), texto, extra.tipo ?? 'text',
         extra.raw === undefined || extra.raw === null ? null : JSON.stringify(extra.raw), iso(ms)])).rows[0].id;
    },
    /**
     * 2.7.7: cotización que se detecta desde el MENSAJE (sin ficha del CRM).
     * o: { empresa, tel, precioMs, ultimoClienteMs, texto, sender, status, tipo, raw, producto,
     *      plataforma, grupo, sinPregunta, sinCliente, consentimiento, pregunta }
     */
    async casoMensaje(o = {}) {
      const empresa = o.empresa ?? A;
      const tel = o.tel ?? '8095550100';
      const precio = o.precioMs ?? T - 2 * H;
      const n = randomUUID().slice(0, 8);
      const cliente = o.sinCliente ? null
        : (await q(`insert into clientes(tenant_id, nombre, telefono) values ($1, 'Cliente ' || $2, $3) returning id`, [empresa, n, tel])).rows[0].id;
      const meta = { source: 'zernio', zernio_conversation_id: 'zc-' + n, zernio_account_id: empresa === A ? 'cuenta-a' : 'cuenta-b' };
      if (o.grupo) meta.grupo = true;
      const chat = (await q(`insert into sales_conversations(tenant_id, platform, customer_name, customer_phone, metadata)
           values ($1, $2, 'Cliente chat', $3, $4) returning id`, [empresa, o.plataforma ?? 'whatsapp', tel, JSON.stringify(meta)])).rows[0].id;
      if (!o.sinPregunta) {
        await banco.mensaje(empresa, chat, 'user', o.pregunta ?? 'buenas, cuánto vale la cadena', o.ultimoClienteMs ?? precio - 600000);
      }
      const precioMsg = await banco.mensaje(empresa, chat, o.sender ?? 'agent', o.texto ?? 'Le sale en RD$ 1,450. ¿Se la separo?', precio,
        { status: o.status, tipo: o.tipo, raw: o.raw === undefined ? { autor: 'agente' } : o.raw });
      if (o.producto !== null) {
        await q(`insert into crm_agente_acciones(tenant_id, conversation_id, decision, enviado_message_id, herramientas, created_at)
                 values ($1, $2, 'respondio', $3, $4, $5)`, [empresa, chat, precioMsg,
          JSON.stringify([{ herramienta: 'buscar_piezas', argumentos: { texto: o.producto ?? 'cadena 428' }, resultados: 2 }]), iso(precio)]);
      }
      const telNorm = (await q('select luna_privada.tel_rd($1) t', [tel])).rows[0].t;
      if ((o.consentimiento ?? true) && telNorm) {
        await q(`insert into luna_privada.consentimientos_27(empresa, telefono, alcance, fuente)
                 values ($1, $2, 'general', 'Autorización de prueba (banco aislado)')`, [empresa, telNorm]);
      }
      return { chat, precioMsg, cliente, tel: telNorm, empresa };
    },
    evaluar: async () => (await q('select luna_privada.evaluar_27() r')).rows[0].r,
    opp: async (ficha) => (await q('select * from luna_privada.oportunidades_27 where ficha = $1', [ficha])).rows[0],
    llave: async () => (await q('select llave from luna_privada.ajustes_27')).rows[0].llave,
    async rpcServicio(nombre, args) {
      const llave = await banco.llave();
      const nombres = Object.keys(args);
      const sql = `select public.${nombre}(p_llave => $1${nombres.map((k, i) => `, ${k} => $${i + 2}`).join('')}) r`;
      return (await q(sql, [llave, ...nombres.map((k) => (args[k] !== null && typeof args[k] === 'object') ? JSON.stringify(args[k]) : args[k])])).rows[0].r;
    },
    /** Llama una función como un usuario autenticado de la app. */
    async comoUsuario(usuario, sql, args = [], { tenant } = {}) {
      const c = await pool.connect();
      try {
        // Todo usuario de prueba existe en Auth (activo) salvo que la prueba lo bloquee.
        if (usuario) await c.query('insert into auth.users(id) values ($1) on conflict do nothing', [usuario]);
        await c.query('begin');
        await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: usuario, role: 'authenticated', ...(tenant ? { tenant } : {}) })]);
        await c.query('set local role authenticated');
        const r = await c.query(sql, args);
        await c.query('commit');
        return r.rows[0]?.r;
      } catch (e) {
        await c.query('rollback');
        throw e;
      } finally { c.release(); }
    },
    async permitirEnvio(modo = 'automatico') {
      await q(`update luna_privada.config_27 set modo = $1, envio_real_autorizado = true where empresa = '${A}'`, [modo]);
    },
  };
  return banco;
}

/** Proveedor de mensajería falso: cuenta todo, no envía nada. */
export function proveedorFalso(comportamiento = 'ok') {
  const p = {
    envios: 0, lecturas: 0, enviados: [], modo: comportamiento, historialExtra: [],
    async enviar({ conversacion, texto, clave }) {
      p.envios++;
      const m = typeof p.modo === 'function' ? p.modo : null;
      if (m) return m({ conversacion, texto, clave, n: p.envios });
      if (p.modo === 'red') throw new Error('ECONNRESET');
      if (p.modo === 'colgado') return new Promise(() => {});
      const id = 'wamid.' + clave;
      p.enviados.push({ conversacion, texto, id, createdAt: new Date(T).toISOString() });
      if (p.modo === 'sin_id') return { ok: true, status: 200, body: { success: true, data: {} } };
      if (p.modo === 'rechazo') return { ok: false, status: 400, body: { error: 'window closed' } };
      return { ok: true, status: 200, body: { success: true, data: { messageId: id } } };
    },
    async historial({ conversacion }) {
      p.lecturas++;
      const mensajes = [...p.enviados, ...p.historialExtra].filter((m) => m.conversacion === conversacion)
        .map((m) => ({ id: m.id, message: m.texto, direction: 'outgoing', createdAt: m.createdAt }));
      return { ok: true, status: 200, body: { messages: mensajes } };
    },
  };
  return p;
}
