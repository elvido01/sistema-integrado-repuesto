-- ============================================================
-- REVERSIÓN de la 2.8.3-B.1 (consentimiento por botones)
-- ------------------------------------------------------------
-- Reversiones separadas (de menor a mayor):
--   A. Pausar el piloto de caja: administrador de Luna → «Pausar ahora»
--      (o luna283_piloto('pausar', {motivo})). No toca nada de esta etapa.
--   B. Apagar SOLO el consentimiento por botones (sin borrar nada):
--        update luna_privada.consentimiento_b1 set simulacion = false;
--   C. Quitar la interfaz: revertir src/components/whatsapp/LunaConsentimientoB1.jsx
--      y su línea en LunaSeguimiento.jsx, y publicar la web.
--   D. Revertir las migraciones (ESTE archivo), en este orden:
--        1. node scripts/correr-sql.mjs sql/luna_seguimiento_283.sql
--           (devuelve clasificador, registro manual, base_valida y correo a la 2.8.3)
--        2. node scripts/correr-sql.mjs sql/luna_consentimiento_283b1_revertir.sql
-- No borra evidencia: copia solicitudes, eventos y consentimientos a tablas
-- de respaldo (luna_privada.b1_respaldo_*) antes de quitar las de la etapa.
-- NO toca el piloto de caja (fechas, participantes, vínculos, estadísticas).
-- ============================================================
begin;

do $$
begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname in ('public', 'luna_privada')
                and p.proname in ('luna283_respuesta', 'resumen_piloto_283_html', 'clasificar_283_previo', 'base_valida_283')
                and (pg_get_functiondef(p.oid) ~ 'b1_(consentimientos|solicitudes)' or pg_get_functiondef(p.oid) ~ 'Retirado en la 2\.8\.3-B\.1'
                     or pg_get_functiondef(p.oid) ~ 'desech' or pg_get_functiondef(p.oid) ~ 'select null::uuid')) then
    raise exception 'Primero vuelva a correr sql/luna_seguimiento_283.sql (todavía hay funciones de la 2.8.3-B.1)';
  end if;
end $$;

-- Respaldo (solo si hay datos y la tabla existe).
do $$
declare t text;
begin
  foreach t in array array['b1_solicitudes', 'b1_eventos', 'b1_consentimientos'] loop
    if to_regclass('luna_privada.' || t) is not null then
      execute format('create table if not exists luna_privada.%I as select * from luna_privada.%I with no data', 'b1_respaldo_' || t, t);
      execute format('insert into luna_privada.%I select * from luna_privada.%I', 'b1_respaldo_' || t, t);
    end if;
  end loop;
end $$;

do $c$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron')
     and exists (select 1 from cron.job where jobname = 'luna-283-cierre-piloto') then
    perform cron.unschedule('luna-283-cierre-piloto');
  end if;
end $c$;

drop function if exists public.luna283b1_estado();
drop function if exists public.luna283b1_simulador(text, jsonb);
drop function if exists luna_privada.b1_procesar_evento(jsonb);
drop function if exists luna_privada.b1_aplicar_texto(uuid, text, text, text, text, timestamptz, uuid);
drop function if exists luna_privada.b1_aplicar_texto(uuid, text, text, text, text, timestamptz, uuid, boolean);
drop function if exists luna_privada.b1_crear_solicitud(jsonb);
drop function if exists luna_privada.b1_consumir(uuid, uuid, text);
drop function if exists luna_privada.b1_vencer();
drop function if exists luna_privada.b1_puede_solicitar(uuid, timestamptz);
drop function if exists luna_privada.b1_exclusion(uuid, text, timestamptz);
drop function if exists luna_privada.b1_hash(text);
drop function if exists luna_privada.b1_nueva_ref();
drop function if exists luna_privada.b1_cfg(uuid);
drop function if exists luna_privada.cierre_piloto_283();
drop table if exists luna_privada.b1_consentimientos;
drop table if exists luna_privada.b1_botones;
drop table if exists luna_privada.b1_eventos;
drop table if exists luna_privada.b1_solicitudes;
drop table if exists luna_privada.consentimiento_b1;

commit;
SELECT public.registrar_migracion('luna_consentimiento_283b1_revertir.sql');
