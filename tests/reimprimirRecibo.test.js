// (31/12/2026) La reimpresión de un recibo sale igual que el original.
import { describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/customSupabaseClient', () => ({ supabase: {} }));
const html = vi.hoisted(() => ({ ultimo: null }));
vi.mock('@/lib/printHtmlSmart', () => ({
  printHtmlSmart: async (h, o) => { html.ultimo = { h, o }; },
  printViaBrowser: () => {}, isSilentPrintEnabled: () => false,
}));
import { balancesDelRecibo, fechaDeRecibo, lineasDelPago } from '@/lib/reimprimirRecibo';
import { printReciboPagoFinancieraPOS, reimprimirReciboIngreso } from '@/lib/printPOS';

const prestamos = { numero: 'PT-0000001', plazo_cuotas: 12, descripcion: null, es_solo_interes: false };
const cuota = (n, vence, mas = {}) => ({
  numero_cuota: n, fecha_vencimiento: vence, monto_cuota: 9465, capital: 6958.33, interes: 2506.67,
  capital_pagado: 0, interes_pagado: 0, prestamos, ...mas,
});
const pago = { total_pagado: 10000, balance_anterior: 113580, fecha: '2026-12-31', created_at: '2026-12-31T15:02:15Z', siif_interes: null };
const detalle = [
  { cuota_id: 'b', abono_capital: 0, abono_interes: 535, abono_mora: 0, cuota: cuota(2, '2027-01-30', { interes_pagado: 535 }) },
  { cuota_id: 'a', abono_capital: 6958.33, abono_interes: 2506.67, abono_mora: 0, cuota: cuota(1, '2026-12-30', { capital_pagado: 6958.33, interes_pagado: 2506.67 }) },
];

describe('recibo de pago de financiamiento', () => {
  it('RI-0000003: las dos cuotas en orden, con lo pendiente', () => {
    const l = lineasDelPago({ pago, detalle });
    expect(l.map((x) => [x.documento, x.referencia, x.abono, x.pendiente])).toEqual([
      ['PT-0000001', '001/012', 9465, 0], ['PT-0000001', '002/012', 535, 8930]]);
  });
  it('un abono posterior no cambia lo pendiente del recibo viejo', () => {
    const d = [detalle[1], { ...detalle[0], cuota: cuota(2, '2027-01-30', { capital_pagado: 6958.33, interes_pagado: 2506.67 }) }];
    expect(lineasDelPago({ pago, detalle: d, despues: { b: 8930 } })[1].pendiente).toBe(8930);
  });
  it('la mora va en su línea, como en el original', () => {
    const l = lineasDelPago({ pago: { ...pago, total_pagado: 9565 }, detalle: [{ ...detalle[1], abono_mora: 100 }] });
    expect(l.map((x) => [x.documento, x.abono, x.pendiente])).toEqual([['>>MORA<<', 100, 0], ['PT-0000001', 9465, 0]]);
    // Solo mora: no se sabe si quedó algo, no se dice «Pendiente 0.00».
    const m = lineasDelPago({ pago: { ...pago, total_pagado: 200 }, detalle: [{ ...detalle[1], abono_capital: 0, abono_interes: 0, abono_mora: 200 }] });
    expect(m).toHaveLength(1);
    expect(m[0].pendiente).toBeNull();
  });
  it('cargo: se nombra solo si no hay duda; migrado no se inventa', () => {
    const c = (numero) => ({ numero, concepto: 'GPS', monto: 900, monto_pagado: 900, fecha: '2026-12-30', created_at: '2026-12-30T10:00:00Z' });
    const p = { ...pago, total_pagado: 900 };
    expect(lineasDelPago({ pago: p, cargos: [c('AB-1')] })[0].documento).toBe('AB-1');
    const dos = lineasDelPago({ pago: { ...pago, total_pagado: 10900 }, detalle, cargos: [c('AB-1'), c('AB-2')] })[0];
    expect([dos.documento, dos.abono, dos.monto, dos.pendiente]).toEqual(['OTRAS TRANSACCIONES', 900, null, null]);
    // Sin detalle ni cargo claro no se inventa la línea; en una recuperación es sobrante.
    expect(lineasDelPago({ pago: p, cargos: [c('AB-1'), c('AB-2')] })).toEqual([]);
    expect(lineasDelPago({ pago: { ...p, balance_anterior: 0 }, cargos: [c('AB-1')] })).toEqual([]);
    expect(lineasDelPago({ pago: { ...p, siif_interes: 0 } })).toEqual([]);
  });
  it('interés corriente: su mes, no un número de cuota', () => {
    const q = cuota(13, '2026-11-29', { capital: 0, interes: 500, interes_pagado: 500, monto_cuota: 500, prestamos: { ...prestamos, es_solo_interes: true } });
    const d = [{ cuota_id: 'i', abono_capital: 0, abono_interes: 500, abono_mora: 0, cuota: q }];
    const p = { ...pago, total_pagado: 500 };
    expect(lineasDelPago({ pago: p, detalle: d })[0]).toMatchObject({ referencia: 'Interés 11/2026', fecha: '2026-10-29' });
    expect(lineasDelPago({ pago: p, detalle: d, conAnterior: new Set(['i']) })[0].referencia).toBe('013/012');
  });
  it('sale el ticket RECIBO DE PAGO, con la fecha correcta y por el agente', async () => {
    const datos = {
      numero: '0000003', hora: pago.created_at, clienteNombre: 'Cliente', totalPagado: 10000,
      balanceAnterior: 113580, balanceActual: 103580, detalles: lineasDelPago({ pago, detalle }),
    };
    await printReciboPagoFinancieraPOS({ ...datos, fecha: fechaDeRecibo('2026-12-31') }, '4inch', { agente: true });
    const re = html.ultimo;
    expect(re.o.agente).toBe(true);
    expect(re.h).toContain('RECIBO DE PAGO');
    expect(re.h).toContain('31-12-2026');
    expect(re.h).toContain('11:02');
    expect(re.h).toContain('103,580.00');
    // El original (al cobrar) dibuja exactamente lo mismo.
    await printReciboPagoFinancieraPOS({ ...datos, fecha: new Date('2026-12-31T00:00:00-04:00') });
    expect(html.ultimo.h).toBe(re.h);
    expect(html.ultimo.o.agente).toBe(false);
  });
});

describe('recibo de abono a facturas', () => {
  it('los balances son los de ese día, no los de hoy', () => {
    const f = { created_at: '2026-12-01T10:00:00Z', estado: 'PENDIENTE' };
    const r = balancesDelRecibo({
      recibo: { id: 'r1', created_at: '2026-12-10T10:00:00Z' },
      pendientes: [{ monto_pendiente: 300, created_at: f.created_at }, { monto_pendiente: 5000, created_at: '2026-12-20T10:00:00Z' }],
      abonos: [{ recibo_id: 'r1', monto_abonado: 500, facturas: f }, { recibo_id: 'r2', monto_abonado: 200, facturas: f }],
    });
    expect(r).toEqual({ balanceAnterior: 1000, balanceActual: 500 });
  });
  it('con devolución o anulación posterior no se inventa el balance', async () => {
    const f = { created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-15T10:00:00Z' };
    const base = { recibo: { id: 'r1', created_at: '2026-12-10T10:00:00Z' }, pendientes: [], abonos: [] };
    expect(balancesDelRecibo({ ...base, devueltas: [{ facturas: f }] })).toEqual({});
    expect(balancesDelRecibo({ ...base, anuladas: [f] })).toEqual({});
    await reimprimirReciboIngreso({ numero: 'RI-1', fecha: new Date(), clienteNombre: 'X', totalPagado: 5, abonos: [{ referencia: 'FT-1', monto_abono: 5 }], formasPago: [] });
    expect(html.ultimo.h).not.toContain('Balance');
  });
  it('sale por el agente con la plantilla de siempre', async () => {
    await reimprimirReciboIngreso({
      numero: 'RI-000360', fecha: fechaDeRecibo('2026-12-31'), hora: '2026-12-31T15:02:15Z', clienteNombre: 'X',
      totalPagado: 500, balanceAnterior: 1000, balanceActual: 500,
      abonos: [{ referencia: 'FT-1', monto_abono: 500 }], formasPago: [{ forma: 'Efectivo', monto: 500 }],
    });
    expect(html.ultimo.o.agente).toBe(true);
    expect(html.ultimo.h).toContain('31/12/2026');
  });
});
