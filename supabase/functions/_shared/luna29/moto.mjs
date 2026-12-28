// Luna 2.9.1 — ¿de qué moto habla el cliente?
//
// No hay lista fija de motos: se compara contra las MARCAS y MODELOS que la
// empresa tiene registrados (tablas marcas y modelos). Esas tablas traen
// también nombres que no son motos (CARETA, PUÑO, UNIVERSAL…): se descartan
// los que son nombres de pieza o palabras genéricas.
//
// Resultado: { marca, modelo, modelo_filtro, cc, anio, version, confianza,
//   estado: 'confirmada'|'probable'|'ambigua', evidencias[] } o null.

import { plano, distancia, singular } from './texto.mjs';
import { CONCEPTOS } from './diccionario.mjs';

const GENERICAS = new Set(['universal', 'racing', 'original', 'orig', 'sport', 'super', 'moto', 'motor', 'nuevo', 'nueva',
  'viejo', 'vieja', 'kit', 'set', 'cover', 'stop', 'medida', 'clear', 'negro', 'negra', 'blanco', 'blanca', 'rojo', 'roja',
  'azul', 'gris', 'dorado', 'cromado', 'standard', 'std', 'delantero', 'trasero', 'derecho', 'izquierdo', 'pc', 'aa', 'es',
  'electrico', 'electronico', 'completo', 'completa', 'base', 'press', 'puno', 'grande', 'pequeno', 'cc',
  // 3.2.1: adjetivos y orígenes que el inventario trae como «modelo» («stop LED», «moto CHINA»): nunca son la moto.
  'led', 'china', 'chino', 'chinas', 'chinos', 'generico', 'generica', 'alterno', 'alterna', 'normal', 'barato', 'barata']);
const PIEZAS = new Set(CONCEPTOS.flatMap((c) => c.nucleo.concat(c.buscar)).flatMap((n) => plano(n).split(' ')));
const PALABRAS_COMUNES = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'un', 'una', 'mi', 'para', 'que', 'con', 'sin', 'y',
  'tiene', 'tienen', 'hay', 'quiero', 'necesito', 'busco', 'precio', 'cuanto', 'algunas', 'piezas', 'pieza', 'cotizar', 'gustaria',
  'me', 'se', 'lo', 'le', 'al', 'por', 'favor', 'parte', 'atras', 'alante', 'adelante', 'derecha', 'izquierda', 'dos', 'todo',
  'juego', 'solo', 'solamente', 'tambien', 'ahora', 'otra', 'otro', 'esa', 'ese', 'eso', 'mas', 'menos', 'buenas', 'hola', 'saludo']);

const DUDOSAS = new Set(['dio', 'lead', 'wave', 'jog', 'runner', 'star', 'city', 'empire', 'daytona', 'agility', 'striker',
  'nave', 'max', 'fox', 'cub', 'brio']);
const ANTES = new Set(['la', 'una', 'mi', 'su', 'tu', 'esa', 'esta', 'de', 'del', 'para', 'un', 'el', 'honda', 'yamaha', 'suzuki', 'bajaj', 'kymco', 'super']);
// Especificaciones técnicas: NUNCA son marca ni modelo («estándar» no es WSTANDAR).
export const ESPECIFICACIONES = new Set(['std', 'estandar', 'standard', 'standar', 'estandard', 'original', 'orig', 'alterno', 'alterna', 'generico', 'generica',
  'reforzado', 'reforzada', 'sobremedida', 'medida', 'completo', 'completa', 'cromado', 'cromada', 'niquelado', 'racing', 'nuevo', 'nueva', 'usado', 'usada',
  'izquierdo', 'izquierda', 'derecho', 'derecha', 'delantero', 'delantera', 'trasero', 'trasera', 'pines', 'cables', 'eslabones', 'dientes']);
const clave = (s) => plano(s).replace(/ /g, '');

/** Prepara las marcas y modelos de la empresa una sola vez por turno. */
export function prepararMetadatos({ marcas = [], modelos = [] } = {}) {
  const limpio = (lista) => [...new Set(lista.map((n) => String(n || '').trim()).filter(Boolean))];
  const mods = limpio(modelos)
    .map((nombre) => ({ nombre, k: clave(nombre), base: plano(nombre).replace(/\s*\d+.*$/, '').replace(/ /g, ''),
      cc: (plano(nombre).match(/(\d{2,4})\s*$/) || [])[1] || null }))
    .filter((m) => m.k.length >= 2 && !GENERICAS.has(m.k) && !PIEZAS.has(m.k) && !PIEZAS.has(singular(m.k)) && !/^\d+$/.test(m.k)); // 3.2.1: «DIRECCIONALES» (plural) tampoco
  const mars = limpio(marcas).map((nombre) => ({ nombre, k: clave(nombre) }))
    .filter((m) => m.k.length >= 2 && !GENERICAS.has(m.k) && !PIEZAS.has(m.k));
  return { modelos: mods, marcas: mars, porClave: new Map(mods.map((m) => [m.k, m])) };
}

/**
 * Lee la moto de un texto. `dic` = entradas de diccionario ámbito marca/modelo
 * (correcciones y alias). Devuelve null si no nombra ninguna.
 */
const PALABRA_VARIANTE = new Set(['sport', 'standard', 'estandar', 'deportiva', 'deportivo', 'pro', 'plus', 'super', 'special', 'especial', 'racing', 'classic', 'clasica', 'deluxe', 'full', 'nueva', 'vieja']);
export function detectarMoto(texto, meta, dic = []) {
  if (!meta) return null;
  // Teléfonos fuera antes de buscar la moto: «Santiago, 809-555-0100» no es la moto «Santiago 809».
  const sinTelefonos = String(texto || '').replace(/(?:\+?1[\s.-]?)?\(?(?:809|829|849)\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g, ' ');
  const ws = plano(sinTelefonos.replace(/\b(\d{2,4})\s*cc\b/gi, '$1 cc')).split(' ').filter(Boolean);
  const alias = new Map(dic.filter((e) => ['marca', 'modelo'].includes(e.ambito) && e.estado !== 'desactivada')
    .map((e) => [plano(e.expresion), e]));
  const evid = [];
  let marca = null, modelo = null, conf = 0, idxModelo = -1, idxMarca = -1;

  // Marca: exacta, por alias del diccionario o con una letra de diferencia (≥5 letras).
  // La aproximada (una letra) queda en espera: solo vale junto al modelo o a los cc.
  let marcaAprox = null;
  ws.forEach((w, i) => {
    if (PALABRAS_COMUNES.has(w) || ESPECIFICACIONES.has(w) || PIEZAS.has(w) || marca) return;
    const a = alias.get(w);
    const objetivo = a && a.ambito === 'marca' ? clave(a.interpretacion) : w;
    const m = meta.marcas.find((x) => x.k === objetivo);
    if (m) { marca = m.nombre; idxMarca = i; evid.push({ dato: 'marca', de: w, a: m.nombre, por: a ? 'diccionario' : 'exacta' }); return; }
    if (!marcaAprox && w.length >= 5) {
      const ap = meta.marcas.find((x) => x.k.length >= 5 && distancia(x.k, w, 1) <= 1);
      if (ap) marcaAprox = { m: ap, i, w };
    }
  });

  // Modelo: se prueban grupos de 1 a 3 palabras juntas («cg 250» → CG250).
  const candidatos = [];
  for (let n = 3; n >= 1; n--) {
    for (let i = 0; i + n <= ws.length; i++) {
      const grupo = ws.slice(i, i + n);
      if (grupo.every((w) => PALABRAS_COMUNES.has(w) || /^\d+$/.test(w))) continue;
      if (n === 1 && (PALABRAS_COMUNES.has(grupo[0]) || PIEZAS.has(grupo[0]) || ESPECIFICACIONES.has(grupo[0]))) continue;
      if (grupo.some((w) => ESPECIFICACIONES.has(w))) continue;
      const k = grupo.join('');
      // 3.1.2-B: «strykers» = «stryker» (el plural de un alias aprobado también es ese alias).
      const a = n === 1 ? alias.get(grupo[0]) || (grupo[0].length >= 5 ? alias.get(singular(grupo[0])) : null) : null;
      const kk = a && a.ambito === 'modelo' ? clave(a.interpretacion) : k;
      let m = meta.porClave.get(kk), por = a ? 'diccionario' : 'exacta', c = a ? (a.tipo === 'alias' ? a.confianza : Math.min(0.95, a.confianza + (marca ? 0.1 : 0))) : 1;
      if (!m && k.length >= 5 && !/^\d+$/.test(k)) {
        m = meta.modelos.find((x) => x.k.length >= 5 && distancia(x.k, k, 1) <= 1);
        if (m) {
          // 2.9.2.5: misma letra y una CIFRA distinta («CG 159» → CG150) no es un error de ortografía seguro:
          // puede ser otra moto. Se pregunta (no se corrige sola).
          const cifra = k.replace(/\d/g, '') === m.k.replace(/\d/g, '') && k.replace(/\D/g, '') !== m.k.replace(/\D/g, '');
          // 3.2.3-A: en un CÓDIGO de modelo (letras y cifras: QX150, AX100) cualquier letra o cifra distinta puede ser otra moto
          // (QX150 ≠ LX150). Nunca se corrige sola: se pregunta. La ortografía automática queda para nombres sin cifras («strker»).
          if (cifra) { por = 'cifra distinta'; c = 0.6; } else if (/^[a-z]{1,4}\d/.test(k)) { por = 'código distinto'; c = 0.5; } else { por = 'ortografía'; c = 0.85; }
        }
      }
      // Abreviatura («pru» → PRUSS): solo si va junto a la marca o a los cc.
      if (!m && n === 1 && k.length >= 3 && /^[a-z]+$/.test(k)) {
        const cerca = (idxMarca >= 0 && Math.abs(idxMarca - i) <= 2) || /^\d{2,4}$/.test(ws[i - 1] || '') || /^\d{2,4}$/.test(ws[i + 1] || '');
        const pref = cerca ? meta.modelos.filter((x) => x.k.startsWith(k) && k.length / x.k.length >= 0.5) : [];
        if (pref.length === 1) { m = pref[0]; por = 'abreviatura'; c = marca ? 0.75 : 0.6; }
      }
      // 3.1.2-B: la palabra que distingue un modelo de dos palabras («axis» → GRAN AXIS), si es UNO solo: probable (se confirma).
      // 3.2: nunca para una palabra de VARIANTE ni justo después de una cilindrada («stryker 125 sport»: «sport» no es SPORT 100;
      // regresión vista en compat312 K04, EX-0132).
      if (!m && n === 1 && k.length >= 4 && /^[a-z]+$/.test(k) && !PALABRA_VARIANTE.has(k) && !/^\d{2,4}$/.test(ws[i - 1] || '')) {
        // (y la primera, si tiene 5 letras o más: «stryker» → STRYKER 125 cuando es el único que empieza así)
        const fin = meta.modelos.filter((x) => { const p = plano(x.nombre).split(' '); return p.length > 1 && (p.at(-1) === k || (k.length >= 5 && p[0] === k)); });
        if (fin.length === 1) { m = fin[0]; por = 'última palabra del modelo'; c = 0.7; }
      }
      // Palabras de la calle que también son modelos («me dio», «la star»): solo con
      // «la/una/mi/de…» o la marca delante.
      if (m && n === 1 && DUDOSAS.has(k) && !(ANTES.has(ws[i - 1]) || (idxMarca >= 0 && idxMarca === i - 1))) m = null;
      if (m) candidatos.push({ m, i, n, por, c, de: grupo.join(' ') });
    }
  }
  // Un modelo que se llama igual que la marca (GATO) cede ante otro modelo nombrado.
  const codigoDeclarado = /^[a-z]{1,4}\d{1,4}$/.test(ws[idxMarca + 1] || '')
    || (/^[a-z]{1,4}$/.test(ws[idxMarca + 1] || '') && /^\d{1,3}$/.test(ws[idxMarca + 2] || ''));
  if (marca && idxMarca >= 0 && codigoDeclarado) {
    // Una única palabra de marca no acredita también un modelo. «Loncin SX3»
    // puede nombrar una moto que aún no está entre los modelos de Ventas.
    for (let j = candidatos.length - 1; j >= 0; j--) {
      const x = candidatos[j];
      if (x.i === idxMarca && x.n === 1 && x.m.k === clave(marca)) candidatos.splice(j, 1);
    }
  }
  if (marca && candidatos.length > 1) {
    const sinMarca = candidatos.filter((x) => x.m.k !== clave(marca));
    if (sinMarca.length) candidatos.splice(0, candidatos.length, ...sinMarca);
  }
  // Se queda el más largo/seguro; si quedan dos modelos distintos sin relación, es ambigua.
  candidatos.sort((x, y) => y.c - x.c || y.n - x.n || x.i - y.i);
  const elegido = candidatos[0];
  if (elegido) {
    modelo = elegido.m; conf = elegido.c; idxModelo = elegido.i;
    evid.push({ dato: 'modelo', de: elegido.de, a: elegido.m.nombre, por: elegido.por });
  }
  const otros = [...new Set(candidatos.filter((x) => x.m.base !== elegido?.m.base).map((x) => x.m.nombre))];
  if (!marca && marcaAprox) {
    const cerca = (idxModelo >= 0 && Math.abs(marcaAprox.i - idxModelo) <= 2) || /^\d{2,4}$/.test(ws[marcaAprox.i + 1] || '') || /^\d{2,4}$/.test(ws[marcaAprox.i - 1] || '');
    if (cerca) { marca = marcaAprox.m.nombre; idxMarca = marcaAprox.i; evid.push({ dato: 'marca', de: marcaAprox.w, a: marca, por: 'ortografía (junto al modelo)' }); }
    else evid.push({ dato: 'marca_descartada', de: marcaAprox.w, a: marcaAprox.m.nombre, por: 'parecido de una letra lejos del modelo' });
  }

  // Cilindraje: el número junto a la marca o el modelo (o el del propio modelo: CG250).
  const ccDicho = ws.find((w, i) => ws[i + 1] === 'cc' && /^\d{2,4}$/.test(w)
    && +w >= 50 && +w <= 1300 && [idxModelo, idxMarca].some(j => j >= 0 && i > j && i - j <= 3));
  let cc = ccDicho || modelo?.cc || null;
  if (!cc) {
    const cerca = [...new Set([idxModelo, idxMarca, ...candidatos.filter((x) => x.m === modelo).map((x) => x.i + x.n - 1)])].filter((x) => x >= 0);
    for (const j of cerca) for (const d of [1, -1, 2, -2]) {
      const w = ws[j + d];
      if (!cc && /^\d{2,4}$/.test(w || '') && Number(w) >= 50 && Number(w) <= 1300 && !/^(19|20)\d\d$/.test(w)) cc = w;
    }
  }
  const anio = (ws.find((w) => /^(?:19[89]\d|20[0-3]\d)$/.test(w))) || null;
  if (!marca && !modelo) {
    // 3.2.3: «KA 150», «KA-150» y «ka150» son el mismo nombre de modelo no registrado (letras + cifra juntas).
    // (no dentro de una referencia o código: «43251-KTE-901»).
    for (let j = 0; j < ws.length - 1; j++) if (/^[a-z]{1,3}$/.test(ws[j]) && !PALABRAS_COMUNES.has(ws[j]) && !/\d/.test(ws[j - 1] || '') && !/\d/.test(ws[j + 2] || '') && /^\d{2,4}$/.test(ws[j + 1]) && !/^(19|20)\d\d$/.test(ws[j + 1])) ws.splice(j, 2, ws[j] + ws[j + 1]);
    // Moto nombrada pero no registrada en la empresa («x1000 250», «ronco 200»): se usa su
    // nombre para buscar por descripción; no se le vuelve a preguntar lo que ya dijo.
    const mixto = ws.findIndex((w) => /^[a-z]{1,3}\d{1,4}$/.test(w) && !PIEZAS.has(w));
    const palabraCc = ws.findIndex((w, i) => /^[a-z]{4,}$/.test(w) && !PALABRAS_COMUNES.has(w) && !PIEZAS.has(w) && !GENERICAS.has(w)
      && /^\d{2,4}$/.test(ws[i + 1] || '') && Number(ws[i + 1]) >= 50 && Number(ws[i + 1]) <= 1300);
    const i = mixto >= 0 ? mixto : palabraCc;
    if (i < 0) return null;
    const vecinos = [ws[i - 1], ws[i + 1], ws[i - 2], ws[i + 2]];
    const ccNr = mixto >= 0 ? (vecinos.find((w) => /^\d{2,4}$/.test(w || '') && Number(w) >= 50 && Number(w) <= 1300) || null) : ws[i + 1];
    // 3.2.3 (caso real «Haojue kA150»): la palabra junto al modelo es la MARCA que dijo el cliente aunque el catálogo no la tenga
    // («marca_declarada»). No se vuelve a preguntar. Si una marca del catálogo es su abreviatura («HAO»), queda como marca PARECIDA
    // (solo para buscar; no es prueba de compatibilidad). Los cc del nombre («ka150» → 150) quedan como INFERIDOS, no confirmados.
    const md = [ws[i - 1], ws[i + 1]].find((w) => /^[a-z]{3,12}$/.test(w || '') && !PALABRAS_COMUNES.has(w) && !PIEZAS.has(w) && !GENERICAS.has(w) && !ESPECIFICACIONES.has(w)) || null;
    const parecida = md ? meta.marcas.filter((x) => x.k.length >= 3 && x.k !== md && (md.startsWith(x.k) || x.k.startsWith(md))).sort((p, q) => q.k.length - p.k.length)[0] || null : null;
    const ccInf = !ccNr && mixto >= 0 ? (ws[i].match(/(\d{2,4})$/) || [])[1] : null;
    const ccOk = ccInf && Number(ccInf) >= 50 && Number(ccInf) <= 1300 ? ccInf : null;
    return { marca: null, modelo: null, modelo_filtro: null, modelo_texto: ws[i], cc: ccNr || ccOk, cc_inferido: !ccNr && !!ccOk, anio, confianza: 0.5, estado: 'no_registrada', otros: [],
      ...(md ? { marca_declarada: md.charAt(0).toUpperCase() + md.slice(1), marca_parecida: parecida?.nombre || null } : {}),
      evidencias: [{ dato: 'modelo', de: ws[i], a: null, por: 'no registrado en la empresa' }, ...(md ? [{ dato: 'marca', de: md, a: parecida?.nombre || null, por: parecida ? 'declarada por el cliente; en el catálogo hay una marca parecida (sin confirmar)' : 'declarada por el cliente; no está en el catálogo' }] : [])],
      texto: md ? nombreMoto(md.charAt(0).toUpperCase() + md.slice(1), ws[i].toUpperCase()) : nombreMoto(ws[i], ccNr) };
  }
  // 2.9.2.5: marca + un modelo que la empresa no tiene registrado («Suzuki AX 4», «Tauro Star 150»): se guarda lo
  // que dijo para buscar por descripción y no volver a preguntar la moto. No se inventa ningún modelo registrado.
  if (marca && !modelo && idxMarca >= 0) {
    const a1 = ws[idxMarca + 1] || '', a2 = ws[idxMarca + 2] || '';
    const valido = (w) => /^[a-z]{2,8}$/.test(w) && !PALABRAS_COMUNES.has(w) && !PIEZAS.has(w) && !GENERICAS.has(w) && !ESPECIFICACIONES.has(w);
    let mt = null, ccNr = cc;
    if (/^[a-z]{1,4}\d{1,4}$/.test(a1) && !PIEZAS.has(a1)) mt = a1;
    else if (valido(a1) && /^\d{1,4}$/.test(a2)) { mt = a1 + ' ' + a2; if (Number(a2) >= 50 && Number(a2) <= 1300) ccNr = ccNr || a2; }
    if (mt) return { marca, modelo: null, modelo_filtro: null, modelo_texto: mt, cc: ccNr, anio, confianza: 0.55, estado: 'no_registrada', otros: [],
      evidencias: [...evid, { dato: 'modelo', de: mt, a: null, por: 'no registrado en la empresa (con la marca)' }], texto: nombreMoto(marca, mt.toUpperCase(), ccDicho && !mt.endsWith(ccDicho) ? ccDicho + 'cc' : null) };
  }
  // Marca sola (sin modelo): sirve de contexto, pero no dice cuál moto es.
  const porConfirmar = elegido?.por === 'cifra distinta' || elegido?.por === 'código distinto';
  const estado = !modelo ? 'solo_marca' : otros.length ? 'ambigua' : porConfirmar ? 'por_confirmar' : conf >= 0.85 ? 'confirmada' : 'probable';
  return {
    ...(porConfirmar ? { duda: { dijo: elegido.de, por: elegido.por, escrito: elegido.de.replace(/\s+/g, '').toUpperCase(), catalogo: modelo.nombre, propuesto: nombreMoto(marca, modelo.nombre).replace(/\b([A-Z]{1,3})(\d{2,4})\b/g, '$1 $2') } } : {}),
    marca, modelo: modelo?.nombre || null,
    // El filtro de modelo de Ventas busca con ILIKE en los nombres de modelo: se usa el nombre registrado.
    modelo_filtro: modelo?.nombre || null,
    cc, anio, confianza: modelo ? conf : 0.4, estado, otros, evidencias: evid,
    texto: nombreMoto(marca, modelo?.nombre, cc && !modelo?.cc ? cc : null),
    // 3.2.3-A: código distinto al del catálogo: la memoria guarda lo que ESCRIBIÓ el cliente; el del catálogo es solo una sugerencia.
    ...(elegido?.por === 'código distinto' ? { modelo_dicho: elegido.de.replace(/\s+/g, '').toUpperCase(), modelo_sugerido: modelo.nombre, texto: nombreMoto(marca, elegido.de.replace(/\s+/g, '').toUpperCase()) } : {}),
  };
}

/** «LONCIN» «PRUSS» «200» → «Loncin Pruss 200» (los códigos como CG250 se quedan en mayúsculas). */
export function nombreMoto(...partes) {
  const vistos = new Set();
  return partes.filter(Boolean).filter((p) => { const k = String(p).toLowerCase(); if (vistos.has(k)) return false; vistos.add(k); return true; }).join(' ').split(' ').map((w) => (/\d/.test(w) && /[a-z]/i.test(w)) || (w.length <= 3 && /^[a-z]+$/i.test(w)) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
}

/** ¿Es otra moto distinta de la actual? (cambio de contexto). */
export function esOtraMoto(nueva, actual) {
  if (!nueva || !actual) return false;
  if (nueva.modelo && actual.modelo) {
    if (clave(nueva.modelo) !== clave(actual.modelo)) return true;
    return !!(nueva.cc && actual.cc && nueva.cc !== actual.cc);
  }
  if (nueva.marca && actual.marca && !nueva.modelo) return clave(nueva.marca) !== clave(actual.marca);
  return false;
}

/** Une lo que ya se sabía con lo nuevo de la MISMA moto (año, cc, marca que faltaban). */
export function completarMoto(actual, nueva) {
  if (!actual) return nueva;
  if (!nueva) return actual;
  if (nueva.modelo_texto && !nueva.marca_declarada && (actual.estado === 'solo_marca' || (actual.modelo && clave(actual.modelo) === clave(actual.marca || '')))
      && actual.marca && (!nueva.marca || clave(actual.marca) === clave(nueva.marca))) {
    return { ...nueva, marca: actual.marca, id: actual.id, desde: actual.desde,
      texto: nueva.marca ? nueva.texto : nombreMoto(actual.marca, nueva.texto), cc: nueva.cc || actual.cc || null };
  }
  // 3.2.2: tenía SOLO la marca («TVS») y ahora dice el modelo («Stryker 125»): el modelo completa la moto. La marca se conserva si
  // el modelo apareció en los candidatos de esa marca o el cliente la repite; si no, no se mezcla (podría ser de otra marca).
  if (actual.estado === 'solo_marca' && !actual.modelo && nueva.modelo) {
    const base = plano(nueva.modelo).replace(/\s*\d+.*$/, '').replace(/ /g, '');
    const deLaMarca = (nueva.marca && clave(nueva.marca) === clave(actual.marca || '')) || (actual.modelos_vistos || []).includes(base);
    return { ...nueva, marca: deLaMarca ? actual.marca : nueva.marca || null, cc: nueva.cc || (deLaMarca ? actual.cc : null), anio: nueva.anio || actual.anio,
      evidencias: [...(actual.evidencias || []), ...(nueva.evidencias || [])].slice(-8) };
  }
  return { ...actual, marca: actual.marca || nueva.marca, cc: actual.cc || nueva.cc, anio: nueva.anio || actual.anio,
    confianza: Math.max(actual.confianza, nueva.confianza),
    estado: ['probable', 'por_confirmar'].includes(actual.estado) && nueva.estado === 'confirmada' ? 'confirmada' : actual.estado,
    duda: nueva.estado === 'confirmada' ? null : actual.duda || null,
    evidencias: [...actual.evidencias, ...nueva.evidencias].slice(-8) };
}
