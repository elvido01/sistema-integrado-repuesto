// Luna 2.9.2.1 — fuente de solo lectura del laboratorio (revisión high): paginación de
// marcas/modelos, errores del diccionario y suplidor que no se pudo consultar.
import { describe, it, expect, vi, beforeEach } from 'vitest';

const estado = { filas: { marcas: [], modelos: [] }, rpc: {}, pedidos: [] };
vi.mock('@/lib/customSupabaseClient', () => {
  const consulta = (tabla) => {
    const q = { _desde: 0, _hasta: 999 };
    q.select = () => q; q.eq = () => q; q.order = () => q; q.in = () => q;
    q.range = (a, b) => { q._desde = a; q._hasta = b; return q; };
    q.then = (ok) => { estado.pedidos.push([tabla, q._desde]); const t = estado.filas[tabla] || []; return Promise.resolve({ data: t.slice(q._desde, Math.min(q._hasta + 1, q._desde + (estado.maxRows || 1000))), error: null }).then(ok); };
    return q;
  };
  return { supabase: { from: consulta, rpc: async (n) => estado.rpc[n] || { data: [], error: null } } };
});
vi.mock('../supabase/functions/_shared/validacionComercial.mjs', () => ({
  verificarSuplidores: async (_db, _t, piezas) => estado.suplidorFalla ? piezas : piezas.map((p) => ({ ...p, suplidor_confirmado: p.codigo === 'SI' })),
}));
const { leerMetadatos, leerDiccionarioEmpresa, crearFuenteVentas } = await import('../src/lib/lunaFuenteVentas.js');

beforeEach(() => { estado.pedidos = []; estado.rpc = {}; estado.suplidorFalla = false; estado.maxRows = 0; });

describe('lunaFuenteVentas', () => {
  it('lee TODOS los modelos aunque pasen de 1000 (pagina)', async () => {
    estado.filas.modelos = Array.from({ length: 1400 }, (_, i) => ({ nombre: 'M' + String(i).padStart(4, '0') }));
    estado.filas.marcas = [{ nombre: 'LONCIN' }];
    const m = await leerMetadatos('t');
    expect(m.modelos.length).toBe(1400);
    expect(m.marcas).toEqual(['LONCIN']);
    expect(estado.pedidos.filter(([t]) => t === 'modelos').map(([, d]) => d)).toEqual([0, 1000, 1400]);
  });
  it('si el servidor corta en menos de 1000 filas («Max rows» 500) igual lee todo', async () => {
    estado.maxRows = 500;
    estado.filas.modelos = Array.from({ length: 1400 }, (_, i) => ({ nombre: 'M' + i }));
    expect((await leerMetadatos('t')).modelos.length).toBe(1400);
  });
  it('diccionario: solo «función inexistente» es migración pendiente', async () => {
    estado.rpc.luna29_diccionario = { data: null, error: { code: 'PGRST202', message: 'not found' } };
    expect((await leerDiccionarioEmpresa()).aviso).toMatch(/migración 2\.9 pendiente/);
    estado.rpc.luna29_diccionario = { data: null, error: { code: '08006', message: 'conexión perdida' } };
    const r = await leerDiccionarioEmpresa();
    expect(r.aviso).toMatch(/conexión perdida/);
    expect(r.error).toBe(true);
  });
  it('suplidor: solo confirma lo confirmado; una falla nunca se vuelve «confirmado» (distinguir la falla: PENDIENTE)', async () => {
    const f = crearFuenteVentas('t');
    expect([...(await f.suplidor([{ codigo: 'SI' }, { codigo: 'NO' }])).keys()]).toEqual(['SI']);
    estado.suplidorFalla = true;
    expect([...(await f.suplidor([{ codigo: 'SI' }])).keys()]).toEqual([]);
  });
});
