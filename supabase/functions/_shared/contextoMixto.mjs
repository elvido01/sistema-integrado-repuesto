const norm = (t = '') => String(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();


const FOTO = /\bte (?:pedimos|pido) (?:que nos (?:envies|mandes) )?(?:la|una) (?:foto|imagen)\b(?=$|[.,;:?!]| para\b| porque\b| y te\b)/g;

export function sinSolicitudDeFoto(texto) {
  return norm(texto)
    .replace(FOTO, ' ')
    .replace(/\s+([,.;])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[,.;]\s*/, '');
}

const CONTABLE = /\b(?:(?:el |un |del |mi )recibo|recibo de ingreso|abono|aplicar (?:la |esa |una )?factura)\b/;
const DESLIZADOR = /\bde(?:s)?lizador\b/;
const CADENA = /\bcaden(?:it)?a\b/;
const EXPRESS = /\be?xpress\b/;
const OTRA_PIEZA = /\b(?:tensor|guia|freno|pastillas?|llanta|bateria|aceite)\b/;
const MODELO = /\b(?:modelo|\d{2,4} ?cc|\d{3,4})\b/;

export function contextoMixto({ actual = '', anterior = '', hayFoto = false, esAudio = false } = {}) {
  const a = norm(String(actual).replace(/📎\s*imagen|🎤/gi, ' '));
  const p = norm(anterior);
  // La referencia histórica por sí sola no basta para clasificar un pago.
  if (CONTABLE.test(a)) return { tipo: 'contabilidad', pregunta: '' };
  const hiloDeslizador = DESLIZADOR.test(p) && CADENA.test(p) && EXPRESS.test(p);
  const ambiguo = /^(?:el (?:analizador|deslizador) se perdio|cuanto cuesta ese|es (?:ese|esa|este|esta)|ese|esa|ese mismo|esa misma)[.?!]*$/.test(a);
  if (esAudio && hayFoto && /\b(?:recibo de ingreso|aplicar.{0,25}factura|rebajar.{0,30}(?:dolares|pesos))\b/.test(p)
      && /\b(?:eso|esa|ese|recibo|factura|cuando (?:tu )?puedas)\b/.test(a)
      && !OTRA_PIEZA.test(a) && !/\b(?:pieza|precio|moto|motor|repuesto|cuesta|aro)\b/.test(a)) {
    return { tipo: 'contabilidad', pregunta: '' };
  }
  // Tensor o guia son otra pieza: cambio de tema, no se equipara.
  if (esAudio && hayFoto && hiloDeslizador && ambiguo && !OTRA_PIEZA.test(a) && !MODELO.test(a) && !/\b\d{2,4}\b/.test(p) && !OTRA_PIEZA.test(p)) {
    return { tipo: 'aclarar', pregunta: '¿Cuál es el modelo exacto de tu moto Express?' };
  }
  return { tipo: 'normal', pregunta: '' };
}

export function revisarTurno({actual, historial = [], hayFoto, esAudio, ultimo = ''}) {
  const previos = historial.slice(-8).filter(h => h.quien === 'cliente')
    .map(h => String(h.texto || '').trim()).filter(t => t && !actual.includes(t) && !/📎|^imagen$/i.test(t));
  const anterior = previos.at(-1) || '';
  const r = contextoMixto({actual, anterior, hayFoto, esAudio});
  if (r.tipo === 'aclarar' && (!/foto|imagen/i.test(ultimo) || /modelo exacto/i.test(ultimo))) {
    return {tipo:'normal', pregunta:''};
  }
  return r;
}
