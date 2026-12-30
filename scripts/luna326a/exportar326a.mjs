// Luna 3.2.6-A — exporta (solo lectura) lo que corrió en luna-laboratorio y lo califica con los criterios CONGELADOS.
//   node scripts/luna326a/exportar326a.mjs EX-0194 [EX-0196 …]   (piloto y casos32; el último resultado de cada caso manda y el primero se conserva)
import { readFileSync, writeFileSync } from 'node:fs';
import { sql } from '../luna2923c/nube.mjs';
import { calificar } from './criterios326a.mjs';
import { huellaCriterios } from './examen326a.mjs';
import { casoDe } from './unidades326a.mjs';
const C = process.argv.slice(2).filter((x) => /^EX-\d{4}$/.test(x)); if (!C.length) throw new Error('indica los exámenes');
const uno = async (c) => (await sql(`select (${c}) r`))[0].r;
const E = await uno(`select json_agg(json_build_object('id', id, 'codigo', codigo, 'tipo', tipo, 'estado', estado, 'aprobado', aprobado, 'motivo', motivo, 'huella', huella, 'iniciado', iniciado_en, 'terminado', terminado_en) order by codigo) from luna_lab.examenes where codigo in (${C.map((c) => `'${c}'`).join(',')})`);
const congelada = JSON.parse(readFileSync(new URL('criterios326a.huella.json', import.meta.url), 'utf8')).sha256;
const sal = { etapa: 'luna-3.2.6-A', modelo_solicitado: 'gpt-6-luna', modalidad: 'laboratorio privado, simulación, sin transporte de salida', leido: new Date().toISOString(), criterios_congelados: congelada, criterios_iguales: congelada === huellaCriterios(), examenes: [], casos: {}, primeras_corridas: {} };
for (const e of E) {
  const U = await uno(`select coalesce(json_agg(x order by x.orden), '[]') from (select id, orden, clave, estado, resultado from luna_lab.unidades where examen_id = '${e.id}') x`);
  const ll = await uno(`select json_build_object('cobradas', count(*) filter (where estado = 'cobrada'), 'otras', count(*) filter (where estado <> 'cobrada'), 'oficial_usd', coalesce(sum(costo_oficial_usd), 0), 'conservador_usd', coalesce(sum(costo_usd), 0), 'entrada', coalesce(sum((usage->>'prompt_tokens')::int), 0),
    'cache', coalesce(sum((usage->'prompt_tokens_details'->>'cached_tokens')::int), 0), 'salida', coalesce(sum((usage->>'completion_tokens')::int), 0), 'modelos', array_agg(distinct modelo_respuesta) filter (where modelo_respuesta is not null)) from luna_lab.llamadas where examen_id = '${e.id}'`);
  sal.examenes.push({ codigo: e.codigo, tipo: e.tipo, estado: e.estado, aprobado: e.aprobado, motivo: e.motivo, huella: e.huella, iniciado: e.iniciado, terminado: e.terminado, unidades: U.map((u) => `${u.clave}:${u.estado}`), llamadas: ll });
  if (e.tipo !== 'casos32') continue;
  for (const u of U) { if (!u.resultado?.turnos) continue; const id = casoDe(u.clave), c = { ...u.resultado, id }, r = { examen: e.codigo, ejecucion: u.id, huella: e.huella, ...calificar(c), modelos_respuesta: c.modelos_respuesta, uso: { llamadas: c.uso?.llamadas, reutilizadas: c.uso?.reutilizadas, costo_oficial_usd: c.uso?.costo_oficial_usd, tokens: c.uso?.tokens }, consultado: c.consultado, titulo: c.titulo, fecha: c.fecha, turnos: c.turnos };
    if (sal.casos[id]) (sal.primeras_corridas[id] ||= []).push(sal.casos[id]); sal.casos[id] = r; }
}
writeFileSync(new URL('../../docs/evidencias/luna326a/gpt-t01-t07.json', import.meta.url), JSON.stringify(sal, null, 1) + '\n');
for (const x of sal.examenes) console.log(x.codigo, x.tipo, x.estado, x.aprobado, x.motivo || '', x.unidades.join(' '), JSON.stringify(x.llamadas));
for (const [id, r] of Object.entries(sal.casos).sort()) { console.log(r.aprobado ? '✓' : '✗', id, r.examen, r.desenlace, r.criterios.filter((c) => !c.ok).map((c) => 'FALLA: ' + c.criterio).join(' · '), r.errores_comerciales.join(' · '), `US$${r.uso.costo_oficial_usd} ${r.uso.llamadas} llamadas`);
  for (const t of r.turnos.filter((x) => x.accion)) { console.log(`   «${t.cliente}» → ${t.accion} [${t.origen_texto}]`, t.texto || t.sugerencia?.texto || '—'); for (const p of t.propuestas_del_modelo) if (p.bloqueos.length) console.log('       ✗ propuso:', p.texto, '| por:', p.bloqueos.join(' / ')); if (t.motivos_sustitucion.length) console.log('       código porque:', t.motivos_sustitucion.join(' / ')); if (t.correcciones.length) console.log('       correcciones:', t.correcciones.join(' / ')); } }
