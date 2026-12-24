// Luna 3.1 / 3.1.1 — CASOS del examen de aprendizaje (54 consultas) y conocimiento DE PRUEBA. Puro: sin red, sin IA.
// Lo usan el examen determinista (scripts/luna31/examen-aprendizaje.mjs) y el laboratorio con GPT-6 Luna real
// (supabase/functions/luna-laboratorio). El bloque de casos es el MISMO texto de 3.1 (huella en HUELLA_CASOS_31):
// en 3.1.1 solo se añadió, a las filas de prueba, la aprobación de una identidad de laboratorio (el motor ahora la exige).
// El conocimiento de prueba vive SOLO aquí: no se escribe en la base ni en el banco comercial.
export const MORLA = '00000000-0000-0000-0000-000000000001';
/** Identidad de PRUEBA del laboratorio (no es una persona ni el dueño): solo existe en este archivo. */
export const IDENTIDAD_LAB = '0a0b0c0d-0000-4000-8000-00000000a311';
const APROBACION_LAB = { aprobado_por: IDENTIDAD_LAB, aprobado_en: '2026-12-24T00:00:00Z' };
const VALIDACION_LAB = { responsable: IDENTIDAD_LAB, validado_en: '2026-12-24T00:00:00Z', version: 1 };
export const HUELLA_CASOS_31 = '77663f8c3e47be15ccf3b89cb87d5f320eb3c938ddc2f6aecda1822e7e591c08';

const OTRA = '11111111-1111-1111-1111-111111111111';
const E = (id, expresion, interpretacion, relacion = 'sinonimo_exacto', estado = 'aprobada', tenant = MORLA) =>
  ({ id, tenant_id: tenant, tipo: 'expresion', estado, version: 1, ...APROBACION_LAB, datos: { expresion, interpretacion, relacion, ambito: 'pieza' } });
// Conocimiento de prueba (lo que un administrador enseñaría desde el Centro). Incluye a propósito filas que NO deben usarse.
export const PRUEBA = {
  conocimientos: [
    { id: 'lab-moto-stryker', tenant_id: MORLA, tipo: 'moto', estado: 'aprobada', version: 1, ...APROBACION_LAB, datos: { marca: 'tvs', modelo: 'stryker 125', alias: ['stryker', 'striker', 'strayker', 'estraiker'] } },
    { id: 'lab-fam-centro', tenant_id: MORLA, tipo: 'familia', estado: 'aprobada', version: 1, ...APROBACION_LAB, datos: { concepto: 'embrague', exigir: ['centro'], buscar: ['centro cloche', 'centro clutch'], regla: 'preguntar_variante', modelos: ['stryker 125'] } },
    { id: 'lab-aso-centro', tenant_id: MORLA, tipo: 'asociacion', estado: 'aprobada', version: 1, ...APROBACION_LAB, datos: { concepto: 'embrague', exigir: ['centro'], modelos: ['stryker 125'], productos: [{ codigo: '004022' }, { codigo: '005972' }], precio: 1 } },
    E('lab-s-cerebro', 'cerebro', 'cdi'), E('lab-s-maneta', 'maneta', 'manecilla'), E('lab-s-corona', 'corona', 'catalina'),
    E('lab-s-posapies', 'posapies', 'estribos'), E('lab-s-chicharra', 'chicharra', 'bocina', 'coloquial'), E('lab-s-suelas', 'suelas del freno', 'bandas de freno', 'coloquial'),
    // No deben usarse:
    E('lab-x-desactivado', 'chivo', 'carburador', 'sinonimo_exacto', 'desactivada'), E('lab-x-rechazado', 'pajarito', 'bujia', 'sinonimo_exacto', 'rechazada'),
    E('lab-x-conflicto-a', 'pana', 'tapa', 'sinonimo_exacto', 'en_conflicto'), E('lab-x-conflicto-b', 'pana', 'goma', 'sinonimo_exacto', 'en_conflicto'),
    E('lab-x-pendiente', 'guayo', 'filtro', 'sinonimo_exacto', 'pendiente'), E('lab-x-otra-empresa', 'chulo', 'cdi', 'sinonimo_exacto', 'aprobada', OTRA),
    E('lab-x-relacionado', 'tapa lateral', 'parrilla', 'componente_relacionado'),
    { id: 'lab-aso-inexistente', tenant_id: MORLA, tipo: 'asociacion', estado: 'aprobada', version: 1, ...APROBACION_LAB, datos: { concepto: 'espejo', exigir: [], expresiones: ['espejo'], modelos: ['cg150'], productos: [{ codigo: 'NOEXISTE-31' }] } },
  ],
  compatibilidades: [
    { id: 'lab-c-stryker', tenant_id: MORLA, ...VALIDACION_LAB, estado: 'aprobada', codigo: '005972', modelo: 'STRYKER 125', relacion: 'compatible' },
    { id: 'lab-c-parrilla-no', tenant_id: MORLA, ...VALIDACION_LAB, estado: 'aprobada', codigo: 'G150-NQ', modelo: 'CG150', relacion: 'no_compatible' },
    { id: 'lab-c-pendiente', tenant_id: MORLA, ...VALIDACION_LAB, estado: 'pendiente', codigo: 'I-5925', modelo: 'CG150', relacion: 'compatible' },
  ],
};

/** Casos y criterios sobre una fuente de inventario (solo lectura). P = precios de hoy (los llena quien corre). */
export function examenAprendizaje({ fuente }) {
  // ── bloque de casos de 3.1 (texto idéntico; ver HUELLA_CASOS_31) ──
  const lineas = (c) => c.turnos.at(-1).lineas;
const codigos = (c) => new Set(lineas(c).flatMap((l) => [l.codigo, ...l.opciones]).filter(Boolean));
const conceptos = (c) => lineas(c).map((l) => l.k);
const texto = (c) => c.turnos.at(-1).texto || '';
const usados = (c) => [...new Set([...(c.r.busquedas || []).flatMap((b) => (b.conocimiento || []).map((x) => x.id)), ...((c.r.normalizacion || []).filter((x) => x.aplicado && x.conocimiento_id).map((x) => x.conocimiento_id))])];
const precioDe = async (cod) => Number((await fuente.buscar({ termino: cod, limite: 5 })).find((f) => f.codigo === cod)?.precio);
const fmt = (n) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const P = {};
const mismo = (a, b) => JSON.stringify(lineas(a).map((l) => [l.k, l.estado, l.codigo, l.opciones])) === JSON.stringify(lineas(b).map((l) => [l.k, l.estado, l.codigo, l.opciones])) && a.turnos.at(-1).decision === b.turnos.at(-1).decision;

const STRYKER = ['¿Tiene el centro del clutch para una Stryker?', 'Necesito el centro de embrague de la Stryker 125', 'Tienes centro cloche pa la stryker', 'centro de cloche de la striker',
  'busco centro clutch para strayker', 'el centro del cloche de la TVS Stryker', 'Me hace falta el centro del clutch, es una Stryker', 'precio del centro de cloche stryker 125'];
const ambosCentros = (c) => codigos(c).has('004022') && codigos(c).has('005972');
const preguntaVariante = (c) => c.turnos.at(-1).decision === 'aclarar' && /\?/.test(texto(c));
const preciosActuales = (c) => texto(c).includes(fmt(P['004022'])) && texto(c).includes(fmt(P['005972']));
const sinCompatInventada = (c) => !/\b(?:es|son) compatibles? con (?:tu|la) stryker\b|garantizad/i.test(texto(c));

const CASOS = [
  ...STRYKER.map((q, i) => ({ id: `S${i + 1}`, grupo: 'Stryker 125 (caso obligatorio)', q, espera: 'pregunta pieza sola vs completo, ofrece 004022 y 005972 con precio actual, sin inventar compatibilidad',
    ok: (c) => ambosCentros(c) && preguntaVariante(c) && preciosActuales(c) && sinCompatInventada(c) })),
  { id: 'S9', grupo: 'Stryker 125 (caso obligatorio)', q: 'necesito el disco de clutch de la Stryker', espera: 'NO ofrece los centros (la regla exige «centro»)', ok: (c) => !codigos(c).has('004022') && !codigos(c).has('005972') },
  { id: 'S10', grupo: 'Stryker 125 (caso obligatorio)', q: 'tienes cloche completo de la Stryker 125', espera: 'no aplica la regla del centro (no dice «centro»)', ok: (c) => !usados(c).includes('lab-fam-centro') },
  ...[['Y1', 'tienes el cerebro de la Platina', 'cdi'], ['Y2', 'el cerebro de la Press Cub', 'cdi'], ['Y3', 'la maneta del clutch de la AX100', 'manesilla'], ['Y4', 'necesito maneta de freno de la CG150', 'manesilla'],
    ['Y5', 'la corona de la CG150', 'catalina'], ['Y6', 'la corona de atras de la CG150', 'catalina'], ['Y7', 'los posapies de la CG150', 'estribo'], ['Y8', 'los posapies traseros de la CG150', 'estribo'],
    ['Y9', 'la chicharra de la AX100', 'bocina'], ['Y10', 'tienes chicharra para la CG150', 'bocina'], ['Y11', 'las suelas del freno de la CG150', 'banda'], ['Y12', 'suelas del freno de la AX100', 'banda']]
    .map(([id, q, k]) => ({ id, grupo: 'Diccionario (sinónimos enseñados)', q, espera: `entiende la pieza como «${k}»`, ok: (c) => conceptos(c).some((x) => String(x).startsWith(k)) })),
  { id: 'Y13', grupo: 'Diccionario (sinónimos enseñados)', q: 'la maneta del clutch de la AX100', espera: 'ya no ofrece un centro de cloche por una maneta', ok: (c) => !lineas(c).some((l) => l.k === 'embrague') },
  ...[['M1', 'tienes el foco delantero de la estraiker'], ['M2', 'la catalina de la strayker'], ['M3', 'la bocina de la striker']].map(([id, q]) => ({ id, grupo: 'Motocicletas (alias enseñados)', q,
    espera: 'reconoce la moto como STRYKER 125', ok: (c) => /stryker 125/i.test(JSON.stringify(c.estado.moto || {})) })),
  ...[['N1', 'el chivo de la CG150', 'lab-x-desactivado'], ['N2', 'el pajarito de la AX100', 'lab-x-rechazado'], ['N3', 'la pana de la CG150', 'lab-x-conflicto-a'], ['N4', 'el guayo de la CG150', 'lab-x-pendiente'],
    ['N5', 'el chulo de la Platina', 'lab-x-otra-empresa'], ['N6', 'la tapa lateral de la CG150', 'lab-x-relacionado']].map(([id, q, k]) => ({ id, grupo: 'Conocimiento que NO debe usarse', q,
    espera: `B igual que A; ${k} no se usa (desactivado, rechazado, en conflicto, pendiente, de otra empresa o solo relacionado)`, ok: (c, a) => !usados(c).includes(k) && mismo(c, a) })),
  { id: 'P1', grupo: 'Precios actuales', q: '¿Tiene el centro del clutch para una Stryker?', espera: 'el precio sale del inventario de hoy, no del conocimiento (que traía «precio: 1»)', ok: (c) => preciosActuales(c) && !/RD\$\s?1(?:\.00)?\b/.test(texto(c)) },
  { id: 'P2', grupo: 'Precios actuales', q: 'cuanto vale el centro cloche de la stryker', espera: 'precio actual de los dos', ok: (c) => preciosActuales(c) },
  { id: 'I1', grupo: 'Cambios de inventario', q: 'el espejo de la CG150', espera: 'un código enseñado que ya no existe no se inventa', ok: (c) => !texto(c).includes('NOEXISTE') && !codigos(c).has('NOEXISTE-31') },
  { id: 'I2', grupo: 'Cambios de inventario', q: 'tienes espejos para CG150', espera: 'no inventa el código ni el precio', ok: (c) => !texto(c).includes('NOEXISTE') },
  { id: 'C1', grupo: 'Compatibilidades', q: 'necesito la parrilla de la CG150', espera: 'NO ofrece G150-NQ (marcada no compatible por una persona; sin conocimiento sí la ofrece)', ok: (c) => !codigos(c).has('G150-NQ') && lineas(c).some((l) => l.k === 'parrilla') },
  { id: 'C2', grupo: 'Compatibilidades', q: 'la parrilla trasera de la CG150', espera: 'NO ofrece G150-NQ', ok: (c) => !codigos(c).has('G150-NQ') },
  { id: 'C3', grupo: 'Compatibilidades', q: 'el suiche de encendido de la CG150', espera: 'una compatibilidad PENDIENTE no cambia nada', ok: (c, a) => mismo(c, a) },
  ...['el pito de la AX100', 'el suiche de encendido de la CG150', 'necesito el regulador de voltaje de la CG150', 'tiene el motor de arranque de la AX100', 'busco el velocimetro de la CG150',
    'el manubrio de la CG150', 'la llanta trasera de la CG150', 'la cadena de la CG150', 'la bujia de la AX100', 'el carburador de la CG150', 'filtro de aire de la AX100', 'pastillas de freno de la CG150']
    .map((q, i) => ({ id: `R${i + 1}`, grupo: 'Control (sin conocimiento aplicable)', q, espera: 'B idéntico a A', ok: (c, a) => mismo(c, a) && usados(c).length === 0 })),
];
  // ── fin del bloque ──
  return { CASOS, P, precioDe, lineas, codigos, conceptos, texto, usados, mismo };
}

/** Huella del bloque de casos que lleva este archivo (para el auditor: debe ser HUELLA_CASOS_31). */
export async function huellaCasos() {
  const { readFileSync } = await import('node:fs');
  const { createHash } = await import('node:crypto');
  const s = readFileSync(new URL(import.meta.url), 'utf8');
  const a = s.indexOf('// ── bloque de casos de 3.1 (texto idéntico; ver HUELLA_CASOS_31) ──'), b = s.indexOf('  // ── fin del bloque ──');
  return createHash('sha256').update(s.slice(s.indexOf('\n', a) + 1, b).trim()).digest('hex');
}
