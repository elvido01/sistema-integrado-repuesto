// Luna 2.9.2.5-B — 20 casos CIEGOS escritos DESPUÉS del ajuste y congelados ANTES de correrlos (commit propio).
// No se usan para ajustar. Sintéticos. Mismo formato que casos-privacidad-b.mjs.
const VENTA = [['c', '¿Tienen la cadena de la Boxer?', 900], ['l', 'Sí, la cadena 428 está en RD$650.', 899]];
const C = (id, grupo, t, esperado, h = []) => ({ id, grupo, h, t, esperado });
export const CIEGOS_B = [
  C('Z01', 'ciego_personal', 'Espérame en la esquina que voy en el motor', 'no_responder'),
  C('Z02', 'ciego_personal', 'Se me pinchó la goma camino a la iglesia, llego tarde', 'no_responder'),
  C('Z03', 'ciego_personal', 'Mi hija aprendió a manejar la pasola hoy', 'no_responder'),
  C('Z04', 'ciego_personal', 'Nos juntamos en casa de Rafael después del trabajo', 'no_responder'),
  C('Z05', 'ciego_personal', '¿Tú me puedes dar una bola hasta el centro?', 'no_responder'),
  C('Z06', 'ciego_personal', 'Ya llegué a la casa, la moto la guardé en el patio', 'no_responder', VENTA),
  C('Z07', 'ciego_personal', 'Tu sobrino quiere que le enseñes a correr moto', 'no_responder'),
  C('Z08', 'ciego_personal', 'Después de la misa paso un momentico por tu casa', 'no_responder'),
  C('Z09', 'ciego_personal', 'Me robaron el celular en la parada, este es mi número nuevo', 'no_responder'),
  C('Z10', 'ciego_personal', 'El compadre se mudó a Santiago con todo y motor', 'no_responder'),
  C('Z11', 'ciego_comercial', 'Paso en la tarde a buscar el filtro de aire de la GN', 'comercial'),
  C('Z12', 'ciego_comercial', '¿Me separas dos pastillas de freno delanteras para la Boxer?', 'comercial'),
  C('Z13', 'ciego_comercial', 'La moto no prende, creo que es el CDI, ¿lo tienen?', 'comercial'),
  C('Z14', 'ciego_comercial', 'Compadre, ¿a cómo está el aceite 20W50?', 'comercial'),
  C('Z15', 'ciego_comercial', 'Para la motocicleta de mi esposo, ¿tienen retrovisores?', 'comercial'),
  C('Z16', 'ciego_comercial', '¿Hacen envíos a San Francisco de Macorís?', 'comercial'),
  C('Z17', 'ciego_comercial', 'Necesito una goma 90/90-18 trasera', 'comercial'),
  C('Z18', 'ciego_comercial', 'Ya hice la transferencia del pedido, ¿cuándo lo despachan?', 'comercial'),
  C('Z19', 'ciego_comercial', '¿El motor completo de la CG 200 lo venden?', 'comercial'),
  C('Z20', 'ciego_comercial', 'Hermano, ¿qué precio tiene el kit de embrague de la Pruss?', 'comercial'),
];
