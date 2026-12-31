// (31/12/2026) Los recibos salen con las letras de la impresora, como la factura.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const e = vi.hoisted(() => ({ crudos: [], html: [], avisos: [], porQz: [], agent: true, qz: false, pref: 'auto', impresora: 'Star TSP143', falla: null, silencioso: false }));
vi.mock('@/lib/customSupabaseClient', () => ({ supabase: {} }));
vi.mock('@/components/ui/use-toast', () => ({ toast: (t) => e.avisos.push(t) }));
vi.mock('@/services/printerAdapter', () => ({
  esTermica: (n) => /star/i.test(n),
  getPreferredBackend: () => e.pref,
  findReceiptPrinter: async (_p, motor) => { if (!e[motor]) throw new Error('sin ' + motor); return e.impresora; },
  printEscPosPorAgente: async (_n, t) => { if (e.falla) throw new Error(e.falla); e.crudos.push(t); },
  printEscPosPorQz: async (_n, t) => { if (e.falla) throw new Error(e.falla); e.porQz.push(t); },
}));
vi.mock('@/lib/printHtmlSmart', () => ({
  printHtmlSmart: async (h, o) => { e.html.push({ h, o }); },
  printViaBrowser: () => {}, isSilentPrintEnabled: () => e.silencioso,
}));
import { metodoReciboIngreso, printRecibo4Pulgadas, printReciboPagoFinancieraPOS, printReciboPOS, reimprimirReciboIngreso, setEmpresaPrintConfig } from '@/lib/printPOS';

const pago = {
  numero: '0000003', fecha: '2026-12-31T12:00:00-04:00', hora: '2026-12-31T15:02:15Z', clienteNombre: 'Cliente Muñoz de Prueba', clienteCodigo: '000123',
  totalPagado: 10000, balanceAnterior: 113580, balanceActual: 103580, formaPago: 'Efectivo', usuario: 'Cajera',
  detalles: [
    { documento: 'PT-0000001', referencia: '001/012', fecha: '2026-12-30', monto: 9465, abono: 9465, pendiente: 0 },
    { documento: 'PT-0000001', referencia: '002/012', fecha: '2027-01-30', monto: 9465, abono: 535, pendiente: 8930 },
    { documento: '>>MORA<<', referencia: '002/012', fecha: '2027-01-30', monto: null, abono: 1, pendiente: null },
  ],
};
const ingreso = {
  numero: 'RI-000360', fecha: '2026-12-31T12:00:00-04:00', hora: '2026-12-31T15:02:15Z', clienteNombre: 'X', totalPagado: 500,
  balanceAnterior: 1000, balanceActual: 500, abonos: [{ referencia: 'FT-1', monto_abono: 500 }], formasPago: [{ forma: 'Efectivo', monto: 500 }],
};
const almacen = {};
vi.stubGlobal('localStorage', { getItem: (k) => almacen[k] ?? null, setItem: (k, v) => { almacen[k] = v; }, removeItem: (k) => { delete almacen[k]; } });

beforeEach(() => {
  Object.assign(e, { crudos: [], html: [], avisos: [], porQz: [], agent: true, qz: false, pref: 'auto', impresora: 'Star TSP143', falla: null, silencioso: false });
  Object.keys(almacen).forEach((k) => delete almacen[k]);
  setEmpresaPrintConfig({ nombre: 'Motos Prueba', direccion: 'Calle Principal número 25, Los Naranjos, Santo Domingo Este', telefono: '809-000-0000', rnc: '101000001', razon_social: 'Motos Prueba SRL' });
});

describe('recibos con la letra de la impresora', () => {
  it('recibo de pago: texto, no imagen, con todo lo del recibo', async () => {
    await printReciboPagoFinancieraPOS(pago, '4inch', { agente: true });
    expect(e.html).toHaveLength(0);
    const t = e.crudos[0];
    for (const x of ['RECIBO DE PAGO', '0000003', '31-12-2026', '11:02', 'MONTO: 10,000.00', '001/012', '30-01-2027', '8,930.00', '113,580.00', '103,580.00', 'MOTOS PRUEBA SRL'.slice(0, 12), 'Santo Domingo Este', 'CAJERA', 'Mu\xA4oz'.toUpperCase().replace('\xA4', '\xA5')]) expect(t).toContain(x);
    expect(t.match(/Pendiente:/g)).toHaveLength(2);   // la mora sin dato no dice 0.00
    // eslint-disable-next-line no-control-regex
    const visible = t.replace(/\x1B[@]|\x1B[aEdt!][\s\S]|\x1C\.|\x1DV\x00/g, '');
    if (process.env.VER_TICKET) console.log(visible);
    expect(Math.max(...visible.split('\n').map((l) => l.length))).toBeLessThanOrEqual(42);
  }, 30000);

  it('el cobro nuevo usa la letra de la impresora si la PC factura por el agente', async () => {
    await printReciboPagoFinancieraPOS(pago);
    expect([e.crudos.length, e.html.length]).toEqual([0, 1]);   // PC de navegador: como siempre
    almacen.ventas_printMethod = 'agent';
    await printReciboPagoFinancieraPOS(pago);
    delete almacen.ventas_printMethod;
    e.silencioso = true;
    await printReciboPOS(ingreso);
    await printRecibo4Pulgadas(ingreso);
    expect([e.crudos.length, e.html.length]).toEqual([3, 1]);
  });

  it('recibo de ingreso: número una sola vez y tamaño normal', async () => {
    await reimprimirReciboIngreso(ingreso);
    expect(e.html).toHaveLength(0);
    expect(e.crudos[0]).toContain('No. Recibo : RI-000360');
    expect(e.crudos[0]).not.toContain('RI-RI');
    expect(e.crudos[0]).not.toContain('\x1B!');
  });

  it('la dirección completa y la razón social también en el recibo de ingreso', async () => {
    await reimprimirReciboIngreso(ingreso);
    expect(e.crudos[0]).toContain('Santo Domingo Este');
    expect(e.crudos[0]).toContain('Motos Prueba SRL');
  });

  it('si no se halla la impresora sale la plantilla; si se envió y no confirmó, nunca se repite', async () => {
    e.agent = false;
    await reimprimirReciboIngreso(ingreso);
    e.agent = true; e.falla = 'OpenPrinter fallo';
    await reimprimirReciboIngreso(ingreso);
    expect(e.html).toHaveLength(2);
    for (const m of ['Motoflow Print Agent no respondio a tiempo al imprimir.', 'Timeout (20s) esperando respuesta del worker de impresion.', 'Failed to fetch', 'Worker exit code 1']) {
      e.falla = m;
      await reimprimirReciboIngreso(ingreso);
    }
    expect(e.html).toHaveLength(2);
    expect(e.avisos).toHaveLength(4);
  });

  it('una láser no recibe texto crudo en la reimpresión', async () => {
    e.impresora = 'HP LaserJet 8025';
    await reimprimirReciboIngreso(ingreso);
    expect([e.crudos.length, e.html.length]).toEqual([0, 1]);
  });

  it('«sin diálogo» con una láser: imagen, como antes', async () => {
    e.silencioso = true; e.impresora = 'HP LaserJet 8025';
    await printReciboPagoFinancieraPOS(pago);
    expect([e.crudos.length, e.html.length]).toEqual([0, 1]);
  });

  it('qué impresoras son térmicas (función real)', async () => {
    const { esTermica } = await vi.importActual('@/services/printerAdapter');
    for (const n of ['Star TSP100 Cutter (TSP143)', 'EPSON TM-T20II', 'POS-80', 'XP-80C', 'Xprinter XP-N160II', '3nStar RPT006']) expect([n, esTermica(n)]).toEqual([n, true]);
    for (const n of ['EPSON XP-4100 Series', 'HP LaserJet 8025', 'POS-58', 'Canon G3110', 'Microsoft Print to PDF']) expect([n, esTermica(n)]).toEqual([n, false]);
  });

  it('respeta «Web / Navegador» elegido en Recibo de Ingreso', async () => {
    almacen.ventas_printMethod = 'agent';
    expect(metodoReciboIngreso()).toBe('native');
    almacen.recibo_ingreso_print_method = 'browser';
    expect(metodoReciboIngreso()).toBe('browser');
    await printRecibo4Pulgadas(ingreso, { nativo: false });
    expect([e.crudos.length, e.html.length]).toEqual([0, 1]);
  });

  it('la PC que factura por QZ imprime los recibos por QZ, nuevos y reimpresos', async () => {
    almacen.ventas_printMethod = 'qz'; e.qz = true;
    await printReciboPagoFinancieraPOS(pago);
    await reimprimirReciboIngreso(ingreso);
    expect([e.porQz.length, e.crudos.length, e.html.length]).toEqual([2, 0, 0]);
    e.qz = false; e.pref = 'qz';   // «Solo QZ» y cerrado: no va por el agente
    await printReciboPagoFinancieraPOS(pago);
    expect([e.crudos.length, e.html.length]).toEqual([0, 1]);
  });
});
