// Etapa 2.7 — envío de seguimientos de Luna. Lógica pura, sin Deno ni red:
// la Edge Function le pasa `rpc`, `enviar` y `historial`; las pruebas, falsos.
//
// Reglas que este archivo garantiza:
// - Solo se envía lo que la base RESERVÓ (luna27_reservar). La fila de la
//   reserva existe antes de tocar al proveedor y su id es la Idempotency-Key.
// - Un timeout, un 409, un 5xx o un 200 sin id = INCIERTO. Lo incierto no se
//   reintenta nunca: solo se concilia leyendo el historial del proveedor.
// - Sin la llave de envío real (secreto + base), no se llama al proveedor.
// - 2.7.7: entre la reserva y la llamada al proveedor hay una verificación
//   final en la base (luna27_preparar). Si algo cambió (vendedor, compra,
//   pausa, modo, aprobación, consentimiento, ventana…), la reserva se cancela
//   y NO se transmite. Si pasa, queda «transmitiendo»: desde ahí ya no se
//   cancela; lo que no se confirme queda incierto y solo se concilia.

export const MAX_POR_LOTE = 5;
export const TIMEOUT_MS = 15000;

// Errores definitivos del proveedor: el mensaje NO salió (petición inválida,
// sin permiso, ventana cerrada…). 409 no: significa "la misma clave sigue en
// proceso" y el mensaje pudo salir.
const DEFINITIVOS = new Set([400, 401, 402, 403, 404, 422]);

/** Qué pasó con un envío, según la respuesta del proveedor (o su ausencia). */
export function clasificarEnvio(resp) {
  if (!resp || typeof resp !== 'object') return { resultado: 'incierto', motivo: 'sin_respuesta' };
  const id = resp.body?.data?.messageId;
  if (resp.ok && resp.body?.success !== false && typeof id === 'string' && id.trim()) {
    return { resultado: 'enviado', externo: id.trim() };
  }
  if (!resp.ok && DEFINITIVOS.has(Number(resp.status))) {
    return { resultado: 'rechazado_proveedor', motivo: 'http_' + resp.status };
  }
  return { resultado: 'incierto', motivo: resp.ok ? 'sin_id' : 'http_' + (resp.status ?? 0) };
}

/** Busca en el historial del proveedor el mensaje que reservamos. */
export function buscarEnHistorial(mensajes, texto, reservadoIso) {
  if (!Array.isArray(mensajes) || typeof texto !== 'string') return null;
  const desde = Date.parse(reservadoIso) - 60000;
  if (!Number.isFinite(desde)) return null;
  const limpio = (t) => String(t ?? '').replace(/\s+/g, ' ').trim();
  const objetivo = limpio(texto);
  const hallado = mensajes.find((m) => m && m.direction === 'outgoing'
    && limpio(m.message) === objetivo && Date.parse(m.createdAt) >= desde
    && typeof m.id === 'string' && m.id);
  return hallado ? hallado.id : null;
}

/** Espera una promesa con límite de tiempo: al vencer, lanza. */
export function conLimite(promesa, ms = TIMEOUT_MS) {
  let reloj;
  const limite = new Promise((_, no) => { reloj = setTimeout(() => no(new Error('timeout')), ms); });
  return Promise.race([promesa, limite]).finally(() => clearTimeout(reloj));
}

/**
 * Un lote del programador.
 * deps: { rpc(nombre, args), enviar({conversacion,cuenta,texto,clave}), historial({conversacion,cuenta}),
 *         envioReal: boolean, max?: number, ms?: number }
 */
export async function ejecutarLote(deps) {
  const lote = await deps.rpc('luna27_por_enviar', {});
  const pendientes = Array.isArray(lote?.enviar) ? lote.enviar : [];
  const conciliar = Array.isArray(lote?.conciliar) ? lote.conciliar : [];
  if (!deps.envioReal) {
    // Simulación: ni una llamada al proveedor, ni una reserva.
    return { envioReal: false, pendientes: pendientes.length, conciliar: conciliar.length, conteo: {} };
  }
  const conteo = {};
  const sumar = (k) => { conteo[k] = (conteo[k] || 0) + 1; };

  // 1) Conciliar lo incierto: solo LEER el historial. Jamás reenviar.
  for (const c of conciliar.slice(0, 10)) {
    try {
      const h = await conLimite(deps.historial({ conversacion: c.conversacion, cuenta: c.cuenta }), deps.ms);
      const id = h?.ok ? buscarEnHistorial(h.body?.messages, c.texto, c.reservado) : null;
      await deps.rpc('luna27_resultado', id
        ? { p_intento: c.intento, p_resultado: 'enviado', p_externo: id, p_detalle: { conciliado: true } }
        : { p_intento: c.intento, p_resultado: 'incierto', p_detalle: { conciliacion: h?.ok ? 'no_hallado' : 'sin_historial' } });
      sumar(id ? 'conciliado' : 'sigue_incierto');
    } catch {
      sumar('sigue_incierto');
    }
  }

  // 2) Enviar lo aprobado, de uno en uno. Un incierto detiene el lote.
  // Tope de intentos de reserva por lote: si el límite diario o un bloqueo
  // niega las reservas, el lote no recorre toda la lista (trabajo inútil).
  let enviados = 0;
  let probados = 0;
  for (const oportunidad of pendientes) {
    if (enviados >= (deps.max ?? MAX_POR_LOTE)) break;
    if (probados++ >= (deps.max ?? MAX_POR_LOTE) * 4) { sumar('tope_intentos'); break; }
    const reserva = await deps.rpc('luna27_reservar', { p_oportunidad: oportunidad });
    if (!reserva?.intento) { sumar('no_reservado'); continue; }
    if (deps.trasReservar) await deps.trasReservar(reserva);   // barrera de pruebas
    // Si la base no responde aquí, no se transmite: la reserva vence sola.
    const prep = await deps.rpc('luna27_preparar', { p_intento: reserva.intento });
    if (!prep?.ok) { sumar('cancelado'); continue; }
    if (deps.trasPreparar) await deps.trasPreparar(prep);      // barrera de pruebas
    // 2.8.2.1: control final INMEDIATAMENTE antes del proveedor. Si el cliente
    // escribió después de preparar (o hay un vínculo de caja), no se transmite:
    // como todavía no se llamó al proveedor, la base cierra el intento sin
    // envío. Si la base no responde, tampoco se transmite (queda para la
    // conciliación, que solo lee el historial: nunca reenvía).
    let control = null;
    try {
      control = await deps.rpc('luna2821_ultimo_control', { p_intento: reserva.intento });
    } catch {
      control = null;
    }
    if (!control?.ok) {
      if (control) { sumar('cancelado_ultimo_control'); continue; }
      // Sin control no se transmitió: si la base responde, el intento se cierra
      // como «no transmitido» (no queda incierto ni cuenta para los límites).
      sumar('control_no_disponible');
      try {
        await deps.rpc('luna2821_no_transmitido', { p_intento: reserva.intento, p_motivo: 'control_no_disponible' });
      } catch {
        sumar('sin_anotar');
      }
      break;
    }
    let resp = null;
    try {
      resp = await conLimite(deps.enviar({
        conversacion: prep.conversacion, cuenta: prep.cuenta, texto: prep.texto, clave: prep.intento,
      }), deps.ms);
    } catch {
      resp = null; // timeout o red: no sabemos si salió
    }
    const r = clasificarEnvio(resp);
    try {
      await deps.rpc('luna27_resultado', {
        p_intento: reserva.intento, p_resultado: r.resultado, p_externo: r.externo ?? null,
        p_detalle: { motivo: r.motivo ?? null },
      });
    } catch {
      // Si ni siquiera se pudo anotar, el intento queda «transmitiendo» y la
      // conciliación lo revisará: tampoco se reenvía.
      sumar('sin_anotar');
      break;
    }
    sumar(r.resultado);
    if (r.resultado === 'enviado') enviados++;
    if (r.resultado === 'incierto') break;
  }
  return { envioReal: true, pendientes: pendientes.length, conteo };
}
