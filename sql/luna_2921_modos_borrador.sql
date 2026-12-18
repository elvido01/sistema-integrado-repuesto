-- ============================================================
-- Luna 2.9.2.1 — BORRADOR (NO APLICADO EN PRODUCCIÓN)
-- Modos de integración del motor 2.9 con crm-agente / hermes-sugerir.
-- ------------------------------------------------------------
-- Requiere sql/luna_291_292.sql (luna29_es_admin, luna29_es_miembro), que
-- TAMPOCO está aplicado. Probado solo en PostgreSQL aislado
-- (scripts/luna2921/probar-sql.mjs).
--
-- Modos por empresa (luna29_integracion.modo):
--   0 desactivado              el agente publicado sigue igual (por defecto)
--   1 laboratorio              solo Luna Privada; el CRM no se toca
--   2 sombra                   el motor corre y se REGISTRA; nadie lo ve
--   3 sugerencias              la propuesta se muestra a la persona; nunca se envía
--   4 automático controlado    puede enviar SOLO por el control final de
--                              transmisión existente; exige autorización expresa
--                              guardada (automatico_autorizado_por) Y la variable del
--                              servidor LUNA_2921_MODO_MAX = 4
-- Interruptores: «pausado» por empresa (cualquier administrador) y la
-- variable LUNA_2921_APAGADO = 'si' en el servidor (todas las empresas).
-- Antiduplicados: luna29_procesados (empresa + id del mensaje del canal).
--
-- No toca inventario, precios, ventas, conversaciones ni seguimientos.
-- Reversión: sql/luna_2921_modos_borrador_revertir.sql
-- ============================================================
begin;

create table if not exists public.luna29_integracion (
  tenant_id uuid primary key,
  modo smallint not null default 0 check (modo between 0 and 4),
  pausado boolean not null default false,
  automatico_autorizado_por uuid null,
  automatico_autorizado_en timestamptz null,
  actualizado_por uuid null default auth.uid(),
  actualizado_en timestamptz not null default now(),
  constraint luna29_integracion_automatico check (modo < 4 or automatico_autorizado_por is not null)
);

create table if not exists public.luna29_procesados (
  tenant_id uuid not null,
  mensaje_id text not null,
  conversacion_id text null,
  modo smallint not null,
  accion text not null,
  procesado_en timestamptz not null default now(),
  primary key (tenant_id, mensaje_id)
);

alter table public.luna29_integracion enable row level security;
alter table public.luna29_procesados enable row level security;
revoke all on public.luna29_integracion, public.luna29_procesados from public, anon, authenticated;
grant select on public.luna29_integracion to authenticated;

drop policy if exists luna29_integracion_leer on public.luna29_integracion;
create policy luna29_integracion_leer on public.luna29_integracion for select to authenticated
  using (tenant_id = public.get_user_tenant() and public.luna29_es_miembro());

-- ── El administrador cambia el modo de SU empresa (0 a 3). El 4 no se puede
--    pedir desde la web: requiere la autorización guardada por el servidor. ──
create or replace function public.luna29_cambiar_modo(p_modo smallint)
returns jsonb language plpgsql security definer set search_path = public as $f$
declare v_tenant uuid := public.get_user_tenant(); v_auto uuid;
begin
  if not public.luna29_es_admin() then raise exception 'solo un administrador de la empresa puede cambiar el modo'; end if;
  if p_modo is null or p_modo < 0 or p_modo > 4 then raise exception 'modo inválido'; end if;
  select automatico_autorizado_por into v_auto from public.luna29_integracion where tenant_id = v_tenant;
  if p_modo = 4 and v_auto is null then raise exception 'el modo automático requiere autorización expresa registrada'; end if;
  insert into public.luna29_integracion (tenant_id, modo, actualizado_por, actualizado_en)
  values (v_tenant, p_modo, auth.uid(), now())
  on conflict (tenant_id) do update set modo = excluded.modo, actualizado_por = auth.uid(), actualizado_en = now();
  return jsonb_build_object('ok', true, 'modo', p_modo);
end $f$;

-- ── Interruptor de emergencia de la empresa (pausa sin cambiar el modo). ──
create or replace function public.luna29_pausar(p_pausado boolean)
returns jsonb language plpgsql security definer set search_path = public as $f$
declare v_tenant uuid := public.get_user_tenant();
begin
  if not public.luna29_es_admin() then raise exception 'solo un administrador de la empresa puede pausar'; end if;
  insert into public.luna29_integracion (tenant_id, pausado, actualizado_por, actualizado_en)
  values (v_tenant, coalesce(p_pausado, true), auth.uid(), now())
  on conflict (tenant_id) do update set pausado = coalesce(p_pausado, true), actualizado_por = auth.uid(), actualizado_en = now();
  return jsonb_build_object('ok', true, 'pausado', coalesce(p_pausado, true));
end $f$;

-- ── Antiduplicados (solo el servidor): true = primera vez, false = ya procesado. ──
create or replace function public.luna29_marcar_procesado(p_tenant uuid, p_mensaje text, p_conversacion text, p_modo smallint, p_accion text)
returns boolean language plpgsql security definer set search_path = public as $f$
declare n int;
begin
  if p_tenant is null or coalesce(p_mensaje, '') = '' then raise exception 'empresa y mensaje obligatorios'; end if;
  insert into public.luna29_procesados (tenant_id, mensaje_id, conversacion_id, modo, accion)
  values (p_tenant, p_mensaje, p_conversacion, p_modo, left(coalesce(p_accion, ''), 40))
  on conflict (tenant_id, mensaje_id) do nothing;
  get diagnostics n = row_count;
  return n = 1;
end $f$;

revoke all on function public.luna29_cambiar_modo(smallint), public.luna29_pausar(boolean),
  public.luna29_marcar_procesado(uuid, text, text, smallint, text) from public, anon, authenticated;
grant execute on function public.luna29_cambiar_modo(smallint), public.luna29_pausar(boolean) to authenticated;
grant execute on function public.luna29_marcar_procesado(uuid, text, text, smallint, text) to service_role;

commit;
SELECT public.registrar_migracion('luna_2921_modos_borrador.sql');
