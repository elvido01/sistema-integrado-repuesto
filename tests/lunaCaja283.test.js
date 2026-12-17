// Luna 2.8.3-A: lo que el cajero escribe en el único campo y el resumen
// Cotizado / En esta venta / Pendiente (solo pantalla; la base decide).
import { describe, it, expect } from 'vitest';
import { criterioDeTexto, resumenCantidades } from '../src/lib/lunaCaja.js';

describe('criterioDeTexto (formatos dominicanos)', () => {
  const tel = ['8095550100', '809-555-0100', '(809) 555-0100', '+1 809 555 0100', '1-809-555-0100', '001 809 555 0100',
    '829.555.0177', '+1 (849) 555-0188', '18095550100', '0018095550100'];
  for (const t of tel) it(`«${t}» es teléfono`, () => expect(criterioDeTexto(t)).toEqual({ telefono: t }));
  it('4 a 7 dígitos son últimos dígitos (solo candidatos)', () => {
    expect(criterioDeTexto('0100')).toEqual({ ultimos: '0100' });
    expect(criterioDeTexto('555-0100')).toEqual({ ultimos: '5550100' });
  });
  it('código corto con letras', () => expect(criterioDeTexto('a1b2c3')).toEqual({ codigo: 'a1b2c3' }));
  it('un nombre NUNCA es criterio', () => {
    expect(criterioDeTexto('Juan Pérez')).toBeNull();
    expect(criterioDeTexto('Cliente chat')).toBeNull();
  });
  it('vacío o muy corto no busca', () => {
    expect(criterioDeTexto('')).toBeNull();
    expect(criterioDeTexto('12')).toBeNull();
  });
  it('un número de otro país no se toma como teléfono dominicano', () => {
    expect(criterioDeTexto('+1 305 555 0100')).toBeNull();
  });
});

describe('resumenCantidades', () => {
  const prods = [{ id: 'p1', descripcion: 'Kit arrastre CG 125', cotizada: 2, pendiente: 2 }];
  it('cotizado 2, en esta venta 1 → pendiente 1', () => {
    expect(resumenCantidades(prods, [{ producto_id: 'p1', cantidad: 1 }])).toEqual([
      { id: 'p1', descripcion: 'Kit arrastre CG 125', cotizada: 2, enVenta: 1, pendienteTras: 1 }]);
  });
  it('suma varias líneas de la misma pieza y no baja de 0', () => {
    expect(resumenCantidades(prods, [{ producto_id: 'p1', cantidad: 2 }, { producto_id: 'p1', cantidad: 3 }])[0].pendienteTras).toBe(0);
  });
  it('otra pieza en la venta no cuenta', () => {
    expect(resumenCantidades(prods, [{ producto_id: 'p9', cantidad: 4 }])[0].enVenta).toBe(0);
  });
  it('cantidad cotizada desconocida queda desconocida', () => {
    expect(resumenCantidades([{ id: 'p1', descripcion: 'X', cotizada: null, pendiente: null }], [{ producto_id: 'p1', cantidad: 1 }])[0].pendienteTras).toBeNull();
  });
  it('compra parcial anterior: usa lo que faltaba antes de esta venta', () => {
    expect(resumenCantidades([{ id: 'p1', descripcion: 'Cadena', cotizada: 4, comprada: 1, pendiente: 3 }], [{ producto_id: 'p1', cantidad: 1 }])[0].pendienteTras).toBe(2);
  });
});
