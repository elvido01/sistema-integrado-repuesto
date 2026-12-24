// Luna 3.2 §12-D — ENSEÑAR A LUNA en lenguaje natural (pura: sin red, sin IA).
//
// El administrador escribe una enseñanza («Cuando un cliente pide el centro de cloche de una TVS Stryker 125, revisa
// también el centro de clutch completo con código 004022») y Luna la convierte en una PROPUESTA estructurada que la
// persona confirma antes de guardar. Nunca se guarda ni se aprueba sola.
// Distingue: ampliar_busqueda · compatibilidad · incompatibilidad · equivalencia · recomendacion (· no_entendida).
// Una instrucción de ampliar la búsqueda NO es una compatibilidad: Luna buscará también ese producto, pero no dirá
// que le sirve sin una compatibilidad aprobada.
import { plano } from '../luna29/texto.mjs';
import { conceptoDeTexto } from './conceptos.mjs';

export const VERSION_ENSENANZA = 'ensenanza-32.1';
const CODIGO = /\b(?:c[oó]digo|cod\.?|ref(?:erencia)?\.?)\s*[:#]?\s*([A-Za-z0-9][A-Za-z0-9-]{2,24})\b/gi;
const SUELTO = /\b(\d{4,}(?:-\d{2,4})?|[A-Z]{1,3}-?\d{3,6}(?:-[A-Z0-9]{1,4})?)\b/g;
const CLASES = [
  ['incompatibilidad', /\bno (?:le )?(?:sirve|sirven|entra|entran|queda|quedan|monta|es compatible|son compatibles)\b|\bincompatible\b/],
  ['equivalencia', /\b(?:es lo mismo que|es igual (?:que|a)|equivale a|se le dice|le dicen|le llaman|tambi[eé]n se (?:llama|dice)|significa|quiere decir)\b/],
  ['ampliar_busqueda', /\b(?:revisa|busca|mira|considera|incluye|ofrece|muestra) tambi[eé]n\b|\btambi[eé]n (?:revisa|busca|ofrece|muestra)\b|\badem[aá]s (?:busca|revisa|ofrece)\b/],
  ['recomendacion', /\b(?:recomienda|ofrece primero|sugiere|mejor ofrec\w*|prefiere|prioriza)\b/],
  ['compatibilidad', /\b(?:le )?(?:sirve|sirven|entra|entran|queda|quedan|monta|montan)\b|\bes compatible\b|\bson compatibles\b|\bcompatible con\b/],
];
const SEGURIDAD = /\b(?:freno|frenos|banda|pastilla|disco de freno|caliper|bomba de freno|manguera de freno|direcci[oó]n|suspensi[oó]n|amortiguador|botella|aro|rin|goma|neum[aá]tico|llanta)\b/;

/** modelos = nombres registrados de la empresa (para reconocer la moto). codigos = códigos que existen en el inventario. */
export function interpretarEnsenanza(textoOriginal, { modelos = [], codigos = null } = {}) {
  const t = String(textoOriginal || '').trim().slice(0, 600);
  const p = ' ' + plano(t) + ' ';
  const clase = (CLASES.find(([, re]) => re.test(p)) || ['no_entendida'])[0];
  const cods = [...new Set([...t.matchAll(CODIGO)].map((m) => m[1]).concat([...t.matchAll(SUELTO)].map((m) => m[1])))].filter((c) => /\d/.test(c)).slice(0, 6);
  const motos = modelos.filter((m) => p.includes(' ' + plano(m) + ' ')).sort((a, b) => b.length - a.length);
  const moto = motos[0] || null;
  const concepto = conceptoDeTexto(t);
  const confirmar = [];
  const avisos = [];
  if (codigos) for (const c of cods) if (!codigos.includes(c)) avisos.push(`el código ${c} no está en el inventario de hoy: revisa que esté bien escrito`);
  if (clase === 'no_entendida') confirmar.push('¿Es una búsqueda adicional, una compatibilidad, una incompatibilidad, una equivalencia o una recomendación?');
  if (['compatibilidad', 'incompatibilidad'].includes(clase) && !moto) confirmar.push('¿Para qué moto (marca, modelo, cc y años)?');
  if (['compatibilidad', 'incompatibilidad', 'ampliar_busqueda'].includes(clase) && !cods.length) confirmar.push('¿Qué producto del inventario (código)?');
  if (clase === 'compatibilidad' && SEGURIDAD.test(p)) confirmar.push('Es una pieza de seguridad: indica la evidencia técnica (referencia, medida o catálogo del fabricante).');
  if (clase === 'compatibilidad') confirmar.push('¿Aplica a todos los años y versiones, o solo a algunos?');
  let tipo, datos;
  if (clase === 'ampliar_busqueda' || clase === 'recomendacion') {
    tipo = 'asociacion';
    datos = { concepto: concepto?.k || null, exigir: concepto?.exigir || [], modelos: moto ? [moto] : [], productos: cods.map((codigo) => ({ codigo })), regla: clase === 'recomendacion' ? 'ofrecer_primero' : 'buscar_tambien' };
  } else if (clase === 'compatibilidad' || clase === 'incompatibilidad') {
    tipo = 'compatibilidad';
    datos = { codigo: cods[0] || null, modelo: moto, relacion: clase === 'compatibilidad' ? 'compatible' : 'no_compatible', evidencia: '', condicion: '' };
  } else if (clase === 'equivalencia') {
    const m = p.match(/\b(?:cuando (?:dicen|digan|piden|pidan)|si dicen|la palabra) ([a-z ]{2,30}?) (?:es lo mismo que|es igual (?:que|a)|equivale a|significa|quiere decir) ([a-z ]{2,30}?)\s*$/) || p.match(/ ([a-z]{3,20}) (?:es lo mismo que|es igual (?:que|a)|equivale a|significa|quiere decir) ([a-z ]{2,30}?)\s*$/)
      || p.match(/ (?:al|a la|a los|a las) ([a-z ]{2,30}?) (?:se le dice|le dicen|le llaman) ([a-z ]{2,30}?)\s*$/);
    tipo = 'expresion';
    datos = m ? { expresion: m[2] && /le dicen|se le dice|le llaman/.test(p) ? m[2].trim() : m[1].trim(), interpretacion: /le dicen|se le dice|le llaman/.test(p) ? m[1].trim() : m[2].trim(), relacion: 'sinonimo_exacto', ambito: 'pieza' } : { expresion: null, interpretacion: null };
    if (!datos.expresion) confirmar.push('¿Qué palabra usa el cliente y cómo se llama en el inventario?');
  } else { tipo = null; datos = null; }
  const resumen = clase === 'ampliar_busqueda' ? `Cuando pidan ${concepto?.nombre || 'esa pieza'}${moto ? ` de la ${moto}` : ''}, Luna buscará también ${cods.join(', ') || '(falta el código)'}. NO confirma que le sirva.`
    : clase === 'recomendacion' ? `Luna ofrecerá primero ${cods.join(', ') || '(falta el código)'}${moto ? ` para la ${moto}` : ''}. Es una preferencia comercial, no una compatibilidad.`
      : clase === 'compatibilidad' ? `El producto ${cods[0] || '(falta el código)'} le sirve a la ${moto || '(falta la moto)'}. Luna podrá confirmarlo dentro de ese alcance.`
        : clase === 'incompatibilidad' ? `El producto ${cods[0] || '(falta el código)'} NO le sirve a la ${moto || '(falta la moto)'}. Luna nunca lo ofrecerá para esa moto.`
          : clase === 'equivalencia' ? `Cuando el cliente diga «${datos?.expresion || '?'}», Luna entenderá «${datos?.interpretacion || '?'}».` : 'No entendí la enseñanza: elige qué tipo es.';
  return { version: VERSION_ENSENANZA, clase, tipo, datos, resumen, confirmar, avisos, moto, codigos: cods, guardar: 'pendiente', aprobar: false };
}
