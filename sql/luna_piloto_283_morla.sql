-- ============================================================
-- Piloto de caja 2.8.3-A: configuración en Repuestos Morla (17/12/2026)
-- ------------------------------------------------------------
-- Autorización expresa del propietario: feat_luna_vinculacion_caja = true
-- SOLO para 00000000-0000-0000-0000-000000000001.
--
-- Deja el piloto CONFIGURADO (7 días), SIN participantes y SIN activar:
-- nadie puede usarlo todavía. Hay dos cuentas de caja en Morla y no se elige
-- una arbitrariamente: el propietario agrega al cajero y activa el piloto
-- desde el administrador de Luna («PILOTO DE CAJA · REPUESTOS MORLA»).
-- No toca WhatsApp: el seguimiento sigue en simulación (se verifica abajo).
-- ============================================================
begin;

-- La bandera SOLO en Morla (por la base: el disparador impide hacerlo desde la app).
update public.config_empresa set feat_luna_vinculacion_caja = true
 where tenant_id = '00000000-0000-0000-0000-000000000001' and not coalesce(feat_luna_vinculacion_caja, false);

insert into luna_privada.piloto_caja_283 (empresa, estado, dias, creado, actualizado, nota)
values ('00000000-0000-0000-0000-000000000001', 'configurado', 7, now(), now(),
        'Autorización expresa del propietario 17/12/2026: piloto de caja solo en Repuestos Morla')
on conflict (empresa) do nothing;

insert into luna_privada.piloto_historial_283 (empresa, accion, motivo, datos)
select '00000000-0000-0000-0000-000000000001', 'configurar',
       'Autorización expresa del propietario (17/12/2026); falta elegir al cajero',
       jsonb_build_object('dias', 7, 'origen', 'migracion')
 where not exists (select 1 from luna_privada.piloto_historial_283
                    where empresa = '00000000-0000-0000-0000-000000000001' and accion = 'configurar');

-- Verificaciones: si algo no cuadra, no se guarda nada.
do $$
declare
  c record;
begin
  if (select count(*) from public.config_empresa where feat_luna_vinculacion_caja) <> 1
     or not exists (select 1 from public.config_empresa where tenant_id = '00000000-0000-0000-0000-000000000001'
                     and feat_luna_vinculacion_caja) then
    raise exception 'La caja quedó encendida fuera de Morla (o no en Morla)';
  end if;
  if exists (select 1 from luna_privada.piloto_caja_283 where empresa <> '00000000-0000-0000-0000-000000000001') then
    raise exception 'Hay un piloto fuera de Morla';
  end if;
  select * into c from luna_privada.config_27 where empresa = '00000000-0000-0000-0000-000000000001';
  if c.modo <> 'simulacion' or c.envio_real_autorizado or c.consentimiento_auto or c.horas_espera <> 18 then
    raise exception 'El seguimiento de WhatsApp no está en simulación: no se continúa';
  end if;
  if (select count(*) from luna_privada.config_27 where modo <> 'simulacion' or envio_real_autorizado or consentimiento_auto) > 0 then
    raise exception 'Alguna empresa está fuera de simulación';
  end if;
end $$;

commit;
SELECT public.registrar_migracion('luna_piloto_283_morla.sql');
