// Luna 3.1 — lectura del inventario REAL de Morla en transacciones READ ONLY (sin IA). Compartido por los scripts de 3.1.
// escrito a mano. Escribe docs/evidencias/luna2925/loncin-lx200zh.json, cg159.json y busquedas.json.

import { leerToken } from '../secretoLocal.mjs';
import { inventarioProduccion } from '../../supabase/functions/_shared/luna2924/produccion.mjs';
import { atenderTurno } from '../../supabase/functions/_shared/luna29/motor.mjs';

const MORLA = '00000000-0000-0000-0000-000000000001', REF = 'zdvxowpuklbypweyqqki', TAG = '$q31$';
const token = leerToken('SUPABASE_ACCESS_TOKEN');
const lit = (v) => { const s = String(v); if (s.includes(TAG)) throw new Error('valor no permitido'); return TAG + s + TAG; };
let cola = Promise.resolve(), consultas = 0;
async function una(op, p) {
  const query = `BEGIN;\nSET TRANSACTION READ ONLY;\nSELECT public.luna_prod_inventario('${MORLA}', ${lit(op)}, ${lit(JSON.stringify(p || {}))}::jsonb) AS r;\nCOMMIT;`;
  for (let i = 1; ; i++) {
    const resp = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ query }) });
    if (resp.ok) { consultas++; const j = await resp.json(); return j?.[0]?.r ?? null; }
    if (i >= 10 || ![429, 502, 503, 504].includes(resp.status)) throw new Error('lectura HTTP ' + resp.status + ' ' + (await resp.text()).slice(0, 160));
    await new Promise((r) => setTimeout(r, Math.min(8000, 700 * i)));
  }
}
const rpc = (nombre, args) => { if (nombre !== 'luna_prod_inventario') throw new Error('solo lectura de inventario'); const t = cola.then(() => una(args.p_op, args.p)); cola = t.catch(() => {}); return t; };
const fuente = inventarioProduccion(rpc, MORLA);
if ((await fuente.inv('solo_lectura')) !== 'on') throw new Error('la lectura no está en solo lectura');
const m = await fuente.inv('metadatos');
const meta = { marcas: m.marcas, modelos: m.modelos };
export { fuente, meta, MORLA };
export const consultasHechas = () => consultas;
/** Conversación con el motor determinista. op = opciones de atenderTurno (p. ej. conocimiento). */
export async function conversar(mensajes, op = {}) {
  let estado = null, r = null; const t0 = Date.now(); const turnos = [];
  for (const [i, x] of mensajes.entries()) {
    r = await atenderTurno({ mensaje: x, estado, fuente, metadatos: meta, empresa: MORLA, ahora: Date.now() + i * 60000, ...op }); estado = r.estado;
    turnos.push({ cliente: x, decision: r.decision, texto: r.texto, moto: estado.moto ? { texto: estado.moto.texto, estado: estado.moto.estado } : null,
      lineas: (r.cotizacion?.lineas || r.lineas || []).map((l) => ({ pieza: l.nombre, k: l.k, estado: l.estado, codigo: l.codigo || null, opciones: (l.opciones || []).map((o) => o.codigo) })),
      ...(r.alternativas ? { alternativas: r.alternativas } : {}), ...(r.preferencia ? { preferencia: r.preferencia } : {}), ...(r.motivo_omision ? { motivo_omision: r.motivo_omision } : {}), consultas: r.rendimiento?.consultas ?? null });
  }
  return { r, estado, turnos, ms: Date.now() - t0 };
}
