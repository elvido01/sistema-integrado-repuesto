// Luna 2.9.2.2 — MODOS DE ACTIVACIÓN de la arquitectura GPT-6 Luna + herramientas. TODO APAGADO.
//
// No lo importa ninguna Edge Function publicada. Si falta la configuración o es inválida, se
// mantiene la versión VIGENTE (modo 0: el agente publicado sigue igual).
//   0 desactivado · 1 laboratorio privado (solo Luna Privada) · 2 sombra (procesa y registra; no
//   envía ni cambia nada) · 3 asistencia al vendedor (sugerencia que una persona aprueba) ·
//   4 automático controlado (por empresa, canal e intención; texto al control final de transmisión).
// Modo efectivo = mínimo entre el servidor (LUNA_2922_MODO_MAX, 0 si falta) y la empresa.
// Interruptor de emergencia: LUNA_2922_APAGADO = 'si' (todas) · pausado = true (una empresa).
// El laboratorio y el agente futuro usan el MISMO orquestador y herramientas.

import { orquestarTurno } from './orquestador.mjs';

export const MODOS_2922 = Object.freeze({ 0: 'desactivado', 1: 'laboratorio', 2: 'sombra', 3: 'asistencia', 4: 'automatico_controlado' });
const ENVIABLES = new Set(['responder', 'cotizar', 'cotizar_parcial', 'aclarar']);

/** Valida la fila de configuración: algo inválido = null (se queda la versión vigente). */
export function validarConfig(c) {
  if (!c || typeof c !== 'object') return null;
  const modo = Number(c.modo);
  if (!Number.isInteger(modo) || modo < 0 || modo > 4) return null;
  if (c.presupuesto_usd_dia !== undefined && !(Number(c.presupuesto_usd_dia) >= 0)) return null;
  return { modo, pausado: c.pausado === true, automatico_autorizado_por: c.automatico_autorizado_por || null, presupuesto_usd_dia: Number(c.presupuesto_usd_dia ?? 0.5),
    canales: Array.isArray(c.canales) ? c.canales : [], intenciones_auto: Array.isArray(c.intenciones_auto) ? c.intenciones_auto : [], version_prompt: c.version_prompt || null };
}

export function resolverModo2922({ env = {}, config = null } = {}) {
  if (env.LUNA_2922_APAGADO === 'si') return { modo: 0, nombre: MODOS_2922[0], motivo: 'interruptor de emergencia del servidor' };
  const max = /^[0-4]$/.test(String(env.LUNA_2922_MODO_MAX ?? '')) ? Number(env.LUNA_2922_MODO_MAX) : 0;
  const c = validarConfig(config);
  if (!c) return { modo: 0, nombre: MODOS_2922[0], motivo: config ? 'configuración inválida: se mantiene la versión vigente' : 'empresa sin configuración (desactivado)' };
  if (c.pausado) return { modo: 0, nombre: MODOS_2922[0], motivo: 'pausado por la empresa' };
  const pedido = c.modo === 4 && !c.automatico_autorizado_por ? 3 : c.modo;
  const modo = Math.min(pedido, max);
  return { modo, nombre: MODOS_2922[modo], motivo: modo < pedido ? `limitado por el servidor (máximo ${max})` : 'configuración de la empresa', config: c };
}

/**
 * Procesa un mensaje del CRM con la nueva arquitectura. NUNCA envía: devuelve una acción.
 * e = { env, config, tenant, conversacion, mensaje, historial, estado, fuentes, proveedor, usoDiaUsd,
 *       marcarProcesado(tenant, mensajeId, conversacionId, modo, accion) → Promise<boolean>, hayMensajeNuevo }
 */
export async function procesarMensaje2922(e) {
  const m = resolverModo2922({ env: e.env, config: e.config });
  if (m.modo <= 1) return { accion: 'ninguna', modo: m.modo, motivo: m.modo === 1 ? 'modo laboratorio: el CRM no se toca' : m.motivo };
  if (!e.tenant || !e.mensaje?.id || e.conversacion?.tenant_id !== e.tenant) return { accion: 'ninguna', modo: m.modo, motivo: 'sesión o empresa inconsistente' };
  if (typeof e.marcarProcesado !== 'function') return { accion: 'ninguna', modo: m.modo, motivo: 'sin control de duplicados' };
  if (Number(e.usoDiaUsd || 0) >= m.config.presupuesto_usd_dia) return { accion: 'ninguna', modo: m.modo, motivo: 'presupuesto diario agotado: se mantiene la versión vigente' };
  if (m.config.canales.length && !m.config.canales.includes(e.conversacion.canal)) return { accion: 'ninguna', modo: m.modo, motivo: 'canal no habilitado' };
  if (!(await e.marcarProcesado(e.tenant, e.mensaje.id, e.conversacion.id, m.modo, 'procesar'))) return { accion: 'omitir', modo: m.modo, motivo: 'mensaje ya procesado' };
  const r = await orquestarTurno({ mensaje: { ...e.mensaje, tenant_id: e.tenant }, historial: e.historial, conversacion: e.conversacion, estado: e.estado, ahora: e.ahora,
    fuentes: e.fuentes, proveedor: e.proveedor, hayMensajeNuevo: e.hayMensajeNuevo });
  const base = { modo: m.modo, resultado: r, estado: r.estado };
  if (m.modo === 2) return { ...base, accion: 'registrar', motivo: 'sombra: solo se registra para comparar con el agente vigente' };
  const autorizable = r.texto && ENVIABLES.has(r.accion) && r.supervisor?.autorizada === true;
  const intencionOk = m.config.intenciones_auto.includes(r.intencion_luna);
  if (m.modo === 3 || !autorizable || !intencionOk) return { ...base, accion: r.accion === 'omitir' ? 'omitir' : 'sugerir', texto: r.texto, resumen_interno: r.resumen_interno,
    motivo: m.modo === 3 ? 'sugerencia para el vendedor (requiere aprobación)' : !intencionOk ? `intención ${r.intencion_luna} no habilitada para automático` : 'no autorizable: ' + r.accion };
  return { ...base, accion: 'enviar_controlado', texto: r.texto, motivo: 'automático controlado: pasa por el control final de transmisión existente' };
}
