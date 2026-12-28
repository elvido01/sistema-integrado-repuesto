// Luna 2.8.3-C — envío REAL de la solicitud de permiso con botones de WhatsApp.
// Lo usan, SIN copias, la Edge Function luna-seguimiento (acción «consentimiento»)
// y las pruebas del banco: lo que se prueba es lo que correría en producción.
//
//   1. candidatas                          → la base elige (todas las reglas en SQL)
//   2. reservar  {oportunidad}             → UNA solicitud (candado por empresa, índice único por cotización)
//   3. control   {solicitud, clave}        → la base re-verifica TODO y reclama la reserva una vez;
//                                             devuelve los datos CANÓNICOS (conversación, cuenta, texto, botones)
//   4. enviar UNA vez (Idempotency-Key = clave). Sin reintentos: un fallo de red es INCIERTO.
//   5. registrar {solicitud, clave, respuesta}
// El teléfono nunca pasa por aquí: Zernio recibe la conversación y la cuenta que guardó la base.

/**
 * Una oportunidad: reservar → control → enviar → registrar.
 * @param {object} o
 * @param {(accion: string, p?: object) => Promise<any>} o.servicio  RPC luna283c_servicio (service_role)
 * @param {(datos: {conversacion, cuenta, texto, botones, clave}) => Promise<any>} o.enviar
 * @param {string} o.oportunidad
 */
export async function solicitarUna({ servicio, enviar, oportunidad, entorno, avisar = () => {} }) {
  const reserva = await servicio('reservar', entorno ? { oportunidad, entorno } : { oportunidad });
  if (!reserva?.ok) return { estado: 'bloqueada', motivo: reserva?.motivo || 'no_autorizado', transmitido: false };
  const id = { solicitud: reserva.solicitud, clave: reserva.clave };
  if (!id.solicitud || !id.clave) return { estado: 'bloqueada', motivo: 'reserva_incompleta', transmitido: false };

  const ctl = await servicio('control', id);
  if (!ctl?.ok) return { estado: 'bloqueada', motivo: ctl?.motivo || 'control_final', transmitido: false };
  const botones = Array.isArray(ctl.botones) ? ctl.botones : [];
  if (ctl.solicitud !== id.solicitud || ctl.clave !== id.clave || !ctl.conversacion || !ctl.cuenta || !ctl.texto
      || (entorno && ctl.entorno !== entorno) || botones.length !== 2 || botones.some((b) => !b?.ref || !b?.titulo)) {
    // Incoherente: no se transmite; se registra como no enviada (nada salió).
    await servicio('registrar', { ...id, respuesta: { status: 400, body: { error: 'control_incoherente' } } }).catch(() => {});
    return { estado: 'bloqueada', motivo: 'control_incoherente', transmitido: false };
  }

  let respuesta;
  try {
    respuesta = await enviar({ conversacion: ctl.conversacion, cuenta: ctl.cuenta, texto: ctl.texto, botones, clave: ctl.clave });
  } catch (e) {
    respuesta = { status: null, timeout: true, error: String(e?.message || e).slice(0, 80) };
  }
  let reg;
  try {
    reg = await servicio('registrar', { ...id, respuesta });
  } catch (e) {
    // La base no registró: queda «transmitiendo» y el barrido la pasa a INCIERTA (sin reenvío).
    avisar('registro_fallido: ' + String(e?.message || e).slice(0, 80));
    reg = { estado: 'incierto', motivo: 'registro_fallido' };
  }
  return { estado: reg?.estado ?? 'incierto', motivo: reg?.motivo ?? null, transmitido: true };
}

/**
 * Lote del programador. Sin envío real autorizado (secreto) NO reserva nada.
 * @returns {Promise<{envio_real: boolean, candidatas: number, enviadas: number, inciertas: number, fallidas: number, bloqueadas: number, motivos: object}>}
 */
export async function ejecutarSolicitudes({ servicio, enviar, envioReal, entorno, max = 3, avisar = () => {} }) {
  const res = { envio_real: !!envioReal, candidatas: 0, enviadas: 0, inciertas: 0, fallidas: 0, bloqueadas: 0, motivos: {} };
  if (!envioReal) return res;
  const c = await servicio('candidatas', entorno ? { entorno } : {});
  const lista = (Array.isArray(c?.oportunidades) ? c.oportunidades : []).slice(0, Math.max(0, Math.min(max, 5)));
  res.candidatas = lista.length;
  for (const oportunidad of lista) {
    const r = await solicitarUna({ servicio, enviar, oportunidad, entorno, avisar });
    if (r.estado === 'enviado') res.enviadas++;
    else if (r.estado === 'incierto') res.inciertas++;
    else if (r.estado === 'fallido') res.fallidas++;
    else res.bloqueadas++;
    if (r.motivo) res.motivos[r.motivo] = (res.motivos[r.motivo] || 0) + 1;
  }
  return res;
}

/**
 * C.1 — seguimiento de la PRUEBA PRIVADA. Ruta propia: jamás toca intentos_27 ni el lote comercial.
 * reservar → control (última revalidación del destinatario) → UN envío → registrar. Sin reintentos.
 */
export async function ejecutarSeguimientosLab({ servicio, enviar, envioReal, trasReservar, avisar = () => {} }) {
  const res = { envio_real: !!envioReal, enviados: 0, inciertos: 0, fallidos: 0, bloqueados: 0, motivos: {} };
  if (!envioReal) return res;
  const l = await servicio('lab_pendientes', {});
  for (const consentimiento of (Array.isArray(l?.permisos) ? l.permisos : []).slice(0, 1)) {
    const bloquear = (m) => { res.bloqueados++; res.motivos[m] = (res.motivos[m] || 0) + 1; };
    const r = await servicio('lab_reservar', { consentimiento });
    if (!r?.ok || !r.seguimiento || !r.clave) { bloquear(r?.motivo || 'no_autorizado'); continue; }
    if (trasReservar) await trasReservar(r);   // barrera de pruebas
    const id = { seguimiento: r.seguimiento, clave: r.clave };
    const ctl = await servicio('lab_control', id);
    if (!ctl?.ok || ctl.clave !== id.clave || !ctl.conversacion || !ctl.cuenta || !ctl.texto) { bloquear(ctl?.motivo || 'control_final'); continue; }
    let respuesta;
    try {
      respuesta = await enviar({ conversacion: ctl.conversacion, cuenta: ctl.cuenta, texto: ctl.texto, clave: ctl.clave });
    } catch (e) {
      respuesta = { status: null, timeout: true, error: String(e?.message || e).slice(0, 80) };
    }
    let reg;
    try {
      reg = await servicio('lab_registrar', { ...id, respuesta });
    } catch (e) {
      avisar('registro_lab_fallido: ' + String(e?.message || e).slice(0, 80));
      reg = { estado: 'incierto' };   // el barrido la deja incierta; nunca se reenvía
    }
    if (reg?.estado === 'enviado') res.enviados++;
    else if (reg?.estado === 'fallido') res.fallidos++;
    else res.inciertos++;
  }
  return res;
}

/**
 * Texto libre del cliente en una conversación con solicitud C (lo llama zernio-webhook
 * para mensajes que NO son pulsaciones). Registra revocaciones/negativas; jamás crea permiso.
 * Nunca lanza: un fallo deja el mensaje en su flujo normal.
 */
export async function procesarTextoC(rpc, ev, { cuenta, zernioConversacion, chat, mensajeId } = {}, avisar = () => {}) {
  const msg = ev?.message || {};
  if (!ev || ev.test || ev.event !== 'message.received' || msg.direction === 'outgoing') return null;
  if (String(msg.platform || ev.account?.platform || '') !== 'whatsapp') return null;
  if (!ev.id || !mensajeId || !chat) return null;
  try {
    return await rpc('luna283c_texto_webhook', { p: {
      evento_id: String(ev.id), cuenta: String(cuenta || ''), zernio_conversacion: String(zernioConversacion || ''),
      chat, mensaje_id: mensajeId, texto: msg.text ?? null, tipo: msg.attachments?.length ? 'adjunto' : 'text', recibido: msg.sentAt || null,
    } });
  } catch (e) {
    avisar('[texto C] ' + (e?.message || e));
    return null;
  }
}
