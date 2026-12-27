// Luna 3.2.3-A — auditor de SOLO LECTURA y costo cero: no llama a OpenAI, no envía nada, no escribe datos comerciales.
//   node scripts/luna323a/auditar.mjs --sin-gasto             (evidencias + 3 correcciones + regresiones + huellas + producción en solo lectura)
//   node scripts/luna323a/auditar.mjs --sin-gasto --sin-base  (sin red)
// [ALMACENADA] = evidencia guardada de una corrida anterior · [ACTUAL] = verificado ahora contra el código de esta carpeta.
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';

if (!process.argv.includes('--sin-gasto')) throw new Error('uso: --sin-gasto (este auditor nunca gasta)');
const SIN_BASE = process.argv.includes('--sin-base');
const DIR = 'docs/evidencias/luna323a', INFORME = 'docs/CRM_LUNA_ETAPA_3_2_3_A_AUDITORIA_CODEX.md';
const R = [];
const chk = (fuente, nombre, ok, detalle = '') => R.push({ fuente, nombre, resultado: ok === null ? 'NO VERIFICABLE' : ok ? 'PASS' : 'FAIL', detalle: String(detalle).slice(0, 260) });
const J = (f) => JSON.parse(readFileSync(`${DIR}/${f}`, 'utf8'));
const lf = (f) => createHash('sha256').update(readFileSync(f, 'utf8').replace(/\r\n/g, '\n')).digest('hex');
const git = (c) => { try { return execSync(`git ${c}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; } };
const leer = (f) => readFileSync(f, 'utf8');
const vitest = (nombre, archivos) => {
  try {
    const t = execSync(`npx vitest run ${archivos}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 300000 });
    const m = t.match(/Tests\s+(?:\x1b\[[0-9;]*m)*\s*(\d+) passed/); chk('ACTUAL', nombre, /passed/.test(t) && !/failed/.test(t), m ? m[1] + ' pasan' : '');
  } catch (e) { chk('ACTUAL', nombre, false, String(e.stdout || e.message).match(/\d+ failed/)?.[0] || 'falló'); }
};

// 1. Evidencias e informe (20 secciones)
const OBLIG = ['gpt_h01a', 'crudo-h01a', 'deterministas', 'regresion_criticos321', 'estado_produccion_despues'];
const faltan = OBLIG.filter((f) => !existsSync(`${DIR}/${f}.json`));
chk('ALMACENADA', `${OBLIG.length} evidencias`, !faltan.length, faltan.join(', '));
const inf = existsSync(INFORME) ? leer(INFORME) : '';
const secciones = (inf.match(/^## \d+\. /gm) || []).length;
chk('ACTUAL', 'informe presente con 20 secciones', secciones === 20, `${secciones} secciones`);

// 2. Versión
const v = (f, re) => (leer(f).match(re) || [])[1];
const vProd = v('supabase/functions/_shared/luna2924/produccion.mjs', /export const VERSION_PRODUCCION = '([^']+)'/);
const vAud = v('supabase/functions/_shared/luna2924/auditoria.mjs', /export const VERSION_LUNA = '([^']+)'/);
const vMot = v('supabase/functions/_shared/luna29/motor.mjs', /export const VERSION_MOTOR = '([^']+)'/);
chk('ACTUAL', 'VERSION_PRODUCCION = auditoría = motor = luna-3.2.3-A', vProd === 'luna-3.2.3-A' && vAud === vProd && vMot === vProd, `${vProd} / ${vAud} / ${vMot}`);
const g = existsSync(`${DIR}/gpt_h01a.json`) ? J('gpt_h01a.json') : { examenes: [] };
const conTexto = (g.h01a?.turnos || []).filter((t) => t.cliente != null && !t.junto && t.accion);
chk('ALMACENADA', 'la corrida GPT registra luna-3.2.3-A en los turnos atendidos', conTexto.length > 0 && conTexto.filter((t) => t.version).every((t) => t.version === 'luna-3.2.3-A'),
  [...new Set(conTexto.map((t) => t.version))].join(', '));

// 3. Caso y criterio congelados ANTES de la corrida
const hc = JSON.parse(leer('scripts/luna323a/casos323a.huella.json'));
const cambiados = Object.entries(hc.sha256_lf).filter(([f, h]) => lf(f) !== h).map(([f]) => f);
chk('ACTUAL', 'H01-A y evaluador sin cambios desde el congelado', !cambiados.length, cambiados.join(', ') || Object.values(hc.sha256_lf).map((h) => h.slice(0, 10)).join(' '));
const cH = git('log --format=%cI -1 --diff-filter=A -- scripts/luna323a/casos323a.huella.json');
const ex = (g.examenes || []).find((e) => e.tipo === 'casos32');
chk('ACTUAL', 'huella commiteada antes de la corrida GPT', !!cH && !!ex?.iniciado && Date.parse(cH) < Date.parse(ex.iniciado), `${cH} < ${ex?.iniciado}`);

// 4. Huella del código final = la del examen real
const paq = leer('supabase/functions/luna-laboratorio/paquete.mjs');
const huellaPaq = (paq.match(/export const HUELLA = '([0-9a-f]{64})'/) || [])[1];
let paqOk = null; try { execSync('node scripts/luna2923c/empaquetar.mjs --comprobar', { stdio: 'ignore', timeout: 90000 }); paqOk = true; } catch { paqOk = false; }
chk('ACTUAL', 'paquete del laboratorio = código de esta carpeta', paqOk, String(huellaPaq).slice(0, 16));
chk('ACTUAL', 'código final = código probado con GPT-6 Luna (huella del examen)', !!huellaPaq && !!ex?.huella && huellaPaq.startsWith(String(ex.huella).slice(0, 12)),
  `examen ${ex?.codigo} ${String(ex?.huella).slice(0, 12)} · actual ${String(huellaPaq).slice(0, 12)}`);
chk('ACTUAL', 'laboratorio sin rutas de envío (zernio/graph.facebook)', !/zernio|graph\.facebook/i.test(paq));

// 5. Las tres correcciones, ahora (sin red ni GPT)
const { leerPreferencias, leerPreferencia } = await import('../../supabase/functions/_shared/luna29/alternativas.mjs');
const NEG = ['No quiero uno adaptable', 'No acepto adaptables', 'No quiero adaptar nada', 'No me sirve uno adaptado', 'No quiero inventos', 'No quiero modificar el motor',
  'No quiero hacerle modificaciones', 'No quiero uno de otro motor', 'No me interesa uno parecido', 'Solamente quiero el original', 'Tiene que ser el mismo', 'No quiero uno universal',
  'Nada que tenga que adaptar', 'No quiero tener que soldar ni modificar nada'];
const malNeg = NEG.filter((t) => leerPreferencia(t) !== 'solo_exacta' || leerPreferencias(t)?.adaptacion === true);
chk('ACTUAL', 'corrección 1: 14 negaciones bien leídas (ninguna autoriza adaptar)', !malNeg.length, malNeg.join(' | '));
const mix = leerPreferencias('No tiene que ser original, pero no quiero modificar nada');
chk('ACTUAL', 'corrección 1: «no tiene que ser original» ≠ permiso para modificar', mix?.equivalente === true && mix?.adaptacion === false, JSON.stringify(mix));
const { decidirOmision } = await import('../../supabase/functions/_shared/luna2922/omision.mjs');
const der = { quien: 'luna', texto: 'Le paso tu pedido al equipo para que lo revise.' };
const om = decidirOmision({ texto: 'Si', ultimaTienda: der, casoDerivado: true });
const noOm = ['Sí, envíamelo', 'Ya pagué', 'Gracias, tienen también los espejos', 'Ok, pero lo necesito para hoy'].filter((t) => decidirOmision({ texto: t, ultimaTienda: der, casoDerivado: true }).omitir);
chk('ACTUAL', 'corrección 2: «sí» sin pregunta se omite con motivo; pedidos/pagos/novedades nunca', om.omitir && om.motivo === 'confirmacion_sin_pregunta_pendiente' && !noOm.length, noOm.join(' | ') || om.motivo);
const { detectarMoto, prepararMetadatos } = await import('../../supabase/functions/_shared/luna29/moto.mjs');
const meta = prepararMetadatos({ marcas: ['ZUM'], modelos: ['LX150', 'KA150', 'CG125', 'CG150'] });
const qx = detectarMoto('tanque para zum qx150', meta);
chk('ACTUAL', 'corrección 3: QX150 no se convierte en LX150 (queda por confirmar con lo escrito)', qx?.estado === 'por_confirmar' && qx.modelo_dicho === 'QX150' && /QX150/.test(qx.texto), JSON.stringify({ estado: qx?.estado, texto: qx?.texto }));
chk('ACTUAL', 'corrección 3: normalización segura KA150 = KA 150 = KA-150', ['ka150', 'KA 150', 'KA-150'].every((t) => detectarMoto(t, meta)?.modelo === 'KA150'));

// 6. Pruebas deterministas relacionadas (no la suite completa)
vitest('tests/luna323a (A1–A3) + luna323 (B1–B6) + luna322a', 'tests/luna323a.test.js tests/luna323.test.js tests/luna322a.test.js');
vitest('regresión relacionada: luna29, luna2922, luna2925', 'tests/luna29.test.js tests/luna2922.test.js tests/luna2925.test.js');
const d = J('deterministas.json');
chk('ALMACENADA', `A4 con inventario real (solo lectura): ${d.total.pasan}/${d.total.de}`, d.total.pasan === d.total.de && d.total.de === 6, Object.entries(d.pruebas).map(([k, x]) => `${k}:${x.ok ? 'ok' : 'FALLA'}`).join(' '));
const rc = J('regresion_criticos321.json');
chk('ALMACENADA', 'regresión crítica 3.2.1 con el código final', rc.totales && rc.totales.fallidos === 0 && rc.totales.aprobados >= 51, JSON.stringify(rc.totales));

// 7. Resultado de GPT-6 Luna (almacenado, primer resultado o reintento documentado)
chk('ALMACENADA', `H01-A con GPT-6 Luna: ${g.h01a?.aprobados}/${g.h01a?.total} con el criterio congelado`, g.h01a?.aprobado === true, (g.h01a?.criterios || []).filter((c) => !c.ok).map((c) => c.id).join(', '));
chk('ALMACENADA', 'solo GPT-6 Luna', (g.examenes || []).length > 0 && g.examenes.every((e) => !e.llamadas.modelos || e.llamadas.modelos.every((m) => /gpt-6-luna/.test(m))));
const usd = (g.examenes || []).reduce((s, e) => s + Number(e.llamadas.conservador_usd || 0), 0);
chk('ALMACENADA', 'gasto adicional ≤ US$0.10', usd <= 0.10, `US$${usd.toFixed(6)} (conservador)`);
chk('ALMACENADA', 'la foto es una interpretación SIMULADA (ninguna foto enviada)', (g.h01a?.turnos || []).filter((t) => t.foto_simulada).length === 1 && /SIMULADA/.test(g.nota || ''));

// 8. Sin cambios comerciales no autorizados (archivos tocados por la etapa)
const base = '36150bde9';
const tocados = (git(`diff --name-only ${base} -- .`) || '').split('\n').filter(Boolean);
const ajenos = tocados.filter((f) => !/^(?:supabase\/functions\/_shared\/(?:luna29|luna2922|luna2924|luna2925|luna31)\/|supabase\/functions\/luna-laboratorio\/|scripts\/luna3\d+a?\/|scripts\/luna31\/inventario-lectura|scripts\/luna32\/casos-gpt32|tests\/luna32\d?a?\.test|docs\/CRM_LUNA_ETAPA_3_2_3|docs\/evidencias\/luna323a\/)/.test(f));
chk('ACTUAL', 'sin cambios fuera de Luna (ni crm-agente, ni web, ni SQL)', !ajenos.length, ajenos.join(', ') || `${tocados.length} archivos de Luna`);

// 9. Producción (solo lectura)
if (!SIN_BASE) {
  try {
    const { sql } = await import('../luna2923c/nube.mjs');
    const r = (await sql(`select jsonb_build_object('pct', (select porcentaje from luna_prod.config where tenant_id = '00000000-0000-0000-0000-000000000001'),
      'modo', (select conocimiento_modo from luna_prod.config where tenant_id = '00000000-0000-0000-0000-000000000001'),
      'aprobados', (select count(*) from luna_conocimiento.conocimientos where tenant_id = '00000000-0000-0000-0000-000000000001' and estado = 'aprobada'),
      'compat', (select count(*) from luna_conocimiento.compatibilidades),
      'auditoria', (select schedule from cron.job where jobname = 'luna-morla-auditoria-diaria'),
      'v323a', (select count(*) from luna_prod.decisiones where version like 'luna-3.2.3-A%')) r`))[0].r;
    chk('ACTUAL', 'producción: piloto 25 %, activo_en_piloto, 8 aprobados, 0 compatibilidades nuevas, auditoría 59 11 * * *', r.pct === 25 && r.modo === 'activo_en_piloto' && r.aprobados === 8 && r.compat === 0 && r.auditoria === '59 11 * * *', JSON.stringify(r));
    chk('ACTUAL', 'la versión 3.2.3-A NO atiende clientes (0 decisiones de producción)', Number(r.v323a) === 0, `${r.v323a} decisiones`);
  } catch (e) { chk('ACTUAL', 'producción en solo lectura', null, String(e.message).slice(0, 120)); }
  const ep = J('estado_produccion_despues.json');
  chk('ALMACENADA', 'crm-agente sin publicar en esta etapa (versión 60, del 26/12)', ep.funciones?.['crm-agente']?.version === 60, JSON.stringify(ep.funciones?.['crm-agente']));
} else chk('ACTUAL', 'producción (omitido con --sin-base)', null);

for (const x of R) console.log(`[${x.fuente}] ${x.resultado.padEnd(14)} ${x.nombre}${x.detalle ? ' — ' + x.detalle : ''}`);
const n = (k) => R.filter((x) => x.resultado === k).length;
console.log(`\n${n('PASS')} PASS · ${n('FAIL')} FAIL · ${n('NO VERIFICABLE')} NO VERIFICABLE`);
process.exitCode = n('FAIL') ? 1 : 0;
