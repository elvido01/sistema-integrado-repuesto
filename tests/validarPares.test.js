import { describe, it, expect } from 'vitest';
import { validarPares } from '../scripts/examen-hermes/validarPares.mjs';

const M = ['modelo-a', 'modelo-b'];
const base = () => [
  { i: 0, b: 0, ms: 12.5, llamadas: [{ model: 'modelo-a' }] },
  { i: 0, b: 1, ms: 30, llamadas: [{ model: 'modelo-b-2026-01-15' }, { model: 'modelo-b' }] }
];
const con = (k, v) => { const d = base(); d[1][k] = v; return d; };

describe('validarPares', () => {
  it('acepta datos válidos', () => {
    expect(validarPares(base(), 1, M)).toBe(true);
  });
  it('admite dos casos completos en distinto orden', () => {
    const dos = base().map(r => ({ ...r, i: 1 }));
    expect(validarPares([...dos.reverse(), ...base()], 2, M)).toBe(true);
    expect(() => validarPares([...base(), ...base()], 2, M)).toThrow();
  });
  it('rechaza cantidad incorrecta', () => {
    expect(() => validarPares(base(), 3, M)).toThrow();
    expect(() => validarPares(base().slice(0, 1), 1, M)).toThrow();
  });
  it('rechaza i duplicado, fuera de rango o no entero', () => {
    expect(() => validarPares(con('b', 0), 1, M)).toThrow();
    expect(() => validarPares(con('i', 2), 1, M)).toThrow();
    expect(() => validarPares(con('i', 0.5), 1, M)).toThrow();
  });
  it('rechaza b inválido', () => {
    expect(() => validarPares(con('b', 2), 1, M)).toThrow();
    expect(() => validarPares(con('b', '1'), 1, M)).toThrow();
  });
  it('rechaza ms no finito o no positivo', () => {
    for (const v of [0, -1, NaN, Infinity, '5']) expect(() => validarPares(con('ms', v), 1, M)).toThrow();
  });
  it('rechaza llamadas vacías o ausentes', () => {
    expect(() => validarPares(con('llamadas', []), 1, M)).toThrow();
    expect(() => validarPares(con('llamadas', null), 1, M)).toThrow();
  });
  it('rechaza modelo incorrecto o sufijo mal formado', () => {
    expect(() => validarPares(con('llamadas', [{ model: 'modelo-a' }]), 1, M)).toThrow();
    expect(() => validarPares(con('llamadas', [{ model: 'modelo-b-2026-1-15' }]), 1, M)).toThrow();
    expect(() => validarPares(con('llamadas', [{ model: 'modelo-bx' }]), 1, M)).toThrow();
    expect(() => validarPares(con('llamadas', [null]), 1, M)).toThrow();
  });
  it('rechaza modelos inválidos', () => {
    expect(() => validarPares(base(), 1, ['x', 'x'])).toThrow();
    expect(() => validarPares(base(), 1, ['x'])).toThrow();
  });
});
