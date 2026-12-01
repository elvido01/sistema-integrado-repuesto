import { describe, expect, it } from 'vitest';
import { fechaFacturaLeida, fechaTrasLeer, revisarFechaCompra } from '../src/lib/fechaFacturaLeida.js';

const hoy = new Date(2026, 10, 30, 16, 47); // 30/11/2026
const dia = (r) => r.usar && `${r.usar.getDate()}/${r.usar.getMonth() + 1}/${r.usar.getFullYear()}`;

describe('fecha leída de la factura: máximo 7 días atrás', () => {
  it('hoy y hasta 7 días se ponen solas', () => {
    expect(dia(fechaFacturaLeida('2026-11-30', hoy))).toBe('30/11/2026');
    expect(dia(fechaFacturaLeida('2026-11-27', hoy))).toBe('27/11/2026');
    expect(dia(fechaFacturaLeida('2026-11-23', hoy))).toBe('23/11/2026'); // 7 justos
    expect(dia(fechaFacturaLeida('2026-11-30T00:00:00', new Date(2026, 10, 30, 0, 1)))).toBe('30/11/2026');
  });
  it('más de 7 días, futura o mal leída: a mano', () => {
    expect(fechaFacturaLeida('2026-11-22', hoy)).toEqual({ manual: true, motivo: 'La factura dice 22/11/2026, hace 8 días' });
    expect(fechaFacturaLeida('2020-11-27', hoy).motivo).toContain('27/11/2020'); // Rudo Motors FA3-073352
    expect(fechaFacturaLeida('2026-12-01', hoy).motivo).toContain('todavía no ha llegado');
    for (const x of ['2026-13-40', '2026-02-30', '27/11/2026', 'ayer']) expect(fechaFacturaLeida(x, hoy).manual).toBe(true);
  });
  it('sin fecha leída: a mano', () => {
    for (const x of [null, undefined, '', '  ']) expect(fechaFacturaLeida(x, hoy)).toMatchObject({ manual: true, sinLeer: true });
  });
  it('no toca lo que puso una persona', () => {
    const actual = new Date(2026, 10, 15, 12);
    const base = { hoy, actual, editando: false, escrita: false, deFoto: false, motivoAnterior: null };
    expect(fechaTrasLeer({ ...base, leida: '2026-11-29' }).fecha.getDate()).toBe(29);
    expect(fechaTrasLeer({ ...base, leida: '2020-11-27' })).toMatchObject({ fecha: null });
    expect(fechaTrasLeer({ ...base, leida: '' })).toEqual({ fecha: null, motivo: 'No se leyó la fecha en la foto' });
    for (const k of ['editando', 'escrita']) {
      expect(fechaTrasLeer({ ...base, [k]: true, leida: '2026-11-29' })).toEqual({ fecha: actual, motivo: 'La foto dice 29/11/2026' });
      expect(fechaTrasLeer({ ...base, [k]: true, leida: '2020-11-27' }).fecha).toBe(actual);
      expect(fechaTrasLeer({ ...base, [k]: true, leida: '2026-11-15' })).toEqual({ fecha: actual, motivo: null });
      expect(fechaTrasLeer({ ...base, [k]: true, leida: '' })).toEqual({ fecha: actual, motivo: null });
    }
    // segunda página sin fecha
    expect(fechaTrasLeer({ ...base, deFoto: true, leida: '' }).fecha).toBe(actual);
    expect(fechaTrasLeer({ ...base, actual: null, motivoAnterior: 'La factura dice X', leida: '' })).toMatchObject({ fecha: null, motivo: 'La factura dice X' });
  });
  it('la que se graba', () => {
    expect(revisarFechaCompra(null, hoy).error).toBeTruthy();
    expect(revisarFechaCompra(new Date('x'), hoy).error).toBeTruthy();
    expect(revisarFechaCompra(new Date(1926, 10, 27), hoy).error).toContain('año completo');
    expect(revisarFechaCompra(new Date(2026, 11, 5), hoy).confirmar).toContain('no ha llegado');
    expect(revisarFechaCompra(new Date(2020, 10, 27), hoy).confirmar).toContain('más de un año');
    expect(revisarFechaCompra(new Date(2026, 8, 1), hoy)).toEqual({});
    expect(revisarFechaCompra(hoy, hoy)).toEqual({});
  });
  it('cruza de año', () => {
    expect(dia(fechaFacturaLeida('2026-12-28', new Date(2027, 0, 3)))).toBe('28/12/2026');
  });
});
