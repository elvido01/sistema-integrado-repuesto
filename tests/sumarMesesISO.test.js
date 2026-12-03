import { describe, it, expect } from 'vitest';
import { sumarMesesISO } from '@/lib/dateUtils';
import { calcAmortizacion } from '@/components/financiera/amortizacion';

describe('sumarMesesISO (sin desbordar, como Postgres)', () => {
  it('día que no existe → último del mes', () => {
    expect(sumarMesesISO('2026-10-29', 4)).toBe('2027-02-28'); // pagaré MdS 029017
    expect(sumarMesesISO('2027-01-31', 1)).toBe('2027-02-28');
    expect(sumarMesesISO('2028-01-31', 1)).toBe('2028-02-29'); // bisiesto
    expect(sumarMesesISO('2027-03-31', 1)).toBe('2027-04-30');
  });
  it('desde la original, no encadenado: 31/01 + 2 = 31/03', () => {
    expect(sumarMesesISO('2027-01-31', 2)).toBe('2027-03-31');
  });
  it('cruza el año y deja igual los días normales', () => {
    expect(sumarMesesISO('2026-11-15', 3)).toBe('2027-02-15');
    expect(sumarMesesISO('2026-12-05', 0)).toBe('2026-12-05');
  });
  it('fecha vacía o mala → ""', () => {
    expect(sumarMesesISO('', 1)).toBe('');
    expect(sumarMesesISO(null, 1)).toBe('');
    expect(sumarMesesISO('abc', 1)).toBe('');
    expect(sumarMesesISO('2026-01-31', 'x')).toBe('');
  });
  it('años cortos (mientras se teclea) no saltan a 19xx', () => {
    expect(sumarMesesISO('0020-01-31', 1)).toBe('0020-02-29');
    expect(sumarMesesISO('0202-01-31', 1)).toBe('0202-02-28');
  });
});

describe('vista previa de préstamos = la RPC calc_amortizacion', () => {
  const base = { monto: 30000, tasa: 5, plazo: 3, frecuencia: 'mensual', fechaPrimera: '2027-01-31' };
  it('mensual desde el 31: 31/01, 28/02, 31/03', () => {
    const c = calcAmortizacion({ ...base, metodo: 'simple' });
    expect(c.map((x) => x.fecha_vencimiento)).toEqual(['2027-01-31', '2027-02-28', '2027-03-31']);
  });
  it('a vencimiento: fecha_primera + plazo meses (como la RPC)', () => {
    const c = calcAmortizacion({ ...base, metodo: 'vencimiento' });
    expect(c).toHaveLength(1);
    expect(c[0].fecha_vencimiento).toBe('2027-04-30');
  });
  it('a vencimiento diario: + plazo días', () => {
    const c = calcAmortizacion({ ...base, metodo: 'vencimiento', frecuencia: 'diario', fechaPrimera: '2027-01-30' });
    expect(c[0].fecha_vencimiento).toBe('2027-02-02');
  });
});
