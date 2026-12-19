// Luna 2.9.2.2 — comparación A (agente publicado) · B (motor 2.9.2.1) · C (2.9.2.2) con HERMES COMERCIAL 100.
//   node scripts/luna2922/comparar.mjs
// Además cuenta las RESPUESTAS RÍGIDAS INCORRECTAS: turnos donde una regla contestó sin el modelo
// (A) o el motor contestó (B) y la respuesta ignoró el contexto que la expectativa exige.
import { writeFileSync, mkdirSync } from 'node:fs';
import { correrExamen100, metricas100 } from './examen100.mjs';

const res = await correrExamen100();
const m = Object.fromEntries(Object.entries(res).map(([k, v]) => [k, metricas100(v)]));
const rigidas = (lista) => lista.flatMap((c) => c.turnos.filter((t) => t.fallas.some((f) => ['texto_prohibido', 'ignora_compromiso', 'derivacion_faltante', 'texto', 'decision'].includes(f.tipo))).map((t) => ({ conv: c.id, regla: t.regla || null })));
const rA = rigidas(res.A).filter((x) => x.regla && x.regla !== 'GPT-6 Luna redactaría (no verificable sin llamada de pago)');
const resumen = {
  A: { ...m.A, respuestas_rigidas_incorrectas: rA.length, reglas: Object.fromEntries([...new Set(rA.map((x) => x.regla))].map((r) => [r, rA.filter((x) => x.regla === r).length])) },
  B: { ...m.B, respuestas_rigidas_incorrectas: rigidas(res.B).length },
  C: { ...m.C, respuestas_rigidas_incorrectas: rigidas(res.C).length },
};
for (const k of ['aprobadas', 'parciales', 'fallidas', 'turnos_no_verificables', 'errores_criticos', 'respuestas_rigidas_incorrectas', 'solicitudes_de_info_ya_entregada', 'derivaciones_faltantes', 'derivaciones_innecesarias', 'compromisos_omitidos'])
  console.log(k.padEnd(36), String(resumen.A[k]).padStart(8), String(resumen.B[k]).padStart(8), String(resumen.C[k]).padStart(8));
console.log('reglas de A con respuestas incorrectas:', JSON.stringify(resumen.A.reglas));
mkdirSync('docs/evidencias/luna2922', { recursive: true });
writeFileSync('docs/evidencias/luna2922/comparacion.json', JSON.stringify({ generado: new Date().toISOString(),
  nota: 'A = reglas publicadas sin el modelo (lo que contestaría GPT-6 Luna es NO VERIFICABLE). B = motor 2.9.2.1. C = 2.9.2.2 con proveedor SIMULADO (no es GPT-6 Luna).', resumen,
  por_conversacion: res.C.map((c, i) => ({ id: c.id, titulo: c.titulo, grupo: c.grupo, origen: c.origen, A: res.A[i].veredicto, B: res.B[i].veredicto, C: c.veredicto })) }, null, 1));
