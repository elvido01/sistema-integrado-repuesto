import { describe, it, expect } from 'vitest';
import { calcularDevuelta } from '../src/lib/reciboDevuelta.js';

describe('Recibo de ingreso: devuelta', () => {
  it('paga 2,000 en efectivo para 1,773.65 → devuelta 226.35 y se guarda el efectivo neto', () => {
    const r = calcularDevuelta([{ forma: 'Efectivo', monto: 2000 }], 1773.65);
    expect(r.error).toBeNull();
    expect(r.devuelta).toBe(226.35);
    expect(r.pagosNetos).toEqual([{ forma: 'Efectivo', monto: 1773.65, recibido: 2000, devuelta: 226.35 }]);
  });
  it('pago exacto → sin devuelta y sin cambios', () => {
    const pagos = [{ forma: 'Efectivo', monto: 500 }];
    const r = calcularDevuelta(pagos, 500);
    expect(r.devuelta).toBe(0); expect(r.error).toBeNull(); expect(r.pagosNetos).toBe(pagos);
  });
  it('pago menor que lo abonado → error', () => {
    expect(calcularDevuelta([{ forma: 'Efectivo', monto: 100 }], 200).error).toMatch(/no cubren/);
  });
  it('la devuelta no puede salir de una transferencia', () => {
    const r = calcularDevuelta([{ forma: 'Transferencia', monto: 1000 }], 800);
    expect(r.error).toMatch(/solo puede salir del efectivo/);
  });
  it('mixto: transferencia + efectivo de más → solo se rebaja el efectivo', () => {
    const r = calcularDevuelta([{ forma: 'Transferencia', monto: 1000 }, { forma: 'Efectivo', monto: 500 }], 1300);
    expect(r.devuelta).toBe(200);
    expect(r.pagosNetos).toEqual([{ forma: 'Transferencia', monto: 1000 }, { forma: 'Efectivo', monto: 300, recibido: 500, devuelta: 200 }]);
  });
  it('mixto: la transferencia sola ya pasa del total → error', () => {
    expect(calcularDevuelta([{ forma: 'Transferencia', monto: 1500 }, { forma: 'Efectivo', monto: 100 }], 1300).error)
      .toMatch(/solo puede salir del efectivo/);
  });
  it('la suma del efectivo neto + otras formas = lo abonado (lo que ve el cuadre de caja)', () => {
    const r = calcularDevuelta([{ forma: 'Efectivo', monto: 1000 }, { forma: 'EFECTIVO', monto: 1000 }], 1234.5);
    expect(r.pagosNetos.reduce((s, p) => s + p.monto, 0)).toBeCloseTo(1234.5, 2);
  });
});

describe('Recibo de ingreso: devuelta solo con todo pagado', () => {
  it('abono rebajado a mano con facturas pendientes → error, no devuelta', () => {
    const r = calcularDevuelta([{ forma: 'Efectivo', monto: 5000 }], 2500, 10000);
    expect(r.error).toMatch(/todavía hay facturas pendientes/); expect(r.devuelta).toBe(0);
  });
  it('todo lo pendiente pagado → devuelta permitida', () => {
    const r = calcularDevuelta([{ forma: 'Efectivo', monto: 2000 }], 1773.65, 1773.65);
    expect(r.error).toBeNull(); expect(r.devuelta).toBe(226.35);
  });
});
