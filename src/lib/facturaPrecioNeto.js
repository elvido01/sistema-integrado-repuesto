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
// devuelve { general, copia } en fracción.
//   general: el % que, aplicado encima del descuento propio de cada línea, da el monto.
//   copia:   el % que la IA copió en ALGUNAS líneas (Super Gato: 6% en 4 de 7); esas
//            líneas no tienen descuento propio, tienen el general. null si no hubo.
// Sin descuento ({ general: 0 }) si: no hay monto; una fila con cantidad no trae
// precio (el % saldría inflado); el monto es la SUMA de los descuentos propios de
// las líneas (ya está contado); o sale más de la mitad.
const fraccion = (v) => { let d = Number(v) || 0; if (d >= 1) d /= 100; return d > 0 && d < 1 ? d : 0; };
export function descuentoGeneralPorMonto(items, invoice) {
  const nada = { general: 0, copia: null };
  const monto = Math.abs(Number(invoice?.discount_amount) || 0);
  if (!(monto > 0)) return nada;
  const filas = (items || []).filter((it) => Number(it?.qty) > 0);
  if (!filas.length || filas.some((it) => !(Number(it?.unit_cost) > 0))) return nada;
  const bruto = (it) => Number(it.qty) * Number(it.unit_cost);
  const totalBruto = filas.reduce((s, it) => s + bruto(it), 0);
  const propios = filas.reduce((s, it) => s + bruto(it) * fraccion(it.discount_pct), 0);
  if (propios > 0 && cercaDe(propios, monto)) return nada; // el pie suma las líneas
  // ¿La IA copió el general en algunas líneas? Su % es monto ÷ bruto.
  const g0 = monto / totalBruto;
  const esCopia = (it) => Math.abs(fraccion(it.discount_pct) - g0) < 0.0005;
  const copia = filas.some(esCopia) ? g0 : null;
  // Base: lo que queda después del descuento propio de cada línea (las copias no cuentan).
  const base = filas.reduce((s, it) => s + bruto(it) * (1 - (esCopia(it) ? 0 : fraccion(it.discount_pct))), 0);
  const general = base > 0 ? monto / base : 0;
  return general > 0 && general < 0.5 ? { general, copia } : nada;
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
