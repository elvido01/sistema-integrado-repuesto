import { describe, it, expect } from 'vitest';
import { precioDeVenta, firmaDelBorrador, partirMensaje } from '../src/lib/cotizacionChat.js';
import { explicarFalloEnvio } from '../supabase/functions/_shared/whatsappCloud.mjs';

describe('cotización desde el chat', () => {
  it('usa el precio de la presentación, no el atrasado', () => {
    expect(precioDeVenta({ precio: 2809, presentaciones: [{ precio1: 1 }, { afecta_ft: true, precio1: '3111.10' }] })).toBe(3111.1);
    expect(precioDeVenta({ precio: 500, presentaciones: [] })).toBe(500);
    expect(precioDeVenta({ precio: 500, presentaciones: [{ precio1: 0 }] })).toBe(500);
  });
  it('reconoce el mismo borrador aunque cambie el orden, y nota un cambio de cantidad', () => {
    const a = { producto_id: 'a', cantidad: 1, precio_unitario: 10 };
    const b = { producto_id: 'b', cantidad: 2, precio_unitario: 20 };
    expect(firmaDelBorrador([a, b])).toBe(firmaDelBorrador([b, a]));
    expect(firmaDelBorrador([a, b])).not.toBe(firmaDelBorrador([a, { ...b, cantidad: 3 }]));
  });
  it('parte sin perder artículos ni pasar del límite', () => {
    const lineas = Array.from({ length: 200 }, (_, i) => `${i + 1}. PIEZA DE PRUEBA NUMERO ${i + 1}`);
    const partes = partirMensaje(lineas.join('\n'));
    expect(partes.length).toBeGreaterThan(1);
    expect(partes.every(p => p.length <= 3500)).toBe(true);
    expect(partes.join('\n')).toBe(lineas.join('\n'));
    expect(partirMensaje('hola')).toEqual(['hola']);
  });
  it('explica los fallos de Zernio', () => {
    expect(explicarFalloEnvio('ventana_24h_whatsapp')).toMatch(/24 horas/);
    expect(explicarFalloEnvio('zernio_whatsapp')).toBeTruthy();
  });
});
