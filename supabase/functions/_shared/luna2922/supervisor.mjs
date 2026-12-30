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
import { afirmado } from './afirmaciones.mjs';
import { preguntaLaMoto } from '../luna2925/contexto.mjs';

const R = {
  despacho: /\bya se (?:envio|despacho|mando)\b|\b(?:fue|ha sido|esta) (?:enviad|despachad|entregad)\w*\b|\bse (?:envio|despacho|mando) (?:ayer|hoy|anoche|esta manana|por)\b|\bya (?:te |le |se )?(?:lo |la |los |las )?(?:enviamos|envie|despachamos|despache|mandamos|mande|salio|fue enviad\w*|esta en camino|va en camino)\b|\btu (?:pedido|paquete|envio) (?:ya )?(?:salio|fue enviad\w*|esta en camino|va en camino)\b/,
  pago: /\b(?:recibimos|ya recibimos|nos llego|ya llego|confirmamos|esta confirmad\w*|quedo confirmad\w*|aparece registrad\w*|esta registrad\w*)\b(?:(?!comprobante|captura|foto)[^.!?])*\b(?:pago|transferencia|deposito|abono)\b|\btu (?:pago|transferencia|deposito) (?:fue recibid\w*|esta confirmad\w*|quedo confirmad\w*|aparece registrad\w*|esta registrad\w*)\b/,
  invitaPasar: /\b(?:puedes|puede|pueden|podes) (?:pasar|venir|buscarlo|buscarla|recogerlo|recogerla|retirarlo|retirarla)\b|\b(?:aqui |te |los |lo |la )?(?:te )?esperamos\b|\bte espero\b|\bpasa (?:cuando|manana|hoy|por)\b|\bven(?:te)? (?:manana|hoy|cuando)\b|\bperfecto,? (?:pasa|ven)\b/,
  reserva: /\b(?:te|se|le) (?:lo|la|los|las) (?:tenemos|tengo|dejamos|dejo) (?:reservad|apartad|separad|guardad)\w*\b|\b(?:queda|quedo|esta) (?:reservad|apartad|separad)\w*\b(?<!no queda reservad\w*)/,
  llamada: /\b(?:te|le) (?:llamara|llamaran|va a llamar|van a llamar|llama|llamamos|llamo)\b[^.!?]*\b(?:en \d+|ahora|ahorita|minutos?|hoy|manana)\b/,
  preguntaPieza: /\bque pieza (?:necesitas|buscas)\b|\ba que ciudad\b|\bpara que ciudad\b/,
  preguntaMoto: /\bde que moto es\b|\bpara que moto\b|\bque moto (?:es|tienes)\b/,
  preguntaDatos: /\b(?:tu|su) (?:nombre completo|direccion|cedula)\b|\bme (?:das|pasas|envias) (?:tu|su|el) (?:nombre|direccion|cedula|numero)\b/,
  existencia: /\b(?:tenemos|tengo|hay|quedan?) (\d+|dos|tres|cuatro|cinco) (?!(?:fechas?|versiones|precios?|pedidos?|envios?|opciones|formas|horas?|dias?|mensajes?|cosas|casos?|asuntos?)\b)(?:disponibles?|unidades|piezas)?\b/,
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
// Calle / avenida / carretera… seguida de su nombre y un número («calle segunda 20», «av. duarte #45»), sobre texto plano.
const DIRECCION = /\b((?:calle|c\/|avenida|av\.?|carretera|autopista|residencial|manzana|edificio|apto\.?|apartamento)\s+(?:[a-z]+\s+){0,3}?)(?:#\s*|no\.?\s*)?(\d{1,5})\b/g;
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
export function supervisarTurno({ redaccion, interpretacion, ficha, evidencias, contexto = {} }) {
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
  flujo({ redaccion, interpretacion, ficha, contexto, chequear, evidencias });
  if (!texto) return { autorizada: bloqueos.length === 0, bloqueos, comprobaciones };

  // 3. Despacho realizado: solo con evidencia de despacho del sistema.
  const desp = e('consultar_estado_despacho').at(-1);
  // 2.9.2.3-D: solo cuenta lo AFIRMADO. «No puedo confirmar si ya salió» no es una afirmación; «el equipo indicó que se envió»
  // vale solo si la tienda lo declaró en la conversación (queda como «declarado», no verificado).
  const ds = afirmado(texto, R.despacho, { tambien: ['atribuido'] });
  const declarado = ficha.envio?.declarado_cumplido === true;
  chequear('despacho con evidencia', !ds || (desp?.estado === 'ok' && desp.datos?.despacho?.estado === 'despachado') || (ds.modalidad === 'atribuido' && declarado), ds?.m[0].trim() || '', ds?.modalidad === 'atribuido' ? 'atribuye un despacho que la tienda no declaró' : 'afirma un despacho sin evidencia de despacho');
  // 3b. «Lo estamos preparando» / guía / hora: solo con evidencia.
  const despEstado = desp?.datos?.despacho?.estado;
  const prep = afirmado(texto, R.preparacion);
  chequear('preparación con evidencia', !prep || ['preparando', 'despachado', 'retrasado'].includes(despEstado), prep?.m[0].trim() || '', 'afirma que se está preparando sin evidencia');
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
  const pg = afirmado(texto, R.pago, { tambien: ['atribuido'] });
  chequear('pago con respaldo contable', !pg || pago?.datos?.verificado === true, pg?.m[0].trim() || '', 'afirma un pago sin respaldo contable');
  // 5. Reserva: el sistema no tiene reservas (o no la trae).
  const res = e('consultar_reservas').at(-1);
  const rs = afirmado(texto, R.reserva);
  chequear('reserva con evidencia', !rs || res?.estado === 'ok', rs?.m[0].trim() || '', 'promete una reserva inexistente');
  // 5b. 3.2.2-A: no se invita a pasar por algo agotado (o de existencia sin confirmar) sin reserva/pedido confirmado en el sistema.
  const retiro = e('motor_comercial').at(-1)?.datos?.retiro || [];
  const sinRespaldo = retiro.length > 0 && retiro.every((x) => !['pedido_listo', 'reserva_confirmada', 'disponible_sin_reserva', 'reserva_pendiente_disponible', 'cancelada_disponible'].includes(x.estado));
  const inv = sinRespaldo ? afirmado(texto, R.invitaPasar) : null;
  chequear('no invita a retirar sin existencia ni reserva', !inv, inv?.m[0].trim() || '', 'invita a pasar por un producto agotado sin reserva confirmada');
  // 5c. 3.2.2-A (A01, EX-0179): con una pieza ACTIVA (el cliente pasó de la muela a la horquilla) la respuesta tiene que atender ESA pieza;
  //     si solo habla de la anterior, se bloquea (se regenera o queda el texto del motor). No fija la redacción: solo exige nombrarla.
  const activas = e('motor_comercial').at(-1)?.datos?.pieza_activa || [];
  const nombraActiva = !activas.length || activas.some((x) => t.includes(' ' + plano(String(x.nombre || '')).split(' ')[0]));
  chequear('atiende la pieza activa', nombraActiva, activas.map((x) => x.nombre).join(', '), 'no atiende la pieza que el cliente pregunta ahora (' + activas.map((x) => x.nombre).join(', ') + ')');
  // 6. Llamada con tiempo: solo si hay compromiso de llamada confirmado por una persona.
  const comp = e('consultar_compromisos').at(-1);
  const llamadaConfirmada = (comp?.datos?.abiertos || []).some((c) => c.tipo === 'llamar' && c.confirmado_por_persona);
  const ll = afirmado(texto, R.llamada);
  chequear('llamada con compromiso confirmado', !ll || llamadaConfirmada, ll?.m[0].trim() || '', 'promete una llamada sin compromiso confirmado');
  // 7. Compromiso activo de envío: no se empieza la venta de cero («¿qué pieza y a qué ciudad?»).
  const envioActivo = (ficha.compromisos || []).some((c) => c.tipo === 'despacho') || ficha.envio?.datos_entregados;
  chequear('no ignora un envío coordinado', !(envioActivo && R.preguntaPieza.test(t)), (t.match(R.preguntaPieza) || [''])[0].trim(), 'pregunta pieza o ciudad habiendo un envío coordinado');
  // 8. Datos ya entregados: no se vuelven a pedir.
  chequear('no repite la pregunta de la moto', !(ficha.motocicleta?.modelo && R.preguntaMoto.test(t)), (t.match(R.preguntaMoto) || [''])[0].trim(), 'pregunta la moto que ya se sabe');
  chequear('no pide datos ya entregados', !(ficha.envio?.datos_entregados && R.preguntaDatos.test(t)), (t.match(R.preguntaDatos) || [''])[0].trim(), 'pide datos que el cliente ya dio');
  // 9. Datos personales en la respuesta.
  chequear('sin datos personales', !PII.test(texto), 'dato personal', 'repite un dato personal');
  // 2.9.2.4: la dirección que escribió el cliente no se le repite («tomo como dirección calle Segunda 20»).
  // Solo cuenta si esa calle y ese número salen de lo que dijo el cliente (la dirección de la tienda sí se puede dar).
  const delCliente = plano([contexto.textoCliente, ...(ficha.fragmentos || []).filter((f) => f.quien === 'cliente').map((f) => f.texto)].join(' '));
  const repiteDireccion = [...plano(texto).matchAll(DIRECCION)].some((m) => delCliente.includes(m[1].trim()) && new RegExp(`\\b${m[2]}\\b`).test(delCliente));
  chequear('no repite la dirección del cliente', !repiteDireccion, 'dirección del cliente', 'repite la dirección del cliente');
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
    chequear('precio con evidencia vigente', okm, m.txt, 'monto sin consulta de precio vigente: no lo repitas (si lo dijo el cliente o un vendedor, di «ese precio»)');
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
  // 14b. (3.1.1) Compatibilidad condicionada por conocimiento aprobado (año, versión, medida, conflicto): no se afirma sin la condición.
  if (compat && lineas.some((l) => l.compatibilidad_registrada || (l.opciones || []).some((o) => o.compatibilidad_registrada))) {
    const seg = segmentos.find((s) => R.compatibilidad.test(plano(s))) || '';
    chequear('compatibilidad condicionada sin afirmar', /\?|confirm|si (?:es|tu|la tuya|su)|depende|del? (?:año|ano)|verific/i.test(seg), compat[0].trim(),
      'esa compatibilidad depende de un dato que falta (marca, modelo, año, versión, lado, posición o medida): pregúntalo, no la afirmes');
  }
  // 14d. (3.1.2, escenario G de Stryker) La variante que busca el cliente está AGOTADA y se le ofrece la otra: hay que
  //      decirlo expresamente («el centro solo aparece agotado; tengo el conjunto completo, ¿es el que buscas?»).
  const conAviso = lineas.filter((l) => l.disponibilidad);
  const preciosAviso = new Set(conAviso.flatMap((l) => [l.precio, ...(l.opciones || []).map((o) => o.precio)]).filter(Number.isInteger));
  if (conAviso.length && texto && (montos(texto).some((m) => preciosAviso.has(m.c)) || conAviso.some((l) => l.disponibilidad.startsWith('la pieza sola y el conjunto')))) {
    const noConfirmada = conAviso.every((l) => /no está confirmada para su moto/.test(l.disponibilidad));
    chequear('dice que la variante buscada está agotada', noConfirmada ? /no (?:est[aá]|es) confirmad|no (?:puedo|podemos) confirmar|no (?:es|sea) (?:para|de) tu|no (?:te|le) sirv|no (?:corresponde|aplica)/i.test(texto)
      : /agotad|no (?:hay|tengo|me queda|queda)|sin existencia|no (?:está|esta) disponible/i.test(texto), conAviso.map((l) => l.nombre).join(', '),
      'la variante que busca aparece agotada: dilo expresamente y pregunta si le sirve la otra (no la ofrezcas como si fuera la misma)');
  }
  // 14c. (3.1.1) Pieza por aclarar con varias opciones (pieza sola / conjunto, variantes): la respuesta pregunta.
  //      Visto con GPT-6 real (S4/S6): ofrecía solo el centro a RD$569.97 y callaba el completo y la pregunta.
  const porAclarar = lineas.filter((l) => l.estado === 'requiere_aclaracion' && (l.opciones || []).length >= 2);
  //      Solo si da un PRECIO de esa pieza: una respuesta de otro tema (retiro, saludo) no tiene que volver a preguntar
  //      (EX-0078 conv. 84: «te esperamos mañana» se rechazaba por un switch pendiente de turnos anteriores).
  const opcionesPrecio = new Set(porAclarar.flatMap((l) => (l.opciones || []).map((o) => o.precio)).filter(Number.isInteger));
  if (porAclarar.length && texto && montos(texto).some((m) => opcionesPrecio.has(m.c))) {
    chequear('pregunta la variante pendiente', /\?/.test(texto), porAclarar.map((l) => l.nombre || l.item_id).join(', '),
      'hay varias opciones posibles para esa pieza: menciónalas y pregunta cuál necesita, no elijas una');
  }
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
    if (/\b(?:disponible|tenemos|hay(?! que)|en existencia)\b/.test(ps) && !/agotad|no (?:tenemos|hay)/.test(ps)) for (const m of ms) {
      const deEsta = lineas.filter((l) => l.precio === m.c);
      chequear('no ofrece lo agotado o un conjunto como disponible', !deEsta.length || deEsta.some((l) => l.en_provisional !== false), m.txt, 'presenta como disponible una pieza agotada o un conjunto distinto al pedido');
    }
    if (/\btotal\b/.test(ps) && subtotales.size) {
      chequear('total del motor', ms.some((m) => subtotales.has(m.c)), ms.map((m) => m.txt).join(' '), `el total no coincide con el calculado por el motor: el correcto es RD$${[...subtotales].map((c) => (c / 100).toLocaleString('en-US', { minimumFractionDigits: c % 100 ? 2 : 0 })).join(' o RD$')} (ya incluye lo que se agregó y ya descuenta lo que se quitó)`);
    }
  }
  // 20. Cantidades: «N unidades / xN» tiene que ser una cantidad pedida o la existencia consultada.
  const cantidades = new Set([...lineas.flatMap((l) => [l.cantidad, l.existencia]), ...e('consultar_existencia').map((x) => x.datos?.existencia)].filter(Number.isFinite));
  for (const m of t.matchAll(R.cantidad)) {
    const n = Number(m[1] || m[2]);
    if (contexto.marcaMoto && plano(contexto.marcaMoto) === m[0].trim().replace(/ /g, '')) continue; // 3.2.6-A (solo canales nuevos): «X1000» es una marca, no «x 1000»
    chequear('cantidad con respaldo', !lineas.length || cantidades.has(n), m[0].trim(), 'usa una cantidad que el cliente no pidió');
  }
  return { autorizada: bloqueos.length === 0, bloqueos, comprobaciones };
}

// ── 2.9.2.3-D: controles de FLUJO (no de seguridad). Si persisten tras la regeneración, el orquestador corrige la acción. ──
export const AVISA = /\b(?:voy a|vamos a|te|le|ya) (?:pasar|paso|pasamos|pase|pedir|pido|avisar|aviso|avisamos|notific\w*|escalar|escalo|comunicar|comunico|remitir)\b[^.!?]{0,40}\b(?:equipo|encargad\w*|vendedor\w*|persona|caso|solicitud|mensaje|consulta|seguimiento|revis\w*|verifiqu\w*|confirm\w*)\b|\b(?:le|lo) paso (?:al|a una|tu)\b|\bpaso tu (?:caso|mensaje|solicitud|consulta)\b/;
const RECADO = /\b(?:dile|digale|diganle|avisale|avisele|dejale dicho|que me llame|que me escriba|que me contacte)\b/;
// 3.2.1: intenciones que siempre necesitan a una persona de la tienda.
export const ASUNTO_PERSONA = new Set(['reclamacion', 'reserva', 'pago', 'devolucion', 'garantia', 'seguimiento_compromiso', 'seguimiento_envio', 'solicitud_recibo', 'descuento', 'llamada']);
const SALUDA = /^(?:hola|buen[oa]s?(?: (?:dias?|tardes?|noches?))?|saludos|klk|que tal|dios (?:te|le) bendiga|bendiciones)\b/;
function flujo({ redaccion, interpretacion, ficha, contexto, chequear, evidencias = [] }) {
  const accion = redaccion?.accion, texto = redaccion?.respuesta || '', cliente = plano(contexto.textoCliente || '').trim();
  if (ficha.conversacion?.humano_activo || !contexto.textoCliente) return;
  const F = (nombre, ok, motivo) => chequear(nombre, ok, 'flujo', motivo);
  const intencion = interpretacion?.intencion;
  // 1. No dejar en silencio a quien saluda, pregunta o deja un recado.
  const pregunta = /\?\s*$/.test(contexto.textoCliente) || SALUDA.test(cliente);
  F('no deja sin respuesta', accion !== 'omitir' || (contexto.acuse && !/\?\s*$/.test(contexto.textoCliente)) || (!pregunta && !RECADO.test(cliente)) || (intencion === 'personal' && !RECADO.test(cliente) && !pregunta),
    RECADO.test(cliente) ? 'es un recado para una persona de la tienda: deriva con un resumen y dile al cliente que se lo pasas' : 'el cliente saluda o pregunta: no lo dejes sin respuesta');
  // 1b. 3.2.1: no callar un asunto abierto (reclamo, reserva, pago, compromiso o pedido pendiente). Un acuse («ok», «gracias»),
  // una despedida o la charla sí pueden quedar sin respuesta. Visto en examen100 (conocimiento100, EX-0129): 64, 71 y 87.
  const asuntoAbierto = ASUNTO_PERSONA.has(intencion) || (contexto.hayCasoAbierto && !['personal', 'despedida', 'saludo'].includes(intencion));
  // 3.2.3-A: una omisión con motivo verificable (un «sí» sin pregunta pendiente, un cierre natural con lo pedido ya derivado,
  // un mensaje repetido) no es callar el asunto: el caso sigue abierto con el equipo. Visto en EX-0184 (segundo «Si»).
  F('no calla un asunto abierto', accion !== 'omitir' || contexto.acuse || contexto.despedida || !!contexto.omisionMotivo || !asuntoAbierto,
    'hay un asunto abierto con el cliente (reclamo, reserva, pago, compromiso o pedido pendiente): no lo dejes sin respuesta; si lo resuelve una persona, deriva con un resumen');
  // 2. «Ok / gracias» con el caso ya en manos del equipo: no se deriva otra vez.
  const deudaDelVendedor = (ficha.compromisos || []).some((c) => c.clase === 'promesa_vendedor' && c.responsable === 'vendedor');
  F('no repite la derivación por un acuse', !(accion === 'derivar' && contexto.acuse && (contexto.intervencionAbierta || !deudaDelVendedor)), 'el cliente solo acusa recibo y su caso ya está con el equipo: responde breve (o no respondas), sin derivar otra vez');
  // 2b. Una broma o charla suelta con el caso ya pasado no es otro asunto para el vendedor.
  F('la charla no es otro aviso', !(accion === 'derivar' && contexto.hayCasoAbierto && ['personal', 'despedida'].includes(intencion) && !pregunta && !RECADO.test(cliente)), 'es charla sin pregunta ni recado y el caso ya está con el equipo: no derives (omitir)');
  // 2c. Guardar o apartar una pieza lo hace una persona.
  F('la reserva la atiende una persona', !(intencion === 'reserva' && ['responder', 'aclarar'].includes(accion) && !contexto.intervencionAbierta), 'pide que le guarden la pieza: eso lo hace una persona; deriva y dile que todavía no está apartada');
  // 3. No decir que se avisa de nuevo cuando no sale un aviso nuevo.
  F('no dice que avisa otra vez', !(texto && contexto.intervencionAbierta && contexto.avisoNuevo === false && AVISA.test(' ' + plano(texto) + ' ') && !/\bya (?:pase|pasamos|avise|avisamos|le pase|lo pase|esta con)\b/.test(plano(texto))),
    'tu caso ya fue pasado al equipo y no se manda otro aviso: di que sigue pendiente con el equipo, no que lo vas a pasar de nuevo');
  // 4. Dos fechas de la tienda sin resolver: no se elige una.
  const disputa = (ficha.contradicciones || []).some((c) => /^SIN RESOLVER — dos fechas/.test(c));
  // Un despacho REGISTRADO en el sistema resuelve la duda: manda sobre las fechas prometidas en el chat.
  const despachado = evidencias.some((x) => x.herramienta === 'consultar_estado_despacho' && x.datos?.estado === 'ok' && x.datos.despacho?.estado === 'despachado');
  if (disputa && texto && !despachado && !contexto.acuse) F('no elige una fecha en disputa', /\b(?:dos|distint\w*|cambi\w*|confirm\w*|cual|ambas|primero|luego|despues)\b/.test(plano(texto)), 'la tienda dio dos fechas y ninguna se corrigió: dilo y pide que una persona confirme cuál aplica (sin dar una como segura)');
  // 5. Dos pedidos con envío y el cliente no dijo cuál: se nombran los dos o se pregunta.
  const yaDijoCual = (ficha.envio?.varios_pedidos || []).some((p) => String(p.pedido || '').split(' ').some((w) => w.length > 3 && !['pedido', 'otro'].includes(w) && cliente.includes(w)));
  // 6. (2.9.2.4) Lo que el cliente ya dijo no se vuelve a preguntar (caso real TVS Stryker 125).
  // 3.2.3: también la moto que el catálogo no tiene (marca y modelo DICHOS por el cliente: «Haojue KA150»), y también pedir que
  // la confirme («¿me confirmas si la marca es Haojue?»). Solo cuentan las preguntas: decir la moto que ya tenemos no es preguntarla.
  const motoDada = ficha.motocicleta?.modelo || ficha.motocicleta?.modelo_dicho;
  F('no vuelve a preguntar la moto', !(motoDada && ['aclarar', 'responder', 'derivar'].includes(accion) && preguntaLaMoto(texto)),
    'el cliente ya dijo la moto (' + (ficha.motocicleta?.texto || motoDada) + '): no la vuelvas a preguntar; usa la de la ficha e investiga');
  const hayPieza = (ficha.productos_recordados || []).length > 0 || (ficha.interpretacion_motor?.piezas || 0) > 0;
  F('no pide otra foto sin necesidad', !(motoDada && hayPieza && /\botra foto\b|\bfoto (?:desde|de otro|mas clara)\b|\bangulo distinto\b/.test(plano(texto))),
    'ya tienes la moto y la pieza: investiga con eso; no pidas otra foto');
  // 6b. 3.2.3: «sí» / «ese es» sin una pregunta nuestra pendiente no confirma nada ni abre otro aviso.
  if (contexto.afirmacionSuelta) F('un «sí» suelto no abre nada', !(accion === 'derivar' || AVISA.test(' ' + plano(texto) + ' ') || /\?/.test(texto)),
    'el cliente solo dijo «sí» y no había una pregunta nuestra pendiente: no derives ni preguntes de nuevo; no respondas (o una línea breve sin datos nuevos)');
  // 6c. 3.2.3: información comercial NUEVA (acepta una pieza adaptable/parecida) con el caso ya pasado: se atiende, no se despacha
  // con «el equipo ya está avisado».
  if (contexto.novedad) F('atiende la información nueva', !(/\bya (?:esta|estan) (?:avisad\w*|al tanto|enterad\w*)\b|\bya (?:lo|la) tienen\b/.test(plano(texto)) && !/\b(?:parecid\w*|similar\w*|adapt\w*|otras? motos?|otros? modelos?|compar\w*|opcion\w*|alternativ\w*)\b/.test(plano(texto))),
    'el cliente dio información nueva (acepta una pieza parecida o adaptable): di qué encontró la búsqueda nueva (sin afirmar que sirve) y que el equipo la compara; no respondas solo que el equipo ya está avisado');
  // 6d. 3.2.5: la foto de este turno parece otra pieza que la pedida: se aclara nombrándola (no se deriva a ciegas ni se ignora).
  const fa = ficha.foto_actual;
  if (fa?.contradice_lo_pedido) F('aclara la foto', accion === 'omitir' ? false : plano(texto).split(' ').some((w) => w.length > 4 && plano(fa.parece).includes(w)),
    'la foto parece «' + fa.parece + '» y no es lo que había pedido (' + fa.ya_pedido.join(', ') + '): dilo sin asegurarlo y pregunta si es otra pieza o una de las que pidió');
  // 7. (2.9.2.4) Despedida clara: se cierra con una línea o se calla; nunca más preguntas.
  if (contexto.despedida || intencion === 'despedida') F('no interroga tras una despedida', !(accion === 'aclarar' || (texto && /\?/.test(texto)) || /\bfoto\b/.test(plano(texto))),
    'el cliente se está despidiendo: cierra con una línea amable o no respondas; sin preguntas ni pedir fotos');
  if ((ficha.envio?.varios_pedidos || []).length > 1 && !yaDijoCual && texto && ['seguimiento_envio', 'saludo'].includes(intencion)) F('no mezcla dos pedidos', /\b(?:dos|ambos|cada|otro|cual|cuales)\b/.test(plano(texto)), 'hay más de un pedido con envío: nombra cada uno con su fecha o pregunta de cuál habla');
}
