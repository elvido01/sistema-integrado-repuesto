// Luna 3.2.6-A — MEMORIA EXACTA DE PRODUCTOS. «El amortiguador que te mencioné» es UN producto con código, no «un amortiguador de esa moto».
// Antes se decía «sigue agotado» porque CUALQUIER fila de la misma moto estaba en 0. Ahora: identificar cuál era → consultar ESA referencia hoy
// → y si no se sabe cuál era, decirlo. El precio solo, la moto sola o el nombre genérico no identifican nada.
import { plano } from '../luna29/texto.mjs';
import { COMUNES, POSICION, ATRIBUTOS } from './catalogo.mjs';

const MAX = 12;
const numero = (t) => { const n = Number(String(t || '').replace(/,/g, '')); return Number.isFinite(n) && n > 0 ? n : null; };
/** Fila del catálogo → ficha de memoria. `extra`: de dónde salió y con qué seguridad. */
export function fichaDe(f, extra = {}) {
  return { producto_id: f.id || f.producto_id || null, codigo: String(f.codigo), referencia: f.referencia || null, descripcion: String(f.descripcion || '').trim(), marca: f.marca_nombre || f.marca || null, modelo: f.modelo_nombre || f.modelo || null,
    cilindraje: (plano(f.descripcion || '').match(/\b(?:50|[1-9]\d{2})\b/) || [])[0] || null, variante: extra.variante || null, atributos_solicitados: extra.atributos || [],
    precio_informado: extra.precio_informado ?? null, existencia_anterior: extra.existencia_anterior ?? null, consultado_en: extra.consultado_en ?? null, mensaje_id: extra.mensaje_id || null,
    motivo: extra.motivo || null, confirmacion: extra.confirmacion || 'sin_confirmar', certeza: extra.certeza || 'baja' };
}
export function recordar(memoria = [], fichas = []) {
  const m = new Map(memoria.map((p) => [p.codigo, p]));
  for (const f of fichas) { m.delete(f.codigo); m.set(f.codigo, f); }
  return [...m.values()].slice(-MAX);
}

/** Lo que nombra la frase de la tienda («El amortiguador trasero para Loncin Pruss 200 está agotado…»): solo palabras que identifican. */
export function terminosDe(texto, meta) {
  const frase = plano(String(texto).split(/\best[aá]\b|RD\$|\baparece\b|\bcuesta\b|\bprecio\b|[.;\n]/i)[0]);
  const ws = [...new Set(frase.split(/[^a-z0-9]+/).filter(Boolean))];
  return ws.filter((w) => (POSICION[w] || meta.palabras.has(w) || /^\d{2,4}$/.test(w) || ATRIBUTOS.some(([re]) => re.test(w))) && !(COMUNES.has(w) && !POSICION[w])).map((w) => (POSICION[w] ? POSICION[w].slice(0, -1) : w));
}
const textoFila = (f) => plano([f.descripcion, f.marca_nombre || f.marca, f.modelo_nombre || f.modelo].join(' '));
const cumple = (f, ts) => { const t = textoFila(f), ws = t.split(/[^a-z0-9]+/); return ts.every((x) => ws.includes(x) || (x.length >= 6 && t.includes(x)) || (/^\d+$/.test(x) && ws.some((w) => w.endsWith(x) && /^[a-z]+\d+$/.test(w)))); };

/**
 * ¿Cuál era el producto del que habló la tienda? candidatas = filas crudas del catálogo de esa pieza (incluye existencia 0).
 * → { estado: 'identificado' | 'ambiguo' | 'no_identificado', producto, por, candidatos }
 */
export function identificar({ texto, cuando = null, mensaje_id = null, memoria = [], candidatas = [], meta, atributos = [] }) {
  const dicho = String(texto || ''), precio = numero((dicho.match(/RD\$\s?([\d,]*\d(?:\.\d+)?)/) || [])[1]), agotado = /agotad/i.test(dicho);
  const extra = { atributos, precio_informado: precio, existencia_anterior: agotado ? 0 : null, consultado_en: cuando, mensaje_id };
  const conCodigo = (xs) => xs.filter((f) => new RegExp(`(?:^|[^A-Za-z0-9-])${String(f.codigo).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9-])`, 'i').test(dicho));
  const ok = (f, motivo, confirmacion, certeza) => ({ estado: 'identificado', por: motivo, producto: { ...fichaDe(f, { ...extra, motivo, confirmacion, certeza }), ...(f.producto_id ? { producto_id: f.producto_id } : {}) }, candidatos: 1 });
  const todas = [...new Map([...memoria, ...candidatas].map((f) => [String(f.codigo), f])).values()];
  const c = conCodigo(todas); if (c.length === 1) return ok(c[0], 'la tienda dio el código', 'confirmada', 'alta');
  // Lo que Luna misma dijo en ese mensaje (mismo id de mensaje).
  const m = mensaje_id ? memoria.filter((p) => p.mensaje_id === mensaje_id) : []; if (m.length === 1) return ok(m[0], 'es el producto que se informó en ese mensaje', 'confirmada', 'alta');
  const ts = terminosDe(dicho, meta);
  if (ts.length < 2) return { estado: 'no_identificado', producto: null, por: 'el mensaje no dice qué referencia era', candidatos: 0 };
  const d = todas.filter((f) => cumple(f, ts));
  if (d.length === 1) return ok(d[0], `única referencia del inventario que coincide con todo lo que se dijo (${ts.join(', ')})`, 'por_descripcion', precio && numero(d[0].precio) === precio ? 'alta' : 'media');
  // Varias iguales de descripción: el precio solo desempata si deja UNA; nunca identifica por sí solo.
  const p = precio ? d.filter((f) => numero(f.precio) === precio) : [];
  if (d.length > 1 && p.length === 1) return ok(p[0], 'descripción, y el precio informado la distingue de las otras', 'por_descripcion', 'media');
  return { estado: d.length > 1 ? 'ambiguo' : 'no_identificado', producto: null, por: d.length > 1 ? `${d.length} referencias coinciden con lo que se dijo` : 'ninguna referencia coincide con todo lo que se dijo', candidatos: d.length };
}

/** Existencia y precio de HOY de esa referencia exacta. null = el código ya no aparece (no se sustituye por otro). */
export async function verificar(fuente, producto) {
  if (!producto?.codigo) return null;
  const f = (await fuente.buscar({ termino: producto.codigo, limite: 5 }) || []).find((x) => String(x.codigo).toLowerCase() === producto.codigo.toLowerCase());
  return f ? { codigo: f.codigo, existencia: Number(f.existencia) || 0, precio: numero(f.precio) } : null;
}
/** ¿Qué se puede decir hoy del producto anterior? */
export function situacion(h) {
  if (!h) return null;
  if (h.estado !== 'identificado') return 'falta_verificar_cual_era';
  if (!h.hoy) return 'falta_verificar_existencia';
  return h.hoy.existencia > 0 ? 'disponible' : 'agotado';
}
