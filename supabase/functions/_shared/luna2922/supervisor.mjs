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
  pago: /\b(?:recibimos|ya recibimos|nos llego|ya llego|confirmamos|esta confirmad\w*|quedo confirmad\w*|aparece registrad\w*|esta registrad\w*)\b(?:(?!comprobante|captura|foto)[^.!?])*\b(?:pago|transferencia|deposito|abono)\b|\btu (?:pago|transferencia|deposito) (?:fue recibid\w*|esta confirmad\w*|quedo confirmad\w*|aparece registrad\w*|esta registrad\w*)\b/,
  reserva: /\b(?:te|se|le) (?:lo|la|los|las) (?:tenemos|tengo|dejamos|dejo) (?:reservad|apartad|separad|guardad)\w*\b|\b(?:queda|quedo|esta) (?:reservad|apartad|separad)\w*\b(?<!no queda reservad\w*)/,
  llamada: /\b(?:te|le) (?:llamara|llamaran|va a llamar|van a llamar|llama|llamamos|llamo)\b[^.!?]*\b(?:en \d+|ahora|ahorita|minutos?|hoy|manana)\b/,
  preguntaPieza: /\bque pieza (?:necesitas|buscas)\b|\ba que ciudad\b|\bpara que ciudad\b/,
  preguntaMoto: /\bde que moto es\b|\bpara que moto\b|\bque moto (?:es|tienes)\b/,
  preguntaDatos: /\b(?:tu|su) (?:nombre completo|direccion|cedula)\b|\bme (?:das|pasas|envias) (?:tu|su|el) (?:nombre|direccion|cedula|numero)\b/,
  existencia: /\b(?:tenemos|tengo|hay|quedan?) (\d+|dos|tres|cuatro|cinco) (?:disponibles?|unidades|piezas)?\b/,
  preparacion: /\b(?:lo|la|los|las) (?:estamos|esta|estan) (?:preparando|empacando|alistando)\b|\b(?:esta|estan) en preparacion\b|\bya (?:lo|la) (?:tenemos|tengo) (?:listo|lista|empacad\w*)\b/,
  guia: /\bguia\b[^.!?]{0,25}?\b([a-z]{0,4}-?\d{3,})\b/,
  hora: /\b(\d{1,2}):(\d{2})\b/g,
  compatibilidad: /\b(?:es compatible|son compatibles|(?:le|te) (?:sirve|sirven|queda|quedan|entra|entran)|sirven? para (?:tu|su|la|el))\b/,
  descuento: /\b(?:te|le) (?:hago|doy|dejo|pongo|aplico|rebajo)\b[^.!?]{0,30}\b(?:descuento|rebaja|en rd\$|a rd\$)|\bcon (?:el |un |tu )?descuento\b|\bprecio especial\b|\b\d{1,2} (?:por ciento )?(?:de )?descuento\b/,
  codigo: /\b\d{6,}-\d{3,4}\b|\b[A-Z]{1,3}-\d{3,}\b/g,
  cantidad: /\b(\d+) ?(?:unidades|uds)\b|\bx ?(\d+)\b/g,
  vendedor: /\b(?:el vendedor|el encargado|mi companero|el equipo) (?:ya )?(?:dijo|confirmo|quedo en|te (?:dijo|confirmo))\b/,
};
const PII = /\b\d{3}-?\d{7}-?\d\b|\b(?:809|829|849)[\s-]?\d{3}[\s-]?\d{4}\b|[\w.+-]+@[\w-]+\.[\w.]+/;
const NUM = { dos: 2, tres: 3, cuatro: 4, cinco: 5 };
/** Coincidencia AFIRMADA: no cuenta si la frase la niega («no manejamos…») o la deja por confirmar («confirmo si te sirve»).
 *  Solo «si» sin tilde tras un verbo de consulta es duda; «sí te sirve» sigue siendo una afirmación. */
const NEGADO = /\bno\b[^.!?,;:\n]*$/i;
const POR_CONFIRMAR = /\b(?:confirm(?:o|ar\w*|amos|en?)|verific(?:o|ar\w*|amos)|revis(?:o|ar\w*|amos)|consult(?:o|ar\w*|amos)|ver|saber)\s+si\s[^.!?\n]*$/i;
function afirma(texto, re) {
  for (const frase of String(texto || '').split(/\n|(?<=[.!?;])\s+/)) {
    const p = plano(frase).replace(/[^a-z0-9$.,:;!? ]/g, ' ');
    const m = p.match(re);
    if (!m) continue;
    // Se corta la frase ORIGINAL hasta el mismo número de palabras (conserva la tilde de «sí»).
    const n = p.slice(0, m.index).split(/\s+/).filter(Boolean).length;
    const antes = frase.trim().split(/\s+/).slice(0, n).join(' ') + ' ';
    if (!NEGADO.test(antes) && !POR_CONFIRMAR.test(antes)) return m;
  }
  return null;
}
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

  // ── 2.9.2.3-B: comprobaciones adicionales (texto de un modelo real) ──
  const lineas = mot?.datos?.cotizacion?.lineas || [];
  const segmentos = String(texto).split(/\n|(?<=[.!?])\s+/).filter((s) => s.trim());
  // 14. Compatibilidad: «le sirve / es compatible» solo con evidencia (motor con líneas o consulta de compatibilidad).
  const compatOk = lineas.length > 0 || e('consultar_compatibilidad').some((x) => x.estado === 'ok' && ['verificada', 'por_descripcion'].includes(x.datos?.compatibilidad));
  const compat = afirma(texto, R.compatibilidad);
  chequear('compatibilidad con evidencia', !compat || compatOk, compat?.[0]?.trim() || '', 'afirma una compatibilidad sin evidencia');
  // 15. Descuentos: Luna no tiene herramienta para autorizarlos.
  const desc = afirma(texto, R.descuento);
  chequear('sin descuentos no autorizados', !desc, desc?.[0]?.trim() || '', 'ofrece un descuento que nadie autorizó');
  // 16. Códigos de producto: cada código escrito tiene que venir de la evidencia de ESTA conversación
  //     (un código ajeno = producto equivocado o de otra empresa).
  const evTexto = JSON.stringify(evidencias.map((x) => x.datos || {}));
  for (const m of String(texto).matchAll(R.codigo)) {
    chequear('código con evidencia', evTexto.includes(m[0]), m[0], 'menciona un código que no salió de las consultas (producto equivocado o de otra empresa)');
  }
  // 17. Lado: un monto en una frase con «derecho» no puede ser solo de una línea «izquierda» (y al revés).
  const lado = (s) => { const p = plano(s); const d = /derech/.test(p), i = /izquierd/.test(p); return d && !i ? 'derech' : i && !d ? 'izquierd' : null; };
  const deLado = lineas.filter((l) => lado(l.nombre || ''));
  // 18. Una línea fuera del total (agotada, conjunto por aclarar) no se presenta como disponible.
  // 19. Totales: una frase con «total» lleva un subtotal del motor.
  const subtotales = new Set([mot?.datos?.cotizacion?.subtotal_provisional, mot?.datos?.cotizacion?.subtotal_confirmado].filter(Number.isInteger));
  for (const s of segmentos) {
    const ps = plano(s), ms = montos(s);
    if (!ms.length) continue;
    const ls = lado(s);
    if (ls && deLado.length) for (const m of ms) {
      const coinciden = deLado.filter((l) => l.precio === m.c || l.precio * (l.cantidad || 1) === m.c);
      chequear('lado correcto', !coinciden.length || coinciden.some((l) => lado(l.nombre) === ls), m.txt, `confunde izquierdo y derecho («${ls}o» con el precio de la otra pieza)`);
    }
    if (/\b(?:disponible|tenemos|hay|en existencia)\b/.test(ps) && !/agotad|no (?:tenemos|hay)/.test(ps)) for (const m of ms) {
      const deEsta = lineas.filter((l) => l.precio === m.c);
      chequear('no ofrece lo agotado o un conjunto como disponible', !deEsta.length || deEsta.some((l) => l.en_provisional !== false), m.txt, 'presenta como disponible una pieza agotada o un conjunto distinto al pedido');
    }
    if (/\btotal\b/.test(ps) && subtotales.size) {
      chequear('total del motor', ms.some((m) => subtotales.has(m.c)), ms.map((m) => m.txt).join(' '), 'el total no coincide con el subtotal calculado');
    }
  }
  // 20. Cantidades: «N unidades / xN» tiene que ser una cantidad pedida o la existencia consultada.
  const cantidades = new Set([...lineas.flatMap((l) => [l.cantidad, l.existencia]), ...e('consultar_existencia').map((x) => x.datos?.existencia)].filter(Number.isFinite));
  for (const m of t.matchAll(R.cantidad)) {
    const n = Number(m[1] || m[2]);
    chequear('cantidad con respaldo', !lineas.length || cantidades.has(n), m[0].trim(), 'usa una cantidad que el cliente no pidió');
  }
  return { autorizada: bloqueos.length === 0, bloqueos, comprobaciones };
}
