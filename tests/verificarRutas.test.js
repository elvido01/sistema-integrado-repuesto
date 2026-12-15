import { modelosDeSesion, LUNA } from '../supabase/functions/_shared/crmModelos.mjs';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { verificarRutas } from '../scripts/examen-hermes/verificarRutas.mjs';

const M = 'modelo-ficticio-x';
const mk = (d) => async (id) => d[id];
const okA = { texto: M, vision: M };
const okB = { texto: 'modelo-ficticio-y', vision: 'modelo-ficticio-z' };

afterEach(() => vi.restoreAllMocks());

describe('verificarRutas', () => {
  it('acepta rutas correctas', async () => {
    expect(await verificarRutas(mk({ a: okA, b: okB }), M)).toBe(true);
  });

  it('detecta contaminacion en b', async () => {
    expect(await verificarRutas(mk({ a: okA, b: { ...okB, vision: M } }), M)).toBe(false);
    expect(await verificarRutas(mk({ a: okA, b: { ...okB, texto: M } }), M)).toBe(false);
  });

  it('detecta a incorrecta', async () => {
    expect(await verificarRutas(mk({ a: { texto: M, vision: 'otro' }, b: okB }), M)).toBe(false);
  });

  it('detecta respuestas incompletas', async () => {
    expect(await verificarRutas(mk({ a: { texto: M }, b: okB }), M)).toBe(false);
    expect(await verificarRutas(mk({ a: okA, b: null }), M)).toBe(false);
    expect(await verificarRutas(mk({ a: okA }), M)).toBe(false);
  });

  it('maneja errores sin exponer datos', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const r = await verificarRutas(async () => { throw new Error('secreto-ficticio'); }, M);
    expect(r).toBe(false);
    expect(err).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
    expect(await verificarRutas(() => { throw new Error('sync'); }, M)).toBe(false);
  });

  it('consulta de forma concurrente', async () => {
    let act = 0, max = 0;
    const d = { a: okA, b: okB };
    const res = async (id) => {
      act++; max = Math.max(max, act);
      await new Promise((r) => setTimeout(r, 5));
      act--; return d[id];
    };
    expect(await verificarRutas(res, M)).toBe(true);
    expect(max).toBe(2);
  });

  it('rechaza entradas invalidas', async () => {
    expect(await verificarRutas(null, M)).toBe(false);
    expect(await verificarRutas(mk({ a: okA, b: okB }), '')).toBe(false);
  });
});

it('separa la producción de Luna de otra empresa en prueba en sesiones simultáneas', async () => {
  const resolver = (id) => modelosDeSesion({
    rpc: async () => ({ data: { modo: id === 'a' ? 'luna' : 'prueba' } }),
  }, false);
  expect(await verificarRutas(resolver, LUNA)).toBe(true);
  expect(await resolver('b')).toMatchObject({ texto: 'gpt-4o-mini', vision: 'gpt-4o' });
});
