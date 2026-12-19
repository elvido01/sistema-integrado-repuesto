// Luna 2.9.2.3 — transporte a la API de OpenAI para GPT-6 Luna REAL (solo scripts locales).
//
// - Presupuesto ACUMULADO y preventivo: antes de cada llamada se reserva el costo máximo
//   posible de esa llamada; si no cabe en el límite, no se llama.
// - Caché persistente de respuestas pagadas (clave = hash de la petición): reanudar un examen
//   no vuelve a pagar llamadas ya hechas.
// - Tiempo de espera, reintentos con espera (429/5xx/timeout, respeta Retry-After).
// - Registro SANITIZADO: sin clave, sin datos personales; usage real informado por la API.
// - Nunca cambia de modelo en silencio: si la API responde con otro modelo, se marca.

import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, appendFileSync, writeFileSync, existsSync, mkdirSync, renameSync, openSync, closeSync, statSync, unlinkSync } from 'node:fs';
import { dirname } from 'node:path';
import { sinDatosPersonales } from '../luna2922/contexto.mjs';

/** Tarifa oficial verificada (developers.openai.com/docs/models/gpt-6-luna, 19/12/2026), US$ por millón. */
export const TARIFA_OFICIAL = { modelo: 'gpt-6-luna', entrada: 0.10, entrada_cache: 0.01, escritura_cache: 0.125, salida: 0.50,
  fuente: 'https://developers.openai.com/docs/models/gpt-6-luna', verificada: '2026-12-19' };

/** Costo real de un usage. «conservador» cobra toda entrada no cacheada como escritura de caché. */
export function costoUsage(u, t = TARIFA_OFICIAL) {
  const entrada = u?.prompt_tokens || 0, cache = u?.prompt_tokens_details?.cached_tokens || 0, salida = u?.completion_tokens || 0;
  const oficial = ((entrada - cache) * t.entrada + cache * t.entrada_cache + salida * t.salida) / 1e6;
  const conservador = ((entrada - cache) * t.escritura_cache + cache * t.entrada_cache + salida * t.salida) / 1e6;
  return { entrada, cache, salida, oficial, conservador };
}

const hash = (x) => createHash('sha256').update(typeof x === 'string' ? x : JSON.stringify(x)).digest('hex');
export { hash };

function escribirAtomico(ruta, contenido) {
  mkdirSync(dirname(ruta), { recursive: true });
  const tmp = ruta + '.tmp';
  writeFileSync(tmp, contenido);
  for (let i = 0; ; i++) { // Windows: un lector puede tener el archivo abierto un instante (EPERM/EBUSY)
    try { renameSync(tmp, ruta); return; } catch (e) { if (i >= 20 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20); }
  }
}

/** Bloqueo entre procesos (archivo .lock creado en exclusiva). Un bloqueo de más de 30 s se
 *  considera abandonado (proceso muerto) y se retira. */
function conBloqueo(ruta, fn) {
  if (!ruta) return fn();
  const lock = ruta + '.lock';
  mkdirSync(dirname(ruta), { recursive: true });
  const t0 = Date.now();
  for (;;) {
    try { closeSync(openSync(lock, 'wx')); break; }
    catch (e) {
      if (!['EEXIST', 'EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e; // Windows: un .lock que otro proceso está borrando da EPERM
      try { if (Date.now() - statSync(lock).mtimeMs > 30000) { unlinkSync(lock); continue; } } catch { /* otro proceso lo quitó */ }
      if (Date.now() - t0 > 20000) throw Object.assign(new Error('presupuesto_bloqueado: no se pudo tomar el bloqueo del presupuesto'), { presupuesto: true });
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }
  }
  try { return fn(); } finally { try { unlinkSync(lock); } catch { /* ya no está */ } }
}

/**
 * Presupuesto acumulado PERSISTENTE y seguro entre procesos.
 * - Cada llamada RESERVA su costo máximo (escrito en el archivo, bajo bloqueo) antes de salir;
 *   dos procesos a la vez no pueden pasarse del límite.
 * - Al terminar, la reserva se cambia por el costo real (conservador). Una reserva abandonada
 *   (proceso muerto, más de 10 min) se cobra entera: nunca se «devuelve» dinero que pudo gastarse.
 * - Libro por modalidad (verificacion / piloto / examen / morla / envio / memoria).
 * - No hay forma de reiniciar el contador desde el código: el archivo solo crece.
 */
export class Presupuesto {
  constructor({ limiteUSD = 2, archivo = null, modalidad = 'sin_modalidad' } = {}) {
    this.limite = limiteUSD; this.archivo = archivo; this.modalidad = modalidad;
    this.mem = { limite_usd: limiteUSD, gastado_usd: 0, gastado_oficial_usd: 0, llamadas: 0, reservas: {}, por_modalidad: {}, abandonadas_cobradas: 0 };
    this.#leer();
  }
  #leer() {
    if (this.archivo && existsSync(this.archivo)) { const d = JSON.parse(readFileSync(this.archivo, 'utf8')); this.mem = { reservas: {}, por_modalidad: {}, abandonadas_cobradas: 0, ...d, limite_usd: this.limite }; }
    return this.mem;
  }
  #escribir() { this.mem.actualizado = new Date().toISOString(); if (this.archivo) escribirAtomico(this.archivo, JSON.stringify(this.mem, null, 1)); }
  #transaccion(fn) { return conBloqueo(this.archivo, () => { this.#leer(); const r = fn(this.mem); this.#escribir(); return r; }); }
  #ver() { return conBloqueo(this.archivo, () => this.#leer()); }
  get gastado() { return this.#ver().gastado_usd; }
  get gastado_oficial() { return this.#ver().gastado_oficial_usd; }
  get llamadas() { return this.#ver().llamadas; }
  get reservado() { return Object.values(this.#ver().reservas || {}).reduce((s, r) => s + r.usd, 0); }
  resumen() { const m = this.#ver(); return { limite_usd: this.limite, gastado_conservador_usd: +m.gastado_usd.toFixed(6), gastado_oficial_usd: +m.gastado_oficial_usd.toFixed(6), llamadas_pagadas: m.llamadas, reservas_abiertas: Object.keys(m.reservas || {}).length, abandonadas_cobradas: m.abandonadas_cobradas, por_modalidad: m.por_modalidad }; }
  /** Reserva el máximo; devuelve la función que libera (sin cobrar). Lanza presupuesto_agotado. */
  reservar(maximo) {
    const id = randomUUID();
    this.#transaccion((m) => {
      for (const [k, r] of Object.entries(m.reservas)) if (Date.now() - Date.parse(r.en) > 600000) { m.gastado_usd += r.usd; m.gastado_oficial_usd += r.usd; m.abandonadas_cobradas++; delete m.reservas[k]; }
      const comprometido = m.gastado_usd + Object.values(m.reservas).reduce((s, r) => s + r.usd, 0);
      if (comprometido + maximo > this.limite) { const e = new Error(`presupuesto_agotado: gastado US$${m.gastado_usd.toFixed(4)} + reservado + esta llamada (máx. US$${maximo.toFixed(4)}) supera el límite US$${this.limite}`); e.presupuesto = true; throw e; }
      m.reservas[id] = { usd: maximo, pid: process.pid, modalidad: this.modalidad, en: new Date().toISOString() };
    });
    let liberada = false;
    return () => { if (liberada) return; liberada = true; this.#transaccion((m) => { delete m.reservas[id]; }); };
  }
  /** Cobra un costo real. */
  cargar(costo) {
    this.#transaccion((m) => {
      m.gastado_usd += costo.conservador; m.gastado_oficial_usd += costo.oficial; m.llamadas++;
      const pm = m.por_modalidad[this.modalidad] ||= { llamadas: 0, oficial_usd: 0, conservador_usd: 0 };
      pm.llamadas++; pm.oficial_usd = +(pm.oficial_usd + costo.oficial).toFixed(7); pm.conservador_usd = +(pm.conservador_usd + costo.conservador).toFixed(7);
    });
  }
}

/** Caché persistente de respuestas pagadas (JSONL). */
export class CacheRespuestas {
  constructor(archivo = null) {
    this.archivo = archivo; this.m = new Map();
    if (archivo && existsSync(archivo)) for (const l of readFileSync(archivo, 'utf8').split('\n').filter(Boolean)) { const x = JSON.parse(l); this.m.set(x.clave, x); }
  }
  get(clave) { return this.m.get(clave) || null; }
  set(clave, valor) { const x = { clave, ...valor }; this.m.set(clave, x); if (this.archivo) { mkdirSync(dirname(this.archivo), { recursive: true }); appendFileSync(this.archivo, JSON.stringify(x) + '\n'); } }
  get tamano() { return this.m.size; }
}

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * crearTransporte({ apiKey, presupuesto, cache, registro, fetchImpl, base, timeoutMs, reintentos, maxSalida, espacioNombres, maxErroresSeguidos })
 * → async (peticion) → { json, modelo, usage, costo, ms, reutilizada, intentos }
 *
 * Caché: la clave es la PETICIÓN EXACTA (modelo, mensajes, esquema, límite de salida) + espacioNombres.
 * Si cambia el código o el contexto, cambian solo las peticiones afectadas: las demás se reutilizan
 * (una respuesta guardada es la respuesta genuina a esa petición exacta). Cambiar el modelo invalida todo.
 * Errores repetidos: maxErroresSeguidos llamadas seguidas sin respuesta válida → error fatal (no gasta en vano).
 */
export function crearTransporte({ apiKey, presupuesto, cache = new CacheRespuestas(), registro = [], fetchImpl = globalThis.fetch, base = 'https://api.openai.com/v1',
  timeoutMs = 45000, reintentos = 2, maxSalida = 900, espacioNombres = '', maxErroresSeguidos = 3 } = {}) {
  if (!presupuesto) throw new Error('transporte sin presupuesto');
  let erroresSeguidos = 0;
  const transporte = async function transporte(peticion) {
    try { const r = await llamada(peticion); erroresSeguidos = 0; return r; }
    catch (e) {
      if (e.fatal || e.presupuesto) throw e;
      if (++erroresSeguidos >= maxErroresSeguidos) throw Object.assign(new Error(`errores_repetidos: ${erroresSeguidos} llamadas seguidas sin respuesta válida (último: ${String(e.message).slice(0, 160)})`), { fatal: true });
      throw e;
    }
  };
  transporte.erroresSeguidos = () => erroresSeguidos;
  return transporte;
  async function llamada(peticion) {
    const clave = hash({ ns: espacioNombres, peticion });
    const previa = cache.get(clave);
    if (previa) { registro.push({ ...previa.registro, reutilizada: true, en: new Date().toISOString() }); return { ...previa.resultado, reutilizada: true, costo: { ...previa.resultado.costo, oficial: 0, conservador: 0 } }; }
    if (!apiKey) throw Object.assign(new Error('falta OPENAI_API_KEY'), { fatal: true });
    // Reserva: costo máximo posible de esta llamada (entrada estimada ×1.2 + salida máxima), a tarifa conservadora.
    const entradaEst = Math.ceil(JSON.stringify(peticion.messages).length / 3);
    const maximo = ((entradaEst * 1.2) * TARIFA_OFICIAL.escritura_cache + maxSalida * TARIFA_OFICIAL.salida) / 1e6;
    const liberar = presupuesto.reservar(maximo);
    let ultimoError = null;
    try {
      for (let intento = 1; intento <= reintentos + 1; intento++) {
        const t0 = performance.now();
        const ctl = new AbortController();
        const reloj = setTimeout(() => ctl.abort(), timeoutMs);
        try {
          const r = await fetchImpl(`${base}/chat/completions`, { method: 'POST', signal: ctl.signal,
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` }, body: JSON.stringify(peticion) });
          const ms = Math.round(performance.now() - t0);
          if (r.status === 429 || r.status >= 500) {
            ultimoError = `HTTP ${r.status}`;
            const ra = Number(r.headers?.get?.('retry-after')) || 0;
            registro.push({ en: new Date().toISOString(), error: ultimoError, intento, ms });
            if (intento <= reintentos) { await esperar(Math.min(20000, (ra ? ra * 1000 : 1500 * 2 ** (intento - 1)))); continue; }
            break;
          }
          const json = await r.json().catch(() => null);
          if (!r.ok) { // 4xx: error del contrato (no se reintenta: se pagaría igual)
            const msg = String(json?.error?.message || `HTTP ${r.status}`).slice(0, 300);
            registro.push({ en: new Date().toISOString(), error: msg, intento, ms, status: r.status });
            throw Object.assign(new Error(`OpenAI ${r.status}: ${msg}`), { fatal: r.status === 401 || r.status === 403 || r.status === 404 });
          }
          const costo = costoUsage(json.usage);
          presupuesto.cargar(costo);
          const contenido = json.choices?.[0]?.message?.content || '';
          const reg = { en: new Date().toISOString(), modalidad: presupuesto.modalidad, modelo_pedido: peticion.model, modelo_respuesta: json.model, ms, intento, reintentos: intento - 1, usage: json.usage,
            id_solicitud: idSeguro(r.headers?.get?.('x-request-id')), id_respuesta: idSeguro(json.id),
            costo_oficial_usd: +costo.oficial.toFixed(7), costo_conservador_usd: +costo.conservador.toFixed(7),
            esquema: peticion.response_format?.json_schema?.name || null, finish: json.choices?.[0]?.finish_reason || null,
            solicitud: peticion.messages.map((m) => ({ rol: m.role, caracteres: m.content.length, extracto: sinDatosPersonales(m.content.slice(-600)) })),
            respuesta: sinDatosPersonales(contenido).slice(0, 2000) };
          registro.push(reg);
          const resultado = { json, modelo: json.model, usage: json.usage, costo, ms, intentos: intento };
          cache.set(clave, { resultado, registro: reg });
          return { ...resultado, reutilizada: false };
        } catch (e) {
          // Un tiempo agotado pudo haberse cobrado: se carga el máximo (conservador).
          if (e.name === 'AbortError') { presupuesto.cargar({ oficial: maximo, conservador: maximo }); ultimoError = 'tiempo de espera agotado'; registro.push({ en: new Date().toISOString(), error: ultimoError, intento, cobrado_por_precaucion: true, modalidad: presupuesto.modalidad, costo_oficial_usd: +maximo.toFixed(7) }); if (intento <= reintentos) { await esperar(1500 * intento); continue; } break; }
          throw e;
        } finally { clearTimeout(reloj); }
      }
      throw new Error('OpenAI no respondió: ' + ultimoError);
    } finally { liberar(); }
  }
}

/** Identificador sanitizado: huella corta (permite cruzar con el panel del proveedor sin exponer el id). */
function idSeguro(x) { return x ? 'h:' + hash(String(x)).slice(0, 16) : null; }
