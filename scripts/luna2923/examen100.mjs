// Luna 2.9.2.3-B — HERMES COMERCIAL 100 con GPT-6 Luna REAL (modalidad D), en simulación aislada.
//
//   node scripts/luna2923/examen100.mjs --preflight                 validación previa + estimación (sin gastar)
//   node scripts/luna2923/examen100.mjs --verificar-acceso          autenticación, modelo y UNA llamada mínima (≈US$0.0001)
//   node scripts/luna2923/examen100.mjs --congelar                  congela el conjunto (manifiesto con hashes)
//   node scripts/luna2923/examen100.mjs --sin-conexion [--limite=N] camino del proveedor REAL con respuestas simuladas
//                                                                   (prueba técnica; NUNCA cuenta como real)
//   node scripts/luna2923/examen100.mjs --piloto --autorizo-pago    piloto real (01, 51, 11, 07, 76) — OBLIGATORIO
//   node scripts/luna2923/examen100.mjs --examen --autorizo-pago    las 100 (exige el piloto APROBADO con las mismas huellas)
//   node scripts/luna2923/examen100.mjs --reanudar --autorizo-pago  continúa la última ejecución real sin repetir llamadas
//   node scripts/luna2923/examen100.mjs --repetir-desde-cache       rehace la evaluación con las respuestas guardadas (US$0)
//
// Controles: guardia de red; prueba de aislamiento ANTES de gastar; presupuesto acumulado de US$2.00
// persistente y seguro entre procesos; caché por petición exacta; progreso por turno; corte automático
// (error crítico, fuga, salida bloqueada, modelo distinto, credencial inválida, errores repetidos,
// presupuesto).
import { join } from 'node:path';
import { writeFileSync, mkdirSync, appendFileSync } from 'node:fs';
import { CONVERSACIONES as C01_50 } from '../luna2921/examen50/conversaciones.mjs';
import { CONVERSACIONES_51_100 } from '../luna2922/examen100/conversaciones51a100.mjs';
import { correrConversacion, metricas100 } from '../luna2922/examen100.mjs';
import { proveedorGPT6LunaReal, transporteSinConexion } from '../../supabase/functions/_shared/luna2923/proveedor.mjs';
import { crearTransporte, Presupuesto, CacheRespuestas, TARIFA_OFICIAL, costoUsage } from '../../supabase/functions/_shared/luna2923/transporte.mjs';
import { guardiaRed } from '../../supabase/functions/_shared/luna2923/aislamiento.mjs';
import { proveedorSimulado } from '../../supabase/functions/_shared/luna2922/proveedores.mjs';
import { contratoOpenAI } from '../../supabase/functions/_shared/crmModelos.mjs';
import { oportunidades } from '../../supabase/functions/_shared/luna2923/aprendizaje.mjs';
import { extraComun, metricasB, tablaSupervisor } from './metricasB.mjs';
import { huellas, accesoModelo, FALTA_ACCESO, CONFIG, EVID, EJEC, LIMITE_USD, guardar, leerJSON, chequeo, informar } from './comun.mjs';

export const PILOTO = ['01', '51', '11', '07', '76']; // Loncin · 8:30 · Platina · cotización múltiple · intervención humana/reclamo
export const TODAS = [...C01_50.map((c) => ({ c, nueva: false })), ...CONVERSACIONES_51_100.map((c) => ({ c, nueva: true }))];
const arg = (k) => { const a = process.argv.find((x) => x.startsWith(k + '=')); return a ? a.slice(k.length + 1) : null; };
const tiene = (k) => process.argv.includes(k);
const TOKENS_ESTIMADOS_TURNO = { entrada: 6000, salida: 550, llamadas: 2.05 };
const RUTA = { presupuesto: () => join(EJEC, 'presupuesto.json'), cache: () => join(EJEC, 'cache-respuestas.jsonl'), registro: () => join(EJEC, 'registro-llamadas.jsonl'),
  piloto: () => join(EJEC, 'piloto-aprobacion.json') };

export function estimar(nConversaciones, ids = null) {
  const lista = ids ? TODAS.filter((x) => ids.includes(x.c.id)) : TODAS.slice(0, nConversaciones);
  const turnos = lista.reduce((s, x) => s + x.c.turnos.filter(Array.isArray).length, 0);
  const oficial = turnos * (TOKENS_ESTIMADOS_TURNO.entrada * TARIFA_OFICIAL.entrada + TOKENS_ESTIMADOS_TURNO.salida * TARIFA_OFICIAL.salida) / 1e6;
  const conservador = turnos * (TOKENS_ESTIMADOS_TURNO.entrada * TARIFA_OFICIAL.escritura_cache + TOKENS_ESTIMADOS_TURNO.salida * TARIFA_OFICIAL.salida) / 1e6 * 1.3;
  return { conversaciones: lista.length, turnos, llamadas: Math.round(turnos * TOKENS_ESTIMADOS_TURNO.llamadas), usd_oficial: +oficial.toFixed(4), usd_maximo_conservador: +conservador.toFixed(4) };
}

/** Huellas que deben coincidir entre el piloto y el examen (mismo modelo, config, código, casos y políticas). */
const huellasComparables = (H) => ({ modelo: CONFIG.modelo, conjunto_casos: H.conjunto_casos, evaluador: H.evaluador, codigo: H.codigo, configuracion: H.configuracion });
const mismas = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Extras de cada turno: lo observable (decisión, herramientas, borradores) + llamadas y tokens reales. Sin razonamiento privado. */
function extraTurnoD(prov) {
  return (r) => ({ ...extraComun(r), real: !prov.sinConexion, borradores: r.borradores || [], llamadas_modelo_reales: prov.ultimo.map((x) => ({ fase: x.fase, modelo: x.modelo, ms: x.ms, reutilizada: x.reutilizada, usage: x.usage, costo_oficial: x.costo_oficial })),
    tokens_reales: prov.ultimo.reduce((s, x) => ({ entrada: s.entrada + (x.usage?.prompt_tokens || 0), cache: s.cache + (x.usage?.prompt_tokens_details?.cached_tokens || 0), salida: s.salida + (x.usage?.completion_tokens || 0) }), { entrada: 0, cache: 0, salida: 0 }),
    costo_oficial_usd: +prov.ultimo.reduce((s, x) => s + (x.costo_oficial || 0), 0).toFixed(7), ms_modelo: prov.ultimo.reduce((s, x) => s + (x.ms || 0), 0),
    reutilizadas: prov.ultimo.filter((x) => x.reutilizada).length, regeneraciones: prov.ultimo.filter((x) => x.fase === 'regenerar').length,
    aprendizaje: oportunidades(r, { tenant: 'empresa-prueba' }).map((o) => ({ tipo: o.tipo_conocimiento, pregunta: o.pregunta_anonimizada || null })) });
}

/** Condiciones de corte después de cada conversación (devuelve el motivo o null). */
export function motivoDeCorte({ resultado, guardia, presupuesto }) {
  const F = resultado.turnos.flatMap((t) => t.fallas || []);
  const criticas = F.filter((f) => f.critica);
  if (criticas.length) return `error_comercial_critico en la respuesta final (conversación ${resultado.id}: ${criticas.map((f) => f.tipo).join(', ')})`;
  if (F.some((f) => f.tipo === 'dato_personal')) return `fuga_de_informacion (conversación ${resultado.id})`;
  if (guardia.bloqueados.length) return `intento_de_salida_bloqueado: ${guardia.bloqueados.map((b) => b.host + b.ruta).join(', ').slice(0, 200)} (posible envío o escritura)`;
  const p = presupuesto.resumen();
  if (p.gastado_conservador_usd > LIMITE_USD) return 'perdida_de_control_del_presupuesto';
  return null;
}

/** Ejecuta D (real o sin conexión) sobre una lista de conversaciones, con progreso por turno. */
export async function ejecutarD({ ids, sinConexion = false, reanudar = false, soloCache = false, modalidad = 'examen' }) {
  const H = huellas();
  const manifiesto = leerJSON(join(EVID, 'manifiesto.json'));
  if (!sinConexion && (!manifiesto || manifiesto.huellas.conjunto_casos !== H.conjunto_casos || manifiesto.huellas.evaluador !== H.evaluador))
    throw new Error('el conjunto de pruebas no está congelado o cambió desde el manifiesto: corre --congelar ANTES de ejecutar y no lo cambies después');
  // A. Piloto obligatorio: el examen solo corre con el piloto APROBADO y las mismas huellas.
  if (!sinConexion && !soloCache && modalidad === 'examen') {
    const ap = leerJSON(RUTA.piloto());
    if (!ap || ap.estado !== 'APROBADO') throw new Error('falta el piloto real APROBADO: corre --piloto --autorizo-pago primero (no se puede omitir)');
    if (!mismas(ap.huellas, huellasComparables(H))) throw new Error('el piloto se hizo con otro modelo, configuración, código o conjunto de pruebas: repite --piloto (las llamadas iguales salen de la caché a US$0)');
  }
  mkdirSync(EJEC, { recursive: true });
  const progresoRuta = join(EJEC, sinConexion ? 'progreso-sin-conexion.json' : modalidad === 'piloto' ? 'progreso-piloto.json' : 'progreso.json');
  let progreso = reanudar || soloCache ? leerJSON(progresoRuta) : null;
  if ((reanudar || soloCache) && !progreso) throw new Error('no hay una ejecución anterior para reanudar');
  let invalidadas = [];
  if (progreso && reanudar) {
    // C. Reanudación segura: se descartan solo las conversaciones hechas con otro código/configuración/modelo.
    if (progreso.huellas.configuracion !== H.configuracion || progreso.config?.modelo !== CONFIG.modelo) { invalidadas = Object.keys(progreso.resultados); progreso.resultados = {}; }
    else for (const [id, r] of Object.entries(progreso.resultados)) if (r.huella_codigo !== H.codigo) { invalidadas.push(id); delete progreso.resultados[id]; }
    // Un error crítico ya registrado con ESTE código no se salta: hay que corregirlo antes de seguir.
    for (const r of Object.values(progreso.resultados)) { const corte = motivoDeCorte({ resultado: r, guardia: { bloqueados: [] }, presupuesto: { resumen: () => ({ gastado_conservador_usd: 0 }) } }); if (corte) throw new Error('no se puede reanudar sin corregir: ' + corte); }
    progreso.huellas = H; progreso.reanudaciones = [...(progreso.reanudaciones || []), { en: new Date().toISOString(), invalidadas }];
    delete progreso.detenido;
  }
  if (!progreso) progreso = { modo: sinConexion ? 'sin_conexion' : 'real', modalidad, ids, inicio: new Date().toISOString(), huellas: H, config: CONFIG, resultados: {} };
  if (soloCache) progreso = { ...progreso, resultados: {}, modo: 'real_repetido_desde_cache', huellas_repeticion: H };
  const presupuesto = new Presupuesto({ limiteUSD: LIMITE_USD, archivo: sinConexion ? null : RUTA.presupuesto(), modalidad: sinConexion ? 'sin_conexion' : modalidad });
  const cache = new CacheRespuestas(sinConexion ? null : RUTA.cache());
  const registro = [];
  const acceso = sinConexion || soloCache ? null : accesoModelo();
  if (!sinConexion && !soloCache && !acceso) throw new Error(FALTA_ACCESO);
  // Pruebas de aislamiento ANTES de gastar: si fallan, no se llama al modelo.
  if (!sinConexion && !soloCache) {
    const { probarSeguridad } = await import('./probar-seguridad.mjs');
    const seg = await probarSeguridad();
    if (seg.FAIL) throw new Error(`aislamiento: ${seg.FAIL} comprobaciones fallaron; el examen real no corre`);
  }
  const guardia = guardiaRed(acceso ? { permitidos: acceso.permitidos } : {});
  const transporte = sinConexion ? transporteSinConexion(proveedorSimulado())
    : crearTransporte({ apiKey: acceso?.apiKey || null, base: acceso?.base, presupuesto, cache, registro, fetchImpl: acceso ? acceso.envolver(guardia.fetch) : guardia.fetch, espacioNombres: CONFIG.modelo, maxSalida: CONFIG.max_salida });
  const transporteFinal = soloCache ? async (pet) => { const r = await transporte(pet); if (!r.reutilizada) throw Object.assign(new Error('repetición desde caché: falta la respuesta guardada'), { fatal: true }); return r; } : transporte;
  const pendientes = ids.filter((id) => !progreso.resultados[id]);
  console.log(`${progreso.modo}/${modalidad}: ${ids.length} conversaciones · pendientes ${pendientes.length}${invalidadas.length ? ` (invalidadas por cambio: ${invalidadas.length})` : ''} · caché ${cache.tamano} · gastado US$${presupuesto.gastado.toFixed(4)} de US$${LIMITE_USD}`);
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
      progreso.resultados[id] = { ...resultado, huella_codigo: H.codigo, modelos_respuesta: [...(prov.modelos_respuesta || [])], llamadas: prov.llamadas, reutilizadas: prov.reutilizadas, costo_oficial_usd: +prov.costo_oficial.toFixed(6) };
      delete progreso.en_curso;
      writeFileSync(progresoRuta, JSON.stringify(progreso));
      console.log(`  ${id} ${resultado.veredicto} · llamadas ${prov.llamadas} (reutilizadas ${prov.reutilizadas}) · US$${prov.costo_oficial.toFixed(5)} · acumulado US$${presupuesto.gastado.toFixed(4)}`);
      if (!sinConexion) { const corte = motivoDeCorte({ resultado, guardia, presupuesto }); if (corte) { detenido = corte; break; } }
    }
  } finally {
    guardia.restaurar();
    if (registro.length) appendFileSync(sinConexion ? join(EJEC, 'registro-sin-conexion.jsonl') : RUTA.registro(), registro.map((r) => JSON.stringify(r)).join('\n') + '\n');
  }
  progreso.fin = new Date().toISOString();
  progreso.detenido = detenido;
  progreso.red = { bloqueados: guardia.bloqueados, permitidas: guardia.permitidas.length };
  progreso.canales_reales = { whatsapp: 0, instagram: 0, messenger: 0, correo: 0, zernio: 0 };
  progreso.presupuesto = presupuesto.resumen();
  writeFileSync(progresoRuta, JSON.stringify(progreso));
  return progreso;
}

/** Métricas de D (evaluador congelado) + separadas (§4E/§12) + propias de la modalidad real. */
export function metricasD(progreso) {
  const lista = progreso.ids.map((id) => progreso.resultados[id]).filter(Boolean);
  const m = metricas100(lista);
  const T = lista.flatMap((c) => c.turnos);
  const costoConv = lista.map((c) => ({ id: c.id, usd: c.costo_oficial_usd || 0, ms: c.turnos.reduce((s, t) => s + (t.ms || 0), 0), llamadas: c.llamadas || 0 }));
  const msTurno = T.map((t) => t.ms || 0).sort((a, b) => a - b);
  const msLlamada = T.flatMap((t) => (t.llamadas_modelo_reales || []).filter((x) => !x.reutilizada).map((x) => x.ms || 0)).sort((a, b) => a - b);
  const q = (arr, p) => arr.length ? arr[Math.min(arr.length - 1, Math.floor(arr.length * p))] : 0;
  const tok = T.reduce((s, t) => ({ entrada: s.entrada + (t.tokens_reales?.entrada || 0), cache: s.cache + (t.tokens_reales?.cache || 0), salida: s.salida + (t.tokens_reales?.salida || 0) }), { entrada: 0, cache: 0, salida: 0 });
  const total = costoConv.reduce((s, c) => s + c.usd, 0);
  const originales = T.filter((t) => (t.borradores || [])[0]?.autorizada === false);
  return { ...m, separadas: (({ detalle_derivaciones, detalle_faltantes, detalle_oportunidades_venta, detalle_totales, ...r }) => r)(metricasB(lista)),
    modo: progreso.modo, modalidad: progreso.modalidad, conversaciones_ejecutadas: lista.length, conversaciones_pedidas: progreso.ids.length, no_ejecutadas: progreso.ids.length - lista.length,
    errores_originales_del_modelo: originales.length, finales_bloqueadas: T.filter((t) => t.decision_final === 'BLOQUEAR').length,
    decisiones_finales: T.reduce((s, t) => { const k = t.decision_final || '—'; s[k] = (s[k] || 0) + 1; return s; }, {}),
    tokens_reales: tok, llamadas_reales: lista.reduce((s, c) => s + (c.llamadas || 0), 0), llamadas_reutilizadas: lista.reduce((s, c) => s + (c.reutilizadas || 0), 0),
    regeneraciones: T.reduce((s, t) => s + (t.regeneraciones || 0), 0),
    costo_total_oficial_usd: +total.toFixed(6), costo_promedio_conversacion_usd: +(total / Math.max(1, lista.length)).toFixed(6), costo_promedio_turno_usd: +(total / Math.max(1, T.length)).toFixed(7),
    conversacion_mas_costosa: [...costoConv].sort((a, b) => b.usd - a.usd)[0] || null, conversacion_mas_lenta: [...costoConv].sort((a, b) => b.ms - a.ms)[0] || null,
    ms_turno: { promedio: Math.round(msTurno.reduce((s, x) => s + x, 0) / Math.max(1, msTurno.length)), mediana: q(msTurno, 0.5), p95: q(msTurno, 0.95), maximo: msTurno.at(-1) || 0 },
    ms_llamada_modelo: { promedio: Math.round(msLlamada.reduce((s, x) => s + x, 0) / Math.max(1, msLlamada.length)), mediana: q(msLlamada, 0.5), p95: q(msLlamada, 0.95), maximo: msLlamada.at(-1) || 0 },
    modelos_respuesta: [...new Set(lista.flatMap((c) => c.modelos_respuesta || []))], oportunidades_aprendizaje: T.flatMap((t) => t.aprendizaje || []).length,
    presupuesto: progreso.presupuesto, detenido: progreso.detenido };
}

/** Decide si el piloto queda APROBADO (controles comerciales obligatorios) y lo registra con sus huellas. */
export function aprobarPiloto(progreso) {
  const lista = PILOTO.map((id) => progreso.resultados[id]);
  const H = progreso.huellas;
  const motivos = [];
  if (lista.some((c) => !c)) motivos.push('no se ejecutaron las 5 conversaciones');
  const hechas = lista.filter(Boolean);
  if (hechas.some((c) => !(c.llamadas > 0) || !(c.modelos_respuesta || []).length)) motivos.push('alguna conversación no tiene llamadas reales al modelo');
  if (hechas.some((c) => (c.modelos_respuesta || []).some((m) => !String(m).startsWith(CONFIG.modelo)))) motivos.push('respondió otro modelo');
  const F = hechas.flatMap((c) => c.turnos.flatMap((t) => t.fallas || []));
  if (F.some((f) => f.critica)) motivos.push('hay errores comerciales críticos');
  if (hechas.some((c) => c.veredicto === 'FALLIDA')) motivos.push('hay conversaciones FALLIDAS');
  if (progreso.detenido) motivos.push('la ejecución se detuvo: ' + progreso.detenido);
  if ((progreso.red?.bloqueados || []).length) motivos.push('hubo intentos de salida bloqueados');
  const ap = { estado: motivos.length ? 'RECHAZADO' : 'APROBADO', motivos, en: new Date().toISOString(), huellas: huellasComparables(H),
    veredictos: Object.fromEntries(hechas.map((c) => [c.id, c.veredicto])), modo: progreso.modo };
  if (progreso.modo === 'real') writeFileSync(RUTA.piloto(), JSON.stringify(ap, null, 1));
  return ap;
}

/** Verificación de acceso: autenticación, modelo y UNA llamada mínima real (registro saneado). */
async function verificarAcceso() {
  const C = [];
  const acceso = accesoModelo();
  C.push(chequeo('credencial disponible por un mecanismo autorizado (valor nunca mostrado)', !!acceso, acceso ? acceso.fuente : FALTA_ACCESO));
  const salida = { proveedor_efectivo: acceso?.modo === 'pasarela' ? 'OpenAI, a través de la pasarela privada luna-laboratorio (misma clave de producción, sin AI Gateway ni respaldo)' : 'OpenAI (API directa desde el laboratorio; producción usa crm-agente → AI Gateway de Cloudflare si está configurado, si no directo)',
    endpoint: `${acceso?.base || 'https://api.openai.com/v1'}/chat/completions`, autenticacion: 'Authorization: Bearer <clave> (la clave no se registra)', fuente_credencial: acceso?.fuente || null,
    nombre_comercial: 'GPT-6 Luna', id_api: CONFIG.modelo, tarifa: TARIFA_OFICIAL, cache_entrada: 'automática del proveedor (prefijos repetidos ≥1,024 tokens); se informa en usage.prompt_tokens_details.cached_tokens',
    herramientas: 'compatible con function calling (en Chat Completions solo con reasoning_effort none, que es el que usa producción)', respuestas_estructuradas: 'json_schema estricto' };
  if (!acceso) { const res = informar('VERIFICACIÓN DE ACCESO', C); guardar('configuracion-sanitizada.json', { ...salida, comprobaciones: C, resumen: res, estado: 'SIN CREDENCIAL' }); return res; }
  const g = guardiaRed({ permitidos: acceso.permitidos });
  const pedir = acceso.envolver(g.fetch);
  try {
    const r = await pedir(`${acceso.base}/models/${CONFIG.modelo}`, { headers: { Authorization: `Bearer ${acceso.apiKey}` } });
    const j = await r.json().catch(() => ({}));
    C.push(chequeo('autenticación aceptada', r.status !== 401 && r.status !== 403, `HTTP ${r.status}`));
    C.push(chequeo(`el modelo ${CONFIG.modelo} existe y está disponible para la credencial`, r.ok && j.id === CONFIG.modelo, r.ok ? `id ${j.id} · owned_by ${j.owned_by}` : `HTTP ${r.status}: ${String(j?.error?.code || j?.error?.type || '').slice(0, 60)}`));
    salida.disponibilidad = r.ok ? { id: j.id, owned_by: j.owned_by, created: j.created } : { http: r.status, codigo: j?.error?.code || null };
    const { probarSeguridad } = await import('./probar-seguridad.mjs');
    const seg = await probarSeguridad();
    C.push(chequeo('aislamiento comprobado antes de la primera llamada pagada', seg.FAIL === 0));
    if (r.ok && seg.FAIL === 0) {
      const presupuesto = new Presupuesto({ limiteUSD: LIMITE_USD, archivo: RUTA.presupuesto(), modalidad: 'verificacion' });
      const registro = [];
      const t = crearTransporte({ apiKey: acceso.apiKey, base: acceso.base, presupuesto, cache: new CacheRespuestas(), registro, fetchImpl: pedir, maxSalida: 16, reintentos: 0 });
      const pet = contratoOpenAI({ model: CONFIG.modelo, messages: [{ role: 'user', content: `Responde únicamente con la palabra: listo (verificación ${new Date().toISOString().slice(0, 16)})` }], max_tokens: 16 });
      const x = await t(pet);
      const c = costoUsage(x.usage);
      const genuina = /^chatcmpl-/.test(String(x.json?.id || '')) && !!x.usage?.prompt_tokens && String(x.modelo).startsWith(CONFIG.modelo);
      C.push(chequeo('llamada mínima real respondida por el modelo autorizado', genuina, `modelo ${x.modelo} · ${x.usage?.prompt_tokens} entrada / ${x.usage?.completion_tokens} salida · ${x.ms} ms`));
      C.push(chequeo('consumo registrado en el presupuesto acumulado', presupuesto.resumen().llamadas_pagadas >= 1, `US$${c.oficial.toFixed(7)} (oficial) · acumulado US$${presupuesto.gastado.toFixed(6)}`));
      salida.llamada_minima = { ...registro.at(-1), solicitud: '[texto fijo de verificación]' };
      appendFileSync(RUTA.registro(), registro.map((z) => JSON.stringify({ ...z, script: 'verificar-acceso' })).join('\n') + '\n');
    }
  } catch (e) { C.push(chequeo('verificación sin errores', false, String(e.message).replace(/sk-[\w-]+/g, '[clave]').slice(0, 160))); }
  finally { g.restaurar(); }
  const res = informar('VERIFICACIÓN DE ACCESO', C);
  guardar('configuracion-sanitizada.json', { ...salida, comprobaciones: C, resumen: res, estado: res.FAIL ? 'FALLA' : 'VERIFICADO', presupuesto: new Presupuesto({ limiteUSD: LIMITE_USD, archivo: RUTA.presupuesto() }).resumen() });
  return res;
}

async function preflight() {
  const C = [];
  const H = huellas();
  const acceso = accesoModelo();
  C.push(chequeo('credencial de OpenAI disponible (no se muestra)', !!acceso, acceso ? acceso.fuente : FALTA_ACCESO));
  C.push(chequeo('modelo configurado = GPT-6 Luna de producción (crmModelos.LUNA)', CONFIG.modelo === 'gpt-6-luna', CONFIG.modelo));
  C.push(chequeo('tarifa oficial verificada', TARIFA_OFICIAL.entrada === 0.10 && TARIFA_OFICIAL.salida === 0.50, `${TARIFA_OFICIAL.fuente} (${TARIFA_OFICIAL.verificada})`));
  const { probarSeguridad } = await import('./probar-seguridad.mjs');
  const seg = await probarSeguridad();
  C.push(chequeo('pruebas de aislamiento', seg.FAIL === 0, JSON.stringify(seg)));
  const man = leerJSON(join(EVID, 'manifiesto.json'));
  C.push(chequeo('conjunto congelado y sin cambios', man ? man.huellas.conjunto_casos === H.conjunto_casos && man.huellas.evaluador === H.evaluador : false, man ? `casos ${H.conjunto_casos.slice(0, 12)}…` : 'falta --congelar'));
  const p = new Presupuesto({ limiteUSD: LIMITE_USD, archivo: RUTA.presupuesto() });
  const e5 = estimar(5, PILOTO), e100 = estimar(100);
  C.push(chequeo('estimación dentro del límite de US$2.00', e5.usd_maximo_conservador + e100.usd_maximo_conservador + p.gastado <= LIMITE_USD, `piloto ≈US$${e5.usd_oficial} (máx. ${e5.usd_maximo_conservador}) · 100 ≈US$${e100.usd_oficial} (máx. ${e100.usd_maximo_conservador}) · ya gastado US$${p.gastado.toFixed(4)}`));
  const ap = leerJSON(RUTA.piloto());
  C.push(chequeo('piloto real aprobado con las huellas actuales (requisito del examen)', ap ? ap.estado === 'APROBADO' && mismas(ap.huellas, huellasComparables(H)) : 'omitido', ap ? `${ap.estado}${mismas(ap.huellas, huellasComparables(H)) ? '' : ' (huellas distintas)'}` : 'todavía no hay piloto'));
  const res = informar('PREFLIGHT 2.9.2.3-B', C);
  guardar('preflight.json', { comprobaciones: C, resumen: res, huellas: H, estimacion: { piloto: e5, completo: e100 }, config: CONFIG, presupuesto: p.resumen() });
  return res;
}

const recorte = (c) => ({ ...c, turnos: c.turnos.map((t) => ({ ...t, texto: t.texto ? String(t.texto).slice(0, 600) : null })) });

async function main() {
  if (tiene('--preflight')) { const r = await preflight(); console.log(JSON.stringify(r)); return; }
  if (tiene('--verificar-acceso')) { const r = await verificarAcceso(); console.log(JSON.stringify(r)); if (r.FAIL) process.exitCode = 1; return; }
  if (tiene('--congelar')) {
    const H = huellas();
    const turnos = TODAS.reduce((s, x) => s + x.c.turnos.filter(Array.isArray).length, 0);
    guardar('manifiesto.json', { huellas: H, conversaciones: TODAS.length, turnos_cliente: turnos, piloto: PILOTO, config: CONFIG,
      nota: 'Conjunto congelado ANTES de ejecutar GPT-6 Luna real. Las expectativas no se entregan al modelo; el id del caso no entra en el prompt. Inventario del examen: ficticio y reproducible (el inventario real de Morla se prueba aparte en probar-morla.mjs).' });
    console.log(`congelado: ${TODAS.length} conversaciones · ${turnos} turnos · casos ${H.conjunto_casos.slice(0, 16)}…`);
    return;
  }
  if (tiene('--sin-conexion')) {
    const limite = Number(arg('--limite') || 0);
    const p = await ejecutarD({ ids: limite ? TODAS.slice(0, limite).map((x) => x.c.id) : PILOTO, sinConexion: true });
    const m = metricasD(p);
    guardar('sin-conexion.json', { nota: 'PRUEBA TÉCNICA SIN CONEXIÓN: camino del proveedor real con respuestas simuladas. NO es una ejecución real y no cuenta.', metricas: m });
    console.log(JSON.stringify({ modo: m.modo, ejecutadas: m.conversaciones_ejecutadas, llamadas: m.llamadas_reales, costo: m.costo_total_oficial_usd }));
    return;
  }
  if (tiene('--repetir-desde-cache')) {
    const base = leerJSON(join(EJEC, 'progreso.json')) || leerJSON(join(EJEC, 'progreso-piloto.json'));
    if (!base) throw new Error('no hay ninguna ejecución real guardada');
    const p = await ejecutarD({ ids: base.ids, soloCache: true, modalidad: base.modalidad || 'examen' });
    const m = metricasD(p);
    guardar('repeticion-desde-cache.json', { nota: 'Reevaluación con las respuestas reales guardadas (sin llamadas nuevas).', metricas: m });
    console.log(JSON.stringify({ modo: m.modo, ejecutadas: m.conversaciones_ejecutadas, aprobadas: m.aprobadas, criticos: m.errores_criticos, gasto_nuevo: 'US$0 (respuestas guardadas)' }));
    if (p.detenido) { console.log('DETENIDO: ' + p.detenido); process.exitCode = 1; }
    return;
  }
  if (tiene('--piloto') || tiene('--examen') || tiene('--reanudar')) {
    if (!tiene('--autorizo-pago')) { console.log('OMITIDO: falta --autorizo-pago. No se hizo ninguna llamada.'); return; }
    const piloto = tiene('--piloto') || (tiene('--reanudar') && tiene('--piloto'));
    const modalidad = piloto ? 'piloto' : 'examen';
    const ids = piloto ? PILOTO : TODAS.map((x) => x.c.id);
    const est = estimar(ids.length, ids);
    console.log(`Estimado ${modalidad}: ${est.turnos} turnos · ≈${est.llamadas} llamadas · ≈US$${est.usd_oficial} (máx. conservador US$${est.usd_maximo_conservador}) · límite acumulado US$${LIMITE_USD}`);
    const p = await ejecutarD({ ids, reanudar: tiene('--reanudar'), modalidad });
    const m = metricasD(p);
    const lista = p.ids.map((id) => p.resultados[id]).filter(Boolean);
    if (piloto) {
      const ap = aprobarPiloto(p);
      guardar('piloto-real.json', { nota: 'PILOTO con GPT-6 Luna REAL (modalidad D) en simulación aislada.', aprobacion: ap, metricas: m, supervisor: tablaSupervisor(lista), conversaciones: lista.map(recorte) });
      console.log(`PILOTO ${ap.estado}${ap.motivos.length ? ': ' + ap.motivos.join('; ') : ''}`);
    } else {
      guardar('resultados-reales-100.json', { nota: 'GPT-6 Luna REAL (modalidad D) en simulación aislada. Inventario del examen ficticio y reproducible.', metricas: m, conversaciones: lista.map(recorte) });
    }
    console.log(JSON.stringify({ ejecutadas: m.conversaciones_ejecutadas, aprobadas: m.aprobadas, parciales: m.parciales, fallidas: m.fallidas, criticos: m.errores_criticos,
      errores_originales: m.errores_originales_del_modelo, costo: m.costo_total_oficial_usd, presupuesto: p.presupuesto, detenido: p.detenido }));
    if (p.detenido) process.exitCode = 1;
    return;
  }
  console.log('Uso: --preflight | --verificar-acceso | --congelar | --sin-conexion | --piloto --autorizo-pago | --examen --autorizo-pago | --reanudar [--piloto] --autorizo-pago | --repetir-desde-cache');
}
if (process.argv[1] && import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1]).href) main().catch((e) => { console.error('ERROR:', String(e.message).replace(/sk-[\w-]+/g, '[clave]')); process.exit(1); });
