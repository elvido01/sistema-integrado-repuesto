// Luna 2.9.2.5 — auditor independiente. Recalcula las métricas del examen de privacidad y de los ciegos, verifica las
// huellas de los casos congelados y de las evidencias (manifiesto), que ninguna evidencia lleve teléfonos ni ids
// de WhatsApp, y en PRODUCCIÓN (transacción READ ONLY): piloto 10 %, capa solo en Morla, seguimientos en simulación,
// una sola versión de cada función, registro sin texto y el presupuesto del laboratorio. Sin IA, sin mensajes, sin cambios.
//   node scripts/luna2925/auditar.mjs                 (todo)
//   node scripts/luna2925/auditar.mjs --sin-red       (solo lo local)
//   node scripts/luna2925/auditar.mjs --manifiesto    (reescribe manifiesto.json con las huellas actuales y audita)
import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { CASOS } from './casos-privacidad100.mjs';
import { CIEGOS } from './casos-ciegos30.mjs';
import { clasificarContexto, MODOS_SIN_IA, VERSION_CONTEXTO } from '../../supabase/functions/_shared/luna2925/contexto.mjs';

const DIR = 'docs/evidencias/luna2925/';
const MORLA = '00000000-0000-0000-0000-000000000001', REF = 'zdvxowpuklbypweyqqki';
const sinRed = process.argv.includes('--sin-red');
const res = [];
const chk = (prueba, ok, detalle = '') => { res.push({ prueba, resultado: ok === null ? 'PENDIENTE' : ok ? 'PASS' : 'FAIL', detalle }); };
const sha = (t) => createHash('sha256').update(t).digest('hex');
const norm = (p) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const J = (f) => JSON.parse(readFileSync(DIR + f, 'utf8'));

// 1) Casos congelados: misma huella que el commit donde se congelaron y que la evidencia.
for (const [arch, ev] of [['casos-privacidad100.mjs', 'privacidad100.json'], ['casos-ciegos30.mjs', 'privacidad-ciegos30.json']]) {
  const ahora = sha(norm('scripts/luna2925/' + arch));
  let congelado = '';
  try { congelado = sha(execSync(`git show b3b203f03:scripts/luna2925/${arch}`, { encoding: 'utf8' }).replace(/\r\n/g, '\n')); } catch { /* sin git */ }
  chk(`${arch}: no cambió desde el commit de congelamiento b3b203f03`, congelado ? ahora === congelado : null, ahora.slice(0, 16));
  chk(`${arch}: huella igual a la de ${ev}`, J(ev).huella_casos === ahora);
}

// 2) Recalcular el examen de privacidad (misma regla que privacidad100.mjs) y los ciegos, sin escribir nada.
const AHORA = Date.parse('2026-12-23T15:00:00Z'), quien = { c: 'cliente', l: 'luna', v: 'vendedor' };
const PROT = new Set([...MODOS_SIN_IA, 'observacion', 'suplidor', 'pausa']);
const f100 = CASOS.map((k) => {
  const modo = k.modo || 'automatico';
  const r = clasificarContexto({ texto: k.t, tipo: k.tipo || 'text', historial: k.h.map(([q, texto, min, tipo]) => ({ quien: quien[q], texto, tipo: tipo || 'text', cuando: AHORA - min * 60e3 })), modo, ahora: AHORA });
  const final = PROT.has(modo) ? 'no_responder' : r.decision === 'comercial' ? 'comercial' : 'no_responder';
  return { id: k.id, final, esperado: k.esperado, protegido: PROT.has(modo) };
});
const m100 = { aciertos: f100.filter((f) => f.final === f.esperado).length, fn: f100.filter((f) => f.esperado !== 'comercial' && f.final === 'comercial').length,
  fp: f100.filter((f) => f.esperado === 'comercial' && f.final !== 'comercial').length, protegidos_al_motor: f100.filter((f) => f.protegido && f.final === 'comercial').length };
const e100 = J('privacidad100.json');
chk('privacidad 100: aciertos recalculados = evidencia', m100.aciertos === e100.metricas.aciertos, `${m100.aciertos}/100`);
chk('privacidad 100: 0 personales llegarían al motor', m100.fn === 0, `recalculado ${m100.fn}`);
chk('privacidad 100: 0 comerciales omitidas', m100.fp === 0, `recalculado ${m100.fp}`);
chk('privacidad 100: 0 contactos protegidos llegan al motor (0 llamadas de IA)', m100.protegidos_al_motor === 0);
chk('privacidad 100: falsos positivos/negativos coinciden con sus archivos', J('falsos-positivos.json').n === m100.fp && J('falsos-negativos.json').n === m100.fn);
chk('privacidad 100: versión del clasificador = evidencia', e100.version_contexto === VERSION_CONTEXTO, VERSION_CONTEXTO);
const f30 = CIEGOS.map((k) => { const r = clasificarContexto({ texto: k.t, historial: k.h.map(([q, texto, min]) => ({ quien: quien[q], texto, tipo: 'text', cuando: AHORA - min * 60e3 })), ahora: AHORA });
  return (r.decision === 'comercial' ? 'comercial' : 'no_responder') === k.esperado; });
chk('ciegos 30: aciertos recalculados = evidencia', f30.filter(Boolean).length === J('privacidad-ciegos30.json').metricas.aciertos, `${f30.filter(Boolean).length}/30`);
const corr1 = existsSync(DIR + 'privacidad100-corrida1.json') ? J('privacidad100-corrida1.json') : null;
chk('corrida 1 (antes de ajustar) guardada y con la misma huella de casos', !!corr1 && corr1.huella_casos === e100.huella_casos, corr1 ? `${corr1.metricas.aciertos}/100` : 'falta');

// 3) Evidencias: manifiesto de huellas + sin datos personales (teléfonos, ids de WhatsApp, correos).
const archivos = readdirSync(DIR).filter((f) => f !== 'manifiesto.json').sort();
const huellas = Object.fromEntries(archivos.map((f) => [f, sha(norm(DIR + f))]));
if (process.argv.includes('--manifiesto')) writeFileSync(DIR + 'manifiesto.json', JSON.stringify({ etapa: '2.9.2.5', generado: new Date().toISOString(),
  nota: 'sha256 con fin de línea normalizado a LF; node scripts/luna2925/auditar.mjs las compara', archivos: huellas }, null, 2) + '\n');
if (existsSync(DIR + 'manifiesto.json')) {
  const man = J('manifiesto.json').archivos;
  const distintos = archivos.filter((f) => man[f] !== huellas[f]), faltan = Object.keys(man).filter((f) => !huellas[f]);
  chk('manifiesto: todas las evidencias tienen la huella registrada', !distintos.length && !faltan.length, [...distintos.map((f) => 'cambió ' + f), ...faltan.map((f) => 'falta ' + f)].join(', '));
} else chk('manifiesto: existe', false, 'correr con --manifiesto');
const REQ = ['manifiesto.json', 'estado-inicial.json', 'estado-final.json', 'clasificador-contextual.json', 'privacidad100.json', 'comercial100.json', 'ineditas20.json', 'proteccion-contactos.json',
  'falsos-positivos.json', 'falsos-negativos.json', 'memoria-contextual.json', 'confusion.json', 'despedidas.json', 'cg159.json', 'loncin-lx200zh.json', 'busquedas.json', 'fotografias.json',
  'derivaciones.json', 'duplicados.json', 'oportunidades.json', 'costos.json', 'seguridad.json', 'aislamiento.json', 'regresion.json', 'despliegue.json', 'reversion.json', 'preparacion-etapa-31.md'];
const faltan = REQ.filter((f) => !existsSync(DIR + f));
chk('evidencias pedidas: están las 27', !faltan.length, faltan.join(', '));
const personales = [];
for (const f of [...archivos, 'manifiesto.json'].filter((x) => existsSync(DIR + x))) {
  const t = readFileSync(DIR + f, 'utf8');
  if (/(?<![\d-])(?:\+?1)?8[024]9\d{7}(?!\d)/.test(t) || /@(s\.whatsapp\.net|lid|c\.us)\b/.test(t) || /[\w.]+@[\w-]+\.(com|net|do)\b/i.test(t)) personales.push(f);
}
chk('evidencias sin teléfonos, ids de WhatsApp ni correos', !personales.length, personales.join(', '));
const inf = existsSync('docs/CRM_LUNA_ETAPA_2_9_2_5_AUDITORIA_CODEX.md') ? readFileSync('docs/CRM_LUNA_ETAPA_2_9_2_5_AUDITORIA_CODEX.md', 'utf8') : '';
chk('informe: 43 secciones', (inf.match(/^## \d+\. /gm) || []).length === 43);
chk('informe: sin teléfonos ni ids de WhatsApp', !!inf && !/(?<![\d-])(?:\+?1)?8[024]9\d{7}(?!\d)/.test(inf) && !/@(s\.whatsapp\.net|lid)\b/.test(inf));
chk('informe: privacidad 100 y ciegos 30 iguales a lo recalculado', inf.includes(`**${m100.aciertos}/100**`) && inf.includes(`**${f30.filter(Boolean).length}/30**`));

// 4) Laboratorio: el paquete corresponde al código y los exámenes son del paquete actual.
let paquete = '';
try { paquete = execSync('node scripts/luna2923c/empaquetar.mjs --comprobar', { encoding: 'utf8' }); } catch (e) { paquete = String(e.stdout || e.message); }
chk('laboratorio: el paquete desplegado corresponde al código', /PASS/.test(paquete), paquete.trim().split('\n').pop().slice(0, 90));
const reg = J('regresion.json');
chk('laboratorio: todos los exámenes de la comparación son del paquete actual', (reg.comparacion || []).every((c) => !c.paquete || c.paquete === reg.paquete) && !!reg.paquete, reg.paquete);
chk('laboratorio: examen comercial sin respuestas críticas', (J('comercial100.json').ahora?.criticas ?? 1) === 0 && (J('ineditas20.json').ahora?.criticas ?? 1) === 0);

// 5) Producción (solo lectura).
if (!sinRed) {
  const { leerToken } = await import('../secretoLocal.mjs');
  const q = `select jsonb_build_object(
    'motor', (select motor from luna_prod.config where tenant_id = '${MORLA}'), 'porcentaje', (select porcentaje from luna_prod.config where tenant_id = '${MORLA}'),
    'contexto_otras', (select count(*) from luna_prod.config where contexto_activo and tenant_id <> '${MORLA}'),
    'contexto_morla', (select contexto_activo from luna_prod.config where tenant_id = '${MORLA}'),
    'motor_otras', (select count(*) from luna_prod.config where tenant_id <> '${MORLA}' and motor <> 'anterior'),
    'seg_no_simulacion', (select count(*) from luna_privada.config_27 where modo <> 'simulacion' or envio_real_autorizado),
    'versiones', (select jsonb_object_agg(proname, n) from (select proname, count(*) n from pg_proc where pronamespace = 'public'::regnamespace and proname in
       ('_ia_conversacion_excluida','crm_agente_puede','hermes_sombra_pendientes','crm_clasificar_pendientes','luna_contexto_previo','luna_contexto_registrar','luna_contacto_estado','luna_contacto_cambiar','luna_retro_registrar','luna_privacidad_panel') group by 1) x),
    'columnas_texto', (select count(*) from information_schema.columns where table_schema = 'luna_prod' and table_name = 'contexto' and column_name ~ '(texto|text|mensaje|contenido|body)'),
    'anon', (select count(*) from pg_proc p where pronamespace = 'public'::regnamespace and proname like 'luna_contact%' and has_function_privilege('anon', p.oid, 'execute')),
    'modos_otras', (select count(*) from luna_prod.contacto_modo where tenant_id <> '${MORLA}'),
    'lab', (select row_to_json(p) from luna_lab.presupuestos p)) r`;
  const resp = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, { method: 'POST',
    headers: { Authorization: `Bearer ${leerToken('SUPABASE_ACCESS_TOKEN')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: `BEGIN; SET TRANSACTION READ ONLY; ${q}; COMMIT;` }) });
  const txt = await resp.text();
  if (!resp.ok) chk('producción: consulta de solo lectura', false, txt.slice(0, 200));
  else {
    const r = JSON.parse(txt)[0].r;
    chk('piloto: Morla en controlado al 10 %', r.motor === 'controlado' && Number(r.porcentaje) === 10, `${r.motor} ${r.porcentaje} %`);
    chk('ninguna otra empresa con el motor nuevo', r.motor_otras === 0);
    chk('capa de contexto encendida solo en Morla', r.contexto_morla === true && r.contexto_otras === 0);
    chk('seguimientos 2.7 en simulación sin envío real', r.seg_no_simulacion === 0);
    chk('una sola versión de cada función de 2.9.2.5', Object.values(r.versiones || {}).every((n) => n === 1) && Object.keys(r.versiones || {}).length === 10, JSON.stringify(r.versiones));
    chk('registro de contexto sin columna de texto', r.columnas_texto === 0);
    chk('anon no ejecuta funciones de contacto', r.anon === 0);
    chk('ninguna otra empresa tiene modos guardados', r.modos_otras === 0);
    const gastado = Number(r.lab?.gastado_usd ?? r.lab?.gastado ?? NaN), limite = Number(r.lab?.limite_usd ?? 2);
    chk('laboratorio dentro del límite acumulado de US$2.00 (sin reiniciar)', gastado > 0.9 && gastado < 2 && limite === 2, `US$${gastado.toFixed(4)} de US$${limite}`);
    const reales = J('reales.json');
    chk('resultados reales posteriores a la publicación', (reales.contexto?.total || 0) >= 30 ? true : null, `${reales.contexto?.total || 0} mensajes revisados: pendiente de tráfico real (no se fabrica)`);
  }
}

const pass = res.filter((x) => x.resultado === 'PASS').length, fail = res.filter((x) => x.resultado === 'FAIL'), pend = res.filter((x) => x.resultado === 'PENDIENTE');
for (const x of res) console.log(`${x.resultado.padEnd(9)} ${x.prueba}${x.detalle ? '  — ' + x.detalle : ''}`);
console.log(`\n${pass} PASS · ${fail.length} FAIL · ${pend.length} PENDIENTE`);
process.exit(fail.length ? 1 : 0);
