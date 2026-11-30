// Carta de Ruta en PDF para descargar (30/11/2026).
// Mismo contenido y orden que la hoja impresa (handlePrint de CartaRutaPage):
// si cambia una, cambia la otra. Siempre UNA hoja carta: si no cabe, se achica.
import jsPDF from 'jspdf';

const ANCHO = 215.9;
const ALTO = 279.4;
const MARGEN_X = 20;
const MARGEN_Y = 15;
const PX = 25.4 / 96;      // px de la hoja impresa → mm
const PT = 72 / 96;        // px → puntos de letra

/**
 * Direcciones del pie. (24/10/2026) MotoPréstamos tiene los teléfonos también en
 * "Dirección 2" y salían dos veces: lo que ya va en Teléfonos, o que son solo
 * números de teléfono, no se repite como dirección.
 */
export function direccionesCarta(empresa) {
  const tel = String(empresa?.telefono || '').replace(/\D/g, '');
  const soloTelefonos = (d) => /^[\d\s()/+.,-]+$/.test(d) && d.replace(/\D/g, '').length >= 7;
  return [...new Set([empresa?.direccion1, empresa?.direccion2, empresa?.direccion]
    .map((d) => String(d || '').trim()).filter(Boolean))]
    .filter((d) => !(tel && d.replace(/\D/g, '') === tel) && !soloTelefonos(d));
}

/** El logo como PNG (jsPDF no lee todos los formatos). null si no se puede: sale el nombre. */
export async function cargarLogoCarta(url) {
  if (!url) return null;
  try {
    const r = await fetch(url);
    if (!r.ok) return null;
    const blob = await r.blob();
    const src = URL.createObjectURL(blob);
    try {
      const img = await new Promise((ok, mal) => {
        const i = new Image();
        i.onload = () => ok(i);
        i.onerror = mal;
        i.src = src;
      });
      const w = img.naturalWidth || 400;
      const h = img.naturalHeight || 200;
      const k = Math.min(1, 1000 / Math.max(w, h));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(w * k));
      c.height = Math.max(1, Math.round(h * k));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return { data: c.toDataURL('image/png'), w: c.width, h: c.height };
    } finally {
      URL.revokeObjectURL(src);
    }
  } catch {
    return null;
  }
}

export function nombreArchivoCarta(carta, numero) {
  const limpio = String(carta?.cliente_nombre || 'cliente')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9]+/g, ' ').trim().slice(0, 60);
  return `Carta de Ruta${numero ? ` ${String(numero).padStart(5, '0')}` : ''} - ${limpio || 'cliente'}.pdf`;
}

// Dibuja con la escala k y devuelve hasta dónde llegó (mm).
function dibujar(doc, { carta, empresa, numero, fechaStr, logo }, k) {
  const t = (v) => String(v ?? '');
  const centro = ANCHO / 2;
  const der = ANCHO - MARGEN_X;
  const util = ANCHO - MARGEN_X * 2;
  const mm = (px) => px * PX * k;
  let y = MARGEN_Y;

  const letra = (px, estilo = 'normal') => { doc.setFont('times', estilo); doc.setFontSize(px * PT * k); };
  // Una línea de texto: baja el alto de la línea y escribe en la base.
  const linea = (texto, px, { estilo = 'normal', x = centro, align = 'center', alto = 1.2, color = [0, 0, 0] } = {}) => {
    letra(px, estilo);
    doc.setTextColor(...color);
    const h = mm(px * alto);
    doc.text(t(texto), x, y + h * 0.5 + mm(px) * 0.33, { align });
    y += h;
  };
  const parrafo = (texto, px, ancho, opciones = {}) => {
    letra(px, opciones.estilo);
    for (const l of doc.splitTextToSize(t(texto), ancho)) linea(l, px, opciones);
  };
  const subrayado = (texto, px) => {
    letra(px, 'bold');
    const w = doc.getTextWidth(t(texto));
    linea(texto, px, { estilo: 'bold' });
    doc.setLineWidth(0.25);
    doc.setDrawColor(0);
    doc.line(centro - w / 2, y - mm(1.5), centro + w / 2, y - mm(1.5));
  };
  const asteriscos = () => { y += mm(2); linea('*'.repeat(60), 13, { color: [51, 51, 51] }); y += mm(2); };

  // Encabezado
  const yInicio = y;
  if (logo) {
    const esc = Math.min(mm(280) / logo.w, mm(110) / logo.h);
    const w = logo.w * esc;
    const h = logo.h * esc;
    doc.addImage(logo.data, 'PNG', centro - w / 2, y, w, h);
    y += h;
  } else {
    parrafo(t(empresa?.nombre || 'CAMINERO MOTORS').toUpperCase(), 26, util, { estilo: 'bold' });
  }
  if (empresa?.rnc) linea(`RNC: ${empresa.rnc}`, 15);
  linea('CARTA DE RUTA', 17, { estilo: 'bold', color: [178, 34, 34] });
  const yFinal = y;
  if (logo) {
    // A la derecha, a la altura del logo (sin logo, el nombre ocupa ese sitio).
    y = yInicio + mm(40);
    const rotulo = numero ? `Nº ${String(numero).padStart(5, '0')}` : '';
    if (rotulo) linea(rotulo, 16, { estilo: 'bold', x: der, align: 'right' });
    y = yFinal;
  } else if (numero) {
    linea(`Nº ${String(numero).padStart(5, '0')}`, 16, { estilo: 'bold', x: der, align: 'right' });
  }
  y = Math.max(y, yInicio + mm(110)) + mm(10);

  linea(`Fecha: ${t(fechaStr)}`, 17, { estilo: 'bold', x: der, align: 'right' });
  y += mm(20);

  // Cliente: rótulo en negrita y el dato normal
  for (const [rotulo, valor] of [['NOMBRE: ', carta.cliente_nombre], ['CEDULA: ', carta.cliente_cedula]]) {
    letra(17, 'bold');
    const w = doc.getTextWidth(rotulo);
    letra(17);
    const renglones = doc.splitTextToSize(t(valor), util - w);
    const y0 = y;
    linea(rotulo, 17, { estilo: 'bold', x: MARGEN_X, align: 'left', alto: 1.8 });
    y = y0;
    (renglones.length ? renglones : ['']).forEach((l) => linea(l, 17, { x: MARGEN_X + w, align: 'left', alto: 1.8 }));
  }
  y += mm(18);

  y += mm(6);
  subrayado('DESCRIPCIÓN DE FACTURA', 16);
  asteriscos();
  y += mm(4);
  parrafo(carta.descripcion_factura, 16, util - mm(40), { estilo: 'bold' });
  y += mm(10);
  asteriscos();
  subrayado('DESCRIPCIÓN DE LA MOTOCICLETA', 16);
  asteriscos();
  y += mm(8);

  // Motocicleta en dos columnas centradas
  const filas = [
    [`TIPO: ${t(carta.tipo)}`, `CHASIS: ${t(carta.chasis)}`],
    [`MARCA: ${t(carta.marca)}`, `MOTOR: ${t(carta.motor)}`],
    [`COLOR: ${t(carta.color)}`, `PLACA: ${t(carta.placa)}`],
    [`MODELO: ${t(carta.modelo)}`, `AÑO: ${t(carta.anio)}`],
  ];
  letra(16, 'bold');
  const w1 = Math.max(...filas.map((f) => doc.getTextWidth(f[0])));
  const w2 = Math.max(...filas.map((f) => doc.getTextWidth(f[1])));
  const hueco = Math.max(4, Math.min(mm(60), util - w1 - w2));
  const x1 = Math.max(MARGEN_X, centro - (w1 + hueco + w2) / 2);
  for (const [a, b] of filas) {
    const y0 = y;
    linea(a, 16, { estilo: 'bold', x: x1, align: 'left', alto: 1.8 });
    y = y0;
    linea(b, 16, { estilo: 'bold', x: x1 + w1 + hueco, align: 'left', alto: 1.8 });
    y += mm(4);
  }
  y += mm(18);

  for (const c of t(carta.clausulas).split('\n').filter((l) => l.trim())) {
    parrafo(c.trim(), 15, util - mm(20), { x: MARGEN_X + mm(10), align: 'left', alto: 1.7 });
  }

  // Firmas
  const firma = (x, ancho, rotulo) => {
    doc.setLineWidth(0.3);
    doc.setDrawColor(0);
    doc.line(x - ancho / 2, y, x + ancho / 2, y);
    const y0 = y;
    y += mm(4);
    linea(rotulo, 16, { estilo: 'bold', x });
    const fin = y;
    y = y0;
    return fin;
  };
  y += mm(80);
  y = firma(centro, mm(250), 'COMPRADOR') + mm(80);
  const xi = MARGEN_X + util * 0.225;
  const fin = firma(xi, mm(200), 'REALIZADO');
  firma(ANCHO - xi, mm(200), 'DESPACHADO');
  y = fin + mm(30);

  // Pie
  const dirs = direccionesCarta(empresa);
  const contacto = [empresa?.telefono ? `Teléfonos: ${empresa.telefono}` : '', empresa?.email || ''].filter(Boolean).join(' • ');
  if (dirs.length || contacto) {
    doc.setLineWidth(0.2);
    doc.setDrawColor(204);
    doc.line(MARGEN_X, y, der, y);
    y += mm(8);
    if (dirs.length) parrafo(dirs.join(', '), 14, util, { alto: 1.5 });
    if (contacto) parrafo(contacto, 14, util, { alto: 1.5 });
  }
  return y;
}

/** Arma el PDF (una sola hoja). El que llama hace doc.save(nombre). */
export function generarCartaRutaPDF(datos) {
  const nuevo = () => new jsPDF({ unit: 'mm', format: 'letter', compress: true });
  const limite = ALTO - MARGEN_Y;
  let doc = nuevo();
  let k = 1;
  let fin = dibujar(doc, datos, k);
  // Al achicar, los párrafos se reparten distinto: se baja poco a poco hasta que entre.
  while (fin > limite && k > 0.4) {
    k = Math.max(0.4, k - 0.03);
    doc = nuevo();
    fin = dibujar(doc, datos, k);
  }
  return doc;
}
