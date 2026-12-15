import { describe, it, expect } from 'vitest';
import { reintentarVacio, varianteBusqueda, preguntaSimple } from '../supabase/functions/_shared/variantesHermes.mjs';

describe('varianteBusqueda', () => {
  it('recupera cable de cloche sin mezclar manecillas, marcas ni cilindradas', async () => {
    const piezas = ['CABLE CLUTCH APACHE 180 VINI', 'CABLE CLUTCH APACHE 180/160 TVS',
      'MANECILLA CLUTCH RTR APACHE 180 VINI', 'PLATO CLUTCH APACHE 180/SPORT 100']
      .map(descripcion => ({ descripcion }));
    const buscar = texto => reintentarVacio({ piezas: [] }, texto, async () => ({ piezas }));
    expect((await buscar('cable cloche Apache 180 Vini')).piezas).toEqual([piezas[0]]);
    expect((await buscar('cable cloche Apache 200')).piezas).toEqual([]);
    expect((await buscar('cable cloche Apache 180 rojo')).piezas).toEqual([]);
  });
  it('sustituye sinónimo y conserva modelo, posición y color', () => {
    expect(varianteBusqueda('Mofle CG150 trasero negro')).toBe('silenciador CG150 trasero negro');
  });
  it('cloche con año', () => {
    expect(varianteBusqueda('cloche XR 2020')).toBe('clutch XR 2020');
    expect(varianteBusqueda('embrague Apache')).toBe('clutch Apache');
    expect(varianteBusqueda('clochi 90')).toBe('clutch 90');
  });
  it('conserva puntuación y demás palabras', () => {
    expect(varianteBusqueda('guardalodo, delantero rojo')).toBe('guardafango, delantero rojo');
  });
  it('no confunde farol ni manecilla', () => {
    expect(varianteBusqueda('farol delantero')).toBeNull();
    expect(varianteBusqueda('manecilla izquierda')).toBeNull();
  });
  it('nunca pierde términos', () => {
    const r = varianteBusqueda('pito moto azul 125');
    expect(r.split(' ')).toHaveLength(4);
  });
  it('sin sinónimo devuelve null', () => {
    expect(varianteBusqueda('cadena reforzada')).toBeNull();
  });
  it('limita longitud y entradas inválidas', () => {
    expect(varianteBusqueda('mofle ' + 'x'.repeat(200))).toBeNull();
    expect(varianteBusqueda('')).toBeNull();
    expect(varianteBusqueda(null)).toBeNull();
  });
});

describe('preguntaSimple', () => {
  it.each([
    '¿De qué pieza se trata?',
    '¿Qué moto es esa?',
    '¿Cuál es el modelo de la foto?',
    '¿qué repuesto aparece en la foto?'
  ])('acepta %s', (q) => expect(preguntaSimple(q)).toBe(true));

  it.each([
    'La pieza es un farol.',
    '¿Qué pieza cuesta RD$500?',
    '¿De qué pieza se trata? Vale 900',
    '¿Cuánto vale la moto?',
    'Qué pieza es',
    '¿Qué pieza es la mejor para su moto y cuándo llega?',
    ''
  ])('rechaza %s', (q) => expect(preguntaSimple(q)).toBe(false));

  it('rechaza no cadenas', () => {
    expect(preguntaSimple(undefined)).toBe(false);
  });
});

it('no acepta coincidencias por moto sin la pieza buscada', async () => {
  const vacio = { piezas: [] };
  const datos = await reintentarVacio(vacio, 'clutch AX100', async texto => {
    expect(texto).toBe('cloche AX100');
    return { piezas: [{descripcion:'FARO AX100'}, {descripcion:'DISCO CLOCHE AX125'}, {descripcion:'DISCO CLOCHE AX100'}] };
  });
  expect(datos.piezas).toEqual([{descripcion:'DISCO CLOCHE AX100'}]);
  expect(await reintentarVacio(vacio, 'clutch', async () => { throw Error('red'); })).toBe(vacio);
  let llamadas = 0;
  for (const x of [datos, {error:'fallo', piezas:[]}, {}])
    expect(await reintentarVacio(x, 'clutch', () => llamadas++)).toBe(x);
  expect(llamadas).toBe(0);
});
