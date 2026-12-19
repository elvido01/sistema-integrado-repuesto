// Luna 2.9.2.3 — transporte a la API de OpenAI para GPT-6 Luna REAL (solo scripts locales).
//
// - Presupuesto ACUMULADO y preventivo: antes de cada llamada se reserva el costo máximo
//   posible de esa llamada; si no cabe en el límite, no se llama.
// - Caché persistente de respuestas pagadas (clave = hash de la petición): reanudar un examen
//   no vuelve a pagar llamadas ya hechas.
// - Tiempo de espera, reintentos con espera (429/5xx/timeout, respeta Retry-After).
// - Registro SANITIZADO: sin clave, sin datos personales; usage real informado por la API.
// - Nunca cambia de modelo en silencio: si la API responde con otro modelo, se marca.

import { createHash } from 'node:crypto';
import { readFileSync, appendFileSync, writeFileSync, existsSync, mkdirSync, renameSync } from 'node:fs';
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
  renameSync(tmp, ruta);
}

/** Presupuesto acumulado persistente (sobrevive a reinicios). */
export class Presupuesto {
  constructor({ limiteUSD = 2, archivo = null } = {}) {
    this.limite = limiteUSD; this.archivo = archivo;
    const d = archivo && existsSync(archivo) ? JSON.parse(readFileSync(archivo, 'utf8')) : {};
    this.gastado = d.gastado_usd || 0; this.gastado_oficial = d.gastado_oficial_usd || 0; this.llamadas = d.llamadas || 0; this.reservado = 0;
  }
  guardar() { if (this.archivo) escribirAtomico(this.archivo, JSON.stringify({ limite_usd: this.limite, gastado_usd: +this.gastado.toFixed(6), gastado_oficial_usd: +this.gastado_oficial.toFixed(6), llamadas: this.llamadas, actualizado: new Date().toISOString() }, null, 1)); }
  reservar(maximo) {
    if (this.gastado + this.reservado + maximo > this.limite) { const e = new Error(`presupuesto_agotado: gastado US$${this.gastado.toFixed(4)} + esta llamada (máx. US$${maximo.toFixed(4)}) supera el límite US$${this.limite}`); e.presupuesto = true; throw e; }
    this.reservado += maximo;
    return () => { this.reservado -= maximo; };
  }
  cargar(costo) { this.gastado += costo.conservador; this.gastado_oficial += costo.oficial; this.llamadas++; this.guardar(); }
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
 * crearTransporte({ apiKey, presupuesto, cache, registro, fetchImpl, base, timeoutMs, reintentos, maxSalida, espacioNombres })
 * → async (peticion) → { json, modelo, usage, costo, ms, reutilizada, intentos }
 */
export function crearTransporte({ apiKey, presupuesto, cache = new CacheRespuestas(), registro = [], fetchImpl = globalThis.fetch, base = 'https://api.openai.com/v1',
  timeoutMs = 45000, reintentos = 2, maxSalida = 900, espacioNombres = '' } = {}) {
  if (!presupuesto) throw new Error('transporte sin presupuesto');
  return async function transporte(peticion) {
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
          const reg = { en: new Date().toISOString(), modelo_pedido: peticion.model, modelo_respuesta: json.model, ms, intento, usage: json.usage,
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
          if (e.name === 'AbortError') { presupuesto.cargar({ oficial: maximo, conservador: maximo }); ultimoError = 'tiempo de espera agotado'; registro.push({ en: new Date().toISOString(), error: ultimoError, intento }); if (intento <= reintentos) { await esperar(1500 * intento); continue; } break; }
          throw e;
        } finally { clearTimeout(reloj); }
      }
      throw new Error('OpenAI no respondió: ' + ultimoError);
    } finally { liberar(); }
  };
}
