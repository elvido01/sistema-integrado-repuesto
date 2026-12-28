-- Luna 2.8.3-C — programador de las SOLICITUDES DE PERMISO con botones.
-- NO APLICADO. Se aplica solo después de la auditoría de Codex y de la migración 283c.
-- Cada 3 min de 8:00 a 19:59 (hora local). NO hace ninguna llamada HTTP mientras
-- ninguna empresa tenga las solicitudes COMERCIALES encendidas en consentimiento_c (la
-- prueba privada no tiene programador: se dispara a mano, ver ..._activar.sql); aun
-- así la Edge Function exige el secreto LUNA_283C_SOLICITUD_REAL='si'.
-- Reversión: select cron.unschedule('luna-283c-solicitar');
begin;

create or replace function luna_privada.disparar_consentimiento_c() returns bigint
language plpgsql volatile security invoker set search_path = '' as $$
declare v_llave uuid;
begin
  if not exists (select 1 from luna_privada.consentimiento_c c where (luna_privada.c_estado(c.empresa)->>'solicitud')::boolean) then
    return null;   -- apagado o en pausa: nada que hacer, ni una llamada
  end if;
  select llave into strict v_llave from luna_privada.ajustes_27;
  return net.http_post(
    url := 'https://zdvxowpuklbypweyqqki.supabase.co/functions/v1/luna-seguimiento',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-luna-cron', v_llave::text),
    body := '{"accion":"consentimiento"}'::jsonb,
    timeout_milliseconds := 60000);
end $$;
revoke all on function luna_privada.disparar_consentimiento_c() from public, anon, authenticated;

select cron.schedule('luna-283c-solicitar', '*/3 12-23 * * *', 'select luna_privada.disparar_consentimiento_c()');

commit;
SELECT public.registrar_migracion('luna_seguimiento_283c_cron.sql');
