// ════════════════════════════════════════════════════════════════════════
//  ¿EL CLIENTE PREGUNTA POR ALGO QUE ESTÁ EN PROMOCIÓN?
// ════════════════════════════════════════════════════════════════════════
//  30/09/2026. Quien escribe "precio de la banda?" casi siempre vio la
//  promoción del día. Si es así, Hermes lo dice y la extensión ofrece mandar
//  el arte en un toque.
//
//  Dos señales, en orden:
//   1. Hermes consultó ESE producto con sus herramientas (mismo id o código).
//   2. La conversación nombra el TIPO de pieza: la primera palabra de la
//      descripción ("BANDA delantera…", "ACEITE Motul…"). Solo esa: "platina"
//      o "bajaj" aparecen en casi todas las promociones y emparejarían
//      cualquier cosa con cualquier cosa.
// ════════════════════════════════════════════════════════════════════════

const sinAcentos = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Primera palabra con sentido de la descripción: la familia de la pieza. */
export function familia(descripcion) {
  const w = sinAcentos(descripcion).split(/[^a-z0-9ñ]+/).find((x) => x.length >= 4);
  return w || null;
}

// (03/12/2026) "Sobre las manecillas con los gachos": el GANCHO estaba en
// promoción y el agente contestó "no tengo los gachos". Se perdona UNA letra
// de más o de menos ("gacho" → gancho) y los cambios de ortografía de aquí
// (s/c/z, b/v: "manesilla"). Una letra cualquiera cambiada NO: "manda" no es
// "banda".
const PARES = new Set(['sc', 'cs', 'sz', 'zs', 'cz', 'zc', 'bv', 'vb']);
export function casiIgual(a, b) {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 5) return false;
  if (a.length === b.length) {
    const dif = [...a].map((c, i) => (c === b[i] ? null : c + b[i])).filter(Boolean);
    return dif.length === 1 && PARES.has(dif[0]);
  }
  const [corta, larga] = a.length < b.length ? [a, b] : [b, a];
  if (larga.length - corta.length !== 1) return false;
  for (let i = 0; i < larga.length; i++) {
    if (larga.slice(0, i) + larga.slice(i + 1) === corta) return true;
  }
  return false;
}

/** Las palabras del cliente, en singular simple ("gachos" → gacho, "manecillas" → manecilla). */
function palabrasDe(texto) {
  const out = new Set();
  for (const w of sinAcentos(texto).split(/[^a-z0-9ñ]+/).filter(Boolean)) {
    out.add(w);
    if (w.endsWith('es') && w.length > 4) out.add(w.slice(0, -2));
    if (w.endsWith('s') && w.length > 3) out.add(w.slice(0, -1));
  }
  return [...out];
}

/** TODAS las promociones que la conversación nombra por su tipo de pieza. */
export function promosNombradas({ promos = [], texto = '' }) {
  if (!Array.isArray(promos) || !promos.length) return [];
  const palabras = palabrasDe(texto);
  return promos.filter((p) => {
    const f = familia(p.descripcion);
    return f && palabras.some((w) => casiIgual(w, f));
  });
}

export function promoDeLaPregunta({ promos = [], texto = '', piezas = [] }) {
  if (!Array.isArray(promos) || !promos.length) return null;

  const ids = new Set(piezas.map((p) => p?.id || p?.producto_id).filter(Boolean).map(String));
  const codigos = new Set(piezas.map((p) => p?.codigo).filter(Boolean).map((c) => String(c).toUpperCase()));
  const porHerramienta = promos.find((p) =>
    (p.producto_id && ids.has(String(p.producto_id))) || (p.codigo && codigos.has(String(p.codigo).toUpperCase())));
  if (porHerramienta) return porHerramienta;

  return promosNombradas({ promos, texto })[0] || null;
}

// (05/12/2026) La respuesta nombra la pieza en promoción con su descripción (la sacó de
// la lista de promociones del prompt): esa es la promo, aunque el cliente la escribiera
// mal ("menesillas f1"). Se compara la descripción entera, sin acentos ni signos.
const plano = (s) => sinAcentos(s).replace(/[^a-z0-9]+/g, ' ').trim();
export function promoEnRespuesta(promos = [], respuesta = '') {
  if (!Array.isArray(promos) || !promos.length) return null;
  const r = ` ${plano(respuesta)} `;
  return promos.find((p) => { const d = plano(p?.descripcion); return d.length >= 8 && r.includes(` ${d} `); }) || null;
}
