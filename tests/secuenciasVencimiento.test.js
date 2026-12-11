// Vencimiento por rango e-NCF (11/12/2026): la «Fecha Vencimiento» de la
// autorización se pide al cargar el rango; E32 y E34 no la llevan (N/A).
import { describe, it, expect } from 'vitest';
import {
  llevaVencimiento, fechaDgii, problemaFechaSecuencia, fechaSecuenciaRara, diasParaVencerRango,
} from '../src/lib/ecfSecuencias.js';

const hoy = new Date(2026, 11, 11); // 11/12/2026

describe('llevaVencimiento', () => {
  it('E32 y E34 no; el resto sí', () => {
    expect(llevaVencimiento('32')).toBe(false);
    expect(llevaVencimiento('34')).toBe(false);
    for (const t of ['31', '33', '41', '43', '44', '45', '46', '47']) expect(llevaVencimiento(t)).toBe(true);
  });
});

describe('problemaFechaSecuencia', () => {
  it('es obligatoria en E31 y E33', () => {
    expect(problemaFechaSecuencia('31', '', hoy)).toMatch(/Falta la fecha/);
    expect(problemaFechaSecuencia('33', '', hoy)).toMatch(/E33/);
  });
  it('E32 y E34 pasan sin fecha', () => {
    expect(problemaFechaSecuencia('32', '', hoy)).toBeNull();
    expect(problemaFechaSecuencia('34', '', hoy)).toBeNull();
  });
  it('la de VILLAPOLONIA sirve', () => {
    expect(problemaFechaSecuencia('31', '2027-12-31', hoy)).toBeNull();
  });
  it('hoy todavía sirve; ayer no', () => {
    expect(problemaFechaSecuencia('31', '2026-12-11', hoy)).toBeNull();
    expect(problemaFechaSecuencia('31', '2026-12-10', hoy)).toMatch(/ya pasó/);
  });
  it('fecha imposible o muy lejos', () => {
    expect(problemaFechaSecuencia('31', '2027-02-31', hoy)).toMatch(/no es válida/);
    expect(problemaFechaSecuencia('31', '2031-12-31', hoy)).toMatch(/muy lejos/);
    // igual que la base: hoy + 3 años día por día
    expect(problemaFechaSecuencia('31', '2029-12-11', hoy)).toBeNull();
    expect(problemaFechaSecuencia('31', '2029-12-31', hoy)).toMatch(/muy lejos/);
  });
});

describe('fechaSecuenciaRara', () => {
  it('31-12 del año que viene es lo normal', () => {
    expect(fechaSecuenciaRara('2027-12-31', hoy)).toBe(false);
  });
  it('31-12 de este año: raro en diciembre (Oscar Aristy), normal en enero', () => {
    expect(fechaSecuenciaRara('2026-12-31', hoy)).toBe(true);
    expect(fechaSecuenciaRara('2027-12-31', new Date(2027, 0, 5))).toBe(false);
  });
  it('2028 (el error de BRIMAR) o un día que no es 31-12 se confirma', () => {
    expect(fechaSecuenciaRara('2028-12-31', hoy)).toBe(true);
    expect(fechaSecuenciaRara('2027-11-30', hoy)).toBe(true);
  });
});

describe('fechaDgii', () => {
  it('de la base al formato de la DGII', () => {
    expect(fechaDgii('2027-12-31')).toBe('31-12-2027');
    expect(fechaDgii(null)).toBe('');
  });
});

describe('diasParaVencerRango', () => {
  it('cuenta los días; negativo si venció', () => {
    expect(diasParaVencerRango('2026-12-31', hoy)).toBe(20);
    expect(diasParaVencerRango('2026-12-11', hoy)).toBe(0);
    expect(diasParaVencerRango('2026-12-10', hoy)).toBe(-1);
    expect(diasParaVencerRango(null, hoy)).toBeNull();
  });
});
