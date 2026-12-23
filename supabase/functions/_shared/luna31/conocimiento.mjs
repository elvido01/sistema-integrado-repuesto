// Luna 3.1 — conocimiento comercial SUPERVISADO aplicado al motor (determinista, sin red, sin IA).
//
// El conocimiento lo aprueba una persona en el Centro de Aprendizaje (luna_conocimiento.*). Aquí solo llega lo
// APROBADO y vigente de UNA empresa (luna31_conocimiento_vigente). Nada de esto cambia instrucciones de sistema:
// son datos estructurados que el motor usa para BUSCAR. Precios y existencias NUNCA salen de aquí: se leen del
// inventario en cada turno.
//
// Tipos que el motor usa:
//   expresion      «guardafango» = guardalodo (solo sinónimo exacto, nombre alternativo, error de escritura o coloquial
//                  reemplazan texto; un componente relacionado, conjunto o variante NO es sinónimo)
//   moto           alias y errores frecuentes de un modelo registrado («strykers» → STRYKER)
//   familia        «centro de cloche»: buscar el centro solo y el completo, exigir «centro», preguntar cuál
//   asociacion     esta pieza (+ moto) → estos códigos del inventario (precio y existencia del momento)
//   compatibilidad producto × modelo: compatible, con condición, no compatible, pendiente
// Los tipos 'politica' y relaciones informativas se guardan y se muestran, pero el motor no los aplica todavía.
import { plano } from '../luna29/texto.mjs';

export const VERSION_CONOCIMIENTO = 'conocimiento-31.1';
export const RELACIONES_REEMPLAZO = new Set(['sinonimo_exacto', 'nombre_alternativo', 'error_escritura', 'coloquial']);
export const RELACIONES = ['sinonimo_exacto', 'nombre_alternativo', 'error_escritura', 'coloquial', 'componente_relacionado', 'conjunto_completo', 'variante', 'compatibilidad'];
export const COMPAT = ['compatible', 'compatible_condicion', 'segun_anio', 'segun_version', 'segun_medida', 'requiere_adaptacion', 'no_compatible', 'pendiente'];
const AMBITOS = new Set(['texto', 'marca', 'modelo', 'pieza', 'posicion', 'lado', 'color']);
const TIPO_DICC = { sinonimo_exacto: 'sinonimo', nombre_alternativo: 'alias', error_escritura: 'correccion', coloquial: 'regional' };

// Solo letras, números y espacios cortos: un conocimiento no puede traer órdenes, enlaces ni precios.
const palabra = (x, n = 60) => plano(String(x ?? '')).replace(/[^a-z0-9ñ ]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const lista = (x, n = 12) => (Array.isArray(x) ? x : []).map((v) => palabra(v)).filter(Boolean).slice(0, n);
const claveModelo = (s) => plano(s).replace(/ /g, '');

/** Convierte las filas aprobadas en un índice que el motor consulta. Filas inválidas se ignoran (se cuentan). */
export function indiceConocimiento(filas = {}, { tenant = null } = {}) {
  const ix = { version: VERSION_CONOCIMIENTO, tenant, diccionario: [], familias: [], asociaciones: [], compat: [], ignorados: 0, total: 0 };
  const rows = Array.isArray(filas) ? filas : filas.conocimientos || [];
  for (const f of rows) {
    ix.total++;
    if (!f || f.estado && f.estado !== 'aprobada' || (tenant && f.tenant_id && f.tenant_id !== tenant)) { ix.ignorados++; continue; }
    const d = f.datos || {};
    if (f.tipo === 'expresion') {
      const expresion = palabra(d.expresion), interpretacion = palabra(d.interpretacion);
      const ambito = AMBITOS.has(d.ambito) ? d.ambito : 'pieza';
      if (!expresion || !interpretacion || expresion === interpretacion || !RELACIONES_REEMPLAZO.has(d.relacion)) { ix.ignorados++; continue; }
      ix.diccionario.push({ expresion, interpretacion, ambito, tipo: TIPO_DICC[d.relacion], confianza: 0.92, ambiguo: false, estado: 'aprobada', fuente: 'empresa', conocimiento_id: f.id });
    } else if (f.tipo === 'moto') {
      const modelo = palabra(d.modelo, 40);
      if (!modelo) { ix.ignorados++; continue; }
      for (const a of [...lista(d.alias), ...lista(d.errores)]) if (a && a !== modelo) ix.diccionario.push({ expresion: a, interpretacion: modelo, ambito: 'modelo', tipo: 'alias', confianza: 0.92, ambiguo: false, estado: 'aprobada', fuente: 'empresa', conocimiento_id: f.id });
    } else if (f.tipo === 'familia') {
      const concepto = palabra(d.concepto, 30).replace(/ /g, '_');
      const buscar = lista(d.buscar, 6), exigir = lista(d.exigir, 4), expresiones = lista(d.expresiones, 12);
      if (!concepto || (!buscar.length && !exigir.length)) { ix.ignorados++; continue; }
      ix.familias.push({ id: f.id, version: f.version || 1, concepto, buscar, exigir, expresiones, modelos: lista(d.modelos, 20).map(claveModelo),
        regla: ['preguntar_variante', 'ofrecer_ambas', 'solo_buscar'].includes(d.regla) ? d.regla : 'solo_buscar' });
    } else if (f.tipo === 'asociacion') {
      const concepto = palabra(d.concepto, 30).replace(/ /g, '_');
      const productos = (Array.isArray(d.productos) ? d.productos : []).map((p) => ({ codigo: String(p?.codigo || '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 30), producto_id: /^[0-9a-f-]{36}$/i.test(p?.producto_id || '') ? p.producto_id : null })).filter((p) => p.codigo).slice(0, 6);
      if (!concepto || !productos.length) { ix.ignorados++; continue; }
      ix.asociaciones.push({ id: f.id, version: f.version || 1, concepto, exigir: lista(d.exigir, 4), expresiones: lista(d.expresiones, 12), modelos: lista(d.modelos, 20).map(claveModelo), productos });
    } else ix.ignorados++;
  }
  for (const c of filas.compatibilidades || []) {
    ix.total++;
    if (!c || c.estado !== 'aprobada' || !COMPAT.includes(c.relacion) || !(c.codigo || c.producto_id) || !c.modelo) { ix.ignorados++; continue; }
    ix.compat.push({ id: c.id, codigo: String(c.codigo || ''), producto_id: c.producto_id || null, modelo: claveModelo(c.modelo), relacion: c.relacion,
      anio_desde: Number(c.anio_desde) || null, anio_hasta: Number(c.anio_hasta) || null, condicion: palabra(c.condicion, 120) || null });
  }
  return ix;
}

/** ¿Aplica una familia/asociación a este artículo? Concepto igual + palabras exigidas (o una expresión) + moto si la limita. */
function aplica(regla, item, moto) {
  if (regla.concepto !== item.k) return false;
  const frase = ' ' + plano(item.frase || item.texto || '') + ' ';
  const porExpresion = regla.expresiones.some((e) => frase.includes(' ' + e + ' '));
  const porExigir = regla.exigir.length > 0 && regla.exigir.every((w) => frase.includes(' ' + w + ' ') || frase.includes(' ' + w));
  if (!porExpresion && !porExigir) return false;
  if (regla.modelos.length) {
    const m = moto?.modelo ? claveModelo(moto.modelo) : moto?.modelo_texto ? claveModelo(moto.modelo_texto) : null;
    if (!m || !regla.modelos.some((x) => m.startsWith(x) || x.startsWith(m))) return false;
  }
  return true;
}

/** Lo que el conocimiento aprobado le dice al buscador sobre ESTE artículo. */
export function conocimientoParaItem(ix, item, moto) {
  if (!ix || !item?.k) return null;
  const familias = ix.familias.filter((f) => aplica(f, item, moto));
  const asociaciones = ix.asociaciones.filter((a) => aplica(a, item, moto));
  if (!familias.length && !asociaciones.length) return null;
  return {
    usados: [...familias, ...asociaciones].map((x) => ({ id: x.id, version: x.version })),
    buscar: [...new Set(familias.flatMap((f) => f.buscar))],
    exigir: [...new Set(familias.flatMap((f) => f.exigir))],
    preguntarVariante: familias.some((f) => f.regla === 'preguntar_variante'),
    codigos: [...new Set(asociaciones.flatMap((a) => a.productos.map((p) => p.codigo)))],
  };
}

/** Compatibilidad aprobada por una persona para (producto, moto). null = no hay conocimiento. */
export function compatDe(ix, fila, moto) {
  if (!ix?.compat?.length || !moto || !(moto.modelo || moto.modelo_texto)) return null;
  const m = claveModelo(moto.modelo || moto.modelo_texto);
  const anio = Number(moto.anio) || null;
  const c = ix.compat.find((x) => (x.producto_id && x.producto_id === fila.id || x.codigo && x.codigo === fila.codigo) && x.modelo === m
    && (!anio || ((!x.anio_desde || anio >= x.anio_desde) && (!x.anio_hasta || anio <= x.anio_hasta))));
  return c && c.relacion !== 'pendiente' ? c : null;
}

/** Diccionario de la empresa (para unirDiccionario/normalizar del motor). */
export const diccionarioDe = (ix) => ix?.diccionario || [];
