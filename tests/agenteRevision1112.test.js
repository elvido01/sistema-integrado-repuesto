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

describe('revisión del código (11/12): lo que encontró la segunda mirada', () => {
  it('la moto que dijo HOY el cliente gana a la de otros días', () => {
    expect(piezaGenerica('necesito una cosa de ese motor', 'tengo una navi', '', 'Motos que ha nombrado: Platina 125')).toMatch(/para la Navi/);
    expect(piezaGenerica('necesito una cosa de ese motor', '', '', 'Motos que ha nombrado: Platina 125')).toMatch(/para la Platina/);
  });
  it('«me dio el número» no es la moto Dio', () => {
    expect(piezaGenerica('necesito una cosa de ese motor', 'el mecánico me dio el número')).toMatch(/de qué moto es/);
  });
  it('«tienes la pieza?» habla de la que ya se nombró', () => {
    expect(piezaGenerica('tienes la pieza?', 'careta de la platina 125')).toBeNull();
  });
  it('cable, manecilla o disco de freno no son «el cloche»', () => {
    const texto = 'Tengo:\n1. CABLE CLOCHE PLATINA a RD$ 150\n2. MANECILLA CLOCHE BAJAJ a RD$ 200\n3. DISCO FRENO a RD$ 200';
    expect(sinRelleno(texto, 'discos de cloche platina', busco('disco cloche platina'))).toMatch(/Ahora no tengo cloche/);
  });
  it('buscar «disco freno» no cuenta como haber buscado el cloche', () => {
    const texto = 'Tengo:\n1. DISCO FRENO PLATINA a RD$ 200';
    expect(sinRelleno(texto, 'cloche de la platina', busco('disco freno platina'))).toMatch(/te confirmo/i);
  });
  it('piezas_por_moto con ese tipo también cuenta como búsqueda', () => {
    const usadas = [{ herramienta: 'buscar_piezas', argumentos: { texto: 'platina' }, piezas: [{ descripcion: 'X' }] },
      { herramienta: 'piezas_por_moto', argumentos: { moto: 'platina', tipo: 'cloche' }, piezas: [] }];
    expect(sinRelleno('Tengo:\n1. CARETA a RD$ 1,000', 'cloche de la platina', usadas)).toMatch(/Ahora no tengo cloche/);
  });
});

// Examen del 11/12 (30/32): los dos casos que fallaron.
import { promosNombradas } from '../supabase/functions/_shared/promoDeLaPregunta.mjs';

describe('examen 11/12', () => {
  it('Tauro 150 BZ es una moto: no se pregunta cuál', () => {
    expect(faltaModelo('Tiene en millero digital tablero, Tauro 150 BZ')).toBeNull();
    expect(faltaModelo('tienes el millero de la bz plus')).toBeNull();
    expect(faltaModelo('tienes millero?')).toMatch(/de qu[eé] moto/i);
  });
  it('«manecillas con los gachos»: no es la promoción de la manecilla', () => {
    const manecilla = { descripcion: 'MANECILLA FRENO PLATINA 125 BAJAJ ORIGINAL', precio: 325 };
    const gancho = { descripcion: 'GANCHO BASE MANECILLA/F1 XPRESS PLATEADO PC RACING', precio: 996 };
    expect(promosNombradas({ promos: [manecilla], texto: 'Sobre las manecillas con los gachos' })).toEqual([]);
    // (12/12/2026) Pidió el conjunto: el gancho suelto tampoco es «las manecillas con los gachos».
    expect(promosNombradas({ promos: [manecilla, gancho], texto: 'Sobre las manecillas con los gachos' })).toEqual([]);
    // si aclara que busca solo el gancho, esa sí
    expect(promosNombradas({ promos: [manecilla, gancho], texto: 'Sobre las manecillas con los gachos\nsolo el gancho' })).toEqual([gancho]);
    // sin «con los», la manecilla sigue siendo la promoción
    expect(promosNombradas({ promos: [manecilla], texto: 'precio de la manecilla' })).toEqual([manecilla]);
    // el gancho también depende de la moto: se pregunta (no se ofrece la manecilla)
    expect(faltaModelo('Sobre las manecillas con los gachos')).toMatch(/de qu[eé] moto/i);
    expect(faltaModelo('quiero una manecilla')).toMatch(/de qu[eé] moto/i);
  });
});

describe('examen 11/12: «con los» sin pasarse', () => {
  const banda = { descripcion: 'BANDA FRENO PLATINA 100' };
  it('envío, garantía o ayuda no son otra pieza', () => {
    expect(faltaModelo('Buenas, me ayuda con la bateria?')).toMatch(/de qu[eé] moto/i);
    expect(faltaModelo('cuanto la goma con el envio')).toMatch(/medida/i);
    expect(faltaModelo('una bateria que venga con la garantia')).toMatch(/de qu[eé] moto/i);
    expect(promosNombradas({ promos: [banda], texto: 'cuanto la banda con el envio?' })).toEqual([banda]);
  });
  it('frase por frase: la banda sola sigue siendo la promoción', () => {
    expect(promosNombradas({ promos: [banda], texto: 'la banda con los tornillos. y la banda sola?' })).toEqual([banda]);
  });
  it('variantes del examen', () => {
    const manecilla = { descripcion: 'MANECILLA FRENO PLATINA 125 BAJAJ ORIGINAL' };
    expect(promosNombradas({ promos: [manecilla], texto: 'Sobre las manecillas f1 con los gachos' })).toEqual([]);
    expect(promosNombradas({ promos: [manecilla], texto: 'la manecilla delantera de freno con los gachos' })).toEqual([]);
    // (12/12/2026) un mensaje por línea, del viejo al nuevo: manda el MÁS RECIENTE
    expect(promosNombradas({ promos: [manecilla], texto: ['y la manecilla sola', 'Sobre las manecillas con los gachos'].join('\n') })).toEqual([]);
    expect(promosNombradas({ promos: [manecilla], texto: ['Sobre las manecillas con los gachos', 'y la manecilla sola'].join('\n') })).toEqual([manecilla]);
    // ITBIS, flete, la marca o un número no son otra pieza
    for (const t of ['cuanto la manecilla con el itbis', 'la manecilla con el flete', 'la manecilla con la honda', 'la manecilla con los 1500']) {
      expect(promosNombradas({ promos: [manecilla], texto: t })).toEqual([manecilla]);
    }
  });
});

describe('examen 11/12: solo una pieza después del «con»', () => {
  const banda = { descripcion: 'BANDA FRENO PLATINA 100' };
  const manecilla = { descripcion: 'MANECILLA FRENO PLATINA 125 BAJAJ ORIGINAL' };
  it('mensajero, mecánico, pago o una moto no son otra pieza', () => {
    for (const t of ['mandame la banda con el mensajero', 'la banda con el mecanico', 'cuanto la banda con el pago por transferencia', 'la banda con la boxer']) {
      expect(promosNombradas({ promos: [banda], texto: t })).toEqual([banda]);
    }
  });
  it('«y» parte la frase; un segundo «con» no tapa la pieza', () => {
    expect(promosNombradas({ promos: [manecilla], texto: 'la manecilla con los gachos y la manecilla sola' })).toEqual([manecilla]);
    expect(promosNombradas({ promos: [manecilla], texto: 'la manecilla con el envio con los gachos' })).toEqual([]);
  });
  it('«con los gachos» en otro mensaje sigue al anterior; sin artículo o con «unos» también', () => {
    expect(promosNombradas({ promos: [manecilla], texto: 'las manecillas\ncon los gachos' })).toEqual([]);
    expect(promosNombradas({ promos: [manecilla], texto: 'la manecilla con unos ganchos' })).toEqual([]);
    expect(promosNombradas({ promos: [manecilla], texto: 'la manecilla con ganchos' })).toEqual([]);
  });
});
