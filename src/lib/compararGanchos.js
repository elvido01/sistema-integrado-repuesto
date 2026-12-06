// Probar dos ganchos (06/12/2026) · del video de tendencias 2027: probar portadas
// distintas y quedarse con la que más gente para. Lógica pura (sin imports).
//
// El Arte gratis con plantilla alterna el título cada día (¿Pregunta? / Nombre) y
// lo deja escrito en el nombre del archivo que sube («…-plantilla-pregunta-post.png»).
// Así se sabe qué gancho llevó cada publicación sin tocar la base ni el publicador.
// Se compara también contra el arte con IA de Hermes.

export const GANCHOS = {
  pregunta: '¿Pregunta? (plantilla)',
  nombre: 'Nombre de la pieza (plantilla)',
  plantilla: 'Plantilla (antes de alternar)',
  hermes: 'Arte con IA (Hermes)',
};
export const MINIMO_PARA_COMPARAR = 5; // por grupo, antes de sacar conclusiones

const DIA_MS = 86400000;

/** El gancho que toca ese día ('AAAA-MM-DD'): se alterna para que la prueba sea pareja. */
export function ganchoDelDia(fecha) {
  const t = Date.parse(`${fecha}T00:00:00Z`);
  if (!Number.isFinite(t)) return 'pregunta';
  return Math.floor(t / DIA_MS) % 2 === 1 ? 'pregunta' : 'nombre';
}

/** Qué gancho llevó un archivo: por su nombre. Sin marca de plantilla → arte de Hermes. */
export function ganchoDeUrl(url = '') {
  const u = String(url || '');
  if (!u) return null;
  const m = /-plantilla-(pregunta|nombre)-/.exec(u);
  if (m) return m[1];
  return /-plantilla-/.test(u) ? 'plantilla' : 'hermes';
}

/** El gancho de cada promoción a partir de sus archivos [{ publication_bundle_id, image_url, media_url }]. */
export function ganchoPorBundle(jobs = []) {
  const out = {};
  for (const j of Array.isArray(jobs) ? jobs : []) {
    const id = j.publication_bundle_id;
    if (!id) continue;
    const g = ganchoDeUrl(j.image_url) || ganchoDeUrl(j.media_url);
    if (!g) continue;
    // Un archivo de plantilla manda sobre lo demás (el video sale de esa imagen).
    if (!out[id] || out[id] === 'hermes') out[id] = g;
  }
  return out;
}

/** Promedios por gancho (alcance, vistas, interacciones) y unidades vendidas después. */
export function compararGanchos(filas = [], porBundle = {}) {
  const g = {};
  for (const r of Array.isArray(filas) ? filas : []) {
    const k = porBundle[r.bundle_id];
    if (!k) continue;
    g[k] ||= { n: 0, alcance: 0, vistas: 0, interacciones: 0, uds: 0 };
    g[k].n += 1;
    g[k].alcance += Number(r.alcance) || 0;
    g[k].vistas += Number(r.vistas) || 0;
    g[k].interacciones += Number(r.interacciones) || 0;
    g[k].uds += Number(r.uds_despues) || 0;
  }
  return Object.entries(g).map(([gancho, x]) => ({
    gancho,
    n: x.n,
    alcance: Math.round(x.alcance / x.n),
    vistas: Math.round(x.vistas / x.n),
    interacciones: Math.round((x.interacciones / x.n) * 10) / 10,
    uds: Math.round((x.uds / x.n) * 10) / 10,
    suficiente: x.n >= MINIMO_PARA_COMPARAR,
  })).sort((a, b) => b.vistas - a.vistas);
}
