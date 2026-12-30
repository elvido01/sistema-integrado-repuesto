// Luna 2.9.1 + 2.9.2 — motor comercial (un turno de conversación).
//
// El MISMO motor para las tres modalidades; solo cambia la «fuente»:
//   1. simulación con inventario ficticio  (inventarioFicticio.mjs)
//   2. simulación con inventario real en solo lectura (get_productos_paginados)
//   3. atención real protegida (apagada: requiere luna29_config y autorización)
// El motor NO envía mensajes, NO escribe en la base y NO llama a la IA: devuelve
// la decisión, el texto propuesto, la evidencia y el estado nuevo. Quien lo
// llama decide el transporte (laboratorio: pantalla; agente: control final).

import { plano, simple, reloj, dinero } from './texto.mjs';
import { unirDiccionario, normalizar, conceptoPorClave, conceptosActivos } from './diccionario.mjs';
import { diccionarioDe } from '../luna31/conocimiento.mjs';
import { prepararMetadatos, detectarMoto, nombreMoto } from './moto.mjs';
import { tapadoNegado } from '../luna312/afirmaciones.mjs';
import { clasificarIntencion, POLITICAS } from './intencion.mjs';
import { descomponerPedido, MARCA_PIEZA, esFemenino } from './pedido.mjs';
import { estadoInicial, aplicarTurno, aplicarMensajeHumano, itemsActuales, itemsDeOtrasMotos, compromisoDeLaPieza, VIGENCIA_MS } from './estado.mjs';
import { buscarVarios, PRESUPUESTO, precioVenta } from './buscador.mjs';
import { armarCotizacion } from './cotizacion.mjs';
import { actualizarPreferencia, explorarAlternativas, preferenciaDe, permiteAdaptar, etiquetaPreferencia } from './alternativas.mjs';
import { textoCotizacion, TEXTOS, preguntaMoto, preguntaAclaracion } from './respuesta.mjs';
import { supervisar } from './supervisor.mjs';
// Las MISMAS respuestas publicadas para horario, envío y ubicación (con lo que escribió la empresa).
import { respuestaHorario, respuestaEnvio, respuestaUbicacion } from '../agenteRespuesta.mjs';

export const VERSION_MOTOR = 'luna-3.2.5';
// 3.2.3: qué foto pedir para comparar una pieza alternativa (dónde se monta). Las piezas que no aparecen usan una frase general.
const PUNTOS_DE_MONTAJE = { tanque: 'los soportes donde se sujeta y la salida de la llave de gasolina', asiento: 'los anclajes de abajo', guardalodo: 'los huecos de los tornillos', careta: 'los puntos donde se atornilla', tapa_lateral: 'los ganchos o tornillos donde se sujeta', farol: 'la base y el conector', stop: 'la base y el conector', espejo: 'la rosca', parrilla: 'los huecos de los tornillos' }; // 3.2.2: mecanismo de cambios, búsqueda por marca antes de preguntar, referencia a la pieza ya pedida
const CODIGO = /\b(\d{6,}-\d{3,4}|\d{4,6}-[a-z0-9]{2,4}-[a-z0-9]{2,4}|[a-z]{1,3}-\d{3,6}(?:-[a-z]{1,3})?)\b/i;
const metaCache = new WeakMap();

/** Lee UN mensaje del cliente sin buscar nada (para reconstruir y para el turno). */
export function analizarMensaje(texto, { meta, diccionario, contexto = {} }) {
  const t0 = performance.now();
  const norm = normalizar(texto, diccionario);
  const t1 = performance.now();
  const conceptos = conceptosActivos(diccionario);
  const pedido = descomponerPedido(norm.texto, { palabrasMoto: meta.palabras, conceptos });
  // «pistón marca Rhyno», «y de marca Gato original?»: esa marca es del REPUESTO; no cambia la moto.
  const hayPieza = pedido.items.length || contexto.hayItems;
  // 3.2: sin quitar la puntuación (con plano(), «no, la 125» quedaba «no la 125» y el 125 se leía NEGADO).
  const textoMoto = hayPieza ? simple(norm.texto).replace(new RegExp(MARCA_PIEZA.source, 'g'), ' ') : norm.texto;
  // 3.1.2: lo NEGADO y lo ANTERIOR no es la moto («No es Honda, es Loncin», «antes tenía una CG125, ahora una CG150»).
  const tap = tapadoNegado(textoMoto);
  let moto = detectarMoto(tap.texto, meta, diccionario);
  // «Me equivoqué, es una 150»: corrige los cc (o el modelo con esos cc, si la empresa lo tiene) de la moto que ya se conversa.
  const ccSolo = tap.correccion && !moto && contexto.moto?.modelo && plano(tap.texto).match(/(?:^|\s)(\d{2,4})(?:\s*cc)?(?:\s|$)/);
  if (ccSolo && Number(ccSolo[1]) >= 50 && Number(ccSolo[1]) <= 1300 && !/^(19|20)\d\d$/.test(ccSolo[1])) {
    const baseM = plano(contexto.moto.modelo).replace(/\s*\d+.*$/, '').replace(/ /g, '');
    const otro = baseM && meta.porClave?.get(baseM + ccSolo[1]);
    moto = otro ? { ...contexto.moto, modelo: otro.nombre, modelo_filtro: otro.nombre, cc: otro.cc || ccSolo[1], estado: 'confirmada', evidencias: [...(contexto.moto.evidencias || []), { dato: 'modelo', de: ccSolo[1], a: otro.nombre, por: 'corrección del cliente' }].slice(-8) }
      : { ...contexto.moto, cc: ccSolo[1], evidencias: [...(contexto.moto.evidencias || []), { dato: 'cc', de: ccSolo[1], a: ccSolo[1], por: 'corrección del cliente' }].slice(-8) };
  }
  // 3.2.2: respuesta con SOLO los cc a «¿qué modelo de TVS es?» («125», «es la 125», «125cc»): se conservan marca + cc + pieza.
  // No convierte la moto en un modelo (una TVS 125 puede ser Stryker 125 u otra): solo guarda los cc.
  if (!moto && contexto.moto?.marca && !contexto.moto.modelo) {
    const solo = plano(tap.texto).match(/^(?:(?:es|la|el|una|un|mi|de|del|moto|motor|si|sí|tvs)\s+)*(\d{2,4})(?:\s*cc)?$/);
    if (solo && Number(solo[1]) >= 50 && Number(solo[1]) <= 1300 && !/^(19|20)\d\d$/.test(solo[1]))
      moto = { ...contexto.moto, cc: solo[1], evidencias: [...(contexto.moto.evidencias || []), { dato: 'cc', de: solo[1], a: solo[1], por: 'respuesta del cliente' }].slice(-8) };
  }
  // 3.2.1: «no es platina 100, es la 125»: la moto negada da la familia; la corrección, los cc (solo si la empresa la tiene).
  if (!moto && tap.tapadas?.length) {
    const negada = detectarMoto(tap.tapadas.join(' '), meta, diccionario);
    const cc2 = plano(tap.texto).match(/(?:^|\s)(\d{2,4})(?:\s*cc)?(?:\s|$)/);
    const baseN = negada?.modelo && plano(negada.modelo).replace(/\s*\d+.*$/, '').replace(/ /g, '');
    const otra = baseN && cc2 && !/^(19|20)\d\d$/.test(cc2[1]) && meta.porClave?.get(baseN + cc2[1]);
    if (otra && otra.nombre !== negada.modelo) moto = { marca: negada.marca || null, modelo: otra.nombre, modelo_filtro: otra.nombre, cc: otra.cc || cc2[1], estado: 'confirmada', confianza: 0.9, correccion: true,
      evidencias: [{ dato: 'modelo', de: cc2[1], a: otra.nombre, por: 'corrección: misma familia que la moto negada (' + negada.modelo + ')' }] };
  }
  if (moto && tap.correccion) moto = { ...moto, correccion: true };
  // «Perdón, es 2024»: solo el año, de la moto que ya se conversa.
  const anioSolo = !moto && contexto.moto?.modelo && !pedido.items.length && plano(norm.texto).match(/^(?:(?:perdon|perdona|no|es|era|que|la|el|mi|moto|del|de|ano|año|modelo|y|me|equivoque|equivoco|confundi|disculpa|disculpe|mentira|corrijo|en|realidad|realmente|sino|ah|ok|ya|e)\s+)*(19[89]\d|20[0-3]\d)$/);
  if (anioSolo) moto = { ...contexto.moto, anio: anioSolo[1], evidencias: [...(contexto.moto.evidencias || []), 'año corregido'] };
  const cod = String(texto || '').match(CODIGO);
  if (cod && pedido.items.length === 1) pedido.items[0].codigo = cod[1];
  else if (cod && !pedido.items.length && /\b(?:cod(?:igo)?|ref(?:erencia)?)\b/.test(plano(texto))) {
    pedido.items.push({ k: 'codigo', texto: cod[1], nombre: 'Artículo ' + cod[1], codigo: cod[1], cantidad: 1, sin: [], con: [], terminos_extra: [] });
  }
  const intencion = clasificarIntencion(norm.texto, { ...contexto, conceptos, moto, soloMoto: !!moto && !pedido.items.length });
  // 3.1.2: «la mía no es Sport», «no es la V1, es la V10» con piezas ya pedidas: aclara la moto o la versión; se vuelve a
  // evaluar lo pedido (antes caía en «otro» y se derivaba).
  if (contexto.hayItems && !pedido.items.length && ['otro', 'saludo'].includes(intencion.intencion) && (tap.tapadas.length || tap.correccion)) {
    intencion.intencion = 'solicitud_cotizacion';
    intencion.politica = { busca: true, moto: true, deriva: false };
    intencion.senales.push('aclara la moto o la versión');
  }
  if (pedido.items.some((i) => i.k === 'codigo') && ['otro', 'saludo'].includes(intencion.intencion)) {
    intencion.intencion = 'consulta_disponibilidad';
    intencion.politica = { busca: true, moto: false, deriva: false };
  }
  if (moto && !pedido.items.length && intencion.intencion === 'otro') {
    intencion.intencion = 'identificacion_moto';
    intencion.politica = { busca: false, moto: false, deriva: false };
  }
  // Modificar la lista anterior también es seguir cotizando.
  const ajusta = pedido.operaciones.some((o) => o.tipo === 'ajustar');
  if (contexto.hayItems && pedido.operaciones.length && (['otro', 'saludo', 'confirmacion_compra'].includes(intencion.intencion)
    || (ajusta && ['identificacion_moto', 'consulta_disponibilidad', 'identificacion_pieza', 'consulta_precio'].includes(intencion.intencion)))) {
    intencion.intencion = 'solicitud_cotizacion';
    intencion.politica = { busca: true, moto: true, deriva: false };
    intencion.senales.push('modifica la lista');
  }
  return { norm, moto, pedido, intencion, negadas: tap.tapadas, correccion: tap.correccion, ms: { normalizacion: t1 - t0, interpretacion: performance.now() - t1 } };
}

/**
 * 3.2.5: un mensaje con piezas de DOS motos («El conector del carburador tvs 125 / Y el timón de bajaj 125») se separa por moto.
 * Antes todo quedaba en la primera (el timón de la Bajaj se buscaba para la TVS o no se buscaba). Devuelve los textos por moto, en
 * orden, o null si el mensaje habla de una sola moto (lo normal: nada cambia).
 */
export function separarPorMoto(texto, { meta, diccionario, hayOtras = false }) {
  const partes = String(texto || '').split(/\n+|[;,.]\s+|\s+(?=y (?:tambien )?(?:para )?(?:el|la|los|las|un|una|mi|otr[oa])\b)/i).map((p) => p.trim()).filter(Boolean);
  if (partes.length < 2) return null;
  const grupos = [];
  for (const p of partes) {
    const a = analizarMensaje(p, { meta, diccionario, contexto: {} });
    const m = a.moto && !a.moto.duda && (a.moto.marca || a.moto.modelo) ? a.moto : null;
    const g = grupos.at(-1);
    const otra = m && g?.moto && (m.marca && g.moto.marca ? plano(m.marca) !== plano(g.moto.marca) : m.modelo && g.moto.modelo && plano(m.modelo) !== plano(g.moto.modelo));
    if (!g || (otra && !a.correccion && (a.pedido.items.length || hayOtras))) grupos.push({ textos: [p], moto: m, piezas: a.pedido.items.length });
    else { g.textos.push(p); g.moto = g.moto || m; g.piezas += a.pedido.items.length; }
  }
  if (grupos.length < 2 || grupos.some((g) => !g.moto) || (!hayOtras && grupos.some((g) => !g.piezas))) return null;
  return grupos.map((g) => g.textos.join('\n'));
}

/** Aplica al estado UN mensaje del cliente ya leído (sin buscar), separado por moto si nombra dos. */
export function aplicarMensajeCliente(estado, texto, { meta, diccionario }, cuando) {
  let e = estado;
  for (const parte of separarPorMoto(texto, { meta, diccionario, hayOtras: itemsDeOtrasMotos(e).length > 0 }) || [texto]) {
    const a = analizarMensaje(parte, { meta, diccionario, contexto: { hayItems: e.items.length > 0, moto: e.moto } });
    e = aplicarTurno(e, { moto: a.moto, pedido: a.pedido, intencion: a.intencion.intencion, negadas: a.negadas, correccion: a.correccion }, cuando);
  }
  return e;
}

/** Rehace el estado desde el historial (sin consultas): cliente analiza, persona deja huella. */
export function reconstruirEstado(historial, { meta, diccionario }) {
  let e = estadoInicial();
  for (const h of historial || []) {
    const cuando = Date.parse(h.cuando) || 0;
    if (h.quien === 'cliente') {
      e = aplicarMensajeCliente(e, h.texto, { meta, diccionario }, cuando);
      e.ultimo_cliente = { texto: plano(h.texto), en: cuando };
      e.dichos = [...(e.dichos || []), String(h.texto || '').slice(0, 240)].slice(-8);
    } else if (h.quien === 'persona' || (h.quien === 'nosotros' && !h.automatico)) {
      e = aplicarMensajeHumano(e, h.texto, cuando);
      e.ultimo_nuestro = { texto: String(h.texto || '').slice(0, 300), en: cuando };
    } else if (h.quien === 'luna' || h.quien === 'nosotros') {
      e.ultimo_nuestro = { texto: String(h.texto || '').slice(0, 300), en: cuando, luna: true };
    }
  }
  return e;
}

/**
 * Atiende un turno.
 * { mensaje, historial, estado, fuente, metadatos:{marcas,modelos}, diccionarioEmpresa,
 *   empresa, ahora, opciones:{ sinCentavos, info:{ubicacion,horario,envio}, verificarAntesDeResponder } }
 */
export async function atenderTurno(entrada) {
  const diccionario = unirDiccionario([...(entrada.diccionarioEmpresa || []), ...diccionarioDe(entrada.conocimiento)]);
  const meta = metaDe(entrada.metadatos);
  const ahora = entrada.ahora ?? reloj();
  const estado = entrada.estado ? structuredClone(entrada.estado) : reconstruirEstado(entrada.historial, { meta, diccionario });
  const limpio = plano(entrada.mensaje);
  const grupos = estado.ultimo_cliente?.texto === limpio ? null : separarPorMoto(entrada.mensaje, { meta, diccionario, hayOtras: itemsDeOtrasMotos(estado).length > 0 });
  if (!grupos) return atenderUnaMoto(entrada);
  // Cada moto se atiende por separado (su búsqueda, sus filtros, su respuesta) y se responden juntas.
  const T0 = performance.now(), R = [], antes = estado.ultima_respuesta || null, activas = [];
  let e = estado;
  for (const mensaje of grupos) {
    const r = await atenderUnaMoto({ ...entrada, ahora, mensaje, estado: { ...e, ultima_respuesta: antes } });
    R.push({ ...r, mensaje });
    e = r.estado || e;
    activas.push(...(e.activa?.ids || []));
  }
  return combinarPorMoto(R, e, { mensaje: entrada.mensaje, limpio, ahora, activas, antes, ms: performance.now() - T0 });
}

function combinarPorMoto(R, estado, { mensaje, limpio, ahora, activas, antes, ms }) {
  const texto = R.map((r) => r.texto).filter(Boolean).map((t) => t.replace(/ Te pregunto porque cambian según el modelo\./, '')).join('\n') || null;
  const D = R.map((r) => r.decision);
  const decision = D.every((d) => d === 'cotizar') ? 'cotizar' : D.some((d) => d.startsWith('cotizar')) ? 'cotizar_parcial' : D.includes('aclarar') ? 'aclarar' : D.includes('responder') ? 'responder' : D[0];
  const cots = R.map((r) => r.cotizacion).filter(Boolean), exs = R.map((r) => r.exploracion).filter(Boolean), sups = R.map((r) => r.supervisor).filter(Boolean);
  estado.ultimo_cliente = { texto: limpio, en: ahora };
  estado.ultima_respuesta = texto ? { en: ahora, texto } : antes;
  estado.activa = { ids: [...new Set(activas)], modo: 'adicion', en: ahora };
  const suma = (k) => cots.reduce((s, c) => s + (c[k] || 0), 0);
  return { ...R.at(-1), mensaje, decision, texto, motivo: R.map((r) => r.motivo).filter(Boolean).join(' · ') || null, estado, avisos: R.flatMap((r) => r.avisos || []),
    interpretacion: { ...R.at(-1).interpretacion, productos: R.flatMap((r) => r.interpretacion?.productos || []), moto_cambio: false },
    normalizacion: R.flatMap((r) => (Array.isArray(r.normalizacion) ? r.normalizacion : [])),
    busquedas: R.flatMap((r) => r.busquedas || []), alternativas: R.some((r) => r.alternativas) ? R.flatMap((r) => r.alternativas || []) : undefined,
    cotizacion: cots.length ? { ...cots[0], lineas: cots.flatMap((c) => c.lineas), subtotal_provisional: suma('subtotal_provisional'), subtotal_confirmado: suma('subtotal_confirmado') } : undefined,
    exploracion: exs.length ? { ...exs[0], motivo: exs.map((x) => x.motivo).filter(Boolean)[0], candidatos: exs.flatMap((x) => x.candidatos || []), modelos: exs.flatMap((x) => x.modelos || []), descartados: exs.flatMap((x) => x.descartados || []), consultas: exs.reduce((n, x) => n + (x.consultas || 0), 0) } : undefined,
    supervisor: sups.length ? { ...sups[0], autorizada: sups.every((s) => s.autorizada !== false), comprobaciones: sups.flatMap((s) => s.comprobaciones || []), bloqueadas: sups.flatMap((s) => s.bloqueadas || []) } : undefined,
    compromisos_usados: R.flatMap((r) => r.compromisos_usados || []),
    por_moto: R.map((r) => ({ moto: r.moto_turno || null, piezas: (r.interpretacion?.productos || []).map((p) => p.nombre), decision: r.decision, motivo: r.motivo || null, texto: r.texto || null })),
    rendimiento: { ...R[0].rendimiento, total_ms: Math.round(ms), consultas: R.reduce((n, r) => n + (r.rendimiento?.consultas || 0), 0) } };
}

function metaDe(metadatos) {
  let meta = metadatos && metaCache.get(metadatos);
  if (!meta) {
    meta = prepararMetadatos(metadatos || {});
    meta.palabras = new Set([...meta.modelos, ...meta.marcas].flatMap((m) => plano(m.nombre).split(' ')).filter((w) => w.length >= 2));
    if (metadatos) metaCache.set(metadatos, meta);
  }
  return meta;
}

async function atenderUnaMoto(entrada) {
  const ahora = entrada.ahora ?? reloj();
  const T = { inicio: performance.now() };
  // 2.9.2.1: precios EXACTOS por defecto (paridad con Ventas). La regla 16 (sin centavos) se pide explícitamente.
  const op = { sinCentavos: false, verificarAntesDeResponder: true, ...(entrada.opciones || {}) };
  const diccionario = unirDiccionario([...(entrada.diccionarioEmpresa || []), ...diccionarioDe(entrada.conocimiento)]);
  const meta = metaDe(entrada.metadatos);
  let estado = entrada.estado ? structuredClone(entrada.estado) : reconstruirEstado(entrada.historial, { meta, diccionario });
  const versionAntes = estado.version || 1;
  const fuente = entrada.fuente;
  const salida = { motor: VERSION_MOTOR, mensaje: entrada.mensaje, decision: null, texto: null, avisos: [], retiro: null };

  // Mensaje repetido (doble envío del cliente o reintento del canal): no se contesta dos veces.
  const limpio = plano(entrada.mensaje);
  if (estado.ultimo_cliente && estado.ultimo_cliente.texto === limpio && ahora - estado.ultimo_cliente.en < 120000 && estado.ultima_respuesta?.en >= estado.ultimo_cliente.en) {
    return { ...salida, decision: 'omitir', motivo: 'mensaje duplicado', estado, rendimiento: { total_ms: 0, consultas: 0, llamadas_ia: 0, costo_usd: 0 } };
  }

  registrarModelos(meta);
  const a = analizarMensaje(entrada.mensaje, { meta, diccionario, contexto: { hayItems: itemsActuales(estado).length > 0, moto: estado.moto, ultimoNuestro: estado.ultimo_nuestro?.texto } });
  // 3.2.1: la palabra que exige una FAMILIA APROBADA («centro») junto a la moto de esa familia es esa pieza
  // («solo el centro, no el completo, de la stryker»). Conocimiento técnico con su alcance: otra moto no lo activa,
  // y solo orienta la búsqueda (precio, existencia y compatibilidad siguen saliendo del inventario y de evaluarCompat).
  if (!a.pedido.items.length && entrada.conocimiento?.familias?.length) {
    const mo = a.moto || estado.moto, mk = plano(mo?.modelo || mo?.modelo_texto || '').replace(/ /g, '');
    const fr = ' ' + plano(entrada.mensaje) + ' ';
    const fam = mk && entrada.conocimiento.familias.find((f) => f.exigir.length && f.exigir.every((w) => fr.includes(' ' + w + ' '))
      && f.modelos.some((y) => mk.startsWith(y) || y.startsWith(mk)) && conceptoPorClave(f.concepto));
    const base = fam && descomponerPedido(fam.buscar?.[0] || conceptoPorClave(fam.concepto).nombre, { palabrasMoto: meta.palabras }).items[0];
    if (base && base.k === fam.concepto) {
      const sola = a.pedido.operaciones.some((o) => o.tipo === 'variante' && o.completo === false);
      a.pedido = { ...a.pedido, items: [{ ...base, texto: fam.exigir.join(' '), frase: fr.trim(), por_conocimiento: fam.id, ...(sola ? { solo_pieza: true } : {}) }],
        operaciones: a.pedido.operaciones.filter((o) => o.tipo !== 'variante') };
      if (['identificacion_moto', 'otro', 'saludo'].includes(a.intencion.intencion)) a.intencion = { ...a.intencion, intencion: 'identificacion_pieza', politica: { ...(a.intencion.politica || {}), busca: true, moto: true, deriva: false } };
    }
  }
  // Un mensaje que se deriva o se ignora no cambia lo pedido.
  if (a.intencion.politica?.deriva || a.intencion.politica?.omitir) a.pedido = { ...a.pedido, operaciones: a.pedido.operaciones.filter((o) => o.tipo !== 'ajustar') };
  T.interpretado = performance.now();
  const itemsAntes = new Set(estado.items.map((x) => x.id));
  estado = aplicarTurno(estado, { moto: a.moto, pedido: a.pedido, intencion: a.intencion.intencion, negadas: a.negadas, correccion: a.correccion }, ahora);
  estado.ultimo_cliente = { texto: limpio, en: ahora };
  // 3.1.2: lo que dijo el cliente, en orden (con signos), para leer negaciones y correcciones al evaluar compatibilidades.
  estado.dichos = [...(estado.dichos || []), String(entrada.mensaje || '').slice(0, 240)].slice(-8);
  const nuevos = estado.items.filter((x) => !itemsAntes.has(x.id));
  salida.moto_turno = estado.moto?.texto || null;
  // 3.2.5: la promesa de la tienda («te lo consigo» + «¿cuántos conectores quieres?») queda unida a la pieza cuando el cliente la nombra.
  for (const c of estado.compromisos) if (c.tema && !c.pieza) { const it = nuevos.find((x) => compromisoDeLaPieza(c, x)); if (it) c.pieza = it.id; }
  let intencion = a.intencion.intencion;
  let pol = a.intencion.politica;
  // 2.9.2.5: «sí» a «¿Te refieres a la CG 150?» confirma la moto y sigue con lo pedido.
  if (estado.moto?.estado === 'por_confirmar' && /te refieres a la/.test(plano(estado.ultima_respuesta?.texto || ''))
      && /^(?:si|sii+|correcto|exacto|esa|esa misma|esa es|asi es|claro|aja|eso|ok si|si esa|si es esa|si señor|si senor)\b/.test(limpio)) {
    estado.moto = { ...estado.moto, estado: 'confirmada', duda: null, confianza: 0.9,
      evidencias: [...(estado.moto.evidencias || []), { dato: 'modelo', de: limpio, a: estado.moto.modelo, por: 'confirmada por el cliente' }].slice(-8) };
    intencion = 'identificacion_moto'; pol = POLITICAS.identificacion_moto;
  }
  salida.intencion = a.intencion;
  salida.interpretacion = {
    intencion, secundarias: a.intencion.secundarias, marca: estado.moto?.marca || null, modelo: estado.moto?.modelo || null,
    cc: estado.moto?.cc || null, anio: estado.moto?.anio || null, moto_estado: estado.moto?.estado || null,
    moto_cambio: estado.cambios.some((c) => c.tipo === 'cambio_moto' && c.en === ahora),
    productos: a.pedido.items.map((i) => ({ nombre: i.nombre, cantidad: i.cantidad, color: i.color, lado: i.lado, posicion: i.posicion, medida: i.medida, sin: i.sin, con: i.con,
      specs: i.specs || {}, marca_pieza: i.marca_pieza || null, original: !!i.original, alterno: !!i.alterno, juego: !!i.juego, de_par: !!i.de_par })),
    operaciones: a.pedido.operaciones,
  };
  salida.normalizacion = a.norm.traza;
  salida.traza_pedido = a.pedido.traza; // cómo leyó cantidades, pares, especificaciones y ajustes
  const rend = { interpretacion_ms: a.ms.interpretacion, normalizacion_ms: a.ms.normalizacion, busqueda_ms: 0, validacion_ms: 0, respuesta_ms: 0, supervision_ms: 0 };
  const contador = { n: 0 };
  let notaCompromiso = null; // 3.2.5: lo que atiende una persona se dice sin detener lo demás
  const cerrar = (decision, texto, extra = {}) => {
    salida.decision = decision; salida.texto = texto;
    Object.assign(salida, extra);
    if (texto && notaCompromiso) salida.texto = texto = texto + ' ' + notaCompromiso;
    if (texto) estado.ultima_respuesta = { en: ahora, texto };
    estado.version = versionAntes + 1;
    salida.estado = estado;
    rend.total_ms = performance.now() - T.inicio;
    salida.rendimiento = { ...Object.fromEntries(Object.entries(rend).map(([k, v]) => [k, Math.round(v * 10) / 10])), consultas: contador.n,
      modelo: 'determinista (sin IA)', llamadas_ia: 0, costo_usd: 0 };
    return salida;
  };
  const derivar = (texto, motivo) => {
    estado.pendientes.push({ tipo: 'derivacion', motivo, en: ahora });
    return cerrar('derivar', texto, { motivo });
  };

  // 3.2.3-A: respuesta a «¿Me confirmas cuál de los dos modelos es el tuyo?» (QX150 dicho ↔ LX150 del catálogo).
  // Repite el que escribió → se queda ESE (aunque no esté registrado) y no se le vuelve a sugerir el otro. Dice el del catálogo →
  // se confirma. Un «sí» suelto no dice cuál: se pregunta una vez más, corto.
  if (estado.moto?.estado === 'por_confirmar' && estado.moto.duda?.por === 'código distinto' && /cual de los dos modelos|es la .* o la /.test(plano(estado.ultima_respuesta?.texto || ''))) {
    const dice = plano(entrada.mensaje || '').replace(/[^a-z0-9]/g, '');
    const escrito = plano(estado.moto.duda.escrito).replace(/[^a-z0-9]/g, ''), cat = plano(estado.moto.duda.catalogo).replace(/[^a-z0-9]/g, '');
    const m0 = estado.moto, marcaDicha = m0.marca || m0.marca_declarada || null;
    if ((dice.includes(escrito) && !dice.includes(cat)) || /\b(?:el primero|la primera|el que te dije|la que te dije|como te dije|el mio es el que dije)\b/.test(limpio)) {
      estado.moto = { ...m0, modelo: null, modelo_filtro: null, modelo_sugerido: null, modelo_dicho: estado.moto.duda.escrito, modelo_texto: escrito, estado: 'no_registrada', confirmada_cliente: true, duda: null,
        descartado_catalogo: m0.duda.catalogo, confianza: 0.55, texto: nombreMoto(marcaDicha, m0.duda.escrito),
        evidencias: [...(m0.evidencias || []), { dato: 'modelo', de: m0.duda.escrito, a: null, por: 'confirmado por el cliente (no registrado en la empresa)' }].slice(-8) };
      for (const it of estado.items) if (it.estado !== 'eliminado') { it.moto_texto = estado.moto.texto; it.resultado = null; }
      salida.moto_confirmada = { modelo: m0.duda.escrito, por: 'cliente', en_catalogo: false };
      if (!itemsActuales(estado).length) return cerrar('aclarar', `Perfecto, ${estado.moto.texto}. ¿Qué pieza necesitas?`);
    } else if (dice.includes(cat) && !dice.includes(escrito)) {
      estado.moto = { ...m0, estado: 'confirmada', duda: null, modelo_dicho: null, modelo_sugerido: null, confianza: 0.9, texto: nombreMoto(m0.marca, m0.modelo),
        evidencias: [...(m0.evidencias || []), { dato: 'modelo', de: limpio, a: m0.modelo, por: 'confirmada por el cliente' }].slice(-8) };
      salida.moto_confirmada = { modelo: m0.modelo, por: 'cliente', en_catalogo: true };
    } else if (/^(?:si|sii+|ok|okey|claro|correcto|esa|ese|aja)\b/.test(limpio) && !estado.moto.duda.repreguntada) {
      estado.moto.duda.repreguntada = true;
      return cerrar('aclarar', `¿Es la ${estado.moto.duda.escrito} o la ${estado.moto.duda.catalogo}?`);
    }
  }
  // ── 3.2.3: el cliente acepta (o rechaza) una pieza adaptable o parecida ─────────────────────────────
  // Es información comercial NUEVA aunque el caso ya esté derivado: se busca de nuevo (aunque antes diera cero), la misma pieza
  // completa en otras motos, y lo encontrado va al vendedor como candidatos POR REVISAR. Al cliente no se le dice que sirve.
  // 3.2.3-A: la preferencia se guarda POR PIEZA (la nombrada en este mensaje; si no, la activa; si no, la última) y por dimensión
  // (original / equivalente de instalación directa / adaptación física / restricciones). La última dicha manda.
  const piezasPref = nuevos.length ? nuevos.map((x) => x.id) : estado.activa?.ids?.length ? estado.activa.ids : itemsActuales(estado).slice(-1).map((x) => x.id);
  const pref = actualizarPreferencia(estado, entrada.mensaje, ahora, piezasPref);
  const prefDe = (it) => preferenciaDe(estado, it, itemsActuales(estado).length === 1);
  const resumenPref = (p) => (p ? { alternativa: p.alternativa || etiquetaPreferencia(p), original: p.original ?? null, equivalente: p.equivalente ?? null, adaptacion: p.adaptacion ?? null,
    restricciones: p.restricciones || [], condicion: p.condicion || null } : null);
  salida.preferencia = { alternativa: pref.dicha ? pref.preferencia : estado.preferencias?.alternativa || null, cambio: pref.cambio, antes: pref.antes || null, dicha: pref.dicha, piezas: pref.piezas || [], restricciones_nuevas: pref.restricciones_nuevas || [],
    detalle: resumenPref(pref.detalle || estado.preferencias) };
  const sinPieza = (x) => ['no_encontrado', 'agotado'].includes(x.estado_cotizacion);
  const RESTR = { sin_soldar: 'soldar', sin_cortar: 'cortar', sin_perforar: 'perforar' };
  async function conAlternativas(items0) {
    // Solo las piezas cuya preferencia VIGENTE permite investigar adaptables (una búsqueda guardada no revive lo rechazado).
    const items = items0.filter((x) => permiteAdaptar(prefDe(x)));
    if (!items.length) return null;
    const res = [];
    for (const it of items.slice(0, 2)) {
      const prev = estado.alternativas?.[it.id];
      let r;
      // Lo buscado hace menos de 10 minutos se reutiliza (no se repite la consulta).
      if (prev && ahora - prev.en >= 0 && ahora - prev.en <= VIGENCIA_MS) r = { ...prev.r, cache: true };
      else {
        const t0 = performance.now();
        r = await explorarAlternativas(it, { fuente, contador, excluir: it.resultado?.codigo ? [it.resultado.codigo] : [] });
        rend.busqueda_ms += performance.now() - t0;
        estado.alternativas = { ...(estado.alternativas || {}), [it.id]: { en: ahora, r } };
      }
      res.push({ item_id: it.id, nombre: it.nombre, k: it.k, ...r });
    }
    salida.alternativas = res;
    const it = items[0], fem = esFemenino(it.k), art = fem ? 'la' : 'el', n = res[0]?.candidatos.length || 0;
    const moto = estado.moto?.texto ? ` para la ${estado.moto.texto}` : '';
    const nombre = minusc(it.nombre).replace(/\s+original(?:es)?\b/, '');
    const puntos = PUNTOS_DE_MONTAJE[it.k] || 'la parte donde se monta (soportes o anclajes)';
    const prohibe = (prefDe(it)?.restricciones || []).map((r) => RESTR[r]).filter(Boolean);
    const sinTocar = prohibe.length ? ` sin ${prohibe.length > 1 ? prohibe.slice(0, -1).join(', ') + ' ni ' + prohibe.at(-1) : prohibe[0]} nada` : '';
    salida.restricciones = prohibe;
    // Ya se le dijo lo mismo (búsqueda reutilizada): no se repite el párrafo; se le recuerda en una línea qué falta.
    const yaDicho = res.every((x) => x.cache) && items.slice(0, 2).every((x) => estado.alternativas?.[x.id]?.presentada);
    for (const x of items.slice(0, 2)) if (estado.alternativas?.[x.id]) estado.alternativas[x.id].presentada = estado.alternativas[x.id].presentada || ahora;
    const texto = yaDicho
      ? (n ? `${pref.dicha ? 'Entendido, el equipo' : 'Sí, el equipo'} ya tiene las opciones de otras motos para compararlas con ${fem ? 'la' : 'el'} tuy${fem ? 'a' : 'o'}${sinTocar ? `; solo cuentan las que monten${sinTocar}` : ''}. Con la foto de ${puntos} lo revisan mejor.` : 'Sigue con el equipo: de otras motos no apareció una opción completa disponible.')
      : n
      ? `No encontré ${art} ${nombre} exact${fem ? 'a' : 'o'}${moto}. Hay ${n === 1 ? (fem ? 'una' : 'uno') : (fem ? 'algunas' : 'algunos')} de otras motos que habría que comparar con ${fem ? 'la' : 'el'} tuy${fem ? 'a' : 'o'}${sinTocar ? ` (que monte${sinTocar})` : ''} antes de asegurarte que sirve. Le paso los datos al equipo para que lo revise. Si puedes, mándame una foto de ${puntos} para compararlo mejor.`
      : `Busqué ${art} ${nombre} también entre los de otras motos y no apareció ${fem ? 'una completa' : 'uno completo'} disponible. Le paso tu caso al equipo para que vea si hay alguna opción.`;
    if (yaDicho) return cerrar('responder', texto, { motivo: 'alternativas ya pasadas al equipo (búsqueda reutilizada)' });
    return derivar(texto, `acepta una alternativa adaptable: ${res.map((x) => `${x.nombre} ${x.candidatos.length} candidato(s) por revisar`).join('; ')}`);
  }
  // 3.2.3: «sí» / «ese es» se lee frente a la ÚLTIMA pregunta nuestra. A la oferta de buscar algo parecido = la acepta.
  // Sin pregunta pendiente no confirma nada y no se contesta (el caso sigue como estaba).
  if (intencion === 'afirmacion') {
    const ult = plano(estado.ultima_respuesta?.texto || '');
    if (/\b(?:te sirve|te serviria|quieres|aceptas|te interesa|reviso|busco)\b[^.?]*\b(?:parecid\w*|similar\w*|adapt\w*|otra moto|otro modelo)\b/.test(ult)) {
      const ids = itemsActuales(estado).filter(sinPieza).map((x) => x.id);
      const r0 = actualizarPreferencia(estado, 'puede ser adaptable', ahora, ids.length ? ids : piezasPref);
      for (const id of r0.piezas || []) if (estado.preferencias_pieza?.[id]) Object.assign(estado.preferencias_pieza[id], { fuente: 'cliente (sí a la oferta de revisar algo adaptable)', dicho: String(entrada.mensaje || '').slice(0, 60) });
      Object.assign(estado.preferencias, { fuente: 'cliente (sí a la oferta de revisar algo adaptable)', dicho: String(entrada.mensaje || '').slice(0, 60) });
      salida.preferencia = { alternativa: 'adaptable', cambio: r0.cambio, antes: r0.antes || null, dicha: true, piezas: r0.piezas, por_respuesta_corta: true, detalle: resumenPref(r0.detalle) };
      const faltan = itemsActuales(estado).filter(sinPieza);
      if (faltan.length) { const r = await conAlternativas(faltan); if (r) return r; }
    }
    const pendiente = /\?\s*$/.test(String(estado.ultima_respuesta?.texto || '').trim());
    if (!pendiente) return cerrar('omitir', null, { motivo: 'afirmación sin pregunta pendiente: no confirma nada nuevo', motivo_omision: 'confirmacion_sin_pregunta_pendiente' });
    intencion = 'otro'; pol = POLITICAS.otro;
  }
  // (una intención genérica «otro» no impide atenderla; un reclamo, un pago o una reserva sí van primero a una persona)
  // 3.2.3-A: un mensaje que solo dice qué acepta de la pieza («no quiero soldar ni cortar nada») es del pedido, aunque el
  // clasificador lo lea como administrativo. Reclamo, pago o reserva siguen yendo primero a una persona.
  if (pref.dicha && (!pol.deriva || intencion === 'otro' || (intencion === 'administrativo' && !a.pedido.items.length && itemsActuales(estado).length)) && !pol.omitir) {
    // Dos cosas contrarias en el mismo mensaje sin resolver: se pregunta antes de ofrecer algo que implique modificar.
    if (pref.detalle?.ambigua) return cerrar('aclarar', '¿Te sirve una pieza que haya que adaptar, o solo una que monte sin modificar nada?');
    const faltan = itemsActuales(estado).filter(sinPieza).filter((x) => (pref.piezas || []).includes(x.id) || itemsActuales(estado).length === 1);
    if (faltan.length && !nuevos.some((x) => !sinPieza(x))) {
      if (permiteAdaptar(pref.detalle)) { const r = await conAlternativas(faltan); if (r) return r; }
      else if (pref.cambio || pref.detalle?.equivalente === true) {
        // Rechaza adaptar (o pide el original): no se ofrece nada sin compatibilidad confirmada, ni lo buscado antes.
        const it = faltan[0], fem = esFemenino(it.k), art = fem ? 'la' : 'el', nombre = minusc(it.nombre).replace(/\s+original(?:es)?\b/, '');
        const moto = estado.moto?.texto ? ` para la ${estado.moto.texto}` : '';
        if (pref.detalle?.equivalente === true) return derivar(`Entendido: solo te ofrezco opciones que monten sin modificar nada. ${fem ? 'Una' : 'Uno'} de otra marca solo te lo confirmo si está verificad${fem ? 'a' : 'o'}${moto}; ahora mismo no tengo ${fem ? 'una' : 'uno'} confirmad${fem ? 'a' : 'o'}. Le paso tu pedido al equipo para que lo revise.`, 'acepta equivalente de instalación directa; rechaza adaptación');
        return derivar(`Entendido, solo ${art} ${nombre} original o exact${fem ? 'a' : 'o'}${moto}, nada adaptado. Le paso tu pedido al equipo para que lo revise.`, 'rechaza adaptación: solo la pieza exacta');
      }
    }
  }

  // ── Políticas que no buscan ──────────────────────────────────────────────
  if (pol.omitir) return cerrar('omitir', null, { motivo: 'mensaje no comercial (' + intencion + ')' });
  if (pol.deriva) {
    const nota = a.intencion.secundarias.some((s) => ['varias_piezas', 'consulta_precio'].includes(s)) ? 'también pidió piezas: las atiende la persona' : null;
    if (nota) salida.avisos.push(nota);
    return derivar(TEXTOS[intencion] || 'Le paso tu mensaje al equipo.', intencion + (nota ? ' · ' + nota : ''));
  }
  if (intencion === 'agradecimiento' || intencion === 'despedida') {
    const yaCerro = estado.ultima_respuesta && /a la orden|que estes bien|aqui estamos/i.test(plano(estado.ultima_respuesta.texto));
    return yaCerro ? cerrar('omitir', null, { motivo: 'cierre ya contestado' }) : cerrar('responder', TEXTOS[intencion]);
  }
  // Un saludo con una pieza pedida y sin contestar (en las últimas 2 h) sigue con esa pieza.
  const pendientesSinCotizar = itemsActuales(estado).filter((x) => !x.resultado && ahora - (x.pedido_en || 0) < 2 * 3600000);
  if (intencion === 'saludo' && !pendientesSinCotizar.length) return cerrar('responder', TEXTOS.saludo);
  if (['ubicacion', 'horario', 'envio'].includes(intencion)) {
    const t = op.tienda || {};
    const fija = intencion === 'horario' ? respuestaHorario(entrada.mensaje, t.crm_agente_info)
      : intencion === 'envio' ? respuestaEnvio(entrada.mensaje, t.crm_agente_info)
      : respuestaUbicacion(entrada.mensaje, t.direccion1 || t.direccion, t.crm_agente_info);
    const texto = fija?.texto || op.info?.[intencion];
    return texto ? cerrar('responder', texto) : derivar('Te lo confirma una persona del equipo.', intencion + ' sin información escrita por la empresa');
  }

  // Vehículo que no es motor (carro, jeepeta…): no se busca en el inventario de motor.
  if (/\b(?:carro|automovil|auto|jeepeta|camioneta|guagua|camion|pick ?up|yipeta|vehiculo)\b/.test(limpio) && !estado.moto?.modelo) {
    return derivar('Nosotros trabajamos repuestos de motor; le paso tu mensaje a una persona del equipo para que te confirme.', 'vehículo que no es motor');
  }
  // Un motor completo (no una pieza): lo atiende una persona.
  if (/\b(?:un|el|otro) motor (?:automatico|de cambio|completo|nuevo|usado|entero)\b|\bmotor (?:automatico|completo)\b/.test(limpio)) {
    return derivar('Eso te lo confirma una persona del equipo; ya le pasé tu mensaje.', 'busca un motor completo');
  }
  // Compromiso de un vendedor sobre esta pieza: no se le contradice.
  const piezasTurno = nuevos.length ? nuevos : itemsActuales(estado);
  // 3.2.5: el compromiso vale SOLO para su pieza (antes uno sin pieza frenaba cualquier búsqueda: 0 consultas en el caso real). Si fue
  // un precio o una reserva, esa pieza la sigue la persona y las demás se atienden; si fue una gestión («te lo consigo», «te aviso») sobre
  // algo que el cliente aún no había escrito (audio, foto), la pieza se busca igual: el inventario puede tenerla ya. Nada de esto confirma que llegó.
  const vivos = estado.compromisos.filter((c) => c.por === 'persona' && ahora - c.en < 7 * 86400000);
  const deCompromiso = (p) => vivos.filter((c) => compromisoDeLaPieza(c, p)).at(-1) || null;
  const usadosC = piezasTurno.map((p) => ({ p, c: deCompromiso(p) })).filter((x) => x.c);
  if (usadosC.length) salida.compromisos_usados = usadosC.map(({ p, c }) => ({ pieza: p.nombre, dicho: c.texto, tipo: c.tipo || null, en: c.en }));
  const frenadas = new Set(usadosC.filter(({ c }) => c.tipo !== 'gestion' || c.directa).map(({ p }) => p.id));
  if (frenadas.size && (pol.busca || intencion === 'confirmacion_retiro')) {
    if (piezasTurno.every((p) => frenadas.has(p.id))) return derivar('Eso lo está atendiendo un compañero; le paso tu mensaje para que te responda.', 'compromiso previo de un vendedor');
    const nom = piezasTurno.filter((p) => frenadas.has(p.id)).map((p) => (esFemenino(p.k) ? 'la ' : 'el ') + minusc(p.nombre));
    notaCompromiso = `Lo de ${nom.join(' y ')} lo está atendiendo un compañero.`;
  }

  // ── Retiro: lo hablado antes, verificado de nuevo, sin prometer reserva ──
  // 3.2.2-A: existencia ≠ reserva ≠ pedido. Solo se invita a pasar si hay existencia AHORA (sin garantizar mañana) o una
  // reserva/pedido CONFIRMADO en el sistema (evidencia estructurada: opciones.reservas, nunca lo dicho en el chat).
  // Agotado sin reserva confirmada → no se invita a pasar: se pide verificación al equipo para evitarle el viaje.
  if (intencion === 'confirmacion_retiro') {
    estado.compromisos.push({ texto: 'el cliente dice que pasará a retirar', por: 'cliente', en: ahora });
    const previos = itemsActuales(estado).slice(-3);
    if (!previos.length || !fuente) return cerrar('responder', 'Todavía no tengo una pieza apartada para ti. Dime cuál necesitas y te confirmo si la tenemos antes de que vengas.');
    const cot = await cotizar(previos);
    const reservas = Array.isArray(op.reservas) ? op.reservas : null; // null = el sistema no informa reservas (desconocido)
    const de = (l) => reservas?.filter((x) => x && (x.codigo === l.codigo || (l.opciones || []).length === 0 && x.item === l.nombre)).at(-1) || null;
    const clase = (l) => {
      const r = de(l);
      if (r?.estado === 'pedido_listo') return 'pedido_listo';
      if (r?.estado === 'confirmada') return 'reserva_confirmada';
      const hay = l.en_provisional || (l.evidencia?.existencia ?? 0) > 0;
      if (r?.estado === 'pendiente') return hay ? 'reserva_pendiente_disponible' : 'reserva_pendiente_agotado';
      if (l.estado === 'agotado' || (!hay && l.evidencia?.existencia === 0)) return r?.estado === 'cancelada' ? 'cancelada_agotado' : 'agotado_sin_reserva';
      if (hay) return r?.estado === 'cancelada' ? 'cancelada_disponible' : 'disponible_sin_reserva';
      return 'existencia_desconocida';
    };
    for (const l of cot.lineas) l.retiro = clase(l);
    salida.retiro = cot.lineas.map((l) => ({ item: l.nombre, codigo: l.codigo || null, estado: l.retiro, reserva: de(l)?.estado || (reservas ? 'sin_reserva' : 'desconocida') }));
    const N = (l) => (esFemenino(l.k) ? 'La ' : 'El ') + minusc(l.nombre);
    const listos = cot.lineas.filter((l) => ['pedido_listo', 'reserva_confirmada'].includes(l.retiro));
    const malos = cot.lineas.filter((l) => ['agotado_sin_reserva', 'cancelada_agotado', 'reserva_pendiente_agotado', 'existencia_desconocida'].includes(l.retiro));
    const disp = cot.lineas.filter((l) => l.en_provisional && !listos.includes(l) && !malos.includes(l));
    const partes = [];
    for (const l of listos) partes.push(l.retiro === 'pedido_listo' ? `Tu pedido de ${minusc(l.nombre)} aparece listo para retirar en el sistema.` : `${N(l)} aparece reservado a tu nombre en el sistema.`);
    for (const l of malos) partes.push(l.retiro === 'existencia_desconocida' ? `No pude confirmar ahora la existencia de ${minusc(l.nombre)}.`
      : l.retiro === 'reserva_pendiente_agotado' ? `${N(l)} aparece agotado y la reserva todavía está pendiente de confirmación.`
      : l.retiro === 'cancelada_agotado' ? `${N(l)} aparece agotado y la reserva figura cancelada.`
      : `${N(l)} aparece agotado y todavía no tengo confirmación de que esté reservado.`);
    if (disp.length) partes.push(disp.map((l) => `${N(l)} aparece disponible ahora en ${dinero(l.precio_unitario, { sinCentavos: op.sinCentavos })}`).join('; ') + '. Todavía no está apartado, así que no te puedo garantizar que siga mañana; si quieres asegurarlo, avísame y te lo confirma una persona.');
    if (malos.length) {
      // Antes de que venga, una persona verifica (no se le invita a pasar ni se promete nada).
      return supervisarYCerrar(cot, () => ({ texto: partes.join(' ') + ' Déjame verificarlo con el equipo antes de que vengas, para evitarte el viaje.',
        menciona: disp.map((l) => ({ centavos: l.precio_unitario, item_id: l.item_id })) }), 'derivar');
    }
    const base = listos.length && !disp.length ? ' Puedes pasar a retirarlo.' : '';
    return supervisarYCerrar(cot, () => ({ texto: partes.join(' ') + base, menciona: disp.map((l) => ({ centavos: l.precio_unitario, item_id: l.item_id })) }), 'responder');
  }

  // 2.9.2.5: moto con una cifra distinta a la registrada («CG 159»): se pregunta UNA vez, diciendo por qué.
  if (estado.moto?.estado === 'por_confirmar' && estado.moto.duda?.por === 'código distinto' && !/cual de los dos modelos|es la .* o la /.test(plano(estado.ultima_respuesta?.texto || ''))) {
    return cerrar('aclarar', `Me indicas ${estado.moto.duda.escrito}. En nuestro catálogo me aparece ${estado.moto.duda.catalogo}. ¿Me confirmas cuál de los dos modelos es el tuyo?`);
  }
  if (estado.moto?.estado === 'por_confirmar' && estado.moto.duda && estado.moto.duda.por !== 'código distinto' && !/te refieres a la/.test(plano(estado.ultima_respuesta?.texto || ''))) {
    const piezas = itemsActuales(estado).map((x) => x.nombre).filter(Boolean).slice(0, 3);
    // Concordancia sencilla por la primera palabra: «el kit … sea el correcto», «los plásticos … sean los correctos».
    const art = (n) => { const w = plano(n).split(' ')[0] || ''; return /as$/.test(w) ? ['las', 'sean las correctas'] : /s$/.test(w) ? ['los', 'sean los correctos'] : /a$/.test(w) ? ['la', 'sea la correcta'] : ['el', 'sea el correcto']; };
    const que = !piezas.length ? 'la pieza sea la correcta' : piezas.length > 1 ? `las piezas (${piezas.join(', ').toLowerCase()}) sean las correctas`
      : `${art(piezas[0])[0]} ${piezas[0].toLowerCase()} ${art(piezas[0])[1]}`;
    return cerrar('aclarar', `¿Te refieres a la ${estado.moto.duda.propuesto}? Te pregunto porque quiero verificar que ${que}.`);
  }
  if (intencion === 'identificacion_moto' && !itemsActuales(estado).length) {
    return cerrar('aclarar', TEXTOS.identificacion_moto(estado.moto));
  }

  // ── Piezas ───────────────────────────────────────────────────────────────
  if (!pol.busca && intencion !== 'identificacion_moto' && intencion !== 'saludo') return derivar('Le paso tu mensaje al equipo.', 'intención sin política comercial: ' + intencion);
  const todas = itemsActuales(estado);
  if (!todas.length) {
    // 3.2.5: «¿A cuánto lo tienes?» después de «mañana te lo consigo» + «¿cuántos conectores quieres?»: se pregunta por ESO.
    const pendiente = vivos.filter((c) => c.tema).at(-1);
    if (pendiente) {
      salida.compromisos_usados = [{ pieza: pendiente.tema, dicho: pendiente.texto, tipo: pendiente.tipo || null, en: pendiente.en }];
      return cerrar('aclarar', `¿Te refieres ${/a$/.test(pendiente.tema) ? 'a la' : 'al'} ${pendiente.tema} que quedamos en conseguirte?${estado.moto ? '' : ' Dime para qué moto es y te busco el precio.'}`, { motivo: 'retoma lo que la tienda quedó en conseguir (sin confirmar que llegó)' });
    }
    if (itemsDeOtrasMotos(estado).length && estado.moto) return cerrar('aclarar', `Anotado, ${estado.moto.texto}. ¿Qué pieza necesitas para esa?`);
    if (estado.moto?.modelo) return cerrar('aclarar', `Perfecto, para tu ${estado.moto.texto}. ¿Qué piezas necesitas?`);
    return cerrar('aclarar', '¿Qué pieza necesitas? Si puedes, dime también la marca y el modelo de la moto.');
  }
  // 3.2.1: «de esos dos solamente uno» sin decir cuál: se pregunta (no se adivina el lado).
  if (a.pedido.operaciones.some((o) => o.tipo === 'uno_de_dos')) {
    const par = todas.filter((x) => x.estado !== 'eliminado' && (x.de_par || x.lado));
    const k = par.at(-1)?.k, del = par.filter((x) => x.k === k);
    if (del.length >= 2) {
      const opc = del.map((x) => x.lado || x.posicion).filter(Boolean);
      return cerrar('aclarar', `¿Cuál de los dos quieres${opc.length === 2 ? ': el ' + opc[0] + ' o el ' + opc[1] : ''}?`);
    }
  }
  // Qué se cotiza: lo nuevo; toda la lista si pidió el total, modificó o solo dijo la moto.
  // 2.9.2.1: si ya se le cotizó algo de esta moto, lo que agregue se cotiza con lo anterior (total acumulado).
  const yaCotizado = todas.some((x) => x.estado === 'cotizado' && !nuevos.some((n) => n.id === x.id));
  const todaLaLista = a.pedido.operaciones.length || ['solicitud_cotizacion', 'identificacion_moto', 'saludo'].includes(intencion) || !nuevos.length || yaCotizado;
  const aCotizar = (todaLaLista ? todas : nuevos.filter((x) => x.estado !== 'eliminado')).filter((x) => !frenadas.has(x.id));
  if (!aCotizar.length) return derivar('Eso lo está atendiendo un compañero; le paso tu mensaje para que te responda.', 'compromiso previo de un vendedor');

  // Sin la moto no se cotiza una pieza que depende de ella (aunque salga UNA): se pregunta, una vez.
  // 3.1.2-B: marca + cc sin modelo («TVS 125») tampoco alcanza: la marca del filtro es la del REPUESTO y salían piezas de
  // otra moto (centro de PLATINA para «TVS 125»). Se pregunta el modelo.
  // (Si antes hay que aclarar el nombre de la pieza —«resbalón»—, eso va primero, como antes.)
  // 3.2.2-A: «¿es la misma pieza?» con dos piezas distintas pedidas: no se afirma ninguna equivalencia; se dice que hay que verificarlo.
  const distintas = [...new Map(itemsActuales(estado).map((x) => [x.k, x])).values()];
  if (estado.misma_pieza && distintas.length >= 2 && !a.pedido.items.length) {
    const [p1, p2] = distintas.slice(-2).map((x) => (esFemenino(x.k) ? 'la ' : 'el ') + minusc(x.nombre));
    return cerrar('aclarar', `No te puedo confirmar que sean la misma pieza: ${p1} y ${p2} aparecen como piezas diferentes en el inventario. Para no darte una equivocada, ${estado.moto?.modelo ? 'lo verifico con el equipo.' : '¿qué modelo es tu moto? Así verifico cuál corresponde.'}`);
  }
  const aclaraPieza = aCotizar.some((x) => x.aclarar_termino || x.ambiguo_cantidad);
  const motoDesconocida = !estado.moto || (estado.moto.estado === 'solo_marca' && !estado.moto.modelo_texto && (!estado.moto.cc || !aclaraPieza));
  // 3.2.1: lo que se pide POR MEDIDA (goma 90/90-19, batería de 6.5) no depende de la moto: se busca por la medida.
  const porMedida = (x) => (x.k === 'goma' && x.specs?.goma) || (x.k === 'bateria' && x.specs?.amperaje);
  const dependen = aCotizar.filter((x) => x.k !== 'codigo' && !porMedida(x));
  if (motoDesconocida && dependen.length && dependen.length === aCotizar.length) {
    const yaPreg = /para que moto|de que moto|u otro modelo|que modelo de/.test(plano(estado.ultimo_nuestro?.texto || estado.ultima_respuesta?.texto || ''));
    // 3.2.2 — buscar antes de preguntar o derivar (caso real 98d93: «motor TVS» + «muela del selector» → 0 búsquedas).
    // Con la MARCA de la moto se consulta el inventario de esa marca (filtro de Ventas) y, con los modelos que nombran las
    // descripciones de los candidatos, se pregunta SOLO lo que los distingue. Los candidatos salen como opciones por aclarar:
    // precio y existencia de ahora, sin confirmar compatibilidad ni elegir una (no se asume que toda TVS 125 es Stryker 125).
    const marcaInv = estado.moto?.marca && meta.marcas.some((m) => m.k === plano(estado.moto.marca).replace(/ /g, ''));
    if (marcaInv && fuente?.buscar && !aclaraPieza) {
      const cot = await cotizar(dependen, { exploracion: true });
      const exTodo = exploracionPorMarca(cot, estado.moto);
      // 3.2.2-A: con una pieza ACTIVA (el cliente pasó de la muela a «¿tienen la horquilla?») se responde por ESA pieza;
      // lo anterior queda pendiente y nunca se ofrece como equivalente.
      const activas = (estado.activa?.ids || []).filter((id) => dependen.some((x) => x.id === id));
      const foco = activas.length && activas.length < dependen.length ? activas : null;
      const ex = foco ? exploracionPorMarca({ lineas: cot.lineas.filter((l) => foco.includes(l.item_id)) }, estado.moto) : exTodo;
      const piezaNueva = estado.activa?.en === ahora && (estado.transiciones || []).at(-1)?.en === ahora; // cambió/sumó pieza en ESTE mensaje
      const cambioPieza = !!(foco && estado.activa?.en === ahora) || piezaNueva;
      const tipoPieza = (x) => { const d = plano(x.descripcion || x.nombre); const corte = d.search(new RegExp('\\(|\\b' + plano(estado.moto.marca) + '\\b|\\d')); return (corte > 0 ? d.slice(0, corte) : d).trim().split(' ').slice(0, 3).join(' '); };
      if (foco && !ex.candidatos.length && exTodo.candidatos.length) {
        const nivA = (salida.busquedas || []).filter((b) => foco.includes(b.item_id)).flatMap((b) => b.niveles || []);
        const falloA = nivA.some((v) => v.error) && !nivA.some((v) => v.resultados > 0);
        const otraA = [...new Map(nivA.flatMap((v) => v.descartados || []).filter((d) => /otra pieza/.test(d.motivo || '')).map((d) => [d.codigo, d])).values()];
        estado.moto = { ...estado.moto, modelos_vistos: [...new Set([...(estado.moto.modelos_vistos || []), ...exTodo.bases])] };
        for (const l of cot.lineas) {
          const activa = foco.includes(l.item_id);
          Object.assign(l, { estado: activa ? 'no_encontrado' : 'requiere_aclaracion', estado_texto: activa ? 'no registrada con ese nombre' : 'pendiente (otra pieza; falta el modelo)', en_provisional: false, en_confirmado: false, importe: 0,
            opciones: activa ? [] : exTodo.candidatos.filter((x) => x.item_id === l.item_id).map((x) => x.opcion), pieza_activa: activa });
        }
        cot.subtotal_provisional = 0; cot.subtotal_confirmado = 0;
        salida.cotizacion = cot;
        salida.exploracion = { motivo: 'pieza activa nueva con moto solo con marca: se busca la pieza activa antes de responder', marca: estado.moto.marca, cc: estado.moto.cc || null,
          pieza_activa: dependen.filter((x) => foco.includes(x.id)).map((x) => x.nombre), resultado: falloA ? 'consulta_fallida' : 'no_registrado',
          candidatos: [], pendientes: exTodo.candidatos.map((x) => x.codigo), modelos: exTodo.modelos, descartados: otraA.slice(0, 4).map((d) => ({ codigo: d.codigo, motivo: d.motivo })),
          consultas: (salida.busquedas || []).reduce((n, b) => n + (b.niveles || []).filter((v) => v.resultados != null && !v.cache).length, 0) };
        const l0 = dependen.find((x) => foco.includes(x.id)), que = (esFemenino(l0.k) ? 'la ' : 'el ') + minusc(l0.nombre);
        const nota = otraA.length ? ` (aparece ${String(otraA[0].descripcion || '').toLowerCase().replace(/\s+/g, ' ').trim()}, que es otra pieza)` : '';
        const otras = [...new Set(exTodo.candidatos.map(tipoPieza).filter(Boolean))];
        const cc = estado.moto.cc ? ' ' + estado.moto.cc : '';
        const o = (l) => l.length > 1 ? l.slice(0, -1).join(', ') + ' o ' + l.at(-1) : l[0];
        if (falloA) return derivar(`No pude consultar ${que} en el inventario ahora mismo. Le paso tu mensaje al equipo para que te lo confirme.`, 'consulta de la pieza activa fallida');
        return cerrar('aclarar', `Busqué ${que} para ${estado.moto.marca} y no me aparece registrada con ese nombre${nota}. Lo que me aparece para ${estado.moto.marca} es ${o(otras)}, pero ${otras.length > 1 ? 'son piezas diferentes' : 'es otra pieza'}. ${exTodo.modelos.length ? `¿Tu ${estado.moto.marca}${cc} es ${o(exTodo.modelos)} u otro modelo? Así lo verifico.` : `¿Qué modelo es tu ${estado.moto.marca}${cc}? Así lo verifico.`}`);
      }
      salida.exploracion = { motivo: 'moto solo con marca: búsqueda por marca antes de preguntar el modelo', marca: estado.moto.marca, cc: estado.moto.cc || null,
        candidatos: ex.candidatos.map((x) => x.codigo), modelos: ex.modelos, consultas: (salida.busquedas || []).reduce((n, b) => n + (b.niveles || []).filter((v) => v.resultados != null && !v.cache).length, 0) };
      if (ex.candidatos.length) {
        estado.moto = { ...estado.moto, modelos_vistos: [...new Set([...(estado.moto.modelos_vistos || []), ...ex.bases])] };
        for (const it of estado.items) if (cot.lineas.some((l) => l.item_id === it.id)) it.estado_cotizacion = exTodo.candidatos.some((x) => x.item_id === it.id) ? 'requiere_aclaracion' : 'no_encontrado';
        for (const l of cot.lineas) Object.assign(l, { estado: 'requiere_aclaracion', estado_texto: 'por aclarar (falta el modelo)', en_provisional: false, en_confirmado: false, importe: 0,
          opciones: exTodo.candidatos.filter((x) => x.item_id === l.item_id).map((x) => x.opcion), ...(foco ? { pieza_activa: foco.includes(l.item_id) } : {}) });
        cot.subtotal_provisional = 0; cot.subtotal_confirmado = 0;
        salida.cotizacion = cot;
        // Ya se preguntó: solo se vuelve a preguntar si el dato nuevo (los cc) acotó los modelos; si no, una persona.
        const firma = ex.modelos.join('|') + '#' + ex.candidatos.map((x) => x.codigo).join('|');
        const acotoAntes = !!estado.moto.pregunta_modelo;
        const acoto = (estado.moto.pregunta_modelo && estado.moto.pregunta_modelo !== firma) || cambioPieza
          || !acotoAntes; // 3.2.5: «dime para qué moto es» se contestó con la pieza y la marca: aún no se ha preguntado el modelo
        estado.moto = { ...estado.moto, pregunta_modelo: firma };
        if (yaPreg && !acoto) return derivar('Le paso tu mensaje al equipo para que te confirme cuál corresponde a tu moto.', `moto sin modelo después de preguntar; candidatos ${salida.exploracion.candidatos.join(', ')}`);
        // 3.2.2-A: la pieza pedida que no salió se dice (no desaparece de la respuesta) y su línea queda «no encontrado».
        const sinCand = cot.lineas.filter((l) => !exTodo.candidatos.some((x) => x.item_id === l.item_id));
        for (const l of sinCand) Object.assign(l, { estado: 'no_encontrado', estado_texto: 'no registrada con ese nombre', opciones: [] });
        const faltan = sinCand.map((l) => (esFemenino(l.k) ? 'la ' : 'el ') + minusc(l.nombre));
        return cerrar('aclarar', preguntaModeloConCandidatos(ex, estado.moto) + (faltan.length && !foco ? ` ${faltan.join(' y ').replace(/^./, (c) => c.toUpperCase())} no me aparece${faltan.length > 1 ? 'n' : ''} registrad${faltan.length > 1 ? 'as' : 'a'} para ${estado.moto.marca}.` : ''));
      }
      // Se buscó y no apareció: se dice así (no registrado ≠ agotado ≠ consulta fallida), con lo descartado por ser otra pieza.
      const niveles = (salida.busquedas || []).flatMap((b) => b.niveles || []);
      const fallo = niveles.some((v) => v.error) && !niveles.some((v) => v.resultados > 0);
      const otra = [...new Map(niveles.flatMap((v) => v.descartados || []).filter((d) => /otra pieza/.test(d.motivo || '')).map((d) => [d.codigo, d])).values()];
      const agot = niveles.some((v) => (v.aceptados || []).length) && !ex.candidatos.length;
      salida.exploracion.resultado = fallo ? 'consulta_fallida' : agot ? 'agotado' : 'no_registrado';
      salida.exploracion.descartados = otra.slice(0, 4).map((d) => ({ codigo: d.codigo, motivo: d.motivo }));
      if (!fallo && !agot && (!yaPreg || piezaNueva)) {
        const l0 = (foco && dependen.find((x) => foco.includes(x.id))) || dependen[0], que = (esFemenino(l0.k) ? 'la ' : 'el ') + minusc(l0.nombre);
        const nota = otra.length ? ` (aparece ${String(otra[0].descripcion || '').toLowerCase().replace(/\s+/g, ' ').trim()}, que es otra pieza)` : '';
        return cerrar('aclarar', `Busqué ${que} para ${estado.moto.marca} y no me aparece en el inventario${nota}. ¿Qué modelo es tu ${estado.moto.marca}? Así lo verifico.`);
      }
    }
    if (yaPreg) return derivar('Le paso tu mensaje al equipo para que te confirme.', 'moto sin identificar después de preguntar');
    return cerrar('aclarar', preguntaMoto(dependen.map((x) => ({ k: x.k, nombre: x.nombre, lado: x.lado })), estado.moto));
  }
  const cot = await cotizar(aCotizar);
  // ¿Falta de verdad la moto? Solo si sin ella no se pudo resolver y no se preguntó ya.
  const motoInsuficiente = !estado.moto || (estado.moto.estado === 'solo_marca' && !estado.moto.modelo_texto && (!estado.moto.cc || !aclaraPieza));
  const medidaDe = new Set(aCotizar.filter(porMedida).map((x) => x.id));
  const faltaMoto = motoInsuficiente && cot.lineas.filter((l) => !medidaDe.has(l.item_id)).some((l) => ['requiere_aclaracion', 'no_encontrado'].includes(l.estado)
    || (l.en_provisional && l.evidencia?.compatibilidad === 'sin_moto' && conceptoPorClave(l.k)?.k !== 'codigo' && (l.opciones || []).length > 1));
  const yaPregunto = /para que moto|de que moto/.test(plano(estado.ultimo_nuestro?.texto || estado.ultima_respuesta?.texto || ''));
  if (faltaMoto && !cot.lineas.some((l) => l.en_provisional && (l.opciones || []).length <= 1)) {
    if (yaPregunto) return derivar('Le paso tu mensaje al equipo para que te confirme.', 'moto sin identificar después de preguntar');
    salida.cotizacion = cot;
    return cerrar('aclarar', preguntaMoto(cot.lineas, estado.moto));
  }
  if (estado.moto?.estado === 'no_registrada' && !cot.lineas.some((l) => l.en_provisional || l.estado === 'agotado')) {
    salida.cotizacion = cot;
    estado.pendientes.push({ tipo: 'moto_no_registrada', moto: estado.moto.texto, en: ahora });
    const l0 = cot.lineas[0];
    const que = cot.lineas.length > 1 ? 'esas piezas' : l0?.nombre ? `${esFemenino(l0.k) ? 'la' : 'el'} ${minusc(l0.nombre)}` : 'la pieza';
    // 2.9.2.5: si ya dijo la marca, no se le vuelve a preguntar: una persona confirma con lo pendiente.
    // 3.2.3: la marca que DIJO el cliente vale aunque el catálogo no la tenga («Haojue»): no se le vuelve a preguntar.
    const sinNada = estado.items.filter((x) => cot.lineas.some((l) => l.item_id === x.id && ['no_encontrado', 'agotado'].includes(l.estado)));
    if (sinNada.some((x) => permiteAdaptar(prefDe(x)))) { const r = await conAlternativas(sinNada); if (r) return r; }
    // 3.2.3-A: no se ofrece «uno parecido» a quien rechazó adaptar o pidió el original.
    const rechaza = sinNada.some((x) => { const p = prefDe(x); return p && (p.adaptacion === false || (p.original === true && !p.condicion)); });
    if (estado.moto.marca || estado.moto.marca_declarada) return derivar(`No encontré ${que} para la ${estado.moto.texto} en el sistema. Le paso tu pedido a una persona del equipo para que lo revise.${rechaza ? '' : ` Si te sirve ${sinNada.some((x) => esFemenino(x.k)) && sinNada.length === 1 ? 'una parecida' : 'uno parecido'} de otra moto, dímelo y lo busco.`}`, 'moto no registrada con marca: ' + estado.moto.texto);
    return cerrar('aclarar', `No tengo registrada la ${estado.moto.texto} en el sistema. ¿De qué marca es? Así te confirmo ${que}.`);
  }
  // 3.2.3: nada de lo pedido apareció y el cliente acepta algo parecido: alternativas por revisar (no la cotización de «no hay»).
  if (cot.lineas.length && cot.lineas.every((l) => ['no_encontrado', 'agotado'].includes(l.estado))) {
    const r = await conAlternativas(estado.items.filter((x) => cot.lineas.some((l) => l.item_id === x.id)));
    if (r) return r;
  }
  return supervisarYCerrar(cot, (c) => textoCotizacion(c, { sinCentavos: op.sinCentavos, moto: estado.moto, avisos: salida.avisos }), null);

  // ── Ayudantes (usan el estado del turno) ─────────────────────────────────
  async function cotizar(items, { exploracion = false } = {}) {
    const t0 = performance.now();
    const ctx = { exploracion, fuente, moto: estado.moto, cache: new Map(), contador, presupuesto: { ...PRESUPUESTO, ...(op.presupuesto || {}) },
      ahora, empresa: entrada.empresa || null, marcasProducto: new Set(meta.marcas.map((m) => m.k)), presentacionesDetalle: new Map(), conocimiento: entrada.conocimiento || null, dichos: estado.dichos || [] };
    let busquedas = await buscarVarios(items, ctx);
    // El precio que dio una persona ayuda a escoger entre opciones (no lo autoriza: se vuelve a verificar).
    busquedas = busquedas.map((b, i) => desempatarConPrecioInformado(b, items[i]));
    rend.busqueda_ms += performance.now() - t0;
    const t1 = performance.now();
    let c = armarCotizacion(items, busquedas, { empresa: entrada.empresa, ahora });
    if (op.verificarAntesDeResponder && fuente?.buscar) c = await verificarFinal(c, ctx);
    for (const l of c.lineas) if (estado.moto) l.moto = { texto: estado.moto.texto || null, marca: estado.moto.marca || null, modelo: estado.moto.modelo || null, cc: estado.moto.cc || null, estado: estado.moto.estado || null };
    rend.validacion_ms += performance.now() - t1;
    salida.busquedas = items.map((it, i) => ({ item_id: it.id, nombre: it.nombre, estado: busquedas[i].estado, niveles: busquedas[i].niveles,
      descartados: busquedas[i].descartados, opciones: busquedas[i].opciones, consultas: busquedas[i].consultas, conocimiento: busquedas[i].conocimiento || [],
      elegido: busquedas[i].resultado ? { codigo: busquedas[i].resultado.codigo, descripcion: busquedas[i].resultado.descripcion, compat: busquedas[i].resultado.compat, dudas: busquedas[i].resultado.dudas } : null }));
    for (const [i, it] of items.entries()) {
      const real = estado.items.find((x) => x.id === it.id);
      if (real) {
        real.resultado = busquedas[i].resultado ? { ...busquedas[i].resultado } : null; real.estado = 'cotizado'; real.estado_cotizacion = busquedas[i].estado;
        // Las opciones ofrecidas quedan para entender «la de 5 pines», «la de 100 BM150».
        real.opciones = (busquedas[i].opciones || []).map((o) => ({ codigo: o.codigo, descripcion: o.descripcion }));
      }
      if (['pendiente_variante', 'no_encontrado', 'requiere_revision', 'sin_precio_valido', 'posible_alternativa'].includes(busquedas[i].estado)) {
        estado.pendientes.push({ tipo: busquedas[i].estado, item_id: it.id, nombre: it.nombre, en: ahora });
      }
    }
    return c;
  }
  function desempatarConPrecioInformado(b, item) {
    if (b.estado !== 'requiere_aclaracion' || !b.opciones?.length) return b;
    const inf = estado.precios_informados.filter((p) => !p.pieza || p.pieza === item.id).at(-1);
    if (!inf) return b;
    const igual = b.opciones.filter((o) => o.existencia > 0 && o.precio?.centavos === inf.monto * 100);
    if (igual.length !== 1) return b;
    const o = igual[0];
    return { ...b, estado: o.dudas?.length ? 'pendiente_variante' : 'disponible',
      resultado: { codigo: o.codigo, descripcion: o.descripcion, existencia: o.existencia, precio: o.precio, compat: o.compat, dudas: [...(o.dudas || []), ...(item.complemento ? [] : [])],
        consultado_en: ahora, fuente: fuente?.nombre, empresa: entrada.empresa || null, desempate: 'coincide con el precio que dio una persona del equipo' },
      opciones: [] };
  }
  async function verificarFinal(c, ctx) {
    // Antes de responder se relee cada precio que va en el texto (sin caché).
    const cambios = [];
    for (const l of c.lineas.filter((x) => x.en_provisional && x.codigo)) {
      let filas = null;
      try { filas = await fuente.buscar({ termino: l.codigo, marca: null, modelo: null, incluirCero: true, limite: 5 }); contador.n++; } catch { filas = null; }
      const f = (filas || []).find((x) => x.codigo === l.codigo);
      let detalle = null;
      if (f && fuente.presentaciones) { try { detalle = (await fuente.presentaciones([f.id]))?.get(f.id) || null; contador.n++; } catch { detalle = null; } }
      const precioNuevo = f ? precioVenta(f, detalle).centavos : NaN;
      const existNueva = f ? Math.max(0, Number(f.existencia) || 0) : 0;
      if (!f || precioNuevo !== l.precio_unitario || existNueva !== l.cantidad_disponible) {
        cambios.push({ codigo: l.codigo, antes: { precio: l.precio_unitario, existencia: l.cantidad_disponible }, ahora: f ? { precio: precioNuevo, existencia: existNueva } : null });
        if (!f || !(existNueva > 0)) Object.assign(l, { estado: f ? 'agotado' : 'requiere_revision', en_provisional: false, en_confirmado: false, importe: 0, cantidad_disponible: existNueva });
        else if (!Number.isInteger(precioNuevo)) Object.assign(l, { estado: 'sin_precio_valido', en_provisional: false, en_confirmado: false, importe: 0 });
        else {
          const cant = l.estado === 'existencia_insuficiente' || existNueva < l.cantidad_solicitada ? Math.min(existNueva, l.cantidad_solicitada) : l.cantidad_solicitada;
          if (existNueva < l.cantidad_solicitada) Object.assign(l, { estado: 'existencia_insuficiente', en_confirmado: false });
          Object.assign(l, { precio_unitario: precioNuevo, importe: precioNuevo * cant, cantidad_disponible: existNueva });
          l.evidencia = { ...l.evidencia, precio_centavos: precioNuevo, existencia: existNueva, consultado_en: ahora };
        }
      }
    }
    if (cambios.length) {
      salida.cambios_detectados = cambios;
      c.subtotal_confirmado = c.lineas.filter((l) => l.en_confirmado).reduce((s, l) => s + l.importe, 0);
      c.subtotal_provisional = c.lineas.filter((l) => l.en_provisional).reduce((s, l) => s + l.importe, 0);
    }
    return c;
  }
  function supervisarYCerrar(c, renderizar, decisionFija) {
    // Una persona del equipo dio OTRO precio para esa pieza (negociación): Luna no lo contradice.
    const negociada = c.lineas.find((l) => l.en_provisional && estado.precios_informados.some((p) => p.por === 'persona' && (p.pieza === l.item_id || !p.pieza)
      && Number.isFinite(p.monto) && Math.round(p.monto * 100) !== l.precio_unitario && ahora - p.en < 7 * 86400000));
    if (negociada) { salida.cotizacion = c; return derivar('Eso lo está atendiendo un compañero; le paso tu mensaje para que te responda.', 'precio distinto dado por una persona del equipo'); }
    const t0 = performance.now();
    const r0 = renderizar(c);
    rend.respuesta_ms += performance.now() - t0;
    const t1 = performance.now();
    const sup = supervisar({ cotizacion: c, texto: r0.texto, menciona: r0.menciona, ahora, empresa: entrada.empresa, moto: estado.moto, renderizar });
    rend.supervision_ms += performance.now() - t1;
    salida.cotizacion = sup.cotizacion;
    salida.supervisor = { autorizada: sup.autorizada, comprobaciones: sup.comprobaciones, bloqueadas: sup.bloqueadas, autorizadas: sup.autorizadas || [], retiradas: sup.retiradas };
    estado.cotizaciones.push({ en: ahora, subtotal_provisional: sup.cotizacion.subtotal_provisional, subtotal_confirmado: sup.cotizacion.subtotal_confirmado,
      lineas: sup.cotizacion.lineas.map((l) => ({ item_id: l.item_id, codigo: l.codigo, estado: l.estado, precio: l.precio_unitario })) });
    estado.cotizaciones = estado.cotizaciones.slice(-10);
    if (!sup.autorizada) return derivar(null, 'supervisor: ' + sup.bloqueadas.map((b) => b.motivo).join('; '));
    const lin = sup.cotizacion.lineas;
    const decision = decisionFija || (lin.every((l) => l.estado === 'disponible') ? 'cotizar'
      : lin.some((l) => l.en_provisional) ? 'cotizar_parcial'
      : lin.some((l) => l.estado === 'requiere_aclaracion') ? 'aclarar'
      : lin.some((l) => ['agotado', 'no_encontrado'].includes(l.estado)) ? 'responder' : 'derivar');
    if (decision === 'derivar') estado.pendientes.push({ tipo: 'derivacion', motivo: 'nada cotizable', en: ahora });
    return cerrar(decision, sup.texto);
  }
}

export { preguntaAclaracion };
const minusc = (s) => s.charAt(0).toLowerCase() + s.slice(1);

// ── 3.2.2: exploración por marca ─────────────────────────────────────────
/** Candidatos (con existencia y precio) de una cotización hecha solo con la marca, y los modelos que nombran sus descripciones. */
export function exploracionPorMarca(cot, moto, meta = null) {
  const candidatos = [];
  for (const l of cot?.lineas || []) {
    const ops = (l.opciones || []).length ? l.opciones : l.codigo ? [{ codigo: l.codigo, descripcion: l.descripcion, existencia: l.cantidad_disponible, precio: l.precio_unitario, dudas: l.dudas || [] }] : [];
    for (const o of ops) {
      const c = Number.isInteger(o.precio) ? o.precio : o.precio?.centavos;
      if (!(o.existencia > 0) || !(Number.isInteger(c) && c > 0)) continue; // agotado o sin precio: no se ofrece
      candidatos.push({ item_id: l.item_id, k: l.k, nombre: l.nombre, codigo: o.codigo, descripcion: o.descripcion, precio: c, opcion: { ...o, precio: c } });
    }
  }
  // 3.2.5: con los cc dichos («TVS 125»), lo que nombra OTRO cilindraje («MANIFOR APACHE 160/180») no es candidato si hay de los suyos.
  if (moto?.cc) {
    const ccs = (d) => [...String(d || '').matchAll(/(?<!\d)(\d{2,3})(?!\d)/g)].map((m) => m[1]).filter((n) => +n >= 50 && +n <= 400);
    const suyos = new Set(candidatos.filter((x) => ccs(x.descripcion).includes(String(moto.cc))).map((x) => x.item_id));
    for (let i = candidatos.length - 1; i >= 0; i--) { const n = ccs(candidatos[i].descripcion); if (suyos.has(candidatos[i].item_id) && n.length && !n.includes(String(moto.cc))) candidatos.splice(i, 1); }
  }
  // Modelos nombrados en las descripciones («STRYKER/SPORT100»), por familia; con los cc de la moto, solo los que coinciden.
  const fam = new Map();
  for (const x of candidatos) {
    const ws = plano(x.descripcion).split(' ').filter(Boolean);
    for (let i = 0; i < ws.length; i++) {
      for (const k of [ws[i] + (ws[i + 1] || ''), ws[i]]) {
        const m = MODELOS_CONOCIDOS.get(k);
        if (!m) continue;
        const cc = m.cc || (/^\d{3}$/.test(ws[i + 1] || '') ? ws[i + 1] : null);
        if (moto?.cc && cc && cc !== String(moto.cc)) break;
        const prev = fam.get(m.base);
        if (!prev || (!prev.cc && cc)) fam.set(m.base, { nombre: m.nombre, cc });
        break;
      }
    }
  }
  return { candidatos, bases: [...fam.keys()], modelos: [...fam.values()].map((m) => titulo(m.cc && !plano(m.nombre).includes(m.cc) ? m.nombre + ' ' + m.cc : m.nombre)) };
}
const MODELOS_CONOCIDOS = new Map();
/** Lo llama atenderTurno con los modelos del inventario (una vez por meta). */
function registrarModelos(meta) { for (const m of meta?.modelos || []) if (!MODELOS_CONOCIDOS.has(m.k)) MODELOS_CONOCIDOS.set(m.k, m); }
const titulo = (t) => String(t).toLowerCase().replace(/(^|[\s/])([a-z])/g, (_, a, b) => a + b.toUpperCase()).replace(/(\d)\s*([a-z])/gi, '$1$2');
function preguntaModeloConCandidatos(ex, moto) {
  const marca = moto.marca, cc = moto.cc ? ' ' + moto.cc : '';
  const lista = ex.candidatos.slice(0, 3).map((x) => `${String(x.descripcion || x.nombre).toLowerCase().replace(/\s+/g, ' ').trim()} (${dinero(x.precio)})`);
  const o = (l) => l.length > 1 ? l.slice(0, -1).join(', ') + ' o ' + l.at(-1) : l[0];
  const dudoso = [...new Set(ex.candidatos.filter((x) => (x.opcion?.dudas || []).some((d) => /el catálogo l[ao] llama/.test(d))).map((x) => minusc(x.nombre)))];
  const intro = dudoso.length ? `Con el nombre «${dudoso[0]}» no me aparece; lo más parecido para ${marca} es ${o(lista)}, y falta confirmar que sea esa pieza.` : ex.candidatos.length === 1 ? `Para ${marca} aparece ${lista[0]}.` : `Para ${marca} aparecen varias opciones: ${lista.join('; ')}.`;
  const pregunta = ex.modelos.length ? `¿Tu ${marca}${cc} es ${o(ex.modelos)} u otro modelo? Te pregunto porque cambian según el modelo.` : `¿Qué modelo de ${marca}${cc} es tu moto? Así te confirmo cuál corresponde.`;
  return intro + ' ' + pregunta;
}
