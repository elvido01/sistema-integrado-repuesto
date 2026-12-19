// Luna 2.9.2.2 — VERSIÓN A: lo que hace HOY el agente publicado antes de llamar al modelo.
//
// Reproduce, en el mismo orden, las reglas de crm-agente (atender) y hermes-sugerir que
// contestan SIN GPT-6 Luna (modelo = 'codigo'), con las MISMAS funciones publicadas de
// agenteRespuesta.mjs. Si ninguna regla contesta, el turno lo redactaría GPT-6 Luna: aquí
// queda como «modelo» (NO VERIFICABLE sin una llamada de pago).
// Solo lectura de funciones: no toca el agente publicado.

import { pidePersona, temaDeDinero, esOfertaDeSuplidor, faltaModelo, faltaPieza, piezaGenerica, respuestaFija, respuestaHorario,
  respuestaEnvio, respuestaUbicacion, esCharla, escogeOpcion, respondeComplemento, confirmaEscogida, esAutomatico } from '../agenteRespuesta.mjs';

export const PAUSA_HUMANA_MS = 6 * 3600000;

/**
 * historial: [{ quien:'cliente'|'vendedor'|'luna', texto, cuando }] anteriores · pregunta: texto actual.
 * → { decision: 'respondio'|'escalo'|'no_responder'|'omitido'|'modelo', texto, regla, modelo }
 */
export function turnoActual({ pregunta, historial = [], tienda = {}, ahora = Date.now() }) {
  const persona = historial.filter((h) => h.quien === 'vendedor').at(-1);
  if (persona && ahora - persona.cuando < PAUSA_HUMANA_MS) return { decision: 'omitido', texto: null, regla: 'crm_agente_puede: una persona está atendiendo', modelo: null };
  if (pidePersona(pregunta)) return { decision: 'escalo', texto: null, regla: 'pidePersona', modelo: 'codigo' };
  if (temaDeDinero(pregunta)) return { decision: 'escalo', texto: null, regla: 'temaDeDinero', modelo: 'codigo' };
  if (esOfertaDeSuplidor(pregunta)) return { decision: 'no_responder', texto: null, regla: 'esOfertaDeSuplidor', modelo: 'codigo' };
  const charla = historial.filter((h) => h.quien === 'cliente' || !esAutomatico(h.texto));
  const nuestros = charla.filter((h) => h.quien !== 'cliente');
  const ultimo = nuestros.at(-1)?.texto || '';
  const escogio = respondeComplemento(pregunta, ultimo) || escogeOpcion(pregunta, ultimo);
  if (escogio) return { decision: 'respondio', texto: confirmaEscogida(escogio, tienda.crm_agente_info), regla: 'escogeOpcion', modelo: 'codigo' };
  const contexto = charla.slice(-8).map((x) => String(x.texto || '')).join('\n');
  const yaPregunto = /de qu[eé] moto es\?|qu[eé] medida es la goma|qu[eé] pieza buscas para|qu[eé] pieza necesitas/i.test(ultimo);
  const pideDato = !yaPregunto ? (faltaModelo(pregunta, contexto) || faltaPieza(pregunta)
    || piezaGenerica(pregunta, charla.slice(-8).filter((x) => x.quien === 'cliente').map((x) => String(x.texto || '')).join('\n'), tienda.nombre || '', '')) : null;
  if (pideDato) return { decision: 'respondio', texto: pideDato, regla: 'faltaModelo/faltaPieza/piezaGenerica', modelo: 'codigo' };
  const fija = respuestaFija(pregunta, ultimo) || respuestaHorario(pregunta, tienda.crm_agente_info) || respuestaEnvio(pregunta, tienda.crm_agente_info)
    || respuestaUbicacion(pregunta, tienda.direccion1 || tienda.direccion, tienda.crm_agente_info);
  if (fija) return { decision: 'respondio', texto: fija.texto, regla: 'respuesta' + fija.tipo.charAt(0).toUpperCase() + fija.tipo.slice(1), modelo: 'codigo' };
  if (esCharla(pregunta, ultimo)) return { decision: 'no_responder', texto: null, regla: 'esCharla', modelo: 'codigo' };
  return { decision: 'modelo', texto: null, regla: 'GPT-6 Luna redactaría (no verificable sin llamada de pago)', modelo: 'gpt-6-luna' };
}
