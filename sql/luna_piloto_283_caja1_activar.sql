-- ============================================================
-- Piloto de caja 2.8.3-A: incorporar a caja1 y ACTIVAR (Repuestos Morla)
-- ------------------------------------------------------------
-- Autorización expresa del propietario (encargo 2.8.3-B.1, §2 y §5):
-- participante ÚNICO = la cuenta «caja1» de Repuestos Morla; 7 días
-- naturales desde la activación (America/Santo_Domingo). caja2 NO.
--
-- Idempotente:
--   · si caja1 ya participa, no se duplica;
--   · si el piloto ya está activo/pausado/finalizado, NO se reinicia el
--     periodo ni se extiende el fin: solo se verifica.
-- No concede permisos: exige que caja1 YA tenga ventas Ver y Editar, cuenta
-- activa y pertenencia a Morla. No toca WhatsApp (se verifica abajo).
-- El actor es la migración autorizada por el propietario (uuid nulo-cero).
-- ============================================================
begin;

do $$
declare
  e constant uuid := '00000000-0000-0000-0000-000000000001';
  actor constant uuid := '00000000-0000-0000-0000-000000000000';
  v_ahora timestamptz := luna_privada.ahora();  -- en producción = now()
  v_user uuid;
  v_n int;
  pl luna_privada.piloto_caja_283%rowtype;
  c record;
begin
  perform pg_advisory_xact_lock(hashtextextended(e::text, 283));

  -- 1. Identidad exacta: una sola cuenta «caja1» en Morla.
  select count(*), min(pr.id::text)::uuid into v_n, v_user
    from public.profiles pr
   where lower(btrim(pr.full_name)) = 'caja1'
     and (pr.tenant_id = e or exists (select 1 from public.usuarios_empresas ue where ue.user_id = pr.id and ue.tenant_id = e));
  if v_n <> 1 then raise exception 'caja1: se esperaba exactamente 1 cuenta en Morla y hay %', v_n; end if;
  if not exists (select 1 from auth.users w where w.id = v_user and w.deleted_at is null
                  and (w.banned_until is null or w.banned_until <= now())) then
    raise exception 'caja1 está desactivada: no se activa el piloto';
  end if;
  if not exists (select 1 from public.user_module_permissions m where m.user_id = v_user
                  and m.module_key = 'ventas' and m.can_view and m.can_edit) then
    raise exception 'caja1 no tiene ventas Ver y Editar: el piloto no concede permisos';
  end if;

  -- 2. Bandera solo en Morla y WhatsApp en simulación.
  if (select count(*) from public.config_empresa where feat_luna_vinculacion_caja) <> 1
     or not coalesce((select feat_luna_vinculacion_caja from public.config_empresa where tenant_id = e), false) then
    raise exception 'La bandera de caja no está encendida SOLO en Morla';
  end if;
  select * into c from luna_privada.config_27 where empresa = e;
  if c.modo <> 'simulacion' or c.envio_real_autorizado or c.consentimiento_auto or c.horas_espera <> 18 then
    raise exception 'El seguimiento de WhatsApp no está en simulación: no se continúa';
  end if;

  select * into pl from luna_privada.piloto_caja_283 where empresa = e for update;
  if pl.empresa is null then raise exception 'El piloto de Morla no está configurado'; end if;

  -- 3. Participantes: nadie más que caja1.
  if exists (select 1 from luna_privada.piloto_participantes_283
              where empresa = e and estado = 'activo' and usuario <> v_user) then
    raise exception 'Hay participantes no autorizados en el piloto: revisar antes de activar';
  end if;
  if not luna_privada.participante_283(e, v_user) then
    insert into luna_privada.piloto_participantes_283 (empresa, usuario, estado, incorporado_en, incorporado_por, motivo)
    values (e, v_user, 'activo', v_ahora, actor, 'Autorización expresa del propietario: caja1, único participante');
    insert into luna_privada.piloto_historial_283 (empresa, accion, usuario, actor, motivo, datos, creado)
    values (e, 'agregar', v_user, actor, 'Autorización expresa del propietario (encargo 2.8.3-B.1): caja1',
            jsonb_build_object('estado_antes', pl.estado, 'origen', 'migracion'), v_ahora);
  end if;

  -- 4. Activar solo si estaba configurado (nunca reinicia ni extiende).
  if pl.estado = 'configurado' then
    update luna_privada.piloto_caja_283
       set estado = 'activo', inicio = v_ahora, fin = v_ahora + make_interval(days => pl.dias),
           activado_por = actor, actualizado = v_ahora
     where empresa = e;
    insert into luna_privada.piloto_historial_283 (empresa, accion, usuario, actor, motivo, datos, creado)
    values (e, 'activar', null, actor, 'Autorización expresa del propietario: piloto de 7 días con caja1',
            jsonb_build_object('estado_antes', 'configurado', 'estado_despues', 'activo', 'dias', pl.dias,
                               'inicio_local', to_char(v_ahora at time zone 'America/Santo_Domingo', 'YYYY-MM-DD HH24:MI:SS'),
                               'fin_local', to_char((v_ahora + make_interval(days => pl.dias)) at time zone 'America/Santo_Domingo', 'YYYY-MM-DD HH24:MI:SS'),
                               'origen', 'migracion'), v_ahora);
  end if;

  -- 5. Verificación final.
  if (select count(*) from luna_privada.piloto_participantes_283 where empresa = e and estado = 'activo') <> 1 then
    raise exception 'Debe quedar exactamente 1 participante activo';
  end if;
  if exists (select 1 from luna_privada.piloto_participantes_283 where empresa <> e and estado = 'activo')
     or exists (select 1 from luna_privada.piloto_caja_283 where empresa <> e) then
    raise exception 'Hay piloto o participantes fuera de Morla';
  end if;
end $$;

commit;
SELECT public.registrar_migracion('luna_piloto_283_caja1_activar.sql');
