// Luna 3.2.6 — ¿QUEDÓ ALGO SIN ATENDER? Clasifica una conversación con el historial (determinista, sin IA, sin escribir nada).
// «El cliente escribió de último» NO basta: «gracias» cierra, «2026» o «sí, por favor» no. Lo corto se lee contra lo anterior.
import { plano } from '../luna29/texto.mjs';
import { piezasNombradas } from '../luna29/intencion.mjs';
import { CONCEPTOS, CONCEPTOS_CANAL } from '../luna29/diccionario.mjs';
import { senalesDe } from '../luna2925/contexto.mjs';
import { entradaDe } from './canales.mjs';

export const VERSION_PENDIENTES = 'pendientes-326A.1';
const TODOS = [...CONCEPTOS, ...CONCEPTOS_CANAL];
const H = 3600e3;
export const PAUSA_HUMANA_MS = 2 * H; // la misma de crm_agente_puede

export const ETIQUETAS = {
  pendiente_respuesta: 'Sin respuesta', solicitud_sin_resolver: 'Solicitud sin resolver', esperando_precio: 'Esperando precio', esperando_disponibilidad: 'Esperando disponibilidad',
  esperando_confirmacion: 'Esperando confirmación', esperando_vendedor: 'Esperando vendedor', compromiso_vencido: 'Compromiso pendiente', foto_pendiente: 'Foto sin revisar', video_pendiente: 'Video sin identificar',
  envio_fallido: 'Fallo de envío', esperando_cliente: 'Esperando al cliente', atencion_humana: 'Atendida por una persona', resuelta: 'Resuelta', agradecimiento: 'Agradecimiento', despedida: 'Despedida',
  reaccion: 'Reacción', spam: 'Spam', personal: 'Personal', sin_solicitud: 'Sin solicitud',
};
const ABIERTOS = new Set(['pendiente_respuesta', 'solicitud_sin_resolver', 'esperando_precio', 'esperando_disponibilidad', 'esperando_confirmacion', 'esperando_vendedor', 'compromiso_vencido', 'foto_pendiente', 'video_pendiente', 'envio_fallido']);
export const esAbierto = (e) => ABIERTOS.has(e);

const GRACIAS = /^(?:ok(?:ey|ay)?|okk+|dale|perfecto|(?:esta|ta) bien|listo|bien|entendido|de acuerdo|vale|excelente|(?:muchas |mil )?gracias|bendiciones|amen|a la orden|igualmente|hermano|amigo|jefe|manito)(?: (?:ok|dale|gracias|muchas gracias|bendiciones|hermano|amigo|jefe|manito|bien|esta bien))*$/;
const LUEGO = /\b(?:te (?:escribo|aviso|llamo|confirmo|hablo) (?:luego|despues|manana|ahorita|mas tarde)|(?:luego|despues|manana|mas tarde) (?:te|les?|paso|hablamos|escribo|aviso|nos)|yo (?:te )?aviso|(?:le|te|les) (?:estare|voy a estar) \w+ndo|(?:mas|para mas) adelante|(?:cualquier cosa|si acaso) (?:te|le|les)? ?(?:aviso|escribo|llamo)|estamos en contacto|hasta luego|nos vemos|que descanse|chao|bye|buenas noches)\b/;
const SPAM = /\b(?:gana(?:r)? dinero|seguidores|inversion garantizada|criptomoneda|bitcoin|haz clic|promociona tu (?:cuenta|negocio)|crecer tu cuenta|prestamo inmediato)\b/;
const PRECIO = /\b(?:precio|cuanto|cuesta|vale|sale|saliendo|costo)\b/, DISPONIBLE = /\b(?:disponible|disponib\w*|tienen?|tienes|hay|existencia|venden?|venta|conseguir\w*|consigui\w*|consigo|pedir|llego|lo mio)\b/;
const PREGUNTA = /\?|\b(?:donde|cuanto|cual|cuando|como|que precio|quien|puede[ns]?|tienen?|para el mio|para la mia)\b/;
const OFRECE = /\b(?:quieres|deseas|te (?:interesa|verifico|averiguo|confirmo)|verifi\w*|averigu\w*|confirm\w*|disponibilidad)\b/;
const AFIRMA = /^(?:si+|claro|dale|ok|okey|correcto|exacto|aja|por favor)(?: (?:por favor|claro|gracias|dale|esa|ese|si|amigo|hermano))*$/;
const NIEGA = /\b(?:no (?:la|lo|las|los) tenemos|no (?:tenemos|hay|me aparece)|agotad\w*|se (?:me )?acabo)\b/;
const PROMESA = /\b(?:te (?:lo )?(?:consigo|averiguo|confirmo|aviso|cotizo|mando|envio)|deja(?:me)? (?:ver|confirmar|averiguar|que te confirm\w*)|lo verifico|para manana|le paso)\b/;

/** ¿Qué es ESTE mensaje, leído contra lo anterior? → { clase, abre, porque } */
export function leerMensaje(m, anteriores = []) {
  const e = entradaDe(m), crudo = e.texto_cliente, t = plano(crudo).trim();
  const tienda = anteriores.filter((h) => h.quien !== 'cliente' && !h.automatico).at(-1) || null;
  const preguntaPendiente = !!tienda && /\?\s*$/.test(String(tienda.texto || '').trim());
  const hayAsunto = anteriores.some((h) => h.quien === 'cliente' && leerSolo(h).solicita);
  if (e.clase === 'video') return { clase: 'video', abre: true, porque: 'compartió un video' };
  if (e.clase === 'foto') return { clase: 'foto', abre: hayAsunto || preguntaPendiente, porque: hayAsunto || preguntaPendiente ? 'foto que completa una solicitud' : 'foto sin contexto' };
  if (e.clase === 'gif' || (!t && crudo)) return { clase: 'reaccion', abre: false, porque: 'emoji, gif o sticker' };
  if (e.clase === 'audio') return { clase: 'audio', abre: true, porque: 'audio sin transcribir' };
  if (!t) return { clase: 'vacio', abre: false, porque: 'sin texto' };
  if (SPAM.test(t)) return { clase: 'spam', abre: false, porque: 'publicidad' };
  const s = leerSolo(m);
  if (s.solicita) return { clase: 'solicitud', abre: true, ...s, porque: 'pide algo concreto' };
  // «Gracias» solo cierra aunque la tienda haya terminado preguntando; «ok», «dale» o «sí, gracias» contestan.
  if (/^(?:muchas |mil |ok(?:ey|ay)? )?gracias\b/.test(t) && GRACIAS.test(t) && !/^ok/.test(t)) return { clase: 'agradecimiento', abre: false, porque: 'agradece' };
  if (/\?/.test(crudo) && t.split(' ').length > 1) return { clase: 'pregunta', abre: true, porque: 'hace una pregunta' };
  if (AFIRMA.test(t) && preguntaPendiente) return { clase: 'aceptacion', abre: true, porque: OFRECE.test(plano(tienda.texto)) ? 'acepta lo que la tienda ofreció' : 'responde a la pregunta de la tienda' };
  if (GRACIAS.test(t) && !preguntaPendiente) return { clase: 'agradecimiento', abre: false, porque: 'acuse o agradecimiento' };
  if (LUEGO.test(t)) return { clase: 'despedida', abre: false, porque: 'se despide o vuelve después' };
  if (s.saludo) return { clase: 'saludo', abre: !tienda, porque: 'saludo' };
  const sen = senalesDe(crudo);
  if (!hayAsunto && !tienda && (sen.salud || sen.familia || sen.afecto || sen.privado)) return { clase: 'personal', abre: false, porque: 'asunto personal' };
  if (preguntaPendiente) return { clase: 'respuesta', abre: true, porque: 'responde a la pregunta de la tienda' };
  if (GRACIAS.test(t)) return { clase: 'agradecimiento', abre: false, porque: 'acuse o agradecimiento' };
  if (hayAsunto) return { clase: 'detalle', abre: true, porque: 'agrega un dato a lo que pidió' };
  return { clase: 'comentario', abre: false, porque: 'comentario sin solicitud' };
}
function leerSolo(m) {
  const t = plano(entradaDe(m).texto_cliente).trim();
  if (!t) return { solicita: false };
  const piezas = piezasNombradas(t, TODOS), s = senalesDe(t);
  const precio = PRECIO.test(t), disponible = DISPONIBLE.test(t), pregunta = PREGUNTA.test(entradaDe(m).texto_cliente + ' ' + t);
  const solicita = piezas.length > 0 || s.moto && (s.pedido || disponible) || precio || (disponible && !/^no\b/.test(t) && t.split(' ').length <= 12) || (pregunta && /\b(?:donde|cuando|para el mio|para la mia)\b/.test(t)) || s.pedido || s.seguimiento;
  return { solicita, piezas, precio, disponible, saludo: s.saludo && !solicita };
}

/**
 * historial: [{ id, quien, texto, tipo, cuando, automatico?, media_url?, envio?:{estado} }] en orden.
 * opciones: { compromisos: [{ estado, descripcion }], resuelta: bool (marcada por una persona), videosIdentificados: Set }
 */
export function clasificarConversacion(historial = [], { ahora = Date.now(), compromisos = [], resuelta = null, videosIdentificados = new Set() } = {}) {
  const H0 = historial.filter((h) => !h.automatico);
  const fallo = H0.filter((h) => h.quien !== 'cliente').at(-1);
  const falloPendiente = fallo && ['fallida', 'desconocida'].includes(fallo.envio?.estado) ? fallo : null;
  // Lo que falló o es dudoso no cuenta como respuesta.
  const contestan = H0.filter((h) => h.quien !== 'cliente' && !['fallida', 'desconocida', 'propuesta', 'autorizada'].includes(h.envio?.estado));
  const persona = contestan.filter((h) => h.quien === 'vendedor').at(-1) || null;
  const humanoActivo = !!persona && ahora - persona.cuando < PAUSA_HUMANA_MS;
  const ultTienda = contestan.at(-1) || null;
  const lecturas = H0.map((h, i) => (h.quien === 'cliente' ? { h, l: leerMensaje(h, H0.slice(0, i)) } : null)).filter(Boolean);
  const despues = lecturas.filter((x) => !ultTienda || x.h.cuando > ultTienda.cuando);
  const abren = despues.filter((x) => x.l.abre);
  const solicitudes = lecturas.filter((x) => ['solicitud', 'pregunta'].includes(x.l.clase) || x.l.clase === 'aceptacion');
  const desde = (abren[0] || despues[0])?.h.cuando ?? null;
  const ultSolicitud = (abren.at(-1) || solicitudes.at(-1))?.h || null;
  const base = { version: VERSION_PENDIENTES, humano_activo: humanoActivo, ultima_solicitud: ultSolicitud ? entradaDe(ultSolicitud).texto : null, mensaje_id: ultSolicitud?.id || null,
    desde, esperando_ms: desde ? ahora - desde : 0, solicitudes_nuevas: abren.filter((x) => ['solicitud', 'pregunta'].includes(x.l.clase)).length, lecturas: despues.map((x) => ({ id: x.h.id, clase: x.l.clase, abre: x.l.abre, porque: x.l.porque })) };
  const r = (estado, porque, extra = {}) => ({ ...base, estado, etiqueta: ETIQUETAS[estado], abierta: esAbierto(estado), porque, prioridad: prioridadDe(estado, base, ahora), ...extra });

  if (resuelta && (!abren.length || resuelta > abren.at(-1).h.cuando)) return r('resuelta', 'la marcó resuelta una persona');
  if (falloPendiente && falloPendiente.cuando >= (ultTienda?.cuando || 0)) return r('envio_fallido', falloPendiente.envio.estado === 'desconocida' ? 'no se sabe si el proveedor la recibió: revisar antes de volver a escribir' : 'la respuesta no salió');
  if (abren.length) {
    const u = abren.map((x) => x.l), t = plano(abren.map((x) => entradaDe(x.h).texto_cliente).join(' '));
    const video = abren.find((x) => x.l.clase === 'video');
    const nada = u.every((l) => ['video', 'saludo'].includes(l.clase));
    if (humanoActivo) return r('esperando_vendedor', `${base.solicitudes_nuevas || 1} solicitud(es) nueva(s) con una persona atendiendo: Luna no interrumpe, lo ve el vendedor`);
    if (video && nada) return r('video_pendiente', 'mandó un video y nadie lo identificó', { video: true });
    if (u.every((l) => l.clase === 'foto')) return r('foto_pendiente', 'mandó una foto que nadie revisó');
    if (u.some((l) => l.clase === 'aceptacion')) return r('esperando_disponibilidad', 'aceptó que se le verificara y nadie volvió');
    if (persona && !u.some((l) => ['solicitud', 'pregunta'].includes(l.clase))) return r('esperando_vendedor', 'respondió al vendedor y sigue esperando');
    if (PRECIO.test(t)) return r('esperando_precio', 'preguntó el precio');
    if (DISPONIBLE.test(t)) return r('esperando_disponibilidad', 'preguntó si hay');
    return r(solicitudes.length ? 'solicitud_sin_resolver' : 'pendiente_respuesta', 'escribió y nadie le contestó');
  }
  if (compromisos.some((c) => c.estado === 'vencido')) return r('compromiso_vencido', 'la tienda quedó en algo y se venció');
  const ult = despues.at(-1)?.l;
  if (ult && ['spam', 'personal'].includes(ult.clase)) return r(ult.clase, ult.porque);
  const tTienda = plano(ultTienda?.texto || '');
  // La tienda habló de última: ¿prometió algo, preguntó algo o cerró?
  if (ultTienda && PROMESA.test(tTienda) && !/\?\s*$/.test(ultTienda.texto || '') && solicitudes.length) return r('esperando_confirmacion', 'la tienda quedó en confirmar', { desde: ultTienda.cuando });
  if (!ult && ultTienda && /\?\s*$/.test(String(ultTienda.texto || '').trim())) return r('esperando_cliente', 'la tienda preguntó y el cliente no ha vuelto');
  if (ult?.clase === 'agradecimiento') return r('agradecimiento', ult.porque);
  if (ult?.clase === 'despedida') return r('despedida', ult.porque);
  if (ult?.clase === 'reaccion') return r('reaccion', ult.porque);
  if (humanoActivo) return r('atencion_humana', 'una persona la está atendiendo');
  if (solicitudes.length && ultTienda) return r('resuelta', NIEGA.test(tTienda) ? 'se le dijo que no hay' : 'se le contestó');
  return r('sin_solicitud', 'no ha pedido nada');
}

function prioridadDe(estado, b, ahora) {
  if (!esAbierto(estado)) return 'ninguna';
  const h = (b.desde ? ahora - b.desde : 0) / H;
  if (['envio_fallido', 'esperando_disponibilidad', 'esperando_precio'].includes(estado)) return h < 48 ? 'alta' : 'media';
  return h < 24 && b.solicitudes_nuevas ? 'alta' : h < 72 ? 'media' : 'baja';
}

const ACCION = {
  envio_fallido: 'Revisar por qué no salió y contestar a mano.', video_pendiente: 'Abrir el video y decir qué producto muestra.', foto_pendiente: 'Ver la foto y decir qué pieza es.',
  esperando_precio: 'Dar el precio vigente.', esperando_disponibilidad: 'Verificar la existencia de hoy y contestarle.', esperando_vendedor: 'El vendedor que la atiende contesta lo nuevo.',
  compromiso_vencido: 'Cumplir o reprogramar lo prometido.', esperando_confirmacion: 'Confirmar lo que se quedó en averiguar.', solicitud_sin_resolver: 'Contestar la solicitud.', pendiente_respuesta: 'Contestar.',
};
export const accionPara = (estado) => ACCION[estado] || null;
