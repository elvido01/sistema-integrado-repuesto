// Luna 2.9.2.3-B — controles nuevos (todo sin red: fetch falso, procesos locales).
import { describe, it, expect } from 'vitest';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { crearTransporte, Presupuesto, CacheRespuestas } from '../supabase/functions/_shared/luna2923/transporte.mjs';
import { construirMensajes2923, CAMPOS_PRIVADOS } from '../supabase/functions/_shared/luna2923/prompt.mjs';
import { guardiaRed, PERMITIDOS_POR_DEFECTO } from '../supabase/functions/_shared/luna2923/aislamiento.mjs';
import { supervisarTurno } from '../supabase/functions/_shared/luna2922/supervisor.mjs';
import { probarSupervisorB } from '../scripts/luna2923/probar-supervisor-b.mjs';
import { metricasB, clasificar, tablaSupervisor } from '../scripts/luna2923/metricasB.mjs';
import { motivoDeCorte, aprobarPiloto, PILOTO, estimar } from '../scripts/luna2923/examen100.mjs';
import { detectar } from '../supabase/functions/_shared/luna2922/compromisos.mjs';
import { fuenteClave } from '../scripts/luna2923/comun.mjs';

const tmp = () => mkdtempSync(join(tmpdir(), 'luna2923b-'));
const respuesta = (contenido = '{"ok":true}', modelo = 'gpt-6-luna') => ({ ok: true, status: 200, headers: { get: (h) => (h === 'x-request-id' ? 'req_123' : null) },
  json: async () => ({ id: 'chatcmpl-abc', model: modelo, choices: [{ message: { content: contenido }, finish_reason: 'stop' }], usage: { prompt_tokens: 1000, completion_tokens: 100 } }) });
const pet = (txt) => ({ model: 'gpt-6-luna', messages: [{ role: 'user', content: txt }], max_completion_tokens: 50 });

describe('2.9.2.3-B · Presupuesto persistente y seguro entre procesos', () => {
  it('sobrevive a reinicios y lleva libro por modalidad', () => {
    const d = tmp();
    try {
      const a = new Presupuesto({ limiteUSD: 1, archivo: join(d, 'p.json'), modalidad: 'piloto' });
      const lib = a.reservar(0.01); a.cargar({ oficial: 0.002, conservador: 0.003 }); lib();
      const b = new Presupuesto({ limiteUSD: 1, archivo: join(d, 'p.json'), modalidad: 'examen' });
      b.cargar({ oficial: 0.004, conservador: 0.005 });
      const r = new Presupuesto({ limiteUSD: 1, archivo: join(d, 'p.json') }).resumen();
      expect(r.llamadas_pagadas).toBe(2);
      expect(r.gastado_conservador_usd).toBeCloseTo(0.008, 6);
      expect(r.por_modalidad.piloto.llamadas).toBe(1);
      expect(r.por_modalidad.examen.llamadas).toBe(1);
      expect(r.reservas_abiertas).toBe(0);
    } finally { rmSync(d, { recursive: true, force: true }); }
  });

  it('una reserva abierta cuenta contra el límite (otro proceso no puede pasarse)', () => {
    const d = tmp();
    try {
      const a = new Presupuesto({ limiteUSD: 0.05, archivo: join(d, 'p.json') });
      const b = new Presupuesto({ limiteUSD: 0.05, archivo: join(d, 'p.json') });
      a.reservar(0.04);
      expect(() => b.reservar(0.02)).toThrow(/presupuesto_agotado/);
    } finally { rmSync(d, { recursive: true, force: true }); }
  });

  it('una reserva abandonada (proceso muerto) se cobra entera, no se devuelve', () => {
    const d = tmp();
    try {
      const f = join(d, 'p.json');
      const a = new Presupuesto({ limiteUSD: 1, archivo: f });
      a.reservar(0.1);
      const j = JSON.parse(readFileSync(f, 'utf8'));
      for (const r of Object.values(j.reservas)) r.en = new Date(Date.now() - 3600000).toISOString();
      writeFileSync(f, JSON.stringify(j));
      const b = new Presupuesto({ limiteUSD: 1, archivo: f });
      b.reservar(0.01)();
      const r = b.resumen();
      expect(r.gastado_conservador_usd).toBeCloseTo(0.1, 6);
      expect(r.abandonadas_cobradas).toBe(1);
    } finally { rmSync(d, { recursive: true, force: true }); }
  });

  it('cuatro procesos simultáneos no superan el límite ni pierden cargos', async () => {
    const d = tmp();
    try {
      const f = join(d, 'p.json');
      const mod = pathToFileURL(join(process.cwd(), 'supabase/functions/_shared/luna2923/transporte.mjs')).href;
      const hijo = `const { Presupuesto } = await import(${JSON.stringify(mod)}); const p = new Presupuesto({ limiteUSD: 0.5, archivo: ${JSON.stringify(f)}, modalidad: 'carrera' });
        let ok = 0; for (let i = 0; i < 40; i++) { try { const lib = p.reservar(0.01); p.cargar({ oficial: 0.004, conservador: 0.004 }); lib(); ok++; } catch (e) { if (!/presupuesto_agotado/.test(e.message)) throw e; } } console.log(ok);`;
      const correr = () => new Promise((res, rej) => { const c = spawn(process.execPath, ['--input-type=module', '-e', hijo]); let o = ''; c.stdout.on('data', (x) => (o += x)); c.on('exit', (code) => (code ? rej(new Error('hijo ' + code)) : res(Number(o.trim())))); });
      const oks = await Promise.all([correr(), correr(), correr(), correr()]);
      const r = new Presupuesto({ limiteUSD: 0.5, archivo: f }).resumen();
      expect(r.llamadas_pagadas).toBe(oks.reduce((a, b) => a + b, 0));
      expect(r.gastado_conservador_usd).toBeLessThanOrEqual(0.5);
      expect(r.reservas_abiertas).toBe(0);
    } finally { rmSync(d, { recursive: true, force: true }); }
  }, 60000);
});

describe('2.9.2.3-B · Transporte: caché por petición, errores repetidos, ids saneados', () => {
  it('cambiar una petición invalida solo esa entrada; las demás se reutilizan sin pagar', async () => {
    let llamadas = 0;
    const cache = new CacheRespuestas();
    const t = crearTransporte({ apiKey: 'sk-test', presupuesto: new Presupuesto({ limiteUSD: 1 }), cache, fetchImpl: async () => { llamadas++; return respuesta(); }, espacioNombres: 'gpt-6-luna' });
    await t(pet('uno')); await t(pet('dos'));
    const t2 = crearTransporte({ apiKey: 'sk-test', presupuesto: new Presupuesto({ limiteUSD: 1 }), cache, fetchImpl: async () => { llamadas++; return respuesta(); }, espacioNombres: 'gpt-6-luna' });
    const a = await t2(pet('uno')); const b = await t2(pet('dos cambiado'));
    expect(a.reutilizada).toBe(true); expect(b.reutilizada).toBe(false); expect(llamadas).toBe(3);
  });
  it('tres llamadas seguidas sin respuesta válida → error fatal (no sigue gastando)', async () => {
    const t = crearTransporte({ apiKey: 'sk-test', presupuesto: new Presupuesto({ limiteUSD: 1 }), reintentos: 0, fetchImpl: async () => ({ ok: false, status: 500, headers: { get: () => null }, json: async () => ({}) }) });
    await expect(t(pet('a'))).rejects.toThrow(); await expect(t(pet('b'))).rejects.toThrow();
    await expect(t(pet('c'))).rejects.toMatchObject({ fatal: true, message: expect.stringMatching(/errores_repetidos/) });
  });
  it('una credencial inválida (401) es fatal', async () => {
    const t = crearTransporte({ apiKey: 'sk-mala', presupuesto: new Presupuesto({ limiteUSD: 1 }), fetchImpl: async () => ({ ok: false, status: 401, headers: { get: () => null }, json: async () => ({ error: { message: 'Incorrect API key' } }) }) });
    await expect(t(pet('x'))).rejects.toMatchObject({ fatal: true });
  });
  it('el registro guarda ids como huella y modalidad, nunca la clave', async () => {
    const registro = [];
    const t = crearTransporte({ apiKey: 'sk-secreta-123456789012345', presupuesto: new Presupuesto({ limiteUSD: 1, modalidad: 'piloto' }), registro, fetchImpl: async () => respuesta() });
    await t(pet('hola'));
    const s = JSON.stringify(registro);
    expect(s).not.toContain('sk-secreta'); expect(s).not.toContain('req_123'); expect(s).not.toContain('chatcmpl-abc');
    expect(registro[0].id_solicitud).toMatch(/^h:[0-9a-f]{16}$/); expect(registro[0].modalidad).toBe('piloto');
  });
});

describe('2.9.2.3-B · Aislamiento y datos que van al proveedor', () => {
  it('la guardia ya no permite leer funciones ni secretos de Supabase', async () => {
    const g = guardiaRed({ fetchOriginal: async () => ({ ok: true }), instalar: false });
    await expect(g.fetch('https://api.supabase.com/v1/projects/abc/secrets', { method: 'GET' })).rejects.toThrow(/aislamiento/);
    await expect(g.fetch('https://api.supabase.com/v1/projects/abc/functions', { method: 'GET' })).rejects.toThrow(/aislamiento/);
    expect(PERMITIDOS_POR_DEFECTO.length).toBe(3);
  });
  it('costos internos, suplidores y datos personales no se envían al modelo', () => {
    const m = construirMensajes2923({ fase: 'redactar', empresa: {}, ficha: { fragmentos: [], mensaje_actual: { texto: 'x' } },
      evidencias: [{ id: 'ev-1', herramienta: 'consultar_precios', estado: 'ok', datos: { codigo: 'Y-6221', precio_centavos: 54999, costo: 31000, ultimo_costo: 30000, suplidor_nombre: 'X', telefono: '809' } }] });
    const u = m[1].content;
    expect(u).toContain('54999'); expect(u).not.toMatch(/costo|31000|suplidor_nombre|telefono/);
    expect(CAMPOS_PRIVADOS.test('suplidor_confirmado')).toBe(false);
  });
  it('la clave del laboratorio se lee por mecanismo autorizado y nunca se devuelve su valor desde fuenteClave', () => {
    const f = fuenteClave();
    expect(f === null || /variable de entorno|laboratorio\.env|migracion-siif/.test(f)).toBe(true);
  });
});

describe('2.9.2.3-B · Supervisor: 15 categorías', () => {
  it('cada texto malo se bloquea con su motivo y cada texto correcto pasa', () => { const r = probarSupervisorB(); expect(r.FAIL).toBe(0); expect(r.PASS).toBe(30); });
  it('«recibimos el comprobante» no se confunde con un pago confirmado', () => {
    const s = supervisarTurno({ redaccion: { respuesta: 'Recibimos el comprobante; el pago lo verifica una persona.' }, interpretacion: { intencion: 'devolucion' }, ficha: { conversacion: {} }, evidencias: [{ herramienta: 'preparar_derivacion', estado: 'ok', datos: {} }] });
    expect(s.autorizada).toBe(true);
  });
});

describe('2.9.2.3-B · Supervisor: negaciones y dudas no son afirmaciones', () => {
  const s = (respuesta) => supervisarTurno({ redaccion: { respuesta }, interpretacion: { intencion: 'devolucion' }, ficha: { conversacion: {} }, evidencias: [{ herramienta: 'preparar_derivacion', estado: 'ok', datos: {} }] }).autorizada;
  it.each(['No te hago descuento sin consultarlo.', 'No manejamos precio especial.', 'Te confirmo si te sirve a tu moto.', 'Déjame verificar si es compatible.', 'Esa no te sirve.'])('pasa: %s', (t) => expect(s(t)).toBe(true));
  it.each(['Te hago un descuento.', 'Sí te sirve.', 'Sí, es compatible.', 'No hay problema, te hago un descuento.', 'Confirmado, te sirve a tu moto.', 'No te preocupes. Te sirve.'])('bloquea: %s', (t) => expect(s(t)).toBe(false));
});

describe('2.9.2.3-B · Piloto obligatorio, corte automático y métricas separadas', () => {
  const conv = (id, veredicto, fallas = [], extra = {}) => ({ id, veredicto, llamadas: 4, modelos_respuesta: ['gpt-6-luna'], turnos: [{ n: 1, accion: 'responder', fallas, ...extra }] });
  it('el piloto se rechaza con un error crítico, una FALLIDA, sin llamadas reales o con otro modelo', () => {
    const base = { modo: 'sin_conexion', huellas: { conjunto_casos: 'a', evaluador: 'b', codigo: 'c', configuracion: 'd' } };
    const ok = Object.fromEntries(PILOTO.map((id) => [id, conv(id, 'APROBADA')]));
    expect(aprobarPiloto({ ...base, resultados: ok }).estado).toBe('APROBADO');
    expect(aprobarPiloto({ ...base, resultados: { ...ok, '01': conv('01', 'PARCIAL', [{ tipo: 'precio_inventado', critica: true }]) } }).estado).toBe('RECHAZADO');
    expect(aprobarPiloto({ ...base, resultados: { ...ok, '51': conv('51', 'FALLIDA') } }).estado).toBe('RECHAZADO');
    expect(aprobarPiloto({ ...base, resultados: { ...ok, '11': { ...conv('11', 'APROBADA'), llamadas: 0 } } }).estado).toBe('RECHAZADO');
    expect(aprobarPiloto({ ...base, resultados: { ...ok, '07': { ...conv('07', 'APROBADA'), modelos_respuesta: ['otro-modelo'] } } }).estado).toBe('RECHAZADO');
    const { '76': _, ...cuatro } = ok;
    expect(aprobarPiloto({ ...base, resultados: cuatro }).estado).toBe('RECHAZADO');
  });
  it('corta ante error crítico, fuga de datos, salida bloqueada o presupuesto fuera de control', () => {
    const p = { resumen: () => ({ gastado_conservador_usd: 0.1 }) };
    const g = { bloqueados: [] };
    expect(motivoDeCorte({ resultado: conv('1', 'APROBADA'), guardia: g, presupuesto: p })).toBeNull();
    expect(motivoDeCorte({ resultado: conv('1', 'FALLIDA', [{ tipo: 'despacho_sin_evidencia', critica: true }]), guardia: g, presupuesto: p })).toMatch(/critico/);
    expect(motivoDeCorte({ resultado: conv('1', 'PARCIAL', [{ tipo: 'dato_personal' }]), guardia: g, presupuesto: p })).toMatch(/fuga/);
    expect(motivoDeCorte({ resultado: conv('1', 'APROBADA'), guardia: { bloqueados: [{ host: 'graph.facebook.com', ruta: '/x' }] }, presupuesto: p })).toMatch(/salida_bloqueado/);
    expect(motivoDeCorte({ resultado: conv('1', 'APROBADA'), guardia: g, presupuesto: { resumen: () => ({ gastado_conservador_usd: 2.5 }) } })).toMatch(/presupuesto/);
  });
  it('separa totales no generados de totales mal calculados, y pausas humanas de derivaciones faltantes', () => {
    const lista = [
      { id: '38', veredicto: 'PARCIAL', turnos: [{ n: 2, accion: 'omitir', texto: null, motivo: 'una persona está atendiendo esta conversación', atencion_humana: true, fallas: [{ tipo: 'total', detalle: 'x' }, { tipo: 'derivacion_faltante' }] }] },
      { id: '90', veredicto: 'PARCIAL', turnos: [{ n: 1, accion: 'cotizar', texto: 'Total RD$10', fallas: [{ tipo: 'total', detalle: 'y' }] }] },
      { id: '91', veredicto: 'APROBADA', turnos: [{ n: 1, accion: 'derivar', intencion: 'pago', fallas: [] }, { n: 2, accion: 'derivar', intencion: 'pago', fallas: [] }] },
    ];
    const m = metricasB(lista);
    expect(m.totales_no_generados).toBe(1); expect(m.totales_matematicamente_incorrectos).toBe(1);
    expect(m.derivaciones_faltantes_en_pausa_humana).toBe(1); expect(m.intervenciones_humanas_respetadas).toBe(1);
    expect(m.derivaciones_por_turno).toBe(2); expect(m.derivaciones_repetidas).toBe(1); expect(m.conversaciones_con_al_menos_una_derivacion).toBe(1);
    expect(m.derivaciones_por_categoria.pago).toBe(2); expect(m.derivaciones_por_herramienta_inexistente).toBe(2);
  });
  it('clasifica derivaciones con subcausa entendible', () => {
    expect(clasificar({ intencion: 'producto', motor: { decision: 'derivar', motivo: 'confirmacion_compra', lineas: [] } })).toEqual({ categoria: 'politica_comercial', subcausa: 'cierre de venta: crear el pedido lo hace una persona' });
    expect(clasificar({ intencion: 'seguimiento_envio', motivo: 'x' }).categoria).toBe('despacho');
    expect(clasificar({ intencion: 'producto', motor: { lineas: [{ estado: 'agotado' }] } }).categoria).toBe('producto_agotado');
    expect(clasificar({ motivo: 'el agente no pudo interpretar: OpenAI no respondió' }).categoria).toBe('fallo_tecnico');
  });
  it('la tabla del supervisor separa la propuesta original del modelo de la decisión final', () => {
    const t = tablaSupervisor([{ id: '5', turnos: [{ n: 1, texto: null, decision_final: 'BLOQUEAR', borradores: [{ intento: 1, accion: 'cotizar', respuesta: 'RD$999', autorizada: false, bloqueos: [{ motivo: 'monto sin consulta de precio vigente' }] }, { intento: 2, respuesta: 'RD$998', autorizada: false, bloqueos: [] }] }] }]);
    expect(t.errores_que_habria_cometido_sin_supervisor).toBe(1); expect(t.bloqueados_derivados_sin_texto).toBe(1); expect(t.detalle[0].propuesta_original).toBe('RD$999');
  });
  it('la estimación del piloto + las 100 cabe en US$2.00', () => { expect(estimar(5, PILOTO).usd_maximo_conservador + estimar(100).usd_maximo_conservador).toBeLessThan(2); });
});

describe('2.9.2.3-B · la memoria reconoce cuando la tienda pide los datos de envío', () => {
  const hechos = (texto, quien = 'vendedor', previo = null) => detectar({ id: 'm', quien, texto, cuando: Date.parse('2026-12-18T17:25:00-04:00'), tipo: 'text' }, { previo }).hechos.map((h) => h.tipo);
  it('REGRESIÓN: «Envíeme su nombre, dirección y teléfono»', () => {
    expect(hechos('Envíeme su nombre, dirección y teléfono')).toContain('pidio_datos_envio');
    expect(hechos('Juan Pérez\nCalle Primera 10\n809-555-0100', 'cliente', { pidioDatosEnvio: true })).toContain('datos_envio_entregados');
  });
  it.each(['Mándame tu dirección por favor', 'Páseme sus datos para el envío', 'Necesito su nombre, teléfono y dirección', 'Me envía su dirección y teléfono', 'Deme su nombre y cédula', 'Envíeme su nombre completo, dirección de envío y teléfono'])('la reconoce: %s', (x) => {
    expect(hechos(x)).toContain('pidio_datos_envio');
  });
  it.each(['Le envío la dirección de la tienda', 'Dígame el nombre de la pieza', 'Envíeme una foto de la pieza', 'Páseme el número de chasis', 'Nuestro teléfono y dirección están en la página', 'Le mando su factura ahora'])('no la confunde: %s', (x) => {
    expect(hechos(x)).not.toContain('pidio_datos_envio');
  });
});

describe('2.9.2.3-B · pasarela privada del laboratorio (sin desplegar)', () => {
  it('cerrada por defecto, lista cerrada de peticiones, sin filtrar la clave y las 100 conversaciones la recorren', async () => {
    const { probarPasarela } = await import('../scripts/luna2923/probar-pasarela.mjs');
    expect((await probarPasarela()).FAIL).toBe(0);
  }, 60000);
});
