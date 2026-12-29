// Luna 2.9.2.3-D — ESTADO PERSISTENTE DE LAS INTERVENCIONES (derivaciones a una persona). SIMULACIÓN: no avisa a nadie.
//
// Separa dos cosas que antes eran una:
//   · la DECISIÓN conversacional «derivar» (puede repetirse: el cliente vuelve a preguntar y Luna le recuerda que ya está con el equipo);
//   · el AVISO al vendedor (una notificación por intervención). Ese no se repite nunca para el mismo asunto abierto.
// Un aviso nuevo solo sale por: asunto distinto, caso cerrado que se reabre, cambio relevante (dirección, fecha, cancelación),
// compromiso que venció desde el último aviso, urgencia mayor u otro pedido.
// Cada aviso lleva un id de idempotencia (empresa|conversación|asunto|evento): repetir el turno, reintentarlo, correrlo en
// otra instancia o en paralelo produce el MISMO id; la base (luna_lab.avisos, índice único) se queda con uno solo.
//
// Estados: SIN_DERIVACION · DERIVACION_SOLICITADA · PENDIENTE_DE_VENDEDOR · VENDEDOR_ATENDIENDO · ESPERANDO_CONFIRMACION ·
//          RESUELTA · REABIERTA · CANCELADA

import { plano } from './tiempo.mjs';

export const ESTADOS_INTERVENCION = ['SIN_DERIVACION', 'DERIVACION_SOLICITADA', 'PENDIENTE_DE_VENDEDOR', 'VENDEDOR_ATENDIENDO', 'ESPERANDO_CONFIRMACION', 'RESUELTA', 'REABIERTA', 'CANCELADA'];
const ABIERTA = new Set(['DERIVACION_SOLICITADA', 'PENDIENTE_DE_VENDEDOR', 'VENDEDOR_ATENDIENDO', 'ESPERANDO_CONFIRMACION', 'REABIERTA']);
export const abierta = (i) => !!i && ABIERTA.has(i.estado);

/** «Ok», «gracias», «quedo pendiente», «¿alguna novedad?»: no trae nada nuevo. */
export const ACUSE = /^(?:ok(?:ey|is)?|okk+|dale|perfecto|bien|esta bien|ta bien|listo|gracias|muchas gracias|graci|mil gracias|todo bien|excelente|bendiciones|de acuerdo|entendido|va|vale|claro|espero|ok espero|quedo (?:atento|pendiente)|estare atento|toy atento|estoy pendiente|alguna novedad|y entonces|nada aun|aun nada|todavia nada)(?: (?:espero|aguardo|quedo (?:atento|pendiente)|estare atento|estoy pendiente|gracias|entonces|bien|hermano|manito|mi hermano|amigo|jefe|a la orden|toy atento))*[ .!?👍🙏]*$/;
// 3.2.5 (P01, EX-0190): un 👍 solo quedaba en texto vacío y no contaba como acuse: Luna quería callar bien y se le exigía contestar.
export const esAcuse = (texto) => /^[👍🙏👌✅\ufe0f\s\u{1F3FB}-\u{1F3FF}]+$/u.test(String(texto || '').trim()) || ACUSE.test(plano(texto).replace(/[^a-z ?!.👍🙏]/g, ' ').replace(/\s+/g, ' ').trim());

const POR_TIPO = { despacho: 'envio', enviar_recibo: 'recibo', enviar_factura: 'factura', enviar_cotizacion: 'cotizacion', consultar_suplidor: 'averiguar', averiguar: 'averiguar',
  avisar_llegada: 'llegada', llamar: 'llamada', reserva: 'reserva', pieza_pendiente: 'pieza_pendiente' };
const POR_INTENCION = { seguimiento_envio: 'envio', cambio_direccion: 'envio', solicitud_recibo: 'recibo', pago: 'pago', reserva: 'reserva', devolucion: 'reclamo', reclamacion: 'reclamo', garantia: 'reclamo',
  llamada: 'llamada', descuento: 'precio', administrativo: 'administrativo', personal: 'recado', retiro: 'retiro', producto: 'producto', otro: 'producto',
  // 3.2.2: una foto o un audio de la pieza son la MISMA solicitud de producto (caso 98d93: 2 intervenciones, «producto» y «foto»).
  foto: 'producto', audio: 'producto', imagen: 'producto' };
const PALABRAS = { envio: /envi|despach|sale|salio|pedido|paquete|llega/, recibo: /recibo|guia|comprobante|conduce/, factura: /factura/, cotizacion: /cotiz|presupuesto/, averiguar: /averigu|consigu|suplidor/,
  llegada: /lleg/, llamada: /llam/, reserva: /guard|apart|reserv|separ/, pago: /pag|transfer|deposit|baucher|comprobante/, reclamo: /mal|dan|rayad|defect|devol|garant|reclam/, precio: /precio|descuento|rebaja|dej/ };

/** Asunto del turno: el compromiso del que habla, o el que dicta la intención. */
export function asuntoDe({ intencion, texto, compromisos = [], casos = [] }) {
  const t = plano(texto);
  const abiertos = compromisos.filter((c) => c.clase === 'promesa_vendedor' || c.clase === 'solicitud_cliente');
  const mencionado = abiertos.find((c) => PALABRAS[POR_TIPO[c.tipo]]?.test(t));
  // La etiqueta del modelo es orientativa: «¿y la factura?» puede venir como recibo, administrativo o envío. Manda lo que el
  // cliente NOMBRA; si no nombra nada y ya hay un caso abierto, sigue siendo ese caso (si no, saldría un aviso repetido).
  if (['solicitud_recibo', 'administrativo', 'seguimiento_envio', 'llamada'].includes(intencion) && !PALABRAS[POR_INTENCION[intencion]]?.test(t)) {
    if (mencionado) return { asunto: POR_TIPO[mencionado.tipo], objeto: mencionado.objeto || null };
    const nombrado = casos.filter((c) => abierta(c) && PALABRAS[c.asunto]?.test(t)).at(-1);
    const unico = nombrado || (abiertos.some((c) => POR_TIPO[c.tipo] === POR_INTENCION[intencion]) ? null : casos.filter(abierta).at(-1));
    if (unico && (nombrado || t.trim().split(/\s+/).length <= 5)) return { asunto: unico.asunto, objeto: unico.objeto };
  }
  if (POR_INTENCION[intencion] && !['producto', 'otro'].includes(intencion)) {
    // «¿y la factura?» con intención genérica de seguimiento: manda el compromiso mencionado.
    return { asunto: POR_INTENCION[intencion], objeto: abiertos.find((c) => POR_TIPO[c.tipo] === POR_INTENCION[intencion])?.objeto || null };
  }
  if (mencionado) return { asunto: POR_TIPO[mencionado.tipo], objeto: mencionado.objeto || null };
  if (['saludo', 'seguimiento_compromiso', 'despedida'].includes(intencion) && abiertos.length) return { asunto: POR_TIPO[abiertos[0].tipo] || 'compromiso', objeto: abiertos[0].objeto || null, cubre: abiertos.map((c) => POR_TIPO[c.tipo] || c.tipo) };
  const ultimo = casos.filter(abierta).at(-1);
  if (ultimo && ['saludo', 'seguimiento_compromiso', 'despedida', 'otro'].includes(intencion)) return { asunto: ultimo.asunto, objeto: ultimo.objeto };
  return { asunto: POR_INTENCION[intencion] || intencion || 'otro', objeto: null };
}

const hash = (texto) => { let a = 0x811c9dc5; for (let i = 0; i < texto.length; i++) a = Math.imul(a ^ texto.charCodeAt(i), 16777619) >>> 0; return a.toString(36); };
const claveDe = (asunto, objeto) => asunto + (objeto ? ':' + plano(objeto).replace(/[^a-z0-9]+/g, '-') : '');

/** Cambios relevantes que justifican un aviso NUEVO aunque el asunto ya esté abierto. */
function cambioRelevante(caso, { intencion, texto, compromisos, ahora }) {
  const t = plano(texto);
  if (intencion === 'cambio_direccion' && !caso.eventos.includes('cambio_direccion')) return 'cambio_direccion';
  if (/\b(?:cancel\w*|ya no (?:lo |la )?(?:quiero|necesito|envien|manden|mandes))\b/.test(t) && !caso.eventos.includes('cancelacion')) return 'cancelacion';
  if (/\b(?:mejor|cambi\w*) (?:para|el|la|otro dia|la semana)|\bla semana que viene\b|\bpara el (?:lunes|martes|miercoles|jueves|viernes|sabado)\b/.test(t) && !caso.eventos.includes('cambio_fecha')) return 'cambio_fecha';
  if ((compromisos || []).some((c) => POR_TIPO[c.tipo] === caso.asunto && c.estado === 'vencido') && !caso.eventos.includes('vencido') && caso.creado_en && !caso.vencido_al_crear) return 'vencido';
  if (/\burgent\w*|\bya (?:son las|van)\b|\bfalta de (?:seriedad|respeto)\b|\bmal servicio\b|\bno (?:sirven|cumplen)\b/.test(t) && !caso.eventos.includes('urgencia')) return 'urgencia';
  void ahora;
  return null;
}

/**
 * Decide el aviso de este turno. NO avisa: devuelve lo que avisaría (la simulación lo registra).
 * casos: lista persistida (estado.intervenciones). Devuelve { casos, intervencion, aviso|null, repetida }.
 */
// 3.2.3: `novedad` = información comercial NUEVA en un asunto ya derivado (p. ej. el cliente acepta una pieza adaptable y hay
// candidatos por revisar). No abre otra intervención: se agrega a la misma (datos + historial) y deja UN aviso de actualización
// (id fijo por novedad: repetir el turno no lo duplica). Si un vendedor ya lo está atendiendo, solo se actualizan los datos.
export function decidirIntervencion({ casos = [], accion, intencion, texto, compromisos = [], ahora, tenant, conversacion, mensajeId, resumen, historial = [], novedad = null }) {
  const lista = structuredClone(casos);
  // 1. Lo que pasó desde el último turno: un vendedor escribió → lo está atendiendo; compromiso cumplido/cancelado → resuelta.
  for (const c of lista.filter(abierta)) {
    const persona = historial.filter((h) => h.quien === 'vendedor' && h.cuando > (c.actualizado_en || c.creado_en)).at(-1);
    if (persona) mover(c, /\b(?:listo|resuelto|ya (?:se|lo|la|te|le) \w+|ahi (?:le|te) va)\b/.test(plano(persona.texto)) ? 'RESUELTA' : /\b(?:manana|hoy|luego|despues|ahorita|en un rato|te (?:aviso|llamo|confirmo))\b/.test(plano(persona.texto)) ? 'ESPERANDO_CONFIRMACION' : 'VENDEDOR_ATENDIENDO', persona.cuando, 'mensaje de un vendedor');
    const relacionados = compromisos.filter((k) => POR_TIPO[k.tipo] === c.asunto);
    if (relacionados.length && relacionados.every((k) => k.estado === 'cumplido')) mover(c, 'RESUELTA', ahora, 'compromiso cumplido');
    if (relacionados.length && relacionados.every((k) => k.estado === 'cancelado')) mover(c, 'CANCELADA', ahora, 'compromiso cancelado');
  }
  if (accion !== 'derivar') return { casos: lista, intervencion: null, aviso: null, repetida: false };
  const { asunto, objeto, cubre } = asuntoDe({ intencion, texto, compromisos, casos: lista });
  const clave = claveDe(asunto, objeto);
  let caso = lista.find((c) => c.clave === clave) || (cubre ? lista.find((c) => abierta(c) && c.cubre?.includes(asunto)) : null);
  let evento = null, nuevo = false;
  if (!caso) {
    nuevo = true;
    caso = { id: 'int-' + hash(`${tenant}|${conversacion}|${clave}`), clave, asunto, objeto, cubre: cubre || [asunto], estado: 'DERIVACION_SOLICITADA', motivo: resumen ? String(resumen).slice(0, 200) : intencion,
      creado_en: ahora, actualizado_en: ahora, responsable: null, eventos: ['inicio'], avisos: [], evidencia: mensajeId || null, vencido_al_crear: compromisos.some((k) => POR_TIPO[k.tipo] === asunto && k.estado === 'vencido'), historial: [] };
    lista.push(caso);
    evento = 'inicio';
  } else if (['RESUELTA', 'CANCELADA'].includes(caso.estado)) {
    evento = 'reapertura-' + (caso.avisos.length + 1);
    mover(caso, 'REABIERTA', ahora, 'el cliente vuelve con el mismo asunto');
  } else if (!esAcuse(texto)) {
    evento = cambioRelevante(caso, { intencion, texto, compromisos, ahora });
  }
  let actualizada = false;
  if (novedad?.clave && !nuevo) {
    const ya = (caso.novedades || []).includes(novedad.clave);
    caso.datos = { ...(caso.datos || {}), ...(novedad.datos || {}) };
    if (!ya) {
      caso.novedades = [...(caso.novedades || []), novedad.clave];
      caso.historial.push({ de: caso.estado, a: caso.estado, en: ahora, motivo: 'información nueva: ' + novedad.clave });
      actualizada = true;
      // 3.2.3-A: `silenciosa` = se guarda en el caso (datos + historial) sin avisar otra vez (p. ej. el cliente cambió lo que acepta
      // antes de que el vendedor tenga candidatos que revisar: lo verá al abrir el caso).
      if (!evento && !novedad.silenciosa && !['VENDEDOR_ATENDIENDO', 'ESPERANDO_CONFIRMACION'].includes(caso.estado)) evento = 'actualizacion-' + novedad.clave;
    }
  } else if (novedad?.datos && nuevo) caso.datos = { ...novedad.datos };
  let aviso = null;
  if (evento) {
    const id = 'aviso-' + hash(`${tenant}|${conversacion}|${clave}|${evento}`);
    if (!caso.avisos.some((a) => a.id === id)) {
      aviso = { id, intervencion: caso.id, evento, asunto, en: ahora, mensaje_id: mensajeId || null, resumen: resumen ? String(resumen).slice(0, 300) : null,
        ...(evento.startsWith('actualizacion-') ? { actualizacion: novedad.clave, datos: novedad.datos || null } : evento === 'inicio' && novedad?.datos ? { datos: novedad.datos } : {}) };
      caso.avisos.push({ id, evento, en: ahora, mensaje_id: mensajeId || null });
      if (evento !== 'inicio') caso.eventos.push(evento.startsWith('actualizacion-') ? 'actualizacion' : evento.replace(/-\d+$/, ''));
      if (caso.estado === 'DERIVACION_SOLICITADA' || caso.estado === 'REABIERTA') mover(caso, 'PENDIENTE_DE_VENDEDOR', ahora, 'aviso registrado (simulado)');
    }
  }
  caso.actualizado_en = Math.max(caso.actualizado_en || 0, ahora);
  return { casos: lista, intervencion: { id: caso.id, clave, asunto, estado: caso.estado, nueva: nuevo, actualizada, datos: caso.datos || null }, aviso, repetida: !aviso };
}

function mover(c, a, en, motivo) { if (c.estado === a) return; c.historial.push({ de: c.estado, a, en, motivo }); c.estado = a; c.actualizado_en = en; }

/** Lo que ve el agente (sin datos personales): casos abiertos y recientes. */
export function casosParaFicha(casos = [], ahora) {
  return casos.filter((c) => abierta(c) || ahora - (c.actualizado_en || 0) < 3 * 86400000).slice(-4)
    .map((c) => ({ asunto: c.asunto, objeto: c.objeto, estado: c.estado, abierta: abierta(c), avisado: c.avisos.length > 0, hace_horas: Math.round((ahora - c.creado_en) / 360000) / 10 }));
}
