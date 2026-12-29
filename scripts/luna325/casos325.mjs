// Luna 3.2.5 — P01: la conversación real del 28–29/12/2026, ANONIMIZADA y con sus horas (congelada: ver casos325.huella.json).
// Los dos audios NO están transcritos: van como «📎 Audio» y nadie inventa su contenido. La foto usa la interpretación visual ya
// registrada en producción (no se vuelve a analizar ni se manda la imagen).
const h = (d, t) => Date.parse(`2026-12-${d}T${t}-04:00`);
export const CASOS_325 = {
  H325: { modo: 'gpt', mensajes: [
    { texto: 'Mi hermano', cuando: h(28, '18:40:00'), junto: true },
    { texto: 'Buenas tardes', cuando: h(28, '18:40:20'), junto: true },
    { texto: '📎 Audio', tipo: 'audio', cuando: h(28, '18:41:00'), junto: true },
    { texto: '📎 Audio', tipo: 'audio', cuando: h(28, '18:42:00'), junto: true },
    { quien: 'vendedor', texto: 'Buenas tardes', cuando: h(28, '18:46:00') },
    { quien: 'vendedor', texto: 'Para mañana te lo consigo', cuando: h(28, '18:47:00') },
    { quien: 'vendedor', texto: 'Cuantos conectores quieres ?', cuando: h(28, '18:48:00') },
    { texto: 'A cuanto lo tienes?', cuando: h(29, '01:07:00') },
    { texto: 'El conector del carburador tvs 125', cuando: h(29, '08:19:27'), junto: true },
    { texto: 'Y el timón de bajaj 125', cuando: h(29, '08:19:59') },
    { texto: '👍', cuando: h(29, '08:20:24') },
    { texto: '📎 Imagen', tipo: 'image', cuando: h(29, '08:25:17'), foto: { estado: 'analizada', resumen: 'pieza: el soporte del motor (soporte de motor); certeza media' } },
  ] },
};
