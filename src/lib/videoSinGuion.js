// Tu video de la semana (07/12/2026) · del video de tendencias 2027: los anuncios
// que más venden son la persona del negocio en cámara, SIN guion. Hasta hoy no se
// ha hecho ni un reel con «Subir mi video». Lógica pura: qué decir con la pieza
// en la mano (una pregunta, como el título del Arte gratis) y la meta semanal.
import { tituloPregunta } from './arteConPlantilla.js';

export const META_VIDEOS_SEMANA = 2;

const capital = (t) => String(t || '').toLowerCase().replace(/(^|\s)(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
// Modelos: siglas cortas (CG, GN, XR) se quedan en mayúsculas.
const nombreMoto = (t) => capital(t).split(' ')
  .map((w) => (w.length <= 3 && /^\p{L}+$/u.test(w) ? w.toUpperCase() : w)).join(' ');

/**
 * La frase para decir mirando a la cámara: «¿Esta manecilla le sirve a tu Bajaj
 * Platina? Mira…». Sin modelos: «…a tu moto?». Sin nombre que sirva: null.
 */
export function ideaSinGuion(descripcion = '', modelos = []) {
  const t = tituloPregunta(descripcion);
  if (!t) return null;
  const [este, ...nombre] = t.lineas[1].replace(/\?$/, '').split(' ');
  const plural = /S$/.test(este);
  const moto = Array.isArray(modelos) && modelos.length ? nombreMoto(modelos[0]) : 'moto';
  return `¿${capital(este)} ${nombre.join(' ').toLowerCase()} ${plural ? 'le sirven' : 'le sirve'} a tu ${moto}? Mira…`;
}

/** Cómo va la semana: { hechos, meta, falta, listo }. */
export function avanceSemana(hechos, meta = META_VIDEOS_SEMANA) {
  const h = Math.max(0, Number(hechos) || 0);
  return { hechos: h, meta, falta: Math.max(0, meta - h), listo: h >= meta };
}
