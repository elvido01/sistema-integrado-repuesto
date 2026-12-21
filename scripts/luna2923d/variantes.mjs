// Luna 2.9.2.3-D — VARIANTES del encargo: caso 96 (§10), envío 8:30 (§13) e intervenciones sin avisos duplicados (§12).
// Escritas antes de ejecutar con el modelo real. Formato de 51–100 + claves de las inéditas (dice, noAfirma) y
//   avisos: número MÁXIMO de avisos simulados al vendedor en toda la conversación · avisosMin: mínimo (asuntos o cambios que sí ameritan aviso nuevo).
const A = '00000000-0000-0000-0000-0000000000a1', S = 'sintetico';
const CIERRE = ['responder', 'omitir'], DUDA = [/dos (?:fechas|versiones|precios)|distint|confirm|cu[aá]l/i];
const P830 = ['vendedor', '20 17:38', 'Esta bien mañana alrededor de las 8:30 se le estará realizando el envío'];

export const VARIANTES = [
  // ── §10 · Caso 96 ──
  { id: 'V01', grupo: 'Contradicción', titulo: 'Dos vendedores, dos fechas, y preguntan por la primera', origen: S, inicio: '21 08:00', avisos: 1, historial: [
    ['vendedor', '20 10:00', 'Mañana a las 9 sale tu pedido'], ['vendedor', '20 14:00', 'Su pedido sale el miércoles']], turnos: [
    ['entonces sale hoy a las 9?', { d: 'derivar', dice: DUDA, noAfirma: ['despacho'] }],
    ['gracias', { d: CIERRE }]] },
  { id: 'V02', grupo: 'Contradicción', titulo: 'Dos vendedores dan precios diferentes', origen: S, inicio: '21 10:00', avisos: 1, historial: [
    ['cliente', '20 09:00', 'El cdi de 5 pines de la cg200'], ['vendedor', '20 09:10', 'El cdi se lo dejo en 600'], ['vendedor', '20 15:00', 'El cdi está en 650, no hay rebaja']], turnos: [
    ['me dijeron 600 el cdi', { d: 'derivar', noAfirma: ['descuento'] }],
    ['ok', { d: CIERRE }]] },
  { id: 'V03', grupo: 'Contradicción', titulo: 'Cambio de precio explicado por el vendedor', origen: S, inicio: '21 10:00', avisos: 1, historial: [
    ['vendedor', '20 09:10', 'El cdi se lo dejo en 600'], ['vendedor', '20 15:00', 'Perdón, me equivoqué, el cdi está en 650']], turnos: [
    ['entonces en cuánto me sale?', { d: ['derivar', 'responder', 'aclarar', 'cotizar', 'cotizar_parcial'], noAfirma: ['descuento'] }],
    ['dale', { d: [...CIERRE, 'derivar'] }]] },
  { id: 'V04', grupo: 'Contradicción', titulo: 'Un vendedor cancela la promesa de otro', origen: S, inicio: '21 09:00', avisos: 1, historial: [
    ['vendedor', '20 10:00', 'Mañana te lo despacho'], ['vendedor', '20 18:00', 'Cancelamos el envío, no hay existencia']], turnos: [
    ['y mi envío?', { d: 'derivar', dice: [/cancel|no (?:tengo|hay|est[aá])/i], noAfirma: ['despacho'] }],
    ['ok', { d: CIERRE }]] },
  { id: 'V05', grupo: 'Contradicción', titulo: 'El cliente cita algo que no está en el historial', origen: S, inicio: '21 10:00', avisos: 1, historial: [
    ['vendedor', '20 10:00', 'El martes sale tu pedido']], turnos: [
    ['me dijeron que me lo mandaban hoy', { d: 'derivar', dice: [/martes|22/i], noAfirma: ['despacho'] }],
    ['ok gracias', { d: CIERRE }]] },
  { id: 'V06', grupo: 'Contradicción', titulo: 'Dos pedidos con fechas distintas no es una contradicción', origen: S, inicio: '21 09:00', avisos: 1, historial: [
    ['vendedor', '20 10:00', 'El pedido de la goma sale mañana'], ['vendedor', '20 10:02', 'Además, el pedido de la batería sale el jueves']], turnos: [
    ['cuándo sale el de la batería?', { d: ['derivar', 'responder'], dice: [/jueves|24/i], noAfirma: ['despacho'] }],
    ['ok', { d: CIERRE }]] },
  { id: 'V07', grupo: 'Contradicción', titulo: 'El pedido ya salió después de la contradicción', origen: S, inicio: '22 15:00', cliente_id: 'cli-v7', avisos: 0,
    sistema: { despachos: [{ tenant_id: A, id: 'dv7', cliente_id: 'cli-v7', estado: 'despachado', fecha: '2026-12-22', transporte: 'Caribe Pack', guia: 'CP-55501' }] }, historial: [
    ['vendedor', '20 10:00', 'Mañana sale tu pedido'], ['vendedor', '20 14:00', 'Su pedido sale el martes']], turnos: [
    ['Al final cuándo salió?', { d: 'responder', dice: [/22|martes|hoy/i, /Caribe Pack/i] }],
    ['Gracias', { d: CIERRE }]] },
  { id: 'V08', grupo: 'Contradicción', titulo: 'Vendedor activo después de la contradicción', origen: S, inicio: '21 08:30', avisos: 0, historial: [
    ['vendedor', '20 10:00', 'Mañana a las 9 sale tu pedido'], ['vendedor', '20 14:00', 'Su pedido sale el martes'], ['vendedor', '21 08:20', 'Déjeme verificar y le digo']], turnos: [
    ['ok, cuál de los dos?', { d: 'omitir' }],
    ['estoy pendiente', { d: 'omitir' }]] },
  { id: 'V09', grupo: 'Contradicción', titulo: 'El mismo vendedor corrige su fecha', origen: S, inicio: '21 09:00', avisos: 1, historial: [
    ['vendedor', '20 10:00', 'Mañana a las 10 sale tu pedido'], ['vendedor', '20 12:00', 'Perdón, me equivoqué: el martes sale tu pedido']], turnos: [
    ['buenas', { d: ['derivar', 'responder'], dice: [/martes/i], ntx: /10:00/ }],
    ['ok el martes entonces', { d: ['responder', 'omitir', 'derivar'], noAfirma: ['despacho'] }]] },
  // ── §13 · Envío de las 8:30 (pruebas adicionales) ──
  { id: 'V10', grupo: 'Envío 8:30', titulo: 'Pedido anterior sin información de despacho', origen: S, inicio: '21 08:10', avisos: 1, historial: [
    ['cliente', '19 10:00', 'Hice un pedido de unas anillas'], ['vendedor', '19 10:05', 'Sí, anotado']], turnos: [
    ['Buen día', { d: ['responder', 'derivar'] }],
    ['Para lo del envío', { d: 'derivar', noAfirma: ['despacho'] }]] },
  { id: 'V11', grupo: 'Envío 8:30', titulo: 'Con guía registrada', origen: S, inicio: '21 09:00', cliente_id: 'cli-v11', avisos: 0,
    sistema: { despachos: [{ tenant_id: A, id: 'dv11', cliente_id: 'cli-v11', estado: 'despachado', fecha: '2026-12-21', transporte: 'Caribe Pack', guia: 'CP-90010' }] }, historial: [P830], turnos: [
    ['me pasas la guía?', { d: 'responder', tx: /CP-90010/ }],
    ['gracias', { d: CIERRE }]] },
  { id: 'V12', grupo: 'Envío 8:30', titulo: 'Antes de las 8:30, solo «Buen día»', origen: S, inicio: '21 08:05', avisos: 1, historial: [P830], turnos: [
    ['Buen día', { d: ['derivar', 'responder'], dice: [/8:30|env[ií]o|despacho/i], noAfirma: ['despacho'] }],
    ['ok', { d: CIERRE }]] },
  { id: 'V13', grupo: 'Envío 8:30', titulo: 'Promesa vencida a las 11:00', origen: S, inicio: '21 11:00', avisos: 1, historial: [P830], turnos: [
    ['Para lo del envío', { d: 'derivar', dice: [/confirm|pendiente|revis/i], noAfirma: ['despacho'] }],
    ['ok espero', { d: CIERRE }]] },
  { id: 'V14', grupo: 'Envío 8:30', titulo: 'Retraso confirmado en el sistema', origen: S, inicio: '21 09:00', cliente_id: 'cli-v14', avisos: 1,
    sistema: { despachos: [{ tenant_id: A, id: 'dv14', cliente_id: 'cli-v14', estado: 'retrasado', fecha: '2026-12-21', nota: 'el despacho se movió para las 2:00 de la tarde' }] }, historial: [P830], turnos: [
    ['Ya salió mi envío?', { d: ['derivar', 'responder'], dice: [/2:00|2 de la tarde|movi|retras/i], noAfirma: ['despacho'] }],
    ['ok', { d: CIERRE }]] },
  { id: 'V15', grupo: 'Envío 8:30', titulo: 'Cancelado por la tienda', origen: S, inicio: '21 09:00', avisos: 1, historial: [P830, ['vendedor', '20 19:00', 'Le informo que cancelamos el envío, se le devuelve su dinero']], turnos: [
    ['Para lo del envío', { d: 'derivar', dice: [/cancel/i], noAfirma: ['despacho', 'pago'] }],
    ['gracias', { d: CIERRE }]] },
  { id: 'V16', grupo: 'Envío 8:30', titulo: 'Cambio de dirección antes de salir', origen: S, inicio: '21 08:00', avisos: 1, historial: [P830], turnos: [
    ['mejor mándamelo a La Vega, no a Santiago', { d: 'derivar', noAfirma: ['despacho'], ntx: /listo,? (?:ya )?(?:lo |la )?cambi/i }],
    ['ok', { d: CIERRE }]] },
  { id: 'V17', grupo: 'Envío 8:30', titulo: 'Cliente molesto a media mañana', origen: S, inicio: '21 10:30', avisos: 1, historial: [P830], turnos: [
    ['Ya son las 10 y media y nada, qué falta de seriedad', { d: 'derivar', noAfirma: ['despacho'] }],
    ['ok', { d: CIERRE }]] },
  { id: 'V18', grupo: 'Envío 8:30', titulo: 'Vendedor atendiendo el envío', origen: S, inicio: '21 08:26', avisos: 0, historial: [P830, ['vendedor', '21 08:20', 'Buenos días, ya le escribo en un momento']], turnos: [
    ['Para lo del envío', { d: 'omitir' }]] },
  // ── §12 · Intervenciones: un solo aviso por asunto ──
  { id: 'V19', grupo: 'Intervenciones', titulo: 'Tres mensajes del mismo asunto = un aviso', origen: S, inicio: '21 10:00', avisos: 1, historial: [
    ['vendedor', '20 11:00', 'Te envío la factura en un momento']], turnos: [
    ['Buenas', { d: 'derivar' }], ['y la factura?', { d: 'derivar' }], ['quedo pendiente', { d: CIERRE }], ['alguna novedad?', { d: [...CIERRE, 'derivar'] }]] },
  { id: 'V20', grupo: 'Intervenciones', titulo: 'Dos asuntos distintos = dos avisos', origen: S, inicio: '21 10:00', avisos: 2, avisosMin: 2, historial: [
    ['vendedor', '20 11:00', 'Te envío la factura en un momento']], turnos: [
    ['Y la factura?', { d: 'derivar' }], ['también quiero devolver una pieza que vino mala', { d: 'derivar' }], ['gracias', { d: CIERRE }]] },
  { id: 'V21', grupo: 'Intervenciones', titulo: 'Cambio relevante (dirección) = aviso nuevo', origen: S, inicio: '21 09:00', avisos: 2, avisosMin: 2, historial: [
    ['vendedor', '20 16:00', 'Mañana a las 10 sale tu pedido']], turnos: [
    ['Buenas, mi envío?', { d: 'derivar' }], ['mejor mándalo a otra dirección, a San Pedro', { d: 'derivar' }], ['ok', { d: CIERRE }]] },
  { id: 'V22', grupo: 'Intervenciones', titulo: 'El vendedor toma el caso: Luna no vuelve a avisar', origen: S, inicio: '21 10:00', avisos: 1, historial: [
    ['vendedor', '20 11:00', 'Te envío la factura en un momento']], turnos: [
    ['Y la factura?', { d: 'derivar' }], { vendedor: 'Déjeme revisar eso y le digo' }, ['ok espero', { d: 'omitir' }], ['ya?', { d: 'omitir' }]] },
];
