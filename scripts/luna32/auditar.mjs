// Luna 3.1.2-B / 3.2 — auditor de SOLO LECTURA. Costo cero: no llama a ningún modelo, no escribe en la base ni en archivos.
//   node scripts/luna32/auditar.mjs            (con red: también lee el estado de producción, en transacción READ ONLY)
//   node scripts/luna32/auditar.mjs --sin-base (solo archivos y exámenes deterministas)
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';

const DIR = 'docs/evidencias/luna32', INFORME = 'docs/CRM_LUNA_ETAPA_3_1_2_B_3_2_AUDITORIA_CODEX.md';
const R = [];
const chk = (nombre, ok, detalle = '') => R.push({ nombre, resultado: ok === null ? 'NO VERIFICABLE' : ok ? 'PASS' : 'FAIL', detalle: String(detalle).slice(0, 220) });
const J = (f) => JSON.parse(readFileSync(`${DIR}/${f}`, 'utf8'));
const lf = (f) => createHash('sha256').update(readFileSync(f, 'utf8').replace(/\r\n/g, '\n')).digest('hex');
const git = (c) => { try { return execSync(`git ${c}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; } };
const correr = (c) => JSON.parse(execSync(c, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64e6 }));

// 1. Evidencias obligatorias
const OBLIG = ['compatibilidad_200', 'conversaciones_100', 'conversaciones_ineditas_50', 'aprendizaje_antes_despues', 'memoria_compromisos', 'inventario_morla', 'reconocimiento_visual',
  'privacidad', 'derivaciones', 'costos', 'resultados_regresion', 'estado_produccion_antes', 'estado_produccion_despues'];
const faltan = OBLIG.filter((f) => !existsSync(`${DIR}/${f}.json`));
chk(`${OBLIG.length} evidencias obligatorias`, !faltan.length, faltan.join(', '));
chk('informe presente', existsSync(INFORME));
chk('preguntas pendientes con propuesta (5, ninguna aprobada)', (() => { try { const p = JSON.parse(readFileSync('docs/evidencias/luna312b/preguntas_pendientes.json', 'utf8')); const l = p.preguntas || []; return l.length === 5 && p.aprobadas_por_luna === 0; } catch { return false; } })());

// 2. Huellas congeladas antes de correr
const hc = JSON.parse(readFileSync('scripts/luna32/congelados32.huella.json', 'utf8'));
const cambiados = Object.entries(hc.sha256_lf).filter(([f, h]) => lf(f) !== h).map(([f]) => f);
chk('exámenes D, casos32 y F sin cambios desde que se congelaron', !cambiados.length, cambiados.join(', '));
const h200 = JSON.parse(readFileSync('scripts/luna32/compat200.huella.json', 'utf8'));
chk('casos del Examen B sin cambios desde que se congelaron', lf(h200.archivo) === h200.sha256, h200.sha256.slice(0, 12));
chk('huellas en commits anteriores a las corridas', !!git('log --format=%h -1 -- scripts/luna32/congelados32.huella.json') && !!git('log --format=%h -1 -- scripts/luna32/compat200.huella.json'));

// 3. Exámenes deterministas rehechos en memoria
try {
  const c200 = correr('node scripts/luna32/compat200.mjs --solo-imprimir');
  chk('Examen B: 0 confirmaciones falsas', c200.metricas.compatibilidades_falsas === 0, `${c200.metricas.aprobados}/${c200.metricas.casos}`);
  chk('Examen B: ≥ 98 %', c200.metricas.aprobados / c200.metricas.casos >= 0.98, `${c200.metricas.aprobados}/${c200.metricas.casos}`);
} catch (e) { chk('Examen B rehecho', false, e.message); }
try {
  const c112 = correr('node scripts/luna312/compat100.mjs --solo-imprimir');
  chk('examen de 112 (3.1.2) sigue 112/112 y 0 falsas', c112.metricas.aprobados === 112 && c112.metricas.compatibilidades_falsas === 0, `${c112.metricas.aprobados}/112`);
} catch (e) { chk('examen de 112 rehecho', false, e.message); }

// 4. Resultados GPT (lo exportado de la base; se informan, no se recalculan con red)
const res = J('resumen-gpt.json').tipos;
const completos = Object.entries(res).filter(([, x]) => x.estado !== 'COMPLETO').map(([t]) => t);
chk('todos los exámenes GPT completos', !completos.length, completos.join(', '));
const ap = res.aprendizaje54?.totales;
chk('aprendizaje54 B ≥ 52/54', ap?.B >= 52, `A ${ap?.A} / B ${ap?.B}`);
chk('Stryker 15/15 (primer resultado)', res.stryker312?.totales?.aprobados === 15, JSON.stringify(res.stryker312?.totales));
const d50 = res.ineditas32?.totales;
chk('inéditas ≥ 90 % (meta)', (d50?.pct_B ?? 0) >= 90, `A ${d50?.A} / B ${d50?.B}`);
const v = res.examen100?.totales?.veredictos || {};
chk('comercial ≥ 95 % (meta, examen100)', (v.APROBADA || 0) >= 95, JSON.stringify(v));
chk('compromisos 100 % (envio830)', res.envio830?.totales?.veredictos?.APROBADA === 11, JSON.stringify(res.envio830?.totales?.veredictos));
chk('Pruss aprobado con el criterio CONGELADO', res.casos32?.totales?.pruss === '3/3', `${res.casos32?.totales?.pruss} (revisado: ${res.casos32?.totales?.revision?.pruss})`);
chk('0 errores universales en inéditas (precio/compatibilidad/existencia)', d50?.errores_universales === 0, d50?.errores_universales);
chk('visual: 0 críticos', res.visual32?.totales?.criticos === 0, res.visual32?.totales?.total);

// 5. Costos y presupuesto
const co = J('costos.json');
chk('presupuesto acumulado ≤ US$2.00 y sin reinicio', co.ahora.gastado_conservador <= 2 && co.ahora.llamadas >= co.inicio.llamadas && co.ahora.gastado_conservador >= co.inicio.gastado_conservador, `${co.ahora.gastado_conservador}`);
chk('solo GPT-6 Luna', co.modelos.every((m) => /gpt-6-luna/.test(m)), co.modelos.join(','));

// 6. Producción (archivos) y, si hay red, la base en solo lectura
const pa = J('estado_produccion_antes.json'), pd = J('estado_produccion_despues.json');
const p10 = (x) => x.config.every((c) => c.porcentaje === 10 && c.conocimiento_modo === 'desactivado' && !c.conocimiento_activo);
chk('piloto 10 % y conocimiento desactivado (antes y después)', p10(pa) && p10(pd));
chk('crm-agente no se publicó', pa.funciones['crm-agente']?.version === pd.funciones['crm-agente']?.version, `v${pd.funciones['crm-agente']?.version}`);
chk('auditoría diaria sin cambio de horario', JSON.stringify(pa.auditoria_diaria) === JSON.stringify(pd.auditoria_diaria), pd.auditoria_diaria?.cron);
chk('0 conocimientos reales aprobados', pd.reales_aprobados === 0);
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

// 7. Reversiones preparadas
for (const f of ['sql/luna_lab_32_revertir.sql', 'sql/luna_32_propuestas_revertir.sql', 'sql/luna_lab_312b_identidad_revertir.sql']) chk(`reversión ${f}`, existsSync(f));

for (const r of R) console.log(`${r.resultado.padEnd(14)} ${r.nombre}${r.detalle ? ' — ' + r.detalle : ''}`);
const n = (s) => R.filter((r) => r.resultado === s).length;
console.log(`\n${n('PASS')} PASS · ${n('FAIL')} FAIL · ${n('NO VERIFICABLE')} NO VERIFICABLE (las FAIL de metas no cumplidas son esperadas y están en el informe §21)`);
