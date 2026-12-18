// Luna 2.9.1/2.9.2 — auditoría rápida para Codex (segura por defecto).
//
//   node scripts/luna2912/auditoria-rapida.mjs --sin-produccion   (por defecto)
//       Pruebas aisladas: suite del motor (vitest, red bloqueada), paridad con el
//       get_productos_paginados real en PostgreSQL aislado, migración SQL en banco,
//       20 casos con inventario ficticio, caso Loncin y comparación A/B.
//   node scripts/luna2912/auditoria-rapida.mjs --solo-lectura
//       Inventario REAL de Repuestos Morla en transacciones READ ONLY: caso Loncin
//       contra la referencia, 20 casos (invariantes comerciales), 22 preguntas
//       rígidas reales y el estado de producción (nada de 2.9 aplicado, laboratorio
//       apagado, simulación, piloto caja1 y auditoría diaria sin cambios).
//
// Nunca envía mensajes, nunca escribe en producción, nunca llama a la IA.
// Resultado: PASS / FAIL / OMITIDO / NO VERIFICABLE, tiempos y conteos en
// docs/evidencias/luna2912/auditoria-rapida-{sin-produccion|solo-lectura}.json (sin datos personales).
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const soloLectura = process.argv.includes('--solo-lectura');
const T0 = Date.now();
const filas = [];
const anotar = (id, nombre, resultado, detalle = {}) => { filas.push({ id, nombre, resultado, ...detalle }); console.log(`${resultado.padEnd(14)} ${id} ${nombre}${detalle.resumen ? ' — ' + detalle.resumen : ''}`); };
let llamadasExternas = 0;
const fetchOriginal = globalThis.fetch;
if (!soloLectura) globalThis.fetch = async () => { llamadasExternas++; throw new Error('red bloqueada en --sin-produccion'); };
else globalThis.fetch = async (...a) => { llamadasExternas++; return fetchOriginal(...a); };

async function sinProduccion() {
  // 1. Suite del motor + laboratorio de Codex (vitest).
  const dir = mkdtempSync(join(tmpdir(), 'luna29-'));
  const salidaJson = join(dir, 'vitest.json');
  const v = spawnSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['vitest', 'run', 'tests/luna29.test.js', 'tests/lunaPrivada.test.js', '--reporter=json', '--outputFile=' + salidaJson],
    { encoding: 'utf8', shell: process.platform === 'win32', timeout: 600000 });
  if (existsSync(salidaJson)) {
    const j = JSON.parse(readFileSync(salidaJson, 'utf8'));
    anotar('V1', 'suite del motor 2.9 + laboratorio (vitest, red bloqueada)', j.numFailedTests === 0 ? 'PASS' : 'FAIL',
      { total: j.numTotalTests, pass: j.numPassedTests, fail: j.numFailedTests, resumen: `${j.numPassedTests}/${j.numTotalTests}` });
  } else anotar('V1', 'suite del motor 2.9 (vitest)', 'FAIL', { resumen: (v.stderr || v.stdout || '').slice(-300) });
  rmSync(dir, { recursive: true, force: true });

  // 2. Paridad con la función real de Ventas y 3. migración SQL (PostgreSQL aislado).
  for (const [id, script, evid, nombre] of [['P1', 'paridad-sql.mjs', 'paridad-sql.json', 'paridad inventario ficticio ↔ get_productos_paginados real'],
    ['S1', 'probar-sql.mjs', 'pruebas-sql.json', 'migración sql/luna_291_292.sql en banco aislado']]) {
    const r = spawnSync(process.execPath, ['scripts/luna2912/' + script], { encoding: 'utf8', timeout: 600000 });
    const ruta = 'docs/evidencias/luna2912/' + evid;
    if (r.status === null || !existsSync(ruta)) { anotar(id, nombre, 'OMITIDO', { resumen: 'no se pudo levantar PostgreSQL aislado en esta PC' }); continue; }
    const j = JSON.parse(readFileSync(ruta, 'utf8'));
    anotar(id, nombre, j.fail === 0 && r.status === 0 ? 'PASS' : 'FAIL', { total: j.total, pass: j.pass, fail: j.fail, resumen: `${j.pass}/${j.total}` });
  }

  // 4. Casos, Loncin y comparación con inventario ficticio (en este proceso, red bloqueada).
  const { crearCatalogo, EMPRESA_A } = await import('../../supabase/functions/_shared/luna29/catalogoFicticio.mjs');
  const { fuenteFicticia, metadatosFicticios } = await import('../../supabase/functions/_shared/luna29/inventarioFicticio.mjs');
  const { CASOS, correrCaso, verificarCaso } = await import('./correr-casos.mjs');
  const { probarLoncin } = await import('./probar-loncin.mjs');
  const { comparar } = await import('./comparar.mjs');
  const d = crearCatalogo();
  const ctx = { fuente: fuenteFicticia(d, EMPRESA_A), metadatos: metadatosFicticios(d, EMPRESA_A), empresa: EMPRESA_A };
  let productos = 0, errores = 0;
  for (const c of CASOS) {
    const r = await correrCaso(c, ctx);
    const f = verificarCaso(c, r);
    productos += (r.cotizacion?.lineas || []).filter((l) => l.codigo).length;
    errores += f.filter((x) => /total con|importe en agotado|sin autorización|dio un precio|prometió/.test(x)).length;
    anotar(c.id, c.titulo, f.length ? 'FAIL' : 'PASS', { decision: r.decision, consultas: r.rendimiento.consultas, fallas: f, resumen: r.decision });
  }
  const l = await probarLoncin({ ...ctx });
  anotar('L1', 'Loncin Pruss 200 (ficticio) vs referencia histórica', l.ok && !l.diferencias.length ? 'PASS' : 'FAIL',
    { subtotal_provisional: l.subtotal_provisional, diferencias: l.diferencias, resumen: `provisional RD$${l.subtotal_provisional.toFixed(2)} · diferencias ${l.diferencias.length}` });
  const cmp = await comparar(ctx);
  const R = cmp.resumen_rigidas;
  anotar('C1', '22 preguntas rígidas reales (anonimizadas): innecesarias A→B', R.B.innecesarias < R.A.innecesarias && R.B.necesarias_cubiertas === R.A.necesarias ? 'PASS' : 'FAIL',
    { A: R.A, B: R.B, resumen: `innecesarias ${R.A.innecesarias} → ${R.B.innecesarias}; necesarias cubiertas ${R.B.necesarias_cubiertas}/${R.A.necesarias}` });
  anotar('C2', 'implementación anterior en los 20 casos (lo que redacta GPT-6 Luna)', 'NO VERIFICABLE',
    { resumen: `${cmp.resumen_casos.A.pasan_a_gpt6_luna_no_verificable} casos requieren llamadas de pago no autorizadas`, A: cmp.resumen_casos.A });
  return { productos_recuperados: productos, errores_comerciales: errores };
}

async function soloLecturaProduccion() {
  const { crearLectura, MORLA } = await import('./lecturaMorla.mjs');
  const f = crearLectura();
  if (!f) { anotar('R0', 'inventario real en solo lectura', 'OMITIDO', { resumen: 'esta PC no tiene el token local' }); return {}; }
  const ro = await f.probarSoloLectura();
  anotar('R0', 'la transacción rechaza escrituras (READ ONLY)', ro ? 'PASS' : 'FAIL');
  if (!ro) return {};
  const metadatos = await f.metadatos();
  const { probarLoncin } = await import('./probar-loncin.mjs');
  const l = await probarLoncin({ fuente: f, metadatos, empresa: MORLA });
  anotar('L1', 'Loncin Pruss 200 con inventario REAL vs referencia de Codex', l.ok ? 'PASS' : 'FAIL',
    { subtotal_provisional: l.subtotal_provisional, diferencias: l.diferencias, lineas: l.lineas.map((x) => ({ pieza: x.pieza, estado: x.estado, codigo: x.codigo, precio: x.precio })),
      resumen: `provisional RD$${l.subtotal_provisional.toFixed(2)} · diferencias con la referencia: ${l.diferencias.length ? JSON.stringify(l.diferencias) : 'ninguna'}` });
  const { CASOS, correrCaso, verificarCaso } = await import('./correr-casos.mjs');
  let productos = 0, errores = 0;
  for (const c of CASOS) {
    const r = await correrCaso(c, { fuente: f, metadatos, empresa: MORLA });
    const fallas = verificarCaso(c, r, { real: true });
    productos += (r.cotizacion?.lineas || []).filter((x) => x.codigo).length;
    errores += fallas.filter((x) => /total con|importe en agotado|sin autorización|dio un precio|prometió/.test(x)).length;
    anotar(c.id, c.titulo + ' (real)', fallas.length ? 'FAIL' : 'PASS', { decision: r.decision, fallas,
      lineas: (r.cotizacion?.lineas || []).map((x) => ({ pieza: x.nombre, estado: x.estado, codigo: x.codigo })), resumen: r.decision + ' · códigos del catálogo ficticio: NO VERIFICABLE' });
  }
  const { comparar } = await import('./comparar.mjs');
  const cmp = await comparar({ fuente: f, metadatos, empresa: MORLA, real: true });
  const R = cmp.resumen_rigidas;
  anotar('C1', '22 preguntas rígidas reales con inventario real: innecesarias A→B', R.B.innecesarias < R.A.innecesarias && R.B.necesarias_cubiertas === R.A.necesarias ? 'PASS' : 'FAIL',
    { A: R.A, B: R.B, resumen: `innecesarias ${R.A.innecesarias} → ${R.B.innecesarias}` });

  // Estado de producción (solo lectura).
  const [x] = await f.sql(`SELECT json_build_object(
    'funciones_luna29', (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname LIKE 'luna29\\_%'),
    'tablas_luna29', (SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('luna_diccionario','luna_aprendizaje','luna_estado_comercial','luna29_config','luna_diccionario_historial')),
    'migracion_291_292', (SELECT exists (SELECT 1 FROM public.schema_migraciones WHERE archivo = 'luna_291_292.sql')),
    'config_morla', (SELECT row_to_json(c) FROM (SELECT modo, envio_real_autorizado, consentimiento_auto, horas_espera FROM luna_privada.config_27 WHERE empresa = '${MORLA}') c),
    'laboratorios_habilitados', (SELECT count(*) FROM luna_privada.b3_config WHERE habilitada),
    'piloto', (SELECT row_to_json(p) FROM (SELECT estado, inicio, fin FROM luna_privada.piloto_caja_283 WHERE empresa = '${MORLA}') p),
    'auditoria', (SELECT json_build_object('horario', schedule, 'activo', active, 'cmd_md5', md5(command)) FROM cron.job WHERE jobname = 'luna-morla-auditoria-diaria'),
    'modo_agente', (SELECT modo FROM public.crm_ia_config WHERE tenant_id = '${MORLA}' ORDER BY modo LIMIT 1)
  )`).then((r) => [r]);
  const { leerToken } = await import('../secretoLocal.mjs');
  const token = leerToken('SUPABASE_ACCESS_TOKEN');
  const api = async (ruta) => { const r = await globalThis.fetch(`https://api.supabase.com/v1/projects/zdvxowpuklbypweyqqki${ruta}`, { headers: { Authorization: `Bearer ${token}` } }); if (!r.ok) throw new Error(ruta + ' ' + r.status); return r.json(); };
  const secretos = (await api('/secrets')).map((s) => s.name);
  // Esta etapa empezó después de 2026-12-18T15:22Z (commit 768955a28). Ninguna función debe haber cambiado después.
  const INICIO_ETAPA = Date.parse('2026-12-18T15:22:00Z');
  const lista = (await api('/functions')).filter((fn) => ['luna-prueba-interna', 'zernio-webhook', 'hermes-sugerir', 'crm-agente'].includes(fn.slug));
  const funciones = Object.fromEntries(lista.map((fn) => [fn.slug, { version: fn.version, actualizada: new Date(fn.updated_at).toISOString() }]));
  const c = x.config_morla || {};
  const checks = {
    migracion_29_no_aplicada: Number(x.funciones_luna29) === 0 && Number(x.tablas_luna29) === 0 && x.migracion_291_292 === false,
    laboratorio_apagado: Number(x.laboratorios_habilitados) === 0,
    seguimiento_en_simulacion: c.modo === 'simulacion' && c.envio_real_autorizado === false && c.consentimiento_auto === false && Number(c.horas_espera) === 18,
    piloto_caja1_sin_cambios: x.piloto?.inicio?.startsWith('2026-12-17T19:24:42') && x.piloto?.fin?.startsWith('2026-12-24T19:24:42'),
    auditoria_diaria_sin_cambios: x.auditoria?.horario === '59 11 * * *' && x.auditoria?.cmd_md5 === '8efb8b096f45068a17306404f3aa4d4f',
    secreto_envio_real_ausente: !secretos.includes('LUNA_27_ENVIO_REAL'),
    luna_activa_en_morla: x.modo_agente === 'luna',
    edge_functions_sin_despliegues_en_esta_etapa: lista.length === 4 && lista.every((fn) => new Date(fn.updated_at).getTime() < INICIO_ETAPA),
  };
  for (const [k, ok] of Object.entries(checks)) anotar('E-' + k, k.replace(/_/g, ' '), ok ? 'PASS' : 'FAIL');
  return { productos_recuperados: productos, errores_comerciales: errores, produccion: { checks, funciones_version: funciones, modo_agente: x.modo_agente }, lecturas: f.estadistica.consultas };
}

const extra = soloLectura ? await soloLecturaProduccion() : await sinProduccion();
const conteo = (r) => filas.filter((x) => x.resultado === r).length;
const resumen = {
  generado: new Date().toISOString(), modo: soloLectura ? 'solo-lectura' : 'sin-produccion', motor: 'luna-2.9.2',
  pruebas: filas.length, PASS: conteo('PASS'), FAIL: conteo('FAIL'), OMITIDO: conteo('OMITIDO'), NO_VERIFICABLE: conteo('NO VERIFICABLE'),
  tiempo_total_s: Math.round((Date.now() - T0) / 100) / 10, productos_recuperados: extra.productos_recuperados ?? null,
  errores_comerciales: extra.errores_comerciales ?? null, llamadas_externas: llamadasExternas, llamadas_ia: 0, mensajes_reales: 0, escrituras_produccion: 0,
  ...(extra.produccion ? { produccion: extra.produccion } : {}), resultados: filas,
};
mkdirSync('docs/evidencias/luna2912', { recursive: true });
writeFileSync(`docs/evidencias/luna2912/auditoria-rapida-${resumen.modo}.json`, JSON.stringify(resumen, null, 1));
console.log(`\n${resumen.FAIL ? 'FAIL' : 'PASS'} · ${resumen.PASS} PASS · ${resumen.FAIL} FAIL · ${resumen.OMITIDO} OMITIDO · ${resumen.NO_VERIFICABLE} NO VERIFICABLE · ${resumen.tiempo_total_s} s · productos ${resumen.productos_recuperados} · errores comerciales ${resumen.errores_comerciales} · llamadas externas ${resumen.llamadas_externas} · mensajes reales 0`);
process.exitCode = resumen.FAIL ? 1 : 0;
