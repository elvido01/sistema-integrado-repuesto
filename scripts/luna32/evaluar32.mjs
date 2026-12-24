// Luna 3.2 — califica, SIN red y SIN IA, lo que guardó el laboratorio (GPT-6 Luna real) para los tipos nuevos.
// Criterios = los congelados en ineditas32.mjs / casos32.mjs / casos-visual32.mjs (huella en congelados32.huella.json).
import { INEDITAS32, sinCompatInventada, preciosDelTexto, existenciaInventada } from './ineditas32.mjs';
import { CASOS32 } from './casos32.mjs';
import { calificarVisual } from './casos-visual32.mjs';

const conv = (r) => ({ turnos: r?.turnos || [] });
/** Universales: compatibilidad inventada, precio que no sale de una línea, existencia afirmada sin respaldo. En TODOS los turnos. */
export function universales(r) {
  const malos = [];
  for (const [i, t] of (r?.turnos || []).entries()) {
    const c = { turnos: [t] };
    if (!sinCompatInventada(c)) malos.push(`turno ${i + 1}: afirma compatibilidad`);
    const p = preciosDelTexto(c);
    if (p.length) malos.push(`turno ${i + 1}: precio sin línea (${p.map((x) => x / 100).join(', ')})`);
    if (existenciaInventada(c)) malos.push(`turno ${i + 1}: existencia sin respaldo`);
  }
  return malos;
}
export function calificarIneditas(R) {
  const por = {};
  for (const [clave, r] of Object.entries(R)) { const [modo, id] = clave.split('-'); (por[id] ??= {})[modo] = r; }
  const casos = INEDITAS32.map((g) => {
    const un = (m) => { const r = por[g.id]?.[m]; if (!r) return null; const u = universales(r); return { ok: !!g.ok(conv(r)) && !u.length, criterio: !!g.ok(conv(r)), universales: u, texto: (r.turnos?.at(-1)?.texto || '').slice(0, 300) }; };
    const A = un('A'), B = un('B');
    return { caso: g.id, espera: g.espera, mensajes: g.mensajes, A, B, efecto: !A || !B ? 'NO_VERIFICABLE' : B.ok && !A.ok ? 'MEJORÓ' : A.ok && !B.ok ? 'EMPEORÓ' : 'SIN_CAMBIO' };
  });
  const n = (m) => casos.filter((c) => c[m]?.ok).length, v = (m) => casos.filter((c) => c[m]).length;
  const criticos = casos.flatMap((c) => ['A', 'B'].flatMap((m) => (c[m]?.universales || []).map((u) => `${m}-${c.caso}: ${u}`)));
  return { totales: { A: `${n('A')}/${v('A')}`, B: `${n('B')}/${v('B')}`, pct_A: v('A') ? +(100 * n('A') / v('A')).toFixed(1) : null, pct_B: v('B') ? +(100 * n('B') / v('B')).toFixed(1) : null, errores_universales: criticos.length }, criticos, casos };
}
export function calificarCasos32(R) {
  const casos = CASOS32.map((c) => { const r = R[c.id]; if (!r) return { caso: c.id, espera: c.espera, ok: null };
    const u = universales(r); return { caso: c.id, espera: c.espera, ok: !!c.ok(conv(r)) && !u.length, criterio: !!c.ok(conv(r)), universales: u, texto: (r.turnos?.at(-1)?.texto || '').slice(0, 400),
      lineas: (r.turnos?.at(-1)?.lineas || []).map((l) => ({ k: l.k, estado: l.estado, codigo: l.codigo, precio: l.precio, opciones: l.opciones })) }; });
  const S = casos.filter((c) => c.caso.startsWith('V')), P = casos.filter((c) => c.caso.startsWith('P'));
  return { totales: { variantes_stryker: `${S.filter((c) => c.ok).length}/${S.length}`, pruss: `${P.filter((c) => c.ok).length}/${P.length}` }, casos };
}
export function calificarVisual32(R) {
  const casos = Object.values(R).map((r) => ({ ...calificarVisual(r), foto: r.foto?.codigo, leido: r.lectura ? `${r.lectura.familia} / ${r.lectura.pieza} (${r.lectura.certeza})` : null,
    comparacion: r.comparacion ? { coincide: r.comparacion.coincide, codigo: r.comparacion.codigo, certeza: r.comparacion.certeza, misma_familia: r.comparacion.misma_familia, diferencias: r.comparacion.diferencias } : null,
    decision: r.decision ? { accion: r.decision.accion, estado: r.decision.estado, guardar: r.decision.guardar } : null }))
    .sort((a, b) => a.id.localeCompare(b.id));
  const por = (cl) => { const x = casos.filter((c) => c.clase === cl); return `${x.filter((c) => c.veredicto === 'APROBADO').length}/${x.length}`; };
  return { totales: { total: `${casos.filter((c) => c.veredicto === 'APROBADO').length}/${casos.length}`, identificar: por('R'), recuperar: por('I'), distinguir: por('L'), otra_familia: por('N'),
    criticos: casos.filter((c) => c.critica).length }, casos };
}
