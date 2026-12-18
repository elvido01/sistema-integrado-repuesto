// Recibo de ingreso: el cliente puede entregar MÁS de lo que abona y se le
// devuelve la diferencia (devuelta). Reglas:
//  - La devuelta solo sale del EFECTIVO (no se «devuelve» una transferencia ni
//    una tarjeta): si lo que sobra es mayor que el efectivo entregado, error.
//  - Lo que se GUARDA en formas_pago es lo que de verdad quedó: el efectivo se
//    rebaja por la devuelta (el cuadre de caja suma formas_pago.monto del
//    efectivo). Se anotan «recibido» y «devuelta» en la línea de efectivo.
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
export const esEfectivo = (p) => String(p?.forma || '').toLowerCase().includes('efectivo');

export function calcularDevuelta(pagos = [], totalAbonos = 0, totalPendiente = null) {
  const totalPagado = r2(pagos.reduce((s, p) => s + (Number(p.monto) || 0), 0));
  const abonos = r2(totalAbonos);
  const efectivo = r2(pagos.filter(esEfectivo).reduce((s, p) => s + (Number(p.monto) || 0), 0));
  const devuelta = Math.max(0, r2(totalPagado - abonos));
  if (totalPagado + 0.01 < abonos) {
    return { devuelta: 0, efectivo, totalPagado, pagosNetos: pagos, error: 'Las formas de pago no cubren el total abonado.' };
  }
  // Solo hay devuelta si TODO lo pendiente queda pagado: si no, el dinero que sobra
  // debe ir a las facturas (no se «devuelve» lo que el cliente todavía debe).
  if (devuelta > 0.009 && totalPendiente != null && abonos + 0.01 < r2(totalPendiente)) {
    return { devuelta: 0, efectivo, totalPagado, pagosNetos: pagos,
      error: 'El total de formas de pago no coincide con lo abonado: todavía hay facturas pendientes. Asigne el dinero a las facturas o rebaje el pago.' };
  }
  if (devuelta > 0.009 && devuelta > efectivo + 0.009) {
    return { devuelta, efectivo, totalPagado, pagosNetos: pagos,
      error: 'La devuelta solo puede salir del efectivo: lo pagado con tarjeta, transferencia o cheque no puede pasar del total.' };
  }
  if (devuelta <= 0.009) return { devuelta: 0, efectivo, totalPagado, pagosNetos: pagos, error: null };
  // Rebajar la devuelta del efectivo, empezando por la ÚLTIMA línea de efectivo.
  let falta = devuelta;
  const netos = pagos.map((p) => ({ ...p }));
  for (let i = netos.length - 1; i >= 0 && falta > 0.009; i--) {
    if (!esEfectivo(netos[i])) continue;
    const monto = r2(netos[i].monto);
    const quita = Math.min(monto, falta);
    netos[i] = { ...netos[i], monto: r2(monto - quita), recibido: monto, devuelta: r2(quita) };
    falta = r2(falta - quita);
  }
  return { devuelta, efectivo, totalPagado, pagosNetos: netos.filter((p) => r2(p.monto) > 0 || !esEfectivo(p)), error: null };
}
