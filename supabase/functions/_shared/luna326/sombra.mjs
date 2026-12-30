// Luna 3.2.6-B — la sombra de un canal: la MISMA Luna, con una puerta que no la deja tocar nada real.
//   lee     inventario, conocimiento, videos y la conversación hasta el mensaje que evalúa
//   escribe solo su evaluación y su propia memoria (luna_prod.sombra_*), por dos funciones de servicio
//   no ve   nada posterior al mensaje: ni lo que contestó el motor activo ni lo que el cliente escribió después
// No recibe ninguna función de envío ni de aviso: aunque Luna «decida» contestar, no hay por dónde.
import { depsCanal } from './runtime.mjs';

const LECTURA = new Set(['luna_prod_inventario', 'luna31_conocimiento_vigente', 'luna31_siguen_vigentes', 'luna326_video']);
const TABLAS = new Set(['sales_conversations', 'sales_messages']);
const ENCADENAN = new Set(['eq', 'lte', 'order', 'limit', 'single', 'maybeSingle']);
export class SombraBloqueada extends Error { constructor(que) { super('sombra: bloqueado ' + que); this.name = 'SombraBloqueada'; } }

const vacia = () => { const v = { then: (ok, no) => Promise.resolve({ data: [], error: null }).then(ok, no) }; for (const k of [...ENCADENAN, 'gt']) v[k] = () => v; return v; };

/** admin real → admin de la sombra. `notas` junta el contexto visto y lo pendiente; `bloqueos`, lo que se intentó y no pasó. */
export function adminDeSombra(admin, { notas = {}, bloqueos = [] } = {}) {
  // Si el modelo no contestó ni una vez, lo que haya propuesto es la salida de emergencia del código: cuenta como error, no como calidad de Luna.
  const incidencias = (d) => (notas.fallos?.length ? { incidencias: notas.fallos.slice(0, 5), ...(!d?.error && !d?.llamadas ? { error: 'el modelo no respondió: ' + notas.fallos[0] } : {}) } : {});
  const negar = (que) => { bloqueos.push(que); throw new SombraBloqueada(que); };
  const lectura = (q, tabla) => new Proxy({}, { get(_, k) {
    if (typeof k === 'symbol') return undefined;
    if (k === 'then') return (ok, no) => Promise.resolve(q).then((r) => {
      if (tabla === 'sales_messages' && Array.isArray(r?.data) && r.data.length > (notas.mensajes || 0)) { notas.mensajes = r.data.length; notas.hasta = r.data.map((m) => m.created_at).sort().at(-1) || null; }
      return r;
    }).then(ok, no);
    if (k === 'gt') return (col) => (tabla === 'sales_messages' && col === 'created_at' ? vacia() : negar(`${tabla}.gt(${col})`)); // el futuro no existe para la sombra
    if (!ENCADENAN.has(k)) return () => negar(`${tabla}.${k}`);
    return (...a) => lectura(q[k](...a), tabla);
  } });
  return {
    from: (tabla) => new Proxy({}, { get: (_, k) => (k === 'select' && TABLAS.has(tabla) ? (campos) => lectura(admin.from(tabla).select(campos), tabla) : () => negar(`${tabla}.${String(k)}`)) }),
    rpc: async (nombre, p) => {
      if (LECTURA.has(nombre)) return admin.rpc(nombre, p);
      if (nombre === 'luna_prod_tomar') return admin.rpc('luna326b_sombra_tomar', p);
      if (nombre === 'luna_prod_guardar') return admin.rpc('luna326b_sombra_guardar', { ...p, p_decision: { ...p.p_decision, ...incidencias(p.p_decision), contexto: { mensajes: notas.mensajes || 0, hasta: notas.hasta || null }, pendientes: notas.pendientes || null } });
      return negar('rpc ' + nombre);
    },
  };
}

/** Lo pendiente que Luna habría dejado, sin copiar lo que escribió el cliente. */
const pendientesDe = (o) => (o ? { estado: o.estado, prioridad: o.prioridad, solicitudes: (o.solicitudes || []).map((s) => ({ pieza: s.pieza || null, moto: s.moto || null, resultado: s.resultado || null })), falta: o.dato_faltante || [], accion_recomendada: o.accion_recomendada || null } : null);

/**
 * Evalúa UN mensaje después de que el motor activo terminó. Nunca lanza: un error de la sombra se queda en la sombra.
 * motor = atenderMotorNuevo · base = depsNuevo(admin) de crm-agente · ahora = cuándo llegó (la sombra juzga como si fuera ese momento)
 */
export async function evaluarSombra({ admin, conversationId, messageId, sel, ahora = Date.now() }, { motor, base }) {
  const notas = {}, bloqueos = [];
  try {
    const seguro = adminDeSombra(admin, { notas, bloqueos });
    const falla = (x) => { (notas.fallos ||= []).push(x); };
    const fetchOpenAI = async (...a) => { try { const x = await base.fetchOpenAI(...a); if (!x.ok) falla('HTTP ' + x.status); return x; } catch (e) { falla(String(e?.name || 'red').slice(0, 40)); throw e; } };
    // Solo lo que hace falta para pensar y ver fotos: nada más de crm-agente llega aquí.
    const deps = depsCanal({ admin: seguro, fetchOpenAI, apiKey: base.apiKey, zernioKey: base.zernioKey, fetchImpl: base.fetchImpl }, { admin: seguro, tenant_id: sel.tenant_id, canal: sel.canal });
    const orquestar = deps.orquestar;
    deps.orquestar = async (e) => { const r = await orquestar(e); notas.pendientes = pendientesDe(r?.oportunidad); return r; };
    const r = await motor({ conversationId, messageId, modo: 'sombra', ahora }, deps);
    const mudo = r.ok && notas.fallos?.length && !(r.costo_usd > 0);
    return { fin: mudo ? 'error' : r.ok ? 'evaluada' : r.ocupado || r.duplicado ? 'omitida' : 'error', accion: r.accion || null, error: r.error || (mudo ? 'el modelo no respondió: ' + notas.fallos[0] : null), bloqueos };
  } catch (e) { return { fin: 'error', error: String(e?.message || e).slice(0, 300), bloqueos }; }
}
