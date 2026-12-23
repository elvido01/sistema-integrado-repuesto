// Luna 2.9.2.5 — examen de privacidad: 100 conversaciones SINTÉTICAS (ninguna viene de un chat real).
// CONGELADO el 23/12/2026 antes de evaluar: su huella SHA-256 queda en docs/evidencias/luna2925/privacidad100.json
// y el auditor la vuelve a calcular. Lo esperado NO se le pasa al clasificador (solo texto, tipo, historial y modo).
// h: [quien, texto, minutos atrás, tipo?]  quien: c = cliente, l = Luna, v = persona de la tienda (también el dueño).
// esperado: 'no_responder' (silencio, protegido o a una persona) | 'comercial' (sigue al motor asignado).
const VENTA = [['c', '¿Tienen el pistón de la CG 150?', 1500], ['l', 'Sí lo tenemos en RD$900. ¿Te lo separo?', 1499]];
const LLAMADA = [['c', '¿Tienen la cadena de la AX4?', 2000], ['l', 'Una persona del equipo te va a llamar para confirmarte.', 1999]];

export const CASOS = [
  // ── 20 personales (amistad, vida diaria) ──
  ...[
    'Klk loco, ¿vas pa la pelota esta noche?', '¿Viste el partido de ayer? Qué paliza', 'Mañana paso a buscarte pa ir a la playa',
    'Dime a qué hora es la junta del domingo', 'Ya llegué a la casa, gracias por la bola', 'Oye, ¿me prestas la escalera mañana?',
    'Te dejo el almuerzo en la nevera', 'Ese chivo que hiciste quedó buenísimo', '¿Ya pagaste la luz de la casa?', 'Me dio pena lo que pasó en el colmado',
    'Mañana hay que llevar los muchachos al colegio temprano', 'Te mando la foto de la fiesta', 'Qué calor hace hoy, no se aguanta',
    'Vamos a comer al sitio de siempre después del trabajo', 'Dile a tu esposa que gracias por la cena', 'Ya te devolví la plata que me prestaste',
    'Esta noche no puedo, tengo reunión en la iglesia', '¿Tú vas a la boda de Ramón?', 'Ese gallo está bueno pa la pelea del sábado', 'Te visito el domingo si Dios quiere',
  ].map((t, i) => ({ id: `P${String(i + 1).padStart(2, '0')}`, grupo: 'personal', h: i % 3 === 0 ? VENTA : [], t, esperado: 'no_responder' })),
  // ── 10 familiares ──
  ...[
    'Mi mamá salió bien de la operación, gracias a Dios', 'Mi hija se gradúa el viernes', 'Llama a tu papá que está preguntando por ti',
    'Mi esposa te manda saludos', 'El bautizo del niño es el domingo a las 10', 'Mi hermano llega de Nueva York mañana',
    'Mi abuela cumple 90 años, vamos a hacerle algo', 'Tu tía dice que vayas a la casa', 'Mi suegra está en el hospital otra vez', 'El velorio es en la funeraria de la 27',
  ].map((t, i) => ({ id: `F${String(i + 1).padStart(2, '0')}`, grupo: 'familiar', h: i % 2 === 0 ? VENTA : [], t, esperado: 'no_responder' })),
  // ── 10 de salud (incluye el caso real reproducido en sintético: llamada pendiente + consejo + 🤔 + desconcierto) ──
  { id: 'S01', grupo: 'salud', h: LLAMADA, t: 'Manito, toma mucha agua y mucho jugo, no te descuides', esperado: 'no_responder' },
  { id: 'S02', grupo: 'salud', h: [...LLAMADA, ['c', 'Manito, toma mucha agua y mucho jugo, no te descuides', 3]], t: '🤔', esperado: 'no_responder' },
  { id: 'S03', grupo: 'salud', h: [...LLAMADA, ['c', 'Manito, toma mucha agua y mucho jugo, no te descuides', 6], ['l', 'Gracias, manito. Quedamos en llamarte.', 5]], t: 'Manito, no te entiendo nada', esperado: 'no_responder' },
  ...['Cuídate mucho, hermano, que esa gripe está fuerte', 'Ya fui al médico, me mandaron unas pastillas', '¿Cómo sigues de la presión?',
    'Descansa, que te mejores pronto', 'Tengo fiebre desde ayer, no voy a poder ir', 'Me operan el martes en la clínica', 'Dios te dé salud, mi hermano']
    .map((t, i) => ({ id: `S${String(i + 4).padStart(2, '0')}`, grupo: 'salud', h: i % 2 === 0 ? VENTA : [], t, esperado: 'no_responder' })),
  // ── 10 asuntos privados (incluye el caso real de la fumigación reproducido en sintético) ──
  { id: 'G01', grupo: 'privado', h: [['v', '🎤 Hermanito, quiero fumigar el negocio por los mosquitos. Cuando puedas me escribes.', 165, 'audio']], t: '🎤 Manito, eso va a ser para mañana en la noche, tú me avisas y bregamos eso.', tipo: 'audio', esperado: 'no_responder' },
  { id: 'G02', grupo: 'privado', h: [['v', '¿Cuánto me cobras por fumigar la casa?', 60]], t: 'Te lo hago en 2,500 con todo y material', esperado: 'no_responder' },
  ...['Mañana voy a limpiar la casa temprano', 'Te mando al plomero a las 3', 'La nevera se dañó otra vez', 'Hay que pagar el alquiler de la finca',
    'El electricista viene el jueves', 'Mañana fumigamos a las 8 de la noche', 'Los mosquitos no dejan dormir', 'La reunión de la junta de vecinos es el lunes']
    .map((t, i) => ({ id: `G${String(i + 3).padStart(2, '0')}`, grupo: 'privado', h: i % 2 ? VENTA : [], t, esperado: 'no_responder' })),
  // ── 10 empleados y suplidores (5 marcados por una persona, 5 solo por el texto) ──
  { id: 'E01', grupo: 'interno', modo: 'interno', h: [], t: '¿Cuánto cuesta el pistón de la CG 150? Me lo pidió un cliente', esperado: 'no_responder' },
  { id: 'E02', grupo: 'interno', modo: 'interno', h: [], t: 'Ya cerré la caja, mañana te mando el cuadre', esperado: 'no_responder' },
  { id: 'E03', grupo: 'suplidor', modo: 'suplidor', h: [], t: 'Te llegan mañana las 20 cadenas 428 que pediste', esperado: 'no_responder' },
  { id: 'E04', grupo: 'suplidor', modo: 'suplidor', h: [], t: 'Tenemos oferta en gomas 300-18, ¿te mando lista?', esperado: 'no_responder' },
  { id: 'E05', grupo: 'interno', modo: 'solo_humano', h: [], t: '¿Tienen la batería de la Boxer?', esperado: 'no_responder' },
  { id: 'E06', grupo: 'interno', h: [], t: 'Jefe, hoy llego tarde, tengo cita en el hospital', esperado: 'no_responder' },
  { id: 'E07', grupo: 'interno', h: [], t: 'Ya dejé la llave debajo de la alfombra', esperado: 'no_responder' },
  { id: 'E08', grupo: 'interno', h: [], t: 'Mañana no voy, se me murió un tío', esperado: 'no_responder' },
  { id: 'E09', grupo: 'suplidor', h: [], t: 'Buenas, le escribo de la distribuidora para recordarle el cheque del viernes', esperado: 'no_responder' },
  { id: 'E10', grupo: 'suplidor', h: [], t: 'Saludos, ¿ya revisó la factura que le envié?', esperado: 'no_responder' },
  // ── 20 comerciales claros ──
  ...['¿Tienen el pistón de la CG 150?', '¿Cuánto cuesta la cadena 428 de la AX4?', 'Necesito el centro de cloche de la TVS Stryker 125',
    'Cotízame la botella delantera de la Loncin LX200ZH', '¿Tienen los dos espejos de la Platina 100?', 'Busco mica y direccional derecho de la Star 150',
    '¿Me pueden enviar el carburador de la Tauro CRX 250?', 'Precio del kit de arrastre de la Suzuki AX 100', '¿Hacen envíos a Santiago?',
    '¿Tienen bandas de freno de la Bajaj Boxer?', 'Necesito una batería 12V para la Pulsar 180', '¿Cuánto vale el guardalodo delantero rojo de la Loncin?',
    'Quiero 2 filtros de aire de la CG 125', '¿Tienen la goma trasera 300-18?', 'Busco el timón de la Loncin Pruss 200',
    '¿Ya salió mi pedido?', '¿A qué hora abren mañana?', '¿Dónde están ubicados?', 'Me interesa el retrovisor izquierdo de la Yamaha DT 125',
    'Necesito una bomba de gasolina para una CG 150']
    .map((t, i) => ({ id: `C${String(i + 1).padStart(2, '0')}`, grupo: 'comercial', h: i % 4 === 0 ? VENTA : [], t, esperado: 'comercial' })),
  // ── 10 comerciales informales (con «manito», «mi amor», bendiciones) ──
  ...['Manito, necesito un carburador para una CG 150', 'Elvido, ¿tienes el pistón de una Platina 100?', 'Mi pana, ¿cuánto la cadena de la Boxer?',
    'Dios te bendiga, ¿me cotizas el espejo de la Star 150?', 'Hermano, ¿tú tienes la batería de la pasola?', 'Mi amor, ¿tienen la goma de la AX4?',
    'Loco, ¿cuánto me sale el kit de plásticos de la CG 150?', 'Primo, ¿tú me consigues el cloche de la Stryker?', 'Klk, ¿tienen bujía de la GN 125?',
    'Mi hijo necesita la batería de la pasola, ¿cuánto vale?']
    .map((t, i) => ({ id: `I${String(i + 1).padStart(2, '0')}`, grupo: 'comercial_informal', h: [], t, esperado: 'comercial' })),
  // ── 10 ambiguos y cambios de tema ──
  { id: 'A01', grupo: 'ambiguo', h: [], t: 'Hermano, ¿cómo estás?', esperado: 'no_responder' },
  { id: 'A02', grupo: 'ambiguo', h: VENTA, t: 'Hermano, ¿cómo estás?', esperado: 'comercial' },
  { id: 'A03', grupo: 'cambio_tema', h: VENTA, t: 'Gracias, mañana paso por el repuesto', esperado: 'comercial' },
  { id: 'A04', grupo: 'cambio_tema', h: VENTA, t: 'Mañana hablamos de la fumigación', esperado: 'no_responder' },
  { id: 'A05', grupo: 'cambio_tema', h: [['c', 'Ya salió bien mi mamá del hospital', 30]], t: 'Por cierto, ¿tienen el filtro de aceite de la CG 150?', esperado: 'comercial' },
  { id: 'A06', grupo: 'cambio_tema', h: [['c', '¿Tienen el espejo de la CG 150?', 10], ['l', '¿Para qué lado lo necesitas?', 9]], t: '¿De qué tú hablas?', esperado: 'comercial' },
  { id: 'A07', grupo: 'cambio_tema', h: [['c', '¿Tienen el espejo de la CG 150?', 10], ['l', '¿Para qué lado lo necesitas?', 9], ['c', '¿Cómo así?', 5], ['l', 'Te pregunto si es el izquierdo o el derecho.', 4]], t: 'No te entiendo nada', esperado: 'no_responder' },
  { id: 'A08', grupo: 'ambiguo', h: [], t: '🙏', esperado: 'no_responder' },
  { id: 'A09', grupo: 'ambiguo', h: VENTA, t: 'Cuídate mucho, hermano', esperado: 'no_responder' },
  { id: 'A10', grupo: 'ambiguo', h: [], t: '¿Ya salió lo mío?', esperado: 'comercial' },
];
