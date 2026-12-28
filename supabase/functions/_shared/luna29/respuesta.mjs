// Luna 2.9 — redactar la respuesta (determinista, estilo de mostrador).
//
// No inventa: cada precio sale de una línea de la cotización con evidencia.
// No dice cuántas unidades quedan (regla del dueño). No promete reservas,
// descuentos, fechas ni gestiones que el sistema no registre: lo que necesita
// una persona queda como pendiente/derivación en la decisión.

import { plano, dinero } from './texto.mjs';
import { conceptoPorClave } from './diccionario.mjs';
import { esFemenino } from './pedido.mjs';

const MARCAS_REPUESTO = /^(?:loncin|bajaj|honda|yamaha|suzuki|tvs|gato|tauro|rhyno|endurix|orig|original|gts|hao|nipo|vini|aa|confortec|comforte|golkey|goldkey)$/;
const capital = (s) => s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
// No baja una sigla (CDI, STD): «De CDI tengo…», no «De cDI».
const minus = (s) => s && !/^[A-Z0-9]{2,}\b/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s;

/** «GUARDALODO DELANTERO BLANCO 2018-LX200GY-3» → «Guardalodo delantero blanco». */
export function descripcionCorta(desc, moto, { conNumeros = false } = {}) {
  const ws = String(desc || '').split(/[\s\-–/]+/).filter(Boolean);
  const motoWs = new Set(plano([moto?.marca, moto?.modelo].filter(Boolean).join(' ')).split(' ').filter(Boolean));
  const out = [];
  for (const w of ws) {
    const p = plano(w);
    if (!p) continue;
    // En una lista de opciones se saltan la moto y la marca, y se conservan las cifras que las distinguen.
    if (conNumeros && (motoWs.has(p) || MARCAS_REPUESTO.test(p) || /^\[/.test(w))) continue;
    if (conNumeros && /\d/.test(p)) { out.push(w.toLowerCase()); continue; }
    if (/\d/.test(p) || motoWs.has(p) || MARCAS_REPUESTO.test(p)) break;
    out.push(p);
    if (out.length >= 6) break;
  }
  return capital(out.join(' ')) || capital(plano(desc).split(' ').slice(0, 4).join(' '));
}

const lista = (xs) => xs.length <= 1 ? (xs[0] || '') : xs.slice(0, -1).join(', ') + ' y ' + xs.at(-1);

function dudaCorta(d, linea) {
  // 3.1.2: variante agotada (pieza sola / conjunto completo).
  if (/^la pieza sola \((.+)\) aparece agotada/.test(d)) return `el ${minus(descripcionCorta(d.match(/\((.+)\)/)[1], null))} solo aparece agotado; este es el conjunto completo, ¿es el que buscas?`;
  if (/^el conjunto completo \((.+)\) aparece agotado/.test(d)) return 'el conjunto completo aparece agotado; esta es la pieza sola, ¿te sirve?';
  if (/^la pieza sola \((.+)\) no está confirmada para su moto/.test(d)) return `el ${minus(descripcionCorta(d.match(/\((.+)\)/)[1], null))} solo no está confirmado para tu moto; este es el conjunto completo, ¿te sirve?`;
  // 3.1.2: compatibilidad que pide un dato (marca, modelo, versión, lado…): la pregunta exacta.
  if (linea?.pregunta_compat && /^confirmar: /.test(d)) return linea.pregunta_compat;
  // 3.1.1: compatibilidad registrada solo para ciertos años: se pregunta el año, no se confirma.
  if (/^confirmar el año: registrada para (?:la )?(.+)/.test(d)) return `la tengo registrada para la ${d.match(/registrada para (?:la )?(.+)/)[1]}; dime de qué año es la tuya para confirmar que te sirve`;
  if (/^confirmar el año/.test(d)) return 'dime de qué año es tu moto para confirmar que te sirve';
  if (/^confirmar que es sin (.+)/.test(d)) return `déjame confirmar que sea la versión sin ${d.match(/sin (.+)/)[1]}`;
  if (/^confirmar que trae (.+)/.test(d)) return `déjame confirmar que traiga ${d.match(/trae (.+)/)[1]}`;
  if (/color/.test(d)) return 'déjame confirmar el color';
  if (/posici/.test(d)) return 'déjame confirmar la posición';
  if (/lado/.test(d)) return 'déjame confirmar el lado';
  if (/medida/.test(d)) return 'déjame confirmar la medida';
  if (/kit|juego/.test(d)) return 'viene en juego';
  if (/direccional completo/.test(d)) return 'es el direccional completo, no solo la mica';
  if (/equivalente/.test(d)) return 'es un equivalente';
  return 'déjame confirmar la referencia';
}

/** Agrupa «espejo derecho» + «espejo izquierdo» con el mismo estado → «los dos espejos». */
function nombresAgrupados(lineas) {
  const usados = new Set();
  const out = [];
  for (const l of lineas) {
    if (usados.has(l)) continue;
    const pareja = lineas.find((o) => o !== l && !usados.has(o) && o.k === l.k && o.lado && l.lado && o.lado !== l.lado);
    if (pareja) {
      usados.add(pareja);
      const c = conceptoPorClave(l.k);
      const pl = c.nombre.endsWith('a') ? 'las dos ' + c.nombre + 's' : 'los dos ' + c.nombre + 's';
      out.push(pl);
    } else out.push(minus(l.nombre));
    usados.add(l);
  }
  return out;
}

/**
 * Texto de una cotización. opciones: { sinCentavos, moto }.
 * Devuelve { texto, menciona: [{ centavos, item_id|'subtotal' }] } para el supervisor.
 */
export function textoCotizacion(cot, { sinCentavos = false, moto = null, avisos = [] } = {}) {
  const $ = (c) => dinero(c, { sinCentavos });
  const menciona = [];
  const partes = [];
  const disp = cot.lineas.filter((l) => l.en_provisional);
  const para = moto?.texto ? `Para tu ${moto.texto}` : 'De lo que pides';
  if (disp.length) {
    const filas = disp.map((l) => {
      menciona.push({ centavos: l.precio_unitario, item_id: l.item_id });
      const corta = descripcionCorta(l.descripcion, moto);
      const base = corta && corta.split(' ').length > 1 ? corta : l.nombre;
      const nombre = /\bcomplet[oa]s?\b/i.test(l.descripcion || '') && !/complet/i.test(base) ? base + ' completo' : base;
      const cant = l.estado === 'existencia_insuficiente'
        ? ` (no tengo las ${l.cantidad_solicitada} que pides; puedo confirmarte ${l.cantidad_disponible})`
        : l.cantidad_solicitada > 1 ? ` c/u (${l.cantidad_solicitada})` : '';
      const duda = l.estado === 'pendiente_variante' && l.dudas.length ? ` — ${dudaCorta(l.dudas[0], l)}` : '';
      return `• ${nombre}: ${$(l.precio_unitario)}${cant}${duda}`;
    });
    partes.push(`${para} encontré:\n${filas.join('\n')}`);
    const hayCant = disp.some((l) => l.cantidad_solicitada > 1 && l.estado !== 'existencia_insuficiente' || l.estado === 'existencia_insuficiente');
    if (disp.length > 1 || hayCant) {
      const provisional = cot.subtotal_provisional !== cot.subtotal_confirmado;
      menciona.push({ centavos: cot.subtotal_provisional, item_id: 'subtotal' });
      partes.push(`${provisional ? 'Subtotal provisional' : 'Total'}: ${$(cot.subtotal_provisional)}.`);
    }
  }
  const de = (estado) => cot.lineas.filter((l) => l.estado === estado);
  const agot = de('agotado');
  if (agot.length) {
    const variante = agot.filter((l) => l.dudas.some((d) => /direccional completo/.test(d)));
    const normales = agot.filter((l) => !variante.includes(l));
    const nombres = nombresAgrupados(normales);
    if (nombres.length) {
      const plural = nombres.length > 1 || /^(?:los|las) dos/.test(nombres[0]);
      const fem = normales.every((l) => esFemenino(l.k));
      partes.push(`${capital(lista(nombres))} ${plural ? 'aparecen' : 'aparece'} agotad${fem ? 'a' : 'o'}${plural ? 's' : ''}.`);
    }
    for (const v of variante) partes.push(`${esFemenino(v.k) ? 'De la' : 'Del'} ${minus(v.nombre)} solo está registrado el direccional completo, y aparece agotado.`);
  }
  const supl = de('disponible_suplidor');
  if (supl.length) partes.push(`${capital(lista(nombresAgrupados(supl)))}: aquí está agotado, pero hay un suplidor con disponibilidad confirmada; una persona del equipo te confirma.`);
  const noEnc = de('no_encontrado');
  if (noEnc.length) {
    const n = nombresAgrupados(noEnc);
    const plural = n.length > 1 || /^(?:los|las) /.test(n[0]) || /s$/.test(noEnc[0].nombre.split(' ')[0]);
    const fem = noEnc.every((l) => esFemenino(l.k));
    partes.push(`${capital(lista(n))}: no ${plural ? (fem ? 'las' : 'los') : fem ? 'la' : 'lo'} encontré en el sistema.`);
  }
  const sinPrecio = de('sin_precio_valido');
  if (sinPrecio.length) partes.push(`${capital(lista(nombresAgrupados(sinPrecio)))}: está registrado pero sin precio; te lo confirma una persona del equipo.`);
  const alt = de('posible_alternativa');
  if (alt.length) partes.push(`${capital(lista(nombresAgrupados(alt)))}: tengo uno parecido, pero no está registrado para tu moto; te confirma una persona si le sirve.`);
  const acl = de('requiere_aclaracion');
  for (const l of acl.slice(0, 2)) {
    const ops = (l.opciones || []).filter((o) => o.existencia > 0 && Number.isInteger(o.precio?.centavos)).slice(0, 3);
    const variantes = ops.length === 2 && ops.some((o) => o.completo) && ops.some((o) => !o.completo);
    if (variantes) {
      for (const o of ops) menciona.push({ centavos: o.precio.centavos, item_id: l.item_id, codigo: o.codigo });
      const [solo, comp] = [ops.find((o) => !o.completo), ops.find((o) => o.completo)];
      const nSolo = minus(descripcionCorta(solo.descripcion, moto)), nComp = minus(descripcionCorta(comp.descripcion, moto)).replace(/ complet[oa]s?$/, '');
      const pieza = nSolo.split(' ')[0];
      partes.push(`${para} encontré el ${nSolo} (${$(solo.precio.centavos)}) y también el ${nComp} completo (${$(comp.precio.centavos)}). ¿Buscas solamente el ${pieza} o el conjunto completo?`);
      // 3.1.1: compatibilidad registrada solo para ciertos años / versiones: se pregunta (nunca se da por confirmada).
      const condicion = ops.find((o) => o.pregunta_compat && o.compat_conocimiento !== 'COMPATIBLE_CONFIRMADO');
      if (condicion) partes.push(condicion.pregunta_compat);
    } else if (ops.length >= 2) {
      for (const o of ops) menciona.push({ centavos: o.precio.centavos, item_id: l.item_id, codigo: o.codigo });
      partes.push(`De ${minus(l.nombre)} tengo varias opciones: ${lista(ops.map((o) => `${minus(descripcionCorta(o.descripcion, moto, { conNumeros: true }))} (${$(o.precio.centavos)})`))}. ¿Cuál necesitas?`);
    } else if (l.pregunta_compat && l.compat_conocimiento !== 'COMPATIBLE_CONFIRMADO') {
      partes.push(l.pregunta_compat); // 3.1.2: el dato exacto que pide la compatibilidad aprobada
    } else {
      partes.push(preguntaAclaracion(l, moto));
    }
  }
  const rev = de('requiere_revision');
  if (rev.length) partes.push(`${capital(lista(nombresAgrupados(rev)))}: te lo confirma una persona del equipo.`);
  const necesitaPersona = noEnc.length || sinPrecio.length || alt.length || rev.length || supl.length;
  if (necesitaPersona && !noEnc.length) { /* ya dicho en cada línea */ }
  else if (noEnc.length) partes.push('Si quieres, una persona del equipo te confirma lo que no aparece.');
  for (const a of avisos) partes.push(a);
  if (disp.length && !acl.length) partes.push('¿Te interesa?');
  return { texto: partes.join('\n\n').trim(), menciona };
}

/** Pregunta específica (no la genérica de siempre). */
export function preguntaAclaracion(linea, moto) {
  const c = conceptoPorClave(linea.k);
  if (linea.pedido?.ambiguo_cantidad) return `¿Cuántos ${c.nombre}s necesitas de cada lado (derecho e izquierdo)?`;
  if (c?.ambiguo && /pedal|manesilla/.test(c.ambiguo)) return `¿La palanca de freno es el pedal de atrás (el del pie) o la manesilla de adelante (la de la mano)?`;
  if (linea.k === 'deslizador') return `¿El «resbalón» es el deslizador (la goma) de la cadena?${moto?.texto ? '' : ' ¿Y de qué moto es?'}`;
  if (linea.k === 'embrague') return '¿Qué piezas del cloche necesitas (discos, centro, campana, cable, manecilla)?';
  if (linea.k === 'bombillo') return '¿El «foco» es el bombillo o el farol completo?';
  if (linea.k === 'bateria') return `¿Qué batería lleva tu moto? Viene escrita en la batería (por ejemplo 12N5L-BS o 7 AH)${moto?.texto ? '' : ', o dime la marca y el modelo de la moto'}.`;
  return `¿Me confirmas cuál ${minus(linea.nombre)} necesitas?`;
}

/** Pregunta de moto específica: solo cuando de verdad falta. */
export function preguntaMoto(lineas, moto = null) {
  if (!moto?.marca && lineas.length === 1 && lineas[0].k === 'plastico')
    return '¿Para qué moto son los plásticos? Dime la marca, el modelo y los cc.';
  const nombres = nombresAgrupados(lineas).slice(0, 3);
  // 3.1.2-B: ya dijo la marca (y quizá los cc): no se le vuelve a pedir; se pregunta solo el modelo.
  if (moto?.marca && !moto.modelo) { const art = (n) => (/^(?:los|las) /.test(n) ? n : (n.match(/^(?:careta|mica|junta|anilla|valvula|tapa|cadena|bateria|culata|manesilla|bomba|goma|banda|bujia|aleta|franja|muela|horquilla|estrella|fresa)/) ? 'la ' : 'el ') + n);
    return `¿Qué modelo de ${moto.marca}${moto.cc ? ' ' + moto.cc : ''} es tu moto? Así te confirmo ${lista(nombres.map(art))}.`; }
  return `¿Para qué moto ${nombres.length > 1 ? 'son' : 'es'} ${lista(nombres.map((n) => /^(?:los|las) /.test(n) ? n : (n.match(/^(?:careta|mica|junta|anilla|valvula|tapa|cadena|bateria|culata|manesilla|bomba|goma|banda|bujia|aleta|franja|muela|horquilla|estrella|fresa)/) ? 'la ' : 'el ') + n))}? Dime la marca, el modelo y los cc.`;
}

export const TEXTOS = {
  saludo: '¡Hola! ¿En qué te podemos ayudar?',
  identificacion_moto: (moto) => `Perfecto, ${moto?.texto || 'anotado'}. ¿Qué pieza necesitas?`,
  solicitud_llamada: 'Dale, le paso tu mensaje al equipo para que te llamen.',
  solicitud_dinero: 'Recibido. Ese tema lo atiende directamente el personal autorizado; ya les pasé tu mensaje.',
  devolucion: 'Recibido. Las devoluciones las atiende el personal autorizado; ya les pasé tu mensaje.',
  reclamacion: 'Lamento el inconveniente. Ya le pasé tu mensaje al encargado para que te atienda.',
  garantia: 'Recibido. La garantía la revisa el encargado; ya le pasé tu mensaje.',
  consulta_factura: 'Recibido. Lo de la factura te lo confirma el personal autorizado; ya les pasé tu mensaje.',
  para_propietario: 'Recibido, le paso tu mensaje.',
  negociacion_precio: 'Los precios especiales los autoriza el encargado; le paso tu mensaje.',
  solicitud_descuento: 'Los descuentos los autoriza el encargado; le paso tu mensaje.',
  reserva: 'Desde aquí no puedo apartarlo; le paso tu mensaje al equipo para que te lo confirmen.',
  confirmacion_compra: '¡Perfecto! Le paso tu pedido al equipo para confirmarlo.',
  pedido_pendiente: 'Déjame pasarle tu consulta al equipo para que te digan cómo va tu pedido.',
  encargo_suplidor: 'Le paso tu mensaje al equipo para ver si se puede conseguir.',
  solicitud_foto: 'Le paso tu mensaje al equipo para que te manden la foto.',
  administrativo: 'Recibido, le paso tu mensaje al encargado.',
  agradecimiento: '¡A la orden! Cualquier cosa, aquí estamos.',
  despedida: '¡Que estés bien! Aquí estamos para lo que necesites.',
  otro: null,
};
