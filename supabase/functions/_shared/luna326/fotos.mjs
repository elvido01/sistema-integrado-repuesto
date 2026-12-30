// Luna 3.2.6-A — FOTOS de un canal: que lleguen bien al reconocimiento visual que YA existe (reconocerFoto) y que varias fotos seguidas se lean
// como una sola solicitud. No analiza nada por su cuenta y no manda nada a ningún servicio.
import { plano } from '../luna29/texto.mjs';
import { abrirFoto } from '../luna2924/produccion.mjs';

/** Tipo real por los primeros bytes. Zernio entrega las fotos de TikTok como «.jpg» / image/jpeg y son WebP (comprobado con las 3 de T05). */
export function tipoReal(b) {
  const h = (i, n) => String.fromCharCode(...b.slice(i, i + n));
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b[0] === 0x89 && h(1, 3) === 'PNG') return 'image/png';
  if (h(0, 4) === 'RIFF' && h(8, 4) === 'WEBP') return 'image/webp';
  if (h(0, 4) === 'GIF8') return 'image/gif';
  return null;
}
/** La misma abrirFoto de producción, con el tipo corregido. Lo que no es una imagen de verdad no pasa. */
export async function abrirFotoCanal(url, opc = {}) {
  const d = await (opc.abrir || abrirFoto)(url, opc);
  const m = /^data:([^;]+);base64,(.+)$/s.exec(d || '');
  if (!m) return d;
  const real = tipoReal(Uint8Array.from(atob(m[2].slice(0, 32)), (c) => c.charCodeAt(0)));
  return real ? `data:${real};base64,${m[2]}` : null;
}

const SEPARADO = /\b(?:separad[oa]s?|por separado|suelt[oa]s?|desarmad[oa]|partes)\b/, COMPLETO = /\b(?:como viene|asi (?:es que )?viene|es asi que viene?\w*|completo|armad[oa]|junt[oa]s?|el conjunto)\b/;
const ORIGINAL = /\b(?:original|la mia|la vieja|la que tiene)\b/, OTRA = /\b(?:alternativa|parecid[oa]|esta otra|tambien (?:quiero|necesito))\b/;
/**
 * mensajes: los del cliente en orden (con `clase`). Devuelve UN grupo por solicitud: fotos mandadas en 15 min sin nombrar otra pieza.
 * `relacion` sale de lo que el cliente DICE; si no lo dice, queda «sin_confirmar» (no se asume que sean piezas distintas).
 */
export function agruparFotos(mensajes, { pieza = null } = {}) {
  const fotos = mensajes.filter((m) => m.clase === 'foto'); if (!fotos.length) return null;
  const ult = fotos.at(-1), g = fotos.filter((f) => ult.cuando - f.cuando <= 15 * 60e3), desde = g[0].cuando - 2 * 60e3;
  const t = plano(mensajes.filter((m) => m.texto_cliente && m.cuando >= desde).map((m) => m.texto_cliente).join(' . ')).replace(/\bviejw\b/g, 'viene');
  const relacion = OTRA.test(t) ? 'puede_ser_otra_pieza' : SEPARADO.test(t) && COMPLETO.test(t) ? 'componentes_y_pieza_completa' : ORIGINAL.test(t) && g.length > 1 ? 'original_y_otra' : g.length > 1 ? 'sin_confirmar' : 'una_foto';
  return { cantidad: g.length, ids: g.map((x) => x.id), pieza, relacion, misma_solicitud: relacion !== 'puede_ser_otra_pieza' };
}
export const DICE_RELACION = { componentes_y_pieza_completa: 'el cliente dice que la mandó separada y también como viene: son componentes y la pieza completa de UNA sola solicitud', original_y_otra: 'compara la original con otra',
  sin_confirmar: 'pueden ser ángulos de la misma pieza: no asumas que son pedidos distintos', puede_ser_otra_pieza: 'puede haber más de una pieza', una_foto: 'una foto de lo que pide' };
