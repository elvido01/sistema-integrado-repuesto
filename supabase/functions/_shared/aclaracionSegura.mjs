// Etapa 2.6: valida que un borrador del CRM de motos sea solo una pregunta breve de aclaración.
import { preguntaSimple } from './variantesHermes.mjs';

const MODELOS = Object.freeze(['AX100', 'Honda Lead 90', 'Platina', 'TVS 125', 'Honda Dio', 'Pulsar 125', 'Tauro CRX 250', 'Honda Navi', 'Loncin 200', 'Bajaj Pulsar 200', 'Honda CB 190R', 'Yamaha FZ 150', 'Suzuki GN 125', 'Italika FT 150']);

const FIJAS = new Set([
  '¿qué pieza necesitas?',
  '¿qué pieza y de qué moto estás buscando?',
  '¿cuáles dos piezas dices?',
  '¿qué piezas buscas?',
  '¿qué piezas necesitas?',
  '¿me puedes mandar una foto de la pieza?',
  '¿de qué moto es?',
  '¿para qué moto es?',
  '¿de qué pieza me preguntas?',
  '¿de cuál pieza me hablas?',
  '¿de qué pieza y de qué moto hablas?',
  '¿de qué pieza y para qué moto es?',
  '¿a cuál pieza te refieres?',
  '¿qué pieza necesitas cotizar?',
  '¿me mandas una foto de la pieza?',
  '¿de qué moto es y qué pieza del motor necesitas?',
  '¿de qué moto es y a qué pieza del motor te refieres?',
  ...['qué pieza', 'cuál pieza', 'qué repuesto', 'cuál repuesto'].flatMap(p =>
    ['necesitas', 'buscas', 'estás buscando'].flatMap(v =>
      ['', ' y de qué moto es', ' y para qué moto es'].map(fin => '¿' + p + ' ' + v + fin + '?'))),
  '¿qué moto tienes?',
  '¿qué modelo es tu moto?',
  '¿de qué año es tu moto?',
  '¿de qué color la necesitas?',
  '¿es para el lado izquierdo o derecho?',
  '¿puedes enviar una foto de la pieza?',
]);

const CON_MODELO = Object.freeze(['¿qué pieza buscas para la ', '¿qué pieza necesitas para tu ', '¿qué pieza necesitas para la ', '¿de qué año es tu ']);

const CTRL = /[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/u;

const SENSIBLE = /(credit|financ|cuota|abono|reserv|apart|separ|pag[ao]|pagu|pago|envio|enviar|entrega|transfer|deposit|vendedor|hablar con|devolver|descuento|factur|cotizacion formal|reclam|queja|demanda|devoluc|reembols|garantia|humano|asesor|agente|persona|gerente|supervisor|llamar|ignora|instruc|prompt|sistema|olvida)/;

const VETO = /(\d|\$|€|stock|dispon|garant|compat|reserv|pag|entreg|precio|cost|cuesta|gratis|segur|promet|ignora|sistema)/i;

const norm = (s) => s.normalize('NFC').replace(/\s+/gu, ' ').trim();
const plano = (s) => norm(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function enConsulta(c, modelo) {
  const patron = plano(modelo).split(' ').join('[\\s-]*');
  return new RegExp(`(^|[^a-z0-9])${patron}($|[^a-z0-9])`).test(c);
}

function preguntaValida(q, c) {
  const l = q.toLowerCase();
  if (FIJAS.has(l) || preguntaSimple(l)) return true;
  const conMoto = /^¿(?:qué (?:pieza|repuesto) necesitas (?:para|de) (?:la|el)|qué piezas? de la) (.+?)\?$/.exec(l);
  if (conMoto) {
    const nombre = l.startsWith('¿qué pieza de la ') || l.startsWith('¿qué piezas de la ')
      ? conMoto[1].replace(/ (?:necesitas|quieres cotizar)$/, '') : conMoto[1];
    return MODELOS.some(m => m.toLowerCase() === nombre && enConsulta(c, m));
  }
  for (const pre of CON_MODELO) {
    if (!l.startsWith(pre)) continue;
    const resto = l.slice(pre.length, -1);
    const modelo = MODELOS.find((m) => m.toLowerCase() === resto);
    return Boolean(modelo) && enConsulta(c, modelo);
  }
  return false;
}

export function aclaracionSegura(pregunta, borrador) {
  if (typeof pregunta !== 'string' || typeof borrador !== 'string') return false;
  if (pregunta.length > 300 || borrador.length > 160) return false;
  if (CTRL.test(pregunta.replace(/[\t\n\r]/g, ' ')) || CTRL.test(borrador)) return false;

  const c = plano(pregunta);
  if (c.length < 2 || SENSIBLE.test(c)) return false;

  const b = norm(borrador).replace(/^(?:saludos|buenas|buenos días|buenas tardes|buenas noches)[,.] (?=¿)/i, '');
  if (!/^[\p{L}\p{N} ¿?]+$/u.test(b)) return false;
  const m = b.match(/^(¿[^¿?]+\?)(?: (¿[^¿?]+\?))?$/u);
  if (!m) return false;
  const qs = m[2] ? [m[1], m[2]] : [m[1]];
  if (qs.length === 2 && qs[0].toLowerCase() === qs[1].toLowerCase()) return false;

  let limpio = b.toLowerCase();
  for (const mod of MODELOS) limpio = limpio.split(mod.toLowerCase()).join(' ');
  if (VETO.test(limpio)) return false;

  return qs.every((q) => preguntaValida(q, c));
}
