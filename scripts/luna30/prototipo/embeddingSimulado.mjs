// Luna 3.0 — PROTOTIPO · EMBEDDING SIMULADO.
//
// ATENCIÓN: esto NO es un modelo de embeddings. Es un vector de rasgos simples
// (histograma de TONO + orientación de bordes por cuadrante) calculado sobre
// imágenes SINTÉTICAS para comprobar el FLUJO TÉCNICO (guardar, indexar,
// buscar, aislar, borrar, recalibrar). Sus resultados NO miden la precisión
// real con fotos de motos o repuestos. En producción se usaría el modelo
// elegido (recomendado: gemini-embedding-2 a 768 dimensiones; ver
// docs/CRM_LUNA_ETAPA_3_0_COSTOS.md).

export const MODELO_SIMULADO = { nombre: 'simulado-tono-bordes-v2', dimensiones: 48, simulado: true };

export function embedding(img) {
  const { ancho: w, alto: h, pixeles: p } = img;
  const v = new Float64Array(48);
  // 12 tonos (no cambian con el brillo) + 1 casillero de grises (13-15 libres) = 16.
  const n0 = p.length / 3;
  for (let i = 0; i < p.length; i += 3) {
    const r = p[i] / 255, g = p[i + 1] / 255, b = p[i + 2] / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    if (mx > 0.15 && d / (mx || 1) > 0.25) {
      let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
      h = (h * 60 + 360) % 360;
      v[Math.floor(h / 30) % 12] += 1 / n0;
    } else v[12] += 0.3 / n0; // los grises (fondo) pesan poco y no dependen del brillo
  }
  // 8 orientaciones de borde × 4 cuadrantes = 32.
  const lum = (x, y) => { const i = (y * w + x) * 3; return 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2]; };
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const gx = lum(x + 1, y) - lum(x - 1, y), gy = lum(x, y + 1) - lum(x, y - 1);
    const m = Math.hypot(gx, gy); if (m < 40) continue;
    const o = Math.floor(((Math.atan2(gy, gx) + Math.PI) / (2 * Math.PI)) * 8) % 8;
    const q = (y < h / 2 ? 0 : 2) + (x < w / 2 ? 0 : 1);
    v[16 + q * 8 + o] += m / 1000;
  }
  const n = Math.hypot(...v) || 1;
  return Array.from(v, (x) => x / n);
}

export const coseno = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
