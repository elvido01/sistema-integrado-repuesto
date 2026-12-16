-- Etapas 2.8.1 / 2.8.2 — REVERSIÓN (vuelve a la 2.7.7 publicada el 15/12).
--
-- Orden completo:
--   1) este archivo (quita lo propio de la 2.8.1/2.8.2);
--   2) sql/luna_seguimiento_277.sql (devuelve las funciones de la 2.7.7 con
--      la misma firma: clasificador, supervisor, evaluación, panel, métricas…).
-- Para seguir hacia atrás: luna_seguimiento_277_revertir.sql y luego
-- luna_seguimiento_27_revertir.sql (procedimiento de la 2.7.7).
--
-- NO borra datos: la biblioteca de plantillas, las revocaciones detectadas,
-- las solicitudes de permiso simuladas y los vínculos de caja se conservan
-- como evidencia (las funciones de la 2.7.7 no los leen). Las columnas nuevas
-- quedan con sus valores por defecto (la bandera de caja sigue en false).
-- Ninguna factura, inventario, caja ni cuenta se toca.
begin;

-- La bandera de caja: sin funciones 2.8.2 no tiene efecto; se apaga por si acaso.
drop trigger if exists luna28_bandera_caja on public.config_empresa;
drop function if exists luna_privada.bandera_caja_protegida_28();
update public.config_empresa set feat_luna_vinculacion_caja = false where feat_luna_vinculacion_caja;

-- Funciones nuevas de la 2.8.1/2.8.2 (las que cambiaron de cuerpo con la misma
-- firma vuelven a la 2.7.7 en el paso 2).
drop function if exists public.luna28_caja_anular(uuid, text, text);
drop function if exists public.luna28_caja_registrar_fallo(uuid, uuid, text);
drop function if exists public.luna28_caja_vincular(uuid, uuid);
drop function if exists public.luna28_caja_cancelar(uuid);
drop function if exists public.luna28_caja_seleccionar(uuid, text, text);
drop function if exists public.luna28_caja_buscar(jsonb);
drop function if exists public.luna28_caja_estado();
drop function if exists public.luna28_plantilla_aprobar(text, int);
drop function if exists luna_privada.ficha_caja_28(luna_privada.oportunidades_27);  -- depende del tipo de fila
drop function if exists luna_privada.codigo_corto_28(uuid);
drop function if exists luna_privada.caja_28();
drop function if exists luna_privada.revocaciones_281(uuid);
drop function if exists luna_privada.aplicar_revocacion_281(uuid, uuid, uuid, text, timestamptz);
drop function if exists luna_privada.consentimiento_detalle_281(text);
drop function if exists luna_privada.clase_cotizacion_msg_281(uuid);
drop function if exists luna_privada.clase_cotizacion_281(text, text, text, boolean);
drop function if exists luna_privada.validar_mensaje_28(text, text);
drop function if exists luna_privada.render_plantilla_28(text, text);

-- La 2.7.7 no distingue canal ni propósito: un permiso para LLAMAR o para
-- PROMOCIONES no puede pasar a valer para el seguimiento por WhatsApp. Se
-- revoca (prudente); si hace falta se registra de nuevo.
update luna_privada.consentimientos_27 set revocado_en = coalesce(revocado_en, now()),
       revocado_motivo = coalesce(revocado_motivo, 'reversion_2812_canal_o_proposito')
 where revocado_en is null and (canal <> 'whatsapp' or proposito <> 'seguimiento_cotizacion');

-- Selecciones de caja abiertas: se cierran (la 2.7.7 no las ve).
update luna_privada.vinculos_caja_28 set estado = 'cancelada' where estado = 'seleccionada';

commit;
SELECT public.registrar_migracion('luna_seguimiento_2812_revertir.sql');
