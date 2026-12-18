// Luna 2.9 — utilidades de texto compartidas por el motor comercial.
// Sin dependencias: corre igual en el navegador (laboratorio), en Deno (agente)
// y en Node (pruebas). La forma de "simplificar" imita public._sin_tildes de la
// base para que lo que el motor compara sea lo mismo que compara Ventas.

/** Minúsculas, sin tildes (ñ → n, como _sin_tildes), espacios simples. */
export function simple(t) {
  return String(t ?? '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Igual que simple() pero sin signos: solo letras, cifras y espacios. */
export function plano(t) {
  return simple(t).replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Palabras de un texto plano. */
export const palabras = (t) => (plano(t).match(/[a-z0-9]+/g) || []);

/** Singular sencillo: «espejos» → «espejo», «anillas» → «anilla». */
export function singular(w) {
  const s = String(w || '');
  if (s.length >= 5 && s.endsWith('es') && /[rlnd]es$/.test(s)) return s.slice(0, -2);
  if (s.length >= 4 && s.endsWith('s') && !s.endsWith('ss')) return s.slice(0, -1);
  return s;
}

/** Distancia de edición (Levenshtein) con tope: corta en cuanto supera `max`. */
export function distancia(a, b, max = 3) {
  a = String(a); b = String(b);
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let menor = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (cur[j] < menor) menor = cur[j];
    }
    if (menor > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

// ── Dinero en centavos: nunca se suman decimales flotantes ─────────────────
export const aCentavos = (n) => {
  const x = Number(n);
  return Number.isFinite(x) ? Math.round(x * 100) : NaN;
};
export const sumarCentavos = (lista) => lista.reduce((s, c) => s + (Number.isInteger(c) ? c : 0), 0);

/** «RD$2,143.49» (exactos) o «RD$2,143» (regla 16: sin centavos). */
export function dinero(centavos, { sinCentavos = false } = {}) {
  if (!Number.isInteger(centavos)) return '';
  if (sinCentavos) return 'RD$' + Math.round(centavos / 100).toLocaleString('en-US');
  const entero = Math.trunc(centavos / 100);
  const resto = Math.abs(centavos % 100);
  return 'RD$' + entero.toLocaleString('en-US') + (resto ? '.' + String(resto).padStart(2, '0') : '');
}

/** Ahora en milisegundos (el motor recibe el reloj para poder probarlo). */
export const reloj = () => Date.now();
