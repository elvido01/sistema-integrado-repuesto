// Reglas de la cotización que se hace desde un chat (Sales Hub). Sin red: se prueban solas.

// El mismo precio que enseña el buscador y cobra Ventas: precio1 de la presentación
// que afecta la factura (o la primera); productos.precio puede estar atrasado.
export const precioDeVenta = (product) => {
  const pres = product?.presentaciones;
  if (Array.isArray(pres) && pres.length > 0) {
    const p1 = parseFloat((pres.find(p => p.afecta_ft) || pres[0])?.precio1 || 0);
    if (p1 > 0) return p1;
  }
  return Number(product?.precio || product?.precio1 || 0);
};

// Dos borradores iguales dan la misma firma: sirve para reenviar en vez de duplicar.
export const firmaDelBorrador = (items) => JSON.stringify((items || [])
  .map(i => [i.producto_id, Number(i.cantidad || 0), Number(i.precio_unitario || 0)])
  .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))));

// Zernio corta el texto en 4,000 caracteres: se parte por líneas enteras.
export const partirMensaje = (texto, max = 3500) => {
  const partes = [];
  let actual = '';
  for (const linea of String(texto || '').split('\n')) {
    const junto = actual ? `${actual}\n${linea}` : linea;
    if (junto.length > max && actual) {
      partes.push(actual.trim());
      actual = linea;
    } else actual = junto;
  }
  if (actual.trim()) partes.push(actual.trim());
  return partes.filter(Boolean);
};
