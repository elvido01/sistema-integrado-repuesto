// Videos IA (12/12/2026): guion por fragmentos, tiempos, huella de la voz,
// selección automática, la función videos-ia y el sonido.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  numeroEnLetras, paraLaVoz, conArticulo, nombreComercial, guionInicial, unirGuion, tiemposDelGuion, tramoEn,
  huellaNarracion, normalizarPoligonos, aPixeles, poligonoValido, centroDe, elegirAutomatico, textoParaRedes,
  VOZ_PREDETERMINADA, disenoDe, renglones, FORMATOS,
} from '../src/lib/videosIA.js';
import { unirGuion as unirServidor, huellaNarracion as huellaServidor, VOZ_PREDETERMINADA as VOZ_SERVIDOR } from '../supabase/functions/videos-ia/comun.js';
import { mezclar as mezclarNavegador, poligonosDeMascara } from '../src/lib/videosIA.js';
import { mezclar } from '../scripts/videosIA/motor.mjs';

const PRUSS = JSON.parse(readFileSync(new URL('../src/lib/videosIAPruss.json', import.meta.url), 'utf8'));
const TEXTO_PROTOTIPO = '¿Tienes una Loncin Pruss doscientos? En Repuestos Morla tenemos el portafarol para tu moto, el farol delantero, los covers de manecillas y los protectores del tanque de gasolina. ¡Escríbenos y pide el tuyo en Repuestos Morla!';
const NOMBRES = ['Portafarol', 'Farol delantero', 'Covers de manecillas', 'Protectores del tanque de gasolina'];
const guionPruss = () => guionInicial({ moto: 'Loncin Pruss 200', empresa: 'REPUESTOS MORLA SRL', escenas: NOMBRES.map((nombre) => ({ nombre })) });

describe('números y nombres para la voz', () => {
  it('dice los números como se pronuncian', () => {
    expect(numeroEnLetras(200)).toBe('doscientos');
    expect(numeroEnLetras(125)).toBe('ciento veinticinco');
    expect(numeroEnLetras(100)).toBe('cien');
    expect(numeroEnLetras(21)).toBe('veintiuno');
    expect(numeroEnLetras(1500)).toBe('mil quinientos');
    expect(numeroEnLetras(21000)).toBe('veintiun mil');
    expect(paraLaVoz('Pruss 200')).toBe('Pruss doscientos');
    expect(paraLaVoz('CG125')).toBe('CG ciento veinticinco');
  });
  it('pone el artículo que va', () => {
    expect(conArticulo('Farol delantero')).toBe('el farol delantero');
    expect(conArticulo('Covers de manecillas')).toBe('los covers de manecillas');
    expect(conArticulo('Bomba de freno')).toBe('la bomba de freno');
    expect(conArticulo('Gomas')).toBe('las gomas');
  });
  it('quita SRL del nombre de la empresa', () => {
    expect(nombreComercial('REPUESTOS MORLA SRL')).toBe('Repuestos Morla');
  });
});

describe('guion por fragmentos', () => {
  it('el guion de arranque es EXACTAMENTE el que grabó el prototipo', () => {
    expect(unirGuion(guionPruss()).texto).toBe(TEXTO_PROTOTIPO);
  });
  it('sabe dónde empieza cada pieza', () => {
    const u = unirGuion(guionPruss());
    expect(u.texto.slice(...u.piezas[0])).toBe('el portafarol para tu moto');
    expect(u.texto.slice(...u.piezas[3])).toBe('los protectores del tanque de gasolina');
    expect(u.texto.slice(...u.cierre)).toBe('¡Escríbenos y pide el tuyo en Repuestos Morla!');
  });
  it('una sola pieza no lleva «y»', () => {
    expect(unirGuion({ intro: 'Hola', piezas: ['el farol'], cierre: 'Fin' }).texto).toBe('Hola el farol. Fin');
  });
  it('con una palabra repetida igual cae en su pieza (no se buscan palabras)', () => {
    const g = { intro: '¿Farol? Tenemos', piezas: ['el farol', 'otro farol'], cierre: '' };
    const u = unirGuion(g);
    expect(u.texto.slice(...u.piezas[1])).toBe('otro farol');
  });
});

describe('tiempos', () => {
  const al = JSON.parse(readFileSync(new URL('./fixtures/videosIA-tiempos-pruss.json', import.meta.url), 'utf8'));
  it('con las marcas de ElevenLabs cada pieza entra cuando la voz la nombra', () => {
    const t = tiemposDelGuion(guionPruss(), { alineacion: al, duracion: 16.625 });
    expect(t.piezas.map(([a]) => a)).toEqual([4.621, 6.618, 8.069, 9.938]);
    expect(t.cierre[0]).toBeCloseTo(12.713, 3);
    expect(tramoEn(7, t)).toMatchObject({ tipo: 'pieza', k: 1 });
    expect(tramoEn(1, t).tipo).toBe('intro');
    expect(tramoEn(14, t).tipo).toBe('cierre');
  });
  it('los ajustes a mano mueven la pieza sin volver a grabar', () => {
    const t = tiemposDelGuion(guionPruss(), { alineacion: al, duracion: 16.625, ajustes: [0, -0.3] });
    expect(t.piezas[1][0]).toBeCloseTo(6.318, 3);
    expect(t.piezas[0][1]).toBeCloseTo(6.318, 3);
  });
  it('nunca hacia atrás aunque el ajuste lo pida', () => {
    const t = tiemposDelGuion(guionPruss(), { alineacion: al, duracion: 16.625, ajustes: [0, -5] });
    expect(t.piezas[1][0]).toBeGreaterThan(t.piezas[0][0]);
  });
  it('sin marcas reparte por largo del texto', () => {
    const t = tiemposDelGuion(guionPruss(), { alineacion: null, duracion: 20 });
    expect(t.piezas[0][0]).toBeGreaterThan(0);
    expect(t.piezas[3][1]).toBeLessThanOrEqual(20);
  });
});

describe('huella de la voz (reutilizar sin pagar)', () => {
  it('mismo texto y misma voz = misma huella', () => {
    expect(huellaNarracion('hola', VOZ_PREDETERMINADA)).toBe(huellaNarracion(' hola ', { ...VOZ_PREDETERMINADA }));
  });
  it('otro texto, otra voz u otra velocidad = otra huella', () => {
    const h = huellaNarracion('hola', VOZ_PREDETERMINADA);
    expect(huellaNarracion('hola!', VOZ_PREDETERMINADA)).not.toBe(h);
    expect(huellaNarracion('hola', { ...VOZ_PREDETERMINADA, voz_id: 'otra' })).not.toBe(h);
    expect(huellaNarracion('hola', { ...VOZ_PREDETERMINADA, speed: 1.05 })).not.toBe(h);
  });
});

describe('coordenadas', () => {
  it('se guardan de 0 a 1 y vuelven a píxeles a cualquier tamaño', () => {
    const n = normalizarPoligonos([[[0, 0], [773, 0], [386.5, 645]]], 773, 645);
    expect(n).toEqual([[[0, 0], [1, 0], [0.5, 1]]]);
    expect(aPixeles(n, 1546, 1290)[0][2]).toEqual([773, 1290]);
  });
  it('un polígono de menos de 3 puntos o sin área no vale', () => {
    expect(poligonoValido([[0, 0], [1, 1]])).toBe(false);
    expect(poligonoValido([[0, 0], [0.5, 0.5], [1, 1]])).toBe(false);
    expect(poligonoValido([[0, 0], [1, 0], [0, 1]])).toBe(true);
  });
  it('las 4 piezas de la Pruss vienen válidas y con su punto', () => {
    expect(PRUSS.zonas).toHaveLength(4);
    PRUSS.zonas.forEach((z) => {
      z.poligonos.forEach((p) => expect(poligonoValido(p)).toBe(true));
      expect(z.punto.every((v) => v >= 0 && v <= 1)).toBe(true);
    });
    expect(centroDe(PRUSS.zonas[0].poligonos).every((v) => v > 0 && v < 1)).toBe(true);
  });
  it('las sugerencias de la Pruss son códigos, no vínculos', () => {
    expect(PRUSS.sugerencias.Portafarol).toEqual(['341430596-0041']);
    expect(PRUSS.nota).toMatch(/NO se vinculan solas/);
  });
});

describe('selección automática', () => {
  const c = (zona_id, desc, extra = {}) => ({ zona_id, producto_id: desc, descripcion: desc, existencia: 2, imagen_url: 'x', vendidos_30d: 0, ...extra });
  it('nunca elige agotados ni sin foto', () => {
    const r = elegirAutomatico([c('a', 'A', { existencia: 0, vendidos_30d: 99 }), c('b', 'B', { imagen_url: null, vendidos_30d: 50 }), c('c', 'C')]);
    expect(r.map((x) => x.descripcion)).toEqual(['C']);
  });
  it('una pieza por zona, por el criterio pedido', () => {
    const r = elegirAutomatico([c('a', 'A1', { vendidos_30d: 5 }), c('a', 'A2', { vendidos_30d: 9 }), c('b', 'B', { vendidos_30d: 1 })], { cantidad: 5 });
    expect(r.map((x) => x.descripcion)).toEqual(['A2', 'B']);
    const s = elegirAutomatico([c('a', 'A', { existencia: 3 }), c('b', 'B', { existencia: 40 })], { criterio: 'alto_inventario', cantidad: 1 });
    expect(s[0].descripcion).toBe('B');
  });
});

describe('texto para el Paso 3', () => {
  it('con varias piezas no pone precios (el Paso 3 los compara con UNA pieza)', () => {
    const t = textoParaRedes({ moto: 'Loncin Pruss 200', empresa: 'REPUESTOS MORLA SRL', escenas: [{ nombre: 'Farol', precio: 2310 }, { nombre: 'Careta', precio: 658 }], whatsapp: '809', conPrecio: true });
    expect(t).not.toMatch(/RD\$/);
    expect(t).toMatch(/• Farol/);
    expect(t).toMatch(/Repuestos Morla/);
  });
  it('con una pieza y precios, el precio de esa pieza', () => {
    expect(textoParaRedes({ moto: 'X', empresa: 'E', escenas: [{ nombre: 'Farol', precio: 2310 }], conPrecio: true })).toMatch(/RD\$2,310/);
  });
});

describe('la función videos-ia y la pantalla dicen lo mismo', () => {
  const guiones = () => [
    guionPruss(),
    { intro: '', piezas: ['el farol'], cierre: '' },
    { intro: '  Hola   amigo ', piezas: ['uno', ' dos ', 'tres'], cierre: 'Chao.' },
  ];
  it('el texto que se graba es el mismo', () => {
    for (const g of guiones()) expect(unirServidor(g)).toEqual(unirGuion(g));
  });
  it('la huella es la misma (si no, se pagaría la voz dos veces)', () => {
    for (const g of guiones()) {
      const t = unirGuion(g).texto;
      expect(huellaServidor(t, VOZ_PREDETERMINADA)).toBe(huellaNarracion(t, VOZ_PREDETERMINADA));
      expect(huellaServidor(t, { ...VOZ_PREDETERMINADA, speed: 1.05 })).toBe(huellaNarracion(t, { ...VOZ_PREDETERMINADA, speed: 1.05 }));
    }
  });
  it('la voz predeterminada es la misma', () => { expect(VOZ_SERVIDOR).toEqual(VOZ_PREDETERMINADA); });
});

describe('plantilla', () => {
  it('los tres formatos tienen su tamaño', () => {
    expect(disenoDe('vertical')).toMatchObject({ W: 1080, H: 1920 });
    expect(disenoDe('cuadrado')).toMatchObject({ W: 1080, H: 1080 });
    expect(disenoDe('horizontal')).toMatchObject({ W: 1920, H: 1080 });
    expect(Object.keys(FORMATOS)).toEqual(['vertical', 'cuadrado', 'horizontal']);
  });
  it('los nombres largos se cortan en palabras enteras', () => {
    expect(renglones('Protectores del tanque de gasolina', 14, 3)).toEqual(['Protectores', 'del tanque de', 'gasolina']);
    expect(renglones('uno dos tres cuatro cinco seis siete ocho', 8, 2)).toHaveLength(2);
  });
  it('la música va por debajo de la voz', () => {
    const voz = new Float32Array(24000).fill(0.5);
    const s = mezclar(voz, 48000, { musica: true, efectos: false });
    const finVoz = Math.max(...Array.from(s.slice(30000, 48000)).map(Math.abs));
    expect(Math.abs(s[100])).toBeGreaterThan(0.7);
    expect(finVoz).toBeLessThan(0.2);
  });
  it('en el navegador (44.1 kHz) el sonido dura lo mismo y los efectos caen en su segundo', () => {
    const voz = new Float32Array(44100);
    const s = mezclarNavegador(voz, 88200, { tasa: 44100, musica: false, efectos: true, entradas: [1] });
    expect(s).toHaveLength(88200);
    expect(Math.max(...Array.from(s.slice(0, 44000)).map(Math.abs))).toBe(0);
    expect(Math.max(...Array.from(s.slice(44100, 44400)).map(Math.abs))).toBeGreaterThan(0.01);
  });
});

describe('poligonosDeMascara (detección → zona)', () => {
  const area = (P) => Math.abs(P.reduce((s, [x, y], i) => { const [x2, y2] = P[(i + 1) % P.length]; return s + x * y2 - x2 * y; }, 0)) / 2;
  const mascara = (w, h, dentro) => { const a = new Uint8Array(w * h); for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) a[y * w + x] = dentro(x, y) ? 255 : 0; return a; };

  it('una elipse queda como un polígono con su área, dentro de la caja', () => {
    const w = 100, h = 60;
    const alfa = mascara(w, h, (x, y) => ((x - 50) / 45) ** 2 + ((y - 30) / 27) ** 2 <= 1);
    const P = poligonosDeMascara({ alfa, w, h, box_2d: [200, 100, 500, 600] });
    expect(P).toHaveLength(1);
    expect(P[0].length).toBeGreaterThanOrEqual(3);
    expect(P[0].length).toBeLessThanOrEqual(40);
    for (const [x, y] of P[0]) { expect(x).toBeGreaterThanOrEqual(0.1); expect(x).toBeLessThanOrEqual(0.6); expect(y).toBeGreaterThanOrEqual(0.2); expect(y).toBeLessThanOrEqual(0.5); }
    const esperada = Math.PI * (45 / w * 0.5) * (27 / h * 0.3);
    expect(Math.abs(area(P[0]) - esperada) / esperada).toBeLessThan(0.12);
  });

  it('dos manchas grandes salen como dos zonas; la mota chiquita se descarta', () => {
    const w = 80, h = 40;
    const alfa = mascara(w, h, (x, y) => (x >= 5 && x < 30 && y >= 5 && y < 35) || (x >= 45 && x < 75 && y >= 5 && y < 35) || (x >= 37 && x < 39 && y >= 1 && y < 3));
    const P = poligonosDeMascara({ alfa, w, h, box_2d: [0, 0, 1000, 1000] });
    expect(P).toHaveLength(2);
  });

  it('sin máscara o vacía devuelve el rectángulo de la caja', () => {
    const caja = [100, 200, 300, 400];
    const rect = [[[0.2, 0.1], [0.4, 0.1], [0.4, 0.3], [0.2, 0.3]]];
    expect(poligonosDeMascara({ alfa: null, w: 0, h: 0, box_2d: caja })).toEqual(rect);
    expect(poligonosDeMascara({ alfa: new Uint8Array(100), w: 10, h: 10, box_2d: caja })).toEqual(rect);
  });
});

describe('nombrePieza (nombre corto desde el catálogo)', () => {
  it('quita marca, modelo, medidas y relleno; expande abreviaturas', async () => {
    const { nombrePieza } = await import('../src/lib/videosIA.js');
    expect(nombrePieza('CIGUENAL STRYKER125/HLX125/HLX150 TVS 125')).toBe('Ciguenal');
    expect(nombrePieza('GUARDALODO DELT STRAYKER 125 ROJO TVS')).toBe('Guardalodo delantero');
    expect(nombrePieza('KIT DISCO CLUTCH FIBRA TVS 125/100 ORIGINAL')).toBe('Kit disco clutch');
    expect(nombrePieza('AMORTIGUADOR TRASERO TVS 125 UNIDAD')).toBe('Amortiguador trasero');
    expect(nombrePieza('PORTAFAROL LONCIN PRUSS 200', ['Loncin', 'Pruss'])).toBe('Portafarol');
    expect(nombrePieza('FOCO XYZ 200', ['xyz'])).toBe('Foco');
    expect(nombrePieza('')).toBe('');
  });
});

describe('alojamiento (piezas internas → la tapa donde viven)', () => {
  it('clutch a la tapa del clutch, pistón al cilindro; lo de fuera no', async () => {
    const { alojamiento } = await import('../supabase/functions/videos-ia/detectar.js');
    expect(alojamiento('Kit disco clutch', 'KIT DISCO CLUTCH FIBRA TVS 125')).toMatch(/CLUTCH COVER/);
    expect(alojamiento('Pianito', 'PIANITO STRAYKER MARGARITA')).toMatch(/CLUTCH COVER/);
    expect(alojamiento('Piston y anilla')).toMatch(/CYLINDER/);
    expect(alojamiento('Ciguenal')).toMatch(/CRANKCASE/);
    expect(alojamiento('Guardalodo delantero', 'GUARDALODO DELT STRAYKER')).toBeNull();
    expect(alojamiento('Aro trasero')).toBeNull();
  });
});
