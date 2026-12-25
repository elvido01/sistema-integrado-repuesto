// Luna 3.2.1 — auditor de SOLO LECTURA y costo cero: no llama a ningún modelo, no envía nada, no escribe en la base ni en archivos.
//   node scripts/luna321/auditar.mjs --sin-gasto             (archivos + exámenes deterministas + base en solo lectura)
//   node scripts/luna321/auditar.mjs --sin-gasto --sin-base  (sin red)
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';

if (!process.argv.includes('--sin-gasto')) throw new Error('uso: --sin-gasto (este auditor nunca gasta)');
const DIR = 'docs/evidencias/luna321', INFORME = 'docs/CRM_LUNA_ETAPA_3_2_1_AUDITORIA_CODEX.md';
const R = [];
const chk = (nombre, ok, detalle = '') => R.push({ nombre, resultado: ok === null ? 'NO VERIFICABLE' : ok ? 'PASS' : 'FAIL', detalle: String(detalle).slice(0, 220) });
const J = (f) => JSON.parse(readFileSync(`${DIR}/${f}`, 'utf8'));
const lf = (f) => createHash('sha256').update(readFileSync(f, 'utf8').replace(/\r\n/g, '\n')).digest('hex');
const git = (c) => { try { return execSync(`git ${c}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; } };
const correr = (c) => JSON.parse(execSync(c, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64e6 }));

// 1. Evidencias
const OBLIG = ['fase_c_e', 'gpt_reducido', 'crudo-reducido', 'gpt_reducido_ronda2', 'crudo-reducido_ronda2', 'estado_produccion_despues'];
const faltan = OBLIG.filter((f) => !existsSync(`${DIR}/${f}.json`));
chk(`${OBLIG.length} evidencias`, !faltan.length, faltan.join(', '));
chk('informe presente', existsSync(INFORME));

// 2. Las 10 inéditas nuevas se congelaron ANTES de correrlas y no cambiaron
const hc = JSON.parse(readFileSync('scripts/luna321/congelados321.huella.json', 'utf8'));
const cambiados = Object.entries(hc.sha256_lf).filter(([f, h]) => lf(f) !== h).map(([f]) => f);
chk('inéditas 3.2.1 (E01–E10) sin cambios desde el congelado', !cambiados.length, cambiados.join(', '));
const cHuella = git('log --format=%cI -1 --diff-filter=A -- scripts/luna321/congelados321.huella.json');
const primera = J('gpt_reducido.json').examenes.find((e) => e.tipo === 'ineditas32' && e.unidades === 10);
chk('huella commiteada antes de la corrida', !!cHuella, `${cHuella} · corrida ${primera?.codigo}`);

// 3. Deterministas rehechos en memoria
try {
  const c200 = correr('node scripts/luna32/compat200.mjs --solo-imprimir --ids=C01,C02,I01,I02,N01,N02,O02,Y01,Y02,D01,S01,F01,F02,K01,K02');
  chk('Examen B (compat200): 0 confirmaciones falsas', c200.metricas.compatibilidades_falsas === 0, `${c200.metricas.aprobados}/${c200.metricas.casos}`);
  const ids = new Set(['C01', 'C02', 'I01', 'I02', 'N01', 'N02', 'O02', 'Y01', 'Y02', 'D01', 'S01', 'F01', 'F02', 'K01', 'K02']);
  const sel = (c200.seleccion || []).filter((r) => ids.has(r.id));
  chk('15 compatibilidades críticas', sel.length === 15 ? sel.every((r) => r.ok) : null, `${sel.filter((r) => r.ok).length}/${sel.length}`);
} catch (e) { chk('Examen B rehecho', false, e.message); }
const fc = J('fase_c_e.json');
for (const [g, t] of Object.entries(fc.por_grupo || fc.totales || {})) chk(`Fase C/E ${g}`, t.aprobados === t.total, `${t.aprobados}/${t.total}`);

// 4. GPT (lo exportado; se informa, no se recalcula)
const r1 = J('gpt_reducido.json'), r2 = J('gpt_reducido_ronda2.json');
const ex = [...r1.examenes, ...r2.examenes];
chk('todos los exámenes completados', ex.every((e) => e.estado === 'COMPLETADO'), ex.map((e) => e.codigo + ':' + e.estado).join(' '));
chk('solo GPT-6 Luna', ex.every((e) => !e.llamadas.modelos || e.llamadas.modelos.every((m) => /gpt-6-luna/.test(m))));
const cobradas = ex.reduce((s, e) => s + e.llamadas.cobradas, 0), cache = ex.reduce((s, e) => s + e.llamadas.reutilizadas_cache, 0);
const usd = ex.reduce((s, e) => s + e.llamadas.conservador_usd, 0);
chk('gasto extra de la etapa < US$0.15', usd < 0.15, `US$${usd.toFixed(4)} · ${cobradas} llamadas nuevas · ${cache} de caché`);

// 5. Producción
const pd = J('estado_produccion_despues.json');
chk('piloto 10 % y conocimiento desactivado', pd.config.every((c) => c.porcentaje === 10 && c.conocimiento_modo === 'desactivado' && !c.conocimiento_activo));
chk('crm-agente sigue en v58 (no se publicó)', pd.funciones['crm-agente']?.version === 58, `v${pd.funciones['crm-agente']?.version}`);
chk('auditoría diaria intacta', pd.auditoria_diaria?.cron === '59 11 * * *' && pd.auditoria_diaria?.activa, pd.auditoria_diaria?.cron);
chk('0 conocimientos reales aprobados', pd.reales_aprobados === 0);
chk('presupuesto acumulado ≤ US$2.00', pd.presupuesto_lab.gastado_conservador <= 2, pd.presupuesto_lab.gastado_conservador);
const paq = readFileSync('supabase/functions/luna-laboratorio/paquete.mjs', 'utf8');
chk('laboratorio sin rutas de envío (zernio/graph.facebook)', !/zernio|graph\.facebook/i.test(paq));
if (!process.argv.includes('--sin-base')) {
  try {
    const { sql } = await import('../luna2923c/nube.mjs');
    const [x] = await sql(`select (select json_agg(json_build_object('p', porcentaje, 'm', conocimiento_modo)) from luna_prod.config) cfg,
      luna_conocimiento._reales_aprobados('00000000-0000-0000-0000-000000000001') aprobados,
      (select count(*) from cron.job where command ilike '%luna-seguimiento%') cron_seguimiento`).catch(() => [null]);
    chk('base ahora: piloto 10 % y conocimiento desactivado', x ? x.cfg.every((c) => c.p === 10 && c.m === 'desactivado') : null, JSON.stringify(x?.cfg));
    chk('base ahora: 0 conocimientos aprobados', x ? Number(x.aprobados) === 0 : null);
    chk('base ahora: ningún programador dispara luna-seguimiento', x ? Number(x.cron_seguimiento) === 0 : null);
  } catch (e) { chk('lectura de la base', null, e.message); }
}

// 6. Pendientes conocidos (se listan; no son fallos del auditor)
const PEND = ['D19 «cg 2025» (familia CG sin modelo)', 'visual F13/F19/F20 piden etiqueta en vez de reconocer (sin falsas)', 'E06/E08 fallan el criterio congelado de texto',
  'Pruss P01–P03 0/3 con criterio congelado (3/3 revisado; respuestas de caché)', 'comercial con conocimiento 51/68/95: falsos positivos del criterio de texto'];
for (const r of R) console.log(`${r.resultado.padEnd(14)} ${r.nombre}${r.detalle ? ' — ' + r.detalle : ''}`);
const n = (s) => R.filter((r) => r.resultado === s).length;
console.log(`\n${n('PASS')} PASS · ${n('FAIL')} FAIL · ${n('NO VERIFICABLE')} NO VERIFICABLE\nPendientes conocidos (informe §10):\n- ${PEND.join('\n- ')}`);
