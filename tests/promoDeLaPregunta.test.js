import { describe, it, expect } from 'vitest';
import { promoDeLaPregunta, promosNombradas, casiIgual, familia } from '../supabase/functions/_shared/promoDeLaPregunta.mjs';

const PROMOS = [
  { producto_id: 'P1', codigo: 'JK122021', descripcion: 'AMORTIGUADOR TRASERO PLATINA 125 BAJAJ' },
  { producto_id: 'P2', codigo: 'BD1', descripcion: 'BANDA DELANTERA PLATINA 125 BAJAJ ORG' },
  { producto_id: 'P3', codigo: 'MT7', descripcion: 'ACEITE MOTUL 7100 4T 10W-40' },
];

describe('promoDeLaPregunta', () => {
  it('la familia es la primera palabra con sentido', () => {
    expect(familia('BANDA DELANTERA PLATINA')).toBe('banda');
    expect(familia('4T ACEITE')).toBe('aceite');
  });

  it('empareja por el tipo de pieza que nombra el cliente, con o sin plural', () => {
    expect(promoDeLaPregunta({ promos: PROMOS, texto: 'precio de la banda?' })?.producto_id).toBe('P2');
    expect(promoDeLaPregunta({ promos: PROMOS, texto: 'tienen amortiguadores' })?.producto_id).toBe('P1');
  });

  it('"platina" o "bajaj" solos no emparejan: están en casi todas', () => {
    expect(promoDeLaPregunta({ promos: PROMOS, texto: 'tienes piezas de platina 125 bajaj?' })).toBeNull();
  });

  it('manda lo que Hermes consultó de verdad, por id o por código', () => {
    expect(promoDeLaPregunta({ promos: PROMOS, texto: 'y el lubricante?', piezas: [{ codigo: 'mt7' }] })?.producto_id).toBe('P3');
    expect(promoDeLaPregunta({ promos: PROMOS, texto: 'x', piezas: [{ id: 'P1' }] })?.producto_id).toBe('P1');
  });

  it('sin promociones o sin coincidencia, null', () => {
    expect(promoDeLaPregunta({ promos: [], texto: 'banda' })).toBeNull();
    expect(promoDeLaPregunta({ promos: PROMOS, texto: 'tienen goma 90/90?' })).toBeNull();
  });
});

describe('promos mal escritas (03/12/2026: "las manecillas con los gachos")', () => {
  const MAN = [
    { producto_id: 'G', descripcion: 'GANCHO BASE MANECILLA/F1 XPRESS PLATEADO PC RACING' },
    { producto_id: 'M', descripcion: 'MANECILLA/F1 XPRESS RACING PLATEADO' },
  ];
  it('una letra de menos, o s por c, todavía es la pieza', () => {
    // (11/12/2026) «manecillas CON LOS gachos» pide el gancho: la manecilla sola no cuenta.
    expect(promosNombradas({ promos: MAN, texto: 'Sobre las manecillas con los gachos' }).map((p) => p.producto_id)).toEqual(['G']);
    expect(promoDeLaPregunta({ promos: MAN, texto: 'tiene gachos?' })?.producto_id).toBe('G');
    expect(promoDeLaPregunta({ promos: MAN, texto: 'las manesillas' })?.producto_id).toBe('M');
  });
  it('una letra cualquiera cambiada no: "manda" no es "banda"', () => {
    expect(casiIgual('manda', 'banda')).toBe(false);
    expect(promoDeLaPregunta({ promos: PROMOS, texto: 'me lo manda?' })).toBeNull();
    expect(casiIgual('gacho', 'gancho')).toBe(true);
    expect(casiIgual('bando', 'banda')).toBe(false);
  });
});
