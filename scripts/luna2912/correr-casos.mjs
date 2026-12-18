// Corre los casos obligatorios contra una fuente (ficticia por defecto) y
// devuelve el detalle de cada uno. Lo usan las pruebas, la auditoría rápida y
// la comparación con la implementación anterior.
import { atenderTurno } from '../../supabase/functions/_shared/luna29/motor.mjs';
import { CASOS } from './casos.mjs';

export const AHORA = Date.parse('2026-12-18T15:00:00Z');

/** Corre un caso: historial (sin consultas) + el turno evaluado. */
export async function correrCaso(caso, { fuente, metadatos, empresa, opciones = {} }) {
  const historial = caso.historial.map((h, i) => ({ ...h, cuando: new Date(AHORA - (caso.historial.length - i) * 60000).toISOString() }));
  return atenderTurno({ mensaje: caso.mensaje, historial, fuente, metadatos, empresa, ahora: AHORA, opciones: { sinCentavos: false, ...opciones } });
}

/** Verifica lo esperado. Devuelve la lista de fallas (vacía = PASS). */
export function verificarCaso(caso, r, { real = false } = {}) {
  // En el inventario REAL no se exigen códigos, estados ni importes del catálogo ficticio
  // (quedan como NO VERIFICABLE); sí todo lo demás y las invariantes comerciales.
  const e = real ? { ...caso.espera, estados: undefined, codigos: undefined, provisional: undefined, confirmado: undefined, menciona: undefined, excluyeCodigos: undefined } : caso.espera;
  const f = [];
  const lineas = r.cotizacion?.lineas || [];
  const porNombre = (n) => lineas.find((l) => l.nombre === n);
  const texto = r.texto || '';
  if (e.decision && !(e.decision instanceof RegExp ? e.decision.test(r.decision) : r.decision === e.decision)) f.push(`decisión ${r.decision} ≠ ${e.decision}`);
  if (e.intencion && r.intencion?.intencion !== e.intencion) f.push(`intención ${r.intencion?.intencion} ≠ ${e.intencion}`);
  if (e.moto && r.estado?.moto?.modelo !== e.moto) f.push(`moto ${r.estado?.moto?.modelo} ≠ ${e.moto}`);
  if (e.cc && String(r.estado?.moto?.cc) !== e.cc) f.push(`cc ${r.estado?.moto?.cc} ≠ ${e.cc}`);
  if (e.items && (r.interpretacion?.productos?.length ?? 0) !== e.items) f.push(`piezas ${r.interpretacion?.productos?.length} ≠ ${e.items}`);
  if ((e.noPreguntaMoto || e.noPreguntaMotoGenerica) && /de qu[eé] moto es|para qu[eé] moto/i.test(texto)) f.push('preguntó la moto sin necesidad');
  if (e.sinBuscar && (r.rendimiento?.consultas || 0) > 0) f.push(`buscó en el inventario (${r.rendimiento.consultas})`);
  if (e.sinPrecio && /RD\$/.test(texto)) f.push('dio un precio');
  if (e.sinReserva && /(?<!no )(?:queda|qued[oó]) (?:apartad|reservad|separad)|te lo (?:separo|aparto|reservo|guardo)/i.test(texto)) f.push('prometió reserva');
  if (e.texto && !e.texto.test(texto)) f.push('texto sin ' + e.texto);
  if (e.motivo && !e.motivo.test(r.motivo || '')) f.push(`motivo «${r.motivo}» sin ${e.motivo}`);
  for (const [n, est] of Object.entries(e.estados || {})) { const l = porNombre(n); if (!l) f.push(`falta la línea «${n}»`); else if (l.estado !== est) f.push(`«${n}» ${l.estado} ≠ ${est}`); }
  for (const [n, cod] of Object.entries(e.codigos || {})) { const l = porNombre(n); if (!l) f.push(`falta la línea «${n}»`); else if (l.codigo !== cod) f.push(`«${n}» código ${l.codigo} ≠ ${cod}`); }
  for (const cod of e.excluyeCodigos || []) if (lineas.some((l) => l.codigo === cod && l.en_provisional)) f.push(`cotizó ${cod}, que no corresponde`);
  if (e.provisional !== undefined && r.cotizacion?.subtotal_provisional !== e.provisional) f.push(`provisional ${r.cotizacion?.subtotal_provisional} ≠ ${e.provisional}`);
  if (e.confirmado !== undefined && r.cotizacion?.subtotal_confirmado !== e.confirmado) f.push(`confirmado ${r.cotizacion?.subtotal_confirmado} ≠ ${e.confirmado}`);
  for (const m of e.menciona || []) if (!texto.includes(m)) f.push('el texto no dice ' + m);
  if (e.cambioMoto && !r.interpretacion?.moto_cambio) f.push('no detectó el cambio de moto');
  if (e.otrasMotos !== undefined) { const n = r.estado.items.filter((x) => x.estado !== 'eliminado' && x.moto_id !== r.estado.moto?.id).length; if (n !== e.otrasMotos) f.push(`piezas de otras motos ${n} ≠ ${e.otrasMotos}`); }
  if (e.quitado && !r.estado.items.some((x) => x.estado === 'eliminado' && x.nombre === e.quitado)) f.push('no quitó ' + e.quitado);
  if (e.sinItem && lineas.some((l) => l.nombre === e.sinItem)) f.push('siguió cotizando ' + e.sinItem);
  if (e.normaliza && !(r.normalizacion || []).some((n) => e.normaliza.test(n.a)) && !r.estado.items.some((x) => x.posible && e.normaliza.test(x.posible))) f.push('no anotó la normalización ' + e.normaliza);
  // Invariantes comerciales de TODOS los casos.
  for (const l of lineas) {
    if (l.en_provisional && !(l.evidencia?.existencia > 0)) f.push(`total con ${l.nombre} sin existencia`);
    if (l.estado === 'agotado' && l.importe) f.push(`importe en agotado ${l.nombre}`);
  }
  if (r.supervisor && r.texto && !r.supervisor.autorizada) f.push('texto sin autorización del supervisor');
  return f;
}

export { CASOS };
