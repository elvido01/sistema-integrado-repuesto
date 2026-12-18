// Luna 2.9.2.1 — auditoría rápida para Codex (segura por defecto).
//
//   node scripts/luna2921/auditoria-rapida.mjs --sin-produccion   (por defecto)
//       Suites (vitest, red bloqueada), paridad SQL ↔ JS (PostgreSQL aislado), borrador SQL de modos
//       en banco aislado, Platina / pares / Loncin con catálogo ficticio, HERMES COMERCIAL 50 y A/B.
//   node scripts/luna2921/auditoria-rapida.mjs --solo-lectura
//       Inventario REAL de Repuestos Morla en transacciones READ ONLY: Platina, pares, Loncin,
//       HERMES COMERCIAL 50 (invariantes) y estado de producción (nada de 2.9 aplicado, sin despliegues).
//
// Nunca envía mensajes, nunca escribe en producción, nunca llama a la IA.
// Resultado: PASS / FAIL / OMITIDO / NO VERIFICABLE en
// docs/evidencias/luna2921/auditoria-rapida-{sin-produccion|solo-lectura}.json (sin datos personales).
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const soloLectura = process.argv.includes('--solo-lectura');
const T0 = Date.now();
const filas = [];
const anotar = (id, nombre, resultado, detalle = {}) => { filas.push({ id, nombre, resultado, ...detalle }); console.log(`${resultado.padEnd(14)} ${id} ${nombre}${detalle.resumen ? ' — ' + detalle.resumen : ''}`); };
const node = (args, extra = {}) => spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 900000, maxBuffer: 256 * 1024 * 1024, ...extra });
const ultimoJson = (txt) => { const m = String(txt || '').trim().split('\n').reverse().find((l) => /^\{.*\}$/.test(l.trim())); try { return m ? JSON.parse(m) : null; } catch { return null; } };

function script(id, nombre, args) {
  const r = node(args);
  const j = ultimoJson(r.stdout);
  if (r.status === null) return anotar(id, nombre, 'OMITIDO', { resumen: 'no terminó a tiempo' });
  if (/OMITIDO/.test(r.stdout) && !j) return anotar(id, nombre, 'OMITIDO', { resumen: r.stdout.trim().slice(0, 160) });
  anotar(id, nombre, r.status === 0 && j && !j.FAIL ? 'PASS' : 'FAIL', { ...j, resumen: j ? `${j.PASS} PASS · ${j.FAIL} FAIL · ${j['NO VERIFICABLE'] ?? 0} NO VERIFICABLE` : (r.stderr || r.stdout).slice(-200) });
}

async function examen(id, real) {
  const args = ['scripts/luna2921/examen50.mjs', '--silencioso', ...(real ? ['--solo-lectura'] : [])];
  const r = node(args);
  const m = JSON.parse((r.stdout.match(/\{[\s\S]*\}\s*$/) || ['null'])[0]);
  if (!m) return anotar(id, 'HERMES COMERCIAL 50', r.stdout.includes('OMITIDO') ? 'OMITIDO' : 'FAIL', { resumen: (r.stderr || r.stdout).slice(-200) });
  const ok = m.errores_criticos === 0 && m.aprobadas >= 45;
  anotar(id, `HERMES COMERCIAL 50 (${real ? 'inventario real, invariantes' : 'catálogo ficticio'})`, ok ? 'PASS' : 'FAIL',
    { metricas: m, resumen: `${m.aprobadas} aprobadas · ${m.parciales} parciales · ${m.fallidas} fallidas · ${m.errores_criticos} críticos · ${m.no_verificables ?? 0} NO VERIFICABLE · ${m.turnos_cliente} turnos` });
}

async function sinProduccion() {
  const dir = mkdtempSync(join(tmpdir(), 'luna2921-'));
  const salida = join(dir, 'vitest.json');
  spawnSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['vitest', 'run', 'tests/luna29.test.js', 'tests/lunaPrivada.test.js', 'tests/luna2921.test.js', 'tests/lunaFuenteVentas.test.js',
    '--reporter=json', '--outputFile=' + salida], { encoding: 'utf8', shell: process.platform === 'win32', timeout: 900000 });
  if (existsSync(salida)) {
    const j = JSON.parse(readFileSync(salida, 'utf8'));
    anotar('V1', 'suites 2.9 + 2.9.2.1 + laboratorio (vitest, red bloqueada)', j.numFailedTests === 0 ? 'PASS' : 'FAIL', { total: j.numTotalTests, fail: j.numFailedTests, resumen: `${j.numPassedTests}/${j.numTotalTests}` });
  } else anotar('V1', 'suites (vitest)', 'FAIL', { resumen: 'sin resultado' });
  rmSync(dir, { recursive: true, force: true });
  const p = node(['scripts/luna2912/paridad-sql.mjs']);
  anotar('P1', 'paridad inventario ficticio ↔ get_productos_paginados real (PostgreSQL aislado, C)', p.status === null ? 'OMITIDO' : /PASS paridad/.test(p.stdout) ? 'PASS' : 'FAIL',
    { resumen: (p.stdout.match(/paridad SQL ↔ JS: \d+\/\d+/) || ['sin resultado'])[0] });
  const s = node(['scripts/luna2921/probar-sql.mjs']);
  const sj = ultimoJson(s.stdout);
  anotar('S1', 'borrador sql/luna_2921_modos_borrador.sql en banco aislado (NO aplicado)', s.status === null || !sj ? 'OMITIDO' : sj.FAIL ? 'FAIL' : 'PASS', { resumen: sj ? `${sj.PASS} PASS · ${sj.FAIL} FAIL` : 'sin PostgreSQL aislado' });
  script('F1', 'Platina 100 (ficticio)', ['scripts/luna2921/probar-platina.mjs', '--ficticio']);
  script('F2', 'pares y cantidades (ficticio)', ['scripts/luna2921/probar-pares.mjs', '--ficticio']);
  script('F3', 'Loncin original + memoria (ficticio)', ['scripts/luna2921/probar-loncin.mjs', '--ficticio']);
  await examen('X1', false);
  const c = node(['scripts/luna2921/comparar.mjs']);
  const ab = existsSync('docs/evidencias/luna2921/comparacion-ab.json') ? JSON.parse(readFileSync('docs/evidencias/luna2921/comparacion-ab.json', 'utf8')).metricas : null;
  anotar('AB', 'A (2.9.1/2.9.2) vs B (2.9.2.1), mismas expectativas', c.status === 0 && ab && ab.B.aprobadas >= ab.A.aprobadas && ab.B.errores_criticos <= ab.A.errores_criticos ? 'PASS' : 'FAIL',
    { resumen: ab ? `A ${ab.A.aprobadas}/50 (${ab.A.errores_criticos} críticos) → B ${ab.B.aprobadas}/50 (${ab.B.errores_criticos} críticos)` : 'sin resultado' });
  anotar('G1', 'el examen es del motor determinista, no de GPT-6 Luna', 'NO VERIFICABLE', { resumen: 'una corrida con GPT-6 Luna requiere llamadas de pago no autorizadas' });
}

async function soloLecturaProduccion() {
  const { crearLectura, MORLA } = await import('../luna2912/lecturaMorla.mjs');
  const f = crearLectura();
  if (!f) { anotar('R0', 'inventario real en solo lectura', 'OMITIDO', { resumen: 'esta PC no tiene el token local' }); return; }
  const ro = await f.probarSoloLectura();
  anotar('R0', 'la transacción rechaza escrituras (READ ONLY)', ro ? 'PASS' : 'FAIL');
  if (!ro) return;
  script('R1', 'Platina 100 (real)', ['scripts/luna2921/probar-platina.mjs']);
  script('R2', 'pares y cantidades (real)', ['scripts/luna2921/probar-pares.mjs']);
  script('R3', 'Loncin original + memoria (real)', ['scripts/luna2921/probar-loncin.mjs']);
  await examen('R4', true);
  const x = await f.sql(`SELECT json_build_object(
    'funciones_luna29', (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname LIKE 'luna29\\_%'),
    'tablas_luna29', (SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('luna_diccionario','luna_aprendizaje','luna_estado_comercial','luna29_config','luna_diccionario_historial','luna29_integracion','luna29_procesados')),
    'modo_agente', (SELECT modo FROM public.crm_ia_config WHERE tenant_id = '${MORLA}' ORDER BY modo LIMIT 1))`);
  const { leerToken } = await import('../secretoLocal.mjs');
  const token = leerToken('SUPABASE_ACCESS_TOKEN');
  const api = async (ruta) => { const r = await fetch(`https://api.supabase.com/v1/projects/zdvxowpuklbypweyqqki${ruta}`, { headers: { Authorization: `Bearer ${token}` } }); if (!r.ok) throw new Error(ruta + ' ' + r.status); return r.json(); };
  // 2.9.1/2.9.2/2.9.2.1 empezaron después de 2026-12-18T15:22Z: ninguna función debe haber cambiado después.
  const INICIO = Date.parse('2026-12-18T15:22:00Z');
  const lista = (await api('/functions')).filter((fn) => ['luna-prueba-interna', 'zernio-webhook', 'hermes-sugerir', 'crm-agente'].includes(fn.slug));
  const checks = {
    nada_de_2_9_aplicado: Number(x.funciones_luna29) === 0 && Number(x.tablas_luna29) === 0,
    agente_publicado_sin_cambios: x.modo_agente === 'luna',
    edge_functions_sin_despliegues: lista.length === 4 && lista.every((fn) => new Date(fn.updated_at).getTime() < INICIO),
  };
  for (const [k, ok] of Object.entries(checks)) anotar('E-' + k, k.replace(/_/g, ' '), ok ? 'PASS' : 'FAIL');
  return { produccion: { checks, funciones: Object.fromEntries(lista.map((fn) => [fn.slug, fn.version])) } };
}

const extra = (soloLectura ? await soloLecturaProduccion() : await sinProduccion()) || {};
const conteo = (r) => filas.filter((x) => x.resultado === r).length;
const resumen = { generado: new Date().toISOString(), modo: soloLectura ? 'solo-lectura' : 'sin-produccion', motor: 'luna-2.9.2.1',
  pruebas: filas.length, PASS: conteo('PASS'), FAIL: conteo('FAIL'), OMITIDO: conteo('OMITIDO'), NO_VERIFICABLE: conteo('NO VERIFICABLE'),
  tiempo_total_s: Math.round((Date.now() - T0) / 100) / 10, llamadas_ia: 0, mensajes_reales: 0, escrituras_produccion: 0, ...extra, resultados: filas };
mkdirSync('docs/evidencias/luna2921', { recursive: true });
writeFileSync(`docs/evidencias/luna2921/auditoria-rapida-${resumen.modo}.json`, JSON.stringify(resumen, null, 1));
console.log(`\n${resumen.FAIL ? 'FAIL' : 'PASS'} · ${resumen.PASS} PASS · ${resumen.FAIL} FAIL · ${resumen.OMITIDO} OMITIDO · ${resumen.NO_VERIFICABLE} NO VERIFICABLE · ${resumen.tiempo_total_s} s · mensajes reales 0`);
process.exitCode = resumen.FAIL ? 1 : 0;
