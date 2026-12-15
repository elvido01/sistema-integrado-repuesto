-- Etapa 2.7 — programador en Supabase (después de luna_seguimiento_27.sql).
--
-- 1) luna-27-evaluar: cada 15 min de 8:00 a 19:59 hora dominicana. Solo SQL:
--    detecta cotizaciones sin respuesta, identifica, detecta compra y anota lo
--    que Luna HARÍA. No llama a ningún proveedor. Funciona en simulación.
-- 2) luna-27-enviar: cada 5 min de 9:00 a 18:59. NO hace nada (ni una
--    llamada HTTP) mientras ninguna empresa tenga las llaves 1 y 2 del envío
--    real; aun así, la Edge Function exige la llave 3 (secreto).
-- Reversión: select cron.unschedule('luna-27-evaluar'); select cron.unschedule('luna-27-enviar');
begin;

create or replace function luna_privada.disparar_envio_27() returns bigint
language plpgsql volatile security invoker set search_path = '' as $$
declare
  v_llave uuid;
begin
  if not exists (
       select 1 from luna_privada.config_27 c
        where luna_privada.envio_permitido(c.empresa)
          and (exists (select 1 from luna_privada.oportunidades_27 o
                        where o.empresa = c.empresa and o.estado = 'aprobado' and o.decision = 'apto')
               or exists (select 1 from luna_privada.intentos_27 i
                           where i.empresa = c.empresa and i.estado in ('reservado', 'incierto')
                             and i.reservado > luna_privada.ahora() - interval '48 hours'))) then
    return null;  -- simulación: nada que enviar, nada que conciliar
  end if;
  select llave into strict v_llave from luna_privada.ajustes_27;
  return net.http_post(
    url := 'https://zdvxowpuklbypweyqqki.supabase.co/functions/v1/luna-seguimiento',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-luna-cron', v_llave::text),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000);
end $$;
revoke all on function luna_privada.disparar_envio_27() from public, anon, authenticated;

-- Re-programar sin duplicar (cron.schedule con el mismo nombre reemplaza).
select cron.schedule('luna-27-evaluar', '*/15 12-23 * * *', 'select luna_privada.evaluar_27()');
select cron.schedule('luna-27-enviar', '*/5 13-22 * * *', 'select luna_privada.disparar_envio_27()');

commit;
SELECT public.registrar_migracion('luna_seguimiento_27_cron.sql');
