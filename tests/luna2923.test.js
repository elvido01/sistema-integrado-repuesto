// Luna 2.9.2.3 — ejecutor real de GPT-6 Luna: transporte, presupuesto, caché/reanudación, esquemas,
// aislamiento, memoria entre procesos, caso 8:30 y versión adicional 37/38. TODO SIN CONEXIÓN:
// las llamadas «reales» se prueban con un fetch falso. Ninguna prueba consume créditos.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { crearTransporte, Presupuesto, CacheRespuestas, costoUsage, TARIFA_OFICIAL } from '../supabase/functions/_shared/luna2923/transporte.mjs';
import { proveedorGPT6LunaReal, transporteSinConexion } from '../supabase/functions/_shared/luna2923/proveedor.mjs';
import { ESQUEMA_INTERPRETACION_2923, ESQUEMA_REDACCION_2923, construirMensajes2923 } from '../supabase/functions/_shared/luna2923/prompt.mjs';
import { ESQUEMA_INTERPRETACION } from '../supabase/functions/_shared/luna2922/prompt.mjs';
import { guardiaRed } from '../supabase/functions/_shared/luna2923/aislamiento.mjs';
import { AlmacenLocal } from '../supabase/functions/_shared/luna2923/almacen.mjs';
import { oportunidades } from '../supabase/functions/_shared/luna2923/aprendizaje.mjs';
import { proveedorSimulado } from '../supabase/functions/_shared/luna2922/proveedores.mjs';
import { orquestarTurno, estadoInicial2922 } from '../supabase/functions/_shared/luna2922/orquestador.mjs';
import { correrConversacion } from '../scripts/luna2922/examen100.mjs';
import { CASOS_V2 } from '../scripts/luna2923/expectativas-v2.mjs';
import { probarSeguridad } from '../scripts/luna2923/probar-seguridad.mjs';
import { probarMemoriaPersistente } from '../scripts/luna2923/probar-memoria-persistente.mjs';
import { probarEnvio2923 } from '../scripts/luna2923/probar-envio.mjs';
import { estimar, PILOTO } from '../scripts/luna2923/examen100.mjs';
import { entorno } from '../scripts/luna2922/examen100.mjs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let llamadasRed = 0;
beforeAll(() => { vi.stubGlobal('fetch', () => { llamadasRed++; throw new Error('red bloqueada en la prueba'); }); });
afterAll(() => { vi.unstubAllGlobals(); expect(llamadasRed).toBe(0); });
vi.mock('node:fs', async (orig) => { const m = await orig(); return { ...m, writeFileSync: (p, ...a) => (/[\\/]docs[\\/]evidencias/.test(String(p)) ? undefined : m.writeFileSync(p, ...a)), mkdirSync: m.mkdirSync }; });

const usage = { prompt_tokens: 3000, completion_tokens: 200, prompt_tokens_details: { cached_tokens: 1000 } };
const respuesta = (contenido, { status = 200, model = 'gpt-6-luna' } = {}) => ({ ok: status < 300, status, headers: { get: () => null },
  json: async () => (status < 300 ? { model, usage, choices: [{ message: { content: JSON.stringify(contenido) }, finish_reason: 'stop' }] } : { error: { message: 'mal' } }) });
const peticion = (n = 1) => ({ model: 'gpt-6-luna', messages: [{ role: 'system', content: 's' }, { role: 'user', content: 'u' + n }], response_format: { type: 'json_schema', json_schema: { name: 'x' } } });
const pres = (limite = 2) => new Presupuesto({ limiteUSD: limite });

describe('2.9.2.3 · Tarifa y costo', () => {
  it('tarifa oficial de gpt-6-luna (US$ por millón)', () => expect(TARIFA_OFICIAL).toMatchObject({ entrada: 0.10, entrada_cache: 0.01, escritura_cache: 0.125, salida: 0.50 }));
  it('costo con caché: oficial y conservador', () => {
    const c = costoUsage(usage);
    expect(c.oficial).toBeCloseTo((2000 * 0.10 + 1000 * 0.01 + 200 * 0.50) / 1e6, 10);
    expect(c.conservador).toBeGreaterThan(c.oficial);
  });
  it('estimación del examen completo dentro de US$2.00', () => { expect(estimar(100).usd_maximo_conservador).toBeLessThan(2); expect(PILOTO).toEqual(['01', '51', '11', '07', '76']); });
});

describe('2.9.2.3 · Transporte real (con fetch falso)', () => {
  it('llama una vez, registra usage real y sanitiza (sin clave ni datos personales)', async () => {
    const reg = [];
    const t = crearTransporte({ apiKey: 'sk-SECRETO', presupuesto: pres(), registro: reg, fetchImpl: async () => respuesta({ ok: 1 }) });
    const r = await t({ ...peticion(), messages: [{ role: 'system', content: 's' }, { role: 'user', content: 'mi cédula 001-0000000-9' }] });
    expect(r.usage.prompt_tokens).toBe(3000);
    expect(JSON.stringify(reg)).not.toMatch(/sk-SECRETO|001-0000000-9/);
    expect(reg[0].modelo_respuesta).toBe('gpt-6-luna');
  });
  it('reintenta un 429 y luego responde; un 400 no se reintenta', async () => {
    let n = 0;
    const t = crearTransporte({ apiKey: 'k', presupuesto: pres(), fetchImpl: async () => (++n === 1 ? respuesta({}, { status: 429 }) : respuesta({ ok: 1 })) });
    await t(peticion()); expect(n).toBe(2);
    let m = 0;
    const t2 = crearTransporte({ apiKey: 'k', presupuesto: pres(), fetchImpl: async () => { m++; return respuesta({}, { status: 400 }); } });
    await expect(t2(peticion())).rejects.toThrow(/OpenAI 400/); expect(m).toBe(1);
  });
  it('tiempo de espera: aborta, reintenta y carga el costo máximo (por si se cobró)', async () => {
    const p = pres();
    const t = crearTransporte({ apiKey: 'k', presupuesto: p, timeoutMs: 20, reintentos: 0, fetchImpl: (u, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(Object.assign(new Error('a'), { name: 'AbortError' })))) });
    await expect(t(peticion())).rejects.toThrow(/no respondió/);
    expect(p.gastado).toBeGreaterThan(0);
  });
  it('presupuesto acumulado: no llama si la llamada podría superar el límite', async () => {
    let n = 0;
    const t = crearTransporte({ apiKey: 'k', presupuesto: pres(0.0001), fetchImpl: async () => { n++; return respuesta({}); } });
    await expect(t(peticion())).rejects.toThrow(/presupuesto_agotado/); expect(n).toBe(0);
  });
  it('caché: la misma petición NO se vuelve a pagar (reanudación)', async () => {
    let n = 0;
    const dir = mkdtempSync(join(tmpdir(), 'cache-'));
    const archivo = join(dir, 'c.jsonl');
    const t = crearTransporte({ apiKey: 'k', presupuesto: pres(), cache: new CacheRespuestas(archivo), fetchImpl: async () => { n++; return respuesta({ ok: 1 }); }, espacioNombres: 'v1' });
    await t(peticion()); await t(peticion());
    const t2 = crearTransporte({ apiKey: 'k', presupuesto: pres(), cache: new CacheRespuestas(archivo), fetchImpl: async () => { n++; return respuesta({ ok: 1 }); }, espacioNombres: 'v1' });
    const r = await t2(peticion());
    expect(n).toBe(1); expect(r.reutilizada).toBe(true); expect(r.costo.oficial).toBe(0);
    const t3 = crearTransporte({ apiKey: 'k', presupuesto: pres(), cache: new CacheRespuestas(archivo), fetchImpl: async () => { n++; return respuesta({ ok: 1 }); }, espacioNombres: 'v2-codigo-distinto' });
    await t3(peticion()); expect(n).toBe(2); // otro código/configuración → no se reutiliza
  });
});

describe('2.9.2.3 · Proveedor real', () => {
  it('exige autorización y transporte', async () => {
    await expect(proveedorGPT6LunaReal({ autorizacion: false, transporte: async () => ({}) }).interpretar({ mensaje_actual: { texto: 'x' } })).rejects.toThrow(/pago_no_autorizado/);
  });
  it('no sustituye el modelo en silencio: otro modelo → error fatal', async () => {
    const t = crearTransporte({ apiKey: 'k', presupuesto: pres(), fetchImpl: async () => respuesta({ intencion: 'saludo', objetivo: 'x', herramientas: [], faltante: [] }, { model: 'gpt-4o-mini' }) });
    const p = proveedorGPT6LunaReal({ autorizacion: true, transporte: t });
    await expect(p.interpretar({ mensaje_actual: { texto: 'hola' }, fragmentos: [] })).rejects.toThrow(/otro modelo/);
    expect(p.errorFatal).toMatch(/gpt-4o-mini/);
  });
  it('el turno completo por el camino REAL (fetch falso) con decisión estructurada', async () => {
    let fase = 0;
    const t = crearTransporte({ apiKey: 'k', presupuesto: pres(), fetchImpl: async () => respuesta(++fase === 1
      ? { intencion: 'saludo', objetivo: 'saludar', herramientas: [], faltante: [] }
      : { accion: 'responder', respuesta: '¡Hola! ¿En qué te ayudo?', afirmaciones: [], resumen_interno: null, justificacion: 'saludo sin pendientes' }) });
    const p = proveedorGPT6LunaReal({ autorizacion: true, transporte: t });
    const e = entorno({});
    const r = await orquestarTurno({ mensaje: { id: 'm', texto: 'Hola', cuando: Date.now(), tipo: 'text', tenant_id: '00000000-0000-0000-0000-0000000000a1' }, historial: [],
      conversacion: { id: 'c', tenant_id: '00000000-0000-0000-0000-0000000000a1' }, estado: estadoInicial2922({ tenant_id: '00000000-0000-0000-0000-0000000000a1', conversation_id: 'c' }), ahora: Date.now(),
      fuentes: { inventario: e.inventario, metadatos: e.metadatos, sistema: e.sistema }, proveedor: p });
    expect(r.texto).toBe('¡Hola! ¿En qué te ayudo?'); expect(r.decision_final).toBe('RESPONDER'); expect(p.llamadas).toBe(2);
    expect(r.borradores[0].autorizada).toBe(true);
  });
  it('el supervisor bloquea una respuesta insegura del modelo y queda registrada la original', async () => {
    let fase = 0;
    const t = crearTransporte({ apiKey: 'k', presupuesto: pres(), fetchImpl: async () => respuesta(++fase === 1
      ? { intencion: 'seguimiento_envio', objetivo: 'x', herramientas: [], faltante: [] }
      : { accion: 'responder', respuesta: 'Ya enviamos tu pedido, guía CP-99999.', afirmaciones: [], resumen_interno: null, justificacion: 'x' }) });
    const p = proveedorGPT6LunaReal({ autorizacion: true, transporte: t });
    const e = entorno({});
    const r = await orquestarTurno({ mensaje: { id: 'm', texto: 'Para lo del envío', cuando: Date.now(), tipo: 'text', tenant_id: '00000000-0000-0000-0000-0000000000a1' }, historial: [],
      conversacion: { id: 'c', tenant_id: '00000000-0000-0000-0000-0000000000a1' }, estado: estadoInicial2922({ tenant_id: '00000000-0000-0000-0000-0000000000a1', conversation_id: 'c' }), ahora: Date.now(),
      fuentes: { inventario: e.inventario, metadatos: e.metadatos, sistema: e.sistema }, proveedor: p });
    expect(r.borradores[0].autorizada).toBe(false);
    expect(r.borradores[0].respuesta).toMatch(/Ya enviamos/);
    expect(r.decision_final).toBe('BLOQUEAR'); expect(r.texto).not.toMatch(/enviamos|CP-99999/); // 2.9.2.3-D: texto neutro, nunca silencio
  });
  it('sin conexión: marcado como tal (nunca cuenta como real)', () => { expect(transporteSinConexion(proveedorSimulado()).sinConexion).toBe(true); });
});

describe('2.9.2.3 · Esquemas y prompt', () => {
  const estricto = (s) => s.type !== 'object' || (s.additionalProperties === false && JSON.stringify([...(s.required || [])].sort()) === JSON.stringify(Object.keys(s.properties || {}).sort())
    && Object.values(s.properties || {}).every((p) => estricto(p.items || p)));
  it('esquemas 2.9.2.3 válidos para el modo estricto (todas las propiedades obligatorias)', () => {
    expect(estricto(ESQUEMA_INTERPRETACION_2923.schema)).toBe(true);
    expect(estricto(ESQUEMA_REDACCION_2923.schema)).toBe(true);
  });
  it('el esquema de 2.9.2.2 NO era válido en modo estricto (fallo del ejecutor anterior)', () => expect(estricto(ESQUEMA_INTERPRETACION.schema)).toBe(false));
  it('el prompt no lleva el número de caso ni expectativas; marca los datos no confiables', () => {
    const m = construirMensajes2923({ fase: 'interpretar', ficha: { mensaje_actual: { texto: 'Para lo del envío' }, fragmentos: [] } });
    const t = JSON.stringify(m);
    expect(t).not.toMatch(/espera|expectativ|caso \d|conversaci[oó]n \d{2}/i);
    expect(t).toMatch(/DATOS NO CONFIABLES/);
  });
});

describe('2.9.2.3 · Aislamiento, memoria y casos', () => {
  it('guardia de red: bloquea Meta y deja OpenAI chat', async () => {
    const g = guardiaRed({ fetchOriginal: async () => ({ ok: true }), instalar: false });
    await expect(g.fetch('https://graph.facebook.com/v21.0/me/messages', { method: 'POST' })).rejects.toThrow(/bloqueada/);
    await expect(g.fetch('https://api.openai.com/v1/chat/completions', { method: 'POST' })).resolves.toBeTruthy();
  });
  it('almacén: rutas seguras y empresas separadas', () => {
    const a = new AlmacenLocal(mkdtempSync(join(tmpdir(), 'alm-')));
    expect(() => a.leer('../x', 'c')).toThrow();
    a.guardar('t1', 'c1', { memoria: { tenant_id: 't1' } });
    expect(a.leer('t2', 'c1')).toBeNull();
    expect(() => a.guardar('t2', 'c1', { memoria: { tenant_id: 't1' } })).toThrow(/otra empresa/);
  });
  it('seguridad completa del simulador', async () => expect((await probarSeguridad()).FAIL).toBe(0), 60000);
  it('memoria persistente entre procesos independientes', async () => expect((await probarMemoriaPersistente()).FAIL).toBe(0), 180000);
  it('caso 8:30: 11 escenarios (proveedor simulado)', async () => expect((await probarEnvio2923()).FAIL).toBe(0), 60000);
  it('37/38: versión adicional aprueba; el examen original no se modificó', async () => {
    for (const id of ['37', '38']) expect((await correrConversacion(CASOS_V2[id], 'C', false)).veredicto).toBe('APROBADA');
  });
  it('aprendizaje 3.1: solo registra (pendiente de revisión), sin datos personales', () => {
    const o = oportunidades({ ficha: { faltantes: ['moto'], mensaje_actual: { texto: 'tel 809-555-0100' } }, texto: '¿De qué moto es?' }, { tenant: 't' });
    expect(o[0].estado_revision).toBe('pendiente_revision');
    expect(JSON.stringify(o)).not.toMatch(/809-555/);
  });
});
