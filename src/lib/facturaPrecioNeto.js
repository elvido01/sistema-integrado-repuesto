// =====================================================================
// ¿La factura del suplidor trae PRECIO NETO? (16/11/2026)
// ---------------------------------------------------------------------
// Pedro Racing imprime "Precio lista 179.60 · Precio neto 190.74 · Importe
// 1,144.41": el neto ya trae el descuento (10%) y el ITBIS (18%), y la suma
// de los importes de las filas ES el total de la factura. En ese caso la
// compra va con ITBIS incluido y sin descuento (aplicarlo lo cobra dos veces).
//
// Solo se decide con datos impresos, nunca adivinando:
//   · cada fila con cantidad trae su importe (si falta uno, no se decide);
//   · los importes (también los negativos: devoluciones, bonos) suman el
//     TOTAL impreso;
//   · la factura trae SUBTOTAL y el total es mayor (el ITBIS ya está adentro).
// =====================================================================
export const cercaDe = (a, b, tolerancia = 0.005) => Math.abs(a - b) <= Math.max(1, Math.abs(b) * tolerancia);

// (04/12/2026) Descuento general impreso solo como MONTO ("Menos Descuento: 544.36"):
// en fracción = monto ÷ suma de cantidad × precio. 0 si no hay o no tiene sentido
// (más de la mitad, o sin filas con precio).
export function descuentoGeneralPorMonto(items, invoice) {
  const monto = Math.abs(Number(invoice?.discount_amount) || 0);
  if (!(monto > 0)) return 0;
  const bruto = (items || []).reduce((s, it) => s + (Number(it?.qty) || 0) * (Number(it?.unit_cost) || 0), 0);
  if (!(bruto > 0)) return 0;
  const f = Math.round((monto / bruto) * 10000) / 10000; // 0.06, 0.0525…
  return f > 0 && f < 0.5 ? f : 0;
}

export function esFacturaPrecioNeto(items, invoice) {
  const total = Number(invoice?.total) || 0;
  const subtotal = Number(invoice?.subtotal) || 0;
  if (!(total > 0) || !(subtotal > 0) || !(total > subtotal * 1.01)) return false;
  const filas = (items || []).filter((it) => Number(it?.qty) > 0 || Number(it?.line_total) !== 0);
  if (filas.length === 0) return false;
  // Una fila sin importe no se puede costear por su importe: mejor no decidir.
  if (filas.some((it) => !Number(it?.line_total))) return false;
  const suma = filas.reduce((s, it) => s + Number(it.line_total), 0);
  return cercaDe(suma, total);
}
