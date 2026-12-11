// Revisión del agente con los chats reales del 05 al 11/12/2026.
import { describe, expect, it } from 'vitest';
import {
  faltaModelo, piezaGenerica, respuestaUbicacion, sinRelleno, tipoPedido,
} from '../supabase/functions/_shared/agenteRespuesta.mjs';

const busco = (texto, piezas = [{ descripcion: 'ALGO' }]) => [{ herramienta: 'buscar_piezas', argumentos: { texto }, piezas }];

describe('ubicación: «Dónde está ubicado» sale con la respuesta fija', () => {
  const dir = 'Av. Duarte, esq. Baldemiro Rijo, Higüey';
  it('ubicado / ubicada', () => {
    expect(respuestaUbicacion('Dónde está ubicado', dir, '')?.tipo).toBe('ubicacion');
    expect(respuestaUbicacion('Donde esta ubicada la tienda?', dir, '')?.tipo).toBe('ubicacion');
  });
  it('lo que ya salía sigue saliendo', () => {
    expect(respuestaUbicacion('Donde estan ubicados', dir, '')?.tipo).toBe('ubicacion');
  });
});

describe('cloche: cliché y en cualquier parte de la descripción', () => {
  it('«discos de cliché» es el cloche', () => {
    expect(tipoPedido('Y los dicos de cliché originales')?.k).toBe('cloche');
  });
  it('CENTRO CLOCHE y KIT DISCO CLUTCH cuentan: no dice «no tengo cloche»', () => {
    const texto = 'Tengo:\n1. KIT DISCO CLUTCH FIBRA TVS 125/100 ORIGINAL a RD$ 1,050\n2. CENTRO CLOCHE AX100 SUZUKI ORIGINAL a RD$ 525';
    const r = sinRelleno(texto, 'Y los dicos de cliché originales', busco('disco clutch'));
    expect(r).not.toMatch(/no tengo/i);
    expect(r).toMatch(/CENTRO CLOCHE/);
  });
});

describe('millero: contesta lo que preguntó, no lo de antes', () => {
  it('es una pieza que se reconoce', () => {
    expect(tipoPedido('Oye, dime cuánto cuesta el millero de Bajaj 2026')?.k).toBe('millero');
  });
  it('si la lista trae caretas y no buscó el millero, no dice que no hay: lo confirma una persona', () => {
    const texto = 'Para la Bajaj tengo:\n1. CARETA NEGRA AZUL PLATINA 125 BAJAJ a RD$ 1,658\n2. CARETA NEGRO/ROJO PLATINA CBS BAJAJ a RD$ 1,591';
    const r = sinRelleno(texto, 'dime cuánto cuesta el millero de bajaj 2026', busco('careta platina'));
    expect(r).toMatch(/te confirmo/i);
    expect(r).not.toMatch(/CARETA/);
  });
  it('si buscó el millero y solo hay caretas, ahí sí: no lo tengo, ¿te lo consigo?', () => {
    const texto = 'Tengo:\n1. CARETA NEGRA AZUL PLATINA 125 BAJAJ a RD$ 1,658';
    expect(sinRelleno(texto, 'el millero de la bajaj', busco('millero bajaj'))).toMatch(/Ahora no tengo millero.*consigo/i);
  });
  it('CABLE MILLERO es millero', () => {
    const texto = 'Tengo:\n1. CABLE MILLERO LX200 PRUSS a RD$ 163\n2. CARETA NEGRA a RD$ 1,658';
    expect(sinRelleno(texto, 'tienes millero?', busco('millero'))).toMatch(/CABLE MILLERO/);
  });
  it('sin moto, pregunta de qué moto es', () => {
    expect(faltaModelo('tienes millero?', '')).toMatch(/de qué moto es/i);
  });
});

describe('pieza genérica («cosa», «repuesto»): pregunta cuál, sin precios', () => {
  it('«necesito una cosa de ese motor» con la moto en la charla', () => {
    expect(piezaGenerica('necesito una cosa de ese motor', 'Cliente: es una TVS Star 125')).toMatch(/Qué pieza necesitas para la Tvs Star/);
  });
  it('«Vengo de su YouTube, ando buscando un repuesto para mi moto» (el nombre de la tienda no estorba)', () => {
    const r = piezaGenerica('Hola Repuestos Morla 👋 Vengo de su YouTube. Ando buscando un repuesto para mi moto.', '', 'REPUESTOS MORLA');
    expect(r).toMatch(/Qué pieza necesitas y de qué moto es/);
  });
  it('si nombra la pieza o la moto, no es genérica', () => {
    expect(piezaGenerica('necesito una careta', '')).toBeNull();
    expect(piezaGenerica('tienes repuestos para la navi', '')).toBeNull();
    expect(piezaGenerica('necesito la transmisión de la loncin', '')).toBeNull();
  });
  it('«esa pieza la tienes?» habla de algo ya nombrado', () => {
    expect(piezaGenerica('Esa pieza la tienes?', 'Cliente: careta de la platina')).toBeNull();
    expect(piezaGenerica('la pieza esa', '')).toBeNull();
  });
});
