// Carta de Ruta en PDF: una sola hoja siempre, con datos completos, vacíos o larguísimos.
import { describe, it, expect } from 'vitest';
import { writeFileSync } from 'node:fs';
import { generarCartaRutaPDF, direccionesCarta, nombreArchivoCarta } from '../src/lib/cartaRutaPDF.js';

const empresa = { nombre: 'MOTOPRÉSTAMOS DE PRUEBA', rnc: null, direccion1: 'AV. DUARTE ESQ. BALDEMIRO RIJO', direccion2: '809-555-0000', telefono: '809-555-0000', email: 'prueba@ejemplo.com' };
const carta = {
  cliente_nombre: 'PERSONA DE PRUEBA & OTRA PERSONA', cliente_cedula: '000-0000000-0', tipo: 'MOTOCICLETA', marca: 'HONDA', modelo: 'NAVI',
  color: 'BLANCO', anio: 2026, chasis: 'CHASIS-0000000000', motor: 'MOTOR-0000000', placa: 'TRAMITE',
  descripcion_factura: 'UN INICIAL DE 30,000.00 Y RESTA 12 PAGOS DE 9,465.00 PESOS MENSUALES.',
  clausulas: ['1RO. NO INCLUYE COSTO DE PLACA Y MATRICULA.', '2DO. NO SE ACEPTAN DEVOLUCIONES.', '3RO. TIENE SOLO 1,000 KILOMETRO DE GARANTIA EN LA MAQUINA.', '4TO. NO SE PUEDE ATRASAR CON UN MES Y TRES DIAS. PUEDE SER LLAMADO O ENVIADO A BUSCAR, EL COSTO DE COBRADOR ES CARGADO A SU CUENTA AUTOMATICAMENTE.'].join('\n'),
};
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const logo = { data: PNG, w: 300, h: 120 };
const base = { empresa, numero: 2, fechaStr: '30/NOVIEMBRE/2026', logo: null };
const larga = { ...carta, clausulas: Array.from({ length: 30 }, () => carta.clausulas.split('\n')[3]).join('\n') };

describe('carta de ruta en PDF', () => {
  it.each([
    ['normal', { ...base, carta }],
    ['con_logo', { ...base, carta, logo, empresa: { ...empresa, rnc: '131880681' } }],
    ['larga', { ...base, carta: larga }],
    ['vacia', { carta: {}, empresa: null, numero: null, fechaStr: '---', logo: null }],
  ])('%s: una hoja', (nombre, datos) => {
    const doc = generarCartaRutaPDF(datos);
    expect(doc.getNumberOfPages()).toBe(1);
    const bytes = Buffer.from(doc.output('arraybuffer'));
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
    if (process.env.CARTA_DIR) writeFileSync(`${process.env.CARTA_DIR}/carta_${nombre}.pdf`, bytes);
  });

  it('el teléfono repetido en Dirección 2 no sale como dirección', () => {
    expect(direccionesCarta(empresa)).toEqual(['AV. DUARTE ESQ. BALDEMIRO RIJO']);
  });

  it('nombre de archivo sin caracteres raros', () => {
    expect(nombreArchivoCarta({ cliente_nombre: 'JOSÉ & MARÍA / PEÑA' }, 2)).toBe('Carta de Ruta 00002 - JOSE MARIA PENA.pdf');
  });
});
