import { describe, it, expect } from 'vitest';
import { descuentoGeneralPorMonto, esFacturaPrecioNeto } from '../src/lib/facturaPrecioNeto.js';

// Pedro Racing 05-2109754 (14/11/2026): precio lista − 10% + ITBIS 18% = precio neto; importe = cant × neto.
const fila = (qty, lista) => {
  const neto = Math.round(lista * 0.9 * 1.18 * 100) / 100;
  return { qty, unit_cost: lista, line_total: Math.round(qty * neto * 100) / 100, itbis_pct: 0.18, discount_pct: 0 };
};
const pedro = [fila(6, 179.60), fila(6, 222.68), fila(1, 2476.46)];
const subtotal = pedro.reduce((s, f) => s + f.qty * f.unit_cost, 0);
const total = pedro.reduce((s, f) => s + f.line_total, 0);

describe('factura con precio neto', () => {
  it('los importes suman el total con ITBIS: precio neto', () => {
    expect(esFacturaPrecioNeto(pedro, { subtotal, total })).toBe(true);
  });
  it('los importes suman el subtotal (antes de ITBIS): factura normal', () => {
    const normal = [{ qty: 2, unit_cost: 100, line_total: 200, itbis_pct: 0.18 }];
    expect(esFacturaPrecioNeto(normal, { subtotal: 200, total: 236 })).toBe(false);
  });
  it('sin total o sin subtotal impreso no se adivina', () => {
    expect(esFacturaPrecioNeto(pedro, { subtotal: 0, total })).toBe(false);
    expect(esFacturaPrecioNeto(pedro, { subtotal, total: 0 })).toBe(false);
  });
  it('factura sin ITBIS (total = subtotal): no se marca ITBIS incluido', () => {
    const exenta = [{ qty: 1, unit_cost: 500, line_total: 500, itbis_pct: 0 }];
    expect(esFacturaPrecioNeto(exenta, { subtotal: 500, total: 500 })).toBe(false);
  });
  it('si a una fila le falta el importe, no se decide', () => {
    const conHueco = [...pedro, { qty: 1, unit_cost: 50, line_total: 0, itbis_pct: 0.18 }];
    expect(esFacturaPrecioNeto(conHueco, { subtotal: subtotal + 50, total })).toBe(false);
  });
  it('una devolución (importe negativo) también cuenta en la suma', () => {
    const conDevolucion = [...pedro, { qty: 1, unit_cost: -200, line_total: -200, itbis_pct: 0.18 }];
    expect(esFacturaPrecioNeto(conDevolucion, { subtotal, total: total - 200 })).toBe(true);
  });
});

describe('descuentoGeneralPorMonto (04/12/2026: Super Gato "Menos Descuento: 544.36")', () => {
  // La factura FT119621: 7 filas, total facturado 9,072.64, descuento 544.36 = 6%.
  const FILAS = [
    { qty: 1, unit_cost: 1277.28 }, { qty: 2, unit_cost: 1204.16 }, { qty: 5, unit_cost: 72 },
    { qty: 6, unit_cost: 253.44 }, { qty: 6, unit_cost: 158.4 }, { qty: 1, unit_cost: 1800 }, { qty: 5, unit_cost: 151.2 },
  ];
  const g = (items, inv) => descuentoGeneralPorMonto(items, inv);
  it('el monto del pie se vuelve el % de todas las líneas', () => {
    expect(g(FILAS, { discount_amount: 544.36 }).general).toBeCloseTo(0.06, 6);
  });
  it('la IA copió el 6% en 4 líneas: es el general, no propio', () => {
    const r = g(FILAS.map((f, i) => (i < 4 ? { ...f, discount_pct: 6 } : f)), { discount_amount: 544.36 });
    expect(r.general).toBeCloseTo(0.06, 6);
    expect(r.copia).toBeCloseTo(0.06, 6);
  });
  it('con descuento propio en una línea, el general va sobre lo que queda', () => {
    const r = g([{ qty: 1, unit_cost: 1000, discount_pct: 20 }, { qty: 1, unit_cost: 1000 }], { discount_amount: 90 });
    expect(r.general).toBeCloseTo(0.05, 6); // 5% de 1,800
    expect(r.copia).toBeNull();
  });
  it('si el monto del pie es la suma de los descuentos de las líneas, ya está contado', () => {
    const r = g([{ qty: 1, unit_cost: 5000, discount_pct: 10 }, { qty: 1, unit_cost: 2000, discount_pct: 15 }, { qty: 1, unit_cost: 3000 }], { discount_amount: 800 });
    expect(r.general).toBe(0);
  });
  it('sin monto, monto sin sentido o una fila sin precio: no inventa descuento', () => {
    expect(g(FILAS, { discount_amount: 0 }).general).toBe(0);
    expect(g(FILAS, {}).general).toBe(0);
    expect(g(FILAS, { discount_amount: 9000 }).general).toBe(0);
    expect(g([], { discount_amount: 10 }).general).toBe(0);
    expect(g([...FILAS.slice(0, 6), { qty: 5, unit_cost: 0 }], { discount_amount: 544.36 }).general).toBe(0);
  });
});
