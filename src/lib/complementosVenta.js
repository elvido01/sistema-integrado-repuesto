// (01/12/2026) "También se lleva" en Ventas. Ver components/ventas/TambienSeLleva.jsx.

/** Los productos de la factura, sin repetir; el de la fila amarilla va de último (manda). */
export function idsParaComplementos(items, currentItem) {
  const ids = [...(Array.isArray(items) ? items : []), currentItem]
    .filter((x) => x?.producto_id && x.naturaleza !== 'servicio')
    .map((x) => String(x.producto_id));
  return [...new Set(ids.reverse())].reverse();
}

/**
 * La línea que se cambiaría por la parada: { tipo: 'fila' | 'linea', item } o null si no se
 * puede sin riesgo: línea con nota, repetida, con descuento o precio acordado (una
 * cotización, un precio tecleado), la de la promoción, o la fila amarilla corrigiendo otra.
 */
export function lineaACambiar(items, currentItem, editandoIndex, conId, promoId = null) {
  if (editandoIndex !== null && editandoIndex !== undefined) return null;
  const en = (Array.isArray(items) ? items : []).filter((x) => x?.producto_id === conId);
  const fila = currentItem?.producto_id === conId;
  if (en.length + (fila ? 1 : 0) !== 1) return null;
  const item = fila ? currentItem : en[0];
  if (item.id !== item.producto_id || item.naturaleza === 'servicio') return null;
  if (promoId && conId === promoId) return null;
  if (!(Number(item.cantidad) > 0)) return null; // borró la cantidad para teclear otra
  if (Number(item.descuento) > 0 || item.precio_lista === undefined || item.precio_lista === null) return null;
  if (Math.abs(Number(item.precio) - Number(item.precio_lista)) > 0.005) return null;
  return { tipo: fila ? 'fila' : 'linea', item };
}

/** De las paradas que devolvió la base, la primera que ALCANZA para cada línea (máximo 2). */
export function paradasQueSirven(paradas, items, currentItem, editandoIndex, promoId = null) {
  const en = new Set([...(Array.isArray(items) ? items : []), currentItem].filter((x) => x?.producto_id).map((x) => x.producto_id));
  const out = new Map();
  for (const c of Array.isArray(paradas) ? paradas : []) {
    if (out.has(c.con_id) || en.has(c.id) || [...out.values()].some((o) => o.id === c.id)) continue;
    const l = lineaACambiar(items, currentItem, editandoIndex, c.con_id, promoId);
    if (l && Number(c.existencia) >= Number(l.item.cantidad)) out.set(c.con_id, c);
  }
  return [...out.values()].slice(0, 2);
}

/** Por qué se sugiere, en una frase. */
export function motivoComplemento(c) {
  if (c?.origen === 'fijo') return `Relacionada a mano con ${c.con_codigo}`;
  if (c?.origen === 'historial') return `${c.veces} de ${c.de} facturas con ${c.con_codigo} también la llevaron`;
  if (c?.confirmar_moto) return `Va con ${c.con_codigo}. Pregunta de qué moto es`;
  return `Va con ${c?.con_codigo}${c?.misma_moto ? ' (misma moto)' : ''}`;
}
