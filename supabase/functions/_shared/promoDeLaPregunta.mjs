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

import { motosDe, PIEZAS_CONOCIDAS } from './agenteRespuesta.mjs';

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

// (11/12/2026) «Las manecillas CON LOS gachos»: lo que busca es la pieza que va
// después del «con» (el GANCHO), no la manecilla en promoción (examen 30/32).
// Solo cuenta si lo de después del «con» se parece a una PIEZA conocida (lista de
// abajo, con una letra de más o de menos: «gachos» → gancho). «Con el mensajero»,
// «con el pago», «con la boxer» no son otra pieza.
// Frase por frase: un mensaje por línea, y «… y …» / «también» parten la frase.
// Un mensaje que empieza con «con …» sigue al anterior («las manecillas» / «con
// los gachos»). Devuelve [{ antes: [palabras antes del «con»], con: 'palabra' }].
const PIEZAS_CON = ['gancho', 'base', 'soporte', 'tornillo', 'tuerca', 'arandela', 'resorte', 'perno',
  'pasador', 'buje', 'rolinera', 'balinera', 'rodamiento', 'empaque', 'empacadura', 'reten', 'sello', 'zapata',
  'pastilla', 'banda', 'cable', 'chicote', 'bombillo', 'bombilla', 'foco', 'mica', 'tapa', 'abrazadera', 'muela',
  'piñon', 'pinon', 'cadena', 'catalina', 'switch', 'interruptor', 'palanca', 'puño', 'puno', 'goma', 'tubo',
  'liga', 'espejo', 'filtro', 'bujia', 'disco', 'manecilla', 'bomba', 'cilindro', 'piston', 'anillo', 'valvula',
  'eje', 'llanta', 'aro', 'rayo', 'guardafango', 'careta', 'faro', 'stop', 'direccional', 'pito', 'bateria',
  'regulador', 'bobina', 'cdi', 'carburador', 'clutch', 'cloche'];
const ARTICULOS = new Set(['los', 'las', 'el', 'la', 'sus', 'su', 'un', 'una', 'unos', 'unas', 'mis', 'tus']);
const singular = (w) => (w.endsWith('es') && w.length > 5 ? [w, w.slice(0, -2), w.slice(0, -1)] : w.endsWith('s') && w.length > 3 ? [w, w.slice(0, -1)] : [w]);
const esPiezaCon = (w) => singular(w).some((x) => PIEZAS_CON.some((pz) => x === pz || casiIgual(x, pz)));
export const frasesDe = (texto) => {
  const lineas = String(texto || '').split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const juntas = [];
  for (const l of lineas) {
    if (juntas.length && /^con\b/i.test(sinAcentos(l))) juntas[juntas.length - 1] += ` ${l}`;
    else juntas.push(l);
  }
  return juntas.flatMap((l) => sinAcentos(l).split(/[.?!¿¡;]+|\s(?:y|tambien|ademas)\s/))
    .map((f) => f.trim()).filter(Boolean);
};
export function agregadosDe(frase) {
  const w = sinAcentos(frase).split(/[^a-z0-9ñ]+/).filter(Boolean);
  const out = [];
  let desde = 0;
  for (let i = 1; i + 1 < w.length; i++) {
    if (w[i] !== 'con') continue;
    const con = ARTICULOS.has(w[i + 1]) ? w[i + 2] : w[i + 1];
    if (!con || !esPiezaCon(con)) continue;
    out.push({ antes: w.slice(desde, i), con });
    desde = i + 1;   // el siguiente «con» mira desde aquí
  }
  return out;
}

// ════════════════════════════════════════════════════════════════════════
//  (12/12/2026) LO QUE EL CLIENTE PIDE AHORA, y la promoción que le sirve.
// ════════════════════════════════════════════════════════════════════════
//  «Las manecillas» / «con los gachos»: la búsqueda traía la manecilla en
//  promoción y se marcaba como la promoción correcta (también si el borrador
//  la nombraba), y un mensaje viejo («quiero la manecilla sola») ganaba sobre
//  la aclaración nueva («no, con los ganchos»). Ahora:
//   1. Manda el pedido MÁS RECIENTE. Los mensajes van del más viejo al más
//      nuevo; uno que nombra piezas reemplaza lo pedido antes; uno que empieza
//      con «con …» («no, con los ganchos») se lo agrega a la última pieza. Los
//      que no nombran pieza («para xpress», «¿cuánto?») completan, no cambian.
//   2. Una promoción vale solo si es la pieza pedida (familia), trae lo que se
//      pidió con ella (la manecilla suelta no es «la manecilla con los ganchos»)
//      y es de la moto del cliente cuando la descripción nombra una moto. Sin
//      moto conocida → falta: 'modelo' (se pregunta una vez, sin precio).
//   3. Salir en la búsqueda o en el borrador no basta: pasa por lo mismo.
// ════════════════════════════════════════════════════════════════════════

const SOLA = /\b(?:solo|sola|solos|solas|solamente|unicamente|suelta|suelto|sueltas|sueltos)\b|\bnada mas\b/;
// «con los gachos», «no, con los ganchos», «y con el gancho», «sino con…», «pero con…»
const CONTINUA = /^(?:(?:no+|nop|nope|negativo)\b[\s,.!]*)?(?:(?:y|sino|pero|mejor)\s+)?con\b/;

/** Los mensajes del cliente, uno por línea, del más viejo al más nuevo. */
export function mensajesDe(entrada) {
  const lista = Array.isArray(entrada) ? entrada : [entrada];
  return lista.flatMap((m) => String(m ?? '').split(/\n+/)).map((l) => l.trim()).filter(Boolean);
}

/**
 * Lo que escribió el cliente, en orden: los últimos `cuantos` mensajes suyos del
 * historial y, al final, lo que falta por contestar (sin repetir lo que ya está
 * al final del historial: en el flujo real la pregunta también viene en él).
 */
export function mensajesDelCliente(historial = [], pregunta = '', cuantos = 8) {
  const previos = mensajesDe((Array.isArray(historial) ? historial : [])
    .filter((h) => h?.quien === 'cliente').slice(-cuantos).map((h) => h.texto));
  const nuevos = mensajesDe(pregunta);
  // Lo que falta por contestar es la COLA del historial: se quita de él lo que la
  // pregunta repite (mismo texto, mismo orden, contando desde el final).
  const igual = (a, b) => sinAcentos(a).trim() === sinAcentos(b).trim();
  let corte = previos.length;
  for (let k = Math.min(nuevos.length, previos.length); k > 0; k--) {
    const colaH = previos.slice(-k);
    const colaP = nuevos.slice(-k);
    if (colaH.every((t, i) => igual(t, colaP[i]))) { corte = previos.length - k; break; }
  }
  let resto = nuevos;
  // La pregunta cortada por largo (slice(-1200)) empieza a media línea: esa ya está entera antes.
  if (corte < previos.length && resto.length > previos.length - corte && corte > 0
    && sinAcentos(previos[corte - 1]).endsWith(sinAcentos(resto[0]))) resto = resto.slice(1);
  return [...previos.slice(0, corte), ...resto];
}

// Otros nombres de la misma pieza (el de la derecha es como empieza la descripción).
const SINONIMOS = { lubricante: 'aceite', retrovisor: 'espejo', neumatico: 'goma', llanta: 'goma', clutch: 'cloche',
  embrague: 'cloche', velocimetro: 'millero', cuentakilometro: 'millero', manigueta: 'manecilla', sillin: 'asiento',
  muffler: 'mofle', escape: 'mofle', culata: 'cabezal', bombilla: 'bombillo', foco: 'bombillo' };

/** La pieza que nombra una palabra: una familia en promoción o una pieza conocida. */
function piezaDe(w, familias) {
  for (const x0 of singular(w)) {
    const x = SINONIMOS[x0] || x0;
    const f = familias.find((fa) => x === fa || casiIgual(x, fa));
    if (f) return f;
    const pz = PIEZAS_CON.find((p) => x === p || casiIgual(x, p));
    if (pz) return pz;
    const conocida = PIEZAS_CONOCIDAS.find((p) => x === p || casiIgual(x, p));
    if (conocida) return conocida.replace(/(?<=[^aeiou])es$|s$/, '');
  }
  return null;
}
// «y el amortiguador?», «quiero un sticker»: pide OTRA cosa que no está en la lista. No
// hereda la pieza de antes (la promoción vieja no se le ofrece) y queda anotada.
const NO_ES_PIEZA = new Set(['moto', 'motor', 'motos', 'misma', 'mismo', 'otra', 'otro', 'tienda', 'precio', 'envio',
  'numero', 'mecanico', 'pago', 'ubicacion', 'direccion', 'foto', 'pieza', 'piezas', 'repuesto', 'repuestos', 'cosa',
  'cosas', 'garantia', 'factura', 'cuenta', 'semana', 'manana', 'tarde', 'noche', 'hora', 'mensajero', 'delivery',
  'oferta', 'promocion', 'promo', 'transferencia', 'efectivo', 'tarjeta', 'itbis', 'flete', 'total', 'mitad', 'marca',
  'modelo', 'original', 'generica', 'generico', 'buena', 'bueno', 'nueva', 'nuevo', 'usada', 'usado', 'disponible',
  'verdad', 'gracias', 'dueno', 'senor', 'senora', 'jefe', 'amigo', 'hermano', 'mensaje', 'audio', 'video', 'link',
  'enlace', 'pagina', 'lista', 'catalogo', 'cotizacion', 'parte', 'partes', 'delantera', 'delantero', 'trasera',
  'trasero', 'derecha', 'derecho', 'izquierda', 'izquierdo', 'mia', 'mio', 'suya', 'suyo', 'tuya', 'tuyo', 'nuestra']);
function piezaDesconocida(frase) {
  const w = sinAcentos(frase).split(/[^a-z0-9ñ]+/).filter(Boolean);
  if (!/\b(?:y|tienes?|tienen|tiene|hay|quiero|quisiera|busco|necesito|precio|cuanto|cuesta|vale|sale|venden|consigo)\b|\?/.test(sinAcentos(frase))) return null;
  for (let i = 0; i + 1 < w.length; i++) {
    if (!ARTICULOS.has(w[i]) || w[i - 1] === 'con') continue;
    const n = w[i + 1];
    if (n.length < 4 || /\d/.test(n) || NO_ES_PIEZA.has(n) || singular(n).some((x) => NO_ES_PIEZA.has(x)) || motosDe(n).length) continue;
    return n;
  }
  return null;
}

// Con los sinónimos de los dos lados (una promoción «RETROVISOR …» es el espejo que pide).
const conSinonimo = (w) => singular(w).map((x) => SINONIMOS[x] || x);
const mismaPieza = (a, b) => conSinonimo(a).some((x) => conSinonimo(b).some((y) => x === y || casiIgual(x, y)));

/**
 * El pedido del cliente: { items: [{ pieza, con: [], sola }], motos: [], mensajes }.
 * items vacío = no nombró ninguna pieza que se reconozca.
 */
export function pedidoDelCliente(entrada, promos = [], contexto = '') {
  const familias = [...new Set((promos || []).map((p) => familia(p?.descripcion)).filter(Boolean))];
  const mensajes = mensajesDe(entrada);
  let items = [];
  let otra = null;                        // pidió algo que no se reconoce como pieza conocida
  // La moto: la más reciente que dijo el cliente; si no dijo ninguna en estos mensajes,
  // la de lo hablado antes (memoria, mensajes más viejos), como faltaModelo.
  let motos = [];
  for (const l of mensajesDe(contexto)) { const ms = motosDe(l); if (ms.length) motos = ms; }
  for (const m of mensajes) {
    const ms = motosDe(m);
    if (ms.length) motos = ms;            // la moto más reciente manda
    let nuevo = null;                     // las piezas de ESTE mensaje (reemplazan lo anterior)
    let desconocida = null;
    const frases = sinAcentos(m).split(/[.?!¿¡;]+|\s(?:y|tambien|ademas)\s/).map((f) => f.trim()).filter(Boolean);
    for (const fr of frases) {
      const w = fr.split(/[^a-z0-9ñ]+/).filter(Boolean);
      const pz = [];
      for (let i = 0; i < w.length; i++) {
        const pieza = piezaDe(w[i], familias);
        if (!pieza) continue;
        const trasCon = w[i - 1] === 'con' || (ARTICULOS.has(w[i - 1]) && w[i - 2] === 'con');
        pz.push({ pieza, trasCon });
      }
      if (!pz.length) {
        if (!CONTINUA.test(fr)) desconocida = desconocida || piezaDesconocida(fr);
        continue;
      }
      const base = nuevo || items;
      if (CONTINUA.test(fr) && base.length) {
        // «con los ganchos» / «no, con los ganchos»: va con la última pieza pedida.
        const ultimo = { ...base[base.length - 1] };
        ultimo.con = [...new Set([...(ultimo.con || []), ...pz.map((p) => p.pieza)])];
        ultimo.sola = false;
        nuevo = [...base.slice(0, -1), ultimo];
        continue;
      }
      // Pieza(s) nueva(s): «la manecilla con los gachos» → manecilla, con gancho.
      const sola = SOLA.test(fr);
      const frase = [];
      for (const p of pz) {
        if (p.trasCon && frase.length) frase[frase.length - 1].con = [...new Set([...frase[frase.length - 1].con, p.pieza])];
        else frase.push({ pieza: p.pieza, con: [], sola });
      }
      nuevo = [...(nuevo || []), ...frase];
    }
    if (nuevo) { items = nuevo; otra = null; }
    else if (desconocida) { items = []; otra = desconocida; }
  }
  return { items, otra, motos, mensajes };
}

const itemTexto = (it) => `${it.pieza}${it.con.length ? ` con ${it.con.join(' y ')}` : ''}`;

/** ¿Esta promoción es lo que pidió? { ok } o { ok: false, motivo, falta? }. */
export function promoSirve(p, pedido, { conMoto = true } = {}) {
  const f = familia(p?.descripcion);
  if (!f) return { ok: false, motivo: 'la promoción no tiene descripción' };
  const desc = palabrasDe(p.descripcion);
  if (!pedido.items.length && pedido.otra && !mismaPieza(f, pedido.otra)) {
    return { ok: false, motivo: `no es lo que pidió (${pedido.otra})` };
  }
  if (pedido.items.length) {
    const misma = pedido.items.filter((it) => mismaPieza(f, it.pieza));
    if (!misma.length) return { ok: false, motivo: `no es lo que pidió (${pedido.items.map(itemTexto).join(', ')})` };
    const completa = misma.some((it) => it.con.every((c) => desc.some((d) => mismaPieza(d, c))));
    if (!completa) return { ok: false, motivo: `pidió ${misma.map(itemTexto).join(', ')}: la promoción es la pieza suelta` };
    // Pidió la pieza SOLA: un juego o «X con Y» de la misma familia no es eso.
    const trae = agregadosDe(p.descripcion).length > 0 || /\b(?:kit|juego|set|combo)\b/.test(sinAcentos(p.descripcion));
    if (trae && misma.every((it) => it.sola && !it.con.length)) return { ok: false, motivo: `pidió ${misma[0].pieza} sola: la promoción trae más piezas` };
  }
  if (conMoto) {
    const suyas = motosDe(p.descripcion);
    if (suyas.length) {
      if (!pedido.motos.length) return { ok: false, falta: 'modelo', motivo: `es de ${suyas.join('/')} y no se sabe la moto del cliente` };
      if (!suyas.some((m) => pedido.motos.includes(m))) return { ok: false, motivo: `es de ${suyas.join('/')} y la moto del cliente es ${pedido.motos.join('/')}` };
    }
  }
  return { ok: true };
}

const clave = (p) => String(p?.codigo || p?.producto_id || p?.descripcion || '');

/**
 * LA promoción para lo que el cliente pide ahora, con datos de por qué.
 *   mensajes  lo que escribió el cliente, del más viejo al más nuevo (lista o texto por líneas)
 *   piezas    lo que trajo la búsqueda (id / producto_id / codigo)
 *   respuesta el borrador: si nombra una promoción, también tiene que pasar la revisión
 * → { promo, por, falta, descartadas: [{ promo, motivo }], pedido }
 */
export function elegirPromo({ promos = [], mensajes = [], piezas = [], respuesta = '', contexto = '' }) {
  const pedido = pedidoDelCliente(mensajes, promos, contexto);
  // Las promociones de lo que nombró (la pieza o lo que pidió con ella), aunque no sirvan:
  // un «no tengo los gachos» con el gancho en promoción no sale solo (03/12/2026).
  const relacionadas = (Array.isArray(promos) ? promos : []).filter((p) => {
    const f = familia(p?.descripcion);
    return !!f && pedido.items.some((it) => [it.pieza, ...it.con].some((x) => mismaPieza(f, x)));
  });
  const vacio = { promo: null, por: null, falta: null, descartadas: [], relacionadas, pedido };
  if (!Array.isArray(promos) || !promos.length) return vacio;

  const ids = new Set((piezas || []).map((p) => p?.id || p?.producto_id).filter(Boolean).map(String));
  const codigos = new Set((piezas || []).map((p) => p?.codigo).filter(Boolean).map((c) => String(c).toUpperCase()));
  const enBusqueda = (p) => (p.producto_id && ids.has(String(p.producto_id))) || (p.codigo && codigos.has(String(p.codigo).toUpperCase()));
  const nombrada = (p) => { const f = familia(p.descripcion); return !!f && pedido.items.some((it) => mismaPieza(f, it.pieza)); };
  const enBorrador = promoEnRespuesta(promos, respuesta);

  // Candidatas, en orden de confianza: la búsqueda, lo que nombró, lo que dijo el borrador.
  const candidatas = [
    ...promos.filter(enBusqueda).map((p) => ({ p, por: 'busqueda' })),
    ...promos.filter(nombrada).map((p) => ({ p, por: 'nombrada' })),
    ...(enBorrador ? [{ p: enBorrador, por: 'respuesta' }] : []),
  ];
  const vistas = new Set();
  const descartadas = [];
  let falta = null;
  for (const { p, por } of candidatas) {
    if (vistas.has(clave(p))) continue;
    vistas.add(clave(p));
    const r = promoSirve(p, pedido);
    if (r.ok) return { ...vacio, promo: p, por, descartadas };
    if (r.falta) falta = falta || r.falta;
    descartadas.push({ promo: p, motivo: r.motivo });
  }
  return { ...vacio, falta, descartadas };
}

/**
 * ¿El borrador ofrece una promoción descartada? Por su descripción entera, o por
 * su tipo de pieza junto a su precio («la manecilla a RD$ 350»).
 */
export function descartadaEnRespuesta(seleccion, respuesta = '') {
  const r = sinAcentos(respuesta);
  const precios = (r.match(/rd\$\s*[\d,]+(?:\.\d+)?/g) || []).map((x) => Math.round(Number(x.replace(/[^\d.]/g, ''))));
  for (const d of seleccion?.descartadas || []) {
    if (promoEnRespuesta([d.promo], respuesta)) return d;
    const f = familia(d.promo?.descripcion);
    const precio = Math.round(Number(d.promo?.precio) || 0);
    if (f && precio > 0 && precios.includes(precio) && palabrasDe(respuesta).some((w) => casiIgual(w, f))) return d;
  }
  return null;
}

/** Las promociones que la conversación nombra por su tipo de pieza (sin mirar la moto). */
export function promosNombradas({ promos = [], texto = '' }) {
  if (!Array.isArray(promos) || !promos.length) return [];
  const pedido = pedidoDelCliente(texto, promos);
  return promos.filter((p) => {
    const f = familia(p?.descripcion);
    return !!f && pedido.items.some((it) => mismaPieza(f, it.pieza)) && promoSirve(p, pedido, { conMoto: false }).ok;
  });
}

/** La promoción para lo que pregunta (o null). Ver elegirPromo. */
export function promoDeLaPregunta({ promos = [], texto = '', piezas = [], respuesta = '' }) {
  return elegirPromo({ promos, mensajes: texto, piezas, respuesta }).promo;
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
