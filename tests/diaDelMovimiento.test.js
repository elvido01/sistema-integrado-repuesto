import { describe, expect, it } from 'vitest';
import { diaDelMovimiento, enPeriodo, formatFechaDMY, rangoDeMovimientos } from '../src/lib/dateUtils.js';

describe('el día de un movimiento de inventario', () => {
  it('el que guarda solo el día (00:00 UTC) es ESE día, no el anterior', () => {
    for (const f of ['2026-11-27T00:00:00+00:00', '2026-11-27 00:00:00+00', '2026-11-27T00:00:00.000Z', '2026-11-27']) expect(diaDelMovimiento(f)).toBe('2026-11-27');
    expect(formatFechaDMY(diaDelMovimiento('2026-11-27T00:00:00+00:00'))).toBe('27/11/2026');
  });
  it('una venta con hora es del día de aquí', () => {
    expect(diaDelMovimiento('2026-11-28T01:30:00+00:00')).toBe('2026-11-27'); // 9:30 PM del 27
    expect(diaDelMovimiento('2026-11-28T00:00:01+00:00')).toBe('2026-11-27');
    expect(diaDelMovimiento('2026-11-27T14:00:00.123+00:00')).toBe('2026-11-27');
    expect(diaDelMovimiento(null)).toBe('');
  });
  it('el periodo: la compra del día 1 entra en su mes; la venta de las 9 PM del 31, en el suyo', () => {
    const l = [
      { id: 'compra1', fecha: '2026-12-01T00:00:00+00:00' },
      { id: 'venta30', fecha: '2026-12-01T01:00:00+00:00' }, // 9 PM del 30/11
      { id: 'venta1', fecha: '2026-12-01T15:00:00+00:00' },
    ];
    expect(enPeriodo(l, '2026-12-01', '2026-12-31').map((x) => x.id)).toEqual(['compra1', 'venta1']);
    expect(enPeriodo(l, '2026-11-01', '2026-11-30').map((x) => x.id)).toEqual(['venta30']);
    const r = rangoDeMovimientos('2026-12-01', '2026-12-31');
    expect(l[0].fecha >= r.desde.slice(0, 19)).toBe(true); // se alcanza a pedir
    expect(new Date(r.hasta).toISOString()).toBe('2027-01-01T03:59:59.999Z');
    expect(rangoDeMovimientos(null, null)).toEqual({ desde: null, hasta: null });
  });
});
