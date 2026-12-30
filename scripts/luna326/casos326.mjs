// Luna 3.2.6 — las SIETE conversaciones reales de TikTok (Morla, diciembre 2026), ANONIMIZADAS y con sus horas reales.
// Únicas conversaciones de esta etapa. Congeladas (casos326.huella.json). `quien`: cliente (por defecto) · luna (motor anterior,
// texto que SÍ salió en producción) · vendedor (persona de la tienda). Los avisos automáticos de «cerrado» van como `automatico`.
// Los videos llevan un alias (V02…): el id público completo no se publica. Las fotos de T05 nunca se analizaron en producción
// (no hay interpretación guardada) y aquí NO se mandan a ningún servicio: van como «sin_analizar».
const h = (d, t) => Date.parse(`2026-12-${String(d).padStart(2, '0')}T${t}-04:00`);
const c = (d, t, texto, x = {}) => ({ quien: 'cliente', texto, cuando: h(d, t), tipo: 'text', ...x });
const video = (d, t, alias) => c(d, t, '📎 Video compartido', { tipo: 'unknown', video: alias });
const foto = (d, t) => c(d, t, '📎 Imagen', { tipo: 'image', foto: 'sin_analizar' });
const luna = (d, t, texto) => ({ quien: 'luna', texto, cuando: h(d, t), tipo: 'text' });
const vendedor = (d, t, texto) => ({ quien: 'vendedor', texto, cuando: h(d, t), tipo: 'text' });
const cerrado = (d, t) => ({ quien: 'luna', automatico: true, texto: '[aviso automático: ahora estamos cerrados]', cuando: h(d, t), tipo: 'text' });

export const CASOS_326 = {
  T01: { titulo: 'Culata para CG X1000', fecha: '16/12/2026', mensajes: [
    c(16, '23:13:46', 'Saludo tienen la culata 250 x1000'),
    luna(16, '23:14:15', '¿De qué moto es? Dime la marca y el modelo (por ejemplo, Platina 125) y te digo cuál tengo.'),
    c(16, '23:14:30', 'X1000'), c(16, '23:14:36', 'Cf'), c(16, '23:14:52', 'CG x1000'),
    cerrado(16, '23:15:25'),
    vendedor(16, '23:42:20', 'buenas noches, no la tenemos'),
    c(16, '23:42:47', 'Buenas noches gx'), c(16, '23:43:01', 'No sabe dónde podría conseguirla') ] },
  T02: { titulo: 'Farol y botellas invertidas, Loncin SX3', fecha: '18/12/2026', mensajes: [
    video(18, '06:19:10', 'V02'), cerrado(18, '06:19:36'),
    c(18, '06:22:25', 'Buenos días necesito un farol delantero ¿Ustedes tienen botellas invertida de la loncin sx 3?') ] },
  T03: { titulo: 'Solo el aro del video', fecha: '25/12/2026', mensajes: [
    video(25, '11:34:02', 'V03'), c(25, '11:34:17', 'Saludos que precio tiene solo el aro?') ] },
  T04: { titulo: 'Amortiguador Loncin Pruss 200', fecha: '26-27/12/2026', mensajes: [
    c(26, '22:56:47', 'Saludos que precio tiene el amortiguador reforzado para loncin pruss'),
    luna(26, '22:57:19', 'El amortiguador trasero para Loncin Pruss 200 está agotado; el último precio fue RD$ 5,600 y es posible que haya cambiado. ¿Quieres que verifiquemos disponibilidad?'),
    c(27, '21:39:14', 'Si por favor'), cerrado(27, '21:39:44') ] },
  T05: { titulo: 'Leva para pasola X1000 con fotos', fecha: '29/12/2026', mensajes: [
    c(29, '21:05:15', 'Hola'), c(29, '21:05:21', 'Quiero preguntar sobre una leva'), c(29, '21:05:24', 'De pasola x1000'),
    foto(29, '21:05:52'), foto(29, '21:05:52'), cerrado(29, '21:06:01'), c(29, '21:06:01', 'Si me la puede pedir o si la tiene'),
    luna(29, '21:06:29', '¿Puedes confirmar el nombre de la pieza y enviarme otra foto desde un ángulo distinto?'),
    foto(29, '21:07:04'), c(29, '21:07:08', 'Es asi que viejw'), c(29, '21:07:54', 'Asi es que viene'), c(29, '21:08:17', 'Te mande  separado  y como viene') ] },
  T06: { titulo: '«El juego gastos 200» / «2026»', fecha: '30/12/2026', mensajes: [
    c(30, '09:07:51', 'Saludos'), luna(30, '09:08:22', '¡Hola! ¿En qué te podemos ayudar?'),
    video(30, '09:08:23', 'V06'), c(30, '09:08:24', 'Esta disponible'),
    luna(30, '09:08:57', '¿Qué pieza del video necesitas y de qué moto es?'),
    c(30, '09:11:10', 'El juego gastos 200'), c(30, '09:11:19', '2026') ] },
  T07: { titulo: 'Repuestos para Platina 125', fecha: '30/12/2026', mensajes: [
    video(30, '11:46:57', 'V07'),
    c(30, '11:48:01', 'Buenos dias amigo solo queria saber si ustedes venta repuestos para moto platina 125 disculpe'),
    vendedor(30, '11:49:36', 'Si tenemos piezas Disponible para platina'),
    c(30, '11:50:16', 'Y en donde son ustedes'), c(30, '11:51:15', 'Liderazgo delantero  q precio esta saliendo') ] },
};
