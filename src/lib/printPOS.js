import { pieMotoFlowHtml, setPieMotoFlowVisible } from '@/lib/pieMotoFlow';
import { formatInTimeZone, formatFechaDMY } from './dateUtils';
import { formatoDocDgii } from '@/lib/docFiscal';
import { prepararEcfImpresion, ecfBloqueHtml, ecfVenceHtml, esEncf, extrasFacturaHtml } from '@/lib/ecfImpresion';
import { printHtmlSmart, printViaBrowser, isSilentPrintEnabled } from './printHtmlSmart';
import { IDS_GENERICOS } from '@/lib/clienteGenerico';
import { fechaCapitalVencimiento } from '@/lib/clienteDesdeSolicitud';
import { importeLineaCompra, pctDescuentoTexto } from '@/lib/compraLinea';
import { toast } from '@/components/ui/use-toast';

// Emite una plantilla HTML. Si el usuario activó "impresión sin diálogo" y el
// agente está corriendo, sale por el agente (silencioso); si no, por el
// navegador (comportamiento de siempre). Fire-and-forget: no bloquea.
//   tipo: 'ticket' (térmico ESC/POS) | 'carta' (hoja completa vía imagen GDI)
//   anchoMM: ancho útil del papel térmico (72 para 4"/80mm, 48 para 58mm)
const emitirImpresion = (html, opts = {}) => {
  try {
    Promise.resolve(printHtmlSmart(html, opts)).catch(() => printViaBrowser(html));
  } catch (_) {
    printViaBrowser(html);
  }
};

// ── Recibos con las LETRAS DE LA IMPRESORA (31/12/2026) ──────────────────
// Una sola regla para el recibo de ingreso y el de pago, nuevos o reimpresos:
//  · la PC que factura con letra de impresora (sin diálogo, Agente o QZ) saca
//    así también los recibos, por el mismo motor;
//  · la reimpresión ({ agente: true }) lo intenta siempre. Si nadie eligió
//    Agente/QZ, solo cuando la impresora es térmica (una láser imprimiría símbolos);
//  · si no se encuentra la impresora, sale la plantilla de siempre;
//  · si el envío falla sin saberse si el papel salió, NO se repite: serían dos
//    recibos de un cobro. Se avisa y la persona decide.
const deEstaPC = (clave) => { try { return localStorage.getItem(clave); } catch (_) { return null; } };
const facturaNativo = () => ['agent', 'qz'].includes(deEstaPC('ventas_printMethod'));

/** Método de Recibo de Ingreso: el elegido en su pantalla o, si no, como factura esta PC. */
export const metodoReciboIngreso = () => deEstaPC('recibo_ingreso_print_method') || (facturaNativo() ? 'native' : 'browser');

// Errores que ocurren ANTES de que salga papel: ahí sí se puede usar la plantilla.
const NO_IMPRIMIO = /OpenPrinter|no detectado|no se pudo (iniciar|escribir)|requerido|inv[aá]lid|demasiado grande/i;

// nativo: true = letra de impresora; false = no, salvo "sin diálogo"; sin poner = como factura la PC.
const emitirRecibo = async (armar, html, { nativo, ...opts } = {}) => {
  const elegido = nativo ?? facturaNativo();   // la persona escogió Agente/QZ en esta PC
  if (!elegido && !isSilentPrintEnabled() && !opts.agente) { emitirImpresion(html, opts); return; }
  let enviado = false;
  try {
    const imp = await import('@/services/printerAdapter');
    const escpos = armar(await import('@/services/escposReceipt'));
    const ventas = deEstaPC('ventas_printMethod');
    const pref = imp.getPreferredBackend();
    const primero = ventas === 'qz' || (ventas !== 'agent' && !isSilentPrintEnabled() && pref === 'qz') ? 'qz' : 'agent';
    // El otro motor solo si el primero no encuentra impresora y la PC no lo prohíbe.
    const motores = primero === 'qz' ? ['qz', ...(pref === 'qz' ? [] : ['agent'])]
      : ['agent', ...(nativo && pref !== 'agent' ? ['qz'] : [])];
    let motor; let impresora; let error;
    for (const m of motores) {
      try { impresora = await imp.findReceiptPrinter(RECEIPT_PRINTER_NAMES, m); motor = m; break; } catch (err) { error = err; }
    }
    if (!motor) throw error;
    if (!elegido && !imp.esTermica(impresora)) throw new Error(`${impresora} no es térmica`);
    enviado = true;
    await (motor === 'qz' ? imp.printEscPosPorQz : imp.printEscPosPorAgente)(impresora, escpos);
  } catch (err) {
    console.warn('[recibo] letra de la impresora:', err?.message || err);
    if (enviado && !NO_IMPRIMIO.test(err?.message || '')) {
      toast({ variant: 'destructive', title: 'La impresora no confirmó el recibo', description: 'Mira si salió el papel. Si no salió, reimprímelo desde Transacciones.' });
      return;
    }
    emitirImpresion(html, opts);
  }
};

const escHtml = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const formatCurrency = (value) => {
  return (parseFloat(value) || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
};

const renderFacturaNotas = (notas) => {
  const clean = String(notas || '').trim();
  if (!clean) return '';
  return `
        <div class="notas-factura">
          <strong>Notas:</strong> ${clean}
        </div>
  `;
};

// ── Configuración de empresa para encabezados de impresión ──
let _empresaConfig = { nombre: 'Sistema', direccion: '', ciudad: '', telefono: '', rnc: '', slogan: '', razonSocial: '' };

export const setEmpresaPrintConfig = (empresa) => {
  if (empresa) {
    _empresaConfig = {
      nombre: empresa.nombre || 'Sistema',
      direccion: empresa.direccion || '',
      ciudad: empresa.ciudad || '',
      telefono: empresa.telefono || '',
      // Con guiones, como lo escribe la DGII (solo se muestra).
      rnc: formatoDocDgii(empresa.rnc || ''),
      slogan: empresa.slogan || '',
      // Nombre ante la DGII. En una persona fisica NO es el nombre del
      // negocio: Repuestos Morla factura a nombre de Elvido Manuel
      // Caminero Morla, y un comprobante fiscal tiene que decirlo.
      razonSocial: empresa.razon_social || '',
      // (11/11/2026) Logo de la empresa: sale arriba en la hoja carta/media.
      logoUrl: empresa.logo_url || '',
      // (11/11/2026) Nota al pie de la hoja carta: la escribe cada empresa.
      notaFactura: empresa.nota_factura || '',
      // (12/11/2026) Firma y sello: salen en la hoja carta/media solo si la empresa los subió.
      firmaUrl: empresa.firma_url || '',
      selloUrl: empresa.sello_url || '',
    };
    // (16/11/2026) Pie "Sistema de Gestión MotoFlow": lo quita solo el súper admin.
    setPieMotoFlowVisible(!empresa.sin_pie_motoflow);
  } else {
    // Empresa sin config (o cambiando de empresa): el pie vuelve al de todas,
    // no se queda el de la empresa anterior.
    setPieMotoFlowVisible(true);
  }
};

// Los PDF (pedido, cotización, recibo...) usan la misma empresa que los tickets.
export const getEmpresaPrintConfig = () => _empresaConfig;

const getHeaderHTML = (overrideName) => {
  const name = overrideName || _empresaConfig.nombre;
  const lines = [`<h1 class="bold">${name}</h1>`];
  if (_empresaConfig.direccion) lines.push(`<p>${_empresaConfig.direccion}</p>`);
  if (_empresaConfig.ciudad) lines.push(`<p>${_empresaConfig.ciudad}</p>`);
  if (_empresaConfig.telefono) lines.push(`<p class="num">${_empresaConfig.telefono}</p>`);
  // Solo cuando difiere del nombre comercial: si son iguales, repetirlo
  // ensucia el ticket sin agregar nada.
  const rs = (_empresaConfig.razonSocial || "").trim();
  if (rs && rs.toUpperCase() !== String(name).trim().toUpperCase()) {
    lines.push(`<p>${rs}</p>`);
  }
  if (_empresaConfig.rnc) lines.push(`<p class="num"><strong>RNC:</strong> ${_empresaConfig.rnc}</p>`);
  return lines.join('\n        ');
};

export const printFacturaPOS = async (facturaIn, printFormat = 'pos_4inch') => {
  // (10/10/2026) Si el comprobante es un e-NCF, se juntan antes los datos de la
  // representación impresa (título, QR, código de seguridad, fecha de firma).
  const factura = await prepararEcfImpresion(facturaIn);
  // Route to full/half page template
  if (printFormat === 'full_page' || printFormat === 'half_page') {
    return printFacturaFullPage(factura, printFormat);
  }

  const details = factura.facturas_detalle || [];
  const client = factura.clientes || {};
  const fechaStr = formatInTimeZone(new Date(factura.fecha), 'd/L/yyyy');
  const horaStr = formatInTimeZone(new Date(factura.fecha), 'hh:mm a');
  const numeroStr = `FT-${String(factura.numero || 'N/A').padStart(7, '0')}`;

  const is4inch = printFormat === 'pos_4inch';
  const pageWidth = is4inch ? '100mm' : '80mm';
  const bodyWidth = is4inch ? '72mm' : '68mm';
  // (16/11/2026) Recibo COMPACTO, como los sistemas comerciales: texto del
  // tamaño de la letra A de la térmica (~3 mm, 42-48 caracteres por línea),
  // sin negrita salvo nombre, título del e-CF y total, y poco espacio entre
  // líneas. Antes 14-15 px todo en negrita: una venta de un artículo gastaba
  // casi el doble de papel. QR del e-CF a 25 mm (la DGII pide mínimo 22 mm).
  const baseFontSize = is4inch ? '12.5px' : '12px';

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8">
      <style>
        @page {
          margin: 0;
          size: ${pageWidth} auto;
        }
        html, body {
          margin: 0;
          padding: 0;
          background-color: #fff;
        }
        body {
          width: ${bodyWidth};
          margin: 0;
          padding: 1mm 3mm;
          box-sizing: border-box;
          font-family: Arial, Helvetica, sans-serif;
          font-size: ${baseFontSize};
          font-weight: 400;
          line-height: 1.15;
          color: #000;
          -webkit-print-color-adjust: exact;
        }
        p { margin: 0; }
        strong, .bold { font-weight: 700; }
        .text-center { text-align: center; }
        .text-right { text-align: right; }
        .header { margin-bottom: 2px; }
        .header h1 { font-size: 16px; margin: 0 0 1px; font-weight: 900; }
        .header p { margin: 0; font-size: 11px; color: #000; }

        .section { margin-bottom: 2px; }
        .row { display: flex; justify-content: space-between; margin-bottom: 0; }
        .client-info-row { display: flex; gap: 4px; margin-bottom: 0; }
        .separator { border-top: 1px dashed #000; margin: 3px 0; height: 0; }
        .double-separator { border-top: 2px double #000; margin: 3px 0; height: 0; }

        .num { font-family: Arial, Helvetica, sans-serif; }

        table { width: 100%; border-collapse: collapse; table-layout: fixed; }
        th { text-align: left; padding-bottom: 1px; font-size: 10.5px; font-weight: 700; border-bottom: 1px solid #000; }
        .item-name { text-transform: uppercase; padding-top: 2px; word-wrap: break-word; line-height: 1.15; }
        .item-details { padding-bottom: 1px; }
        .item-details td.text-right { font-family: Arial, Helvetica, sans-serif; }

        .totals-container { margin-top: 2px; }
        .totals-row { display: flex; justify-content: flex-end; margin-bottom: 0; }
        .totals-label { text-align: right; padding-right: 6px; flex: 1; }
        .totals-value { text-align: right; width: 80px; font-variant-numeric: tabular-nums; font-family: Arial, Helvetica, sans-serif; }

        .grand-total { font-size: 15px; margin-top: 2px; padding-top: 2px; font-weight: 900; border-top: 1px solid #000; }
        .footer { margin-top: 4px; font-size: 11px; line-height: 1.15; }
        .notas-factura { margin: 3px 0; font-size: 11px; line-height: 1.2; white-space: pre-wrap; word-break: break-word; }
        .ecf-ri { margin-top: 4px !important; line-height: 1.2 !important; }
      </style>
    </head>
    <body onload="window.print()">
      <div class="header text-center">
        ${getHeaderHTML(factura.nombre_emisor_ncf)}
        ${factura.ecf
          ? `<div style="margin-top: 2px; font-size: 12px; font-weight: 700; line-height: 1.15;">${factura.ecf.titulo}</div>`
          : `<div style="margin-top: 2px; font-size: 13px; font-weight: 700; letter-spacing: 1px;">FACTURA</div>`}
      </div>

      <div class="section">
        <div class="row">
          <span>Numero : <span class="num">${numeroStr}</span></span>
          <span class="text-right num">${horaStr}</span>
        </div>
        <div class="row">
          <span>Fecha  : <span class="num">${fechaStr}</span></span>
        </div>
        <div class="row">
          <span>Vence  : <span class="num">${(() => {
            if (factura.forma_pago !== 'CREDITO') return '</span> <strong>CONTADO</strong>';
            const vence = new Date(factura.fecha);
            vence.setDate(vence.getDate() + (factura.dias_credito || 30));
            return formatInTimeZone(vence, 'd/L/yyyy') + '</span>   <strong>CREDITO</strong>';
          })()}</span>
        </div>
        ${factura.ecf ? `
        <div class="row" style="margin-top: 2px;">
          <span>e-NCF  : <strong>${factura.ecf.encf}</strong></span>
        </div>
        ${factura.ecf.fecha_vencimiento ? `<div class="row"><span>${ecfVenceHtml(factura.ecf)}</span></div>` : ''}
        ` : factura.ncf ? `
        <div class="row" style="margin-top: 2px;">
          <span>NCF    : <strong>${factura.ncf}</strong></span>
        </div>
        ` : ''}

        <div class="client-info-row" style="margin-top: 2px;">
          <span>Cliente :</span>
          <span>
            ${(() => {
      const genericIds = IDS_GENERICOS;
      const isGeneric = !client.id || genericIds.includes(client.id) || (client.nombre?.toUpperCase().includes('GENERICO'));
      return (isGeneric && factura.manual_cliente_nombre)
        ? factura.manual_cliente_nombre.toUpperCase()
        : (client.nombre || 'CLIENTE GENERICO').toUpperCase();
    })()}
          </span>
        </div>

        ${client.rnc && client.rnc !== '000000000' ? `
        <div class="client-info-row">
          <span>RNC    : ${formatoDocDgii(client.rnc)}</span>
        </div>
        ` : ''}
        ${/* Sin dirección o teléfono (cliente genérico) no se gastan líneas en "N/A". */ ''}
        ${String(client.direccion || '').trim() && !/^n\/?a$/i.test(String(client.direccion).trim()) ? `
        <div class="client-info-row">
          <span>Direccion : ${client.direccion}</span>
        </div>` : ''}
        ${String(client.telefono || '').trim() && !/^n\/?a$/i.test(String(client.telefono).trim()) ? `
        <div class="client-info-row">
          <span>Tel. : ${client.telefono}</span>
        </div>` : ''}
      </div>

      <div class="separator"></div>
      <div style="font-size: 10.5px; margin-bottom: 1px;">Descripcion de la Mercancia</div>
      <table>
        <thead>
          <tr>
            <th width="22%">CANT.</th>
            <th width="28%" class="text-right">PRECIO</th>
            <th width="20%" class="text-right">ITBIS</th>
            <th width="30%" class="text-right">MONTO</th>
          </tr>
        </thead>
        <tbody>
          ${details.map(item => `
            <tr>
              <td colspan="4" class="item-name">${(item.descripcion || '').toUpperCase()}</td>
            </tr>
            <tr class="item-details">
              <td width="22%" style="white-space: nowrap;">${item.cantidad} UND</td>
              <td width="28%" class="text-right">${formatCurrency(item.precio)}</td>
              <td width="20%" class="text-right">${formatCurrency(item.itbis)}</td>
              <td width="30%" class="text-right">${formatCurrency(item.importe)}${(item.itbis || 0) < 0.01 ? ' E' : ''}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
      <div class="separator"></div>

      <div class="totals-container">
        <div class="totals-row">
          <div class="totals-label">Sub-Total :</div>
          <div class="totals-value">${formatCurrency(factura.subtotal)}</div>
        </div>
        ${Number(factura.descuento || 0) > 0.004 ? `
        <div class="totals-row">
          <div class="totals-label">Descuento en Items :</div>
          <div class="totals-value">${formatCurrency(factura.descuento)}</div>
        </div>` : ''}
        <div style="display: flex; justify-content: space-between;">
          <div style="width: 60px; font-size: 10px; margin-top: 2px;">
            Valores en<br/>DOP
          </div>
          <div style="flex-grow: 1;">
            <div class="totals-row">
              <div class="totals-label">ITBIS :</div>
              <div class="totals-value">${formatCurrency(factura.itbis)}</div>
            </div>
            
            <div class="totals-row grand-total">
              <div class="totals-label">TOTAL :</div>
              <div class="totals-value">${formatCurrency(factura.total)}</div>
            </div>
          </div>
        </div>
      </div>

      <div class="separator"></div>

      ${factura.forma_pago === 'CONTADO' ? `
        <div class="totals-container">
          <div class="totals-row">
            <div class="totals-label">PAGADO:</div>
            <div class="totals-value">${formatCurrency(factura.monto_recibido)}</div>
          </div>
          <div class="totals-row">
            <div class="totals-label">CAMBIO:</div>
            <div class="totals-value">${formatCurrency(factura.cambio)}</div>
          </div>
        </div>
        <div class="separator"></div>
      ` : `
        <div class="totals-container">
          ${factura.monto_recibido > 0 ? `
          <div class="totals-row">
            <div class="totals-label">ABONO:</div>
            <div class="totals-value">${formatCurrency(factura.monto_recibido)}</div>
          </div>
          ` : ''}
          <div class="totals-row">
            <div class="totals-label">PENDIENTE:</div>
            <div class="totals-value">${formatCurrency(factura.monto_pendiente || (factura.total - (factura.monto_recibido || 0)))}</div>
          </div>
        </div>
        <div class="separator"></div>
      `}

      ${renderFacturaNotas(factura.notas)}

      ${extrasFacturaHtml(factura)}
      ${ecfBloqueHtml(factura.ecf, { qr: '25mm', fuente: '10.5px' })}

      <div class="footer">
        <p>Vendedor : ${factura.vendedor || _empresaConfig.nombre}</p>
        <p class="text-center" style="margin-top: 2px; font-weight: 700;">*** GRACIAS POR SU COMPRA ***</p>
      </div>
      ${pieMotoFlowHtml()}
    </body>
    </html>
  `;

  // Impresión sin diálogo por el agente si está activo; sino, navegador.
  // (28/10/2026) Factura en dólares: las etiquetas también.
  emitirImpresion(factura._moneda === 'USD' ? html.replace(/RD\$/g, 'US$') : html, { tipo: 'ticket', anchoMM: is4inch ? 72 : 68 });
};

// ── Full Page / Half Page Invoice ──
// Factura A4 estilo dealer (Caminero Motors): datos del vehiculo + forma de
// pago con inicial/pagares. Se usa cuando la factura viene de una solicitud
// financiada (factura.solicitud presente). El cliente mostrado es el COMPRADOR
// real (manual_cliente_nombre / solicitud), no la financiera.
// (12/11/2026) Firma y sello de la empresa sobre "Entregado por" (hoja carta /
// media carta). Sin firma ni sello, las rayas quedan en blanco como antes.
const firmaSelloHtml = (isHalf, recibe = 'Recibido conforme') => `
      <div style="display:flex; justify-content:space-between; align-items:flex-end; margin-top:${isHalf ? '10px' : '22px'}; page-break-inside:avoid;">
        <div style="position:relative; width:42%; text-align:center;">
          <div style="height:${isHalf ? '40px' : '56px'}; display:flex; align-items:flex-end; justify-content:center;">
            ${_empresaConfig.firmaUrl ? `<img src="${escHtml(_empresaConfig.firmaUrl)}" alt="" style="max-height:100%; max-width:70%; object-fit:contain;">` : ''}
          </div>
          ${_empresaConfig.selloUrl ? `<img src="${escHtml(_empresaConfig.selloUrl)}" alt="" style="position:absolute; right:-${isHalf ? '40px' : '64px'}; bottom:-${isHalf ? '6px' : '10px'}; max-height:${isHalf ? '58px' : '84px'}; max-width:${isHalf ? '90px' : '130px'}; object-fit:contain;">` : ''}
          <div style="border-top:1px solid #000; padding-top:2px; font-size:${isHalf ? '10px' : '11px'};">Entregado por</div>
        </div>
        <div style="width:42%; text-align:center;">
          <div style="border-top:1px solid #000; padding-top:2px; font-size:${isHalf ? '10px' : '11px'};">${recibe}</div>
        </div>
      </div>`;

const printFacturaDealerFullPage = (factura) => {
  const emp = _empresaConfig;
  const sol = factura.solicitud || {};
  const details = factura.facturas_detalle || [];
  const fechaStr = formatInTimeZone(new Date(factura.fecha), 'd/M/yyyy');
  const horaStr = formatInTimeZone(new Date(factura.fecha), 'hh:mm a');
  const venceStr = sol.fecha_vencimiento ? formatInTimeZone(new Date(`${String(sol.fecha_vencimiento).slice(0,10)}T00:00:00`), 'd/M/yyyy') : '';
  const numeroStr = String(factura.numero || '').padStart(7, '0');

  const buyerNombre = (factura.manual_cliente_nombre || sol.cliente_nombre || factura.clientes?.nombre || '').toUpperCase();
  const buyerCodigo = sol.cliente_rnc || factura.clientes?.codigo || '';
  const buyerRnc = sol.cliente_rnc || '';

  const inicial = parseFloat(sol.inicial) || 0;
  const nCuotas = parseInt(sol.tiempo_meses) || 0;
  const cuota = parseFloat(sol.cuota_mensual) || 0;
  const matricula = sol._matricula || 'TRÁMITE';
  const placa = sol._placa || 'TRÁMITE';

  const html = `
    <!DOCTYPE html>
    <html><head><meta charset="UTF-8"><style>
      @page { margin: 12mm 12mm; size: 8.5in 11in; }
      * { box-sizing: border-box; margin: 0; padding: 0; }
      body { font-family: Arial, Helvetica, sans-serif; font-size: 12px; color: #000; line-height: 1.35; -webkit-print-color-adjust: exact; }
      .top { display: flex; justify-content: space-between; align-items: flex-start; }
      .emp h1 { font-size: 20px; font-weight: 900; }
      .emp .slogan { font-style: italic; font-size: 12px; }
      .emp p { font-size: 11px; }
      .doc { text-align: right; }
      .doc .t { font-size: 18px; font-weight: 900; letter-spacing: 2px; }
      .doc .ncf { font-size: 12px; font-weight: 700; margin-top: 4px; }
      .cab { display: flex; justify-content: space-between; gap: 12px; margin-top: 10px; }
      .cli-box { border: 1px solid #000; border-radius: 4px; padding: 6px 8px; flex: 1.4; }
      .cli-box .ln { display: flex; gap: 6px; margin: 1px 0; }
      .cli-box .k { width: 70px; color: #333; }
      .cli-box .v { font-weight: 700; }
      .meta { flex: 1; }
      .meta .ln { display: flex; justify-content: space-between; border-bottom: 1px solid #ccc; padding: 1px 0; }
      .meta .k { color: #333; }
      .meta .v { font-weight: 700; }
      table { width: 100%; border-collapse: collapse; margin-top: 8px; }
      th { border-top: 1px solid #000; border-bottom: 1px solid #000; padding: 3px 6px; text-align: left; font-size: 11px; text-transform: uppercase; }
      th.num, td.num { text-align: right; }
      td { padding: 3px 6px; font-size: 12px; }
      .veh-pay { display: flex; gap: 12px; margin-top: 6px; }
      .veh { flex: 1.5; display: grid; grid-template-columns: auto 1fr auto 1fr; gap: 1px 8px; align-content: start; }
      .veh .k { color: #333; }
      .veh .v { font-weight: 700; }
      .pay { flex: 1; }
      .pay .ttl { border-bottom: 1px solid #000; font-weight: 700; margin-bottom: 3px; }
      .pay .line { font-weight: 700; }
      .tots { width: 250px; margin-left: auto; margin-top: 6px; border: 1px solid #000; }
      .tots .r { display: flex; justify-content: space-between; padding: 2px 8px; border-bottom: 1px solid #ddd; }
      .tots .r:last-child { border-bottom: none; }
      .tots .r.final { font-weight: 900; background: #eee; }
      .firmas { display: flex; justify-content: space-around; margin-top: 28px; }
      .firmas .f { text-align: center; width: 40%; border-top: 1px solid #000; padding-top: 2px; font-size: 11px; }
      .nota { font-size: 9px; text-align: center; margin-top: 14px; color: #222; line-height: 1.3; }
    </style></head>
    <body onload="window.print()">
      <div class="top">
        <div class="emp">
          <h1>${emp.nombre}</h1>
          ${emp.slogan ? `<div class="slogan">${emp.slogan}</div>` : ''}
          ${emp.direccion ? `<p>${emp.direccion}</p>` : ''}
          ${emp.telefono ? `<p>${emp.telefono}</p>` : ''}
          ${emp.rnc ? `<p>${formatoDocDgii(emp.rnc)}</p>` : ''}
        </div>
        <div class="doc">
          <div class="t">${factura.ecf ? factura.ecf.titulo : 'FACTURA'}</div>
          <div class="ncf">${factura.ecf ? `e-NCF: ${factura.ecf.encf}` : `NCF: ${factura.ncf || ''}`}</div>
          ${factura.ecf?.fecha_vencimiento ? `<div style="font-size:11px;">${ecfVenceHtml(factura.ecf)}</div>` : ''}
        </div>
      </div>

      <div class="cab">
        <div class="cli-box">
          <div class="ln"><span class="k">Cliente</span><span class="v">${buyerCodigo}</span><span class="k" style="width:auto;margin-left:auto;">RNC:</span><span class="v">${buyerRnc && buyerRnc !== buyerCodigo ? buyerRnc : ''}</span></div>
          <div class="ln"><span class="k">Nombre</span><span class="v">${buyerNombre}</span></div>
          <div class="ln"><span class="k">Dirección</span><span class="v">${sol.cliente_direccion || ''}</span></div>
          <div class="ln"><span class="k">Teléfonos</span><span class="v">${sol.cliente_telefono || ''}</span></div>
        </div>
        <div class="meta">
          <div class="ln"><span class="k">Numero</span><span class="v">${numeroStr}</span></div>
          <div class="ln"><span class="k">Fecha</span><span class="v">${fechaStr} ${horaStr}</span></div>
          <div class="ln"><span class="k">Vence</span><span class="v">${venceStr}</span></div>
          <div class="ln"><span class="k">Vendedor</span><span class="v">${factura.vendedor || ''}</span></div>
        </div>
      </div>

      <table>
        <thead><tr>
          <th style="width:8%;" class="num">Cant.</th>
          <th style="width:18%;">Referencia</th>
          <th style="width:34%;">Descripción</th>
          <th style="width:14%;" class="num">Precio Unit.</th>
          <th style="width:8%;" class="num">Desc.</th>
          <th style="width:8%;" class="num">ITBIS</th>
          <th style="width:10%;" class="num">Total</th>
        </tr></thead>
        <tbody>
          ${details.map(item => `
            <tr>
              <td class="num">${Number(item.cantidad || 1).toFixed(2)} UND</td>
              <td>${(item.codigo || '').toUpperCase()}</td>
              <td>${(item.descripcion || '').toUpperCase()}</td>
              <td class="num">${formatCurrency(item.precio)}</td>
              <td class="num">${formatCurrency(item.descuento || 0)}</td>
              <td class="num">${formatCurrency(item.itbis || 0)}</td>
              <td class="num">${formatCurrency(item.importe)}</td>
            </tr>`).join('')}
        </tbody>
      </table>

      <div class="veh-pay">
        <div class="veh">
          <span class="k">Tipo</span><span class="v">MOTOCICLETA</span>
          <span class="k">Chasis</span><span class="v">${(sol.chasis || '').toUpperCase()}</span>
          <span class="k">Marca</span><span class="v">${(sol.marca || '').toUpperCase()}</span>
          <span class="k">Color</span><span class="v">${(sol.color || '').toUpperCase()}</span>
          <span class="k">Modelo</span><span class="v">${(sol.modelo || '').toUpperCase()}</span>
          <span class="k">Motor</span><span class="v">${(sol.motor || '').toUpperCase()}</span>
          <span class="k">Año</span><span class="v">${sol.anio || ''}</span>
          <span class="k">Matrícula</span><span class="v">${matricula}</span>
          <span class="k"></span><span class="v"></span>
          <span class="k">Placa</span><span class="v">${placa}</span>
        </div>
        <div class="pay">
          <div class="ttl">Forma de Pago</div>
          ${inicial > 0 ? `<div class="line">INICIAL = ${formatCurrency(inicial)}</div>` : ''}
          ${sol.tipo_financiamiento === 'vencimiento' && cuota > 0
            ? `<div class="line">A vencimiento: interés de ${formatCurrency(cuota)} por período; capital ${formatCurrency(parseFloat(sol.financiamiento) || 0)} ${fechaCapitalVencimiento(sol) ? `el ${formatFechaDMY(fechaCapitalVencimiento(sol))}` : "al final"}</div>`
            : (nCuotas > 0 && cuota > 0 ? `<div class="line">Pendiente ${nCuotas} Pagarés de ${formatCurrency(cuota)}</div>` : '')}
          <div style="margin-top:8px;color:#333;">Valores Expresado en<br><b>DOP</b></div>
        </div>
      </div>

      <div class="tots">
        <div class="r"><span>Sub-Total</span><span>${formatCurrency(factura.subtotal)}</span></div>
        <div class="r"><span>Descuento</span><span>${formatCurrency(factura.descuento || 0)}</span></div>
        <div class="r"><span>Recargo</span><span>${formatCurrency(factura.recargo || 0)}</span></div>
        <div class="r"><span>ITBIS</span><span>${formatCurrency(factura.itbis || 0)}</span></div>
        <div class="r final"><span>Total Facturado</span><span>${formatCurrency(factura.total)}</span></div>
      </div>

      ${extrasFacturaHtml(factura)}
      ${ecfBloqueHtml(factura.ecf, { qr: '30mm' })}

      ${(_empresaConfig.firmaUrl || _empresaConfig.selloUrl) ? firmaSelloHtml(false, 'Recibido por') : `
      <div class="firmas">
        <div class="f">Entregado por</div>
        <div class="f">Recibido por</div>
      </div>`}

      <div class="nota">
        NOTA: Las facturas a crédito vencen según las condiciones de pago indicadas, devengan intereses mensuales a partir de su vencimiento.
        NO aceptamos devoluciones después de 48 horas de despachada la mercancía.
      </div>
    </body></html>`;

  // Factura dealer en hoja completa (carta) → imagen GDI o navegador.
  emitirImpresion(factura._moneda === 'USD' ? html.replace(/RD\$/g, 'US$') : html, { tipo: 'carta' });
};

const printFacturaFullPage = (factura, printFormat) => {
  // Factura estilo dealer (moto financiada) si viene de una solicitud
  if (factura.solicitud) {
    return printFacturaDealerFullPage(factura);
  }
  const details = factura.facturas_detalle || [];
  const client = factura.clientes || {};
  const seller = factura.perfiles || {};
  const fechaStr = formatInTimeZone(new Date(factura.fecha), 'd/L/yyyy');
  const numeroStr = `FT-${String(factura.numero || 'N/A').padStart(7, '0')}`;

  const isHalf = printFormat === 'half_page';
  const pageSize = isHalf ? '8.5in 5.5in' : '8.5in 11in';

  const genericIds = IDS_GENERICOS;
  const isGeneric = !client.id || genericIds.includes(client.id) || (client.nombre?.toUpperCase().includes('GENERICO'));
  const clienteName = (isGeneric && factura.manual_cliente_nombre)
    ? factura.manual_cliente_nombre.toUpperCase()
    : (client.nombre || 'CLIENTE GENERICO').toUpperCase();

  // El TITULO tiene que decir que comprobante es. Estaba fijo en "Factura de
  // Consumo": una de credito fiscal impresa asi no le sirve al comprador
  // para deducir, por mas que el NCF fuera correcto.
  // El tipo sale del NCF mismo (B01... -> 01) y si no hay NCF, del campo.
  const tipoComprobante = String(factura.ncf || '').length >= 3
    ? String(factura.ncf).substring(1, 3)
    : (factura.tipo_ncf || '');
  const TITULOS_NCF = {
    '01': 'FACTURA DE CRÉDITO FISCAL',
    '02': 'Factura de Consumo',
    '03': 'NOTA DE DÉBITO',
    '04': 'NOTA DE CRÉDITO',
    '11': 'COMPROBANTE DE COMPRAS',
    '14': 'COMPROBANTE GUBERNAMENTAL',
    '15': 'COMPROBANTE PARA EXPORTACIONES',
  };
  const tituloFactura = factura.ecf ? factura.ecf.titulo : (TITULOS_NCF[tipoComprobante] || 'Factura');

  // El nombre del emisor con el que se autorizo el NCF manda sobre el
  // comercial; si no viene, la razon social; si tampoco, el nombre.
  const emisorNombre = factura.nombre_emisor_ncf || _empresaConfig.nombre;
  const emisorRazon = (_empresaConfig.razonSocial || '').trim();
  const mostrarRazon = emisorRazon && emisorRazon.toUpperCase() !== String(emisorNombre).trim().toUpperCase();

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8">
      <style>
        /* (11/11/2026) Margen de página 0: con margen en @page el navegador
           imprime arriba la fecha/hora y el título ("Ventas — MotoFlow") y
           abajo la dirección web (BRIMAR). Los lados van en el padding del body
           y arriba/abajo en las filas vacías de table.pagina, que se repiten en
           CADA hoja (una factura larga no queda pegada al borde en la 2.ª). */
        @page {
          margin: 0;
          size: ${pageSize};
        }
        * { box-sizing: border-box; margin: 0; padding: 0; }
        table.pagina { width: 100%; border-collapse: collapse; }
        table.pagina > thead > tr > td, table.pagina > tfoot > tr > td { height: ${isHalf ? '8mm' : '12mm'}; padding: 0; border: 0; }
        table.pagina > tbody > tr > td { padding: 0; border: 0; vertical-align: top; }
        body {
          padding: 0 ${isHalf ? '10mm' : '15mm'};
          font-family: Arial, Helvetica, sans-serif;
          font-size: ${isHalf ? '11px' : '13px'};
          color: #000;
          line-height: 1.4;
          -webkit-print-color-adjust: exact;
        }
        .header {
          text-align: center;
          margin-bottom: ${isHalf ? '8px' : '14px'};
          border-bottom: 2px solid #000;
          padding-bottom: ${isHalf ? '6px' : '10px'};
        }
        .header .logo {
          display: block;
          margin: 0 auto ${isHalf ? '3px' : '6px'};
          max-height: ${isHalf ? '34px' : '58px'};
          max-width: 60%;
          object-fit: contain;
        }
        .header h1 {
          font-size: ${isHalf ? '16px' : '20px'};
          font-weight: 900;
          text-transform: uppercase;
          margin-bottom: 2px;
        }
        .header p {
          font-size: ${isHalf ? '10px' : '12px'};
          margin: 1px 0;
        }
        .titulo-factura {
          display: flex;
          justify-content: space-between;
          align-items: center;
          border-bottom: 2px solid #000;
          padding: ${isHalf ? '4px 0' : '6px 0'};
          margin-bottom: ${isHalf ? '6px' : '10px'};
        }
        .titulo-factura h2 {
          font-size: ${isHalf ? '14px' : '17px'};
          font-weight: 900;
          text-transform: uppercase;
        }
        .titulo-factura .rnc {
          font-size: ${isHalf ? '12px' : '14px'};
          font-weight: 700;
        }
        .info-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 2px ${isHalf ? '20px' : '40px'};
          margin-bottom: ${isHalf ? '8px' : '12px'};
          font-size: ${isHalf ? '11px' : '13px'};
        }
        .info-grid .label {
          font-weight: 400;
          color: #333;
        }
        .info-grid .value {
          font-weight: 700;
        }
        .info-row {
          display: flex;
          gap: 8px;
          margin-bottom: 2px;
        }
        table {
          width: 100%;
          border-collapse: collapse;
          margin-bottom: ${isHalf ? '6px' : '10px'};
        }
        thead th {
          background: #f5f0d0;
          border: 1px solid #bbb;
          padding: ${isHalf ? '3px 6px' : '5px 8px'};
          text-align: left;
          font-size: ${isHalf ? '10px' : '12px'};
          font-weight: 900;
          text-transform: uppercase;
        }
        thead th.num { text-align: right; }
        tbody td {
          border: 1px solid #ddd;
          padding: ${isHalf ? '2px 6px' : '4px 8px'};
          font-size: ${isHalf ? '11px' : '13px'};
        }
        tbody td.num { text-align: right; font-variant-numeric: tabular-nums; }
        .notas {
          font-size: ${isHalf ? '9px' : '10px'};
          color: #555;
          margin: ${isHalf ? '4px' : '8px'} 0;
          font-style: italic;
          line-height: 1.3;
        }
        .notas-factura {
          font-size: ${isHalf ? '10px' : '12px'};
          color: #111;
          margin: ${isHalf ? '4px' : '8px'} 0;
          line-height: 1.35;
          white-space: pre-wrap;
          word-break: break-word;
        }
        .totales-box {
          width: ${isHalf ? '200px' : '260px'};
          margin-left: auto;
          border: 1px solid #bbb;
        }
        .totales-box .tot-row {
          display: flex;
          justify-content: space-between;
          padding: ${isHalf ? '2px 8px' : '4px 10px'};
          border-bottom: 1px solid #ddd;
          font-size: ${isHalf ? '11px' : '13px'};
        }
        .totales-box .tot-row:last-child { border-bottom: none; }
        .totales-box .tot-row.total-final {
          font-weight: 900;
          font-size: ${isHalf ? '13px' : '15px'};
          background: #f5f0d0;
        }
        .totales-box .tot-label { font-weight: 400; }
        .totales-box .tot-value { font-weight: 700; font-variant-numeric: tabular-nums; }
        .footer-info {
          margin-top: ${isHalf ? '8px' : '14px'};
          font-size: ${isHalf ? '10px' : '11px'};
          border-top: 1px solid #ccc;
          padding-top: 4px;
        }
        .ncf-box {
          border: 2px solid #000;
          padding: ${isHalf ? '3px 8px' : '5px 12px'};
          margin: ${isHalf ? '4px 0' : '8px 0'};
          display: flex;
          align-items: baseline;
          gap: 10px;
          justify-content: center;
        }
        .ncf-box span {
          font-size: ${isHalf ? '9px' : '10px'};
          letter-spacing: 1px;
          text-transform: uppercase;
        }
        .ncf-box strong {
          font-size: ${isHalf ? '14px' : '17px'};
          letter-spacing: 1px;
        }
      </style>
    </head>
    <body onload="window.print()">
    <table class="pagina"><thead><tr><td></td></tr></thead><tfoot><tr><td></td></tr></tfoot><tbody><tr><td>

      <!-- HEADER: Empresa -->
      <div class="header">
        ${_empresaConfig.logoUrl ? `<img class="logo" src="${escHtml(_empresaConfig.logoUrl)}" alt="">` : ''}
        <h1>${emisorNombre}</h1>
        ${mostrarRazon ? `<p>${emisorRazon}</p>` : ''}
        ${_empresaConfig.direccion ? `<p>${_empresaConfig.direccion}</p>` : ''}
        ${_empresaConfig.ciudad ? `<p>${_empresaConfig.ciudad}</p>` : ''}
        ${_empresaConfig.telefono ? `<p>CEL / TEL: ${_empresaConfig.telefono}</p>` : ''}
      </div>

      <!-- TITULO: tipo de comprobante + RNC -->
      <div class="titulo-factura">
        <h2>${tituloFactura}</h2>
        <span class="rnc">RNC: ${_empresaConfig.rnc || 'N/A'}&nbsp;&nbsp;&nbsp;Nº ${numeroStr}</span>
      </div>

      ${factura.ecf ? `
      <div class="ncf-box">
        <span>e-NCF</span><strong>${factura.ecf.encf}</strong>
        ${factura.ecf.fecha_vencimiento ? `<span style="margin-left:12px;">${ecfVenceHtml(factura.ecf)}</span>` : ''}
      </div>` : factura.ncf ? `
      <!-- NCF: sin esto el comprobante no vale. No se imprimia en hoja
           grande, solo en el ticket. -->
      <div class="ncf-box">
        <span>NCF</span><strong>${factura.ncf}</strong>
      </div>` : ''}

      <!-- INFO CLIENTE -->
      <div class="info-grid">
        <div class="info-row">
          <span class="label">Nombre/Razón Social:</span>
          <span class="value">${clienteName}</span>
        </div>
        <div class="info-row">
          <span class="label">Fecha:</span>
          <span class="value">${fechaStr}</span>
        </div>
        <div class="info-row">
          <span class="label">Dirección:</span>
          <span class="value">${client.direccion || 'N/A'}</span>
        </div>
        <div class="info-row">
          <span class="label">RNC:</span>
          <span class="value">${client.rnc && client.rnc !== '000000000' ? formatoDocDgii(client.rnc) : 'N/A'}</span>
        </div>
      </div>

      <!-- TABLA DE ITEMS -->
      <table>
        <thead>
          <tr>
            <th style="width: 50%;">Descripción</th>
            <th class="num" style="width: 12%;">Cantidad</th>
            <th class="num" style="width: 18%;">Precio Un.</th>
            <th class="num" style="width: 20%;">Total</th>
          </tr>
        </thead>
        <tbody>
          ${details.map(item => `
            <tr>
              <td>${(item.descripcion || '').toUpperCase()}</td>
              <td class="num">${item.cantidad}</td>
              <td class="num">${formatCurrency(item.precio)}</td>
              <td class="num">${formatCurrency(item.importe)}</td>
            </tr>
          `).join('')}
          ${details.length < (isHalf ? 5 : 12) ? Array(Math.max(0, (isHalf ? 5 : 12) - details.length)).fill(0).map(() => `
            <tr><td>&nbsp;</td><td></td><td></td><td></td></tr>
          `).join('') : ''}
        </tbody>
      </table>

      ${renderFacturaNotas(factura.notas)}

      <!-- NOTA de la empresa (Configuración del Sistema); vacía = no sale -->
      ${_empresaConfig.notaFactura ? `<p class="notas">${escHtml(_empresaConfig.notaFactura)}</p>` : ''}

      <!-- TOTALES -->
      <div class="totales-box">
        <div class="tot-row">
          <span class="tot-label">SUB TOTAL RD$</span>
          <span class="tot-value">${formatCurrency(factura.subtotal)}</span>
        </div>
        ${factura.descuento > 0 ? `
        <div class="tot-row">
          <span class="tot-label">DESCUENTO</span>
          <span class="tot-value">${formatCurrency(factura.descuento)}</span>
        </div>` : ''}
        <div class="tot-row">
          <span class="tot-label">ITBIS</span>
          <span class="tot-value">${formatCurrency(factura.itbis)}</span>
        </div>
        <div class="tot-row total-final">
          <span class="tot-label">TOTAL RD$</span>
          <span class="tot-value">${formatCurrency(factura.total)}</span>
        </div>
      </div>

      ${extrasFacturaHtml(factura)}
      ${ecfBloqueHtml(factura.ecf, { qr: '30mm', fuente: '11px' })}

      ${(_empresaConfig.firmaUrl || _empresaConfig.selloUrl) ? firmaSelloHtml(isHalf) : ''}

      ${factura.forma_pago === 'CREDITO' ? `
      <div class="footer-info">
        <strong>CRÉDITO:</strong> ${factura.dias_credito || 30} días
      </div>` : ''}

      <!-- PIE -->
      <div class="footer-info">
        <span>Le Atendió: ${seller?.email?.split('@')[0] || 'N/A'}</span>
        &nbsp;&nbsp;|&nbsp;&nbsp;
        <span>Vendedor: ${factura.vendedor || _empresaConfig.nombre}</span>
      </div>
    </td></tr></tbody></table>
    </body>
    </html>
  `;

  // Hoja carta / media carta: a la impresora de hojas, no a la de tickets.
  emitirImpresion(factura._moneda === 'USD' ? html.replace(/RD\$/g, 'US$') : html, { tipo: 'carta' });
};

export const printDevolucionPOS = (devolucion, factura, cliente, details) => {
  const fechaStr = formatInTimeZone(new Date(devolucion.fecha_devolucion), 'd/L/yyyy');
  const horaStr = formatInTimeZone(new Date(), 'hh:mm a');
  const numeroStr = `DV-${String(devolucion.numero || 'N/A').padStart(7, '0')}`;

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8">
      <style>
        @page {
          margin: 0;
          size: 80mm auto;
        }
        html, body {
          margin: 0;
          padding: 0;
          background-color: #fff;
        }
        body {
          width: 78mm;
          margin: 0;
          padding: 2mm 3mm;
          box-sizing: border-box;
          font-family: Arial, Helvetica, sans-serif;
          font-size: 11px;
          line-height: 1.2;
          color: #000;
          -webkit-print-color-adjust: exact;
        }
        .text-center { text-align: center; }
        .text-right { text-align: right; }
        .bold { font-weight: bold; }
        .header { margin-bottom: 8px; }
        .header h1 { font-size: 15px; margin: 0; font-weight: 800; }
        .header p { margin: 1px 0; font-size: 10px; color: #333; }
        
        .section { margin-bottom: 8px; }
        .row { display: flex; justify-content: space-between; margin-bottom: 2px; }
        .client-info-row { display: flex; gap: 4px; margin-bottom: 2px; }
        .separator { border-top: 1px dashed #000; margin: 4px 0; height: 0; }
        .double-separator { border-top: 2px double #000; margin: 6px 0; height: 0; }
        
        table { width: 100%; border-collapse: collapse; table-layout: fixed; }
        th { text-align: left; font-weight: bold; padding-bottom: 2px; font-size: 11px; }
        .item-name { font-weight: bold; text-transform: uppercase; padding-top: 4px; font-size: 11px; word-wrap: break-word; }
        .item-details { padding-bottom: 4px; font-size: 10px; }
        
        .totals-container { margin-top: 8px; padding-top: 4px; }
        .totals-row { display: flex; justify-content: flex-end; margin-bottom: 2px; }
        .totals-label { text-align: right; padding-right: 8px; flex: 1; }
        .totals-value { text-align: right; width: 100px; }
        
        .grand-total { font-size: 13px; margin-top: 4px; padding-top: 4px; font-weight: bold; }
        .footer { margin-top: 15px; font-size: 10px; line-height: 1.2; padding-top: 4px; }
      </style>
    </head>
    <body onload="window.print()">
      <div class="header text-center">
        ${getHeaderHTML()}
        <div style="margin-top: 4px;" class="bold underline text-lg">DEVOLUCION</div>
      </div>

      <div class="section">
        <div class="row">
          <span>Numero : <span class="bold">${numeroStr}</span></span>
          <span class="text-right">${horaStr}</span>
        </div>
        <div class="row">
          <span>Fecha  : ${fechaStr}</span>
        </div>
        <div class="row">
          <span>Factura Orig. : <span class="bold">${factura.numero}</span></span>
        </div>

        <div class="client-info-row" style="margin-top: 4px;">
          <span class="bold">Cliente :</span>
          <span class="bold">${(cliente?.nombre || factura.manual_cliente_nombre || 'CLIENTE GENERICO').toUpperCase()}</span>
        </div>

        <div class="client-info-row">
          <span>Direccion : ${cliente?.direccion || 'N/A'}</span>
        </div>
        <div class="client-info-row">
          <span>Tel. : ${cliente?.telefono || 'N/A'}</span>
        </div>
      </div>

      <div class="separator"></div>
      <div style="font-size: 10px; font-weight: bold; margin-bottom: 4px;">Descripcion de la Mercancia</div>
      <table>
        <thead>
          <tr>
            <th width="15%">CANT.</th>
            <th width="55%">DESCRIPCION</th>
            <th width="30%" class="text-right">IMPORTE</th>
          </tr>
        </thead>
        <tbody>
          ${details.map(item => `
            <tr>
              <td width="15%">${item.cantidad} UND</td>
              <td width="55%" class="item-name" style="padding-top: 4px;">${(item.descripcion || '').toUpperCase()}</td>
              <td width="30%" class="text-right">${formatCurrency(item.importe)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
      <div class="separator"></div>

      <div class="totals-container">
        <div style="display: flex; justify-content: space-between;">
          <div style="width: 100px; font-weight: bold; font-size: 10px; margin-top: 4px;">
            Valores en<br/>DOP
          </div>
          <div style="flex-grow: 1;">
            <div class="totals-row">
              <div class="totals-label">Sub-Total :</div>
              <div class="totals-value">${formatCurrency(devolucion.subtotal)}</div>
            </div>
            <div class="totals-row">
              <div class="totals-label">Descuento :</div>
              <div class="totals-value">-${formatCurrency(devolucion.descuento_total)}</div>
            </div>
            <div class="totals-row">
              <div class="totals-label">ITBIS :</div>
              <div class="totals-value">${formatCurrency(devolucion.itbis_total)}</div>
            </div>
            
            <div class="row" style="justify-content: flex-end; margin: 4px 0;">
              <span style="letter-spacing: -1px;">==========</span>
            </div>

            <div class="totals-row grand-total">
              <div class="totals-label">TOTAL DEV.:</div>
              <div class="totals-value">${formatCurrency(devolucion.total_devolucion)}</div>
            </div>
            ${devolucion.efectivo_devuelto != null && Number(devolucion.efectivo_devuelto) < Number(devolucion.total_devolucion) - 0.004 ? `
            <div class="totals-row">
              <div class="totals-label">MENOS RETENIDO:</div>
              <div class="totals-value">${formatCurrency(Number(devolucion.total_devolucion) - Number(devolucion.efectivo_devuelto))}</div>
            </div>
            <div class="totals-row grand-total">
              <div class="totals-label">ENTREGADO:</div>
              <div class="totals-value">${formatCurrency(devolucion.efectivo_devuelto)}</div>
            </div>` : ''}
          </div>
        </div>
      </div>


      <div class="separator"></div>

      ${devolucion.notas ? `
        <div class="section">
          <span class="bold uppercase text-[10px]">Notas:</span>
          <p style="margin-top: 2px; font-size: 10px;">${devolucion.notas}</p>
        </div>
        <div class="separator"></div>
      ` : ''}

      <div class="footer">
        <p>Le Atendio : ${devolucion.usuario_id || 'N/A'}</p>
        <p>Vendedor : ${_empresaConfig.nombre}</p>
        <p class="text-center" style="margin-top: 8px;">COMPROBANTE DE DEVOLUCION</p>
        <p class="text-center" style="font-size: 9px; margin-top: 4px;">Este documento acredita el ingreso de la mercancía al almacén.</p>
      </div>
      ${pieMotoFlowHtml()}
    </body>
    </html>
  `;

  emitirImpresion(html, { tipo: 'ticket', anchoMM: 72 });
};

export const printReciboPOS = (reciboData, { nativo } = {}) => {
  const { numero, fecha, clienteNombre, balanceAnterior, totalPagado, balanceActual, abonos, formasPago, concepto } = reciboData;
  // (25/11/2026) Sin facturas abonadas (cobro del colegio, otros ingresos): sale
  // el concepto y no los balances del cliente, que ahí no aplican.
  const sinFacturas = !(abonos || []).length;
  const escTxt = (x) => String(x ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  const fechaStr = formatInTimeZone(new Date(fecha), 'd/L/yyyy');
  const horaStr = formatInTimeZone(new Date(), 'hh:mm a');

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8">
      <style>
        @page { margin: 0; size: 80mm auto; }
        html, body { background-color: #fff; }
        /* Pegado a la izquierda como la factura: 'margin: 0 auto' centraba el
           recibo y lo corría a la derecha (se cortaba al imprimir). */
        body {
          width: 78mm; margin: 0; padding: 2mm 4mm; box-sizing: border-box;
          font-family: Arial, Helvetica, sans-serif;
          font-size: 13px; font-weight: 400; line-height: 1.15; color: #000;
          letter-spacing: 0.2px;
        }
        .text-center { text-align: center; }
        .text-right { text-align: right; }
        .bold { font-weight: 900; }
        .header { margin-bottom: 4px; }
        .header h1 { font-size: 17.5px; margin: 0; font-weight: 900;  }
        .header p { margin: 1px 0; font-size: 11px; color: #000; }
        .separator { border-top: 1px dashed #000; margin: 4px 0; }
        table { width: 100%; border-collapse: collapse; margin-top: 4px; }
        th { text-align: left; font-size: 12px; padding-bottom: 2px; border-bottom: 1px solid #000; }
        td { font-size: 13px; padding: 1px 0; }
        .total-row { font-weight: 900; font-size: 16px; margin-top: 6px; padding-top: 4px; border-top: 2px solid #000; display: flex; justify-content: space-between; }
      </style>
    </head>
    <body onload="window.print()">
      <div class="header text-center">
        ${getHeaderHTML()}
        <div style="margin-top: 4px; font-weight: bold; text-decoration: underline;">RECIBO DE INGRESO</div>
      </div>

      <div style="margin-bottom: 6px;">
        <div style="display: flex; justify-content: space-between;">
          <span>Numero: <span class="bold">${numero}</span></span>
          <span>${horaStr}</span>
        </div>
        <div>Fecha: ${fechaStr}</div>
        <div style="margin-top: 4px;"><span class="bold">CLIENTE:</span> ${clienteNombre.toUpperCase()}</div>
      </div>

      <div class="separator"></div>
      ${sinFacturas ? (concepto ? `<div class="bold" style="font-size: 13px; margin-bottom: 2px;">CONCEPTO:</div>
      <div style="font-size: 13px; white-space: pre-wrap;">${escTxt(concepto)}</div>` : '') : `
      <div class="bold" style="font-size: 13px; margin-bottom: 2px;">FACTURAS ABONADAS:</div>
      <table>
        <thead>
          <tr>
            <th width="60%">REFERENCIA</th>
            <th width="40%" class="text-right">ABONO</th>
          </tr>
        </thead>
        <tbody>
          ${abonos.map(a => `
            <tr>
              <td>${a.referencia}</td>
              <td class="text-right">${formatCurrency(a.monto_abono)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>`}

      <div class="separator"></div>
      <div class="bold" style="font-size: 13px; margin-bottom: 2px;">DETALLE DE PAGO:</div>
      <table>
        <tbody>
          ${formasPago.map(f => `
            <tr>
              <td>${f.forma.toUpperCase()} ${f.referencia ? `(${f.referencia})` : ''}</td>
              <td class="text-right">${formatCurrency(f.monto)}</td>
            </tr>
          `).join('')}
          ${reciboData.devuelta > 0 ? `
            <tr><td>EFECTIVO RECIBIDO</td><td class="text-right">${formatCurrency(reciboData.efectivoRecibido)}</td></tr>
            <tr><td class="bold">DEVUELTA</td><td class="text-right bold">${formatCurrency(reciboData.devuelta)}</td></tr>` : ''}
        </tbody>
      </table>

      <div class="separator"></div>
      <div style="margin-top: 4px;">
        ${sinFacturas ? '' : `<div style="display: flex; justify-content: space-between; font-size: 13px;">
          <span>Balance Anterior:</span>
          <span>${formatCurrency(balanceAnterior)}</span>
        </div>`}
        <div class="total-row">
          <span>TOTAL PAGADO:</span>
          <span>${formatCurrency(totalPagado)}</span>
        </div>
        ${sinFacturas ? '' : `<div style="display: flex; justify-content: space-between; font-size: 13px; margin-top: 2px;">
          <span>Balance Actual:</span>
          <span class="bold">${formatCurrency(balanceActual)}</span>
        </div>`}
      </div>

      <div class="text-center" style="margin-top: 15px; font-size: 12px;">
        <p>*** GRACIAS POR SU PAGO ***</p>
        <p>Le Atendio: ${_empresaConfig.nombre}</p>
      </div>
      ${pieMotoFlowHtml()}
    </body>
    </html>
  `;

  return emitirRecibo((m) => m.buildReciboIngresoEscPos(reciboData, _empresaConfig), html, { tipo: 'ticket', anchoMM: 72, nativo });
};

export const printRecibo4Pulgadas = (reciboData, { agente = false, nativo } = {}) => {
  const { numero, fecha, clienteNombre, balanceAnterior, totalPagado, balanceActual, abonos, formasPago, concepto } = reciboData;
  // (25/11/2026) Sin facturas abonadas (cobro del colegio, otros ingresos): sale
  // el concepto y no los balances del cliente, que ahí no aplican.
  const sinFacturas = !(abonos || []).length;
  // Reimpresión de la que no se sabe el balance de aquel día: sin balances.
  const sinBalances = sinFacturas || balanceActual == null;
  const escTxt = (x) => String(x ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  const fechaStr = formatInTimeZone(new Date(fecha), 'd/L/yyyy');
  const horaStr = formatInTimeZone(new Date(reciboData.hora || Date.now()), 'hh:mm a');

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8">
      <style>
        @page { margin: 0; size: 101.6mm auto; }
        html, body { background-color: #fff; }
        /* Pegado a la izquierda como la factura: 'margin: 0 auto' centraba el
           contenido y lo corría a la derecha (se cortaba al imprimir). */
        body {
          width: 98mm; margin: 0; padding: 3mm 4mm; box-sizing: border-box;
          font-family: Arial, Helvetica, sans-serif; font-size: 13px; line-height: 1.15; color: #000; font-weight: 400;
        }
        .text-center { text-align: center; }
        .text-right { text-align: right; }
        .bold { font-weight: 900; }
        .header { margin-bottom: 10px; border-bottom: 2px solid #000; padding-bottom: 5px; }
        .header h1 { font-size: 17.5px; margin: 0; font-weight: 900; }
        .header p { margin: 2px 0; font-size: 11px; }
        .separator { border-top: 1px dashed #000; margin: 6px 0; }
        table { width: 100%; border-collapse: collapse; margin-top: 5px; }
        th { text-align: left; font-size: 12px; border-bottom: 1px solid #000; padding: 1px 0; }
        td { font-size: 13px; padding: 1px 0; }
        .total-row { font-weight: 900; font-size: 17px; margin-top: 8px; display: flex; justify-content: space-between; border-top: 2px solid #000; padding-top: 5px; }
        .footer { margin-top: 6px; text-align: center; font-size: 12px; border-top: 1px dashed #ccc; padding-top: 4px; }
      </style>
    </head>
    <body onload="window.print()">
      <div class="header text-center">
        ${getHeaderHTML()}
        <div style="margin-top: 6px; font-weight: 900; font-size: 14.5px;">RECIBO DE INGRESO</div>
      </div>

      <div style="margin-bottom: 10px;">
        <div style="display: flex; justify-content: space-between;">
          <span>No. Recibo: <span class="bold">${numero}</span></span>
          <span>${fechaStr} ${horaStr}</span>
        </div>
        <div style="margin-top: 5px;"><span class="bold">CLIENTE:</span> ${clienteNombre.toUpperCase()}</div>
      </div>

      ${sinFacturas ? (concepto ? `<div class="bold" style="font-size: 13px; margin-bottom: 2px;">CONCEPTO:</div>
      <div style="font-size: 13px; white-space: pre-wrap;">${escTxt(concepto)}</div>` : '') : `
      <div class="bold" style="font-size: 13px; margin-bottom: 3px; background: #eee; padding: 3px;">FACTURAS ABONADAS:</div>
      <table>
        <thead>
          <tr>
            <th width="70%">REFERENCIA</th>
            <th width="30%" class="text-right">ABONO</th>
          </tr>
        </thead>
        <tbody>
          ${abonos.map(a => `
            <tr>
              <td>${a.referencia}</td>
              <td class="text-right">${formatCurrency(a.monto_abono)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>`}

      <div class="separator"></div>
      <div class="bold" style="font-size: 13px; margin-bottom: 3px; background: #eee; padding: 3px;">DETALLE DE PAGO:</div>
      <table>
        <tbody>
          ${formasPago.map(f => `
            <tr>
              <td>${f.forma.toUpperCase()} ${f.referencia ? `(${f.referencia})` : ''}</td>
              <td class="text-right">${formatCurrency(f.monto)}</td>
            </tr>
          `).join('')}
          ${reciboData.devuelta > 0 ? `
            <tr><td>EFECTIVO RECIBIDO</td><td class="text-right">${formatCurrency(reciboData.efectivoRecibido)}</td></tr>
            <tr><td class="bold">DEVUELTA</td><td class="text-right bold">${formatCurrency(reciboData.devuelta)}</td></tr>` : ''}
        </tbody>
      </table>

      <div style="margin-top: 10px; background: #f9f9f9; padding: 5px; border: 1px solid #ddd;">
        ${sinBalances ? '' : `<div style="display: flex; justify-content: space-between; font-size: 13px;">
          <span>Balance Anterior:</span>
          <span>${formatCurrency(balanceAnterior)}</span>
        </div>`}
        <div class="total-row">
          <span>TOTAL PAGADO:</span>
          <span>${formatCurrency(totalPagado)}</span>
        </div>
        ${sinBalances ? '' : `<div style="display: flex; justify-content: space-between; font-size: 13.5px; margin-top: 4px;">
          <span class="bold">Balance Actual:</span>
          <span class="bold">${formatCurrency(balanceActual)}</span>
        </div>`}
      </div>

      <div class="footer">
        <p>*** GRACIAS POR SU PREFERENCIA ***</p>
        <p>Recibido por: __________________________</p>
      </div>
      ${pieMotoFlowHtml()}
    </body>
    </html>
  `;

  return emitirRecibo((m) => m.buildReciboIngresoEscPos(reciboData, _empresaConfig), html, { tipo: 'ticket', anchoMM: 72, agente, nativo });
};

// Comprobante de NOTA DE CREDITO (financiera) — mismo formato del recibo
// de pago de 4 pulgadas, pero sin formas de pago (no entra dinero a caja).
// notaData: { numero, fecha, clienteNombre, balanceAnterior, totalAcreditado,
//             balanceActual, lineas:[{referencia, descripcion, monto}], comentarios }
export const printNotaCreditoPOS = (notaData) => {
  const { numero, fecha, clienteNombre, balanceAnterior, totalAcreditado, balanceActual, lineas = [], comentarios } = notaData;
  const fechaStr = formatInTimeZone(new Date(fecha || Date.now()), 'd/L/yyyy');
  const horaStr = formatInTimeZone(new Date(), 'hh:mm a');

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8">
      <style>
        @page { margin: 0; size: 101.6mm auto; }
        html, body { background-color: #fff; }
        /* Pegado a la izquierda como la factura: 'margin: 0 auto' centraba el
           contenido y lo corría a la derecha (se cortaba al imprimir). */
        body {
          width: 98mm; margin: 0; padding: 3mm 4mm; box-sizing: border-box;
          font-family: Arial, Helvetica, sans-serif; font-size: 13px; line-height: 1.15; color: #000; font-weight: 400;
        }
        .text-center { text-align: center; }
        .text-right { text-align: right; }
        .bold { font-weight: 900; }
        .header { margin-bottom: 10px; border-bottom: 2px solid #000; padding-bottom: 5px; }
        .header h1 { font-size: 17.5px; margin: 0; font-weight: 900; }
        .header p { margin: 2px 0; font-size: 11px; }
        .separator { border-top: 1px dashed #000; margin: 6px 0; }
        table { width: 100%; border-collapse: collapse; margin-top: 5px; }
        th { text-align: left; font-size: 12px; border-bottom: 1px solid #000; padding: 1px 0; }
        td { font-size: 13px; padding: 1px 0; }
        .total-row { font-weight: 900; font-size: 17px; margin-top: 8px; display: flex; justify-content: space-between; border-top: 2px solid #000; padding-top: 5px; }
        .footer { margin-top: 6px; text-align: center; font-size: 12px; border-top: 1px dashed #ccc; padding-top: 4px; }
      </style>
    </head>
    <body onload="window.print()">
      <div class="header text-center">
        ${getHeaderHTML()}
        <div style="margin-top: 6px; font-weight: 900; font-size: 14.5px;">NOTA DE CRÉDITO</div>
      </div>

      <div style="margin-bottom: 10px;">
        <div style="display: flex; justify-content: space-between;">
          <span>No. Nota: <span class="bold">${numero}</span></span>
          <span>${fechaStr} ${horaStr}</span>
        </div>
        <div style="margin-top: 5px;"><span class="bold">CLIENTE:</span> ${(clienteNombre || 'N/A').toUpperCase()}</div>
      </div>

      <div class="bold" style="font-size: 13px; margin-bottom: 3px; background: #eee; padding: 3px;">LÍNEAS ACREDITADAS:</div>
      <table>
        <thead>
          <tr>
            <th width="70%">REFERENCIA</th>
            <th width="30%" class="text-right">ACREDITADO</th>
          </tr>
        </thead>
        <tbody>
          ${lineas.map(l => `
            <tr>
              <td>${l.referencia}${l.descripcion ? ` · ${l.descripcion}` : ''}</td>
              <td class="text-right">${formatCurrency(l.monto)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>

      <div style="margin-top: 10px; background: #f9f9f9; padding: 5px; border: 1px solid #ddd;">
        <div style="display: flex; justify-content: space-between; font-size: 13px;">
          <span>Balance Anterior:</span>
          <span>${formatCurrency(balanceAnterior)}</span>
        </div>
        <div class="total-row">
          <span>TOTAL ACREDITADO:</span>
          <span>${formatCurrency(totalAcreditado)}</span>
        </div>
        <div style="display: flex; justify-content: space-between; font-size: 13.5px; margin-top: 4px;">
          <span class="bold">Balance Actual:</span>
          <span class="bold">${formatCurrency(balanceActual)}</span>
        </div>
      </div>

      ${comentarios ? `<p style="margin-top: 8px; font-size: 11px;"><span class="bold">MOTIVO:</span> ${comentarios}</p>` : ''}

      <div class="footer">
        <p>*** DESCUENTO APLICADO — NO REPRESENTA DINERO EN CAJA ***</p>
        <p>Autorizado por: __________________________</p>
      </div>
      ${pieMotoFlowHtml()}
    </body>
    </html>
  `;

  emitirImpresion(html, { tipo: 'ticket', anchoMM: 72 });
};

// Recibo de PAGO de la financiera (prestamos) — replica del ticket de la
// app movil (printReciboFinanciera.ts, Caminero/MotoPrestamos) en 4 pulgadas.
// data: { numero, fecha, clienteNombre, clienteCodigo, totalPagado, sobrante,
//         balanceAnterior, balanceActual, formaPago, cuenta, banco,
//         comentarios, cobrador, detalles:[{documento, referencia, fecha,
//         monto, abono, pendiente}] }
export const printReciboPagoFinancieraPOS = (data, paperSize = '4inch', { agente = false } = {}) => {
  const {
    numero, fecha, hora, clienteNombre, clienteCodigo, totalPagado, sobrante,
    balanceAnterior, balanceActual, formaPago, cuenta, banco,
    comentarios, cobrador, usuario, detalles = [],
  } = data;
  const fechaStr = formatInTimeZone(new Date(fecha || Date.now()), 'dd-MM-yyyy');
  const horaStr = formatInTimeZone(new Date(hora || Date.now()), 'hh:mm a');
  const afectados = detalles.filter((d) => Number(d.abono || 0) > 0);

  // La página debe medir EXACTAMENTE lo que mide el papel de la impresora,
  // y el cuerpo queda BIEN adentro del área imprimible: las térmicas de
  // 80mm imprimen ~72mm y el driver puede correr el origen unos mm más,
  // así que el contenido se limita a 64mm (como el ticket del viejo).
  const is4inch = paperSize !== '80mm';
  const pageW = is4inch ? '101.6mm' : '80mm';
  const bodyW = is4inch ? '96mm' : '64mm';
  const fBase = is4inch ? '13px' : '10.5px';
  const fH1 = is4inch ? '17.5px' : '13.5px';
  const fTitulo = is4inch ? '14.5px' : '12px';
  const fMonto = is4inch ? '15px' : '13px';
  const fNombre = is4inch ? '13.5px' : '11px';
  const fDet = is4inch ? '12px' : '10.5px';
  const fTot = is4inch ? '14.5px' : '12px';

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8">
      <style>
        @page { margin: 0; size: ${pageW} auto; }
        html, body { margin: 0; padding: 0; background: #fff; }
        body {
          width: ${bodyW}; margin: 0; padding: 3mm 2mm;
          box-sizing: border-box; overflow: hidden;
          font-family: Arial, Helvetica, sans-serif; font-size: ${fBase}; line-height: 1.15; color: #000; font-weight: 400;
        }
        .text-center { text-align: center; }
        .bold { font-weight: 900; }
        .header { margin-bottom: 8px; border-bottom: 2px solid #000; padding-bottom: 5px; }
        .header h1 { font-size: ${fH1}; margin: 0; font-weight: 900; }
        .header p { margin: 2px 0; font-size: 11px; }
        .row { display: flex; justify-content: space-between; }
        .separator { border-top: 1px dashed #000; margin: 6px 0; }
        p { margin: 1px 0; }
        .det { margin-bottom: 6px; }
        .det div { font-size: ${fDet}; }
        .firma { margin-top: 16px; text-align: center; }
        .firma .linea { border-top: 1px solid #000; width: 60%; margin: 0 auto 3px; }
        .footer { margin-top: 6px; text-align: center; font-size: ${fDet}; }
      </style>
    </head>
    <body onload="window.print()">
      <div class="header text-center">
        ${getHeaderHTML()}
        <div style="margin-top: 6px; font-weight: 900; font-size: ${fTitulo};">RECIBO DE PAGO</div>
      </div>

      <div>No. Recibo: <span class="bold">${numero || 'N/A'}</span></div>
      <div>Fecha: <span class="bold">${fechaStr}</span> · ${horaStr}</div>
      <div class="bold" style="font-size: ${fMonto};">MONTO: ${formatCurrency(totalPagado)}</div>
      ${cobrador ? `<div>COBRADOR: ${String(cobrador).toUpperCase()}</div>` : ''}

      <div style="margin-top: 8px;">HEMOS RECIBIDO DE:</div>
      <div class="bold" style="font-size: ${fNombre};">${String(clienteNombre || 'N/A').toUpperCase()}</div>
      ${clienteCodigo ? `<div>CODIGO: ${clienteCodigo}</div>` : ''}

      ${comentarios ? `
      <div style="margin-top: 8px;">POR CONCEPTO DE:</div>
      <div class="bold">${String(comentarios).toUpperCase()}</div>` : ''}

      <div class="separator"></div>
      ${afectados.map((d) => `
        <div class="det">
          <div>Documento : <span class="bold">${d.documento || ''}</span></div>
          ${d.descripcion ? `<div>Descripción: <span class="bold">${escHtml(d.descripcion)}</span></div>` : ''}
          <div>Referencia: ${d.referencia || ''}</div>
          <div>Fecha: ${d.fecha ? formatInTimeZone(new Date(`${String(d.fecha).split('T')[0]}T12:00:00`), 'dd-MM-yyyy') : ''}</div>
          ${d.monto == null ? '' : `<div>Monto: ${formatCurrency(d.monto)}</div>`}
          <div class="bold">Abono: ${formatCurrency(d.abono)}</div>
          ${d.pendiente == null ? '' : `<div>Pendiente: ${formatCurrency(d.pendiente)}</div>`}
        </div>
      `).join('')}
      ${afectados.length ? '<div class="separator"></div>' : ''}

      <div style="border: 2px solid #000; border-radius: 4px; padding: 4px 6px; margin-top: 4px;">
        <div class="row"><span>Balance Anterior:</span><span>${formatCurrency(balanceAnterior)}</span></div>
        <div class="row bold" style="font-size: ${fTot};"><span>Abono a Cuenta:</span><span>${formatCurrency(totalPagado)}</span></div>
        ${Number(sobrante || 0) > 0 ? `<div class="row"><span>Sobrante:</span><span>${formatCurrency(sobrante)}</span></div>` : ''}
        <div class="row bold" style="font-size: ${fTot};"><span>Balance Actual:</span><span>${formatCurrency(balanceActual)}</span></div>
      </div>

      <div style="margin-top: 8px;">${String(formaPago || 'EFECTIVO').toUpperCase()}</div>
      ${cuenta ? `<div>REF: ${cuenta}</div>` : ''}
      ${banco ? `<div>BANCO: ${String(banco).toUpperCase()}</div>` : ''}

      <div class="firma">
        <div class="linea"></div>
        <div>Recibido por</div>
        ${usuario ? `<div class="bold">${String(usuario).toUpperCase()}</div>` : ''}
      </div>
      <div class="footer">
        <p class="bold">*** GRACIAS POR SU PAGO ***</p>
      </div>
      ${pieMotoFlowHtml()}
    </body>
    </html>
  `;

  return emitirRecibo((m) => m.buildReciboPagoEscPos(data, _empresaConfig), html, { tipo: 'ticket', anchoMM: 72, agente });
};

// ── Helper interno: imprime un HTML POS (agente sin diálogo o navegador) ──
const _printPosHTML = (html, anchoMM = 72) => {
  emitirImpresion(html, { tipo: 'ticket', anchoMM });
};

// ── Plantilla compartida del comprobante de pago (ticket POS) ──
// data: { titulo, numero, fecha, partyLabel, partyName, lineas:[{label,value}],
//         formasPago:[{forma,referencia,monto}], total, nota }
const _comprobantePagoHTML = (data, paperSize) => {
  const { titulo = 'COMPROBANTE DE PAGO', numero, fecha, partyLabel = 'BENEFICIARIO',
          partyName = 'N/A', lineas = [], formasPago = [], total = 0, nota = '' } = data;

  const fechaStr = formatInTimeZone(new Date(fecha || Date.now()), 'd/L/yyyy');
  const horaStr = formatInTimeZone(new Date(), 'hh:mm a');

  const is4inch = paperSize !== '80mm';
  const pageWidth = is4inch ? '101.6mm' : '80mm';
  const bodyWidth = is4inch ? '96mm' : '74mm';
  const baseFont = is4inch ? '15px' : '14px';
  const headFont = is4inch ? '20px' : '18px';
  const totalFont = is4inch ? '18px' : '16px';
  const smallFont = is4inch ? '12px' : '12px';

  return `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8">
      <style>
        @page { margin: 0; size: ${pageWidth} auto; }
        html, body { margin: 0; padding: 0; background:#fff; }
        /* Pegado a la izquierda como la factura: 'margin: 0 auto' centraba el
           comprobante y lo corría a la derecha (al imprimir por el navegador
           el papel es Carta, no el ticket, y quedaba en medio de la hoja). */
        body {
          width: ${bodyWidth}; margin: 0; padding: 3mm 4mm;
          box-sizing: border-box; font-family: Arial, Helvetica, sans-serif;
          font-size: ${baseFont}; line-height: 1.3; color:#000;
          font-weight: 700; letter-spacing: 0.2px;
          -webkit-print-color-adjust: exact;
        }
        .text-center { text-align:center; }
        .text-right { text-align:right; }
        .bold { font-weight:900; }
        .header { margin-bottom: 8px; border-bottom: 2px solid #000; padding-bottom: 5px; }
        .header h1 { font-size:${headFont}; margin:0; font-weight:900; }
        .header p { margin: 1px 0; font-size: ${smallFont}; }
        .titulo { margin-top:6px; font-weight:900; font-size:${is4inch ? '16px' : '15px'}; letter-spacing:0.5px; }
        .row { display:flex; justify-content:space-between; margin-bottom:2px; }
        .separator { border-top:1px dashed #000; margin:6px 0; }
        table { width:100%; border-collapse:collapse; }
        td { font-size:${baseFont}; padding:2px 0; vertical-align:top; }
        .total-row { font-weight:bold; font-size:${totalFont}; margin-top:8px; display:flex; justify-content:space-between; border-top:2px solid #000; padding-top:4px; }
        .sign { margin-top:30px; display:flex; justify-content:space-between; gap:12px; }
        .sign div { flex:1; border-top:1px solid #000; text-align:center; padding-top:3px; font-size:${smallFont}; }
        .footer { margin-top:14px; text-align:center; font-size:${smallFont}; }
      </style>
    </head>
    <body onload="window.print()">
      <div class="header text-center">
        ${getHeaderHTML()}
        <div class="titulo">${titulo}</div>
      </div>

      <div style="margin-bottom:6px;">
        <div class="row">
          <span>Numero: <span class="bold">${numero || 'N/A'}</span></span>
          <span>${horaStr}</span>
        </div>
        <div class="row"><span>Fecha: ${fechaStr}</span></div>
        <div style="margin-top:4px;"><span class="bold">${partyLabel}:</span> ${(partyName || 'N/A').toUpperCase()}</div>
      </div>

      ${lineas.length ? `
      <div class="separator"></div>
      <table><tbody>
        ${lineas.map(l => `<tr><td>${l.label}</td><td class="text-right bold">${l.value}</td></tr>`).join('')}
      </tbody></table>` : ''}

      <div class="separator"></div>
      <div class="bold" style="margin-bottom:2px;">DETALLE DE PAGO:</div>
      <table><tbody>
        ${formasPago.map(f => `<tr><td>${(f.forma || '').toUpperCase()} ${f.referencia ? `(${f.referencia})` : ''}</td><td class="text-right">${formatCurrency(f.monto)}</td></tr>`).join('')}
      </tbody></table>

      <div class="total-row">
        <span>TOTAL PAGADO:</span>
        <span>${formatCurrency(total)}</span>
      </div>

      ${nota ? `<p style="margin-top:6px; font-size:${smallFont};">${nota}</p>` : ''}

      <div class="sign">
        <div>Entregado por</div>
        <div>Recibido por</div>
      </div>

      <div class="footer">
        <p>*** COMPROBANTE DE PAGO ***</p>
      </div>
    </body>
    </html>
  `;
};

// Comprobante de pago de un compromiso general (luz, nómina, préstamo...).
export const printPagoCompromisoPOS = (pago, paperSize = '4inch') => {
  const numero = pago.numero || formatInTimeZone(new Date(pago.fecha_pago || Date.now()), 'yyyyMMdd-HHmmss');
  _printPosHTML(_comprobantePagoHTML({
    titulo: 'COMPROBANTE DE PAGO',
    numero,
    fecha: pago.fecha_pago,
    partyLabel: 'CONCEPTO',
    partyName: pago.nombre,
    lineas: pago.tipo ? [{ label: 'Tipo', value: String(pago.tipo).toUpperCase() }] : [],
    formasPago: [{ forma: pago.forma_pago || 'Efectivo', referencia: pago.referencia_pago, monto: pago.monto }],
    total: pago.monto,
    nota: pago.recurrente ? `* Compromiso recurrente (${pago.frecuencia || 'mensual'}). Se renueva al pagarlo.` : '',
  }, paperSize));
};

// Comprobante POS de un Gasto Diario (ticket 80mm / 4 pulgadas)
export const printGastoDiarioPOS = (gasto, paperSize = '4inch') => {
  const numero = gasto.numero || formatInTimeZone(new Date(Date.now()), 'yyyyMMdd-HHmmss');
  _printPosHTML(_comprobantePagoHTML({
    titulo: 'COMPROBANTE DE GASTO',
    numero,
    fecha: gasto.fecha,
    partyLabel: 'TIPO DE GASTO',
    partyName: gasto.tipo_gasto,
    lineas: gasto.descripcion ? [{ label: 'Descripcion', value: gasto.descripcion }] : [],
    formasPago: [],
    total: gasto.monto,
    nota: '',
  }, paperSize));
};

// Nota: el comprobante POS de pago a suplidor ya existe más abajo como
// printPagoSuplidorPOS(pago, suplidorNombre, detalles, formasPago, paperSize).

export const printCotizacionPOS = (cotizacion, detalles, paperSize = '4inch') => {
  const fechaStr = cotizacion.fecha_cotizacion
    ? formatInTimeZone(new Date(cotizacion.fecha_cotizacion), 'd/L/yyyy')
    : 'N/A';
  const horaStr = formatInTimeZone(new Date(), 'hh:mm a');
  const numeroStr = `COT-${String(cotizacion.numero || 'N/A').padStart(7, '0')}`;

  // Calculate totals from details  — same logic as factura
  let subtotal = 0;
  let itbisTotal = 0;
  let descuentoItems = 0;
  const itemRows = detalles.map(d => {
    const importe = parseFloat(d.importe) || 0;
    const itbisPct = parseFloat(d.productos?.itbis_pct) || 0.18;
    const base = importe / (1 + itbisPct);
    const itbis = importe - base;
    subtotal += base;
    itbisTotal += itbis;
    descuentoItems += parseFloat(d.descuento) || 0;
    return { ...d, _itbis: itbis };
  });
  const total = parseFloat(cotizacion.total_cotizacion) || (subtotal + itbisTotal);

  // Paper size config
  const is4inch = paperSize === '4inch';
  const pageWidth = is4inch ? '101.6mm' : '80mm';
  const bodyWidth = is4inch ? '72mm' : '68mm';
  const bodyPadding = is4inch ? '2mm 4mm' : '2mm 4mm';
  const baseFontSize = is4inch ? '12px' : '11px';
  const headerFontSize = is4inch ? '17.5px' : '16px';
  const subFontSize = is4inch ? '10.5px' : '10.5px';
  const totalFontSize = is4inch ? '14.5px' : '13.5px';

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8">
      <style>
        @page {
          margin: 0;
          size: ${pageWidth} auto;
        }
        html, body {
          margin: 0;
          padding: 0;
          background-color: #fff;
        }
        body {
          width: ${bodyWidth};
          margin: 0;
          padding: ${bodyPadding};
          box-sizing: border-box;
          font-family: Arial, Helvetica, sans-serif;
          font-size: ${baseFontSize};
          font-weight: 400;
          line-height: 1.15;
          color: #000;
          letter-spacing: 0.2px;
          -webkit-print-color-adjust: exact;
        }
        .text-center { text-align: center; }
        .text-right { text-align: right; }
        .header { margin-bottom: 4px; }
        .header h1 { font-size: ${headerFontSize}; margin: 0; font-weight: 900;  }
        .header p { margin: 1px 0; font-size: ${subFontSize}; color: #000; }
        
        .section { margin-bottom: 4px; }
        .row { display: flex; justify-content: space-between; margin-bottom: 1px; font-size: 11px; }
        .client-info-row { display: flex; gap: 6px; margin-bottom: 1px; font-size: 11px; }
        .separator { border-top: 1px dashed #000; margin: 4px 0; height: 0; }
        
        .num { font-family: Arial, Helvetica, sans-serif; }
        
        table { width: 100%; border-collapse: collapse; table-layout: fixed; }
        th { text-align: left; padding-bottom: 2px; font-size: ${baseFontSize}; border-bottom: 1px solid #000; }
        .item-name { text-transform: uppercase; padding-top: 4px; font-size: ${baseFontSize}; word-wrap: break-word; line-height: 1.15; }
        .item-details { padding-bottom: 2px; font-size: 12px; }
        .item-details td.text-right { font-family: Arial, Helvetica, sans-serif; }
        
        .totals-container { margin-top: 4px; padding-top: 2px; }
        .totals-row { display: flex; justify-content: flex-end; margin-bottom: 1px; font-size: 11px; }
        .totals-label { text-align: right; padding-right: 6px; flex: 1; }
        .totals-value { text-align: right; width: 80px; font-variant-numeric: tabular-nums; font-family: Arial, Helvetica, sans-serif; }
        
        .grand-total { font-size: ${totalFontSize}; margin-top: 2px; padding-top: 4px; font-weight: 900; border-top: 2px solid #000; }
        .footer { margin-top: 8px; font-size: ${subFontSize}; line-height: 1.15; padding-top: 4px; }
      </style>
    </head>
    <body onload="window.print()">
      <div class="header text-center">
        ${getHeaderHTML()}
        <div style="margin-top: 4px; font-size: 13px; letter-spacing: 1px;">COTIZACION</div>
      </div>

      <div class="section">
        <div class="row">
          <span>Numero : <span class="num">${numeroStr}</span></span>
          <span class="text-right num">${horaStr}</span>
        </div>
        <div class="row">
          <span>Fecha  : <span class="num">${fechaStr}</span></span>
        </div>
        <div class="row">
          <span>Vigencia : 15 dias</span>
        </div>

        <div class="client-info-row" style="margin-top: 4px;">
          <span>Cliente :</span>
          <span>${(cotizacion.cliente_nombre || 'CLIENTE GENERICO').toUpperCase()}</span>
        </div>
        ${cotizacion.vendedor_nombre ? `
        <div class="client-info-row">
          <span>Vendedor : ${cotizacion.vendedor_nombre}</span>
        </div>
        ` : ''}
      </div>

      <div class="separator"></div>
      <div style="font-size: ${subFontSize}; font-weight: normal; margin-bottom: 2px;">Descripcion de la Mercancia</div>
      <table>
        <thead>
          <tr>
            <th width="22%">CANT.</th>
            <th width="28%" class="text-right">PRECIO</th>
            <th width="20%" class="text-right">ITBIS</th>
            <th width="30%" class="text-right">MONTO</th>
          </tr>
        </thead>
        <tbody>
          ${itemRows.map(item => `
            <tr>
              <td colspan="4" class="item-name" style="padding-top: 4px;">${(item.descripcion || '').toUpperCase()}</td>
            </tr>
            <tr class="item-details">
              <td width="22%" style="white-space: nowrap;">${item.cantidad} UND</td>
              <td width="28%" class="text-right">${formatCurrency(item.precio_unitario)}</td>
              <td width="20%" class="text-right">${formatCurrency(item._itbis)}</td>
              <td width="30%" class="text-right">${formatCurrency(item.importe)}${(item._itbis || 0) < 0.01 ? ' E' : ''}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
      <div class="separator"></div>

      <div class="totals-container">
        <div class="totals-row">
          <div class="totals-label">Sub-Total :</div>
          <div class="totals-value">${formatCurrency(subtotal)}</div>
        </div>
        <div class="totals-row">
          <div class="totals-label">Descuento en Items :</div>
          <div class="totals-value">${formatCurrency(descuentoItems)}</div>
        </div>
        <div class="totals-row">
          <div class="totals-label">Otros Descuento :</div>
          <div class="totals-value">${formatCurrency(0)}</div>
        </div>
        <div class="totals-row">
          <div class="totals-label">Recargo :</div>
          <div class="totals-value">${formatCurrency(0)}</div>
        </div>
        <div style="display: flex; justify-content: space-between;">
          <div style="width: 70px; font-weight: normal; font-size: 9.5px; margin-top: 2px;">
            Valores en<br/>DOP
          </div>
          <div style="flex-grow: 1;">
            <div class="totals-row">
              <div class="totals-label">ITBIS :</div>
              <div class="totals-value">${formatCurrency(itbisTotal)}</div>
            </div>
            
            <div class="row" style="justify-content: flex-end; margin: 2px 0;">
              <span style="letter-spacing: -1px;">==========</span>
            </div>

            <div class="totals-row grand-total">
              <div class="totals-label">TOTAL :</div>
              <div class="totals-value">${formatCurrency(total)}</div>
            </div>
          </div>
        </div>
      </div>

      <div class="separator"></div>

      <div class="footer text-center">
        <p style="font-weight: bold; margin-bottom: 3px;">*** COTIZACION — NO ES FACTURA ***</p>
        <p>Los precios estan sujetos a cambios sin previo aviso.</p>
        <p style="margin-top: 5px;">${_empresaConfig.nombre}</p>
      </div>
      ${pieMotoFlowHtml()}
    </body>
    </html>
  `;

  emitirImpresion(html, { tipo: 'ticket', anchoMM: 72 });
};

// ═══════════════════════════════════════════════════════════
// Cotización Magna (ELVIDO MANUEL CAMINERO MORLA)
// ═══════════════════════════════════════════════════════════

export const printCotizacionMagnaPOS = (cotizacion, paperSize = '4inch', lines = []) => {
  const fechaStr = cotizacion.fecha
    ? formatInTimeZone(new Date(cotizacion.fecha), 'd/L/yyyy')
    : 'N/A';
  const horaStr = formatInTimeZone(new Date(), 'hh:mm a');
  const numeroStr = `MAG-${String(cotizacion.numero || 'N/A').padStart(7, '0')}`;

  const subtotal = parseFloat(cotizacion.subtotal) || 0;
  const itbis = parseFloat(cotizacion.itbis) || 0;
  const total = parseFloat(cotizacion.total) || 0;

  // ── Letter size (8.5 x 11) ──
  if (paperSize === 'letter') {
    return printCotizacionMagnaLetter(cotizacion, { fechaStr, horaStr, numeroStr, subtotal, itbis, total }, lines);
  }

  const is4inch = paperSize === '4inch';
  const pageWidth = is4inch ? '101.6mm' : '80mm';
  const bodyWidth = is4inch ? '72mm' : '68mm';
  const baseFontSize = is4inch ? '12px' : '11px';
  const headerFontSize = is4inch ? '16px' : '14.5px';
  const subFontSize = is4inch ? '10.5px' : '9.5px';
  const totalFontSize = is4inch ? '14.5px' : '13.5px';

  // Generate lines HTML for POS
  const linesHtml = lines.map((l, i) => {
    const rep = parseFloat(l.valor_repuestos) || 0;
    const mo = parseFloat(l.valor_mano_obra) || 0;
    return `
      ${i > 0 ? '<div class="separator"></div>' : ''}
      <div class="section">
        <div class="row"><span style="font-weight:900">No. Orden: ${l.numero_orden || 'N/A'}</span></div>
        <div class="row"><span>Chasis: ${l.chasis || 'N/A'}</span></div>
        <div class="row"><span>Repuestos:</span><span class="num">${formatCurrency(rep)}</span></div>
        <div class="row"><span>Mano Obra:</span><span class="num">${formatCurrency(mo)}</span></div>
      </div>
    `;
  }).join('');

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8">
      <style>
        @page {
          margin: 0;
          size: ${pageWidth} auto;
        }
        html, body {
          margin: 0;
          padding: 0;
          background-color: #fff;
        }
        body {
          width: ${bodyWidth};
          margin: 0;
          padding: 2mm 4mm;
          box-sizing: border-box;
          font-family: Arial, Helvetica, sans-serif;
          font-size: ${baseFontSize};
          font-weight: 400;
          line-height: 1.15;
          color: #000;
          letter-spacing: 0.2px;
          -webkit-print-color-adjust: exact;
        }
        .text-center { text-align: center; }
        .text-right { text-align: right; }
        .header { margin-bottom: 4px; }
        .header h1 { font-size: ${headerFontSize}; margin: 0; font-weight: 900;  }
        .header p { margin: 1px 0; font-size: ${subFontSize}; color: #000; }

        .section { margin-bottom: 4px; }
        .row { display: flex; justify-content: space-between; margin-bottom: 1px; font-size: 11px; }
        .separator { border-top: 1px dashed #000; margin: 4px 0; height: 0; }
        .num { font-family: Arial, Helvetica, sans-serif; }

        .totals-container { margin-top: 4px; padding-top: 2px; }
        .totals-row { display: flex; justify-content: flex-end; margin-bottom: 1px; font-size: 11px; }
        .totals-label { text-align: right; padding-right: 6px; flex: 1; }
        .totals-value { text-align: right; width: 100px; font-variant-numeric: tabular-nums; font-family: Arial, Helvetica, sans-serif; }

        .grand-total { font-size: ${totalFontSize}; margin-top: 2px; padding-top: 4px; font-weight: 900; border-top: 2px solid #000; }
        .footer { margin-top: 8px; font-size: ${subFontSize}; line-height: 1.15; padding-top: 4px; }
      </style>
    </head>
    <body onload="window.print()">
      <div class="header text-center">
        <h1>ELVIDO MANUEL CAMINERO MORLA</h1>
        <p class="num" style="margin-top: 4px; font-weight: bold;">RNC: 028-0099156-0</p>
        <div style="margin-top: 6px; font-size: 13px; letter-spacing: 1px;">COTIZACIÓN</div>
      </div>

      <div class="separator"></div>

      <div class="section text-center" style="font-size: ${subFontSize}; line-height: 1.3;">
        <div style="font-weight: 900;">Cliente: Magna Motors S.A</div>
        <div>Av. J.K. Kennedy Esq. Abraham Lincoln, edificio magna</div>
        <div>Rnc: 101055571</div>
        <div>Tel: 809-544-1500</div>
      </div>

      <div class="separator"></div>

      <div class="section">
        <div class="row">
          <span>Numero : <span class="num">${numeroStr}</span></span>
          <span class="text-right num">${horaStr}</span>
        </div>
        <div class="row">
          <span>Fecha  : <span class="num">${fechaStr}</span></span>
        </div>
      </div>

      <div class="separator"></div>

      ${linesHtml}

      <div class="separator" style="border-top: 2px solid #000;"></div>

      <div class="totals-container">
        <div class="totals-row">
          <div class="totals-label">Sub-Total :</div>
          <div class="totals-value">${formatCurrency(subtotal)}</div>
        </div>
        <div class="totals-row">
          <div class="totals-label">ITBIS (18%) :</div>
          <div class="totals-value">${formatCurrency(itbis)}</div>
        </div>

        <div class="row" style="justify-content: flex-end; margin: 2px 0;">
          <span style="letter-spacing: -1px;">==========</span>
        </div>

        <div class="totals-row grand-total">
          <div class="totals-label">TOTAL :</div>
          <div class="totals-value">${formatCurrency(total)}</div>
        </div>
      </div>

      <div class="separator"></div>

      ${cotizacion.notas ? `
        <div class="section" style="font-size: 9.5px; font-weight: normal;">
          <span style="font-weight: bold;">Notas:</span> ${cotizacion.notas}
        </div>
        <div class="separator"></div>
      ` : ''}

      <div class="footer text-center">
        <p style="font-weight: bold; margin-bottom: 3px;">*** COTIZACIÓN — NO ES FACTURA ***</p>
        <p>Los precios están sujetos a cambios sin previo aviso.</p>
        <p style="margin-top: 5px;">ELVIDO MANUEL CAMINERO MORLA</p>
      </div>
      ${pieMotoFlowHtml()}
    </body>
    </html>
  `;

  emitirImpresion(html, { tipo: 'ticket', anchoMM: 72 });
};

// ── Helper: Letter-size (8.5 x 11) print for Cotización Magna ──
const printCotizacionMagnaLetter = (cotizacion, vals, lines = []) => {
  const { fechaStr, horaStr, numeroStr, subtotal, itbis, total } = vals;

  // Generate table rows HTML
  const rowsHtml = lines.map(l => {
    const rep = parseFloat(l.valor_repuestos) || 0;
    const mo = parseFloat(l.valor_mano_obra) || 0;
    return `
      <tr>
        <td>${l.numero_orden || 'N/A'}</td>
        <td>${l.chasis || 'N/A'}</td>
        <td>${formatCurrency(rep)}</td>
        <td>${formatCurrency(mo)}</td>
      </tr>
    `;
  }).join('');

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8">
      <style>
        @page {
          margin: 15mm 20mm;
          size: letter portrait;
        }
        html, body {
          margin: 0; padding: 0;
          background: #fff;
        }
        body {
          font-family: Arial, Helvetica, sans-serif;
          font-size: 14px;
          color: #000;
          line-height: 1.4;
          padding: 0 10mm;
        }
        .text-center { text-align: center; }
        .text-right  { text-align: right; }

        .header {
          text-align: center;
          border-bottom: 3px double #000;
          padding-bottom: 12px;
          margin-bottom: 20px;
        }
        .header h1 {
          font-size: 26px; margin: 0; font-weight: 900;
          letter-spacing: 1px;
        }
        .header h2 {
          font-size: 20px; margin: 4px 0 0 0; font-weight: 800;
        }
        .header .rnc {
          font-size: 14px; margin-top: 6px; font-weight: 700;
        }
        .header .doc-type {
          font-size: 18px; margin-top: 10px;
          letter-spacing: 2px; font-weight: 700;
          text-decoration: underline;
        }

        .meta-row {
          display: flex;
          justify-content: space-between;
          margin-bottom: 16px;
          font-size: 13px;
        }
        .meta-row .label { font-weight: 600; color: #333; }
        .meta-row .value { font-weight: 700; }

        .separator { border-top: 1px solid #000; margin: 16px 0; }

        /* ── Main data table with column headers ── */
        .data-table {
          width: 100%;
          border-collapse: collapse;
          margin-top: 10px;
        }
        .data-table th {
          background: #f0f0f0;
          border: 1px solid #000;
          padding: 10px 12px;
          font-size: 13px;
          font-weight: 800;
          text-align: center;
          text-transform: uppercase;
          letter-spacing: 0.5px;
        }
        .data-table td {
          border: 1px solid #000;
          padding: 10px 12px;
          font-size: 14px;
          font-weight: 700;
          text-align: center;
          font-variant-numeric: tabular-nums;
        }

        /* ── Totals section ── */
        .totals-section {
          width: 50%;
          margin-left: auto;
          margin-top: 24px;
        }
        .totals-row {
          display: flex;
          justify-content: space-between;
          padding: 5px 0;
          font-size: 14px;
        }
        .totals-row .label { font-weight: 600; }
        .totals-row .value { font-weight: 700; font-variant-numeric: tabular-nums; }
        .totals-row.grand {
          border-top: 2px solid #000;
          margin-top: 6px;
          padding-top: 10px;
          font-size: 18px;
          font-weight: 900;
        }

        .notas {
          margin-top: 20px;
          padding: 10px;
          border: 1px solid #ccc;
          border-radius: 4px;
          font-size: 13px;
          background: #fafafa;
        }

        .footer {
          margin-top: 40px;
          text-align: center;
          font-size: 12px;
          color: #555;
          border-top: 1px dashed #999;
          padding-top: 12px;
        }
        .footer p { margin: 3px 0; }

        .signature-area {
          display: flex;
          justify-content: space-between;
          margin-top: 50px;
          padding: 0 40px;
        }
        .signature-line {
          width: 200px;
          border-top: 1px solid #000;
          text-align: center;
          padding-top: 4px;
          font-size: 12px;
        }
      </style>
    </head>
    <body onload="window.print()">
      <div class="header">
        <h1>ELVIDO MANUEL CAMINERO MORLA</h1>
        <div class="rnc">RNC: 028-0099156-0</div>
        <div class="doc-type">COTIZACIÓN</div>
        <div style="margin-top: 10px; font-size: 13px; line-height: 1.4;">
          <div style="font-weight: 800;">Cliente: Magna Motors S.A</div>
          <div>Av. J.K. Kennedy Esq. Abraham Lincoln, edificio magna</div>
          <div>Rnc: 101055571 &nbsp;|&nbsp; Tel: 809-544-1500</div>
        </div>
      </div>

      <div class="meta-row">
        <div><span class="label">Número:</span> <span class="value">${numeroStr}</span></div>
        <div><span class="label">Fecha:</span> <span class="value">${fechaStr}  ${horaStr}</span></div>
      </div>

      <table class="data-table">
        <thead>
          <tr>
            <th>No. Orden</th>
            <th>Chasis</th>
            <th>Valor Repuestos</th>
            <th>Valor Mano de Obra</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>

      <div class="totals-section">
        <div class="totals-row">
          <span class="label">Sub-Total:</span>
          <span class="value">${formatCurrency(subtotal)}</span>
        </div>
        <div class="totals-row">
          <span class="label">ITBIS (18%):</span>
          <span class="value">${formatCurrency(itbis)}</span>
        </div>
        <div class="totals-row grand">
          <span class="label">TOTAL:</span>
          <span class="value">${formatCurrency(total)}</span>
        </div>
      </div>

      ${cotizacion.notas ? `
        <div class="notas">
          <strong>Notas:</strong> ${cotizacion.notas}
        </div>
      ` : ''}

      <div class="signature-area">
        <div class="signature-line">Elaborado por</div>
        <div class="signature-line">Aprobado por</div>
      </div>

      <div class="footer">
        <p style="font-weight: bold;">*** COTIZACIÓN — NO ES FACTURA ***</p>
        <p>Los precios están sujetos a cambios sin previo aviso.</p>
        <p style="margin-top: 8px; font-weight: 600;">ELVIDO MANUEL CAMINERO MORLA</p>
      </div>
    </body>
    </html>
  `;

  emitirImpresion(html, { tipo: 'ticket', anchoMM: 72 });
};

// ═══════════════════════════════════════════════════════════
// QZ Tray ESC/POS Printing (native Star SP100 output)
// ═══════════════════════════════════════════════════════════

const RECEIPT_PRINTER_NAMES = [
  "Star TSP100 Cutter (TSP143) (Copiar 4)",
  "Star TSP100 Cutter (TSP143) (Copia 4)",
  "TSP143 (Copia 4)",
  "TSP143 (Copiar 4)",
  "Star TSP143",
  "TSP143",
];

/**
 * Print factura via QZ Tray (raw ESC/POS → Star SP100 native font).
 * Falls back to browser print on error.
 */
export const printFacturaQZ = async (factura) => {
  try {
    const { buildFacturaEscPos } = await import('@/services/escposReceipt');
    const { findReceiptPrinter, printRawEscPos, esImpresoraStar } = await import('@/services/printerAdapter');

    const printerName = await findReceiptPrinter(RECEIPT_PRINTER_NAMES);
    // QR del e-CF con el comando que entiende la impresora (escposReceipt → qrNativo).
    // Las clónicas (3nStar Flexible 35, 09/11/2026) imprimen GS ( k como texto:
    // fuera de las Star el QR va como imagen (GS v 0), que imprimen todas.
    const qr = esImpresoraStar(printerName) ? 'star' : 'raster';
    const escpos = buildFacturaEscPos(await prepararEcfImpresion(factura), _empresaConfig, { qr });

    console.log("[QZ-POS] Imprimiendo factura via ESC/POS...");
    await printRawEscPos(printerName, escpos);
    console.log("[QZ-POS] Factura enviada exitosamente.");
    return true;
  } catch (err) {
    console.error("[QZ-POS] Error al imprimir factura:", err);
    throw err;
  }
};

/** (31/12/2026) Reimprime un recibo de ingreso con la letra de la impresora. */
export const reimprimirReciboIngreso = (reciboData) => printRecibo4Pulgadas(reciboData, {
  agente: true, nativo: metodoReciboIngreso() === 'native',
});

/**
 * Print cotización via QZ Tray (raw ESC/POS → Star SP100 native font).
 */
export const printCotizacionQZ = async (cotizacion, detalles) => {
  try {
    const { buildCotizacionEscPos } = await import('@/services/escposReceipt');
    const { findReceiptPrinter, printRawEscPos } = await import('@/services/printerAdapter');

    const printerName = await findReceiptPrinter(RECEIPT_PRINTER_NAMES);
    const escpos = buildCotizacionEscPos(cotizacion, detalles, _empresaConfig);

    console.log("[QZ-POS] Imprimiendo cotización via ESC/POS...");
    await printRawEscPos(printerName, escpos);
    console.log("[QZ-POS] Cotización enviada exitosamente.");
    return true;
  } catch (err) {
    console.error("[QZ-POS] Error al imprimir cotización:", err);
    throw err;
  }
};

// (07/11/2026) Con "imprimir sin diálogo" (agente) la compra sale con las
// fuentes de la impresora (escposReceipt → buildCompraEscPos), como la factura.
// Si el agente falla, sale el ticket HTML como imagen, como antes.
export const printCompraPOS = (compra, suplidor, detalles, paperSize = '4inch') => {
  if (isSilentPrintEnabled()) {
    imprimirCompraNativa(compra, suplidor, detalles).catch((err) => {
      console.warn('[compra] ticket nativo falló, uso imagen:', err?.message || err);
      printCompraHtml(compra, suplidor, detalles, paperSize);
    });
    return;
  }
  printCompraHtml(compra, suplidor, detalles, paperSize);
};

async function imprimirCompraNativa(compra, suplidor, detalles) {
  const { buildCompraEscPos } = await import('@/services/escposReceipt');
  const { findReceiptPrinter, printRawEscPos, setPreferredBackend, getPreferredBackend } = await import('@/services/printerAdapter');
  const previo = getPreferredBackend();
  setPreferredBackend('agent');
  try {
    const printerName = await findReceiptPrinter(RECEIPT_PRINTER_NAMES);
    await printRawEscPos(printerName, buildCompraEscPos(compra, suplidor, detalles, _empresaConfig));
  } finally {
    setPreferredBackend(previo);
  }
}

const printCompraHtml = (compra, suplidor, detalles, paperSize = '4inch') => {
  const fechaStr = compra.fecha
    // formatFechaDMY formatea por texto: new Date('2026-07-22') se lee como
    // medianoche UTC y al pasarlo a Santo Domingo (UTC-4) imprimia el dia anterior.
    ? formatFechaDMY(compra.fecha)
    : 'N/A';
  const horaStr = formatInTimeZone(new Date(), 'hh:mm a');
  const numeroStr = String(compra.numero || 'N/A');

  // Paper size config
  const is4inch = paperSize === '4inch';
  const pageWidth = is4inch ? '101.6mm' : '80mm';
  const bodyWidth = is4inch ? '72mm' : '68mm';
  const bodyPadding = is4inch ? '2mm 4mm' : '2mm 4mm';
  const baseFontSize = is4inch ? '15px' : '14px';
  const headerFontSize = is4inch ? '22px' : '20px';
  const subFontSize = is4inch ? '13px' : '12px';
  const totalFontSize = is4inch ? '18px' : '17px';

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8">
      <style>
        @page {
          margin: 0;
          size: ${pageWidth} auto;
        }
        html, body {
          margin: 0;
          padding: 0;
          background-color: #fff;
        }
        body {
          width: ${bodyWidth};
          margin: 0;
          padding: ${bodyPadding};
          box-sizing: border-box;
          font-family: Arial, Helvetica, sans-serif;
          font-size: ${baseFontSize};
          font-weight: 700;
          line-height: 1.2;
          color: #000;
          letter-spacing: 0.2px;
          -webkit-print-color-adjust: exact;
        }
        .text-center { text-align: center; }
        .text-right { text-align: right; }
        .header { margin-bottom: 4px; }
        .header h1 { font-size: ${headerFontSize}; margin: 0; font-weight: 900; letter-spacing: 0.5px; }
        .header p { margin: 1px 0; font-size: ${subFontSize}; color: #000; }
        
        .section { margin-bottom: 4px; }
        .row { display: flex; justify-content: space-between; margin-bottom: 1px; font-size: 14px; }
        .client-info-row { display: flex; gap: 6px; margin-bottom: 1px; font-size: 14px; }
        .separator { border-top: 1px dashed #000; margin: 4px 0; height: 0; }
        
        .num { font-family: Arial, Helvetica, sans-serif; }
        
        table { width: 100%; border-collapse: collapse; table-layout: fixed; }
        th { text-align: left; padding-bottom: 2px; font-size: ${baseFontSize}; border-bottom: 1px solid #000; }
        .item-name { text-transform: uppercase; padding-top: 4px; font-size: ${baseFontSize}; word-wrap: break-word; line-height: 1.2; }
        .item-details { padding-bottom: 2px; font-size: 15px; }
        .item-details td.text-right { font-family: Arial, Helvetica, sans-serif; }
        
        .totals-container { margin-top: 4px; padding-top: 2px; }
        .totals-row { display: flex; justify-content: flex-end; margin-bottom: 1px; font-size: 14px; }
        .totals-label { text-align: right; padding-right: 6px; flex: 1; }
        .totals-value { text-align: right; width: 100px; font-variant-numeric: tabular-nums; font-family: Arial, Helvetica, sans-serif; }
        
        .grand-total { font-size: ${totalFontSize}; margin-top: 2px; padding-top: 4px; font-weight: 900; border-top: 2px solid #000; }
        .footer { margin-top: 8px; font-size: ${subFontSize}; line-height: 1.2; padding-top: 4px; }
      </style>
    </head>
    <body onload="window.print()">
      <div class="header text-center">
        ${getHeaderHTML()}
        <div style="margin-top: 4px; font-size: 16px; letter-spacing: 1px;">COMPRA DE MERCANCIA</div>
      </div>

      <div class="section">
        <div class="row">
          <span>Numero : <span class="num">${numeroStr}</span></span>
          <span class="text-right num">${horaStr}</span>
        </div>
        <div class="row">
          <span>Fecha  : <span class="num">${fechaStr}</span></span>
        </div>
        <div class="client-info-row" style="margin-top: 4px;">
          <span>Suplidor:</span>
          <span>${(suplidor?.nombre || 'N/A').toUpperCase()}</span>
        </div>
        <div class="client-info-row">
          <span>NCF: ${compra.ncf || 'N/A'}</span>
        </div>
        <div class="client-info-row">
          <span>REF: ${compra.referencia || 'N/A'}</span>
        </div>
      </div>

      <div class="separator"></div>
      <table>
        <thead>
          <tr>
            <th width="20%">CANT.</th>
            <th width="35%" class="text-right">COSTO</th>
            <th width="15%" class="text-right">DESC</th>
            <th width="30%" class="text-right">TOTAL</th>
          </tr>
        </thead>
        <tbody>
          ${detalles.map(item => `
            <tr>
              <td colspan="4" class="item-name" style="padding-top: 4px;">${(item.descripcion || '').toUpperCase()}</td>
            </tr>
            <tr class="item-details">
              <td width="20%">${item.cantidad} ${item.unidad || 'UND'}</td>
              <td width="35%" class="text-right">${formatCurrency(item.costo_unitario)}</td>
              <td width="15%" class="text-right" style="white-space: nowrap; overflow: hidden; font-size: 12px;">${pctDescuentoTexto(item.descuento_pct)}</td>
              <td width="30%" class="text-right">${formatCurrency(importeLineaCompra(item, !!compra.itbis_incluido))}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
      <div class="separator"></div>

      <div class="totals-container">
        <div class="totals-row">
          <div class="totals-label">Exento :</div>
          <div class="totals-value">${formatCurrency(compra.total_exento || 0)}</div>
        </div>
        <div class="totals-row">
          <div class="totals-label">Gravado :</div>
          <div class="totals-value">${formatCurrency(compra.total_gravado || 0)}</div>
        </div>
        <div class="totals-row">
          <div class="totals-label">ITBIS :</div>
          <div class="totals-value">${formatCurrency(compra.itbis_total || 0)}</div>
        </div>
        
        <div class="row" style="justify-content: flex-end; margin: 2px 0;">
          <span style="letter-spacing: -1px;">==========</span>
        </div>

        <div class="totals-row grand-total">
          <div class="totals-label">TOTAL :</div>
          <div class="totals-value">${formatCurrency(compra.total_compra || 0)}</div>
        </div>
      </div>

      <div class="separator"></div>

      <div class="footer text-center">
        <p style="font-weight: bold; margin-bottom: 3px;">*** COMPRA DE MERCANCIA ***</p>
        <p>${_empresaConfig.nombre}</p>
      </div>
    </body>
    </html>
  `;

  emitirImpresion(html, { tipo: 'ticket', anchoMM: 72 });
};

export const printOrdenCompraPOS = (orden, suplidor, detalles, paperSize = '4inch') => {
  const fechaStr = orden.fecha_orden
    ? formatInTimeZone(new Date(orden.fecha_orden), 'd/L/yyyy')
    : 'N/A';
  const vencimientoStr = orden.fecha_vencimiento
    ? formatInTimeZone(new Date(orden.fecha_vencimiento), 'd/L/yyyy')
    : 'N/A';
  const horaStr = formatInTimeZone(new Date(), 'hh:mm a');
  const numeroStr = String(orden.numero || 'N/A').padStart(7, '0');

  // Paper size config
  const is4inch = paperSize === '4inch';
  const pageWidth = is4inch ? '101.6mm' : '80mm';
  const bodyWidth = is4inch ? '72mm' : '68mm';
  const bodyPadding = is4inch ? '2mm 4mm' : '2mm 4mm';
  const baseFontSize = is4inch ? '15px' : '14px';
  const headerFontSize = is4inch ? '22px' : '20px';
  const subFontSize = is4inch ? '13px' : '12px';
  const totalFontSize = is4inch ? '18px' : '17px';

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8">
      <style>
        @page {
          margin: 0;
          size: ${pageWidth} auto;
        }
        html, body {
          margin: 0;
          padding: 0;
          background-color: #fff;
        }
        body {
          width: ${bodyWidth};
          margin: 0;
          padding: ${bodyPadding};
          box-sizing: border-box;
          font-family: Arial, Helvetica, sans-serif;
          font-size: ${baseFontSize};
          font-weight: 700;
          line-height: 1.2;
          color: #000;
          letter-spacing: 0.2px;
          -webkit-print-color-adjust: exact;
        }
        .text-center { text-align: center; }
        .text-right { text-align: right; }
        .header { margin-bottom: 4px; }
        .header h1 { font-size: ${headerFontSize}; margin: 0; font-weight: 900; letter-spacing: 0.5px; }
        .header p { margin: 1px 0; font-size: ${subFontSize}; color: #000; }
        
        .section { margin-bottom: 4px; }
        .row { display: flex; justify-content: space-between; margin-bottom: 1px; font-size: 14px; }
        .client-info-row { display: flex; gap: 6px; margin-bottom: 1px; font-size: 14px; }
        .separator { border-top: 1px dashed #000; margin: 4px 0; height: 0; }
        
        .num { font-family: Arial, Helvetica, sans-serif; }
        
        table { width: 100%; border-collapse: collapse; table-layout: fixed; }
        th { text-align: left; padding-bottom: 2px; font-size: ${baseFontSize}; border-bottom: 1px solid #000; }
        .item-name { text-transform: uppercase; padding-top: 4px; font-size: ${baseFontSize}; word-wrap: break-word; line-height: 1.2; }
        .item-details { padding-bottom: 2px; font-size: 15px; }
        .item-details td.text-right { font-family: Arial, Helvetica, sans-serif; }
        
        .totals-container { margin-top: 4px; padding-top: 2px; }
        .totals-row { display: flex; justify-content: flex-end; margin-bottom: 1px; font-size: 14px; }
        .totals-label { text-align: right; padding-right: 6px; flex: 1; }
        .totals-value { text-align: right; width: 100px; font-variant-numeric: tabular-nums; font-family: Arial, Helvetica, sans-serif; }
        
        .grand-total { font-size: ${totalFontSize}; margin-top: 2px; padding-top: 4px; font-weight: 900; border-top: 2px solid #000; }
        .footer { margin-top: 8px; font-size: ${subFontSize}; line-height: 1.2; padding-top: 4px; }
      </style>
    </head>
    <body onload="window.print()">
      <div class="header text-center">
        ${getHeaderHTML()}
        <div style="margin-top: 4px; font-size: 16px; letter-spacing: 1px;">ORDEN DE COMPRA</div>
      </div>

      <div class="section">
        <div class="row">
          <span>Numero : <span class="num">${numeroStr}</span></span>
          <span class="text-right num">${horaStr}</span>
        </div>
        <div class="row">
          <span>Fecha  : <span class="num">${fechaStr}</span></span>
        </div>
        <div class="row">
          <span>Vence  : <span class="num">${vencimientoStr}</span></span>
        </div>
        <div class="client-info-row" style="margin-top: 4px;">
          <span>Suplidor:</span>
          <span>${(suplidor?.nombre || 'N/A').toUpperCase()}</span>
        </div>
        <div class="client-info-row">
          <span>RNC: ${suplidor?.rnc ? formatoDocDgii(suplidor.rnc) : 'N/A'}</span>
        </div>
      </div>

      <div class="separator"></div>
      <table>
        <thead>
          <tr>
            <th width="20%">CANT.</th>
            <th width="35%" class="text-right">PRECIO</th>
            <th width="15%" class="text-right">DESC</th>
            <th width="30%" class="text-right">IMPORTE</th>
          </tr>
        </thead>
        <tbody>
          ${detalles.map(item => `
            <tr>
              <td colspan="4" class="item-name" style="padding-top: 4px;">${(item.descripcion || '').toUpperCase()}</td>
            </tr>
            <tr class="item-details">
              <td width="20%">${item.cantidad} ${item.unidad || 'UND'}</td>
              <td width="35%" class="text-right">${formatCurrency(item.precio)}</td>
              <td width="15%" class="text-right" style="white-space: nowrap; overflow: hidden; font-size: 12px;">${pctDescuentoTexto(item.descuento_pct)}</td>
              <td width="30%" class="text-right">${formatCurrency(item.importe)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
      <div class="separator"></div>

      <div class="totals-container">
        <div class="totals-row">
          <div class="totals-label">Exento :</div>
          <div class="totals-value">${formatCurrency(orden.total_exento || 0)}</div>
        </div>
        <div class="totals-row">
          <div class="totals-label">Gravado :</div>
          <div class="totals-value">${formatCurrency(orden.total_gravado || 0)}</div>
        </div>
        <div class="totals-row">
          <div class="totals-label">Descuento :</div>
          <div class="totals-value">${formatCurrency(orden.descuento_total || 0)}</div>
        </div>
        <div class="totals-row">
          <div class="totals-label">ITBIS :</div>
          <div class="totals-value">${formatCurrency(orden.itbis_total || 0)}</div>
        </div>
        
        <div class="row" style="justify-content: flex-end; margin: 2px 0;">
          <span style="letter-spacing: -1px;">==========</span>
        </div>

        <div class="totals-row grand-total">
          <div class="totals-label">TOTAL :</div>
          <div class="totals-value">${formatCurrency(orden.total_orden || 0)}</div>
        </div>
      </div>

      <div class="separator"></div>

      <div class="footer text-center">
        <p style="font-weight: bold; margin-bottom: 3px;">*** ORDEN DE COMPRA ***</p>
        <p>${_empresaConfig.nombre}</p>
      </div>
    </body>
    </html>
  `;

  emitirImpresion(html, { tipo: 'ticket', anchoMM: 72 });
};

// ═══════════════════════════════════════════════════════
// PAGO A SUPLIDORES — POS (4" / 80mm HTML)
// ═══════════════════════════════════════════════════════
export const printPagoSuplidorPOS = (pago, suplidorNombre, detalles, formasPago, paperSize = '4inch') => {
  const fechaStr = pago.fecha ? formatFechaDMY(pago.fecha) : 'N/A';
  const horaStr = formatInTimeZone(new Date(), 'hh:mm a');
  const numeroStr = String(pago.numero || 'N/A').padStart(7, '0');

  // Dimensiones idénticas a printFacturaPOS (módulo de Ventas) para que
  // la impresora térmica reciba el mismo ancho/altura de papel.
  const is4inch = paperSize === '4inch';
  const pageWidth = is4inch ? '100mm' : '80mm';
  const bodyWidth = is4inch ? '72mm' : '68mm';
  const baseFontSize = is4inch ? '15px' : '14px';

  const totalAbonado = (detalles || []).reduce((s, d) => s + (parseFloat(d.monto_abonado) || 0), 0);

  const html = `
    <!DOCTYPE html><html><head><meta charset="UTF-8">
    <style>
      @page { margin: 0; size: ${pageWidth} auto; }
      html, body { margin: 0; padding: 0; background: #fff; }
      body {
        width: ${bodyWidth};
        margin: 0;
        padding: 2mm 4mm;
        box-sizing: border-box;
        font-family: Arial, Helvetica, sans-serif;
        font-size: ${baseFontSize};
        font-weight: 700;
        line-height: 1.2;
        color: #000;
        letter-spacing: 0.2px;
        -webkit-print-color-adjust: exact;
      }
      .text-center { text-align: center; }
      .text-right { text-align: right; }
      .header { margin-bottom: 4px; }
      .header h1 { font-size: 20px; margin: 0; font-weight: 900; letter-spacing: 0.5px; }
      .header p { margin: 1px 0; font-size: 13px; color: #000; }
      .title-bar { margin-top: 4px; font-size: 16px; letter-spacing: 1px; font-weight: 900; }
      .row { display: flex; justify-content: space-between; margin-bottom: 1px; font-size: 14px; }
      .separator { border-top: 1px dashed #000; margin: 4px 0; height: 0; }
      table { width: 100%; border-collapse: collapse; table-layout: fixed; }
      th { text-align: left; padding-bottom: 2px; border-bottom: 1px solid #000; font-size: 13px; }
      td { padding: 2px 0; vertical-align: top; word-wrap: break-word; font-size: 13px; }
      .num { font-family: Arial, Helvetica, sans-serif; font-variant-numeric: tabular-nums; }
      .totals-row { display: flex; justify-content: flex-end; margin-bottom: 1px; font-size: 14px; }
      .totals-label { text-align: right; padding-right: 6px; flex: 1; }
      .totals-value { text-align: right; width: 80px; font-variant-numeric: tabular-nums; }
      .grand-total { font-size: 17px; padding-top: 4px; margin-top: 2px; border-top: 2px solid #000; font-weight: 900; }
      .footer { margin-top: 8px; font-size: 13px; line-height: 1.2; padding-top: 4px; }
      .sig-line { border-top: 1px solid #000; margin-top: 28px; padding-top: 2px; text-align: center; font-size: 12px; }
    </style>
    </head>
    <body onload="window.print()">
      <div class="header text-center">
        ${getHeaderHTML()}
        <div class="title-bar">PAGO A SUPLIDOR</div>
      </div>

      <div class="row" style="margin-top: 4px;">
        <span>Numero : <span class="num">${numeroStr}</span></span>
        <span class="text-right num">${horaStr}</span>
      </div>
      <div class="row">
        <span>Fecha  : <span class="num">${fechaStr}</span></span>
      </div>
      <div class="row" style="margin-top: 4px;">
        <span>Suplidor:</span>
        <span class="text-right" style="max-width: 70%;">${(suplidorNombre || 'N/A').toUpperCase()}</span>
      </div>

      <div class="separator"></div>
      <div style="font-weight: 900; margin-bottom: 2px;">FACTURAS ABONADAS</div>
      <table>
        <thead>
          <tr>
            <th width="22%">FECHA</th>
            <th width="38%">REFERENCIA</th>
            <th width="40%" class="text-right">ABONO</th>
          </tr>
        </thead>
        <tbody>
          ${(detalles || []).map(d => `
            <tr>
              <td class="num">${d.fecha_emision ? formatInTimeZone(new Date(d.fecha_emision), 'd/L/yyyy') : '---'}</td>
              <td>${d.referencia || '---'}</td>
              <td class="text-right num">${Number(d.abonado_usd) > 0 ? `US$ ${formatCurrency(d.abonado_usd)}<br>RD$ ${formatCurrency(d.monto_abonado)}` : formatCurrency(d.monto_abonado)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>

      <div class="separator"></div>
      <div style="font-weight: 900; margin-bottom: 2px;">FORMAS DE PAGO</div>
      <table>
        <thead>
          <tr>
            <th width="35%">FORMA</th>
            <th width="35%">REF/BANCO</th>
            <th width="30%" class="text-right">MONTO</th>
          </tr>
        </thead>
        <tbody>
          ${(formasPago || []).map(f => `
            <tr>
              <td>${(f.forma || '').toUpperCase()}</td>
              <td>${f.referencia || '---'}</td>
              <td class="text-right num">${/d[oó]lares/i.test(f.forma || '') ? 'RD$ ' : ''}${formatCurrency(f.monto)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>

      <div class="separator"></div>
      ${Number(pago.tasa_cambio) > 0 && Number(pago.total_usd) > 0 ? `
      <div class="totals-row">
        <div class="totals-label">TOTAL EN US$ :</div>
        <div class="totals-value">${formatCurrency(pago.total_usd)}</div>
      </div>
      <div class="totals-row">
        <div class="totals-label">TASA DEL DIA :</div>
        <div class="totals-value">${formatCurrency(pago.tasa_cambio)}</div>
      </div>
      ` : ''}
      <div class="totals-row grand-total">
        <div class="totals-label">TOTAL PAGADO :</div>
        <div class="totals-value">${formatCurrency(pago.total_pagado || totalAbonado)}</div>
      </div>

      <div class="footer">
        <div style="display: flex; gap: 10px;">
          <div style="flex: 1;" class="sig-line">Entregado por</div>
          <div style="flex: 1;" class="sig-line">Recibido por</div>
        </div>
        <p class="text-center" style="font-weight: bold; margin-top: 6px;">*** GRACIAS ***</p>
        <p class="text-center">${_empresaConfig.nombre}</p>
      </div>
    </body></html>
  `;

  emitirImpresion(html, { tipo: 'ticket', anchoMM: 72 });
};

// ═══════════════════════════════════════════════════════════
// WebUSB Printing (directo desde navegador, sin instalar nada)
// Solo Chrome/Edge 61+. Envía raw ESC/POS via USB sin software.
// ═══════════════════════════════════════════════════════════

/**
 * Print factura via WebUSB (raw ESC/POS directo al USB).
 */
export const printFacturaWebUsb = async (factura) => {
  const { buildFacturaEscPos } = await import('@/services/escposReceipt');
  const { webUsbPrintEscPos } = await import('@/services/webUsbPrintService');
  const escpos = buildFacturaEscPos(await prepararEcfImpresion(factura), _empresaConfig);
  await webUsbPrintEscPos(escpos);
};

/**
 * Print cotización via WebUSB (raw ESC/POS directo al USB).
 */
export const printCotizacionWebUsb = async (cotizacion, detalles) => {
  const { buildCotizacionEscPos } = await import('@/services/escposReceipt');
  const { webUsbPrintEscPos } = await import('@/services/webUsbPrintService');
  const escpos = buildCotizacionEscPos(cotizacion, detalles, _empresaConfig);
  await webUsbPrintEscPos(escpos);
};

// ═══════════════════════════════════════════════════════
// ENTRADA DE MERCANCIA — POS (72mm HTML)
// ═══════════════════════════════════════════════════════
export const printEntradaPOS = (entrada, almacen, detalles, empresa = {}) => {
  const fechaStr = entrada.fecha ? formatInTimeZone(new Date(entrada.fecha), 'd/L/yyyy') : 'N/A';
  const horaStr = formatInTimeZone(new Date(), 'hh:mm a');
  const bodyWidth = '72mm';

  const html = `
    <!DOCTYPE html><html><head><meta charset="UTF-8">
    <style>
      @page { margin: 0; size: 80mm auto; }
      html, body { margin: 0; padding: 0; background: #fff; }
      body { width: ${bodyWidth}; margin: 0; padding: 2mm 4mm; box-sizing: border-box; font-family: Arial, Helvetica, sans-serif; font-size: 14px; font-weight: 700; line-height: 1.2; color: #000; }
      .text-center { text-align: center; }
      .text-right { text-align: right; }
      .row { display: flex; justify-content: space-between; margin-bottom: 1px; font-size: 14px; }
      .separator { border-top: 1px dashed #000; margin: 4px 0; }
      table { width: 100%; border-collapse: collapse; table-layout: fixed; }
      th { text-align: left; padding-bottom: 2px; font-size: 13px; border-bottom: 1px solid #000; }
      .item-name { text-transform: uppercase; padding-top: 4px; font-size: 14px; word-wrap: break-word; }
      .totals-row { display: flex; justify-content: flex-end; margin-bottom: 1px; font-size: 14px; }
      .totals-label { text-align: right; padding-right: 6px; flex: 1; }
      .totals-value { text-align: right; width: 80px; font-variant-numeric: tabular-nums; }
      .grand-total { font-size: 17px; margin-top: 2px; padding-top: 4px; font-weight: 900; border-top: 2px solid #000; }
    </style></head>
    <body onload="window.print()">
      <div class="text-center">
        ${getHeaderHTML()}
        <div style="margin-top: 4px; font-size: 16px; letter-spacing: 1px;">ENTRADA DE MERCANCIA</div>
      </div>
      <div style="margin-top: 4px;">
        <div class="row"><span>Numero : ${entrada.numero || 'N/A'}</span><span>${horaStr}</span></div>
        <div class="row"><span>Fecha : ${fechaStr}</span></div>
        <div class="row"><span>Concepto : ${entrada.concepto || 'N/A'}</span></div>
        <div class="row"><span>Almacen : ${almacen ? `${almacen.codigo || ''} - ${almacen.nombre}` : 'N/A'}</span></div>
        ${entrada.referencia ? `<div class="row"><span>Referencia : ${entrada.referencia}</span></div>` : ''}
        ${entrada.notas ? `<div class="row"><span>Notas : ${entrada.notas}</span></div>` : ''}
      </div>
      <div class="separator"></div>
      <table>
        <thead><tr>
          <th width="20%">CANT.</th>
          <th width="35%" class="text-right">COSTO</th>
          <th width="45%" class="text-right">IMPORTE</th>
        </tr></thead>
        <tbody>
          ${detalles.map(item => `
            <tr><td colspan="3" class="item-name">${(item.descripcion || '').toUpperCase()}</td></tr>
            <tr>
              <td width="20%">${item.cantidad} ${item.unidad || 'UND'}</td>
              <td width="35%" class="text-right">${formatCurrency(item.costo_unitario)}</td>
              <td width="45%" class="text-right">${formatCurrency(item.importe)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
      <div class="separator"></div>
      <div class="totals-row">
        <div class="totals-label">Total Items :</div>
        <div class="totals-value">${detalles.reduce((s, d) => s + Number(d.cantidad || 0), 0)}</div>
      </div>
      <div class="totals-row grand-total">
        <div class="totals-label">TOTAL COSTO :</div>
        <div class="totals-value">${formatCurrency(entrada.total_costo)}</div>
      </div>
      <div class="separator"></div>
      <div class="text-center" style="font-size: 12px; margin-top: 4px;">
        <p style="font-weight: bold;">*** ENTRADA DE MERCANCIA ***</p>
        <p>${_empresaConfig.nombre}</p>
      </div>
    </body></html>
  `;

  emitirImpresion(html, { tipo: 'ticket', anchoMM: 72 });
};

// ═══════════════════════════════════════════════════════
// SALIDA DE MERCANCIA — POS (72mm HTML)
// ═══════════════════════════════════════════════════════
export const printSalidaPOS = (salida, almacen, detalles, empresa = {}) => {
  const fechaStr = salida.fecha ? formatInTimeZone(new Date(salida.fecha), 'd/L/yyyy') : 'N/A';
  const horaStr = formatInTimeZone(new Date(), 'hh:mm a');
  const bodyWidth = '72mm';

  const html = `
    <!DOCTYPE html><html><head><meta charset="UTF-8">
    <style>
      @page { margin: 0; size: 80mm auto; }
      html, body { margin: 0; padding: 0; background: #fff; }
      body { width: ${bodyWidth}; margin: 0; padding: 2mm 4mm; box-sizing: border-box; font-family: Arial, Helvetica, sans-serif; font-size: 14px; font-weight: 700; line-height: 1.2; color: #000; }
      .text-center { text-align: center; }
      .text-right { text-align: right; }
      .row { display: flex; justify-content: space-between; margin-bottom: 1px; font-size: 14px; }
      .separator { border-top: 1px dashed #000; margin: 4px 0; }
      table { width: 100%; border-collapse: collapse; table-layout: fixed; }
      th { text-align: left; padding-bottom: 2px; font-size: 13px; border-bottom: 1px solid #000; }
      .item-name { text-transform: uppercase; padding-top: 4px; font-size: 14px; word-wrap: break-word; }
      .totals-row { display: flex; justify-content: flex-end; margin-bottom: 1px; font-size: 14px; }
      .totals-label { text-align: right; padding-right: 6px; flex: 1; }
      .totals-value { text-align: right; width: 80px; font-variant-numeric: tabular-nums; }
      .grand-total { font-size: 17px; margin-top: 2px; padding-top: 4px; font-weight: 900; border-top: 2px solid #000; }
    </style></head>
    <body onload="window.print()">
      <div class="text-center">
        ${getHeaderHTML()}
        <div style="margin-top: 4px; font-size: 16px; letter-spacing: 1px;">SALIDA DE MERCANCIA</div>
      </div>
      <div style="margin-top: 4px;">
        <div class="row"><span>Numero : ${salida.numero || 'N/A'}</span><span>${horaStr}</span></div>
        <div class="row"><span>Fecha : ${fechaStr}</span></div>
        <div class="row"><span>Concepto : ${salida.concepto || 'N/A'}</span></div>
        <div class="row"><span>Almacen : ${almacen ? `${almacen.codigo || ''} - ${almacen.nombre}` : 'N/A'}</span></div>
        ${salida.referencia ? `<div class="row"><span>Referencia : ${salida.referencia}</span></div>` : ''}
        ${salida.notas ? `<div class="row"><span>Notas : ${salida.notas}</span></div>` : ''}
      </div>
      <div class="separator"></div>
      <table>
        <thead><tr>
          <th width="20%">CANT.</th>
          <th width="35%" class="text-right">COSTO</th>
          <th width="45%" class="text-right">IMPORTE</th>
        </tr></thead>
        <tbody>
          ${detalles.map(item => `
            <tr><td colspan="3" class="item-name">${(item.descripcion || '').toUpperCase()}</td></tr>
            <tr>
              <td width="20%">${item.cantidad} ${item.unidad || 'UND'}</td>
              <td width="35%" class="text-right">${formatCurrency(item.costo_unitario)}</td>
              <td width="45%" class="text-right">${formatCurrency(item.importe)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
      <div class="separator"></div>
      <div class="totals-row">
        <div class="totals-label">Total Items :</div>
        <div class="totals-value">${detalles.reduce((s, d) => s + Number(d.cantidad || 0), 0)}</div>
      </div>
      <div class="totals-row grand-total">
        <div class="totals-label">TOTAL COSTO :</div>
        <div class="totals-value">${formatCurrency(salida.total_costo)}</div>
      </div>
      <div class="separator"></div>
      <div class="text-center" style="font-size: 12px; margin-top: 4px;">
        <p style="font-weight: bold;">*** SALIDA DE MERCANCIA ***</p>
        <p>${_empresaConfig.nombre}</p>
      </div>
    </body></html>
  `;

  emitirImpresion(html, { tipo: 'ticket', anchoMM: 72 });
};

// ═══════════════════════════════════════════════════════════
// (10/10/2026) UNA sola regla para imprimir una factura (no PDF): la usan la
// venta en vivo y la reimpresión (Transacciones Diarias). Antes la
// reimpresión de un ticket generaba un PDF y salía en otro formato.
//   • QZ / agente / "sin diálogo": ticket de texto con las fuentes de la
//     impresora, también el e-CF (07/11/2026): su QR va con el comando que
//     entiende la impresora (modo Star en las Star). Si falla, sale el ticket
//     HTML como imagen, que trae el QR en cualquier impresora.
//   • WebUSB: ESC/POS directo.
//   • Navegador: plantilla HTML del formato elegido.
// onError(err) se llama cuando se cae a navegador (para avisar).
// ═══════════════════════════════════════════════════════════
export const imprimirFactura = async (factura, { printFormat = 'pos_4inch', printMethod = 'browser', onError } = {}) => {
  const silentOn = isSilentPrintEnabled();
  const esEcf = !!factura?.impresion_ecf || esEncf(factura?.ncf);
  const usaNativo = printMethod === 'qz' || printMethod === 'agent' || printMethod === 'webusb' || silentOn;

  // Igual que la venta de siempre: con método nativo sale el TICKET aunque el
  // formato elegido sea hoja (así lo usan hoy).
  // WebUSB no sabe qué impresora es: el e-CF sale como imagen, como antes.
  if (esEcf && printMethod === 'webusb' && !silentOn) {
    return printFacturaPOS(factura, printFormat === 'pos_80mm' ? 'pos_80mm' : 'pos_4inch');
  }
  if (printMethod === 'qz' || printMethod === 'agent' || silentOn) {
    const { setPreferredBackend, getPreferredBackend } = await import('@/services/printerAdapter');
    const previo = getPreferredBackend();
    setPreferredBackend(printMethod === 'qz' ? 'qz' : 'agent');
    try {
      await printFacturaQZ(factura);
    } catch (err) {
      onError?.(err);
      printFacturaPOS(factura, esEcf && usaNativo ? (printFormat === 'pos_80mm' ? 'pos_80mm' : 'pos_4inch') : printFormat);
    } finally {
      setPreferredBackend(previo);
    }
    return;
  }
  if (printMethod === 'webusb') {
    try {
      await printFacturaWebUsb(factura);
    } catch (err) {
      onError?.(err);
      printFacturaPOS(factura, printFormat);
    }
    return;
  }
  return printFacturaPOS(factura, printFormat);
};
