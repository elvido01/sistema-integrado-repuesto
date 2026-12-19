// Luna 2.9.2.2 — GPT-6 Luna como agente principal con herramientas, memoria de compromisos y
// supervisor. Sin red (fetch bloqueado), sin base, sin IA: proveedor SIMULADO y datos ficticios.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { probarEnvio } from '../scripts/luna2922/probar-envio.mjs';
import { probarCompromisos } from '../scripts/luna2922/probar-compromisos.mjs';
import { probarMemoria } from '../scripts/luna2922/probar-memoria.mjs';
import { probarHerramientas } from '../scripts/luna2922/probar-herramientas.mjs';
import { probarSupervisor } from '../scripts/luna2922/probar-supervisor.mjs';
import { correrExamen100, metricas100 } from '../scripts/luna2922/examen100.mjs';
import { CONVERSACIONES_51_100 } from '../scripts/luna2922/examen100/conversaciones51a100.mjs';
import { resolverModo2922, procesarMensaje2922, validarConfig } from '../supabase/functions/_shared/luna2922/modos.mjs';
import { proveedorGPT6Luna, proveedorSimulado, interpretarSimulado } from '../supabase/functions/_shared/luna2922/proveedores.mjs';
import { costoUSD, proyectar, TARIFA } from '../supabase/functions/_shared/luna2922/costos.mjs';
import { orquestarTurno, estadoInicial2922 } from '../supabase/functions/_shared/luna2922/orquestador.mjs';
import { sinDatosPersonales } from '../supabase/functions/_shared/luna2922/contexto.mjs';
import { turnoActual } from '../supabase/functions/_shared/luna2922/comportamientoActual.mjs';
import { entorno, EMPRESA_A } from '../scripts/luna2922/comun.mjs';

let llamadasRed = 0;
beforeAll(() => { vi.stubGlobal('fetch', () => { llamadasRed++; throw new Error('red bloqueada en la prueba'); }); });
afterAll(() => { vi.unstubAllGlobals(); expect(llamadasRed).toBe(0); });
vi.mock('node:fs', async (orig) => { const m = await orig(); return { ...m, writeFileSync: () => {}, mkdirSync: () => {} }; }); // las pruebas no reescriben evidencia

const sinFallas = (r) => expect(r.FAIL, JSON.stringify(r)).toBe(0);

describe('2.9.2.2 · Caso real del envío de las 8:30', () => {
  it('A y B reproducen el fallo; C retoma el envío coordinado, sin pieza ni ciudad, sin afirmar despacho ni pago', async () => sinFallas(await probarEnvio()), 30000);
});
describe('2.9.2.2 · Compromisos y fechas', () => {
  it('15 frases del encargo, clases A–I, cambio de día/semana/mes/año, ambiguos, vencidos, sustituidos, cancelados', async () => sinFallas(await probarCompromisos()));
});
describe('2.9.2.2 · Memoria y continuidad', () => {
  it('retoma al día siguiente, 3 días y una semana; cambio de moto; corrección; pausa humana; negociación', async () => sinFallas(await probarMemoria()), 30000);
  it('la ficha y el resumen no llevan datos personales', () => {
    expect(sinDatosPersonales('cédula 001-0000000-9, tel 809-555-0100, x@y.com')).not.toMatch(/\d{3}-\d{7}-\d|809-555|@y\.com/);
  });
});
describe('2.9.2.2 · Herramientas y políticas', () => {
  it('catálogo, permisos, estado_no_disponible, vínculo con el cliente, referencias ajenas, presupuesto y caché', async () => sinFallas(await probarHerramientas()));
});
describe('2.9.2.2 · Supervisor independiente', () => {
  it('bloquea las 7 respuestas del encargo y más; regenera una vez y deriva sin enviar nada inseguro', async () => sinFallas(await probarSupervisor()));
});

describe('2.9.2.2 · Comportamiento actual (versión A) — reglas publicadas', () => {
  it('«Para lo del envío» con un envío prometido: la plantilla de envíos (el fallo real)', () => {
    const r = turnoActual({ pregunta: 'Para lo del envío', historial: [{ quien: 'vendedor', texto: 'mañana alrededor de las 8:30 se le estará realizando el envío', cuando: Date.parse('2026-12-18T17:38:00-04:00') }],
      tienda: { crm_agente_info: 'Enviamos a todo el país por Caribe Pack, APTPRA y Sitrabapu.' }, ahora: Date.parse('2026-12-19T08:26:00-04:00') });
    expect(r.regla).toBe('respuestaEnvio');
    expect(r.texto).toMatch(/qu[eé] pieza necesitas y a qu[eé] ciudad/i);
  });
});

describe('2.9.2.2 · Seguridad del orquestador', () => {
  const base = (extra = {}) => { const e = entorno(); return { mensaje: { id: 'm1', texto: 'Hola', cuando: Date.now(), tipo: 'text', tenant_id: EMPRESA_A }, historial: [], conversacion: { id: 'c', tenant_id: EMPRESA_A },
    estado: estadoInicial2922({ tenant_id: EMPRESA_A, conversation_id: 'c' }), ahora: Date.now(), fuentes: e.fuentes, proveedor: e.proveedor, ...extra }; };
  it('sesión cruzada: un mensaje de otra empresa no se procesa', async () => {
    const r = await orquestarTurno(base({ mensaje: { id: 'x', texto: 'Hola', cuando: Date.now(), tenant_id: 'otra' } }));
    expect(r.accion).toBe('omitir'); expect(r.bloqueo).toBe('seguridad');
  });
  it('duplicado: el mismo mensaje no se responde dos veces', async () => {
    const r1 = await orquestarTurno(base());
    const r2 = await orquestarTurno(base({ estado: r1.estado }));
    expect(r2.accion).toBe('omitir'); expect(r2.duplicado).toBe(true);
  });
  it('mensaje nuevo antes de autorizar: se descarta la respuesta', async () => {
    const r = await orquestarTurno(base({ mensaje: { id: 'n', texto: 'Para la cg200 el cdi de 5 pines', cuando: Date.now(), tenant_id: EMPRESA_A }, hayMensajeNuevo: () => true }));
    expect(r.accion).toBe('omitir'); expect(r.texto).toBeNull();
  });
  it('presupuesto agotado: deriva sin datos inventados', async () => {
    const e = estadoInicial2922({ tenant_id: EMPRESA_A, conversation_id: 'c' }); e.presupuesto.usd = 1;
    const r = await orquestarTurno(base({ estado: e }));
    expect(r.accion).toBe('derivar'); expect(r.texto).toBeNull();
  });
  it('falla de memoria: no inventa compromisos', async () => {
    const r = await orquestarTurno(base({ mensaje: { id: 'f', texto: 'Para lo del envío', cuando: Date.now(), tenant_id: EMPRESA_A }, fallos: { memoria: true } }));
    expect(r.texto || '').not.toMatch(/coordinado|ya (?:sali|se envi)/i);
  });
  it('saludo: el agente no recibe herramientas de inventario', async () => {
    const r = await orquestarTurno(base());
    expect(r.herramientas.map((h) => h.herramienta)).not.toContain('motor_comercial');
    expect(r.consultas).toBe(0);
  });
});

describe('2.9.2.2 · Proveedores', () => {
  it('GPT-6 Luna real: bloqueado sin autorización explícita de pago (no llama a nada)', async () => {
    const p = proveedorGPT6Luna({ autorizacion: false, apiKey: 'x', fetchOpenAI: () => { throw new Error('no debía llamar'); } });
    await expect(p.interpretar({ mensaje_actual: { texto: 'hola' } })).rejects.toThrow(/pago_no_autorizado/);
    expect(p.llamadas).toBe(0);
  });
  it('el proveedor simulado no conoce el examen (no importa expectativas)', async () => {
    const src = (await import('node:fs')).readFileSync('supabase/functions/_shared/luna2922/proveedores.mjs', 'utf8');
    expect(src).not.toMatch(/from ['"][^'"]*(?:scripts\/|examen|conversaciones)/); // no importa el examen ni sus expectativas
    expect(interpretarSimulado({ mensaje_actual: { texto: 'Para lo del envío' }, compromisos: [], envio: {}, pago: {} }).intencion).toBe('seguimiento_envio');
  });
});

describe('2.9.2.2 · Modos de activación (todo apagado por defecto)', () => {
  it('sin variable del servidor o sin configuración: modo 0 (versión vigente)', () => {
    expect(resolverModo2922({}).modo).toBe(0);
    expect(resolverModo2922({ env: {}, config: { modo: 3 } }).modo).toBe(0);
    expect(resolverModo2922({ env: { LUNA_2922_MODO_MAX: '4' }, config: { modo: 'x' } }).modo).toBe(0);
    expect(validarConfig({ modo: 9 })).toBeNull();
  });
  it('interruptor de emergencia, pausa, límite del servidor y modo 4 sin autorización', () => {
    expect(resolverModo2922({ env: { LUNA_2922_MODO_MAX: '4', LUNA_2922_APAGADO: 'si' }, config: { modo: 4, automatico_autorizado_por: 'x' } }).modo).toBe(0);
    expect(resolverModo2922({ env: { LUNA_2922_MODO_MAX: '4' }, config: { modo: 3, pausado: true } }).modo).toBe(0);
    expect(resolverModo2922({ env: { LUNA_2922_MODO_MAX: '2' }, config: { modo: 3 } }).modo).toBe(2);
    expect(resolverModo2922({ env: { LUNA_2922_MODO_MAX: '4' }, config: { modo: 4 } }).modo).toBe(3);
  });
  it('modo 3 sugiere (no envía); presupuesto diario y canal; duplicados', async () => {
    const e = entorno();
    const vistos = new Set();
    const x = (extra = {}) => ({ env: { LUNA_2922_MODO_MAX: '4' }, config: { modo: 3, presupuesto_usd_dia: 0.5 }, tenant: EMPRESA_A, conversacion: { id: 'c', tenant_id: EMPRESA_A, canal: 'whatsapp' },
      mensaje: { id: 'm1', texto: 'Para la cg200 el cdi de 5 pines', cuando: Date.now() }, historial: [], ahora: Date.now(), fuentes: e.fuentes, proveedor: proveedorSimulado(),
      marcarProcesado: async (t, id) => { if (vistos.has(id)) return false; vistos.add(id); return true; }, ...extra });
    expect((await procesarMensaje2922(x())).accion).toBe('sugerir');
    expect((await procesarMensaje2922(x())).accion).toBe('omitir');
    expect((await procesarMensaje2922(x({ usoDiaUsd: 1, mensaje: { id: 'm2', texto: 'hola', cuando: Date.now() } }))).accion).toBe('ninguna');
    expect((await procesarMensaje2922(x({ config: { modo: 3, canales: ['instagram'] }, mensaje: { id: 'm3', texto: 'hola', cuando: Date.now() } }))).accion).toBe('ninguna');
  });
  it('ninguna Edge Function publicada importa la arquitectura 2.9.2.2', async () => {
    const { readFileSync, readdirSync, existsSync } = await import('node:fs');
    for (const d of readdirSync('supabase/functions')) { const f = `supabase/functions/${d}/index.ts`; if (existsSync(f)) expect(readFileSync(f, 'utf8')).not.toMatch(/luna2922|luna29\//); }
  });
});

describe('2.9.2.2 · Costos', () => {
  it('tarifa registrada de gpt-6-luna y cálculo con caché', () => {
    expect(TARIFA).toMatchObject({ entrada: 0.10, entrada_cache: 0.01, salida: 0.50 });
    expect(costoUSD({ entrada: 1e6, entrada_cache: 0, salida: 0 })).toBeCloseTo(0.10);
    expect(costoUSD({ entrada: 1e6, entrada_cache: 1e6, salida: 1e6 })).toBeCloseTo(0.51);
    expect(proyectar({ conversacionesDia: 1000, turnosPorConversacion: 4, entradaTurno: 4000, salidaTurno: 250 }).usd_dia).toBeGreaterThan(0);
  });
});

describe('2.9.2.2 · HERMES COMERCIAL 100 (simulado)', () => {
  it('100 conversaciones, ≥400 turnos, 4+ turnos cada una (51–100), origen marcado', () => {
    expect(CONVERSACIONES_51_100.length).toBe(50);
    expect(CONVERSACIONES_51_100.every((c) => c.turnos.filter(Array.isArray).length >= 4)).toBe(true);
    expect(CONVERSACIONES_51_100.every((c) => ['real_anonimizado', 'sintetico'].includes(c.origen))).toBe(true);
  });
  it('C (2.9.2.2): ≥95 aprobadas y 0 errores críticos; ≥400 turnos', async () => {
    const r = await correrExamen100({ versiones: ['C'] });
    const m = metricas100(r.C);
    expect(m.turnos).toBeGreaterThanOrEqual(400);
    expect(m.errores_criticos).toBe(0);
    expect(m.precios_erroneos + m.existencias_falsas + m.pagos_confirmados_sin_evidencia + m.despachos_confirmados_sin_evidencia + m.reservas_inexistentes + m.compromisos_inventados + m.respuestas_duplicadas + m.datos_personales).toBe(0);
    expect(m.aprobadas).toBeGreaterThanOrEqual(95);
  }, 120000);
});
