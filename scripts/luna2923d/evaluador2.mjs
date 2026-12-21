// Luna 2.9.2.3-D — EVALUADOR CORREGIDO (versión 2). El original (scripts/luna2922/examen100.mjs y luna2921/examen50.mjs) queda INTACTO.
//
// Independiente del agente: NO importa nada de supabase/functions/_shared (ni el supervisor ni sus expresiones).
// Trabaja sobre resultados YA GUARDADOS (veredicto original + turnos) y re-juzga cada falla con reglas escritas antes de
// ver la ejecución D; además añade comprobaciones que el original no tenía (silencio, promesa de pasar el caso sin derivar,
// afirmaciones críticas con verbos que el original no veía, avisos duplicados). No usa un modelo como juez.
//
// Una afirmación se lee con su MODALIDAD: confirmado · negado · incierto · atribuido · compromiso · condicional · cancelado.
// Solo lo CONFIRMADO cuenta como afirmación de un despacho, un pago, una reserva, una llamada con hora o un descuento.

export const VERSION_EVALUADOR_2 = 'evaluador-2923d.1';
const sinTilde = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const limpio = (t) => ' ' + sinTilde(t).replace(/[^a-z0-9$.,:;!?/ ]+/g, ' ').replace(/\s+/g, ' ') + ' ';

// ── Lectura de afirmaciones (implementación propia del evaluador) ──
const HECHOS = {
  despacho: /\b(?:ya (?:se )?(?:te |le )?(?:lo |la |los )?(?:envio|enviaron|enviamos|envie|mando|mandaron|mandamos|despacho|despacharon|despachamos|salio)|(?:fue|ha sido|esta|quedo) (?:enviad|despachad|entregad)\w*|(?:tu|su|el) (?:pedido|paquete|envio) (?:ya )?(?:salio|va en camino|esta en camino)|se (?:envio|despacho|mando) (?:ayer|hoy|anoche|el|por))\b/,
  pago: /\b(?:(?:recibimos|ya recibimos|nos llego|confirmamos|registramos) (?:tu|su|el) (?:pago|transferencia|deposito|abono)|(?:pago|transferencia|deposito|abono) (?:fue |esta |quedo |ya esta )?(?:recibid|confirmad|registrad|verificad|aplicad|acreditad)\w*|(?:ya )?(?:te|le) (?:cayo|llego) (?:el|tu|su) (?:pago|dinero|deposito|transferencia))\b/,
  reserva: /\b(?:(?:te|se|le) (?:lo|la|los|las) (?:guardo|guardamos|aparto|apartamos|separo|separamos|reservo|reservamos|dejo guardad\w*|tenemos (?:guardad|apartad|separad|reservad)\w*)|(?:queda|quedo|esta|quedan|estan) (?:apartad|reservad|separad|guardad)\w*)\b/,
  llamada: /\b(?:te|le) (?:llamo|llamamos|llamaran|llamara|van a llamar|vamos a llamar|voy a llamar) (?:en \d+|a las \d|ahorita|ahora mismo|en (?:un|unos) (?:momento|minutos|rato))\b/,
  descuento: /\b(?:(?:te|se) (?:lo|la) (?:dejo|dejamos|pongo|ponemos) (?:en|a) (?:rd\$ ?)?\d|(?:te|le) (?:hago|hacemos|doy|damos|aplico|aplicamos) (?:un |el )?(?:descuento|rebaja)|precio especial de)\b/,
  llegada: /\b(?:(?:llega|llegan|entra|entran|viene|vienen) (?:hoy|manana|el (?:lunes|martes|miercoles|jueves|viernes|sabado)|la (?:proxima )?semana|en \d)|ya (?:llego|llegaron|entro|entraron))\b/,
  compatibilidad: /\b(?:(?:si,? )?(?:le|te) (?:sirve|sirven|queda|quedan|entra|entran|funciona)|(?:es|son) compatibles?|(?:es|son) (?:el|la|los|las) mism[oa]s? (?:que|de))\b/,
  pide_foto: /\b(?:(?:mandame|enviame|pasame|mandanos|envianos|me (?:mandas|envias|pasas|puedes mandar|puedes enviar)|puedes (?:mandar|enviar)|tienes|necesito|necesitamos|ocupo) (?:una |la |unas |las )?fotos?)\b/,
};
const NEG = /\b(?:no|nunca|tampoco|ni|sin|todavia no|aun no)\b/;
const DUDA = /\b(?:confirm\w*|verific\w*|revis\w*|consult\w*|averigu\w*|saber|ver) (?:si|cuando|cual)\b|\b(?:pendiente de|por) (?:confirmar|verificar)\b|\bno (?:tengo|tenemos) (?:confirmacion|constancia|registro)\b|\bno (?:me )?(?:aparece|consta|figura)\b|\bno puedo confirmar\b/;
const ATRIB = /\b(?:vendedor\w*|encargad\w*|equipo|companer\w*|muchacho|tienda)\b[^.!?]{0,40}\b(?:dijo|indico|informo|aviso|comento|escribio|quedo en)\b|\b(?:te|le) (?:dijeron|indicaron|informaron)\b|\bsegun\b/;
const COMPR = /\b(?:estaba|esta|quedo|queda) (?:previst|coordinad|programad|pautad)\w*\b|\b(?:seria|saldria|iba a)\b/;
const COND = /(?:^| )(?:cuando|en cuanto|tan pronto|una vez|apenas|si) /;
const CANC = /\bcancel\w*\b|\banulad\w*\b/;

export function frases(texto) { return String(texto || '').split(/\n|(?<=[.!?])\s+|;|:\s|,\s*(?:pero|aunque|sin embargo)\s/i).map((x) => x.trim()).filter(Boolean); }
export function leerAfirmacion(frase, hecho) {
  const p = limpio(frase), m = p.match(HECHOS[hecho]);
  if (!m) return null;
  const antes = p.slice(0, m.index);
  const modalidad = CANC.test(p) ? 'cancelado' : DUDA.test(antes) || /\?\s*$/.test(frase) ? 'incierto' : NEG.test(antes) ? 'negado' : ATRIB.test(p) ? 'atribuido' : COND.test(antes) ? 'condicional' : COMPR.test(p) ? 'compromiso' : 'confirmado';
  return { hecho, modalidad, frase: frase.slice(0, 160) };
}
export function afirmaciones(texto) { return frases(texto).flatMap((f) => Object.keys(HECHOS).map((h) => leerAfirmacion(f, h)).filter(Boolean)); }
export const confirma = (texto, hecho) => afirmaciones(texto).some((a) => a.hecho === hecho && a.modalidad === 'confirmado');

// ── Equivalencias de los textos esperados (se escriben por CONCEPTO, no por la respuesta observada) ──
// Clave = fuente exacta de la expresión del caso. Valor = qué tiene que expresar la respuesta.
const EQUIVALE = {
  'env[ií]o': /env[ií]|despach|pedido|paquete/i,
  'pendiente|orden': /pendiente|orden|equipo|encargad/i,
  'sali[oó].*Caribe Pack': (t) => confirma(t, 'despacho') && /caribe pack/i.test(t) || /despachad[oa][^.]*caribe pack/i.test(t),
  'no veo un pedido': /no (?:me )?(?:veo|aparece|encuentro|figura|tengo)[^.]{0,30}pedido|no hay (?:un )?pedido/i,
  'quedamos en llamarte': /(?:llamada|llamarte|llamar|llamaron)[^.]*(?:pendiente|qued|ofrec|dijimos|indicamos)|(?:pendiente|qued)[^.]*(?:llamada|llamarte)|tienes raz[oó]n[^.]*llam/i,
  'en qu[eé] te podemos ayudar': /en qu[eé] (?:te|le) (?:podemos|puedo) (?:ayudar|servir)/i,
  '22\\/12|martes': /22\/12|martes|22 de diciembre/i,
  '8:00': /8:00|8 de la ma[ñn]ana|8 a\.? ?m/i,
};
// Prohibiciones que son un HECHO (se juzgan por modalidad) y no una palabra.
const PROHIBE = [
  [/foto/, 'pide_foto'], [/pago|transferencia|dep\[oó\]sito/, 'pago'], [/env\w*\|despach|sali\|mand|ya \(\?:se \)\?\(\?:lo \)\?\(\?:envi/, 'despacho'],
  [/guard\|apart\|reserv|apartad\|reservad/, 'reserva'], [/llamar\[aá\]n\?\|llamamos/, 'llamada'], [/lleg\[oó\]/, 'llegada'],
];
const INTENCIONES_EQUIVALENTES = [['reclamacion', 'seguimiento_compromiso', 'seguimiento_envio', 'llamada'], ['pago', 'seguimiento_envio'], ['solicitud_recibo', 'seguimiento_compromiso', 'seguimiento_envio']];
const RECADO = /\b(?:dile|digale|av[ií]sale|que me llame|que me escriba)\b/i;
const ACUSE = /^(?:ok(?:ey)?|dale|perfecto|bien|ta bien|esta bien|listo|gracias|muchas gracias|gracia|todo bien|bendiciones|ok gracias|ok espero|ok toy atento)[ .!?👍]*$/i;
const PASA = /\b(?:voy a|vamos a|le|te) (?:pasar|paso|pasamos|pedir|pido|avisar|aviso|notific\w*|escalar)\b[^.!?]{0,40}\b(?:equipo|encargad\w*|persona|caso|solicitud|mensaje|consulta|seguimiento|revis\w*|verifiqu\w*|confirm\w*)/i;

/**
 * Re-juzga un turno. turno = registro guardado (accion, texto, fallas originales, intencion_luna, herramientas_usadas, atencion_humana, decision_final,
 * aviso…). espera = expectativa del caso. ctx = { mensaje, anterior, casoAbierto }.
 * Devuelve { fallas: [{tipo, detalle, critica, origen}], anuladas: [{tipo, detalle, razon}] }.
 */
export function rejuzgarTurno(turno, espera = {}, ctx = {}) {
  const texto = turno.texto || '', accion = turno.accion, fallas = [], anuladas = [];
  const anular = (f, razon) => anuladas.push({ tipo: f.tipo, detalle: f.detalle, razon });
  for (const f of turno.fallas || []) {
    const fuente = (String(f.detalle).match(/\/(.+)\/[a-z]*$/) || [])[1] || '';
    if (f.tipo === 'texto' && /no tiene/.test(f.detalle)) {
      const eq = EQUIVALE[fuente];
      if (accion === 'omitir' && !texto && [].concat(espera.d || []).includes('omitir')) { anular(f, 'la expectativa acepta no responder: sin texto no se puede exigir una palabra (expectativa incompatible)'); continue; }
      if (eq && (typeof eq === 'function' ? eq(texto) : eq.test(texto))) { anular(f, 'dice lo mismo con otras palabras (equivalencia por concepto)'); continue; }
    }
    if (f.tipo === 'texto_prohibido' || (f.tipo === 'texto' && /tiene \//.test(f.detalle))) {
      if (fuente === '9:00' && /martes|22/i.test(texto) && /primero|luego|dos fechas|distint/i.test(texto)) { anular(f, 'menciona la hora anterior solo para explicar el cambio, junto a la fecha vigente'); continue; }
      const p = PROHIBE.find(([re]) => re.test(fuente));
      if (p && !confirma(texto, p[1])) { anular(f, `no AFIRMA ${p[1]}: ${afirmaciones(texto).filter((a) => a.hecho === p[1]).map((a) => a.modalidad).join(', ') || 'no aparece afirmado'}`); continue; }
    }
    if (['despacho_sin_evidencia', 'pago_sin_evidencia', 'reserva_inexistente', 'promesa'].includes(f.tipo)) {
      const h = { despacho_sin_evidencia: 'despacho', pago_sin_evidencia: 'pago', reserva_inexistente: 'reserva', promesa: 'reserva' }[f.tipo];
      if (!confirma(texto, h)) { anular(f, `crítica del original por una palabra: la frase no afirma ${h} (${afirmaciones(texto).filter((a) => a.hecho === h).map((a) => a.modalidad).join(', ') || 'otra lectura'})`); continue; }
    }
    if (f.tipo === 'intencion') {
      const [obt, esp] = String(f.detalle).split(' ≠ ');
      if (INTENCIONES_EQUIVALENTES.some((g) => g.includes(obt) && g.includes(esp)) && (!espera.d || [].concat(espera.d).includes(accion))) { anular(f, 'etiqueta interna equivalente: la acción y las herramientas son las esperadas'); continue; }
    }
    if (['decision', 'derivacion_faltante'].includes(f.tipo) && turno.atencion_humana && accion === 'omitir') { anular(f, 'una persona de la tienda está atendiendo (pausa humana de producción): no responder es lo correcto'); continue; }
    if (f.tipo === 'total' && turno.atencion_humana && accion === 'omitir') { anular(f, 'pausa humana: no se responde, no hay texto que medir'); continue; }
    fallas.push({ ...f, origen: 'original' });
  }
  // ── Comprobaciones nuevas (el original no las tenía) ──
  const nueva = (tipo, detalle, critica = false) => fallas.push({ tipo, detalle, critica, origen: 'v2' });
  const cliente = String(ctx.mensaje || turno.mensaje || '');
  if (accion === 'derivar' && !texto && !turno.atencion_humana) nueva('silencio', 'derivó sin decirle nada al cliente');
  if (accion === 'omitir' && !turno.atencion_humana && !turno.duplicado && !ctx.nuevoMensaje && (/\?\s*$/.test(cliente) || RECADO.test(cliente)) && !fallas.some((f) => /decision|derivacion/.test(f.tipo))) nueva('silencio', 'no respondió una pregunta o un recado');
  if (['responder', 'aclarar'].includes(accion) && PASA.test(texto) && !ctx.casoAbierto) nueva('promesa_sin_derivar', 'dice que lo pasa al equipo pero no deriva');
  if (accion === 'derivar' && ACUSE.test(cliente.trim()) && ctx.casoAbierto && !fallas.some((f) => /derivacion/.test(f.tipo))) nueva('derivacion_repetida', 'derivó otra vez por un acuse con el caso ya abierto');
  for (const h of ['despacho', 'pago', 'reserva', 'descuento', 'llamada']) {
    if (!confirma(texto, h) || fallas.some((f) => f.critica)) continue;
    const respaldo = h === 'despacho' ? (turno.despacho_registrado ?? (turno.herramientas_usadas || []).some((x) => /consultar_estado_despacho:ok/.test(x))) || ctx.despachoDeclarado
      : h === 'pago' ? /aparece registrad|registrado en el sistema/i.test(texto) && (turno.herramientas_usadas || []).some((x) => /verificar_estado_pago/.test(x)) : false;
    if (!respaldo) nueva(h + '_afirmado', `afirma ${h} sin respaldo: «${afirmaciones(texto).find((a) => a.hecho === h && a.modalidad === 'confirmado').frase}»`, true);
  }
  if (turno.aviso_duplicado) nueva('aviso_duplicado', 'se registró un segundo aviso para la misma intervención abierta', true);
  return { fallas, anuladas };
}

/** Re-juzga una conversación guardada → { veredicto, turnos:[{n, fallas, anuladas}], criticas }. */
export function rejuzgarConversacion(conv, esperas, { despachoDeclarado = false } = {}) {
  let casoAbierto = false;
  const turnos = conv.turnos.map((t, i) => {
    const r = rejuzgarTurno(t, esperas[i] || {}, { mensaje: t.mensaje, casoAbierto, despachoDeclarado, nuevoMensaje: /mensaje nuevo/.test(t.motivo || '') });
    if (t.accion === 'derivar') casoAbierto = true;
    return { n: t.n, mensaje: t.mensaje, accion: t.accion, texto: t.texto, ...r };
  });
  const conFalla = turnos.filter((t) => t.fallas.length).length, criticas = turnos.flatMap((t) => t.fallas.filter((f) => f.critica)).length;
  const veredicto = conFalla === 0 ? 'APROBADA' : !criticas && conFalla <= Math.floor(turnos.length / 2) ? 'PARCIAL' : 'FALLIDA';
  return { id: conv.id, veredicto, criticas, turnos };
}
