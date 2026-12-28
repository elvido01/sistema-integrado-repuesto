-- Luna 2.8.3-C / C.1 — ACTIVACIÓN CONTROLADA (NO APLICADO; lo corre Codex tras su auditoría).
-- Requisitos: luna_seguimiento_283c.sql aplicado (FASE 1: todo queda apagado) y Edge Functions
-- luna-seguimiento y zernio-webhook publicadas con esta etapa.
--
-- Cada fase se corre a mano, una a la vez, editando las variables. Ningún teléfono va en
-- el texto: salen del Vault. La FASE 3 exige una prueba privada satisfactoria y una nueva
-- autorización del propietario.
--
-- PAUSA INMEDIATA (también desde la app, «Pausar el piloto»). Invalida todo lo pendiente;
-- quitar la pausa NO lo recupera:
--   update luna_privada.consentimiento_c set pausa = true, pausa_motivo = 'pausa manual'
--    where empresa = '00000000-0000-0000-0000-000000000001';
-- RETIRAR EL NÚMERO DE PRUEBA:
--   update luna_privada.c_lista_prueba set activo = false where empresa = '00000000-0000-0000-0000-000000000001';
-- REVERSIÓN COMPLETA: sql/luna_seguimiento_283c_revertir.sql

-- ── FASE 2 · PRUEBA PRIVADA (laboratorio; NO enciende nada comercial) ───────────
-- Antes: el propietario guarda en Vault (nombres exactos abajo) el número de prueba, que
-- controla y autoriza por escrito, y el número EMISOR de Repuestos Morla (para impedir que
-- sean el mismo). DESPUÉS de correr esta fase, el número de prueba escribe a Morla y Luna
-- le cotiza una pieza: solo una cotización posterior a esta autorización sirve.
-- Envío: secreto LUNA_283C_LABORATORIO='si' y una llamada manual a luna-seguimiento con
-- {"accion":"laboratorio"} (no hay programador para la prueba privada).
do $p1$
declare
  v_responsable uuid := null;                      -- ← EDITAR: id del dueño/administrador de Morla
  v_secreto text := 'luna_283c_prueba_destino';    -- nombre en Vault (el número nunca va al repositorio)
  v_secreto_emisor text := 'luna_283c_numero_emisor';
  v_tel text;
  v_emisor text;
  t uuid := '00000000-0000-0000-0000-000000000001';
begin
  if v_responsable is null then raise exception 'Edite v_responsable antes de correr la fase 2'; end if;
  select luna_privada.tel_rd(decrypted_secret) into v_tel from vault.decrypted_secrets where name = v_secreto;
  if v_tel is null then raise exception 'Falta el número de prueba en Vault (%), o no es un número dominicano válido', v_secreto; end if;
  if exists (select 1 from luna_privada.b3_config where empresa = t and destinatario_hash = luna_privada.b3_hash(v_tel)) then
    raise exception 'El número de prueba no puede ser el del propietario/remitente de Morla';
  end if;
  select luna_privada.tel_rd(decrypted_secret) into v_emisor from vault.decrypted_secrets where name = v_secreto_emisor;
  if v_emisor is null then raise exception 'Falta el número emisor en Vault (%)', v_secreto_emisor; end if;
  if v_emisor = v_tel then raise exception 'El número de prueba no puede ser el número emisor de Morla'; end if;
  update luna_privada.consentimiento_c
     set modo = 'laboratorio', laboratorio = true, solicitud_real = false, captura_real = false, seguimiento_piloto = false,
         emisor_hash = luna_privada.b3_hash(v_emisor), limite_solicitudes_dia = 1, limite_seguimientos_dia = 1,
         pausa = false, pausa_motivo = null, inicio = now(), excluir_antes_de = now(), activado_por = v_responsable, activado_en = now()
   where empresa = t;
  insert into luna_privada.c_lista_prueba (empresa, destinatario_hash, mascara, autorizado_por, creado, vence, activo)
  values (t, luna_privada.b3_hash(v_tel), luna_privada.tel_oculto(v_tel), v_responsable, now(), now() + interval '2 days', true)
  on conflict (empresa, destinatario_hash) do update set activo = true, creado = now(), vence = now() + interval '2 days',
         autorizado_por = excluded.autorizado_por;
end $p1$;

-- ── FASE 2-B · UN seguimiento privado (autorización INDEPENDIENTE; solo tras aceptar «Sí») ─
-- update luna_privada.c_lista_prueba set seguimiento_autorizado = true, seguimiento_vence = least(vence, now() + interval '2 hours')
--  where empresa = '00000000-0000-0000-0000-000000000001' and activo;
-- Al terminar la prueba, apagar el laboratorio (invalida todo lo de prueba):
-- update luna_privada.consentimiento_c set laboratorio = false where empresa = '00000000-0000-0000-0000-000000000001';

-- ── FASE 3 · PILOTO COMERCIAL (NO activar sin prueba privada satisfactoria y nueva autorización) ─
-- Conversaciones elegibles que Luna atendió en el piloto, máx. 5 solicitudes y 3 seguimientos
-- del piloto por día (aparte del límite general de 20). Los permisos de prueba no sirven aquí.
-- do $p2$
-- declare v_responsable uuid := null; t uuid := '00000000-0000-0000-0000-000000000001';
-- begin
--   if v_responsable is null then raise exception 'Edite v_responsable'; end if;
--   update luna_privada.consentimiento_c set laboratorio = false where empresa = t;
--   update luna_privada.consentimiento_c
--      set modo = 'piloto', solicitud_real = true, captura_real = true, seguimiento_piloto = true,
--          limite_solicitudes_dia = 5, limite_seguimientos_dia = 3, pausa = false, pausa_motivo = null,
--          inicio = now(), excluir_antes_de = now(), activado_por = v_responsable, activado_en = now()
--    where empresa = t;
-- end $p2$;

-- ── APAGAR SIN REVERTIR (deja de pedir; los permisos pendientes se invalidan; los «No» se siguen registrando) ─
-- update luna_privada.consentimiento_c set solicitud_real = false, seguimiento_piloto = false
--  where empresa = '00000000-0000-0000-0000-000000000001';
