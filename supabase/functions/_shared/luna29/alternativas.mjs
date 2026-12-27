// Luna 3.2.3 — Alternativas de repuestos (genérico, para cualquier pieza y cualquier moto).
//
// Cuando la pieza exacta no aparece y el cliente ACEPTA algo adaptable o parecido («algo similar», «que se pueda adaptar»,
// «aunque no sea original», «universal»), se hace una búsqueda NUEVA aunque la anterior diera cero: la MISMA pieza (el concepto
// completo, no sus accesorios) en otras motos, con existencia y precio vigente. Lo que sale son CANDIDATOS POR REVISAR para el
// vendedor: no hay compatibilidad confirmada, no se le dice al cliente que sirven, no se nombran como su pieza.
//
// Separación pieza completa ↔ accesorio: la descripción se clasifica con conceptoDeDescripcion (el mismo criterio que la
// búsqueda): «TAPON TANQUE», «FORRO DE TANQUE», «COVER DE TANQUE», «SENSOR FLOTA», «SOPORTE DE TANQUE», «TANQUE POTE ACEITE» no
// cuentan como el tanque. Rendimiento: como mucho `presupuesto` consultas (por defecto 3), sin repetir la misma consulta normalizada,
// sin llamadas a GPT.

import { plano } from './texto.mjs';
import { conceptoPorClave, conceptoDeDescripcion } from './diccionario.mjs';
import { precioVenta } from './buscador.mjs';

// El cliente acepta algo que no sea la pieza exacta.
const ACEPTA = /\b(?:se (?:le |lo |la )?(?:pueda|puede) (?:adaptar|montar|poner)|adaptable|adaptad[oa]|adaptar(?:le|lo|la)?|algo (?:parecido|similar|asi)|parecid[oa]s?|similar(?:es)?|que se parezca|(?:de|para) otr[oa] (?:motor|moto|modelo) que (?:le |me )?sirva|aunque no sea (?:el |la )?(?:original|exact[oa]|mism[oa])|universal|cualquiera que (?:le |me )?sirva|generic[oa])\b/;
// El cliente quiere solo la pieza exacta/original (la negación va primero: «no quiero nada parecido»).
const SOLO_EXACTA = /\b(?:solo (?:el |la |lo )?(?:original|exact[oa])|tiene que ser (?:el |la )?(?:original|exact[oa]|mism[oa])|no (?:quiero|me sirve|acepto|busco) (?:nada |algo |uno |una )?(?:adaptad|parecid|similar|universal|generic|de otr)|nada (?:de )?(?:adaptad|parecid|similar|universal)|sin adaptaciones|que no sea adaptad)/;

/** Lo que dijo el cliente sobre la pieza exacta o una alternativa: 'adaptable' | 'solo_exacta' | null. */
export function leerPreferencia(texto) {
  const t = plano(texto || '');
  if (!t) return null;
  if (SOLO_EXACTA.test(t)) return 'solo_exacta';
  if (ACEPTA.test(t)) return 'adaptable';
  return null;
}

/** Actualiza la preferencia del estado con el mensaje del turno (la última dicha manda). */
export function actualizarPreferencia(estado, texto, ahora) {
  const p = leerPreferencia(texto);
  if (!p) return { cambio: false, dicha: false, preferencia: estado.preferencias?.alternativa || null };
  const antes = estado.preferencias?.alternativa || null;
  estado.preferencias = { ...(estado.preferencias || {}), alternativa: p, fuente: 'cliente', dicho: String(texto || '').slice(0, 160), en: ahora };
  return { cambio: antes !== p, dicha: true, preferencia: p, antes };
}

// Piezas donde una improvisación es peligrosa: se puede proponer revisar, nunca sugerir modificarla.
const SIN_IMPROVISAR = new Set(['tanque', 'freno', 'banda', 'disco', 'manguera', 'llave_gasolina', 'carburador', 'cadena']);

/**
 * Busca la misma pieza en otras motos. `item` es el artículo del pedido; `fuente.buscar` es la lectura de inventario (solo lectura).
 * Devuelve { realizada, consultas[], candidatos[], descartados[], sin_improvisar, nota }.
 */
export async function explorarAlternativas(item, { fuente, contador, presupuesto = 3, limite = 30, maxCandidatos = 5, excluir = [] } = {}) {
  const c = conceptoPorClave(item?.k);
  const vacio = { realizada: false, consultas: [], candidatos: [], descartados: [], sin_improvisar: SIN_IMPROVISAR.has(item?.k), nota: null };
  if (!c || !fuente?.buscar) return { ...vacio, nota: !c ? 'pieza sin concepto' : 'sin fuente de inventario' };
  // Términos: el nombre de la pieza y sus nombres de catálogo («tanque», «tanque gasolina»), sin repetir la misma consulta.
  const vistos = new Set(), terminos = [];
  for (const t of [...(c.buscar || []), item.nombre || ''].map((x) => plano(x).replace(/\s+/g, ' ').trim()).filter(Boolean)) {
    if (vistos.has(t)) continue;
    vistos.add(t); terminos.push(t);
  }
  // Primero el término más específico (más palabras): «tanque gasolina» separa mejor que «tanque».
  terminos.sort((a, b) => b.split(' ').length - a.split(' ').length);
  const consultas = [], filas = new Map();
  for (const termino of terminos.slice(0, presupuesto)) {
    let r = null, error = null;
    try { r = await fuente.buscar({ termino, marca: null, modelo: null, incluirCero: true, limite }); if (contador) contador.n++; } catch (e) { error = String(e?.message || e).slice(0, 120); }
    consultas.push({ nivel: 'A', termino, marca: null, modelo: null, resultados: Array.isArray(r) ? r.length : null, error });
    for (const f of r || []) if (f?.codigo && !filas.has(f.codigo)) filas.set(f.codigo, f);
    // Con suficientes candidatos con existencia, no hace falta seguir.
    if ([...filas.values()].filter((f) => conceptoDeDescripcion(f.descripcion).k === item.k && Number(f.existencia) > 0).length >= maxCandidatos) break;
  }
  const candidatos = [], descartados = [];
  const fuera = new Set(excluir.filter(Boolean));
  for (const f of filas.values()) {
    if (fuera.has(f.codigo)) continue;
    const dc = conceptoDeDescripcion(f.descripcion);
    const base = { codigo: f.codigo, descripcion: f.descripcion, existencia: Math.max(0, Number(f.existencia) || 0) };
    if (dc.k !== item.k) { descartados.push({ ...base, motivo: dc.k ? `es otra pieza (${String(dc.k).replace('_', ' ')})` : `no es la pieza completa (${dc.cabeza || 'sin nombre'})` }); continue; }
    if (!(base.existencia > 0)) { descartados.push({ ...base, motivo: 'agotado' }); continue; }
    const p = precioVenta(f);
    if (!Number.isFinite(p.centavos)) { descartados.push({ ...base, motivo: 'sin precio vigente' + (p.nota ? ` (${p.nota})` : '') }); continue; }
    candidatos.push({ ...base, precio: p.centavos / 100, marca: f.marca_nombre || null, modelos: String(f.modelo_nombre || '').trim() || null,
      estado: 'por_verificar', motivo: 'misma pieza registrada para otra moto; compatibilidad sin confirmar' });
  }
  candidatos.sort((a, b) => b.existencia - a.existencia || String(a.codigo).localeCompare(String(b.codigo)));
  return { realizada: true, consultas, candidatos: candidatos.slice(0, maxCandidatos), descartados: descartados.slice(0, 15),
    total_filas: filas.size, sin_improvisar: SIN_IMPROVISAR.has(item.k),
    nota: candidatos.length ? 'candidatos por revisar: nadie confirmó que sirvan' : 'no apareció la pieza completa con existencia en otras motos' };
}
