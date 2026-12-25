// Luna 2.9.2.1 — especificaciones técnicas (las mismas reglas para lo que dice
// el cliente y para la descripción del catálogo).
//
// Una especificación NUNCA es marca ni modelo («estándar» no es WSTANDAR).
// Claves: medida (STD, 0.25…1.00), goma (90/90-18, 3.00-18), paso (cadena 428),
// eslabones (118), pines/cables, amperaje (7AH), dientes (44T).
// Si el cliente pide una y el producto dice OTRA → no es (descarte).
// Si el producto no la dice → hay que confirmarla (duda).

import { plano } from './texto.mjs';

const PASOS = new Set(['415', '420', '428', '520', '525', '530']);

export function especificaciones(texto, { esGoma = false } = {}) {
  const t = ' ' + plano(texto) + ' ';
  const e = {};
  // Medida de pistón/anillas: STD o sobremedida.
  if (/\b(?:std|estandar|standard|standar|estandard)\b/.test(t)) e.medida = 'STD';
  const sm = t.match(/\b0 ?(25|50|75)\b|\b(?:a|en|medida) (25|50|75)\b|\b1 0{1,2}\b(?! ?(?:cc|ah|t|mm))/);
  if (sm) e.medida = sm[1] || sm[2] ? '0.' + (sm[1] || sm[2]) : '1.00';
  // Goma: 90/90-18 → «90 90 18»; 3.00-18 → «3 00 18».
  const gm = t.match(/\b(\d{2,3}) (\d{2,3}) (\d{2})\b/) || t.match(/\b(\d) (\d{2}) (\d{2})\b/);
  if (gm && (esGoma || /\b(?:goma|gomita|gomas|tubo|llanta|llantica|neumatico|aro)\b/.test(t))) e.goma = `${gm[1]} ${gm[2]} ${gm[3]}`;
  // Cadena: paso y eslabones («428H-118L», «428 de 118 eslabones»).
  const pm = t.match(/\b(415|420|428|520|525|530) ?h?\b/);
  if (pm && PASOS.has(pm[1]) && /\b(?:cadena|kit de arrastre|kit arrastre|candado)\b/.test(t)) e.paso = pm[1];
  const em = t.match(/\b(\d{2,3}) ?(?:l|eslabones|eslabon|links)\b/);
  if (em && /\bcadena\b/.test(t)) e.eslabones = em[1];
  // Conectores.
  const pi = t.match(/\b(\d{1,2}) ?(?:pines|pin|cables|cable|patas|hoyos|terminales)\b/);
  if (pi) e.pines = pi[1];
  // Batería.
  const ah = t.match(/\b(\d{1,2}(?: \d)?) ?ah\b/);
  if (ah) e.amperaje = ah[1].replace(' ', '.');
  // 3.2.1: «batería de 6.5» / «batería 12 5» (sin «ah»): el número junto a la batería es el amperaje.
  else { const bt = t.match(/\bbaterias? (?:de )?(\d{1,2}(?: \d)?)\b(?! ?(?:v|volt\w*|cc))/); if (bt) e.amperaje = bt[1].replace(' ', '.'); }
  // Dientes de catalina/piñón.
  const di = t.match(/\b(\d{2}) ?(?:t|dientes)\b/);
  if (di) e.dientes = di[1];
  return e;
}

/** Compara lo pedido con el producto: { motivos (no es), dudas (confirmar) }. */
export function compararEspecificaciones(pedidas, descripcion, { esGoma = false } = {}) {
  const motivos = [], dudas = [];
  const suyas = especificaciones(descripcion, { esGoma });
  for (const [k, v] of Object.entries(pedidas || {})) {
    if (v === undefined || v === null) continue;
    // 3.2.1: la medida de una GOMA pedida por medida no es una duda: sin medida en la descripción no es esa goma (la «goma estribo» no es una llanta).
    if (suyas[k] === undefined && k === 'goma') motivos.push('la descripción no dice la medida de goma');
    else if (suyas[k] === undefined) dudas.push(`la descripción no dice ${NOMBRE[k] || k}`);
    else if (String(suyas[k]) !== String(v)) motivos.push(`${NOMBRE[k] || k} distinta (${suyas[k]})`);
  }
  return { motivos, dudas, suyas };
}
export const NOMBRE = { medida: 'la medida', goma: 'la medida de goma', paso: 'el paso de cadena', eslabones: 'los eslabones', pines: 'los pines', amperaje: 'el amperaje', dientes: 'los dientes' };

/** «STD», «0.50», «90/90-18», «428», «5 pines»… para el nombre del artículo. */
export function textoEspecificaciones(e = {}) {
  const p = [];
  if (e.medida) p.push(e.medida);
  if (e.goma) p.push(e.goma.replace(/^(\d+) (\d+) (\d+)$/, (_, a, b, c) => (a.length === 1 ? `${a}.${b}-${c}` : `${a}/${b}-${c}`)));
  if (e.paso) p.push(e.paso + (e.eslabones ? `-${e.eslabones}L` : ''));
  else if (e.eslabones) p.push(e.eslabones + ' eslabones');
  if (e.pines) p.push(e.pines + ' pines');
  if (e.amperaje) p.push(e.amperaje + ' AH');
  if (e.dientes) p.push(e.dientes + 'T');
  return p.join(' ');
}
