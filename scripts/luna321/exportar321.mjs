// Luna 3.2.1 — exporta y califica la cadena reducida (EX-0155 … EX-0161). SOLO LEE la base; no llama a ningún modelo.
//   node scripts/luna321/exportar321.mjs  → docs/evidencias/luna321/gpt_reducido.json (+ crudo-reducido.json)
// Primer resultado de cada unidad. «reutilizadas» = respuestas de la caché (misma petición completa): NO son ejecuciones nuevas.
import { writeFileSync, mkdirSync } from 'node:fs';
import { sql } from '../luna2923c/nube.mjs';
import { calificarCasos32, universales, universalesRevisados } from '../luna32/evaluar32.mjs';
import { calificarVisual } from '../luna32/casos-visual32.mjs';
import { INEDITAS32 } from '../luna32/ineditas32.mjs';
import { INEDITAS321, universales321 } from './ineditas321.mjs';

const SUFIJO = process.env.SUFIJO || '';
const CODIGOS = (process.env.EXAMENES || 'EX-0155,EX-0156,EX-0157,EX-0158,EX-0159,EX-0160,EX-0161').split(',');
const uno = async (c) => (await sql(`select (${c}) r`))[0].r;
const E = await uno(`select json_agg(json_build_object('id', id, 'codigo', codigo, 'tipo', tipo, 'estado', estado, 'huella', huella, 'creado_en', creado_en) order by creado_en) from luna_lab.examenes where codigo in (${CODIGOS.map((c) => `'${c}'`).join(',')})`);
const unidades = async (id) => { const f = []; for (let i = 0; ; i += 20) { const x = await uno(`select coalesce(json_agg(x order by x.orden), '[]') from (select orden, clave, estado, veredicto, error, resultado from luna_lab.unidades where examen_id = '${id}' order by orden limit 20 offset ${i}) x`); f.push(...x); if (x.length < 20) return f; } };
const llamadas = async (id) => uno(`select json_build_object('cobradas', count(*) filter (where estado = 'cobrada'), 'reutilizadas_cache', count(*) filter (where estado <> 'cobrada'),
  'oficial_usd', coalesce(sum(costo_oficial_usd) filter (where estado = 'cobrada'), 0), 'conservador_usd', coalesce(sum(costo_usd) filter (where estado = 'cobrada'), 0),
  'tokens_entrada', coalesce(sum((usage->>'prompt_tokens')::numeric) filter (where estado = 'cobrada'), 0), 'tokens_salida', coalesce(sum((usage->>'completion_tokens')::numeric) filter (where estado = 'cobrada'), 0),
  'modelos', array_agg(distinct modelo_respuesta) filter (where modelo_respuesta is not null)) from luna_lab.llamadas where examen_id = '${id}'`);
// Llamadas reales dentro de cada conversación (las que el orquestador marca reutilizadas vienen de la caché).
const realesDe = (r) => (r?.turnos || []).flatMap((t) => t.llamadas_modelo_reales || []).reduce((a, l) => ((l.reutilizada ? a.cache++ : a.nuevas++), a), { nuevas: 0, cache: 0 });

const conv = (r) => r; // los criterios de ineditas leen r.turnos
const salida = { leido: new Date().toISOString(), examenes: [], grupos: {} };
const crudo = {};
for (const e of E) {
  const U = await unidades(e.id), ll = await llamadas(e.id);
  salida.examenes.push({ codigo: e.codigo, tipo: e.tipo, estado: e.estado, huella: e.huella, unidades: U.length, llamadas: ll });
  crudo[e.codigo] = Object.fromEntries(U.map((u) => [u.clave, u.resultado]));
  const filas = [];
  for (const u of U) {
    const r = u.resultado, re = realesDe(r);
    if (['conocimiento100', 'examen100', 'piloto'].includes(e.tipo)) {
      filas.push({ caso: u.clave, titulo: r?.titulo, veredicto: u.veredicto || r?.veredicto, veredicto_v2: r?.veredicto_v2, fallas_v2: (r?.turnos || []).flatMap((t, i) => (t.fallas_v2 || t.fallas || []).filter((f) => !f.anulada).map((f) => `t${i + 1}:${f.tipo}:${String(f.detalle).slice(0, 90)}`)),
        llamadas_nuevas: re.nuevas, llamadas_cache: re.cache });
    } else if (e.tipo === 'ineditas32') {
      const id = u.clave.split('-')[1], g = INEDITAS32.find((x) => x.id === id) || INEDITAS321.find((x) => x.id === id);
      const nueva = id.startsWith('E'), crit = !!g.ok(conv(r)), un = nueva ? universales321(r) : universales(r), unr = nueva ? un : universalesRevisados(r);
      filas.push({ caso: u.clave, grupo: g.grupo || null, espera: g.espera, criterio: crit, universales: un, aprobado: crit && !un.length, aprobado_revisado: crit && !unr.length,
        texto: (r?.turnos?.at(-1)?.texto || '').slice(0, 260), lineas: (r?.turnos?.at(-1)?.lineas || []).map((l) => `${l.k}:${l.estado}:${l.codigo || '-'}`), llamadas_nuevas: re.nuevas, llamadas_cache: re.cache });
    } else if (e.tipo === 'casos32') {
      const c = calificarCasos32({ [u.clave]: r }).casos.find((x) => x.caso === u.clave);
      filas.push({ caso: u.clave, espera: c.espera, aprobado: c.ok, aprobado_revisado: c.ok_revisado, universales: c.universales, texto: c.texto, llamadas_nuevas: re.nuevas, llamadas_cache: re.cache });
    } else if (e.tipo === 'visual32') {
      const c = calificarVisual(r);
      filas.push({ caso: u.clave, clase: c.clase, aprobado: c.veredicto === 'APROBADO', critica: c.critica, fallas: c.fallas, comparacion: r?.comparacion ? { coincide: r.comparacion.coincide, codigo: r.comparacion.codigo, certeza: r.comparacion.certeza, diferencias: r.comparacion.diferencias } : null, version_visual: r?.version_visual });
    }
  }
  const clave = e.tipo === 'ineditas32' && filas.some((f) => f.caso.includes('-E')) ? 'ineditas321_nuevas' : e.tipo;
  salida.grupos[clave] = { examen: e.codigo, filas };
}
mkdirSync('docs/evidencias/luna321', { recursive: true });
writeFileSync(`docs/evidencias/luna321/gpt_reducido${SUFIJO}.json`, JSON.stringify(salida, null, 1) + '\n');
writeFileSync(`docs/evidencias/luna321/crudo-reducido${SUFIJO}.json`, JSON.stringify(crudo) + '\n');
for (const [g, x] of Object.entries(salida.grupos)) {
  const ap = x.filas.filter((f) => f.aprobado ?? (f.veredicto_v2 ? f.veredicto_v2 === 'APROBADA' : f.veredicto === 'APROBADA')).length;
  console.log(g, x.examen, `${ap}/${x.filas.length}`);
  for (const f of x.filas) if (!(f.aprobado ?? (f.veredicto_v2 ? f.veredicto_v2 === 'APROBADA' : f.veredicto === 'APROBADA'))) console.log('   ✗', f.caso, f.veredicto || '', f.veredicto_v2 || '', JSON.stringify(f.fallas_v2 || f.fallas || f.universales || '').slice(0, 200), '|', (f.texto || '').slice(0, 160));
}
for (const x of salida.examenes) console.log(x.codigo, x.tipo, 'cobradas', x.llamadas.cobradas, 'caché', x.llamadas.reutilizadas_cache, 'US$', Number(x.llamadas.conservador_usd).toFixed(6));
