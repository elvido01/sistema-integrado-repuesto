import { describe, it, expect } from 'vitest';
import {
  leerEstadoUrl, urlDeEstado, slugDeRuta, tipoDeIlustracion,
  agregarAlCarrito, cambiarCantidad, quitarDelCarrito, subtotal, unidades,
  itemsParaRevisar, carritoGuardado, aplicarRevision, mensajeSolicitud, urlWhatsApp, telefonoValido,
} from '@/lib/tiendaCatalogo';

const pieza = (o = {}) => ({ id: 'a', codigo: 'C1', descripcion: 'CABLE CLUTCH PRUSS', precio: 500, existencia: 3, slug: 'cable', ...o });

describe('estado en la URL (enlace para compartir)', () => {
  it('ida y vuelta con moto, agotados, búsqueda y tipo', () => {
    const e = { marca: 'loncin', moto: 'pruss-200', agotados: true, q: 'freno', tipo: 'bandas' };
    const url = urlDeEstado(e);
    expect(url).toBe('/tienda?marca=loncin&moto=pruss-200&agotados=1&q=freno&tipo=bandas');
    expect(leerEstadoUrl(url.split('?')[1])).toEqual(e);
  });
  it('sin filtros queda /tienda', () => expect(urlDeEstado({})).toBe('/tienda'));
  it('la moto necesita su marca', () => expect(urlDeEstado({ moto: 'pruss' })).toBe('/tienda'));
  it('slugs raros se descartan', () => {
    expect(leerEstadoUrl('marca=<script>&moto=PRUSS%20200')).toMatchObject({ marca: '', moto: '' });
  });
  it('ficha desde la ruta', () => {
    expect(slugDeRuta('/tienda/aceite-motul')).toBe('aceite-motul');
    expect(slugDeRuta('/tienda')).toBe('');
    expect(slugDeRuta('/tienda/')).toBe('');
  });
});

describe('dibujo por tipo de pieza (sin foto)', () => {
  const casos = [
    ['CADENA 428H-120L', null, 'cadena'],
    ['AMORTIGUADOR TRASERO LONCIN PRUSS', null, 'amortiguador'],
    ['MANECILLA CLUTCH STRYKER', null, 'manecilla'],
    ['BANDA FRENO TRASERA DT125', 'BANDA', 'freno'],
    ['CALIPER DELANTERO STRYKER125', 'CIGUEÑAL', 'freno'], // el tipo está mal: manda la descripción
    ['CATALINA DELANTERA PLATINA', 'GOMAS', 'catalina'],
    ['KIT CADENITA/TENSOR STRYKER 125', 'CADENITA DISTRIBUCION', 'motor'],
    ['ACEITE MOTUL 7100 4T 10W-40', 'ACEITE', 'aceite'],
    ['GOMA 2.50 x 18 RACING', 'GOMAS', 'goma'],
    ['CASCO RACING HAO', 'CASCO SEGURIDAD', 'casco'],
    ['JGO BOMBILLO LED MUELITA', 'BOMBILLO', 'bombillo'],
    ['CABLE DE CLUTCH', null, 'cable'],
    ['FILTRO DE AIRE', null, 'filtro'],
    ['ARO TRASERO TVS 125/APACHE160/RAIDER/HLX150 BANDA', 'ARO TRASERO', 'goma'],
    ['PIEZA RARA XYZ', 'COSAS', 'generico'],
    ['ABC', 'AMORTIGUADOR', 'amortiguador'], // sin pista en la descripción, el tipo
  ];
  for (const [descripcion, tipo_nombre, esperado] of casos) {
    it(`${descripcion} → ${esperado}`, () => expect(tipoDeIlustracion({ descripcion, tipo_nombre })).toBe(esperado));
  }
});

describe('carrito', () => {
  it('agrega, respeta la existencia y no deja agregar agotadas', () => {
    let c = [];
    ({ carrito: c } = agregarAlCarrito(c, pieza()));
    ({ carrito: c } = agregarAlCarrito(c, pieza()));
    ({ carrito: c } = agregarAlCarrito(c, pieza()));
    const r = agregarAlCarrito(c, pieza());
    expect(r.ok).toBe(false);
    expect(r.motivo).toBe('maximo');
    expect(c[0].cantidad).toBe(3);
    expect(agregarAlCarrito([], pieza({ existencia: 0 })).motivo).toBe('agotado');
  });
  it('dos piezas: subtotal, unidades, cambiar y quitar', () => {
    let c = agregarAlCarrito([], pieza()).carrito;
    c = agregarAlCarrito(c, pieza({ id: 'b', codigo: 'C2', precio: 125.5, existencia: 10 })).carrito;
    c = cambiarCantidad(c, 'b', 4);
    expect(unidades(c)).toBe(5);
    expect(subtotal(c)).toBe(1002);
    expect(cambiarCantidad(c, 'a', 50).find((l) => l.id === 'a').cantidad).toBe(3);
    expect(cambiarCantidad(c, 'a', 0).map((l) => l.id)).toEqual(['b']);
    expect(quitarDelCarrito(c, 'b').map((l) => l.id)).toEqual(['a']);
    expect(itemsParaRevisar(c)).toEqual([{ id: 'a', cantidad: 1, precio: 500 }, { id: 'b', cantidad: 4, precio: 125.5 }]);
  });
  it('lo guardado se lee sin fiarse', () => {
    expect(carritoGuardado('no es json')).toEqual([]);
    expect(carritoGuardado('{"a":1}')).toEqual([]);
    expect(carritoGuardado(JSON.stringify([{ id: 'a', cantidad: 2, precio: 5 }, { id: 3 }, { id: 'b', cantidad: 0 }]))).toHaveLength(1);
  });
});

describe('revisión del servidor antes de mandar', () => {
  const carrito = [
    { id: 'a', codigo: 'C1', descripcion: 'ACEITE', precio: 700, cantidad: 20, existencia: 20 },
    { id: 'b', codigo: 'C2', descripcion: 'COOLAN', precio: 385, cantidad: 1, existencia: 2 },
    { id: 'c', codigo: 'C3', descripcion: 'RETIRADA', precio: 10, cantidad: 1, existencia: 1 },
    { id: 'd', codigo: 'C4', descripcion: 'SE AGOTÓ', precio: 10, cantidad: 1, existencia: 1 },
  ];
  // Forma real de revisar_carrito_tienda (prueba en seco del 08/12/2026).
  const revision = { ok: true, hay_cambios: true, items: [
    { id: 'a', publicado: true, codigo: 'C1', descripcion: 'ACEITE', precio: 799.98, existencia: 14, cantidad: 20 },
    { id: 'b', publicado: true, codigo: 'C2', descripcion: 'COOLAN', precio: 385, existencia: 2, cantidad: 1 },
    { id: 'c', publicado: false, codigo: null, descripcion: null, precio: null, existencia: null },
    { id: 'd', publicado: true, codigo: 'C4', descripcion: 'SE AGOTÓ', precio: 10, existencia: 0 },
  ] };
  it('enseña cada cambio y deja el carrito con lo de hoy', () => {
    const { carrito: nuevo, cambios } = aplicarRevision(carrito, revision);
    expect(cambios.map((c) => `${c.id}:${c.tipo}`)).toEqual(['a:precio', 'a:cantidad', 'c:retirada', 'd:agotada']);
    expect(nuevo).toHaveLength(2);
    expect(nuevo[0]).toMatchObject({ id: 'a', precio: 799.98, cantidad: 14 });
    expect(nuevo[1]).toMatchObject({ id: 'b', precio: 385, cantidad: 1 });
  });
  it('sin cambios no hay nada que enseñar', () => {
    const { cambios } = aplicarRevision([carrito[1]], revision);
    expect(cambios).toEqual([]);
  });
});

describe('WhatsApp', () => {
  it('el mensaje dice que es una solicitud, sin compra ni reserva', () => {
    const t = mensajeSolicitud({ tienda: 'REPUESTOS MORLA', entrega: 'envio', carrito: [
      { descripcion: 'CABLE', codigo: 'C1', cantidad: 2, precio: 500 },
    ] });
    expect(t).toContain('solicitud de pedido');
    expect(t).toContain('Código: C1 · Cantidad: 2 · RD$ 500.00 c/u');
    expect(t).toContain('Subtotal: RD$ 1,000.00');
    expect(t).toContain('Envío a mi ciudad');
    expect(t).toMatch(/no confirma la compra ni separa/);
  });
  it('número de RD con el 1 delante', () => {
    expect(urlWhatsApp('809-555-0101', 'hola')).toBe('https://wa.me/18095550101?text=hola');
    expect(urlWhatsApp('', 'hola')).toBe('');
  });
  it('teléfono del aviso', () => {
    expect(telefonoValido('(809) 555-0101')).toBe(true);
    expect(telefonoValido('1 829 555 0101')).toBe(true);
    expect(telefonoValido('555-0101')).toBe(false);
    expect(telefonoValido('305 555 0101')).toBe(false);
  });
});

import { enlaceInventado, HERRAMIENTAS_CLIENTE } from '../supabase/functions/_shared/agenteRespuesta.mjs';

describe('agente: enlaces solo de enlace_tienda', () => {
  const herramientas = [{ herramienta: 'enlace_tienda', argumentos: { moto: 'stryker 125' }, ok: true,
    enlace: 'https://repuestosmorla.com/tienda?marca=tvs&moto=stryker-125',
    piezas: [{ codigo: '004295', enlace: 'https://repuestosmorla.com/tienda/aro-trasero-004295', precio: 9573.18, disponible: true }] }];
  it('el enlace que devolvió la herramienta pasa', () => {
    expect(enlaceInventado('Mira las piezas de tu Stryker 125: https://repuestosmorla.com/tienda?marca=tvs&moto=stryker-125.', herramientas)).toBeNull();
    expect(enlaceInventado('La ficha: repuestosmorla.com/tienda/aro-trasero-004295', herramientas)).toBeNull();
  });
  it('un enlace inventado o cambiado no pasa', () => {
    expect(enlaceInventado('Aquí: https://repuestosmorla.com/tienda?marca=tvs&moto=stryker', herramientas)).toMatch(/moto=stryker$/);
    expect(enlaceInventado('https://repuestosmorla.com/tienda/cable-clutch', [])).toBeTruthy();
    expect(enlaceInventado('www.otratienda.com', herramientas)).toBeTruthy();
  });
  it('sin enlaces no molesta (ni con "Sr." o precios)', () => {
    expect(enlaceInventado('Sí, la tenemos a RD$ 1,400.00. Gracias Sr.Juan', herramientas)).toBeNull();
  });
  it('enlace_tienda está entre las herramientas del cliente', () => expect(HERRAMIENTAS_CLIENTE.has('enlace_tienda')).toBe(true));
});
