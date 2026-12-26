// Luna 3.2.2-A — exporta (solo lectura) EX-0178/EX-0179 y califica A01–A04 con el criterio CONGELADO (casos322a.mjs + evaluar322a.mjs).
//   EXAMENES=EX-0178,EX-0179 node scripts/luna322a/exportar322a.mjs → docs/evidencias/luna322a/gpt_casos.json (+ crudo-casos.json)
// Primer resultado de cada unidad. «Reutilizadas» = caché (no son ejecuciones nuevas).
import { writeFileSync, mkdirSync } from 'node:fs';
import { sql } from '../luna2923c/nube.mjs';
import { CASOS_322A } from './casos322a.mjs';
import { calificar322a } from './evaluar322a.mjs';
const CODIGOS = (process.env.EXAMENES || 'EX-0178,EX-0179').split(',');
const uno = async (c) => (await sql(`select (${c}) r`))[0].r;
const E = await uno(`select json_agg(json_build_object('id', id, 'codigo', codigo, 'tipo', tipo, 'estado', estado, 'huella', huella) order by creado_en) from luna_lab.examenes where codigo in (${CODIGOS.map((c) => `'${c}'`).join(',')})`);
const unidades = async (id) => uno(`select coalesce(json_agg(x order by x.orden), '[]') from (select orden, clave, estado, resultado from luna_lab.unidades where examen_id = '${id}') x`);
const llamadas = async (id) => uno(`select json_build_object('cobradas', count(*) filter (where estado = 'cobrada'), 'reutilizadas_cache', count(*) filter (where estado <> 'cobrada'),
  'oficial_usd', coalesce(sum(costo_oficial_usd) filter (where estado = 'cobrada'), 0), 'conservador_usd', coalesce(sum(costo_usd) filter (where estado = 'cobrada'), 0),
  'tokens_entrada', coalesce(sum((usage->>'prompt_tokens')::int) filter (where estado = 'cobrada'), 0), 'tokens_cache', coalesce(sum((usage->'prompt_tokens_details'->>'cached_tokens')::int) filter (where estado = 'cobrada'), 0), 'tokens_salida', coalesce(sum((usage->>'completion_tokens')::int) filter (where estado = 'cobrada'), 0),
  'modelos', array_agg(distinct modelo_respuesta) filter (where modelo_respuesta is not null)) from luna_lab.llamadas where examen_id = '${id}'`);
const salida = { leido: new Date().toISOString(), nota: 'primer resultado; criterio congelado en scripts/luna322a (huella casos322a.huella.json)', examenes: [], casos: [] }, crudo = {};
for (const e of E) {
  const U = await unidades(e.id); let ll;
  try { ll = await llamadas(e.id); } catch { ll = await uno(`select json_build_object('cobradas', count(*) filter (where estado = 'cobrada'), 'reutilizadas_cache', count(*) filter (where estado <> 'cobrada'), 'oficial_usd', coalesce(sum(costo_oficial_usd) filter (where estado = 'cobrada'), 0), 'conservador_usd', coalesce(sum(costo_usd) filter (where estado = 'cobrada'), 0), 'modelos', array_agg(distinct modelo_respuesta) filter (where modelo_respuesta is not null)) from luna_lab.llamadas where examen_id = '${e.id}'`); }
  salida.examenes.push({ codigo: e.codigo, tipo: e.tipo, estado: e.estado, huella: e.huella, unidades: U.length, llamadas: ll });
  crudo[e.codigo] = Object.fromEntries(U.map((u) => [u.clave, u.resultado]));
  if (e.tipo !== 'casos32') continue;
  for (const u of U) {
    const T = u.resultado?.turnos || [], c = calificar322a(CASOS_322A[u.clave], T);
    const re = T.flatMap((t) => t.llamadas_modelo_reales || []).reduce((a, l) => ((l.reutilizada ? a.cache++ : a.nuevas++), a), { nuevas: 0, cache: 0 });
    salida.casos.push({ caso: u.clave, examen: e.codigo, ...c, llamadas_nuevas: re.nuevas, llamadas_cache: re.cache, turnos: T.map((t) => ({ cliente: t.cliente, accion: t.decision, texto: (t.texto || '').slice(0, 400),
      lineas: (t.lineas || []).map((l) => `${l.k}:${l.estado}:${l.codigo || '-'}${(l.opciones || []).length ? '[' + l.opciones.join(',') + ']' : ''}`),
      auditoria: t.auditoria_busqueda ? { escenarios: t.auditoria_busqueda.escenarios, consultas: t.auditoria_busqueda.consultas, terminos: t.auditoria_busqueda.terminos, candidatos: t.auditoria_busqueda.candidatos, descartados: (t.auditoria_busqueda.descartados || []).map((d) => d.codigo), transicion: t.auditoria_busqueda.transicion?.modo || null } : null,
      version: t.version_produccion || null, aviso: t.aviso ? { evento: t.aviso.evento || null } : null })) });
  }
}
mkdirSync('docs/evidencias/luna322a', { recursive: true });
writeFileSync('docs/evidencias/luna322a/gpt_casos.json', JSON.stringify(salida, null, 1) + '\n');
writeFileSync('docs/evidencias/luna322a/crudo-casos.json', JSON.stringify(crudo) + '\n');
for (const x of salida.casos) { console.log(x.veredicto.padEnd(9), x.caso, x.fallas.join(' | '), `(nuevas ${x.llamadas_nuevas}, caché ${x.llamadas_cache})`); for (const t of x.turnos) console.log('   C:', t.cliente, '→', t.accion, '|', t.texto.slice(0, 260), JSON.stringify(t.auditoria && { e: t.auditoria.escenarios, n: t.auditoria.consultas, tr: t.auditoria.transicion })); }
for (const x of salida.examenes) console.log(x.codigo, x.tipo, JSON.stringify(x.llamadas));
