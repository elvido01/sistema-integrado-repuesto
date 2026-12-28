// Auditor de la etapa 2.8.3-C — un solo comando, SIN GASTO.
//   node scripts/luna283c/auditar.mjs --sin-gasto
//   node scripts/luna283c/auditar.mjs --fijar     (recalcula huellas; solo al cerrar la etapa)
// 1. Integridad del código y de la evidencia (huellas SHA-256).
// 2. Resultados guardados (38+ pruebas, 0 llamadas de red reales, 0 USD).
// 3. Revisión estática de seguridad (nada se enciende, sin reintentos, sin datos personales).
// 4. Pruebas deterministas críticas en el banco aislado (red real bloqueada).
// 5. Producción en SOLO LECTURA: Luna 3.2.3-A, piloto 50 %, solicitudes reales apagadas,
//    cero permisos reales, 283c sin aplicar, Edge Functions sin publicar.
// Ninguna llamada pagada: ni OpenAI ni Zernio. La red solo permite lecturas de Supabase.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const fetchReal = globalThis.fetch;
let bloqueadas = 0;
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  const metodo = (init.method || 'GET').toUpperCase();
  const lectura = u.startsWith('https://api.supabase.com/v1/projects/zdvxowpuklbypweyqqki/')
    && ((metodo === 'POST' && u.endsWith('/database/query') && /^\{"query":"BEGIN READ ONLY;/.test(String(init.body)))
        || (metodo === 'GET' && u.endsWith('/functions')));
  if (!lectura) { bloqueadas++; throw new Error('auditor: llamada no permitida ' + u.slice(0, 60)); }
  return fetchReal(url, init);
};

const DIR = 'docs/evidencias/luna283c';
const ARCHIVOS = [
  'sql/luna_seguimiento_283c.sql', 'sql/luna_seguimiento_283c_revertir.sql', 'sql/luna_seguimiento_283c_cron.sql', 'sql/luna_seguimiento_283c_activar.sql',
  'supabase/functions/_shared/consentimientoReal.mjs', 'supabase/functions/_shared/consentimientoBotones.mjs',
  'supabase/functions/luna-seguimiento/index.ts', 'supabase/functions/zernio-webhook/index.ts',
  'src/components/whatsapp/LunaConsentimientoC.jsx', 'scripts/probar-luna283c.mjs', 'scripts/luna27/banco.mjs',
  'scripts/luna283c/estado-produccion.mjs', 'scripts/luna283c/leer-inventario.mjs',
  `${DIR}/pruebas-283c.json`, `${DIR}/regresion.json`, `${DIR}/inventario-lectura.json`,
  'docs/CRM_LUNA_ETAPA_2_8_3_C_AUDITORIA_CODEX.md',
];
const huella = (f) => createHash('sha256').update(readFileSync(f, 'utf8').replace(/\r\n/g, '\n')).digest('hex');

if (process.argv.includes('--fijar')) {
  const h = Object.fromEntries(ARCHIVOS.map((f) => [f, huella(f)]));
  writeFileSync(`${DIR}/huellas.json`, JSON.stringify({ etapa: '2.8.3-C', fijado: new Date().toISOString(), huellas: h }, null, 2) + '\n');
  console.log('huellas fijadas:', ARCHIVOS.length);
  process.exit(0);
}

const checks = [];
const ok = (grupo, nombre, cond, detalle) => { checks.push({ grupo, nombre, ok: !!cond, detalle }); console.log(`${cond ? '✓' : '✗'} [${grupo}] ${nombre}${!cond && detalle ? ' — ' + JSON.stringify(detalle).slice(0, 200) : ''}`); };
console.log(`Auditoría 2.8.3-C ${process.argv.includes('--sin-gasto') ? '(--sin-gasto)' : ''}: sin OpenAI, sin Zernio, producción solo lectura\n`);

// 1. Integridad
const H = existsSync(`${DIR}/huellas.json`) ? JSON.parse(readFileSync(`${DIR}/huellas.json`, 'utf8')).huellas : {};
for (const f of ARCHIVOS) ok('integridad', f, existsSync(f) && H[f] === huella(f), existsSync(f) ? 'huella distinta' : 'falta');

// 2. Resultados guardados
const P = JSON.parse(readFileSync(`${DIR}/pruebas-283c.json`, 'utf8'));
const grupos = (g) => P.resultados.filter((r) => r.grupo === g);
ok('resultados', `Suite 2.8.3-C: ${P.ok}/${P.total}`, P.ok === P.total && P.total >= 39);
for (const [g, min] of [['A', 10], ['B', 10], ['C', 6], ['D', 6]]) ok('resultados', `Grupo ${g}: ${grupos(g).filter((r) => r.ok).length}/${grupos(g).length}`, grupos(g).length >= min && grupos(g).every((r) => r.ok));
ok('resultados', 'Cero llamadas de red reales en la suite', P.llamadas_red_reales === 0);
ok('resultados', 'Costo OpenAI US$0 (sin GPT)', P.costo_openai_usd === 0 && P.gpt === 'ninguna llamada');
const R = JSON.parse(readFileSync(`${DIR}/regresion.json`, 'utf8'));
ok('resultados', 'Regresión B.3.1 y B.2/B.3 completas', R.suites.some((s) => /283b31/.test(s.suite) && s.resultado === '90/90') && R.suites.some((s) => /283b23/.test(s.suite) && /^208\/208/.test(s.resultado)));

// 3. Revisión estática
const sql = readFileSync('sql/luna_seguimiento_283c.sql', 'utf8');
const sinComentarios = sql.split('\n').map((l) => l.replace(/--.*$/, '')).join('\n');
ok('estatico', 'La migración no enciende nada (ni flags en true ni cron)', !/(solicitud_real|captura_real|seguimiento_piloto|envio_real_solicitudes|envio_real_autorizado)\s*=\s*true/i.test(sinComentarios) && !/cron\.schedule/.test(sinComentarios));
ok('estatico', 'CHECK solo Morla + activación con responsable', /consentimiento_c_solo_morla/.test(sql) && /consentimiento_c_activacion/.test(sql) && /consentimiento_b1_real_solo_morla/.test(sql) && /c_proteger_b1/.test(sql));
ok('estatico', 'Límites del piloto acotados (≤5 solicitudes, ≤3 seguimientos)', /limite_solicitudes_dia between 1 and 5/.test(sql) && /limite_seguimientos_dia between 1 and 3/.test(sql));
ok('estatico', 'Servicio solo service_role; admin solo authenticated', /revoke all on function public\.luna283c_servicio[^;]+from public, anon, authenticated/.test(sql) && /grant execute on function public\.luna283c_admin\(text, jsonb\) to authenticated/.test(sql));
ok('estatico', 'El administrador no puede crear aceptaciones ni reanudar', !/p_accion = '(aceptar|reanudar|activar)'/.test(sql));
const js = readFileSync('supabase/functions/_shared/consentimientoReal.mjs', 'utf8');
ok('estatico', 'Una transmisión por solicitud y una por seguimiento privado (C.1), sin reintentos', (js.match(/await enviar\(/g) || []).length === 2 && !/for\s*\(.*intento|retry|reintent(ar|o)\s*\(/i.test(js.replace(/\/\/.*$/gm, '')));
ok('estatico', 'Sin secreto de envío real no se reserva nada', /if \(!envioReal\) return res;/.test(js));
const edge = readFileSync('supabase/functions/luna-seguimiento/index.ts', 'utf8');
ok('estatico', 'luna-seguimiento exige LUNA_283C_SOLICITUD_REAL', /lab \? 'LUNA_283C_LABORATORIO' : 'LUNA_283C_SOLICITUD_REAL'/.test(edge) && /Deno\.env\.get\(secreto\) === 'si'/.test(edge));
const wh = readFileSync('supabase/functions/zernio-webhook/index.ts', 'utf8');
ok('estatico', 'zernio-webhook: el texto libre nunca intercepta al agente', /if \(entrante && platform === 'whatsapp' && nuevoId && !botonLuna\) \{\s*\n?\s*await procesarTextoC/.test(wh.replace(/\r\n/g, '\n')) && /!enEspera && !botonLuna\)/.test(wh));
const personales = [];
for (const f of readdirSync(DIR)) {
  const t = readFileSync(`${DIR}/${f}`, 'utf8');
  if (/(?<!\d)(?:\+?1)?(?:809|829|849)(?!555)\d{7}(?!\d)/.test(t) || /eyJ[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9]{20,}|sb_secret/.test(t)) personales.push(f);
}
ok('estatico', 'Evidencia sin teléfonos reales ni credenciales', personales.length === 0, personales);

// 4. Pruebas deterministas críticas (banco aislado, red real bloqueada)
const criticas = 'A02,A06,B05,B07,B09,C01,C03,C06,D01,R01';
const s = spawnSync(process.execPath, ['scripts/probar-luna283c.mjs', '--solo=' + criticas], { encoding: 'utf8', timeout: 600000 });
const pasadas = (s.stdout.match(/^ {2}✓ /gm) || []).length;
ok('banco', `Pruebas críticas en el banco: ${pasadas}/${criticas.split(',').length}`, s.status === 0 && pasadas === criticas.split(',').length && /llamadas de red reales: 0/.test(s.stdout), s.stdout.split('\n').filter((l) => l.includes('✗')).slice(0, 3));

// 5. Producción, solo lectura
try {
  const { estadoProduccion, verificar } = await import('./estado-produccion.mjs');
  const e = await estadoProduccion();
  for (const c of verificar(e)) ok('produccion', c.nombre, c.ok, c.ok ? undefined : c.valor);
} catch (e) {
  ok('produccion', 'Lectura de producción', false, String(e.message).slice(0, 120));
}
ok('red', 'Ninguna llamada fuera de las lecturas permitidas', bloqueadas === 0, bloqueadas);

const fallas = checks.filter((c) => !c.ok);
console.log(`\n${checks.length - fallas.length}/${checks.length} verificaciones · llamadas pagadas: 0 · envíos: 0`);
process.exit(fallas.length ? 1 : 0);
