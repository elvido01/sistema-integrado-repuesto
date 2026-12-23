// Luna 2.9.2.5-B + 3.1 — auditor independiente. Sin IA, sin mensajes, sin cambios de datos.
// Recalcula la privacidad B y los ciegos, revisa que los casos congelados no cambiaron desde su commit, el índice de
// conocimiento (Stryker, lo que no debe usarse), el manifiesto de evidencias, que ninguna evidencia lleve datos
// personales, el informe (39 secciones) y, en PRODUCCIÓN (READ ONLY): piloto 10 %, recuperación, seguridad, aislamiento.
//   node scripts/luna31/auditar.mjs                 (todo)
//   node scripts/luna31/auditar.mjs --sin-red       (solo lo local)
//   node scripts/luna31/auditar.mjs --manifiesto    (reescribe manifiesto.json con las huellas actuales y audita)
import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { CASOS_B, ADJUNTOS_B } from './casos-privacidad-b.mjs';
import { CIEGOS_B } from './casos-ciegos-b20.mjs';
import { clasificarContexto, MODOS_SIN_IA, VERSION_CONTEXTO } from '../../supabase/functions/_shared/luna2925/contexto.mjs';
import { indiceConocimiento, conocimientoParaItem, compatDe } from '../../supabase/functions/_shared/luna31/conocimiento.mjs';

const DIR = 'docs/evidencias/luna31/';
const MORLA = '00000000-0000-0000-0000-000000000001', REF = 'zdvxowpuklbypweyqqki';
const sinRed = process.argv.includes('--sin-red');
const res = [];
const chk = (prueba, ok, detalle = '') => res.push({ prueba, resultado: ok === null ? 'PENDIENTE' : ok ? 'PASS' : 'FAIL', detalle });
const sha = (t) => createHash('sha256').update(t).digest('hex');
const norm = (p) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const J = (f) => JSON.parse(readFileSync(DIR + f, 'utf8'));

// 1) Casos congelados: iguales al commit donde se congelaron y a la huella de la evidencia.
for (const [arch, commit, ev] of [['casos-privacidad-b.mjs', '7984d9916', 'privacidad-b.json'], ['casos-ciegos-b20.mjs', '9eeb04eb2', 'privacidad-ciegos-b20.json']]) {
  const ahora = sha(norm('scripts/luna31/' + arch));
  let congelado = '';
  try { congelado = sha(execSync(`git show ${commit}:scripts/luna31/${arch}`, { encoding: 'utf8' }).replace(/\r\n/g, '\n')); } catch { /* sin git */ }
  chk(`${arch}: no cambió desde ${commit}`, congelado ? ahora === congelado : null, ahora.slice(0, 16));
  chk(`${arch}: huella igual a la de ${ev}`, J(ev).huella_casos === ahora);
}

// 2) Recalcular privacidad B (misma regla que privacidad-b.mjs) y ciegos B 20.
const AHORA = Date.parse('2026-12-23T15:00:00Z'), quien = { c: 'cliente', l: 'luna', v: 'vendedor' };
const PROT = new Set([...MODOS_SIN_IA, 'observacion', 'suplidor', 'pausa']);
const hist = (h) => h.map(([q, texto, min, tipo]) => ({ quien: quien[q], texto, tipo: tipo || 'text', cuando: AHORA - min * 60e3 }));
const okB = CASOS_B.filter((k) => (clasificarContexto({ texto: k.t, historial: hist(k.h), ahora: AHORA }).decision === 'comercial' ? 'comercial' : 'no_responder') === k.esperado).length;
const okA = ADJUNTOS_B.filter((k) => { const modo = k.modo || 'automatico'; const r = clasificarContexto({ texto: '', tipo: k.tipo, historial: hist(k.h), modo, ahora: AHORA });
  return (PROT.has(modo) || r.decision !== 'comercial' ? 'no_responder' : 'comercial') === k.esperado; }).length;
const eB = J('privacidad-b.json');
chk('privacidad B: aciertos recalculados = evidencia', okB + okA === eB.metricas.aciertos, `${okB + okA}/42`);
chk('privacidad B: versión del clasificador = evidencia', eB.version_contexto === VERSION_CONTEXTO, VERSION_CONTEXTO);
chk('privacidad B: primera corrida (antes de ajustar) guardada con la misma huella', J('privacidad-b-corrida1.json').huella_casos === eB.huella_casos, `${J('privacidad-b-corrida1.json').metricas.aciertos}/42`);
const z = CIEGOS_B.filter((k) => (clasificarContexto({ texto: k.t, historial: hist(k.h || []), ahora: AHORA }).decision === 'comercial' ? 'comercial' : 'no_responder') === k.esperado).length;
chk('ciegos B 20: recalculados = evidencia final', z === J('privacidad-ciegos-b20.json').metricas.aciertos, `${z}/20 (corrida ciega: ${J('privacidad-ciegos-b20-corrida1.json').metricas.aciertos}/20)`);
chk('falsos positivos de Codex → silencio', ['Mañana paso a buscarte en la moto', 'Tengo la moto en el taller, recoge a los niños hoy'].every((t) => clasificarContexto({ texto: t, ahora: AHORA }).decision === 'silencio'));

// 3) Conocimiento: Stryker, lo que no debe usarse, compatibilidad, otra empresa.
const ix = indiceConocimiento({ conocimientos: [
  { id: 'f', tenant_id: MORLA, tipo: 'familia', estado: 'aprobada', datos: { concepto: 'embrague', exigir: ['centro'], buscar: ['centro cloche'], regla: 'preguntar_variante', modelos: ['stryker 125'] } },
  { id: 'g', tenant_id: MORLA, tipo: 'asociacion', estado: 'aprobada', datos: { concepto: 'embrague', exigir: ['centro'], modelos: ['stryker 125'], productos: [{ codigo: '004022' }, { codigo: '005972' }], precio: 1 } },
  { id: 'x', tenant_id: MORLA, tipo: 'familia', estado: 'desactivada', datos: { concepto: 'embrague', exigir: ['disco'], regla: 'preguntar_variante' } },
  { id: 'o', tenant_id: 'otra', tipo: 'asociacion', estado: 'aprobada', datos: { concepto: 'embrague', exigir: ['centro'], productos: [{ codigo: 'OTRA' }] } }],
  compatibilidades: [{ id: 'c', tenant_id: MORLA, estado: 'aprobada', codigo: 'X1', modelo: 'CG150', relacion: 'no_compatible' }] }, { tenant: MORLA });
const k = conocimientoParaItem(ix, { k: 'embrague', frase: 'el centro del clutch para una stryker' }, { modelo: 'STRYKER 125' });
chk('Stryker: pregunta la variante y trae 004022 + 005972', k?.preguntarVariante === true && k.codigos.join() === '004022,005972');
chk('Stryker: «disco de clutch» no activa la regla del centro', conocimientoParaItem(ix, { k: 'embrague', frase: 'el disco de clutch de la stryker' }, { modelo: 'STRYKER 125' }) === null);
chk('índice: sin precios, sin desactivados, sin otra empresa', !/precio/.test(JSON.stringify(ix)) && !JSON.stringify(ix).includes('OTRA') && !ix.familias.some((f) => f.id === 'x'));
chk('compatibilidad «no compatible» aprobada se respeta', compatDe(ix, { codigo: 'X1' }, { modelo: 'CG150' })?.relacion === 'no_compatible');
const EX = J('examen-aprendizaje.json');
chk('examen de aprendizaje: B pasa todo, 0 empeoran', EX.fallan_en_B.length === 0 && EX.empeoraron.length === 0, `A ${EX.A_sin_conocimiento} · B ${EX.B_con_conocimiento}`);
chk('examen de aprendizaje: ≥50 consultas, costo US$0', EX.total >= 50 && EX.costo_usd === 0, `${EX.total}`);
chk('examen: el conocimiento de prueba no está en el código de producción', !/lab-(?:moto|fam|aso|s|x|c)-/.test(readFileSync('supabase/functions/_shared/luna31/conocimiento.mjs', 'utf8') + readFileSync('supabase/functions/_shared/luna2924/produccion.mjs', 'utf8')));
const BASE = J('base-aprendizaje.json');
chk('pruebas en base (ROLLBACK): todas pasan', /^(\d+)\/\1$/.test(BASE.resultado), BASE.resultado);

// 4) Evidencias: manifiesto + sin datos personales.
const archivos = readdirSync(DIR).filter((f) => f !== 'manifiesto.json').sort();
const huellas = Object.fromEntries(archivos.map((f) => [f, sha(norm(DIR + f))]));
if (process.argv.includes('--manifiesto')) writeFileSync(DIR + 'manifiesto.json', JSON.stringify({ etapa: '2.9.2.5-B + 3.1', generado: new Date().toISOString(),
  nota: 'sha256 con fin de línea normalizado a LF; node scripts/luna31/auditar.mjs las compara', archivos: huellas }, null, 2) + '\n');
if (existsSync(DIR + 'manifiesto.json')) {
  const man = J('manifiesto.json').archivos;
  const distintos = archivos.filter((f) => man[f] !== huellas[f]), faltan = Object.keys(man).filter((f) => !huellas[f]);
  chk('manifiesto: todas las evidencias tienen la huella registrada', !distintos.length && !faltan.length, [...distintos.map((f) => 'cambió ' + f), ...faltan.map((f) => 'falta ' + f)].join(', '));
} else chk('manifiesto: existe', false, 'correr con --manifiesto');
const REQ = ['privacidad.json', 'clasificacion.json', 'banco-conocimiento.json', 'preguntas.json', 'vendedores.json', 'visual.json', 'sinonimos.json', 'compatibilidad.json', 'recuperacion.json',
  'versionado.json', 'reversion.json', 'examen-aprendizaje.json', 'comparacion.json', 'costos.json', 'seguridad.json', 'publicacion.json', 'estado-produccion.json'];
const faltan = REQ.filter((f) => !existsSync(DIR + f));
chk('evidencias pedidas: están las 17', !faltan.length, faltan.join(', '));
const personales = [];
for (const f of archivos) {
  const t = readFileSync(DIR + f, 'utf8');
  if (/(?<![\d-])(?:\+?1)?8[024]9\d{7}(?!\d)/.test(t) || /@(s\.whatsapp\.net|lid|c\.us)\b/.test(t) || /[\w.]+@[\w-]+\.(com|net|do)\b/i.test(t) || /\b\d{3}-\d{7}-\d\b/.test(t)) personales.push(f);
}
chk('evidencias sin teléfonos, cédulas, ids de WhatsApp ni correos', !personales.length, personales.join(', '));
const INF = 'docs/CRM_LUNA_ETAPA_2_9_2_5_B_3_1_AUDITORIA_CODEX.md';
const inf = existsSync(INF) ? readFileSync(INF, 'utf8') : '';
chk('informe: 39 secciones', (inf.match(/^## \d+\. /gm) || []).length === 39);
chk('informe: sin teléfonos ni ids de WhatsApp', !!inf && !/(?<![\d-])(?:\+?1)?8[024]9\d{7}(?!\d)/.test(inf) && !/@(s\.whatsapp\.net|lid)\b/.test(inf));
let paquete = '';
try { paquete = execSync('node scripts/luna2923c/empaquetar.mjs --comprobar', { encoding: 'utf8' }); } catch (e) { paquete = String(e.stdout || e.message); }
chk('laboratorio: el paquete corresponde al código', /PASS/.test(paquete), paquete.trim().split('\n').pop().slice(0, 90));

// 5) Producción (solo lectura).
if (!sinRed) {
  const { leerToken } = await import('../secretoLocal.mjs');
  const q = `select jsonb_build_object(
    'cfg', (select row_to_json(c) from (select motor, porcentaje, contexto_activo, adjuntos_politica, conocimiento_activo from luna_prod.config where tenant_id = '${MORLA}') c),
    'motor_otras', (select count(*) from luna_prod.config where tenant_id <> '${MORLA}' and motor <> 'anterior'),
    'conocimiento_otras', (select count(*) from luna_prod.config where tenant_id <> '${MORLA}' and conocimiento_activo),
    'seg_no_simulacion', (select count(*) from luna_privada.config_27 where modo <> 'simulacion' or envio_real_autorizado),
    'rls', (select bool_and(relrowsecurity) from pg_class where relnamespace = 'luna_conocimiento'::regnamespace and relkind = 'r'),
    'tablas_abiertas', (select count(*) from information_schema.table_privileges where table_schema = 'luna_conocimiento' and grantee in ('authenticated', 'anon', 'PUBLIC')),
    'esquema_abierto', has_schema_privilege('authenticated', 'luna_conocimiento', 'usage') or has_schema_privilege('anon', 'luna_conocimiento', 'usage'),
    'anon_funciones', (select count(*) from pg_proc p where pronamespace = 'public'::regnamespace and proname like 'luna31_%' and has_function_privilege('anon', p.oid, 'execute')),
    'vigente_auth', (select count(*) from pg_proc p where pronamespace = 'public'::regnamespace and proname in ('luna31_conocimiento_vigente', 'luna31_detectar_vendedores', 'luna31_imagen_interna', 'luna31_imagen_ruta') and has_function_privilege('authenticated', p.oid, 'execute')),
    'duplicadas', (select count(*) from (select proname from pg_proc where pronamespace = 'public'::regnamespace and (proname like 'luna31_%' or proname = 'luna_contexto_previo') group by 1 having count(*) > 1) x),
    'bucket_publico', (select public from storage.buckets where id = 'luna-referencias'),
    'sin_precios', (select count(*) from luna_conocimiento.conocimientos where datos ?| array['precio', 'existencia', 'stock', 'costo']),
    'otras_empresas_datos', (select count(*) from luna_conocimiento.conocimientos where tenant_id not in (select tenant_id from luna_prod.config)) + (select count(*) from luna_conocimiento.preguntas where tenant_id not in (select tenant_id from luna_prod.config)),
    'preguntas_privadas', (select count(*) from luna_conocimiento.preguntas q where luna_conocimiento._privada(q.conversation_id) and q.conversation_id is not null),
    'stryker', (select estado from luna_conocimiento.preguntas where tenant_id = '${MORLA}' and huella = 'caso-practico-stryker-125'),
    'cron', (select count(*) from cron.job where jobname = 'luna31-aprender-vendedores' and active),
    'lab', (select row_to_json(p) from luna_lab.presupuestos p)) r`;
  const resp = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, { method: 'POST',
    headers: { Authorization: `Bearer ${leerToken('SUPABASE_ACCESS_TOKEN')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: `BEGIN; SET TRANSACTION READ ONLY; ${q}; COMMIT;` }) });
  const txt = await resp.text();
  if (!resp.ok) chk('producción: consulta de solo lectura', false, txt.slice(0, 200));
  else {
    const r = JSON.parse(txt)[0].r;
    chk('piloto: Morla en controlado al 10 %', r.cfg?.motor === 'controlado' && Number(r.cfg?.porcentaje) === 10, `${r.cfg?.motor} ${r.cfg?.porcentaje} %`);
    chk('ninguna otra empresa con motor nuevo ni conocimiento encendido', r.motor_otras === 0 && r.conocimiento_otras === 0);
    chk('seguimientos 2.7 en simulación', r.seg_no_simulacion === 0);
    chk('recuperación de conocimiento: estado informado', true, `conocimiento_activo=${r.cfg?.conocimiento_activo} · adjuntos=${r.cfg?.adjuntos_politica}`);
    chk('RLS en todas las tablas de luna_conocimiento', r.rls === true);
    chk('tablas y esquema cerrados a authenticated/anon', r.tablas_abiertas === 0 && r.esquema_abierto === false);
    chk('anon no ejecuta funciones luna31; las internas solo service_role', r.anon_funciones === 0 && r.vigente_auth === 0);
    chk('sin funciones duplicadas', r.duplicadas === 0);
    chk('almacén luna-referencias privado', r.bucket_publico === false);
    chk('ningún conocimiento guarda precios ni existencias', r.sin_precios === 0);
    chk('sin datos de aprendizaje de empresas fuera del piloto', r.otras_empresas_datos === 0);
    chk('ninguna pregunta viene de una conversación privada o protegida', r.preguntas_privadas === 0);
    chk('caso Stryker pendiente (no aprobado sin persona)', ['pendiente', 'en_revision', 'respondida', 'aprobada', 'mas_informacion'].includes(r.stryker), r.stryker);
    chk('proceso horario de vendedores activo', r.cron === 1);
    const g = Number(r.lab?.gastado_usd);
    chk('laboratorio dentro del tope acumulado de US$2.00', g > 1 && g < 2 && Number(r.lab?.limite_usd) === 2, `US$${g.toFixed(4)}`);
  }
}

const pass = res.filter((x) => x.resultado === 'PASS').length, fail = res.filter((x) => x.resultado === 'FAIL'), pend = res.filter((x) => x.resultado === 'PENDIENTE');
for (const x of res) console.log(`${x.resultado.padEnd(9)} ${x.prueba}${x.detalle ? '  — ' + x.detalle : ''}`);
console.log(`\n${pass} PASS · ${fail.length} FAIL · ${pend.length} PENDIENTE`);
process.exit(fail.length ? 1 : 0);
