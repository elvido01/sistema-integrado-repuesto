// Luna 2.9.2.2 — memoria persistente de COMPROMISOS COMERCIALES y hechos de la conversación.
//
// Un compromiso es algo que alguien (casi siempre la tienda) quedó en hacer: despachar,
// mandar un recibo, consultar a un suplidor, llamar… Se detecta en los mensajes del
// vendedor, de Luna y del cliente, con la fecha ORIGINAL de cada mensaje.
//
// Reglas (no se relajan):
//  - Un compromiso no se da por cumplido porque pasó su fecha: vence y pide revisión.
//  - La intención de compra del cliente no es una compra confirmada.
//  - Un mensaje ambiguo no se vuelve una obligación confirmada: queda «detectado».
//  - Un comprobante (foto) no es un pago verificado. Una reserva prometida en el chat no
//    es una reserva del sistema.
//  - Lo detectado automáticamente se distingue de lo confirmado por una persona.
//
// MemoriaComercial es la implementación en memoria (laboratorio, simulación y pruebas);
// sql/luna_2922_compromisos_borrador.sql es el mismo contrato en la base (NO aplicado).

import { interpretarTiempo, vencimiento, plano, ZONA_MORLA } from './tiempo.mjs';
import { temaDePregunta } from '../luna29/estado.mjs';
import { datosDeEnvio, datosPedidos, datosFaltantes, datosCorregidos } from './datosEnvio.mjs';

export const ESTADOS = ['detectado', 'propuesto', 'confirmado', 'pendiente', 'en_proceso', 'proximo_a_vencer', 'vencido',
  'cumplido', 'cancelado', 'sustituido', 'en_disputa', 'pendiente_verificacion'];
export const ABIERTOS = new Set(['detectado', 'propuesto', 'confirmado', 'pendiente', 'en_proceso', 'proximo_a_vencer', 'vencido', 'pendiente_verificacion', 'en_disputa']);
export const CLASES = {
  A: 'promesa_vendedor', B: 'solicitud_cliente', C: 'intencion_cliente', D: 'estimacion_llegada', E: 'reserva_sistema',
  F: 'historica', G: 'cancelado', H: 'sustituido', I: 'pendiente_verificar',
};
export const TIPOS = {
  despacho: 'Despacho / envío del pedido', enviar_recibo: 'Enviar recibo o comprobante de envío', enviar_factura: 'Enviar factura',
  enviar_cotizacion: 'Enviar cotización', consultar_suplidor: 'Consultar a un suplidor o distribuidor', averiguar: 'Averiguar y responder',
  avisar_llegada: 'Avisar cuando llegue', llamar: 'Llamar al cliente', reserva: 'Guardar / reservar pieza', pieza_pendiente: 'Pieza pendiente',
  llegada_mercancia: 'Llegada de mercancía (estimación)', retiro: 'El cliente pasa a retirar', intencion_compra: 'Intención de compra del cliente',
};

/** «Mejor el martes», «perdón, me equivoqué», «corrijo»: la tienda CORRIGE su propio mensaje (no es una contradicción abierta). */
export const CORRIGE = /\b(?:mejor|corrijo|correccion|perdon|disculp\w*|me equivoque|nos equivocamos|al final|en vez de|en lugar de|cambio de planes|se (?:movio|cambio|paso) para|ahora (?:sale|es|va))\b/;
const VENDE = new Set(['vendedor', 'persona', 'luna', 'agente', 'nosotros']);
const recorte = (t, n = 160) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, n);

// Patrones sobre texto plano (sin tildes, minúsculas).
const P = {
  recibo: /\b(?:te|le|les)\s+(?:voy a |vamos a )?(?:mand|envi|pas)\w*\s+(?:el |la |un |una |su |tu )?(?:recibo|comprobante|guia|conduce|foto del (?:recibo|envio))\b/,
  factura: /\b(?:te|le|les)\s+(?:voy a |vamos a )?(?:mand|envi|pas|hag|prepar)\w*\s+(?:el |la |una |su |tu )?factura\b|\b(?:mando|envio|paso) (?:la|su|tu) factura\b/,
  cotizacion: /\b(?:te|le|les)\s+(?:voy a |vamos a )?(?:prepar|hag|hac|mand|envi|pas)\w*\s+(?:el |la |una |su |tu )?(?:cotizacion|presupuesto)\b/,
  suplidor: /\b(?:dejame|deja ?me|voy a|vamos a|te voy a)\s+(?:investigar|consultar|averiguar|preguntar|chequear|verificar)\b[^.!?]*\b(?:suplidor|distribuidor|proveedor|conseguimos|consigo|conseguirlo|conseguirla|si (?:lo|la) (?:hay|tienen))\b|\bvoy a consultar si (?:lo|la) conseguimos\b/,
  // 3.2.5 (caso real): «Para mañana te lo consigo» no se reconocía y la promesa se perdía.
  conseguir: /\b(?:te|le|se) (?:lo|la|los|las) (?:consigo|conseguimos|consigue|traigo|traemos|encargo|encargamos|pido|pedimos|busco|buscamos)\b|\b(?:voy a|vamos a) (?:conseguir|encargar|traer)(?:te|le)?(?:lo|la|los|las)\b/,
  precio_pendiente: /\b(?:te|le) (?:confirmo|confirmamos|averiguo|digo|aviso|doy|mando|paso) (?:el|del|con el) precio\b/,
  averiguar: /\b(?:dejame|deja ?me)\s+(?:ver|chequear|averiguar|investigar|confirmar)\b|\bvoy a (?:averiguar|chequear|investigar|confirmar)\b/,
  llamar: /\b(?:te|le)\s+(?:llamo|llamamos|llamare|voy a llamar|vamos a llamar|marco|timbro)\b/,
  avisar: /\b(?:te|le)\s+(?:aviso|avisamos|avisare|escribo|escribimos)\b[^.!?]*\bcuando\b|\bcuando (?:llegue|lleguen|entre|entren)\b[^.!?]*\b(?:te|le)\s+(?:aviso|avisamos|escribo)\b/,
  pendiente: /\b(?:te|le)\s+tengo pendiente\s+(?:el |la |los |las )?([a-z]+)/,
  reserva: /\b(?:te|le)\s+(?:guardamos|guardo|guardare|separamos|separo|apartamos|aparto|reservamos|reservo|dejo guardad\w*)\b/,
  llegada: /\b(?:llega|llegan|me llega|me llegan|nos llega|nos llegan|entra|entran|viene|vienen)\b[^.!?]*\b(?:mercancia|contenedor|pedido del suplidor|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|lunes|martes|miercoles|jueves|viernes|sabado|domingo|proxima semana|semana que viene)\b|\b(?:el|la|los|las) [a-z]+ (?:llega|llegan) (?:en|el|la|para)\b/,
  despacho: /\bse (?:le|te) (?:estara|esta|va a|va|ira)\s+(?:realizando|haciendo|poniendo|mandando|enviando|despachando|realizar|hacer|poner|mandar|enviar|despachar)\w*\s+(?:el )?(?:envio|pedido|paquete|despacho)\b|\b(?:te|se|le) (?:lo|la|los|las) (?:envio|enviamos|enviare|mando|mandamos|despacho|despachamos|pongo|ponemos)\b|\b(?:sale|saldra|sale ya)\s+(?:tu|su|el)\s+(?:pedido|paquete|envio)\b|\bhacemos el (?:despacho|envio)\b|\bse (?:le|te) (?:pone|pondra) el envio\b|\b(?:realizando|haciendo|preparando) (?:el|su|tu) (?:envio|pedido|despacho)\b|\b(?:te|le) (?:hago|hacemos) el (?:envio|despacho)\b|\b(?:tu|su|el) (?:pedido|paquete|envio)(?: (?:de|del|de la|de las|de los) [a-z]+(?: [a-z]+)?)? (?:sale|saldra|se envia|se despacha|va a salir|lo despachamos)\b/,
  // Cumplimiento declarado por la tienda.
  hecho_despacho: /\bya (?:se )?(?:lo |la |los |las |le |te )?(?:envie|enviamos|envio|mande|mandamos|despache|despachamos|salio|sali[oó] el pedido)\b|\bya (?:fue|esta) (?:enviad|despachad)\w*\b|\bya va en camino\b/,
  hecho_recibo: /\bahi (?:le|te) (?:va|mando|envio) (?:el|la) (?:recibo|comprobante|guia|factura)\b|\bya (?:le|te) (?:mande|envie|pase) (?:el|la) (?:recibo|comprobante|guia|factura)\b/,
  cancela: /\b(?:ya no (?:lo|la|los|las)? ?(?:quiero|necesito|envien|mandes|manden|envies)|cancel\w*|olvidalo|olvidate de eso|no (?:lo|la) (?:envies|envien|mandes|manden))\b/,
  // Del cliente.
  pide_recibo: /\b(?:me|nos)\s+(?:envia|envian|envias|manda|mandan|mandas|pasa|pasan)\w*\s+(?:un |el |la |una )?(?:recibo|comprobante|guia|conduce)\b/,
  pide_cotizacion: /\b(?:me|nos)\s+(?:envia|envian|envias|manda|mandan|mandas|pasa|pasan|hace|hacen)\w*\s+(?:la |una )?cotizacion\b/,
  pide_cuenta: /\b(?:envie|envia|mande|manda|pase|pasa)\w*\s+(?:la )?(?:cuenta|numero de cuenta)\b/,
  retiro: /\b(?:paso|pasare|pasaria|voy|vengo|ire)\s+(?:a |por )?(?:buscar|buscarlo|buscarla|buscarlos|recoger|recogerlo|recogerla|retirar|retirarlo|retirarla|por (?:el|la|ella|el))\b/,
  compra: /\b(?:me (?:lo|la|los|las) llevo|lo quiero|la quiero|los quiero|las quiero|dale (?:con eso|que si)|me interesa comprar|voy a comprar)\b/,
  // Hechos.
  comprobante: /\b(?:baucher|boucher|voucher|comprobante|transferi|transfiero|deposite|deposito|ya pague|le pague|te pague|captura)\b/,
  pago_declarado: /\b(?:ya esta (?:confirmado|pago|pagado)|pago (?:confirmado|recibido)|recibimos (?:el|su|tu) (?:pago|deposito|transferencia)|ya (?:recibimos|llego) (?:el|su|tu) (?:pago|deposito|transferencia))\b/,
  pide_datos_envio: /\bnombre completo\b|\bpara donde\b|\b(?:a que|que) (?:ciudad|provincia|direccion)\b|\bdireccion de envio\b/,
  // «Envíeme su nombre, dirección y teléfono»: un verbo de PEDIR y, después, datos del cliente. Sin el verbo
  // («le envío la dirección de la tienda») o sin datos personales («dígame el nombre de la pieza») no cuenta.
  pide_datos_envio_lista: /\b(?:(?:envi|mand|pas|regal|facilit|escrib|indiqu|indic|d|dej|compart)[a-z]{0,4}(?:me|nos)(?:lo|la|los|las)?|dig(?:a|an)(?:me|nos)|di(?:me|nos)|(?:me|nos) (?:envia|manda|pasa|da|regala|facilita|deja|escribe|comparte|puede|podria|podrias|puedes)[a-z]?|necesito|necesitamos|ocupo|falta|faltan)\b.{0,40}?\b(?:(?:su|tu) (?:direccion|telefono)|(?:sus|tus) datos|nombre (?:y |con |completo )?(?:la |el |su |tu )?(?:apellido |y )?(?:la |el |su |tu )?(?:direccion|telefono|cedula|ciudad|celular))\b/,
};

/** Detecta compromisos y hechos en UN mensaje. mensaje = { id, quien, texto, cuando(ms), tipo }. */
export function detectar(mensaje, { zona = ZONA_MORLA, previo = null } = {}) {
  const t = ' ' + plano(mensaje.texto).replace(/[^a-z0-9:/ ]+/g, ' ').replace(/\s+/g, ' ') + ' ';
  const quien = VENDE.has(mensaje.quien) ? (mensaje.quien === 'luna' || mensaje.quien === 'agente' ? 'luna' : 'vendedor') : 'cliente';
  const tiempo = interpretarTiempo(mensaje.texto, mensaje.cuando, zona);
  const compromisos = [], hechos = [], cierres = [];
  // «el pedido de las gomas» / «el pedido del pistón»: distingue dos pedidos del mismo cliente.
  const objeto = (t.match(/\b(?:pedido|paquete|envio|despacho) (?:de|del|de la|de las|de los) ([a-z]+(?: [a-z]+)?)/) || [])[1] || null;
  // «además / también / el otro pedido»: es OTRO pedido, no una nueva fecha del mismo.
  const adicional = /\b(?:ademas|tambien|otro pedido|el otro|segundo pedido)\b/.test(t);
  const nuevo = (tipo, clase, extra = {}) => compromisos.push({ tipo, clase, objeto, adicional, responsable_tipo: quien === 'cliente' && ['retiro', 'intencion_compra'].includes(tipo) ? 'cliente' : quien === 'cliente' ? 'tienda' : quien,
    descripcion: TIPOS[tipo], ...tiempoDe(tiempo), fuente_mensaje_id: mensaje.id || null, fecha_compromiso: mensaje.cuando,
    evidencia: { mensaje_id: mensaje.id || null, quien, autor: mensaje.autor || null, fragmento: recorte(mensaje.texto), expresion_tiempo: tiempo.expresion },
    dicho_por: mensaje.autor || quien, correccion_explicita: CORRIGE.test(t),
    confianza: tiempo.certeza === 'exacta' || tiempo.certeza === 'aproximada' ? 0.9 : tiempo.certeza === 'ambigua' ? 0.7 : 0.75, ...extra });

  if (quien !== 'cliente') {
    if (P.hecho_despacho.test(t)) cierres.push({ tipo: 'despacho', a: 'cumplido', motivo: 'la tienda dice que ya lo envió', verificacion: 'declarado_por_' + quien });
    if (P.hecho_recibo.test(t)) cierres.push({ tipo: 'enviar_recibo', a: 'cumplido', motivo: 'la tienda dice que mandó el recibo', verificacion: 'declarado_por_' + quien });
    if (P.cancela.test(t) && previo) cierres.push({ tipo: '*', a: 'cancelado', motivo: 'la tienda lo canceló' });
    if (P.pago_declarado.test(t)) hechos.push({ tipo: 'pago_declarado_por_tienda', valor: true, verificacion: 'declarado (sin respaldo contable)' });
    if (P.pide_datos_envio.test(t) || P.pide_datos_envio_lista.test(t)) hechos.push({ tipo: 'pidio_datos_envio', valor: true, campos: datosPedidos(mensaje.texto) });
    const precio = String(mensaje.texto || '').match(/\b(\d{1,3}(?:,\d{3})+|\d{3,6})(?:\.\d{2})?\b(?!\s*(?:am|pm|de la))/);
    if (precio && /\b(?:mas|cuesta|vale|sale|en|precio|total|son)\b/.test(t) && !/:\d{2}/.test(precio[0])) hechos.push({ tipo: 'precio_informado', valor: Number(precio[1].replace(/,/g, '')), verificacion: 'dicho por ' + quien });
    if (!cierres.some((c) => c.a === 'cumplido')) {
      if (P.recibo.test(t)) nuevo('enviar_recibo', 'promesa_vendedor');
      else if (P.factura.test(t)) nuevo('enviar_factura', 'promesa_vendedor');
      else if (P.cotizacion.test(t)) nuevo('enviar_cotizacion', 'promesa_vendedor');
      if (P.suplidor.test(t)) nuevo('consultar_suplidor', 'promesa_vendedor');
      else if (P.conseguir.test(t)) nuevo('consultar_suplidor', 'promesa_vendedor', { descripcion: 'Conseguir la pieza que pidió el cliente' });
      else if (P.precio_pendiente.test(t)) nuevo('averiguar', 'promesa_vendedor', { descripcion: 'Confirmar el precio al cliente' });
      else if (P.averiguar.test(t) && !P.suplidor.test(t)) nuevo('averiguar', 'promesa_vendedor', { confianza: 0.6 });
      if (P.llamar.test(t)) nuevo('llamar', 'promesa_vendedor');
      else if (P.avisar.test(t)) nuevo('avisar_llegada', 'promesa_vendedor');
      const pend = t.match(P.pendiente);
      if (pend) nuevo('pieza_pendiente', 'promesa_vendedor', { descripcion: 'Pieza pendiente: ' + pend[1] });
      if (P.reserva.test(t)) nuevo('reserva', 'promesa_vendedor', { estado_inicial: 'pendiente_verificacion', nota: 'prometida en el chat; no es una reserva del sistema' });
      if (P.llegada.test(t) && !P.despacho.test(t)) nuevo('llegada_mercancia', 'estimacion_llegada', { estado_inicial: 'pendiente_verificacion' });
      if (P.despacho.test(t) && !P.recibo.test(t) && !P.factura.test(t) && !P.cotizacion.test(t)) nuevo('despacho', 'promesa_vendedor');
    }
  } else {
    if (P.pide_recibo.test(t)) nuevo('enviar_recibo', 'solicitud_cliente');
    if (P.pide_cotizacion.test(t)) nuevo('enviar_cotizacion', 'solicitud_cliente');
    if (P.pide_cuenta.test(t)) hechos.push({ tipo: 'pidio_cuenta_para_pagar', valor: true });
    if (P.retiro.test(t)) nuevo('retiro', 'intencion_cliente', { estado_inicial: 'detectado' });
    if (P.compra.test(t)) nuevo('intencion_compra', 'intencion_cliente', { estado_inicial: 'detectado', confianza: 0.6 });
    if (P.comprobante.test(t) || (mensaje.tipo === 'image' && previo?.esperaComprobante)) hechos.push({ tipo: 'comprobante_recibido', valor: true, verificacion: 'foto o mensaje del cliente (no es pago verificado)' });
    if (P.cancela.test(t)) cierres.push({ tipo: '*', a: 'cancelado', motivo: 'el cliente lo canceló' });
    if (/\bya (?:me )?llego\b|\bya (?:lo|la) recibi\b/.test(t)) cierres.push({ tipo: 'despacho', a: 'cumplido', motivo: 'el cliente dice que le llegó', verificacion: 'declarado_por_cliente' });
    // Datos de envío: en una línea, en varias, por partes o con correcciones. Solo se anota QUÉ dio, nunca el valor.
    if (previo?.pidioDatosEnvio) {
      const tiene = datosDeEnvio(mensaje.texto);
      if (tiene.size) {
        for (const k of previo.datosParciales || []) tiene.add(k);
        const faltan = datosFaltantes(previo.camposPedidos?.length ? previo.camposPedidos : ['nombre', 'direccion'], tiene);
        hechos.push(faltan.length ? { tipo: 'datos_envio_parciales', valor: [...tiene], faltan, verificacion: 'dados por el cliente (incompletos)' }
          : { tipo: 'datos_envio_entregados', valor: true, campos: [...tiene], verificacion: 'dados por el cliente (no se repiten)' });
      }
    } else if (previo?.datosEntregados) {
      const campos = datosCorregidos(mensaje.texto);
      if (campos.length) hechos.push({ tipo: 'datos_envio_corregidos', valor: campos, verificacion: 'el cliente corrigió un dato: vale el último mensaje' });
    }
  }
  return { compromisos, hechos: hechos.map((h) => ({ ...h, mensaje_id: mensaje.id || null, en: mensaje.cuando, quien })), cierres };
}

function tiempoDe(t) {
  return { fecha_prevista: t.fecha_prevista, hora_prevista: t.hora_prevista, zona_horaria: t.zona, fecha_aproximada: t.aproximada || t.certeza === 'ambigua',
    hora_inferida: t.hora_inferida, franja: t.franja, certeza: t.certeza, condicion: t.condicion };
}

/** Identificador estable: sale de la empresa, la conversación y el hecho que lo originó (no de un contador del
 *  proceso, que se reinicia en cada instancia y podría repetir el de otro compromiso ya guardado). */
function idEstable(texto) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < texto.length; i++) { const c = texto.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return 'cmp-' + ((4294967296 * (2097151 & b)) + (a >>> 0)).toString(36).padStart(11, '0');
}

/** Memoria comercial de UNA conversación: compromisos, historial e hechos. Serializable. */
export class MemoriaComercial {
  constructor({ tenant_id, conversation_id, canal = null, zona = ZONA_MORLA, datos = null } = {}) {
    Object.assign(this, { tenant_id, conversation_id, canal, zona });
    this.compromisos = datos?.compromisos ? structuredClone(datos.compromisos) : [];
    this.historial = datos?.historial ? structuredClone(datos.historial) : [];
    this.hechos = datos?.hechos ? structuredClone(datos.hechos) : [];
    this.vistos = new Set(datos?.vistos || []);
  }
  exportar() { return { tenant_id: this.tenant_id, conversation_id: this.conversation_id, canal: this.canal, zona: this.zona,
    compromisos: structuredClone(this.compromisos), historial: structuredClone(this.historial), hechos: structuredClone(this.hechos), vistos: [...this.vistos] }; }

  _cambio(c, a, motivo, por, ahora) {
    if (c.estado === a) return;
    c.version += 1;
    this.historial.push({ compromiso_id: c.id, version: c.version, de: c.estado, a, motivo, por, en: ahora });
    c.estado = a; c.actualizado_en = ahora;
    if (a === 'cumplido') c.cumplido_en = ahora;
    if (a === 'cancelado') c.cancelado_en = ahora;
    if (['cumplido', 'cancelado', 'sustituido'].includes(a)) c.motivo_cierre = motivo;
  }

  /** Procesa un mensaje del historial (idempotente por id de mensaje). Devuelve lo nuevo. */
  procesar(mensaje) {
    const clave = mensaje.id || `${mensaje.quien}:${mensaje.cuando}:${plano(mensaje.texto).slice(0, 40)}`;
    if (this.vistos.has(clave)) return { compromisos: [], hechos: [], cierres: [] };
    this.vistos.add(clave);
    const previo = {
      esperaComprobante: this.hechos.some((h) => h.tipo === 'pidio_cuenta_para_pagar') || /cuenta|deposit|transfer/.test(plano(this._ultimoTexto || '')),
      pidioDatosEnvio: this.hechos.some((h) => h.tipo === 'pidio_datos_envio' && mensaje.cuando - h.en < 6 * 3600000) && !this.hechos.some((h) => h.tipo === 'datos_envio_entregados'),
      datosEntregados: this.hechos.some((h) => h.tipo === 'datos_envio_entregados'),
      camposPedidos: [...new Set(this.hechos.filter((h) => h.tipo === 'pidio_datos_envio').flatMap((h) => h.campos || []))], // todo lo pedido, aunque fuera en varios mensajes
      datosParciales: this.hecho('datos_envio_parciales')?.valor || [],
    };
    const d = detectar({ ...mensaje, id: clave }, { zona: this.zona, previo: { ...previo, ...(this.abiertos().length ? {} : null) } });
    this._ultimoTexto = mensaje.texto;
    const creados = [];
    for (const k of d.compromisos) {
      const idem = `${k.fuente_mensaje_id}:${k.tipo}:${k.clase}`;
      if (this.compromisos.some((c) => c.idempotencia === idem)) continue;
      // Una promesa nueva del mismo tipo reemplaza a la anterior abierta (nueva fecha u hora).
      // Mismo tipo y mismo pedido (o sin pedido distinguible). Dos pedidos distintos conviven.
      const anterior = this.compromisos.find((c) => c.tipo === k.tipo && c.clase === k.clase && ABIERTOS.has(c.estado) && !k.adicional && !(c.objeto && k.objeto && c.objeto !== k.objeto));
      // Fuera de orden: una promesa MÁS VIEJA que llega tarde no pisa a la más nueva.
      const tarde = anterior && anterior.fecha_compromiso > k.fecha_compromiso;
      const c = { id: idEstable(`${this.tenant_id}|${this.conversation_id}|${idem}`), tenant_id: this.tenant_id, conversation_id: this.conversation_id, canal: this.canal, cliente_id: null,
        ...k, estado: k.estado_inicial || (k.clase === 'promesa_vendedor' || k.clase === 'solicitud_cliente' ? 'pendiente' : 'detectado'),
        prioridad: prioridadDe(k), origen: 'detectado', confirmado_por_persona: false, responsable_usuario_id: null,
        producto_id: null, cotizacion_id: null, pedido_id: null, factura_id: null, despacho_id: null,
        creado_en: mensaje.cuando, actualizado_en: mensaje.cuando, cumplido_en: null, cancelado_en: null, motivo_cierre: null,
        version: 1, idempotencia: idem, requiere_revision: false };
      delete c.estado_inicial;
      this.compromisos.push(c);
      this.historial.push({ compromiso_id: c.id, version: 1, de: null, a: c.estado, motivo: 'detectado en un mensaje de ' + k.evidencia.quien, por: 'detector', en: mensaje.cuando });
      if (tarde) { this._cambio(c, 'sustituido', 'llegó fuera de orden: ya había una promesa más nueva (' + anterior.id + ')', 'detector', mensaje.cuando); }
      else if (anterior) {
        this._cambio(anterior, 'sustituido', 'reemplazado por ' + c.id, 'detector', mensaje.cuando); c.sustituye_a = anterior.id;
        // Dos fechas distintas dichas por la tienda: queda anotada la contradicción (la confirma una persona).
        // Misma fecha y antes sin hora («mañana a primera hora» → «mañana a las 8:30») = precisión, no contradicción.
        if (anterior.fecha_prevista && c.fecha_prevista && (anterior.fecha_prevista !== c.fecha_prevista || (anterior.hora_prevista && c.hora_prevista && anterior.hora_prevista !== c.hora_prevista))) {
          // Corrección explícita («mejor el martes») = la nueva fecha vale. Si no, son dos versiones sin resolver: no se elige una.
          this.hechos.push({ tipo: 'contradiccion', valor: `${TIPOS[c.tipo]}: primero ${anterior.fecha_prevista}${anterior.hora_prevista ? ' ' + anterior.hora_prevista : ''}, luego ${c.fecha_prevista}${c.hora_prevista ? ' ' + c.hora_prevista : ''}`, mensaje_id: clave, en: mensaje.cuando, quien: k.evidencia.quien,
            resuelta: !!k.correccion_explicita, compromiso_tipo: c.tipo, opciones: [{ fecha: anterior.fecha_prevista, hora: anterior.hora_prevista, dicho_por: anterior.dicho_por || anterior.evidencia?.quien, en: anterior.fecha_compromiso },
              { fecha: c.fecha_prevista, hora: c.hora_prevista, dicho_por: c.dicho_por || k.evidencia.quien, en: c.fecha_compromiso }] });
          if (!k.correccion_explicita) { c.en_disputa_con = anterior.id; c.requiere_revision = true; }
        }
      }
      creados.push(c);
    }
    for (const x of d.cierres) {
      const habla = plano(mensaje.texto);
      const preferido = x.tipo === '*' && /envi|mand|despach/.test(habla) ? 'despacho' : x.tipo === '*' && /recibo|guia/.test(habla) ? 'enviar_recibo' : x.tipo === '*' && /factura/.test(habla) ? 'enviar_factura' : x.tipo === '*' && /cotiz/.test(habla) ? 'enviar_cotizacion' : null;
      const candidatos = this.compromisos.filter((c) => ABIERTOS.has(c.estado) && c.fuente_mensaje_id !== clave && (x.tipo === '*' ? c.clase !== 'intencion_cliente' : c.tipo === x.tipo));
      const objetivo = (preferido && candidatos.some((c) => c.tipo === preferido) ? candidatos.filter((c) => c.tipo === preferido) : candidatos).slice(-1);
      for (const c of objetivo) { this._cambio(c, x.a, x.motivo, 'detector', mensaje.cuando); if (x.verificacion) c.verificacion_cumplimiento = x.verificacion; }
    }
    for (const h of d.hechos) {
      if (this.hechos.some((y) => y.tipo === h.tipo && y.mensaje_id === h.mensaje_id)) continue;
      // Dos precios distintos dichos por la tienda en la misma conversación (7 días): se anota, no se elige uno.
      const previo = h.tipo === 'precio_informado' ? this.hechos.filter((y) => y.tipo === 'precio_informado' && y.quien !== 'cliente' && h.en - y.en < 7 * 86400000).at(-1) : null;
      if (previo && previo.valor !== h.valor && h.quien !== 'cliente') this.hechos.push({ tipo: 'contradiccion_precio', valor: `primero ${previo.valor}, luego ${h.valor}`, resuelta: CORRIGE.test(plano(mensaje.texto)), opciones: [previo.valor, h.valor], mensaje_id: h.mensaje_id, en: h.en, quien: h.quien });
      this.hechos.push(h);
    }
    this._tema(mensaje, clave);
    // La tienda dio el precio en el chat: la cotización que pidió el cliente quedó atendida.
    if (d.hechos.some((h) => h.tipo === 'precio_informado')) for (const c of this.compromisos.filter((x) => x.tipo === 'enviar_cotizacion' && x.clase === 'solicitud_cliente' && ABIERTOS.has(x.estado))) { this._cambio(c, 'cumplido', 'la tienda dio el precio en el chat', 'detector', mensaje.cuando); c.verificacion_cumplimiento = 'precio dado en el chat'; }
    return { compromisos: creados, hechos: d.hechos, cierres: d.cierres };
  }

  /** Recalcula vencimientos contra el reloj. Nunca marca «cumplido». */
  evaluar(ahora) {
    for (const c of this.compromisos) {
      if (!['pendiente', 'confirmado', 'en_proceso', 'proximo_a_vencer', 'propuesto'].includes(c.estado)) continue;
      const v = vencimiento(c, this.zona);
      // 3.2.5: una promesa sin fecha no queda viva para siempre: a los 15 días pide revisión (no se retoma como activa).
      if (v === null) { if (c.clase === 'promesa_vendedor' && ahora - c.fecha_compromiso > 15 * 86400000) { this._cambio(c, 'vencido', 'promesa sin fecha de hace más de 15 días: requiere revisión', 'reloj', ahora); c.requiere_revision = true; } continue; }
      if (ahora > v) { this._cambio(c, 'vencido', 'pasó la fecha prevista sin evidencia de cumplimiento: requiere revisión', 'reloj', ahora); c.requiere_revision = true; c.prioridad = 'alta'; }
      else if (v - ahora < 2 * 3600000 && c.estado !== 'proximo_a_vencer') this._cambio(c, 'proximo_a_vencer', 'vence en menos de 2 horas', 'reloj', ahora);
    }
    return this;
  }

  /** 3.2.5: de QUÉ pieza (y cuántas) es la promesa, solo con evidencia escrita: la pregunta de la tienda («¿Cuántos conectores
   *  quieres?») y, cuando el cliente la nombra, la pieza y la moto que dijo. Certeza media por la pregunta; alta si la dijo el cliente. */
  _tema(mensaje, clave) {
    const vende = VENDE.has(mensaje.quien);
    if (vende) {
      const palabra = temaDePregunta(mensaje.texto);
      if (palabra) this.hechos.push({ tipo: 'pregunta_cantidad', valor: palabra, mensaje_id: clave, en: mensaje.cuando, quien: mensaje.quien === 'luna' ? 'luna' : 'vendedor' });
    } else {
      const q = this.hecho('pregunta_cantidad');
      const n = plano(mensaje.texto).match(/^(?:quiero |necesito |dame |son )?(\d{1,2}|un[oa]?|dos|tres|cuatro|cinco|seis)(?: (?:nada mas|solo|unidades))?$/);
      if (q && n && mensaje.cuando - q.en < 24 * 3600000) q.cantidad = Number(n[1]) || { un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6 }[n[1]];
    }
    const q = this.hecho('pregunta_cantidad');
    if (!q) return;
    const c = this.compromisos.filter((x) => x.clase === 'promesa_vendedor' && x.tipo !== 'despacho' && ABIERTOS.has(x.estado) && Math.abs(x.fecha_compromiso - q.en) < 12 * 3600000).at(-1);
    if (c && (!c.pieza || c.pieza.palabra === q.valor)) c.pieza = { ...(c.pieza || {}), palabra: q.valor, cantidad: q.cantidad || c.pieza?.cantidad || null, certeza: c.pieza?.certeza || 'media', evidencia: c.pieza?.evidencia || q.mensaje_id };
  }

  /** Une la promesa con la solicitud que el cliente ya nombró (pieza, marca, modelo, cilindraje). */
  vincular(estadoMotor) {
    const motos = [estadoMotor?.moto, ...(estadoMotor?.motos || [])].filter(Boolean);
    for (const c of this.compromisos.filter((x) => x.pieza?.palabra && ABIERTOS.has(x.estado))) {
      const it = (estadoMotor?.items || []).findLast((x) => x.estado !== 'eliminado' && (' ' + plano([x.nombre, x.texto].join(' '))).includes(' ' + c.pieza.palabra));
      if (!it) continue;
      const m = motos.find((y) => y.id === it.moto_id) || null;
      Object.assign(c.pieza, { nombre: it.nombre, item_id: it.id, certeza: 'alta', marca: m?.marca || null, modelo: m?.modelo || null, cc: m?.cc || null, ...(it.cantidad > 1 ? { cantidad: it.cantidad } : {}) });
    }
  }

  abiertos() { return this.compromisos.filter((c) => ABIERTOS.has(c.estado)); }
  hecho(tipo) { return this.hechos.filter((h) => h.tipo === tipo).at(-1) || null; }

  // ── Acciones de una persona (panel). Control de concurrencia por versión. ──
  accion(id, tipo, { version, por = 'persona', ahora = Date.now(), responsable, fecha_prevista, hora_prevista, motivo } = {}) {
    const c = this.compromisos.find((x) => x.id === id);
    if (!c) return { ok: false, error: 'no_existe' };
    if (version !== undefined && version !== c.version) return { ok: false, error: 'version_desactualizada', version_actual: c.version };
    const destino = { confirmar: 'confirmado', en_proceso: 'en_proceso', cumplido: 'cumplido', revision: 'pendiente_verificacion', cancelar: 'cancelado', disputa: 'en_disputa' }[tipo];
    if (tipo === 'asignar') { c.responsable_usuario_id = responsable || null; c.version += 1; this.historial.push({ compromiso_id: id, version: c.version, de: c.estado, a: c.estado, motivo: 'responsable asignado', por, en: ahora }); }
    else if (tipo === 'cambiar_fecha') {
      c.fecha_prevista = fecha_prevista || c.fecha_prevista; c.hora_prevista = hora_prevista ?? c.hora_prevista; c.fecha_aproximada = false; c.hora_inferida = false; c.certeza = c.hora_prevista ? 'exacta' : 'aproximada';
      c.version += 1; this.historial.push({ compromiso_id: id, version: c.version, de: c.estado, a: c.estado === 'vencido' ? 'pendiente' : c.estado, motivo: motivo || 'fecha cambiada por una persona', por, en: ahora });
      if (c.estado === 'vencido' || c.estado === 'proximo_a_vencer') { c.estado = 'pendiente'; c.requiere_revision = false; }
    } else if (destino) {
      this._cambio(c, destino, motivo || `acción de una persona: ${tipo}`, por, ahora);
      if (tipo === 'confirmar') { c.confirmado_por_persona = true; c.origen = 'confirmado_por_persona'; }
      if (tipo === 'cumplido') { c.verificacion_cumplimiento = 'confirmado_por_persona'; c.requiere_revision = false; }
    } else return { ok: false, error: 'accion_invalida' };
    return { ok: true, compromiso: c };
  }
}

function prioridadDe(k) {
  if (k.clase === 'intencion_cliente' || k.clase === 'estimacion_llegada') return 'baja';
  if (['despacho', 'llamar', 'enviar_recibo', 'enviar_factura'].includes(k.tipo)) return 'alta';
  return 'media';
}
