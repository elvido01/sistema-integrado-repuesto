// Luna 3.2.6-A — Postgres DESECHABLE (PGlite) con lo mínimo de la base y las migraciones 3.2.6 + 3.2.6-A. Datos inventados. No se conecta a Supabase.
//   PGLITE=<carpeta con node_modules/@electric-sql/pglite>  FUNCIONES=<json con las definiciones vigentes>
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
export const M = '00000000-0000-0000-0000-000000000001', O = '00000000-0000-0000-0000-000000000002';
export const U = { admin: '10000000-0000-0000-0000-000000000001', supervisor: '10000000-0000-0000-0000-000000000002', vendedorA: '10000000-0000-0000-0000-000000000003', vendedorB: '10000000-0000-0000-0000-000000000004', ajeno: '20000000-0000-0000-0000-000000000001' };
export const leerSql = (f) => readFileSync(new URL('../../sql/' + f, import.meta.url), 'utf8');
export async function crearBase({ carpeta = null, migrar = true } = {}) {
  const { PGlite } = await import(pathToFileURL(process.env.PGLITE + '/node_modules/@electric-sql/pglite/dist/index.js').href);
  const F = JSON.parse(readFileSync(process.env.FUNCIONES, 'utf8')), db = new PGlite(carpeta || undefined), q = async (s, p) => (await db.query(s, p)).rows;
  if (!(await q(`select to_regclass('public.profiles') t`))[0].t) {
    await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth; create schema luna_prod; create schema luna_conocimiento;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
create function public.get_user_tenant() returns uuid language sql stable as $$ select nullif(current_setting('t.tenant', true), '')::uuid $$;
create table public.profiles (id uuid, tenant_id uuid, role text, full_name text); create table public.usuarios_empresas (user_id uuid, tenant_id uuid, rol text);
create table auth.users (id uuid primary key, banned_until timestamptz, deleted_at timestamptz);
create table public.user_module_permissions (user_id uuid, module_key text, can_view boolean, can_edit boolean, unique (user_id, module_key));
create table public.config_empresa (tenant_id uuid primary key, modulos_deshabilitados text[]);
create table public.crm_agente_acciones (id uuid primary key default gen_random_uuid(), tenant_id uuid, conversation_id uuid, message_id uuid unique, modo text, decision text, intencion text, motivo text, pregunta text, respuesta text, enviado_message_id uuid, herramientas jsonb, modelo text, created_at timestamptz default clock_timestamp());
create table public.sales_conversations (id uuid primary key, tenant_id uuid, platform text, customer_name text, cliente_id uuid, metadata jsonb);
-- Sustitutos de dos funciones que ya existen en producción: aquí el modo del contacto sale de metadata->>'modo'.
create function public._luna_contacto_estado(p_conv uuid) returns jsonb language sql stable as $$ select jsonb_build_object('modo', coalesce(metadata->>'modo', 'automatico')) from public.sales_conversations where id = p_conv $$;
create function public.luna_contexto_previo(p_conversation_id uuid, p_message_id uuid default null) returns jsonb language sql stable as $$ select jsonb_build_object('existe', true, 'protegido', public._luna_contacto_estado(p_conversation_id)->>'modo' not in ('automatico', 'cliente')) $$;
create table public.sales_messages (id uuid default gen_random_uuid(), tenant_id uuid, conversation_id uuid, platform text, sender_type text, message_type text default 'text', message_text text, media_url text, raw_data jsonb, enviado_en timestamptz, created_at timestamptz default now());
create table public.productos (id uuid default gen_random_uuid(), tenant_id uuid, codigo text, descripcion text);
create table public.social_posts (id uuid default gen_random_uuid(), tenant_id uuid, platform text, external_post_id text, external_url text, producto_id uuid, title text, description text, thumbnail_url text, created_at timestamptz default now());
create table luna_prod.config (tenant_id uuid primary key, motor text, porcentaje int, canales text[], tope_usd_dia numeric, max_errores_30min int, ventana_agrupar_s int, actualizado_por uuid, actualizado_en timestamptz, motivo text);
create table luna_prod.conversaciones (conversation_id uuid primary key, tenant_id uuid, asignado text, asignado_en timestamptz, bucket int, estado jsonb, ultima_actividad timestamptz, actualizado_en timestamptz);
create table luna_prod.decisiones (id uuid default gen_random_uuid(), tenant_id uuid, conversation_id uuid, modo text, error text, costo_usd numeric, creado_en timestamptz default now());
create table luna_prod.consumo (dia date, tenant_id uuid, modo text, usd numeric);
create table luna_prod.eventos (id bigint generated always as identity, tenant_id uuid, tipo text, de text, a text, porcentaje int, motivo text, detalle jsonb, por uuid);`);
    for (const f of ['luna_prod_revertir', '_luna_motor_admin', '_luna_es_miembro', 'luna_prod_motor_para', 'luna_prod_salud']) await db.exec(F[f]);
    await db.exec(`insert into luna_prod.config values ('${M}', 'controlado', 50, '{whatsapp}', 3, 3, 20);
insert into public.profiles values ('${U.admin}', '${M}', 'admin', 'Administración (prueba)'), ('${U.supervisor}', '${M}', 'supervisor', 'Supervisión (prueba)'), ('${U.vendedorA}', '${M}', 'seller', 'Vendedor A (prueba)'), ('${U.vendedorB}', '${M}', 'seller', 'Vendedor B (prueba)'), ('${U.ajeno}', '${O}', 'admin', 'Otra empresa');
insert into public.usuarios_empresas values ('${U.vendedorA}', '${O}', 'admin');
insert into public.usuarios_empresas select id, tenant_id, case when role = 'admin' then 'admin' else 'vendedor' end from public.profiles where tenant_id is not null; -- como en producción: toda persona tiene su fila
insert into auth.users select id from public.profiles; insert into public.config_empresa values ('${M}'), ('${O}');
insert into public.user_module_permissions values ('${U.supervisor}', 'whatsapp-crm', true, true), ('${U.vendedorA}', 'whatsapp-crm', true, true), ('${U.vendedorB}', 'whatsapp-crm', true, true);
insert into public.sales_conversations (id, tenant_id, platform, customer_name) select md5('c' || g)::uuid, case when g > 90 then '${O}'::uuid else '${M}'::uuid end, case when g % 3 = 0 then 'tiktok' when g % 3 = 1 then 'whatsapp' else 'instagram' end, 'Cliente de prueba ' || g from generate_series(1, 100) g;
insert into public.productos (tenant_id, codigo, descripcion) values ('${M}', 'P-1', 'ARO DE PRUEBA 17'), ('${M}', 'P-2', 'ARO DE PRUEBA 18'), ('${O}', 'P-AJENO', 'AJENO');`);
    if (migrar) { await db.exec(leerSql('luna_326_canales.sql')); await db.exec(leerSql('luna_326a_cierre.sql')); await db.exec(leerSql('luna_326b_cierre_sombra.sql')); }
  }
  const como = async (u, t = M) => db.exec(`set t.uid = '${u || ''}'; set t.tenant = '${t || ''}'`);
  const rpc = async (n, args) => { const ks = Object.keys(args); return (await q(`select public.${n}(${ks.map((k, i) => `${k} => $${i + 1}`).join(', ')}) r`, ks.map((k) => args[k])))[0].r; };
  const falla = async (n, args) => { try { await rpc(n, args); return null; } catch (e) { return e.message; } };
  // Reversión global (3.2.6-B.1): solo la corre la plataforma, sin sesión de empresa y declarando cuántas empresas tienen piloto encendido.
  const revertirPlataforma = async () => { await como(null, null); const n = (await q(`select count(distinct tenant_id)::int n from luna_prod.canales where modo <> 'anterior' and not emergencia`))[0].n; await db.exec(`set luna.autoriza_reversion_global = 'PLATAFORMA prueba 2026-12-30'; set luna.empresas_con_piloto = '${n}'`); await db.exec(leerSql('luna_326b_cierre_revertir_plataforma.sql')); };
  return { db, q, como, rpc, falla, revertirPlataforma };
}
