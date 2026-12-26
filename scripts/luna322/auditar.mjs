// Luna 3.2.2 — auditor de SOLO LECTURA y costo cero: no llama a OpenAI, no envía nada, no escribe en la base.
//   node scripts/luna322/auditar.mjs --sin-gasto             (archivos + pruebas deterministas + base en solo lectura)
//   node scripts/luna322/auditar.mjs --sin-gasto --sin-base  (sin red)
// [ALMACENADA] = evidencia guardada de una corrida anterior · [ACTUAL] = verificado ahora, contra el código de esta carpeta.
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';

if (!process.argv.includes('--sin-gasto')) throw new Error('uso: --sin-gasto (este auditor nunca gasta)');
const DIR = 'docs/evidencias/luna322', INFORME = 'docs/CRM_LUNA_ETAPA_3_2_2_AUDITORIA_CODEX.md';
const R = [];
const chk = (fuente, nombre, ok, detalle = '') => R.push({ fuente, nombre, resultado: ok === null ? 'NO VERIFICABLE' : ok ? 'PASS' : 'FAIL', detalle: String(detalle).slice(0, 220) });
const J = (f) => JSON.parse(readFileSync(`${DIR}/${f}`, 'utf8'));
const lf = (f) => createHash('sha256').update(readFileSync(f, 'utf8').replace(/\r\n/g, '\n')).digest('hex');
const git = (c) => { try { return execSync(`git ${c}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; } };

// 1. Evidencias
const OBLIG = ['gpt_casos', 'crudo-casos', 'deterministas', 'sql_preguntas', 'estado_produccion_despues'];
const faltan = OBLIG.filter((f) => !existsSync(`${DIR}/${f}.json`));
chk('ALMACENADA', `${OBLIG.length} evidencias`, !faltan.length, faltan.join(', '));
chk('ACTUAL', 'informe presente', existsSync(INFORME));

// 2. Casos congelados antes de correr y sin cambios
const hc = JSON.parse(readFileSync('scripts/luna322/casos322.huella.json', 'utf8'));
const cambiados = Object.entries(hc.sha256_lf).filter(([f, h]) => lf(f) !== h).map(([f]) => f);
chk('ACTUAL', 'casos T01–T12 sin cambios desde el congelado', !cambiados.length, cambiados.join(', ') || Object.values(hc.sha256_lf)[0].slice(0, 12));
const cH = git('log --format=%cI -1 --diff-filter=A -- scripts/luna322/casos322.huella.json');
chk('ACTUAL', 'huella commiteada antes de la corrida', !!cH && Date.parse(cH) < Date.parse(J('gpt_casos.json').leido), cH);

// 3. El paquete del laboratorio que corrió es el código de esta carpeta
const paq = readFileSync('supabase/functions/luna-laboratorio/paquete.mjs', 'utf8');
const huellaPaq = (paq.match(/export const HUELLA = '([0-9a-f]{64})'/) || [])[1];
const ex = J('gpt_casos.json').examenes.find((e) => e.tipo === 'casos32');
chk('ACTUAL', 'la corrida GPT usó el paquete entregado', !!huellaPaq && ex?.huella === huellaPaq, `${ex?.codigo} ${String(ex?.huella).slice(0, 12)} vs ${String(huellaPaq).slice(0, 12)}`);
chk('ACTUAL', 'laboratorio sin rutas de envío (zernio/graph.facebook)', !/zernio|graph\.facebook/i.test(paq));

// 4. Pruebas deterministas, ahora
try {
  const t = execSync('npx vitest run tests/luna322.test.js', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 90000 });
  const m = t.match(/Tests\s+(?:\x1b\[[0-9;]*m)*\s*(\d+) passed/); chk('ACTUAL', 'tests/luna322.test.js', /passed/.test(t) && !/failed/.test(t), m ? m[1] + ' pasan' : '');
} catch (e) { chk('ACTUAL', 'tests/luna322.test.js', false, String(e.stdout || e.message).match(/\d+ failed/)?.[0] || 'falló'); }

// 5. Resultados GPT (almacenados, primer resultado)
const g = J('gpt_casos.json');
const ap = g.casos.filter((c) => c.veredicto === 'APROBADO').map((c) => c.caso), fa = g.casos.filter((c) => c.veredicto !== 'APROBADO');
chk('ALMACENADA', `GPT-6 Luna: ${ap.length}/${g.casos.length} aprobadas con el criterio congelado`, ap.length >= 8, 'fallidas: ' + fa.map((c) => c.caso + ' (' + c.fallas.join('; ') + ')').join(' · '));
chk('ALMACENADA', 'solo GPT-6 Luna', g.examenes.every((e) => !e.llamadas.modelos || e.llamadas.modelos.every((m) => /gpt-6-luna/.test(m))));
const usd = g.examenes.reduce((s, e) => s + Number(e.llamadas.conservador_usd || 0), 0);
chk('ALMACENADA', 'gasto de la etapa < US$0.05', usd < 0.05, `US$${usd.toFixed(5)} · ${g.examenes.reduce((s, e) => s + e.llamadas.cobradas, 0)} llamadas nuevas · ${g.examenes.reduce((s, e) => s + e.llamadas.reutilizadas_cache, 0)} de caché`);
const ofrecioTimon = g.casos.some((c) => c.turnos.some((t) => /Z38N3102540/.test(t.texto) || t.lineas.some((l) => /:Z38N3102540/.test(l) && !/descartad/.test(l))));
chk('ALMACENADA', 'horquilla del timón nunca ofrecida para transmisión', !ofrecioTimon);
const d = J('deterministas.json');
const t01 = d.casos.find((c) => c.caso === 'T01');
const cand = new Set(d.casos.flatMap((c) => c.exploracion?.candidatos || []));
chk('ALMACENADA', 'candidatos 004123/004124/004125 encontrados (inventario real)', ['004123', '004124', '004125'].every((x) => cand.has(x)), [...cand].join(','));
chk('ALMACENADA', 'TVS real: búsqueda ejecutada antes de derivar', (t01?.turnos || []).some((t) => t.lineas.some((l) => /muela_cambio/.test(l))), JSON.stringify(t01?.exploracion?.candidatos || []));
chk('ALMACENADA', 'MR-48: silencio antes del motor', d.mr48.every((x) => x.decision === 'silencio'), JSON.stringify(d.mr48.map((x) => x.decision)));
const sq = J('sql_preguntas.json'), caso = (n) => (sq.casos || []).find((x) => x.caso === n)?.resultado || '';
chk('ALMACENADA', 'migración en ROLLBACK: propuesta rica, deduplicada (veces 2), 0 aprobaciones', /"veces" : 2/.test(caso('varios_candidatos')) && caso('aprobadas_automaticamente') === '0' && caso('conocimientos_creados') === '0' && caso('revertida_texto_generico') === 'true');

// 6. Producción
const pd = J('estado_produccion_despues.json');
chk('ALMACENADA', 'piloto 25 % y conocimiento activo_en_piloto', pd.config.every((c) => c.porcentaje === 25 && c.conocimiento_modo === 'activo_en_piloto'), JSON.stringify(pd.config.map((c) => [c.porcentaje, c.conocimiento_modo])));
chk('ALMACENADA', 'crm-agente sigue en v59 (3.2.1, no se publicó)', pd.funciones['crm-agente']?.version === 59, `v${pd.funciones['crm-agente']?.version}`);
chk('ALMACENADA', 'los 8 conocimientos aprobados siguen', pd.reales_aprobados === 8, pd.reales_aprobados);
chk('ALMACENADA', 'auditoría diaria intacta', pd.auditoria_diaria?.cron === '59 11 * * *' && pd.auditoria_diaria?.activa);
chk('ALMACENADA', 'presupuesto acumulado ≤ US$2.00', pd.presupuesto_lab.gastado_conservador <= 2, pd.presupuesto_lab.gastado_conservador);
if (!process.argv.includes('--sin-base')) {
  try {
    const { sql } = await import('../luna2923c/nube.mjs');
    const [x] = await sql(`select (select json_agg(json_build_object('p', porcentaje, 'm', conocimiento_modo)) from luna_prod.config) cfg,
      luna_conocimiento._reales_aprobados('00000000-0000-0000-0000-000000000001') aprobados,
      (select count(*) from cron.job where command ilike '%luna-seguimiento%') cron_seguimiento,
      (position('3.2.2' in pg_get_functiondef('luna_conocimiento._desde_aprendizaje'::regproc)) > 0) migracion_aplicada`).catch(() => [null]);
    chk('ACTUAL', 'base: piloto 25 % y conocimiento activo_en_piloto', x ? x.cfg.every((c) => c.p === 25 && c.m === 'activo_en_piloto') : null, JSON.stringify(x?.cfg));
    chk('ACTUAL', 'base: 8 conocimientos aprobados', x ? Number(x.aprobados) === 8 : null, x?.aprobados);
    chk('ACTUAL', 'base: ningún programador dispara luna-seguimiento (seguimientos simulados)', x ? Number(x.cron_seguimiento) === 0 : null);
    chk('ACTUAL', 'base: migración 3.2.2 NO aplicada (solo preparada)', x ? x.migracion_aplicada === false : null);
  } catch (e) { chk('ACTUAL', 'lectura de la base', null, e.message); }
}

const PEND = ['T04/T10 fallan el criterio congelado (revisados: correctos; ver informe §8)', 'búsqueda sin candidatos no aparece en la vista del laboratorio (sí en el motor: exploracion)',
  'foto real del caso no reutilizada (sin autorización): integración foto↔inventario probada con interpretación simulada', 'migración sql/luna_322_preguntas.sql sin aplicar', 'tests/luna2923c «la pantalla pide exactamente las unidades» falla desde antes de 3.2.2'];
for (const r of R) console.log(`${r.resultado.padEnd(14)} [${r.fuente}] ${r.nombre}${r.detalle ? ' — ' + r.detalle : ''}`);
const n = (s) => R.filter((r) => r.resultado === s).length;
console.log(`\n${n('PASS')} PASS · ${n('FAIL')} FAIL · ${n('NO VERIFICABLE')} NO VERIFICABLE\nPendientes conocidos:\n- ${PEND.join('\n- ')}`);
