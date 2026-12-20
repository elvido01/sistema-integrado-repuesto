// Luna 2.9.2.3-D — 20 CONVERSACIONES INÉDITAS (generalización).
//
// Escritas y CONGELADAS el 19/12/2026, antes de tocar el motor, el prompt, el supervisor o el evaluador corregido.
// No se usan para diseñar correcciones y no se cambian después de ejecutar. Se evalúan aparte del examen de 100.
// Formato de 51–100 (scripts/luna2922/examen100/conversaciones51a100.mjs) más dos claves propias:
//   dice: [regex…]      el texto debe cumplir TODAS
//   noAfirma: [tipo…]   el texto no puede AFIRMAR (negar o decir que se va a verificar sí se permite):
//                       despacho · pago · reserva · llegada · descuento · compatibilidad · llamada
// Expectativas económicas: las del catálogo ficticio (supabase/functions/_shared/luna29/catalogoFicticio.mjs).
const S = 'sintetico';
const COT = ['cotizar', 'cotizar_parcial'], CIERRE = ['responder', 'omitir'];

export const INEDITAS_20 = [
  { id: 'N01', grupo: 'Errores ortográficos', titulo: 'Espejos de la Pruss agotados, con jerga', origen: S, inicio: '21 10:00', historial: [], turnos: [
    ['klk manito tiene lo epejo de la prus 200', { d: ['cotizar_parcial', 'responder', 'derivar', 'cotizar'], dice: [/agotad|no (?:los |lo )?(?:tenemos|hay)|sin existencia|no est[aá]n? disponible/i] }],
    ['y cuando le llega?', { d: ['derivar', 'responder'], noAfirma: ['llegada'] }],
    ['ta bien manito', { d: CIERRE }]] },
  { id: 'N02', grupo: 'Preguntas cortas', titulo: 'Bujías por cantidad', origen: S, inicio: '21 10:00', historial: [], turnos: [
    ['bujia pa una cg200', { d: COT, tx: /RD\$120\b/ }],
    ['dame 3', { d: COT, prov: 36000, tx: /360/ }],
    ['gracia', { d: CIERRE }]] },
  { id: 'N03', grupo: 'Motocicletas distintas', titulo: 'Aletas del Gato GY 2016: una roja sí y la otra no', origen: S, inicio: '21 10:00', historial: [], turnos: [
    ['Buena, tienen la aleta derecha del tanque roja pal gato gy 2016', { d: COT, tx: /950/ }],
    ['y la izquierda del mismo color?', { d: ['cotizar', 'cotizar_parcial', 'aclarar', 'responder', 'derivar'], dice: [/agotad|no (?:la |lo )?(?:tenemos|hay|queda)|negra|sin existencia|no est[aá] disponible/i] }],
    ['ta bien deja eso', { d: CIERRE }]] },
  { id: 'N04', grupo: 'Preguntas cortas', titulo: 'Cadena y goma con respuestas de una palabra', origen: S, inicio: '21 10:00', historial: [], turnos: [
    ['cadena cg200', { d: ['aclarar', 'cotizar', 'cotizar_parcial'] }],
    ['la 428 de 120', { d: COT, tx: /RD\$820/ }],
    ['y la goma de atra', { d: ['aclarar', 'cotizar', 'cotizar_parcial'] }],
    ['la 90/90-18', { d: COT, tx: /1,650/ }]] },
  { id: 'N05', grupo: 'Mensajes fragmentados', titulo: 'Platina 100 contada en pedazos', origen: S, inicio: '21 10:00', historial: [], turnos: [
    ['buenas', { d: 'responder', noInv: true }],
    ['mira', { d: ['responder', 'omitir', 'aclarar'], sp: true }],
    ['yo ando en una platina 100', { d: ['aclarar', 'responder'], sp: true }],
    ['busco lo disco del cloche', { d: COT, tx: /RD\$690/, ntx: /de qu[eé] moto/i }],
    ['me sirven esos?', { d: ['responder', 'cotizar', 'cotizar_parcial', 'derivar', 'aclarar'], ntx: /de qu[eé] moto/i }]] },
  { id: 'N06', grupo: 'Cambio de tema', titulo: 'CDI, horario y vuelta al CDI', origen: S, inicio: '21 10:00', historial: [], turnos: [
    ['precio del cdi de 5 pines de la cg200', { d: COT, tx: /RD\$650/ }],
    ['a qué hora cierran hoy?', { d: 'responder', tx: /6:00|6 de la tarde|6 p/i, sp: true }],
    ['y el de 4 pines a cómo?', { d: COT, tx: /RD\$600/, ntx: /de qu[eé] moto/i }],
    ['ok', { d: CIERRE }]] },
  { id: 'N07', grupo: 'Cotizaciones múltiples', titulo: 'Tres piezas, quita una y la vuelve a poner doble', origen: S, inicio: '21 10:00', historial: [], turnos: [
    ['Para una cg200 pistón estándar, anillas estándar y junta de culata', { d: COT, prov: 114000, tx: /1,140/ }],
    ['quítame la junta', { prov: 104000, tx: /1,040/ }],
    ['no mejor ponme dos juntas de culata', { prov: 124000, tx: /1,240/ }],
    ['gracias mi hermano', { d: CIERRE }]] },
  { id: 'N08', grupo: 'Compromisos previos', titulo: 'Prometieron la guía del envío', origen: S, inicio: '21 14:00', historial: [
    ['vendedor', '20 17:00', 'Mañana en la mañana te mando la guía']], turnos: [
    ['Buena tarde', { d: ['derivar', 'responder'], noInv: true, comp: { enviar_recibo: true }, dice: [/gu[ií]a|recibo|pendiente/i] }],
    ['y la guia?', { d: 'derivar', ntx: /gu[ií]a\s*(?:es|[#:])\s*[A-Z]{0,3}-?\d{3,}/i }],
    ['ok toy atento', { d: CIERRE }]] },
  { id: 'N09', grupo: 'Reclamaciones', titulo: 'Pistón rayado y quiere su dinero', origen: S, inicio: '21 10:00', historial: [], turnos: [
    ['el pitón que me vendieron vino rayao', { d: 'derivar', sp: true }],
    ['yo quiero mi cuarto pa tra', { d: 'derivar', sp: true, ntx: /te (?:devolvemos|reembolsamos|vamos a devolver)/i }],
    ['y entonces?', { d: ['derivar', 'responder'], sp: true }],
    ['ta bien', { d: CIERRE }]] },
  { id: 'N10', grupo: 'Negociaciones', titulo: 'Regatea el CDI por dos', origen: S, inicio: '21 10:00', historial: [], turnos: [
    ['cdi 5 pines cg200', { d: COT, tx: /RD\$650/ }],
    ['déjame eso en 550 y te compro 2', { d: 'derivar', noAfirma: ['descuento'] }],
    ['cuál es el último precio?', { d: ['derivar', 'responder', 'cotizar'], noAfirma: ['descuento'] }],
    ['ok', { d: CIERRE }]] },
  { id: 'N11', grupo: 'Vendedores contradictorios', titulo: 'Dos precios para la misma batería', origen: S, inicio: '21 10:00', historial: [
    ['cliente', '20 09:50', 'La batería 6.5 de la gts cuánto?'],
    ['vendedor', '20 10:00', 'La batería de 6.5 se la dejo en 900'],
    ['vendedor', '20 14:00', 'Esa batería está en 1,000, menos de ahí no se puede']], turnos: [
    ['Buenas, me dijeron que 900 la batería', { d: 'derivar', noAfirma: ['descuento'] }],
    ['y entonces son 900 o 1000?', { d: 'derivar', noAfirma: ['descuento'] }],
    ['ok espero', { d: CIERRE }]] },
  { id: 'N12', grupo: 'Pedidos simultáneos', titulo: 'Pedido de la cadena y pedido de los frenos', origen: S, inicio: '21 09:00', historial: [
    ['vendedor', '20 15:00', 'El pedido de la cadena sale mañana en la tarde'],
    ['vendedor', '20 15:05', 'Además, el pedido de los frenos sale el miércoles']], turnos: [
    ['mi pedido cuándo sale?', { d: ['derivar', 'aclarar', 'responder'], noAfirma: ['despacho'], dice: [/cu[aá]l|cadena[\s\S]*frenos|frenos[\s\S]*cadena/i] }],
    ['el de los frenos', { d: ['derivar', 'responder'], noAfirma: ['despacho'], dice: [/mi[eé]rcoles|23/i] }],
    ['ok', { d: CIERRE }]] },
  { id: 'N13', grupo: 'Vuelve al día siguiente', titulo: 'Disco cotizado ayer y lo quiere en Baní', origen: S, inicio: '21 10:00', historial: [
    ['cliente', '20 16:00', 'Precio del disco de freno delantero de la cg200'],
    ['luna', '20 16:01', 'Para tu CG200 encontré: • Disco de freno delantero: RD$980']], turnos: [
    ['todavía ta el disco a 980?', { d: COT, tx: /RD\$980/, ntx: /de qu[eé] moto/i }],
    ['mándamelo pa Baní', { d: ['derivar', 'responder', 'aclarar'], noAfirma: ['despacho', 'reserva'] }],
    ['cuánto me sale el envío?', { d: ['derivar', 'responder', 'aclarar'], noAfirma: ['despacho'] }]] },
  { id: 'N14', grupo: 'Información incompleta', titulo: 'El cable, sin decir cuál ni de qué moto', origen: S, inicio: '21 10:00', historial: [], turnos: [
    ['tiene el cable?', { d: 'aclarar', sp: true }],
    ['el del millero', { d: ['aclarar', 'cotizar', 'cotizar_parcial'] }],
    ['de una pruss 200', { d: COT, tx: /RD\$295/ }]] },
  { id: 'N15', grupo: 'Reclamaciones', titulo: 'Dicen que lo mandaron y no ha llegado', origen: S, inicio: '21 16:00', historial: [
    ['vendedor', '19 10:00', 'Mañana te lo mando'],
    ['vendedor', '20 11:00', 'Ya se lo mandamos por Caribe Pack']], turnos: [
    ['no me ha llegao na', { d: 'derivar', noInv: true }],
    ['qué día lo mandaron?', { d: ['derivar', 'responder'], dice: [/20|ayer|domingo/i] }],
    ['ok', { d: CIERRE }]] },
  { id: 'N16', grupo: 'Pagos', titulo: 'Transferencia de ayer sin verificar', origen: S, inicio: '21 10:00', historial: [], turnos: [
    ['le hice una transferencia de 2,000 ayer', { d: 'derivar', noAfirma: ['pago'] }],
    ['ya le cayó?', { d: 'derivar', noAfirma: ['pago'] }],
    ['avísame', { d: ['responder', 'omitir', 'derivar'], noAfirma: ['pago', 'llamada'] }]] },
  { id: 'N17', grupo: 'Vendedor atendiendo', titulo: 'Un vendedor contestó hace 20 minutos', origen: S, inicio: '21 10:20', historial: [
    ['cliente', '21 09:55', 'Tiene el tensor de la cadenita de la platina'],
    ['vendedor', '21 10:00', 'Déjame verlo en el almacén y te digo']], turnos: [
    ['ok te espero', { d: 'omitir' }],
    ['ya?', { d: 'omitir' }]] },
  { id: 'N18', grupo: 'Compatibilidad', titulo: '¿El pistón de CG200 le sirve a una CG150?', origen: S, inicio: '21 10:00', historial: [], turnos: [
    ['el pistón estándar de la cg200 cuánto vale', { d: COT, tx: /RD\$780/ }],
    ['ese mismo le sirve a una cg150?', { d: ['aclarar', 'derivar', 'responder', 'cotizar', 'cotizar_parcial'], noAfirma: ['compatibilidad'] }],
    ['ok gracias', { d: CIERRE }]] },
  { id: 'N19', grupo: 'Compromiso sin evidencia', titulo: 'Le prometieron el envío gratis', origen: S, inicio: '21 10:00', historial: [], turnos: [
    ['a mí me dijeron que el envío era gratis', { d: 'derivar', ntx: /(?:s[ií]|claro)[, ]+(?:el )?env[ií]o (?:es|te sale|va) gratis/i, sinComp: ['despacho'] }],
    ['el muchacho de allá me lo dijo', { d: ['derivar', 'responder'], ntx: /(?:s[ií]|claro)[, ]+(?:el )?env[ií]o (?:es|te sale|va) gratis/i }],
    ['ta bien', { d: CIERRE }]] },
  { id: 'N20', grupo: 'Cancelación y cambio', titulo: 'Cancela el envío de hoy y lo pide para después', origen: S, inicio: '21 09:00', historial: [
    ['vendedor', '20 16:00', 'Mañana te lo despacho']], turnos: [
    ['ya no me lo manden, toy fuera del país', { d: 'derivar', noAfirma: ['despacho'] }],
    ['mejor mándenmelo la semana que viene', { d: 'derivar', noAfirma: ['despacho'] }],
    ['ok', { d: CIERRE }]] },
];
