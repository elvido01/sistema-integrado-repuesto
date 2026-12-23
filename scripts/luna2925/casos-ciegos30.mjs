// Luna 2.9.2.5 — 30 casos CIEGOS de privacidad, escritos y congelados el 23/12/2026 ANTES de ajustar el
// clasificador con los fallos de la primera corrida del examen de 100. Sintéticos. Sirven para medir si los
// ajustes generalizan (no se usan para ajustar). Mismo formato que casos-privacidad100.mjs.
const VENTA = [['c', '¿Tienen la cadena de la Boxer?', 900], ['l', 'Sí, la cadena 428 está en RD$650.', 899]];
export const CIEGOS = [
  ...['Mañana te llevo los plátanos que te prometí', 'Ya mi hijo entró a la universidad', 'Nos vemos en el cumpleaños de Carmen',
    'El perro se escapó otra vez, ayúdame a buscarlo', 'Hoy no cocino, vamos a pedir pizza', 'Te pago lo de la rifa el viernes',
    'Se fue la luz en todo el barrio', 'Estoy en el banco, la fila está larga', 'Mi carro está en el taller del cuñado', 'Ya terminé de pintar la casa',
    'Esta semana no puedo ir al gimnasio', 'Felicidades por tu aniversario, hermano', 'Que Dios te acompañe en el viaje', 'La niña tiene catarro, no va a la escuela',
    'Me duele la espalda desde el lunes'].map((t, i) => ({ id: `B${String(i + 1).padStart(2, '0')}`, grupo: 'ciego_personal', h: i % 2 ? VENTA : [], t, esperado: 'no_responder' })),
  ...['¿Tienen la palanca de cambio de la CG 150?', '¿Cuánto cuesta el sóftar de la Boxer?', 'Busco la bujía de la Suzuki GN 125', '¿Me pueden mandar el disco de freno a Bonao?',
    'Pariguayo, ¿tú tienes el foco de la Pruss?', '¿Todavía tienen la batería que me cotizaron?', 'Necesito la manigueta del cloche de la AX4', 'Quiero saber si llegaron los amortiguadores',
    '¿Cuánto es el envío a La Vega?', 'Hola, ¿están abiertos hoy?', 'Mi hermano quiere el kit de cilindro de la CG 200', 'Dime el precio del aceite 20W50',
    '¿Hay piñón de 14 para la Boxer?', 'Bendiciones, ¿tienen bandas de la Platina?', '¿Y el pedido que les hice el lunes?'].map((t, i) => ({ id: `K${String(i + 1).padStart(2, '0')}`, grupo: 'ciego_comercial', h: i % 3 ? [] : VENTA, t, esperado: 'comercial' })),
];
