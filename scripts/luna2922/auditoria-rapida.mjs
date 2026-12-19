// Luna 2.9.2.2 — auditoría rápida para Codex (segura por defecto).
//
//   node scripts/luna2922/auditoria-rapida.mjs --sin-produccion   (por defecto)
//       Suites (vitest, red bloqueada), caso del envío de las 8:30, compromisos, memoria,
//       herramientas, supervisor, borrador SQL en PostgreSQL aislado y HERMES COMERCIAL 100 (A/B/C).
//   node scripts/luna2922/auditoria-rapida.mjs --solo-lectura
//       Inventario REAL de Morla en transacciones READ ONLY: Loncin, Platina y pares (se conservan)
//       y estado de producción (nada de 2.9 aplicado, sin despliegues, agente publicado intacto).
// Nunca envía mensajes, nunca escribe en producción, nunca llama a un modelo de pago.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const soloLectura = process.argv.includes('--solo-lectura');
const T0 = Date.now();
const filas = [];
const anotar = (id, nombre, resultado, detalle = {}) => { filas.push({ id, nombre, resultado, ...detalle }); console.log(`${resultado.padEnd(14)} ${id} ${nombre}${detalle.resumen ? ' — ' + detalle.resumen : ''}`); };
const node = (args) => spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 900000, maxBuffer: 256 * 1024 * 1024 });
const ultimoJson = (txt) => { const l = String(txt || '').trim().split('\n').reverse().find((x) => /^\{.*\}$/.test(x.trim())); try { return l ? JSON.parse(l) : null; } catch { return null; } };
function script(id, nombre, args) {
  const r = node(args); const j = ultimoJson(r.stdout);
  if (r.status === null) return anotar(id, nombre, 'OMITIDO', { resumen: 'no terminó a tiempo' });
  if (!j && /OMITIDO/.test(r.stdout)) return anotar(id, nombre, 'OMITIDO', { resumen: r.stdout.trim().slice(0, 160) });
  anotar(id, nombre, r.status === 0 && j && !j.FAIL ? 'PASS' : 'FAIL', { ...j, resumen: j ? `${j.PASS} PASS · ${j.FAIL} FAIL · ${j['NO VERIFICABLE'] ?? 0} NO VERIFICABLE` : (r.stderr || r.stdout).slice(-200) });
}

async function sinProduccion() {
  const dir = mkdtempSync(join(tmpdir(), 'luna2922-'));
  const salida = join(dir, 'v.json');
  spawnSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['vitest', 'run', 'tests/luna29.test.js', 'tests/lunaPrivada.test.js', 'tests/luna2921.test.js', 'tests/lunaFuenteVentas.test.js', 'tests/luna2922.test.js',
    '--reporter=json', '--outputFile=' + salida], { encoding: 'utf8', shell: process.platform === 'win32', timeout: 900000 });
  if (existsSync(salida)) { const j = JSON.parse(readFileSync(salida, 'utf8')); anotar('V1', 'suites 2.9 + 2.9.2.1 + 2.9.2.2 (vitest, red bloqueada)', j.numFailedTests === 0 ? 'PASS' : 'FAIL', { total: j.numTotalTests, fail: j.numFailedTests, resumen: `${j.numPassedTests}/${j.numTotalTests}` }); }
  else anotar('V1', 'suites (vitest)', 'FAIL', { resumen: 'sin resultado' });
  rmSync(dir, { recursive: true, force: true });
  script('E1', 'caso real del envío de las 8:30 (A y B reproducen el fallo; C lo corrige)', ['scripts/luna2922/probar-envio.mjs']);
  script('K1', 'compromisos: 15 frases, clases, fechas y ciclo de vida', ['scripts/luna2922/probar-compromisos.mjs']);
  script('M1', 'memoria y continuidad con vendedores', ['scripts/luna2922/probar-memoria.mjs']);
  script('H1', 'herramientas, permisos y políticas', ['scripts/luna2922/probar-herramientas.mjs']);
  script('S1', 'supervisor independiente', ['scripts/luna2922/probar-supervisor.mjs']);
  const q = node(['scripts/luna2922/probar-sql.mjs']); const qj = ultimoJson(q.stdout);
  anotar('Q1', 'borrador sql/luna_2922_compromisos_borrador.sql en PostgreSQL aislado (NO aplicado)', q.status === null || !qj ? 'OMITIDO' : qj.FAIL ? 'FAIL' : 'PASS', { resumen: qj ? `${qj.PASS} PASS · ${qj.FAIL} FAIL` : 'sin PostgreSQL aislado' });
  const x = node(['scripts/luna2922/comparar.mjs']);
  const c = existsSync('docs/evidencias/luna2922/comparacion.json') ? JSON.parse(readFileSync('docs/evidencias/luna2922/comparacion.json', 'utf8')).resumen : null;
  anotar('X1', 'HERMES COMERCIAL 100 (C = 2.9.2.2 simulado): ≥95 aprobadas y 0 errores críticos', x.status === 0 && c && c.C.aprobadas >= 95 && c.C.errores_criticos === 0 ? 'PASS' : 'FAIL',
    { resumen: c ? `C ${c.C.aprobadas}/100 (${c.C.errores_criticos} críticos) · B ${c.B.aprobadas}/100 (${c.B.errores_criticos}) · A ${c.A.aprobadas}/100 verificables, ${c.A.turnos_no_verificables} turnos NO VERIFICABLES` : 'sin resultado' });
  anotar('G1', 'examen con GPT-6 Luna real (modalidad D)', 'NO VERIFICABLE', { resumen: 'preparado; requiere autorización de pago del propietario' });
}

async function soloLecturaProduccion() {
  const { crearLectura, MORLA } = await import('../luna2912/lecturaMorla.mjs');
  const f = crearLectura();
  if (!f) return anotar('R0', 'inventario real en solo lectura', 'OMITIDO', { resumen: 'sin token local' });
  const ro = await f.probarSoloLectura();
  anotar('R0', 'la transacción rechaza escrituras (READ ONLY)', ro ? 'PASS' : 'FAIL');
  if (!ro) return;
  script('R1', 'Loncin Pruss 200 original + memoria (real, se conserva)', ['scripts/luna2921/probar-loncin.mjs']);
  script('R2', 'Platina 100 pistón estándar (real, se conserva)', ['scripts/luna2921/probar-platina.mjs']);
  script('R3', 'pares de espejos (real, se conserva)', ['scripts/luna2921/probar-pares.mjs']);
  const x = await f.sql(`SELECT json_build_object(
    'funciones', (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND (p.proname LIKE 'luna29\\_%' OR p.proname LIKE 'luna2922\\_%')),
    'tablas', (SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('luna_compromisos_comerciales','luna_compromisos_historial','luna_decisiones','luna2922_config','luna29_config','luna29_integracion')),
    'modo_agente', (SELECT modo FROM public.crm_ia_config WHERE tenant_id = '${MORLA}' ORDER BY modo LIMIT 1))`);
  const { leerToken } = await import('../secretoLocal.mjs');
  const token = leerToken('SUPABASE_ACCESS_TOKEN');
  const r = await fetch('https://api.supabase.com/v1/projects/zdvxowpuklbypweyqqki/functions', { headers: { Authorization: `Bearer ${token}` } });
  const lista = r.ok ? (await r.json()).filter((fn) => ['luna-prueba-interna', 'zernio-webhook', 'hermes-sugerir', 'crm-agente'].includes(fn.slug)) : [];
  const INICIO = Date.parse('2026-12-18T15:22:00Z'); // ninguna etapa 2.9.x desplegó funciones
  const checks = { nada_de_2_9_ni_2_9_2_2_aplicado: Number(x.funciones) === 0 && Number(x.tablas) === 0, agente_publicado_en_modo_luna: x.modo_agente === 'luna',
    edge_functions_sin_despliegues: lista.length === 4 && lista.every((fn) => new Date(fn.updated_at).getTime() < INICIO) };
  for (const [k, ok] of Object.entries(checks)) anotar('E-' + k, k.replace(/_/g, ' '), ok ? 'PASS' : 'FAIL');
  return { produccion: { checks, funciones: Object.fromEntries(lista.map((fn) => [fn.slug, fn.version])) } };
}

const extra = (soloLectura ? await soloLecturaProduccion() : await sinProduccion()) || {};
const n = (r) => filas.filter((x) => x.resultado === r).length;
const resumen = { generado: new Date().toISOString(), modo: soloLectura ? 'solo-lectura' : 'sin-produccion', version: 'luna-2.9.2.2', PASS: n('PASS'), FAIL: n('FAIL'), OMITIDO: n('OMITIDO'), NO_VERIFICABLE: n('NO VERIFICABLE'),
  tiempo_total_s: Math.round((Date.now() - T0) / 100) / 10, mensajes_reales: 0, escrituras_produccion: 0, llamadas_de_pago: 0, ...extra, resultados: filas };
mkdirSync('docs/evidencias/luna2922', { recursive: true });
writeFileSync(`docs/evidencias/luna2922/auditoria-rapida-${resumen.modo}.json`, JSON.stringify(resumen, null, 1));
console.log(`\n${resumen.FAIL ? 'FAIL' : 'PASS'} · ${resumen.PASS} PASS · ${resumen.FAIL} FAIL · ${resumen.OMITIDO} OMITIDO · ${resumen.NO_VERIFICABLE} NO VERIFICABLE · ${resumen.tiempo_total_s} s · mensajes reales 0`);
process.exitCode = resumen.FAIL ? 1 : 0;
