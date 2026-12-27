// Luna 3.2.3-A — ¿Este mensaje breve necesita respuesta? (decisión determinista, sin GPT).
//
// En EX-0184 un segundo «Si» (sin pregunta nuestra pendiente y con el caso ya en manos del equipo) recibió «A la orden, el equipo
// sigue revisando…»: el supervisor exigía contestar cualquier asunto abierto. Omitir bien NO es abandonar: se omite solo cuando
// el mensaje entero es una confirmación o un cierre natural, sin pregunta nuestra pendiente y con lo pedido ya atendido o derivado.
// Todo lo demás (información nueva, pedido, pago, envío, reserva, queja) sigue al agente. Cada omisión lleva un motivo verificable.

import { plano } from '../luna29/texto.mjs';

// El mensaje ENTERO es un «sí» (sin nada más).
const SOLO_SI = /^(?:si+|sip|sii+ claro|claro|ok si|si señor|si senor|aja|correcto|exacto|eso|asi es|esa|ese|si esa|si ese)[ .!👍🙏]*$/;
// El mensaje ENTERO es un cierre natural (agradecimiento / acuse). No incluye «alguna novedad», «y entonces», «espero»: esos piden.
const CIERRE = /^(?:(?:ok(?:ey|is)?|okk+|dale|perfecto|esta bien|ta bien|listo|bien|entendido|de acuerdo|vale|excelente|genial|gracias|muchas gracias|mil gracias|grac\w*|bendiciones|dios te bendiga|a la orden)[ ,.!]*)+[ .!👍🙏]*$|^[👍🙏👌✅ ]+$/;
// Nunca se omite solo: pedido, pago, envío, reserva, dirección, reclamo (aunque empiece por «sí»/«ok»).
const IMPORTANTE = /\b(?:envi\w*|mand\w*|apart\w*|reserv\w*|pag\w*|transfer\w*|deposit\w*|comprobante|direccion|ubicacion|confirm\w*|esperando|lleg\w*|pedido|factura|recibo|devol\w*|garantia|cuanto|precio|cuesta|hoy|mañana|manana|tienen|hay|tambien|pero|quiero|necesito)\b|\?/;

/**
 * @param {object} p
 * @param {string} p.texto          mensaje del cliente (consolidado)
 * @param {object|null} p.ultimaTienda  último mensaje de la tienda { quien: 'luna'|'vendedor', texto }
 * @param {boolean} p.casoDerivado  lo pedido ya está en manos del equipo (derivado) o ya se respondió
 * @param {boolean} p.humanoActivo  una persona de la tienda está atendiendo
 * @param {string} [p.anteriorCliente] mensaje anterior del cliente (para detectar repetición)
 * @returns {{ omitir: boolean, motivo: string|null, razon: string }}
 */
export function decidirOmision({ texto, ultimaTienda = null, casoDerivado = false, humanoActivo = false, anteriorCliente = null }) {
  const t = plano(String(texto || '')).trim();
  const no = (razon) => ({ omitir: false, motivo: null, razon });
  const crudo = String(texto || '').trim();
  if (!t && !/^[👍🙏👌✅\s]+$/u.test(crudo)) return no('mensaje vacío');
  const corto = SOLO_SI.test(t) ? 'si' : CIERRE.test(t) || /^[👍🙏👌✅\s]+$/u.test(crudo) ? 'cierre' : null;
  if (!corto || IMPORTANTE.test(t.replace(/^(?:ok|si|gracias)\b/, ''))) return no('trae información o un pedido: lo atiende el agente');
  if (humanoActivo) return { omitir: true, motivo: 'vendedor_atendiendo', razon: 'una persona de la tienda está atendiendo' };
  const preguntaPendiente = /\?\s*$/.test(String(ultimaTienda?.texto || '').trim());
  if (preguntaPendiente) return no('responde a nuestra pregunta: se lee contra ella');
  if (anteriorCliente && plano(anteriorCliente).trim() === t && casoDerivado) return { omitir: true, motivo: 'mensaje_repetido_sin_novedad', razon: 'repite lo mismo sin nada nuevo' };
  if (!casoDerivado || !ultimaTienda) return no('no hay nada resuelto ni derivado todavía: no se omite a ciegas');
  if (corto === 'si') return { omitir: true, motivo: 'confirmacion_sin_pregunta_pendiente', razon: '«sí» sin pregunta pendiente: no confirma nada nuevo' };
  return { omitir: true, motivo: 'agradecimiento_cierre', razon: 'cierre natural con lo pedido ya atendido o derivado' };
}

export const MOTIVOS_OMISION = ['confirmacion_sin_pregunta_pendiente', 'agradecimiento_cierre', 'mensaje_repetido_sin_novedad', 'vendedor_atendiendo', 'confirmacion_ya_procesada'];
