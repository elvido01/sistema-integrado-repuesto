// Luna 3.2.6 — UN TURNO de un canal que no es WhatsApp (hoy: TikTok). NO es otro agente: prepara la entrada del canal, llama al MISMO
// orquestador (orquestarTurno: memoria, GPT-6 Luna, inventario, supervisor) y completa lo que el canal necesita. Nunca envía nada.
//
//   mensajes del canal → videos → ¿a qué responde lo corto? → piezas que nadie entiende → orquestador → evidencia del catálogo
//   → respuesta o sugerencia interna → OPORTUNIDAD (siempre queda registrado qué se pidió y qué falta)
//
// Con una persona atendiendo no se contesta: se deja la sugerencia y la solicitud nueva queda anotada. Fuera de horario se trabaja
// igual (lo que cambia es que no se promete que alguien contesta ahora).
import { orquestarTurno, estadoInicial2922 } from '../luna2922/orquestador.mjs';
import { analizarMensaje } from '../luna29/motor.mjs';
import { prepararMetadatos } from '../luna29/moto.mjs';
import { unirDiccionario, conceptoDeDescripcion, conceptoPorClave, CONCEPTOS, CONCEPTOS_CANAL, ENTRADAS_CANAL } from '../luna29/diccionario.mjs';
import { piezasNombradas } from '../luna29/intencion.mjs';
import { diccionarioDe } from '../luna31/conocimiento.mjs';
import { plano, singular } from '../luna29/texto.mjs';
import { capacidades, entradaDe, puedeResponder, recortar } from './canales.mjs';
import { resolverVideo, propuestaPublicacion } from './videos.mjs';
import { clasificarConversacion, leerMensaje, accionPara, PAUSA_HUMANA_MS } from './pendientes.mjs';

export const VERSION_326 = 'luna-3.2.6';
const TODOS = [...CONCEPTOS, ...CONCEPTOS_CANAL];
const lista = (xs, y = 'y') => (xs.length > 1 ? xs.slice(0, -1).join(', ') + ` ${y} ` + xs.at(-1) : xs[0] || '');
const FEM = /^(?:culata|botella|leva|careta|bomba|banda|goma|mica|junta|tapa|cadena|bujia|bateria|bobina|catalina|corona|manecilla|palanca|cola|estrella|valvula|horquilla)/;
const PLURAL = (n) => /s$/.test(plano(n).split(' ')[0]);
const art = (n) => (FEM.test(plano(n)) ? (PLURAL(n) ? 'las' : 'la') : PLURAL(n) ? 'los' : 'el');
const conArt = (n) => `${art(n)} ${n}`;
const UBICACION = /\b(?:(?:en )?donde (?:son|estan|es|queda\w*|se ubican|estan ubicados)|ubicacion|(?:cual es )?(?:la|su) direccion|en que parte (?:estan|son))\b/;
const DEICTICO = /\b(?:disponible|precio|cuanto|cuesta|vale|lo tienen?|la tienen?|es[ea]|est[ea]|eso|hay)\b/;
const DONDE_CONSEGUIR = /\b(?:donde|quien|algun lugar)\b.*\b(?:consegu\w*|consig\w*|encontrar\w*|tenga|venda\w*|comprar\w*)\b/;
const SI_VENDEN = /\b(?:venden?|venta|tienen?|trabajan)\b.*\b(?:repuestos?|piezas?|partes?)\b/;
const POSICION = { delantero: 'delantero', delantera: 'delantero', alante: 'delantero', trasero: 'trasero', trasera: 'trasero', atras: 'trasero' };
const ATRIBUTOS = [[/\breforzad[oa]s?\b/, 'reforzado', /REFORZ/i], [/\binvertid[oa]s?\b/, 'invertida', /INVERT|INVR|INV\./i], [/\bgraduables?\b/, 'graduable', /GRADUAB/i]];
const COMUNES = new Set(('completo completa original nuevo nueva moto motor pasola para tiene tienen precio cuanto esta este esa ese quiero necesito solo solamente saludos buenas buenos dias tardes noches amigo hermano gracias por favor '
  + 'delantero delantera trasero trasera atras alante izquierdo derecho derecha izquierda saliendo sale disponible parte pieza piezas repuesto repuestos goma color negro rojo azul blanco modelo marca').split(' '));

function distancia(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
const esAnio = (w) => /^(?:199\d|20[0-3]\d)$/.test(w), esCc = (w) => /^\d{2,4}$/.test(w) && +w >= 50 && +w <= 1300 && !esAnio(w);

/** Palabra puesta donde va la pieza y que ni el diccionario ni el catálogo conocen («el juego gastos 200», «liderazgo delantero»). No se inventa qué es. */
export function piezaDesconocida(texto, { meta }) {
  const ws = plano(texto).replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean);
  const conocida = (w) => COMUNES.has(w) || meta.palabras.has(w) || piezasNombradas(w, TODOS).length > 0;
  const cc = ws.find(esCc) || null, anio = ws.find(esAnio) || null;
  for (let i = 0; i < ws.length; i++) {
    const j = ['de', 'del', 'para'].includes(ws[i + 1]) ? i + 2 : i + 1;
    if (/^(?:juegos?|jgo|kit|set)$/.test(ws[i]) && /^[a-z]{4,}$/.test(ws[j] || '') && !conocida(ws[j])) return { tipo: 'juego', palabra: ws[j], cc, anio };
    if (POSICION[ws[i + 1]] && /^[a-z]{5,}$/.test(ws[i]) && !conocida(ws[i])) return { tipo: 'posicion', palabra: ws[i], posicion: POSICION[ws[i + 1]], cc, anio };
  }
  return null;
}

/** Aclaración concreta con lo que SÍ hay en el catálogo (nunca dice qué era la palabra). */
async function aclararDesconocida(p, { meta, fuente, moto }) {
  const s = singular(p.palabra), traza = [];
  // ¿Se parece a una marca o modelo registrados? («gastos» ~ GATO). Solo se pregunta.
  const cerca = moto?.modelo ? null : [...meta.palabras].filter((w) => /^[a-z]{4,}$/.test(w)).map((w) => ({ w, d: Math.min(distancia(s, w), distancia(p.palabra, w)) }))
    .filter((x) => x.d <= (s.length >= 7 ? 2 : 1)).sort((a, b) => a.d - b.d || b.w.length - a.w.length)[0]?.w || null;
  const buscar = async (termino) => { const f = await fuente.buscar({ termino, limite: 60 }); traza.push({ termino, resultados: f.length }); return f; };
  let filas = [];
  const familia = moto?.modelo ? plano(moto.modelo).split(/\s*\d/)[0].trim() : null;
  if (p.tipo === 'juego') { for (const t of ['juego', 'jgo', 'kit']) filas.push(...await buscar(t)); filas = filas.filter((f) => (!p.cc || f.descripcion.includes(p.cc)) && (!cerca || plano(f.descripcion + ' ' + (f.marca_nombre || '')).includes(cerca))); }
  else filas = (await buscar(p.posicion + (familia ? ' ' + familia : ''))).filter((f) => !moto?.cc || !/\d{3}/.test(f.descripcion) || f.descripcion.includes(moto.cc));
  const cuenta = new Map();
  for (const f of filas) {
    const c = conceptoDeDescripcion(f.descripcion), k = conceptoPorClave(c.k);
    if (!k || k.k === 'kit' || !(Number(f.existencia) > 0) || (p.tipo === 'juego' && !c.conjunto)) continue;
    cuenta.set(k.nombre, (cuenta.get(k.nombre) || 0) + 1);
  }
  const op = [...cuenta].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([n]) => n);
  const motoHip = cerca ? [cerca.charAt(0).toUpperCase() + cerca.slice(1), p.cc].filter(Boolean).join(' ') : null;
  let texto;
  if (p.tipo === 'juego') {
    const paraCual = motoHip || moto?.texto || null, anio = p.anio ? ` del ${p.anio}` : '';
    texto = motoHip ? `¿Es un juego para una ${motoHip}${anio}? ` : `¿De qué moto es el juego${p.cc || p.anio ? ` (me dices ${[p.cc, p.anio].filter(Boolean).join(', ')})` : ''}? `;
    texto += op.length ? `¿Cuál necesitas: ${op.map((o) => 'el de ' + o).join(', ')} u otro?` : '¿Qué piezas trae ese juego?';
    return { texto, falta: ['qué juego es', ...(paraCual && !motoHip ? [] : ['confirmar la moto'])], hipotesis: motoHip ? { moto: motoHip, por: `«${p.palabra}» se parece a una marca registrada (sin confirmar)` } : null, opciones: op, busquedas: traza };
  }
  texto = `¿A qué pieza ${p.posicion === 'delantero' ? 'delantera' : 'trasera'}${moto?.texto ? ` de la ${moto.texto}` : ''} te refieres con «${p.palabra}»?${op.length ? ` ¿${lista(op.map((o) => (art(o) === 'el' ? 'Al ' : 'A ' + art(o) + ' ') + o), 'o').replace(/, A/g, ', a').replace(/ o A/g, ' o a')}?` : ''}`;
  return { texto, falta: ['qué pieza es «' + p.palabra + '»'], hipotesis: null, opciones: op, busquedas: traza };
}

/** «CG x1000» con «250» dicho antes: familia + cilindrada = un modelo REGISTRADO (CG250). Si no está registrado, no se completa. */
export function completarModelo(texto, { meta, cc }) {
  if (!cc) return texto;
  return String(texto).replace(/\b([a-z]{2,3})\b(?! ?\d)/gi, (w) => (meta.porClave?.get(plano(w) + cc) ? w.toUpperCase() + cc : w));
}

// Marcas que son de MOTOS (las demás del catálogo —GTS, VINI, ENDURIX…— son marcas del repuesto y no dicen para qué moto es).
const MARCAS_MOTO = ['honda', 'yamaha', 'suzuki', 'kawasaki', 'loncin', 'tauro', 'tvs', 'bajaj', 'gato', 'x1000', 'haojue', 'jialing', 'zongshen', 'lifan', 'keeway', 'pulsar', 'platina', 'tremoto'];
/** Relación de una fila del catálogo con la moto del cliente, SOLO por lo que el catálogo registra. */
export function relacionDe(fila, moto) {
  if (!moto) return 'sin_moto';
  const t = plano([fila.descripcion, fila.marca_nombre, fila.modelo_nombre].join(' ')), junto = t.replace(/ /g, '');
  const modelo = moto.modelo || moto.modelo_texto || null, marca = moto.marca ? plano(moto.marca) : null;
  const mod = modelo ? plano(modelo).replace(/ /g, '') : null, conMarca = marca ? (' ' + t + ' ').includes(' ' + marca + ' ') : null;
  const conModelo = mod ? junto.includes(mod) || (moto.modelo && plano(fila.modelo_nombre || '').split(/[ ,·]+/).includes(plano(modelo).split(' ')[0]) && !/\d/.test(modelo)) : null;
  const deOtraMoto = marca && MARCAS_MOTO.some((x) => x !== marca && !(mod || '').includes(x) && (' ' + t + ' ').includes(' ' + x + ' '));
  if (conModelo && (conMarca !== false || !marca || !deOtraMoto)) return 'misma_moto';
  if (conModelo) return 'mismo_modelo_otra_marca';
  if (conMarca) return mod ? 'otra_moto_misma_marca' : 'misma_marca';
  return 'otra_moto';
}

/** Lo que hay en el catálogo de esa pieza (incluye existencia 0). Evidencia INTERNA: una pieza parecida no es una compatible. */
async function explorar(fuente, item, moto) {
  const c = conceptoPorClave(item.k), consultas = [];
  if (!c) return { pieza: item.nombre, consultas, filas: [] };
  const mapa = new Map();
  for (const termino of [...new Set([c.buscar[0], moto?.marca ? `${c.buscar[0]} ${moto.marca}` : null, moto?.modelo ? `${c.buscar[0]} ${moto.modelo}` : null].filter(Boolean))]) {
    try { const f = await fuente.buscar({ termino, limite: 60 }); consultas.push({ termino, resultados: f.length }); for (const x of f) mapa.set(x.codigo, x); }
    catch (e) { consultas.push({ termino, error: String(e?.message || e).slice(0, 60) }); }
  }
  const ORDEN = { misma_moto: 0, misma_marca: 1, mismo_modelo_otra_marca: 2, otra_moto_misma_marca: 3, sin_moto: 4, otra_moto: 5 };
  const filas = [...mapa.values()].filter((f) => conceptoDeDescripcion(f.descripcion, item.k).k === item.k)
    .map((f) => ({ codigo: f.codigo, descripcion: String(f.descripcion).trim(), existencia: Number(f.existencia) || 0, precio: Number(f.precio) || null, relacion: relacionDe(f, moto) }))
    .sort((a, b) => ORDEN[a.relacion] - ORDEN[b.relacion] || (b.existencia > 0) - (a.existencia > 0)).slice(0, 8);
  return { pieza: item.nombre, k: item.k, consultas, filas };
}

const PASA = /\b(?:le paso|lo paso|dejame confirmar|te confirm\w*|te respondo|tu mensaje al equipo)\b/;
/** ¿La respuesta no dice nada de lo que el cliente pidió? (entonces se compone una con la evidencia) */
function esGenerica(texto, piezas) {
  const t = plano(texto || '');
  if (!t) return true;
  if (piezas.some((p) => t.includes(plano(p).split(' ')[0].replace(/s$/, '')))) return false;
  return PASA.test(t) || /\bque pieza necesitas\b/.test(t);
}

const nuevoCanal = () => ({ videos: {}, procesados: [] });

/**
 * entrada = la de orquestarTurno (+ `filas` crudas opcionales para leer media_url). opc = { canal, humanoActivo, videos (deps de resolverVideo), orquestar }.
 * Devuelve lo mismo que orquestarTurno + { sugerencia_interna, oportunidad, canal326 }.
 */
export async function orquestarCanal(entrada, opc = {}) {
  const canal = opc.canal || entrada.conversacion?.canal, cap = capacidades(canal);
  if (!cap.implementado) throw new Error('canal sin adaptador: ' + canal);
  const conv = entrada.conversacion, ahora = entrada.ahora ?? Date.now(), fuente = entrada.fuentes.inventario, tienda = entrada.fuentes.tienda || null;
  if (!conv?.tenant_id || (entrada.mensaje.tenant_id && entrada.mensaje.tenant_id !== conv.tenant_id) || (conv.canal && conv.canal !== canal)) return { accion: 'omitir', decision: 'omitir', texto: null, bloqueo: 'seguridad', motivo: 'sesión cruzada: otra empresa u otro canal', estado: entrada.estado || null };
  const crudas = new Map((entrada.filas || []).map((f) => [f.id, f]));
  const leer = (m) => { const f = crudas.get(m.id); return entradaDe({ ...m, media_url: m.media_url || f?.media_url || null, tipo: f?.message_type || m.tipo }, canal); };
  const hist = (entrada.historial || []).filter((h) => !h.automatico).map(leer), msg = leer(entrada.mensaje);
  const estado = structuredClone(entrada.estado || estadoInicial2922({ tenant_id: conv.tenant_id, conversation_id: conv.id, canal }));
  estado.canal326 = { ...nuevoCanal(), ...(estado.canal326 || {}) };
  if (estado.canal326.procesados.includes(msg.id)) return { accion: 'omitir', decision: 'omitir', texto: null, duplicado: true, motivo: 'mensaje duplicado: ya se procesó', estado };
  estado.canal326.procesados = [...estado.canal326.procesados, msg.id].slice(-100);

  const meta = prepararMetadatos(entrada.fuentes.metadatos || {});
  meta.palabras = new Set([...meta.modelos, ...meta.marcas].flatMap((m) => plano(m.nombre).split(' ')).filter((w) => w.length >= 2));
  const dicEmpresa = [...(entrada.fuentes.diccionarioEmpresa || []), ...ENTRADAS_CANAL];
  const diccionario = unirDiccionario([...dicEmpresa, ...diccionarioDe(entrada.fuentes.conocimiento)]);
  const analizar = (t, contexto = {}) => analizarMensaje(t, { meta, diccionario, contexto });

  // Mensajes del cliente sin contestar: se leen juntos.
  let i = hist.length; while (i > 0 && hist[i - 1].quien === 'cliente') i--;
  const pend = hist.slice(i), turno = [...pend, msg], textos = turno.map((m) => m.texto_cliente).filter(Boolean);
  const anteriores = hist.slice(0, i), tiendaDijo = anteriores.filter((h) => h.quien !== 'cliente').at(-1) || null;
  const persona = hist.filter((h) => h.quien === 'vendedor').at(-1) || null;
  const humanoActivo = opc.humanoActivo ?? (!!persona && ahora - persona.cuando < PAUSA_HUMANA_MS);
  const abierta = entrada.estadoTienda?.abierta_ahora ?? null;
  const L = { mensajes: turno.map((m) => ({ id: m.id, clase: m.clase, lectura: leerMensaje(m, hist.slice(0, hist.indexOf(m) < 0 ? hist.length : hist.indexOf(m))).clase })) };

  // ── Videos del hilo (los de las últimas 48 h) ──
  const idsVideo = [...new Set([...hist, msg].filter((m) => m.video && ahora - m.cuando < 48 * 3600e3).map((m) => m.video))].slice(-3);
  for (const id of idsVideo) if (estado.canal326.videos[id]?.estado !== 'identificado') {
    estado.canal326.videos[id] = await resolverVideo({ id, tenant_id: conv.tenant_id, canal, ahora }, { ...(opc.videos || {}), analizar: (t) => { const a = analizar(t); return { piezas: a.pedido.items.map((x) => ({ k: x.k, nombre: x.nombre })), moto: a.moto?.texto || null }; } });
  }
  const video = idsVideo.length ? estado.canal326.videos[idsVideo.at(-1)] : null;
  const videoSinVer = video && video.estado !== 'identificado';

  // Estado del motor hasta aquí (para saber qué hay abierto): lo que el cliente ya dijo.
  const previo = { moto: estado.motor?.moto || null, piezas: (estado.motor?.items || []).filter((x) => x.estado !== 'eliminado') };
  for (const h of anteriores) if (h.quien === 'cliente' && h.texto_cliente && !(estado.vistos_motor || []).includes(h.id)) {
    const a = analizar(h.texto_cliente, { hayItems: previo.piezas.length > 0, moto: previo.moto });
    if (a.moto) previo.moto = a.moto; if (a.pedido.items.length) previo.piezas = a.pedido.items;
  }
  const ccPrevio = previo.moto?.cc || textos.concat(anteriores.filter((h) => h.quien === 'cliente').map((h) => h.texto_cliente)).join(' ').match(/\b(50|[1-9]\d{2})\b/)?.[1] || null;

  const deUbicacion = textos.filter((t) => UBICACION.test(plano(t)) && !analizar(t).pedido.items.length);
  const comerciales = textos.filter((t) => !deUbicacion.includes(t)).map((t) => completarModelo(t, { meta, cc: ccPrevio }));
  const direccion = deUbicacion.length && tienda?.direccion1 ? String(tienda.direccion1).replace(/\s+,/g, ',').replace(/\s+/g, ' ').trim().replace(/[.\s]+$/, '') : null;
  let texto = comerciales.join('\n');
  const an = analizar(texto || ' ', { hayItems: previo.piezas.length > 0, moto: previo.moto });
  const notas = [];
  let r = null, exploraciones = [], aclaracion = null, historico = null;

  const directo = (accion, t, motivo, falta = []) => ({ accion, decision: accion, texto: t, motivo, estado, sin_modelo: true, falta, llamadas_modelo: 0, consultas: 0, busquedas: [], cotizacion: null, supervisor: { autorizada: true, bloqueos: [], por: 'texto sin precios, existencias ni compatibilidades' } });

  // ── 1. Solo un video, o «¿está disponible?» señalándolo ──
  const senala = (comerciales.length > 0 || turno.every((m) => !m.texto_cliente)) && turno.every((m) => m.clase !== 'foto') && !an.pedido.items.length && !previo.piezas.length && (!texto || DEICTICO.test(plano(texto))) && !DONDE_CONSEGUIR.test(plano(texto)) && !SI_VENDEN.test(plano(texto)) && !piezaDesconocida(texto, { meta });
  if (video && senala) {
    if (video.estado === 'identificado' && video.productos.length) {
      const cods = video.productos.map((p) => p.codigo).filter(Boolean);
      texto = [texto, `Precio y disponibilidad de ${cods.length === 1 ? 'código ' + cods[0] : lista(video.productos.map((p) => [p.pieza, p.marca, p.modelo].filter(Boolean).join(' ') || p.codigo))}`].filter(Boolean).join('. ');
      notas.push('video identificado por ' + video.evidencia);
    } else r = directo('aclarar', `${video.estado === 'orientativo' && video.pieza ? `¿Te interesa ${conArt(video.pieza)} del video? ¿De qué moto es la tuya?` : 'No puedo abrir el video desde aquí. ¿Qué pieza del video te interesa y de qué moto es?'}`, 'video sin producto identificado: se pide un dato concreto', ['pieza del video', 'moto']);
  }

  // ── 2. Una palabra que no se conoce en el lugar de la pieza ──
  const rara = !r && !an.pedido.items.some((x) => x.k !== 'kit') ? piezaDesconocida(comerciales.join(' '), { meta }) : null;
  if (rara) {
    aclaracion = await aclararDesconocida(rara, { meta, fuente, moto: previo.moto?.modelo ? previo.moto : an.moto?.modelo ? an.moto : null });
    r = directo('aclarar', aclaracion.texto, `no se reconoce «${rara.palabra}»: se pregunta con lo que hay en el catálogo`, aclaracion.falta);
    r.consultas = aclaracion.busquedas.length;
  }

  // ── 3. «Sí, por favor» a lo que la tienda ofreció ──
  const acepta = !r && leerMensaje(msg, hist).clase === 'aceptacion' && tiendaDijo;
  if (acepta && !an.pedido.items.length) {
    const at = analizar(tiendaDijo.texto);
    const piezas = previo.piezas.length ? previo.piezas : at.pedido.items, moto = previo.moto?.texto || at.moto?.texto || null;
    if (piezas.length) {
      const pedidoAntes = anteriores.filter((h) => h.quien === 'cliente').map((h) => h.texto_cliente).join(' ');
      historico = { precio: (String(tiendaDijo.texto).match(/(?:último|ultimo) precio[^.]*?RD\$\s?([\d,.]*\d)/i) || [])[1] || null, agotado: /agotad/i.test(tiendaDijo.texto), dicho_en: tiendaDijo.cuando, nota: 'precio anterior: no es el vigente' };
      texto = `${textos.join('. ')}. Precio y disponibilidad de ${lista(piezas.map((p) => p.nombre.toLowerCase()))}${moto ? ' para ' + moto : ''}`;
      notas.push(`el cliente acepta lo que la tienda ofreció («${String(tiendaDijo.texto).slice(-60)}»): verificar hoy`);
      an.atributosDe = pedidoAntes;
    }
  }

  // ── 3b. Cierres, reacciones, publicidad o asunto personal: no necesitan respuesta (ni gastar) ──
  const lecturas = L.mensajes.map((x) => x.lectura);
  if (!r && lecturas.every((x) => ['agradecimiento', 'despedida', 'reaccion', 'spam', 'personal', 'vacio'].includes(x))) r = { ...directo('omitir', null, 'no necesita respuesta: ' + lecturas.at(-1)), motivo_omision: lecturas.at(-1) };

  // ── 4. El orquestador de siempre ──
  if (!r) {
    if (!texto && direccion) texto = deUbicacion.join('\n');
    if (videoSinVer) notas.push('el cliente compartió un video de TikTok que NO se puede ver ni identificar: no digas que lo viste');
    const sinTexto = !texto && msg.clase === 'foto';
    r = await (opc.orquestar || orquestarTurno)({ ...entrada, conversacion: { ...conv, canal }, estado, consolidar: false,
      historial: hist.map((h) => (h.clase === 'foto' ? { ...h, tipo: 'image' } : { ...h, tipo: 'text' })),
      mensaje: { ...entrada.mensaje, texto: texto || msg.texto, tipo: sinTexto ? 'image' : 'text' },
      fuentes: { ...entrada.fuentes, diccionarioEmpresa: dicEmpresa }, opciones: { ...(entrada.opciones || {}), pausaHumanaMs: 0, ...(humanoActivo ? { revisionEnvio: false } : {}) }, // la sugerencia interna no se frena por haber una persona
      canal: { nombre: canal, notas, ...(video ? { video: { estado: video.estado, pieza: video.pieza || null } } : {}) } });
    r.estado.canal326 = estado.canal326;
  }

  // ── 5. Evidencia del catálogo para cada pieza pedida y respuesta completa ──
  const moto = r.estado?.motor?.moto || previo.moto || an.moto || null;
  const lineas = r.cotizacion?.lineas || [];
  const abiertas = (r.estado?.motor?.items || []).filter((x) => x.estado !== 'eliminado');
  if (!r.sin_modelo) for (const it of (lineas.length ? lineas : abiertas).slice(-3)) if (it.k && it.k !== 'codigo') exploraciones.push(await explorar(fuente, it, moto));
  const nombres = abiertas.map((x) => x.nombre);
  const explDe = (l) => exploraciones.find((e) => e.k === l.k);
  const dichoTodo = plano([...anteriores.filter((h) => h.quien === 'cliente').map((h) => h.texto_cliente), ...textos].join(' '));
  // Una línea que el motor encontró pero que el catálogo registra para OTRA marca no se afirma: es parecida, no compatible.
  const dudosas = lineas.filter((l) => l.codigo && moto?.marca && explDe(l)?.filas.find((f) => f.codigo === l.codigo)?.relacion.match(/mismo_modelo_otra_marca|otra_moto/)
    && l.compatibilidad_registrada !== 'COMPATIBLE_CONFIRMADO');
  const correcciones = [];
  const sinConfirmar = [...new Set([...lineas.filter((l) => l.estado === 'no_encontrado'), ...dudosas])];
  if (!r.sin_modelo && sinConfirmar.length && sinConfirmar.length === lineas.length && (dudosas.length || esGenerica(r.texto, nombres) || !r.texto)) {
    const n = sinConfirmar.map((l) => { const a = ATRIBUTOS.find(([re]) => re.test(dichoTodo) && /botella|amortiguador/.test(l.k)); return conArt((l.nombre + (a ? ' ' + a[1] : '')).toLowerCase()); });
    // Lo parecido solo se menciona sin precio ni código, y solo si de verdad es del mismo tipo (una botella normal no es una invertida).
    const parecidas = exploraciones.map((e) => { const at = ATRIBUTOS.find(([re]) => re.test(dichoTodo) && /botella|amortiguador/.test(e.k)); const f = e.filas.filter((x) => x.existencia > 0 && x.relacion !== 'misma_moto' && (!at || at[2].test(x.descripcion))); return f.length ? { n: e.pieza.toLowerCase(), marca: f.some((x) => x.relacion === 'otra_moto_misma_marca') } : null; }).filter(Boolean);
    const otras = parecidas.map((x) => x.n), deMarca = parecidas.length && parecidas.every((x) => x.marca) ? 'otras ' + moto.marca.charAt(0) + moto.marca.slice(1).toLowerCase() : 'otras motos';
    r.texto = `Para tu ${moto?.texto || 'moto'} no me aparece ${n.length > 1 ? 'ni ' + n.join(' ni ') : n[0]} en el inventario.${otras.length ? ` Tengo ${lista(otras)} de ${deMarca}, pero no está confirmado que ${otras.length > 1 ? 'les' : 'le'} sirva${otras.length > 1 ? 'n' : ''} a la tuya.` : ''} Le paso tu solicitud al equipo para que la revise.`;
    r.accion = r.decision = 'derivar'; correcciones.push('respuesta compuesta con lo que dice el catálogo');
  }
  // «¿Venden repuestos para X?»: sí o no, según el catálogo.
  if (!lineas.length && SI_VENDEN.test(plano(texto)) && moto?.modelo && !abiertas.length) {
    const f = await fuente.buscar({ termino: moto.modelo, limite: 60 });
    const hay = f.filter((x) => Number(x.existencia) > 0).length;
    exploraciones.push({ pieza: null, k: null, consultas: [{ termino: moto.modelo, resultados: f.length }], filas: [] });
    if (hay) { r.texto = `Sí, tenemos repuestos para la ${moto.texto}. ¿Qué pieza necesitas?`; r.accion = r.decision = 'aclarar'; correcciones.push('contesta si trabajamos esa moto (catálogo)'); }
  }
  // Marca sin modelo: se dice lo que SÍ aparece de esa marca (disponible o agotado) y se pregunta el modelo UNA vez. Si ya se
  // preguntó y el cliente siguió describiendo la pieza, no se le repite: la solicitud pasa completa al equipo.
  const itMarca = !r.sin_modelo && moto?.estado === 'solo_marca' ? [...exploraciones].reverse().find((e) => e.filas.some((f) => f.relacion === 'misma_marca')) : null;
  const huboFotos = turno.some((m) => m.clase === 'foto') || hist.some((m) => m.clase === 'foto');
  if (itMarca && ['aclarar', 'derivar'].includes(r.accion)) {
    const n = itMarca.pieza.toLowerCase(), clave = 'modelo|' + itMarca.k + '|' + plano(moto.marca), de = itMarca.filas.filter((f) => f.relacion === 'misma_marca'), hay = de.find((f) => f.existencia > 0) || null, f = hay || de[0];
    const preg = estado.canal326.preguntas || [];
    if (!preg.includes(clave)) {
      const modelo = (f.descripcion.match(/\b[A-Z]{2,3} ?\d{3}\b/) || [])[0] || null;
      r.texto = `De ${n} ${moto.marca} me aparece la de ${modelo || 'otro modelo'}${/\b(\d) ?PCS\b/i.test(f.descripcion) ? ` (juego de ${f.descripcion.match(/\b(\d) ?PCS\b/i)[1]} piezas)` : ''}${hay ? '' : `, pero ahora mismo está ${FEM.test(plano(n)) ? 'agotada' : 'agotado'}`}. ¿La tuya es ${modelo || 'de ese modelo'}?`;
      r.accion = r.decision = 'aclarar'; estado.canal326.preguntas = [...preg, clave]; correcciones.push('dice lo que hay de esa marca y pregunta el modelo');
    } else if (!preg.includes('caso|' + clave)) {
      r.texto = `Gracias, con ${huboFotos ? 'las fotos y ' : ''}lo que me dices le paso al equipo tu solicitud de ${conArt(n)} para ${moto.texto}, para que confirme cuál es y si se puede pedir.`;
      r.accion = r.decision = 'derivar'; estado.canal326.preguntas = [...preg, 'caso|' + clave]; correcciones.push('no repite la pregunta del modelo: pasa el caso completo');
    } else { r.texto = `Anotado, lo agrego a tu solicitud de ${conArt(n)} para ${moto.texto}.`; r.accion = r.decision = 'responder'; correcciones.push('detalle agregado al caso ya pasado'); }
    r.estado.canal326 = estado.canal326;
  }
  // Agotada: se nombra cuál (con su relación) en vez de un «aparece agotada» a secas.
  if (acepta && historico?.agotado && r.accion !== 'aclarar' && r.texto && /RD\$/.test(r.texto) && exploraciones.some((e) => e.filas.some((f) => f.existencia <= 0 && f.relacion === 'misma_moto'))) {
    r.texto = `Lo verifiqué: el que te mencionaron sigue agotado. ${r.texto}`; correcciones.push('aclara que el anterior sigue agotado');
  }
  const porConfirmar = [];
  // Lo que pidió con un atributo que la ficha del producto no dice («reforzado»): se avisa.
  for (const [re, nombre, enCatalogo] of ATRIBUTOS) if (re.test(dichoTodo) && r.texto && /RD\$/.test(r.texto) && ['cotizar', 'cotizar_parcial', 'responder'].includes(r.accion)) {
    const f = lineas.flatMap((l) => explDe(l)?.filas.filter((x) => x.codigo === l.codigo) || []);
    if (f.length && !f.some((x) => enCatalogo.test(x.descripcion)) && !plano(r.texto).includes(nombre)) { r.texto = r.texto.replace(/\n*¿Te interesa\?\s*$/, '').trim() + `\nEl inventario no dice si es ${nombre}; eso te lo confirma el equipo.`; correcciones.push('atributo sin confirmar: ' + nombre); porConfirmar.push('si es ' + nombre); }
  }
  // «¿Dónde la consigo?»: no se inventan suplidores ni lugares.
  if (textos.some((t) => DONDE_CONSEGUIR.test(plano(t))) && nombres.length) {
    r.texto = `No tengo un lugar confirmado para recomendarte ${conArt(nombres.at(-1).toLowerCase())}${moto?.texto ? ' de tu ' + moto.texto : ''}. Le paso tu solicitud al equipo por si se puede conseguir.`;
    r.accion = r.decision = 'derivar'; correcciones.push('sin suplidor confirmado: no se recomienda ninguno');
  }
  // Pregunta por la dirección junto con otra cosa: se contestan las dos.
  if (direccion && !r.texto && !comerciales.length && r.accion !== 'omitir') { r.texto = `Estamos en ${direccion}.`; r.accion = r.decision = 'responder'; correcciones.push('dirección de la configuración de la tienda'); }
  else if (direccion && r.texto && !plano(r.texto).includes(plano(direccion).slice(0, 12))) { r.texto = `Estamos en ${direccion}. ${r.texto}`; correcciones.push('dirección de la configuración de la tienda'); }
  if (videoSinVer && !r.sin_modelo && r.accion === 'aclarar' && r.texto && turno.some((m) => m.video) && !/video/i.test(r.texto)) { r.texto = /^Sí,/.test(r.texto) ? `${r.texto} El video no lo puedo abrir desde aquí.` : `No puedo abrir el video desde aquí. ${r.texto}`; correcciones.push('no finge haber visto el video'); }
  if (r.texto) r.texto = recortar(r.texto, canal);

  // ── 6. ¿Sale, se sugiere o se guarda? ──
  const permiso = puedeResponder({ canal, historial: [...hist, msg], ahora });
  const propuesta = r.texto || null, accionPropuesta = r.accion;
  let sugerencia = null, motivoOmision = null;
  if (humanoActivo) motivoOmision = 'una persona está atendiendo: queda la sugerencia para ella';
  else if (!permiso.ok && r.accion !== 'omitir') motivoOmision = permiso.motivo;
  if (motivoOmision) { sugerencia = propuesta ? { accion: accionPropuesta, texto: propuesta, para: humanoActivo ? 'vendedor que atiende' : 'equipo' } : null; r = { ...r, accion: 'omitir', decision: 'omitir', texto: null, atencion_humana: humanoActivo, motivo: motivoOmision }; }

  // ── 7. La oportunidad queda registrada pase lo que pase ──
  const despues = [...hist, msg, ...(r.texto ? [{ id: msg.id + '-r', quien: 'luna', texto: r.texto, cuando: ahora, tipo: 'text' }] : [])];
  const c = clasificarConversacion(despues, { ahora, compromisos: r.compromisos || [] });
  // Derivar no cierra nada: el caso sigue abierto hasta que una persona conteste (aunque Luna siga hablando con el cliente).
  if (persona && estado.canal326.caso && persona.cuando > estado.canal326.caso.en) estado.canal326.caso = null;
  if (r.accion === 'derivar' && !estado.canal326.caso) estado.canal326.caso = { en: ahora, mensaje_id: msg.id };
  if (r.estado) r.estado.canal326 = estado.canal326;
  const casoAbierto = !!estado.canal326.caso;
  const estadoOp = porConfirmar.length ? 'esperando_confirmacion' : casoAbierto || r.accion === 'derivar' ? 'esperando_vendedor' : r.accion === 'aclarar' ? 'esperando_cliente' : c.estado;
  const solicitudes = abiertas.map((x) => { const l = lineas.find((y) => y.k === x.k); const e = exploraciones.find((y) => y.k === x.k);
    const res = dudosas.includes(l) ? 'similar_sin_confirmar' : l?.estado || x.estado_cotizacion || 'sin_buscar';
    const propias = (e?.filas || []).filter((f) => ['misma_moto', 'misma_marca'].includes(f.relacion)), ajena = moto?.marca && e && !propias.length && ['agotado', 'disponible'].includes(res);
    return { pieza: x.nombre, moto: moto?.texto || null, resultado: ajena ? 'similar_sin_confirmar' : ['no_encontrado', 'sin_buscar'].includes(res) && propias.length && propias.every((f) => f.existencia <= 0) ? 'agotado' : res === 'sin_buscar' && moto?.marca && e && !propias.length ? 'no_encontrado' : res, codigo: ajena || res === 'similar_sin_confirmar' ? null : l?.codigo || null }; })
    .filter((x, n, xs) => xs.findIndex((y) => y.pieza === x.pieza && y.moto === x.moto) === n);
  if (rara) solicitudes.push({ pieza: `«${rara.palabra}» (sin identificar)`, moto: moto?.modelo ? moto.texto : aclaracion.hipotesis?.moto ? aclaracion.hipotesis.moto + ' (hipótesis)' : null, resultado: 'pieza_sin_identificar', codigo: null });
  if (deUbicacion.length) solicitudes.push({ pieza: null, asunto: 'ubicación de la tienda', resultado: direccion ? 'respondible' : 'sin dirección configurada' });
  const falta = [...new Set([...(r.falta || []), ...porConfirmar, ...(videoSinVer && !nombres.length ? ['pieza del video'] : []), ...(nombres.length && !moto ? ['moto'] : []), ...(moto?.estado === 'solo_marca' ? ['modelo de la ' + moto.marca] : [])])];
  const abre = casoAbierto || r.accion !== 'omitir' || humanoActivo ? solicitudes.length > 0 || !!video : c.abierta;
  const oportunidad = !abre && !c.abierta ? null : {
    canal, conversacion: conv.id, mensaje_id: msg.id, fecha: ahora, estado: humanoActivo && c.abierta ? 'esperando_vendedor' : estadoOp, prioridad: c.prioridad === 'ninguna' ? 'media' : c.prioridad,
    solicitud: textos.join(' / ').slice(0, 300) || msg.texto, solicitudes, moto: moto?.modelo || moto?.modelo_texto || moto?.marca ? moto.texto : null,
    informacion_dada: { piezas: nombres, moto: moto?.texto || null, anio: rara?.anio || moto?.anio || null, fotos: [...hist, msg].filter((m) => m.clase === 'foto').length, videos: idsVideo.length },
    motivo: motivoOmision || r.motivo || null, motivo_omision: motivoOmision, dato_faltante: falta, fuera_de_horario: abierta === false,
    busquedas: [...exploraciones.flatMap((e) => e.consultas.map((q) => ({ pieza: e.pieza, ...q }))), ...(aclaracion?.busquedas || [])],
    hallazgos: exploraciones.flatMap((e) => e.filas.map((f) => ({ pieza: e.pieza, ...f }))).slice(0, 12), historico,
    accion_recomendada: humanoActivo ? 'Contestar lo nuevo (ver la sugerencia de Luna).' : porConfirmar.length ? 'Confirmar ' + porConfirmar.join(' y ') + ' y avisarle.' : casoAbierto ? 'Revisar la solicitud y contestarle.' : r.accion === 'aclarar' ? 'Esperar el dato que se le pidió.' : accionPara(c.estado),
    responsable: humanoActivo ? 'vendedor que atiende' : casoAbierto || porConfirmar.length ? 'sin asignar' : 'Luna', sugerencia,
  };
  const aprendizaje = [];
  if (videoSinVer && nombres.length) { const p = propuestaPublicacion({ video, tenant_id: conv.tenant_id, canal, pieza: nombres.at(-1), moto, codigos: lineas.map((l) => l.codigo).filter(Boolean), mensaje_id: msg.id }); if (p) aprendizaje.push(p); }
  if (rara) aprendizaje.push({ tipo: 'nombre_desconocido', palabra: rara.palabra, estado: 'propuesta', contexto: { cc: rara.cc, anio: rara.anio, posicion: rara.posicion || null } });
  if (turno.some((m) => m.clase === 'foto') && nombres.length) aprendizaje.push({ tipo: 'foto_de_pieza', pieza: nombres.at(-1), moto: moto?.texto || null, estado: 'propuesta', fotos: turno.filter((m) => m.clase === 'foto').map((m) => m.id) });
  return { ...r, estado: r.estado || estado, version_canal: VERSION_326, sugerencia_interna: sugerencia, oportunidad, propuesta_aprendizaje: aprendizaje, correcciones_canal: correcciones,
    canal326: { lectura: L, notas, video: video ? { estado: video.estado, nivel: video.nivel, pasos: video.pasos } : null, humano_activo: humanoActivo, fuera_de_horario: abierta === false, permiso, texto_al_motor: r.sin_modelo ? null : texto } };
}
