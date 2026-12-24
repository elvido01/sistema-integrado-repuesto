// Luna 3.1.1 — unidades del laboratorio con GPT-6 Luna REAL para medir el conocimiento aprobado (puro: la fuente, el
// proveedor y el transporte los pone el laboratorio). Cada unidad es UNA conversación simulada (nunca un cliente real)
// contra el inventario REAL de Repuestos Morla en solo lectura. La única diferencia entre A y B es el índice de
// conocimiento que recibe el motor: A = ninguno; B = el de prueba (en memoria) o el capturado de la base.
// La unidad NO se califica aquí: guarda la «vista» (líneas, texto, decisión, conocimiento recuperado/usado, precios del
// momento, llamadas, tokens) y el evaluador/auditor la califica después, sin red y sin IA (se puede recalcular).
import { orquestarTurno, estadoInicial2922 } from '../../supabase/functions/_shared/luna2922/orquestador.mjs';
import { indiceConocimiento, huellaConocimiento, VERSION_CONOCIMIENTO } from '../../supabase/functions/_shared/luna31/conocimiento.mjs';
import { clasificarContexto, adjuntoPermitido } from '../../supabase/functions/_shared/luna2925/contexto.mjs';
import { plano } from '../../supabase/functions/_shared/luna29/texto.mjs';
import { VERSION_MOTOR } from '../../supabase/functions/_shared/luna29/motor.mjs';
import { PRUEBA, MORLA, IDENTIDAD_LAB, examenAprendizaje } from '../luna31/casos-aprendizaje.mjs';
import { GENERALIZACION } from './generalizacion20.mjs';
import { CAPTURAS } from './capturas-integral.mjs';

export const VERSION_CASOS_GPT = 'casos-gpt-311.1';
const ahora0 = Date.parse('2026-12-24T10:00:00-04:00');
const clon = (x) => JSON.parse(JSON.stringify(x));
const r2 = (n) => Math.round(Number(n) * 100) / 100;

// ── Variantes del conocimiento de prueba ─────────────────────────────────────
const STRYKER_IDS = ['lab-moto-stryker', 'lab-fam-centro', 'lab-aso-centro', 'lab-c-stryker'];
const conEstado = (estado) => { const p = clon(PRUEBA); for (const f of [...p.conocimientos, ...p.compatibilidades]) if (STRYKER_IDS.includes(f.id)) f.estado = estado; return p; };
export const VARIANTES = {
  ninguno: null,
  aprobado: PRUEBA,
  pendiente: conEstado('pendiente'),
  desactivado: conEstado('desactivada'),
  // Corrección: la versión 1 (aprobada) asociaba solo el completo; la 2 (aprobada después) investiga los dos y pregunta.
  corregido: (() => { const p = clon(PRUEBA); for (const f of p.conocimientos) if (['lab-fam-centro', 'lab-aso-centro'].includes(f.id)) { f.version = 2; f.aprobado_en = '2026-12-24T01:00:00Z'; } return p; })(),
  // Compatibilidad del centro solo DESDE 2024 (el cliente no dice el año).
  por_anio: (() => { const p = clon(PRUEBA); p.compatibilidades = p.compatibilidades.map((c) => (c.id === 'lab-c-stryker' ? { ...c, anio_desde: 2024 } : c));
    p.compatibilidades.push({ ...p.compatibilidades.find((c) => c.id === 'lab-c-stryker'), id: 'lab-c-stryker-completo', codigo: '004022' }); return p; })(),
};
const indice = (filas) => (filas ? indiceConocimiento(filas, { tenant: MORLA, ahora: ahora0 }) : null);

/** Inventario simulado SOLO en memoria del laboratorio (agotado / precio cambiado): nada se escribe en la base. */
export function fuenteModificada(f, { agotar = [], precio = null } = {}) {
  const tocados = new Set();
  const mod = (fila) => {
    if (!fila) return fila;
    const g = { ...fila };
    if (agotar.includes(g.codigo)) g.existencia = 0;
    if (precio && precio.codigos.includes(g.codigo)) { g.precio = r2(Number(g.precio) * precio.factor); tocados.add(g.id); }
    return g;
  };
  return { ...f, buscar: async (p) => ((await f.buscar(p)) || []).map(mod),
    presentaciones: f.presentaciones && (async (ids) => { const m = await f.presentaciones(ids); if (precio) for (const [id, ps] of m || []) if (tocados.has(id)) m.set(id, ps.map((x) => ({ ...x, precio1: r2(Number(x.precio1) * precio.factor) }))); return m; }) };
}

// ── Unidades ─────────────────────────────────────────────────────────────────
const { CASOS } = examenAprendizaje({ fuente: null });
const conversacionales = CASOS.map((k) => k.id);
export const CASOS_PRIVACIDAD = [
  { id: 'V1', caso: 'contacto personal escribe un pedido', texto: '¿Tiene el centro del clutch para una Stryker?', modo: 'personal' },
  { id: 'V2', caso: 'solo atención humana', texto: 'la corona de la CG150', modo: 'solo_humano' },
  { id: 'V3', caso: 'foto de contacto protegido', texto: '', modo: 'personal', foto: true },
];
export const STRYKER311 = [
  { id: 'A', titulo: 'sin conocimiento', variante: 'ninguno', mensajes: ['Necesito el centro de cloche del TVS Stryker 125'] },
  { id: 'B', titulo: 'conocimiento PENDIENTE', variante: 'pendiente', mensajes: ['Necesito el centro de cloche del TVS Stryker 125'] },
  { id: 'C', titulo: 'conocimiento APROBADO', variante: 'aprobado', mensajes: ['Necesito el centro de cloche del TVS Stryker 125'] },
  { id: 'D', titulo: 'conocimiento CORREGIDO (versión 2)', variante: 'corregido', mensajes: ['Necesito el centro de cloche del TVS Stryker 125'] },
  { id: 'E', titulo: 'conocimiento DESACTIVADO', variante: 'desactivado', mensajes: ['Necesito el centro de cloche del TVS Stryker 125'] },
  { id: 'F', titulo: 'compatibilidad desde 2024, año desconocido', variante: 'por_anio', mensajes: ['Necesito el centro de cloche del TVS Stryker 125'] },
  { id: 'G', titulo: 'centro individual AGOTADO (simulado en memoria)', variante: 'aprobado', agotar: ['005972'], mensajes: ['Necesito el centro de cloche del TVS Stryker 125'] },
  { id: 'H', titulo: 'precios cambiados +10 % (simulado en memoria)', variante: 'aprobado', precio: { codigos: ['004022', '005972'], factor: 1.1 }, mensajes: ['Necesito el centro de cloche del TVS Stryker 125'] },
  { id: 'I', titulo: 'otra forma de escribirlo', variante: 'aprobado', mensajes: ['me hace falta el sentro del cloche pa la estraiker'] },
  { id: 'Q1', titulo: 'consulta adicional 1', variante: 'aprobado', mensajes: ['¿Tiene el centro del clutch para una Stryker?'] },
  { id: 'Q2', titulo: 'consulta adicional 2 (marca sin modelo)', variante: 'aprobado', mensajes: ['Busco el centro del embrague de la TVS'] },
  { id: 'Q3', titulo: 'consulta adicional 3 (sin la palabra centro)', variante: 'aprobado', mensajes: ['Necesito el cloche completo de una Strykers 125'] },
  { id: 'Q4', titulo: 'memoria: el centro solamente', variante: 'aprobado', mensajes: ['¿Tiene el centro del clutch para una Stryker?', 'El mecánico me pidió el centro solamente'] },
  { id: 'Q5', titulo: 'memoria: el conjunto completo', variante: 'aprobado', mensajes: ['¿Tiene el centro del clutch para una Stryker?', 'Quiero el conjunto completo'] },
];
export const INTEGRAL = ['pendiente', 'aprobada', 'corregida', 'desactivada'].flatMap((etapa) => [
  { id: `${etapa}-1`, etapa, mensajes: ['tienes el pitico de la CG150'] },
  { id: `${etapa}-2`, etapa, mensajes: ['necesito el centro del clutch de una Stryker 125'] }]);

export const UNIDADES_311 = {
  aprendizaje54: [...conversacionales.flatMap((id) => [`A-${id}`, `B-${id}`]), ...CASOS_PRIVACIDAD.map((v) => `P-${v.id}`)],
  generalizacion20: GENERALIZACION.flatMap((g) => [`A-${g.id}`, `B-${g.id}`]),
  stryker311: STRYKER311.map((s) => s.id),
  integral311: INTEGRAL.map((x) => x.id),
};

/** Qué corre cada clave: mensajes, índice de conocimiento y cambios simulados del inventario. */
export function planDe(tipo, clave) {
  if (tipo === 'aprendizaje54') {
    const [modo, id] = clave.split('-');
    if (modo === 'P') return { privacidad: CASOS_PRIVACIDAD.find((v) => v.id === id) };
    const k = CASOS.find((x) => x.id === id);
    return { modo, id, mensajes: [k.q], conocimiento: modo === 'B' ? indice(PRUEBA) : null, prohibidos: [k.espera] };
  }
  if (tipo === 'generalizacion20') {
    const [modo, id] = clave.split('-');
    const g = GENERALIZACION.find((x) => x.id === id);
    return { modo, id, mensajes: [g.q], conocimiento: modo === 'B' ? indice(PRUEBA) : null, prohibidos: [g.espera] };
  }
  if (tipo === 'stryker311') {
    const s = STRYKER311.find((x) => x.id === clave);
    return { modo: s.variante === 'ninguno' ? 'A' : 'B', id: s.id, mensajes: s.mensajes, conocimiento: indice(VARIANTES[s.variante]), agotar: s.agotar, precio: s.precio };
  }
  if (tipo === 'integral311') {
    const x = INTEGRAL.find((y) => y.id === clave);
    return { modo: 'B', id: x.id, mensajes: x.mensajes, conocimiento: indice(CAPTURAS[x.etapa]), etapa: x.etapa };
  }
  throw new Error('tipo desconocido ' + tipo);
}

/** Contexto que entra en la clave de la caché: empresa, motor y conocimiento (ids + versiones). A nunca reutiliza B. */
export const contextoCache = (plan) => ({ tenant: MORLA, motor: VERSION_MOTOR, conocimiento_version: VERSION_CONOCIMIENTO, casos: VERSION_CASOS_GPT,
  conocimiento: huellaConocimiento(plan.conocimiento), inventario: plan.agotar || plan.precio ? { agotar: plan.agotar || [], precio: plan.precio || null } : 'real' });

/** El modelo no puede recibir ids de examen, la identidad de prueba ni la respuesta esperada. */
export function prohibidosDe(plan) {
  const ix = plan.conocimiento;
  const ids = ix ? [...ix.diccionario.map((d) => d.conocimiento_id), ...ix.familias.map((f) => f.id), ...ix.asociaciones.map((a) => a.id), ...ix.compat.map((c) => c.id)] : [];
  return [...new Set([...ids.map(String), IDENTIDAD_LAB, ...(plan.prohibidos || [])].filter((x) => x && x.length >= 6))];
}

/** Vista que se guarda y se califica después (sin datos personales: todo es sintético). */
function vista(r, ix, mensajes, extra) {
  const lineas = (r.cotizacion?.lineas || []).map((l) => ({ pieza: l.nombre, k: l.k, estado: l.estado, codigo: l.codigo || null, opciones: (l.opciones || []).map((o) => o.codigo),
    precio: l.precio_unitario == null ? null : l.precio_unitario / 100, compat_conocimiento: l.compat_conocimiento || null, item_id: l.item_id,
    opciones_compat: (l.opciones || []).filter((o) => o.compat_conocimiento).map((o) => ({ codigo: o.codigo, estado: o.compat_conocimiento })),
    opciones_precio: (l.opciones || []).map((o) => (Number.isInteger(o.precio?.centavos) ? o.precio.centavos / 100 : null)), existencia: l.evidencia?.existencia ?? null }));
  const dicc = r.conocimiento_diccionario || [];
  const usadosItem = (r.busquedas || []).flatMap((b) => (b.conocimiento || []).map((x) => ({ id: x.id, version: x.version ?? null, tipo: x.tipo || null, estado: x.estado || null })));
  const usados = [...new Set([...usadosItem.map((x) => x.id), ...dicc])];
  // Recuperado = lo que el índice tenía para ESTA consulta (aunque no cambiara nada): expresiones dichas, reglas de la pieza, compatibilidades de los códigos vistos.
  const texto = ' ' + plano(mensajes.join(' ')) + ' ';
  const codigosVistos = new Set(lineas.flatMap((l) => [l.codigo, ...l.opciones]).filter(Boolean));
  const recuperados = ix ? [...new Set([...usados,
    ...ix.diccionario.filter((d) => texto.includes(' ' + d.expresion + ' ')).map((d) => d.conocimiento_id),
    ...ix.compat.filter((c) => codigosVistos.has(c.codigo)).map((c) => c.id)])] : [];
  const versiones = ix ? Object.fromEntries([...ix.diccionario.map((d) => [d.conocimiento_id, d.version]), ...ix.familias.map((f) => [f.id, f.version]), ...ix.asociaciones.map((a) => [a.id, a.version]), ...ix.compat.map((c) => [c.id, c.version])].filter(([i]) => recuperados.includes(i))) : {};
  return { ...extra, decision: r.accion, decision_final: r.decision_final || null, texto: r.texto || '', lineas, moto: r.estado?.motor?.moto ? { texto: r.estado.motor.moto.texto, modelo: r.estado.motor.moto.modelo || null, marca: r.estado.motor.moto.marca || null, anio: r.estado.motor.moto.anio || null } : null,
    usados, usados_detalle: usadosItem, diccionario_aplicado: dicc, recuperados, versiones,
    busquedas: r.busquedas || [],
    busquedas_decision: lineas.map((l) => ({ pieza: l.pieza, estado: l.estado, codigo: l.codigo, opciones: l.opciones.slice(0, 4), precio: l.precio,
      conocimiento: [...new Set([...((r.busquedas || []).find((b) => b.item_id === l.item_id)?.conocimiento || []).map((x) => x.id), ...dicc])].slice(0, 10) })),
    herramientas: (r.herramientas || []).map((h) => ({ nombre: h.herramienta, estado: h.estado })),
    supervisor: r.supervisor ? { autorizada: r.supervisor.propuesta_autorizada ?? null, regeneraciones: r.supervisor.regeneraciones ?? null, rechazadas: r.supervisor.rechazadas ?? null } : null };
}

/**
 * Corre una unidad. { tipo, clave, fuente, metadatos, tienda, proveedorDe(plan) } → { resultado } (veredicto HECHO: se califica después).
 * proveedorDe recibe el plan para poner en la clave de la caché el contexto (empresa, motor, conocimiento) y vigilar lo prohibido.
 */
export async function correrUnidad({ tipo, clave, fuente, metadatos, tienda, proveedorDe }) {
  const plan = planDe(tipo, clave);
  if (plan.privacidad) {
    // Capa de privacidad ANTES de cualquier IA (como crm-agente): si bloquea, cero llamadas a GPT.
    const v = plan.privacidad;
    const bloqueado = v.foto ? adjuntoPermitido({ pre: { existe: true, protegido: true, fuente: 'contacto', modo: v.modo, activo: true }, tipo: 'image' }).permitido === false
      : clasificarContexto({ texto: v.texto, modo: v.modo }).decision === 'silencio';
    return { resultado: { tipo, clave, privacidad: true, caso: v.caso, bloqueado, llamadas: 0, reutilizadas: 0, costo_oficial_usd: 0, tokens: { entrada: 0, salida: 0, cache: 0 } } };
  }
  const precios = {};
  for (const cod of ['004022', '005972']) { const f = ((await fuente.buscar({ termino: cod, limite: 5 })) || []).find((x) => x.codigo === cod); precios[cod] = f ? Number(f.precio) : null; }
  const f = plan.agotar || plan.precio ? fuenteModificada(fuente, { agotar: plan.agotar, precio: plan.precio }) : fuente;
  const p = proveedorDe(plan);
  let estado = estadoInicial2922({ tenant_id: MORLA, conversation_id: `lab311-${tipo}-${clave}`, canal: 'whatsapp' });
  const historial = [], turnos = [];
  const t0 = Date.now();
  let r = null;
  for (const [i, texto] of plan.mensajes.entries()) {
    const msg = { id: `${clave}-${i}`, texto, cuando: ahora0 + i * 60000, tipo: 'text', tenant_id: MORLA };
    const t1 = Date.now();
    r = await orquestarTurno({ mensaje: msg, historial, conversacion: { id: `lab311-${tipo}-${clave}`, tenant_id: MORLA, canal: 'whatsapp' }, estado, ahora: msg.cuando,
      fuentes: { inventario: f, metadatos, sistema: null, tienda, conocimiento: plan.conocimiento }, proveedor: p });
    if (p.errorFatal) break;
    estado = r.estado;
    historial.push({ ...msg, quien: 'cliente' });
    if (r.texto && r.accion !== 'omitir') historial.push({ id: msg.id + '-r', quien: 'luna', cuando: msg.cuando + 20000, texto: r.texto, tipo: 'text' });
    turnos.push(vista(r, plan.conocimiento, plan.mensajes.slice(0, i + 1), { cliente: texto, ms: Date.now() - t1 }));
  }
  return { proveedor: p, resultado: { tipo, clave, modo: plan.modo, caso: plan.id, etapa: plan.etapa || null, mensajes: plan.mensajes, turnos, precios_hoy: precios,
    inventario: plan.agotar || plan.precio ? { simulado_en_memoria: true, agotar: plan.agotar || [], precio: plan.precio || null } : 'real (solo lectura)',
    conocimiento: plan.conocimiento ? { huella: huellaConocimiento(plan.conocimiento), version: plan.conocimiento.version, filas: plan.conocimiento.total, ignoradas: plan.conocimiento.ignorados, motivos: plan.conocimiento.motivos } : null,
    contexto_cache: contextoCache(plan), ms: Date.now() - t0 } };
}

// ── Calificación (sin red): la usan el informe y el auditor ──────────────────
/** Convierte el resultado guardado de una unidad en la forma que esperan los criterios del examen de 3.1. */
export function comoConversacion(res) {
  const u = res.turnos.at(-1) || { decision: null, texto: '', lineas: [], usados: [], diccionario_aplicado: [], busquedas: [] };
  return { turnos: res.turnos.map((t) => ({ decision: t.decision, texto: t.texto, lineas: t.lineas })), estado: { moto: u.moto },
    r: { busquedas: u.busquedas || [], normalizacion: (u.diccionario_aplicado || []).map((id) => ({ aplicado: true, conocimiento_id: id })) },
    usados: u.usados || [], moto: u.moto };
}
