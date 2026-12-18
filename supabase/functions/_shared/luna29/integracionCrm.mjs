// Luna 2.9.2.1 — integración PREPARADA (y APAGADA) con crm-agente / hermes-sugerir.
//
// NO está importado por ninguna Edge Function publicada. Usa el MISMO motor que
// el laboratorio (atenderTurno). Nunca envía: devuelve una ACCIÓN y quien llame
// decide; el envío (modo 4) solo puede pasar por el control final de
// transmisión que ya existe en el agente.
//
// Modo efectivo = el menor entre lo que permite el SERVIDOR y lo que pidió la EMPRESA:
//   servidor: LUNA_2921_MODO_MAX (0 si falta) · LUNA_2921_APAGADO = 'si' → 0 para todas
//   empresa:  luna29_integracion.modo (0 si no hay fila) · pausado = true → 0
//   modo 4 además: automatico_autorizado_por registrado (CHECK en la base)
// Modos: 0 desactivado · 1 laboratorio · 2 sombra · 3 sugerencias · 4 automático controlado.

import { atenderTurno } from './motor.mjs';

export const MODOS = Object.freeze({ 0: 'desactivado', 1: 'laboratorio', 2: 'sombra', 3: 'sugerencias', 4: 'automatico_controlado' });
const ENVIABLES = new Set(['cotizar', 'cotizar_parcial', 'responder', 'aclarar']);

/** Modo efectivo para una empresa. Puro: recibe el entorno y la fila de configuración ya leída. */
export function resolverModo({ env = {}, config = null } = {}) {
  if (env.LUNA_2921_APAGADO === 'si') return { modo: 0, nombre: MODOS[0], motivo: 'interruptor de emergencia del servidor' };
  const max = Number.isInteger(Number(env.LUNA_2921_MODO_MAX)) ? Math.max(0, Math.min(4, Number(env.LUNA_2921_MODO_MAX))) : 0;
  if (!config) return { modo: 0, nombre: MODOS[0], motivo: 'empresa sin configuración (desactivado por defecto)' };
  if (config.pausado) return { modo: 0, nombre: MODOS[0], motivo: 'pausado por la empresa' };
  let modo = Math.max(0, Math.min(4, Number(config.modo) || 0));
  if (modo === 4 && !config.automatico_autorizado_por) modo = 3;
  const efectivo = Math.min(modo, max);
  return { modo: efectivo, nombre: MODOS[efectivo], motivo: efectivo < modo ? `limitado por el servidor (máximo ${max})` : 'configuración de la empresa' };
}

/**
 * Procesa UN mensaje entrante del CRM. Nunca envía.
 * { env, config, tenant, mensaje, mensajeId, conversacionId, estado, historial, fuente, metadatos,
 *   diccionarioEmpresa, ahora, marcarProcesado:(tenant, mensajeId, conversacionId, modo, accion) → Promise<boolean> }
 * Devuelve { accion: 'ninguna'|'omitir'|'registrar'|'sugerir'|'enviar_controlado', modo, texto?, resultado?, motivo }.
 */
export async function procesarMensajeCrm(e) {
  const m = resolverModo({ env: e.env, config: e.config });
  // 0 y 1: el agente publicado sigue igual; el laboratorio no atiende el CRM.
  if (m.modo <= 1) return { accion: 'ninguna', modo: m.modo, motivo: m.modo === 1 ? 'modo laboratorio: el CRM no se toca' : m.motivo };
  if (!e.tenant || !e.mensajeId) return { accion: 'ninguna', modo: m.modo, motivo: 'sin empresa o id de mensaje (no se puede evitar duplicados)' };
  if (typeof e.marcarProcesado !== 'function') return { accion: 'ninguna', modo: m.modo, motivo: 'sin control de duplicados' };
  const primera = await e.marcarProcesado(e.tenant, e.mensajeId, e.conversacionId || null, m.modo, 'procesar');
  if (!primera) return { accion: 'omitir', modo: m.modo, motivo: 'mensaje ya procesado' };
  const r = await atenderTurno({ mensaje: e.mensaje, historial: e.historial, estado: e.estado, fuente: e.fuente, metadatos: e.metadatos,
    diccionarioEmpresa: e.diccionarioEmpresa, empresa: e.tenant, ahora: e.ahora });
  const base = { modo: m.modo, resultado: r, estado: r.estado };
  if (m.modo === 2) return { ...base, accion: 'registrar', motivo: 'sombra: solo se registra para comparar con el agente publicado' };
  const autorizable = r.texto && ENVIABLES.has(r.decision) && (!r.supervisor || r.supervisor.autorizada === true);
  if (m.modo === 3 || !autorizable) return { ...base, accion: 'sugerir', texto: r.texto, motivo: m.modo === 3 ? 'sugerencia para la persona (no se envía)' : 'no autorizable para envío: ' + (r.motivo || r.decision) };
  // 4: el texto va al control final de transmisión existente (que puede bloquearlo).
  return { ...base, accion: 'enviar_controlado', texto: r.texto, motivo: 'automático controlado: pasa por el control final de transmisión' };
}
