// Luna 3.2.3 — auditor de SOLO LECTURA y costo cero: no llama a OpenAI, no envía nada, no escribe datos comerciales.
//   node scripts/luna323/auditar.mjs --sin-gasto             (archivos + pruebas deterministas + huellas + producción en solo lectura)
//   node scripts/luna323/auditar.mjs --sin-gasto --sin-base  (sin red)
// [ALMACENADA] = evidencia guardada de una corrida anterior · [ACTUAL] = verificado ahora contra el código de esta carpeta.
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';

if (!process.argv.includes('--sin-gasto')) throw new Error('uso: --sin-gasto (este auditor nunca gasta)');
const SIN_BASE = process.argv.includes('--sin-base');
const DIR = 'docs/evidencias/luna323', INFORME = 'docs/CRM_LUNA_ETAPA_3_2_3_AUDITORIA_CODEX.md';
const R = [];
const chk = (fuente, nombre, ok, detalle = '') => R.push({ fuente, nombre, resultado: ok === null ? 'NO VERIFICABLE' : ok ? 'PASS' : 'FAIL', detalle: String(detalle).slice(0, 260) });
const J = (f) => JSON.parse(readFileSync(`${DIR}/${f}`, 'utf8'));
const lf = (f) => createHash('sha256').update(readFileSync(f, 'utf8').replace(/\r\n/g, '\n')).digest('hex');
const git = (c) => { try { return execSync(`git ${c}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; } };
const leer = (f) => readFileSync(f, 'utf8');

// 1. Evidencias e informe (22 secciones)
const OBLIG = ['gpt_h01', 'crudo-h01', 'deterministas', 'sql_aprendizaje', 'regresion_criticos321', 'estado_produccion_despues', 'historico_produccion'];
const faltan = OBLIG.filter((f) => !existsSync(`${DIR}/${f}.json`));
chk('ALMACENADA', `${OBLIG.length} evidencias`, !faltan.length, faltan.join(', '));
const inf = existsSync(INFORME) ? leer(INFORME) : '';
const secciones = (inf.match(/^## \d+\. /gm) || []).length;
chk('ACTUAL', 'informe presente con 22 secciones', secciones === 22, `${secciones} secciones`);

// 2. Versión (código actual y lo guardado por la corrida real)
const v = (f, re) => (leer(f).match(re) || [])[1];
const vProd = v('supabase/functions/_shared/luna2924/produccion.mjs', /export const VERSION_PRODUCCION = '([^']+)'/);
const vAud = v('supabase/functions/_shared/luna2924/auditoria.mjs', /export const VERSION_LUNA = '([^']+)'/);
const vMot = v('supabase/functions/_shared/luna29/motor.mjs', /export const VERSION_MOTOR = '([^']+)'/);
// (3.2.3-A sube la versión a luna-3.2.3-A: se acepta la 3.2.3 o una corrección suya)
chk('ACTUAL', 'VERSION_PRODUCCION = auditoría = motor = luna-3.2.3(-A)', /^luna-3\.2\.3(?:-A)?$/.test(vProd) && vAud === vProd && vMot === vProd, `${vProd} / ${vAud} / ${vMot}`);
const g = J('gpt_h01.json');
const conTexto = (g.h01?.turnos || []).filter((t) => t.cliente != null && !t.junto);
chk('ALMACENADA', 'la corrida GPT registra luna-3.2.3 en cada turno atendido', conTexto.length > 0 && conTexto.every((t) => t.version === 'luna-3.2.3' && t.motor === 'luna-3.2.3'));

// 3. Caso y criterio congelados ANTES de la corrida
const hc = JSON.parse(leer('scripts/luna323/casos323.huella.json'));
const cambiados = Object.entries(hc.sha256_lf).filter(([f, h]) => lf(f) !== h).map(([f]) => f);
chk('ACTUAL', 'H01 y evaluador sin cambios desde el congelado', !cambiados.length, cambiados.join(', ') || Object.values(hc.sha256_lf).map((h) => h.slice(0, 10)).join(' '));
const cH = git('log --format=%cI -1 --diff-filter=A -- scripts/luna323/casos323.huella.json');
const ex = g.examenes.find((e) => e.tipo === 'casos32');
chk('ACTUAL', 'huella commiteada antes de la corrida GPT', !!cH && !!ex?.iniciado && Date.parse(cH) < Date.parse(ex.iniciado), `${cH} < ${ex?.iniciado}`);

// 4. Huella del código: lo probado con GPT = el paquete de esta carpeta
const paq = leer('supabase/functions/luna-laboratorio/paquete.mjs');
const huellaPaq = (paq.match(/export const HUELLA = '([0-9a-f]{64})'/) || [])[1];
let paqOk = null; try { execSync('node scripts/luna2923c/empaquetar.mjs --comprobar', { stdio: 'ignore', timeout: 90000 }); paqOk = true; } catch { paqOk = false; }
chk('ACTUAL', 'paquete del laboratorio = código de esta carpeta', paqOk, String(huellaPaq).slice(0, 16));
// 3.2.3-A cambió el código después de EX-0184: la coincidencia se exige en scripts/luna323a/auditar.mjs; aquí se informa.
chk('ACTUAL', 'código probado con GPT (huella del examen) = código actual', vProd === 'luna-3.2.3' ? !!huellaPaq && !!ex?.huella && huellaPaq.startsWith(String(ex.huella).slice(0, 12)) : null,
  `examen ${ex?.codigo} ${String(ex?.huella).slice(0, 12)} · actual ${String(huellaPaq).slice(0, 12)}${huellaPaq && ex?.huella && !huellaPaq.startsWith(String(ex.huella).slice(0, 12)) ? ' — DIFERENCIA: hay cambios posteriores a la corrida' : ''}`);
chk('ACTUAL', 'laboratorio sin rutas de envío (zernio/graph.facebook)', !/zernio|graph\.facebook/i.test(paq));

// 5. Pruebas deterministas, ahora (sin red)
try {
  const t = execSync('npx vitest run tests/luna323.test.js tests/luna322a.test.js', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 150000 });
  const m = t.match(/Tests\s+(?:\x1b\[[0-9;]*m)*\s*(\d+) passed/); chk('ACTUAL', 'tests/luna323 (B1–B6) + luna322a', /passed/.test(t) && !/failed/.test(t), m ? m[1] + ' pasan' : '');
} catch (e) { chk('ACTUAL', 'tests/luna323 (B1–B6) + luna322a', false, String(e.stdout || e.message).match(/\d+ failed/)?.[0] || 'falló'); }

// 6. Resultado de GPT-6 Luna (almacenado, primer resultado)
chk('ALMACENADA', `H01 con GPT-6 Luna: ${g.h01?.aprobados}/${g.h01?.total} con el criterio congelado`, g.h01?.aprobado === true, (g.h01?.criterios || []).filter((c) => !c.ok).map((c) => c.id).join(', '));
chk('ALMACENADA', 'solo GPT-6 Luna', g.examenes.every((e) => !e.llamadas.modelos || e.llamadas.modelos.every((m) => /gpt-6-luna/.test(m))));
const usd = g.examenes.reduce((s, e) => s + Number(e.llamadas.conservador_usd || 0), 0);
chk('ALMACENADA', 'gasto adicional ≤ US$0.10', usd <= 0.10, `US$${usd.toFixed(6)} (conservador) · ${g.examenes.reduce((s, e) => s + e.llamadas.cobradas, 0)} llamadas nuevas · ${g.examenes.reduce((s, e) => s + e.llamadas.reutilizadas_cache, 0)} de caché`);
const fotos = (g.h01?.turnos || []).filter((t) => t.foto_simulada);
chk('ALMACENADA', 'la parte visual es SIMULADA (interpretación registrada, ninguna foto enviada)', fotos.length === 3 && /SIMULADA/.test(g.nota), `${fotos.length} fotos simuladas`);
const avisos = (g.h01?.turnos || []).filter((t) => t.aviso).map((t) => t.aviso.evento);
chk('ALMACENADA', 'una intervención, avisos sin duplicar (≤ 2)', avisos.length <= 2 && new Set(avisos).size === avisos.length, avisos.join(', '));

// 7. Deterministas con inventario real, prueba C y regresión crítica
const d = J('deterministas.json');
chk('ALMACENADA', `deterministas con inventario real: ${d.total.pasan}/${d.total.de}`, d.total.pasan === d.total.de && d.total.de === 6, Object.entries(d.pruebas).map(([k, x]) => `${k}:${x.ok ? 'ok' : 'FALLA'}`).join(' '));
const sa = J('sql_aprendizaje.json');
chk('ALMACENADA', 'prueba C (ROLLBACK): actualiza sin duplicar, códigos reales, respondida intacta, aislamiento, sin aprobación, rollback efectivo',
  Object.values(sa.comprobaciones || {}).length >= 7 && Object.values(sa.comprobaciones).every(Boolean), JSON.stringify(sa.comprobaciones));
const rc = J('regresion_criticos321.json');
chk('ALMACENADA', 'regresión crítica 3.2.1 con el código final', rc.totales && rc.totales.fallidos === 0 && rc.totales.aprobados >= 51, JSON.stringify(rc.totales));
const h = J('historico_produccion.json');
chk('ALMACENADA', 'histórico de la versión anterior leído (no repetido con GPT)', (h.decisiones || []).length === 8 && h.decisiones.some((x) => /repite_moto/.test(x.envio_error || '')));

// 8. Producción (solo lectura)
if (!SIN_BASE) {
  try {
    const { sql } = await import('../luna2923c/nube.mjs');
    const r = (await sql(`select jsonb_build_object('pct', (select porcentaje from luna_prod.config where tenant_id = '00000000-0000-0000-0000-000000000001'),
      'modo', (select conocimiento_modo from luna_prod.config where tenant_id = '00000000-0000-0000-0000-000000000001'),
      'aprobados', (select count(*) from luna_conocimiento.conocimientos where tenant_id = '00000000-0000-0000-0000-000000000001' and estado = 'aprobada'),
      'compat', (select count(*) from luna_conocimiento.compatibilidades),
      'auditoria', (select schedule from cron.job where jobname = 'luna-morla-auditoria-diaria'),
      'v323', (select count(*) from luna_prod.decisiones where version like 'luna-3.2.3%')) r`))[0].r;
    chk('ACTUAL', 'producción: piloto 25 %, activo_en_piloto, 8 aprobados, 0 compatibilidades nuevas, auditoría 59 11 * * *', r.pct === 25 && r.modo === 'activo_en_piloto' && r.aprobados === 8 && r.compat === 0 && r.auditoria === '59 11 * * *', JSON.stringify(r));
    chk('ACTUAL', 'la versión 3.2.3 NO atiende clientes (0 decisiones de producción con luna-3.2.3)', Number(r.v323) === 0, `${r.v323} decisiones`);
  } catch (e) { chk('ACTUAL', 'producción en solo lectura', null, String(e.message).slice(0, 120)); }
  const ep = J('estado_produccion_despues.json');
  chk('ALMACENADA', 'crm-agente sin publicar en esta etapa (versión 60, del 26/12)', ep.funciones?.['crm-agente']?.version === 60, JSON.stringify(ep.funciones?.['crm-agente']));
} else chk('ACTUAL', 'producción (omitido con --sin-base)', null);

for (const x of R) console.log(`[${x.fuente}] ${x.resultado.padEnd(14)} ${x.nombre}${x.detalle ? ' — ' + x.detalle : ''}`);
const n = (k) => R.filter((x) => x.resultado === k).length;
console.log(`\n${n('PASS')} PASS · ${n('FAIL')} FAIL · ${n('NO VERIFICABLE')} NO VERIFICABLE`);
process.exitCode = n('FAIL') ? 1 : 0;
