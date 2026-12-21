// Avisos SIMULADOS registrados por el laboratorio (solo lectura): ninguno puede repetirse. avisos.mjs EX-0013 …
import { sql } from '../luna2923c/nube.mjs';
import { VARIANTES } from './variantes.mjs';
export async function avisosDe(cods) {
  const L = await sql(`select ambito, conversacion, aviso_id, intervencion_id, evento, asunto, intentos from luna_lab.avisos where ambito in (${cods.map((c) => `'${c.replace(/[^A-Z0-9-]/g, '')}'`)}) order by ambito, conversacion, id`);
  const T = await sql(`select e.codigo, u.clave, t->>'n' n, t->'aviso'->>'id' id, t->>'aviso_registrado' reg, t->'intervencion'->>'id' inter from luna_lab.unidades u join luna_lab.examenes e on e.id = u.examen_id, jsonb_array_elements(u.resultado->'turnos') t where e.codigo in (${cods.map((c) => `'${c.replace(/[^A-Z0-9-]/g, '')}'`)}) and t->>'accion' = 'derivar'`);
  const mismoEvento = new Map(); for (const a of L) { const k = [a.ambito, a.conversacion, a.intervencion_id, a.evento].join('|'); mismoEvento.set(k, (mismoEvento.get(k) || 0) + 1); }
  const porConv = (id) => L.filter((a) => a.conversacion === 'conv-' + id).length;
  return { avisos: L.length, turnos_que_derivan: T.length, derivaciones_sin_aviso_nuevo: T.filter((t) => !t.id).length, avisos_en_resultados: T.filter((t) => t.id).length,
    repetidos_para_la_misma_intervencion_y_evento: [...mismoEvento.values()].filter((n) => n > 1).length, avisos_rechazados_por_la_base: T.filter((t) => t.id && t.reg === 'false').length, reintentos_absorbidos: L.filter((a) => a.intentos > 1).length,
    variantes_fuera_de_limite: L.some((a) => /conv-V/.test(a.conversacion)) ? VARIANTES.filter((v) => porConv(v.id) > v.avisos || porConv(v.id) < (v.avisosMin || 0)).map((v) => [v.id, porConv(v.id), v.avisos]) : null, lista: L };
}
if (/avisos\.mjs$/.test(process.argv[1] || '')) { const { lista, ...r } = await avisosDe(process.argv.slice(2)); console.log(JSON.stringify(r)); }
