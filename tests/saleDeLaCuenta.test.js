// El caso real: PS-000020, TERUEL, 28/08/2026.
// US$4,650.66 en efectivo a tasa 58.90 = RD$273,923.87, sacados de la
// CAJA CHICA — Dólares. La caja no se movió.

import { describe, it, expect } from 'vitest';
import {
  DOLARES_EN_MANO, abonoDeFactura, formaEnPantalla, formasParaGuardar, montoQueSaleDeLaCuenta, salidaParaLaCuenta, hayQuePreguntarCuenta,
} from '../src/lib/saleDeLaCuenta';

const USD = { moneda: 'USD', banco: 'CAJA CHICA', alias: 'Dólares' };
const DOP = { moneda: 'DOP', banco: 'CAJA CHICA', alias: 'Pesos' };

const efectivo = (monto) => [{ id: 1, forma: 'Efectivo', monto }];
const transfer = (monto) => [{ id: 1, forma: 'Transferencia', monto }];

describe('el efectivo en pesos no toca cuentas', () => {
  it('no le resta nada a una cuenta en pesos', () => {
    // El cierre de caja ya se lo resta. Contarlo aqui seria dos veces.
    expect(montoQueSaleDeLaCuenta(efectivo(273923.87), DOP)).toBe(0);
  });

  it('sin cuenta elegida, no sale nada de ningun lado', () => {
    expect(montoQueSaleDeLaCuenta(transfer(5000), null)).toBe(0);
  });
});

describe('el efectivo en dolares SI toca la caja de dolares', () => {
  it('PS-000020 tenia que bajar la caja en US$4,650.66', () => {
    const formas = efectivo(273923.87);
    expect(montoQueSaleDeLaCuenta(formas, USD)).toBe(273923.87);
    const { monto, faltaTasa } = salidaParaLaCuenta(formas, USD, 58.9);
    expect(faltaTasa).toBe(false);
    expect(monto).toBeCloseTo(4650.66, 2);
  });

  it('sin tasa no se mueve nada, y se avisa', () => {
    // Restarle pesos a una caja en dolares le deja el saldo inventado.
    const r = salidaParaLaCuenta(efectivo(273923.87), USD, 0);
    expect(r).toEqual({ monto: 0, faltaTasa: true });
  });
});

describe('la transferencia sale de la cuenta siempre', () => {
  it('en pesos, tal cual', () => {
    expect(salidaParaLaCuenta(transfer(150000), DOP, 0)).toEqual({ monto: 150000, faltaTasa: false });
  });

  it('en dolares, convertida (PS-000019: US$5,000 a 59.10)', () => {
    const { monto } = salidaParaLaCuenta(transfer(295500), USD, 59.1);
    expect(monto).toBeCloseTo(5000, 2);
  });
});

describe('un pago mixto reparte bien', () => {
  it('de una cuenta en pesos solo sale la transferencia', () => {
    const formas = [
      { forma: 'Transferencia', monto: 100000 },
      { forma: 'Efectivo', monto: 50000 },
    ];
    expect(montoQueSaleDeLaCuenta(formas, DOP)).toBe(100000);
  });

  it('de una cuenta en dolares tambien sale solo la transferencia: el efectivo es de la gaveta', () => {
    const formas = [
      { forma: 'Transferencia', monto: 100000 },
      { forma: 'Efectivo', monto: 50000 },
    ];
    expect(montoQueSaleDeLaCuenta(formas, USD)).toBe(100000);
  });
});

describe('cuando hay que preguntar de que cuenta salio', () => {
  it('con transferencia, siempre', () => {
    expect(hayQuePreguntarCuenta(transfer(1), false)).toBe(true);
  });

  it('con efectivo en pesos, no se pregunta', () => {
    expect(hayQuePreguntarCuenta(efectivo(1), false)).toBe(false);
  });

  it('con efectivo y dolares de por medio, si', () => {
    expect(hayQuePreguntarCuenta(efectivo(1), true)).toBe(true);
  });
});

// (30/11/2026) El cierre en pesos restaba también el efectivo en dólares.
describe('dólares en mano', () => {
  const mixto = [{ forma: 'Transferencia', monto: 1 }, { forma: 'Efectivo', monto: 2 }];
  it('se marca solo si salió de una cuenta en divisa', () => {
    expect(formasParaGuardar(efectivo(5), USD)[0].forma).toBe(DOLARES_EN_MANO);
    expect(formasParaGuardar(mixto, USD)).toEqual(mixto);
    expect(formasParaGuardar(mixto, DOP)).toEqual(mixto);
    expect(formasParaGuardar(efectivo(5), null)).toEqual(efectivo(5));
  });
  it('corregir a la caja en pesos lo devuelve a Efectivo', () => {
    expect(formasParaGuardar([{ forma: DOLARES_EN_MANO, monto: 1 }], null)[0].forma).toBe('Efectivo');
    expect(formaEnPantalla(DOLARES_EN_MANO)).toBe('Efectivo');
  });
  it('ni el cierre ni la caja del día lo ven, y la caja en dólares sí baja', () => {
    expect(DOLARES_EN_MANO.toLowerCase()).not.toContain('efectivo');
    expect(salidaParaLaCuenta([{ forma: DOLARES_EN_MANO, monto: 6000 }], USD, 60)).toEqual({ monto: 100, faltaTasa: false });
  });
});

// (30/11/2026) El panel principal pagaba facturas en US$ solo en pesos.
describe('abonoDeFactura (panel principal)', () => {
  const gato = { moneda: 'USD', pendiente_usd: 946.42 };
  it('pagarla completa cierra los dólares exactos', () => {
    expect(abonoDeFactura(gato, 57069.13, 60.3)).toEqual({ monto: 57069.13, usd: 946.42, tasa: 60.3, faltaTasa: false });
  });
  it('un abono baja los dólares que alcanza, y los pesos cuadran con ellos', () => {
    const r = abonoDeFactura(gato, 20000, 60.3);
    expect(r.usd).toBe(331.67);
    expect(r.monto).toBe(19999.7);
  });
  it('sin tasa no se paga; nunca abona más de lo que se debe', () => {
    expect(abonoDeFactura(gato, 1000, 0).faltaTasa).toBe(true);
    expect(abonoDeFactura(gato, 99999999, 60.3).usd).toBe(946.42);
  });
  it('en pesos no cambia nada', () => {
    expect(abonoDeFactura({ moneda: 'DOP', pendiente_usd: null }, 1500.5, 60)).toEqual({ monto: 1500.5, usd: null, tasa: null, faltaTasa: false });
  });
});
