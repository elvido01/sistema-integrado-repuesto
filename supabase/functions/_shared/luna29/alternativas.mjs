// Luna 3.2.3 — Alternativas de repuestos (genérico, para cualquier pieza y cualquier moto).
//
// Cuando la pieza exacta no aparece y el cliente ACEPTA algo adaptable o parecido («algo similar», «que se pueda adaptar»,
// «aunque no sea original», «universal»), se hace una búsqueda NUEVA aunque la anterior diera cero: la MISMA pieza (el concepto
// completo, no sus accesorios) en otras motos, con existencia y precio vigente. Lo que sale son CANDIDATOS POR REVISAR para el
// vendedor: no hay compatibilidad confirmada, no se le dice al cliente que sirven, no se nombran como su pieza.
//
// Separación pieza completa ↔ accesorio: la descripción se clasifica con conceptoDeDescripcion (el mismo criterio que la
// búsqueda): «TAPON TANQUE», «FORRO DE TANQUE», «COVER DE TANQUE», «SENSOR FLOTA», «SOPORTE DE TANQUE», «TANQUE POTE ACEITE» no
// cuentan como el tanque. Rendimiento: como mucho `presupuesto` consultas (por defecto 3), sin repetir la misma consulta normalizada,
// sin llamadas a GPT.

import { plano } from './texto.mjs';
import { conceptoPorClave, conceptoDeDescripcion } from './diccionario.mjs';
import { precioVenta } from './buscador.mjs';

// ── 3.2.3-A: preferencias comerciales por CLÁUSULA (negación, condición y dimensiones separadas) ─────────────────────────
// 3.2.3 buscaba palabras sueltas: «No quiero uno adaptable» salía «adaptable» (la lista negativa solo tenía «adaptad…»).
// Ahora cada cláusula («…, pero …», «…; …», «. …») se lee con su polaridad, y cada DIMENSIÓN se guarda aparte:
//   original     el cliente exige (true) o no exige (false) la pieza original
//   equivalente  acepta otra marca / genérica / universal que monte SIN modificar (instalación directa)
//   adaptacion   acepta una pieza que haya que ADAPTAR físicamente o de otra moto sin compatibilidad confirmada
//   usado        acepta una pieza usada
//   restricciones  lo que prohíbe aunque acepte adaptar: sin_soldar, sin_cortar, sin_perforar
//   condicion    'si_no_hay_original': la alternativa solo cuenta si no aparece la original
// «No tiene que ser original» NO autoriza modificar la moto: solo dice original=false (y equivalente=true).
// Una cláusula que cuenta lo que dijo ANTES («antes te dije que…») no cuenta como preferencia vigente.
const NEG = /\b(?:no|nada|ni|sin|tampoco|nunca|jamas)\b/;
const T_ADAPT = /\b(?:adaptab\w*|adapt(?:ar|arle|arlo|arla|ado|ada|ados|adas|acion\w*|e)\b|parecid\w*|similar\w*|que se (?:le |lo |la )?parezca|(?:de |para )?otr[oa] (?:motor|moto|modelo)\b|cualquiera que (?:le |me )?sirva|invento\w*|modific\w*|(?:hacer|hacerle) (?:cambios|arreglos))/;
const T_RESTR = [['sin_soldar', /\bsold\w*/], ['sin_cortar', /\bcort(?:ar|arle|e|ando|ado)\b/], ['sin_perforar', /\b(?:perfor\w*|hacer(?:le)? (?:huecos|hoyos))\b/]];
const T_EQUIV = /\b(?:otra marca|otras marcas|generic\w*|universal\w*|alterno|alternativ\w*|equivalent\w*|que (?:le )?(?:sirva|monte|quede) igual|de instalacion directa)\b/;
const T_ORIG_EXIGE = /\b(?:sol(?:o|amente) (?:quiero |busco )?(?:el |la |lo )?(?:original|exact[oa]|mism[oa])|tiene que ser (?:el |la )?(?:original|exact[oa]|mism[oa])|(?:quiero|busco|buscame|necesito|prefiero|mejor) (?:el |la )?(?:original|exact[oa]|mism[oa])\b|(?:el |la )?original nada mas)/;
const T_ORIG_LIBRE = /\b(?:no (?:tiene|necesita) que ser (?:el |la )?original|aunque no sea (?:el |la )?(?:original|exact[oa]|mism[oa])|no importa (?:si no es|que no sea) (?:el |la )?original|no (?:es necesario|hace falta) (?:que sea )?(?:el |la )?original)\b/;
const T_USADO = /\busad[oa]s?\b/;
const CONDICION = /\b(?:si no (?:aparece|hay|lo tienen|la tienen|lo consiguen|la consiguen|lo encuentran|la encuentran|tienen|consiguen|encuentran)(?: (?:el|la) (?:original|exact[oa]))?|en caso de que no (?:haya|aparezca)|de no haber)\b/;
const PASADO = /\b(?:antes te (?:dije|habia dicho)|te habia dicho|ya te dije que|primero (?:dije|te dije))\b/;
// Aceptación aunque haya un «no»: «no importa si…», «no tengo problema con que…», «no me molesta que…».
const ACEPTA_CON_NO = /\b(?:no (?:tengo|hay) problema(?: con| en)?(?: que)?|no me (?:molesta|importa)(?: que)?|no importa(?: que| si)?)\b/;

const clausulas = (t) => t.split(/\s*(?:[.;!?\n]+|,?\s+pero\s+|,\s*(?=(?:aunque|mejor|bueno|igual|y si|si no|tampoco|ni)\b))\s*/).map((x) => x.trim()).filter(Boolean);

/** Lee un mensaje. Devuelve null si no dice nada de la pieza exacta/alternativas; si no, las dimensiones que SÍ dijo. */
export function leerPreferencias(texto) {
  const t = plano(texto || '');
  if (!t) return null;
  const p = { original: null, equivalente: null, adaptacion: null, usado: null, restricciones: [], condicion: null, ambigua: false, clausulas: [] };
  for (const c0 of clausulas(t)) {
    if (PASADO.test(c0)) { p.clausulas.push({ texto: c0, ignorada: 'cuenta lo que dijo antes' }); continue; }
    const cond = CONDICION.test(c0);
    // Quita la condición y los «no importa…» antes de buscar negaciones (no son un rechazo).
    let c = c0.replace(CONDICION, ' ').replace(/\b(?:aunque no sea|no importa si no es|no importa que no sea)\b/, ' ');
    const aceptaPeseNo = ACEPTA_CON_NO.test(c);
    if (aceptaPeseNo) c = c.replace(ACEPTA_CON_NO, ' ');
    const negado = (re) => { const m = c.match(re); if (!m) return null; const antes = c.slice(0, m.index).split(' ').slice(-7).join(' '); return NEG.test(antes) || /\bnada que\b/.test(antes); };
    const vista = {};
    if (T_ORIG_LIBRE.test(c0)) { vista.original = false; vista.equivalente = true; }
    else if (T_ORIG_EXIGE.test(c) && !negado(T_ORIG_EXIGE)) vista.original = true;
    const nA = negado(T_ADAPT);
    if (nA !== null) vista.adaptacion = !nA;
    const nE = negado(T_EQUIV);
    if (nE !== null) vista.equivalente = !nE;
    if (/\b(?:puede ser|sirve|me funciona|me vale)\b/.test(c) && /\bde otra marca\b/.test(c)) vista.equivalente = true;
    const nU = negado(T_USADO);
    if (nU !== null) vista.usado = !nU;
    for (const [r, re] of T_RESTR) { const n = negado(re); if (n === true) vista[r] = true; else if (n === false && !vista.adaptacion) vista.adaptacion = true; }
    // «sin modificar nada», «que le sirva sin modificar» = no acepta adaptación (aunque acepte otra marca).
    if (/\bsin (?:modific\w*|adapt\w*|cambi\w*|hacerle nada|tocar(?:le)? nada)\b/.test(c)) vista.adaptacion = false;
    if (!Object.keys(vista).length) continue;
    if (cond && vista.adaptacion) vista.condicion = 'si_no_hay_original';
    p.clausulas.push({ texto: c0.slice(0, 120), ...vista });
    // La cláusula posterior manda sobre la anterior en la misma dimensión (salvo restricciones, que se suman).
    for (const k of ['original', 'equivalente', 'adaptacion', 'usado']) if (vista[k] !== undefined) {
      if (p[k] !== null && p[k] !== vista[k] && k === 'adaptacion' && !vista.condicion && !p.condicion) p.ambigua = p.clausulas.length > 1 && !/\b(?:mejor|bueno|al final|pensandolo bien)\b/.test(c0);
      p[k] = vista[k];
    }
    if (vista.condicion) p.condicion = vista.condicion;
    for (const [r] of T_RESTR) if (vista[r] && !p.restricciones.includes(r)) p.restricciones.push(r);
  }
  // «Quiero el original, pero si no aparece puede ser adaptable»: prioridad al original, adaptación condicionada.
  if (p.original === true && p.adaptacion === true && !p.condicion) p.condicion = 'si_no_hay_original';
  const dijo = ['original', 'equivalente', 'adaptacion', 'usado'].some((k) => p[k] !== null) || p.restricciones.length;
  return dijo ? p : null;
}

/** Resumen en una etiqueta (compatibilidad con 3.2.3 y para la auditoría). */
export function etiquetaPreferencia(p) {
  if (!p) return null;
  if (p.ambigua) return 'ambigua';
  if (p.adaptacion === true) return 'adaptable';
  if (p.equivalente === true) return 'equivalente_directo';
  if (p.original === true || p.adaptacion === false || p.equivalente === false) return 'solo_exacta';
  if (p.original === false) return 'equivalente_directo';
  return null;
}

/** Lo que dijo el cliente sobre la pieza exacta o una alternativa (etiqueta). */
export function leerPreferencia(texto) { return etiquetaPreferencia(leerPreferencias(texto)); }

/** Une la preferencia vigente con la nueva: lo último que dijo, dimensión por dimensión, manda. */
export function unirPreferencias(antes, nueva) {
  if (!nueva) return antes || null;
  const b = antes ? { ...antes } : { original: null, equivalente: null, adaptacion: null, usado: null, restricciones: [], condicion: null };
  for (const k of ['original', 'equivalente', 'adaptacion', 'usado']) if (nueva[k] !== null && nueva[k] !== undefined) b[k] = nueva[k];
  // Exigir el original SIN condición deja de ofrecer adaptaciones y equivalentes («mejor búscame el original»).
  if (nueva.original === true && !nueva.condicion && nueva.adaptacion === null) { b.adaptacion = false; if (nueva.equivalente === null) b.equivalente = false; b.condicion = null; }
  if (nueva.adaptacion === true) b.condicion = nueva.condicion || (nueva.original === true ? 'si_no_hay_original' : null);
  if (nueva.adaptacion === false) b.condicion = null;
  b.restricciones = [...new Set([...(b.restricciones || []), ...(nueva.restricciones || [])])];
  b.ambigua = !!nueva.ambigua;
  return b;
}

/**
 * Actualiza la preferencia del estado con el mensaje del turno. Se guarda POR PIEZA (`piezas`: ids a los que aplica; si no hay
 * ninguna todavía, queda como preferencia general hasta que aparezca la pieza). Devuelve { dicha, cambio, preferencia (etiqueta),
 * antes, detalle, piezas }.
 */
export function actualizarPreferencia(estado, texto, ahora, piezas = []) {
  const nueva = leerPreferencias(texto);
  const etiquetaAntes = estado.preferencias?.alternativa || null;
  const restrAntes = estado.preferencias?.restricciones || [];
  if (!nueva) return { cambio: false, dicha: false, preferencia: etiquetaAntes };
  estado.preferencias_pieza = { ...(estado.preferencias_pieza || {}) };
  const destino = piezas.length ? piezas : ['_general'];
  let ultima = null;
  for (const id of destino) {
    const previa = estado.preferencias_pieza[id] || (id !== '_general' ? estado.preferencias_pieza._general : null) || null;
    const u = unirPreferencias(previa, nueva);
    const etq = etiquetaPreferencia(u);
    estado.preferencias_pieza[id] = { ...u, alternativa: etq, fuente: 'cliente', dicho: String(texto || '').slice(0, 160), en: ahora,
      historial: [...(previa?.historial || []), ...(previa ? [{ alternativa: previa.alternativa, en: previa.en }] : [])].slice(-6) };
    ultima = estado.preferencias_pieza[id];
  }
  if (piezas.length && estado.preferencias_pieza._general) delete estado.preferencias_pieza._general;
  estado.preferencias = { ...ultima, piezas: piezas.length ? piezas : [] };
  const nuevasR = (ultima.restricciones || []).filter((r) => !(restrAntes || []).includes(r));
  return { cambio: etiquetaAntes !== ultima.alternativa, dicha: true, preferencia: ultima.alternativa, antes: etiquetaAntes, detalle: ultima, piezas, restricciones_nuevas: nuevasR };
}

/** Preferencia que vale para una pieza (la suya; la general solo si es la única pieza). */
export function preferenciaDe(estado, item, unica = false) {
  return estado.preferencias_pieza?.[item?.id] || (unica ? estado.preferencias_pieza?._general || estado.preferencias || null : null);
}
/** ¿Se pueden investigar candidatos sin compatibilidad confirmada (adaptables / de otras motos) para esta pieza? */
export const permiteAdaptar = (p) => p?.adaptacion === true && !p?.ambigua;

// Piezas donde una improvisación es peligrosa: se puede proponer revisar, nunca sugerir modificarla.
const SIN_IMPROVISAR = new Set(['tanque', 'freno', 'banda', 'disco', 'manguera', 'llave_gasolina', 'carburador', 'cadena']);

/**
 * Busca la misma pieza en otras motos. `item` es el artículo del pedido; `fuente.buscar` es la lectura de inventario (solo lectura).
 * Devuelve { realizada, consultas[], candidatos[], descartados[], sin_improvisar, nota }.
 */
export async function explorarAlternativas(item, { fuente, contador, presupuesto = 3, limite = 30, maxCandidatos = 5, excluir = [] } = {}) {
  const c = conceptoPorClave(item?.k);
  const vacio = { realizada: false, consultas: [], candidatos: [], descartados: [], sin_improvisar: SIN_IMPROVISAR.has(item?.k), nota: null };
  if (!c || !fuente?.buscar) return { ...vacio, nota: !c ? 'pieza sin concepto' : 'sin fuente de inventario' };
  // Términos: el nombre de la pieza y sus nombres de catálogo («tanque», «tanque gasolina»), sin repetir la misma consulta.
  const vistos = new Set(), terminos = [];
  for (const t of [...(c.buscar || []), item.nombre || ''].map((x) => plano(x).replace(/\s+/g, ' ').trim()).filter(Boolean)) {
    if (vistos.has(t)) continue;
    vistos.add(t); terminos.push(t);
  }
  // Primero el término más específico (más palabras): «tanque gasolina» separa mejor que «tanque».
  terminos.sort((a, b) => b.split(' ').length - a.split(' ').length);
  const consultas = [], filas = new Map();
  for (const termino of terminos.slice(0, presupuesto)) {
    let r = null, error = null;
    try { r = await fuente.buscar({ termino, marca: null, modelo: null, incluirCero: true, limite }); if (contador) contador.n++; } catch (e) { error = String(e?.message || e).slice(0, 120); }
    consultas.push({ nivel: 'A', termino, marca: null, modelo: null, resultados: Array.isArray(r) ? r.length : null, error });
    for (const f of r || []) if (f?.codigo && !filas.has(f.codigo)) filas.set(f.codigo, f);
    // Con suficientes candidatos con existencia, no hace falta seguir.
    if ([...filas.values()].filter((f) => conceptoDeDescripcion(f.descripcion, item.k).k === item.k && Number(f.existencia) > 0).length >= maxCandidatos) break;
  }
  const candidatos = [], descartados = [];
  const fuera = new Set(excluir.filter(Boolean));
  for (const f of filas.values()) {
    if (fuera.has(f.codigo)) continue;
    const dc = conceptoDeDescripcion(f.descripcion, item.k);
    const base = { codigo: f.codigo, descripcion: f.descripcion, existencia: Math.max(0, Number(f.existencia) || 0) };
    if (dc.k !== item.k) { descartados.push({ ...base, motivo: dc.k ? `es otra pieza (${String(dc.k).replace('_', ' ')})` : `no es la pieza completa (${dc.cabeza || 'sin nombre'})` }); continue; }
    if (!(base.existencia > 0)) { descartados.push({ ...base, motivo: 'agotado' }); continue; }
    const p = precioVenta(f);
    if (!Number.isFinite(p.centavos)) { descartados.push({ ...base, motivo: 'sin precio vigente' + (p.nota ? ` (${p.nota})` : '') }); continue; }
    candidatos.push({ ...base, precio: p.centavos / 100, marca: f.marca_nombre || null, modelos: String(f.modelo_nombre || '').trim() || null,
      estado: 'por_verificar', motivo: 'misma pieza registrada para otra moto; compatibilidad sin confirmar' });
  }
  candidatos.sort((a, b) => b.existencia - a.existencia || String(a.codigo).localeCompare(String(b.codigo)));
  return { realizada: true, consultas, candidatos: candidatos.slice(0, maxCandidatos), descartados: descartados.slice(0, 15),
    total_filas: filas.size, sin_improvisar: SIN_IMPROVISAR.has(item.k),
    nota: candidatos.length ? 'candidatos por revisar: nadie confirmó que sirvan' : 'no apareció la pieza completa con existencia en otras motos' };
}
