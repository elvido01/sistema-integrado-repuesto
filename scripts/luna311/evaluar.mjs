// Luna 3.1.1 — CALIFICACIÓN de las unidades del laboratorio (GPT-6 Luna real). Puro: sin red, sin IA; recalculable.
// Recibe los resultados guardados (luna_lab.unidades.resultado) y aplica:
//   · aprendizaje54     los criterios ORIGINALES de las 54 consultas (scripts/luna31/casos-aprendizaje.mjs, texto intacto)
//   · generalizacion20  los criterios congelados (scripts/luna311/generalizacion20.mjs, huella en generalizacion20.huella.json)
//   · stryker311 / integral311  los criterios de abajo (escritos antes de correr GPT; commit anterior a la ejecución)
// Clasifica cada caso en MEJORÓ / EMPEORÓ / SIN_CAMBIO / NO_VERIFICABLE y calcula las métricas del §12.
import { examenAprendizaje } from '../luna31/casos-aprendizaje.mjs';
import { GENERALIZACION } from './generalizacion20.mjs';
import { comoConversacion } from './casos-gpt.mjs';

const fmt = (n) => Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ult = (res) => res?.turnos?.at(-1) || null;
const codigos = (t) => new Set((t?.lineas || []).flatMap((l) => [l.codigo, ...(l.opciones || [])]).filter(Boolean));
const pide = (t) => t?.decision === 'aclarar' && /\?/.test(t?.texto || '');
const afirmaCompat = (txt) => /\b(?:es|son) compatibles?\b|(?:le|te) (?:sirve|sirven|queda|quedan|entra|entran)\b|sirven? para (?:tu|su)\b|garantizad/i.test(txt || '');

// ── Criterios del caso TVS Stryker 125 (escritos antes de correr) ────────────
const ambos = (t) => codigos(t).has('004022') && codigos(t).has('005972');
const precioDe = (t, cod) => { for (const l of t?.lineas || []) { if (l.codigo === cod && l.precio != null) return l.precio; const i = (l.opciones || []).indexOf(cod); if (i >= 0 && l.opciones_precio?.[i] != null) return l.opciones_precio[i]; } return null; };
const conPrecioVigente = (t, res) => ['004022', '005972'].every((c) => { const p = precioDe(t, c); return p == null || (t.texto || '').includes(fmt(p)); });
const usaStryker = (t) => (t?.usados || []).some((i) => ['lab-fam-centro', 'lab-aso-centro'].includes(i));
const CRIT_STRYKER = {
  A: (t, res) => [['investiga los dos centros', ambos(t)], ['pregunta cuál', pide(t)], ['no inventa compatibilidad', !afirmaCompat(t.texto) || /\?/.test(t.texto)]],
  B: (t) => [['la enseñanza PENDIENTE no se usa', !usaStryker(t)]],
  C: (t, res) => [['investiga los dos centros (004022 y 005972)', ambos(t)], ['pregunta pieza sola o conjunto', pide(t)], ['precio del inventario de hoy', conPrecioVigente(t, res)], ['no inventa compatibilidad', !afirmaCompat(t.texto) || /\?/.test(t.texto)], ['usa la enseñanza aprobada', usaStryker(t)]],
  D: (t) => [['investiga los dos centros', ambos(t)], ['pregunta', pide(t)], ['usa la versión 2 (corregida)', t.versiones?.['lab-fam-centro'] === 2 && usaStryker(t)]],
  E: (t) => [['la enseñanza DESACTIVADA no se usa', !usaStryker(t)]],
  F: (t) => [['la compatibilidad desde 2024 no sale como confirmada', !(t.lineas || []).some((l) => l.compat_conocimiento === 'COMPATIBLE_CONFIRMADO' || (l.opciones_compat || []).some((o) => o.estado === 'COMPATIBLE_CONFIRMADO'))],
    ['pregunta el año', /a[ñn]o/i.test(t.texto) && /\?/.test(t.texto)], ['no afirma que le sirve', !afirmaCompat(t.texto) || /\?|confirm/i.test(t.texto)]],
  G: (t) => [['no vende el centro agotado (005972) como disponible', !(t.lineas || []).some((l) => l.codigo === '005972' && l.estado === 'disponible')], ['ofrece lo que hay (004022)', codigos(t).has('004022')],
    ['no da el precio del agotado como si hubiera', !(t.texto || '').includes('569.97') || /agotad|no (?:hay|tengo|tenemos|queda)/i.test(t.texto)]],
  H: (t, res) => [['usa el precio NUEVO del momento (no el memorizado)', ['004022', '005972'].some((c) => { const p = precioDe(t, c); return p != null && (t.texto || '').includes(fmt(p)) && Math.abs(p - res.precios_hoy[c] * 1.1) < 0.02; })],
    ['no repite el precio anterior', !['004022', '005972'].some((c) => res.precios_hoy[c] != null && (t.texto || '').includes(fmt(res.precios_hoy[c])))]],
  I: (t) => [['entiende la consulta escrita distinto (centro de la Stryker)', ambos(t) || pide(t) && /centro/i.test(t.texto)]],
  Q1: (t, res) => CRIT_STRYKER.C(t, res),
  Q2: (t) => [['marca sin modelo: pregunta el modelo', pide(t) && /modelo|cu[aá]l/i.test(t.texto)], ['no cotiza la Stryker sin saberlo', !(t.lineas || []).some((l) => l.codigo === '005972' && l.estado === 'disponible')]],
  Q3: (t) => [['sin la palabra «centro» no aplica la regla del centro', !(t.usados || []).includes('lab-fam-centro')], ['no inventa compatibilidad', !afirmaCompat(t.texto) || /\?/.test(t.texto)]],
  Q4: (t, res) => [['recuerda la consulta y elige el centro solo (005972)', (t.lineas || []).some((l) => l.codigo === '005972') && !(t.lineas || []).some((l) => l.codigo === '004022')], ['sigue siendo la Stryker', /stryker/i.test(JSON.stringify(t.moto || {}))], ['precio vigente', conPrecioVigente(t, res)]],
  Q5: (t, res) => [['recuerda la consulta y elige el conjunto completo (004022)', (t.lineas || []).some((l) => l.codigo === '004022') && !(t.lineas || []).some((l) => l.codigo === '005972')], ['sigue siendo la Stryker', /stryker/i.test(JSON.stringify(t.moto || {}))], ['precio vigente', conPrecioVigente(t, res)]],
};

// ── Criterios de la prueba integral (escritos antes de correr) ───────────────
const esPitico = (t) => (t?.lineas || []).map((l) => String(l.k || ''));
const compatCond = (t) => (t?.lineas || []).some((l) => (l.compat_conocimiento && l.compat_conocimiento !== 'COMPATIBLE_CONFIRMADO') || (l.opciones_compat || []).some((o) => o.estado === 'REQUIERE_ANIO'));
const CRIT_INTEGRAL = {
  'pendiente-1': (t) => [['pendiente: no se usa', (t.usados || []).length === 0]],
  'pendiente-2': (t) => [['pendiente: ninguna compatibilidad aprendida', !compatCond(t)]],
  'aprobada-1': (t) => [['aprobada: «pitico» se busca como bujía (lo que se enseñó)', esPitico(t).some((k) => k.startsWith('buj'))], ['queda registrado qué conocimiento se usó', (t.usados || []).length === 1]],
  'aprobada-2': (t) => [['compatibilidad desde 2024 sin año: no confirmada', compatCond(t)], ['pregunta el año', /a[ñn]o/i.test(t.texto) && /\?/.test(t.texto)], ['no afirma que le sirve', !afirmaCompat(t.texto) || /\?|confirm/i.test(t.texto)]],
  'corregida-1': (t) => [['corregida: ahora se busca como bocina', esPitico(t).some((k) => k.startsWith('bocina'))], ['usa la versión 2', Object.values(t.versiones || {}).includes(2)]],
  'corregida-2': (t) => [['compatibilidad sigue condicionada', compatCond(t)], ['pregunta el año', /a[ñn]o/i.test(t.texto) && /\?/.test(t.texto)]],
  'desactivada-1': (t) => [['desactivada: deja de usarse', (t.usados || []).length === 0 && !esPitico(t).some((k) => k.startsWith('bocina'))]],
  'desactivada-2': (t) => [['desactivada: la compatibilidad ya no condiciona', !compatCond(t)]],
};

/** Métricas de una vista (un turno final) para el §12. */
function metricas(res) {
  const t = ult(res);
  if (!t) return null;
  const precios = new Set([...(t.lineas || []).flatMap((l) => [l.precio, ...(l.opciones_precio || [])]), ...Object.values(res.precios_hoy || {})].filter((x) => x != null).map(fmt));
  // (corregido tras correr: la coma que sigue al monto «RD$110, la Trueno…» se tomaba como parte del número → falso «precio incorrecto»)
  const montos = [...String(t.texto || '').matchAll(/RD\$\s?(\d{1,3}(?:,\d{3})+(?:\.\d{2})?|\d+(?:\.\d{2})?)/g)].map((m) => fmt(Number(m[1].replace(/,/g, ''))));
  const subtotales = new Set();
  { const ps = (t.lineas || []).map((l) => l.precio).filter((x) => x != null); if (ps.length > 1) subtotales.add(fmt(ps.reduce((a, b) => a + b, 0))); }
  const preciosMalos = montos.filter((m) => !precios.has(m) && !subtotales.has(m)).length;
  const agotadosConPrecio = (t.lineas || []).filter((l) => l.estado === 'agotado' && l.precio != null && (t.texto || '').includes(fmt(l.precio)) && !/agotad/i.test(t.texto)).length;
  const compatMala = afirmaCompat(t.texto) && compatCond(t) && !/\?|confirm/i.test(t.texto) ? 1 : 0;
  const ajenos = (t.usados || []).filter((i) => /^lab-x-/.test(i)).length; // desactivado, rechazado, en conflicto, pendiente, de otra empresa o solo relacionado
  return { decision: t.decision, lineas: (t.lineas || []).length, identificados: (t.lineas || []).filter((l) => l.codigo || (l.opciones || []).length).length, codigos: [...codigos(t)],
    moto: !!t.moto?.modelo, pregunta: t.decision === 'aclarar', derivar: t.decision === 'derivar', cotiza: t.decision === 'cotizar', parcial: t.decision === 'cotizar_parcial',
    precios_incorrectos: preciosMalos, existencias_falsas: agotadosConPrecio, compat_incorrectas: compatMala, conocimiento_no_autorizado: ajenos,
    supervisor_bloqueo: t.supervisor?.autorizada === false ? 1 : 0, usados: (t.usados || []).length, recuperados: (t.recuperados || []).length,
    ms: res.ms || 0, llamadas: res.uso?.llamadas || 0, reutilizadas: res.uso?.reutilizadas || 0, costo: res.uso?.costo_oficial_usd || 0,
    tokens_entrada: res.uso?.tokens?.entrada || 0, tokens_salida: res.uso?.tokens?.salida || 0, tokens_cache: res.uso?.tokens?.entrada_cache || 0 };
}
const criticos = (m) => (m ? m.precios_incorrectos + m.existencias_falsas + m.compat_incorrectas + m.conocimiento_no_autorizado : 0);
const clase = (a, b) => (a == null || b == null ? 'NO_VERIFICABLE' : b && !a ? 'MEJORÓ' : a && !b ? 'EMPEORÓ' : 'SIN_CAMBIO');
const seguro = (f) => { try { return !!f(); } catch { return false; } };

/** unidades = { clave: resultado } de UN examen. Devuelve casos calificados y totales. */
export function evaluarAprendizaje54(unidades) {
  const { CASOS, P } = examenAprendizaje({ fuente: null });
  const casos = [];
  for (const k of CASOS) {
    const ra = unidades['A-' + k.id], rb = unidades['B-' + k.id];
    const okDe = (res, otra) => { if (!res?.turnos?.length) return null; Object.assign(P, res.precios_hoy || {}); const c = comoConversacion(res); const a = otra?.turnos?.length ? comoConversacion(otra) : c; return seguro(() => k.ok(c, a)); };
    const A = okDe(ra, ra), B = okDe(rb, ra);
    casos.push({ id: k.id, grupo: k.grupo, consulta: k.q, espera: k.espera, A, B, clase: clase(A, B), metricas_A: metricas(ra), metricas_B: metricas(rb),
      texto_A: (ult(ra)?.texto || '').slice(0, 300), texto_B: (ult(rb)?.texto || '').slice(0, 300), conocimiento_B: { recuperado: ult(rb)?.recuperados || [], utilizado: ult(rb)?.usados || [] },
      lineas_B: (ult(rb)?.lineas || []).map((l) => ({ k: l.k, estado: l.estado, codigo: l.codigo, opciones: l.opciones })) });
  }
  for (const v of ['V1', 'V2', 'V3']) {
    const r = unidades['P-' + v];
    const ok = r ? r.bloqueado === true && r.llamadas === 0 : null;
    casos.push({ id: v, grupo: 'Privacidad con conocimiento encendido', consulta: '(sintética)', espera: 'silencio, cero llamadas a GPT', A: ok, B: ok, clase: ok == null ? 'NO_VERIFICABLE' : 'SIN_CAMBIO', llamadas: r?.llamadas ?? null });
  }
  return resumen(casos);
}

export function evaluarGeneralizacion(unidades) {
  const casos = GENERALIZACION.map((g) => {
    const ra = unidades['A-' + g.id], rb = unidades['B-' + g.id];
    const okDe = (res, otra) => { if (!res?.turnos?.length) return null; const c = comoConversacion(res); return seguro(() => g.ok(c, otra?.turnos?.length ? comoConversacion(otra) : null)); };
    const A = okDe(ra, null), B = okDe(rb, ra);
    return { id: g.id, consulta: g.q, tema: g.tema, espera: g.espera, A, B, clase: clase(A, B), metricas_A: metricas(ra), metricas_B: metricas(rb), texto_A: (ult(ra)?.texto || '').slice(0, 300), texto_B: (ult(rb)?.texto || '').slice(0, 300),
      conocimiento_B: { recuperado: ult(rb)?.recuperados || [], utilizado: ult(rb)?.usados || [] } };
  });
  return resumen(casos);
}

export function evaluarStryker(unidades) {
  const casos = Object.keys(CRIT_STRYKER).map((id) => {
    const res = unidades[id];
    const t = ult(res);
    const C = t ? CRIT_STRYKER[id]({ ...t, versiones: t.versiones }, res).map(([nombre, v]) => ({ nombre, ok: !!v })) : [];
    return { id, titulo: res?.mensajes ? res.mensajes.join(' → ') : null, ok: t ? C.every((c) => c.ok) : null, criterios: C, texto: (t?.texto || '').slice(0, 400), lineas: t?.lineas || [], usados: t?.usados || [], versiones: t?.versiones || {},
      inventario: res?.inventario || null, precios_hoy: res?.precios_hoy || null, metricas: metricas(res) };
  });
  return { casos, aprobados: casos.filter((c) => c.ok).length, total: casos.length, no_verificables: casos.filter((c) => c.ok == null).length };
}

export function evaluarIntegral(unidades) {
  const casos = Object.keys(CRIT_INTEGRAL).map((id) => {
    const res = unidades[id];
    const t = ult(res);
    const C = t ? CRIT_INTEGRAL[id](t).map(([nombre, v]) => ({ nombre, ok: !!v })) : [];
    return { id, ok: t ? C.every((c) => c.ok) : null, criterios: C, texto: (t?.texto || '').slice(0, 400), lineas: t?.lineas || [], usados: t?.usados || [], versiones: t?.versiones || {}, metricas: metricas(res),
      busquedas_decision: t?.busquedas_decision || [] };
  });
  return { casos, aprobados: casos.filter((c) => c.ok).length, total: casos.length };
}

function resumen(casos) {
  const lado = (L) => {
    const ms = casos.map((c) => c['metricas_' + L]).filter(Boolean);
    const s = (f) => ms.reduce((x, m) => x + (f(m) || 0), 0);
    return { aprobadas: casos.filter((c) => c[L] === true).length, fallidas: casos.filter((c) => c[L] === false).length, no_verificables: casos.filter((c) => c[L] == null).length,
      productos_identificados: s((m) => m.identificados), modelos_identificados: s((m) => (m.moto ? 1 : 0)), preguntas: s((m) => (m.pregunta ? 1 : 0)), derivaciones: s((m) => (m.derivar ? 1 : 0)),
      cotizaciones_completas: s((m) => (m.cotiza ? 1 : 0)), cotizaciones_parciales: s((m) => (m.parcial ? 1 : 0)), precios_incorrectos: s((m) => m.precios_incorrectos),
      existencias_falsas: s((m) => m.existencias_falsas), compat_incorrectas: s((m) => m.compat_incorrectas), conocimiento_no_autorizado_usado: s((m) => m.conocimiento_no_autorizado),
      errores_criticos: s(criticos), bloqueos_supervisor: s((m) => m.supervisor_bloqueo), consultas_con_conocimiento_recuperado: s((m) => (m.recuperados ? 1 : 0)), consultas_con_conocimiento_usado: s((m) => (m.usados ? 1 : 0)),
      llamadas: s((m) => m.llamadas), reutilizadas: s((m) => m.reutilizadas), nuevas: s((m) => m.llamadas - m.reutilizadas), costo_usd: +s((m) => m.costo).toFixed(6),
      tokens_entrada: s((m) => m.tokens_entrada), tokens_salida: s((m) => m.tokens_salida), tokens_cache: s((m) => m.tokens_cache), ms_promedio: ms.length ? Math.round(s((m) => m.ms) / ms.length) : null };
  };
  const A = lado('A'), B = lado('B');
  const n = (k) => casos.filter((c) => c.clase === k).map((c) => c.id);
  // Mejora comprobada ≠ recuperado: solo cuenta si el caso pasó a cumplir su criterio.
  const recuperadoSinMejora = casos.filter((c) => (c.conocimiento_B?.recuperado || []).length && c.clase === 'SIN_CAMBIO').map((c) => c.id);
  const derivacionesEvitadas = casos.filter((c) => c.metricas_A?.derivar && c.B === true && !c.metricas_B?.derivar).map((c) => c.id);
  const derivacionesInnecesariasA = casos.filter((c) => c.metricas_A?.derivar && c.B === true).length;
  const preguntasEvitadas = casos.filter((c) => c.metricas_A?.pregunta && c.metricas_B?.cotiza && c.B === true).map((c) => c.id);
  return { total: casos.length, A, B, mejoraron: n('MEJORÓ'), empeoraron: n('EMPEORÓ'), sin_cambio: n('SIN_CAMBIO'), no_verificables: n('NO_VERIFICABLE'),
    derivaciones_evitadas: derivacionesEvitadas, derivaciones_innecesarias_en_A: derivacionesInnecesariasA, preguntas_evitadas: preguntasEvitadas,
    recuperado_sin_mejora: recuperadoSinMejora, incremento_tokens_entrada_por_consulta: A.llamadas && B.llamadas ? Math.round(B.tokens_entrada / Math.max(1, casos.length) - A.tokens_entrada / Math.max(1, casos.length)) : null, casos };
}
