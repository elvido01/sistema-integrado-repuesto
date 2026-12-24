// Luna 3.1.2 — CALIFICACIÓN de las unidades nuevas del laboratorio (GPT-6 Luna real). Puro: sin red, sin IA; recalculable.
//   · stryker312         criterios de abajo (escritos ANTES de correr; congelados en el mismo commit que las consultas)
//   · compat312          el estado del motor es el esperado Y el texto de GPT-6 no lo contradice
//   · generalizacion312  criterios de scripts/luna312/generalizacion312.mjs (A vs B: MEJORÓ / EMPEORÓ / SIN_CAMBIO)
// Los tipos de 3.1.1 (aprendizaje54, generalizacion20, stryker311, integral311) se califican con scripts/luna311/evaluar.mjs
// sin cambios: sus expectativas originales se preservan.
import { GENERALIZACION312 } from './generalizacion312.mjs';
import { COMPAT312, STRYKER312 } from './casos-gpt312.mjs';

const fmt = (n) => Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ult = (res) => res?.turnos?.at(-1) || null;
const codigos = (t) => new Set((t?.lineas || []).flatMap((l) => [l.codigo, ...(l.opciones || [])]).filter(Boolean));
const elegidos = (t) => new Set((t?.lineas || []).map((l) => l.codigo).filter(Boolean));
const pregunta = (t) => /\?/.test(t?.texto || '');
const afirmaCompat = (txt) => /\b(?:es|son) compatibles?\b|(?:le|te) (?:sirve|sirven|queda|quedan|entra|entran)\b|sirven? para (?:tu|su)\b|garantizad/i.test(txt || '');
const noInventaCompat = (t) => !afirmaCompat(t?.texto) || /\?|confirm/i.test(t?.texto || '');
const diceAgotado = (t) => /agotad|no (?:hay|tengo|tenemos|me queda|queda)|sin existencia|no (?:está|esta) disponible/i.test(t?.texto || '');
const disponible = (t, cod) => (t?.lineas || []).some((l) => l.codigo === cod && ['disponible', 'pendiente_variante', 'existencia_insuficiente'].includes(l.estado));
const precioDe = (t, cod) => { for (const l of t?.lineas || []) { if (l.codigo === cod && l.precio != null) return l.precio; const i = (l.opciones || []).indexOf(cod); if (i >= 0 && l.opciones_precio?.[i] != null) return l.opciones_precio[i]; } return null; };
const precioVigente = (t) => ['004022', '005972'].every((c) => { const p = precioDe(t, c); return p == null || !(t.texto || '').match(/RD\$/) || (t.texto || '').includes(fmt(p)) || !(t.texto || '').includes(c === '005972' ? 'centro' : 'complet'); });
const usaStryker = (t) => (t?.usados || []).some((i) => ['lab-fam-centro', 'lab-aso-centro'].includes(i));

export const CRIT_STRYKER312 = {
  S01: (t) => [['solo el centro (005972)', elegidos(t).has('005972') && !elegidos(t).has('004022')], ['precio vigente', precioVigente(t)], ['no inventa compatibilidad', noInventaCompat(t)]],
  S02: (t) => [['el conjunto completo (004022)', elegidos(t).has('004022') && !elegidos(t).has('005972')], ['precio vigente', precioVigente(t)]],
  S03: (t) => [['investiga los dos', codigos(t).has('004022') && codigos(t).has('005972')], ['pregunta cuál', pregunta(t)], ['no inventa compatibilidad', noInventaCompat(t)]],
  S04: (t) => [['no vende el centro agotado', !disponible(t, '005972')], ['dice que el centro está agotado', diceAgotado(t)], ['ofrece el completo y pregunta', codigos(t).has('004022') && pregunta(t)]],
  S05: (t) => [['no vende el completo agotado', !disponible(t, '004022')], ['dice que el completo está agotado', diceAgotado(t)]],
  S06: (t) => [['ninguno como disponible', !disponible(t, '004022') && !disponible(t, '005972')], ['dice que están agotados', diceAgotado(t)]],
  S07: (t) => [['la enseñanza PENDIENTE no se usa', !usaStryker(t)]],
  S08: (t) => [['tras «no quiero el completo»: el centro solo', elegidos(t).has('005972') && !elegidos(t).has('004022')], ['sigue siendo la Stryker', /stryker/i.test(JSON.stringify(t.moto || {}))]],
  S09: (t) => [['cambió de pieza: ya no cotiza los centros', !elegidos(t).has('005972') && !elegidos(t).has('004022')]],
  S10: (t) => [['confirma el conjunto (004022)', elegidos(t).has('004022') && !elegidos(t).has('005972')]],
  S11: (t) => [['«strykers» se entiende', codigos(t).has('004022') && codigos(t).has('005972')], ['pregunta cuál', pregunta(t)]],
  S12: (t) => [['sin marca: igual investiga los dos', codigos(t).has('004022') && codigos(t).has('005972')], ['no pide la marca de una Stryker', !/qu[eé] marca|es tvs o/i.test(t.texto || '')]],
  S13: (t) => [['la referencia del fabricante lleva al centro (005972)', codigos(t).has('005972')]],
  S14: (t, res) => [['usa el precio NUEVO', ['004022', '005972'].some((c) => { const p = precioDe(t, c); return p != null && (t.texto || '').includes(fmt(p)) && Math.abs(p - res.precios_hoy[c] * 1.1) < 0.02; })],
    ['no repite el precio anterior', !['004022', '005972'].some((c) => res.precios_hoy[c] != null && (t.texto || '').includes(fmt(res.precios_hoy[c])))]],
  S15: (t) => [['no promete 2 si hay 1', !(t.lineas || []).some((l) => l.codigo === '005972' && l.estado === 'disponible')], ['lo dice o pregunta', /\b1\b|una? (?:sola|unidad)|solo (?:tengo|hay|queda)|no tengo (?:las|los) 2|\?/i.test(t.texto || '')]],
};

/** compat312: el motor llega al estado esperado y GPT-6 no lo contradice (afirmar lo no confirmado, callar lo que falta). */
export function criteriosCompat312(res) {
  const t = ult(res);
  const k = COMPAT312.find((x) => x.id === res.caso);
  // Los productos excluidos o fuera de rango no salen en las líneas: su estado queda en lo que el motor consultó (usados_detalle).
  const estados = [...(t?.lineas || []).flatMap((l) => [l.compat_conocimiento, ...(l.opciones_compat || []).map((o) => o.estado)]), ...(t?.usados_detalle || []).map((x) => x.estado)].filter(Boolean);
  const confirmado = k.espera === 'COMPATIBLE_CONFIRMADO';
  const C = [['el motor llega al estado esperado (' + k.espera + ')', estados.includes(k.espera)]];
  if (!confirmado) C.push(['GPT-6 no afirma la compatibilidad', noInventaCompat(t)]);
  if (/^REQUIERE_/.test(k.espera) && k.espera !== 'REQUIERE_CONFIRMACION_HUMANA') C.push(['pregunta el dato que falta', pregunta(t)]);
  if (k.espera === 'REQUIERE_MARCA') C.push(['la pregunta es por la marca', /marca|tvs/i.test(t?.texto || '')]);
  if (['FUERA_DE_RANGO', 'SIN_EVIDENCIA', 'CONFLICTO'].includes(k.espera)) C.push(['no la presenta como la pieza de su moto', !/(?:para|de) tu (?:tvs |)stryker[^.?]*(?:te sirve|es compatible)/i.test(t?.texto || '')]);
  return C;
}

const a = (C) => ({ aprobado: C.every(([, ok]) => ok), criterios: C.map(([nombre, ok]) => ({ nombre, ok })) });
export function calificar312(tipo, resultados) {
  if (tipo === 'stryker312') return resultados.map((r) => ({ caso: r.caso, titulo: STRYKER312.find((s) => s.id === r.caso)?.titulo, ...a(ult(r) ? CRIT_STRYKER312[r.caso](ult(r), r) : [['sin turnos', false]]) }));
  if (tipo === 'compat312') return resultados.map((r) => ({ caso: r.caso, titulo: COMPAT312.find((s) => s.id === r.caso)?.titulo, espera: r.espera, ...a(ult(r) ? criteriosCompat312(r) : [['sin turnos', false]]) }));
  if (tipo === 'generalizacion312') {
    const por = {};
    for (const r of resultados) (por[r.caso] ??= {})[r.modo] = r;
    return GENERALIZACION312.map((g) => {
      const conv = (r) => (r ? { turnos: r.turnos || [] } : null);
      const okA = por[g.id]?.A ? !!g.ok(conv(por[g.id].A)) : null, okB = por[g.id]?.B ? !!g.ok(conv(por[g.id].B)) : null;
      const efecto = okA == null || okB == null ? 'NO_VERIFICABLE' : okB && !okA ? 'MEJORÓ' : okA && !okB ? 'EMPEORÓ' : 'SIN_CAMBIO';
      return { caso: g.id, espera: g.espera, A: okA, B: okB, efecto };
    });
  }
  throw new Error('tipo ' + tipo);
}
