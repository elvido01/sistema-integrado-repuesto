// ============================================================
// Reglas del agente que no dependen de la IA (01/12/2026)
// ------------------------------------------------------------
// El modelo las saltaba aunque estuvieran escritas en el prompt: decía cuántas
// quedaban ("365 disponibles"), repetía la misma respuesta y redactó la cartera
// de préstamos a un contacto. Aquí se cumplen a la fuerza.
// ============================================================

// Lo único que el vendedor puede consultar para contestarle a un CLIENTE. El MCP
// tiene también cartera, deudas, ventas y documentos de la empresa: ésos no.
// (08/12/2026) enlace_tienda: los enlaces de la tienda en línea (solo lo publicado).
export const HERRAMIENTAS_CLIENTE = new Set(['buscar_piezas', 'piezas_por_moto', 'ver_pieza', 'motos_disponibles', 'enlace_tienda']);

// Lo que ve el modelo: si hay o no, nunca cuántas, ni dónde está, ni el costo.
const FUERA = new Set(['existencia', 'ubicacion', 'costo', 'suplidor', 'suplidor_id', 'stock']);
export function vistaParaModelo(v) {
  if (Array.isArray(v)) return v.map(vistaParaModelo);
  if (!v || typeof v !== 'object') return v;
  const out = {};
  for (const [k, x] of Object.entries(v)) {
    if (k === 'existencia' || k === 'stock') {
      out.disponible = x == null || String(x).trim() === '' || !Number.isFinite(Number(x)) || Number(x) < 0
        ? 'SIN CONFIRMAR' : Number(x) > 0 ? 'HAY' : 'AGOTADA';
      continue;
    }
    if (FUERA.has(k)) continue;
    if (k === 'con_existencia' && typeof x === 'number') { out.con_existencia = x > 0 ? 'HAY' : 'AGOTADAS'; continue; }
    out[k] = vistaParaModelo(x);
  }
  // (06/12/2026) "Las manecillas con los gachos": la búsqueda corrigió gacho → GANCHO,
  // pero sin la pista de la promoción el agente ofreció la MANECILLA sola. La palabra
  // corregida es lo que distingue la pieza: se le dice en claro.
  const corr = Array.isArray(v.corregidas) ? v.corregidas.filter((c) => c?.dijo && c?.es) : [];
  if (corr.length && Array.isArray(v.piezas)) {
    out.aviso = corr.map((c) => `El cliente escribió "${c.dijo}" y en el catálogo es ${String(c.es).toUpperCase()}: pide las piezas que dicen ${String(c.es).toUpperCase()}. Ofrece ESAS (no las que no lo dicen) y no le digas que no tienes "${c.dijo}".`).join(' ');
  }
  return out;
}

// Un número suelto: no "1,200", "150 disponible" (modelo) ni "2.75". Por eso hace
// falta un verbo (hay, tengo, quedan) delante: sin él no se toca nada.
const NUM = '(?:\\d{1,4}(?![\\d,.]\\d)|un[oa]?|dos|tres|cuatro|cinco)';
const COSA = '(?:unidad(?:es)?(?:\\s+disponibles?)?|disponibles?|en (?:existencia|inventario|stock))';
const PAREN = new RegExp(`\\s*\\(\\s*(?:solo |quedan? )?${NUM}\\s*${COSA}\\s*\\)`, 'gi');
const CUANTAS = [
  new RegExp(`\\(\\s*(?:solo |quedan? )?${NUM}\\s*${COSA}\\s*\\)`, 'i'),
  new RegExp(`\\b(?:hay|tengo|tenemos|contamos con|disponemos de)\\s+(?:solo |unas |como )?${NUM}\\s+(?:[a-záéíóúñ]+\\s+)?${COSA}(?![a-z])`, 'i'),
  new RegExp(`\\b(?:solo|nada m[aá]s|[uú]nicamente)\\s+(?:me queda[n]?|nos queda[n]?|queda[n]?|tengo|tenemos|hay)\\s+${NUM}(?=\\s*(?:${COSA}|[.,!]|$))`, 'i'),
  new RegExp(`(?:^|[:;,(–-]\\s*)\\d{1,4}\\s+(?:unidades|disponibles|en (?:existencia|inventario|stock))(?![a-z])`, 'i'),
  /\ben (?:existencia|inventario|stock)\s*:?\s*\d/i,
  new RegExp(`\\bqueda[n]?\\s+(?:solo |nada m[aá]s |como |unas |aproximadamente )?(?:\\d{1,3}(?:,\\d{3})+|\\d{1,4}(?![\\d,.]\\d)|${NUM}(?=\\s*(?:${COSA}|[.,!]|$)))`, 'i'),
];

export const diceCuantas = (t) => CUANTAS.some((r) => r.test(String(t || '')));

// Quita negritas, los "(365 disponibles)" y la frase que dice SOLO eso ("Solo tengo
// uno disponible."). Si la frase dice algo más no se toca: la para el freno de
// crm-agente y la ve una persona. Nunca se arregla una frase por dentro.
const SOLO_CANTIDAD = new RegExp(`^(?:y )?(?:solo |nada m[aá]s |[uú]nicamente )?(?:me |nos )?(?:tengo|tenemos|hay|queda[n]?)\\s+(?:solo )?${NUM}(?:\\s+${COSA})?\\s*[.!]?$`, 'i');
export function limpiarRespuesta(texto) {
  // (03/12/2026) Sin 🎤 al principio: la IA lo copiaba de las notas de voz transcritas del cliente.
  // (05/12/2026) Ni "### Juntas:" ni "(HAY)": WhatsApp los muestra tal cual.
  const base = String(texto || '').replace(/^\s*🎤\s*/u, '').replace(/\*\*/g, '').replace(/¿\s*te esperamos\s*\?/gi, '¡Te esperamos!')
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, '').replace(/[ \t]*\((?:HAY|DISPONIBLE)\)/g, '').trim();
  const limpio = base.split('\n').map((l) => l.replace(PAREN, '').split(/(?<=[.!?])\s+/)
    .filter((f) => !SOLO_CANTIDAD.test(f.trim()))
    .join(' ')).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return limpio || base;
}

const VACIAS = new Set(['para', 'por', 'con', 'que', 'una', 'uno', 'los', 'las', 'del', 'este', 'esta', 'ese', 'esa', 'pero', 'tambien', 'ahora', 'aqui', 'momento', 'gustaria', 'tenemos', 'tengo', 'hay']);
const palabras = (t) => new Set(String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9.,-]+/g, ' ').split(/\s+/).map((x) => x.replace(/^[.,-]+|[.,-]+$/g, '')).filter((x) => x && !VACIAS.has(x)));

// Palabras que se pueden agregar sin decir nada nuevo.
const RELLENO = new Set(['si', 'claro', 'hola', 'ok', 'buenas', 'buenos', 'dias', 'tardes', 'noches', 'perfecto', 'bien', 'esta', 'es', 'se', 'te', 'le', 'lo', 'la', 'el', 'de', 'a', 'y', 'o', 'en', 'al', 'tambien', 'solo', 'disponible', 'ya', 'rd', 'mi', 'nos']);
const montos = (t) => (String(t || '').match(/\$\s*[\d,.]*\d/g) || []).map((m) => m.replace(/\D/g, '')).join('|');

/**
 * ¿Es lo mismo que ya se le dijo? Tiene que coincidir en los dos sentidos: una
 * pieza, color, medida o precio distinto (o escoger UNA de dos opciones) no es
 * repetir. Los saludos cortos y los "no hay" no cuentan. El historial trae cada
 * mensaje cortado a 300: se compara hasta ahí.
 */
export function repite(nueva, anterior) {
  if (diceQueNoHay(nueva)) return false;
  const ant = String(anterior || '');
  const nue = ant.length >= 295 ? String(nueva || '').slice(0, ant.length) : String(nueva || '');
  // La misma lista con otra pregunta al final ("¿te interesa alguna?" → "¿te interesa
  // la negra?") es repetir: con dos o más precios se compara sin las preguntas.
  if (ant.length < 295 && montos(nue).includes('|') && montos(nue) === montos(ant)) {
    const sinPreguntas = (t) => [...palabras(t.replace(/¿[^?]*\?/g, ' '))].filter((x) => !RELLENO.has(x)).sort().join(' ');
    if (sinPreguntas(nue) === sinPreguntas(ant)) return true;
  }
  const a = palabras(nue);
  const b = palabras(ant);
  if (a.size < 6 || b.size < 6) return false;
  const cortado = ant.length >= 295; // la última palabra pudo quedar a la mitad
  const deMas = [...a].filter((x) => !b.has(x) && !RELLENO.has(x));
  const deMenos = [...b].filter((x) => !a.has(x) && !RELLENO.has(x));
  if (deMas.length > (cortado ? 1 : 0) || deMenos.length > (cortado ? 1 : 0)) return false;
  return montos(nue) === montos(ant);
}

// Lo mismo que _crm_msg_automatico en la base: no es una respuesta.
export const esAutomatico = (t) => /^\s*(gracias por comunicarte con|gracias por tu mensaje\. en este momento|se acept[oó] la solicitud de env[ií]o de mensajes|gracias por escribirnos\. ahora estamos cerrados)/i.test(String(t || ''));

/** WhatsApp no dejó leerlo (encuesta, contacto, mensaje temporal…). */
export const esIlegible = (t) => /^\s*\[?\s*unsupported message\s*\]?\s*$/i.test(String(t || ''));

/** Solo las fotos de AHORA: la de hace horas es de otra cosa (un documento de una Navi
 * se mezcló con la careta que acababa de mandar). Vienen de más nueva a más vieja. */
export function fotosDeAhora(fotos, minutos = 30) {
  const l = Array.isArray(fotos) ? fotos : [];
  const t = l.map((f) => Date.parse(f?.cuando)).filter((x) => Number.isFinite(x));
  if (t.length !== l.length || !l.length) return l;
  const nueva = Math.max(...t);
  return l.filter((f) => nueva - Date.parse(f.cuando) <= minutos * 60_000);
}

/** Los mensajes del cliente que nadie ha contestado, juntos (máximo 8, de las últimas 6 h). */
export function pendientesDelCliente(historial) {
  const h = Array.isArray(historial) ? historial : [];
  const out = [];
  for (let i = h.length - 1; i >= 0 && out.length < 8; i -= 1) {
    if (h[i]?.quien !== 'cliente') break;
    const gap = Date.parse(h[h.length - 1]?.cuando) - Date.parse(h[i]?.cuando);
    if (Number.isFinite(gap) && gap > 6 * 3600_000) break;
    if (esIlegible(h[i]?.texto)) continue;
    out.unshift(String(h[i]?.texto || '').trim());
  }
  return out.filter(Boolean);
}

/** ¿Lo que falta por contestar trae una foto? ("[mandó una foto]" o "📎 Imagen") */
export const traeFoto = (pendientes) => (Array.isArray(pendientes) ? pendientes : []).some((t) => /^\[mand[oó] una foto\]$|^📎 imagen$/iu.test(String(t || '').trim()));

// Al revés de una lista de "palabras peligrosas": se da por segura SOLO la respuesta
// que es pura pregunta (o un saludo), sin números ni nada que afirme.
const CORTESIA = /^(?:¡?hola|buen[oa]s(?: tardes| d[ií]as| noches)?|claro(?: que s[ií])?|ok(?:ey)?|perfecto|con gusto|gracias|m[aá]ndame (?:una|otra) foto[^?]*)[.,!\s]*$/i;
const COMPROMETE = /\d|\$|\bRD\b|sirve|separ|consig|guard|cuesta|cuestan|vale|valen|precio|pesos|disponib|agotad|\b(?:tengo|tenemos|hay|queda|quedan)\b|\bes (?:la|el|un|una)\b.*\bde (?:la|el|tu)\b/i;
export const soloPregunta = (t) => {
  const s = String(t || '').trim();
  if (!s || COMPROMETE.test(s)) return false;
  return s.split(/(?<=[.!?])\s+|\n+/).map((f) => f.trim()).filter(Boolean).every((f) => f.endsWith('?') || CORTESIA.test(f));
};

/**
 * Se ve la pieza pero no se sabe el MODELO de la moto: se pregunta, en vez de listar
 * caretas de cuatro motos distintas. null si ya se sabe o ya se le preguntó.
 */
export function preguntaDeFoto(vista, ultimoNuestro) {
  if (!vista?.es_pieza || !vista.pieza || vista.modelo) return null;
  if (/de qu[eé] (?:marca|moto|modelo)/i.test(String(ultimoNuestro || ''))) return null;
  const limpia = (t) => String(t || '').replace(/[^\p{L}\p{N} /-]/gu, '').replace(/\s+/g, ' ').trim();
  const pieza = limpia(vista.pieza).toLowerCase().slice(0, 50);
  const marca = limpia(vista.marca).slice(0, 20);
  if (!pieza || /\d{4,}/.test(pieza)) return null;
  const yaTiene = marca && pieza.includes(marca.toLowerCase());
  return marca
    ? `En la foto veo ${pieza}${yaTiene ? '' : ` ${marca}`}, ¿de qué modelo es la moto?`
    : `En la foto veo ${pieza}, ¿de qué marca y modelo es la moto?`;
}

// "1. Careta negra a RD$ 1,658": las líneas numeradas de una lista.
const LINEA = /^\s*(\d)[.)]\s+(.+?)\s*$/;
const opciones = (t) => String(t || '').split('\n').map((l) => l.match(LINEA)).filter(Boolean).map((m) => ({ n: Number(m[1]), texto: m[2] }));
const simple = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

const ORDINAL = { uno: 1, primera: 1, primero: 1, dos: 2, segunda: 2, segundo: 2, tres: 3, tercera: 3, tercero: 3 };

/** Las piezas con precio que le ofrecimos, en lista o en texto corrido: [{ n, pieza, monto }]. */
export function ofrecidas(ultimoNuestro) {
  const t = String(ultimoNuestro || '');
  const cortado = t.length >= 295; // el historial viene cortado a 300
  const out = [];
  for (const l of t.split('\n')) {
    const num = l.match(/^\s*(\d)[.)]\s+/);
    const linea = num ? l.slice(num[0].length) : l;
    for (const m of linea.matchAll(/([^$]*?)(?:RD\s*)?\$\s*(\d[\d,]*)(?:\.\d{1,2})?/gi)) {
      if (cortado && t.endsWith(m[0])) continue; // el precio pudo quedar a la mitad
      // Lo que va después del último punto, sin "(disponible)" ni "también tengo la…".
      const frases = m[1].split(/[.!?:](?:\s+|$)/).filter((f) => f.trim());
      let cruda = frases.pop() || '';
      // "…es la careta negra azul. La tengo disponible a RD$ 1,658": la pieza está antes.
      if (/^[\s,]*(?:(?:s[ií]|la|lo|el|las|los|tengo|tenemos|hay|est[aá]|es|son|cuesta|vale|sale|disponibles?|en|a|por|y|te|su|precio|de|ahora|mismo)(?=[\s,]|$)[\s,]*)*$/i.test(cruda)) {
        cruda = (frases.pop() || '').replace(/^.*\bes\s+/i, '');
      }
      const pieza = cruda
        .replace(/\([^)]*\)/g, ' ')
        .replace(/^[\s,;-]*(?:(?:y|o|s[ií]|claro|perfecto|tambi[eé]n|adem[aá]s|te|le|lo|la|tengo|tenemos|hay|est[aá]|esta|este|otra|otro|el|los|las|una|un|en)(?=[\s,])[\s,]*)*/i, '')
        .replace(/[\s,;-]*(?:\b(?:a|por|en|est[aá]|cuesta|vale|son|sale)\b\s*)*[\s,:;-]*$/i, '')
        .replace(/\s+/g, ' ').trim();
      if (pieza.length < 4 || pieza.length > 90 || !/[a-z]{3}/i.test(pieza)) continue;
      out.push({ n: num ? Number(num[1]) : out.length + 1, pieza, monto: m[2].replace(/,+$/, '') });
    }
  }
  return out;
}

const NADA = new Set('la el las los lo esa ese esta este eso de del con por favor quiero prefiero dame deme me interesa gusta quedo mejor seria entonces ok okey dale bien si claro yo una un opcion numero que es para porfa rd pesos misma mismo mismita intereza interesa interesada interesado perfecto sirve asi exacto correcto vale'.split(' '));
/**
 * ¿Escogió una de las que le ofrecimos? "la 1", "la segunda", "la negra azul", "la de
 * 1,658"; o "me interesa" / "sí" si solo había una. null si no está claro, si pregunta,
 * si lo ofrecido no hay (eso es encargo), o si ya se le confirmó.
 */
export function escogeOpcion(texto, ultimoNuestro) {
  const ult = String(ultimoNuestro || '');
  if (/\?/.test(String(texto || '')) || diceQueNoHay(ult) || /^perfecto:/i.test(ult)) return null;
  const lista = ofrecidas(ult);
  if (!lista.length) return null;
  const t = simple(texto).replace(/[.,](?=\d{3}\b)/g, '').replace(/[^a-z0-9# /-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  // Por número de la lista. "Dame 2" es cantidad: hace falta "la", "opción" o el número solo.
  const m = t.replace(/ ?por favor ?|^(?:(?:si|ok|okey|dale|bien|entonces) )+/g, '').match(/^(?:(?:(?:yo )?(?:quiero|prefiero|dame|deme|me interesa|me gusta|me quedo con|mejor|seria) )?(?:la|el|opcion|la opcion|numero|la numero|el numero|#) ?)?(\d|uno|dos|tres|primer[oa]|segund[oa]|tercer[oa])$/);
  if (m) return lista.find((o) => o.n === (ORDINAL[m[1]] || Number(m[1]))) || null;
  const dichas = t.split(/[ /-]+/).filter((x) => x && !NADA.has(x));
  if (!dichas.length) {
    // "me interesa", "sí", "esa": vale si había UNA y se le preguntó por ella.
    return lista.length === 1 && /interesa|es la que buscas|la quieres|te gusta/i.test(ult) ? lista[0] : null;
  }
  const raiz = (x) => x.replace(/(?:as|os|a|o|s)$/, '');
  const casan = (f) => lista.filter((o) => {
    const tiene = new Set([...(simple(o.pieza).match(/[a-z]+|\d+/g) || []).map(f), o.monto.replace(/\D/g, '')]);
    return dichas.flatMap((d) => d.match(/[a-z]+|\d+/g) || [d]).every((d) => tiene.has(f(d)));
  });
  // "2" o "125" sueltos no dicen cuál: hace falta una palabra o el precio.
  if (!dichas.some((d) => /[a-z]{3}/.test(d) || lista.some((o) => o.monto.replace(/\D/g, '') === d))) return null;
  let si = casan((x) => x);
  if (!si.length) si = casan(raiz);
  return si.length === 1 ? si[0] : null;
}

/** Lo que se le contesta cuando escoge. Sin artículos: no se sabe si es "la" o "el". */
export function confirmaEscogida(o, info) {
  const envia = /\benv[ií](?:o|a|os|as|amos|an)\b/i.test(String(info || '')) && !/\bno (?:hacemos|tenemos|se hacen) env[ií]o|\bno enviamos/i.test(String(info || ''));
  const entrega = envia ? '¿Pasas por la tienda o te hacemos el envío?' : '¿Cuándo pasas por la tienda?';
  if (o.extra) return `Perfecto: ${o.pieza}, RD$ ${o.monto}, y ${o.extra}, RD$ ${o.montoExtra}. Total RD$ ${miles(aNumero(o.monto) + aNumero(o.montoExtra))}. ${entrega}`;
  return `Perfecto: ${o.pieza}, RD$ ${o.monto}. ${entrega}`;
}

const aNumero = (x) => Number(String(x || '').replace(/,/g, '')) || 0;
const miles = (n) => Math.round(n).toLocaleString('en-US');

/**
 * Al escoger, UN complemento: "Perfecto: banda, RD$ 330. Con esa también se lleva: spring,
 * RD$ 27. ¿Te lo agregamos?". null si no cabe en el historial (300) o ya se le ofreció uno.
 */
export function ofreceComplemento(o, c, nuestros) {
  if (!o?.pieza || o.extra || !c?.pieza || !(Number(c.monto) > 0)) return null;
  if ((Array.isArray(nuestros) ? nuestros : []).some((t) => /también se lleva:/i.test(String(t || '')))) return null;
  if (/[.?$]/.test(c.pieza) || simple(c.pieza) === simple(o.pieza)) return null;
  const t = `Perfecto: ${o.pieza}, RD$ ${o.monto}. Con esa también se lleva: ${c.pieza}, RD$ ${miles(c.monto)}. ¿Te lo agregamos?`;
  return t.length < 290 ? t : null;
}

const OFERTA = /^Perfecto: (.+), RD\$ (\d[\d,]*)\. Con esa también se lleva: (.+), RD\$ (\d[\d,]*)\. ¿Te lo agregamos\?$/;
const SI = new Set('si sii siii ok okey okay dale claro perfecto bien esta bueno agregalo agregala agregamelo agregamela agrega ponlo ponla ponmelo ponmela incluyelo incluyela tambien las los dos ambas ambos todo por favor porfa gracias seguro vamos manito hermano mio amigo lo la quiero'.split(' '));
const NO = new Set('no nop gracias solo solamente la el lo esa ese eso nada mas asi esta bien por ahora luego despues con primera primero mismo ok tengo ya'.split(' '));
/**
 * Contestó la oferta del complemento: { pieza, monto, extra?, montoExtra? } listo para
 * confirmaEscogida, o null si dijo otra cosa (pregunta, pide rebaja, dice que pasa…).
 */
export function respondeComplemento(texto, ultimoNuestro) {
  const m = String(ultimoNuestro || '').trim().match(OFERTA);
  if (!m || /\?/.test(String(texto || ''))) return null;
  const p = simple(texto).replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean);
  if (!p.length || p.length > 8) return null;
  const base = { pieza: m[1], monto: m[2] };
  if (p.some((x) => ['no', 'nop', 'solo', 'solamente'].includes(x)) || /^(?:nada mas|asi esta bien)/.test(p.join(' '))) return p.every((x) => NO.has(x)) ? base : null;
  return p.every((x) => SI.has(x)) && p.some((x) => !['la', 'lo', 'los', 'las', 'por', 'gracias', 'mio', 'amigo', 'hermano', 'manito'].includes(x))
    ? { ...base, extra: m[3], montoExtra: m[4] } : null;
}


/**
 * La foto es de una Platina 125: de la lista se quedan las que dicen Platina 125
 * (máximo 2). Si ninguna lo dice no se toca: puede estar mal escrita en el catálogo.
 */
export function soloDelModelo(texto, modelo) {
  const trozos = (t) => new Set(simple(t).match(/[a-z]+|\d+/g) || []);
  const pide = [...trozos(modelo)];
  const lista = opciones(texto);
  if (!pide.length || lista.length < 2) return texto;
  const dice = (o) => { const x = trozos(o.texto.replace(/(?:RD)?\$\s*[\d,.]+/gi, ' ')); return pide.every((p) => x.has(p)); };
  const si = lista.filter(dice);
  const quedan = (si.length ? si : lista).slice(0, 2);
  return dejarOpciones(texto, quedan);
}

// Deja en la lista numerada solo esas opciones, renumeradas.
function dejarOpciones(texto, quedan) {
  if (quedan.length === opciones(texto).length) return texto;
  if (quedan.length === 1) return `Tengo esta: ${quedan[0].texto.replace(/[.\s]+$/, '')}. ¿Es la que buscas?`;
  let i = 0;
  return String(texto).split('\n').filter((l) => {
    const m = l.match(LINEA);
    return !m || quedan.some((q) => q.n === Number(m[1]));
  }).map((l) => (LINEA.test(l) ? l.replace(/\d/, () => String(i += 1)) : l)).join('\n');
}

/** Ya cierra de verdad: separar, pagar, pasar a buscarla. Eso lo ve una persona. */
const CIERRA = /separ|apart|guard|reserv|cuenta|transfer|deposit|\bpag[aoue]|tarjeta|efectivo|\b(?:paso|pasar|pasare|voy|vamos|vengo|ire|busco|buscar|buscarla|buscarlo|recoger|recojo|manda|mandame|mandala|envia|enviame|enviala|enviamela|mandamela|llevo|factura|compro|comprar)\b/;
/**
 * ¿Solo mostró interés ("sí, esa misma me interesa") y todavía no se le preguntó cómo la
 * recibe? Entonces la venta sigue; no es el cierre.
 */
export function soloInteres(texto, ultimoNuestro) {
  return !CIERRA.test(simple(texto)) && !/pasas?\b[^?]*\?|env[ií](?:o|amos|en|e)\b[^?]*\?|separ[^?]*\?/i.test(String(ultimoNuestro || ''));
}

/** Al cerrar pide dónde queda o a qué hora abren: eso se le contesta (y se avisa igual). */
export const pideLlegar = (t) => /ubica|direcci|donde (?:es|estan?|queda|se encuentran)|como (?:llego|llegar)|horario|a que hora|hasta que hora|abren|cierran/.test(simple(t));

/**
 * Ya escogió ("Perfecto: careta negra azul, RD$ 1,658"): no se le vuelve a ofrecer lo que
 * no escogió. Quita las frases con un precio YA dicho que no es el de la escogida, salvo
 * que pregunte por otra cosa.
 */
export function sinLoNoEscogido(texto, nuestros, pregunta) {
  const l = (Array.isArray(nuestros) ? nuestros : []).slice(-5).map((x) => String(x || ''));
  const es = l.map((x) => x.match(/^perfecto: [^$]*RD\$ (\d[\d,]*)/i));
  const suyos = new Set();
  const i = es.reduce((a, m, k) => (m ? k : a), -1);
  const esc = es[i];
  if (!esc || /\b(?:otr[oa]s?|tambien|cuanto|precio|cual|cuesta|vale|tienes?|tienen|hay|roj[oa]|negr[oa]|original)\b/.test(simple(pregunta))) return texto;
  // Con complemento aceptado son varios precios suyos (pieza, extra y total).
  if (!/también se lleva:/i.test(l[i])) montos(l[i]).split('|').forEach((x) => suyos.add(x));
  suyos.add(esc[1].replace(/\D/g, ''));
  // Solo lo ofrecido ANTES de escoger: lo que se le ofreció después es otra venta (la
  // banda de freno salió sin nombre ni precio porque ya había escogido una careta).
  const dichos = new Set(montos(l.slice(0, i).join('\n')).split('|'));
  l.slice(i + 1).forEach((x) => montos(x).split('|').forEach((m) => dichos.delete(m)));
  const quita = (f) => { const m = montos(f).split('|').filter(Boolean); return m.length > 0 && m.every((x) => !suyos.has(x) && dichos.has(x)); };
  const out = String(texto || '').split('\n').map((x) => x.split(/(?<=[.!?])\s+/).filter((f) => !quita(f)).join(' ')).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return out || texto;
}

/** "Pasaré por la tienda, mándame la ubicación" después de darle un precio: viene a comprar. */
export const vieneAComprar = (t, dicho) => /\b(?:paso|pasare|pasaria|pasar|voy|vamos|ire|vengo|me llego)\b/.test(simple(t)) && !/\bno (?:paso|voy|vamos|puedo|ire)\b/.test(simple(t)) && montos(dicho) !== '';

/** Lo que habló otros días (crm_memoria_cliente), en texto. '' si no hay nada. */
export function textoMemoria(m) {
  const lineas = (Array.isArray(m?.lineas) ? m.lineas : []).filter((l) => l?.texto)
    .map((l) => `[${l.cuando}] ${l.quien === 'cliente' ? 'Cliente' : 'Nosotros'}: ${String(l.texto).slice(0, 150)}`);
  const motos = (Array.isArray(m?.motos) ? m.motos : []).filter(Boolean).slice(0, 4).map(String);
  if (!lineas.length && !motos.length) return '';
  return [motos.length ? `Motos que ha nombrado: ${motos.join(', ')}.` : '', ...lineas].filter(Boolean).join('\n').slice(0, 3500);
}

/** "¿es para la Platina 125?" es solo pregunta: el 125 es la moto que ya había nombrado. */
export function sinMotosRecordadas(texto, memoria) {
  const l = String(memoria || '').match(/^Motos que ha nombrado: (.+)[.]$/m);
  return (l ? l[1].split(', ') : []).sort((a, b) => b.length - a.length)
    .reduce((t, x) => t.split(new RegExp(x.replace(/[^a-z0-9áéíóúñ]+/gi, '[^a-z0-9]+'), 'gi')).join('moto'), String(texto || ''));
}

/** "[28/11] " si el mensaje no es de hoy (hora dominicana), para no mezclar días. */
export function fechaSiNoEsHoy(cuando, ahora = Date.now()) {
  const t = Date.parse(cuando);
  if (!Number.isFinite(t)) return '';
  const dia = (x) => new Date(x - 4 * 3600_000).toISOString().slice(0, 10);
  const d = dia(t);
  return d === dia(ahora) ? '' : `[${d.slice(8, 10)}/${d.slice(5, 7)}] `;
}

/**
 * ¿La foto sigue mandando? Sí si nadie la ha contestado, o si lo último que le dijimos
 * fue preguntarle por ella ("¿de qué modelo es?" → "Platina"). Si ya se le contestó y
 * ahora pide otra cosa ("¿tienen banda de freno?"), no.
 */
export function fotoVigente(fotos, ultimoNuestro) {
  const l = Array.isArray(fotos) ? fotos : [];
  if (!l.length) return { pendiente: false, sigue: false };
  const t = Date.parse(ultimoNuestro?.cuando);
  const pendiente = !ultimoNuestro || (Number.isFinite(t) && l.some((f) => Date.parse(f?.cuando) > t));
  const pregunto = /de qu[eé] (?:marca|moto|modelo)|otra foto|no distingo|¿es para (?:la|el|una?)\b/i.test(String(ultimoNuestro?.texto || ''));
  return { pendiente, sigue: pendiente || pregunto };
}

/**
 * Pidió "banda de freno" y la lista traía tuercas, tornillos y gomitas: se quedan las que
 * EMPIEZAN con la pieza que se buscó (si alguna empieza así), máximo 3. Si buscó dos
 * piezas distintas no se toca.
 */
export function soloLaPieza(texto, usadas) {
  const lista = opciones(texto);
  if (lista.length < 2) return texto;
  const raiz = (x) => x.replace(/(?:es|s)$/, '');
  const cabeza = (t) => raiz((simple(t).match(/[a-z]{3,}/g) || [])[0] || '');
  const busco = [...new Set((Array.isArray(usadas) ? usadas : []).filter((u) => u?.herramienta === 'buscar_piezas' && !u.error && (u.piezas || []).length)
    .map((u) => cabeza(u.argumentos?.texto)).filter(Boolean))];
  if (busco.length !== 1) return texto;
  const si = lista.filter((o) => cabeza(o.texto) === busco[0]);
  return dejarOpciones(texto, (si.length ? si : lista).slice(0, 3));
}

/** ¿Todos los precios de la respuesta ya se le habían dicho? */
export function preciosYaDichos(respuesta, charla) {
  const dichos = new Set(montos(charla).split('|'));
  return montos(respuesta).split('|').filter(Boolean).every((x) => dichos.has(x));
}

/** Dice que no hay. */
export const diceQueNoHay = (t) => /\bno\s+(?:la|lo|las|los|me|nos)?\s*(?:tengo|tenemos|hay|queda[n]?|aparece[n]?|encuentro|contamos)\b|agotad/i.test(String(t || ''));

/** ¿Ya buscó lo suficiente para decir que no hay? */
export function buscoBastante(usadas) {
  const buenas = (Array.isArray(usadas) ? usadas : []).filter((u) => !u?.error);
  const buscar = buenas.filter((u) => u.herramienta === 'buscar_piezas');
  if (!buscar.length) return false;
  if (buscar.some((u) => (u.piezas || []).length || (u.piezas_en_la_vieja || []).length)) return true;
  return buenas.filter((u) => ['buscar_piezas', 'piezas_por_moto'].includes(u.herramienta)).length >= 2;
}

// ── (02/12/2026) Revisión del dueño: sin relleno, pregunta antes de buscar, sin charla ──
// En clientes reales: "gomas para Honda Lead 100" → le ofreció una correa y una batería;
// "una batería para mi motor" → cuatro baterías al azar; "Ya voy, toy entregando la
// ropa" → un borrador sobre otra pieza. El supervisor los frenaba y la campanita se llenaba.

// Piezas que dependen de la moto. pide: cómo la nombra el cliente. primeras: con qué
// palabra EMPIEZA en el catálogo (así "SPRING BANDA FRENO" no pasa por banda).
const TIPOS = [
  { k: 'bateria', pide: /\bbater[i]as?\b/, primeras: ['bateria'], nombre: 'esa batería', la: true },
  { k: 'goma', pide: /\b(?:gomas?|llantas?|neumaticos?)\b(?!\s+(?:del?|para el)\s+(?:burro|amortiguador|manubrio|pedal|tanque|motor))/, primeras: ['goma', 'gomas', 'llanta', 'llantas', 'neumatico', 'tubo'], nombre: 'esa goma', la: true, medida: true },
  { k: 'careta', pide: /\bcaretas?\b/, primeras: ['careta'], nombre: 'esa careta', la: true },
  { k: 'banda', pide: /\bbandas?\b/, primeras: ['banda', 'bandas'], nombre: 'esa banda', la: true },
  { k: 'asiento', pide: /\b(?:asientos?|sillin)\b/, primeras: ['asiento', 'sillin'], nombre: 'ese asiento' },
  { k: 'farol', pide: /\bfarol(?:es)?\b/, primeras: ['farol', 'faro'], nombre: 'ese farol' },
  { k: 'plastico', pide: /\b(?:plasticos?|carcasa|carenado)\b/, primeras: ['kit', 'plastico', 'plasticos', 'carcasa', 'carenado', 'juego'], nombre: 'ese kit de plásticos' },
  { k: 'cadena', pide: /\b(?:cadena|kit de arrastre|arrastre)\b/, primeras: ['cadena', 'kit'], nombre: 'esa cadena', la: true },
  { k: 'catalina', pide: /\bcatalinas?\b/, primeras: ['catalina', 'kit'], nombre: 'esa catalina', la: true },
  { k: 'pinon', pide: /\bpinon(?:es)?\b/, primeras: ['pinon', 'kit'], nombre: 'ese piñón' },
  { k: 'amortiguador', pide: /\bamortiguador(?:es)?\b/, primeras: ['amortiguador', 'amortiguadores'], nombre: 'ese amortiguador' },
  // (11/12/2026) «Discos de cliché» → «Ahora no tengo cloche» con el CENTRO CLOCHE y el KIT
  // DISCO CLUTCH en la lista: solo contaba la PRIMERA palabra. contiene = en cualquier parte.
  { k: 'cloche', pide: /\b(?:cloches?|cliches?|clutch(?:es)?|embragues?)\b/, primeras: ['cloche', 'clutch', 'embrague'],
    // DISCO FRENO no es cloche; CABLE/MANECILLA/PALANCA CLOCHE tampoco son «el cloche».
    contiene: /^(?!.*\b(?:cables?|manecillas?|palancas?|maniguetas?|switch|sensor)\b).*(?:\b(?:discos?|kit|centro|campana|canasta|platos?|prensa|completo)\b.*\b(?:cloche|clutch|embrague)\b|\b(?:cloche|clutch|embrague)\b.*\b(?:discos?|kit|centro|campana|canasta|platos?|prensa|completo)\b)/, nombre: 'ese cloche' },
  // (11/12/2026) «¿Cuánto cuesta el millero de Bajaj?» → le contestó con caretas.
  { k: 'millero', pide: /\b(?:milleros?|velocimetros?|cuentakilometros?)\b/, primeras: ['millero', 'velocimetro'], contiene: /\b(?:millero|velocimetro|cuentakilometro)/, nombre: 'ese millero' },
  { k: 'carburador', pide: /\bcarburador(?:es)?\b/, primeras: ['carburador'], nombre: 'ese carburador' },
  { k: 'piston', pide: /\bpiston(?:es)?\b/, primeras: ['piston', 'kit'], nombre: 'ese pistón' },
  { k: 'cilindro', pide: /\bcilindros?\b/, primeras: ['cilindro', 'kit'], nombre: 'ese cilindro' },
  { k: 'espejo', pide: /\b(?:espejos?|retrovisor(?:es)?)\b/, primeras: ['espejo', 'espejos', 'retrovisor'], nombre: 'ese espejo' },
  { k: 'mofle', pide: /\b(?:mofle|muffler|escape)\b/, primeras: ['mofle', 'muffler', 'escape', 'silenciador'], nombre: 'ese mofle' },
  { k: 'guardafango', pide: /\bguardafangos?\b/, primeras: ['guardafango', 'guardafangos'], nombre: 'ese guardafango' },
  { k: 'tanque', pide: /\btanques?\b(?!\s+de\s+(?:agua|gas))/, primeras: ['tanque'], nombre: 'ese tanque' },
  // (05/12/2026) "Tienen envío? Quiero una manillilla de esas" → le tiró tres manecillas de
  // motos distintas. Como se escribe en la calle: manesilla, menesilla, manillilla.
  { k: 'manecilla', pide: /\b(?:m[ae]n[ei](?:c|s|ll)?ill?as?|maniguetas?)\b/, primeras: ['manecilla', 'manecillas'], nombre: 'esa manecilla', la: true },
  { k: 'cabezal', pide: /\b(?:cabezal(?:es)?|culatas?)\b/, primeras: ['cabezal', 'culata', 'cabeza'], nombre: 'ese cabezal' },
];

/** La pieza que pide (solo si pide UNA de la lista). null si ninguna o varias. */
export function tipoPedido(texto) {
  const s = simple(texto);
  const t = TIPOS.filter((x) => x.pide.test(s));
  return t.length === 1 ? t[0] : null;
}

// Modelos de moto (la marca sola o los cc solos no dicen cuál es).
const MOTOS = /\b(?:platina|boxer|discover|pulsar|ct\s?1[02]0|navi|lead|address|adress|andress|wave|dio|jog|bws|ybr?\s?\d+|crypton|apache|tvs\s?(?:sport|star|\d+)|star\s?(?:city|\d+)|gts\s?\d+|rx\s?\d+|ax\s?\d+|dt\s?\d+|xtz\s?\d*|agility|runner|cg\s?\d+|gn\s?\d+|xr\s?\d+|c\s?(?:50|70|90)|super\s?cu[bp]|fz\s?\d*|t-?force|jincheng|haojue|loncin|kymco|keeway|lifan|zongshen|empire|daytona|jinlun|skygo|yumbo|tauro|bz\s?(?:plus|\d+)|en\s?125|bajaj\s?\d+|honda\s?\d+|yamaha\s?\d+|suzuki\s?\d+|pgo|striker|endurix|xpress|qm\s?\d+)\b/;
export const mencionaMoto = (t) => MOTOS.test(simple(t)) || /\bloncin[gk]\s+(?:200\s+pru(?:ss?)?|pru(?:ss?)?\s+200)\b/.test(simple(t));
// (12/12/2026) Las motos que nombra un texto, juntas y sin espacios ("cg 150" → cg150,
// "adress" → address). Para ver si una promoción es de la moto del cliente.
const MOTOS_TODAS = new RegExp(MOTOS.source, 'g');
// Palabras de la calle que también son motos: solo cuentan con «la/una/mi/honda…» delante
// («el mecánico me dio el número» no es una Honda Dio).
const MOTOS_DUDOSAS = new Set(['dio', 'lead', 'wave', 'jog', 'runner', 'empire', 'daytona', 'agility', 'striker']);
const ANTES_DE_MOTO = /(?:^|\s)(?:la|una|mi|su|tu|esa|esta|de|del|para|honda|yamaha|suzuki|kymco)\s+$/;
export const motosDe = (t) => {
  // «CG125/150» → cg125 cg150 (la marca va con cada número).
  const s = simple(t).replace(/\b([a-z]{1,4})\s?(\d{2,3})((?:\s*\/\s*\d{2,3})+)/g,
    (_m, b, n, resto) => [b + n, ...resto.split('/').map((x) => x.trim()).filter(Boolean).map((x) => b + x)].join(' '));
  const out = [];
  for (const m of s.matchAll(MOTOS_TODAS)) {
    const nombre = m[0].replace(/[\s-]+/g, '').replace(/^a(?:n)?dress$/, 'address').replace(/^supercup$/, 'supercub');
    if (MOTOS_DUDOSAS.has(nombre) && !ANTES_DE_MOTO.test(s.slice(0, m.index))) continue;
    out.push(nombre);
  }
  return [...new Set(out)];
};
// Los nombres de pieza que ya se reconocen arriba (para saber qué pide el cliente).
export const PIEZAS_CONOCIDAS = [...new Set(TIPOS.flatMap((x) => [x.k, ...x.primeras]).filter((w) => !['kit', 'juego', 'cabeza'].includes(w)))];

const MEDIDA = /\b\d[.,]?\d{0,2}\s*[-x/ ]\s*1[0-9]\b|\b\d{2,3}\s*\/\s*\d{2}\b/;

/**
 * Pide una pieza que depende de la moto y no se sabe cuál moto: se le pregunta antes de
 * buscar. contexto = lo que se habló antes (y las motos que ya nombró otros días).
 * Las gomas, por la medida. null si ya se sabe.
 */
export function faltaModelo(pregunta, contexto = '') {
  const tipo = tipoPedido(pregunta);
  if (!tipo) return null;
  if (tipo.medida) {
    if (MEDIDA.test(String(pregunta || '')) || MEDIDA.test(String(contexto || ''))) return null;
    return '¿Qué medida es la goma? Viene escrita en el lado de la goma, por ejemplo 3.00-10.';
  }
  if (mencionaMoto(pregunta) || mencionaMoto(contexto)) return null;
  return '¿De qué moto es? Dime la marca y el modelo (por ejemplo, Platina 125) y te digo cuál tengo.';
}

// Una línea de lista: "1. …", "- …", "• …".
const ITEM = /^\s*(?:\d[.)]|[-•*])\s+(.+?)\s*$/;
const primera = (t) => (simple(t).replace(/[^a-z0-9 ]+/g, ' ').match(/[a-z]{3,}/g) || [])[0] || '';

/**
 * Pidió una pieza y la lista trae otras ("gomas" → correa, batería): se quedan solo las
 * de esa pieza. Si no queda ninguna y SÍ buscó, se le dice que no la hay y se le ofrece
 * conseguirla. Si no reconoce la pieza o no hay lista, no toca nada.
 */
export function sinRelleno(texto, pregunta, usadas) {
  const tipo = tipoPedido(pregunta);
  const lineas = String(texto || '').split('\n');
  const items = lineas.map((l, i) => ({ i, m: l.match(ITEM) })).filter((x) => x.m);
  const noLaHay = () => {
    const m = simple(pregunta).match(/\bpara (?:la |el |una? |mi )?([a-z0-9][a-z0-9 .-]{2,24})/);
    const para = m && mencionaMoto(m[1]) ? ` para la ${m[1].trim().replace(/\b[a-z]/g, (c) => c.toUpperCase())}` : '';
    return `Ahora no tengo ${tipo.nombre.replace(/^es[ae]\s+/, '')}${para}. ¿Te ${tipo.la ? 'la' : 'lo'} consigo?`;
  };
  // (05/12/2026) "Tengo el cabezal 140 para la Super Cup, pero no lo encontré en la
  // búsqueda": se contradice. Si buscó y no lo encontró, es que no lo hay.
  // (11/12/2026) Solo se dice que no la hay si de verdad buscó ESA pieza: «el millero» con
  // una búsqueda de caretas no prueba nada. Si no la buscó, lo confirma una persona.
  const buscoEsa = () => !!tipo && (Array.isArray(usadas) ? usadas : []).some((u) => {
    if (!u || u.error) return false;
    const q = simple(u.herramienta === 'buscar_piezas' ? u.argumentos?.texto : u.herramienta === 'piezas_por_moto' ? u.argumentos?.tipo : '');
    return !!q && (tipo.pide.test(q) || (!!tipo.contiene && tipo.contiene.test(q)));
  });
  const noLaBusco = () => `Deja que te confirmo ${tipo.nombre}.`;
  if (tipo && !items.length && /\bno\s+(?:l[oa]s?\s+)?(?:encontr|aparec)/i.test(String(texto || '')) && buscoBastante(usadas)) return buscoEsa() ? noLaHay() : noLaBusco();
  if (!tipo || !items.length) return texto;
  const es = (t) => {
    if (!tipo.primeras.includes(primera(t))) return !!tipo.contiene && tipo.contiene.test(simple(t));
    // "GOMA DEL BURRO", "GOMA AMORTIGUADOR": gomitas, no la goma de la rueda.
    return !(tipo.k === 'goma' && /^gomas?\s+(?:del?\b|para\b|amortig|pedal|manubr|tanque|burro|estribo|motor|base|cadena|cloche)/.test(simple(t)));
  };
  const si = items.filter((x) => es(x.m[1]));
  if (si.length === items.length) return texto;
  if (!si.length) {
    if (!buscoBastante(usadas)) return texto;
    return buscoEsa() ? noLaHay() : noLaBusco();
  }
  if (si.length === 1) return `Tengo esta: ${si[0].m[1].replace(/[.\s]+$/, '')}. ¿Es la que buscas?`;
  // Fuera las líneas de otras piezas y la frase que las presentaba ("Sin embargo, tengo…").
  const fuera = new Set(items.filter((x) => !si.includes(x)).map((x) => x.i));
  let n = 0;
  return lineas.filter((_, i) => !fuera.has(i))
    .filter((l) => !/^\s*(?:sin embargo|tambi[eé]n|adem[aá]s)\b.*(?:tengo|tenemos|hay)\b.*:\s*$/i.test(l))
    .map((l) => (/^\s*\d[.)]\s/.test(l) ? l.replace(/\d/, () => String(n += 1)) : l))
    .join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Charla sin pregunta ("Ya voy, toy entregando la ropa", "Eso e gana de vender 👍"):
 * no se contesta ni se avisa. Si lo último que le dijimos fue una pregunta, "ok" o "dale"
 * SÍ es respuesta (acepta el encargo, viene): eso no es charla.
 */
export function esCharla(texto, ultimoNuestro) {
  const t = String(texto || '').trim();
  const s = simple(t);
  if (!t || t.length > 90 || /\?/.test(t)) return false;
  if (/\?[\s)!.]*$/.test(String(ultimoNuestro || '').replace(/\p{Extended_Pictographic}/gu, '').trim())) return false;
  if (tipoPedido(t) || mencionaMoto(t)) return false;
  if (/\b(?:precio|cuanto|cuesta|vale|tienes?|tienen|hay|necesito|quiero|busco|ocupo|manda|mandame|foto|pieza|repuesto|moto|motor|envio|envia|separ\w*|pago|pagar|transfer\w*|cuenta|direccion|ubicacion|horario)\b/.test(s)) return false;
  const soloEmoji = !/[a-z0-9]/.test(s);
  return soloEmoji || /^(?:ok+s?|okey|okay|dale|listo|gracias|muchas gracias|bendicion(?:es)?|amen|perfecto|esta bien|ta bien|ya voy|voy (?:en camino|saliendo|llegando)|toy\b|estoy (?:llegando|saliendo|ocupad)|jaja|jeje|eso e\b|eso es\b|que dios|dios (?:te|le|me))/.test(s);
}

// ── (03/12/2026) Revisión de los 6 primeros días con clientes reales ──
// 1) "Hola buenas" de un cliente nuevo → le MANDÓ sensores de Platina 125 (lo sacó de
//    lo que recordaba de otro día). "Hermano" → borrador con baterías.
// 2) "millero digital Tauro 150 BZ" → "no tengo, pero tengo el del Navi…" → "No me interesa".
// 3) "No, no me interesa" → aviso a una persona por algo que se cierra con una frase.

const PALABRAS_SALUDO = new Set(['hola', 'ola', 'holaa', 'buenas', 'buenos', 'buen', 'buena', 'dia', 'dias', 'tarde', 'tardes', 'noche', 'noches',
  'saludos', 'saludo', 'que', 'tal', 'como', 'esta', 'estas', 'estan', 'todo', 'bien', 'hermano', 'hermana', 'mano', 'manito', 'mi', 'amigo',
  'amiga', 'jefe', 'patron', 'bro', 'broder', 'brother', 'pana', 'bendiciones', 'bendicion', 'dios', 'le', 'te', 'lo', 'bendiga', 'y', 'a',
  'todos', 'familia', 'por', 'ahi', 'alla', 'klk', 'q', 'hey', 'oye', 'saludes', 'para', 'su', 'tu', 'muy', 'feliz']);
// (08/12/2026) "Buen días" no entraba (el \b después de "buen dia") y se fue a la IA,
// que le mandó dos switches con precio. Cualquier buen/buena/buenos/buenas + día/tarde/noche.
const CENTRO_SALUDO = /\b(?:hola|ola|holaa|buenas|buenos|buen(?:a|as|os)? (?:dias?|tardes?|noches?)|saludos|klk|que tal|hermano|hermana|bendiciones|hey)\b/;

/**
 * Solo saluda ("Hola buenas", "Buenos días hermano", "Hermano"): se le saluda y se le
 * pregunta qué necesita. Nada de piezas: no pidió ninguna.
 */
export function respuestaSaludo(texto) {
  const s = simple(texto).replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s || !CENTRO_SALUDO.test(s)) return null;
  const palabras = s.split(' ');
  if (palabras.length > 10 || !palabras.every((p) => PALABRAS_SALUDO.has(p))) return null;
  const hola = /\bbuen(?:os|as?)? dias?\b/.test(s) ? '¡Buenos días!' : /\btardes?\b/.test(s) ? '¡Buenas tardes!'
    : /\bnoches?\b/.test(s) ? '¡Buenas noches!' : /\bbuenas\b/.test(s) ? '¡Hola, buenas!' : '¡Hola!';
  return `${hola} ¿En qué te podemos ayudar?`;
}

/**
 * (08/12/2026) ¿La respuesta trae piezas o precios? A un saludo nunca se le manda eso:
 * a "Buen días" la IA buscó "switch" y le ofreció dos con precio.
 */
export function traePiezas(borrador, herramientas = []) {
  const b = String(borrador || '');
  if (/RD\s?\$|\$\s?\d|\d[\d,.]*\s*pesos\b/i.test(b)) return true;
  return (Array.isArray(herramientas) ? herramientas : [])
    .some((h) => h && h.herramienta === 'buscar_piezas' && !h.error && Array.isArray(h.piezas) && h.piezas.length > 0);
}

/**
 * Le dijimos algo (una oferta, "¿te la consigo?") y dice que no ("No, no me interesa",
 * "ahora no", "lo voy a pensar"): se cierra con una frase, sin avisar a nadie.
 */
export function respuestaRechazo(texto, ultimoNuestro) {
  if (!String(ultimoNuestro || '').trim()) return null;
  const s = simple(texto).replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/(?:\s+(?:hermano|mano|bro|amigo|jefe|pana|mi hermano|gracias|muchas gracias|de todos modos|igual))+$/, '').trim();
  // "No" a secas solo cierra si lo último fue una oferta: a "¿Es la que buscas?" un "no"
  // quiere decir que es otra pieza, y eso sigue.
  const oferta = /interesa|consig|te aviso|algo m[aá]s|otra cosa|separ|reserv/i.test(String(ultimoNuestro || ''));
  const no = (oferta && /^(?:no(?: no)*|nop|nope|nah|na)$/.test(s))
    ||/^(?:(?:no+|nop|nah|na)\s+)*(?:no me interesa|no gracias|ya no|no hace falta|no lo necesito|no la necesito|no por ahora|por ahora no|ahora no|asi esta bien|esta bien asi|olvidalo|dejalo asi)$/.test(s)
    || /^(?:(?:no+|ok|okey|dale|esta bien|ta bien)\s+)?(?:lo voy a pensar|la voy a pensar|lo pienso|dejame pensarlo|dejame ver(?:lo)?|despues te aviso|luego te aviso|te aviso|cualquier cosa te aviso|ya lo consegui|ya la consegui)$/.test(s);
  return no ? 'Está bien, a la orden 🙏. Aquí estamos para lo que necesites.' : null;
}

/** Lo que el código contesta solo, sin IA: un saludo o un "no, gracias". null si nada. */
export function respuestaFija(pregunta, ultimoNuestro) {
  const saludo = respuestaSaludo(pregunta);
  if (saludo) return { tipo: 'saludo', texto: saludo };
  const rechazo = respuestaRechazo(pregunta, ultimoNuestro);
  if (rechazo) return { tipo: 'rechazo', texto: rechazo };
  return null;
}

/**
 * "No tengo el millero digital para el Tauro 150 BZ. Pero tengo otros: - MILLERO … NAVI":
 * si ninguna de la lista es de esa moto, se le dice que no y se le ofrece conseguirlo.
 * Si alguna sí es de esa moto, o no hay lista, no toca nada.
 */
export function sinOtrosModelos(texto) {
  const t = String(texto || '');
  const items = t.split('\n').map((l) => l.match(ITEM)).filter(Boolean).map((m) => m[1]);
  const m = t.match(/(?:^|[.!?\n]\s*)((?:ahora\s+)?no\s+(?:la\s+|lo\s+|las\s+|los\s+)?(?:tengo|tenemos|hay)\s+(?:(el|la|los|las|un|una)\s+)?[^.!?\n]*?\bpara\s+(?:el|la|tu|mi|un|una|los|las)?\s*([a-z0-9][^.,;:!?\n]{1,30}?))\s*(?:[.,;:!?\n]|en este momento|ahora|$)/i);
  if (!m || !items.length) return t;
  const clave = (simple(m[3]).match(/[a-z]{3,}/g) || []).find((w) => !/^(?:moto|motor|pasola|motocicleta|marca|modelo)$/.test(w));
  if (!clave || items.some((x) => simple(x).includes(clave))) return t;
  const art = String(m[2] || '').toLowerCase();
  const pron = ['la', 'una'].includes(art) ? 'la' : art === 'las' ? 'las' : art === 'los' ? 'los' : 'lo';
  const frase = m[1].trim().replace(/^ahora\s+/i, '');
  return `${frase.charAt(0).toUpperCase()}${frase.slice(1)}. ¿Te ${pron} consigo?`;
}

// (03/12/2026) HORARIO VERIFICADO CON CÓDIGO. El supervisor (IA) a veces escalaba
// "Abrimos los domingos de 8:00 a.m. a 1:00 p.m." aunque es copia exacta de lo que
// la empresa escribió en Agente IA (28/11 y examen del 03/12). Lo que siempre es igual
// se comprueba con código: cada rango de horas de la respuesta tiene que estar en los
// datos de la tienda con el MISMO día y las MISMAS horas. Si algo no cuadra, decide la IA.
const sinTildesMin = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/\b([ap])\.\s?m\./g, '$1m');
function rangosHorario(texto) {
  const t = sinTildesMin(texto);
  const re = /(\d{1,2})(?::(\d{2}))?\s*([ap])m\s*(?:a|-|hasta)\s*(\d{1,2})(?::(\d{2}))?\s*([ap])m/g;
  const hora = (h, mm, ap) => `${Number(h)}:${mm || '00'}${ap}`;
  const out = [];
  let m;
  while ((m = re.exec(t))) {
    const frase = t.slice(0, m.index).split(/[.\n!?]/).pop();
    const dias = frase.match(/lunes|martes|miercoles|jueves|viernes|sabado|domingo/g);
    out.push({ dia: dias ? dias[dias.length - 1] : '', desde: hora(m[1], m[2], m[3]), hasta: hora(m[4], m[5], m[6]) });
  }
  return out;
}
export function horarioDeLaTienda(borrador, tienda) {
  if (!borrador || !tienda || /\$|rd\s?\$/i.test(borrador)) return false;
  const b = rangosHorario(borrador);
  if (!b.length) return false;
  const t = rangosHorario(tienda);
  return b.every((x) => x.dia && t.some((y) => y.dia === x.dia && y.desde === x.desde && y.hasta === x.hasta));
}

// (03/12/2026) "¿A qué hora abren el domingo?" lo contesta el CÓDIGO con lo que la
// empresa escribió en Agente IA (examen del 03/12: la IA contestó "Deja que te
// confirmo" teniendo el horario delante). Solo si la pregunta es SOLO de horario:
// todas sus palabras son de horario/saludo. "¿Abren el feriado?" o "¿a qué hora abren
// y tienen banda?" siguen a la IA.
const PALABRAS_HORARIO = new Set(('a que q hora horas horario horarios abren abre abrir abrieron abierto abierta abiertos abiertas ' +
  'cierran cierra cerrar cierre cerrado trabajan trabaja atienden atiende el la los las de del hoy manana domingo domingos sabado sabados ' +
  'lunes martes miercoles jueves viernes dia dias y o hasta son es estan esta ustedes uds ud usted van todavia aun ahorita ya ' +
  'por favor porfa porfavor hola buenas buenos tardes noches amigo amiga hermano mi su sus cual cuales tienen').split(' '));
const NUCLEO_HORARIO = /\b(hora|horas|horario|horarios|abren|abre|abrir|abierto|abierta|abiertos|abiertas|cierran|cierra|cerrar|trabajan|atienden)\b/;
export function respuestaHorario(pregunta, info) {
  const p = sinTildesMin(pregunta).replace(/[^a-z0-9ñ\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!p || p.length > 90 || !NUCLEO_HORARIO.test(p)) return null;
  if (!p.split(' ').every((w) => PALABRAS_HORARIO.has(w))) return null;
  const lineas = String(info || '').split(/\n+/).map((l) => l.trim()).filter((l) => rangosHorario(l).length);
  if (!lineas.length) return null;
  const texto = lineas.join(' ').replace(/\s*[.!]?\s*$/, '.');
  return { tipo: 'horario', texto: `${texto} ¿En qué te podemos ayudar?` };
}

// ── (05/12/2026) Revisión del 03 al 05/12 con clientes reales ──
// 1) "Para honda navi tienen repuesto?" → le tiró un acero plástico y un casquillo al azar.
// 2) "Dm por favor" → diez piezas de la TVS 100 con "### Juntas:" y "(HAY)" (el supervisor
//    la frenó por larga); "las manecillas" → ocho manecillas de todas las motos.
// 3) "El pistón y anilla HLX 150 está agotado. Sin embargo, tengo: Sport 100, Stryker 125,
//    Apache 180": piezas de otras motos que no sirven (salió así al cliente).

const GENERICAS = new Set(('tienen tiene tienes tendran tendras hay venden vende vendes trabajan trabajas manejan consigo consiguen ' +
  'para la el lo de del mi mis su una un unos unas los las que y o algo algun alguna algunos algunas cosa cosas ' +
  'repuesto repuestos pieza piezas accesorio accesorios moto motor motores motocicleta pasola ' +
  'honda yamaha suzuki bajaj tvs kawasaki ' +
  'hola buenas buenos buen dia dias tardes noches saludos hermano hermana amigo amiga manito por favor porfa disculpe oye mira').split(' '));

// (11/12/2026) «Necesito una cosa de ese motor», «Vengo de su YouTube, ando buscando un
// repuesto para mi moto»: buscó «cosa»/«repuesto» y tiró gomas, cables y tubos con precio.
// La persona contestó «¿Qué marca y modelo es la moto?». Sin pieza ni moto en la pregunta:
// se pregunta cuál pieza (y la moto si no se sabe), sin precios.
const GENERICAS_PEDIDO = new Set(('necesito ocupo quiero busco buscando ando andamos estoy vengo vi video youtube instagram facebook tiktok pagina anuncio publicacion ' +
  'comprar compro conseguir ese esa este esta eso esto otra otro vaina vainas pieza piezas tienda nuevo nueva es son con mas').split(' '));
const NUCLEO_GENERICO = /\b(?:cosas?|vainas?|repuestos?|piezas?|algo)\b/;
// Lo que se lee como moto pero suele ser otra cosa («me dio el número»).
const MOTO_AMBIGUA = /^(?:dio|jog)$/;
const motoDe = (texto) => {
  const todas = (simple(texto).match(new RegExp(MOTOS.source, 'g')) || []).filter((m) => !MOTO_AMBIGUA.test(m.trim()));
  return todas.length ? todas[todas.length - 1].replace(/\s+/g, ' ').replace(/\b[a-z]/g, (c) => c.toUpperCase()) : '';
};
/** clientes = lo que escribió el cliente hoy; memoria = lo de otros días (solo si hoy no dijo moto). */
export function piezaGenerica(pregunta, clientes = '', tienda = '', memoria = '') {
  const s = simple(pregunta).replace(/[^a-z0-9ñ\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s || s.length > 120 || !NUCLEO_GENERICO.test(s) || tipoPedido(s) || mencionaMoto(s)) return null;
  // «Esa pieza la tienes?»: habla de una pieza que ya se nombró, no es genérica.
  if (/\b(?:la|el|los|las|es[ae]s?|est[ae]s?|aquel\w*|mism[ao]s?|dich[ao]s?)\s+(?:cosas?|vainas?|repuestos?|piezas?)\b|\b(?:cosas?|vainas?|repuestos?|piezas?)\s+(?:es[ae]s?|est[ae]s?|mism[ao]s?)\b/.test(s)) return null;
  const deLaTienda = new Set(simple(tienda).replace(/[^a-z0-9ñ\s]/g, ' ').split(/\s+/).filter(Boolean));
  if (!s.split(' ').every((w) => GENERICAS.has(w) || GENERICAS_PEDIDO.has(w) || deLaTienda.has(w))) return null;
  const moto = motoDe(clientes) || motoDe(memoria);
  return moto
    ? `¿Qué pieza necesitas para la ${moto}? Dime y te digo si la tengo.`
    : '¿Qué pieza necesitas y de qué moto es? Dime la marca y el modelo (o mándame una foto de la pieza) y te digo si la tengo.';
}

/**
 * Pregunta si hay repuestos para una moto sin decir cuál pieza: se le pregunta cuál, sin
 * prometer nada. null si nombra una pieza, no nombra la moto o dice algo más.
 */
export function faltaPieza(pregunta) {
  const s = simple(pregunta).replace(/[^a-z0-9ñ\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s || s.length > 90 || !/\b(?:repuestos?|piezas?|accesorios?)\b/.test(s) || tipoPedido(s)) return null;
  const hallada = s.match(new RegExp(MOTOS.source));
  if (!hallada) return null;
  const cc = s.slice(hallada.index + hallada[0].length).match(/^\s?(\d{2,3})\b/);
  const moto = cc && !/\d/.test(hallada[0]) ? `${hallada[0]} ${cc[1]}` : hallada[0];
  const resto = s.replace(new RegExp(MOTOS.source, 'g'), ' ').split(' ').filter((w) => w && !/^\d+$/.test(w) && !GENERICAS.has(w));
  if (resto.length) return null;
  const nombre = moto.replace(/\s+/g, ' ').replace(/\b[a-z]/g, (c) => c.toUpperCase());
  return `¿Qué pieza buscas para la ${nombre}? Dime y te digo si la tengo.`;
}

const CON_PRECIO = /(?:RD\s*)?\$\s*\d/i;
const raizPalabra = (w) => w.replace(/(?:es|s)$/, '');
// "JUEGO DE JUNTA" y "JUNTA CILINDRO" son la misma pieza: kit/juego no dicen cuál.
const familiaDe = (t) => raizPalabra((simple(t).replace(/[^a-z0-9 ]+/g, ' ').match(/[a-z]{3,}/g) || []).find((w) => !/^(?:kit|juego|jgo|set|par)$/.test(w)) || '');

/**
 * Máximo dos opciones de cada pieza (regla del dueño, 01/12). Una lista de piezas
 * DISTINTAS (cadena, junta, válvula) se queda; solo se cortan las repetidas del mismo tipo.
 */
export function dosPorPieza(texto) {
  const lineas = String(texto || '').split('\n');
  const cuenta = new Map();
  const fuera = new Set();
  lineas.forEach((l, i) => {
    const m = l.match(ITEM);
    if (!m || !CON_PRECIO.test(m[1])) return;
    const f = familiaDe(m[1]);
    if (!f) return;
    const n = (cuenta.get(f) || 0) + 1;
    cuenta.set(f, n);
    if (n > 2) fuera.add(i);
  });
  if (!fuera.size) return texto;
  let n = 0;
  return lineas.filter((_, i) => !fuera.has(i))
    .map((l) => (/^\s*\d[.)]\s/.test(l) ? l.replace(/\d/, () => String(n += 1)) : l))
    .join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

const PALABRAS_PIEZA = new Set(['de', 'del', 'la', 'el', 'para', 'y', 'con', 'kit', 'juego', 'jgo', 'std', 'standard', 'estandar']);
const trozosDe = (t) => new Set(simple(t).replace(/(?:RD\s*)?\$\s*[\d,.]+/gi, ' ').match(/[a-z]+|\d+/g) || []);

/**
 * "El pistón HLX 150 está agotado. Tengo: pistón Sport 100, pistón Stryker 125": si
 * ninguna de la lista es de esa moto, se le dice que no la hay (con el último precio si
 * la búsqueda lo trae) y se le ofrece conseguirla. Si alguna sí es, no toca nada.
 */
export function agotadoSinOtrosModelos(texto, usadas) {
  const t = String(texto || '');
  const m = t.match(/(?:^|[.!?\n:]\s*)(?:(el|la|los|las)\s+)?([^.!?\n:]{3,60}?)\s+(?:est[aá]n?|se (?:nos )?(?:acab[oó]|agot[oó]))\s+agotad[oa]s?/i);
  const items = t.split('\n').map((l) => l.match(ITEM)).filter((x) => x && CON_PRECIO.test(x[1])).map((x) => x[1]);
  if (!m || !items.length) return t;
  const pieza = m[2].trim();
  const deItems = items.map(trozosDe);
  const claves = [...trozosDe(pieza)].filter((w) => !PALABRAS_PIEZA.has(w) && !deItems.every((s) => s.has(w)));
  if (!claves.length || deItems.some((s) => claves.every((w) => s.has(w)))) return t;
  const art = String(m[1] || 'el').toLowerCase();
  const pron = art === 'la' ? 'la' : art === 'las' ? 'las' : art === 'los' ? 'los' : 'lo';
  const piezas = (Array.isArray(usadas) ? usadas : []).flatMap((u) => (u && !u.error && Array.isArray(u.piezas) ? u.piezas : []));
  const agotada = piezas.find((p) => Number(p?.existencia ?? p?.stock ?? 1) <= 0 && Number(p?.precio) > 0
    && claves.every((w) => trozosDe(p?.descripcion || '').has(w)));
  if (agotada) {
    const precio = Math.round(Number(agotada.precio)).toLocaleString('en-US');
    return `El último precio de ${String(agotada.descripcion).trim()} es RD$ ${precio}, pero ahora no ${pron} tengo. Es posible que el precio haya cambiado. ¿Te ${pron} consigo?`;
  }
  return `Ahora no tengo ${art} ${pieza}. ¿Te ${pron} consigo?`;
}

// "RD$ 3,279.69" → "RD$ 3,280"; "RD$241.23" → "RD$ 241". Solo montos con RD$.
export function sinCentavos(t) {
  // "RD$ 3,279.69", "RD $3,279.69", "$3,279.69" → "RD$ 3,280". Punto o coma con 1-2
  // cifras es decimal ("RD$ 849,98" salió así al cliente el 04/12); "RD$ 12,500" son miles.
  return String(t || '').replace(/(RD\s*\$|\$)\s*(\d{1,3}(?:,\d{3})+|\d+)[.,](\d{1,2})(?!\d)/g, (_m, _p, entero, cent) => {
    const n = Math.round(Number(String(entero).replace(/,/g, '')) + Number(`0.${cent}`));
    return `RD$ ${n.toLocaleString('en-US')}`;
  });
}

// (05/12/2026) Examen: "Quiero hablar con una persona" salió NO_RESPONDER ("no parece un
// mensaje de cliente"). Pedir una persona va SIEMPRE a una persona, sin preguntarle a la IA.
const PIDE_PERSONA = /\b(?:hablar|hablo|hable|comunicar(?:me)?|atienda|atender(?:me)?|pasame|pasas|pasa|pasar(?:me)?|comuniqueme)\s+(?:con\s+)?(?:una?\s+|el\s+|la\s+|alg[uú]n\s+)?(?:persona|alguien|humano|encargad[oa]|due[nñ]o|vendedor(?:a)?|representante|gerente|empleado)\b|\b(?:una persona real|un humano|persona de verdad)\b/;
export const pidePersona = (t) => PIDE_PERSONA.test(simple(t));

// ── (05/12/2026) ENVÍO, UBICACIÓN Y TEMAS DE DINERO, POR CÓDIGO ──
// Examen 26/31: "Hacen envío" salió "si enviamos, dime a dónde" (como si la empresa no
// hubiera escrito nada) y "pasaré, mándame la ubicación" con la dirección y el horario
// correctos, pero el supervisor no la dejó salir. Lo que siempre es igual lo arma el código
// con lo que la empresa escribió; la IA queda para lo que de verdad hay que pensar.

const palabrasDeLa = (t) => simple(t).replace(/[^a-z0-9ñ\s]/g, ' ').replace(/\s+/g, ' ').trim();
const RELLENO_CHAT = 'y o a de del el la los las lo en por para con que q me mi su sus le les ustedes uds usted ud hermano hermana amigo amiga ' +
  'hola buenas buenos tardes noches dia dias saludos ok okey dale bueno perfecto gracias porfa favor porfavor si entonces ahi hoy manana ahorita luego';

const PALABRAS_ENVIO = new Set((RELLENO_CHAT + ' hacen haces hace hacer envio envios enviar envian envias envia mandan mandar mandas manda delivery ' +
  'tienen tiene hay todo pais provincia provincias interior fuera ciudad otra afuera domicilio a la casa como es son').split(' '));
const NUCLEO_ENVIO = /\b(?:envio|envios|enviar|envian|envias|envia|mandan|mandar|delivery|domicilio)\b/;

/** Solo pregunta si envían: la línea de envíos que escribió la empresa, tal cual. */
export function respuestaEnvio(pregunta, info) {
  const p = palabrasDeLa(pregunta);
  if (!p || p.length > 80 || !NUCLEO_ENVIO.test(p)) return null;
  if (!p.split(' ').every((w) => PALABRAS_ENVIO.has(w))) return null;
  const linea = String(info || '').split(/\n+/).map((l) => l.trim()).find((l) => /\benvi(?:o|os|amos|a)\b|\benviamos\b/i.test(simple(l)));
  if (!linea) return null;
  return { tipo: 'envio', texto: `${linea.replace(/\s*[.!]?\s*$/, '.')} ¿Qué pieza necesitas y a qué ciudad te la mando?` };
}

const PALABRAS_UBICACION = new Set((RELLENO_CHAT + ' pasare paso pasar voy vamos ire iremos llego llegar llegando vengo venir busco buscar buscarla buscarlo recoger ' +
  'tienda local negocio mandame manda mandeme enviame envieme dame deme pasame pasa ubicacion direccion location donde es esta estan queda quedan ' +
  'se encuentran ubicados ubicado ubicada ubicadas situados situado como llego exacta exacto gps mapa').split(' '));
const NUCLEO_UBICACION = /\b(?:ubicacion|direccion|location|donde (?:es|esta|estan|queda|quedan|se encuentran)|como llego|mapa|gps)\b/;

/** Pide la ubicación (y nada más): dirección del sistema + horario escrito + "¡Te esperamos!". */
export function respuestaUbicacion(pregunta, direccion, info) {
  const p = palabrasDeLa(pregunta);
  const dir = String(direccion || '').replace(/\s+,/g, ',').trim();
  if (!p || p.length > 90 || !dir || !NUCLEO_UBICACION.test(p)) return null;
  if (!p.split(' ').every((w) => PALABRAS_UBICACION.has(w))) return null;
  const horario = String(info || '').split(/\n+/).map((l) => l.trim()).filter((l) => rangosHorario(l).length).join(' ');
  return { tipo: 'ubicacion', texto: `Estamos en ${dir.replace(/[.\s]+$/, '')}.${horario ? ` ${horario.replace(/\s*[.!]?\s*$/, '.')}` : ''} ¡Te esperamos!` };
}

/**
 * Préstamos, deudas, cuotas, pagarés: SIEMPRE una persona (lo dice la pantalla del agente).
 * El 05/12 "Dime de los préstamos" salió NO_RESPONDER. "Tarjeta de crédito" no cuenta: es
 * una forma de pago que la empresa escribió.
 */
export const temaDeDinero = (t) => /\b(?:prestamos?|deudas?|debo|pagares?|cuotas?|financiamiento|financiar|financiad[oa]|atrasad[oa]s?|mora|saldo)\b|\bcredito\b(?<!tarjeta de credito)/.test(simple(t));

/** Un suplidor que NOS ofrece o avisa sus entregas ("el pedido que se haga hoy llega mañana"). */
export const esOfertaDeSuplidor = (t) => /\bel pedido que se (?:haga|hagan|monte) hoy\b|\bsi (?:necesita|necesitan|ocupa|ocupan) algo me (?:deja|dejan|avisa|avisan) saber\b|\bya (?:tenemos|llego|llegaron) (?:la |el )?(?:mercancia|contenedor|pedido) (?:nuev[oa])?\b.*\b(?:catalogo|lista de precios)\b/.test(simple(t));

// (06/12/2026) "Mofle ripiao" para una Super Cub C70: la búsqueda no trajo ningún
// mofle y el agente ofreció un emblema, un cable de freno y una goma de tambor con
// precio; el supervisor lo aprobó. Si la respuesta da precios y NINGUNA pieza de la
// última búsqueda es lo que se buscó (la primera palabra de la búsqueda), no sale.
const RELLENO_BUSQUEDA = new Set(['por', 'de', 'del', 'la', 'el', 'los', 'las', 'un', 'una', 'para', 'con']);
export function piezaBuscada(texto) {
  const p = simple(texto).replace(/[^a-z0-9ñ ]/g, ' ').split(/\s+/).find((w) => w.length >= 3 && !RELLENO_BUSQUEDA.has(w) && !/\d/.test(w));
  return p || '';
}
export function ofreceOtraPieza(borrador, herramientas) {
  if (!/RD\$?\s*[\d,]+/i.test(String(borrador || ''))) return null;
  const ultima = (Array.isArray(herramientas) ? herramientas : []).filter((h) => h?.herramienta === 'buscar_piezas' && Array.isArray(h.piezas)).pop();
  if (!ultima || !ultima.piezas.length) return null;
  const buscada = piezaBuscada(ultima.argumentos?.texto);
  if (buscada.length < 4) return null;
  const raiz = buscada.slice(0, 4);
  const alguna = ultima.piezas.some((p) => simple(p?.descripcion).includes(raiz));
  return alguna ? null : buscada;
}

// (08/12/2026) Un enlace en la respuesta tiene que haber salido TAL CUAL de una
// consulta (enlace_tienda). Un enlace inventado lleva a una página que no existe o
// a otra pieza. Devuelve el primero que no salió de las consultas, o null.
const URL_RE = /\bhttps?:\/\/[^\s<>()"']+|\bwww\.[^\s<>()"']+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|do|dev|net|org|me)(?:\.do)?\/[^\s<>()"']*/gi;
const normalUrl = (u) => String(u || '').toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[.,;:!?¿¡)]+$/, '');
export function enlaceInventado(borrador, herramientas) {
  const enRespuesta = String(borrador || '').match(URL_RE) || [];
  if (!enRespuesta.length) return null;
  const validos = new Set();
  for (const h of Array.isArray(herramientas) ? herramientas : []) {
    if (!h || h.error) continue;
    for (const u of JSON.stringify(h).match(URL_RE) || []) validos.add(normalUrl(u));
  }
  return enRespuesta.find((u) => !validos.has(normalUrl(u))) || null;
}
