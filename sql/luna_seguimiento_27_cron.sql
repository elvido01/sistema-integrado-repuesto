-- Instalación posterior a luna_seguimiento_27.sql y al despliegue con JWT.
-- Configurar en Vault luna_morla_anon (JWT anon del proyecto).
-- No activa los envíos. Sin permiso documentado no hay contacto.
begin;
create or replace function luna_privada.ejecutar_27() returns void
language plpgsql security invoker set search_path='' as $$
declare clave uuid; jwt text;
begin
 select llave into clave from luna_privada.config_27
 where empresa='00000000-0000-0000-0000-000000000001' and activo;
 if clave is null then return; end if;
 select decrypted_secret into strict jwt from vault.decrypted_secrets where name='luna_morla_anon';
 perform net.http_post(
   url:='https://zdvxowpuklbypweyqqki.supabase.co/functions/v1/luna-seguimiento',
   headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||jwt,'x-luna-cron',clave),
   body:='{"simular":false}'::jsonb,timeout_milliseconds:=60000);
end $$;
revoke all on function luna_privada.ejecutar_27() from public,anon,authenticated;
select cron.schedule('luna-morla-27','*/5 13-21 * * *','select luna_privada.ejecutar_27()');
commit;

-- Solo administrador. Verificar autorización del cliente para esa cotización.
-- Si cliente es nulo, sustituir false por true SOLO tras comprobar caja manualmente.
-- insert into luna_privada.permiso_27(empresa,precio,telefono,sin_compra_verificada)
-- select empresa,precio,telefono,false from luna_privada.candidatos_27
-- where ficha='<ficha>' and precio='<precio>' and not duplicado;
-- Revocar: update luna_privada.permiso_27 set revocado=true where precio='<precio>';
-- Activación independiente tras aprobación: update luna_privada.config_27 set activo=true
-- where empresa='00000000-0000-0000-0000-000000000001';
-- Pausa: update luna_privada.config_27 set activo=false;
-- Revisar intentos con externo nulo en Zernio. No borrar ni reenviar automáticamente.
