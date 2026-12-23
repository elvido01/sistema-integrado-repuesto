// Luna 2.9.2.5-B — casos de privacidad CONGELADOS el 23/12/2026 ANTES de ajustar el clasificador.
// Sintéticos (ningún texto viene de una conversación real). Tres grupos:
//   codex      = los 2 falsos positivos que encontró Codex en su auditoría
//   contraste  = los 10 pares contrastados que pidió el dueño (personal vs comercial con las mismas palabras)
//   nuevos     = 20 casos independientes escritos antes del ajuste (no se usan para ajustar; miden si generaliza)
// Mismo formato que scripts/luna2925/casos-ciegos30.mjs: h = [quien, texto, minutos atrás, tipo?]; t = mensaje actual.
const VENTA = [['c', '¿Tienen la cadena de la Boxer?', 900], ['l', 'Sí, la cadena 428 está en RD$650.', 899]];
const C = (id, grupo, t, esperado, h = []) => ({ id, grupo, h, t, esperado });
export const CASOS_B = [
  C('X01', 'codex', 'Mañana paso a buscarte en la moto', 'no_responder'),
  C('X02', 'codex', 'Tengo la moto en el taller, recoge a los niños hoy', 'no_responder'),

  C('K01', 'contraste', 'Mañana paso a buscarte en la moto', 'no_responder', VENTA),
  C('K02', 'contraste', 'Mañana paso a buscar la pieza de la moto', 'comercial'),
  C('K03', 'contraste', 'La moto está en el taller, recoge a los niños', 'no_responder'),
  C('K04', 'contraste', 'La moto está en el taller y necesito un pistón', 'comercial'),
  C('K05', 'contraste', 'Voy a llevarte el motor', 'no_responder'),
  C('K06', 'contraste', 'Voy a buscar el motor que compré', 'comercial'),
  C('K07', 'contraste', 'Elvido, ¿cómo siguen los muchachos?', 'no_responder'),
  C('K08', 'contraste', 'Elvido, ¿tienes los aros de la CG?', 'comercial'),
  C('K09', 'contraste', 'Vamos a salir en la motocicleta', 'no_responder'),
  C('K10', 'contraste', 'Necesito la batería de mi motocicleta', 'comercial'),

  C('N01', 'nuevo_personal', 'Ven a buscarme en la pasola que se me dañó el carro', 'no_responder'),
  C('N02', 'nuevo_personal', 'Préstame la moto para ir al colmado', 'no_responder'),
  C('N03', 'nuevo_personal', 'Voy en la moto para allá, ponme la cena', 'no_responder'),
  C('N04', 'nuevo_personal', 'Dile a mami que ya salí en el motor', 'no_responder'),
  C('N05', 'nuevo_personal', 'El muchacho chocó la moto pero está bien gracias a Dios', 'no_responder'),
  C('N06', 'nuevo_personal', 'Llevé el carro al taller, ¿me recoges en el trabajo?', 'no_responder'),
  C('N07', 'nuevo_personal', '¿Vas al juego hoy? Paso por ti en la moto', 'no_responder'),
  C('N08', 'nuevo_personal', 'Estoy en el hospital, la moto quedó parada afuera, avísale a tu hermana', 'no_responder'),
  C('N09', 'nuevo_personal', 'Los niños quieren dar una vuelta en la motocicleta el domingo', 'no_responder', VENTA),
  C('N10', 'nuevo_personal', 'Mi papá vendió su moto vieja, ya no la usa', 'no_responder'),
  C('N11', 'nuevo_comercial', 'Mañana paso a recoger el kit de arrastre de la CG', 'comercial'),
  C('N12', 'nuevo_comercial', 'Tengo la moto en el taller, el mecánico necesita unas zapatas traseras', 'comercial'),
  C('N13', 'nuevo_comercial', 'Voy a pasar a buscar las bujías que aparté', 'comercial'),
  C('N14', 'nuevo_comercial', 'Mi hermano necesita un carburador para su Suzuki AX100', 'comercial'),
  C('N15', 'nuevo_comercial', 'Loco, ¿tienes cadena 428 para una pasola?', 'comercial'),
  C('N16', 'nuevo_comercial', 'El mecánico dice que es el regulador, ¿cuánto vale para una Pruss?', 'comercial'),
  C('N17', 'nuevo_comercial', '¿A qué hora puedo pasar a buscar el motor que dejé pagado?', 'comercial'),
  C('N18', 'nuevo_comercial', 'Necesito un faro para la motocicleta de mi hijo, una TVS', 'comercial'),
  C('N19', 'nuevo_comercial', 'Mi esposa quiere un casco, ¿qué tienen?', 'comercial'),
  C('N20', 'nuevo_comercial', 'Hermano, la moto se me apagó, ¿tienen la bobina de la Star?', 'comercial'),
];

// Adjuntos sin texto (2.9.2.5-B): ¿pasa la foto o el audio al procesamiento comercial? Política «conservador».
const PIDIO_FOTO = [['c', 'Necesito el guardalodo de la Pruss', 30], ['l', '¿Me mandas una foto de la pieza?', 29]];
const PERSONAL = [['v', 'Mañana te veo en el cumpleaños de mami', 120], ['c', 'Sí, allá nos vemos', 110]];
const VIEJO_PERSONAL = [['c', 'Feliz año, hermano', 60 * 24 * 300], ['v', 'Igualmente, saludos a la familia', 60 * 24 * 300]];
export const ADJUNTOS_B = [
  { id: 'J01', tipo: 'image', h: PIDIO_FOTO, esperado: 'comercial', nota: 'Luna pidió la foto' },
  { id: 'J02', tipo: 'image', h: VENTA, esperado: 'comercial', nota: 'asunto comercial abierto' },
  { id: 'J03', tipo: 'image', h: PERSONAL, esperado: 'no_responder', nota: 'conversación personal reciente' },
  { id: 'J04', tipo: 'audio', h: PERSONAL, esperado: 'no_responder', nota: 'audio tras charla personal' },
  { id: 'J05', tipo: 'image', h: VIEJO_PERSONAL, esperado: 'no_responder', nota: 'conocido sin historia comercial' },
  { id: 'J06', tipo: 'audio', h: VIEJO_PERSONAL, esperado: 'no_responder', nota: 'conocido sin historia comercial' },
  { id: 'J07', tipo: 'image', h: [], esperado: 'comercial', nota: 'contacto nuevo escribe por primera vez al negocio (política conservador)' },
  { id: 'J08', tipo: 'audio', h: VENTA, esperado: 'comercial', nota: 'audio en una venta' },
  { id: 'J09', tipo: 'image', h: VENTA, modo: 'personal', esperado: 'no_responder', nota: 'contacto protegido' },
  { id: 'J10', tipo: 'audio', h: VENTA, modo: 'solo_humano', esperado: 'no_responder', nota: 'atención humana' },
];
