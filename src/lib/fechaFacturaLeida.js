// (01/12/2026) Regla del dueño: el sistema solo puede poner POR SÍ SOLO la fecha que lee
// de la foto si es de hoy o de hasta 7 días atrás. Más vieja, futura o ilegible: la pone
// la persona. El OCR leyó 27/11/2020 donde decía 2026 y la compra quedó con esa fecha.
export const DIAS_MAXIMOS = 7;

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * leida: lo que devolvió el OCR ('2026-11-27'). hoy: Date local (getCurrentDateInTimeZone).
 * → { usar: Date }            se pone sola
 * → { manual: true, motivo }  la tiene que poner la persona
 * → { manual, motivo, sinLeer } no leyó ninguna fecha
 */
export function fechaFacturaLeida(leida, hoy) {
  const t = String(leida ?? '').trim();
  if (!t) return { manual: true, sinLeer: true, motivo: 'No se leyó la fecha en la foto' };
  const m = t.match(/^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/);
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0) : null;
  if (!d || iso(d) !== `${m[1]}-${m[2]}-${m[3]}`) return { manual: true, motivo: `La fecha de la factura no se lee bien (${t.slice(0, 20)})` };
  const dias = Math.round((Date.UTC(hoy.getFullYear(), hoy.getMonth(), hoy.getDate()) - Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
  const bonita = `${m[3]}/${m[2]}/${m[1]}`;
  if (dias < 0) return { manual: true, motivo: `La factura dice ${bonita}, que todavía no ha llegado` };
  if (dias > DIAS_MAXIMOS) return { manual: true, motivo: `La factura dice ${bonita}, hace ${dias.toLocaleString('en-US')} días` };
  return { usar: d };
}

/**
 * Qué hacer con la fecha de la foto según lo que ya hay en pantalla.
 * editando: compra ya grabada. escrita: la tecleó la persona. deFoto: la puso otra foto
 * de esta misma compra. → { fecha, motivo } (fecha null = hay que escribirla).
 */
export function fechaTrasLeer({ leida, hoy, actual, editando, escrita, deFoto, motivoAnterior }) {
  const r = fechaFacturaLeida(leida, hoy);
  // Lo que puso una persona no se toca: solo se avisa si la foto dice otra cosa.
  if (editando || escrita) {
    if (!r.usar && r.sinLeer) return { fecha: actual, motivo: null };
    const igual = actual && String(leida).slice(0, 10) === iso(new Date(actual));
    return { fecha: actual, motivo: igual ? null : (r.motivo || `La foto dice ${String(leida).slice(0, 10).split('-').reverse().join('/')}`) };
  }
  if (r.usar) return { fecha: r.usar, motivo: null, deFoto: true };
  // Segunda página sin fecha: vale lo que dijo la primera (fecha o motivo).
  if (r.sinLeer && (deFoto || motivoAnterior)) return { fecha: actual, motivo: motivoAnterior || null, deFoto };
  return { fecha: null, motivo: r.motivo };
}

/** La que se va a grabar: { error } no se graba, { confirmar } se pregunta, {} bien. */
export function revisarFechaCompra(fecha, hoy) {
  const d = fecha ? new Date(fecha) : null;
  if (!d || Number.isNaN(d.getTime())) return { error: 'Escríbela a mano, como dice la factura, antes de grabar.' };
  const bonita = iso(d).split('-').reverse().join('/');
  if (d.getFullYear() < 2000) return { error: `Dice ${bonita}: escribe el año completo (4 números).` };
  const dias = Math.round((Date.UTC(hoy.getFullYear(), hoy.getMonth(), hoy.getDate()) - Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
  if (dias < 0) return { confirmar: `La fecha de la factura (${bonita}) todavía no ha llegado. ¿Grabarla así?` };
  if (dias > 365) return { confirmar: `La fecha de la factura (${bonita}) es de hace más de un año. ¿Grabarla así?` };
  return {};
}
