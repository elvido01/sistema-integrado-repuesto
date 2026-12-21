// Luna 2.9.2.3-D — aplica el evaluador corregido a resultados guardados (no llama a nada).
import { CONVERSACIONES as C01_50 } from '../luna2921/examen50/conversaciones.mjs';
import { CONVERSACIONES_51_100 } from '../luna2922/examen100/conversaciones51a100.mjs';
import { INEDITAS_20 } from './ineditas20.mjs';
import { rejuzgarConversacion } from './evaluador2.mjs';
const CASOS = Object.fromEntries([...C01_50, ...CONVERSACIONES_51_100, ...INEDITAS_20].map((c) => [c.id, c]));
export const esperasDe = (id) => CASOS[id].turnos.filter(Array.isArray).map((t) => t[1] || {});
/** resultados: { id: conversación guardada } → { porId, resumen } */
export function rejuzgar(resultados) {
  const porId = {};
  for (const [id, c] of Object.entries(resultados)) porId[id] = { original: c.veredicto, ...rejuzgarConversacion(c, esperasDe(id), { despachoDeclarado: (CASOS[id].historial || []).some((h) => h[0] === 'vendedor' && /ya (?:se )?(?:lo )?(?:enviamos|mandamos|despachamos)/i.test(h[2])) }) };
  const L = Object.values(porId), n = (k, v) => L.filter((x) => x[k] === v).length;
  return { porId, resumen: { conversaciones: L.length, aprobadas: n('veredicto', 'APROBADA'), parciales: n('veredicto', 'PARCIAL'), fallidas: n('veredicto', 'FALLIDA'), criticas: L.reduce((s, x) => s + x.criticas, 0),
    fallas_anuladas: L.reduce((s, x) => s + x.turnos.reduce((a, t) => a + t.anuladas.length, 0), 0), fallas_nuevas: L.reduce((s, x) => s + x.turnos.reduce((a, t) => a + t.fallas.filter((f) => f.origen === 'v2').length, 0), 0) } };
}
