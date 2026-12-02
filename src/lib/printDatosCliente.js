// ============================================================
// printDatosCliente.js — hoja «DATOS DE CLIENTE» (02/12/2026)
// ============================================================
// La misma hoja de papel que se llenaba a mano en el dealer y la financiera,
// pero con lo que ya está en la ficha del cliente (Información Personal +
// Trabajo y Referencias). Lo que falta sale como raya en blanco, para
// completarlo a mano si hace falta.
// ============================================================

import { printHtmlSmart } from '@/lib/printHtmlSmart';

const esc = (s) => String(s ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Un campo: etiqueta + raya que se estira (con el dato escrito encima).
const campo = (etiqueta, valor, flex = 1) => `
  <div class="c" style="flex:${flex}">
    <span class="e">${esc(etiqueta)}</span><span class="v">${esc(valor)}</span>
  </div>`;
const fila = (...campos) => `<div class="f">${campos.join('')}</div>`;

const junto = (...partes) => partes.map((x) => String(x ?? '').trim()).filter(Boolean).join(' · ');

/**
 * @param {object} cliente  fila de `clientes` (o lo que hay en el formulario)
 * @param {object} ficha    clientes.ficha_dealer
 * @param {object} empresa  config_empresa (nombre)
 */
export const buildDatosClienteHTML = (cliente = {}, ficha = {}, empresa = {}) => {
  const f = ficha || {};
  const c = cliente || {};
  const casaPropia = f.casa_propia === true ? 'SÍ' : (f.casa_propia === false && c.id ? 'NO' : '');

  const cuerpo = [
    fila(campo('NOMBRE Y APELLIDOS', c.nombre)),
    fila(campo('APODO', f.apodo, 1), campo('CÉDULA DE IDENTIDAD', c.rnc, 1.4)),
    fila(campo('CALLE', c.direccion)),
    fila(campo('NÚMERO', f.numero, 0.7), campo('BARRIO Y SECTOR', f.barrio, 1.5), campo('CIUDAD', f.ciudad, 1.2), campo('CASA PROPIA', casaPropia, 0.75)),
    fila(campo('COLOR CASA:', f.color_casa, 1), campo('NOMBRE Y COLOR APART', f.apartamento, 1.4)),
    fila(campo('CERCA DE', f.cerca_de)),
    fila(campo('CELULAR', c.telefono, 1), campo('TELÉFONO CASA', f.telefono_casa, 1)),
    fila(campo('LUGAR DE TRABAJO', f.lugar_trabajo, 1.6), campo('CARGO', f.cargo, 1)),
    fila(campo('NOMBRE DEL JEFE', f.nombre_jefe, 1.6), campo('TEL:', f.lugar_trabajo_tel, 1)),
    fila(campo('DIRECCIÓN DEL TRABAJO', f.direccion_trabajo)),
    fila(campo('TELÉFONO DEL TRABAJO', f.telefono_trabajo)),
    fila(campo('NOMBRE Y TEL. DE SU ESPOSO(A)', junto(f.conyuge_nombre, f.conyuge_tel))),
    fila(campo('NOMBRE DE SU PAPÁ', f.papa_nombre, 1.6), campo('TEL', f.papa_tel, 1)),
    fila(campo('DIRECCIÓN DEL PAPÁ:', f.papa_direccion)),
    fila(campo('NOMBRE DE MAMÁ:', f.mama_nombre, 1.6), campo('TEL', f.mama_tel, 1)),
    fila(campo('DIRECCIÓN DE LA MAMÁ:', f.mama_direccion)),
    fila(campo('NOMBRE DE REFERENTE', f.ref1_nombre, 1.6), campo('TEL', f.ref1_tel, 1)),
    fila(campo('DIRECCIÓN DEL REFERENTE', f.ref1_direccion)),
    fila(campo('NOMBRE DE REFERENTE', f.ref2_nombre, 1.6), campo('TEL', f.ref2_tel, 1)),
    fila(campo('DIRECCIÓN DEL REFERENTE', f.ref2_direccion)),
    fila(campo('OBSERVACIONES', f.observaciones)),
    // Una raya más: las observaciones casi nunca caben en una.
    fila(campo('', '')),
  ].join('');

  return `<!DOCTYPE html>
<html><head><meta charset="UTF-8"><title>Datos de cliente ${esc(c.nombre || '')}</title>
<style>
  @page { size: letter; margin: 16mm 16mm 14mm; }
  html, body { margin: 0; padding: 0; background: #fff; }
  body { font-family: "Comic Sans MS", "Comic Neue", "Segoe Print", Arial, sans-serif; color: #000; font-size: 12.5px; }
  .emp { text-align: center; font-size: 11px; letter-spacing: .5px; margin-bottom: 4px; }
  h1 { text-align: center; font-size: 17px; font-weight: bold; text-decoration: underline; margin: 0 0 9mm; letter-spacing: .5px; }
  .f { display: flex; gap: 10px; align-items: flex-end; margin-bottom: 5.4mm; }
  .c { display: flex; align-items: flex-end; min-width: 0; }
  .e { white-space: nowrap; padding-right: 3px; font-weight: bold; }
  .v { flex: 1; min-width: 12mm; border-bottom: 1.2px solid #000; padding: 0 4px 1px;
       font-family: Arial, Helvetica, sans-serif; font-size: 12.5px;
       white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-height: 15px; }
  .pie { margin-top: 4mm; display: flex; justify-content: space-between; font-size: 10px; color: #444; }
</style></head>
<body>
  ${empresa?.nombre ? `<div class="emp">${esc(empresa.nombre)}</div>` : ''}
  <h1>DATOS DE CLIENTE</h1>
  ${cuerpo}
  <div class="pie"><span>${c.codigo ? `Cliente ${esc(c.codigo)}` : ''}</span><span>Impreso el ${new Date().toLocaleDateString('es-DO')}</span></div>
</body></html>`;
};

export const imprimirDatosCliente = (cliente, ficha, empresa) =>
  printHtmlSmart(buildDatosClienteHTML(cliente, ficha, empresa), { tipo: 'carta' });
