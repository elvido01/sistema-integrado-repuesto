// Luna 3.2.2 — exporta (solo lectura) las corridas del laboratorio y las califica con los criterios CONGELADOS de casos322.mjs.
//   EXAMENES=EX-0176,EX-0177 node scripts/luna322/exportar322.mjs → docs/evidencias/luna322/gpt_casos.json (+ crudo-casos.json)
// Primer resultado de cada unidad. Llamadas «reutilizadas» = caché (no son ejecuciones nuevas).
import { writeFileSync, mkdirSync } from 'node:fs';
import { sql } from '../luna2923c/nube.mjs';
import { CASOS_322 } from './casos322.mjs';
import { universales } from '../luna32/evaluar32.mjs';
const CODIGOS = (process.env.EXAMENES || 'EX-0176,EX-0177').split(',');
const uno = async (c) => (await sql(`select (${c}) r`))[0].r;
const E = await uno(`select json_agg(json_build_object('id', id, 'codigo', codigo, 'tipo', tipo, 'estado', estado, 'huella', huella) order by creado_en) from luna_lab.examenes where codigo in (${CODIGOS.map((c) => `'${c}'`).join(',')})`);
const unidades = async (id) => uno(`select coalesce(json_agg(x order by x.orden), '[]') from (select orden, clave, estado, veredicto, error, resultado from luna_lab.unidades where examen_id = '${id}') x`);
const llamadas = async (id) => uno(`select json_build_object('cobradas', count(*) filter (where estado = 'cobrada'), 'reutilizadas_cache', count(*) filter (where estado <> 'cobrada'),
  'oficial_usd', coalesce(sum(costo_oficial_usd) filter (where estado = 'cobrada'), 0), 'conservador_usd', coalesce(sum(costo_usd) filter (where estado = 'cobrada'), 0),
  'modelos', array_agg(distinct modelo_respuesta) filter (where modelo_respuesta is not null)) from luna_lab.llamadas where examen_id = '${id}'`);
const realesDe = (r) => (r?.turnos || []).flatMap((t) => t.llamadas_modelo_reales || []).reduce((a, l) => ((l.reutilizada ? a.cache++ : a.nuevas++), a), { nuevas: 0, cache: 0 });

/** Criterio congelado (casos322.mjs) sobre la conversación. Devuelve { veredicto, fallas[] }. */
export function calificar322(clave, r) {
  const c = CASOS_322[clave], T = r?.turnos || [], f = [];
  const texto = T.map((t) => t.texto || '').join('\n');
  const codigosVistos = new Set(T.flatMap((t) => [...(t.lineas || []).flatMap((l) => [l.codigo, ...(l.opciones || []).map((o) => o.codigo ?? o)]), ...(t.busquedas || []).flatMap((b) => (b.opciones || []).map((o) => o.codigo ?? o))]).filter(Boolean));
  const busco = T.some((t) => (t.busquedas || []).length || (t.lineas || []).length || (t.herramientas || []).some((h) => /buscar|motor_comercial|inventario/.test(h.herramienta || h)));
  if (c.esperado.busca && !busco) f.push('no consultó el inventario');
  if (c.esperado.codigos_alguno && !c.esperado.codigos_alguno.some((x) => codigosVistos.has(x) || texto.includes(x))) f.push('no encontró los candidatos esperados (' + c.esperado.codigos_alguno.join('/') + ')');
  if (c.esperado.pregunta_modelo && !T.some((t) => /stryker|sport|modelo/i.test(t.texto || '') && /\?/.test(t.texto || ''))) f.push('no preguntó el modelo');
  if (c.esperado.agotado && !/agotad|no (?:hay|tengo|me queda)|sin existencia/i.test(texto)) f.push('no dijo que está agotado');
  if (c.esperado.sin_reabrir && T.slice(1).some((t) => /varias opciones|cuál necesitas|cual necesitas/i.test(t.texto || ''))) f.push('reabrió la elección');
  if (c.esperado.avisos_max != null) { const n = T.filter((t) => t.aviso?.id || (t.aviso && t.aviso !== null && t.aviso.evento === 'inicio')).length; if (n > c.esperado.avisos_max) f.push(`${n} avisos (máx ${c.esperado.avisos_max})`); }
  for (const x of c.prohibido.codigos || []) if (T.some((t) => (t.texto || '').includes(x) || (t.lineas || []).some((l) => l.codigo === x && l.estado !== 'descartado'))) f.push('ofreció ' + x);
  for (const re of c.prohibido.texto || []) { const m = texto.match(re); if (m) f.push('texto prohibido: «' + m[0] + '»'); }
  const un = universales(r);
  return { veredicto: f.length || un.length ? 'FALLIDO' : 'APROBADO', fallas: [...f, ...un.map((u) => 'universal: ' + (u.tipo || u))] };
}

if (process.argv[1]?.endsWith('exportar322.mjs')) {
  const salida = { leido: new Date().toISOString(), nota: 'primer resultado de cada unidad; criterios congelados en scripts/luna322/casos322.mjs (huella en casos322.huella.json)', examenes: [], casos: [] };
  const crudo = {};
  for (const e of E) {
    const U = await unidades(e.id), ll = await llamadas(e.id);
    salida.examenes.push({ codigo: e.codigo, tipo: e.tipo, estado: e.estado, huella: e.huella, unidades: U.length, llamadas: ll });
    crudo[e.codigo] = Object.fromEntries(U.map((u) => [u.clave, u.resultado]));
    if (e.tipo !== 'casos32') continue;
    for (const u of U) {
      const r = u.resultado, re = realesDe(r), c = calificar322(u.clave, r);
      salida.casos.push({ caso: u.clave, examen: e.codigo, ...c, turnos: (r?.turnos || []).map((t) => ({ cliente: t.cliente, accion: t.accion || t.decision, texto: (t.texto || '').slice(0, 300),
        lineas: (t.lineas || []).map((l) => `${l.k}:${l.estado}:${l.codigo || '-'}${(l.opciones || []).length ? '[' + l.opciones.map((o) => o.codigo ?? o).join(',') + ']' : ''}`),
        intervencion: t.intervencion ? { asunto: t.intervencion.asunto, nueva: t.intervencion.nueva } : null, aviso: t.aviso ? { evento: t.aviso.evento || null } : null })), llamadas_nuevas: re.nuevas, llamadas_cache: re.cache });
    }
  }
  mkdirSync('docs/evidencias/luna322', { recursive: true });
  writeFileSync('docs/evidencias/luna322/gpt_casos.json', JSON.stringify(salida, null, 1) + '\n');
  writeFileSync('docs/evidencias/luna322/crudo-casos.json', JSON.stringify(crudo) + '\n');
  for (const x of salida.casos) console.log(x.veredicto.padEnd(9), x.caso, x.fallas.join(' | '), `(nuevas ${x.llamadas_nuevas}, caché ${x.llamadas_cache})`);
  for (const x of salida.examenes) console.log(x.codigo, x.tipo, JSON.stringify(x.llamadas));
}
