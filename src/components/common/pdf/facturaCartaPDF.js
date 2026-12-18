// facturaCartaPDF.js — La factura en HOJA CARTA (8.5 x 11) como PDF de verdad.
//
// El generador que existía (facturaPDF.js) produce el ticket térmico de 80mm:
// sirve para el mostrador, no para mandarle una factura a una empresa. Y la
// hoja carta solo existía como HTML que abría el diálogo de impresión — no
// dejaba un archivo que se pueda adjuntar a un correo o a WhatsApp.
//
// >>> LA ESTRUCTURA ES LA DE UNA ORDEN DE COMPRA CORPORATIVA <<<
// Copiada de la orden de compra de Magna, que es el documento con el que se
// van a cotejar estas facturas: emisor arriba a la izquierda, el recuadro
// del documento arriba a la derecha (No / NCF / Fecha / Condición / Moneda),
// el bloque "Señores" con el cliente, y la tabla con Pos, Código, Cant, Un,
// Precio, Descuento e Importe. Cuando los dos papeles se leen igual, cotejar
// es cuestión de segundos.
//
// >>> EL IMPORTE DE LA LÍNEA VA SIN ITBIS <<<
// Como en la orden de Magna: la línea muestra 17,620.00 y el ITBIS aparece
// una sola vez en los totales. En la base, facturas_detalle.importe viene
// CON ITBIS (20,791.60) y precio sin él, así que aquí se resta.
import jsPDF from 'jspdf';
import { formatoDocDgii } from '@/lib/docFiscal';
import { prepararEcfImpresion } from '@/lib/ecfImpresion';
import autoTable from 'jspdf-autotable';
import { formatInTimeZone } from '@/lib/dateUtils';
import { IDS_GENERICOS } from '@/lib/clienteGenerico';

const money = (v) => new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2, maximumFractionDigits: 2,
}).format(Number(v) || 0);

// El título tiene que decir QUÉ comprobante es. El tipo se lee del propio
// NCF (B01... -> 01): una de crédito fiscal titulada "Factura de Consumo"
// no le sirve al comprador para deducir.
const TITULOS_NCF = {
  '01': 'FACTURA DE CRÉDITO FISCAL',
  '02': 'FACTURA DE CONSUMO',
  '03': 'NOTA DE DÉBITO',
  '04': 'NOTA DE CRÉDITO',
  '11': 'COMPROBANTE DE COMPRAS',
  '14': 'COMPROBANTE GUBERNAMENTAL',
  '15': 'COMPROBANTE PARA EXPORTACIONES',
};

export const tituloComprobante = (factura) => {
  if (factura?.ecf?.titulo) return factura.ecf.titulo;
  const tipo = String(factura?.ncf || '').length >= 3
    ? String(factura.ncf).substring(1, 3)
    : (factura?.tipo_ncf || '');
  return TITULOS_NCF[tipo] || 'FACTURA';
};

// La firma vive en Storage. jsPDF.addImage NO acepta una URL: necesita la
// imagen ya en memoria, asi que se baja y se convierte a dataURL antes de
// armar el documento. Si falla (sin red, archivo borrado), se sigue sin
// firma: una factura sin firma es util, un PDF que no sale no.
const cargarImagen = (url) => new Promise((resolve) => {
  if (!url) return resolve(null);
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      canvas.getContext('2d').drawImage(img, 0, 0);
      resolve({ dataUrl: canvas.toDataURL('image/png'), w: img.naturalWidth, h: img.naturalHeight });
    } catch (e) {
      resolve(null);
    }
  };
  img.onerror = () => resolve(null);
  img.src = url;
});

/**
 * @param {object} factura  con facturas_detalle y clientes
 * @param {object} empresa  config_empresa
 * @param {'abrir'|'descargar'} accion
 */
export const generateFacturaCartaPDF = async (facturaIn, empresa = {}, accion = 'abrir') => {
  // (10/10/2026) e-CF: título electrónico, e-NCF, vencimiento y el QR de la DGII.
  const factura = await prepararEcfImpresion(facturaIn);
  const ecf = factura.ecf || null;
  const [firma, logo, sello] = await Promise.all([cargarImagen(empresa.firma_url), cargarImagen(empresa.logo_url), cargarImagen(empresa.sello_url)]);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'letter' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 14;
  const R = W - M;

  const detalles = factura.facturas_detalle || [];
  const cliente = factura.clientes || {};

  // ---------- EMISOR (arriba a la izquierda) ----------
  // Manda el nombre con el que se autorizó el NCF: es el que la DGII espera
  // ver, no necesariamente el rótulo del local.
  const emisor = factura.nombre_emisor_ncf || empresa.razon_social || empresa.nombre || 'Mi Empresa';
  const comercial = String(empresa.nombre || '').trim();

  let y = 18;
  // (11/11/2026) Logo arriba a la izquierda (hasta 16 mm de alto y 70 de
  // ancho); el nombre y los datos bajan debajo de él.
  if (logo && logo.w > 0 && logo.h > 0) {
    let lh = 16;
    let lw = (logo.w / logo.h) * lh;
    if (lw > 70) { lw = 70; lh = (logo.h / logo.w) * lw; }
    try {
      doc.addImage(logo.dataUrl, 'PNG', M, 10, lw, lh);
      y = 10 + lh + 6;
    } catch (_) { /* sin logo: el PDF sale igual */ }
  }
  // (18/12/2026) La razón social grande solo va en el comprobante fiscal
  // (NCF / e-NCF), donde la DGII la exige. En la factura sin NCF sobraba:
  // salía «MPN Y CAMINERO MOTORS» encima del nombre del local.
  const esFiscal = !!(ecf || factura.ncf);
  if (esFiscal) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.text(String(emisor).toUpperCase(), M, y);
    y += 5;
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(0, 0, 0);
  // El nombre comercial debajo del fiscal si es distinto; sin NCF, va siempre (no hay razón social arriba).
  if (comercial && (!esFiscal || comercial.toUpperCase() !== String(emisor).trim().toUpperCase())) {
    doc.text(comercial, M, y);
    y += 4;
  }
  [empresa.direccion, empresa.ciudad, empresa.telefono ? `Tel: ${empresa.telefono}` : null]
    .filter(Boolean)
    .forEach((linea) => { doc.text(String(linea), M, y); y += 4; });
  if (empresa.rnc) {
    doc.setFont('helvetica', 'bold');
    doc.text(`RNC: ${formatoDocDgii(empresa.rnc)}`, M, y);
    y += 4;
  }
  const yEmisorFin = y;

  // ---------- RECUADRO DEL DOCUMENTO (arriba a la derecha) ----------
  const numeroStr = `FT-${String(factura.numero || 'N/A').padStart(7, '0')}`;
  const boxW = 78;
  const boxX = R - boxW;
  let by = 16;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  // (11/11/2026) "FACTURA DE CRÉDITO FISCAL ELECTRÓNICA" no cabe en una línea:
  // la segunda se montaba sobre la primera fila del recuadro (BRIMAR). El
  // recuadro baja según las líneas que ocupe el título.
  const lineasTitulo = doc.splitTextToSize(tituloComprobante(factura), boxW - 4);
  const altoLineaTitulo = (doc.getFontSize() * 1.15) / doc.internal.scaleFactor;
  doc.text(lineasTitulo, boxX + boxW / 2, by + 4, { align: 'center', lineHeightFactor: 1.15 });
  by += 7 + (lineasTitulo.length - 1) * altoLineaTitulo; // una línea: igual que antes

  const filasDoc = [
    ['No', numeroStr],
    ecf ? ['e-NCF', ecf.encf] : (factura.ncf ? ['NCF', String(factura.ncf)] : null),
    ecf?.fecha_vencimiento ? ['Válida hasta', ecf.fecha_vencimiento] : null,
    ['Fecha', formatInTimeZone(new Date(factura.fecha), 'dd/LL/yyyy')],
    ['Pág.', '1/1'],
    ['Condición', factura.forma_pago === 'CREDITO'
      ? `Crédito ${factura.dias_credito || 0} días` : 'Contado'],
    ['Moneda', 'RD$'],
  ].filter(Boolean);

  const filaH = 5.2;
  const boxH = filasDoc.length * filaH;
  doc.setLineWidth(0.3);
  doc.rect(boxX, by, boxW, boxH);
  doc.line(boxX + 24, by, boxX + 24, by + boxH);   // separador de columnas

  filasDoc.forEach(([etiqueta, valor], i) => {
    const fy = by + filaH * i;
    if (i > 0) doc.line(boxX, fy, boxX + boxW, fy);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.text(etiqueta, boxX + 2, fy + 3.6);
    // El NCF resaltado: es lo primero que se busca al recibir la factura.
    const esNcf = etiqueta === 'NCF' || etiqueta === 'e-NCF';
    doc.setFont('helvetica', esNcf ? 'bold' : 'normal');
    doc.setFontSize(esNcf ? 9.5 : 8.5);
    doc.text(String(valor), boxX + 26, fy + 3.7);
  });

  y = Math.max(yEmisorFin, by + boxH) + 7;

  // ---------- SEÑORES (el cliente) ----------
  const genericIds = IDS_GENERICOS;
  const isGeneric = !cliente.id || genericIds.includes(cliente.id)
    || (cliente.nombre || '').toUpperCase().includes('GENERICO');
  const clienteNombre = (isGeneric && factura.manual_cliente_nombre)
    ? factura.manual_cliente_nombre.toUpperCase()
    : (cliente.nombre || 'CLIENTE GENERICO').toUpperCase();
  const rncCliente = cliente.rnc && cliente.rnc !== '000000000' ? formatoDocDgii(cliente.rnc) : null;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('Señores', M, y);
  y += 4.5;
  doc.setFontSize(8.5);
  // RNC y nombre en la misma línea, como los identifica Magna en su orden.
  doc.text(`${rncCliente ? rncCliente + '  ' : ''}${clienteNombre}`, M, y);
  y += 4;
  doc.setFont('helvetica', 'normal');
  [cliente.direccion, cliente.telefono ? `Tel ${cliente.telefono}` : null]
    .filter(Boolean)
    .forEach((linea) => {
      doc.splitTextToSize(String(linea), 110).forEach((l) => { doc.text(l, M, y); y += 4; });
    });

  y += 3;

  // ---------- CONCEPTO ----------
  // Va ANTES de la tabla, igual que en la orden de Magna: dice de qué se
  // trata el documento completo antes de entrar al detalle.
  if (factura.notas) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.splitTextToSize(String(factura.notas), R - M).forEach((l) => {
      doc.text(l, M, y); y += 4;
    });
    y += 2;
  }

  // ---------- TABLA ----------
  autoTable(doc, {
    startY: y,
    head: [['Pos', 'Código', 'Descripción', 'Cant', 'Un', 'Precio', 'Descuento', 'Importe']],
    body: detalles.map((it, i) => {
      // El importe de la línea SIN ITBIS: en la base viene con el impuesto
      // adentro y el impuesto se muestra una sola vez, en los totales.
      const sinItbis = (Number(it.importe) || 0) - (Number(it.itbis) || 0);
      return [
        String(i + 1).padStart(4, '0'),
        String(it.codigo || ''),
        String(it.descripcion || '').toUpperCase(),
        String(it.cantidad ?? ''),
        'UND',
        money(it.precio),
        money(it.descuento),
        money(sinItbis),
      ];
    }),
    theme: 'grid',
    // (18/12/2026) Texto de las líneas en negro normal (autoTable lo pone gris por defecto).
    styles: { font: 'helvetica', fontStyle: 'normal', fontSize: 8, textColor: 0, cellPadding: 1.6, lineColor: [90, 90, 90], lineWidth: 0.1 },
    headStyles: { fillColor: [240, 240, 240], textColor: 0, fontStyle: 'bold', halign: 'center', fontSize: 8 },
    columnStyles: {
      0: { cellWidth: 11, halign: 'center' },
      1: { cellWidth: 22 },
      2: { cellWidth: 'auto' },
      3: { cellWidth: 12, halign: 'right' },
      4: { cellWidth: 9, halign: 'center' },
      5: { cellWidth: 22, halign: 'right' },
      6: { cellWidth: 20, halign: 'right' },
      7: { cellWidth: 24, halign: 'right' },
    },
    margin: { left: M, right: M },
  });

  y = doc.lastAutoTable.finalY + 5;
  // (11/11/2026) Totales + QR del e-CF + firmas ocupan ~75 mm: si no caben,
  // van en hoja nueva (antes se salían por debajo y el QR no salía).
  if (y > H - 80) { doc.addPage(); y = 20; }

  // ---------- TOTALES ----------
  const totalRow = (etiqueta, valor, negrita = false, size = 9) => {
    doc.setFont('helvetica', negrita ? 'bold' : 'normal');
    doc.setFontSize(size);
    doc.text(etiqueta, R - 30, y, { align: 'right' });
    doc.text(money(valor), R, y, { align: 'right' });
    y += size > 9 ? 6 : 4.6;
  };

  totalRow('Subtotal', factura.subtotal);
  totalRow('Descuentos', factura.descuento || 0);
  totalRow('Otros Cargos', factura.recargo || 0);
  totalRow('ITBIS', factura.itbis);
  if (Number(factura.propina) > 0) totalRow('Propina', factura.propina);
  doc.setLineWidth(0.3);
  doc.line(R - 55, y - 3, R, y - 3);
  y += 0.5;
  totalRow('Total', factura.total, true, 11);

  // A crédito, lo que de verdad queda debiendo.
  if (factura.forma_pago === 'CREDITO') {
    const pendiente = factura.monto_pendiente != null
      ? factura.monto_pendiente
      : (Number(factura.total) || 0) - (Number(factura.monto_recibido) || 0);
    if (Number(factura.monto_recibido) > 0) totalRow('Abono', factura.monto_recibido);
    totalRow('Pendiente', pendiente, true);
  }

  // (28/10/2026) Factura en US$: los montos de arriba ya vienen en dólares.
  if (factura._moneda === 'USD') {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text(`Valores en US$ · Tasa RD$ ${money(factura._tasa)} por US$ 1 · Equivale a RD$ ${money(factura._total_rd)}`, R, y + 1, { align: 'right' });
    y += 6;
  }

  // (27/10/2026) Retenciones del cliente agente de retención: lo que se cobra
  // es el neto. Y la nota del inmueble (sin ITBIS; el 3% lo paga el comprador).
  const retI = Number(factura.itbis_retenido) || 0;
  const retS = Number(factura.isr_retenido) || 0;
  if (retI + retS > 0) {
    if (retI > 0) totalRow('ITBIS retenido', -retI);
    if (retS > 0) totalRow('ISR retenido', -retS);
    totalRow('Total a pagar (neto)', (Number(factura.total) || 0) - retI - retS, true, 10);
  }
  if (factura._tiene_inmueble) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(7.5);
    const nota = doc.splitTextToSize('Inmueble: transferencia no gravada con ITBIS. El impuesto de transferencia inmobiliaria (3% sobre el mayor entre el valor del acto y la tabla de la DGII) lo paga el comprador en la DGII dentro de los 6 meses del acto de venta.', R - M);
    doc.text(nota, M, y + 2);
    y += 2 + nota.length * 3.4;
  }

  // ---------- e-CF: QR + código de seguridad + fecha de firma ----------
  // La DGII lo exige en la representación impresa. A la izquierda, a la
  // altura del cierre de los totales.
  if (ecf && (ecf.qr_data_url || ecf.codigo_seguridad)) {
    const lado = 30;
    const yQ = y + 4;
    if (ecf.qr_data_url) {
      try { doc.addImage(ecf.qr_data_url, 'PNG', M, yQ, lado, lado); } catch (e) { /* sin imagen: queda el texto */ }
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    const xt = ecf.qr_data_url ? M + lado + 4 : M;
    if (ecf.codigo_seguridad) {
      doc.text('Código de seguridad:', xt, yQ + 10);
      doc.setFont('helvetica', 'bold');
      doc.text(String(ecf.codigo_seguridad), xt + 33, yQ + 10);
      doc.setFont('helvetica', 'normal');
    }
    if (ecf.fecha_firma) doc.text(`Fecha de firma digital: ${ecf.fecha_firma}`, xt, yQ + 15);
    y = yQ + lado + 2;
  }

  // ---------- FIRMAS + PIE ----------
  const yFirma = Math.max(y + 16, H - 26);

  // La firma va ENCIMA de la raya, no debajo: apoyada en la linea, como se
  // firma en papel. Se escala a lo alto disponible manteniendo la
  // proporcion, para que no salga aplastada.
  if (firma) {
    const altoMax = 14;
    const anchoMax = 54;
    let fw = (firma.w / firma.h) * altoMax;
    let fh = altoMax;
    if (fw > anchoMax) { fw = anchoMax; fh = (firma.h / firma.w) * anchoMax; }
    try {
      doc.addImage(firma.dataUrl, 'PNG', M + 29 - fw / 2, yFirma - fh - 0.5, fw, fh);
    } catch (e) {
      // Una firma que no se puede dibujar no debe tumbar la factura.
    }
  }

  // (12/11/2026) Sello de la empresa: a la derecha de la firma, montado un
  // poco sobre la raya como se sella en papel. Vacío = no sale.
  if (sello && sello.w > 0 && sello.h > 0) {
    const altoMax = 20;
    const anchoMax = 32;
    let sw = (sello.w / sello.h) * altoMax;
    let sh = altoMax;
    if (sw > anchoMax) { sw = anchoMax; sh = (sello.h / sello.w) * anchoMax; }
    try {
      doc.addImage(sello.dataUrl, 'PNG', M + 50, yFirma + 3 - sh, sw, sh);
    } catch (e) {
      // Un sello que no se puede dibujar no debe tumbar la factura.
    }
  }

  doc.setLineWidth(0.3);
  doc.line(M, yFirma, M + 58, yFirma);
  doc.line(R - 58, yFirma, R, yFirma);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.text('Entregado por', M + 29, yFirma + 3.5, { align: 'center' });
  doc.text('Recibido conforme', R - 29, yFirma + 3.5, { align: 'center' });

  // (11/11/2026) Nota de la empresa (Configuración del Sistema); vacía = no sale.
  if (String(empresa.nota_factura || '').trim()) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(7.5);
    const lineasNota = doc.splitTextToSize(String(empresa.nota_factura).trim(), W - 2 * M).slice(0, 2);
    doc.text(lineasNota, W / 2, H - 14.5 - (lineasNota.length - 1) * 3.2, { align: 'center' });
    doc.setFont('helvetica', 'normal');
  }

  doc.setFontSize(6.5);
  doc.text(
    'Esta factura es un comprobante fiscal válido. Conserve el original para fines de deducción.',
    W / 2, H - 10, { align: 'center' }
  );

  // ---------- SALIDA ----------
  const archivo = `${tituloComprobante(factura).replace(/ /g, '_')}_${ecf?.encf || factura.ncf || numeroStr}.pdf`;
  if (accion === 'descargar') {
    doc.save(archivo);
    return;
  }
  const url = URL.createObjectURL(doc.output('blob'));
  const win = window.open('', '_blank');
  if (win) {
    win.document.write(`<html><head><title>${archivo}</title>
      <style>body{margin:0;padding:0;overflow:hidden}</style></head>
      <body><embed src="${url}#toolbar=1&navpanes=0" type="application/pdf" width="100%" height="100%"/></body></html>`);
    win.document.close();
  } else {
    window.open(url, '_blank');
  }
};
