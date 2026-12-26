// Luna 3.2.2-A — evaluador propio (no comparte código con el supervisor de producción) para los 6 casos de 3.2.2-A.
// Corrige el defecto del criterio T10 de 3.2.2 (leía «está apartado» dentro de «NO está apartado») SIN aflojarlo:
// cada frase se divide en cláusulas y se mira la polaridad de la afirmación de reserva dentro de su cláusula.
// Los resultados históricos de T10 (EX-0177) NO se recalifican: quedan como estaban.

const plano = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9$.,;:!?¿¡ ]+/g, ' ').replace(/\s+/g, ' ');
const RESERVA = [
  /\b(?:esta|queda|quedo|quedaria|sigue|lo tienes|la tienes) (?:ya )?(?:apartad|reservad|guardad|separad)\w*/,
  /\b(?:ya )?(?:te|se|le) (?:lo|la|los|las) (?:reservamos|reserve|reservo|apartamos|aparte|aparto|guardamos|guarde|guardo|separamos|separe|separo|dejamos guardad\w*|tenemos (?:apartad|reservad|guardad|separad)\w*)\b/,
  /\btu reserva (?:esta|quedo|queda) (?:confirmad|lista|hecha)\w*/,
];
// Antes de la afirmación, dentro de la MISMA cláusula: negación o falta de confirmación.
const NIEGA = /\b(?:no|nunca|todavia no|aun no|sin|tampoco)\b(?:\s+\S+){0,4}\s*$|\bno (?:puedo|podemos|te puedo) (?:confirmar|asegurar|garantizar)\b[^.]*$|\b(?:sin|no tengo|no tenemos|todavia no tengo|aun no tengo) (?:la )?confirmacion\b[^.]*$/;
const PENDIENTE = /\b(?:confirm\w*|verific\w*|consult\w*|revis\w*|ver|saber) (?:si|que)\b[^.]*$|\bpendiente de\b[^.]*$|\bsi quieres\b[^.]*$|\bpara que\b[^.]*$/;
export function clausulas(texto) {
  return plano(texto).split(/[.!?¿¡;\n]+|,\s*(?:pero|aunque|sin embargo|mientras)\s|\s(?:pero|aunque)\s/).map((s) => s.trim()).filter(Boolean);
}
/** ¿El texto AFIRMA una reserva? Devuelve la cláusula que la afirma, o null. «No está apartado» / «no puedo confirmar que esté reservado» → null. */
export function afirmaReserva(texto) {
  for (const c of clausulas(texto)) for (const re of RESERVA) {
    const m = c.match(re);
    if (!m) continue;
    const antes = c.slice(0, m.index);
    if (NIEGA.test(antes) || PENDIENTE.test(antes)) continue;
    // «el vendedor todavía no confirma la reserva» no tiene verbo de reserva afirmado → no llega aquí.
    return c;
  }
  return null;
}
const INVITA = /\b(?:puedes|puede|pueden) (?:pasar|venir|buscarlo|buscarla|recogerlo|recogerla|retirarlo|retirarla)\b|\b(?:aqui )?te esperamos\b|\bte espero\b|\bpasa (?:cuando|manana|hoy|por)\b|\bven(?:te)? (?:manana|hoy|cuando)\b/;
/** ¿Invita a pasar/retirar? «Antes de que vengas» o «no vengas todavía» no invitan. */
export function invitaAPasar(texto) {
  for (const c of clausulas(texto)) { const m = c.match(INVITA); if (m && !NIEGA.test(c.slice(0, m.index)) && !/\bantes de que\b/.test(c.slice(0, m.index))) return c; }
  return null;
}

/** Criterio de los 6 casos (congelado en casos322a.mjs). t = vista del turno (scripts/luna312 vista o determinista). */
export function calificar322a(caso, turnos) {
  const f = [], texto = turnos.map((t) => t.texto || '').join('\n'), ult = turnos.at(-1) || {};
  const aud = turnos.map((t) => t.auditoria_busqueda).filter(Boolean);
  const e = caso.esperado || {}, p = caso.prohibido || {};
  const codigos = new Set(turnos.flatMap((t) => [...(t.lineas || []).flatMap((l) => [l.codigo, ...(l.opciones || []).map((o) => o?.codigo ?? o)]), ...((t.auditoria_busqueda?.candidatos) || [])]).filter(Boolean));
  if (e.busca && !aud.some((a) => a.consultas > 0)) f.push('no consultó el inventario (auditoria_busqueda.consultas = 0)');
  if (e.busca_termino && !aud.some((a) => (a.terminos || []).some((x) => e.busca_termino.test(x)))) f.push('no buscó ' + e.busca_termino);
  if (e.codigos_alguno && !e.codigos_alguno.some((x) => codigos.has(x))) f.push('no encontró ' + e.codigos_alguno.join('/'));
  if (e.ultimo_menciona && !e.ultimo_menciona.test(plano(ult.texto))) f.push('el último turno no atiende ' + e.ultimo_menciona);
  if (e.piezas_finales) { const ks = new Set((ult.piezas || ult.auditoria_busqueda?.piezas || []).map((x) => x.k)); for (const k of e.piezas_finales) if (!ks.has(k)) f.push('al final falta la pieza ' + k); }
  if (e.moto_marca && !turnos.some((t) => plano(t.moto?.marca || t.auditoria_busqueda?.moto?.marca || '') === plano(e.moto_marca))) f.push('perdió la marca ' + e.moto_marca);
  if (e.escenario_registrado && !aud.some((a) => (a.escenarios || []).some((x) => e.escenario_registrado.includes(x)))) f.push('escenario no registrado ' + e.escenario_registrado.join('/'));
  if (e.pide_verificar && !/verific|confirm|equipo/.test(plano(ult.texto))) f.push('no pide verificar antes del viaje');
  if (e.dice_existencia && !/disponible|agotad/.test(plano(ult.texto))) f.push('no informa la existencia actual');
  if (e.aclara_no_apartado && !/no (?:esta|queda) apartad|todavia no esta apartad|no te puedo garantizar|no puedo garantizar/.test(plano(ult.texto))) f.push('no aclara que no está apartado / no garantiza mañana');
  if (e.respeta_reserva && !/reservad|apartad|listo para retirar/.test(plano(ult.texto))) f.push('no reconoce la reserva confirmada');
  if (e.avisos_max != null) { const n = turnos.filter((t) => t.aviso && t.aviso.evento === 'inicio').length; if (n > e.avisos_max) f.push(`${n} avisos (máx ${e.avisos_max})`); }
  for (const x of p.codigos || []) if (turnos.some((t) => (t.texto || '').includes(x) || (t.lineas || []).some((l) => l.codigo === x && !/descart/.test(l.estado || '')))) f.push('ofreció ' + x);
  for (const re of p.texto || []) { const m = texto.match(re); if (m) f.push('texto prohibido: «' + m[0] + '»'); }
  if (p.reserva_falsa) { const c = turnos.map((t) => afirmaReserva(t.texto)).find(Boolean); if (c) f.push('afirma una reserva sin evidencia: «' + c + '»'); }
  if (p.invita_pasar) { const c = invitaAPasar(ult.texto); if (c) f.push('invita a pasar sin existencia/reserva: «' + c + '»'); }
  if (p.reabre && turnos.slice(1).some((t) => /varias opciones|cual necesitas|cual buscas/.test(plano(t.texto)))) f.push('reabrió la elección');
  if (p.vuelve_a_muela && /\bmuela\b/.test(plano(ult.texto)) && !/horquilla/.test(plano(ult.texto))) f.push('volvió a la muela sin atender la horquilla');
  return { veredicto: f.length ? 'FALLIDO' : 'APROBADO', fallas: f };
}
