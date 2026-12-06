// ¿Llega a gente que todavía no te sigue? (06/12/2026) · del video de tendencias
// 2027. Lógica pura (sin imports) sobre la rpc publico_no_seguidores: por
// promoción, vistas de seguidores / NO seguidores (solo Facebook las da) y
// seguidores ganados (Instagram feed e historias).

export const MINIMO_VISTAS = 20; // con menos vistas el % no dice nada

/** Mapa bundle_id → fila. */
export function porBundleNoSeguidores(filas = []) {
  const m = {};
  for (const r of Array.isArray(filas) ? filas : []) if (r?.bundle_id) m[r.bundle_id] = r;
  return m;
}

/** % de las vistas de Facebook que fueron de no seguidores, o null si no hay datos suficientes. */
export function pctNoSeguidores(r) {
  const si = Number(r?.vistas_seguidores) || 0;
  const no = Number(r?.vistas_no_seguidores) || 0;
  if (si + no < MINIMO_VISTAS) return null;
  return Math.round((no / (si + no)) * 100);
}

/** Resumen de todas: % total de no seguidores, cuántas medidas y seguidores ganados. */
export function resumenNoSeguidores(mapa = {}) {
  let si = 0, no = 0, medidas = 0, ganados = 0, conGanados = 0;
  for (const r of Object.values(mapa || {})) {
    const s = Number(r?.vistas_seguidores) || 0, n = Number(r?.vistas_no_seguidores) || 0;
    if (s + n > 0) { si += s; no += n; medidas += 1; }
    if (r?.seguidores_ganados !== null && r?.seguidores_ganados !== undefined) {
      ganados += Number(r.seguidores_ganados) || 0; conGanados += 1;
    }
  }
  if (!medidas && !conGanados) return null;
  return {
    pct: si + no >= MINIMO_VISTAS ? Math.round((no / (si + no)) * 100) : null,
    medidas, vistas: si + no, ganados, conGanados,
  };
}
