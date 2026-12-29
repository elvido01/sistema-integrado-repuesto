// Luna 3.2.5 — exporta (solo lectura) el piloto y P01 del laboratorio y califica P01 con el criterio CONGELADO (casos325 + evaluar325).
//   EXAMENES=EX-…,EX-… node scripts/luna325/exportar325.mjs → docs/evidencias/luna325/gpt_p01.json (+ crudo-p01.json)
// Primer resultado de cada unidad. «Reutilizadas» = caché (no son ejecuciones nuevas). La foto de P01 es una interpretación SIMULADA.
import { writeFileSync, mkdirSync } from 'node:fs';
import { sql } from '../luna2923c/nube.mjs';
import { calificar325 } from './evaluar325.mjs';
const CODIGOS = (process.env.EXAMENES || '').split(',').filter(Boolean);
if (!CODIGOS.length) throw new Error('falta EXAMENES=EX-…,EX-…');
const uno = async (c) => (await sql(`select (${c}) r`))[0].r;
const E = await uno(`select json_agg(json_build_object('id', id, 'codigo', codigo, 'tipo', tipo, 'estado', estado, 'aprobado', aprobado, 'huella', huella, 'iniciado', iniciado_en, 'terminado', terminado_en) order by creado_en) from luna_lab.examenes where codigo in (${CODIGOS.map((c) => `'${c.replace(/'/g, '')}'`).join(',')})`);
const unidades = async (id) => uno(`select coalesce(json_agg(x order by x.orden), '[]') from (select orden, clave, estado, resultado from luna_lab.unidades where examen_id = '${id}') x`);
const llamadas = async (id) => uno(`select json_build_object('cobradas', count(*) filter (where estado = 'cobrada'), 'reutilizadas_cache', count(*) filter (where estado <> 'cobrada'),
  'oficial_usd', coalesce(sum(costo_oficial_usd) filter (where estado = 'cobrada'), 0), 'conservador_usd', coalesce(sum(costo_usd) filter (where estado = 'cobrada'), 0),
  'tokens_entrada', coalesce(sum((usage->>'prompt_tokens')::int) filter (where estado = 'cobrada'), 0), 'tokens_cache', coalesce(sum((usage->'prompt_tokens_details'->>'cached_tokens')::int) filter (where estado = 'cobrada'), 0),
  'tokens_salida', coalesce(sum((usage->>'completion_tokens')::int) filter (where estado = 'cobrada'), 0),
  'modelos', array_agg(distinct modelo_respuesta) filter (where modelo_respuesta is not null)) from luna_lab.llamadas where examen_id = '${id}'`);
const salida = { leido: new Date().toISOString(), nota: 'primer resultado; criterio congelado en scripts/luna325 (huella casos325.huella.json); conversación de aceptación real anonimizada; foto = interpretación visual ya registrada (no se reanaliza)', examenes: [], p01: null };
const crudo = {};
for (const e of E) {
  const U = await unidades(e.id), ll = await llamadas(e.id);
  salida.examenes.push({ codigo: e.codigo, tipo: e.tipo, estado: e.estado, aprobado: e.aprobado, huella: e.huella, iniciado: e.iniciado, terminado: e.terminado, unidades: U.length,
    estados: U.map((u) => `${u.clave}:${u.estado}`), llamadas: ll });
  crudo[e.codigo] = Object.fromEntries(U.map((u) => [u.clave, u.resultado]));
  const h = U.find((u) => u.clave === 'H325');
  if (!h) continue;
  const r = h.resultado || {}, T = r.turnos || [];
  const re = T.flatMap((t) => t.llamadas_modelo_reales || []).reduce((a, l) => ((l.reutilizada ? a.cache++ : a.nuevas++), a), { nuevas: 0, cache: 0 });
  salida.p01 = { examen: e.codigo, ...calificar325(r), llamadas_nuevas: re.nuevas, llamadas_cache: re.cache, ms: r.ms ?? null,
    turnos: T.map((t) => ({ cliente: t.cliente ?? null, vendedor: t.vendedor ?? null, foto_simulada: t.foto_simulada || null, junto: !!t.junto_con_el_siguiente,
      accion: t.decision, texto: t.texto || '', enviado: t.enviado ?? null, revision_final: t.revision_final || null, correcciones: t.correcciones || [],
      supervisor: t.supervisor || null, version: t.version_produccion || null, motor: t.version_motor || null,
      moto: t.auditoria_busqueda?.moto || null, moto_memoria: t.moto_memoria || null, preferencia: t.preferencia_detalle || t.auditoria_busqueda?.preferencia || null, motivo_omision: t.motivo_omision || null,
      busqueda: t.auditoria_busqueda ? { escenarios: t.auditoria_busqueda.escenarios, consultas: t.auditoria_busqueda.consultas, consultas_nuevas: t.auditoria_busqueda.consultas_nuevas,
        consultas_alternativas: t.auditoria_busqueda.consultas_alternativas, detalle: t.auditoria_busqueda.detalle, descartados: t.auditoria_busqueda.descartados } : null,
      auditoria: t.auditoria_busqueda || null, borradores: t.borradores || null, recuperacion: t.recuperacion || null, foto_actual: t.foto_actual || null, aviso: t.aviso || null, intervencion: t.intervencion || null })) };
}
mkdirSync('docs/evidencias/luna325', { recursive: true });
writeFileSync('docs/evidencias/luna325/gpt_p01.json', JSON.stringify(salida, null, 1) + '\n');
writeFileSync('docs/evidencias/luna325/crudo-p01.json', JSON.stringify(crudo) + '\n');
for (const x of salida.examenes) console.log(x.codigo, x.tipo, x.estado, x.aprobado, x.estados.join(' '), JSON.stringify(x.llamadas));
if (salida.p01) {
  console.log(`P01 ${salida.p01.aprobados}/${salida.p01.total}`, `(nuevas ${salida.p01.llamadas_nuevas}, caché ${salida.p01.llamadas_cache})`);
  for (const c of salida.p01.criterios) if (!c.ok) console.log('  ✗', c.id, JSON.stringify(c.evidencia).slice(0, 400));
  for (const t of salida.p01.turnos) {
    if (t.vendedor) { console.log('  VENDEDOR:', t.vendedor); continue; }
    console.log('  C:', t.cliente, t.foto_simulada ? '[foto SIMULADA]' : '', t.junto ? '(junto)' : `→ ${t.accion}${t.enviado === false && t.texto ? ' NO ENVIADO ' + t.revision_final : ''} | ${t.texto}`, t.aviso ? `[aviso ${t.aviso.evento}]` : '', (t.correcciones || []).length ? `{${t.correcciones.join('; ')}}` : '');
  }
}
