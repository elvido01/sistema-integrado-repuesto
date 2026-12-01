// (01/12/2026) Piezas paradas con una hermana que se vende. Ver components/products/PiezasParadas.jsx.

export const totalParado = (lista) => (Array.isArray(lista) ? lista : []).reduce((a, p) => a + (Number(p?.valor) || 0), 0);

/** Qué hacer con ella, según su costo y el precio de la que se vende. */
export function consejoParada(p) {
  const precio = Number(p?.precio) || 0;
  const costo = Number(p?.costo) || 0;
  const hermana = Number(p?.hermana_precio) || 0;
  if (!(costo > 0)) return 'Falta el costo: ponlo en su ficha';
  if (precio < costo) return 'Está por debajo del costo: no se deja vender';
  if (hermana > 0 && precio > hermana * 1.15) {
    return hermana > costo ? `Cuesta más que la otra: se puede bajar hasta ${Math.ceil(hermana).toLocaleString('en-US')} sin perder` : 'Cuesta más que la otra y no da para igualarla: véndela por calidad';
  }
  return 'Ofrécela primero';
}

/** Para pegar en un mensaje: una línea por pieza. */
export function textoParadas(lista) {
  return (Array.isArray(lista) ? lista : []).map((p) => `${p.codigo} — ${String(p.descripcion || '').trim()} — hay ${Number(p.existencia)} — RD$ ${(Number(p.precio) || 0).toLocaleString('en-US')} (en vez de ${p.hermana_codigo})`).join('\n');
}
