// Luna 3.1.2 — los escenarios Stryker (§10) y la selección del examen técnico (§14) con el MOTOR DETERMINISTA (sin IA),
// contra el inventario REAL de Morla en solo lectura (los cambios de inventario se simulan en memoria). Es lo mismo que
// GPT-6 Luna recibe de la herramienta motor_comercial. Escribe docs/evidencias/luna312/determinista312.json.
import { writeFileSync, mkdirSync } from 'node:fs';
import { fuente, meta, MORLA, consultasHechas } from '../luna31/inventario-lectura.mjs';
import { atenderTurno } from '../../supabase/functions/_shared/luna29/motor.mjs';
import { STRYKER312, COMPAT312, planDe312, fuenteSimulada } from './casos-gpt312.mjs';

const ahora0 = Date.parse('2026-12-24T10:00:00-04:00');
async function correr(tipo, id) {
  const plan = planDe312(tipo, id);
  const f = fuenteSimulada(fuente, plan);
  let estado = null, r = null;
  for (const [i, m] of plan.mensajes.entries()) { r = await atenderTurno({ mensaje: m, estado, fuente: f, metadatos: meta, empresa: MORLA, ahora: ahora0 + i * 60000, conocimiento: plan.conocimiento }); estado = r.estado; }
  const lineas = (r.cotizacion?.lineas || []).map((l) => ({ pieza: l.nombre, k: l.k, estado: l.estado, codigo: l.codigo, opciones: (l.opciones || []).map((o) => o.codigo), precio: l.precio_unitario, compat: l.compat_conocimiento || null,
    opciones_compat: (l.opciones || []).map((o) => o.compat_conocimiento).filter(Boolean), aviso: l.aviso_disponibilidad?.agotada || null, pregunta: l.pregunta_compat || null }));
  const consultados = (r.busquedas || []).flatMap((b) => (b.conocimiento || []).map((x) => x.estado)).filter(Boolean);
  return { tipo, id, consultados, mensajes: plan.mensajes, espera: plan.espera || null, decision: r.decision, texto: r.texto, moto: estado.moto?.texto || null, lineas };
}
const salida = { stryker312: [], compat312: [] };
for (const s of STRYKER312) salida.stryker312.push(await correr('stryker312', s.id));
for (const k of COMPAT312) {
  const x = await correr('compat312', k.id);
  x.estado_esperado_alcanzado = x.lineas.some((l) => l.compat === k.espera || l.opciones_compat.includes(k.espera)) || x.consultados.includes(k.espera);
  salida.compat312.push(x);
}
mkdirSync('docs/evidencias/luna312', { recursive: true });
writeFileSync('docs/evidencias/luna312/determinista312.json', JSON.stringify({ generado: new Date().toISOString(), consultas_inventario: consultasHechas(), ...salida }, null, 1) + '\n');
for (const x of [...salida.stryker312, ...salida.compat312]) console.log(x.id, x.decision, JSON.stringify(x.lineas.map((l) => [l.k, l.estado, l.codigo, l.opciones, l.compat, l.opciones_compat, l.aviso])), x.estado_esperado_alcanzado ?? '', '|', String(x.texto || '').replace(/\n+/g, ' ').slice(0, 160));
