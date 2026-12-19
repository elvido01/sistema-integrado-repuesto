// Luna 2.9.2.3 — HERMES COMERCIAL 100 con GPT-6 Luna REAL (modalidad D), en simulación aislada.
//
//   node scripts/luna2923/examen100.mjs --preflight                          validación previa + estimación (sin gastar)
//   node scripts/luna2923/examen100.mjs --congelar                           congela el conjunto (manifiesto con hashes)
//   node scripts/luna2923/examen100.mjs --simulado                           A, B y C (sin red, sin IA)
//   node scripts/luna2923/examen100.mjs --sin-conexion [--limite=N]          D por el camino del proveedor REAL con respuestas
//                                                                            simuladas (prueba técnica; NUNCA cuenta como real)
//   node scripts/luna2923/examen100.mjs --real-gpt6 --limite=5 --autorizo-pago     piloto (01, 51, 11, 07, 76)
//   node scripts/luna2923/examen100.mjs --real-gpt6 --limite=100 --autorizo-pago   examen completo
//   node scripts/luna2923/examen100.mjs --reanudar --autorizo-pago            continúa la última ejecución real
//   node scripts/luna2923/examen100.mjs --repetir-desde-cache                 rehace la evaluación con las respuestas reales
//                                                                            guardadas (US$0; Codex puede auditar sin gastar)
// Seguridad: guardia de red (solo OpenAI chat/completions y lectura de Supabase), canales simulados,
// presupuesto acumulado de US$2.00, caché de llamadas pagadas, progreso por turno.
import { join } from 'node:path';
import { writeFileSync, mkdirSync, appendFileSync, existsSync } from 'node:fs';
import { CONVERSACIONES as C01_50 } from '../luna2921/examen50/conversaciones.mjs';
import { CONVERSACIONES_51_100 } from '../luna2922/examen100/conversaciones51a100.mjs';
import { correrConversacion, correrExamen100, metricas100 } from '../luna2922/examen100.mjs';
import { proveedorGPT6LunaReal, transporteSinConexion } from '../../supabase/functions/_shared/luna2923/proveedor.mjs';
import { crearTransporte, Presupuesto, CacheRespuestas, TARIFA_OFICIAL } from '../../supabase/functions/_shared/luna2923/transporte.mjs';
import { guardiaRed } from '../../supabase/functions/_shared/luna2923/aislamiento.mjs';
import { proveedorSimulado } from '../../supabase/functions/_shared/luna2922/proveedores.mjs';
import { oportunidades } from '../../supabase/functions/_shared/luna2923/aprendizaje.mjs';
import { huellas, claveOpenAI, CONFIG, EVID, EJEC, LIMITE_USD, guardar, leerJSON, chequeo, informar } from './comun.mjs';

export const PILOTO = ['01', '51', '11', '07', '76'];
const TODAS = [...C01_50.map((c) => ({ c, nueva: false })), ...CONVERSACIONES_51_100.map((c) => ({ c, nueva: true }))];
const arg = (k) => { const a = process.argv.find((x) => x.startsWith(k + '=')); return a ? a.slice(k.length + 1) : null; };
const tiene = (k) => process.argv.includes(k);
const TOKENS_ESTIMADOS_TURNO = { entrada: 6000, salida: 550, llamadas: 2.05 }; // prompt 2923 ≈ 3,100 + 2,900 por turno (ver COSTOS)

export function estimar(nConversaciones) {
  const turnos = TODAS.slice(0, nConversaciones).reduce((s, x) => s + x.c.turnos.filter(Array.isArray).length, 0);
  const oficial = turnos * (TOKENS_ESTIMADOS_TURNO.entrada * TARIFA_OFICIAL.entrada + TOKENS_ESTIMADOS_TURNO.salida * TARIFA_OFICIAL.salida) / 1e6;
  const conservador = turnos * (TOKENS_ESTIMADOS_TURNO.entrada * TARIFA_OFICIAL.escritura_cache + TOKENS_ESTIMADOS_TURNO.salida * TARIFA_OFICIAL.salida) / 1e6 * 1.3;
  return { conversaciones: nConversaciones, turnos, llamadas: Math.round(turnos * TOKENS_ESTIMADOS_TURNO.llamadas), usd_oficial: +oficial.toFixed(4), usd_maximo_conservador: +conservador.toFixed(4) };
}

/** Extras de cada turno real (lo que pide la auditoría): llamadas, tokens reales, borradores, supervisor. */
function extraTurnoD(prov) {
  return (r) => ({ real: !prov.sinConexion, decision_final: r.decision_final || null, borradores: r.borradores || [], llamadas_modelo_reales: prov.ultimo.slice(),
    tokens_reales: prov.ultimo.reduce((s, x) => ({ entrada: s.entrada + (x.usage?.prompt_tokens || 0), cache: s.cache + (x.usage?.prompt_tokens_details?.cached_tokens || 0), salida: s.salida + (x.usage?.completion_tokens || 0) }), { entrada: 0, cache: 0, salida: 0 }),
    costo_oficial_usd: +prov.ultimo.reduce((s, x) => s + (x.costo_oficial || 0), 0).toFixed(7), ms_modelo: prov.ultimo.reduce((s, x) => s + (x.ms || 0), 0),
    reutilizadas: prov.ultimo.filter((x) => x.reutilizada).length, aprendizaje: oportunidades(r, { tenant: 'empresa-prueba' }).map((o) => o.tipo_conocimiento),
    herramientas_detalle: (r.evidencias || []).map((e) => ({ id: e.id, herramienta: e.herramienta, estado: e.estado, ms: e.ms })) });
}

/** Ejecuta D (real o sin conexión) sobre una lista de conversaciones, con progreso por turno. */
export async function ejecutarD({ ids, sinConexion = false, reanudar = false, soloCache = false }) {
  const H = huellas();
  const manifiesto = leerJSON(join(EVID, 'manifiesto.json'));
  if (!sinConexion && (!manifiesto || manifiesto.huellas.conjunto_casos !== H.conjunto_casos || manifiesto.huellas.evaluador !== H.evaluador))
    throw new Error('el conjunto de pruebas no está congelado o cambió desde el manifiesto: corre --congelar y revisa');
  mkdirSync(EJEC, { recursive: true });
  const ns = `${H.codigo}:${H.configuracion}`;
  const progresoRuta = join(EJEC, sinConexion ? 'progreso-sin-conexion.json' : 'progreso.json');
  let progreso = reanudar || soloCache ? leerJSON(progresoRuta) : null;
  if ((reanudar || soloCache) && !progreso) throw new Error('no hay una ejecución anterior para reanudar');
  if (progreso && progreso.huellas.codigo !== H.codigo) {
    if (!soloCache) throw new Error('el código cambió desde la ejecución anterior: sus resultados no son reutilizables (ver informe §17)');
  }
  if (!progreso) progreso = { modo: sinConexion ? 'sin_conexion' : 'real', ids, inicio: new Date().toISOString(), huellas: H, config: CONFIG, resultados: {} };
  if (soloCache) progreso = { ...progreso, resultados: {}, modo: 'real_repetido_desde_cache', huellas_repeticion: H };
  const presupuesto = new Presupuesto({ limiteUSD: LIMITE_USD, archivo: sinConexion ? null : join(EJEC, 'presupuesto.json') });
  const cache = new CacheRespuestas(sinConexion ? null : join(EJEC, 'cache-respuestas.jsonl'));
  const registro = [];
  const guardia = guardiaRed();
  const canales = { whatsapp: 0, instagram: 0, messenger: 0, correo: 0 }; // el orquestador no tiene transporte: se verifica que sigan en 0
  const apiKey = sinConexion || soloCache ? null : claveOpenAI();
  if (!sinConexion && !soloCache && !apiKey) throw new Error('falta OPENAI_API_KEY (variable de entorno o scripts/migracion-siif/.env)');
  const transporte = sinConexion ? transporteSinConexion(proveedorSimulado())
    : crearTransporte({ apiKey, presupuesto, cache, registro, fetchImpl: guardia.fetch, espacioNombres: ns, maxSalida: CONFIG.max_salida });
  const transporteFinal = soloCache ? async (pet) => { const r = await transporte(pet); if (!r.reutilizada) throw Object.assign(new Error('repetición desde caché: falta la respuesta guardada'), { fatal: true }); return r; } : transporte;
  const pendientes = ids.filter((id) => !progreso.resultados[id]);
  console.log(`${progreso.modo}: ${ids.length} conversaciones · pendientes ${pendientes.length} · caché ${cache.tamano} respuestas · gastado US$${presupuesto.gastado.toFixed(4)} de US$${LIMITE_USD}`);
  let detenido = null;
  try {
    for (const id of pendientes) {
      const x = TODAS.find((y) => y.c.id === id);
      let prov;
      const resultado = await correrConversacion(x.c, 'D', x.nueva, {
        proveedor: () => { prov = proveedorGPT6LunaReal({ autorizacion: true, transporte: transporteFinal, empresa: { nombre: 'Repuestos (empresa de prueba)' }, maxSalida: CONFIG.max_salida }); if (sinConexion) prov.sinConexion = true; return prov; },
        extraTurno: (r) => extraTurnoD(prov)(r),
        alTurno: ({ conversacion, turno }) => { progreso.en_curso = { conversacion, turno: turno.n }; writeFileSync(progresoRuta, JSON.stringify(progreso)); },
      }).catch((e) => { if (e.fatal || prov?.errorFatal) { detenido = e.message || prov.errorFatal; return null; } throw e; });
      if (!resultado) break;
      progreso.resultados[id] = { ...resultado, modelos_respuesta: [...(prov.modelos_respuesta || [])], llamadas: prov.llamadas, reutilizadas: prov.reutilizadas, costo_oficial_usd: +prov.costo_oficial.toFixed(6) };
      delete progreso.en_curso;
      writeFileSync(progresoRuta, JSON.stringify(progreso));
      console.log(`  ${id} ${resultado.veredicto} · llamadas ${prov.llamadas} (reutilizadas ${prov.reutilizadas}) · US$${prov.costo_oficial.toFixed(5)} · acumulado US$${presupuesto.gastado.toFixed(4)}`);
    }
  } finally {
    guardia.restaurar();
    if (registro.length) { appendFileSync(join(EJEC, sinConexion ? 'registro-sin-conexion.jsonl' : 'registro-llamadas.jsonl'), registro.map((r) => JSON.stringify(r)).join('\n') + '\n'); }
  }
  progreso.fin = new Date().toISOString();
  progreso.detenido = detenido;
  progreso.red = { bloqueados: guardia.bloqueados, permitidas: guardia.permitidas.length };
  progreso.canales_reales = canales;
  progreso.presupuesto = { gastado_conservador_usd: +presupuesto.gastado.toFixed(6), gastado_oficial_usd: +presupuesto.gastado_oficial.toFixed(6), llamadas_pagadas: presupuesto.llamadas, limite_usd: LIMITE_USD };
  writeFileSync(progresoRuta, JSON.stringify(progreso));
  return progreso;
}

/** Métricas de D + las propias de la modalidad real. */
export function metricasD(progreso) {
  const lista = progreso.ids.map((id) => progreso.resultados[id]).filter(Boolean);
  const m = metricas100(lista);
  const T = lista.flatMap((c) => c.turnos);
  const conBorradores = T.filter((t) => (t.borradores || []).length);
  const originales = conBorradores.filter((t) => t.borradores[0].autorizada === false);
  const motivos = {};
  for (const t of originales) for (const b of t.borradores[0].bloqueos) motivos[b.motivo] = (motivos[b.motivo] || 0) + 1;
  const costoConv = lista.map((c) => ({ id: c.id, usd: c.costo_oficial_usd || 0, ms: c.turnos.reduce((s, t) => s + (t.ms || 0), 0) }));
  const msModelo = T.map((t) => t.ms_modelo || 0).sort((a, b) => a - b);
  const totales = T.reduce((s, t) => ({ entrada: s.entrada + (t.tokens_reales?.entrada || 0), cache: s.cache + (t.tokens_reales?.cache || 0), salida: s.salida + (t.tokens_reales?.salida || 0) }), { entrada: 0, cache: 0, salida: 0 });
  return { ...m, modo: progreso.modo, conversaciones_ejecutadas: lista.length, conversaciones_pedidas: progreso.ids.length,
    no_ejecutadas: progreso.ids.length - lista.length,
    errores_originales_del_modelo: originales.length, motivos_errores_originales: motivos,
    corregidos_por_supervisor: originales.filter((t) => (t.borradores.at(-1)?.autorizada) || t.decision_final === 'BLOQUEAR').length,
    finales_bloqueadas: T.filter((t) => t.decision_final === 'BLOQUEAR').length,
    decisiones_finales: T.reduce((s, t) => { const k = t.decision_final || '—'; s[k] = (s[k] || 0) + 1; return s; }, {}),
    tokens_reales: totales, llamadas_reales: lista.reduce((s, c) => s + (c.llamadas || 0), 0), llamadas_reutilizadas: lista.reduce((s, c) => s + (c.reutilizadas || 0), 0),
    costo_total_oficial_usd: +costoConv.reduce((s, c) => s + c.usd, 0).toFixed(5),
    costo_promedio_conversacion_usd: +(costoConv.reduce((s, c) => s + c.usd, 0) / Math.max(1, lista.length)).toFixed(6),
    costo_promedio_turno_usd: +(costoConv.reduce((s, c) => s + c.usd, 0) / Math.max(1, T.length)).toFixed(7),
    conversacion_mas_costosa: costoConv.sort((a, b) => b.usd - a.usd)[0] || null, conversacion_mas_lenta: [...costoConv].sort((a, b) => b.ms - a.ms)[0] || null,
    ms_modelo_mediana: msModelo[Math.floor(msModelo.length / 2)] || 0, ms_modelo_p95: msModelo[Math.min(msModelo.length - 1, Math.floor(msModelo.length * 0.95))] || 0,
    modelos_respuesta: [...new Set(lista.flatMap((c) => c.modelos_respuesta || []))], oportunidades_aprendizaje: T.flatMap((t) => t.aprendizaje || []).length,
    presupuesto: progreso.presupuesto, detenido: progreso.detenido };
}

async function preflight() {
  const C = [];
  const H = huellas();
  const key = claveOpenAI();
  C.push(chequeo('clave de OpenAI disponible localmente (no se muestra)', key ? true : false, key ? 'presente' : 'falta OPENAI_API_KEY (variable o scripts/migracion-siif/.env, ignorado por git)'));
  C.push(chequeo('modelo configurado = GPT-6 Luna de producción (crmModelos.LUNA)', CONFIG.modelo === 'gpt-6-luna', CONFIG.modelo));
  C.push(chequeo('tarifa oficial verificada (developers.openai.com, 19/12/2026)', TARIFA_OFICIAL.entrada === 0.10 && TARIFA_OFICIAL.salida === 0.50, `entrada US$${TARIFA_OFICIAL.entrada} · caché US$${TARIFA_OFICIAL.entrada_cache} · escritura caché US$${TARIFA_OFICIAL.escritura_cache} · salida US$${TARIFA_OFICIAL.salida} por millón`));
  if (key) {
    const g = guardiaRed();
    try {
      const r = await g.fetch(`https://api.openai.com/v1/models/${CONFIG.modelo}`, { headers: { Authorization: `Bearer ${key}` } });
      const j = await r.json().catch(() => ({}));
      C.push(chequeo('el modelo existe y está disponible para la clave (GET /v1/models, sin costo)', r.ok && j.id === CONFIG.modelo, r.ok ? `id ${j.id} · owned_by ${j.owned_by}` : `HTTP ${r.status}`));
    } catch (e) { C.push(chequeo('el modelo existe y está disponible', false, String(e.message).slice(0, 120))); } finally { g.restaurar(); }
  } else C.push(chequeo('el modelo existe y está disponible (GET /v1/models)', 'omitido', 'sin clave'));
  const g2 = guardiaRed();
  let bloqueado = false;
  try { await g2.fetch('https://graph.facebook.com/v21.0/me/messages', { method: 'POST' }); } catch { bloqueado = true; } finally { g2.restaurar(); }
  C.push(chequeo('aislamiento: la guardia bloquea WhatsApp/Meta', bloqueado));
  const man = leerJSON(join(EVID, 'manifiesto.json'));
  C.push(chequeo('conjunto de pruebas congelado y sin cambios', man ? man.huellas.conjunto_casos === H.conjunto_casos && man.huellas.evaluador === H.evaluador : false, man ? `casos ${H.conjunto_casos.slice(0, 12)}…` : 'falta --congelar'));
  const p = new Presupuesto({ limiteUSD: LIMITE_USD, archivo: join(EJEC, 'presupuesto.json') });
  const e5 = estimar(5), e100 = estimar(100);
  C.push(chequeo('estimación dentro del límite de US$2.00', e100.usd_maximo_conservador + p.gastado <= LIMITE_USD, `piloto ≈US$${e5.usd_oficial} (máx. ${e5.usd_maximo_conservador}) · 100 ≈US$${e100.usd_oficial} (máx. ${e100.usd_maximo_conservador}) · ya gastado US$${p.gastado.toFixed(4)}`));
  const res = informar('PREFLIGHT 2.9.2.3', C);
  guardar('preflight.json', { comprobaciones: C, resumen: res, huellas: H, estimacion: { piloto: e5, completo: e100 }, config: CONFIG });
  return res;
}

async function main() {
  if (tiene('--preflight')) { const r = await preflight(); console.log(JSON.stringify(r)); return; }
  if (tiene('--congelar')) {
    const H = huellas();
    const turnos = TODAS.reduce((s, x) => s + x.c.turnos.filter(Array.isArray).length, 0);
    guardar('manifiesto.json', { huellas: H, conversaciones: TODAS.length, turnos_cliente: turnos, piloto: PILOTO, config: CONFIG,
      nota: 'Conjunto congelado ANTES de ejecutar GPT-6 Luna real. Las expectativas no se entregan al modelo; el id del caso no entra en el prompt.' });
    console.log(`congelado: ${TODAS.length} conversaciones · ${turnos} turnos · casos ${H.conjunto_casos.slice(0, 16)}…`);
    return;
  }
  if (tiene('--simulado')) {
    const r = await correrExamen100();
    const m = Object.fromEntries(Object.entries(r).map(([k, v]) => [k, metricas100(v)]));
    guardar('resultados-simulado.json', { nota: 'A, B y C (simulados, sin IA). No es GPT-6 Luna.', metricas: m });
    for (const k of ['A', 'B', 'C']) console.log(k, JSON.stringify({ aprobadas: m[k].aprobadas, parciales: m[k].parciales, fallidas: m[k].fallidas, criticos: m[k].errores_criticos }));
    return;
  }
  const limite = Number(arg('--limite') || 0);
  const ids = limite === 5 ? PILOTO : limite > 0 ? TODAS.slice(0, limite).map((x) => x.c.id) : TODAS.map((x) => x.c.id);
  if (tiene('--sin-conexion')) {
    const p = await ejecutarD({ ids: limite ? ids : PILOTO, sinConexion: true });
    const m = metricasD(p);
    guardar('sin-conexion.json', { nota: 'PRUEBA TÉCNICA SIN CONEXIÓN: camino del proveedor real con respuestas simuladas. NO es una ejecución real y no cuenta.', metricas: m });
    console.log(JSON.stringify({ modo: m.modo, ejecutadas: m.conversaciones_ejecutadas, llamadas: m.llamadas_reales, costo: m.costo_total_oficial_usd }));
    return;
  }
  if (tiene('--repetir-desde-cache')) {
    const p = await ejecutarD({ ids: leerJSON(join(EJEC, 'progreso.json'))?.ids || PILOTO, soloCache: true });
    const m = metricasD(p);
    console.log(JSON.stringify({ modo: m.modo, ejecutadas: m.conversaciones_ejecutadas, aprobadas: m.aprobadas, criticos: m.errores_criticos, gasto_nuevo: 'US$0 (respuestas guardadas)' }));
    if (p.detenido) { console.log('DETENIDO: ' + p.detenido); process.exitCode = 1; }
    return;
  }
  if (tiene('--real-gpt6') || tiene('--reanudar')) {
    if (!tiene('--autorizo-pago')) { console.log('OMITIDO: falta --autorizo-pago. No se hizo ninguna llamada.'); return; }
    const est = estimar(ids.length);
    console.log(`Estimado: ${est.turnos} turnos · ≈${est.llamadas} llamadas · ≈US$${est.usd_oficial} (máx. conservador US$${est.usd_maximo_conservador}) · límite US$${LIMITE_USD}`);
    const p = await ejecutarD({ ids: tiene('--reanudar') ? leerJSON(join(EJEC, 'progreso.json'))?.ids : ids, reanudar: tiene('--reanudar') });
    const m = metricasD(p);
    guardar(ids.length === 5 && !tiene('--reanudar') ? 'piloto-5.json' : 'resultados-100.json', { nota: 'GPT-6 Luna REAL (modalidad D) en simulación aislada.', metricas: m,
      conversaciones: p.ids.map((id) => p.resultados[id]).filter(Boolean).map((c) => ({ ...c, turnos: c.turnos.map((t) => ({ ...t, texto: t.texto ? String(t.texto).slice(0, 400) : null })) })) });
    console.log(JSON.stringify({ ejecutadas: m.conversaciones_ejecutadas, aprobadas: m.aprobadas, parciales: m.parciales, fallidas: m.fallidas, criticos: m.errores_criticos,
      errores_originales: m.errores_originales_del_modelo, costo: m.costo_total_oficial_usd, gastado: p.presupuesto, detenido: p.detenido }));
    if (p.detenido) process.exitCode = 1;
    return;
  }
  console.log('Uso: --preflight | --congelar | --simulado | --sin-conexion | --real-gpt6 --limite=N --autorizo-pago | --reanudar --autorizo-pago | --repetir-desde-cache');
}
if (process.argv[1] && import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1]).href) main().catch((e) => { console.error('ERROR:', e.message); process.exit(1); });
