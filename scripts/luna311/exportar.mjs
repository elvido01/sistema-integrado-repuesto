// Luna 3.1.1 — evidencia de los exámenes de aprendizaje con GPT-6 Luna real. SOLO LEE la base; no llama a ningún modelo.
//   node scripts/luna311/exportar.mjs
// Toma el último examen COMPLETADO de cada tipo nuevo. Lo que no corrió dice NO EJECUTADO.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { sql } from '../luna2923c/nube.mjs';
import { evaluarAprendizaje54, evaluarGeneralizacion, evaluarStryker, evaluarIntegral } from './evaluar.mjs';

const DIR = 'docs/evidencias/luna311';
mkdirSync(DIR, { recursive: true });
const uno = async (c) => (await sql(`select (${c}) r`))[0].r;
const TIPOS = ['aprendizaje54', 'generalizacion20', 'stryker311', 'integral311'];
const E = await uno(`select json_agg(json_build_object('id', id, 'codigo', codigo, 'tipo', tipo, 'estado', estado, 'creado_en', creado_en, 'cerrado_en', terminado_en, 'version', version_codigo, 'huella', huella_codigo) order by codigo)
  from luna_lab.examenes where tipo in (${TIPOS.map((t) => `'${t}'`).join(',')})`).catch(async () =>
  uno(`select json_agg(json_build_object('id', id, 'codigo', codigo, 'tipo', tipo, 'estado', estado, 'creado_en', creado_en) order by codigo) from luna_lab.examenes where tipo in (${TIPOS.map((t) => `'${t}'`).join(',')})`));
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
  'por_estado', (select json_object_agg(estado, n) from (select estado, count(*) n from luna_lab.llamadas where examen_id = '${id}' group by 1) y),
  'modelos', array_agg(distinct modelo_respuesta) filter (where modelo_respuesta is not null)) from luna_lab.llamadas where examen_id = '${id}'`);

const EVAL = { aprendizaje54: evaluarAprendizaje54, generalizacion20: evaluarGeneralizacion, stryker311: evaluarStryker, integral311: evaluarIntegral };
const salida = {};
for (const t of TIPOS) {
  const e = ult[t];
  if (!e) { salida[t] = { estado: 'NO EJECUTADO' }; continue; }
  const U = await unidades(e.id);
  const R = Object.fromEntries(U.filter((u) => u.estado === 'COMPLETADO').map((u) => [u.clave, u.resultado]));
  const ll = await llamadas(e.id);
  // Llamadas por unidad: lo que dijo el proveedor (nuevas vs reutilizadas de la caché).
  const usoUnidades = U.reduce((s, u) => ({ llamadas: s.llamadas + (u.resultado?.uso?.llamadas || 0), reutilizadas: s.reutilizadas + (u.resultado?.uso?.reutilizadas || 0) }), { llamadas: 0, reutilizadas: 0 });
  salida[t] = { examen: e.codigo, estado: e.estado, unidades: U.length, completadas: Object.keys(R).length, errores: U.filter((u) => u.error).map((u) => ({ clave: u.clave, error: u.error })),
    llamadas_base: ll, uso_unidades: usoUnidades, evaluacion: EVAL[t](R), crudo: R };
}
for (const t of TIPOS) writeFileSync(join(DIR, `crudo-${t}.json`), JSON.stringify(salida[t], null, 1));
const corto = Object.fromEntries(Object.entries(salida).map(([t, x]) => [t, { examen: x.examen, estado: x.estado, unidades: x.unidades, llamadas: x.llamadas_base, uso_unidades: x.uso_unidades,
  totales: x.evaluacion ? (x.evaluacion.totales || { aprobados: x.evaluacion.aprobados, total: x.evaluacion.total }) : null }]));
console.log(JSON.stringify(corto, null, 1));
