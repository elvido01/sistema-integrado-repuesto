// Luna 3.2.6 — ADAPTADORES DE CANAL. El motor (luna2922/luna29) es uno solo; lo que cambia por canal vive aquí: qué manda el
// proveedor, qué se puede contestar, cuánto y hasta cuándo, y qué significa «enviado». Puro: no lee ni escribe nada.
// Solo TikTok está implementado. WhatsApp sigue por su camino de siempre (3.2.5); Instagram y Messenger, apagados.
import { idDeVideo } from './videos.mjs';

export const VERSION_CANALES = 'canales-326.1';
const H = 3600e3;

export const CANALES = {
  whatsapp: { implementado: false, camino: 'luna-3.2.5 (sin cambios)', cuentaCompartidaPersonal: true },
  // Límites: los que documenta Zernio para TikTok (docs.zernio.com/platforms/tiktok/inbox, leído 30/12/2026): 10 mensajes en las 48 h
  // siguientes al último del cliente; texto hasta 6,000; una imagen JPG/PNG aparte; el negocio no puede iniciar la conversación.
  // Entregado/leído/fallido NO están documentados para TikTok: lo más que se sabe es que el proveedor lo ACEPTÓ.
  tiktok: { implementado: true, cuentaCompartidaPersonal: false, ventanaMs: 48 * H, maxPorVentana: 10, maxTexto: 6000, agruparMs: 40e3,
    salida: ['texto', 'imagen'], confirmaEntrega: false, iniciaNegocio: false },
  instagram: { implementado: false }, facebook: { implementado: false },
};
export const capacidades = (canal) => CANALES[canal] || { implementado: false };

/**
 * Identidad de una conversación por canal. Un id de TikTok NUNCA es un teléfono ni se une a un cliente por el nombre: solo hay
 * `cliente_id` si una persona ya lo vinculó. La clave incluye empresa + canal + cuenta: dos canales no comparten memoria.
 */
export function identidadDe(conv = {}) {
  if (!conv.tenant_id || !conv.platform || !conv.id) throw new Error('conversación sin empresa, canal o id');
  return { tenant_id: conv.tenant_id, canal: conv.platform, cuenta: conv.account_id || conv.metadata?.zernio_account_id || null, conversacion: conv.id,
    participante: conv.external_user_id || null, telefono: conv.platform === 'whatsapp' ? conv.telefono || null : null, cliente_id: conv.cliente_id || null,
    clave: [conv.tenant_id, conv.platform, conv.account_id || conv.metadata?.zernio_account_id || '-', conv.id].join('|') };
}

const ADJUNTO = /^(?:📎|🎤|📷|🖼️?|🎥|📄)\s*(?:imagen|foto|video(?: compartido)?|audio|nota de voz|archivo|documento|sticker)?\s*$|^\[(?:imagen|foto|video|audio|sticker|gif)\]$/iu;
const GIF = /^https:\/\/media\.tenor\.com\//i;

/** Mensaje del canal → mensaje del motor. `clase`: texto · video · foto · gif · audio · otro. */
export function entradaDe(m, canal = 'tiktok') {
  const texto = String(m.texto ?? m.message_text ?? '').trim(), url = m.media_url || null;
  const tipo = m.tipo || m.message_type || 'text';
  const soloEtiqueta = !texto || ADJUNTO.test(texto);
  const video = canal === 'tiktok' ? (m.video || idDeVideo(url) || idDeVideo(texto)) : null;
  const clase = video ? 'video' : tipo === 'image' ? (GIF.test(url || '') ? 'gif' : 'foto') : tipo === 'audio' && !/^🎤\s*\S/u.test(texto) ? 'audio'
    : ['text', 'comment'].includes(tipo) || !soloEtiqueta ? 'texto' : 'otro';
  return { ...m, clase, video, tipo_original: tipo, texto_cliente: soloEtiqueta ? '' : texto,
    texto: soloEtiqueta ? { video: '[compartió un video]', foto: '[mandó una foto]', gif: '[mandó un gif]', audio: '[mandó un audio]', otro: '[mandó un archivo]' }[clase] || texto : texto };
}

/** ¿Se puede contestar ahora por este canal? historial en orden: { quien, cuando }. No intenta saltarse ningún límite. */
export function puedeResponder({ canal, historial = [], ahora }) {
  const c = capacidades(canal);
  if (!c.implementado) return { ok: false, motivo: 'canal sin adaptador' };
  const ultimo = historial.filter((h) => h.quien === 'cliente').at(-1);
  if (!ultimo) return { ok: false, motivo: 'el negocio no puede iniciar la conversación' };
  const vence = ultimo.cuando + c.ventanaMs;
  const usados = historial.filter((h) => h.quien !== 'cliente' && h.cuando > ultimo.cuando && h.cuando <= ahora).length;
  if (ahora > vence) return { ok: false, motivo: 'ventana de 48 h cerrada', vence, usados };
  if (usados >= c.maxPorVentana) return { ok: false, motivo: `límite de ${c.maxPorVentana} mensajes de TikTok alcanzado`, vence, usados };
  return { ok: true, vence, usados, quedan: c.maxPorVentana - usados };
}

export function recortar(texto, canal) {
  const max = capacidades(canal).maxTexto || 1000, t = String(texto || '').trim();
  return t.length <= max ? t : t.slice(0, max - 1).replace(/\s+\S*$/, '') + '…';
}
