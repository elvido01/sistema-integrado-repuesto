// Luna 2.9.1 — ¿qué quiere el cliente en ESTE mensaje?
//
// Clasificador determinista (sin IA): reglas con prioridad. Las reglas de
// SEGURIDAD comercial (precio, inventario, pagos) viven en el supervisor; aquí
// solo se decide la conversación: si se busca en el inventario, si tiene
// sentido preguntar la moto y si lo atiende una persona.
//
// Cada intención trae su POLÍTICA. La pregunta del modelo solo se permite en
// las intenciones de pieza y solo si falta de verdad (ver motor.mjs).

import { plano } from './texto.mjs';
import { CONCEPTOS } from './diccionario.mjs';

export const INTENCIONES = [
  'saludo', 'consulta_precio', 'consulta_disponibilidad', 'solicitud_cotizacion', 'varias_piezas',
  'identificacion_pieza', 'identificacion_moto', 'solicitud_foto', 'compatibilidad', 'ubicacion', 'horario',
  'envio', 'solicitud_llamada', 'confirmacion_compra', 'confirmacion_retiro', 'reserva', 'negociacion_precio',
  'solicitud_descuento', 'pedido_pendiente', 'encargo_suplidor', 'reclamacion', 'garantia', 'devolucion',
  'solicitud_dinero', 'consulta_factura', 'administrativo', 'personal', 'entre_empleados', 'para_propietario',
  'agradecimiento', 'despedida', 'otro',
];

// busca: consulta el inventario · moto: puede preguntar la moto si falta ·
// deriva: lo atiende una persona · cierra: no reabre la venta.
const P = (busca, moto, deriva, extra = {}) => ({ busca, moto, deriva, ...extra });
export const POLITICAS = {
  saludo: P(false, false, false),
  consulta_precio: P(true, true, false),
  consulta_disponibilidad: P(true, true, false),
  solicitud_cotizacion: P(true, true, false),
  varias_piezas: P(true, true, false),
  identificacion_pieza: P(true, true, false),
  identificacion_moto: P(false, false, false, { nota: 'guarda la moto y pregunta qué pieza' }),
  solicitud_foto: P(false, false, true, { nota: 'la foto la manda una persona' }),
  compatibilidad: P(true, true, false),
  ubicacion: P(false, false, false),
  horario: P(false, false, false),
  envio: P(false, false, false),
  solicitud_llamada: P(false, false, true, { nota: 'atención humana, sin preguntar la moto' }),
  confirmacion_compra: P(false, false, true, { nota: 'el cierre lo confirma una persona' }),
  confirmacion_retiro: P(false, false, false, { nota: 'usa lo cotizado antes; no promete reserva' }),
  reserva: P(false, false, true, { nota: 'no hay reserva automática' }),
  negociacion_precio: P(false, false, true, { nota: 'sin descuentos no autorizados' }),
  solicitud_descuento: P(false, false, true, { nota: 'sin descuentos no autorizados' }),
  pedido_pendiente: P(false, false, true),
  encargo_suplidor: P(false, false, true, { nota: 'sin disponibilidad de suplidor no se promete' }),
  reclamacion: P(false, false, true, { cierra: true }),
  garantia: P(false, false, true, { cierra: true }),
  devolucion: P(false, false, true, { cierra: true }),
  solicitud_dinero: P(false, false, true, { cierra: true, nota: 'asunto económico: personal autorizado' }),
  consulta_factura: P(false, false, true),
  administrativo: P(false, false, true),
  personal: P(false, false, false, { omitir: true }),
  entre_empleados: P(false, false, false, { omitir: true }),
  para_propietario: P(false, false, true),
  agradecimiento: P(false, false, false, { cierra: true }),
  afirmacion: P(false, false, false, { nota: 'se interpreta frente a la última pregunta pendiente' }),
  despedida: P(false, false, false, { cierra: true }),
  otro: P(false, false, true),
};

const R = (intencion, re) => ({ intencion, re });
// Orden = prioridad. Lo económico y las quejas van antes que cualquier pieza.
const REGLAS = [
  R('solicitud_dinero', /\b(?:entreg\w* (?:los|el|mis?) \d|devuelv\w* (?:los|el|mis?) (?:\d|dinero|cuarto|chele|peso)|mi(?:s)? (?:dinero|cuartos|chelitos)|me deben|reembols\w*|(?:los|el) \d[\d,.]* (?:de la|que) (?:factura|pague|di)|quiero (?:mi|los) (?:dinero|cuartos))\b/),
  R('devolucion', /\b(?:devoluci\w*|devolver(?:lo|la|le)?|cambiar(?:lo|la)? por otr\w*|quiero devolver)\b/),
  R('garantia', /\bgarantia\b/),
  R('reclamacion', /\b(?:reclam\w*|queja\w*|no (?:me |le |nos )?(?:sirvi\w*|funcion\w*|quedo)|salio mal\w*|vino mal\w*|esta mal[oa]|esta dañad\w*|defectu\w*|me vendieron (?:una|un|lo|la)? ?(?:mal|equivocad\w*)|no era (?:la|el) que|me engañ\w*|estafa\w*|mal servicio|mala atencion|pesimo servicio|nunca (?:me )?(?:llamaron|contestaron|escribieron|respondieron)|no me (?:llamaron|contestaron|escribieron|respondieron))\b/), // 3.2.1: quejas de servicio
  R('solicitud_llamada', /\b(?:llamame|llameme|llamenme|me (?:puede[sn]?|podria[sn]?) llamar|me llama[sn]?|dame una llamada|te (?:voy a )?llamo|llamada|llamar(?:te|le)?|marcame|timbrame)\b/),
  R('para_propietario', /\b(?:(?:hablar|comunicarme|decirle) (?:con|al) (?:el )?(?:dueno|jefe|encargado|patron)|(?:para|dile al) (?:el )?(?:dueno|jefe|patron)|el dueno)\b/),
  R('consulta_factura', /\b(?:factura|comprobante|ncf|credito fiscal)\b/),
  R('administrativo', /\b(?:vacante|empleo|trabajo para mi|curriculum|nomina|soy (?:el )?proveedor|vendo (?:al por mayor|mercancia)|representante de|pintar|pintura|soldar|soldadura|mano de obra|si (?:van|andan|estan) buscando|yo (?:tengo|vendo) (?:todos? )?(?:esos|esas|unos|unas|los|las)|te (?:los|las) vendo)\b/),
  R('entre_empleados', /\b(?:cuadre|cerr(?:e|a) la caja|la caja (?:no|esta)|mi turno|el turno|ya llegue al local|abre el local|el inventario de hoy)\b/),
  R('confirmacion_retiro', /\b(?:(?:paso|pasare|voy a pasar|voy|vengo|llego) (?:\w+ ){0,3}(?:a |pa )?(?:buscar|recoger|retirar)(?:lo|la|los|las)?|a buscar (?:eso|esa|ese|lo|la)|(?:manana|ahorita|luego|en la tarde|hoy) (?:\w+ ){0,3}(?:paso|voy) (?:por|para) (?:ahi|alla|eso|ella|el)|paso por (?:ahi|alla) (?:a|pa))\b/),
  R('reserva', /\b(?:separ\w*(?:melo|mela|me)|apart\w*(?:melo|mela)|reserv\w*|guard(?:a|e)(?:melo|mela|me))\b|\b(?:me|nos) (?:lo|la|los|las) (?:guardas?|guarden|apartas?|aparten|separas?|separen|dejas? guardad\w*)\b/), // 3.2.1: «¿me lo guardas?»
  R('confirmacion_compra', /\b(?:me (?:lo|la|los|las) llevo|lo compro|la compro|lo quiero|la quiero(?! (?:negra|blanca|roja|azul|gris|dorada|amarilla|verde))|voy con (?:ese|esa|esos|esas)|dale con (?:eso|ese|esa)|cerramos)\b/),
  R('solicitud_descuento', /\b(?:descuento|rebaj\w*)\b/),
  R('negociacion_precio', /\b(?:d[eé]ja(?:me)?(?:lo|la|los|las) (?:en|a) \d+|en cuanto (?:me )?(?:lo|la|los|las) deja[sn]?|lo menos|mas barat\w*|me (?:lo|la) (?:deja|dejas|puede[sn]? dejar) (?:en|a)|ultimo precio|(?:lo|la) dejas? en \d|esta car[oa]|muy car[oa])\b/),
  R('pedido_pendiente', /\b(?:(?:mi|el) pedido|lo que (?:pedi|encargue)|ya llego (?:lo|mi|el|la)|llego (?:lo|mi|el pedido)|cuando llega (?:lo|mi|el))\b/),
  R('encargo_suplidor', /\b(?:me (?:lo|la|los|las) (?:consigue[sn]?|puede[sn]? conseguir|traes|pide[sn]?)|consig(?:ue|anme|uir(?:me)?)|encarg(?:a|ar|ue)(?:melo|mela|me)?)\b/),
  R('solicitud_foto', /\b(?:(?:manda|envia|pasa)(?:me)? (?:una |la )?foto|tienes? foto|ensename|(?:una|la) foto (?:de|del))\b/),
  R('compatibilidad', /\b(?:le sirve|sirve para|le queda|le entra|le monta|es compatible|le cae)\b/),
  R('ubicacion', /\b(?:donde (?:estan|esta|queda|quedan|es|son|se encuentran|se ubican|ustedes)|de donde son|ubicacion|direccion|como llego|en que parte)\b/),
  R('horario', /\b(?:horario|a que hora|abren|cierran|estan abiertos|trabajan (?:hoy|manana|el domingo))\b/),
  R('envio', /\b(?:envio|envian|envias|delivery|mandarlo|mandarla|me (?:lo|la) (?:manda[sn]?|envia[sn]?)|lo mandan)\b/),
];
const GRACIAS = /^(?:ok(?:ay|i)?|oki|dale|perfecto|excelente|listo|bien|gracias|muchas gracias|mil gracias|gracia|bendiciones|dios te bendiga|que dios (?:te|lo|los) bendiga|gracias (?:hermano|herma|mano|mi pana|primo|loco|mio|mi hermano|jefe|amigo|socio)|ok gracias|esta bien|ta bien|okey|👍|🙏|(?:ok(?:ay|ey|i)?|oki|dale|perfecto|excelente|listo|esta bien|ta bien|bueno) (?:gracias|muchas gracias|mil gracias|gracia))(?: (?:hermano|mano|mio|primo|jefe|amigo|loco))?$/;
// 3.2.3: respuesta corta afirmativa («sí», «ese es», «esa es la foto»). Solo significa algo frente a la ÚLTIMA pregunta pendiente;
// sin pregunta pendiente no confirma nada que el cliente no haya dicho.
export const AFIRMA = /^(?:si+|aja|claro|correcto|exacto|asi es|eso es|esa es|ese es|ese mismo|esa misma|esos son|esas son|si (?:esa|ese|esos|esas)(?: (?:es|son|mismo|misma))?|si señor|si senor|ok si|si claro|esa es la foto|ese es el que (?:es|tengo)|esa es la que (?:es|tengo))$/;
const DESPEDIDA = /\b(?:hasta luego|nos vemos|bye|chao|cuidate|que estes bien|hasta manana|buenas noches y gracias|fue un placer|eso (?:era|es|seria) todo|(?:manana|luego|despues|mas tarde) (?:hablamos|nos (?:comunicamos|hablamos|vemos)|te (?:escribo|aviso|llamo)|le (?:escribo|aviso)))\b/;
// 2.9.2.1: «hola buena tarde», «buenas tarde», «buen dia mi hermano» (varios saludos seguidos, singular o plural).
const SALUDO_W = 'hola|buenas?|buen dia|buenos dias|buenas? tardes?|buenas? noches?|saludo|saludos|klk|que lo que|eo|dimelo|dime a ver|bendiciones|como estas|como esta|hey';
const SALUDO = new RegExp('^(?:' + SALUDO_W + ')(?: (?:' + SALUDO_W + '|hermano|mano|mio|primo|jefe|amigo|loco|mi hermano|que tal|mi pana))*$');
const PRECIO = /\b(?:cuanto|precio|a como|en cuanto|cuesta|vale|sale en|que vale|que cuesta)\b/;
const COTIZA = /\bcotiz\w*\b/;
const DISPONE = /\b(?:tiene[sn]?|hay|disponible|queda[sn]?|manejan|venden|tendras|tendra)\b/;
const PERSONAL = /\b(?:mi amor|mi vida|te quiero|cumpleanos|la familia|el agua|la luz se fue|el video (?:es|de)|chiste|jaja+|bendicion mama)\b/;

/** Las piezas que nombra el texto (claves de concepto). */
export function piezasNombradas(texto, conceptos = CONCEPTOS) {
  const t = plano(texto);
  // 3.2.2: una aparición dentro de otra más larga no es otra pieza («muela DEL SELECTOR» = una pieza, no muela + selector).
  const hits = conceptos.flatMap((c) => [...t.matchAll(new RegExp(c.patron.source, 'g'))].map((m) => ({ k: c.k, ini: m.index, fin: m.index + m[0].length })));
  const vivas = hits.filter((h) => !hits.some((o) => o !== h && o.ini <= h.ini && o.fin >= h.fin && (o.fin - o.ini) > (h.fin - h.ini)));
  return [...new Set(vivas.map((h) => h.k))];
}

/**
 * Clasifica UN mensaje. `contexto` = { hayItems, moto, ultimoNuestro }.
 * Devuelve { intencion, confianza, secundarias, senales, politica }.
 */
export function clasificarIntencion(texto, contexto = {}) {
  const t = plano(texto);
  const senales = [];
  const piezas = piezasNombradas(t, contexto.conceptos);
  const hallados = REGLAS.filter((r) => r.re.test(t)).map((r) => r.intencion);
  let intencion = null, confianza = 0.9;

  if (!t) intencion = 'otro';
  else if (hallados.length) intencion = hallados[0];
  else if (GRACIAS.test(t)) intencion = 'agradecimiento';
  else if (AFIRMA.test(t)) intencion = 'afirmacion';
  else if (DESPEDIDA.test(t)) intencion = 'despedida';
  else if (SALUDO.test(t)) intencion = 'saludo';

  // Lo comercial (piezas) cuando no hay nada más fuerte.
  const comercial = piezas.length > 0;
  if (!intencion || (['saludo'].includes(intencion) && comercial)) {
    if (piezas.length >= 2) intencion = 'varias_piezas';
    else if (COTIZA.test(t)) intencion = 'solicitud_cotizacion';
    else if (comercial && PRECIO.test(t)) intencion = 'consulta_precio';
    else if (comercial && DISPONE.test(t)) intencion = 'consulta_disponibilidad';
    else if (comercial) intencion = 'identificacion_pieza';
    else if (COTIZA.test(t)) intencion = 'solicitud_cotizacion';
    else if (contexto.moto && !comercial && contexto.soloMoto) intencion = 'identificacion_moto';
    else if (PRECIO.test(t) && contexto.hayItems) { intencion = 'consulta_precio'; senales.push('precio de lo ya pedido'); }
    else if (/\b(?:todo junto|el total|todo eso|de todo)\b/.test(t) && contexto.hayItems) intencion = 'solicitud_cotizacion';
    else if (PERSONAL.test(t)) intencion = 'personal';
    // Comercial pero sin pieza («cuál es el precio», «quisiera comprar un»): se pregunta cuál pieza.
    else if (PRECIO.test(t) || /\b(?:venden|vendes|comprar|repuestos?|piezas?|tienen|tiene[sn]?|hay)\b/.test(t)) { intencion = PRECIO.test(t) ? 'consulta_precio' : 'consulta_disponibilidad'; confianza = 0.6; senales.push('comercial sin pieza identificada'); }
    else { intencion = 'otro'; confianza = 0.5; }
  }
  // Mensaje que mezcla una venta y una queja: manda la queja, la venta queda anotada.
  const secundarias = [...new Set(hallados.filter((h) => h !== intencion))];
  if (comercial && !POLITICAS[intencion].busca) secundarias.push(piezas.length >= 2 ? 'varias_piezas' : 'consulta_precio');
  if (comercial) senales.push('piezas: ' + piezas.join(', '));
  if (contexto.ultimoNuestro && /\?\s*$/.test(contexto.ultimoNuestro) && GRACIAS.test(t)) senales.push('responde a nuestra pregunta');
  return { intencion, confianza, secundarias: [...new Set(secundarias)], senales, politica: POLITICAS[intencion] };
}
