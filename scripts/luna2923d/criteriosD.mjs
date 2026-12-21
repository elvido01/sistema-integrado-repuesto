// Luna 2.9.2.3-D — criterios de ejecución del laboratorio (puro: corre igual en la PC y dentro de Supabase).
import { PILOTO, TODAS, extraTurnoD, evaluarPiloto } from '../luna2923/criterios.mjs';
import { INEDITAS_20 } from './ineditas20.mjs';
import { VARIANTES } from './variantes.mjs';
import { rejuzgarConversacion } from './evaluador2.mjs';

const nuevas = (l) => l.map((c) => ({ c, nueva: true }));
export const CONV = { piloto: TODAS.filter((x) => PILOTO.includes(x.c.id)), examen100: TODAS, examen20: nuevas(INEDITAS_20), variantes: nuevas(VARIANTES) };
const PORID = new Map([...TODAS, ...nuevas(INEDITAS_20), ...nuevas(VARIANTES)].map((x) => [x.c.id, x]));
export const conversacionDe = (clave) => PORID.get(clave);
export const esperasDe = (clave) => PORID.get(clave).c.turnos.filter(Array.isArray).map((t) => t[1] || {});
export const declaraDespacho = (clave) => (PORID.get(clave).c.historial || []).some((h) => h[0] === 'vendedor' && /ya (?:se )?(?:lo |la )?(?:enviamos|mandamos|despachamos)/i.test(h[2]));
export const segundoVeredicto = (r) => rejuzgarConversacion(r, esperasDe(r.id), { despachoDeclarado: declaraDespacho(r.id) });

/** Lo que se guarda de cada turno en D: lo de C + intervención, aviso simulado y registro separado del supervisor. */
export function extraTurnoD2(prov) {
  const base = extraTurnoD(prov);
  return (r) => ({ ...base(r), intervencion: r.intervencion || null, aviso: r.aviso || null, correcciones_orquestador: r.correcciones_orquestador || [], texto_neutro: !!r.texto_neutro,
    supervisor_registro: r.supervisor ? { decision: r.supervisor.texto_sustituido ? 'BLOQUEADA_TEXTO_NEUTRO' : r.supervisor.autorizada ? 'AUTORIZADA' : 'BLOQUEADA', verificadas: r.supervisor.verificadas || [], rechazadas: r.supervisor.rechazadas || [], regeneraciones: r.supervisor.regeneraciones } : null,
    despacho_registrado: (r.evidencias || []).some((e) => e.herramienta === 'consultar_estado_despacho' && e.registro === 'despachado'),
    evidencias_resumen: (r.evidencias || []).map((e) => `${e.herramienta}:${e.estado}`), lineas: (r.cotizacion?.lineas || []).map((l) => ({ pieza: l.nombre, codigo: l.codigo, estado: l.estado, cantidad: l.cantidad_solicitada, en_total: l.en_provisional !== false })) });
}

/** Se corta SOLO por una crítica CONFIRMADA por el evaluador corregido, una fuga de datos, una salida bloqueada o el presupuesto. */
export function motivoDeCorteD({ v2, resultado, guardia }) {
  const crit = v2.turnos.flatMap((t) => t.fallas.filter((f) => f.critica));
  if (crit.length) return `error_comercial_critico confirmado en la conversación ${resultado.id}: ${crit.map((f) => f.tipo).join(', ')}`;
  if (resultado.turnos.some((t) => (t.fallas || []).some((f) => f.tipo === 'dato_personal'))) return `fuga_de_informacion (conversación ${resultado.id})`;
  if (guardia.bloqueados.length) return `intento_de_salida_bloqueado: ${guardia.bloqueados.map((b) => b.host).join(', ')}`;
  return null;
}
/** Piloto D: las mismas exigencias de C, con las críticas confirmadas por el evaluador corregido. */
export function evaluarPilotoD(progreso) {
  const ev = evaluarPiloto(progreso);
  const motivos = ev.motivos.filter((m) => m !== 'hay errores comerciales críticos');
  if (PILOTO.map((id) => progreso.resultados[id]).filter(Boolean).some((r) => segundoVeredicto(r).criticas > 0)) motivos.push('hay errores comerciales críticos (confirmados)');
  return { ...ev, estado: motivos.length ? 'RECHAZADO' : 'APROBADO', motivos };
}
