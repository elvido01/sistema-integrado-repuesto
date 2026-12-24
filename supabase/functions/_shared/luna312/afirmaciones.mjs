// Luna 3.1.2 — identificadores y afirmaciones del cliente (determinista, sin red, sin IA).
//
// Dos defectos que reprodujo Codex en 3.1.1 venían del mismo sitio: el motor buscaba PALABRAS dentro del texto.
//   · «V1» se encontraba dentro de «V10» y «PRO» dentro de «PROXIMA» (búsqueda por el principio de la palabra).
//   · «No es Sport» contiene «sport», y eso contaba como si el cliente lo hubiera afirmado.
// Aquí los identificadores se comparan PIEZA POR PIEZA (letras y cifras separadas: CG150 = [cg,150] ≠ [cg,1500]) y
// cada mención del cliente lleva su polaridad: afirma, niega, duda, anterior, pregunta o tercero (lo dice otra persona).
// Lo negado nunca se convierte en evidencia positiva; lo dudoso tampoco: se pregunta.
import { simple, plano } from '../luna29/texto.mjs';

export const VERSION_AFIRMACIONES = 'afirmaciones-312b.1';

// Formas que significan lo mismo (normalización legítima; no se pierde información: cada grupo es UN valor).
const CANON = new Map(Object.entries({
  delantera: 'delantero', alante: 'delantero', adelante: 'delantero', frontal: 'delantero',
  trasera: 'trasero', atras: 'trasero', atra: 'trasero', detra: 'trasero', posterior: 'trasero',
  derecha: 'derecho', izquierda: 'izquierdo',
  carburada: 'carburado', carburador: 'carburado', carburacion: 'carburado',
  inyectada: 'inyeccion', inyectado: 'inyeccion', efi: 'inyeccion',
  // 3.2: «banda de freno» es el NOMBRE de la pieza (en RD también «banda disco» = pastilla): no dice el tipo de freno.
  tambor: 'tambor', zapata: 'tambor', zapatas: 'tambor', discos: 'disco',
  estandar: 'standard', standar: 'standard', estandard: 'standard', std: 'standard', normal: 'standard', nolmal: 'standard',
  completa: 'completo', completos: 'completo', completas: 'completo',
  deportiva: 'sport', deportivo: 'sport', sports: 'sport', spor: 'sport', esport: 'sport', espor: 'sport', esports: 'sport', spot: 'sport',
}));
// Valores que se excluyen entre sí: decir uno es decir que NO es el otro.
export const OPUESTOS = [['delantero', 'trasero'], ['derecho', 'izquierdo'], ['disco', 'tambor'], ['carburado', 'inyeccion'], ['sport', 'standard']];
// A qué dimensión pertenece un valor (para preguntar lo que falta con la palabra correcta).
export const DIMENSION = { delantero: 'posicion', trasero: 'posicion', derecho: 'lado', izquierdo: 'lado', disco: 'freno', tambor: 'freno', carburado: 'alimentacion', inyeccion: 'alimentacion' };
// Palabras que, pegadas a una versión, forman OTRA versión («SUPER standard», «standard PLUS»): coincidencia parcial.
const MODIFICADORES = new Set(['super', 'plus', 'pro', 'max', 'gt', 'gts', 'sport', 'deluxe', 'dlx', 'special', 'especial', 'xtreme', 'extreme',
  'lite', 'evo', 'turbo', 'premium', 'classic', 'clasica', 'nueva', 'new', 'ii', 'iii', 'iv', 'fi', 'r', 's', 'x', 'xl']);

// ── Identificadores ──────────────────────────────────────────────────────────
/** «LX200ZH-10A» → [lx,200,zh,10,a]; «V-1» y «V1» → [v,1]; «CG 150» y «CG150» → [cg,150]. */
export function tokensId(s) {
  const t = plano(s).replace(/([a-z])(\d)/g, '$1 $2').replace(/(\d)([a-z])/g, '$1 $2');
  return t ? t.split(' ').filter(Boolean).map((w) => CANON.get(w) || w) : [];
}
export const claveId = (s) => tokensId(s).join(' ');

/**
 * aprobado vs cliente: 'exacta' (mismas piezas), 'parcial' (una es el principio pieza por pieza de la otra:
 * STRYKER ⊂ STRYKER 125, LX200ZH ⊂ LX200ZH-10A; sirve para BUSCAR candidatos, nunca para confirmar) o 'distinta'
 * (CG150 ≠ CG1500, V1 ≠ V10, PRO ≠ PROXIMA, 100 ≠ 1000).
 */
export function compararId(aprobado, cliente) {
  const a = tokensId(aprobado), b = tokensId(cliente);
  if (!a.length || !b.length) return 'distinta';
  if (a.join(' ') === b.join(' ')) return 'exacta';
  const [c, l] = a.length < b.length ? [a, b] : [b, a];
  return c.every((t, i) => l[i] === t) ? 'parcial' : 'distinta';
}

// ── Afirmaciones ─────────────────────────────────────────────────────────────
const DUDA = /\b(?:no estoy segur[oa]|no se si|no se cual|no se que|no recuerdo|no me acuerdo|creo que|creo q|creo|parece que|me parece|parece|tal vez|talvez|quizas?|a lo mejor|puede ser|puede que|capaz que|supongo|imagino)\b/;
const TERCERO = /\b(?:dice que|dijo que|dicen que|me dijeron|me dicen|me dijo|segun (?:el|la|mi)|el mecanico|mi mecanico|el tecnico|el muchacho)\b/;
const ANTERIOR = /\b(?:antes|tenia|tuve|la vieja|el viejo|anterior|la de antes|ya no tengo|vendi|cambie la|pensaba|pense|creia|crei)\b/;
// 3.1.2-B: la moto de OTRA persona («la Sport es de mi hermano») no dice nada de la del cliente.
const AJENA = /\b(?:de mi (?:hermano|hermana|primo|prima|papa|mama|padre|madre|tio|tia|esposa|esposo|mujer|marido|amigo|amiga|vecino|vecina|cunado|cunada|hijo|hija|jefe|socio)|de un amigo|de una amiga|de otra persona|de otro cliente)\b/;
// Comparar o preguntar por otra opción («¿y para la Sport?», «¿qué diferencia hay entre la Sport y la normal?») no la afirma.
const COMPARA = /\b(?:diferencia|diferencias|comparar|comparacion|versus|vs)\b/;
// Palabras que excluyen lo que sigue igual que «no»: «descarta la Sport», «olvida la Sport», «cualquiera menos la Sport».
const EXCLUYE = new Set(['descarta', 'descartala', 'descartalo', 'descarte', 'descarten', 'descartamos', 'olvida', 'olvidate', 'olvidese', 'olviden', 'quita', 'quitale', 'quitala', 'excepto', 'salvo', 'menos', 'exceptuando']);
const CORRECCION = /\b(?:me equivoque|me confundi|perdon|disculpa|disculpe|corrijo|mejor dicho|quise decir|en realidad|realmente es|no no)\b/;
// «no» que niega lo que sigue: «no es», «no tengo», «no la», «no quiero el»…
const VERBO_NEG = new Set(['es', 'era', 'son', 'sera', 'fue', 'tengo', 'tiene', 'uso', 'quiero', 'necesito', 'busco', 'ocupo', 'lleva', 'trae',
  'la', 'el', 'lo', 'los', 'las', 'de', 'del', 'un', 'una',
  // 3.1.2-B: «no me refiero a la Sport», «no hablo de la Sport», «no quiero la versión Sport», «no e la sport» (es).
  'me', 'refiero', 'hablo', 'digo', 'a', 'al', 'sea', 'e', 'version', 'modelo']);
// 3.1.2 (G16): «ya no es la CG150 cambié a una AX100» llega sin comas: los verbos de cambio también cortan la negación.
const CORTE = new Set(['es', 'son', 'era', 'sino', 'pero', 'ahora', 'mas', 'solamente', 'solo', 'cambie', 'cambiamos', 'compre', 'compramos', 'pase', 'tengo', 'e', 'resulta', 'y']);

/** Cláusulas de un mensaje con su polaridad de base y los tramos negados. */
export function leerAfirmaciones(texto) {
  const s = simple(texto);
  const pregGlobal = /^¿/.test(s);
  const crudas = s.split(/(?<=[.,;:!?\n])|\b(?=pero\b|sino\b|ahora\b|resulta que\b|y resulta\b)/).map((x) => x.trim()).filter(Boolean);
  const clausulas = [];
  for (const c of crudas) {
    const t = plano(c);
    if (!t) continue;
    const w = t.split(' ');
    // Pregunta sobre la identidad misma («¿es la Sport?», «¿cuál es la mía?»). «¿Tienes el centro de la Sport?» afirma la moto.
    const esPregunta = /\?\s*$/.test(c) || (pregGlobal && crudas.length === 1);
    const base = DUDA.test(t) ? 'duda' : TERCERO.test(t) ? 'tercero' : ANTERIOR.test(t) ? 'anterior' : AJENA.test(t) ? 'ajena' : COMPARA.test(t) ? 'pregunta'
      : esPregunta && /^(?:es|sera|seria|cual|o es|o la|o el|y si es|y si|y para|y la|y el|y en|y que tal|y tambien|tambien (?:para|hay|sirve)|como (?:se|saber))\b/.test(t) ? 'pregunta' : 'afirma';
    const negados = [];
    for (let i = 0; i < w.length; i++) {
      const excluye = EXCLUYE.has(w[i]) && !(w[i] === 'menos' && ['o', 'mas', 'al', 'lo', 'por'].includes(w[i - 1]));
      if (!['no', 'ni', 'nunca', 'tampoco'].includes(w[i]) && !excluye) continue;
      if (w[i] === 'no' && w[i + 1] === 'no') { i++; continue; } // «no no, es la 150» = corrección, no negación
      if (w[i] === 'no' && !VERBO_NEG.has(w[i + 1])) continue; // «no hay», «no tienen», «no estoy seguro»: no niegan lo que sigue
      let j = i + 1;
      while (j < w.length && VERBO_NEG.has(w[j])) j++;
      let fin = j;
      while (fin < w.length && !CORTE.has(w[fin])) fin++;
      if (fin > j) negados.push([j, fin]);
      i = Math.max(i, fin - 1);
    }
    // «no es honda es loncin» (sin coma): lo negado seguido de «es / sino / son» + otra cosa también es una corrección.
    const corrige = negados.some(([, y]) => ['es', 'sino', 'son'].includes(w[y]) && y + 1 < w.length);
    // Retracta lo dicho justo antes sin decir otra cosa: «me equivoqué», «te dije Sport pero me equivoqué», «esa era la anterior»,
    // «esa no es», «olvida eso». Lo retractado deja de ser evidencia y se vuelve a preguntar.
    const resto = t.replace(CORRECCION, ' ').replace(/\b(?:pero|y|si|no|ok|oye|mira|ah|eh|amigo|mi|hermano|loco|mano|socio|jefe|ya)\b/g, ' ').trim();
    const retracta = (CORRECCION.test(t) && !resto) || /^(?:esa|ese|eso|la otra|el otro) (?:era|fue) (?:la |el )?(?:anterior|de antes|vieja|viejo)$/.test(t)
      || /^(?:no )?(?:esa|ese) no (?:es|e)$/.test(t) || /^(?:olvida|olvidate de|descarta|quita|borra)(?:lo|la)? ?(?:eso|esa|ese|lo que te dije|lo anterior)?$/.test(t);
    clausulas.push({ texto: t, palabras: w, base, negados, retracta, correccion: CORRECCION.test(t) || corrige || retracta });
  }
  const todo = plano(texto);
  return { clausulas, duda: DUDA.test(todo), tercero: TERCERO.test(todo), tercero_niega: TERCERO.test(todo) && /\bno\b/.test(todo),
    // 3.2: «no, la 125» / «no, es la normal»: un «no» suelto seguido de lo que sí es también corrige.
    correccion: CORRECCION.test(todo) || clausulas.some((c, i) => c.correccion || (c.negados.length && clausulas[i + 1]?.base === 'afirma') || (/^(?:no|nop|nah|negativo)$/.test(c.texto) && clausulas[i + 1]?.base === 'afirma')) };
}

/** Busca un identificador (pieza por pieza) en las palabras de una cláusula. Devuelve [{ini, fin, parcial}]. */
function ocurrencias(palabrasClausula, termino) {
  const t = tokensId(termino);
  if (!t.length) return [];
  const ws = palabrasClausula.flatMap((w, i) => tokensId(w).map((x) => ({ x, i })));
  const out = [];
  for (let k = 0; k + t.length <= ws.length; k++) {
    if (!t.every((p, j) => ws[k + j].x === p)) continue;
    // Pegado a la pieza de otra palabra: «v1» dentro de «v10» no ocurre (tokens distintos); «cg 150 0» sí sería otra.
    const sigue = ws[k + t.length], antes = ws[k - 1];
    const continua = sigue && sigue.i === ws[k + t.length - 1].i; // la misma palabra sigue (lx200zh|10a)
    const modificada = (sigue && MODIFICADORES.has(sigue.x) && !t.includes(sigue.x)) || (antes && MODIFICADORES.has(antes.x) && !t.includes(antes.x));
    out.push({ ini: ws[k].i, fin: ws[k + t.length - 1].i, parcial: continua || modificada });
  }
  return out;
}

/** Valor «hermano» de una versión con cifra: V1 ↔ V10, V2 ↔ V20 (misma letra, otro número). */
function hermanos(palabrasClausula, termino) {
  const t = tokensId(termino);
  if (t.length !== 2 || !/^[a-z]+$/.test(t[0]) || !/^\d+$/.test(t[1])) return false;
  return palabrasClausula.some((w) => { const x = tokensId(w); return x.length === 2 && x[0] === t[0] && /^\d+$/.test(x[1]) && x[1] !== t[1]; });
}

/**
 * Polaridad de un término en lo que dijo el cliente (mensajes en orden cronológico; lo último manda, y una
 * corrección explícita manda sobre lo anterior). Devuelve { pol, parcial, otro_valor } con
 * pol ∈ 'afirma' | 'niega' | 'duda' | 'pregunta' | 'tercero' | 'retractada' | null (no lo mencionó).
 * Lo «anterior» y lo «ajeno» (la moto de otra persona) no cuentan; «me equivoqué» retracta la afirmación de justo antes.
 */
export function polaridad(dichos, termino) {
  let pol = null, parcial = false, otro = false, fijado = false, seq = 0, ultimaMencion = -9;
  const opuestos = (OPUESTOS.find((g) => g.includes(claveId(termino))) || []).filter((x) => x !== claveId(termino));
  for (const d of (Array.isArray(dichos) ? dichos : [dichos]).filter(Boolean)) {
    const a = typeof d === 'object' && d.clausulas ? d : leerAfirmaciones(d);
    for (const c of a.clausulas) {
      seq++;
      if (c.retracta) { if (ultimaMencion === seq - 1 && pol === 'afirma') { pol = 'retractada'; fijado = false; } continue; }
      if (c.base === 'anterior' || c.base === 'ajena') continue;
      const enNegado = (i) => c.negados.some(([x, y]) => i >= x && i < y);
      for (const o of ocurrencias(c.palabras, termino)) {
        const p = enNegado(o.ini) ? (c.base === 'duda' || c.base === 'tercero' ? c.base : 'niega') : c.base;
        if (o.parcial && p === 'afirma') { parcial = true; continue; }
        if (fijado && !c.correccion && !a.correccion && p !== 'afirma' && p !== 'niega') continue;
        pol = p; fijado = p === 'afirma' || p === 'niega'; ultimaMencion = seq;
      }
      // Afirmar el valor opuesto («es el trasero») = no es este; negarlo no dice nada de este.
      const esteAqui = ocurrencias(c.palabras, termino).some((o) => !enNegado(o.ini));
      if (!esteAqui) for (const op of opuestos) for (const o of ocurrencias(c.palabras, op)) if (!enNegado(o.ini) && c.base === 'afirma' && !o.parcial) { pol = 'niega'; otro = true; fijado = true; ultimaMencion = seq; }
      if (c.base === 'afirma' && hermanos(c.palabras.filter((_, i) => !enNegado(i)), termino) && pol !== 'afirma') { otro = true; if (!pol) { pol = 'niega'; fijado = true; } }
    }
  }
  return { pol, parcial: parcial && pol == null, otro_valor: otro };
}

/**
 * Texto con lo NEGADO y lo ANTERIOR quitado: para leer la moto sin tomar «no es Honda» por Honda ni «antes tenía una
 * CG125» por la moto de ahora. Lo dudoso se deja (se pregunta). Si no hay nada que quitar, devuelve el texto tal cual.
 */
export function tapadoNegado(texto) {
  const a = leerAfirmaciones(texto);
  const hayActual = a.clausulas.some((c) => c.base !== 'anterior' && c.base !== 'ajena');
  const tapadas = [];
  const partes = a.clausulas.map((c) => {
    if ((c.base === 'anterior' || c.base === 'ajena') && hayActual) { tapadas.push(...c.palabras.filter((w) => !VERBO_NEG.has(w))); return ''; }
    return c.palabras.map((w, i) => (c.negados.some(([x, y]) => i >= x && i < y) && !VERBO_NEG.has(w) ? (tapadas.push(w), '') : w)).filter(Boolean).join(' ');
  });
  return { texto: tapadas.length ? partes.filter(Boolean).join(' . ') : String(texto ?? ''), tapadas, correccion: a.correccion };
}
