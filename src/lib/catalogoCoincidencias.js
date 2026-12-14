const normalizar = valor => String(valor ?? '').trim().toUpperCase();

export function extraerCodigos(texto) {
  const tokens = normalizar(texto)
    .replace(/\b([A-Z0-9./-]*\d)[ \t]+(TVS|V|E)(?=[ \t]*(?:\r?$))/gm, '$1$2')
    .replace(/\b(?:C[ÓO]D(?:IGO)?|REF(?:ERENCIA)?|SKU)\s*[.:#-]?\s+(?=[A-Z0-9])/g, ' ')
    .match(/[A-Z0-9]+(?:[-/.][A-Z0-9]+)*/g) ?? [];
  return [...new Set(tokens.filter(t => t.length <= 40 && /\d.*\d.*\d/.test(t)))];
}

export async function sugerirProductos(codigos, suplidorId, buscarProductos) {
  const bases = [...new Set(codigos.map(normalizar).filter(Boolean))];
  if (!bases.length) return { estado: 'Introduce el código', productos: [] };
  if (bases.length > 12) return { estado: 'Demasiados códigos. Corrige la lectura', productos: [] };
  const variantes = new Set(bases);
  for (const base of bases) {
    for (const letra of ['TVS', 'V', 'E']) {
      variantes.add(letra + base);
      variantes.add(base + letra);
    }
  }
  const filas = await buscarProductos([...variantes], suplidorId);
  const unicos = new Map();
  for (const p of filas) {
    if (p.id != null && variantes.has(normalizar(p.codigo))) unicos.set(String(p.id), p);
  }
  const prioridad = p => (p.compradoAlSuplidor === true ? 2 : 0) + Number(bases.includes(normalizar(p.codigo)));
  const productos = [...unicos.values()].sort((a, b) => prioridad(b) - prioridad(a));
  const sugerido = productos.length === 1 && bases.length === 1 && productos[0].compradoAlSuplidor === true;
  return { productos, estado: !productos.length ? 'Sin coincidencias' : sugerido ? 'Sugerencia' : 'Revisar' };
}
