-- Etapa 2.8.2.1 — REVERSIÓN (vuelve a la 2.8.1/2.8.2 publicada el 16/12).
--
-- Orden completo:
--   1) este archivo (quita lo propio de la 2.8.2.1 y devuelve la reserva de la 2.7.7);
--   2) sql/luna_seguimiento_2812.sql (devuelve las funciones de la 2.8.1/2.8.2
--      con la misma firma: clasificador, evaluación, preparación, acciones,
--      caja, panel, auditoría…);
--   3) volver a publicar la Edge Function luna-seguimiento del commit 82c8c0cf8
--      (la de 2.8.2.1 llama al control final; sin él, NO transmite nada: es
--      seguro, pero bloquea los envíos).
-- Para seguir hacia atrás: el procedimiento de la 2.8.1/2.8.2.
--
-- NO borra datos: las suspensiones, las preferencias por canal, las
-- cantidades y la evidencia de entrada de las aprobaciones se conservan como
-- evidencia (las funciones de la 2.8.1/2.8.2 no las leen). Los consentimientos
-- de canales que la 2.8.1 no conoce (correo, Instagram, Messenger) se copian a
-- una tabla de respaldo y se retiran de la tabla principal para que la
-- restricción de la 2.8.1 pueda volver. Ninguna factura, inventario, caja ni
-- cuenta se toca. La bandera de caja se apaga.
begin;

drop trigger if exists luna2821_entrada_cliente on public.sales_messages;
drop trigger if exists luna2821_edicion_cliente on public.sales_messages;
drop trigger if exists luna2821_aprobacion_entrada on luna_privada.aprobaciones_27;
update public.config_empresa set feat_luna_vinculacion_caja = false where feat_luna_vinculacion_caja;

-- Consentimientos por canales nuevos: respaldo + retiro (la 2.8.1 solo admite WhatsApp y llamada).
create table if not exists luna_privada.consentimientos_otros_canales_2821 (like luna_privada.consentimientos_27);
insert into luna_privada.consentimientos_otros_canales_2821
select * from luna_privada.consentimientos_27 k where k.canal not in ('whatsapp', 'llamada')
   and not exists (select 1 from luna_privada.consentimientos_otros_canales_2821 x where x.id = k.id);
delete from luna_privada.consentimientos_27 where canal not in ('whatsapp', 'llamada');
alter table luna_privada.consentimientos_27 drop constraint if exists consentimientos_27_canal;
alter table luna_privada.consentimientos_27 add constraint consentimientos_27_canal check (canal in ('whatsapp', 'llamada'));

-- Clases de caja que la 2.8.2 no conoce → la más cercana (sin tocar facturas).
alter table luna_privada.vinculos_caja_28 drop constraint if exists vinculos_caja_28_clase_check;
update luna_privada.vinculos_caja_28 set clase = case clase when 'completa_adicional' then 'completa'
       when 'cantidad_desconocida' then 'pendiente_confirmacion' when 'unidad_distinta' then 'pendiente_confirmacion' else clase end
 where clase in ('completa_adicional', 'cantidad_desconocida', 'unidad_distinta');
alter table luna_privada.vinculos_caja_28 add constraint vinculos_caja_28_clase_check
  check (clase in ('completa', 'parcial', 'diferente', 'equivalente_revisada', 'pendiente_confirmacion', 'ambigua', 'incorrecta'));

-- Aprobaciones vivas con evidencia 2.8.2.1: se revocan (prudente: la 2.8.1 no comprueba mensajes nuevos).
update luna_privada.aprobaciones_27 set revocada_en = now(), revocada_motivo = 'reversion_2821'
 where revocada_en is null and usada_en is null;
update luna_privada.intentos_27 set estado = 'cancelado', cancelado_motivo = 'reversion_2821', cerrado = now()
 where estado = 'reservado';

-- La reserva vuelve a la versión 2.7.7 (la 2.8.1/2.8.2 no la reemplazó).
create or replace function public.luna27_reservar(p_llave uuid, p_oportunidad uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  emp uuid;
  o luna_privada.oportunidades_27%rowtype;
  r jsonb;
  i luna_privada.intentos_27%rowtype;
  c record;
  v_ap uuid;
  v_cfg luna_privada.config_27%rowtype;
  v_ahora timestamptz;
begin
  perform luna_privada.validar_llave(p_llave);
  select empresa into emp from luna_privada.oportunidades_27 where id = p_oportunidad;
  if emp is null then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended(emp::text, 27));
  -- La configuración no puede cambiar mientras se reserva (y si cambió, se lee la nueva).
  select * into v_cfg from luna_privada.config_27 where empresa = emp for share;
  v_ahora := luna_privada.ahora();
  select * into o from luna_privada.oportunidades_27 where id = p_oportunidad for update;
  if o.estado <> 'aprobado' or not luna_privada.envio_permitido(emp) then
    insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo)
    values (emp, o.id, 'reserva_negada', case when o.estado <> 'aprobado' then 'estado_' || o.estado else 'envio_no_permitido' end);
    return null;
  end if;
  r := luna_privada.evaluar_una_27(o.id, true);
  if not coalesce((r->>'apto')::boolean, false) then
    insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo)
    values (emp, o.id, 'reserva_negada', r->>'motivo');
    return null;
  end if;
  v_ap := nullif(r->>'aprobacion', '')::uuid;
  if v_ap is null then
    if r->>'modo' = 'automatico' then
      insert into luna_privada.aprobaciones_27 (empresa, oportunidad, tipo, origen, creado, huella, mensaje,
             telefono, cliente, precio_msg, consentimiento_id, modo, config_version, vence)
      values (emp, o.id, 'automatica', 'reserva_automatica', v_ahora, r->>'huella_aprobacion', r->>'mensaje',
              r->>'telefono', nullif(r->>'cliente', '')::uuid, o.precio_msg, nullif(r->>'consentimiento', '')::uuid,
              'automatico', (r->>'version')::bigint, v_ahora + make_interval(hours => (r->>'aprobacion_horas')::int))
      returning id into v_ap;
    else
      -- Modo aprobación sin aprobación HUMANA válida: no se reserva.
      update luna_privada.oportunidades_27 set estado = 'pendiente_aprobacion', aprobacion_id = null where id = o.id;
      insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo)
      values (emp, o.id, 'reserva_negada', 'sin_aprobacion_humana');
      return null;
    end if;
  end if;
  select * into c from public.sales_conversations where id = o.chat and tenant_id = emp;
  insert into luna_privada.intentos_27 (empresa, oportunidad, precio_msg, chat, telefono, cliente, texto, reservado,
                                        aprobacion_id)
  values (emp, o.id, o.precio_msg, o.chat, r->>'telefono', nullif(r->>'cliente', '')::uuid, r->>'mensaje',
          v_ahora, v_ap)
  on conflict do nothing
  returning * into i;
  if not found then
    insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo)
    values (emp, o.id, 'reserva_negada', 'duplicado_concurrente');
    return null;
  end if;
  update luna_privada.oportunidades_27 set estado = 'reservado', aprobacion_id = v_ap where id = o.id;
  insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo, datos)
  values (emp, o.id, 'reserva', 'apto', jsonb_build_object('intento', i.id, 'aprobacion', v_ap));
  return jsonb_build_object('intento', i.id, 'texto', i.texto,
    'conversacion', c.metadata->>'zernio_conversation_id', 'cuenta', c.metadata->>'zernio_account_id');
end $$;


drop function if exists public.luna2821_ultimo_control(uuid, uuid);
drop function if exists public.luna2821_no_transmitido(uuid, uuid, text);
drop function if exists luna_privada.metricas_2821(uuid, timestamptz, timestamptz);
drop function if exists luna_privada.ficha_caja_2821(luna_privada.oportunidades_27, boolean);
drop function if exists luna_privada.caja_exigir_2821(text);
drop function if exists luna_privada.caja_perfil_2821();
drop function if exists luna_privada.entrada_cliente_2821();
drop function if exists luna_privada.aprobacion_entrada_2821();
drop function if exists luna_privada.suspender_2821(uuid, text);
drop function if exists luna_privada.fijar_entrada_2821(uuid, jsonb);
drop function if exists luna_privada.entrada_2821(uuid, text, uuid);
drop function if exists luna_privada.clave_entrada_2821(public.sales_messages);
drop function if exists luna_privada.registrar_canales_2821(uuid, uuid, uuid, text, timestamptz);
drop function if exists luna_privada.canales_2821(text, timestamptz);
drop function if exists luna_privada.ventana_2821(text, timestamptz);
drop function if exists luna_privada.cantidades_2821(uuid);
drop function if exists luna_privada.unidad_2821(text);
revoke all on function public.luna27_reservar(uuid, uuid) from public, anon, authenticated;
grant execute on function public.luna27_reservar(uuid, uuid) to service_role;

commit;
SELECT public.registrar_migracion('luna_seguimiento_2821_revertir.sql');
