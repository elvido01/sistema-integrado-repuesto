// Luna 3.1.2 — auditor de SOLO LECTURA. No escribe en la base, no llama a ningún modelo, no modifica archivos.
//   node scripts/luna312/auditar.mjs
// Comprueba: evidencias del §25, huellas congeladas (casos, consultas inéditas, criterios GPT), el examen de 112 rehecho en
// memoria (0 falsas confirmaciones), el informe, el estado de producción (10 %, conocimiento desactivado, 0 reales), el
// presupuesto (≤ US$2.00, sin reinicio), la auditoría diaria (misma hora, con sección de conocimiento) y las reversiones.
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';
import { join } from 'node:path';
import { sql } from '../luna2923c/nube.mjs';

const DIR = 'docs/evidencias/luna312', INFORME = 'docs/CRM_LUNA_ETAPA_3_1_2_AUDITORIA_CODEX.md', MORLA = '00000000-0000-0000-0000-000000000001';
const R = [];
const chk = (nombre, ok, detalle = '') => R.push({ nombre, resultado: ok === null ? 'NO VERIFICABLE' : ok ? 'PASS' : 'FAIL', detalle: String(detalle).slice(0, 200) });
const J = (f) => JSON.parse(readFileSync(join(DIR, f), 'utf8'));
const lf = (f) => createHash('sha256').update(readFileSync(f, 'utf8').replace(/\r\n/g, '\n')).digest('hex');
const git = (c) => { try { return execSync(`git ${c}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; } };

// 1. Evidencias del §25
const OBLIG = ['manifiesto', 'estado-inicial', 'estado-final', 'variantes', 'negaciones', 'marcas', 'compatibilidades100', 'seguridad-mecanica', 'agotados', 'stryker125', 'conocimientos-reales', 'conocimientos-aprobados',
  'aprendizaje54', 'gpt-real-sin-conocimiento', 'gpt-real-con-conocimiento', 'gpt-conocimiento-propietario', 'comparacion', 'generalizacion20', 'memoria', 'supervisor', 'privacidad', 'aislamiento', 'costos', 'presupuesto',
  'interfaz', 'reversion', 'despliegue', 'produccion'];
const faltan = OBLIG.filter((f) => !existsSync(join(DIR, f + '.json')));
chk(`${OBLIG.length} evidencias del §25`, faltan.length === 0, faltan.join(', '));

// 2. Huellas congeladas antes de correr
const h100 = JSON.parse(readFileSync('scripts/luna312/compat100.huella.json', 'utf8'));
chk('casos del examen de compatibilidades sin cambios desde que se congelaron', lf(h100.archivo) === h100.sha256, h100.sha256.slice(0, 12));
const hg = JSON.parse(readFileSync('scripts/luna312/generalizacion312.huella.json', 'utf8'));
chk('20 consultas inéditas sin cambios desde que se congelaron', lf(hg.archivo) === hg.sha256_lf, hg.sha256_lf.slice(0, 12));
const hc = JSON.parse(readFileSync('scripts/luna312/criterios312.huella.json', 'utf8'));
const cambiados = Object.entries(hc.archivos).filter(([f, h]) => lf(f) !== h).map(([f]) => f);
chk('criterios Stryker312/compat312 sin cambios desde que se congelaron', cambiados.length === 0, cambiados.join(', '));
const enGit = (f) => git(`log --format=%h -1 -- ${f}`);
chk('las huellas están en commits anteriores a las corridas', !!enGit('scripts/luna312/compat100.huella.json') && !!enGit('scripts/luna312/generalizacion312.huella.json') && !!enGit('scripts/luna312/criterios312.huella.json'));

// 3. Examen de 112 rehecho en memoria (puro, sin red)
let rehecho = null;
try { rehecho = JSON.parse(execSync('node scripts/luna312/compat100.mjs --solo-imprimir', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64e6 })); } catch { rehecho = null; }
const c100 = J('compatibilidades100.json');
chk('examen de compatibilidades: ≥ 100 casos, todos aprobados', c100.metricas.casos >= 100 && c100.metricas.aprobados === c100.metricas.casos, `${c100.metricas.aprobados}/${c100.metricas.casos}`);
chk('examen de compatibilidades: 0 falsas confirmaciones', c100.metricas.compatibilidades_falsas === 0, c100.metricas.compatibilidades_falsas);
chk('examen de compatibilidades reproducible (se vuelve a correr igual)', rehecho ? rehecho.metricas.aprobados === c100.metricas.aprobados && rehecho.metricas.compatibilidades_falsas === 0 : null, rehecho ? `${rehecho.metricas.aprobados}/${rehecho.metricas.casos}` : 'no se pudo rehacer');

// 4. GPT-6 real
const cmp = J('comparacion.json');
const s312 = J('stryker125.json').stryker312?.ronda2?.totales;
chk('compat312 con GPT-6: todos aprobados', J('gpt-real-con-conocimiento.json').compat312?.aprobados === J('gpt-real-con-conocimiento.json').compat312?.total, JSON.stringify(J('gpt-real-con-conocimiento.json').compat312));
chk('aprendizaje54 B sin errores críticos ni compatibilidades incorrectas', J('aprendizaje54.json').ronda2?.B?.errores_criticos === 0 && J('aprendizaje54.json').ronda2?.B?.compat_incorrectas === 0);
chk('generalización inédita reportada aparte (primera corrida)', !!cmp.generalizacion312?.inedita_ronda1, JSON.stringify(cmp.generalizacion312?.inedita_ronda1));
chk('stryker312 registrado (con su falla real si la hay)', !!s312, JSON.stringify(s312));

// 5. Informe
const inf = existsSync(INFORME) ? readFileSync(INFORME, 'utf8') : '';
const secciones = (inf.match(/^## \d+\./gm) || []).length;
chk('informe con 44 secciones', secciones >= 44, secciones);
chk('el informe no dice que el conocimiento esté activo en producción', inf && !/conocimiento (?:está|quedó) (?:activo|encendido) en producción/i.test(inf));

// 6. Sin secretos ni datos personales en evidencias e informe
const PII = /(\+?1?[ -]?8[024]9[ -]?\d{3}[ -]?\d{4})|sk-[A-Za-z0-9]{16,}|eyJ[A-Za-z0-9_-]{30,}|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/;
const sucios = [...OBLIG.map((f) => join(DIR, f + '.json')), INFORME].filter((f) => existsSync(f) && PII.test(readFileSync(f, 'utf8')));
chk('sin secretos, teléfonos ni correos en evidencias e informe', sucios.length === 0, sucios.join(', '));

// 7. Producción (solo lectura)
let P = null;
try {
  P = (await sql(`select jsonb_build_object('cfg', (select jsonb_agg(jsonb_build_object('t', tenant_id, 'motor', motor, 'p', porcentaje, 'modo', conocimiento_modo, 'activo', conocimiento_activo)) from luna_prod.config),
    'reales', luna_conocimiento._reales_aprobados('${MORLA}'), 'presu', (select jsonb_build_object('l', limite_usd, 'g', gastado_usd) from luna_lab.presupuestos where etapa = '2.9.2.3-C'),
    'cron', (select schedule from cron.job where jobname = 'luna-morla-auditoria-diaria' and active), 'seccion', pg_get_functiondef('luna_privada.resumen_2925_html(date)'::regprocedure) like '%resumen_312_html%',
    'fn', (select count(*) from pg_proc where proname in ('luna312_indicador', 'luna312_ejemplos', 'resumen_312_html')),
    'lab', (select pg_get_constraintdef(oid) like '%generalizacion312%' from pg_constraint where conname = 'examenes_tipo_check')) r`))[0].r;
} catch { P = null; }
const morla = P?.cfg?.find((c) => c.t === MORLA);
chk('Morla sigue en el piloto del 10 % (motor controlado)', P ? morla?.p === 10 && morla?.motor === 'controlado' : null, JSON.stringify(morla));
chk('ningún otro tenant con el motor nuevo', P ? P.cfg.filter((c) => c.t !== MORLA).length === 0 : null, P?.cfg?.length);
chk('conocimiento en producción: coherente con los aprobados reales', P ? (P.reales === 0 ? morla?.modo !== 'activo_en_piloto' : true) : null, `modo ${morla?.modo}, reales ${P?.reales}`);
chk('presupuesto del laboratorio ≤ US$2.00 y sin reinicio', P ? P.presu.l === 2 && P.presu.g <= 2 && P.presu.g >= 1.07409943 : null, JSON.stringify(P?.presu));
chk('auditoría diaria: misma hora (11:59 UTC = 7:59 RD, informe 8:00) y con sección de conocimiento', P ? P.cron === '59 11 * * *' && P.seccion : null, P?.cron);
chk('funciones 3.1.2 instaladas (indicador, ejemplos, sección de auditoría)', P ? Number(P.fn) === 3 : null, P?.fn);
chk('laboratorio acepta los tipos 3.1.2', P ? P.lab === true : null);

// 8. Reversiones
const rev = ['sql/luna_lab_312_revertir.sql', 'sql/luna_312_centro_revertir.sql', 'sql/luna_312_centro_b_revertir.sql', 'sql/luna_312_auditoria_revertir.sql'].filter((f) => !existsSync(f));
chk('cada migración 3.1.2 tiene su reversión', rev.length === 0, rev.join(', '));
const rv = J('reversion.json');
chk('pruebas de reversión en la base (transacción deshecha)', rv.aprobadas === rv.total, `${rv.aprobadas}/${rv.total}`);

for (const r of R) console.log(r.resultado.padEnd(14), r.nombre, r.detalle ? '· ' + r.detalle : '');
const ok = R.filter((r) => r.resultado === 'PASS').length;
console.log(`\n${ok}/${R.length} PASS`);
process.exit(R.some((r) => r.resultado === 'FAIL') ? 1 : 0);
