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
  // 3.1.2-B §3.4/§7: cómo escriben «Stryker» (TVS). Corrige la PALABRA al modelo registrado; no decide la versión ni los cc.
  { expresion: 'striquer', interpretacion: 'stryker', ambito: 'modelo', tipo: 'correccion', confianza: 0.85 },
  { expresion: 'straiker', interpretacion: 'stryker', ambito: 'modelo', tipo: 'correccion', confianza: 0.85 },
  { expresion: 'strayker', interpretacion: 'stryker', ambito: 'modelo', tipo: 'correccion', confianza: 0.85 },
  { expresion: 'estraiker', interpretacion: 'stryker', ambito: 'modelo', tipo: 'correccion', confianza: 0.85 },
  { expresion: 'estryker', interpretacion: 'stryker', ambito: 'modelo', tipo: 'correccion', confianza: 0.85 },
  { expresion: 'plorer', interpretacion: 'x-plorer', ambito: 'modelo', tipo: 'alias', confianza: 0.7 },
  // 3.2.2: cómo escriben «TVS» (caso real 98d93: «motor tvs»; «teves», «tevese»). Solo la marca: no decide el modelo.
  { expresion: 'teves', interpretacion: 'tvs', ambito: 'marca', tipo: 'correccion', confianza: 0.85 },
  { expresion: 'tevese', interpretacion: 'tvs', ambito: 'marca', tipo: 'correccion', confianza: 0.8 },
  { expresion: 'tevé', interpretacion: 'tvs', ambito: 'marca', tipo: 'correccion', confianza: 0.6, ambiguo: true, nota: 'solo junto a cc o modelo' },
  // Piezas.
  { expresion: 'guarda lodo', interpretacion: 'guardalodo', ambito: 'pieza', tipo: 'correccion', confianza: 0.95 },
  { expresion: 'guarda barro', interpretacion: 'guardalodo', ambito: 'pieza', tipo: 'regional', confianza: 0.9 },
  { expresion: 'guardabarro', interpretacion: 'guardalodo', ambito: 'pieza', tipo: 'regional', confianza: 0.9 },
  { expresion: 'guardafango', interpretacion: 'guardalodo', ambito: 'pieza', tipo: 'sinonimo', confianza: 0.9 },
  { expresion: 'swiche', interpretacion: 'switch', ambito: 'pieza', tipo: 'correccion', confianza: 0.9 },
  { expresion: 'suiche', interpretacion: 'switch', ambito: 'pieza', tipo: 'correccion', confianza: 0.9 },
  { expresion: 'suich', interpretacion: 'switch', ambito: 'pieza', tipo: 'correccion', confianza: 0.85 },
  // 3.1.2-B §3.4: formas de escribir el clutch que se vieron en clientes reales («cloch», «clotch», «embriague»).
  { expresion: 'cloch', interpretacion: 'cloche', ambito: 'pieza', tipo: 'correccion', confianza: 0.9 },
  { expresion: 'clotch', interpretacion: 'clutch', ambito: 'pieza', tipo: 'correccion', confianza: 0.9 },
  { expresion: 'cloutch', interpretacion: 'clutch', ambito: 'pieza', tipo: 'correccion', confianza: 0.9 },
  { expresion: 'cluch', interpretacion: 'clutch', ambito: 'pieza', tipo: 'correccion', confianza: 0.9 },
  { expresion: 'embriague', interpretacion: 'embrague', ambito: 'pieza', tipo: 'correccion', confianza: 0.9 },
  { expresion: 'embrage', interpretacion: 'embrague', ambito: 'pieza', tipo: 'correccion', confianza: 0.9 },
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
  { expresion: 'balinera', interpretacion: 'caja de bola', ambito: 'pieza', tipo: 'regional', confianza: 0.9 },
  { expresion: 'caja de bola', interpretacion: 'rodamiento', ambito: 'pieza', tipo: 'regional', confianza: 0.9 },
  { expresion: 'zapata', interpretacion: 'banda de freno', ambito: 'pieza', tipo: 'sinonimo', confianza: 0.85 },
  { expresion: 'tacometro', interpretacion: 'tacómetro (revoluciones; NO es el millero)', ambito: 'pieza', tipo: 'sinonimo', confianza: 0.6, ambiguo: true },
  { expresion: 'tablero', interpretacion: 'millero / tablero', ambito: 'pieza', tipo: 'regional', confianza: 0.7, ambiguo: true },
  { expresion: 'swichert', interpretacion: 'switch', ambito: 'pieza', tipo: 'correccion', confianza: 0.9, nota: 'así lo escribe el catálogo' },
  { expresion: 'retenedora', interpretacion: 'retenedor (sello)', ambito: 'pieza', tipo: 'regional', confianza: 0.9 },
  { expresion: 'pateo', interpretacion: 'pedal de encendido', ambito: 'pieza', tipo: 'regional', confianza: 0.9 },
  { expresion: 'selenio', interpretacion: 'regulador rectificador', ambito: 'pieza', tipo: 'regional', confianza: 0.8, ambiguo: true },
  { expresion: 'coil', interpretacion: 'bobina de encendido', ambito: 'pieza', tipo: 'sinonimo', confianza: 0.85 },
  { expresion: 'campo', interpretacion: 'campo de bobina (estator)', ambito: 'pieza', tipo: 'regional', confianza: 0.7, ambiguo: true },
  { expresion: 'spring', interpretacion: 'resorte', ambito: 'pieza', tipo: 'sinonimo', confianza: 0.9 },
  { expresion: 'estandar', interpretacion: 'STD (medida)', ambito: 'texto', tipo: 'correccion', confianza: 0.95, ambiguo: true, nota: 'es una MEDIDA, nunca una marca' },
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
    // Alias que solo completa la palabra («stryker» → «stryker 125»): no se aplica si el resto ya está escrito.
    const interp = plano(e.interpretacion), resto = interp.startsWith(exp + ' ') ? interp.slice(exp.length + 1) : null;
    const re = new RegExp(' ' + exp.replace(/ /g, ' +') + '(?= )' + (resto ? '(?! +' + resto.replace(/ /g, ' +') + '(?: |$))' : ''), 'g');
    if (!re.test(t)) continue;
    const reemplaza = !e.ambiguo && e.confianza >= UMBRAL_REEMPLAZO && ['texto', 'marca', 'modelo', 'pieza'].includes(e.ambito)
      && !CONSERVAR.has(exp);
    traza.push({ de: e.expresion, a: e.interpretacion, ambito: e.ambito, confianza: e.confianza,
      ambiguo: !!e.ambiguo, aplicado: reemplaza, fuente: e.fuente, nota: e.nota || null, conocimiento_id: e.conocimiento_id || null });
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
// familia: el catálogo usa varios nombres para la misma familia (CLOCHE / CLUTCH) y bajo cada uno puede
// haber la pieza sola o el conjunto completo: se consultan TODOS los nombres aunque el primero ya tenga existencia.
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
  C('pedal_freno', 'pedal de freno', /\bpedal(?:es)?(?: (?:del?|el))?(?: l[oa]s?)?(?: dos)? frenos?\b|\bpalanca (?:de |del )?freno (?:de )?(?:atras|trasero)\b|\bpedal (?:de )?(?:atras|trasero)\b|\bpatas? (?:de |del )?frenos?\b/, ['pedal de freno', 'pedal freno', 'palanca de freno', 'pedal trasero'], ['pedal freno', 'pedal', 'palanca freno'], { posicion: true }),
  C('pedal_encendido', 'pateo', /\bpedal (?:de )?(?:encendido|arranque|cran)\b|\bcran\b|\bpateos?\b|\bpatada\b/, ['pateo', 'pedal encendido', 'pedal de encendido', 'pedal arranque', 'pedal de arranque', 'cran'], ['pateo', 'pedal encendido']),
  C('pedal_cambio', 'pedal de cambio', /\bpedal (?:de |del )?cambios?\b|\bpalanca (?:de |del )?cambios?\b/, ['pedal de cambio', 'pedal cambio', 'palanca de cambio'], ['pedal cambio', 'palanca cambio']),
  C('palanca_freno', 'palanca de freno', /\bpalanca (?:de |del )?freno\b/, ['palanca de freno'], ['palanca freno'], { ambiguo: 'distinguir pedal (trasero) y manesilla (delantera)' }),
  C('manesilla', 'manesilla', /\bm[ae]n[ei](?:c|s|ll)?ill?as?\b|\bmaniguetas?\b|\bmanetas?\b/, ['manesilla', 'manecilla'], ['manecilla', 'manesilla'], { lados: true }),
  C('millero', 'millero', /\bmilleros?\b|\bvelocimetros?\b|\btablero\b|\bcuenta ?kilometros?\b/, ['millero', 'velocimetro', 'tablero', 'cuentakilometro'], ['millero']),
  C('tacometro', 'tacómetro', /\btacometros?\b|\brevoluciones\b/, ['tacometro'], ['tacometro']),
  C('protector', 'protector', /\bprotector(?:es)?\b/, ['protector'], ['protector'], { lados: true, generico: true }),
  C('franja', 'franjas', /\bfranjas?\b|\bcalcomanias?\b|\bstickers?\b/, ['franja', 'calcomania', 'set calcomania', 'sticker'], ['franja', 'calcomania']),
  C('piston', 'pistón', /\bpiston(?:es)?\b|\bpiton(?:es)?\b/, ['piston'], ['piston'], { medida: true }),
  C('anilla', 'anillas', /\banillas?\b|\banillos? de piston\b/, ['anilla', 'anillas', 'juego de anillas'], ['anilla'], { medida: true }),
  C('junta', 'junta', /\bjuntas?\b|\bempaquetaduras?\b|\bempaques?\b/, ['junta', 'juntas', 'empaquetadura'], ['junta'], { generico: true }),
  C('sello', 'sello', /\bsellos?\b|\bseyos?\b|\bretenedor(?:es|as?)?\b/, ['sello', 'retenedor', 'retenedora'], ['sello', 'retenedora', 'retenedor'], { generico: true }),
  C('valvula', 'válvula', /\bvalvulas?\b/, ['valvula'], ['valvula']),
  C('tensor', 'tensor', /\btensor(?:es)?\b/, ['tensor'], ['tensor'], { generico: true }),
  C('cadenita', 'cadenita', /\bcadenitas?\b|\bcadena de (?:tiempo|distribucion)\b/, ['cadenita'], ['cadenita']),
  C('cadena', 'cadena', /\bcadenas?\b/, ['cadena'], ['cadena']),
  C('volanta', 'volanta', /\bvolantas?\b/, ['volanta'], ['volanta']),
  // 3.1.2-B (N6): «tapa lateral» caía en «tapa» (genérica) y no se buscaba nada; el catálogo dice TAPA LATERAL / JGO TAPAS LATERALES.
  C('tapa_lateral', 'tapa lateral', /\btapas? laterale?s?\b/, ['tapa lateral', 'tapas laterales', 'jgo tapas laterales', 'cover tapa lateral', 'cover tapas lateral'], ['tapa lateral', 'tapas laterales'], { lados: true, color: true }),
  C('tapa', 'tapa', /\btapas?\b/, ['tapa'], ['tapa'], { generico: true }),
  // 3.2.3: el tanque de ACEITE (pote 2T) es otra pieza: no cuenta como el tanque de combustible (visto en Morla: «TANQUE POTE ACEITE AX100»).
  C('tanque_aceite', 'tanque de aceite', /\b(?:tanques?|potes?|depositos?) (?:de )?aceite\b/, ['tanque pote aceite', 'tanque aceite', 'tanque de aceite', 'pote tanque aceite', 'pote aceite', 'pote de aceite'], ['tanque aceite', 'pote aceite']),
  C('tanque', 'tanque', /\btanques?\b(?! de (?:agua|gas\b|aceite)| (?:pote )?aceite)|\bdepositos? de (?:combustible|gasolina)\b/, ['tanque', 'kit tanque', 'tanque gasolina', 'tanque de gasolina', 'tanque combustible', 'deposito combustible'], ['tanque', 'tanque gasolina'], { color: true }),
  C('aleta', 'aleta', /\baletas?\b/, ['aleta', 'cover tanque', 'tapa lateral'], ['aleta', 'cover', 'plastico'], { lados: true, color: true }),
  C('caliper', 'caliper', /\bcalipers?\b|\bmordazas?\b|\bcalibres?\b(?! \d)/, ['caliper'], ['caliper'], { posicion: true, color: true }),
  C('switch', 'switch', /\bswitch(?:es)?\b|\bswichert\b|\bswicht\b|\binterruptor(?:es)?\b/, ['switch', 'swiche', 'suiche', 'swichert', 'swicht'], ['switch', 'swichert', 'swiche'], { generico: true, lados: true }),
  C('culata', 'culata', /\bculatas?\b/, ['culata'], ['culata']),
  C('deslizador', 'deslizador de cadena', /\bdeslizador(?:es)?\b|\bresbalon(?:es)?\b/, ['deslizador'], ['deslizador'], { ambiguo: '«resbalón» no está confirmado como deslizador' }),
  C('bateria', 'batería', /\bbaterias?\b/, ['bateria'], ['bateria']),
  // 3.1.2 (N19): los discos de fricción del clutch son otra pieza; no la familia centro/conjunto del embrague.
  C('disco_clutch', 'disco de cloche', /\bdiscos? (?:de |del )?(?:clutch|cloche|embrague)\b/, ['disco clutch', 'disco cloche', 'discos clutch', 'disco embrague'], ['disco clutch', 'disco cloche']),
  C('embrague', 'cloche', /\bcloches?\b|\bclutch\b|\bembragues?\b/, ['cloche', 'clutch', 'embrague', 'centro cloche', 'centro clutch', 'centro embrague', 'disco clutch', 'disco cloche'], ['cloche', 'clutch'], { generico: true, familia: true }),
  C('cable', 'cable', /\bcables?\b|\bguayas?\b/, ['cable'], ['cable'], { generico: true }),
  C('base', 'base', /\bbases?\b/, ['base'], ['base'], { generico: true }),
  C('bomba', 'bomba', /\bbombas?\b/, ['bomba'], ['bomba'], { generico: true }),
  C('manguera', 'manguera', /\bmangueras?\b/, ['manguera'], ['manguera']),
  C('kit', 'kit', /\bkits?\b/, ['kit'], ['kit'], { generico: true }),
  C('goma', 'goma', /\bgom(?:a|ita|illa)s?\b|\bllant(?:a|ica|ita)s?\b|\bneumaticos?\b/, ['goma'], ['goma'], { medida: true }),
  C('aro', 'aro', /\baros?\b|\brines?\b/, ['aro'], ['aro']),
  C('rayo', 'rayos', /\brayos?\b/, ['rayo', 'rayos'], ['rayo'], { color: true }),
  C('asiento', 'asiento', /\basientos?\b/, ['asiento'], ['asiento'], { color: true }),
  C('estribo', 'estribo', /\bestribos?\b/, ['estribo'], ['estribo'], { color: true, lados: true }),
  C('parrilla', 'parrilla', /\bparrillas?\b/, ['parrilla'], ['parrilla']),
  C('banda', 'banda de freno', /\bbandas?(?: de freno)?\b|\bzapatas?\b/, ['banda', 'zapata'], ['banda'], { posicion: true }),
  C('pastilla', 'pastillas de freno', /\bpastillas? (?:de |del )?frenos?\b|\bpastillas? (?:delanteras?|traseras?)\b|\bpastillas\b(?! (?:de |del )?(?:cdi|regulador|clutch|cloche))/, ['pastilla', 'pastillas de freno', 'banda disco', 'banda de disco', 'banda freno disco'], ['pastilla', 'banda freno disco', 'banda disco'], { posicion: true }),
  // 3.1.2-B (R12): Morla no usa la palabra «pastilla»: las registra como BANDA (DE) DISCO / BANDA FRENO DISCO. Antes se respondía «no aparece».
  C('disco', 'disco', /\bdiscos?(?! (?:de |del )?(?:clutch|cloche|embrague))(?: de freno)?\b/, ['disco'], ['disco'], { posicion: true }),
  C('bujia', 'bujía', /\bbujias?\b/, ['bujia'], ['bujia']),
  C('filtro', 'filtro', /\bfiltros?\b/, ['filtro'], ['filtro'], { generico: true }),
  // 3.2.5 (caso real «el conector del carburador tvs 125»): se leía como el CARBURADOR. Es la goma/acople entre el carburador y el motor. El
  // catálogo no usa «conector»: GOMA CARBURADOR y MANIFOR son CANDIDATOS de búsqueda (se ofrecen por confirmar), no equivalencias.
  C('conector_carburador', 'conector del carburador', /\b(?:conector(?:es)?|gom(?:a|ita)s?|acoples?) (?:de |del )?(?:l[oa]s? |el )?carburador(?:es)?\b/, ['goma carburador', 'goma de carburador', 'conector carburador', 'conector de carburador', 'acople carburador'],
    ['goma carburador', 'manifor', 'conector carburador', 'admision'], { explorarTodos: true, nombreDudoso: /\b(?:conector|acople)/, variantes: { manifold: 'el catálogo lo llama manifor (admisión): confirmar que es la pieza que busca' } }),
  C('carburador', 'carburador', /\bcarburador(?:es)?\b/, ['carburador'], ['carburador']),
  C('bobina', 'bobina', /\bbobinas?(?! de (?:luz|carga))\b|\bcoils?\b/, ['bobina', 'coil'], ['coil', 'bobina']),
  C('cdi', 'CDI', /\bcdi\b/, ['cdi'], ['cdi']),
  C('arranque', 'motor de arranque', /\bmotor de arranque\b|\bmarcha\b/, ['motor de arranque', 'arranque'], ['arranque']),
  C('pinon', 'piñón', /\bpinon(?:es)?\b/, ['pinon'], ['pinon']),
  C('catalina', 'catalina', /\bcatalinas?\b|\bsprockets?\b|\bcoronas?\b/, ['catalina'], ['catalina'], { posicion: true, medida: true }),
  C('mofle', 'mofle', /\bmofles?\b|\bmufflers?\b|\bescapes?\b|\bsilenciador(?:es)?\b/, ['mofle', 'escape', 'muffler', 'silenciador'], ['mofle', 'escape']),
  C('colita', 'colita', /\bcolitas?\b/, ['colita'], ['colita'], { color: true }),
  C('plastico', 'plásticos', /\bplasticos?\b|\bkit (?:de )?plasticos?\b/, ['plastico', 'kit plastico'], ['plastico'], { color: true }),
  C('biela', 'biela', /\bbielas?\b/, ['biela'], ['biela']),
  C('abrazadera', 'abrazadera', /\babrazaderas?\b/, ['abrazadera'], ['abrazadera']),
  C('cover', 'cover', /\bcovers?\b/, ['cover'], ['cover'], { generico: true }),
  C('defensa', 'defensa', /\bdefensas?\b/, ['defensa'], ['defensa']),
  // ── Familias frecuentes del inventario real de Morla (vocabulario.mjs, 18/12/2026) ──
  C('rodamiento', 'caja de bola', /\bcajas? (?:de )?bolas?\b|\bbalineras?\b|\brodamientos?\b|\bbearings?\b|\bbolineras?\b/, ['caja de bola', 'caja bola', 'caja de bolas', 'balinera', 'rodamiento', 'bearing'], ['caja bola', 'balinera', 'rodamiento']),
  C('caja_filtro', 'caja de filtro', /\bcaja (?:de(?:l)? )?filtro\b/, ['caja filtro', 'caja de filtro'], ['caja filtro']),
  C('tornillo', 'tornillo', /\btornillos?\b/, ['tornillo'], ['tornillo'], { generico: true }),
  C('tuerca', 'tuerca', /\btuercas?\b/, ['tuerca'], ['tuerca'], { generico: true }),
  C('arandela', 'arandela', /\barandelas?\b/, ['arandela'], ['arandela']),
  C('eje', 'eje', /\bejes?\b/, ['eje'], ['eje'], { generico: true, posicion: true }),
  C('tapon', 'tapón', /\btapon(?:es)?\b|\btapita\b/, ['tapon', 'tapita'], ['tapon'], { generico: true }),
  C('tubo', 'tubo', /\btubos?\b|\bcamaras?\b/, ['tubo'], ['tubo'], { medida: true }),
  C('resorte', 'resorte', /\bresortes?\b|\bsprings?\b|\bespring\b|\bmuelles?\b/, ['spring', 'resorte', 'muelle'], ['spring', 'resorte'], { generico: true }),
  C('amortiguador', 'amortiguador', /\bamortiguador(?:es)?\b|\bshocks?\b/, ['amortiguador'], ['amortiguador'], { posicion: true, color: true }),
  C('puno', 'puño', /\bpunos?\b|\bgrips?\b/, ['puno', 'puño'], ['puno'], { lados: true, color: true }),
  C('tambor', 'tambor', /\btambor(?:es)?\b/, ['tambor'], ['tambor'], { posicion: true }),
  C('barra', 'barra', /\bbarras?\b/, ['barra'], ['barra'], { generico: true }),
  C('rolo', 'rolos', /\brolos?\b/, ['rolo'], ['rolo']),
  C('selenio', 'selenio (regulador)', /\bselenios?\b|\bregulador(?:es)?(?: de voltaje)?\b|\brectificador(?:es)?\b/, ['selenio', 'regulador', 'rectificador'], ['selenio', 'regulador'], { ambiguo: 'regulador suele ser el selenio (rectificador); confirmar' }),
  C('casco', 'casco', /\bcascos?\b/, ['casco'], ['casco'], { color: true }),
  C('burro', 'burro', /\bburros?\b|\bpata de (?:parar|apoyo)\b|\bpatas? lateral\b/, ['burro'], ['burro']),
  C('correa', 'correa', /\bcorreas?\b/, ['correa'], ['correa']),
  C('taza', 'taza de timón', /\btazas?\b/, ['taza'], ['taza']),
  C('cilindro', 'cilindro', /\bcilindros?\b/, ['cilindro'], ['cilindro'], { medida: true }),
  C('timon', 'timón', /\btimon(?:es)?\b|\bmanubrios?\b|\bmanillar\b/, ['timon', 'manubrio'], ['timon'], { color: true }),
  C('mata_perro', 'mata perro', /\bmata ?perros?\b/, ['mata perro'], ['mata perro'], { lados: true, color: true }),
  C('varilla', 'varilla', /\bvarillas?\b/, ['varilla'], ['varilla'], { generico: true }),
  C('separador', 'separador', /\bseparador(?:es)?\b/, ['separador'], ['separador'], { generico: true }),
  C('campo', 'campo de bobina (estator)', /\bcampos?(?: de bobinas?)?\b|\bestator(?:es)?\b|\bbobina de luz\b|\bbobina de carga\b/, ['campo', 'campo de bobina', 'estator'], ['campo']),
  C('brazo', 'brazo', /\bbrazos?\b/, ['brazo'], ['brazo'], { generico: true }),
  C('ramal', 'ramal (arnés)', /\bramal(?:es)?\b|\barnes\b|\bcableado\b/, ['ramal'], ['ramal']),
  C('cola', 'cola', /\bcolas?\b(?! de)/, ['cola'], ['cola'], { color: true }),
  C('bocina', 'bocina', /\bbocinas?\b|\bpito\b|\bclaxon\b|\bchicharras?\b/, ['bocina'], ['bocina']),
  C('soporte', 'soporte', /\bsoportes?\b/, ['soporte'], ['soporte'], { generico: true }),
  // 3.2.2 — mecanismo de cambios (caso real 98d93 «la muera del selector de lo cambio»). Son piezas DISTINTAS: la muela
  // (gancho fresa), el selector, la horquilla de cambios, la estrella, el brazo y la fresa/tambor. No son sinónimos: la muela y el
  // selector se consultan juntos (el cliente suele llamar «muela del selector» a cualquiera de los dos) y se ofrecen como opciones
  // por confirmar, nunca como la misma pieza. La horquilla del TIMÓN es otra pieza (dirección), no de la transmisión.
  C('muela_cambio', 'muela del selector', /(?<!bombillos? |fusibles? )\bmue[lr]as? (?:(?:del?|de la|de los?|de l[ao]) )?(?:selector(?:a|es)?|cambios?|transmi[sc]ion|gancho(?: (?:de )?fresa)?|fresa)(?: (?:de |del )?(?:l[oa]s? )?cambios?)?\b|(?<!bombillos? |fusibles? )\bmuelas?\b(?! (?:de |del )?(?:clutch|cloche|embrague|grande|led))|\bgancho (?:de )?fresa\b/,
    ['muela', 'muela gancho fresa', 'gancho fresa', 'muela de cambio', 'muela de la transmision', 'muela del selector'], ['muela', 'selector'],
    { variantes: { selector_cambio: 'Apareció el selector completo: confirmar si necesita la muela sola o el selector' } }),
  C('selector_cambio', 'selector de cambio', /\bselector(?:es)? (?:(?:de |del )?(?:l[oa]s? )?cambios?)\b|\bselector(?:es)?\b/, ['selector', 'selector de cambio', 'selector cambio'], ['selector', 'muela'],
    { variantes: { muela_cambio: 'Apareció la muela del selector: confirmar si necesita la muela o el selector completo' } }),
  C('horquilla_cambio', 'horquilla de cambios', /\bh?orquillas? (?:(?:de |del )?(?:l[oa]s? )?(?:cambios?|selectoras?|transmi[sc]ion|caja))\b|\bh?orquillas?\b(?! (?:de |del )?(?:l[ao] )?(?:timon|direccion|delanteras?|suspension))/,
    ['horquilla', 'horquilla de cambio', 'horquilla cambio', 'horquilla selectora', 'tenedor de cambio'], ['horquilla cambio', 'horquilla'], { ambiguo: 'horquilla sola puede ser la de cambios o la del timón' }),
  C('horquilla_timon', 'horquilla del timón', /\bh?orquillas? (?:de |del )?(?:l[ao] )?(?:timon|direccion)\b|\btijeras? (?:del? )?timon\b/, ['horquilla del timon', 'horquilla timon', 'horquilla de timon'], ['horquilla timon']),
  C('estrella_selectora', 'estrella del selector', /\bestrellas? (?:del? )?selector(?:a)?(?: (?:de |del )?cambios?)?\b/, ['estrella selector', 'estrella selectora', 'estrella del selector'], ['estrella selector']),
  C('brazo_selector', 'brazo selector', /\bbrazos? (?:del? )?selector(?: (?:de |del )?cambios?)?\b/, ['brazo selector', 'brazo del selector'], ['brazo selector']),
  C('fresa_cambio', 'fresa de cambios', /\bfresa (?:de )?(?:l[oa]s? )?cambios?\b|\btambor (?:de |del )?(?:l[oa]s? )?cambios?\b/, ['fresa cambio', 'fresa de cambio', 'fresa de los cambios', 'fresa'], ['fresa cambio']),
  C('bendix', 'bendix', /\bbendi(?:x|s|ks|ce)\b/, ['bendix'], ['bendix']),
  C('relay', 'relay', /\brelays?\b|\breles?\b|\bpuerquito\b/, ['relay', 'rele'], ['relay']),
  C('candado', 'candado', /\bcandados?\b/, ['candado'], ['candado']),
  C('ciguenal', 'cigüeñal', /\bciguenal(?:es)?\b/, ['ciguenal'], ['ciguenal']),
  C('cubierta', 'cubierta', /\bcubiertas?\b/, ['cubierta'], ['cubierta'], { lados: true, color: true, posicion: true }),
  C('pesa', 'pesa', /\bpesas?\b/, ['pesa'], ['pesa'], { color: true }),
  C('campana', 'campana', /\bcampanas?\b/, ['campana'], ['campana'], { generico: true }),
  C('transmision', 'transmisión', /\btransmi(?:s|c)ion(?:es)?\b/, ['transmision', 'transmicion'], ['transmision', 'transmicion']),
  C('cachimbo', 'cachimbo', /\bcachimbos?\b|\bcapuchon(?:es)? de bujia\b/, ['cachimbo'], ['cachimbo']),
  C('forro', 'forro', /\bforros?\b/, ['forro'], ['forro'], { color: true, generico: true }),
  C('piano', 'piano (balancín)', /\bpianos?\b|\bbalancin(?:es)?\b/, ['piano'], ['piano']),
  C('catre', 'catre', /\bcatres?\b/, ['catre'], ['catre'], { color: true }),
  C('medidor', 'medidor', /\bmedidor(?:es)?\b|\bvarilla de aceite\b/, ['medidor'], ['medidor'], { generico: true }),
  C('taira', 'taira', /\btairas?\b|\bamarres?\b/, ['taira'], ['taira']),
  C('zocalo', 'zócalo', /\bzocalos?\b|\bsockets?\b/, ['zocalo'], ['zocalo']),
  C('chorizo', 'chorizo', /\bchorizos?\b/, ['chorizo'], ['chorizo'], { color: true }),
  C('pico', 'pico', /\bpicos?\b/, ['pico'], ['pico'], { color: true }),
  C('copa', 'copa', /\bcopas?\b/, ['copa'], ['copa'], { generico: true }),
  C('oreja', 'oreja', /\borejas?\b/, ['oreja'], ['oreja'], { generico: true }),
  C('manifold', 'manifold', /\bmanifor\b|\bmanifold\b|\bmultiple de admision\b/, ['manifor', 'manifold'], ['manifor']),
  C('fusible', 'fusible', /\bfusibles?\b/, ['fusible'], ['fusible']),
  C('flasher', 'flasher', /\bflash(?:er)?\b|\bintermitente electronico\b/, ['flash', 'flasher'], ['flash']),
  C('peter', 'peter (seguros de válvula)', /\bpeter\b/, ['peter'], ['peter']),
  C('ribete', 'ribete', /\bribetes?\b/, ['ribete'], ['ribete'], { color: true }),
  C('falda', 'falda', /\bfaldas?\b/, ['falda'], ['falda'], { lados: true, color: true }),
  C('visera', 'visera', /\bviseras?\b/, ['visera'], ['visera']),
  C('plato', 'plato', /\bplatos?\b/, ['plato'], ['plato'], { generico: true }),
  C('cono', 'cono', /\bconos?\b/, ['cono'], ['cono'], { color: true }),
  C('abanico', 'abanico', /\babanicos?\b|\bventilador(?:es)?\b/, ['abanico'], ['abanico']),
  C('envolvente', 'envolvente', /\benvolventes?\b/, ['envolvente'], ['envolvente'], { color: true }),
  C('aceite', 'aceite', /\baceites?\b|\blubricantes?\b/, ['aceite'], ['aceite']),
  C('llave', 'llave', /\bllaves?\b/, ['llave'], ['llave'], { generico: true }),
  C('codigo', 'artículo', /(?!x)x/, [], ['']),
  C('botella', 'botella', /\bbotellas?\b/, ['botella'], ['botella'], { posicion: true }),
  // 2.9.2.5 (caso Loncin LX200ZH): nombres de la calle de dos piezas que no tenían concepto propio.
  C('curva_escape', 'curva del mofle', /\b(?:curvas?|codos?|tubos?) (?:de(?:l| la)? )?(?:mofle|escape|silenciador)\b/, ['curva mofle', 'curva escape', 'codo escape', 'tubo escape', 'tubo de escape', 'curva'], ['curva', 'codo escape', 'tubo escape']),
  C('base_motor', 'base de máquina', /\b(?:bases?|soportes?) (?:de(?:l| la)? )?(?:maquina|motor)\b|\bsoportes? que (?:sostienen?|aguantan?|agarran?) (?:la |el )?(?:maquina|motor)\b/, ['base de maquina', 'base maquina', 'soporte motor', 'soporte de motor', 'base motor'], ['base maquina', 'soporte motor'], { lados: true }),
];

// Encabezados que no son la pieza (se saltan para leer qué es la descripción).
const PREFIJOS_CONJUNTO = new Set(['kit', 'juego', 'jgo', 'set']);

// 3.2.6: piezas que solo entran si el canal las pide (diccionario con ambito «concepto»). Sin esa entrada nada cambia: WhatsApp
// sigue leyendo exactamente los mismos conceptos. «leva» = eje de levas (caso real de TikTok); «leva de freno/clutch» es otra pieza.
export const CONCEPTOS_CANAL = [
  C('leva', 'leva', /\b(?:eje (?:de )?)?levas?\b(?! (?:del? )?(?:freno|clutch|cloche|embrague))/, ['eje de leva', 'eje leva', 'leva'], ['leva']),
];
export const ENTRADAS_CANAL = CONCEPTOS_CANAL.map((c) => ({ expresion: c.k, interpretacion: c.k, ambito: 'concepto', estado: 'aprobada', confianza: 1 }));
/** Conceptos que valen con este diccionario (los de siempre + los que pidió el canal). */
export function conceptosActivos(diccionario) {
  const pedidos = new Set((diccionario || []).filter((e) => e.ambito === 'concepto').map((e) => e.interpretacion));
  return pedidos.size ? [...CONCEPTOS, ...CONCEPTOS_CANAL.filter((c) => pedidos.has(c.k))] : CONCEPTOS;
}

/** El concepto de una descripción del catálogo: el núcleo más largo con que empieza. `k`: pieza buscada (solo importa si es de canal). */
export function conceptoDeDescripcion(descripcion, k = null) {
  const ws = (plano(descripcion).match(/[a-z0-9]+/g) || []);
  let i = 0;
  const conjunto = PREFIJOS_CONJUNTO.has(ws[0]);
  if (conjunto) i = ws[1] === 'de' ? 2 : 1;
  const inicio = ws.slice(i).map(singular).join(' ');
  let mejor = null;
  const extra = k ? CONCEPTOS_CANAL.filter((c) => c.k === k) : [];
  for (const c of extra.length ? [...CONCEPTOS, ...extra] : CONCEPTOS) {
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

// Palabras de la calle que también son piezas: solo cuentan con una señal comercial en el mensaje.
export const DEBILES = new Set(['llave', 'pico', 'cola', 'copa', 'barra', 'plato', 'cono', 'campo', 'campana', 'brazo', 'oreja', 'casco', 'correa', 'pesa', 'taza', 'piano', 'catre', 'chorizo', 'medidor', 'soporte', 'falda', 'separador', 'tapa']);

export const conceptoPorClave = (k) => CONCEPTOS.find((c) => c.k === k) || CONCEPTOS_CANAL.find((c) => c.k === k) || null;
export { simple };
