// Luna 2.9.1 — diccionario comercial dominicano (base) y conceptos de pieza.
//
// Dos cosas distintas, a propósito:
//  1. ENTRADAS: cómo escribe la gente (errores, audio, nombres de la calle) y
//     a qué se refiere, con su confianza. Las AMBIGUAS no se reemplazan: se
//     anotan como «posible» y el buscador prueba las alternativas sin darlas
//     por ciertas. La empresa puede agregar, corregir o desactivar entradas
//     (tabla luna_diccionario, sql/luna_291_292.sql): las suyas pesan más.
//  2. CONCEPTOS: qué pieza es y cómo la nombra el CATÁLOGO real (los términos
//     de búsqueda salieron de contar palabras en las descripciones de Morla el
//     18/12/2026, sin copiar productos). «nucleo» es cómo empieza la
//     descripción de esa pieza: con eso se distingue CARETA de CABLE DE…
//
// Ninguna entrada nombra una moto concreta como regla: las motos salen de las
// marcas y modelos que la empresa tiene registrados (moto.mjs).

import { simple, plano, singular } from './texto.mjs';

/**
 * ambito: 'texto' (corrección de escritura), 'pieza', 'posicion', 'lado',
 *         'marca', 'modelo'. confianza 0..1. ambiguo = no se reemplaza solo.
 */
export const DICCIONARIO_BASE = [
  // Marcas y modelos mal escritos (no decide qué moto es: solo corrige la palabra).
  { expresion: 'loncing', interpretacion: 'loncin', ambito: 'marca', tipo: 'correccion', confianza: 0.95 },
  { expresion: 'lonsin', interpretacion: 'loncin', ambito: 'marca', tipo: 'correccion', confianza: 0.9 },
  { expresion: 'loncink', interpretacion: 'loncin', ambito: 'marca', tipo: 'correccion', confianza: 0.9 },
  { expresion: 'baja', interpretacion: 'bajaj', ambito: 'marca', tipo: 'regional', confianza: 0.6, ambiguo: true, nota: '«baja» también es verbo; solo cuenta junto a un modelo' },
  { expresion: 'prus', interpretacion: 'pruss', ambito: 'modelo', tipo: 'correccion', confianza: 0.9 },
  { expresion: 'pru', interpretacion: 'pruss', ambito: 'modelo', tipo: 'alias', confianza: 0.75, nota: 'abreviatura; probable si va con la marca o los cc' },
  { expresion: 'plorer', interpretacion: 'x-plorer', ambito: 'modelo', tipo: 'alias', confianza: 0.7 },
  // Piezas.
  { expresion: 'guarda lodo', interpretacion: 'guardalodo', ambito: 'pieza', tipo: 'correccion', confianza: 0.95 },
  { expresion: 'guarda barro', interpretacion: 'guardalodo', ambito: 'pieza', tipo: 'regional', confianza: 0.9 },
  { expresion: 'guardabarro', interpretacion: 'guardalodo', ambito: 'pieza', tipo: 'regional', confianza: 0.9 },
  { expresion: 'guardafango', interpretacion: 'guardalodo', ambito: 'pieza', tipo: 'sinonimo', confianza: 0.9 },
  { expresion: 'swiche', interpretacion: 'switch', ambito: 'pieza', tipo: 'correccion', confianza: 0.9 },
  { expresion: 'suiche', interpretacion: 'switch', ambito: 'pieza', tipo: 'correccion', confianza: 0.9 },
  { expresion: 'suich', interpretacion: 'switch', ambito: 'pieza', tipo: 'correccion', confianza: 0.85 },
  { expresion: 'cloche', interpretacion: 'embrague', ambito: 'pieza', tipo: 'regional', confianza: 0.9, nota: 'el catálogo dice CLOCHE o CLUTCH' },
  { expresion: 'pitón', interpretacion: 'pistón', ambito: 'pieza', tipo: 'correccion', confianza: 0.7, ambiguo: true, nota: 'posible pistón (audio)' },
  { expresion: 'piton', interpretacion: 'pistón', ambito: 'pieza', tipo: 'correccion', confianza: 0.7, ambiguo: true, nota: 'posible pistón (audio)' },
  { expresion: 'calibre', interpretacion: 'caliper', ambito: 'pieza', tipo: 'regional', confianza: 0.7, ambiguo: true, nota: 'posible caliper; también puede ser una medida' },
  { expresion: 'manecilla', interpretacion: 'manesilla', ambito: 'pieza', tipo: 'correccion', confianza: 0.9 },
  { expresion: 'manillilla', interpretacion: 'manesilla', ambito: 'pieza', tipo: 'regional', confianza: 0.85 },
  { expresion: 'seyo', interpretacion: 'sello', ambito: 'pieza', tipo: 'correccion', confianza: 0.7, ambiguo: true, nota: 'posible sello' },
  { expresion: 'anilla', interpretacion: 'anillo de pistón', ambito: 'pieza', tipo: 'regional', confianza: 0.7, ambiguo: true, nota: 'según contexto (motor) son las anillas del pistón' },
  { expresion: 'millero', interpretacion: 'velocímetro / tablero', ambito: 'pieza', tipo: 'regional', confianza: 0.75, ambiguo: true, nota: 'no confundir con el cable del millero' },
  { expresion: 'mica', interpretacion: 'lente / cubierta / conjunto', ambito: 'pieza', tipo: 'regional', confianza: 0.6, ambiguo: true, nota: 'según contexto: solo la mica o el direccional completo' },
  { expresion: 'foco', interpretacion: 'bombillo / farol', ambito: 'pieza', tipo: 'regional', confianza: 0.6, ambiguo: true },
  { expresion: 'direccional', interpretacion: 'indicador de giro', ambito: 'pieza', tipo: 'sinonimo', confianza: 0.9 },
  { expresion: 'careta', interpretacion: 'cubierta / porta farol', ambito: 'pieza', tipo: 'regional', confianza: 0.8, ambiguo: true },
  { expresion: 'palanca de freno', interpretacion: 'pedal / manesilla', ambito: 'pieza', tipo: 'regional', confianza: 0.5, ambiguo: true, nota: 'distinguir pedal (pie) y manesilla (mano)' },
  { expresion: 'resbalon', interpretacion: 'deslizador de cadena', ambito: 'pieza', tipo: 'regional', confianza: 0.5, ambiguo: true, nota: 'sin confirmar: el catálogo no usa la palabra' },
  { expresion: 'cabezal', interpretacion: 'culata', ambito: 'pieza', tipo: 'sinonimo', confianza: 0.85 },
  // Cilindraje dicho en palabras (audio).
  { expresion: 'cien', interpretacion: '100', ambito: 'texto', tipo: 'regional', confianza: 0.9 },
  { expresion: 'ciento diez', interpretacion: '110', ambito: 'texto', tipo: 'regional', confianza: 0.9 },
  { expresion: 'ciento veinticinco', interpretacion: '125', ambito: 'texto', tipo: 'regional', confianza: 0.9 },
  { expresion: 'ciento cincuenta', interpretacion: '150', ambito: 'texto', tipo: 'regional', confianza: 0.9 },
  { expresion: 'doscientos', interpretacion: '200', ambito: 'texto', tipo: 'regional', confianza: 0.9 },
  { expresion: 'doscientos cincuenta', interpretacion: '250', ambito: 'texto', tipo: 'regional', confianza: 0.9 },
  { expresion: 'trescientos', interpretacion: '300', ambito: 'texto', tipo: 'regional', confianza: 0.9 },
  // Posición y lado.
  { expresion: 'alante', interpretacion: 'delantero', ambito: 'posicion', tipo: 'regional', confianza: 0.95 },
  { expresion: 'adelante', interpretacion: 'delantero', ambito: 'posicion', tipo: 'sinonimo', confianza: 0.95 },
  { expresion: 'de atras', interpretacion: 'trasero', ambito: 'posicion', tipo: 'regional', confianza: 0.95 },
  { expresion: 'de la derecha', interpretacion: 'derecho', ambito: 'lado', tipo: 'regional', confianza: 0.95 },
  { expresion: 'de la izquierda', interpretacion: 'izquierdo', ambito: 'lado', tipo: 'regional', confianza: 0.95 },
].map((e, i) => ({ id: 'base-' + (i + 1), fuente: 'base', estado: 'aprobada', ambiguo: false, ...e }));

// Correcciones de escritura que se aplican al texto antes de leerlo (solo las
// no ambiguas y de confianza alta; las demás quedan como anotación).
const UMBRAL_REEMPLAZO = 0.85;

/**
 * Une el diccionario base con el de la empresa (aprobado y activo). Las de la
 * empresa ganan cuando dicen otra cosa de la misma expresión y ámbito.
 */
export function unirDiccionario(empresa = []) {
  const clave = (e) => plano(e.expresion) + '|' + e.ambito;
  const mapa = new Map(DICCIONARIO_BASE.map((e) => [clave(e), e]));
  for (const e of empresa || []) {
    if (!e || e.estado !== 'aprobada' || e.activo === false) continue;
    mapa.set(clave(e), { fuente: 'empresa', ambiguo: false, confianza: 0.9, ...e });
  }
  return [...mapa.values()];
}

/**
 * Aplica las correcciones seguras. Devuelve el texto normalizado y la traza
 * (de → a, confianza, si se reemplazó o solo se anotó).
 */
export function normalizar(texto, diccionario = DICCIONARIO_BASE) {
  // Se conservan las comas (separan piezas en una lista); lo demás, como plano().
  let t = ' ' + simple(texto).replace(/[,.;:]+/g, ' , ').replace(/[^a-z0-9, ]+/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
  const traza = [];
  const orden = [...diccionario].sort((a, b) => plano(b.expresion).length - plano(a.expresion).length);
  for (const e of orden) {
    const exp = plano(e.expresion);
    if (!exp) continue;
    const re = new RegExp(' ' + exp.replace(/ /g, ' +') + '(?= )', 'g');
    if (!re.test(t)) continue;
    const reemplaza = !e.ambiguo && e.confianza >= UMBRAL_REEMPLAZO && ['texto', 'marca', 'modelo', 'pieza'].includes(e.ambito)
      && !CONSERVAR.has(exp);
    traza.push({ de: e.expresion, a: e.interpretacion, ambito: e.ambito, confianza: e.confianza,
      ambiguo: !!e.ambiguo, aplicado: reemplaza, fuente: e.fuente, nota: e.nota || null });
    if (reemplaza) t = t.replace(re, ' ' + plano(e.interpretacion));
  }
  return { texto: t.trim(), traza };
}
// Palabras que se anotan pero se dejan tal cual porque el concepto ya las entiende
// («cloche» es como lo escribe el catálogo; «direccional» ya es el término).
const CONSERVAR = new Set(['cloche', 'direccional', 'manecilla', 'guardafango']);

// ── Conceptos de pieza ────────────────────────────────────────────────────
// patron: cómo lo dice el cliente (sobre texto plano). nucleo: cómo empieza la
// descripción en el catálogo. buscar: términos para el buscador, en orden.
// lados/posicion/color: si esa pieza suele venir por lado, posición o color.
// generico: palabra que casi siempre va con complemento («junta de culata»).
const C = (k, nombre, patron, nucleo, buscar, extra = {}) => ({ k, nombre, patron, nucleo, buscar, ...extra });
export const CONCEPTOS = [
  C('guardalodo', 'guardalodo', /\bguardalodos?\b|\bguardafangos?\b/, ['guardalodo', 'guardafango'], ['guardalodo', 'guardafango'], { posicion: true, color: true }),
  C('careta', 'careta', /\bcaretas?\b|\bporta ?farol(?:es)?\b/, ['careta', 'porta farol', 'portafarol'], ['careta', 'porta farol'], { color: true }),
  C('direccional', 'direccional', /\b(?:farol(?:es)? )?direccional(?:es)?\b|\bintermitentes?\b/, ['farol direccional', 'direccional'], ['direccional'], { posicion: true, lados: true }),
  C('mica', 'mica', /\bmicas?\b/, ['mica', 'micas', 'jgo micas'], ['mica', 'direccional'], { posicion: true, lados: true, variantes: { direccional: 'Se encontró el direccional completo; confirmar si necesita solo la mica' } }),
  C('stop', 'stop', /\b(?:farol (?:de )?)?stop\b|\bluz (?:de )?(?:freno|stop)\b/, ['farol de stop', 'stop', 'luz stop'], ['stop']),
  C('farol', 'farol', /\bfarol(?:es)?\b|\bfaro\b|\bluz delantera\b/, ['farol'], ['farol'], { posicion: true }),
  C('bombillo', 'bombillo', /\bbombillos?\b|\bfocos?\b/, ['bombillo'], ['bombillo'], { ambiguo: 'foco puede ser el bombillo o el farol' }),
  C('espejo', 'espejo', /\bespejos?\b|\bretrovisor(?:es)?\b/, ['espejo', 'espejos'], ['espejo'], { lados: true }),
  C('pedal_freno', 'pedal de freno', /\bpedal(?:es)?(?: (?:del?|el))?(?: l[oa]s?)?(?: dos)? frenos?\b|\bpalanca (?:de |del )?freno (?:de )?(?:atras|trasero)\b|\bpedal (?:de )?(?:atras|trasero)\b/, ['pedal de freno', 'pedal freno', 'palanca de freno', 'pedal trasero'], ['pedal freno', 'pedal', 'palanca freno'], { posicion: true }),
  C('pedal_encendido', 'pedal de encendido', /\bpedal (?:de )?(?:encendido|arranque|cran)\b|\bcran\b/, ['pedal encendido', 'pedal de encendido', 'pedal arranque', 'pedal de arranque', 'cran'], ['pedal encendido', 'cran']),
  C('pedal_cambio', 'pedal de cambio', /\bpedal (?:de )?cambios?\b|\bpalanca (?:de )?cambios?\b/, ['pedal de cambio', 'pedal cambio', 'palanca de cambio'], ['pedal cambio', 'palanca cambio']),
  C('palanca_freno', 'palanca de freno', /\bpalanca (?:de |del )?freno\b/, ['palanca de freno'], ['palanca freno'], { ambiguo: 'distinguir pedal (trasero) y manesilla (delantera)' }),
  C('manesilla', 'manesilla', /\bm[ae]n[ei](?:c|s|ll)?ill?as?\b|\bmaniguetas?\b/, ['manesilla', 'manecilla'], ['manecilla', 'manesilla'], { lados: true }),
  C('millero', 'millero', /\bmilleros?\b|\bvelocimetros?\b|\btablero\b/, ['millero', 'velocimetro', 'tablero'], ['millero']),
  C('protector', 'protector', /\bprotector(?:es)?\b/, ['protector'], ['protector'], { lados: true, generico: true }),
  C('franja', 'franjas', /\bfranjas?\b|\bcalcomanias?\b|\bstickers?\b/, ['franja', 'calcomania', 'set calcomania', 'sticker'], ['franja', 'calcomania']),
  C('piston', 'pistón', /\bpiston(?:es)?\b|\bpiton(?:es)?\b/, ['piston'], ['piston'], { medida: true }),
  C('anilla', 'anillas', /\banillas?\b|\banillos? de piston\b/, ['anilla', 'anillas', 'juego de anillas'], ['anilla'], { medida: true }),
  C('junta', 'junta', /\bjuntas?\b|\bempaquetaduras?\b|\bempaques?\b/, ['junta', 'juntas', 'empaquetadura'], ['junta'], { generico: true }),
  C('sello', 'sello', /\bsellos?\b|\bseyos?\b|\bretenedor(?:es)?\b/, ['sello', 'retenedor'], ['sello', 'retenedor'], { generico: true }),
  C('valvula', 'válvula', /\bvalvulas?\b/, ['valvula'], ['valvula']),
  C('tensor', 'tensor', /\btensor(?:es)?\b/, ['tensor'], ['tensor'], { generico: true }),
  C('cadenita', 'cadenita', /\bcadenitas?\b|\bcadena de (?:tiempo|distribucion)\b/, ['cadenita'], ['cadenita']),
  C('cadena', 'cadena', /\bcadenas?\b/, ['cadena'], ['cadena']),
  C('volanta', 'volanta', /\bvolantas?\b/, ['volanta'], ['volanta']),
  C('tapa', 'tapa', /\btapas?\b/, ['tapa'], ['tapa'], { generico: true }),
  C('tanque', 'tanque', /\btanques?\b(?! de (?:agua|gas))/, ['tanque', 'kit tanque'], ['tanque'], { color: true }),
  C('aleta', 'aleta', /\baletas?\b/, ['aleta', 'cover tanque', 'tapa lateral'], ['aleta', 'cover', 'plastico'], { lados: true, color: true }),
  C('caliper', 'caliper', /\bcalipers?\b|\bmordazas?\b|\bcalibres?\b(?! \d)/, ['caliper'], ['caliper'], { posicion: true, color: true }),
  C('switch', 'switch', /\bswitch(?:es)?\b|\binterruptor(?:es)?\b/, ['switch', 'swiche', 'suiche'], ['switch', 'swiche'], { generico: true }),
  C('culata', 'culata', /\bculatas?\b/, ['culata'], ['culata']),
  C('deslizador', 'deslizador de cadena', /\bdeslizador(?:es)?\b|\bresbalon(?:es)?\b/, ['deslizador'], ['deslizador'], { ambiguo: '«resbalón» no está confirmado como deslizador' }),
  C('bateria', 'batería', /\bbaterias?\b/, ['bateria'], ['bateria']),
  C('embrague', 'cloche', /\bcloches?\b|\bclutch\b|\bembragues?\b/, ['cloche', 'clutch', 'embrague', 'centro cloche', 'disco clutch', 'disco cloche'], ['cloche', 'clutch'], { generico: true }),
  C('cable', 'cable', /\bcables?\b|\bguayas?\b/, ['cable'], ['cable'], { generico: true }),
  C('base', 'base', /\bbases?\b/, ['base'], ['base'], { generico: true }),
  C('bomba', 'bomba', /\bbombas?\b/, ['bomba'], ['bomba'], { generico: true }),
  C('manguera', 'manguera', /\bmangueras?\b/, ['manguera'], ['manguera']),
  C('kit', 'kit', /\bkits?\b/, ['kit'], ['kit'], { generico: true }),
  C('goma', 'goma', /\bgomas?\b|\bllantas?\b|\bneumaticos?\b/, ['goma'], ['goma'], { medida: true }),
  C('aro', 'aro', /\baros?\b|\brines?\b/, ['aro'], ['aro']),
  C('rayo', 'rayos', /\brayos?\b/, ['rayo', 'rayos'], ['rayo'], { color: true }),
  C('asiento', 'asiento', /\basientos?\b/, ['asiento'], ['asiento'], { color: true }),
  C('estribo', 'estribo', /\bestribos?\b/, ['estribo'], ['estribo'], { color: true, lados: true }),
  C('parrilla', 'parrilla', /\bparrillas?\b/, ['parrilla'], ['parrilla']),
  C('banda', 'banda de freno', /\bbandas?(?: de freno)?\b/, ['banda'], ['banda'], { posicion: true }),
  C('disco', 'disco', /\bdiscos?(?: de freno)?\b/, ['disco'], ['disco'], { posicion: true }),
  C('bujia', 'bujía', /\bbujias?\b/, ['bujia'], ['bujia']),
  C('filtro', 'filtro', /\bfiltros?\b/, ['filtro'], ['filtro'], { generico: true }),
  C('carburador', 'carburador', /\bcarburador(?:es)?\b/, ['carburador'], ['carburador']),
  C('bobina', 'bobina', /\bbobinas?\b/, ['bobina'], ['bobina']),
  C('cdi', 'CDI', /\bcdi\b/, ['cdi'], ['cdi']),
  C('arranque', 'motor de arranque', /\bmotor de arranque\b|\barranque\b/, ['motor de arranque', 'arranque'], ['arranque']),
  C('pinon', 'piñón', /\bpinon(?:es)?\b/, ['pinon'], ['pinon']),
  C('mofle', 'mofle', /\bmofles?\b|\bmufflers?\b|\bescapes?\b|\bsilenciador(?:es)?\b/, ['mofle', 'escape', 'muffler', 'silenciador'], ['mofle', 'escape']),
  C('colita', 'colita', /\bcolitas?\b/, ['colita'], ['colita'], { color: true }),
  C('plastico', 'plásticos', /\bplasticos?\b|\bkit plastico\b/, ['plastico', 'kit plastico'], ['plastico'], { color: true }),
  C('biela', 'biela', /\bbielas?\b/, ['biela'], ['biela']),
  C('abrazadera', 'abrazadera', /\babrazaderas?\b/, ['abrazadera'], ['abrazadera']),
  C('cover', 'cover', /\bcovers?\b/, ['cover'], ['cover'], { generico: true }),
  C('defensa', 'defensa', /\bdefensas?\b/, ['defensa'], ['defensa']),
  C('codigo', 'artículo', /(?!x)x/, [], ['']),
  C('botella', 'botella', /\bbotellas?\b/, ['botella'], ['botella'], { posicion: true }),
];

// Encabezados que no son la pieza (se saltan para leer qué es la descripción).
const PREFIJOS_CONJUNTO = new Set(['kit', 'juego', 'jgo', 'set']);

/** El concepto de una descripción del catálogo: el núcleo más largo con que empieza. */
export function conceptoDeDescripcion(descripcion) {
  const ws = (plano(descripcion).match(/[a-z0-9]+/g) || []);
  let i = 0;
  const conjunto = PREFIJOS_CONJUNTO.has(ws[0]);
  if (conjunto) i = ws[1] === 'de' ? 2 : 1;
  const inicio = ws.slice(i).map(singular).join(' ');
  let mejor = null;
  for (const c of CONCEPTOS) {
    for (const n of c.nucleo) {
      const nn = plano(n).split(' ').map(singular).join(' ');
      if ((inicio + ' ').startsWith(nn + ' ') && (!mejor || nn.length > mejor.largo)) mejor = { k: c.k, largo: nn.length };
    }
  }
  // Un «KIT …» sin más núcleo es el kit.
  if (!mejor && conjunto) return { k: 'kit', conjunto: true, cabeza: ws[0] };
  return { k: mejor?.k || null, conjunto, cabeza: ws[i] || null };
}

// Palabras que el cliente dijo de forma dudosa (se anota «posible»).
// Las de confianza baja se aclaran ANTES de dar precios.
export const DUDOSAS_ACLARAR = new Set(['resbalon']);
export const DUDOSAS = { piton: 'pistón', pitones: 'pistón', seyo: 'sello', seyos: 'sello', calibre: 'caliper', calibres: 'caliper', resbalon: 'deslizador de cadena' };

export const conceptoPorClave = (k) => CONCEPTOS.find((c) => c.k === k) || null;
export { simple };
