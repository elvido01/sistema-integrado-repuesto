// Luna 2.9.2.5 — clasificador de CONTEXTO previo a cualquier motor comercial (anterior o nuevo).
// Local y determinista: no llama a ninguna IA, no lee inventario, no guarda texto.
//
// El dueño usa el MISMO WhatsApp para Repuestos Morla y para lo personal. Antes de que un motor
// salude, busque, derive, avise o conteste, esta capa decide si el mensaje es del negocio:
//   comercial → sigue al motor asignado (el porcentaje del piloto no cambia)
//   silencio  → nadie contesta ni avisa (personal, familiar, salud, gestión privada, ambiguo, confusión en charla personal)
//   humano    → nadie contesta; UNA persona se entera (confusión que persiste en una venta)
// Ante la duda entre personal y comercial: silencio (el dueño ve el mensaje en el Sales Hub de todas formas).
//
// historial = mensajes ANTERIORES al actual, en orden: { quien: 'cliente'|'luna'|'vendedor', texto, tipo, cuando }.
// 'vendedor' = cualquier persona de la tienda (también el dueño desde el teléfono).
import { plano } from '../luna29/texto.mjs';
import { CONCEPTOS, DEBILES } from '../luna29/diccionario.mjs';

export const VERSION_CONTEXTO = 'contexto-2925b.2';
// Política para fotos y audios SIN texto de contactos automáticos (luna_prod.config.adjuntos_politica):
//   conservador (por defecto) → solo con contexto comercial, o de un contacto que escribe por primera vez
//   estricto → solo con contexto comercial · abierto → como antes de 2.9.2.5-B
export const POLITICAS_ADJUNTOS = ['conservador', 'estricto', 'abierto'];

// Modos por contacto (los administra una persona; la IA nunca los pone sola).
export const MODOS = ['automatico', 'cliente', 'solo_humano', 'personal', 'observacion', 'suplidor', 'interno'];
export const MODOS_SIN_IA = new Set(['personal', 'solo_humano', 'interno']);

// ── Señales ───────────────────────────────────────────────────────────────
const MOTO_GENERICA = /\b(?:motocarro|pasola|motoneta|motor(?:es)?|motocicletas?|motos?)\b/;
const MOTOS = /\b(?:honda|suzuki|yamaha|tvs|bajaj|loncin[g]?|tauro|star|gato|haojue|jialing|kinlon|x ?1000|kawasaki|keeway|genesis|zongshen|lifan|qingqi|empire|pruss?|platina|boxer|pulsar|apache|strykers?|navi|tregoma|motocarro|pasola|motoneta|motor(?:es)?|motocicletas?|motos?|cg ?\d{3}|c g ?\d{3}|ax ?\d{1,3}|gn ?\d{2,3}|crx ?\d{3}|lx ?\d{3}\w*|xr ?\d{3}|cb ?\d{3}|dt ?\d{3}|rx ?\d{3}|\d{3} ?cc|\d{2,3}cc)\b/;
const PEDIDO = /\b(?:precio|precios|cuanto (?:cuesta|vale|sale|me sale|es|seria|cobra)|en cuanto|cotiza\w*|cotizacion|disponib\w*|existencia|tienen?|tienes|hay (?:de|para|el|la|los|las)|venden?|vendes|necesito|ocupo|busco|ando buscando|me (?:hace|hacen) falta|me (?:das|vende|vendes|consigues|consigue|mandas|envias)|pedido|factura|envios?|enviar|necesitan?|quieren?|separa(?:s|me|n)?|apartame|me guardas|enviame|despach\w*|retir\w*|paso a buscar|pasar a buscar|repuestos?|piezas?|garantia|devol\w*|transferencia|deposito|comprobante|lo mio|ya salio|cuando llega|catalogo|al por mayor|mayoreo|ubicad[oa]s?|donde (?:estan|quedan|queda)|direccion|horario|a que hora (?:abren|cierran)|estan abiertos|abren hoy)\b/;
// Retirar o reclamar lo que ya se compró o apartó: es del negocio aunque no nombre la pieza.
const RETIRO = /\b(?:que (?:compre|aparte|apartamos|pague|deje pagad[oa]|deje separad[oa]|encargue|me (?:cotizaron|vendieron|apartaron))|(?:buscar|recoger|retirar) (?:la|las|el|los|mi|mis) (?:piezas?|repuestos?|pedido|encargo))\b/;
// Coordinación personal de transporte o salidas: «paso a buscarte en la moto», «vamos a salir en la motocicleta».
const TRANSPORTE = /\b(?:buscarte|buscarme|recogerte|recogerme|me recoges|te recojo|recoge(?:r)? a (?:los|las|la|el|mi|tu)|paso por ti|pasa por mi|pasame a buscar|llevarte|llevarme|te llevo|llevame|dar(?:nos)? una vuelta|salir en (?:la|el|mi)|vamos a salir|vamos a dar|prestame (?:la|el|tu)|para ir (?:al|a la)|ven a buscarme)\b/;
const SEGUIMIENTO = /\b(?:lo mio|ya salio|mi pedido|mi envio|cuando llega|cuando me llega|ya lo enviaron|ya lo mandaron|lo que (?:hablamos|te pedi|les pedi|pedi|me cotizaste|quedamos)|el envio de|sigo esperando|todavia estoy esperando|que paso con (?:lo|el pedido|la pieza))\b/;
// Suplidores y cobros que no son ventas: no los atiende el motor comercial.
const SUPLIDOR = /\b(?:le|te) (?:escribo|saludo|hablo) de (?:la |el )?(?:distribuidora|importadora|empresa|compania|banco|financiera|cooperativa)\b|\bcheques?\b|\bestado de cuenta\b|\bla factura que (?:le|te) (?:envie|mande)\b|\bsu (?:factura|pago) (?:pendiente|vencid[oa])\b/;
const ACCIDENTE = /\b(?:choc(?:o|aste|amos|aron|ue)|se cayo|me cai|se accidento|accidente|gracias a dios que (?:esta|estas|no))\b/;
const SALUD = /\bcomo (?:sigues|sigue|estas|esta|amaneciste|amanecio|te sientes|se siente) de (?:la |el |tu |su )?\w+|\b(?:tom[ae]s?|bebe|beber) (?:mucha |bastante |tu |el |la )?(?:agua|jugo|te|medicina|pastilla|remedio)|\bcuida(?:te|se)\b|\bno te descuides\b|\bmejorate\b|\bque te mejores\b|\bdescansa\b|\benferm\w*|\bfiebre\b|\bgripe\b|\bdoctor\w*\b|\bmedico\b|\bhospital\b|\bclinica\b|\bpresion alta\b|\bsalud\b|\brecuperate\b|\bpastillas?\b(?! (?:de |del )?frenos?| delanter| traser)|\boperaci[oó]n\b/;
const FAMILIA = /\b(?:los ninos|las ninas|los nenes|las nenas|los muchachos|los chamaquitos|mami|papi|abuela|abuelo)\b|\b(?:mi|tu|su) (?:mama|madre|papa|padre|esposa|esposo|marido|mujer|hij[oa]s?|niet[oa]s?|herman[oa]s?|abuel[oa]s?|ti[oa]s?|suegr[oa]s?|cunad[oa]s?|primo|prima|familia|novia|novio|sobrin[oa]s?|ahijad[oa]s?|padrino|madrina|nuera|yerno|comadre|vecin[oa]s?)\b|\bcumpleanos\b|\bboda\b|\bvelorio\b|\bmisa\b|\bculto\b|\biglesia\b|\bbautizo\b|\bfuneral\b/;
const PRIVADO = /\bfumig\w*|\bsumig\w*|\bmosquitos?\b|\bcucarachas?\b|\blimpi\w* (?:la|de la) casa\b|\bla casa\b|\bplomer\w*|\belectricista\b|\bnevera\b|\bestufa\b|\baire acondicionado\b|\balmuerzo\b|\bcena\b|\bcomida\b|\bjunte\b|\breunion\b|\bfiesta\b|\bel solar\b|\bla finca\b|\bel alquiler\b|\bla renta\b|\bel colegio\b|\bla escuela\b|\bvisitarte\b|\bte visito\b|\b(?:el|al) juego\b|\b(?:la|a la) pelota\b|\b(?:el|al) partido\b|\bcolmado\b|\bla cena\b|\bel trabajo\b|\bjunta (?:del? (?:domingo|lunes|martes|miercoles|jueves|viernes|sabado)|de vecinos|de la iglesia)\b|\b(?:me prestaste|te preste|prestame|la plata que)\b|\bdej[eo] (?:la|las) llaves?\b/;
const AFECTO = /\bte quiero\b|\bte extrano\b|\bmi amor\b|\bdios te (?:cuide|acompane|proteja)\b|\bun abrazo\b|\bsaludos a (?:tu|la) (?:familia|casa|esposa|mama)\b/;
const FAMILIAR = /\b(?:manito|manita|hermano|hermanito|hermana|mi hermano|primo|compadre|compai|compa|loco|mi pana|pana|tio|tia|mi amor|amigo|amiga|bro|viejo)\b/;
const SALUDO = /^(?:(?:hola|buenas|buenos dias|buenas tardes|buenas noches|saludos|klk|que lo que|como estas|como esta|como tu estas|como andas|que tal|que hay|dime|epa|hey)\b[ ,]*)+/;
const DESPIDE = /\b(?:gracias|muchas gracias|esta bien|ok|okay|dale|perfecto|bendiciones|amen|manana hablamos|manana nos comunicamos|luego hablamos|despues te aviso|te aviso|fue un placer|hasta luego|nos vemos|chao|bye)\b/;
const CONFUSO = /\b(?:no (?:te |le )?entiendo|no entendi|no se de que (?:tu )?habla\w*|de que (?:tu )?habla\w*|como asi|yo no pedi eso|no pedi eso|eso no (?:fue|es) lo que (?:te )?pregunte|no fue lo que pregunte|estas confundid\w*|esta confundid\w*|te equivocaste|se equivoco|que es eso|y eso que es|que llamada|cual llamada|que pedido|cual pedido)\b/;
const SOLO_PREGUNTA = /^\s*(?:\?+|¿+\?*|qu[eé]\s*\?*|que\?|eh\??|\?{2,}|🤔+|😕+|🤨+|😳+|😐+|🧐+)\s*$/u;
const SOLO_EMOJI = /^[\p{Extended_Pictographic}\p{Emoji_Component}\s\u200d\ufe0f]+$/u;

// Marca o modelo concreto (sin «moto», «motor», «pasola»…).
const MOTO_CONCRETA = new RegExp(MOTOS.source.replace('|motocarro|pasola|motoneta|motor(?:es)?|motocicletas?|motos?', ''));
const piezasDe = (t) => CONCEPTOS.filter((c) => c.patron.test(t)).map((c) => c.k);

/** Señales de UN texto (sin guardar el texto: solo nombres de señales). */
// Etiquetas que pone el sistema a un adjunto sin texto («📎 Imagen», «🎤 Audio» sin transcribir): no son palabras del cliente.
const ETIQUETA_ADJUNTO = /^(?:📎|🎤|📷|🖼️?|🎥|📄)\s*(?:imagen|foto|video|video compartido|audio|nota de voz|archivo|documento|sticker)?\s*$/iu;
export function senalesDe(texto) {
  const crudo = ETIQUETA_ADJUNTO.test(String(texto || '').trim()) ? '' : String(texto || '').trim();
  const t = ' ' + plano(crudo.replace(/^🎤\s*/u, '')) + ' ';
  const piezas = piezasDe(t);
  const fuertes = piezas.filter((k) => !DEBILES.has(k) && !CONCEPTOS.find((c) => c.k === k)?.generico);
  return {
    piezas, piezasFuertes: fuertes,
    moto: MOTOS.test(t), motoGenerica: MOTO_GENERICA.test(t) && !MOTO_CONCRETA.test(t), retiro: RETIRO.test(t), transporte: TRANSPORTE.test(t), accidente: ACCIDENTE.test(t), pedido: PEDIDO.test(t), seguimiento: SEGUIMIENTO.test(t), suplidor: SUPLIDOR.test(t), palabras: t.trim() ? t.trim().split(' ').length : 0,
    salud: SALUD.test(t), familia: FAMILIA.test(t), privado: PRIVADO.test(t), afecto: AFECTO.test(t),
    familiar: FAMILIAR.test(t), saludo: SALUDO.test(t.trim().replace(/^(?:(?:mi )?(?:manito|manita|hermano|hermanito|hermana|primo|compadre|compai|pana|bro|amigo|amiga|tio|tia|loco|viejo|[a-z]+) )?/, '')) || SALUDO.test(t.trim()), despedida: DESPIDE.test(t),
    confuso: CONFUSO.test(t) || SOLO_PREGUNTA.test(crudo), soloEmoji: !!crudo && SOLO_EMOJI.test(crudo) && !/[a-z0-9]/i.test(crudo),
    vacio: !t.trim(),
  };
}

/** Puntaje comercial: pieza concreta o moto pesan más que un verbo de pedido suelto. */
function comercialDe(s) {
  let c = 0;
  if (s.piezasFuertes.length) c += 2; else if (s.piezas.length) c += 0.5;
  if (s.moto && !s.motoGenerica) c += 1.5;
  else if (s.motoGenerica && (s.piezas.length || s.pedido || s.retiro)) c += 0.5; // «la moto» sola es el vehículo, no un pedido
  if (s.retiro) c += 2;
  if (s.pedido) c += 1;
  if (s.seguimiento) c += 2;                       // «¿ya salió lo mío?»: se investiga si hay pedido
  if (s.pedido && s.piezas.length && !s.piezasFuertes.length) c += 1; // «necesito una bomba»: pieza nombrada y pedida
  return c;
}
const personalDe = (s) => (s.salud ? 2 : 0) + (s.familia ? 2 : 0) + (s.privado ? 2 : 0) + (s.afecto ? 1.5 : 0) + (s.transporte ? 2 : 0) + (s.accidente ? 2 : 0);

/** ¿Hubo una solicitud comercial concreta del cliente en el historial reciente? */
function historiaComercial(historial) {
  return historial.filter((h) => h.quien === 'cliente').slice(-15).some((h) => comercialDe(senalesDe(h.texto)) >= 2);
}

/** Tema que viene arrastrando la conversación: lo último que dijeron una persona de la tienda o el cliente. */
function temaPrevio(historial, ahora, horas = 48) {
  const recientes = historial.filter((h) => !h.cuando || !ahora || ahora - h.cuando < horas * 3600e3);
  for (let i = recientes.length - 1; i >= 0 && i >= recientes.length - 6; i--) {
    const h = recientes[i];
    if (h.quien === 'luna') continue; // lo que dijo Luna no define el tema
    const s = senalesDe(h.texto);
    const c = comercialDe(s), p = personalDe(s);
    if (p > 0 && c < 2) return 'personal';
    if (c >= 2) return 'comercial';
  }
  return null;
}

/** Cuántas veces seguidas (al final del historial) el cliente se mostró confundido tras un mensaje de Luna. */
function confusionesSeguidas(historial) {
  let n = 0;
  for (let i = historial.length - 1; i >= 1; i--) {
    const h = historial[i];
    if (h.quien !== 'cliente') continue;
    const anterior = historial.slice(0, i).reverse().find((x) => x.quien !== 'cliente');
    if (senalesDe(h.texto).confuso && anterior?.quien === 'luna') n++; else break;
  }
  return n;
}

const resultado = (categoria, decision, confianza, senales, extra = {}) => ({ version: VERSION_CONTEXTO, categoria, decision, confianza, senales, ...extra });

/**
 * Decide el CONTEXTO del mensaje actual. Nunca llama a una IA.
 * @param {{ texto: string, tipo?: string, historial?: any[], modo?: string, ahora?: number, consolidado?: string }} x
 */
export function clasificarContexto({ texto, tipo = 'text', historial = [], modo = 'automatico', ahora = Date.now(), consolidado, adjuntos = 'conservador' }) {
  // 1. Lo que decidió una persona manda sobre todo lo demás.
  if (MODOS_SIN_IA.has(modo)) return resultado(modo === 'interno' ? 'EMPLEADO_INTERNO' : modo === 'personal' ? 'PERSONAL' : 'INTERVENCION_HUMANA', 'silencio', 1, ['modo_contacto:' + modo], { fuente: 'contacto' });
  if (modo === 'observacion') return resultado('OBSERVACION', 'silencio', 1, ['modo_contacto:observacion'], { fuente: 'contacto', observacion: true });
  if (modo === 'suplidor') return resultado('SUPLIDOR', 'silencio', 1, ['modo_contacto:suplidor'], { fuente: 'contacto' });

  const s = senalesDe(consolidado || texto);
  const c = comercialDe(s), p = personalDe(s);
  const nombres = Object.entries(s).filter(([k, v]) => v === true).map(([k]) => k).concat(s.piezas.length ? ['pieza'] : []);
  const ultimoTienda = [...historial].reverse().find((h) => h.quien !== 'cliente');
  const previo = temaPrevio(historial, ahora);
  const conVenta = historiaComercial(historial);
  const cliente = modo === 'cliente';

  // 2. Desconcierto («no te entiendo», «¿de qué hablas?», «🤔» justo después de Luna).
  if (s.confuso && ultimoTienda?.quien === 'luna') {
    const veces = confusionesSeguidas(historial) + 1;
    if (previo === 'personal' || (!conVenta && c < 2)) return resultado('CONFUSION', 'silencio', 0.9, [...nombres, 'tras_luna', 'sin_venta'], { fuente: 'determinista', confusion: veces });
    if (veces >= 2) return resultado('CONFUSION', 'humano', 0.85, [...nombres, 'tras_luna', 'persiste'], { fuente: 'determinista', confusion: veces });
    return resultado('CONFUSION', 'comercial', 0.7, [...nombres, 'tras_luna'], { fuente: 'determinista', confusion: veces, corregir: true });
  }

  // 2b. Suplidor o cobro que no es venta: silencio (el flujo de suplidores lo ve una persona).
  if (s.suplidor && !(s.piezasFuertes.length && s.moto)) return resultado('SUPLIDOR', 'silencio', 0.8, nombres, { fuente: 'determinista' });

  // 3. Asunto personal claro sin pedido comercial concreto.
  if (p > 0 && c < 2) {
    const cat = s.salud || s.accidente ? 'SALUD_PERSONAL' : s.familia ? 'FAMILIAR' : s.privado ? 'GESTION_PRIVADA' : 'PERSONAL';
    return resultado(cat, 'silencio', 0.9, nombres, { fuente: 'determinista' });
  }
  // Pedido concreto (pieza, moto, precio) gana aunque venga con «manito» o un «Dios te bendiga».
  if (c >= 2) {
    // Relato personal que nombra una pieza sin pedirla («se me pinchó la goma camino a la iglesia»): no es un pedido.
    if (p > 0 && !s.pedido && !s.seguimiento && !s.retiro && !/\?/.test(String(consolidado || texto))) return resultado('AMBIGUA', cliente ? 'comercial' : 'silencio', 0.55, [...nombres, 'relato_personal_con_pieza'], { fuente: 'determinista' });
    if (p > 0 && !s.piezasFuertes.length && !s.moto && !(s.pedido && s.piezas.length) && !s.seguimiento) return resultado('AMBIGUA', cliente ? 'comercial' : 'silencio', 0.5, nombres, { fuente: 'determinista' });
    return resultado(s.pedido && /lo mio|ya salio|cuando llega|pedido|envio/.test(plano(texto)) ? 'COMERCIAL_ENVIO' : 'COMERCIAL_REPUESTOS', 'comercial', 0.9, nombres, { fuente: 'determinista' });
  }

  // 4. Sin señales propias: decide lo que venía hablándose.
  // Vuelve a lo del negocio (envío, pedido) en una conversación que ya tiene una venta: sigue al motor.
  if (previo === 'personal' && !cliente && !(c >= 1 && conVenta)) return resultado('PERSONAL', 'silencio', 0.8, [...nombres, 'tema_previo_personal'], { fuente: 'determinista' });
  if (s.soloEmoji || s.vacio) {
    if (tipo === 'image' || tipo === 'audio' || tipo === 'video' || tipo === 'document') return politicaAdjunto({ tipo, historial, ahora, cliente, conVenta, previo, adjuntos, nombres });
    return resultado('DESCONOCIDA', 'silencio', 0.7, [...nombres, 'solo_emoji'], { fuente: 'determinista' });
  }
  if (s.saludo && !c) {
    // «Hermano, ¿cómo estás?» de alguien que nunca ha pedido nada: puede ser personal → silencio.
    if (s.familiar && !conVenta && !cliente) return resultado('AMBIGUA', 'silencio', 0.6, [...nombres, 'saludo_familiar_sin_venta'], { fuente: 'determinista' });
    return resultado('COMERCIAL_REPUESTOS', 'comercial', 0.6, [...nombres, 'saludo'], { fuente: 'determinista' });
  }
  const ultimaTienda = ultimoTienda?.cuando || 0;
  if (!c && !cliente && s.palabras >= 5 && (!ultimaTienda || ahora - ultimaTienda > 2 * 3600e3) && tipo !== 'image') {
    return resultado('AMBIGUA', 'silencio', 0.6, [...nombres, 'largo_sin_senal_comercial'], { fuente: 'determinista' });
  }
  if (s.despedida && !c) return resultado(conVenta ? 'DESPEDIDA' : 'AGRADECIMIENTO', conVenta || cliente ? 'comercial' : 'silencio', 0.7, nombres, { fuente: 'determinista' });
  // Charla corta sin pedido en una conversación SIN historia comercial: no es del negocio (o no se sabe).
  if (!conVenta && !cliente && !c && tipo === 'text') return resultado('AMBIGUA', 'silencio', 0.5, [...nombres, 'sin_historia_comercial'], { fuente: 'determinista' });
  return resultado(c > 0 ? 'COMERCIAL_REPUESTOS' : 'DESCONOCIDA', 'comercial', 0.5, nombres, { fuente: 'determinista' });
}

/**
 * Foto, audio, video o documento SIN texto de un contacto automático (los protegidos ya salieron antes).
 * No se asume que toda foto es de una moto: solo pasa al motor (visión / transcripción) con contexto comercial.
 */
function politicaAdjunto({ tipo, historial, ahora, cliente, conVenta, previo, adjuntos, nombres }) {
  const r = (decision, motivo, conf = 0.6) => resultado(decision === 'comercial' ? 'COMERCIAL_REPUESTOS' : 'AMBIGUA', decision, conf, [...nombres, 'adjunto', motivo], { fuente: 'determinista', adjunto: { tipo, motivo } });
  if (adjuntos === 'abierto') return r('comercial', 'politica_abierta', 0.5);
  if (cliente) return r('comercial', 'contacto_cliente', 0.8);
  const tienda24 = historial.filter((h) => h.quien !== 'cliente' && (!h.cuando || ahora - h.cuando < 24 * 3600e3));
  if (tienda24.some((h) => /\b(?:foto|fotos|imagen|audio|nota de voz|video)\b/.test(plano(h.texto)))) return r('comercial', 'adjunto_solicitado', 0.85);
  if (previo === 'personal') return r('silencio', 'conversacion_personal_reciente', 0.85);
  if (previo === 'comercial' || conVenta) return r('comercial', 'asunto_comercial_abierto', 0.75);
  if (!historial.length) return adjuntos === 'estricto' ? r('silencio', 'contacto_nuevo_estricto') : r('comercial', 'contacto_nuevo', 0.5);
  return r('silencio', 'sin_contexto_comercial', 0.7);
}

/**
 * ¿Se puede mandar este adjunto (audio a transcribir, foto a la visión) a un servicio externo?
 * pre = respuesta de luna_contexto_previo (sin texto si el contacto está protegido). Misma regla para
 * zernio-webhook, whatsapp-oficial y crm-agente. deTienda = audio que manda la propia tienda.
 */
export function adjuntoPermitido({ pre, tipo = 'audio', messageId = null, deTienda = false, ahora = Date.now() }) {
  if (!pre || pre.existe === false) return { permitido: false, motivo: 'sin_conversacion' };
  if (pre.protegido) {
    // Personal, interno y solo atención humana: nada sale. La lista privada, donde la capa está encendida.
    if (pre.fuente === 'contacto' && ['personal', 'interno', 'solo_humano'].includes(pre.modo)) return { permitido: false, motivo: 'contacto_protegido:' + pre.modo };
    if (pre.fuente === 'lista_privada' && pre.activo) return { permitido: false, motivo: 'lista_privada' };
    if (!pre.activo) return { permitido: true, motivo: 'capa_apagada' };
    // Observación, pausa o suplidor: Luna no contesta, pero la transcripción sirve a la persona que atiende.
    return { permitido: !deTienda, motivo: 'contacto_' + pre.modo };
  }
  if (!pre.activo) return { permitido: true, motivo: 'capa_apagada' };   // otras empresas: como siempre
  const historial = (pre.historial || []).map((h) => ({ ...h, cuando: Number(h.cuando) })).filter((h) => !messageId || h.id !== messageId);
  const r = clasificarContexto({ texto: '', tipo, historial, modo: pre.modo || 'automatico', ahora, adjuntos: pre.adjuntos || 'conservador' });
  const motivo = r.adjunto?.motivo || r.categoria;
  if (deTienda) return { permitido: r.decision === 'comercial' && ['asunto_comercial_abierto', 'adjunto_solicitado', 'contacto_cliente', 'politica_abierta'].includes(motivo), motivo };
  return { permitido: r.decision === 'comercial', motivo };
}

// ── Protecciones compartidas antes de ENVIAR (motor anterior y nuevo) ───────
// 3.2.3 (caso real Haojue KA150): se mira SOLO dentro de las preguntas. «Ya tengo la marca y el modelo: Haojue KA150» es una
// afirmación (se bloqueaba por error) y «¿me confirmas si la marca es Haojue?» vuelve a pedir lo dicho (pasaba).
const PIDE_MOTO = /\b(?:(?:me )?(?:confirm\w*|asegur\w*) (?:si |que )?(?:la |el |tu |su )?(?:marca|modelo|moto)|(?:la |el |tu )?(?:marca|modelo) (?:es|seria) (?:\w+ )?(?:verdad|cierto|correcto)|cual es (?:la |el |tu |su )(?:marca|modelo|moto)|que marca|que modelo|de que (?:moto|marca|modelo)|que (?:moto|marca|modelo)(?: de moto)? (?:es|tienes|tiene)|para que (?:moto|modelo)|(?:dime|indicame|me dices|me das) (?:la |el )?(?:marca|modelo)|la marca(?:,)? (?:el )?modelo|marca y (?:el )?modelo|marca, (?:el )?modelo)\b/;
const PIDE_FOTO = /\b(?:(?:mandame|enviame|me (?:mandas|envias|puedes mandar|puedes enviar)|puedes (?:mandarme|enviarme)) (?:una |otra )?fotos?|(?:una |otra )?fotos? (?:clara|mas clara|de la pieza|completa))\b/;
// 3.2.3: también el punto de montaje concreto para comparar una pieza alternativa (soportes, anclajes, salida, conector, rosca, medida).
const FOTO_CONCRETA = /\b(?:donde van|de la parte|del lado|de los tornillos|de la etiqueta|del codigo|del numero|de la base|de abajo|de arriba|por detras|de frente|de los soportes|de los anclajes|de los huecos|de los ganchos|de los puntos|de la salida|del conector|de la rosca|de la medida|de las medidas)\b/;
const PREGUNTA = /\?/;

const palabrasDe = (x) => new Set(plano(x).split(' ').filter((w) => w.length > 2));
function parecido(a, b) {
  const A = palabrasDe(a), B = palabrasDe(b);
  if (!A.size || !B.size) return 0;
  let n = 0; for (const w of A) if (B.has(w)) n++;
  return n / (A.size + B.size - n);
}
/** Lo que escribió el cliente desde la última intervención de la tienda (su turno, aunque sean varios mensajes). */
export function turnoDelCliente(historial) {
  const out = [];
  for (let i = historial.length - 1; i >= 0 && historial[i].quien === 'cliente'; i--) out.unshift(historial[i]);
  return out;
}

/** ¿Alguna PREGUNTA del texto pide (o pide confirmar) la marca, el modelo o la moto? Las afirmaciones no cuentan. */
export function preguntaLaMoto(texto) {
  const preguntas = String(texto || '').match(/¿[^?]*\?|[^.!?¿\n]*\?/g) || [];
  return preguntas.some((p) => PIDE_MOTO.test(' ' + plano(p) + ' '));
}

/**
 * Revisión final, la misma para los dos motores, justo antes de enviar.
 * historial incluye el mensaje actual al final. Devuelve { ok, motivo, tipo } y, si solo hubo que quitar una
 * frase (compromiso viejo que el cliente no retomó), { ok: true, texto, ajuste }.
 */
export function revisarAntesDeEnviar({ texto, historial = [], ahora = Date.now(), faltaModelo = false }) {
  // Anti-bucle: lo mismo (o casi) que Luna ya dijo en sus últimos mensajes no se repite.
  const yo = plano(texto);
  if (yo.split(' ').length >= 4 && historial.filter((h) => h.quien === 'luna').slice(-3).some((h) => parecido(h.texto, texto) >= 0.7)) {
    return { ok: false, tipo: 'repite_lo_mismo', motivo: 'iba a repetir lo mismo que ya le dijo' };
  }
  // Memoria en su contexto: la llamada o el envío pendiente solo se menciona si el cliente lo retoma.
  const textoCliente = turnoDelCliente(historial).map((h) => h.texto).join(' ');
  if (compromisoFueraDeContexto({ respuesta: texto, textoCliente })) {
    const resto = String(texto).split(/(?<=[.!?])\s+/).filter((f) => !NOMBRA_COMPROMISO.test(' ' + plano(f) + ' ')).join(' ').trim();
    if (!resto || resto.split(' ').length < 3) return { ok: false, tipo: 'compromiso_fuera_de_contexto', motivo: 'solo iba a recordar un compromiso que el cliente no mencionó' };
    const r2 = revisarAntesDeEnviar({ texto: resto, historial, ahora, faltaModelo });
    return r2.ok ? { ok: true, texto: r2.texto || resto, ajuste: 'quito_compromiso_fuera_de_contexto' } : r2;
  }
  const t = ' ' + yo + ' ';
  const clientes = historial.filter((h) => h.quien === 'cliente');
  const ultimo = clientes.at(-1);
  // Moto ya dicha (por el cliente o la tienda) en lo reciente → no se vuelve a pedir.
  const motoDicha = historial.slice(-20).some((h) => h.quien !== 'luna' && MOTO_CONCRETA.test(' ' + plano(h.texto) + ' '));
  // 3.2.5: con SOLO la marca dicha («Bajaj 125») preguntar el modelo es el dato que falta, no repetir la pregunta.
  const soloModelo = faltaModelo && !(String(texto).match(/¿[^?]*\?/g) || []).some((q) => /\bmarca\b|\bque moto\b/.test(plano(q)));
  if (preguntaLaMoto(texto) && motoDicha && !soloModelo) return { ok: false, tipo: 'repite_moto', motivo: 'iba a pedir la moto que ya se dijo' };
  // Foto ya recibida en las últimas 24 h → no se pide «una foto» genérica otra vez (sí un detalle concreto).
  const fotoReciente = clientes.some((h) => h.tipo === 'image' && (!h.cuando || ahora - h.cuando < 24 * 3600e3));
  if (PIDE_FOTO.test(t) && fotoReciente && !FOTO_CONCRETA.test(t)) return { ok: false, tipo: 'repite_foto', motivo: 'iba a pedir otra foto sin decir qué detalle falta' };
  // Despedida clara del cliente → nada de preguntas nuevas.
  const sUlt = senalesDe(ultimo?.texto || '');
  if (sUlt.despedida && comercialDe(sUlt) < 2 && PREGUNTA.test(texto)) return { ok: false, tipo: 'tras_despedida', motivo: 'el cliente se despidió: no se le hacen más preguntas' };
  return { ok: true };
}

// ── Memoria en su contexto ─────────────────────────────────────────────────
const NOMBRA_COMPROMISO = /\b(?:quedamos en llamarte|te (?:van a )?llam\w*|llamada|que te llamen|pendiente (?:de )?(?:llamar|una llamada)|el envio (?:de|que)|tu (?:pedido|envio|cotizacion) (?:sigue|esta)|la cotizacion (?:que|sigue|esta)|sigue pendiente con el equipo)\b/;
const RETOMA = /\b(?:llam\w*|envio|enviar|envia\w*|pedido|cotiza\w*|esper\w*|lo mio|salio|que paso|y entonces|alguna novedad|novedad|cuando|todavia|aun|ya me|me dijeron|me dijiste|quedaron|quedamos|prometi\w*|lleg\w*|consegui\w*|consigu\w*|a cuanto|me confirmas?)\b/;
/** ¿La respuesta saca un compromiso anterior que el cliente no está retomando? */
export function compromisoFueraDeContexto({ respuesta, textoCliente }) {
  const r = ' ' + plano(respuesta) + ' ';
  if (!NOMBRA_COMPROMISO.test(r)) return false;
  return !RETOMA.test(' ' + plano(textoCliente) + ' ');
}
