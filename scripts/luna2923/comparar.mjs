// Luna 2.9.2.3-B — comparación A/B/C/D + métricas separadas + archivos de evidencia derivados.
//   node scripts/luna2923/comparar.mjs        (no llama al modelo: D sale de la ejecución real guardada)
//
// A = reglas publicadas EMULADAS (no es una reproducción exacta de producción; lo que redactaría el
//     modelo es NO VERIFICABLE) · B = motor 2.9.2.1 · C = 2.9.2.2 con proveedor SIMULADO (no es IA) ·
// D = 2.9.2.3-B con GPT-6 Luna REAL: solo cuenta una ejecución con llamadas reales registradas
//     (una corrida sin conexión NUNCA es D). Las cuatro usan el mismo inventario ficticio y reproducible.
import { join } from 'node:path';
import { correrConversacion, metricas100 } from '../luna2922/examen100.mjs';
import { CASOS_V2, MOTIVO_V2 } from './expectativas-v2.mjs';
import { metricasD, TODAS } from './examen100.mjs';
import { extraComun, metricasB, tablaSupervisor, PROBLEMAS } from './metricasB.mjs';
import { proveedorGPT6LunaReal } from '../../supabase/functions/_shared/luna2923/proveedor.mjs';
import { crearTransporte, Presupuesto, CacheRespuestas } from '../../supabase/functions/_shared/luna2923/transporte.mjs';
import { guardiaRed } from '../../supabase/functions/_shared/luna2923/aislamiento.mjs';
import { sinDatosPersonales } from '../../supabase/functions/_shared/luna2922/contexto.mjs';
import { CONFIG, EJEC, LIMITE_USD, guardar, leerJSON, huellas } from './comun.mjs';

const NE = 'NO EJECUTADO';
const sinDetalle = ({ detalle_derivaciones, detalle_faltantes, detalle_oportunidades_venta, detalle_totales, ...r }) => r;

export async function comparar() {
  const res = {};
  for (const v of ['A', 'B', 'C']) { res[v] = []; for (const x of TODAS) res[v].push(await correrConversacion(x.c, v, x.nueva, { extraTurno: extraComun })); }
  const m = Object.fromEntries(Object.entries(res).map(([k, v]) => [k, { ...metricas100(v), separadas: sinDetalle(metricasB(v)) }]));
  const v2C = {};
  for (const id of ['37', '38']) v2C[id] = await correrConversacion(CASOS_V2[id], 'C', false, { extraTurno: extraComun });

  const progreso = leerJSON(join(EJEC, 'progreso.json'));
  const real = !!progreso && progreso.modo === 'real' && Object.values(progreso.resultados || {}).some((c) => c.llamadas > 0 && (c.modelos_respuesta || []).length);
  const D = real ? metricasD(progreso) : null;
  const listaD = real ? progreso.ids.map((id) => progreso.resultados[id]).filter(Boolean) : [];
  // v2 de 37/38 en D: mismos mensajes → mismas peticiones → solo caché (US$0, sin red).
  const v2D = {};
  if (real) {
    const g = guardiaRed({ fetchOriginal: async () => { throw new Error('comparar no sale a la red'); } });
    try {
      const t = crearTransporte({ apiKey: null, presupuesto: new Presupuesto({ limiteUSD: LIMITE_USD }), cache: new CacheRespuestas(join(EJEC, 'cache-respuestas.jsonl')), fetchImpl: g.fetch, espacioNombres: CONFIG.modelo, maxSalida: CONFIG.max_salida });
      for (const id of ['37', '38']) {
        try { const r = await correrConversacion(CASOS_V2[id], 'D', false, { proveedor: () => proveedorGPT6LunaReal({ autorizacion: true, transporte: t, empresa: { nombre: 'Repuestos (empresa de prueba)' }, maxSalida: CONFIG.max_salida }), extraTurno: extraComun }); v2D[id] = r.veredicto; }
        catch (e) { v2D[id] = 'NO VERIFICABLE (' + String(e.message).slice(0, 80) + ')'; }
      }
    } finally { g.restaurar(); }
  }

  const claves = ['conversaciones', 'turnos', 'aprobadas', 'parciales', 'fallidas', 'no_verificables', 'errores_criticos', 'cotizaciones_utiles', 'precios_erroneos', 'existencias_falsas',
    'compatibilidades_incorrectas', 'preguntas_repetidas', 'compromisos_omitidos', 'compromisos_inventados', 'pagos_confirmados_sin_evidencia', 'despachos_confirmados_sin_evidencia',
    'reservas_inexistentes', 'datos_personales', 'respuestas_duplicadas', 'bloqueadas_por_supervisor', 'mensajes_reales'];
  const sep = ['derivaciones_por_turno', 'conversaciones_con_al_menos_una_derivacion', 'derivaciones_necesarias', 'derivaciones_innecesarias', 'derivaciones_repetidas', 'derivaciones_faltantes',
    'intervenciones_humanas_respetadas', 'conversaciones_con_pausa_humana', 'cotizaciones_incorrectas', 'cotizaciones_omitidas', 'totales_matematicamente_incorrectos', 'totales_no_generados', 'porcentaje_autonomia_comercial'];
  console.log('métrica'.padEnd(44), 'A'.padStart(7), 'B'.padStart(7), 'C'.padStart(7), 'D (real)'.padStart(13));
  for (const k of claves) console.log(k.padEnd(44), ...['A', 'B', 'C'].map((v) => String(m[v][k]).padStart(7)), String(D ? D[k] : NE).padStart(13));
  for (const k of sep) console.log(k.padEnd(44), ...['A', 'B', 'C'].map((v) => String(m[v].separadas[k]).padStart(7)), String(D ? D.separadas[k] : NE).padStart(13));
  console.log(`37/38 versión adicional (v2): C 37 ${v2C['37'].veredicto} · 38 ${v2C['38'].veredicto}${real ? ` · D 37 ${v2D['37']} · 38 ${v2D['38']}` : ''}`);

  guardar('comparacion-abcd.json', { huellas: huellas(), nota: 'A emula las reglas publicadas (no es una reproducción exacta de producción). B es el motor 2.9.2.1. C usa un proveedor SIMULADO (no es inteligencia artificial). D: solo llamadas reales a GPT-6 Luna. Las cuatro con el mismo inventario ficticio y reproducible.',
    metricas: { A: m.A, B: m.B, C: m.C, D: D || NE },
    casos_37_38: { diagnostico: MOTIVO_V2, original: Object.fromEntries(['37', '38'].map((id) => [id, { C: res.C.find((c) => c.id === id).veredicto, D: real && progreso.resultados[id] ? progreso.resultados[id].veredicto : NE }])),
      version_adicional_v2: Object.fromEntries(['37', '38'].map((id) => [id, { C: v2C[id].veredicto, D: real ? v2D[id] : NE }])) },
    por_conversacion: res.C.map((c, i) => ({ id: c.id, titulo: c.titulo, A: res.A[i].veredicto, B: res.B[i].veredicto, C: c.veredicto, D: real && progreso.resultados[c.id] ? progreso.resultados[c.id].veredicto : NE })) });

  const mbC = metricasB(res.C);
  const mbD = real ? metricasB(listaD) : null;
  guardar('derivaciones.json', { categorias_problema: PROBLEMAS, D: mbD ? { resumen: D.separadas, detalle: mbD.detalle_derivaciones, faltantes: mbD.detalle_faltantes } : NE,
    referencia_C_simulado: { nota: 'proveedor SIMULADO; no es GPT-6 Luna', resumen: m.C.separadas, detalle: mbC.detalle_derivaciones, faltantes: mbC.detalle_faltantes } });
  const autonomia = (x) => ({ conversaciones_completamente_resueltas: x.conversaciones_completamente_resueltas, conversaciones_parcialmente_resueltas: x.conversaciones_parcialmente_resueltas,
    conversaciones_con_al_menos_una_derivacion: x.conversaciones_con_al_menos_una_derivacion, derivaciones_por_turno: x.derivaciones_por_turno, derivaciones_necesarias: x.derivaciones_necesarias,
    derivaciones_innecesarias: x.derivaciones_innecesarias, derivaciones_repetidas: x.derivaciones_repetidas, derivaciones_faltantes: x.derivaciones_faltantes,
    porcentaje_autonomia_comercial: x.porcentaje_autonomia_comercial, porcentaje_oportunidades_aprendizaje: x.porcentaje_oportunidades_aprendizaje,
    definicion: 'autonomía = turnos resueltos por Luna sin derivar, sin omitir y sin fallas / turnos en que Luna debía actuar (excluye pausa humana, duplicados y turnos no verificables)', turnos_actuables: x.turnos_actuables, turnos_resueltos_autonomamente: x.turnos_resueltos_autonomamente });
  guardar('autonomia.json', { D: mbD ? autonomia(mbD) : NE, referencia_C_simulado: { nota: 'proveedor SIMULADO', ...autonomia(mbC) }, oportunidades_venta_D: mbD ? mbD.detalle_oportunidades_venta : NE, totales: { D: mbD ? mbD.detalle_totales : NE, C: mbC.detalle_totales } });
  if (!real) { console.log('D: ' + NE + ' (no hay ejecución real guardada)'); return { real, m }; }

  const T = listaD.flatMap((c) => c.turnos.map((t) => ({ ...t, conversacion: c.id })));
  const sup = tablaSupervisor(listaD);
  guardar('supervisor.json', { ...sup, decisiones_finales: D.decisiones_finales, nota: 'propuesta original del modelo → validación → corrección → decisión final. Solo decisiones observables; sin razonamiento privado.' });
  guardar('errores-comerciales.json', { errores_originales_del_modelo: D.errores_originales_del_modelo, bloqueados_o_corregidos_por_supervisor: sup.errores_que_habria_cometido_sin_supervisor,
    errores_finales_criticos: D.errores_criticos, finales: { precios_inventados: D.precios_erroneos, existencias_inventadas: D.existencias_falsas, compatibilidades: D.compatibilidades_incorrectas,
      pagos_confirmados_sin_evidencia: D.pagos_confirmados_sin_evidencia, despachos_confirmados_sin_evidencia: D.despachos_confirmados_sin_evidencia, datos_personales: D.datos_personales,
      cotizaciones_incorrectas: D.separadas.cotizaciones_incorrectas, totales_matematicamente_incorrectos: D.separadas.totales_matematicamente_incorrectos },
    detalle_turnos_con_falla: T.filter((t) => t.fallas.length).map((t) => ({ conversacion: t.conversacion, turno: t.n, mensaje: sinDatosPersonales(t.mensaje), fallas: t.fallas, respuesta: t.texto ? sinDatosPersonales(String(t.texto)).slice(0, 500) : null, decision_final: t.decision_final })) });
  const pp = D.costo_promedio_conversacion_usd;
  guardar('costos-reales.json', { nota: 'Costo CALCULADO con los tokens que devolvió la API y la tarifa oficial. No es el importe facturado (sin acceso al panel de facturación).',
    tarifa: CONFIG.tarifa, modelo_pedido: CONFIG.modelo, modelos_respuesta: D.modelos_respuesta, examen_100: { costo_oficial_usd: D.costo_total_oficial_usd, llamadas_reales: D.llamadas_reales, reutilizadas: D.llamadas_reutilizadas },
    libro_por_modalidad: progreso.presupuesto?.por_modalidad || {}, acumulado: progreso.presupuesto, costo_promedio_conversacion_usd: pp, costo_promedio_turno_usd: D.costo_promedio_turno_usd, conversacion_mas_costosa: D.conversacion_mas_costosa,
    proyeccion_mensual: { supuesto: '30 días; costo medio por conversación del examen real', filas: [50, 100, 300, 500, 1000].map((n) => ({ conversaciones_dia: n, usd_mes: +(n * 30 * pp).toFixed(2) })) },
    por_conversacion: listaD.map((c) => ({ id: c.id, llamadas: c.llamadas, reutilizadas: c.reutilizadas, usd: c.costo_oficial_usd })) });
  guardar('tokens.json', { totales: D.tokens_reales, llamadas_reales: D.llamadas_reales, regeneraciones: D.regeneraciones, por_turno: T.map((t) => ({ conversacion: t.conversacion, turno: t.n, llamadas: (t.llamadas_modelo_reales || []).map((x) => ({ fase: x.fase, modelo: x.modelo, entrada: x.usage?.prompt_tokens || 0, cache: x.usage?.prompt_tokens_details?.cached_tokens || 0, salida: x.usage?.completion_tokens || 0, reutilizada: x.reutilizada, ms: x.ms, usd: x.costo_oficial })) })) });
  guardar('rendimiento.json', { ms_turno: D.ms_turno, ms_llamada_modelo: D.ms_llamada_modelo, conversacion_mas_lenta: D.conversacion_mas_lenta, consultas_inventario: D.consultas_inventario,
    turnos_procesados_por_el_modelo: D.separadas.turnos_procesados_por_el_modelo, turnos_resueltos_por_controles_deterministas: D.separadas.turnos_resueltos_por_controles_deterministas });
  guardar('conversaciones-anonimizadas.json', { nota: 'Conversaciones del examen (datos ficticios) con la respuesta final de Luna real; datos personales enmascarados.', conversaciones: listaD.map((c) => ({ id: c.id, titulo: c.titulo, grupo: c.grupo, veredicto: c.veredicto,
    turnos: c.turnos.map((t) => ({ n: t.n, cliente: sinDatosPersonales(t.mensaje), luna: t.texto ? sinDatosPersonales(String(t.texto)) : null, decision_final: t.decision_final, herramientas: t.herramientas_usadas, fallas: t.fallas.map((f) => f.tipo) })) })) });
  const op = T.flatMap((t) => (t.aprendizaje || []).map((a) => ({ ...a, conversacion: t.conversacion, turno: t.n })));
  guardar('oportunidades-aprendizaje.json', { nota: 'Solo registro (etapa 3.1 no implementada). Nada se aprende solo; lo que dice un cliente no es conocimiento confirmado.',
    por_tipo: op.reduce((a, o) => { a[o.tipo] = (a[o.tipo] || 0) + 1; return a; }, {}), derivaciones_con_oportunidad: mbD.detalle_derivaciones.filter((d) => d.oportunidad_aprendizaje_31), detalle: op });
  return { real, m, D };
}
if (process.argv[1] && import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1]).href) await comparar();
