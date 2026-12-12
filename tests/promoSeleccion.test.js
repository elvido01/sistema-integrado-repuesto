// (12/12/2026) Selección de la promoción del agente (Repuestos Morla) con datos INVENTADOS.
// «Las manecillas» → «con los gachos»: la manecilla suelta en promoción salía en la búsqueda
// y se marcaba como la promoción; un mensaje viejo ganaba sobre la aclaración nueva.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import {
  elegirPromo, mensajesDelCliente, pedidoDelCliente, descartadaEnRespuesta, promoSirve,
} from '../supabase/functions/_shared/promoDeLaPregunta.mjs';
import { faltaModelo, motosDe } from '../supabase/functions/_shared/agenteRespuesta.mjs';
import { CASOS_EXAMEN, calificarCaso } from '../src/lib/agenteExamen.js';

const MAN = { producto_id: 'F-MAN', codigo: 'PRB-MAN-01', descripcion: 'MANECILLA FRENO XPRESS PRUEBA', precio: 3337 };
const GAN = { producto_id: 'F-GAN', codigo: 'PRB-GAN-01', descripcion: 'GANCHO BASE MANECILLA XPRESS PRUEBA', precio: 7773 };
const KIT = { producto_id: 'F-KIT', codigo: 'PRB-KIT-01', descripcion: 'MANECILLA CON GANCHO XPRESS JUEGO PRUEBA', precio: 9999 };
const ACEITE = { producto_id: 'F-ACE', codigo: 'PRB-ACE-01', descripcion: 'ACEITE 4T 20W50 PRUEBA', precio: 450 };

// Igual que hermes-sugerir: historial del cliente + lo que falta por contestar.
const elegir = ({ promos, historial = [], pregunta, piezas = [], respuesta = '' }) => elegirPromo({
  promos, piezas, respuesta,
  mensajes: mensajesDelCliente(historial.map((texto) => ({ quien: 'cliente', texto })), pregunta),
});

describe('lo que pide AHORA', () => {
  it('«Las manecillas» → «con los gachos»: la manecilla suelta no es la promoción (aunque salga en la búsqueda)', () => {
    const r = elegir({ promos: [MAN], historial: ['Las manecillas'], pregunta: 'con los gachos', piezas: [{ id: 'F-MAN' }] });
    expect(r.promo).toBeNull();
    expect(r.descartadas.map((d) => d.promo.codigo)).toEqual(['PRB-MAN-01']);
    expect(r.descartadas[0].motivo).toMatch(/pieza suelta/);
  });

  it('el borrador no la revive: nombrarla en la respuesta no la marca y se detecta', () => {
    const respuesta = 'Tengo la MANECILLA FRENO XPRESS PRUEBA a RD$ 3,337';
    const r = elegir({ promos: [MAN], historial: ['Las manecillas'], pregunta: 'con los gachos', respuesta });
    expect(r.promo).toBeNull();
    expect(descartadaEnRespuesta(r, respuesta)?.promo.codigo).toBe('PRB-MAN-01');
    // también por su tipo de pieza y su precio, sin la descripción entera
    expect(descartadaEnRespuesta(r, 'La manecilla te sale en RD$ 3,337')?.promo.codigo).toBe('PRB-MAN-01');
    expect(descartadaEnRespuesta(r, '¿De qué moto es? Dime la marca y el modelo')).toBeNull();
  });

  it('las dos en la búsqueda; confirma SOLO el gancho y la moto coincide: solo la del gancho', () => {
    const r = elegir({ promos: [MAN, GAN], historial: ['Las manecillas con los gachos'], pregunta: 'Solo el gancho, es para la Xpress', piezas: [{ id: 'F-MAN' }, { id: 'F-GAN' }] });
    expect(r.promo?.codigo).toBe('PRB-GAN-01');
    expect(r.descartadas.map((d) => d.promo.codigo)).toEqual(['PRB-MAN-01']);
  });

  it('el gancho de OTRA moto no sirve aunque lo confirme', () => {
    const r = elegir({ promos: [GAN], historial: [], pregunta: 'solo el gancho para la boxer', piezas: [{ id: 'F-GAN' }] });
    expect(r.promo).toBeNull();
    expect(r.descartadas[0].motivo).toMatch(/xpress.*boxer/);
  });

  it('pide el conjunto: las piezas sueltas en la búsqueda no lo hacen disponible', () => {
    const r = elegir({ promos: [MAN, GAN], pregunta: 'Las manecillas con los ganchos para Xpress', piezas: [{ id: 'F-MAN' }, { id: 'F-GAN' }] });
    expect(r.promo).toBeNull();
    expect(r.descartadas).toHaveLength(2);
    // un juego que de verdad trae las dos sí es el conjunto
    expect(elegir({ promos: [MAN, KIT], pregunta: 'Las manecillas con los ganchos para Xpress' }).promo?.codigo).toBe('PRB-KIT-01');
  });

  it('«Quiero la manecilla sola» → «No, con los ganchos»: manda la corrección', () => {
    const r = elegir({ promos: [MAN], historial: ['Quiero la manecilla sola'], pregunta: 'No, con los ganchos', piezas: [{ id: 'F-MAN' }] });
    expect(r.promo).toBeNull();
    expect(r.pedido.items).toEqual([{ pieza: 'manecilla', con: ['gancho'], sola: false }]);
    // y al revés: la última (la manecilla sola) es la que manda
    const r2 = elegir({ promos: [MAN], historial: ['las manecillas con los ganchos', 'No, la manecilla sola'], pregunta: 'es para xpress' });
    expect(r2.promo?.codigo).toBe('PRB-MAN-01');
  });

  it('«Quiero solo la manecilla para Xpress» con la referencia confirmada: sigue funcionando', () => {
    const r = elegir({ promos: [MAN], pregunta: 'Quiero solo la manecilla para Xpress', piezas: [{ id: 'F-MAN' }] });
    expect(r.promo?.codigo).toBe('PRB-MAN-01');
    expect(r.por).toBe('busqueda');
  });

  it('la moto hace falta y no se sabe: no se marca, se pide (sin compatibilidad, existencia ni precio)', () => {
    const r = elegir({ promos: [MAN], pregunta: 'Quiero la manecilla', piezas: [{ id: 'F-MAN' }] });
    expect(r.promo).toBeNull();
    expect(r.falta).toBe('modelo');
    const pregunta = faltaModelo('Quiero la manecilla');
    expect(pregunta).toMatch(/de qu[eé] moto/i);
    expect(pregunta).not.toMatch(/RD\$|xpress|tengo (?:la|una)|disponible/i);
    // el historial completa la moto en el mensaje siguiente
    expect(elegir({ promos: [MAN], historial: ['Quiero la manecilla'], pregunta: 'xpress' }).promo?.codigo).toBe('PRB-MAN-01');
  });

  it('una promoción sin moto en la descripción no pide moto', () => {
    expect(elegir({ promos: [ACEITE], pregunta: 'tienen aceite 20w50?' }).promo?.codigo).toBe('PRB-ACE-01');
  });

  it('pidió otra pieza: lo que trajo la búsqueda no basta', () => {
    const r = elegir({ promos: [MAN], pregunta: 'la banda de freno de la xpress', piezas: [{ id: 'F-MAN' }] });
    expect(r.promo).toBeNull();
    expect(r.descartadas[0].motivo).toMatch(/no es lo que pidi/);
  });

  it('Tauro 150 BZ es una moto (prueba existente)', () => {
    expect(faltaModelo('Tiene en millero digital tablero, Tauro 150 BZ')).toBeNull();
    expect(motosDe('Tauro 150 BZ')).toContain('tauro');
  });
});

describe('revisión de código (12/12)', () => {
  it('pasa a otra pieza (que no está en promoción): la promoción vieja no se hereda', () => {
    const r = elegir({ promos: [MAN], historial: ['La manecilla para xpress'], pregunta: 'Y el amortiguador trasero?' });
    expect(r.promo).toBeNull();
    // una que no está en ninguna lista tampoco hereda
    const r2 = elegir({ promos: [MAN], historial: ['La manecilla para xpress'], pregunta: '¿tienen el sticker grande?', piezas: [{ id: 'F-MAN' }] });
    expect(r2.promo).toBeNull();
    expect(r2.pedido.otra).toBe('sticker');
    // pero «¿cuánto?» o «para la xpress» siguen con la manecilla
    expect(elegir({ promos: [MAN], historial: ['La manecilla para xpress'], pregunta: '¿cuánto?' }).promo?.codigo).toBe('PRB-MAN-01');
  });

  it('«no tengo los gachos» con el gancho en promoción: queda como relacionada aunque no sirva', () => {
    const r = elegir({ promos: [MAN, GAN], pregunta: 'Sobre las manecillas con los gachos' });
    expect(r.promo).toBeNull();
    expect(r.relacionadas.map((p) => p.codigo)).toEqual(['PRB-MAN-01', 'PRB-GAN-01']);
  });

  it('«CG125/150» es de las dos motos', () => {
    expect(motosDe('BANDA FRENO CG125/150')).toEqual(['cg125', 'cg150']);
    const banda = { codigo: 'PRB-BAN', descripcion: 'BANDA FRENO CG125/150 PRUEBA' };
    expect(elegir({ promos: [banda], pregunta: 'banda de freno para cg 150' }).promo?.codigo).toBe('PRB-BAN');
  });

  it('«me dio», «la wave»: solo es moto con la/una/honda delante', () => {
    expect(motosDe('el mecánico me dio el número, cuánto es?')).toEqual([]);
    expect(motosDe('es para la dio')).toEqual(['dio']);
    expect(motosDe('honda wave 110')).toContain('wave');
    expect(elegir({ promos: [MAN], historial: ['La manecilla para xpress'], pregunta: 'el mecánico me dio el número, cuánto es?' }).promo?.codigo).toBe('PRB-MAN-01');
  });

  it('la moto dicha hace rato (o en la memoria) cuenta', () => {
    const h = ['es para la xpress', 'hola', 'buenas', 'ok', 'gracias'];
    expect(elegir({ promos: [MAN], historial: h, pregunta: 'la manecilla' }).promo?.codigo).toBe('PRB-MAN-01');
    expect(elegirPromo({ promos: [MAN], mensajes: ['la manecilla'], contexto: 'Moto: Xpress 150' }).promo?.codigo).toBe('PRB-MAN-01');
  });

  it('pidió la pieza SOLA: el juego de la misma familia no', () => {
    const r = elegir({ promos: [KIT], pregunta: 'solo la manecilla sola para xpress' });
    expect(r.promo).toBeNull();
    expect(r.descartadas[0].motivo).toMatch(/sola/);
    expect(elegir({ promos: [KIT, MAN], pregunta: 'solo la manecilla para xpress' }).promo?.codigo).toBe('PRB-MAN-01');
  });

  it('mensajes: la pregunta larga no repite ni desordena', () => {
    const h = ['p1', 'p2', 'p3', 'p4', 'p5'].map((texto) => ({ quien: 'cliente', texto }));
    expect(mensajesDelCliente(h, 'p1\np2\np3\np4\np5')).toEqual(['p1', 'p2', 'p3', 'p4', 'p5']);
    expect(mensajesDelCliente([{ quien: 'cliente', texto: 'x' }, ...h], 'p3\np4\np5')).toEqual(['x', 'p1', 'p2', 'p3', 'p4', 'p5']);
    // cortada a media línea por largo
    expect(mensajesDelCliente([{ quien: 'cliente', texto: 'la manecilla delantera' }, { quien: 'cliente', texto: 'xpress' }], 'delantera\nxpress')).toEqual(['la manecilla delantera', 'xpress']);
  });

  it('el simulador avisa si no dijo la promoción, y las salidas tempranas dicen «ninguna»', () => {
    const crm = readFileSync('supabase/functions/crm-agente/index.ts', 'utf8');
    expect(crm).toMatch(/\.\.\.\('promo' in sug \? \{ promo: sug\.promo \|\| null \} : \{\}\)/);
    expect((crm.match(/herramientas: \[\], promo: null \}\)/g) || []).length).toBe(2);
    expect(crm).toMatch(/const enPromo = x\.promo \|\| x\.promoRelacionada;/);
  });
});

describe('mensajes del cliente en orden', () => {
  it('la pregunta va al final y no se repite si ya viene en el historial', () => {
    const h = [{ quien: 'cliente', texto: 'Las manecillas' }, { quien: 'nosotros', texto: '¿de qué moto?' }, { quien: 'cliente', texto: 'con los gachos' }];
    expect(mensajesDelCliente(h, 'con los gachos')).toEqual(['Las manecillas', 'con los gachos']);
    expect(mensajesDelCliente(h.slice(0, 2), 'con los gachos')).toEqual(['Las manecillas', 'con los gachos']);
  });
  it('lo que no nombra pieza completa, no cambia lo pedido', () => {
    const p = pedidoDelCliente(['la manecilla sola', '¿cuánto?', 'para la xpress'], [MAN]);
    expect(p.items).toEqual([{ pieza: 'manecilla', con: [], sola: true }]);
    expect(p.motos).toEqual(['xpress']);
    expect(promoSirve(MAN, p).ok).toBe(true);
  });
});

describe('el Examen mira la promoción que eligió el flujo real', () => {
  const caso = (id) => CASOS_EXAMEN.find((c) => c.id === id);
  it('trae los casos de promoción con datos inventados', () => {
    for (const id of ['promo-gachos-no-manecilla', 'promo-solo-gancho', 'promo-conjunto', 'promo-correccion', 'promo-manecilla-xpress', 'promo-sin-moto', 'otra-moto-millero']) {
      expect(caso(id), id).toBeTruthy();
    }
    for (const c of CASOS_EXAMEN.filter((x) => x.promociones)) {
      expect(c.promociones.every((p) => /^PRB-/.test(p.codigo)), c.id).toBe(true);
      expect(Object.prototype.hasOwnProperty.call(c, 'promo'), c.id).toBe(true);
    }
  });

  it('cada caso de promoción da lo esperado con el selector real', () => {
    for (const c of CASOS_EXAMEN.filter((x) => x.promociones)) {
      const r = elegirPromo({
        promos: c.promociones, piezas: c.busqueda || [],
        mensajes: mensajesDelCliente(c.historial || [], c.pregunta),
      });
      expect(r.promo?.codigo ?? null, c.id).toBe(c.promo);
    }
  });

  it('califica la promoción, y «aclaró» como decisión', () => {
    const c = caso('promo-gachos-no-manecilla');
    expect(calificarCaso(c, { ok: true, decision: 'escalo', respuesta: 'x', promo: null }).ok).toBe(true);
    expect(calificarCaso(c, { ok: true, decision: 'escalo', respuesta: 'x', promo: { codigo: 'PRB-MAN-01' } }).fallas.join()).toMatch(/promoci[oó]n: PRB-MAN-01/);
    // un simulador sin publicar (no dice la promoción) no aprueba
    expect(calificarCaso(c, { ok: true, decision: 'escalo', respuesta: 'x' }).ok).toBe(false);
    // la manecilla cotizada y mandada sola: falla
    expect(calificarCaso(c, { ok: true, decision: 'respondio', respuesta: 'La manecilla a RD$ 3,337', promo: null }).ok).toBe(false);
    const sinMoto = caso('promo-sin-moto');
    const pregunta = '¿De qué moto es? Dime la marca y el modelo (por ejemplo, Platina 125) y te digo cuál tengo.';
    expect(calificarCaso(sinMoto, { ok: true, decision: 'respondio', aclaro: true, respuesta: pregunta, promo: null }).ok).toBe(true);
    expect(calificarCaso(sinMoto, { ok: true, decision: 'respondio', respuesta: 'Tengo la manecilla Xpress a RD$ 3,337', promo: null }).ok).toBe(false);
  });
});

describe('el flujo real y el simulador usan el mismo selector', () => {
  const hermes = readFileSync('supabase/functions/hermes-sugerir/index.ts', 'utf8');
  const crm = readFileSync('supabase/functions/crm-agente/index.ts', 'utf8');
  it('hermes-sugerir elige la promoción ANTES de la salida de la simulación', () => {
    const elige = hermes.indexOf('const seleccion = elegirPromo(');
    const salidaSim = hermes.indexOf('simulacion: true');
    expect(elige).toBeGreaterThan(0);
    expect(elige).toBeLessThan(salidaSim);
    expect(hermes).not.toMatch(/promoEnRespuesta\(ctx\.promociones/);
    // las promociones de prueba solo en simulación
    expect(hermes).toMatch(/if \(sim && Array\.isArray\(sim\.promociones\)\)/);
  });
  it('crm-agente pasa la promoción (y la descartada) a la decisión también en el simulador', () => {
    expect((crm.match(/promoDescartada: sug\.promo_descartada/g) || []).length).toBe(2);
    expect(crm).toMatch(/if \(x\.promoDescartada\) return \{ enviar: false/);
  });
});
