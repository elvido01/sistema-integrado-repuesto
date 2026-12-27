-- Luna 2.8.3-C — ACTIVACIÓN CONTROLADA (NO APLICADO; lo corre Codex tras su auditoría).
-- Requisitos previos: luna_seguimiento_283c.sql aplicado; Edge Functions luna-seguimiento
-- y zernio-webhook publicadas con esta etapa; cron 283c aplicado; secreto
-- LUNA_283C_SOLICITUD_REAL='si' SOLO cuando se quiera transmitir.
--
-- Tres pasos separados. Cada uno se corre a mano, uno a la vez, editando las variables.
-- No acepta teléfonos en texto: el número de la prueba privada sale del Vault.
--
-- PAUSA INMEDIATA (en cualquier momento; también desde la app «Pausar el piloto»):
--   update luna_privada.consentimiento_c set pausa = true, pausa_motivo = 'pausa manual'
--    where empresa = '00000000-0000-0000-0000-000000000001';
-- REVERSIÓN COMPLETA: sql/luna_seguimiento_283c_revertir.sql

-- ── PASO 1 · PRUEBA PRIVADA (modo laboratorio, solo la lista de prueba) ─────────
-- Antes: el propietario guarda en Vault (nombre exacto abajo) un número DISTINTO al
-- WhatsApp de Repuestos Morla, que él controla y autoriza por escrito. Ese número
-- escribe primero a Morla y Luna (motor nuevo del piloto) le cotiza una pieza.
do $p1$
declare
  v_responsable uuid := null;                      -- ← EDITAR: id del dueño/administrador de Morla
  v_secreto text := 'luna_283c_prueba_destino';    -- nombre en Vault (el número nunca va al repositorio)
  v_tel text;
  t uuid := '00000000-0000-0000-0000-000000000001';
begin
  if v_responsable is null then raise exception 'Edite v_responsable antes de correr el paso 1'; end if;
  select luna_privada.tel_rd(decrypted_secret) into v_tel from vault.decrypted_secrets where name = v_secreto;
  if v_tel is null then raise exception 'Falta el número de prueba en Vault (%), o no es un número dominicano válido', v_secreto; end if;
  if exists (select 1 from luna_privada.b3_config where empresa = t and destinatario_hash = luna_privada.b3_hash(v_tel)) then
    raise exception 'El número de prueba no puede ser el del propietario/remitente de Morla';
  end if;
  insert into luna_privada.c_lista_prueba (empresa, destinatario_hash, mascara, autorizado_por, creado, vence, activo)
  values (t, luna_privada.b3_hash(v_tel), luna_privada.tel_oculto(v_tel), v_responsable, now(), now() + interval '2 days', true)
  on conflict (empresa, destinatario_hash) do update set activo = true, creado = now(), vence = now() + interval '2 days',
         autorizado_por = excluded.autorizado_por;
  update luna_privada.consentimiento_c
     set modo = 'laboratorio', solicitud_real = true, captura_real = true, seguimiento_piloto = true,
         limite_solicitudes_dia = 1, limite_seguimientos_dia = 1, pausa = false, pausa_motivo = null,
         inicio = now(), excluir_antes_de = now(), activado_por = v_responsable, activado_en = now()
   where empresa = t;
end $p1$;

-- ── PASO 2 · PILOTO (solo tras aprobar la prueba privada) ───────────────────────
-- Conversaciones elegibles del piloto de Luna (las que el motor nuevo atendió), máx. 5
-- solicitudes y 3 seguimientos del piloto por día (aparte del límite general de 20).
-- do $p2$
-- declare v_responsable uuid := null; t uuid := '00000000-0000-0000-0000-000000000001';
-- begin
--   if v_responsable is null then raise exception 'Edite v_responsable'; end if;
--   update luna_privada.c_lista_prueba set activo = false where empresa = t;
--   update luna_privada.consentimiento_c
--      set modo = 'piloto', solicitud_real = true, captura_real = true, seguimiento_piloto = true,
--          limite_solicitudes_dia = 5, limite_seguimientos_dia = 3, pausa = false, pausa_motivo = null,
--          inicio = now(), excluir_antes_de = now(), activado_por = v_responsable, activado_en = now()
--    where empresa = t;
-- end $p2$;

-- ── PASO 3 · APAGAR SIN REVERTIR (deja de pedir; sigue registrando los «No» que lleguen) ─
-- update luna_privada.consentimiento_c set solicitud_real = false, seguimiento_piloto = false
--  where empresa = '00000000-0000-0000-0000-000000000001';
