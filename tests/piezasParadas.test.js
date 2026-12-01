import { describe, expect, it } from 'vitest';
import { consejoParada, porMover, textoParadas, totalParado } from '../src/lib/piezasParadas.js';

describe('piezas paradas', () => {
  it('aconseja según costo y precio de la que se vende', () => {
    expect(consejoParada({ precio: 1950, costo: 1475, hermana_precio: 2235 })).toBe('Ofrécela primero');
    expect(consejoParada({ precio: 1330, costo: 1003, hermana_precio: 2235 })).toContain('economía');
    expect(consejoParada({ precio: 230, costo: 150, hermana_precio: 1100 })).toContain('economía');
    expect(consejoParada({ precio: 1050, costo: 1000, minimo: 1100, hermana_precio: 1200 })).toContain('no se deja vender');
    expect(consejoParada({ precio: 1500, costo: 1000, minimo: 1100, hermana_precio: 1020 })).toContain('calidad');
    expect(consejoParada({ precio: 100, costo: 50, hermana_precio: 0 })).toContain('no tiene precio');
    expect(porMover([{ id: 1, solo_por_encargo: true }, { id: 2 }])).toEqual([{ id: 2 }]);
    expect(consejoParada({ precio: 3127, costo: 2579, hermana_precio: 2235 })).toContain('véndela por calidad');
    expect(consejoParada({ precio: 255, costo: 60, hermana_precio: 85 })).toContain('bajar hasta 85');
    expect(consejoParada({ precio: 750, costo: 800, hermana_precio: 900 })).toContain('no se deja vender');
    expect(consejoParada({ precio: 750, costo: 0, hermana_precio: 900 })).toContain('Falta el costo');
  });
  it('total y texto', () => {
    expect(totalParado([{ valor: '10.5' }, { valor: 2 }, {}])).toBe(12.5);
    expect(totalParado(null)).toBe(0);
    expect(textoParadas([{ codigo: 'A1', descripcion: 'GOMA ', existencia: '3', precio: 1950, hermana_codigo: 'B2' }])).toBe('A1 — GOMA — hay 3 — RD$ 1,950 (en vez de B2)');
  });
});
