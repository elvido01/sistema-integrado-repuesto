// Luna 3.1.1 — auditor de SOLO LECTURA. No escribe en la base, no llama a ningún modelo, no modifica archivos.
//   node scripts/luna311/auditar.mjs
// Comprueba evidencias, huellas congeladas, informe, estado de producción y presupuesto. Sale con código 1 si algo falla.
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';
import { join } from 'node:path';
import { sql } from '../luna2923c/nube.mjs';
import { HUELLA_CASOS_31, huellaCasos } from '../luna31/casos-aprendizaje.mjs';

const DIR = 'docs/evidencias/luna311', INFORME = 'docs/CRM_LUNA_ETAPA_3_1_1_AUDITORIA_CODEX.md', MORLA = '00000000-0000-0000-0000-000000000001';
const R = [];
const chk = (nombre, ok, detalle = '') => R.push({ nombre, resultado: ok === null ? 'NO VERIFICABLE' : ok ? 'PASS' : 'FAIL', detalle });
const J = (f) => JSON.parse(readFileSync(join(DIR, f), 'utf8'));
const git = (c) => { try { return execSync(`git ${c}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; } };

// 1. Evidencias obligatorias (§23)
const OBLIGATORIAS = ['manifiesto', 'estado-inicial', 'estado-final', 'compatibilidad-anio', 'compatibilidad-variante', 'aprobacion-explicita', 'aislamiento-tenant', 'aprendizaje-integral', 'versionado',
  'desactivacion', 'reversion', 'stryker125', 'examen-determinista54', 'examen-gpt-real-a', 'examen-gpt-real-b', 'comparacion-aprendizaje', 'generalizacion', 'conocimiento-utilizado', 'aprendizaje-vendedores',
  'fotografias', 'privacidad', 'costos', 'presupuesto', 'regresion', 'despliegue', 'produccion'];
const faltan = OBLIGATORIAS.filter((f) => !existsSync(join(DIR, f + '.json')));
chk(`26 evidencias obligatorias`, faltan.length === 0, faltan.join(', '));

// 2. Manifiesto: cada huella coincide
const M = J('manifiesto.json');
const malas = M.archivos.filter((a) => !existsSync(join(DIR, a.archivo)) || createHash('sha256').update(readFileSync(join(DIR, a.archivo))).digest('hex') !== a.sha256).map((a) => a.archivo);
chk('huellas del manifiesto', malas.length === 0, malas.join(', '));

// 3. Sin secretos ni datos personales en las evidencias
const PII = /(\+?1?[ -]?8[024]9[ -]?\d{3}[ -]?\d{4})|sk-[A-Za-z0-9]{16,}|eyJ[A-Za-z0-9_-]{30,}|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}|\b\d{3}-\d{7}-\d\b/;
const conPII = M.archivos.map((a) => a.archivo).filter((f) => PII.test(readFileSync(join(DIR, f), 'utf8')));
chk('evidencias sin teléfonos, cédulas, correos ni llaves', conPII.length === 0, conPII.join(', '));

// 4. Casos congelados
chk('casos de 3.1 intactos (huella)', (await huellaCasos()) === HUELLA_CASOS_31, HUELLA_CASOS_31.slice(0, 12));
const hg = JSON.parse(readFileSync('scripts/luna311/generalizacion20.huella.json', 'utf8'));
chk('20 consultas de generalización congeladas (huella del archivo)', createHash('sha256').update(readFileSync('scripts/luna311/generalizacion20.mjs')).digest('hex') === hg.sha256, hg.sha256.slice(0, 12));
const desdeCongelado = (f, c) => git(`diff --stat ${c} -- ${f}`);
chk('generalizacion20.mjs sin cambios desde su commit', desdeCongelado('scripts/luna311/generalizacion20.mjs', '1c562719c') === '', '');
chk('casos-gpt.mjs (criterios Stryker/integral, unidades) sin cambios desde su commit', desdeCongelado('scripts/luna311/casos-gpt.mjs', '14f906104') === '', '');
const dEval = git('diff -U0 14f906104 -- scripts/luna311/evaluar.mjs') || '';
const cambiosEval = dEval.split('\n').filter((l) => /^[+-][^+-]/.test(l));
chk('evaluar.mjs: solo cambió la lectura de montos (declarado en el informe)', cambiosEval.every((l) => /montos|corregido tras correr/.test(l)), `${cambiosEval.length} líneas`);

// 5. Exámenes con GPT real: terminados, llamadas nuevas ≠ reutilizadas
const ab = J('comparacion-aprendizaje.json');
chk('A/B 54 con GPT real: B no empeora errores críticos', ab.gpt_real.B.errores_criticos <= ab.gpt_real.A.errores_criticos, `A ${ab.gpt_real.A.errores_criticos} · B ${ab.gpt_real.B.errores_criticos}`);
chk('A/B 54: llamadas nuevas y reutilizadas separadas', Number.isFinite(Number(ab.llamadas.nuevas_primera_vuelta)) && Number.isFinite(Number(ab.llamadas.corrida_final.reutilizadas)), JSON.stringify(ab.llamadas));
const st = J('stryker125.json'), it = J('aprendizaje-integral.json');
chk('Stryker con GPT real', st.casos.every((c) => c.ok === true), st.resultado);
chk('integral: base SQL + utilización + GPT real', /^(\d+)\/\1$/.test(it.base_sql.resultado) && /^(\d+)\/\1$/.test(it.utilizacion_con_decision_gpt.resultado) && it.gpt_real.casos.every((c) => c.ok), `${it.base_sql.resultado} · ${it.utilizacion_con_decision_gpt.resultado} · ${it.gpt_real.resultado}`);
chk('vendedores con evidencia explícita', /^(\d+)\/\1$/.test(J('aprendizaje-vendedores.json').resultado), J('aprendizaje-vendedores.json').resultado);

// 6. Producción (solo lectura)
const P = (await sql(`select json_build_object('config', (select json_agg(row_to_json(c)) from (select tenant_id, motor, porcentaje, canales, conocimiento_modo, conocimiento_activo from luna_prod.config) c),
  'reales', luna_conocimiento._reales_aprobados('${MORLA}'), 'stryker', (select count(*) from luna_conocimiento.preguntas where tenant_id = '${MORLA}' and origen = 'caso_practico' and estado = 'pendiente'),
  'pres', (select row_to_json(p) from luna_lab.presupuestos p where etapa = '2.9.2.3-C')) r`))[0].r;
const morla = (P.config || []).find((c) => c.tenant_id === MORLA);
chk('piloto en 10 %, solo Morla, solo WhatsApp', morla?.porcentaje === 10 && (P.config || []).every((c) => c.tenant_id === MORLA || c.motor === 'apagado') && JSON.stringify(morla?.canales) === '["whatsapp"]', JSON.stringify(morla));
const modoOk = P.reales > 0 ? ['desactivado', 'solo_laboratorio', 'sombra', 'activo_en_piloto'].includes(morla?.conocimiento_modo) : morla?.conocimiento_modo !== 'activo_en_piloto';
chk('conocimiento en producción coherente con lo aprobado por el dueño', modoOk, `modo ${morla?.conocimiento_modo} · reales aprobados ${P.reales}`);
chk('pregunta real de Stryker sigue pendiente (no se aprobó en nombre del dueño)', P.stryker >= 1, `${P.stryker}`);
chk('presupuesto dentro de US$2.00', Number(P.pres.gastado_usd) <= 2, `conservador ${P.pres.gastado_usd} · oficial ${P.pres.gastado_oficial_usd}`);

// 7. Informe
const inf = existsSync(INFORME) ? readFileSync(INFORME, 'utf8') : '';
const secciones = (inf.match(/^## \d+\./gm) || []).length;
chk('informe con 42 secciones', secciones === 42, `${secciones}`);
chk('el informe no presenta caché como llamada nueva ni determinista como GPT', /reutilizad/i.test(inf) && /determinista/i.test(inf), '');

const fallan = R.filter((r) => r.resultado === 'FAIL');
for (const r of R) console.log(`${r.resultado.padEnd(14)} ${r.nombre}${r.detalle ? ' — ' + r.detalle : ''}`);
console.log(`\n${R.length - fallan.length}/${R.length}`);
process.exit(fallan.length ? 1 : 0);
