// Auditor de la etapa 2.8.3-C.1 — un solo comando, SIN GASTO.
//   node scripts/luna283c1/auditar.mjs --sin-gasto
//   node scripts/luna283c1/auditar.mjs --fijar            (huellas; solo al cerrar la etapa)
//   node scripts/luna283c1/auditar.mjs --guardar-estado   (foto de producción, solo lectura)
// 1. Integridad (SHA-256). 2. Resultados guardados. 3. Revisión estática.
// 4. Banco aislado: fallo de Codex antes (commit 797f350a9) y después, revocaciones, separación, duplicados.
// 5. Producción en SOLO LECTURA.
// Veredicto por punto: PASS / FAIL / NO VERIFICABLE. Lo no verificable NO cuenta como aprobado.
// Salida: 0 todo PASS · 1 hay FAIL · 2 sin FAIL pero con puntos NO VERIFICABLES.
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

const DIR = 'docs/evidencias/luna283c1';
const ARCHIVOS = [
  'sql/luna_seguimiento_283c.sql', 'sql/luna_seguimiento_283c_revertir.sql', 'sql/luna_seguimiento_283c_cron.sql', 'sql/luna_seguimiento_283c_activar.sql',
  'supabase/functions/_shared/consentimientoReal.mjs', 'supabase/functions/_shared/consentimientoBotones.mjs', 'supabase/functions/_shared/seguimientoLuna.mjs',
  'supabase/functions/luna-seguimiento/index.ts', 'supabase/functions/zernio-webhook/index.ts',
  'scripts/luna27/banco.mjs', 'scripts/probar-luna283c.mjs', 'scripts/probar-luna283c1.mjs', 'scripts/luna283c/estado-produccion.mjs',
  'docs/evidencias/luna283c/pruebas-283c.json', `${DIR}/pruebas-283c1.json`, `${DIR}/estado-produccion.json`,
  'docs/CRM_LUNA_ETAPA_2_8_3_C1_AUDITORIA_CODEX.md',
];
const texto = (f) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const huella = (f) => createHash('sha256').update(texto(f)).digest('hex');

if (process.argv.includes('--fijar')) {
  writeFileSync(`${DIR}/huellas.json`, JSON.stringify({ etapa: '2.8.3-C.1', fijado: new Date().toISOString(), huellas: Object.fromEntries(ARCHIVOS.map((f) => [f, huella(f)])) }, null, 2) + '\n');
  console.log('huellas fijadas:', ARCHIVOS.length);
  process.exit(0);
}
if (process.argv.includes('--guardar-estado')) {
  const { estadoProduccion, verificar } = await import('../luna283c/estado-produccion.mjs');
  const e = await estadoProduccion(); const v = verificar(e);
  writeFileSync(`${DIR}/estado-produccion.json`, JSON.stringify({ ...e, verificacion: v }, null, 2) + '\n');
  for (const c of v) console.log(`${c.ok ? 'PASS' : 'FAIL'} ${c.nombre}`);
  console.log('seguimientos enviados (total histórico):', e.seguimientos_enviados, '· intentos:', e.intentos_seguimiento);
  process.exit(v.every((c) => c.ok) ? 0 : 1);
}

const checks = [];
const anotar = (grupo, nombre, estado, detalle) => { checks.push({ grupo, nombre, estado }); console.log(`${estado.padEnd(14)} [${grupo}] ${nombre}${estado !== 'PASS' && detalle !== undefined ? ' — ' + JSON.stringify(detalle).slice(0, 220) : ''}`); };
const ok = (grupo, nombre, cond, detalle) => anotar(grupo, nombre, cond ? 'PASS' : 'FAIL', detalle);
const nv = (grupo, nombre, detalle) => anotar(grupo, nombre, 'NO VERIFICABLE', detalle);
console.log('Auditoría 2.8.3-C.1 (--sin-gasto): sin OpenAI, sin Zernio, producción solo lectura\n');

// 1. Integridad
const H = existsSync(`${DIR}/huellas.json`) ? JSON.parse(texto(`${DIR}/huellas.json`)).huellas : {};
for (const f of ARCHIVOS) ok('integridad', f, existsSync(f) && H[f] === huella(f), existsSync(f) ? 'huella distinta' : 'falta');

// 2. Resultados guardados (no se repiten las suites completas)
const P = JSON.parse(texto(`${DIR}/pruebas-283c1.json`));
const C = JSON.parse(texto('docs/evidencias/luna283c/pruebas-283c.json'));
const ESPERADAS = { A: ['A01', 'A02', 'A03', 'A04', 'A05', 'A06'], B: ['B01', 'B02', 'B03', 'B04', 'B05', 'B06'], C: ['C01', 'C02', 'C03', 'C04', 'C05', 'C06', 'C07'], D: ['D01', 'D02', 'D03', 'D04', 'D05', 'D06', 'D07'] };
for (const [g, ids] of Object.entries(ESPERADAS)) {
  const faltan = ids.filter((id) => !P.resultados.find((r) => r.id === id)?.ok);
  ok('resultados', `Grupo ${g}: ${ids.length - faltan.length}/${ids.length}`, faltan.length === 0, faltan);
}
ok('resultados', `Suite C.1 completa ${P.ok}/${P.total}`, P.ok === P.total);
ok('resultados', `Regresión 2.8.3-C ${C.ok}/${C.total}, corrida sobre ESTA migración`, C.ok === C.total && C.total >= 39 && C.migracion_sha256 === huella('sql/luna_seguimiento_283c.sql'));
ok('resultados', 'Fallo de Codex: antes 1, después 0', P.fallo_codex.antes.resultado === 1 && P.fallo_codex.despues === 0, P.fallo_codex);
ok('resultados', 'Cero red real y US$0 de OpenAI', P.llamadas_red_reales === 0 && C.llamadas_red_reales === 0 && P.costo_openai_usd === 0 && C.costo_openai_usd === 0);

// 3. Revisión estática
const sql = texto('sql/luna_seguimiento_283c.sql');
const limpio = sql.split('\n').map((l) => l.replace(/--.*$/, '')).join('\n');
ok('estatico', 'Instalar no enciende nada ni crea programadores', !/\bset\b[^;]*\b(solicitud_real|captura_real|seguimiento_piloto|laboratorio|envio_real_solicitudes|envio_real_autorizado)\s*=\s*true/i.test(limpio) && !/cron\.schedule/.test(limpio));
const cuerpo = (n) => (limpio.split('create or replace function luna_privada.' + n + '(')[1] ?? '').split('create or replace function')[0];
ok('estatico', 'El control del seguimiento usa el validador central del destinatario', /c_destinatario_motivo\(/.test(cuerpo('c_motivo_seguimiento')));
const js = texto('supabase/functions/_shared/consentimientoReal.mjs');
ok('estatico', 'Dos transmisiones en total (solicitud y seguimiento privado), cada una con su control justo antes', (js.match(/await enviar\(/g) || []).length === 2 && /'control'/.test(js) && /'lab_control'/.test(js));
const edge = texto('supabase/functions/luna-seguimiento/index.ts');
ok('estatico', 'Secretos separados: LUNA_283C_LABORATORIO y LUNA_283C_SOLICITUD_REAL', /lab \? 'LUNA_283C_LABORATORIO' : 'LUNA_283C_SOLICITUD_REAL'/.test(edge) && /Deno\.env\.get\(secreto\) === 'si'/.test(edge));
ok('estatico', 'El programador no llama la ruta de laboratorio', !/"accion"\s*[:,]\s*"laboratorio"|'accion',\s*'laboratorio'/.test(texto('sql/luna_seguimiento_283c_cron.sql')));
const activas = texto('sql/luna_seguimiento_283c_activar.sql').split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
ok('estatico', 'Activación: solo la FASE 2 (privada) es ejecutable y exige responsable', !/(solicitud_real|captura_real|seguimiento_piloto|seguimiento_autorizado)\s*=\s*true/.test(activas) && /v_responsable uuid := null/.test(activas));
const privados = [];
for (const f of [...readdirSync(DIR).map((x) => `${DIR}/${x}`), ...ARCHIVOS.filter((x) => existsSync(x) && !x.startsWith(DIR))]) {
  const t = texto(f);
  if (/(?<!\d)(?:\+?1)?(?:809|829|849)(?!555)\d{7}(?!\d)/.test(t) || /eyJ[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9]{20,}|sbp_[a-f0-9]{20,}/.test(t)) privados.push(f);
}
ok('estatico', 'Sin teléfonos reales ni credenciales en los archivos de la etapa', privados.length === 0, privados);

// 4. Banco aislado
const criticas = ['A00', 'A01', 'A03', 'A04', 'A05', 'B01', 'B02', 'B04', 'C02', 'C04', 'C05', 'C06', 'C07'];
const s = spawnSync(process.execPath, ['scripts/probar-luna283c1.mjs', '--solo=' + criticas.join(',')], { encoding: 'utf8', timeout: 900000 });
const salida = s.stdout || '';
if (!/pruebas · llamadas de red reales/.test(salida)) nv('banco', 'El banco aislado no pudo ejecutarse', (s.stderr || s.error?.message || '').slice(-200));
else {
  const env = [...salida.matchAll(/ENVIO_SIMULADO_TRAS_QUITAR_DESTINATARIO (\d+)/g)].map((m) => Number(m[1]));
  ok('banco', `Prueba exacta de Codex: anterior = ${env[0]}, corregida = ${env[1]}`, env[0] === 1 && env[1] === 0, env);
  for (const id of criticas) ok('banco', (salida.match(new RegExp(`[✓✗] (${id} .*)`)) || [])[1] ?? id, new RegExp(`✓ ${id} `).test(salida));
  ok('banco', 'Cero llamadas de red reales', /llamadas de red reales: 0/.test(salida));
}

// 5. Producción, solo lectura
let e = null; let v = null;
try { const m = await import('../luna283c/estado-produccion.mjs'); e = await m.estadoProduccion(); v = m.verificar(e); }
catch (x) { nv('produccion', 'No se pudo leer producción (token o red)', String(x.message).slice(0, 140)); }
if (e) {
  for (const c of v) ok('produccion', c.nombre, c.ok, c.valor);
  const foto = JSON.parse(texto(`${DIR}/estado-produccion.json`));
  ok('produccion', `Sin envíos comerciales nuevos desde la entrega (${foto.seguimientos_enviados} → ${e.seguimientos_enviados})`, Number(e.seguimientos_enviados) === Number(foto.seguimientos_enviados), { antes: foto.seguimientos_enviados, ahora: e.seguimientos_enviados });
}
nv('zernio', 'Comportamiento de Zernio real (botones, ids, entrega): se comprueba en la prueba privada, no aquí');
ok('red', 'Ninguna llamada fuera de las lecturas permitidas', bloqueadas === 0, bloqueadas);

const n = (x) => checks.filter((c) => c.estado === x).length;
console.log(`\nPASS ${n('PASS')} · FAIL ${n('FAIL')} · NO VERIFICABLE ${n('NO VERIFICABLE')} · llamadas pagadas: 0 · envíos reales: 0`);
process.exit(n('FAIL') ? 1 : n('NO VERIFICABLE') ? 2 : 0);
