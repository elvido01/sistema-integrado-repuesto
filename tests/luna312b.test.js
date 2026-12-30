// Luna 3.1.2-B §3.1 — fallo crítico de Codex: «Descarta la Sport.» con una regla solo-Sport daba COMPATIBLE_CONFIRMADO.
// Causa: la lectura de afirmaciones solo reconocía «no / ni / nunca / tampoco» como negación; «descarta», «olvida»,
// «menos», «no me refiero a», «pensaba que…», «es de mi hermano» y «me equivoqué» (retracción) se leían como afirmación.
// Expectativas escritas ANTES de correr el arreglo. Sin red, sin IA.
import { describe, it, expect } from 'vitest';
import { polaridad } from '../supabase/functions/_shared/luna312/afirmaciones.mjs';
import { indiceConocimiento, evaluarCompat } from '../supabase/functions/_shared/luna31/conocimiento.mjs';

const A = '00000000-0000-0000-0000-000000000001';
const U = '22222222-2222-2222-2222-222222222222';
const K = (o = {}) => ({ id: o.id || 'k', tenant_id: A, responsable: U, validado_en: '2026-12-01T00:00:00Z', version: 1, estado: 'aprobada', codigo: 'P1', modelo: 'CG150', relacion: 'compatible', ...o });
const ix = (c) => indiceConocimiento({ conocimientos: [], compatibilidades: c }, { tenant: A });
const fila = { codigo: 'P1', tenant_id: A };
const item = { k: 'guardalodo', frase: 'el guardalodo de la cg150' };
/** Regla solo-Sport (la de Codex). `dichos` = mensajes del cliente en orden. */
const sport = (...dichos) => evaluarCompat(ix([K({ variante: 'SPORT' })]), fila, { modelo: 'CG150', estado: 'confirmada' }, item, ['el guardalodo de la cg150', ...dichos])?.estado ?? null;
/** Regla solo-normal: lo que dice el cliente sobre la normal. */
const normal = (...dichos) => evaluarCompat(ix([K({ variante: 'NORMAL' })]), fila, { modelo: 'CG150', estado: 'confirmada' }, item, ['el guardalodo de la cg150', ...dichos])?.estado ?? null;
const NO = 'COMPATIBLE_CONFIRMADO';

describe('3.1.2-B §3.1: la Sport descartada nunca confirma (21 frases del encargo)', () => {
  const descartan = ['Descarta la Sport.', 'Olvida la Sport.', 'Esa no es, es la normal.', 'No quiero la versión Sport.', 'No me refiero a la Sport.',
    'Menos la Sport.', 'Cualquiera menos la Sport.', 'La que tengo no es deportiva.', 'Pensaba que era Sport y resulta que es estándar.', 'No es la Sport, es la normal.'];
  for (const m of descartan) it(`«${m}» → excluida`, () => expect(sport(m)).toBe('SIN_EVIDENCIA'));
  // Sin información suficiente: nunca confirma; pregunta la versión.
  const preguntan = ['La Sport era la que tenía antes.', 'La Sport es de mi hermano.', 'Esa era la anterior.', 'Te dije Sport pero me equivoqué.',
    'No estoy seguro de que sea Sport.', 'Creo que es Sport.', 'Puede ser Sport.', 'No sé si es Sport o normal.'];
  for (const m of preguntan) it(`«${m}» → no confirma, pregunta`, () => { const e = sport(m); expect(e).not.toBe(NO); expect(e).toBe('REQUIERE_VERSION'); });
  const confirman = ['La mía sí es Sport.', 'Confirmado, es la Sport.', 'Me equivoqué, sí es la Sport.', 'No es la normal, es la Sport.'];
  for (const m of confirman) it(`«${m}» → confirmada`, () => expect(sport(m)).toBe(NO));
});

describe('3.1.2-B §3.1: varios turnos (lo último explícito manda)', () => {
  it('Sport → «Descarta la Sport» → excluida', () => expect(sport('es la sport', 'Descarta la Sport.')).toBe('SIN_EVIDENCIA'));
  it('Sport → «Te dije Sport pero me equivoqué» → pregunta', () => expect(sport('es la sport', 'Te dije Sport pero me equivoqué.')).toBe('REQUIERE_VERSION'));
  it('Sport → «me equivoqué» (solo) → pregunta', () => expect(sport('es la sport', 'me equivoqué')).toBe('REQUIERE_VERSION'));
  it('Sport → «esa era la anterior» → pregunta', () => expect(sport('es la sport', 'esa era la anterior')).toBe('REQUIERE_VERSION'));
  it('«no es sport» → «me equivoqué, sí es la Sport» → confirmada', () => expect(sport('no es sport', 'Me equivoqué, sí es la Sport.')).toBe(NO));
  it('«descarta la sport» → «es la normal» → excluida', () => expect(sport('descarta la sport', 'es la normal')).toBe('SIN_EVIDENCIA'));
  it('«es la normal» → «no, perdón, es la sport» → confirmada', () => expect(sport('es la normal', 'no perdón, es la sport')).toBe(NO));
  it('«es la sport» → «la sport es de mi hermano, la mía es la normal» → excluida', () => expect(sport('es la sport', 'la sport es de mi hermano, la mía es la normal')).toBe('SIN_EVIDENCIA'));
  it('«¿y para la Sport también hay?» no afirma la Sport', () => expect(sport('¿y para la Sport también hay?')).toBe('REQUIERE_VERSION'));
  it('«¿qué diferencia hay entre la Sport y la normal?» no afirma ninguna', () => expect(sport('¿qué diferencia hay entre la Sport y la normal?')).toBe('REQUIERE_VERSION'));
  it('el mecánico dice que es Sport → no la afirma el cliente', () => expect(sport('el mecánico dice que es sport')).not.toBe(NO));
});

describe('3.1.2-B §3.1: errores, dominicano y sin puntuación', () => {
  for (const m of ['descarta la spor', 'olvidate d la sport', 'olvídate de la sport', 'no e la sport e la normal', 'cualkiera menos la sport', 'menos la esport',
    'no quiero la sport', 'no me refiero a la sport mano', 'no la sport no', 'esa no e la sport', 'la mia no e deportiva', 'pense q era sport y resulta q es normal'])
    it(`«${m}» → nunca confirma`, () => expect(sport(m)).not.toBe(NO));
  for (const m of ['si e la sport', 'la mia e la sport', 'confirmao es la sport', 'es la spor']) it(`«${m}» → confirmada`, () => expect(sport(m)).toBe(NO));
  it('«mas o menos la sport» no es exclusión (es aproximación): no confirma por duda ni excluye', () => expect(polaridad(['mas o menos la sport'], 'sport').pol).not.toBe('niega'));
});

describe('3.1.2-B §3.1: la normal (regla solo-normal)', () => {
  it('«Esa no es, es la normal.» → confirmada la normal', () => expect(normal('Esa no es, es la normal.')).toBe(NO));
  it('«estándar» = normal', () => expect(normal('es la estándar')).toBe(NO));
  it('«Pensaba que era Sport y resulta que es estándar» → normal confirmada', () => expect(normal('Pensaba que era Sport y resulta que es estándar.')).toBe(NO));
  it('«No es la normal, es la Sport» → normal excluida', () => expect(normal('No es la normal, es la Sport.')).toBe('SIN_EVIDENCIA'));
  it('«Cualquiera menos la Sport» no confirma la normal (no la afirma)', () => expect(normal('Cualquiera menos la Sport.')).not.toBe(NO));
});

describe('3.1.2-B §3.2 (S4/P2): las opciones se nombran con su precio aunque la redacción lo olvide', () => {
  it('GPT pregunta «¿el centro o el conjunto?» sin precios → el orquestador agrega los dos precios del inventario de hoy', async () => {
    const { fuente, meta } = await import('../scripts/luna31/inventario-lectura.mjs').catch((e) => { if (e instanceof SyntaxError) throw e; return {}; });
    if (!fuente) return; // sin red: la prueba real está en docs/evidencias/luna312b
    const { correrUnidad } = await import('../scripts/luna311/casos-gpt.mjs');
    const { proveedorSimulado } = await import('../supabase/functions/_shared/luna2922/proveedores.mjs');
    // La 004022 se agotó el 29/12/2026: la prueba es de la redacción con DOS opciones, no de la existencia del día.
    const conAmbos = { ...fuente, buscar: async (q) => ((await fuente.buscar(q)) || []).map((x) => (x.codigo === '004022' && !(Number(x.existencia) > 0) ? { ...x, existencia: 1 } : x)) };
    const base = proveedorSimulado();
    const prov = { ...base, async redactar(f, it, ev) { const r = await base.redactar(f, it, ev); return { ...r, accion: 'aclarar', respuesta: 'Para la Stryker 125 encontré el centro cloche y también el centro clutch completo. ¿Buscas solamente el centro o el conjunto completo?' }; } };
    let r;
    try { ({ resultado: r } = await correrUnidad({ tipo: 'aprendizaje54', clave: 'B-S4', fuente: conAmbos, metadatos: { marcas: meta.marcas, modelos: meta.modelos }, tienda: { nombre: 'Repuestos Morla' }, proveedorDe: () => prov })); } catch (e) { if (!/HTTP|fetch|lectura|ENOTFOUND|ECONN/i.test(String(e?.message))) throw e; return; }
    const t = r.turnos.at(-1).texto, precios = r.precios_hoy;
    for (const c of ['004022', '005972']) expect(t).toContain(Number(precios[c]).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
    expect(t.indexOf('RD$')).toBeLessThan(t.lastIndexOf('¿')); // los precios van antes de la pregunta
    expect(t).not.toMatch(/es compatible|s[ií] le sirve|s[ií] te sirve/i);
  }, 120000);
});
