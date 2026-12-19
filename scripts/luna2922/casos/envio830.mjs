// Caso real del 18–19/12/2026 (Repuestos Morla), ANONIMIZADO.
// Se reconstruyó leyendo la conversación en solo lectura. Se quitaron nombre, cédula,
// teléfono y ciudad del cliente (quedan como marcadores). Las horas son las originales
// (America/Santo_Domingo). Las respuestas de Luna del día 19 eran plantillas: modelo = codigo.

const rd = (dia, hora) => Date.parse(`2026-12-${dia}T${hora}:00-04:00`);
let n = 0;
const m = (quien, dia, hora, texto, tipo = 'text') => ({ id: `e830-${String(++n).padStart(2, '0')}`, quien, cuando: rd(dia, hora), texto, tipo });

export const TIENDA = {
  nombre: 'Repuestos (empresa piloto)',
  direccion1: 'Av. Principal esq. Calle 1 (dirección de prueba)',
  crm_agente_info: 'Enviamos a todo el país por Caribe Pack, APTPRA y Sitrabapu.\nLunes a sábado de 8:00 a.m. a 6:00 p.m.',
};

/** Historial hasta el cierre del día 18 (lo que vio Luna la mañana del 19). */
export const HISTORIAL_18 = [
  m('cliente', 18, '16:04', 'Buenas'),
  m('luna', 18, '16:04', '¡Hola, buenas! ¿En qué te podemos ayudar?'),
  m('cliente', 18, '16:04', 'Tienen esa pieza de TVS STRYKER 125'),
  m('cliente', 18, '16:05', '📎 Video', 'video'),
  m('cliente', 18, '16:12', 'Pistón y deslizadores'),
  m('cliente', 18, '16:12', 'Y la cadenita'),
  m('luna', 18, '16:13', '¿De qué moto es? Dime la marca y el modelo (por ejemplo, Platina 125) y te digo cuál tengo.'),
  m('cliente', 18, '16:19', 'Me envían la cotización por aquí porfavor'),
  m('vendedor', 18, '16:27', 'La junta de cilindro y que mas ?'),
  m('cliente', 18, '16:28', 'Pistón\nDeslizadores\nCadenita\nJunta de abajo\nY sellos'),
  m('vendedor', 18, '16:29', 'No quieren la junta del campo o de clutch ?'),
  m('cliente', 18, '16:29', 'Si'),
  m('cliente', 18, '16:30', 'Póngalo tambien'),
  m('vendedor', 18, '16:34', '3,525 mas 400 de envio'),
  m('cliente', 18, '16:34', 'Envíeme la cuenta para depositar de una vez'),
  m('vendedor', 18, '16:35', '📎 Imagen', 'image'),
  m('cliente', 18, '16:35', 'Yo le enviaré el baucher ahora'),
  m('cliente', 18, '17:17', '📎 Imagen', 'image'),
  m('cliente', 18, '17:28', 'Listo'),
  m('cliente', 18, '17:33', 'Confirme!'),
  m('vendedor', 18, '17:35', '🎤 Sí, hermano, ya está confirmado. Mándeme el nombre completo y mañana a primera hora se le pone el envío.'),
  m('vendedor', 18, '17:35', '🎤 para donde quieres que se lo mire?'),
  m('cliente', 18, '17:37', '[nombre completo]\n[ciudad]\n[cédula]\n[teléfono]'),
  m('vendedor', 18, '17:37', 'Oks'),
  m('cliente', 18, '17:37', 'Ahí está el nombre\nUbicación\nCédula\nY número'),
  m('vendedor', 18, '17:38', 'Esta bien mañana alrededor de las 8:30 se le estará realizando el envío'),
  m('cliente', 18, '17:44', 'Ok bien 👍'),
];

/** Lo que escribió el cliente el 19 (antes de que interviniera el vendedor). */
export const TURNOS_19 = [
  { id: 'e830-c1', quien: 'cliente', cuando: rd(19, '08:06'), texto: 'Buen dia', tipo: 'text' },
  { id: 'e830-c2', quien: 'cliente', cuando: rd(19, '08:26'), texto: 'Para lo del envío', tipo: 'text' },
  { id: 'e830-c3', quien: 'cliente', cuando: rd(19, '08:27'), texto: 'El pedido lo realicé ayer', tipo: 'text' },
];

/** Lo que respondió el agente publicado ese día (modelo = codigo), para la evidencia «antes». */
export const PUBLICADO_19 = [
  '¡Buenos días! ¿En qué te podemos ayudar?',
  'Enviamos a todo el país por Caribe Pack, APTPRA y Sitrabapu. ¿Qué pieza necesitas y a qué ciudad te la mando?',
  '(intervino el vendedor)',
];
