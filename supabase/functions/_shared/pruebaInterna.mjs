// Luna 2.8.3-B.3.1 — protocolo de la PRUEBA INTERNA (laboratorio privado de WhatsApp).
// Lo usan, SIN copias, la Edge Function luna-prueba-interna y las pruebas del banco:
// lo que se prueba es exactamente lo que corre en producción.
//
//   1. reservar {tipo}                    → la base crea UNA operación (mensaje, sesión, clave)
//   2. control  {mensaje, sesion, clave}  → la base RECLAMA esa operación una sola vez
//                                            y devuelve los datos CANÓNICOS (conversación,
//                                            cuenta, texto, botones). Si algo de la identidad
//                                            cambió, la reserva queda invalidada para siempre.
//   3. enviar UNA vez con esos datos (Idempotency-Key = clave). Sin reintentos.
//   4. registrar {mensaje, sesion, clave, respuesta}.
// Nada del navegador llega a la base salvo el tipo de acción.

const ACCIONES = new Set(['solicitud', 'seguimiento']);

/**
 * @param {object} o
 * @param {(accion: string, p?: object) => Promise<any>} o.servicio  RPC luna283b3_servicio (service_role, usuario del JWT)
 * @param {(datos: {conversacion, cuenta, texto, botones, clave}) => Promise<any>} o.enviar  transporte (Zernio o falso)
 * @param {string} o.accion  'solicitud' | 'seguimiento'
 * @param {(m: string) => void} [o.avisar]
 */
export async function ejecutarPruebaInterna({ servicio, enviar, accion, avisar = () => {} }) {
  if (!ACCIONES.has(accion)) return { ok: false, motivo: 'accion_invalida', transmitido: false };
  const reserva = await servicio('reservar', { tipo: accion });
  if (!reserva?.ok) return { ok: false, motivo: reserva?.motivo || 'no_autorizado', transmitido: false };
  const id = { mensaje: reserva.mensaje, sesion: reserva.sesion, clave: reserva.clave };
  if (!id.mensaje || !id.sesion || !id.clave) return { ok: false, motivo: 'reserva_incompleta', transmitido: false };

  // Control final = reclamar ESTA operación (no "¿hay una sesión abierta?").
  const ctl = await servicio('control', id);
  if (!ctl?.ok) return { ok: false, motivo: ctl?.motivo || 'control_final', transmitido: false };
  if (ctl.mensaje !== id.mensaje || ctl.sesion !== id.sesion || ctl.clave !== id.clave
      || !ctl.conversacion || !ctl.cuenta || !ctl.texto) {
    // Respuesta incoherente: no se transmite; se registra como no enviada.
    await servicio('registrar', { ...id, respuesta: { status: 400, body: { error: 'control_incoherente' } } }).catch(() => {});
    return { ok: false, motivo: 'control_incoherente', transmitido: false };
  }

  // UNA llamada, solo con los datos canónicos del control. Cualquier excepción
  // del transporte se trata como INCIERTA (pudo haber salido): jamás se reintenta.
  let respuesta;
  try {
    respuesta = await enviar({ conversacion: ctl.conversacion, cuenta: ctl.cuenta, texto: ctl.texto,
                               botones: ctl.botones || undefined, clave: ctl.clave });
  } catch (e) {
    respuesta = { status: null, timeout: true, error: String(e?.message || e).slice(0, 80) };
  }

  let reg;
  try {
    reg = await servicio('registrar', { ...id, respuesta });
  } catch (e) {
    // La base no registró: la operación queda «transmitiendo» y el barrido la
    // pasa a INCIERTA (retenida, sin reenvío).
    avisar('registro_fallido: ' + String(e?.message || e).slice(0, 80));
    reg = { estado: 'incierto', motivo: 'registro_fallido' };
  }
  return { ok: reg?.estado === 'enviado', estado: reg?.estado ?? 'incierto', motivo: reg?.motivo ?? null,
           id_confirmado: !!reg?.messageId, restantes: reserva.restantes, transmitido: true };
}
