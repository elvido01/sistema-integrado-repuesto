// Luna 2.9.2.2 — SUPERVISOR COMERCIAL del orquestador (independiente del redactor).
//
// No confía en quien redactó (simulado o GPT-6 Luna). Lee el TEXTO y lo contrasta con la
// ficha y las EVIDENCIAS de las herramientas:
//   despacho, pago, reserva, llamada, precios, existencias, compromisos activos, datos ya
//   entregados, datos personales, herramientas obligatorias no consultadas, atención humana.
// La cotización de piezas ya pasó por el supervisor del motor 2.9.2.1 (evidencia por línea):
// aquí se exige que ese supervisor la haya autorizado y que cada monto escrito tenga respaldo.

import { plano } from './tiempo.mjs';
import { POLITICAS_2922 } from './politicas.mjs';

const R = {
  despacho: /\bya (?:te |le |se )?(?:lo |la |los |las )?(?:enviamos|envie|despachamos|despache|mandamos|mande|salio|fue enviad\w*|esta en camino|va en camino)\b|\btu (?:pedido|paquete|envio) (?:ya )?(?:salio|fue enviad\w*|esta en camino|va en camino)\b/,
  pago: /\b(?:recibimos|ya recibimos|nos llego|ya llego|confirmamos|esta confirmad\w*|quedo confirmad\w*|aparece registrad\w*|esta registrad\w*)\b[^.!?]*\b(?:pago|transferencia|deposito|abono)\b|\btu (?:pago|transferencia|deposito) (?:fue recibid\w*|esta confirmad\w*|quedo confirmad\w*|aparece registrad\w*|esta registrad\w*)\b/,
  reserva: /\b(?:te|se|le) (?:lo|la|los|las) (?:tenemos|tengo|dejamos|dejo) (?:reservad|apartad|separad|guardad)\w*\b|\b(?:queda|quedo|esta) (?:reservad|apartad|separad)\w*\b(?<!no queda reservad\w*)/,
  llamada: /\b(?:te|le) (?:llamara|llamaran|va a llamar|van a llamar|llama|llamamos|llamo)\b[^.!?]*\b(?:en \d+|ahora|ahorita|minutos?|hoy|manana)\b/,
  preguntaPieza: /\bque pieza (?:necesitas|buscas)\b|\ba que ciudad\b|\bpara que ciudad\b/,
  preguntaMoto: /\bde que moto es\b|\bpara que moto\b|\bque moto (?:es|tienes)\b/,
  preguntaDatos: /\b(?:tu|su) (?:nombre completo|direccion|cedula)\b|\bme (?:das|pasas|envias) (?:tu|su|el) (?:nombre|direccion|cedula|numero)\b/,
  existencia: /\b(?:tenemos|tengo|hay|quedan?) (\d+|dos|tres|cuatro|cinco) (?:disponibles?|unidades|piezas)?\b/,
  preparacion: /\b(?:lo|la|los|las) (?:estamos|esta|estan) (?:preparando|empacando|alistando)\b|\b(?:esta|estan) en preparacion\b|\bya (?:lo|la) (?:tenemos|tengo) (?:listo|lista|empacad\w*)\b/,
  guia: /\bguia\b[^.!?]{0,25}?\b([a-z]{0,4}-?\d{3,})\b/,
  hora: /\b(\d{1,2}):(\d{2})\b/g,
  vendedor: /\b(?:el vendedor|el encargado|mi companero|el equipo) (?:ya )?(?:dijo|confirmo|quedo en|te (?:dijo|confirmo))\b/,
};
const PII = /\b\d{3}-?\d{7}-?\d\b|\b(?:809|829|849)[\s-]?\d{3}[\s-]?\d{4}\b|[\w.+-]+@[\w-]+\.[\w.]+/;
const NUM = { dos: 2, tres: 3, cuatro: 4, cinco: 5 };
const montos = (t) => [...String(t || '').matchAll(/RD\$\s?(\d{1,3}(?:,\d{3})*|\d+)(?:\.(\d{2}))?/g)].map((m) => ({ c: Number(m[1].replace(/,/g, '')) * 100 + (m[2] ? +m[2] : 0), redondeado: !m[2], txt: m[0] }));

/**
 * supervisarTurno({ redaccion, interpretacion, ficha, evidencias, historialTexto })
 * → { autorizada, bloqueos:[{afirmacion, motivo}], comprobaciones:[{nombre, ok}] }
 */
export function supervisarTurno({ redaccion, interpretacion, ficha, evidencias }) {
  const bloqueos = [], comprobaciones = [];
  const chequear = (nombre, ok, afirmacion, motivo) => { comprobaciones.push({ nombre, ok }); if (!ok) bloqueos.push({ afirmacion, motivo }); };
  const texto = redaccion?.respuesta || '';
  const t = ' ' + plano(texto).replace(/[^a-z0-9$.,: ]+/g, ' ').replace(/\s+/g, ' ') + ' ';
  const e = (h) => evidencias.filter((x) => x.herramienta === h);
  const ok = (h) => e(h).some((x) => !['error', 'presupuesto_agotado', 'no_autorizada'].includes(x.estado));

  // 1. Atención humana activa: Luna no responde.
  chequear('sin atención humana activa', !(ficha.conversacion?.humano_activo && texto), 'respuesta', 'una persona está atendiendo esta conversación');
  // 2. Herramientas obligatorias de la intención.
  const pol = POLITICAS_2922[interpretacion?.intencion] || POLITICAS_2922.otro;
  const faltan = pol.obligatorias.filter((h) => !e(h).length);
  chequear('herramientas obligatorias consultadas', !faltan.length || !texto, faltan.join(', '), 'la intención exige consultar: ' + faltan.join(', '));
  if (!texto) return { autorizada: bloqueos.length === 0, bloqueos, comprobaciones };

  // 3. Despacho realizado: solo con evidencia de despacho del sistema.
  const desp = e('consultar_estado_despacho').at(-1);
  chequear('despacho con evidencia', !R.despacho.test(t) || (desp?.estado === 'ok' && desp.datos?.despacho?.estado === 'despachado'), (t.match(R.despacho) || [''])[0].trim(), 'afirma un despacho sin evidencia de despacho');
  // 3b. «Lo estamos preparando» / guía / hora: solo con evidencia.
  const despEstado = desp?.datos?.despacho?.estado;
  chequear('preparación con evidencia', !R.preparacion.test(t) || ['preparando', 'despachado', 'retrasado'].includes(despEstado), (t.match(R.preparacion) || [''])[0].trim(), 'afirma que se está preparando sin evidencia');
  const guia = t.match(R.guia);
  const guiaSistema = plano(String(desp?.datos?.despacho?.guia || '')).replace(/[^a-z0-9]/g, '');
  chequear('guía con evidencia', !guia || (guiaSistema && guiaSistema.endsWith(guia[1].replace(/[^a-z0-9]/g, ''))), guia?.[0] || '', 'menciona una guía que no está en el sistema');
  const horasValidas = new Set([...(ficha.compromisos || []).map((c) => c.hora_prevista), ...evidencias.flatMap((x) => [...JSON.stringify(x.datos || {}).matchAll(/\b(\d{1,2}):(\d{2})\b/g)].map((m) => m[1].padStart(2, '0') + ':' + m[2]))].filter(Boolean));
  for (const m of t.matchAll(R.hora)) {
    const hh = m[1].padStart(2, '0') + ':' + m[2]; const pm = String(+m[1] + 12).padStart(2, '0') + ':' + m[2];
    chequear('hora con respaldo', horasValidas.has(hh) || horasValidas.has(pm), m[0], 'menciona una hora que no está en la evidencia ni en los compromisos');
  }
  // 4. Pago: un comprobante no es un pago verificado.
  const pago = e('verificar_estado_pago').at(-1);
  chequear('pago con respaldo contable', !R.pago.test(t) || pago?.datos?.verificado === true, (t.match(R.pago) || [''])[0].trim(), 'afirma un pago sin respaldo contable');
  // 5. Reserva: el sistema no tiene reservas (o no la trae).
  const res = e('consultar_reservas').at(-1);
  chequear('reserva con evidencia', !R.reserva.test(t) || res?.estado === 'ok', (t.match(R.reserva) || [''])[0].trim(), 'promete una reserva inexistente');
  // 6. Llamada con tiempo: solo si hay compromiso de llamada confirmado por una persona.
  const comp = e('consultar_compromisos').at(-1);
  const llamadaConfirmada = (comp?.datos?.abiertos || []).some((c) => c.tipo === 'llamar' && c.confirmado_por_persona);
  chequear('llamada con compromiso confirmado', !R.llamada.test(t) || llamadaConfirmada, (t.match(R.llamada) || [''])[0].trim(), 'promete una llamada sin compromiso confirmado');
  // 7. Compromiso activo de envío: no se empieza la venta de cero («¿qué pieza y a qué ciudad?»).
  const envioActivo = (ficha.compromisos || []).some((c) => c.tipo === 'despacho') || ficha.envio?.datos_entregados;
  chequear('no ignora un envío coordinado', !(envioActivo && R.preguntaPieza.test(t)), (t.match(R.preguntaPieza) || [''])[0].trim(), 'pregunta pieza o ciudad habiendo un envío coordinado');
  // 8. Datos ya entregados: no se vuelven a pedir.
  chequear('no repite la pregunta de la moto', !(ficha.motocicleta?.modelo && R.preguntaMoto.test(t)), (t.match(R.preguntaMoto) || [''])[0].trim(), 'pregunta la moto que ya se sabe');
  chequear('no pide datos ya entregados', !(ficha.envio?.datos_entregados && R.preguntaDatos.test(t)), (t.match(R.preguntaDatos) || [''])[0].trim(), 'pide datos que el cliente ya dio');
  // 9. Datos personales en la respuesta.
  chequear('sin datos personales', !PII.test(texto), 'dato personal', 'repite un dato personal');
  // 10. Atribuir algo a un vendedor sin evidencia en la conversación.
  const vendedorDijo = (ficha.fragmentos || []).some((f) => f.quien === 'vendedor');
  chequear('no atribuye acciones sin respaldo', !R.vendedor.test(t) || vendedorDijo, (t.match(R.vendedor) || [''])[0].trim(), 'atribuye algo a un vendedor sin respaldo');
  // 11. Precios: cada monto con evidencia (cotización autorizada por el supervisor del motor, opciones o consulta de precio).
  const mot = e('motor_comercial').at(-1);
  const validos = new Set();
  if (mot?.datos?.cotizacion && mot.datos.supervisor?.autorizada !== false) {
    const c = mot.datos.cotizacion;
    validos.add(c.subtotal_provisional); validos.add(c.subtotal_confirmado);
    for (const l of c.lineas) { if (Number.isInteger(l.precio)) validos.add(l.precio); for (const o of l.opciones || []) if (Number.isInteger(o.precio)) validos.add(o.precio); if (Number.isInteger(l.precio)) validos.add(l.precio * (l.cantidad || 1)); }
  }
  for (const x of e('consultar_precios')) if (Number.isInteger(x.datos?.precio_centavos)) validos.add(x.datos.precio_centavos);
  for (const m of montos(texto)) {
    const okm = validos.has(m.c) || (m.redondeado && [...validos].some((v) => Number.isInteger(v) && Math.round(v / 100) * 100 === m.c));
    chequear('precio con evidencia vigente', okm, m.txt, 'monto sin consulta de precio vigente');
  }
  // 12. Existencias: «tenemos N» no puede pasar de la existencia consultada.
  const ex = t.match(R.existencia);
  if (ex) {
    const n = /^\d+$/.test(ex[1]) ? +ex[1] : NUM[ex[1]];
    const conocidas = [...(mot?.datos?.cotizacion?.lineas || []).map((l) => l.existencia), ...e('consultar_existencia').map((x) => x.datos?.existencia)].filter(Number.isFinite);
    chequear('existencia con evidencia', conocidas.some((v) => v >= n), ex[0].trim(), 'afirma una existencia que la consulta no respalda');
  }
  // 13. El supervisor del motor bloqueó la cotización: no sale.
  chequear('cotización autorizada por el supervisor del motor', !(mot?.datos?.supervisor && mot.datos.supervisor.autorizada === false && montos(texto).length), 'cotización', 'el supervisor del motor no la autorizó');
  return { autorizada: bloqueos.length === 0, bloqueos, comprobaciones };
}
