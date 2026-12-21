// Luna 2.9.2.3 — proveedor GPT-6 Luna REAL para el orquestador 2.9.2.2.
//
// Mismo contrato que el simulado: interpretar(ficha) / redactar(ficha, interpretacion, evidencias, bloqueos).
// Dos llamadas por turno (+1 si el supervisor pide regenerar). Usa contratoOpenAI (el mismo de
// producción: reasoning_effort 'none', max_completion_tokens). Exige autorizacion === true.
// Si la API devuelve un modelo distinto al pedido, se detiene (no se sustituye en silencio).

import { contratoOpenAI, LUNA } from '../crmModelos.mjs';
import { construirMensajes2923, ESQUEMA_INTERPRETACION_2923, ESQUEMA_REDACCION_2923 } from './prompt.mjs';

export function proveedorGPT6LunaReal({ autorizacion = false, transporte, empresa = null, modelo = LUNA, maxSalida = 900 } = {}) {
  const p = { nombre: `${modelo} (REAL)`, modelo, real: true, llamadas: 0, reutilizadas: 0, tokens: { entrada: 0, entrada_cache: 0, salida: 0 },
    costo_oficial: 0, costo_conservador: 0, modelos_respuesta: new Set(), errorFatal: null, ultimo: [] };
  const llamar = async (fase, mensajes, esquema) => {
    if (autorizacion !== true) throw new Error('pago_no_autorizado');
    if (typeof transporte !== 'function') throw new Error('proveedor real sin transporte');
    let r;
    try {
      r = await transporte(contratoOpenAI({ model: modelo, messages: mensajes, response_format: { type: 'json_schema', json_schema: esquema }, max_tokens: maxSalida }));
    } catch (e) {
      if (e.presupuesto || e.fatal) p.errorFatal = e.message;
      throw e;
    }
    p.llamadas++; if (r.reutilizada) p.reutilizadas++;
    const u = r.usage || {};
    p.tokens.entrada += u.prompt_tokens || 0; p.tokens.entrada_cache += u.prompt_tokens_details?.cached_tokens || 0; p.tokens.salida += u.completion_tokens || 0;
    p.costo_oficial += r.costo?.oficial || 0; p.costo_conservador += r.costo?.conservador || 0;
    if (r.modelo) p.modelos_respuesta.add(r.modelo);
    if (r.modelo && !String(r.modelo).startsWith(modelo)) { p.errorFatal = `la API respondió con otro modelo (${r.modelo}) en vez de ${modelo}`; throw new Error(p.errorFatal); }
    p.ultimo.push({ fase, modelo: r.modelo, ms: r.ms, usage: u, reutilizada: !!r.reutilizada, costo_oficial: r.costo?.oficial || 0 });
    const txt = r.json?.choices?.[0]?.message?.content || '';
    try { return JSON.parse(txt); } catch { throw new Error('respuesta del modelo no es JSON válido'); }
  };
  p.nuevoTurno = () => { p.ultimo = []; };
  p.interpretar = async (ficha) => {
    p.ultimo = [];
    const d = await llamar('interpretar', construirMensajes2923({ fase: 'interpretar', empresa, ficha }), ESQUEMA_INTERPRETACION_2923);
    return { intencion: d.intencion, objetivo: d.objetivo, herramientas: (d.herramientas || []).map((h) => ({ nombre: h.nombre, args: h.args || {} })), faltante: d.faltante || [] };
  };
  p.redactar = async (ficha, interpretacion, evidencias, bloqueos = []) => {
    const d = await llamar(bloqueos.length ? 'regenerar' : 'redactar', construirMensajes2923({ fase: 'redactar', empresa, ficha, evidencias, bloqueos }), ESQUEMA_REDACCION_2923);
    return { accion: d.accion, respuesta: d.respuesta ?? null, afirmaciones: d.afirmaciones || [], resumen_interno: d.resumen_interno ?? null, justificacion: d.justificacion || null };
  };
  return p;
}

/** Transporte SIN CONEXIÓN para pruebas técnicas: respuestas del proveedor simulado con forma de la API.
 *  Marca todo como «sin-conexion»: NUNCA se contabiliza como ejecución real. */
export function transporteSinConexion(simulado, { modelo = LUNA } = {}) {
  const t = async (peticion) => {
    const esquema = peticion.response_format?.json_schema?.name;
    const usuario = peticion.messages[1].content;
    const ficha = JSON.parse(usuario.match(/FICHA COMERCIAL[^\n]*\n(\{[\s\S]*?\})\n\nHISTORIAL/)[1]);
    ficha.mensaje_actual = { texto: (usuario.match(/MENSAJE ACTUAL DEL CLIENTE[^\n]*\n<<<\n([\s\S]*?)\n>>>/) || [])[1] || '' };
    ficha.mensaje_actual.texto_completo = ficha.mensaje_actual.texto;
    ficha.fragmentos = [];
    let contenido;
    if (esquema === 'interpretacion') {
      const i = await simulado.interpretar(ficha);
      const vacios = { mensaje: null, referencia: null, codigo: null, termino: null, marca: null, modelo: null, motivo: null, tipo: null, descripcion: null };
      contenido = { ...i, herramientas: i.herramientas.map((h) => ({ nombre: h.nombre, args: { ...vacios, ...h.args } })) };
    } else {
      contenido = { accion: 'derivar', respuesta: 'Déjame confirmarlo con el equipo.', afirmaciones: [], resumen_interno: 'prueba sin conexión', justificacion: 'prueba técnica sin conexión' };
    }
    return { json: { model: modelo, choices: [{ message: { content: JSON.stringify(contenido) }, finish_reason: 'stop' }], usage: { prompt_tokens: 0, completion_tokens: 0 } },
      modelo, usage: { prompt_tokens: 0, completion_tokens: 0 }, costo: { oficial: 0, conservador: 0 }, ms: 0, reutilizada: false, sin_conexion: true };
  };
  t.sinConexion = true;
  return t;
}
