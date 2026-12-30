// Luna 3.2.6-A — UN TURNO de un canal que no es WhatsApp (hoy: TikTok). NO es otro agente: junta la EVIDENCIA del canal y del catálogo, llama
// al MISMO orquestador (orquestarTurno: memoria, GPT-6 Luna, inventario, supervisor) y revisa lo que el modelo escribió. Nunca envía nada.
//
//   mensajes → videos → ¿a qué responde lo corto? → producto anterior EXACTO → catálogo (con su relación con la moto) → GPT-6 Luna redacta con
//   esa evidencia → controles del canal (una regeneración con el motivo) → solo si persiste, un texto seguro por código → OPORTUNIDAD
//
// `origen_texto` dice quién escribió lo que sale: modelo · modelo_regenerada · modelo_con_agregado_del_codigo · sustituida_por_codigo · omision.
// Con una persona atendiendo no se contesta: se deja la sugerencia y la solicitud nueva queda anotada.
import { orquestarTurno, estadoInicial2922 } from '../luna2922/orquestador.mjs';
import { analizarMensaje } from '../luna29/motor.mjs';
import { prepararMetadatos } from '../luna29/moto.mjs';
import { unirDiccionario, ENTRADAS_CANAL } from '../luna29/diccionario.mjs';
import { diccionarioDe } from '../luna31/conocimiento.mjs';
import { plano } from '../luna29/texto.mjs';
import { capacidades, entradaDe, puedeResponder, recortar } from './canales.mjs';
import { resolverVideo, propuestaPublicacion } from './videos.mjs';
import { aplicarTurno, estadoInicial } from '../luna29/estado.mjs';
import { clasificarConversacion, leerMensaje, accionPara, PAUSA_HUMANA_MS } from './pendientes.mjs';
import { ATRIBUTOS, DEICTICO, DONDE_CONSEGUIR, SI_VENDEN, UBICACION, NOTA_RELACION, art, conArt, lista, FEM, aclararDesconocida, claseDicha, completarModelo, esMarcaRepuesto, explorar, piezaDesconocida } from './catalogo.mjs';
import { fichaDe, identificar, recordar, situacion, verificar } from './productos.mjs';
import { origenDe, preguntaModelo, revisarTexto } from './controles.mjs';
import { agruparFotos, DICE_RELACION } from './fotos.mjs';

export const VERSION_326 = 'luna-3.2.6-A';
const PASA = /\b(?:le paso|lo paso|dejame confirmar|te confirm\w*|te respondo|tu mensaje al equipo)\b/;
/** ¿La respuesta no dice nada de lo que el cliente pidió? (entonces se compone una con la evidencia) */
function esGenerica(texto, piezas) {
  const t = plano(texto || '');
  if (!t) return true;
  if (piezas.some((p) => t.includes(plano(p).split(' ')[0].replace(/s$/, '')))) return false;
  return PASA.test(t) || /\bque pieza necesitas\b/.test(t);
}

const nuevoCanal = () => ({ videos: {}, procesados: [], productos: [] });
const rd = (n) => 'RD$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 });

/**
 * entrada = la de orquestarTurno (+ `filas` crudas opcionales para leer media_url). opc = { canal, humanoActivo, videos (deps de resolverVideo), orquestar }.
 * Devuelve lo mismo que orquestarTurno + { sugerencia_interna, oportunidad, canal326, origen_texto }.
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
  const L = { mensajes: turno.map((m) => ({ id: m.id, clase: m.clase, ...(({ clase, abre }) => ({ lectura: clase, abre }))(leerMensaje(m, hist.slice(0, hist.indexOf(m) < 0 ? hist.length : hist.indexOf(m)))) })) };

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
  const notas = [], correcciones = [];
  let r = null, aclaracion = null, historico = null;
  const delCliente = [...anteriores.filter((h) => h.quien === 'cliente').map((h) => h.texto_cliente), ...textos], dichoTodo = plano(delCliente.join(' '));
  const clase = claseDicha(dichoTodo), omitir = (motivo) => ({ accion: 'omitir', decision: 'omitir', texto: null, motivo, estado, sin_modelo: true, falta: [], llamadas_modelo: 0, consultas: 0, busquedas: [], cotizacion: null, supervisor: { autorizada: true, bloqueos: [] } });

  // ── 1. Cierres, reacciones, publicidad o asunto personal: no necesitan respuesta (ni gastar) ──
  const lecturas = L.mensajes.map((x) => x.lectura);
  if (lecturas.every((x) => ['agradecimiento', 'despedida', 'reaccion', 'spam', 'personal', 'vacio'].includes(x))) r = { ...omitir('no necesita respuesta: ' + lecturas.at(-1)), motivo_omision: lecturas.at(-1) };

  if (!r && humanoActivo) notas.push('una persona de la tienda está atendiendo: lo que escribas NO se le manda al cliente, es una SUGERENCIA para esa persona. Escribe la respuesta a lo último que preguntó; no omitas');

  // ── 2. HECHOS del canal, antes de que el modelo escriba ──
  const motoRef = an.moto?.modelo || (an.moto && !previo.moto?.modelo) ? an.moto : previo.moto || an.moto || null;
  const conModelo = !!(motoRef?.modelo || motoRef?.modelo_texto);
  // 2a. Un video, o «¿está disponible?» señalándolo.
  const senala = !r && !!video && turno.every((m) => m.clase !== 'foto') && (comerciales.length > 0 || turno.every((m) => !m.texto_cliente)) && !an.pedido.items.length && !previo.piezas.length && (!texto || DEICTICO.test(plano(texto))) && !DONDE_CONSEGUIR.test(plano(texto)) && !SI_VENDEN.test(plano(texto)) && !piezaDesconocida(texto, { meta });
  let variosDelVideo = null;
  if (senala && video.estado === 'identificado' && video.productos.length) {
    // El código aprobado entra como PRODUCTO pedido, no como texto: «código X-1454» se leía como una moto y «RM718» no se reconocía.
    const conCodigo = video.productos.filter((p) => p.codigo);
    if (conCodigo.length === 1) {
      const items = conCodigo.map((p) => ({ de_publicacion: true, k: 'codigo', texto: p.codigo, nombre: [p.pieza || 'artículo del video', p.marca, p.modelo].filter(Boolean).join(' '), codigo: p.codigo, cantidad: 1, specs: {}, sin: [], con: [], terminos_extra: [] }));
      estado.motor = aplicarTurno(estado.motor || estadoInicial(), { moto: null, pedido: { items, operaciones: [] }, intencion: 'solicitud_cotizacion' }, ahora);
      texto ||= '¿Qué precio tiene?';
    } else if (conCodigo.length) {
      variosDelVideo = [...new Set(video.productos.map((p) => [p.pieza, p.marca, p.modelo].filter(Boolean).join(' ')).filter(Boolean))].slice(0, 4);
      notas.push(`en ese video hay varios productos${variosDelVideo.length > 1 ? ': ' + variosDelVideo.join(', ') : ''}: pregunta cuál le interesa; sin precio todavía`);
    } else texto = [texto, `Precio y disponibilidad de ${lista(video.productos.map((p) => [p.pieza, p.marca, p.modelo].filter(Boolean).join(' ')).filter(Boolean))}`].filter(Boolean).join('. ');
    notas.push('el producto del video está identificado por ' + video.evidencia + '; precio y existencia, los de hoy' + (conModelo ? '' : '. No ha dicho su moto: di que falta confirmar que le sirva'));
  } else if (video && videoSinVer && !r) notas.push(`compartió un video que NO se puede ver ni identificar desde aquí${video.pieza ? ` (su descripción habla de ${video.pieza}, sin confirmar)` : ''}: no digas que lo viste. Aprovecha lo que ya escribió y pregunta solo lo que falte`);
  // 2b. Una palabra que no se conoce en el lugar de la pieza.
  const rara = !r && !an.pedido.items.some((x) => x.k !== 'kit') ? piezaDesconocida(comerciales.join(' '), { meta }) : null;
  if (rara) {
    aclaracion = await aclararDesconocida(rara, { meta, fuente, moto: motoRef?.modelo ? motoRef : null });
    notas.push(`«${rara.palabra}» no es una pieza ni una moto conocida; no supongas qué es${aclaracion.hipotesis ? `. Podría ser la marca ${aclaracion.hipotesis.moto} (hipótesis sin confirmar: pregúntala)` : ''}${aclaracion.opciones.length ? `. En el catálogo, con lo que dijo, hay ${rara.tipo === 'juego' ? 'juegos de' : 'piezas como'}: ${aclaracion.opciones.join(', ')}` : ''}${rara.anio ? `. ${rara.anio} es el año` : ''}${rara.tipo === 'juego' ? '. En un solo mensaje pregunta qué juego necesita y confirma la moto' : '. Pregunta a qué pieza se refiere'}; sin precio`);
  }
  // 2c. «Sí, por favor» a lo que la tienda ofreció: ¿cuál producto era EXACTAMENTE y cómo está hoy?
  const acepta = !r && !rara && !an.pedido.items.length && leerMensaje(msg, hist).clase === 'aceptacion' && tiendaDijo;
  let piezas = an.pedido.items.filter((x) => x.k !== 'codigo');
  if (acepta) {
    const at = analizar(tiendaDijo.texto); piezas = previo.piezas.length ? previo.piezas : at.pedido.items;
    if (piezas.length) {
      const motoTxt = previo.moto?.texto || at.moto?.texto || null;
      texto = `${textos.join('. ')}. Precio y disponibilidad de ${lista(piezas.map((p) => p.nombre.toLowerCase()))}${motoTxt ? ' para ' + motoTxt : ''}`;
    }
  }
  // 2d. El catálogo de cada pieza, con su relación con la moto (incluye existencia 0).
  const exploraciones = [], yaExplorada = (k) => exploraciones.some((e) => e.k === k);
  if (!r && !rara) for (const it of (piezas.length ? piezas : previo.piezas).slice(-3)) if (it.k && !['codigo', 'kit'].includes(it.k) && !yaExplorada(it.k)) exploraciones.push(await explorar(fuente, it, motoRef, { clase }));
  const atributosPedidos = ATRIBUTOS.filter(([re]) => re.test(dichoTodo));
  if (acepta && piezas.length) {
    const agotado = /agotad/i.test(tiendaDijo.texto);
    historico = { ...identificar({ texto: tiendaDijo.texto, cuando: tiendaDijo.cuando, mensaje_id: tiendaDijo.id, memoria: estado.canal326.productos, candidatas: exploraciones.flatMap((e) => e.todas), meta, atributos: atributosPedidos.map((a) => a[1]) }), agotado, dicho_en: tiendaDijo.cuando };
    if (historico.producto) { try { historico.hoy = await verificar(fuente, historico.producto); } catch { historico.hoy = null; } historico.consultado_en = ahora; estado.canal326.productos = recordar(estado.canal326.productos, [historico.producto]); }
    historico.situacion = situacion(historico);
    notas.push('aceptó que se verificara lo que la tienda le había ofrecido. ' + (historico.situacion === 'agotado' ? `Era exactamente «${historico.producto.descripcion}» y HOY ese sigue en existencia 0. Cualquier otra referencia es otra opción, no la misma`
      : historico.situacion === 'disponible' ? `Era exactamente «${historico.producto.descripcion}» y HOY ese SÍ tiene existencia` : 'No está identificado cuál producto exacto era: di que falta verificarlo; que otra referencia esté agotada o disponible no dice nada de ese'));
  }
  // 2e. ¿Trabajamos esa moto? ¿Dónde estamos? ¿Dónde la consigue? ¿Qué es X1000?
  let siVenden = null;
  if (!r && SI_VENDEN.test(plano(texto)) && motoRef?.modelo && !piezas.length) { const f = await fuente.buscar({ termino: motoRef.modelo, limite: 60 }); siVenden = { termino: motoRef.modelo, resultados: f.length, hay: f.filter((x) => Number(x.existencia) > 0).length };
    notas.push(siVenden.hay ? `pregunta si vendemos repuestos de ${motoRef.texto}: SÍ, el catálogo tiene ${siVenden.hay} artículos con existencia para esa moto` : `el catálogo no muestra artículos con existencia para ${motoRef.texto}`); }
  const donde = textos.some((t) => DONDE_CONSEGUIR.test(plano(t)));
  if (donde) notas.push('pregunta dónde conseguirla: no hay un lugar ni un suplidor confirmado; dilo y deja su solicitud con el equipo');
  if (direccion) notas.push(`también pregunta dónde estamos: ${direccion}`);
  if (!r && esMarcaRepuesto(motoRef?.marca) && !conModelo) notas.push(`en nuestro inventario ${motoRef.marca} es la marca de REPUESTOS para motos de varios fabricantes; no dice qué ${clase || 'moto'} es ni que una pieza ${motoRef.marca} le sirva`);
  if (clase) notas.push(`el cliente tiene una ${clase}: no le ofrezcas ni menciones piezas de otro tipo de moto`);
  const grupoFotos = agruparFotos([...hist, msg].filter((m) => m.quien === 'cliente'), { pieza: (piezas.at(-1) || previo.piezas.at(-1))?.nombre || null });
  const vistas = (entrada.fotos || []).some((f) => f.estado === 'analizada');
  if (grupoFotos) notas.push(`mandó ${grupoFotos.cantidad} foto(s)${grupoFotos.pieza ? ` de ${conArt(grupoFotos.pieza.toLowerCase())}` : ''}: ${DICE_RELACION[grupoFotos.relacion]}${vistas ? '' : '. Todavía no se han analizado: no digas qué se ve'}. No pidas otra foto igual; si falta algo, pide un dato concreto`);
  const modeloPreguntado = !rara && !conModelo && anteriores.some((h) => h.quien !== 'cliente' && preguntaModelo(h.texto));
  if (modeloPreguntado) notas.push('el modelo de la moto ya se le preguntó: no repitas esa pregunta; si hace falta, pide otro dato concreto (cilindraje, código grabado, medida)');

  // ── 3. GPT-6 Luna redacta con esa evidencia; los controles del canal van dentro de su única regeneración ──
  const relacionDeLinea = (l) => exploraciones.find((e) => e.k === l.k)?.filas.find((f) => f.codigo === l.codigo)?.relacion || null;
  const ctx = (lineas) => {
    // Una línea que el motor encontró pero que el catálogo registra para OTRA moto no se afirma: es parecida, no compatible.
    const dudosas = lineas.filter((l) => l.codigo && l.compatibilidad_registrada !== 'COMPATIBLE_CONFIRMADO' && (/^(?:mismo_modelo_otra_marca|otra_moto|otra_moto_misma_marca|otra_clase|misma_marca_de_repuesto|misma_clase)$/.test(relacionDeLinea(l) || '') && !!(motoRef?.marca || clase)));
    const deEsas = exploraciones.flatMap((e) => e.filas).filter((f) => lineas.some((l) => l.codigo === f.codigo));
    const atributos = atributosPedidos.filter(([, , enCatalogo]) => lineas.some((l) => l.codigo && /botella|amortiguador/.test(l.k)) && !deEsas.some((f) => enCatalogo.test(f.descripcion))).map((a) => a[1]);
    return { video: videoSinVer ? 'sin_ver' : null, fotos: { hay: !!grupoFotos, vistas }, historico, acepta: !!acepta, lineas, dudosas, exploraciones, clase, moto: motoRef, atributos, rara: rara?.palabra || null, raraJuego: rara?.tipo === 'juego', dondeConseguir: donde, direccion, modeloPreguntado, siVenden };
  };
  const pedidas = () => [...new Set([...(piezas.length ? piezas : previo.piezas).map((x) => x.nombre)])];
  const debeSugerir = humanoActivo && L.mensajes.some((x) => x.abre);
  const controlar = (t, lineas) => { if (!t) return debeSugerir ? [{ tipo: 'sin_sugerencia', afirmacion: 'respuesta', motivo: 'tu texto es una SUGERENCIA para la persona que atiende (no se manda al cliente): escribe la respuesta a lo que preguntó, no omitas' }] : [];
    const c = ctx(lineas), b = revisarTexto(t, c), sinNada = lineas.length > 0 && lineas.every((l) => l.estado === 'no_encontrado' || c.dudosas.includes(l));
    if (sinNada && esGenerica(t, pedidas())) b.push({ tipo: 'generica', afirmacion: 'respuesta', motivo: `no dice nada de lo que pidió (${lista(pedidas())}): di qué pasa con cada pieza según el catálogo` });
    if (variosDelVideo && !(/\?/.test(t) && /\bcual(?:es)?\b|\bvideo\b/.test(plano(t)))) b.push({ tipo: 'generica', afirmacion: 'video', motivo: 'ese video tiene varios productos: pregunta cuál le interesa' });
    if (senala && videoSinVer && !/\?/.test(t || '')) b.push({ tipo: 'generica', afirmacion: 'video', motivo: 'no se sabe qué pieza del video quiere: pregúntaselo de forma concreta (la pieza y la moto)' });
    return b; };
  if (!r) {
    if (!texto && direccion) texto = deUbicacion.join('\n');
    const catalogo = exploraciones.map((e) => ({ pieza: e.pieza, encontrados: e.filas.filter((f) => f.relacion !== 'otra_clase').slice(0, 5).map((f) => ({ articulo: f.descripcion, hoy: f.existencia > 0 ? 'con existencia' : 'agotado', relacion: NOTA_RELACION[f.relacion] })) }));
    r = await (opc.orquestar || orquestarTurno)({ ...entrada, conversacion: { ...conv, canal }, estado, consolidar: false,
      historial: hist.map((h) => (h.clase === 'foto' ? { ...h, tipo: 'image' } : { ...h, tipo: 'text' })),
      mensaje: { ...entrada.mensaje, texto: texto || msg.texto, tipo: !texto && msg.clase === 'foto' ? 'image' : 'text' },
      fuentes: { ...entrada.fuentes, diccionarioEmpresa: dicEmpresa }, opciones: { ...(entrada.opciones || {}), pausaHumanaMs: 0, ...(humanoActivo ? { revisionEnvio: false } : {}) }, // la sugerencia interna no se frena por haber una persona
      revisarCanal: (x, cot) => controlar(x.respuesta, cot?.lineas || []),
      canal: { nombre: canal, ...(humanoActivo ? { sugerencia_interna: true } : {}), hechos: notas, ...(video ? { video: { estado: video.estado, pieza: video.pieza || null } } : {}), ...(catalogo.length ? { catalogo } : {}) } });
    r.estado.canal326 = estado.canal326;
  }

  // ── 4. Lo que salió: ¿pasa los controles? Si no, un texto seguro (y queda dicho que lo escribió el código) ──
  const moto = r.estado?.motor?.moto || motoRef || null, lineas = r.cotizacion?.lineas || [];
  const abiertas = (r.estado?.motor?.items || []).filter((x) => x.estado !== 'eliminado'), nombres = abiertas.map((x) => x.nombre);
  if (!r.sin_modelo && !rara) for (const it of (lineas.length ? lineas : abiertas).slice(-3)) if (it.k && !['codigo', 'kit'].includes(it.k) && !yaExplorada(it.k)) exploraciones.push(await explorar(fuente, it, moto, { clase }));
  const c4 = ctx(lineas), dudosas = c4.dudosas, buenas = lineas.filter((l) => l.codigo && l.estado !== 'agotado' && !dudosas.includes(l) && Number.isInteger(l.precio ?? l.precio_unitario));
  const deMoto = moto?.texto ? ` para tu ${clase && !plano(moto.texto).includes(clase) ? clase + ' ' : ''}${moto.texto}` : '';
  const seguro = () => {
    if (rara) return ['aclarar', aclaracion.texto, aclaracion.falta];
    if (acepta && historico) {
      const n = conArt((piezas[0]?.nombre || 'producto').toLowerCase()), N = n.charAt(0).toUpperCase() + n.slice(1), sit = historico.situacion, ag = FEM.test(plano(n.split(' ')[1])) ? 'agotada' : 'agotado';
      const mia = buenas.find((l) => l.codigo === historico.producto?.codigo), otra = buenas.find((l) => l.codigo !== historico.producto?.codigo), precio = (l) => rd((l.precio ?? l.precio_unitario) / 100);
      const p1 = sit === 'agotado' ? `${N} que habíamos consultado continúa ${ag}.` : sit === 'disponible' ? `${N} que habíamos consultado ya aparece con existencia${mia ? ` a ${precio(mia)}` : ''}.` : `Todavía falta verificar cuál era exactamente ${n} que te mencionamos.`;
      const p2 = otra && sit !== 'disponible' ? ` Encontré otra opción por ${precio(otra)}, pero falta confirmar ${c4.atributos.length ? `si es ${lista(c4.atributos)} y ` : ''}si corresponde exactamente a tu ${moto?.texto || 'moto'}.` : ' Le paso tu solicitud al equipo para que la confirme.';
      return [otra && sit !== 'disponible' ? 'cotizar' : 'derivar', p1 + p2, []];
    }
    if (donde && nombres.length) return ['derivar', `No tengo un lugar confirmado para recomendarte ${conArt(nombres.at(-1).toLowerCase())}${moto?.texto ? ' de tu ' + moto.texto : ''}. Le paso tu solicitud al equipo por si se puede conseguir.`, []];
    if (siVenden?.hay) return ['aclarar', `Sí, tenemos repuestos para la ${moto.texto}. ¿Qué pieza necesitas?`, ['pieza']];
    if (variosDelVideo) return ['aclarar', variosDelVideo.length > 1 ? `En ese video hay varios productos: ${lista(variosDelVideo)}. ¿Cuál te interesa?` : 'En ese video hay varios productos. ¿Cuál te interesa?', ['producto del video']];
    if (senala) return ['aclarar', video.pieza ? `¿Te interesa ${conArt(video.pieza)} del video? ¿De qué moto es la tuya?` : 'No puedo abrir el video desde aquí. ¿Qué pieza del video te interesa y de qué moto es?', ['pieza del video', 'moto']];
    if (nombres.length && !moto?.modelo && !moto?.modelo_texto) {
      const n = conArt(nombres.at(-1).toLowerCase());
      if (!modeloPreguntado) return ['aclarar', `Para confirmarte ${n} me falta saber cuál es tu ${clase || 'moto'}: ¿marca, modelo y cilindraje?`, ['modelo de la moto']];
      return ['derivar', `Con lo que me mandaste le paso al equipo tu solicitud de ${n}${deMoto}, para que confirme cuál es y si se puede pedir.`, []];
    }
    if (direccion && !nombres.length) return ['responder', `Estamos en ${direccion}.`, []];
    const faltan = lineas.filter((l) => l.estado === 'no_encontrado' || dudosas.includes(l));
    if (faltan.length) {
      const deAtributo = (l) => { const a = atributosPedidos.find(() => /botella|amortiguador/.test(l.k)); return conArt((l.nombre + (a ? ' ' + a[1] : '')).toLowerCase()); };
      const parecidas = exploraciones.filter((e) => e.filas.some((f) => f.existencia > 0 && !['misma_moto', 'otra_clase'].includes(f.relacion) && atributosPedidos.every((a) => !/botella|amortiguador/.test(e.k) || a[2].test(f.descripcion)))).map((e) => e.pieza.toLowerCase());
      const n = faltan.map(deAtributo);
      return ['derivar', `Para tu ${moto?.texto || 'moto'} no me aparece ${n.length > 1 ? 'ni ' + n.join(' ni ') : n[0]} en el inventario.${parecidas.length ? ` Tengo ${lista(parecidas)} de otras motos, pero no está confirmado que ${parecidas.length > 1 ? 'les sirvan' : 'le sirva'} a la tuya.` : ''} Le paso tu solicitud al equipo para que la revise.`, []];
    }
    return ['derivar', nombres.length ? `Le paso al equipo tu solicitud de ${lista([...new Set(nombres)].map((x) => conArt(x.toLowerCase())))}${deMoto} para que te la confirme.` : 'Le paso tu mensaje al equipo para que te responda por aquí.', []];
  };
  let sustituida = false; const porque = [];
  if (r.texto || (r.accion === 'derivar' && !r.sin_modelo) || (debeSugerir && !r.sin_modelo)) {
    let malos = r.texto ? controlar(r.texto, lineas) : [{ tipo: 'sin_texto', motivo: 'no quedó texto' }];
    if (r.texto && malos.length === 1 && malos[0].tipo === 'falta_direccion') { r.texto = `Estamos en ${direccion}. ${r.texto}`; correcciones.push('dirección de la configuración de la tienda agregada'); malos = []; }
    if (r.texto_neutro && !malos.length && (nombres.length || senala || rara)) malos = [{ tipo: 'texto_neutro', motivo: 'el supervisor dejó un texto que no atiende lo pedido' }];
    if (malos.length) {
      const [accion, t, falta] = seguro(); porque.push(...malos.map((m) => m.motivo));
      r = { ...r, texto: direccion && !plano(t).includes(plano(direccion).slice(0, 12)) ? `Estamos en ${direccion}. ${t}` : t, accion, decision: accion, falta: [...new Set([...(r.falta || []), ...falta])] };
      sustituida = true; correcciones.push('texto seguro del código: ' + malos.map((m) => m.tipo).join(', '));
    }
  }
  const porConfirmar = r.texto && /RD\$/.test(r.texto) ? c4.atributos.map((a) => 'si es ' + a) : [];
  if (acepta && historico && /^falta/.test(historico.situacion)) porConfirmar.push('cuál era el producto que se le ofreció');
  if (r.texto) r.texto = recortar(r.texto, canal);
  const origen = origenDe({ r, final: r.texto, corregido: { sustituida } });
  // Lo que se le informó queda en la memoria exacta (precio y existencia de ESE momento: nunca se usan como vigentes).
  if (r.texto) { const cods = new Set(lineas.filter((l) => l.codigo && r.texto.includes(Number((l.precio ?? l.precio_unitario ?? 0) / 100).toLocaleString('en-US'))).map((l) => l.codigo));
    const fichas = exploraciones.flatMap((e) => e.filas).filter((f) => cods.has(f.codigo)).map((f) => fichaDe(f, { precio_informado: f.precio, existencia_anterior: f.existencia, consultado_en: ahora, mensaje_id: msg.id, motivo: 'informado al cliente', atributos: atributosPedidos.map((a) => a[1]),
      confirmacion: f.relacion === 'misma_moto' ? 'compatible_segun_catalogo' : 'alternativa_por_verificar', certeza: f.relacion === 'misma_moto' ? 'media' : 'baja' }));
    if (fichas.length) estado.canal326.productos = recordar(estado.canal326.productos, fichas); }
  if (r.estado) r.estado.canal326 = estado.canal326;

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
    busquedas: [...(siVenden ? [{ pieza: null, termino: siVenden.termino, resultados: siVenden.resultados }] : []), ...exploraciones.flatMap((e) => e.consultas.map((q) => ({ pieza: e.pieza, ...q }))), ...(aclaracion?.busquedas || [])],
    hallazgos: exploraciones.flatMap((e) => e.filas.map((f) => ({ pieza: e.pieza, ...f, que_es: historico?.producto?.codigo === f.codigo ? 'producto_solicitado' : f.relacion === 'misma_moto' ? 'compatible_segun_catalogo' : 'alternativa_por_verificar' }))).slice(0, 12), historico, fotos: grupoFotos,
    accion_recomendada: humanoActivo ? 'Contestar lo nuevo (ver la sugerencia de Luna).' : porConfirmar.length ? 'Confirmar ' + porConfirmar.join(' y ') + ' y avisarle.' : casoAbierto ? 'Revisar la solicitud y contestarle.' : r.accion === 'aclarar' ? 'Esperar el dato que se le pidió.' : accionPara(c.estado),
    responsable: humanoActivo ? 'vendedor que atiende' : casoAbierto || porConfirmar.length ? 'sin asignar' : 'Luna', sugerencia,
  };
  const aprendizaje = [];
  if (videoSinVer && nombres.length && turno.concat(anteriores).some((m) => m.video)) { const p = propuestaPublicacion({ video, tenant_id: conv.tenant_id, canal, pieza: nombres.at(-1), moto, codigos: lineas.map((l) => l.codigo).filter(Boolean), mensaje_id: msg.id }); if (p) aprendizaje.push(p); }
  if (rara) aprendizaje.push({ tipo: 'nombre_desconocido', palabra: rara.palabra, estado: 'propuesta', contexto: { cc: rara.cc, anio: rara.anio, posicion: rara.posicion || null } });
  if (turno.some((m) => m.clase === 'foto') && nombres.length) aprendizaje.push({ tipo: 'foto_de_pieza', pieza: nombres.at(-1), moto: moto?.texto || null, estado: 'propuesta', fotos: grupoFotos?.ids || [], relacion: grupoFotos?.relacion || null });
  return { ...r, estado: r.estado || estado, version_canal: VERSION_326, sugerencia_interna: sugerencia, oportunidad, propuesta_aprendizaje: aprendizaje, correcciones_canal: correcciones, origen_texto: origen, motivos_sustitucion: porque,
    canal326: { lectura: L, notas, historico, productos: estado.canal326.productos, video: video ? { estado: video.estado, nivel: video.nivel, pasos: video.pasos } : null, humano_activo: humanoActivo, fuera_de_horario: abierta === false, permiso, texto_al_motor: r.sin_modelo ? null : texto } };
}
