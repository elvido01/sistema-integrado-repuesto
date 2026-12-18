// Luna 3.0 — PROTOTIPO AISLADO · imágenes SINTÉTICAS (ninguna foto real).
//
// Genera «fotos» de prueba en memoria (RGB) con figuras, colores, ruido, giro y
// brillo, con un generador pseudoaleatorio con semilla (reproducible). Sirven
// para comprobar el FLUJO TÉCNICO de la memoria visual: deduplicación,
// registro, búsqueda, corrección, borrado y aislamiento. No dicen nada de la
// precisión real con fotos de motos o repuestos.

import { createHash } from 'node:crypto';

export function rng(semilla) {
  let s = semilla >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 1_000_000) / 1_000_000; };
}

const COLORES = { rojo: [200, 30, 30], negro: [25, 25, 25], blanco: [235, 235, 235], azul: [30, 60, 200], dorado: [205, 160, 40], gris: [128, 128, 128], verde: [40, 160, 60] };

/**
 * clase = { forma: 'circulo'|'rect'|'triangulo'|'anillo'|'barra', color, fondo }.
 * variante: semilla que mueve, gira, cambia brillo y mete ruido (otra «toma» del mismo objeto).
 */
export function generar(clase, variante = 0, { tam = 48, ruido = 18, calidad = 1 } = {}) {
  const r = rng(1000 + variante * 7919 + clase.forma.length * 31 + (clase.semilla || 0));
  const px = new Uint8Array(tam * tam * 3);
  const fondo = COLORES[clase.fondo || 'gris'];
  const col = COLORES[clase.color] || [100, 100, 100];
  const cx = tam / 2 + (r() - 0.5) * tam * 0.15, cy = tam / 2 + (r() - 0.5) * tam * 0.15;
  const esc = 0.8 + r() * 0.3, ang = (r() - 0.5) * 0.6, brillo = 0.85 + r() * 0.3;
  for (let y = 0; y < tam; y++) for (let x = 0; x < tam; x++) {
    const dx = (x - cx) * Math.cos(ang) + (y - cy) * Math.sin(ang), dy = -(x - cx) * Math.sin(ang) + (y - cy) * Math.cos(ang);
    const R = (tam * 0.3) * esc;
    let dentro = false;
    if (clase.forma === 'circulo') dentro = dx * dx + dy * dy < R * R;
    else if (clase.forma === 'anillo') { const d = Math.sqrt(dx * dx + dy * dy); dentro = d < R && d > R * 0.55; }
    else if (clase.forma === 'rect') dentro = Math.abs(dx) < R && Math.abs(dy) < R * 0.6;
    else if (clase.forma === 'barra') dentro = Math.abs(dx) < R * 1.2 && Math.abs(dy) < R * 0.18;
    else if (clase.forma === 'triangulo') dentro = dy < R * 0.6 && dy > -R && Math.abs(dx) < (dy + R) * 0.6;
    const base = dentro ? col : fondo;
    const i = (y * tam + x) * 3;
    for (let c = 0; c < 3; c++) {
      const n = (r() - 0.5) * ruido * (2 - calidad);
      px[i + c] = Math.max(0, Math.min(255, Math.round(base[c] * brillo + n)));
    }
  }
  // «Metadatos EXIF» de mentira para probar que se eliminan (GPS, equipo).
  return { ancho: tam, alto: tam, mime: 'image/x-sintetica', pixeles: px, exif: { gps: [18.6, -68.7], equipo: 'telefono-de-prueba' } };
}

/** SHA-256 de los bytes (duplicado exacto). */
export const sha256 = (img) => createHash('sha256').update(img.pixeles).digest('hex');

/** Hash perceptual de 64 bits (aHash 8×8 en gris): duplicados casi iguales. */
export function hashPerceptual(img) {
  const { ancho: w, alto: h, pixeles: p } = img;
  const g = [];
  for (let by = 0; by < 8; by++) for (let bx = 0; bx < 8; bx++) {
    let s = 0, n = 0;
    for (let y = Math.floor(by * h / 8); y < Math.floor((by + 1) * h / 8); y++) for (let x = Math.floor(bx * w / 8); x < Math.floor((bx + 1) * w / 8); x++) {
      const i = (y * w + x) * 3; s += 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2]; n++;
    }
    g.push(s / n);
  }
  const media = g.reduce((a, b) => a + b, 0) / 64;
  return g.map((v) => (v > media ? '1' : '0')).join('');
}
export const distanciaHamming = (a, b) => [...a].reduce((s, c, i) => s + (c !== b[i] ? 1 : 0), 0);

/** Quita los metadatos (EXIF/GPS) antes de guardar: se conserva solo lo visual. */
export const sinMetadatos = (img) => ({ ancho: img.ancho, alto: img.alto, mime: img.mime, pixeles: img.pixeles });

/** Calidad simple: contraste (desviación de la luminancia). Baja = foto oscura/plana. */
export function calidad(img) {
  const p = img.pixeles; let s = 0, s2 = 0; const n = p.length / 3;
  for (let i = 0; i < p.length; i += 3) { const l = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2]; s += l; s2 += l * l; }
  const media = s / n; return Math.sqrt(Math.max(0, s2 / n - media * media));
}
