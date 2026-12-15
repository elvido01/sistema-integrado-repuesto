import { describe, it, expect } from 'vitest';
import { metricas } from './metricasAuditoriaReferencia.mjs';

const filas = [
  { chat: 'c1', decision: 'respondio', modelo: 'luna', enviado: true },
  { chat: 'c1', decision: 'respondio', modelo: 'luna', enviado: true },
  { chat: 'c2', decision: 'respondio', modelo: 'luna', enviado: false },
  { chat: 'c3', decision: 'escalo', modelo: 'luna', enviado: false },
  { chat: 'c3', decision: 'respondio', modelo: 'otro', enviado: true },
  { chat: 'c4', decision: 'omitido', modelo: 'luna', enviado: false },
  { chat: 'c5', decision: 'respondio', modelo: 'otro', enviado: true }
];

describe('metricas', () => {
  it('calcula la auditoria diaria', () => {
    expect(metricas(filas)).toEqual({
      atendidos: 1,
      escalados: 1,
      solapados: 0,
      sinConfirmacion: 1,
      omitidos: 1,
      enviados: 2,
      ajenas: 2
    });
  });

  it('devuelve ceros sin datos', () => {
    const cero = { atendidos: 0, escalados: 0, solapados: 0, sinConfirmacion: 0, omitidos: 0, enviados: 0, ajenas: 0 };
    expect(metricas([])).toEqual(cero);
    expect(metricas()).toEqual(cero);
    expect(metricas(null)).toEqual(cero);
  });

  it('ignora filas invalidas', () => {
    const r = metricas([null, { chat: '', decision: 'respondio', modelo: 'luna', enviado: true }, { decision: 'escalo', modelo: 'luna' }]);
    expect(r.atendidos).toBe(0);
    expect(r.escalados).toBe(0);
    expect(r.enviados).toBe(0);
  });

  it('enviado solo cuenta si es true estricto', () => {
    const r = metricas([{ chat: 'x', decision: 'respondio', modelo: 'luna', enviado: 'true' }]);
    expect(r.atendidos).toBe(0);
    expect(r.sinConfirmacion).toBe(1);
  });
});

it('cuenta una sola vez un chat atendido y escalado por Luna',()=>{
  const c={chat:'1',modelo:'luna'};
  expect(metricas([{...c,decision:'respondio',enviado:true},{...c,decision:'escalo'}])).toMatchObject({solapados:1,atendidos:1,escalados:1});
});
