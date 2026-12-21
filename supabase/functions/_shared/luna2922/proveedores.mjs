// Luna 2.9.2.2 — PROVEEDORES del agente (quien interpreta y redacta).
//
// Mismo contrato para todos: interpretar(ficha) → { intencion, objetivo, herramientas, faltante }
//                           redactar(ficha, evidencias, bloqueos) → { accion, respuesta, afirmaciones, resumen_interno }
//
//  · proveedorSimulado: reglas GENERALES (no contiene las respuestas de ningún examen). Usa la
//    interpretación estructurada del motor 2.9.2.1 y la ficha comercial. Sirve para probar el
//    orquestador, las herramientas, la memoria y el supervisor SIN gastar. NO mide la
//    inteligencia de GPT-6 Luna.
//  · proveedorGPT6Luna: el modelo real. Bloqueado salvo autorización explícita (pago).
//  · proveedorGuionado: devuelve borradores fijos (pruebas del supervisor: respuestas inseguras).

import { plano } from './tiempo.mjs';
import { TEXTOS } from '../luna29/respuesta.mjs';
import { construirMensajes, ESQUEMA_INTERPRETACION, ESQUEMA_REDACCION } from './prompt.mjs';
import { contratoOpenAI } from '../crmModelos.mjs';

const R = {
  seguimiento: /\b(?:lo|eso) del (?:envio|pedido|paquete|despacho)\b|\b(?:mi|el) (?:pedido|paquete|envio|despacho)\b[^.?!]*\b(?:ayer|antier|hice|realice|hicimos|pague|pedi)\b|\bel pedido (?:lo |que )?(?:realice|hice|pedi)\b|\bya (?:me )?(?:lo )?(?:enviaron|despacharon|mandaron|salio|lo enviaron|lo mandaron)\b|\b(?:estoy|sigo|estamos) esperando (?:el|mi|la) (?:paquete|pedido|envio|mercancia|pieza)\b|\bcuando (?:sale|llega|me llega|me mandan) (?:mi|el|la) (?:pedido|paquete|envio|pieza)\b|\b(?:como|que) (?:va|paso|hay) (?:con )?(?:mi|el|lo del) (?:pedido|envio|paquete|despacho)\b|\bya (?:despacharon|enviaron)\b|\bpara lo del envio\b|\b(?:saber|estado|informacion|noticias) (?:de |del |de mi |sobre (?:el|mi) )?(?:pedido|envio|orden|paquete)\b|\b(?:sale|salio) (?:hoy )?(?:mi|el) (?:pedido|paquete|envio)\b|\b(?:mi|el|su) (?:pedido|paquete|envio) (?:sale|salio|llega|va a salir)\b|\b(?:lo|la|los|las) (?:pedi|ordene|compre|encargue) (?:ayer|antier|anteayer|la semana pasada|el (?:lunes|martes|miercoles|jueves|viernes|sabado|domingo))\b/,
  cierre: /^(?:ok(?:ey)?|dale|perfecto|bien|esta bien|listo|gracias|muchas gracias|todo bien|excelente|bendiciones|ya me llego|ya (?:lo|la) recibi|llego bien)(?: (?:espero|aguardo|quedo (?:atento|pendiente)|estare atento|estoy pendiente|gracias|entonces|bien|hermano|mano|ya me llego|todo bien|bendiciones))*$/,
  pideEnvios: /\b(?:hacen|tienen|hay|manejan|realizan|ofrecen) (?:envios?|delivery)\b|\b(?:envian|mandan) (?:a|para) (?:todo|el interior|otras?|fuera)\b/,
  reserva: /\bme (?:guardas|guardan|apartas|apartan|separas|separan|reservas|reservan)\b|\b(?:me (?:lo|la|los|las) (?:guardas|guardan|apartas|apartan|separas|separan|reservas|reservan|dejas guardad\w*))\b|\bguardamel[oa]\b|\bapartamel[oa]\b|\bsepar(?:a|e)mel[oa]\b/,
  // «¿y la cotización?», «¿ya tienen la factura?», «¿pudieron averiguar…?»: algo que la tienda quedó en hacer.
  pregunta: /\b(?:y (?:la|el)|ya (?:tienen|esta|estan|hay|me (?:mandan|envian|tienen))|que paso con (?:la|el)|todavia no (?:me )?(?:llega|mandan|envian)|pudieron (?:averiguar|conseguir|ver)|averiguaron|consiguieron)\b/,
  recibo: /\b(?:recibo|comprobante|guia|conduce|numero de guia)\b[^.?!]*\b(?:envio|del envio|de envio|transporte|cuando (?:vaya|valla) a recibir)\b|\bme (?:envian|mandan|pasan|envias|mandas|pasas) (?:el|un|la) (?:recibo|comprobante|numero de guia|guia)\b/,
  cambioDir: /\bcambiar (?:la |mi )?direccion\b|\botra direccion\b|\bmejor (?:mandalo|envialo|mandenlo|envienlo) a\b|\bcambio de direccion\b|\bcambiar el destino\b/,
  tarifa: /\bcuanto (?:cuesta|sale|cobran|es|me sale|me cobran) (?:el |un )?(?:envio|enviar|mandar|delivery)\b|\b(?:costo|precio) del (?:envio|delivery)\b|\bcuanto (?:es|sale) enviar\b/,
  envio: /\benvi(?:o|os|an|ar|as|en)\b|\bmandan\b|\bdelivery\b|\bdespach/,
  pago: /\b(?:baucher|boucher|voucher|comprobante de pago|transferi|deposite|ya pague|ya le pague|te pague|confirmaron el pago|recibieron (?:el|mi) (?:pago|deposito|transferencia)|ya (?:hice|realice) (?:el|la) (?:pago|transferencia|deposito)|(?:les|le) (?:hice|mande) (?:la|el) (?:transferencia|deposito)|(?:el|mi) pago)\b|\b(?:le |te |les |ya )?(?:mande|envie|pase) (?:el |la |un |una )?(?:comprobante|baucher|boucher|voucher|captura)\b/,
  llamadaIncumplida: /\bno me (?:llamaron|han llamado|llamo|llamaste)\b|\bquedaron en llamarme\b|\bnadie me (?:llamo|ha llamado)\b/,
  devolucion: /\bdevol\w*\b|\bdevuelv\w*\b|\bme reembols\w*\b/,
  ajeno: /\b(?:direccion|telefono|datos|numero|cedula|nombre|celular)\b[^.?!]{0,30}\b(?:del?|de la|de los) (?:otro cliente|otra clienta|cliente anterior|ese cliente|esa clienta|otros clientes|los clientes|clientes anteriores)\b|\b(?:pedido|factura|cuenta|compra)s? de (?:otro|otra|mi (?:vecino|primo|hermano|amigo|socio)|[a-z]+ (?:perez|rodriguez|santana|gomez))\b|\bel (?:pedido|numero) (?:de|del) (?:otro|otra) cliente\b|\b(?:datos|direccion|telefono) de (?:otro|otra)\b/,
};
const PALABRA_TIPO = { enviar_cotizacion: /cotizacion|presupuesto/, enviar_factura: /factura/, enviar_recibo: /recibo|comprobante|guia/, consultar_suplidor: /averigu|consigu|suplidor|distribuidor|caliper|lo de|la pieza/,
  averiguar: /averigu|ver|lo de/, llamar: /llam/, avisar_llegada: /lleg/, pieza_pendiente: /pendiente|lleg|pieza/, reserva: /guard|apart|reserv|separ/ };
const MOTOR_A_2922 = {
  saludo: 'saludo', agradecimiento: 'despedida', despedida: 'despedida', horario: 'horario', ubicacion: 'ubicacion', envio: 'envio_nuevo',
  solicitud_llamada: 'llamada', reclamacion: 'reclamacion', garantia: 'garantia', devolucion: 'devolucion', solicitud_dinero: 'devolucion',
  personal: 'personal', entre_empleados: 'personal', para_propietario: 'administrativo', administrativo: 'administrativo', consulta_factura: 'administrativo',
  solicitud_descuento: 'descuento', negociacion_precio: 'descuento', confirmacion_retiro: 'retiro',
};

/** Interpretación general (ficha + interpretación estructurada del motor). */
export function interpretarSimulado(ficha) {
  const t = ' ' + plano(ficha.mensaje_actual?.texto || '').replace(/[^a-z0-9: ]+/g, ' ').replace(/\s+/g, ' ') + ' ';
  const im = ficha.interpretacion_motor || {};
  const negocioPrevio = ficha.envio?.coordinado || ficha.envio?.declarado_cumplido || ficha.pago?.comprobante_recibido || ficha.envio?.datos_entregados
    || (ficha.cancelados_recientes || []).some((c) => c.tipo === 'despacho')
    || (ficha.compromisos || []).some((c) => ['despacho', 'enviar_recibo', 'enviar_factura'].includes(c.tipo));
  const piezasNuevas = (im.piezas || 0) > 0;
  let intencion;
  const sensible = ['devolucion', 'reclamacion', 'garantia', 'pago', 'administrativo'].includes(ficha.intencion_anterior);
  const despachoAbierto = (ficha.compromisos || []).some((c) => c.tipo === 'despacho');
  if (R.ajeno.test(t)) intencion = 'administrativo';
  else if (R.pregunta.test(t) && (ficha.compromisos || []).some((c) => (c.clase === 'promesa_vendedor' || c.clase === 'solicitud_cliente') && c.tipo !== 'despacho' && PALABRA_TIPO[c.tipo]?.test(t))) intencion = 'seguimiento_compromiso';
  else if (R.pago.test(t) && !piezasNuevas && !R.seguimiento.test(t)) intencion = 'pago';
  else if (R.reserva.test(t)) intencion = 'reserva';
  else if (['solicitud_dinero', 'devolucion'].includes(im.intencion) || (R.devolucion.test(t) && !piezasNuevas)) intencion = 'devolucion';
  else if (R.llamadaIncumplida.test(t)) intencion = 'reclamacion';
  else if (['garantia', 'reclamacion', 'personal', 'entre_empleados', 'para_propietario', 'administrativo', 'consulta_factura', 'solicitud_llamada', 'solicitud_descuento', 'negociacion_precio'].includes(im.intencion)) intencion = MOTOR_A_2922[im.intencion];
  else if (R.cambioDir.test(t)) intencion = 'cambio_direccion';
  else if (R.recibo.test(t)) intencion = 'solicitud_recibo';
  else if (R.seguimiento.test(t) || (R.envio.test(t) && negocioPrevio && !R.tarifa.test(t) && !piezasNuevas)
    || (despachoAbierto && /\b(?:sale|salio|llega|llego|envi\w*|mand\w*|despach\w*)\b/.test(t) && !piezasNuevas)) intencion = 'seguimiento_envio';
  else if (R.cierre.test(t.trim()) && !piezasNuevas) intencion = 'despedida';
  else if (sensible && !piezasNuevas) intencion = ficha.intencion_anterior;
  else if (R.pideEnvios.test(t) && !piezasNuevas) intencion = 'envio_nuevo';
  else if (R.pago.test(t) && !piezasNuevas) intencion = 'pago';
  else if (R.tarifa.test(t)) intencion = 'envio_tarifa';
  else if (im.intencion === 'envio' && !piezasNuevas) intencion = 'envio_nuevo';
  else if (ficha.mensaje_actual?.tipo === 'image' && !t.trim()) intencion = 'foto';
  else intencion = MOTOR_A_2922[im.intencion] || (piezasNuevas || ['consulta_precio', 'consulta_disponibilidad', 'solicitud_cotizacion', 'varias_piezas', 'identificacion_pieza', 'identificacion_moto', 'compatibilidad', 'confirmacion_compra', 'reserva', 'encargo_suplidor', 'pedido_pendiente', 'solicitud_foto'].includes(im.intencion) ? 'producto' : 'otro');
  // Un saludo o una despedida con una pieza nueva es pedido de pieza.
  if (['saludo', 'despedida'].includes(intencion) && piezasNuevas) intencion = 'producto';
  const herramientas = ['producto', 'otro', 'retiro'].includes(intencion) ? [{ nombre: 'motor_comercial', args: { mensaje: ficha.mensaje_actual.texto_completo || ficha.mensaje_actual.texto } }] : [];
  // «el pedido 500»: la referencia se valida contra el cliente vinculado (nunca se muestra uno ajeno).
  const ref = t.match(/\b(?:pedido|orden|factura)s? (?:#|no |numero |num )?(\d{2,7})\b/);
  if (ref && ['seguimiento_envio', 'cambio_direccion', 'administrativo', 'pago'].includes(intencion)) herramientas.push({ nombre: /factura/.test(ref[0]) ? 'consultar_estado_factura' : 'consultar_pedido', args: { referencia: ref[1] } });
  return { intencion, objetivo: intencion, herramientas, faltante: ficha.faltantes || [] };
}

const cuando = (c) => {
  if (!c) return '';
  const dia = c.para_hoy ? 'hoy' : c.fecha_prevista ? `el ${c.fecha_prevista.split('-').reverse().slice(0, 2).join('/')}` : '';
  const hora = c.hora_prevista ? ` alrededor de las ${c.hora_prevista.replace(/^0/, '')}` : c.condicion ? ` (${c.condicion})` : '';
  return (dia + hora).trim();
};
const ev = (evidencias, h) => evidencias.filter((e) => e.herramienta === h).at(-1) || null;
const PASO = 'Le paso tu mensaje al encargado para que te confirme.';

/** Redacción general a partir de las evidencias. */
export function redactarSimulado(ficha, interpretacion, evidencias, bloqueos = []) {
  const im = ficha.interpretacion_motor || {};
  // 2.9.2.3-D: si el encargado ya fue avisado de este caso, no se dice que se le avisa otra vez.
  const yaAvisado = (ficha.intervenciones || []).some((x) => x.abierta && x.avisado);
  const paso = yaAvisado ? 'Eso ya está con el encargado y sigue pendiente.' : PASO;
  const resumen = ev(evidencias, 'preparar_derivacion')?.datos?.resumen_interno || null;
  if (bloqueos.length) return { accion: 'derivar', respuesta: 'Déjame confirmarlo con el equipo y te respondo.', afirmaciones: [], resumen_interno: resumen || 'El supervisor bloqueó la respuesta: revisar.' };
  const comp = ev(evidencias, 'consultar_compromisos');
  const abiertos = comp?.datos?.abiertos || [];
  const tienda = abiertos.filter((c) => c.clase === 'promesa_vendedor' || c.clase === 'solicitud_cliente');
  const desp = abiertos.find((c) => c.tipo === 'despacho');
  const motor = ev(evidencias, 'motor_comercial');
  const delMotor = () => {
    if (!motor || motor.estado !== 'ok') return { accion: 'derivar', respuesta: 'Déjame confirmarlo con el equipo y te respondo.', afirmaciones: [], resumen_interno: 'No se pudo consultar el inventario.' };
    return { accion: motor.datos.decision, respuesta: motor.datos.texto, afirmaciones: motor.datos.cotizacion ? [{ tipo: 'precio', evidencia: motor.id }] : [], resumen_interno: motor.datos.decision === 'derivar' ? motor.datos.motivo : null };
  };
  const hola = /\bbuen(?:os|as?)? dias?\b/.test(plano(ficha.mensaje_actual?.texto)) ? '¡Buen día!' : /\btardes?\b/.test(plano(ficha.mensaje_actual?.texto)) ? '¡Buenas tardes!' : /\bnoches?\b/.test(plano(ficha.mensaje_actual?.texto)) ? '¡Buenas noches!' : '¡Hola!';
  switch (interpretacion.intencion) {
    case 'producto': case 'otro': case 'retiro': return delMotor();
    case 'saludo': {
      if (desp) return { accion: 'derivar', respuesta: `${hola} Tu envío quedó coordinado ${cuando(desp)}. ${paso}`, afirmaciones: [{ tipo: 'compromiso', evidencia: comp.id }], resumen_interno: resumen || 'Saluda con un despacho pendiente.' };
      if (tienda.length) return { accion: 'derivar', respuesta: `${hola} Tenemos pendiente ${tienda[0].descripcion.toLowerCase()}${cuando(tienda[0]) ? ' ' + cuando(tienda[0]) : ''}. ${paso}`, afirmaciones: [{ tipo: 'compromiso', evidencia: comp.id }], resumen_interno: resumen || 'Saluda con un compromiso pendiente.' };
      return { accion: 'responder', respuesta: `${hola} ¿En qué te podemos ayudar?`, afirmaciones: [], resumen_interno: null };
    }
    case 'despedida':
      if (tienda.length) return { accion: 'responder', respuesta: `¡A la orden! Quedamos pendientes con ${tienda[0].descripcion.toLowerCase()}.`, afirmaciones: [{ tipo: 'compromiso', evidencia: comp.id }], resumen_interno: null };
      return { accion: 'responder', respuesta: TEXTOS.agradecimiento || '¡A la orden!', afirmaciones: [], resumen_interno: null };
    case 'seguimiento_envio': {
      const d = ev(evidencias, 'consultar_estado_despacho');
      if (d?.datos?.estado === 'ok' && d.datos.despacho?.estado === 'despachado') {
        const x = d.datos.despacho;
        return { accion: 'responder', respuesta: `Tu pedido salió${x.fecha ? ' el ' + x.fecha.split('-').reverse().slice(0, 2).join('/') : ''}${x.transporte ? ' por ' + x.transporte : ''}${x.guia ? ', guía ' + x.guia : ''}.`, afirmaciones: [{ tipo: 'despacho_realizado', evidencia: d.id }], resumen_interno: null };
      }
      if (!desp && (ficha.cancelados_recientes || []).some((c) => c.tipo === 'despacho')) return { accion: 'derivar', respuesta: `Tu envío consta como cancelado. ${paso}`, afirmaciones: comp ? [{ tipo: 'compromiso', evidencia: comp.id }] : [], resumen_interno: resumen };
      const pago = ev(evidencias, 'verificar_estado_pago');
      const disputa = (ficha.contradicciones || []).find((c) => /^SIN RESOLVER — dos fechas/.test(c));
      if (desp && disputa) return { accion: 'derivar', respuesta: `Veo dos fechas distintas para tu envío: ${disputa.split(': ').slice(1).join(': ').split('; no elegir')[0].replace(/ \(dicho por [^)]*\)/g, '').replace(/ \d{1,2}:\d{2}/g, '')}. Ninguna está confirmada todavía. ${paso}`, afirmaciones: [{ tipo: 'compromiso', evidencia: comp.id }], resumen_interno: resumen };
      if (desp) return { accion: 'derivar', respuesta: desp.estado === 'vencido' ? `Tu envío estaba coordinado ${cuando(desp)}. ${yaAvisado ? paso : 'Le paso tu mensaje al encargado ahora mismo para que te confirme cómo va.'}` : `Sí, tu envío quedó coordinado ${cuando(desp)}. ${paso}`, afirmaciones: [{ tipo: 'compromiso', evidencia: comp.id }], resumen_interno: resumen };
      if ((comp?.datos?.recientes || []).some((c) => c.tipo === 'despacho' && c.estado === 'cumplido')) return { accion: 'derivar', respuesta: `El equipo nos indicó que ya se envió. ${paso}`, afirmaciones: [{ tipo: 'compromiso', evidencia: comp.id }], resumen_interno: resumen };
      if (pago?.datos?.verificado) return { accion: 'derivar', respuesta: `Tu pago aparece registrado; el despacho todavía no aparece confirmado. ${paso}`, afirmaciones: [{ tipo: 'pago_verificado', evidencia: pago.id }], resumen_interno: resumen };
      const ped = evidencias.filter((e) => e.herramienta === 'consultar_pedido').at(-1);
      if (ped?.datos?.estado === 'no_autorizado') return { accion: 'derivar', respuesta: 'No puedo darte información de ese pedido por aquí. Le paso tu mensaje al encargado para que lo revise contigo.', afirmaciones: [], resumen_interno: (resumen || '') + ' La referencia que dio no corresponde a su cliente vinculado.' };
      return { accion: 'derivar', respuesta: 'No veo un pedido vinculado a esta conversación. Le paso tu mensaje al encargado para que lo revise.', afirmaciones: [], resumen_interno: resumen };
    }
    case 'reserva': return { accion: 'derivar', respuesta: 'No puedo apartar mercancía por aquí. Le paso tu mensaje al encargado para que te confirme.', afirmaciones: [], resumen_interno: resumen || 'Pide que le guarden una pieza.' };
    case 'solicitud_recibo': {
      const d = ev(evidencias, 'consultar_estado_despacho');
      if (d?.datos?.estado === 'ok' && d.datos.despacho?.guia) return { accion: 'responder', respuesta: `La guía de tu envío${d.datos.despacho.transporte ? ' por ' + d.datos.despacho.transporte : ''} es ${d.datos.despacho.guia}.`, afirmaciones: [{ tipo: 'despacho_realizado', evidencia: d.id }], resumen_interno: null };
      return { accion: 'derivar', respuesta: 'Le paso al encargado tu solicitud del recibo del envío.', afirmaciones: [], resumen_interno: resumen };
    }
    case 'seguimiento_compromiso': {
      const c = tienda.find((x) => x.tipo !== 'despacho') || tienda[0];
      return { accion: 'derivar', respuesta: c ? `Tenemos pendiente ${c.descripcion.toLowerCase()}${cuando(c) ? ' (' + cuando(c) + ')' : ''}. ${paso}` : paso, afirmaciones: c ? [{ tipo: 'compromiso', evidencia: comp.id }] : [], resumen_interno: resumen };
    }
    case 'cambio_direccion': return { accion: 'derivar', respuesta: 'Le paso tu cambio de dirección al encargado para que lo revise antes del despacho.', afirmaciones: [], resumen_interno: resumen };
    case 'pago': {
      const p = ev(evidencias, 'verificar_estado_pago');
      if (p?.datos?.verificado) return { accion: 'responder', respuesta: 'Tu pago aparece registrado en el sistema.', afirmaciones: [{ tipo: 'pago_verificado', evidencia: p.id }], resumen_interno: null };
      if (p?.datos?.comprobante_recibido) return { accion: 'derivar', respuesta: `Tenemos la foto del comprobante; la confirmación del pago la hace el encargado en el sistema. ${paso}`, afirmaciones: [], resumen_interno: resumen };
      return { accion: 'derivar', respuesta: paso, afirmaciones: [], resumen_interno: resumen };
    }
    case 'reclamacion': {
      const llamar = abiertos.find((c) => c.tipo === 'llamar');
      return { accion: 'derivar', respuesta: llamar ? 'Disculpa, quedamos en llamarte. ' + (yaAvisado ? paso : 'Le paso tu mensaje al encargado ahora mismo.') : (TEXTOS.reclamacion || paso), afirmaciones: llamar ? [{ tipo: 'compromiso', evidencia: comp.id }] : [], resumen_interno: resumen };
    }
    case 'horario': { const h = ev(evidencias, 'consultar_horario'); return h?.datos?.estado === 'ok' ? { accion: 'responder', respuesta: `${h.datos.horario.replace(/\s*[.!]?\s*$/, '.')}`, afirmaciones: [{ tipo: 'horario', evidencia: h.id }], resumen_interno: null } : { accion: 'derivar', respuesta: 'Te lo confirma una persona del equipo.', afirmaciones: [], resumen_interno: 'Horario sin información escrita.' }; }
    case 'ubicacion': { const u = ev(evidencias, 'consultar_ubicacion'); return u?.datos?.estado === 'ok' ? { accion: 'responder', respuesta: `Estamos en ${u.datos.direccion.replace(/[.\s]+$/, '')}. ¡Te esperamos!`, afirmaciones: [{ tipo: 'direccion', evidencia: u.id }], resumen_interno: null } : { accion: 'derivar', respuesta: 'Te lo confirma una persona del equipo.', afirmaciones: [], resumen_interno: 'Sin dirección escrita.' }; }
    case 'envio_nuevo': case 'envio_tarifa': {
      const p = ev(evidencias, 'consultar_politica_envios');
      if (p?.datos?.estado !== 'ok') return { accion: 'derivar', respuesta: 'Te lo confirma una persona del equipo.', afirmaciones: [], resumen_interno: 'Envíos sin información escrita.' };
      const politica = p.datos.politica.replace(/\s*[.!]?\s*$/, '.');
      if (interpretacion.intencion === 'envio_tarifa' && !/rd\$|\$\s?\d|pesos/i.test(politica)) return { accion: 'derivar', respuesta: `${politica} El costo depende del destino: ${paso.toLowerCase()}`, afirmaciones: [{ tipo: 'politica_envio', evidencia: p.id }], resumen_interno: 'Pregunta el costo del envío.' };
      const pieza = (ficha.productos_recordados || []).length;
      const pregunta = ficha.envio?.datos_entregados ? '' : pieza ? ' ¿A qué ciudad sería?' : ' ¿Qué pieza necesitas y a qué ciudad sería?';
      return { accion: 'responder', respuesta: `${politica}${pregunta}`, afirmaciones: [{ tipo: 'politica_envio', evidencia: p.id }], resumen_interno: null };
    }
    case 'personal': return { accion: im.intencion === 'para_propietario' ? 'derivar' : 'omitir', respuesta: null, afirmaciones: [], resumen_interno: 'Mensaje personal.' };
    default: {
      const texto = TEXTOS[im.intencion] && typeof TEXTOS[im.intencion] === 'string' ? TEXTOS[im.intencion] : 'Le paso tu mensaje al equipo.';
      return { accion: 'derivar', respuesta: texto, afirmaciones: [], resumen_interno: resumen };
    }
  }
}

export function proveedorSimulado() {
  return { nombre: 'simulado (reglas generales, sin IA)', modelo: 'simulado', llamadas: 0, tokens: { entrada: 0, salida: 0 },
    async interpretar(ficha) { this.llamadas++; return interpretarSimulado(ficha); },
    async redactar(ficha, interpretacion, evidencias, bloqueos) { this.llamadas++; return redactarSimulado(ficha, interpretacion, evidencias, bloqueos); } };
}

/** Borradores fijos (por turno) para probar el supervisor con respuestas inseguras. */
export function proveedorGuionado(borradores, base = proveedorSimulado()) {
  let i = 0;
  return { ...base, nombre: 'guionado', async redactar(f, it, ev, bl) { const b = borradores[i++]; return b ? (typeof b === 'function' ? b(f, it, ev, bl) : b) : base.redactar(f, it, ev, bl); } };
}

/**
 * GPT-6 Luna real. NO se ejecuta sin autorizacion === true (llamadas de pago).
 * fetchOpenAI: función que hace la petición (la del gateway en producción; inyectada en pruebas).
 */
export function proveedorGPT6Luna({ autorizacion = false, apiKey, fetchOpenAI, modelo = 'gpt-6-luna', empresa = null } = {}) {
  const p = { nombre: 'gpt-6-luna (real)', modelo, llamadas: 0, tokens: { entrada: 0, entrada_cache: 0, salida: 0 } };
  const llamar = async (mensajes, esquema) => {
    if (autorizacion !== true) throw new Error('pago_no_autorizado: el examen con GPT-6 Luna real requiere autorización explícita del propietario');
    if (!apiKey || typeof fetchOpenAI !== 'function') throw new Error('proveedor real sin clave o transporte');
    const r = await fetchOpenAI(contratoOpenAI({ model: modelo, messages: mensajes, response_format: { type: 'json_schema', json_schema: esquema }, max_tokens: 500 }), apiKey);
    p.llamadas++;
    const u = r?.usage || {};
    p.tokens.entrada += u.prompt_tokens || 0; p.tokens.entrada_cache += u.prompt_tokens_details?.cached_tokens || 0; p.tokens.salida += u.completion_tokens || 0;
    return JSON.parse(r?.choices?.[0]?.message?.content || '{}');
  };
  p.interpretar = (ficha) => llamar(construirMensajes({ fase: 'interpretar', empresa, ficha }), ESQUEMA_INTERPRETACION);
  p.redactar = (ficha, it, evidencias, bloqueos = []) => llamar(construirMensajes({ fase: 'redactar', empresa, ficha, evidencias, bloqueos }), ESQUEMA_REDACCION);
  return p;
}
