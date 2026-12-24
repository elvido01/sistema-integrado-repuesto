// Luna 3.1.2 — evidencia de los exámenes con GPT-6 Luna real. SOLO LEE la base; no llama a ningún modelo.
//   node scripts/luna312/exportar.mjs
// Toma el último examen COMPLETADO de cada tipo, solo si se creó en 3.1.2 (desde DESDE). Lo que no corrió dice NO EJECUTADO.
// Los tipos de 3.1.1 se califican con su evaluador congelado (scripts/luna311/evaluar.mjs); los 3.1.2 con scripts/luna312/evaluar312.mjs.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { sql } from '../luna2923c/nube.mjs';
import { evaluarAprendizaje54, evaluarGeneralizacion, evaluarStryker, evaluarIntegral } from '../luna311/evaluar.mjs';
import { calificar312 } from './evaluar312.mjs';

const DIR = 'docs/evidencias/luna312';
const DESDE = process.env.DESDE || '2026-12-24T20:56:00Z';
mkdirSync(DIR, { recursive: true });
const uno = async (c) => (await sql(`select (${c}) r`))[0].r;
const TIPOS = ['stryker312', 'compat312', 'generalizacion312', 'aprendizaje54', 'generalizacion20', 'stryker311', 'integral311', 'examen100', 'examen20', 'morla'];
const E = await uno(`select json_agg(json_build_object('id', id, 'codigo', codigo, 'tipo', tipo, 'estado', estado, 'creado_en', creado_en, 'version', version_motor, 'huella', huella) order by creado_en)
  from luna_lab.examenes where creado_en >= '${DESDE}' and tipo in (${TIPOS.map((t) => `'${t}'`).join(',')})`);
const ult = {};
for (const e of E || []) if (e.estado === 'COMPLETADO') ult[e.tipo] = e;
const unidades = async (id) => {
  const f = [];
  for (let i = 0; ; i += 20) {
    const x = await uno(`select coalesce(json_agg(x order by x.orden), '[]') from (select orden, clave, estado, veredicto, error, resultado from luna_lab.unidades where examen_id = '${id}' order by orden limit 20 offset ${i}) x`);
    f.push(...x); if (x.length < 20) return f;
  }
};
const llamadas = async (id) => uno(`select json_build_object('cobradas', count(*) filter (where estado = 'cobrada'), 'reutilizadas_cache', count(*) filter (where estado <> 'cobrada'),
  'oficial_usd', coalesce(sum(costo_oficial_usd) filter (where estado = 'cobrada'), 0), 'conservador_usd', coalesce(sum(costo_usd) filter (where estado = 'cobrada'), 0),
  'tokens_entrada', coalesce(sum((usage->>'prompt_tokens')::numeric) filter (where estado = 'cobrada'), 0), 'tokens_salida', coalesce(sum((usage->>'completion_tokens')::numeric) filter (where estado = 'cobrada'), 0),
  'modelos', array_agg(distinct modelo_respuesta) filter (where modelo_respuesta is not null)) from luna_lab.llamadas where examen_id = '${id}'`).catch(() =>
  uno(`select json_build_object('cobradas', count(*) filter (where estado = 'cobrada'), 'reutilizadas_cache', count(*) filter (where estado <> 'cobrada'),
  'oficial_usd', coalesce(sum(costo_oficial_usd) filter (where estado = 'cobrada'), 0), 'conservador_usd', coalesce(sum(costo_usd) filter (where estado = 'cobrada'), 0),
  'modelos', array_agg(distinct modelo_respuesta) filter (where modelo_respuesta is not null)) from luna_lab.llamadas where examen_id = '${id}'`));

const resumen = (cal) => ({ aprobados: cal.filter((x) => x.aprobado).length, total: cal.length });
const EVAL = {
  aprendizaje54: evaluarAprendizaje54, generalizacion20: evaluarGeneralizacion, stryker311: evaluarStryker, integral311: evaluarIntegral,
  stryker312: (R, U) => { const c = calificar312('stryker312', U); return { totales: resumen(c), casos: c }; },
  compat312: (R, U) => { const c = calificar312('compat312', U); return { totales: resumen(c), casos: c }; },
  generalizacion312: (R, U) => { const c = calificar312('generalizacion312', U); const n = (m) => c.filter((x) => x[m]).length;
    return { totales: { A: n('A'), B: n('B'), total: c.length, mejoro: c.filter((x) => x.efecto === 'MEJORÓ').length, empeoro: c.filter((x) => x.efecto === 'EMPEORÓ').length }, casos: c }; },
};
// Para los 312 el calificador recibe la lista de resultados con su caso (y modo en generalización).
const lista312 = (tipo, R) => Object.entries(R).map(([clave, r]) => (tipo === 'generalizacion312' ? { ...r, modo: clave.split('-')[0], caso: clave.split('-')[1] } : { ...r, caso: clave }));

const salida = {};
for (const t of TIPOS) {
  const e = ult[t];
  if (!e) { salida[t] = { estado: 'NO EJECUTADO' }; continue; }
  const U = await unidades(e.id);
  const R = Object.fromEntries(U.filter((u) => u.estado === 'COMPLETADO').map((u) => [u.clave, u.resultado]));
  const ll = await llamadas(e.id);
  const usoUnidades = U.reduce((s, u) => ({ llamadas: s.llamadas + (u.resultado?.uso?.llamadas || 0), reutilizadas: s.reutilizadas + (u.resultado?.uso?.reutilizadas || 0) }), { llamadas: 0, reutilizadas: 0 });
  let evaluacion = null;
  try { evaluacion = EVAL[t] ? (t.endsWith('312') ? EVAL[t](R, lista312(t, R)) : EVAL[t](R)) : { veredictos: U.map((u) => ({ clave: u.clave, veredicto: u.veredicto })) }; } catch (err) { evaluacion = { error: String(err.message || err) }; }
  salida[t] = { examen: e.codigo, version: e.version, estado: e.estado, unidades: U.length, completadas: Object.keys(R).length, errores: U.filter((u) => u.error).map((u) => ({ clave: u.clave, error: u.error })),
    llamadas_base: ll, uso_unidades: usoUnidades, evaluacion, crudo: R };
}
for (const t of TIPOS) writeFileSync(join(DIR, `crudo-${t}.json`), JSON.stringify(salida[t], null, 1) + '\n');
const corto = Object.fromEntries(Object.entries(salida).map(([t, x]) => [t, { examen: x.examen, estado: x.estado, unidades: x.unidades, llamadas: x.llamadas_base, uso_unidades: x.uso_unidades,
  totales: x.evaluacion ? (x.evaluacion.totales || (x.evaluacion.aprobados != null ? { aprobados: x.evaluacion.aprobados, total: x.evaluacion.total } : x.evaluacion.error ? { error: x.evaluacion.error } : null)) : null }]));
writeFileSync(join(DIR, 'resumen-gpt.json'), JSON.stringify(corto, null, 1) + '\n');
console.log(JSON.stringify(corto, null, 1));
