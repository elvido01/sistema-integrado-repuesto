import { describe, it, expect } from 'vitest';
import { ideaSinGuion, avanceSemana, META_VIDEOS_SEMANA } from '../src/lib/videoSinGuion.js';

describe('ideaSinGuion', () => {
  it('pregunta con la moto de la ficha', () => {
    expect(ideaSinGuion('MANECILLA FRENO DELANTERO PLATINA', ['BAJAJ PLATINA']))
      .toBe('¿Esta manecilla le sirve a tu Bajaj Platina? Mira…');
  });
  it('plural y sin modelos', () => {
    expect(ideaSinGuion('GOMAS DE ESTRIBO', [])).toMatch(/^¿Estas gomas le sirven a tu moto\? Mira…$/);
  });
  it('sin nombre que sirva → null', () => {
    expect(ideaSinGuion('')).toBeNull();
  });
});

describe('avanceSemana', () => {
  it('cuenta hacia la meta', () => {
    expect(avanceSemana(0)).toEqual({ hechos: 0, meta: META_VIDEOS_SEMANA, falta: 2, listo: false });
    expect(avanceSemana(2).listo).toBe(true);
    expect(avanceSemana(null).hechos).toBe(0);
  });
});

describe('nombre de la moto', () => {
  it('siglas cortas en mayúsculas', () => {
    expect(ideaSinGuion('CADENA 428H', ['HONDA CG 150'])).toBe('¿Esta cadena le sirve a tu Honda CG 150? Mira…');
  });
});
