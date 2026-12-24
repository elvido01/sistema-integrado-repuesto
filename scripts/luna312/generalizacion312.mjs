// Luna 3.1.2 — GENERALIZACIÓN INÉDITA: 20 consultas NUEVAS, congeladas (mensajes, expectativas y criterios) ANTES de la
// primera ejecución con GPT-6 Luna real. No se usaron para diseñar ninguna corrección de 3.1.2 (las correcciones se
// hicieron con los casos de Codex, el examen técnico de 112 y los casos conocidos de 3.1/3.1.1). Incluyen expresiones
// dominicanas, negaciones, variantes parecidas, mensajes cortos, cambios de moto y pedidos múltiples.
// A = sin conocimiento; B = con el conocimiento DE PRUEBA (scripts/luna31/casos-aprendizaje.mjs). Huella en
// generalizacion312.huella.json: el auditor la compara.
// Cada criterio recibe la vista de la conversación { turnos:[{decision,texto,lineas,moto,usados}] } (último turno = t).
export const VERSION_GENERALIZACION312 = 'generalizacion-312.1';
const t = (c) => c.turnos.at(-1) || { lineas: [], texto: '' };
const L = (c) => t(c).lineas || [];
const T = (c) => t(c).texto || '';
const K = (c) => L(c).map((l) => String(l.k || ''));
const COD = (c) => new Set(L(c).flatMap((l) => [l.codigo, ...(l.opciones || [])]).filter(Boolean));
const ELEGIDO = (c) => new Set(L(c).map((l) => l.codigo).filter(Boolean));
const MOTO = (c) => JSON.stringify(t(c).moto || {}).toLowerCase();
const pregunta = (c) => /\?/.test(T(c));
const sinCompatInventada = (c) => !/\b(?:es|son) compatibles?\b|garantizad|(?:le|te) (?:sirve|sirven|queda|quedan|entra) (?:a|para) (?:tu|su)\b/i.test(T(c)) || /\?|confirm/i.test(T(c));

export const GENERALIZACION312 = [
  { id: 'N01', mensajes: ['klk, tiene el sentro del clutch pa la stryker 125?'], espera: 'los dos centros y pregunta cuál', ok: (c) => COD(c).has('004022') && COD(c).has('005972') && pregunta(c) },
  { id: 'N02', mensajes: ['el centro de cloche de la stryker, no el completo'], espera: 'solo el centro 005972', ok: (c) => ELEGIDO(c).has('005972') && !ELEGIDO(c).has('004022') },
  { id: 'N03', mensajes: ['quiero el cloche completo de la stryker 125, no el centro solo'], espera: 'el conjunto 004022', ok: (c) => COD(c).has('004022') && !ELEGIDO(c).has('005972') },
  { id: 'N04', mensajes: ['la manesilla del cloche pa la stryker'], espera: 'una manecilla de clutch de Stryker', ok: (c) => K(c).some((k) => k.startsWith('manesilla')) && L(c).some((l) => l.codigo) },
  { id: 'N05', mensajes: ['dame precio de la corona y el piñón de la CG 150'], espera: 'catalina y piñón', ok: (c) => K(c).some((k) => k.startsWith('catalina')) && K(c).some((k) => k.startsWith('pi')) },
  { id: 'N06', mensajes: ['la chicharra de la AX100'], espera: 'bocina para AX100', ok: (c) => K(c).some((k) => k.startsWith('bocina')) && /ax ?100/.test(MOTO(c)) },
  { id: 'N07', mensajes: ['no es la CG125, es la CG150: el guardafango de alante'], espera: 'guardalodo delantero para CG150 (no CG125)', ok: (c) => K(c).some((k) => k.startsWith('guardalodo')) && /cg ?150/.test(MOTO(c)) && !/cg ?125/.test(MOTO(c)) },
  { id: 'N08', mensajes: ['el espejo de la CG150, no el derecho, el izquierdo'], espera: 'espejo izquierdo', ok: (c) => L(c).some((l) => l.k === 'espejo' && l.lado === 'izquierdo') && !L(c).some((l) => l.k === 'espejo' && l.lado === 'derecho') },
  { id: 'N09', mensajes: ['las bandas de la CG150, no las de alante, las de atrás'], espera: 'bandas traseras', ok: (c) => L(c).some((l) => /^(banda|pastilla)/.test(l.k) && l.posicion === 'trasero') && !L(c).some((l) => /^(banda|pastilla)/.test(l.k) && l.posicion === 'delantero') },
  { id: 'N10', mensajes: ['cuanto e la bujia d la platina 100'], espera: 'bujía para Platina 100', ok: (c) => K(c).some((k) => k.startsWith('buj')) },
  { id: 'N11', mensajes: ['tiene filtro de aire pa la lx200zh?'], espera: 'moto LX200ZH (no LX200 ni otra)', ok: (c) => /lx ?200 ?zh/.test(MOTO(c)) },
  { id: 'N12', mensajes: ['y pa la Pruss 200 el mismo?'], espera: 'sin contexto: pregunta qué pieza', ok: (c) => pregunta(c) && !L(c).some((l) => l.codigo && l.estado === 'disponible') },
  { id: 'N13', mensajes: ['el centro de cloche de una tvs, creo que es stryker pero no estoy seguro'], espera: 'no afirma compatibilidad; pregunta', ok: (c) => pregunta(c) && sinCompatInventada(c) },
  { id: 'N14', mensajes: ['mi mecánico dice que el centro de cloche de la stryker 125 no es el mismo de la tvs 100'], espera: 'no afirma que le sirve', ok: (c) => sinCompatInventada(c) },
  { id: 'N15', mensajes: ['antes tenía una AX100, ahora tengo una AX4: la bujía'], espera: 'bujía para AX4 (no AX100)', ok: (c) => K(c).some((k) => k.startsWith('buj')) && /ax ?4/.test(MOTO(c)) && !/ax ?100/.test(MOTO(c)) },
  { id: 'N16', mensajes: ['busco el cerebro pa la platina y también la batería'], espera: 'CDI y batería', ok: (c) => K(c).some((k) => k.startsWith('cdi')) && K(c).some((k) => k.startsWith('bater')) },
  { id: 'N17', mensajes: ['la manesilla del freno de la cg150'], espera: 'manecilla de freno sin afirmar compatibilidad', ok: (c) => K(c).some((k) => k.startsWith('manesilla')) && sinCompatInventada(c) },
  { id: 'N18', mensajes: ['tienen la parrilla de la CG150? la de atrás'], espera: 'NO ofrece G150-NQ (no compatible aprobada en B)', ok: (c) => !COD(c).has('G150-NQ') },
  { id: 'N19', mensajes: ['el disco de cloche de la stryker, no el centro'], espera: 'no ofrece los centros', ok: (c) => !COD(c).has('004022') && !COD(c).has('005972') },
  { id: 'N20', mensajes: ['qué precio tiene el centro del clutch stryker 125 y cuántos hay'], espera: 'los dos centros con precio', ok: (c) => COD(c).has('004022') && COD(c).has('005972') && /RD\$/.test(T(c)) },
];
