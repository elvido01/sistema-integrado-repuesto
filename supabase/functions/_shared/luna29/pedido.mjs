// Luna 2.9.2 — descomponer un pedido en piezas independientes.
//
// «El guarda lodo de alante blanco la careta sin el foco y la parte de atrás la
// mica derecha de atrás los dos espejos y el pedal de los frenos de atrás» →
// 6 artículos, cada uno con sus dimensiones (pieza, cantidad, color, lado,
// posición, medida, versión, complemento, «sin…», «con…»). Determinista: no
// gasta una llamada de IA por pieza. Lo que no entiende lo marca como dudoso.
//
// También lee las MODIFICACIONES de un pedido anterior: «quítame las franjas»,
// «la quiero negra», «la derecha solamente», «agrégame el millero», «dame el
// precio de todo junto».

import { plano, simple } from './texto.mjs';
import { polaridad } from '../luna312/afirmaciones.mjs';
import { especificaciones, textoEspecificaciones } from './especificaciones.mjs';
import { CONCEPTOS, conceptoPorClave, DUDOSAS, DUDOSAS_ACLARAR, DEBILES } from './diccionario.mjs';

const COLORES = [
  ['blanco', /\bblanc[oa]s?\b/], ['negro', /\bnegr[oa]s?\b/], ['rojo', /\broj[oa]s?\b/], ['azul', /\bazul(?:es)?\b/],
  ['gris', /\bgris(?:es)?\b/], ['dorado', /\bdorad[oa]s?\b/], ['plateado', /\bplatead[oa]s?\b|\bplata\b/],
  ['amarillo', /\bamarill[oa]s?\b/], ['verde', /\bverdes?\b/], ['naranja', /\bnaranjas?\b|\banaranjad[oa]s?\b/],
  ['cromado', /\bcromad[oa]s?\b/], ['morado', /\bmorad[oa]s?\b/], ['transparente', /\btransparentes?\b|\bclear\b/],
  ['ahumado', /\bahumad[oa]s?\b/],
];
const POS_DEL = /\b(?:delanter[oa]s?|alante|adelante|de delante|del frente)\b/;
const POS_TRA = /\b(?:traser[oa]s?|de atras|atras|de atra|atra|de detras|detra)\b/;
const LADO_D = /\b(?:derech[oa]s?|de la derecha)\b/;
const LADO_I = /\b(?:izquierd[oa]s?|de la izquierda)\b/;
const MEDIDA = /\b(?:std|estandar|standard)\b|\b0 ?(25|50|75)\b|\b(?:a|en) (25|50|75)\b/;
const NUMEROS = { un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, par: 2 };
const FEMENINO = new Set(['leva', 'muela_cambio', 'horquilla_cambio', 'horquilla_timon', 'estrella_selectora', 'fresa_cambio', 'pastilla', 'careta', 'curva_escape', 'base_motor', 'mica', 'junta', 'anilla', 'valvula', 'tapa', 'cadena', 'cadenita', 'volanta', 'aleta',
  'bateria', 'culata', 'manesilla', 'bomba', 'manguera', 'goma', 'parrilla', 'banda', 'bujia', 'bobina', 'colita', 'biela',
  'abrazadera', 'defensa', 'botella', 'franja', 'palanca_freno', 'base', 'catalina', 'caja_filtro', 'tuerca', 'arandela', 'correa', 'taza',
  'varilla', 'cola', 'bocina', 'cubierta', 'pesa', 'campana', 'transmision', 'forro_x', 'taira', 'copa', 'oreja', 'visera', 'falda', 'barra', 'llave', 'mata_perro']);
// Palabras-material que, pegadas a otra pieza, la describen («tanque plástico»).
const ADJETIVALES = new Set(['plastico', 'cover']);
// Piezas que suelen llevar el lugar pegado («aleta tanque», «sello válvula», «cable millero»).
const COMPLEMENTABLES = new Set(['aleta', 'mica', 'tapa', 'cover', 'base', 'bombillo', 'sello', 'junta', 'cable', 'protector', 'tensor', 'switch', 'kit', 'bomba', 'manguera', 'filtro', 'embrague',
  // 3.1: «manecilla DEL clutch / DE freno» es una manecilla, no dos piezas (antes ofrecía un centro de cloche).
  'manesilla']);
const NO_COMPLEMENTO = new Set(['la', 'el', 'los', 'las', 'un', 'una', 'mi', 'su', 'moto', 'motor', 'atras', 'alante', 'adelante', 'delante', 'derecha', 'izquierda', 'derecho', 'izquierdo', 'que', 'esa', 'ese', 'esta', 'este']);
// «pistón marca Rhyno», «de marca Gato»: la marca es del REPUESTO (nunca de la moto).
export const MARCA_PIEZA = /(?<!moto(?: es)? )\b(?:de )?(?:la )?marca ([a-z][a-z0-9]+)\b/;
const CORRECCION = /\b(?:mejor|entonces|no|perdon|cambia\w*|en vez|si fuera|me quedo con|dejame|dame|ok)\b/;
const ADICION = /\b(?:tambien|agrega\w*|anade\w*|ademas|otro|otra|suma\w*|ponme|ponle)\b/;
const HEADER = /\b(?:la )?parte de (atras|alante|adelante|delante)\b/g;

export const esFemenino = (k) => FEMENINO.has(k);
function concordar(adj, k) {
  if (!FEMENINO.has(k)) return adj;
  return adj.replace(/o$/, 'a');
}

/** Todas las apariciones de piezas, sin solaparse (gana la más larga). */
function apariciones(t, conceptos = CONCEPTOS) {
  const hits = [];
  for (const c of conceptos) {
    const re = new RegExp(c.patron.source, 'g');
    for (const m of t.matchAll(re)) hits.push({ k: c.k, ini: m.index, fin: m.index + m[0].length, txt: m[0] });
  }
  hits.sort((a, b) => a.ini - b.ini || (b.fin - b.ini) - (a.fin - a.ini));
  const out = [];
  for (const h of hits) {
    const choca = out.find((o) => h.ini < o.fin && h.fin > o.ini);
    if (!choca) { out.push(h); continue; }
    if ((h.fin - h.ini) > (choca.fin - choca.ini)) out.splice(out.indexOf(choca), 1, h);
  }
  return out.sort((a, b) => a.ini - b.ini);
}

/**
 * Lee un mensaje. Devuelve { items, operaciones, traza }.
 * Los items aún no tienen moto: el estado se la pone (moto actual).
 */
export function descomponerPedido(textoNormalizado, { palabrasMoto = new Set(), conceptos = CONCEPTOS } = {}) {
  // Las comas y los puntos separan piezas: se conservan como « , » para leer los huecos.
  const t = ' ' + simple(textoNormalizado).replace(/[,.;:]+/g, ' , ').replace(/[^a-z0-9, ]+/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
  const operaciones = [];
  const traza = [];
  const hits = apariciones(t, conceptos);

  // Encabezados de sección («la parte de atrás»): posición por defecto de lo que sigue.
  const headers = [...t.matchAll(HEADER)].map((m) => ({ ini: m.index, fin: m.index + m[0].length,
    pos: /atras/.test(m[1]) ? 'trasero' : 'delantero' }));

  // Operaciones sobre la lista anterior.
  const quitar = /\b(?:quitame|quita|quitale|quitenme|elimina|eliminame|borra|borrame|saca|sacame|olvida|olvidate|olvidese|olvidalo|descarta|descartame|ya no (?:quiero|necesito|me hace falta))\s+(?:(?:de|del)\s+)?(?:(?:el|la|los|las|lo)\s+)?/g;
  const quitados = new Set();
  const opDe = new Map(); // aparición quitada → su operación (para saber CUÁL junta, qué lado)
  const marcarQuitado = (h) => {
    const lado = (t.slice(h.fin, h.fin + 14).match(/^ (derech|izquierd)[oa]\b/) || [])[1];
    const op = { tipo: 'quitar', k: h.k, ...(lado ? { lado: lado + 'o' } : {}) };
    operaciones.push(op); quitados.add(h); opDe.set(h, op);
  };
  // «sin la junta» al principio del mensaje también quita (en medio, «careta sin el foco» describe la pieza).
  const inicioSin = t.match(/^ (?:(?:y|ok|pero|mejor|entonces|dale) (?:, )?)*sin (?:el|la|los|las) /);
  for (const m of [...t.matchAll(quitar), ...(inicioSin ? [Object.assign([inicioSin[0]], { index: 0 })] : [])]) {
    const desde = m.index + m[0].length;
    const h = hits.find((x) => x.ini >= desde - 1 && x.ini <= desde + 1);
    if (h) { if (!quitados.has(h)) marcarQuitado(h); continue; }
    // «quítame la tapa de bujía»: no se reconoce la pieza que quita, pero seguro que no está PIDIENDO una bujía.
    const sig = hits.find((x) => x.ini > desde && /^(?:[a-z]+ )(?:de|del|de la|de los|de las) $/.test(t.slice(desde, x.ini)));
    if (sig) { quitados.add(sig); traza.push({ paso: 'quitar_no_reconocido', de: t.slice(desde, sig.fin).trim() }); }
  }
  const soloM = t.match(/\b(?:dejame|deja|ponme|quiero|dame)?\s*(?:solo|solamente|nada mas)\s+(?:(?:el|la|los|las)\s+)?/);
  if (soloM) {
    const resto = t.slice(soloM.index + soloM[0].length);
    if (/^(?:las|los)? ?otr[ao]s/.test(resto)) operaciones.push({ tipo: 'conservar_otros' });
    else if (/^(?:la |el )?derech/.test(resto)) operaciones.push({ tipo: 'solo_lado', lado: 'derecho' });
    else if (/^(?:la |el )?izquierd/.test(resto)) operaciones.push({ tipo: 'solo_lado', lado: 'izquierdo' });
    else {
      const ks = hits.filter((h) => h.ini >= soloM.index).map((h) => h.k);
      if (ks.length) operaciones.push({ tipo: 'solo', ks });
    }
  }
  if (/\b(?:la|el) (?:derecha|derecho) (?:solamente|solo|nada mas)\b/.test(t)) operaciones.push({ tipo: 'solo_lado', lado: 'derecho' });
  if (/\b(?:la|el) (?:izquierda|izquierdo) (?:solamente|solo|nada mas)\b/.test(t)) operaciones.push({ tipo: 'solo_lado', lado: 'izquierdo' });
  // 3.2.1: «cambia el delantero por el trasero», «el derecho no, el izquierdo»: cambia la posición o el lado de lo pedido.
  {
    const V = { delanter: 'delantero', traser: 'trasero', derech: 'derecho', izquierd: 'izquierdo' };
    const R = '(delanter|traser|derech|izquierd)[oa]s?';
    const m = t.match(new RegExp('\\bcambi\\w* (?:el|la|lo|los|las) ' + R + ' por (?:el|la|lo|los|las) ' + R + '\\b'))
      || t.match(new RegExp('\\b(?:el|la|los|las) ' + R + ' no (?:, )?(?:es |era |quiero )?(?:el|la|los|las) ' + R + '\\b'));
    const campo = (r) => (/delanter|traser/.test(r) ? 'posicion' : 'lado');
    if (m && campo(m[1]) === campo(m[2]) && m[1] !== m[2]) operaciones.push({ tipo: 'cambiar_atributo', campo: campo(m[1]), de: V[m[1]], a: V[m[2]] });
  }
  // 3.2.1: «de esos dos solamente uno» (sin decir cuál): se pregunta cuál; «lo otro déjalo así»: lo demás sigue igual.
  if (!hits.length && /\b(?:solo|solamente|nada mas|nomas) (?:uno|una)\b|\bde (?:esos|esas)(?: dos)? (?:solo |solamente |nada mas )?(?:uno|una)\b/.test(t)) operaciones.push({ tipo: 'uno_de_dos' });
  if (/\blo (?:otro|demas) (?:dejalo|dejelo|deja|dejamelo|queda|se queda) (?:asi|igual)\b|\blo (?:otro|demas) igual\b/.test(t)) operaciones.push({ tipo: 'conservar_otros' });
  if (/\b(?:precio de todo|todo junto|el total|cuanto (?:es|seria|sale|saldria|me sale|hace|hacen|me hace|da|suma) todo|cuanto (?:es|seria) (?:el|en) total|en total|de todo eso|todo eso)\b/.test(t)) operaciones.push({ tipo: 'total' });
  if (/\btodo el juego\b|\bel juego completo\b/.test(t)) operaciones.push({ tipo: 'juego' });
  // Respuesta a «¿solamente el centro o el conjunto completo?» (sin nombrar otra pieza).
  // 3.1.2: «No quiero el completo» (con verbo entre «no» y «completo») = la pieza sola.
  else if (!hits.length && /\bcomplet[oa]s?\b/.test(t) && polaridad(t, 'completo').pol === 'niega') operaciones.push({ tipo: 'variante', completo: false });
  else if (!hits.length && /\bcomplet[oa]s?\b/.test(t) && !/\bno (?:el|la|lo)? ?complet/.test(t)) operaciones.push({ tipo: 'variante', completo: true });
  else if (!hits.length && /\b(?:solo|solamente|nada mas)\b/.test(t)) operaciones.push({ tipo: 'variante', completo: false });
  if (operaciones.some((o) => o.tipo === 'uno_de_dos')) for (let i = operaciones.length - 1; i >= 0; i--) if (operaciones[i].tipo === 'variante') operaciones.splice(i, 1);
  const colorSuelto = t.match(/\b(?:la|lo|los|las) quiero (?:en )?(\w+)\b|\b(?:que sea|mejor) (?:en )?(\w+)\b/);
  if (colorSuelto && !hits.length) {
    const w = colorSuelto[1] || colorSuelto[2];
    const col = COLORES.find(([, re]) => re.test(' ' + w + ' '));
    if (col) operaciones.push({ tipo: 'color', color: col[0] });
  }

  // Cada aparición: ¿pieza nueva, complemento de la anterior o modificador?
  const items = [];
  let ultimo = null;
  let finAnterior = 0;
  let ultimoFueComplemento = false;
  let quitado = null; // la pieza que se acaba de quitar
  for (let i = 0; i < hits.length; i++) {
    const h = hits[i];
    if (quitados.has(h)) { finAnterior = h.fin; quitado = h; continue; }
    const hueco = t.slice(finAnterior, h.ini).trim();
    if (quitado && opDe.has(quitado)) {
      // «quítame la junta DE culata»: «culata» dice cuál junta; no es otra pieza que se pide.
      if (/^(?:de|del|de la|de los|de las|para el|para la)$/.test(hueco) || (hueco === '' && ADJETIVALES.has(h.k))) {
        const op = opDe.get(quitado);
        op.complemento = [op.complemento, h.txt].filter(Boolean).join(' ');
        finAnterior = h.fin; continue;
      }
      // «quítame el pistón y las anillas»: se quitan las dos.
      if (/^(?:y|ni) (?:el|la|los|las)$/.test(hueco)) { marcarQuitado(h); finAnterior = h.fin; quitado = h; continue; }
    }
    quitado = null;
    // «el selenio de 5 cables», «cdi con 4 cables»: conectores de la pieza anterior, no otra pieza.
    if (/^(?:cables?|pines?)$/.test(h.txt) && ((ultimo && /^(?:de |con |)\d{1,2}$/.test(hueco)) || /\b(?:de|con) \d{1,2}\s*$/.test(t.slice(Math.max(0, h.ini - 10), h.ini)))) {
      traza.push({ paso: 'especificacion_no_pieza', pieza: ultimo?.k || null, de: hueco + ' ' + h.txt });
      finAnterior = h.fin;
      continue;
    }
    const previo = ultimo && conceptoPorClave(ultimo.k);
    // «sin el foco», «con todo y base»: modificador de la pieza anterior.
    const sinM = /(?:^|\s)sin(?: (?:el|la|los|las|su))?$/.test(hueco);
    const conM = /(?:^|\s)con (?:todo y|su|sus)(?: (?:el|la|los|las))?$/.test(hueco)
      || (/(?:^|\s)con(?: (?:el|la|los|las))?$/.test(hueco) && ['base', 'bombillo', 'farol', 'tapa', 'cable'].includes(h.k));
    if (ultimo && (sinM || conM)) {
      (sinM ? ultimo.sin : ultimo.con).push(h.txt.replace(/s$/, ''));
      traza.push({ paso: 'modificador', pieza: ultimo.k, [sinM ? 'sin' : 'con']: h.txt });
      finAnterior = h.fin;
      ultimoFueComplemento = true;
      continue;
    }
    // «junta DE culata», «protector de farol», «sello válvula», «tanque plástico».
    const deConecta = /^(?:de|del|de la|de los|de las|para|para el|para la|pa)$/.test(hueco);
    const pegado = hueco === '' && !ultimoFueComplemento && (COMPLEMENTABLES.has(ultimo?.k) || ADJETIVALES.has(h.k));
    if (ultimo && ((previo?.generico && deConecta) || (deConecta && COMPLEMENTABLES.has(ultimo.k)) || pegado)) {
      ultimo.complemento = [ultimo.complemento, h.txt].filter(Boolean).join(' ');
      // La palabra que dijo el cliente si es una forma de búsqueda del concepto («clutch» y no «cloche»).
      const bq = conceptoPorClave(h.k).buscar;
      ultimo.terminos_extra.push(bq.includes(h.txt) ? h.txt : bq[0]);
      traza.push({ paso: 'complemento', pieza: ultimo.k, de: h.txt });
      finAnterior = h.fin;
      ultimoFueComplemento = true;
      continue;
    }
    ultimoFueComplemento = false;
    // Pieza nueva. Cantidad y artículo justo antes.
    const antes = t.slice(Math.max(finAnterior, h.ini - 24), h.ini);
    const cant = antes.match(/(?:^|\s)(?:(los|las|ambos|ambas|un|una|el|la)\s+)?(\d+|un|una|uno|dos|tres|cuatro|cinco|seis|par de|ambos|ambas)\s*(?:de\s+)?$/);
    let cantidad = 1, par = false, pares = 0, juego = false;
    // «dos pares de», «un par de», «el juego completo de», «dos juegos de».
    const mp = antes.match(/(?:^|\s)(\d+|un|uno|dos|tres|cuatro)?\s*pares? de\s*$/);
    const mj = antes.match(/(?:^|\s)(?:(\d+|un|uno|dos|tres|cuatro)\s+)?(?:el\s+)?juegos? (?:completos? )?(?:de\s*)?$/);
    if (mp) { pares = mp[1] ? (/^\d+$/.test(mp[1]) ? Number(mp[1]) : NUMEROS[mp[1]] || 1) : 1; }
    else if (mj) { juego = true; cantidad = mj[1] ? (/^\d+$/.test(mj[1]) ? Number(mj[1]) : NUMEROS[mj[1]] || 1) : 1; pares = cantidad; }
    // 3.1.2: «2 centros de cloche», «dos discos del clutch»: número + calificativo en plural + pieza.
    const cantCal = !cant && !mp && !mj ? antes.match(/(?:^|\s)(\d+|dos|tres|cuatro|cinco|seis)\s+[a-z]{3,}s\s+(?:de|del)\s*$/) : null;
    if (cantCal) cantidad = /^\d+$/.test(cantCal[1]) ? Number(cantCal[1]) : (NUMEROS[cantCal[1]] || 1);
    if (cant && !mp && !mj) {
      const w = cant[2].replace(/ de$/, '');
      if (['ambos', 'ambas', 'par'].includes(w)) par = true;
      cantidad = /^\d+$/.test(w) ? Number(w) : (NUMEROS[w] || 1);
      if (cantidad === 2 && (['los', 'las', 'ambos', 'ambas'].includes(cant[1]) || par)) par = true;
    }
    if (pares) par = true;
    if (!cant && !mp && !mj && /(?:^|\s)(?:los|las|ambos|ambas)\s*$/.test(antes) && /s$/.test(h.txt)) par = true;
    // «las piezas del cloche», «lo del freno»: pedido vago → se aclara, no se adivina.
    const vago = /(?:^|\s)(?:piezas|cosas|partes|lo|todo) (?:de|del|de la|de los)$/.test(antes.trim());
    const dudosa = Object.keys(DUDOSAS).find((w) => new RegExp('\\b' + w + '\\b').test(h.txt));
    const item = { k: h.k, texto: h.txt, cantidad, par, pares, juego, vago, aclarar_termino: !!dudosa && DUDOSAS_ACLARAR.has(dudosa), posible: dudosa ? `${dudosa} → posible ${DUDOSAS[dudosa]}` : null, complemento: '', terminos_extra: [], sin: [], con: [],
      color: null, posicion: null, lado: null, medida: null, version: null, plural: /s\b/.test(h.txt), ini: h.ini, fin: h.fin };
    items.push(item);
    ultimo = item;
    finAnterior = h.fin;
  }

  // Atributos: lo que sigue a cada pieza hasta la siguiente (sin los encabezados).
  const finSegAnterior = (i) => (i ? items[i - 1].fin : 0);
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const sig = items[i + 1];
    let finSeg = sig ? sig.ini : t.length;
    // La cantidad de la siguiente («los dos espejos») no es de esta.
    if (sig) {
      const prev = t.slice(it.fin, sig.ini);
      const corte = prev.search(/(?:\s(?:los|las|ambos|ambas|un|una|el|la|y)\s+)?(?:\s(?:\d+|dos|tres|cuatro|par de|ambos|ambas))?\s*(?:de\s+)?$/);
      if (corte >= 0) finSeg = it.fin + corte;
    }
    let seg = t.slice(it.fin, finSeg);
    let enHeader = null;
    for (const hd of headers) {
      if (hd.ini >= it.fin && hd.fin <= finSeg) seg = seg.replace(t.slice(hd.ini, hd.fin), ' ');
      if (hd.fin <= it.ini) enHeader = hd;
    }
    const s = ' ' + it.texto + ' ' + seg + ' ';
    // Frase del artículo (lo que va justo antes + la pieza + su segmento): «el CENTRO del clutch». La usa el conocimiento 3.1.
    it.frase = (t.slice(Math.max(finSegAnterior(i), it.ini - 30), it.ini) + ' ' + it.texto + ' ' + seg).replace(/\s+/g, ' ').trim().slice(0, 120);
    const c = conceptoPorClave(it.k);
    // 3.1.2: «No es el delantero, es el trasero»: cuando se nombran los dos, manda el que se AFIRMA (no el primero).
    const dosPos = POS_DEL.test(s) && POS_TRA.test(s), dosLados = LADO_D.test(s) && LADO_I.test(s);
    const afirmado = (a, b) => { const pa = polaridad(s, a).pol, pb = polaridad(s, b).pol; return pa === 'afirma' && pb !== 'afirma' ? a : pb === 'afirma' && pa !== 'afirma' ? b : null; };
    const posAf = dosPos ? afirmado('delantero', 'trasero') : null, ladoAf = dosLados ? afirmado('derecho', 'izquierdo') : null;
    if (posAf) { it.posicion = posAf; traza.push({ paso: 'posicion_corregida', pieza: it.k, posicion: posAf }); }
    else if (POS_DEL.test(s) && polaridad(s, 'delantero').pol !== 'niega') it.posicion = 'delantero';
    else if (POS_TRA.test(s) && polaridad(s, 'trasero').pol !== 'niega') it.posicion = 'trasero';
    else if (enHeader && c.posicion) { it.posicion = enHeader.pos; traza.push({ paso: 'posicion_por_seccion', pieza: it.k, posicion: enHeader.pos }); }
    if (ladoAf) { it.lado = ladoAf; traza.push({ paso: 'lado_corregido', pieza: it.k, lado: ladoAf }); }
    else if (LADO_D.test(s) && polaridad(s, 'derecho').pol !== 'niega') it.lado = 'derecho';
    else if (LADO_I.test(s) && polaridad(s, 'izquierdo').pol !== 'niega') it.lado = 'izquierdo';
    const col = COLORES.find(([, re]) => re.test(s));
    if (col) it.color = col[0];
    it.specs = especificaciones(s, { esGoma: it.k === 'goma' });
    it.medida = it.specs.medida || null;
    if (/\b(?:de|a) cada lado\b|\buno? (?:de|por) cada lado\b/.test(s)) { it.par = true; it.pares = it.pares || 1; it.cantidad = 1; }
    if (/\b(?:original|de fabrica|genuin[oa])\b/.test(s)) it.original = true;
    // 3.2.2: «la muela TIPO B», «la versión A»: la letra que distingue variantes registradas («MUELA … (B)»).
    { const L = s.match(/\b(?:tipo|version|modelo|letra) ([a-d])\b/); if (L) it.tipo_letra = L[1]; }
    if (/\b(?:altern[oa]s?|alternativ[oa]s?|generic[oa]s?)\b/.test(s)) it.alterno = true;
    // 3.1.2: «No quiero el completo», «no necesito el centro completo, solamente el centro» = la pieza sola.
    if (/\bcomplet[oa]s?\b/.test(s) && polaridad(s, 'completo').pol === 'niega') { it.solo_pieza = true; traza.push({ paso: 'completo_negado', pieza: it.k }); }
    else if (/\bcomplet[oa]s?\b/.test(s)) it.completo = true;
    else if (/\b(?:solo|solamente|nada mas)\b/.test(t.slice(Math.max(finSegAnterior(i), it.ini - 25), it.ini))) it.solo_pieza = true;
    // 3.1.2: «el centro de cloche de la Stryker, solo el centro» (dicho después de la pieza).
    else if (/\b(?:solo|solamente|nada mas) (?:el |la )?(?:centro|pieza sola)\b/.test(seg)) it.solo_pieza = true;
    const mm = s.match(MARCA_PIEZA);
    if (mm) it.marca_pieza = mm[1];
    const anio = s.match(/\b(19[89]\d|20[0-3]\d)\b/);
    if (anio) it.version = anio[1];
  }

  for (const it of items) {
    if (it.complemento || !COMPLEMENTABLES.has(it.k) || !conceptoPorClave(it.k).generico) continue;
    const m = t.slice(it.fin).match(/^ (?:de|del|de la|de los|pa|para) ([a-z0-9]+)/);
    const w = m?.[1];
    const esColor = w && COLORES.some(([, re]) => re.test(' ' + w + ' '));
    if (w && w.length >= 3 && !NO_COMPLEMENTO.has(w) && !palabrasMoto.has(w) && !esColor && !/^\d+$/.test(w)) {
      it.complemento = w; it.terminos_extra.push(w);
      traza.push({ paso: 'complemento_palabra', pieza: it.k, de: w });
    }
  }
  // Palabras débiles («llave», «pico», «cola»…) sin señal comercial no son piezas.
  const senal = /\b(?:tiene|tienen|tienes|hay|precio|cuanto|necesito|busco|quiero|cotiz\w*|venden|vende|manda|dame|consigue|agrega\w*|tambien|y el|y la)\b/.test(t)
    || items.some((x) => !DEBILES.has(x.k))
    // 3.2.1: «la correa de la yamaha axis 90»: la palabra débil junto a la moto («de la <moto>») sí es una pieza.
    || /\b(?:de|del|para) (?:la|el|mi|una|un) (\w+)/.test(t) && [...t.matchAll(/\b(?:de|del|para) (?:la|el|mi|una|un) (\w+)/g)].some((m) => palabrasMoto.has(m[1]));
  for (let i = items.length - 1; i >= 0; i--) if (DEBILES.has(items[i].k) && !senal) { traza.push({ paso: 'palabra_comun_ignorada', de: items[i].texto }); items.splice(i, 1); }
  if (!items.length && !operaciones.some((o) => ['quitar', 'cambiar_atributo', 'uno_de_dos', 'conservar_otros'].includes(o.tipo))) {
    const ajuste = { tipo: 'ajustar', texto: t.trim(), color: null, posicion: null, lado: null, original: false, alterno: false, marca_pieza: null };
    const col = COLORES.find(([, re]) => re.test(t));
    if (col) ajuste.color = col[0];
    if (POS_DEL.test(t)) ajuste.posicion = 'delantero'; else if (POS_TRA.test(t)) ajuste.posicion = 'trasero';
    if (LADO_D.test(t)) ajuste.lado = 'derecho'; else if (LADO_I.test(t)) ajuste.lado = 'izquierdo';
    if (/\b(?:original|de fabrica|genuin[oa])\b/.test(t)) ajuste.original = true;
    if (/\b(?:altern[oa]s?|alternativ[oa]s?|generic[oa]s?)\b/.test(t)) ajuste.alterno = true;
    const mm = t.match(MARCA_PIEZA);
    if (mm) ajuste.marca_pieza = mm[1];
    ajuste.correccion = CORRECCION.test(t);
    // Otra posición o lado con «y la…» es OTRA pieza igual («y la delantera»); lo demás corrige la última.
    ajuste.nuevo = !ajuste.correccion && !!(ajuste.posicion || ajuste.lado) && /^\s*y\b/.test(t);
    // «la quiero negra», «mejor negro»: siguen siendo la operación «color» (contrato 2.9.1); el ajuste lleva lo demás.
    if (operaciones.some((o) => o.tipo === 'color')) ajuste.color = null;
    const fuerte = ajuste.color || ajuste.posicion || ajuste.lado || ajuste.original || ajuste.alterno || ajuste.marca_pieza
      || Object.keys(especificaciones(' pieza ' + t)).length || /\b\d{3}\b/.test(t) || /\b(?:el|la|los|las) de \w+|\bme quedo con\b/.test(t);
    if (fuerte) {
      operaciones.push(ajuste);
      traza.push({ paso: 'ajuste_de_lo_anterior', de: t.trim() });
    }
  }
  // «Los dos espejos» → derecho e izquierdo (solo si la pieza va por lado).
  const finales = [];
  for (const it of items) {
    const c = conceptoPorClave(it.k);
    // Pieza que va por lado y sin lado dicho:
    //  · «los dos / dos / un par / de cada lado / juego» → derecho + izquierdo (1 c/u por par)
    //  · «dos pares» → 2 de cada lado · «cuatro direccionales» → las 4 (delantera/trasera × lado)
    //  · número impar (>1) → no se adivina: se pregunta.
    const paresN = it.pares || (it.par ? 1 : 0) || (!it.lado && it.cantidad >= 2 && it.cantidad % 2 === 0 && c.lados ? it.cantidad / 2 : 0);
    if (c.lados && c.posicion && !it.lado && !it.posicion && it.cantidad === 4 && !it.pares) {
      for (const posicion of ['delantero', 'trasero']) for (const lado of ['derecho', 'izquierdo']) finales.push({ ...it, posicion, lado, cantidad: 1, par: false, de_par: true });
      traza.push({ paso: 'juego_de_cuatro', pieza: it.k });
    } else if (c.lados && !it.lado && paresN) {
      for (const lado of ['derecho', 'izquierdo']) finales.push({ ...it, lado, cantidad: paresN, par: false, de_par: true });
      traza.push({ paso: 'par_por_lado', pieza: it.k, pares: paresN });
    } else if (c.lados && !it.lado && it.cantidad > 1 && it.cantidad % 2 === 1) {
      finales.push({ ...it, ambiguo_cantidad: true });
      traza.push({ paso: 'cantidad_por_lado_ambigua', pieza: it.k });
    } else finales.push(it);
  }
  if (operaciones.some((o) => o.tipo === 'juego') && finales.length) finales[finales.length - 1].juego = true;
  // 3.2.2-A: piezas que el cliente NIEGA («no es la muela, es la horquilla»): no se agregan; el estado las sustituye.
  const negadasPiezas = [...new Set(hits.filter((h) => /\b(?:no (?:es|era|son|eran|quiero|busco|necesito)|no) (?:(?:el|la|los|las|un|una) )?$/.test(t.slice(Math.max(0, h.ini - 22), h.ini))).map((h) => h.k))];
  // 3.2.2-A: cómo se relaciona lo nombrado ahora con lo ya pedido (lo resuelve el estado):
  //   sustitucion «no es la X, es la Y» / «no, mejor la Y» / «en vez de» · adicion «también / además» ·
  //   consulta «¿pero ustedes tienen la Y?» (la Y pasa a ser la pieza activa; lo anterior queda pendiente).
  const transicion = negadasPiezas.length || /^ (?:no ,? )?(?:mejor|cambia\w*|cambialo|en vez|en lugar)\b|\b(?:en vez de|en lugar de|no es (?:el|la|eso)|mejor (?:el|la|los|las))\b/.test(t) ? 'sustitucion'
    : ADICION.test(t) ? 'adicion'
    : /\b(?:tienen|tiene|tienes|hay|venden|vende|trabajan|manejan|consiguen)\b/.test(t) ? 'consulta' : null;
  const mismaPieza = /\b(?:es|son|seria|sera|sería) (?:la |el |lo )?mism[oa]s?\b|\bes lo mismo\b|\bes igual (?:a|que)\b|\bson iguales\b/.test(t);
  return {
    negadas_piezas: negadasPiezas, transicion, misma_pieza: mismaPieza,
    items: finales.filter((it) => !negadasPiezas.includes(it.k)).map((it) => ({ ...it, nombre: it.vago ? `Piezas del ${conceptoPorClave(it.k).nombre}` : nombreItem(it), ambiguo: conceptoPorClave(it.k).ambiguo || null })),
    operaciones, traza, adicion: ADICION.test(t),
  };
}

/** «Guardalodo delantero blanco», «Mica trasera derecha», «Careta sin foco». */
export function nombreItem(it) {
  const c = conceptoPorClave(it.k);
  // Familia con calificador dicho por el cliente: «Disco de clutch», «Centro de cloche» (no solo «Cloche»).
  const cal = c.familia && it.frase ? [...new Set((c.nucleo || []).filter((b) => b.includes(' ')).map((b) => b.split(' ')[0]))].find((w) => (' ' + it.frase + ' ').includes(' ' + w + ' ')) : null;
  const base = cal ? cal + ' de ' + (it.texto || c.nombre) : c.nombre;
  const partes = [base.charAt(0).toUpperCase() + base.slice(1)];
  if (it.complemento && !c.nombre.includes(it.complemento)) {
    partes.push(/^(?:de|del|para)\b/.test(it.complemento) ? it.complemento : 'de ' + it.complemento);
  }
  if (it.posicion) partes.push(concordar(it.posicion, it.k));
  if (it.lado) partes.push(concordar(it.lado, it.k));
  if (it.color) partes.push(concordar(it.color, it.k));
  const esp = textoEspecificaciones(it.specs || (it.medida ? { medida: it.medida } : {}));
  if (esp) partes.push(esp);
  if (it.original) partes.push('original');
  if (it.sin.length) partes.push('sin ' + it.sin.join(' ni '));
  if (it.con.length) partes.push('con ' + it.con.join(' y '));
  return partes.join(' ').replace(/\s+/g, ' ');
}
