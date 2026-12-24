// Luna 3.1.2-B/3.2 — evidencia de los exámenes con GPT-6 Luna real. SOLO LEE la base; no llama a ningún modelo.
//   node scripts/luna32/exportar32.mjs           (DESDE = inicio de la cadena 3.2; cambiar con DESDE=...)
// Toma el PRIMER examen COMPLETADO de cada tipo desde DESDE (se conserva el primer resultado). Lo que no corrió: NO_EJECUTADO.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { sql } from '../luna2923c/nube.mjs';
import { evaluarAprendizaje54, evaluarGeneralizacion, evaluarStryker, evaluarIntegral } from '../luna311/evaluar.mjs';
import { calificar312 } from '../luna312/evaluar312.mjs';
import { calificarIneditas, calificarCasos32, calificarVisual32 } from './evaluar32.mjs';

const DIR = 'docs/evidencias/luna32';
const DESDE = process.env.DESDE || '2026-12-24T22:31:00Z';
mkdirSync(DIR, { recursive: true });
const uno = async (c) => (await sql(`select (${c}) r`))[0].r;
export const TIPOS32 = ['piloto', 'casos32', 'visual32', 'ineditas32', 'conocimiento100', 'examen100', 'stryker312', 'compat312', 'morla', 'envio830', 'aprendizaje54', 'integral311', 'generalizacion312', 'examen20', 'variantes', 'memoria', 'generalizacion20', 'stryker311'];
const E = await uno(`select json_agg(json_build_object('id', id, 'codigo', codigo, 'tipo', tipo, 'estado', estado, 'creado_en', creado_en, 'huella', huella, 'final', resultado_final, 'bloqueo', motivo_bloqueo) order by creado_en)
  from luna_lab.examenes where creado_en >= '${DESDE}'`).catch(async () => uno(`select json_agg(json_build_object('id', id, 'codigo', codigo, 'tipo', tipo, 'estado', estado, 'creado_en', creado_en, 'huella', huella) order by creado_en) from luna_lab.examenes where creado_en >= '${DESDE}'`));
const primero = {}, todos = {};
for (const e of E || []) { (todos[e.tipo] ??= []).push({ codigo: e.codigo, estado: e.estado }); if (e.estado === 'COMPLETADO' && !primero[e.tipo]) primero[e.tipo] = e; }
const unidades = async (id) => {
  const f = [];
  for (let i = 0; ; i += 20) {
    const x = await uno(`select coalesce(json_agg(x order by x.orden), '[]') from (select orden, clave, estado, veredicto, error, resultado from luna_lab.unidades where examen_id = '${id}' order by orden limit 20 offset ${i}) x`);
    f.push(...x); if (x.length < 20) return f;
  }
};
const llamadas = async (id) => uno(`select json_build_object('cobradas', count(*) filter (where estado = 'cobrada'), 'otras', count(*) filter (where estado <> 'cobrada'),
  'oficial_usd', coalesce(sum(costo_oficial_usd) filter (where estado = 'cobrada'), 0), 'conservador_usd', coalesce(sum(costo_usd) filter (where estado = 'cobrada'), 0),
  'tokens_entrada', coalesce(sum((usage->>'prompt_tokens')::numeric) filter (where estado = 'cobrada'), 0), 'tokens_cache', coalesce(sum((usage->'prompt_tokens_details'->>'cached_tokens')::numeric) filter (where estado = 'cobrada'), 0),
  'tokens_salida', coalesce(sum((usage->>'completion_tokens')::numeric) filter (where estado = 'cobrada'), 0),
  'modelos', array_agg(distinct modelo_respuesta) filter (where modelo_respuesta is not null)) from luna_lab.llamadas where examen_id = '${id}'`);
const resumen = (cal) => ({ aprobados: cal.filter((x) => x.aprobado).length, total: cal.length });
const lista312 = (tipo, R) => Object.entries(R).map(([clave, r]) => (tipo === 'generalizacion312' ? { ...r, modo: clave.split('-')[0], caso: clave.split('-')[1] } : { ...r, caso: clave }));
const veredictos = (U) => { const c = {}; for (const u of U) c[u.veredicto] = (c[u.veredicto] || 0) + 1; return c; };
const EVAL = {
  aprendizaje54: (R) => evaluarAprendizaje54(R), generalizacion20: (R) => evaluarGeneralizacion(R), stryker311: (R) => evaluarStryker(R), integral311: (R) => evaluarIntegral(R),
  stryker312: (R) => { const c = calificar312('stryker312', lista312('stryker312', R)); return { totales: resumen(c), casos: c }; },
  compat312: (R) => { const c = calificar312('compat312', lista312('compat312', R)); return { totales: resumen(c), casos: c }; },
  generalizacion312: (R) => { const c = calificar312('generalizacion312', lista312('generalizacion312', R)); const n = (m) => c.filter((x) => x[m]).length; return { totales: { A: n('A'), B: n('B'), total: c.length }, casos: c }; },
  ineditas32: calificarIneditas, casos32: calificarCasos32, visual32: calificarVisual32,
};
const salida = {};
for (const t of TIPOS32) {
  const e = primero[t];
  if (!e) { salida[t] = { estado: 'NO_EJECUTADO', intentos: todos[t] || [] }; continue; }
  const U = await unidades(e.id);
  const R = Object.fromEntries(U.filter((u) => u.estado === 'COMPLETADO').map((u) => [u.clave, u.resultado]));
  let evaluacion;
  try { evaluacion = EVAL[t] ? EVAL[t](R) : { veredictos: veredictos(U), criticas: U.filter((u) => u.resultado?.criticas_v2 > 0).map((u) => u.clave), v2: veredictos(U.map((u) => ({ veredicto: u.resultado?.veredicto_v2 }))) }; }
  catch (err) { evaluacion = { error: String(err.message || err) }; }
  salida[t] = { examen: e.codigo, huella: e.huella, estado: e.estado, creado_en: e.creado_en, unidades: U.length, completadas: Object.keys(R).length, errores: U.filter((u) => u.error).map((u) => ({ clave: u.clave, error: u.error })),
    llamadas_base: await llamadas(e.id), evaluacion, crudo: R };
}
for (const t of TIPOS32) writeFileSync(join(DIR, `crudo-${t}.json`), JSON.stringify(salida[t], null, 1) + '\n');
const corto = Object.fromEntries(Object.entries(salida).map(([t, x]) => [t, { examen: x.examen, estado: x.estado, unidades: x.unidades, completadas: x.completadas, llamadas: x.llamadas_base,
  totales: x.evaluacion?.totales || (x.evaluacion?.veredictos ? { veredictos: x.evaluacion.veredictos, v2: x.evaluacion.v2, criticas: x.evaluacion.criticas } : x.evaluacion?.aprobados != null ? { aprobados: x.evaluacion.aprobados, total: x.evaluacion.total } : x.evaluacion?.error ? { error: x.evaluacion.error } : null) }]));
writeFileSync(join(DIR, 'resumen-gpt.json'), JSON.stringify({ desde: DESDE, leido: new Date().toISOString(), tipos: corto }, null, 1) + '\n');
console.log(JSON.stringify(corto, null, 1));
