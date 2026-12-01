import { describe, expect, it } from 'vitest';
import { idsParaComplementos, lineaACambiar, motivoComplemento } from '../src/lib/complementosVenta.js';

describe('También se lleva', () => {
  it('sin repetir, la fila amarilla de último, sin servicios ni vacíos', () => {
    const items = [{ producto_id: 'a' }, { producto_id: 'b' }, { producto_id: 'a' }, { producto_id: 's', naturaleza: 'servicio' }, { producto_id: null }];
    expect(idsParaComplementos(items, { producto_id: 'b' })).toEqual(['a', 'b']);
    expect(idsParaComplementos(items, null)).toEqual(['b', 'a']);
    expect(idsParaComplementos(null, undefined)).toEqual([]);
  });
  it('qué línea se cambia', () => {
    const a = { id: 'a', producto_id: 'a', cantidad: 3 };
    expect(lineaACambiar([a], null, null, 'a')).toEqual({ tipo: 'linea', item: a });
    expect(lineaACambiar([], a, null, 'a')).toEqual({ tipo: 'fila', item: a });
    expect(lineaACambiar([a], a, null, 'a')).toBe(null); // está en las dos
    expect(lineaACambiar([a], null, 0, 'a')).toBe(null); // corrigiendo una línea
    expect(lineaACambiar([{ ...a, id: 'a-nota-1' }], null, null, 'a')).toBe(null);
    expect(lineaACambiar([a], null, null, 'b')).toBe(null);
  });
  it('dice por qué', () => {
    expect(motivoComplemento({ origen: 'historial', veces: 8, de: 23, con_codigo: '009026' })).toBe('8 de 23 facturas con 009026 también la llevaron');
    expect(motivoComplemento({ origen: 'regla', confirmar_moto: true, con_codigo: 'A' })).toContain('de qué moto');
    expect(motivoComplemento({ origen: 'regla', misma_moto: true, con_codigo: 'A' })).toBe('Va con A (misma moto)');
    expect(motivoComplemento({ origen: 'regla', misma_moto: false, con_codigo: 'A' })).toBe('Va con A');
    expect(motivoComplemento({ origen: 'fijo', con_codigo: 'A' })).toContain('a mano');
  });
});
