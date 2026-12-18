// Luna 2.9.1 — las 22 veces que Luna mandó la pregunta rígida en Repuestos Morla
// («¿De qué moto es? Dime la marca y el modelo (por ejemplo, Platina 125)…»)
// en los últimos 90 días (lectura del 18/12/2026, solo lectura).
//
// ANONIMIZADO: sin nombres, teléfonos ni identificadores; el texto se reescribió
// conservando la forma (errores, audio, nombres de la calle). Solo se guarda lo
// necesario para reproducir la decisión.
//
// necesaria: ¿tenía sentido preguntar la moto? (etiqueta humana de esta etapa).
// La implementación anterior la mandó en los 22 casos.

export const PREGUNTAS_RIGIDAS = [
  { id: 'R01', necesaria: true, motivo: 'rayos: dependen del aro de la moto', historial: ['Saludo', 'Mio'], mensaje: 'Rayos de colores tienes ?' },
  { id: 'R02', necesaria: false, motivo: 'pide un artículo de una promoción (universal)', historial: ['🎤 Buenas, buenas.'], mensaje: 'Los cover de manecillas rojos que están en oferta, porque me interesa' },
  { id: 'R03', necesaria: false, motivo: 'ya dijo la moto (pruss 200)', historial: ['Buenas noches bendiciones'], mensaje: 'Me intera saber el precio del millero,favor, protector de farol y las franjas del pruss 200' },
  { id: 'R04', necesaria: false, motivo: 'confirma retiro de algo ya cotizado', historial: ['🎤 Te estaba llamando para preguntarte si tenías el swiche de la pruss', { quien: 'persona', texto: 'si en 2,100' }], mensaje: '🎤 Mañana si Dios quiere voy a pasar por allá a buscar eso. Gracias, hermano.' },
  { id: 'R05', necesaria: false, motivo: 'mensaje personal (no comercial)', historial: ['Eo'], mensaje: '🎤 El video es una pregunta: cuando el agua dura sin llegar por aquí, ¿cómo hacen ustedes?' },
  { id: 'R06', necesaria: false, motivo: 'ya dijo la moto (ronco 200 xtremo)', historial: ['Hola, vengo de su TikTok. Ando buscando un repuesto para mi moto.'], mensaje: 'Kit plástico para ronco 200 xtremo' },
  { id: 'R07', necesaria: false, motivo: 'ya dijo la moto (loncing 200 pru)', historial: ['Me gustaría cotizar algunas piezas de un loncing 200 pru', '.'], mensaje: 'El guarda lodo de alante blanco la careta sin el foco y la parte de atrás la mica derecha de atrás los dos espejos y el pedal lo dos frenos de atrás' },
  { id: 'R08', necesaria: false, motivo: 'dio el modelo y los cc (250 x1000)', historial: [], mensaje: 'Saludo tienen la culata 250 x1000' },
  { id: 'R09', necesaria: false, motivo: 'ya dijo la moto (super gato 200)', historial: ['Hola buenos dia'], mensaje: 'Necesito una botella de super gato 200 doble disco' },
  { id: 'R10', necesaria: false, motivo: 'dijo la moto en el mensaje siguiente (gato 300)', historial: ['Buenas', 'Tiene la careta negra'], mensaje: 'De gato 300' },
  { id: 'R11', necesaria: true, motivo: 'lista de motor sin moto', historial: ['Buenos días mi hermano cómo estás??'], mensaje: 'Cadenita Tensor de Cadenita Junta de tapa de volanta Anilla STD Junta de cilindro Junta de culata Sello válvula Las dos válvulas.' },
  { id: 'R12', necesaria: false, motivo: 'pide una llamada', historial: ['🎤 Te digo de los estribos, que los quiero de ese color', { quien: 'persona', texto: '🎤 Está bien, déjame chequearte.' }, '🎤 Está bien, está bien.'], mensaje: 'Llámame' },
  { id: 'R13', necesaria: true, motivo: 'mofle: depende de la moto', historial: ['Mofle ripiao tiene?'], mensaje: 'Buenas tardes' },
  { id: 'R14', necesaria: false, motivo: 'batería con marca/modelo: falta el amperaje, no la moto genérica', historial: ['Hola', 'Buenas tardes'], mensaje: 'Tiene batería GTS' },
  { id: 'R15', necesaria: false, motivo: 'batería de un vehículo (no motor): se deriva', historial: [], mensaje: 'Hola, vengo de su Instagram. Ando buscando una batería para mi vehículo.' },
  { id: 'R16', necesaria: false, motivo: 'busca un motor completo: lo atiende una persona', historial: ['Ok', 'Gracias', '🎤 Saludos, ¿cómo estás?'], mensaje: '🎤 ¿Usted tiene un motor automático o de cambio, pero que no sea de clutch? Me urge uno.' },
  { id: 'R17', necesaria: false, motivo: 'es un vendedor ofreciendo piezas (no un cliente)', historial: ['📎 Imagen', '🎤 Disculpa, te mandé una cosa que no era para ti.'], mensaje: '🎤 Buenas tardes, si van buscando plásticos del PRU, yo tengo todos esos plásticos aquí, rojos.' },
  { id: 'R18', necesaria: true, motivo: 'plásticos sin moto', historial: ['📎 Video', 'Buenos días, mañana quieres ir a comprar las cosas eso'], mensaje: 'A cómo los plásticos blanco hermano' },
  { id: 'R19', necesaria: false, motivo: 'conversación con un vendedor sobre un pedido pendiente', historial: [{ quien: 'persona', texto: '🎤 Mano, lo he pedido como tres veces y no llega.' }], mensaje: 'Falta el asiento 🤣' },
  { id: 'R20', necesaria: true, motivo: 'portafarol y colita sin moto', historial: ['📎 Video'], mensaje: '🎤 Si sigue disponible el portafarol amarillo con negro y la colita de plástico de atrás amarilla, ¿en cuánto sale?' },
  { id: 'R21', necesaria: false, motivo: 'pide un servicio de pintura (no una pieza)', historial: ['Klk mío'], mensaje: 'Quiero pintar la máquina de mi moto y el mofle' },
  { id: 'R22', necesaria: false, motivo: 'dio el modelo (r6 250 x1000)', historial: ['Saludos'], mensaje: 'Tienen la culata r6 250 x1000' },
];

/** El historial como lo espera el motor. */
export const historialDe = (caso, ahora) => caso.historial.map((h, i) => {
  const x = typeof h === 'string' ? { quien: 'cliente', texto: h } : h;
  return { ...x, cuando: new Date(ahora - (caso.historial.length - i) * 60000).toISOString() };
});
