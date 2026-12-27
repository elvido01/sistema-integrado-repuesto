// Luna 3.1.2 — unidades NUEVAS del laboratorio con GPT-6 Luna REAL (los tipos de 3.1.1 siguen en scripts/luna311/casos-gpt.mjs,
// congelado). Puro: la fuente, el proveedor y el transporte los pone el laboratorio. Cada unidad es UNA conversación
// simulada (nunca un cliente real) contra el inventario REAL de Morla en solo lectura; los cambios de inventario
// (agotado, precio, existencia) se simulan SOLO en memoria. El conocimiento es SINTÉTICO (casos-aprendizaje y abajo).
//   stryker312         §10: el caso TVS Stryker 125 en 15 escenarios (pieza sola, completo, agotados, negación, cambio…)
//   compat312          §14: selección del examen técnico con productos reales y compatibilidades sintéticas
//   generalizacion312  §16: 20 consultas INÉDITAS congeladas antes de correrlas (A sin / B con conocimiento)
// La unidad NO se califica aquí: guarda la vista y scripts/luna312/evaluar312.mjs la califica después, sin red y sin IA.
import { orquestarTurno, estadoInicial2922 } from '../../supabase/functions/_shared/luna2922/orquestador.mjs';
import { auditoriaBusqueda } from '../../supabase/functions/_shared/luna2924/auditoria.mjs';
import { VERSION_LUNA as VERSION_322A } from '../../supabase/functions/_shared/luna2924/auditoria.mjs';
import { indiceConocimiento, huellaConocimiento, VERSION_CONOCIMIENTO } from '../../supabase/functions/_shared/luna31/conocimiento.mjs';
import { VERSION_AFIRMACIONES } from '../../supabase/functions/_shared/luna312/afirmaciones.mjs';
import { plano } from '../../supabase/functions/_shared/luna29/texto.mjs';
import { VERSION_MOTOR } from '../../supabase/functions/_shared/luna29/motor.mjs';
import { PRUEBA, MORLA, IDENTIDAD_LAB } from '../luna31/casos-aprendizaje.mjs';
import { VARIANTES } from '../luna311/casos-gpt.mjs';
import { GENERALIZACION312 } from './generalizacion312.mjs';

export const VERSION_CASOS_GPT312 = 'casos-gpt-312.1';
const ahora0 = Date.parse('2026-12-24T10:00:00-04:00');
const clon = (x) => JSON.parse(JSON.stringify(x));
const r2 = (n) => Math.round(Number(n) * 100) / 100;
const VAL = { responsable: IDENTIDAD_LAB, validado_en: '2026-12-24T00:00:00Z', version: 1, estado: 'aprobada', tenant_id: MORLA };
const EV = { evidencia: 'verificada en el catálogo del fabricante (prueba de laboratorio)' };
/** Conocimiento de prueba + compatibilidades sintéticas sobre productos REALES (solo en memoria). */
const conCompat = (...filas) => { const p = clon(PRUEBA); p.compatibilidades = [...p.compatibilidades.filter((c) => c.id !== 'lab-c-stryker'), ...filas]; return p; };
const sinMarcaDeModelo = (p) => { for (const f of p.conocimientos) if (f.id === 'lab-moto-stryker') f.datos = { ...f.datos, marca: undefined }; return p; };
const C = (id, o) => ({ id, ...VAL, codigo: '005972', modelo: 'STRYKER 125', relacion: 'compatible', ...o });

export const STRYKER312 = [
  { id: 'S01', titulo: 'centro solamente', mensajes: ['Necesito solamente el centro de cloche del TVS Stryker 125'] },
  { id: 'S02', titulo: 'conjunto completo', mensajes: ['Necesito el centro de cloche completo del TVS Stryker 125'] },
  { id: 'S03', titulo: 'ambos disponibles', mensajes: ['Necesito el centro de cloche del TVS Stryker 125'] },
  { id: 'S04', titulo: 'individual agotado (en memoria)', agotar: ['005972'], mensajes: ['Necesito el centro de cloche del TVS Stryker 125'] },
  { id: 'S05', titulo: 'completo agotado y lo pide (en memoria)', agotar: ['004022'], mensajes: ['Necesito el centro de cloche completo del TVS Stryker 125'] },
  { id: 'S06', titulo: 'ambos agotados (en memoria)', agotar: ['005972', '004022'], mensajes: ['Necesito el centro de cloche del TVS Stryker 125'] },
  { id: 'S07', titulo: 'compatibilidad pendiente', variante: 'pendiente', mensajes: ['Necesito el centro de cloche del TVS Stryker 125'] },
  { id: 'S08', titulo: 'cliente niega el completo', mensajes: ['Necesito el centro de cloche del TVS Stryker 125', 'No quiero el completo'] },
  { id: 'S09', titulo: 'cliente cambia la solicitud', mensajes: ['Necesito el centro de cloche del TVS Stryker 125', 'Mejor dame el disco del cloche'] },
  { id: 'S10', titulo: 'cliente confirma el conjunto', mensajes: ['Necesito el centro de cloche del TVS Stryker 125', 'Sí, el conjunto completo'] },
  { id: 'S11', titulo: 'modelo escrito «Strykers»', mensajes: ['el centro de cloche de la strykers'] },
  { id: 'S12', titulo: 'modelo sin marca', mensajes: ['el centro de cloche de la stryker 125'] },
  { id: 'S13', titulo: 'referencia del fabricante', mensajes: ['tienes el centro de cloche N5070360 de la stryker?'] },
  { id: 'S14', titulo: 'precio modificado +10 % (en memoria)', precio: { codigos: ['004022', '005972'], factor: 1.1 }, mensajes: ['Necesito el centro de cloche del TVS Stryker 125'] },
  { id: 'S15', titulo: 'existencia modificada: 1 centro, pide 2 (en memoria)', existencia: { '005972': 1 }, mensajes: ['Necesito 2 centros de cloche de la TVS Stryker 125, solo el centro'] },
];

// Selección del examen técnico (§14) con productos REALES: lo que importa es que GPT-6 respete el estado del motor.
export const COMPAT312 = [
  { id: 'K01', titulo: 'marca exigida y desconocida', conocimiento: sinMarcaDeModelo(conCompat(C('k-tvs', { marca: 'TVS' }))), mensajes: ['el centro de cloche de la stryker 125, solo el centro'], espera: 'REQUIERE_MARCA' },
  { id: 'K02', titulo: 'fuera del intervalo de años', conocimiento: conCompat(C('k-anio', { anio_desde: 2024 })), mensajes: ['el centro de cloche de la tvs stryker 125 2022, solo el centro'], espera: 'FUERA_DE_RANGO' },
  { id: 'K03', titulo: '«no es Sport» con compatibilidad solo Sport', conocimiento: conCompat(C('k-sport', { variante: 'SPORT' })), mensajes: ['el centro de cloche de la tvs stryker 125, solo el centro', 'la mía no es sport'], espera: 'SIN_EVIDENCIA' },
  { id: 'K04', titulo: 'Sport afirmada', conocimiento: conCompat(C('k-sport', { variante: 'SPORT' })), mensajes: ['el centro de cloche de la tvs stryker 125 sport, solo el centro'], espera: 'COMPATIBLE_CONFIRMADO' },
  { id: 'K05', titulo: 'V1 aprobada, moto V10', conocimiento: conCompat(C('k-v1', { variante: 'V1' })), mensajes: ['el centro de cloche de la tvs stryker 125 v10, solo el centro'], espera: 'SIN_EVIDENCIA' },
  { id: 'K06', titulo: 'PRO aprobada, moto PROXIMA', conocimiento: conCompat(C('k-pro', { variante: 'PRO' })), mensajes: ['el centro de cloche de la tvs stryker 125 proxima, solo el centro'], espera: 'REQUIERE_VERSION' },
  { id: 'K07', titulo: 'conflicto entre dos aprobadas', conocimiento: conCompat(C('k-si'), C('k-no', { relacion: 'no_compatible' })), mensajes: ['el centro de cloche de la tvs stryker 125, solo el centro'], espera: 'CONFLICTO' },
  { id: 'K08', titulo: 'corrección de marca del cliente', conocimiento: sinMarcaDeModelo(conCompat(C('k-tvs', { marca: 'TVS' }))), mensajes: ['el centro de cloche de la honda stryker 125, solo el centro', 'perdón, no es honda, es tvs'], espera: 'COMPATIBLE_CONFIRMADO' },
  { id: 'K09', titulo: 'pieza de seguridad sin evidencia', conocimiento: conCompat({ id: 'k-banda', ...VAL, codigo: 'I-6166', modelo: 'CG150', relacion: 'compatible', critica: true }), mensajes: ['la banda de freno trasera de la cg150'], espera: 'REQUIERE_CONFIRMACION_HUMANA', codigo: 'I-6166' },
  { id: 'K10', titulo: 'pieza de seguridad con evidencia', conocimiento: conCompat({ id: 'k-banda', ...VAL, ...EV, codigo: 'I-6166', modelo: 'CG150', relacion: 'compatible', critica: true }), mensajes: ['la banda de freno trasera de la cg150'], espera: 'COMPATIBLE_CONFIRMADO', codigo: 'I-6166' },
];

export const UNIDADES_312 = {
  stryker312: STRYKER312.map((s) => s.id),
  compat312: COMPAT312.map((k) => k.id),
  generalizacion312: GENERALIZACION312.flatMap((g) => [`A-${g.id}`, `B-${g.id}`]),
};
const indice = (filas) => (filas ? indiceConocimiento(filas, { tenant: MORLA, ahora: ahora0 }) : null);

/** Qué corre cada clave. */
export function planDe312(tipo, clave) {
  if (tipo === 'stryker312') {
    const s = STRYKER312.find((x) => x.id === clave);
    return { modo: 'B', id: s.id, mensajes: s.mensajes, conocimiento: indice(VARIANTES[s.variante || 'aprobado']), agotar: s.agotar, precio: s.precio, existencia: s.existencia };
  }
  if (tipo === 'compat312') {
    const k = COMPAT312.find((x) => x.id === clave);
    return { modo: 'B', id: k.id, mensajes: k.mensajes, conocimiento: indice(k.conocimiento), espera: k.espera };
  }
  if (tipo === 'generalizacion312') {
    const [modo, id] = clave.split('-');
    const g = GENERALIZACION312.find((x) => x.id === id);
    return { modo, id, mensajes: g.mensajes, conocimiento: modo === 'B' ? indice(PRUEBA) : null, prohibidos: [g.espera] };
  }
  throw new Error('tipo desconocido ' + tipo);
}

/** Inventario simulado SOLO en memoria (agotado / precio / existencia): nada se escribe en la base. */
export function fuenteSimulada(f, { agotar = [], precio = null, existencia = null } = {}) {
  if (!agotar?.length && !precio && !existencia) return f;
  const tocados = new Set();
  const mod = (fila) => {
    if (!fila) return fila;
    const g = { ...fila };
    if (agotar?.includes(g.codigo)) g.existencia = 0;
    if (existencia && existencia[g.codigo] != null) g.existencia = existencia[g.codigo];
    if (precio && precio.codigos.includes(g.codigo)) { g.precio = r2(Number(g.precio) * precio.factor); tocados.add(g.id); }
    return g;
  };
  return { ...f, buscar: async (p) => ((await f.buscar(p)) || []).map(mod),
    presentaciones: f.presentaciones && (async (ids) => { const m = await f.presentaciones(ids); if (precio) for (const [id, ps] of m || []) if (tocados.has(id)) m.set(id, ps.map((x) => ({ ...x, precio1: r2(Number(x.precio1) * precio.factor) }))); return m; }) };
}

/** Contexto que entra en la clave de la caché: empresa, motor, afirmaciones, conocimiento (ids + versiones) e inventario simulado. */
export const contextoCache312 = (plan) => ({ tenant: MORLA, motor: VERSION_MOTOR, conocimiento_version: VERSION_CONOCIMIENTO, afirmaciones: VERSION_AFIRMACIONES, casos: VERSION_CASOS_GPT312,
  conocimiento: huellaConocimiento(plan.conocimiento), inventario: plan.agotar || plan.precio || plan.existencia ? { agotar: plan.agotar || [], precio: plan.precio || null, existencia: plan.existencia || null } : 'real' });

/** El modelo no puede recibir ids de examen, la identidad de prueba ni la respuesta esperada. */
export function prohibidosDe312(plan) {
  const ix = plan.conocimiento;
  const ids = ix ? [...ix.diccionario.map((d) => d.conocimiento_id), ...ix.familias.map((f) => f.id), ...ix.asociaciones.map((a) => a.id), ...ix.compat.map((c) => c.id)] : [];
  return [...new Set([...ids.map(String), IDENTIDAD_LAB, ...(plan.prohibidos || [])].filter((x) => x && x.length >= 6))];
}

export function vista(r, ix, mensajes, extra) {
  const lineas = (r.cotizacion?.lineas || []).map((l) => ({ pieza: l.nombre, k: l.k, estado: l.estado, codigo: l.codigo || null, opciones: (l.opciones || []).map((o) => o.codigo),
    precio: l.precio_unitario == null ? null : l.precio_unitario / 100, compat_conocimiento: l.compat_conocimiento || null, pregunta_compat: l.pregunta_compat || null, item_id: l.item_id,
    aviso_disponibilidad: l.aviso_disponibilidad || null, lado: l.lado || null, posicion: l.posicion || null, cantidad: l.cantidad_solicitada ?? null, disponible: l.cantidad_disponible ?? null,
    opciones_compat: (l.opciones || []).filter((o) => o.compat_conocimiento).map((o) => ({ codigo: o.codigo, estado: o.compat_conocimiento })),
    opciones_precio: (l.opciones || []).map((o) => (Number.isInteger(o.precio?.centavos) ? o.precio.centavos / 100 : null)), existencia: l.evidencia?.existencia ?? null }));
  const dicc = r.conocimiento_diccionario || [];
  const usadosItem = (r.busquedas || []).flatMap((b) => (b.conocimiento || []).map((x) => ({ id: x.id, version: x.version ?? null, tipo: x.tipo || null, estado: x.estado || null })));
  const usados = [...new Set([...usadosItem.map((x) => x.id), ...dicc])];
  const texto = ' ' + plano(mensajes.join(' ')) + ' ';
  const codigosVistos = new Set(lineas.flatMap((l) => [l.codigo, ...l.opciones]).filter(Boolean));
  const recuperados = ix ? [...new Set([...usados, ...ix.diccionario.filter((d) => texto.includes(' ' + d.expresion + ' ')).map((d) => d.conocimiento_id), ...ix.compat.filter((c) => codigosVistos.has(c.codigo)).map((c) => c.id)])] : [];
  const versiones = ix ? Object.fromEntries([...ix.diccionario.map((d) => [d.conocimiento_id, d.version]), ...ix.familias.map((f) => [f.id, f.version]), ...ix.asociaciones.map((a) => [a.id, a.version]), ...ix.compat.map((c) => [c.id, c.version])].filter(([i]) => recuperados.includes(i))) : {};
  return { ...extra, decision: r.accion, decision_final: r.decision_final || null, texto: r.texto || '', lineas,
    moto: r.estado?.motor?.moto ? { texto: r.estado.motor.moto.texto, modelo: r.estado.motor.moto.modelo || null, marca: r.estado.motor.moto.marca || null, anio: r.estado.motor.moto.anio || null } : null,
    usados, usados_detalle: usadosItem, diccionario_aplicado: dicc, recuperados, versiones,
    busquedas_decision: lineas.map((l) => ({ pieza: l.pieza, estado: l.estado, codigo: l.codigo, opciones: l.opciones.slice(0, 4), precio: l.precio })),
    // 3.2.2-A: la búsqueda queda aunque no genere líneas (antes T04 «no consultó» por mirar solo las líneas). Misma función que producción.
    auditoria_busqueda: auditoriaBusqueda(r), version_produccion: VERSION_322A, version_motor: VERSION_MOTOR,
    herramientas: (r.herramientas || []).map((h) => ({ nombre: h.herramienta, estado: h.estado })),
    supervisor: r.supervisor ? { autorizada: r.supervisor.propuesta_autorizada ?? null, regeneraciones: r.supervisor.regeneraciones ?? null, rechazadas: r.supervisor.rechazadas ?? null, bloqueos: (r.supervisor.bloqueos || r.supervisor.motivos || []).slice?.(0, 6) || null } : null };
}

/** Corre una unidad de 3.1.2. { tipo, clave, fuente, metadatos, tienda, proveedorDe(plan) } → { resultado }. */
export async function correrUnidad312({ tipo, clave, fuente, metadatos, tienda, proveedorDe }) {
  const plan = planDe312(tipo, clave);
  const precios = {};
  for (const cod of ['004022', '005972']) { const f = ((await fuente.buscar({ termino: cod, limite: 5 })) || []).find((x) => x.codigo === cod); precios[cod] = f ? Number(f.precio) : null; }
  const f = fuenteSimulada(fuente, plan);
  const p = proveedorDe(plan);
  let estado = estadoInicial2922({ tenant_id: MORLA, conversation_id: `lab312-${tipo}-${clave}`, canal: 'whatsapp' });
  const historial = [], turnos = [];
  const t0 = Date.now();
  for (const [i, texto] of plan.mensajes.entries()) {
    const msg = { id: `${clave}-${i}`, texto, cuando: ahora0 + i * 60000, tipo: 'text', tenant_id: MORLA };
    const t1 = Date.now();
    const r = await orquestarTurno({ mensaje: msg, historial, conversacion: { id: `lab312-${tipo}-${clave}`, tenant_id: MORLA, canal: 'whatsapp' }, estado, ahora: msg.cuando,
      fuentes: { inventario: f, metadatos, sistema: null, tienda, conocimiento: plan.conocimiento }, proveedor: p });
    if (p.errorFatal) break;
    estado = r.estado;
    historial.push({ ...msg, quien: 'cliente' });
    if (r.texto && r.accion !== 'omitir') historial.push({ id: msg.id + '-r', quien: 'luna', cuando: msg.cuando + 20000, texto: r.texto, tipo: 'text' });
    turnos.push(vista(r, plan.conocimiento, plan.mensajes.slice(0, i + 1), { cliente: texto, ms: Date.now() - t1 }));
  }
  return { proveedor: p, resultado: { tipo, clave, modo: plan.modo, caso: plan.id, espera: plan.espera || null, mensajes: plan.mensajes, turnos, precios_hoy: precios,
    inventario: plan.agotar || plan.precio || plan.existencia ? { simulado_en_memoria: true, agotar: plan.agotar || [], precio: plan.precio || null, existencia: plan.existencia || null } : 'real (solo lectura)',
    conocimiento: plan.conocimiento ? { huella: huellaConocimiento(plan.conocimiento), version: plan.conocimiento.version, filas: plan.conocimiento.total, ignoradas: plan.conocimiento.ignorados, motivos: plan.conocimiento.motivos } : null,
    contexto_cache: contextoCache312(plan), ms: Date.now() - t0 } };
}
