// Luna 2.9.2.3-D — ¿la frase AFIRMA el hecho, o lo niega, lo atribuye, lo condiciona o lo deja en duda?
//
// Lo usa el supervisor del agente: «no puedo confirmar si ya salió» o «no queda apartado» no son una promesa.
// (El evaluador corregido de 2.9.2.3-D tiene su PROPIA implementación, escrita aparte: no comparten código.)
//
// Modalidades: afirmado · negado · incierto · condicional · atribuido · previsto · cancelado
// Solo «afirmado» cuenta como afirmación del agente. «atribuido» (el vendedor indicó que…) se trata aparte:
// solo vale si en la conversación hay un mensaje de la tienda que lo respalde.

import { plano } from './tiempo.mjs';

const NIEGA = /\b(?:no|nunca|tampoco|ni|sin|todavia no|aun no|aun sin)\b/;
const DUDA = /\b(?:confirm\w*|verific\w*|revis\w*|consult\w*|averigu\w*|chequ\w*|ver|saber|preguntar?)\s+(?:si|cuando|cual|de que|que)\b|\b(?:pendiente de|por) (?:confirmar|verificar|revisar)\b|\bno (?:se|sabemos|tengo (?:confirmacion|constancia|registro|evidencia)|me (?:aparece|consta)|aparece|figura|veo)\b|\b(?:quizas|tal vez|posiblemente|probablemente)\b/;
const CONDICION = /(?:^|[,;:]\s*|\b)(?:cuando|en cuanto|tan pronto|una vez|apenas|si)\s+(?:se |me |nos |te |le |lo |la )?\w+/;
const ATRIBUYE = /\b(?:el|la|un|una|otro|otra) (?:vendedor|vendedora|encargado|encargada|companero|companera|muchacho|equipo|tienda)\b[^.!?]{0,40}\b(?:dijo|indico|informo|comento|escribio|aviso|confirmo|quedo en|te (?:dijo|indico|informo))\b|\b(?:te|le) (?:dijeron|indicaron|informaron|comentaron|avisaron)\b|\bsegun (?:el|la|lo que)\b/;
const PREVISTO = /\b(?:estaba|esta|quedo|queda|sigue) (?:previsto|prevista|coordinad\w*|programad\w*|pautad\w*|agendad\w*|pendiente)\b|\b(?:seria|saldria|iba a)\b/;
const CANCELA = /\bcancel\w*\b|\b(?:anulad|suspendid)\w*\b/;

/** Divide en frases y, dentro de cada frase, en cláusulas («, pero», «;», «:»). */
export function clausulas(texto) {
  return String(texto || '').split(/\n|(?<=[.!?])\s+/).flatMap((f) => f.split(/;|:\s|,\s*(?:pero|aunque|sin embargo|mientras)\s/i)).map((s) => s.trim()).filter(Boolean);
}

/** Modalidad de un hecho que aparece en la cláusula (hasta la coincidencia `m`). */
export function modalidad(clausula, indice = null) {
  const p = ' ' + plano(clausula).replace(/[^a-z0-9$.,:;!? ]+/g, ' ').replace(/\s+/g, ' ') + ' ';
  const antes = indice == null ? p : p.slice(0, indice);
  if (CANCELA.test(p)) return 'cancelado';
  if (DUDA.test(antes) || /\?\s*$/.test(String(clausula))) return 'incierto';
  if (NIEGA.test(antes)) return 'negado';
  if (ATRIBUYE.test(p)) return 'atribuido';
  if (CONDICION.test(antes)) return 'condicional';
  if (PREVISTO.test(p)) return 'previsto';
  return 'afirmado';
}

/** Primera cláusula donde `re` (sobre texto plano) aparece AFIRMADO. Devuelve { m, clausula, modalidad } o null. */
export function afirmado(texto, re, { tambien = [] } = {}) {
  for (const c of clausulas(texto)) {
    const p = ' ' + plano(c).replace(/[^a-z0-9$.,:;!? ]+/g, ' ').replace(/\s+/g, ' ') + ' ';
    const m = p.match(re);
    if (!m) continue;
    const mod = modalidad(c, m.index);
    if (mod === 'afirmado' || tambien.includes(mod)) return { m, clausula: c, modalidad: mod };
  }
  return null;
}
