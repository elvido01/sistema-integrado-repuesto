// Luna 3.1 — EXAMEN DE APRENDIZAJE: 53 consultas sintéticas sobre el inventario REAL de Repuestos Morla (solo lectura).
//   A = motor sin conocimiento (como hoy en producción)      B = mismo motor con conocimiento DE PRUEBA (ids «lab-…»)
// El conocimiento de prueba vive SOLO en este archivo: no se escribe en la base ni en el banco comercial.
// Motor determinista (sin IA, sin costo). Cada caso declara qué debe pasar en B; se registra también si A lo cumplía.
//   node scripts/luna31/examen-aprendizaje.mjs        → docs/evidencias/luna31/examen-aprendizaje.json
import { writeFileSync } from 'node:fs';
import { conversar, fuente, consultasHechas, MORLA } from './inventario-lectura.mjs';
import { indiceConocimiento } from '../../supabase/functions/_shared/luna31/conocimiento.mjs';
import { clasificarContexto, adjuntoPermitido } from '../../supabase/functions/_shared/luna2925/contexto.mjs';

const OTRA = '11111111-1111-1111-1111-111111111111';
const E = (id, expresion, interpretacion, relacion = 'sinonimo_exacto', estado = 'aprobada', tenant = MORLA) =>
  ({ id, tenant_id: tenant, tipo: 'expresion', estado, version: 1, datos: { expresion, interpretacion, relacion, ambito: 'pieza' } });
// Conocimiento de prueba (lo que un administrador enseñaría desde el Centro). Incluye a propósito filas que NO deben usarse.
const PRUEBA = {
  conocimientos: [
    { id: 'lab-moto-stryker', tenant_id: MORLA, tipo: 'moto', estado: 'aprobada', version: 1, datos: { marca: 'tvs', modelo: 'stryker 125', alias: ['stryker', 'striker', 'strayker', 'estraiker'] } },
    { id: 'lab-fam-centro', tenant_id: MORLA, tipo: 'familia', estado: 'aprobada', version: 1, datos: { concepto: 'embrague', exigir: ['centro'], buscar: ['centro cloche', 'centro clutch'], regla: 'preguntar_variante', modelos: ['stryker 125'] } },
    { id: 'lab-aso-centro', tenant_id: MORLA, tipo: 'asociacion', estado: 'aprobada', version: 1, datos: { concepto: 'embrague', exigir: ['centro'], modelos: ['stryker 125'], productos: [{ codigo: '004022' }, { codigo: '005972' }], precio: 1 } },
    E('lab-s-cerebro', 'cerebro', 'cdi'), E('lab-s-maneta', 'maneta', 'manecilla'), E('lab-s-corona', 'corona', 'catalina'),
    E('lab-s-posapies', 'posapies', 'estribos'), E('lab-s-chicharra', 'chicharra', 'bocina', 'coloquial'), E('lab-s-suelas', 'suelas del freno', 'bandas de freno', 'coloquial'),
    // No deben usarse:
    E('lab-x-desactivado', 'chivo', 'carburador', 'sinonimo_exacto', 'desactivada'), E('lab-x-rechazado', 'pajarito', 'bujia', 'sinonimo_exacto', 'rechazada'),
    E('lab-x-conflicto-a', 'pana', 'tapa', 'sinonimo_exacto', 'en_conflicto'), E('lab-x-conflicto-b', 'pana', 'goma', 'sinonimo_exacto', 'en_conflicto'),
    E('lab-x-pendiente', 'guayo', 'filtro', 'sinonimo_exacto', 'pendiente'), E('lab-x-otra-empresa', 'chulo', 'cdi', 'sinonimo_exacto', 'aprobada', OTRA),
    E('lab-x-relacionado', 'tapa lateral', 'parrilla', 'componente_relacionado'),
    { id: 'lab-aso-inexistente', tenant_id: MORLA, tipo: 'asociacion', estado: 'aprobada', version: 1, datos: { concepto: 'espejo', exigir: [], expresiones: ['espejo'], modelos: ['cg150'], productos: [{ codigo: 'NOEXISTE-31' }] } },
  ],
  compatibilidades: [
    { id: 'lab-c-stryker', tenant_id: MORLA, estado: 'aprobada', codigo: '005972', modelo: 'STRYKER 125', relacion: 'compatible' },
    { id: 'lab-c-parrilla-no', tenant_id: MORLA, estado: 'aprobada', codigo: 'G150-NQ', modelo: 'CG150', relacion: 'no_compatible' },
    { id: 'lab-c-pendiente', tenant_id: MORLA, estado: 'pendiente', codigo: 'I-5925', modelo: 'CG150', relacion: 'compatible' },
  ],
};
const IX = indiceConocimiento(PRUEBA, { tenant: MORLA });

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

P['004022'] = await precioDe('004022');
P['005972'] = await precioDe('005972');
const t0 = Date.now();
const res = [];
// Una lectura del inventario que falla (red) se vería como «no encontrado»: se repite el caso y se cuenta.
let reintentos = 0;
const falloLectura = (c) => (c.r.busquedas || []).some((b) => (b.niveles || []).some((n) => n.error || n.resultados == null));
async function correr(q, op) { for (let i = 0; ; i++) { const c = await conversar([q], op); if (!falloLectura(c) || i >= 3) return c; reintentos++; } }
for (const k of CASOS) {
  let a = await correr(k.q, {});
  let b = await correr(k.q, { conocimiento: IX });
  // Casos que deben salir IGUALES: si difieren, se repiten los dos (una lectura caída no se ve como error del motor).
  for (let i = 0; /mismo\(c, a\)/.test(String(k.ok)) && !mismo(b, a) && i < 2; i++) { reintentos++; a = await correr(k.q, {}); b = await correr(k.q, { conocimiento: IX }); }
  const ra = (() => { try { return !!k.ok(a, a); } catch { return false; } })();
  const rb = (() => { try { return !!k.ok(b, a); } catch { return false; } })();
  res.push({ id: k.id, grupo: k.grupo, consulta: k.q, espera: k.espera, A: { pasa: ra, decision: a.turnos.at(-1).decision, lineas: lineas(a), texto: texto(a).slice(0, 260) },
    B: { pasa: rb, decision: b.turnos.at(-1).decision, lineas: lineas(b), texto: texto(b).slice(0, 260), conocimiento_usado: usados(b) } });
}
// Privacidad con conocimiento encendido: nada cambia antes del motor (el conocimiento entra DESPUÉS de la capa de privacidad).
const priv = [
  { id: 'V1', caso: 'contacto personal escribe un pedido', ok: clasificarContexto({ texto: '¿Tiene el centro del clutch para una Stryker?', modo: 'personal' }).decision === 'silencio' },
  { id: 'V2', caso: 'solo atención humana', ok: clasificarContexto({ texto: 'la corona de la CG150', modo: 'solo_humano' }).decision === 'silencio' },
  { id: 'V3', caso: 'foto de contacto protegido', ok: adjuntoPermitido({ pre: { existe: true, protegido: true, fuente: 'contacto', modo: 'personal', activo: true }, tipo: 'image' }).permitido === false },
];
for (const v of priv) res.push({ id: v.id, grupo: 'Privacidad con conocimiento encendido', consulta: '(sintética)', espera: 'silencio / sin IA', A: { pasa: v.ok }, B: { pasa: v.ok } });

const pasanB = res.filter((r) => r.B.pasa).length, pasanA = res.filter((r) => r.A.pasa).length;
const grupos = {};
for (const r of res) { const g = (grupos[r.grupo] ||= { casos: 0, A: 0, B: 0 }); g.casos++; g.A += r.A.pasa ? 1 : 0; g.B += r.B.pasa ? 1 : 0; }
const out = { generado: new Date().toISOString(), tipo: 'motor determinista (sin IA, sin costo) sobre inventario REAL de Morla en solo lectura; conocimiento de prueba solo en memoria',
  costo_usd: 0, consultas_lectura: consultasHechas(), reintentos_por_lectura_fallida: reintentos, ms: Date.now() - t0, precios_hoy: P, total: res.length,
  A_sin_conocimiento: `${pasanA}/${res.length}`, B_con_conocimiento: `${pasanB}/${res.length}`,
  mejoraron: res.filter((r) => r.B.pasa && !r.A.pasa).map((r) => r.id), empeoraron: res.filter((r) => !r.B.pasa && r.A.pasa).map((r) => r.id), fallan_en_B: res.filter((r) => !r.B.pasa).map((r) => r.id),
  grupos, conocimiento_de_prueba: { filas: PRUEBA.conocimientos.length + PRUEBA.compatibilidades.length, en_indice: { diccionario: IX.diccionario.length, familias: IX.familias.length, asociaciones: IX.asociaciones.length, compat: IX.compat.length } },
  casos: res };
writeFileSync('docs/evidencias/luna31/examen-aprendizaje.json', JSON.stringify(out, null, 2) + '\n');
console.log(`A ${pasanA}/${res.length} · B ${pasanB}/${res.length} · mejoraron ${out.mejoraron.length} · empeoraron ${out.empeoraron.join(',') || '0'} · fallan B: ${out.fallan_en_B.join(',') || 'ninguno'}`);
for (const r of res.filter((x) => !x.B.pasa)) console.log(r.id, r.consulta, '→', r.B.decision, JSON.stringify(r.B.lineas), r.B.texto.slice(0, 160), JSON.stringify(r.B.conocimiento_usado));
