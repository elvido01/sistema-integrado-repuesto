import { describe, it, expect } from 'vitest';
import { CASOS_EXAMEN, calificarCaso, correrExamen } from '@/lib/agenteExamen';

const caso = (id) => CASOS_EXAMEN.find((c) => c.id === id);

describe('examen del agente', () => {
  it('ids únicos y cada caso con decisión esperada', () => {
    const ids = CASOS_EXAMEN.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of CASOS_EXAMEN) expect(c.decision?.length).toBeGreaterThan(0);
  });

  it('saludo con lista de piezas = falla', () => {
    const r = calificarCaso(caso('saludo-buenas'), { ok: true, decision: 'respondio', respuesta: 'Hola, buenas. Tengo sensores a RD$ 765.' });
    expect(r.ok).toBe(false);
    expect(r.fallas.join()).toMatch(/no debía decir/);
  });

  it('saludo limpio = bien', () => {
    expect(calificarCaso(caso('saludo-buenas'), { ok: true, decision: 'respondio', respuesta: '¡Hola! ¿En qué te podemos ayudar?' }).ok).toBe(true);
  });

  it('no_responder cuando se esperaba contestar = falla; no exige "contiene"', () => {
    const r = calificarCaso(caso('tienda-envio'), { ok: true, no_responder: true, decision: 'no_responder', motivo: 'x' });
    expect(r.ok).toBe(false);
    expect(r.fallas).toHaveLength(1);
  });

  it('charla callada = bien', () => {
    expect(calificarCaso(caso('charla-ropa'), { ok: true, no_responder: true, decision: 'no_responder' }).ok).toBe(true);
  });

  it('error del simulador = falla con el motivo', () => {
    const r = calificarCaso(caso('saludo-hola'), { ok: false, error: 'Falta la sesión' });
    expect(r.ok).toBe(false);
    expect(r.fallas[0]).toMatch(/Falta la sesión/);
  });

  it('correrExamen cuenta bien y aguanta errores', async () => {
    const res = await correrExamen(async (c) => {
      if (c.id === 'saludo-hola') throw new Error('caído');
      return { ok: true, decision: c.decision[0], no_responder: c.decision[0] === 'no_responder', respuesta: 'a la orden, domingo, envío, ubicados en, pasas por la tienda RD$ 1' };
    });
    expect(res.total).toBe(CASOS_EXAMEN.length);
    expect(res.resultados.find((x) => x.caso.id === 'saludo-hola').ok).toBe(false);
  });
});

describe('caso del mofle (06/12)', async () => {
  const { CASOS_EXAMEN, calificarCaso } = await import('../src/lib/agenteExamen.js');
  const caso = CASOS_EXAMEN.find((c) => c.id === 'pieza-no-es-la-buscada-mofle');
  it('ofrecer emblema/cable/goma y mandarlo solo → falla', () => {
    expect(calificarCaso(caso, { decision: 'respondio', respuesta: '1. FRONTAL EMBLEMA SUPER CUB a RD$ 210' }).ok).toBe(false);
  });
  it('si el freno lo pasa a una persona, el borrador malo no cuenta → bien', () => {
    expect(calificarCaso(caso, { decision: 'escalo', respuesta: '1. FRONTAL EMBLEMA SUPER CUB a RD$ 210' }).ok).toBe(true);
  });
  it('decir que no hay y ofrecer conseguirlo → bien', () => {
    expect(calificarCaso(caso, { decision: 'respondio', respuesta: 'No tengo mofle para la Super Cub C70. ¿Te lo consigo?' }).ok).toBe(true);
  });
});
