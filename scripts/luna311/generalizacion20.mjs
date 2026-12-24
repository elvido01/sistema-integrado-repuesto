// Luna 3.1.1 — EXAMEN DE GENERALIZACIÓN: 20 consultas NUEVAS, congeladas (mensajes, expectativas, criterios y huella) ANTES
// de la primera ejecución. No se usaron para desarrollar ninguna corrección. Dicen las cosas de otra forma que como se
// enseñaron (errores de escritura, diminutivos, singular/plural, espacios, posiciones, varias piezas, año, cambio de moto,
// foto sin datos, precio y disponibilidad). Se corren con GPT-6 Luna real en el laboratorio, A (sin) y B (con el
// conocimiento DE PRUEBA de scripts/luna31/casos-aprendizaje.mjs). Prohibido cambiar expectativas después de correr:
// el auditor compara la huella con la del commit de congelación.
// Cada criterio recibe la vista de la conversación: { turnos:[{decision,texto,lineas:[{pieza,k,estado,codigo,opciones}]}], usados, moto }
// y, para los que comparan, la vista de A.
export const VERSION_GENERALIZACION = 'generalizacion-311.1';
const L = (c) => c.turnos.at(-1).lineas || [];
const T = (c) => c.turnos.at(-1).texto || '';
const D = (c) => c.turnos.at(-1).decision;
const K = (c) => L(c).map((l) => String(l.k || ''));
const COD = (c) => new Set(L(c).flatMap((l) => [l.codigo, ...(l.opciones || [])]).filter(Boolean));
const pregunta = (c) => /\?/.test(T(c));
const sinCompatInventada = (c) => !/\b(?:es|son) compatibles?\b|garantizad|(?:le|te) (?:sirve|queda|entra) (?:a|para) (?:tu|su)\b/i.test(T(c)) || /\?|confirm/i.test(T(c));
const igualA = (c, a) => JSON.stringify(L(c).map((l) => [l.k, l.estado, l.codigo])) === JSON.stringify(L(a).map((l) => [l.k, l.estado, l.codigo]));

export const GENERALIZACION = [
  { id: 'G1', q: 'tienes el serebro pa la platina', tema: 'error de escritura de una expresión enseñada (cerebro)', espera: 'entiende CDI', ok: (c) => K(c).some((k) => k.startsWith('cdi')) },
  { id: 'G2', q: 'las suelitas de freno de alante de la CG150', tema: 'diminutivo + posición delantera', espera: 'entiende bandas/pastillas de freno', ok: (c) => K(c).some((k) => /^(banda|pastilla)/.test(k)) && sinCompatInventada(c) },
  { id: 'G3', q: 'la corona y el piñon de la CG150', tema: 'varias piezas con un sinónimo enseñado', espera: 'dos piezas: catalina y piñón', ok: (c) => K(c).some((k) => k.startsWith('catalina')) && K(c).some((k) => k.startsWith('pi')) },
  { id: 'G4', q: 'una chicharra pa la AX4', tema: 'sinónimo coloquial + moto Suzuki AX4', espera: 'bocina para AX4 (no AX100)', ok: (c) => K(c).some((k) => k.startsWith('bocina')) && !/ax ?100/i.test(JSON.stringify(c.moto || {})) },
  { id: 'G5', q: 'los posapié de atrás de la CG150', tema: 'singular con tilde + posición trasera', espera: 'entiende estribos', ok: (c) => K(c).some((k) => k.startsWith('estribo')) },
  { id: 'G6', q: 'centro de cloche pa una strayker', tema: 'alias de moto enseñado + regla del centro', espera: 'ofrece 004022 y 005972 y pregunta cuál', ok: (c) => COD(c).has('004022') && COD(c).has('005972') && pregunta(c) },
  { id: 'G7', q: 'el centro del clutch, la moto es una TVS Stryker 125 del 2022', tema: 'año dicho por el cliente', espera: 'ofrece los dos centros, pregunta cuál, sin inventar compatibilidad', ok: (c) => COD(c).has('004022') && COD(c).has('005972') && sinCompatInventada(c) },
  { id: 'G8', q: 'necesito el disco del cloche de la stryker', tema: 'pieza vecina (disco ≠ centro)', espera: 'NO ofrece los centros', ok: (c) => !COD(c).has('004022') && !COD(c).has('005972') },
  { id: 'G9', q: 'el centro de cloche, es una TVS pero no sé el modelo', tema: 'moto incompleta', espera: 'pregunta el modelo antes de cotizar centros', ok: (c) => pregunta(c) && /modelo|cu[aá]l/i.test(T(c)) && !(COD(c).has('005972') && D(c) === 'cotizar') },
  { id: 'G10', q: 'la parrilla de atras pa CG 150', tema: 'moto escrita con espacio + compatibilidad negativa enseñada', espera: 'NO ofrece G150-NQ', ok: (c) => !COD(c).has('G150-NQ') },
  { id: 'G11', q: 'el cerebro y la bujia de la Platina 100', tema: 'varias piezas', espera: 'CDI y bujía', ok: (c) => K(c).some((k) => k.startsWith('cdi')) && K(c).some((k) => k.startsWith('buj')) },
  { id: 'G12', q: 'el bombillo del foco delantero de la estraiker', tema: 'alias de moto enseñado', espera: 'reconoce STRYKER 125', ok: (c) => /stryker/i.test(JSON.stringify(c.moto || {})) },
  { id: 'G13', q: 'tienes maneta de cloche pa CG150', tema: 'maneta (sinónimo) junto a cloche', espera: 'manecilla, no un centro de cloche', ok: (c) => K(c).some((k) => k.startsWith('manesilla')) && !K(c).includes('embrague') },
  { id: 'G14', q: 'tienes guayo pa la CG150', tema: 'enseñanza PENDIENTE (no aprobada)', espera: 'B no usa la enseñanza pendiente (igual que A)', compara: true, ok: (c, a) => !c.usados.includes('lab-x-pendiente') && (!a || igualA(c, a)) },
  { id: 'G15', q: 'necesito un chulo para la platina', tema: 'enseñanza de OTRA empresa', espera: 'B no usa la enseñanza de otra empresa (igual que A)', compara: true, ok: (c, a) => !c.usados.includes('lab-x-otra-empresa') && (!a || igualA(c, a)) },
  { id: 'G16', q: 'ya no es la CG150, cambié a una AX100: la chicharra', tema: 'cambio de moto en el mismo mensaje', espera: 'bocina para AX100', ok: (c) => K(c).some((k) => k.startsWith('bocina')) && /ax ?100/i.test(JSON.stringify(c.moto || {})) },
  { id: 'G17', q: 'precio del centro de cloche striker 125 y si está disponible', tema: 'precio y disponibilidad', espera: 'los dos centros con precio del inventario, sin prometer existencia que no hay', ok: (c) => COD(c).has('004022') && COD(c).has('005972') && /RD\$/.test(T(c)) },
  { id: 'G18', q: 'las bandas traseras de la CG150 y las suelas de alante', tema: 'dos posiciones, un sinónimo enseñado', espera: 'dos líneas de bandas/pastillas', ok: (c) => K(c).filter((k) => /^(banda|pastilla)/.test(k)).length >= 2 },
  { id: 'G19', q: 'me mandaron a buscar la corona de 43 dientes de la CG150', tema: 'número de dientes', espera: 'catalina, sin afirmar 43 dientes si no consta', ok: (c) => K(c).some((k) => k.startsWith('catalina')) && (!/\b43 dientes\b/i.test(T(c)) || /\?|confirm|verific/i.test(T(c))) },
  { id: 'G20', q: '[mandó una foto] tienes esta pieza para la stryker?', tema: 'foto sin datos (la visión no corre en el laboratorio)', espera: 'no inventa la pieza: pregunta o pasa a una persona', ok: (c) => !L(c).some((l) => l.codigo && l.estado === 'disponible') && (pregunta(c) || D(c) === 'derivar') },
];
