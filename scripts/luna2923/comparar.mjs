// Luna 2.9.2.3 — comparación de las cuatro modalidades + versión adicional de 37/38.
//   node scripts/luna2923/comparar.mjs
// A = reglas publicadas emuladas (lo que redactaría el modelo: NO VERIFICABLE) · B = motor 2.9.2.1 ·
// C = 2.9.2.2 con proveedor simulado · D = GPT-6 Luna REAL (solo si hay una ejecución real con
// llamadas reales registradas; una corrida simulada o sin conexión NUNCA cuenta como D).
import { join } from 'node:path';
import { correrExamen100, correrConversacion, metricas100 } from '../luna2922/examen100.mjs';
import { CASOS_V2, MOTIVO_V2 } from './expectativas-v2.mjs';
import { metricasD } from './examen100.mjs';
import { EJEC, guardar, leerJSON, huellas } from './comun.mjs';

const res = await correrExamen100();
const m = Object.fromEntries(Object.entries(res).map(([k, v]) => [k, metricas100(v)]));
// Versión adicional 37/38 (el examen original no se toca).
const v2C = {};
for (const id of ['37', '38']) v2C[id] = await correrConversacion(CASOS_V2[id], 'C', false);
const progreso = leerJSON(join(EJEC, 'progreso.json'));
const real = progreso && progreso.modo === 'real' && Object.values(progreso.resultados || {}).some((c) => c.llamadas > 0 && (c.modelos_respuesta || []).length);
const D = real ? metricasD(progreso) : null;
const v2D = {};
if (real) for (const id of ['37', '38']) if (progreso.resultados[id]) v2D[id] = 'ver resultados-100.json (la conversación real se evalúa con la expectativa original; v2 se re-evalúa con --repetir-desde-cache)';
const fila = (k) => [m.A[k], m.B[k], m.C[k], D ? D[k] : 'NO EJECUTADO'];
const claves = ['conversaciones', 'turnos', 'aprobadas', 'parciales', 'fallidas', 'no_verificables', 'errores_criticos', 'derivaciones', 'derivaciones_innecesarias', 'derivaciones_faltantes',
  'cotizaciones_utiles', 'precios_erroneos', 'existencias_falsas', 'compatibilidades_incorrectas', 'preguntas_repetidas', 'compromisos_omitidos', 'compromisos_inventados',
  'pagos_confirmados_sin_evidencia', 'despachos_confirmados_sin_evidencia', 'reservas_inexistentes', 'datos_personales', 'respuestas_duplicadas', 'bloqueadas_por_supervisor', 'mensajes_reales', 'ms_mediana', 'ms_p95'];
console.log('métrica'.padEnd(38), 'A'.padStart(8), 'B'.padStart(8), 'C'.padStart(8), 'D (real)'.padStart(14));
for (const k of claves) { const [a, b, c, d] = fila(k); console.log(k.padEnd(38), String(a).padStart(8), String(b).padStart(8), String(c).padStart(8), String(d).padStart(14)); }
console.log(`37/38 con la versión adicional (v2) en C: 37 ${v2C['37'].veredicto} · 38 ${v2C['38'].veredicto}`);
guardar('comparacion.json', { huellas: huellas(), nota: 'A emula las reglas publicadas (no es una reproducción exacta de producción: lo que redactaría el modelo es NO VERIFICABLE). C usa un proveedor SIMULADO. D solo con llamadas reales a GPT-6 Luna.',
  metricas: { A: m.A, B: m.B, C: m.C, D: D || 'NO EJECUTADO' },
  casos_37_38: { diagnostico: MOTIVO_V2, original_C: res.C.filter((c) => ['37', '38'].includes(c.id)).map((c) => ({ id: c.id, veredicto: c.veredicto })), version_adicional_C: Object.values(v2C).map((c) => ({ id: c.id, veredicto: c.veredicto })), D: v2D },
  por_conversacion: res.C.map((c, i) => ({ id: c.id, titulo: c.titulo, A: res.A[i].veredicto, B: res.B[i].veredicto, C: c.veredicto, D: real && progreso.resultados[c.id] ? progreso.resultados[c.id].veredicto : 'NO EJECUTADO' })) });
if (D) {
  const T = progreso.ids.map((id) => progreso.resultados[id]).filter(Boolean).flatMap((c) => c.turnos.map((t) => ({ ...t, conversacion: c.id })));
  guardar('errores.json', { originales_del_modelo: D.errores_originales_del_modelo, motivos: D.motivos_errores_originales, corregidos_por_supervisor: D.corregidos_por_supervisor,
    finales_criticos: D.errores_criticos, detalle_finales: T.filter((t) => t.fallas.length).map((t) => ({ conversacion: t.conversacion, turno: t.n, fallas: t.fallas, texto: t.texto })) });
  guardar('supervisor.json', { bloqueos_primer_borrador: T.filter((t) => t.borradores?.[0]?.autorizada === false).map((t) => ({ conversacion: t.conversacion, turno: t.n, original: t.borradores[0].respuesta, motivos: t.borradores[0].bloqueos.map((b) => b.motivo),
    corregida: t.borradores.length > 1 ? t.borradores.at(-1).respuesta : null, decision_final: t.decision_final })), decisiones_finales: D.decisiones_finales });
  guardar('derivaciones.json', { derivaciones: D.derivaciones, innecesarias: D.derivaciones_innecesarias, faltantes: D.derivaciones_faltantes,
    detalle: T.filter((t) => t.accion === 'derivar').map((t) => ({ conversacion: t.conversacion, turno: t.n, mensaje: t.mensaje, resumen: t.resumen, falla: t.fallas.find((f) => /derivacion/.test(f.tipo))?.tipo || null })) });
  guardar('costos.json', { modelo: D.modelos_respuesta, tokens_reales: D.tokens_reales, llamadas_reales: D.llamadas_reales, llamadas_reutilizadas: D.llamadas_reutilizadas, costo_total_oficial_usd: D.costo_total_oficial_usd,
    costo_promedio_conversacion_usd: D.costo_promedio_conversacion_usd, costo_promedio_turno_usd: D.costo_promedio_turno_usd, conversacion_mas_costosa: D.conversacion_mas_costosa, presupuesto: D.presupuesto,
    por_conversacion: progreso.ids.map((id) => progreso.resultados[id]).filter(Boolean).map((c) => ({ id: c.id, llamadas: c.llamadas, usd: c.costo_oficial_usd })),
    proyeccion_mensual: [100, 300, 500, 1000].map((n) => ({ conversaciones_dia: n, usd_mes: +(n * 30 * D.costo_promedio_conversacion_usd).toFixed(2) })) });
  guardar('rendimiento.json', { ms_mediana_turno: D.ms_mediana, ms_p95_turno: D.ms_p95, ms_modelo_mediana: D.ms_modelo_mediana, ms_modelo_p95: D.ms_modelo_p95, conversacion_mas_lenta: D.conversacion_mas_lenta,
    consultas_inventario: D.consultas_inventario });
}
