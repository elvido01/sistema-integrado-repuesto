// Luna 3.2.2-A — auditor de SOLO LECTURA y costo cero: no llama a OpenAI, no envía nada, no escribe datos comerciales.
//   node scripts/luna322a/auditar.mjs --sin-gasto             (archivos + pruebas deterministas + base en solo lectura)
//   node scripts/luna322a/auditar.mjs --sin-gasto --sin-base  (sin red)
// [ALMACENADA] = evidencia guardada de una corrida anterior · [ACTUAL] = verificado ahora contra el código de esta carpeta.
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';

if (!process.argv.includes('--sin-gasto')) throw new Error('uso: --sin-gasto (este auditor nunca gasta)');
const SIN_BASE = process.argv.includes('--sin-base');
const DIR = 'docs/evidencias/luna322a', INFORME = 'docs/CRM_LUNA_ETAPA_3_2_2_A_AUDITORIA_CODEX.md';
const R = [];
const chk = (fuente, nombre, ok, detalle = '') => R.push({ fuente, nombre, resultado: ok === null ? 'NO VERIFICABLE' : ok ? 'PASS' : 'FAIL', detalle: String(detalle).slice(0, 240) });
const J = (f) => JSON.parse(readFileSync(`${DIR}/${f}`, 'utf8'));
const lf = (f) => createHash('sha256').update(readFileSync(f, 'utf8').replace(/\r\n/g, '\n')).digest('hex');
const git = (c) => { try { return execSync(`git ${c}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; } };
const leer = (f) => readFileSync(f, 'utf8');

// 1. Evidencias e informe
const OBLIG = ['gpt_casos', 'crudo-casos', 'deterministas', 'sql_persistencia', 'sql_aprendizaje', 'guion_a01', 'regresion_criticos321', 'estado_produccion_despues'];
const faltan = OBLIG.filter((f) => !existsSync(`${DIR}/${f}.json`));
chk('ALMACENADA', `${OBLIG.length} evidencias`, !faltan.length, faltan.join(', '));
chk('ACTUAL', 'informe presente', existsSync(INFORME));

// 2. Versión
const prod = leer('supabase/functions/_shared/luna2924/produccion.mjs');
const vProd = (prod.match(/export const VERSION_PRODUCCION = '([^']+)'/) || [])[1];
const vAud = (leer('supabase/functions/_shared/luna2924/auditoria.mjs').match(/export const VERSION_(?:LUNA|322A) = '([^']+)'/) || [])[1];
const vMot = (leer('supabase/functions/_shared/luna29/motor.mjs').match(/export const VERSION_MOTOR = '([^']+)'/) || [])[1];
chk('ACTUAL', 'VERSION_PRODUCCION = luna-3.2.2-A o posterior (= auditoría, = motor)', /^luna-3\.2\.(?:2-A|[3-9])/.test(vProd || '') && vAud === vProd && vMot === vProd, `${vProd} / ${vAud} / ${vMot}`);
const g = J('gpt_casos.json');
chk('ALMACENADA', 'la corrida GPT registra la versión 3.2.2-A en cada turno', g.casos.every((c) => c.turnos.every((t) => t.version === 'luna-3.2.2-A')));

// 3. Casos congelados antes de correr
const hc = JSON.parse(leer('scripts/luna322a/casos322a.huella.json'));
const cambiados = Object.entries(hc.sha256_lf).filter(([f, h]) => lf(f) !== h).map(([f]) => f);
chk('ACTUAL', 'casos A01–A06 y evaluador sin cambios desde el congelado', !cambiados.length, cambiados.join(', ') || 'huellas ' + Object.values(hc.sha256_lf).map((h) => h.slice(0, 10)).join(' '));
const cH = git('log --format=%cI -1 --diff-filter=A -- scripts/luna322a/casos322a.huella.json');
chk('ACTUAL', 'huella commiteada antes de la corrida GPT', !!cH && Date.parse(cH) < Date.parse(g.leido), cH);

// 4. Paquete del laboratorio
const paq = leer('supabase/functions/luna-laboratorio/paquete.mjs');
const huellaPaq = (paq.match(/export const HUELLA = '([0-9a-f]{64})'/) || [])[1];
let paqOk = null; try { execSync('node scripts/luna2923c/empaquetar.mjs --comprobar', { stdio: 'ignore', timeout: 60000 }); paqOk = true; } catch { paqOk = false; }
chk('ACTUAL', 'paquete del laboratorio = código de esta carpeta', paqOk, String(huellaPaq).slice(0, 16));
const ex = g.examenes.find((e) => e.tipo === 'casos32');
chk('ALMACENADA', 'huella del paquete con el que corrió GPT (EX-0179)', /^c6e4d7fb11ca/.test(ex?.huella || ''), `${ex?.codigo} ${String(ex?.huella).slice(0, 12)} — el paquete actual (${String(huellaPaq).slice(0, 12)}) suma solo el control «atiende la pieza activa» (ver guion_a01)`);
chk('ACTUAL', 'laboratorio sin rutas de envío (zernio/graph.facebook)', !/zernio|graph\.facebook/i.test(paq));

// 5. Pruebas deterministas, ahora
try {
  const t = execSync('npx vitest run tests/luna322a.test.js tests/luna322.test.js', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 110000 });
  const m = t.match(/Tests\s+(?:\x1b\[[0-9;]*m)*\s*(\d+) passed/); chk('ACTUAL', 'tests/luna322a + luna322', /passed/.test(t) && !/failed/.test(t), m ? m[1] + ' pasan' : '');
} catch (e) { chk('ACTUAL', 'tests/luna322a + luna322', false, String(e.stdout || e.message).match(/\d+ failed/)?.[0] || 'falló'); }

// 6. Migraciones preparadas (contenido)
const m1 = leer('sql/luna_322a_auditoria_busquedas.sql'), m1r = leer('sql/luna_322a_auditoria_busquedas_revertir.sql'), m2 = leer('sql/luna_322_preguntas.sql');
chk('ACTUAL', 'migración de auditoría: columna + INSERT + candado + dedupe + tope 16 KB', /add column if not exists auditoria_busqueda/.test(m1) && /envio_error, auditoria_busqueda\)/.test(m1) && /for update/.test(m1) && /on conflict \(message_id, modo\) do nothing/.test(m1) && /16384/.test(m1));
chk('ACTUAL', 'reversión de auditoría = función original (sin la columna en el INSERT)', !/auditoria_busqueda\)/.test(m1r) && /on conflict \(message_id, modo\) do nothing/.test(m1r));
chk('ACTUAL', 'migración de preguntas: evidencia nueva actualiza la pendiente + historial', /add column if not exists historial jsonb/.test(m2) && /respuesta is null then excluded\.pregunta/.test(m2));

// 7. Evidencia SQL (BEGIN … ROLLBACK)
const sp = J('sql_persistencia.json').resultado_sql || {};
const esc = (n) => sp[n]?.leido?.escenarios || [];
chk('ALMACENADA', 'persistencia leída: A con resultados, B vacía, E fallida, F/G descartes sin líneas, C saludo, D sin pieza',
  esc('1').includes('A') && esc('2').includes('B') && esc('3').includes('E') && esc('4').includes('F') && esc('4').includes('G') && esc('5').includes('C') && esc('6').includes('D'),
  ['1', '2', '3', '4', '5', '6'].map((n) => esc(n).join('+')).join(' · '));
chk('ALMACENADA', 'duplicado no duplica, tenant de la conversación, RLS, tope, reversión, 8 aprobados intactos',
  sp.duplicado?.guardar?.duplicado === true && sp.filas_mensaje_1 === 1 && ['1', '2', '3', '4', '5', '6'].every((n) => sp[n]?.leido?.tenant_ok) && sp.anon_puede_leer === false && sp.rls_activo === true
  && sp['7']?.leido?.truncado === true && sp.revertida === true && sp.aprobados_antes === 8 && sp.aprobados_despues === 8);
const dr = J('sql_persistencia.json').despues_del_rollback?.[0]?.r || {};
chk('ALMACENADA', 'nada quedó después del ROLLBACK', dr.filas_prueba === 0 && dr.conversacion_prueba === 0 && dr.columna_en_produccion === 0, JSON.stringify(dr));
const sa = J('sql_aprendizaje.json').resultado_sql || {};
const vc = (k) => (sa[k] || []).find((x) => x.tipo === 'varios_candidatos');
chk('ALMACENADA', 'aprendizaje: foto nueva actualiza la pendiente (historial), respondida no se pisa, 0 aprobadas',
  vc('2_foto_nueva_actualiza')?.veces === 2 && /brazo selector/.test(vc('2_foto_nueva_actualiza')?.pregunta || '') && (vc('2_foto_nueva_actualiza')?.historial || []).length === 1
  && sa.preguntas_de_la_prueba === 2 && sa.aprobadas_automaticamente === 0 && sa.aprobados_despues === 8);

// 8. Resultados GPT (almacenados, primer resultado) y deterministas
const ap = g.casos.filter((c) => c.veredicto === 'APROBADO').map((c) => c.caso), fa = g.casos.filter((c) => c.veredicto !== 'APROBADO');
chk('ALMACENADA', `GPT-6 Luna A01–A04: ${ap.length}/${g.casos.length} con el criterio congelado`, ap.length === g.casos.length, 'fallidas: ' + (fa.map((c) => c.caso + ' (' + c.fallas.join('; ') + ')').join(' · ') || 'ninguna'));
chk('ALMACENADA', 'solo GPT-6 Luna', g.examenes.every((e) => !e.llamadas.modelos || e.llamadas.modelos.every((m) => /gpt-6-luna/.test(m))));
const usd = g.examenes.reduce((s, e) => s + Number(e.llamadas.conservador_usd || 0), 0);
chk('ALMACENADA', 'gasto adicional < US$0.02', usd < 0.02, `US$${usd.toFixed(6)} · ${g.examenes.reduce((s, e) => s + e.llamadas.cobradas, 0)} llamadas nuevas · ${g.examenes.reduce((s, e) => s + e.llamadas.reutilizadas_cache, 0)} de caché`);
chk('ALMACENADA', 'horquilla del timón nunca ofrecida', !g.casos.some((c) => c.turnos.some((t) => /Z38N3102540/.test(t.texto) || t.lineas.some((l) => /:Z38N3102540/.test(l)))));
const ga = J('guion_a01.json');
chk('ALMACENADA', 'A01: el borrador guardado que volvió a la muela ahora se bloquea y sale la horquilla (repetición sin GPT)', /horquilla/i.test(ga.final) && ga.bloqueos.some((b) => /pieza/.test(b)));
const d = J('deterministas.json');
chk('ALMACENADA', 'A05/A06 deterministas oficiales aprobados', d.casos.filter((c) => c.oficial).every((c) => c.veredicto === 'APROBADO'), d.casos.map((c) => c.caso + ':' + c.veredicto).join(' '));
chk('ALMACENADA', 'frases de reserva bien leídas (negación ≠ afirmación)', JSON.stringify(d.frases_reserva.map((f) => f.afirma_reserva)) === '[true,false,false,false,true,false,false,false]');
const rc = J('regresion_criticos321.json');
chk('ALMACENADA', 'regresión crítica 3.2.1 (compatibilidad, inventario, aprendizaje, memoria, seguridad) con el código final', rc.totales && rc.totales.fallidos === 0 && rc.totales.aprobados >= 51, JSON.stringify(rc.totales));

// 9. Producción (solo lectura)
if (!SIN_BASE) {
  try {
    const { sql } = await import('../luna2923c/nube.mjs');
    const r = (await sql(`select jsonb_build_object('pct', (select porcentaje from luna_prod.config where tenant_id = '00000000-0000-0000-0000-000000000001'),
      'modo', (select conocimiento_modo from luna_prod.config where tenant_id = '00000000-0000-0000-0000-000000000001'),
      'aprobados', (select count(*) from luna_conocimiento.conocimientos where tenant_id = '00000000-0000-0000-0000-000000000001' and estado = 'aprobada'),
      'col', (select count(*) from information_schema.columns where table_schema = 'luna_prod' and table_name = 'decisiones' and column_name = 'auditoria_busqueda'),
      'hist', (select count(*) from information_schema.columns where table_schema = 'luna_conocimiento' and table_name = 'preguntas' and column_name = 'historial'),
      'auditoria', (select schedule from cron.job where jobname = 'luna-morla-auditoria-diaria')) r`))[0].r;
    chk('ACTUAL', 'producción: piloto 25 %, activo_en_piloto, 8 aprobados, auditoría 59 11 * * *', r.pct === 25 && r.modo === 'activo_en_piloto' && r.aprobados === 8 && r.auditoria === '59 11 * * *', JSON.stringify(r));
    chk('ACTUAL', 'MIGRACIONES PENDIENTES (no aplicadas, a propósito): luna_322_preguntas + luna_322a_auditoria_busquedas', r.col === 0 && r.hist === 0, r.col || r.hist ? 'ya aplicadas' : 'pendientes de aplicar antes de publicar');
  } catch (e) { chk('ACTUAL', 'producción en solo lectura', null, String(e.message).slice(0, 120)); }
} else chk('ACTUAL', 'producción (omitido con --sin-base)', null);

for (const x of R) console.log(`[${x.fuente}] ${x.resultado.padEnd(14)} ${x.nombre}${x.detalle ? ' — ' + x.detalle : ''}`);
const n = (k) => R.filter((x) => x.resultado === k).length;
console.log(`\n${n('PASS')} PASS · ${n('FAIL')} FAIL · ${n('NO VERIFICABLE')} NO VERIFICABLE`);
process.exitCode = n('FAIL') ? 1 : 0;
