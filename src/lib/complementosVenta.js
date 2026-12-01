// (01/12/2026) "También se lleva" en Ventas. Ver components/ventas/TambienSeLleva.jsx.

/** Los productos de la factura, sin repetir; el de la fila amarilla va de último (manda). */
export function idsParaComplementos(items, currentItem) {
  const ids = [...(Array.isArray(items) ? items : []), currentItem]
    .filter((x) => x?.producto_id && x.naturaleza !== 'servicio')
    .map((x) => String(x.producto_id));
  return [...new Set(ids.reverse())].reverse();
}

/** Por qué se sugiere, en una frase. */
export function motivoComplemento(c) {
  if (c?.origen === 'fijo') return `Relacionada a mano con ${c.con_codigo}`;
  if (c?.origen === 'historial') return `${c.veces} de ${c.de} facturas con ${c.con_codigo} también la llevaron`;
  if (c?.confirmar_moto) return `Va con ${c.con_codigo}. Pregunta de qué moto es`;
  return `Va con ${c?.con_codigo}${c?.misma_moto ? ' (misma moto)' : ''}`;
}
