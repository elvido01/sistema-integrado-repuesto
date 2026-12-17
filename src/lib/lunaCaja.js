// Luna 2.8.2 — vincular una cotización de WhatsApp con la venta de caja.
//
// Reglas (no negociables):
//  - Es OPCIONAL y solo existe si la base dice que está activa para la
//    empresa (bandera feat_luna_vinculacion_caja, verificada en el servidor).
//  - El vínculo se hace DESPUÉS de guardar la factura. Nunca crea, vuelve a
//    guardar ni modifica la factura (precio, cliente, NCF, ITBIS, totales…).
//  - Si el vínculo falla por la red, la venta NO se afecta: aviso discreto, se
//    registra el incidente (el seguimiento queda bloqueado mientras tanto) y
//    se reintenta SOLO el vínculo. Si el servidor lo RECHAZA (vencida, otra
//    empresa, anulada…) no se reintenta: se avisa y listo.
//  - El precio que salió en el chat es informativo; nunca reemplaza el actual.

const PREFIJO = 'luna28_vinculos_pendientes';
// Rechazos del servidor (raise exception / permisos / datos inválidos): definitivos.
const DEFINITIVOS = new Set(['P0001', '42501', '22P02', '23505', '23503', '23514', 'PGRST202']);
export const esDefinitivo = (e) => DEFINITIVOS.has(String(e?.code || ''));

// 2.8.2.1: la cola es de la empresa Y del usuario: en una PC compartida otro
// cajero no reintenta (ni descarta) el vínculo pendiente de otra persona.
const clave = (empresa) => `${PREFIJO}:${empresa || 'sin_empresa'}`;
const dueno = (empresa, usuario) => (usuario ? `${empresa || 'sin_empresa'}:${usuario}` : empresa);
const almacenPorDefecto = () => (typeof window !== 'undefined' ? window.localStorage : null);

function leerCola(almacen, empresa) {
  try {
    const v = JSON.parse(almacen?.getItem(clave(empresa)) || '[]');
    return Array.isArray(v) ? v : [];
  } catch (e) {
    console.warn('[luna caja] cola ilegible, se ignora', e?.message || e);
    return [];
  }
}
function guardarCola(almacen, empresa, cola) {
  try {
    almacen?.setItem(clave(empresa), JSON.stringify(cola.slice(-50)));
    return true;
  } catch (e) {
    console.warn('[luna caja] no se pudo guardar la cola de reintentos', e?.message || e);
    return false;
  }
}
/** Cambia la cola releyéndola justo antes de escribir (no pisa lo que otro agregó). */
const editarCola = (almacen, empresa, fn) => guardarCola(almacen, empresa, fn(leerCola(almacen, empresa)));

/** ¿Está activa la vinculación para la empresa del usuario? (el servidor decide) */
export async function cajaActiva(supabase) {
  return (await estadoCaja(supabase)).activa;
}

/**
 * 2.8.2.1: estado + permisos del usuario en ESTA empresa (los valida la base;
 * aquí solo sirven para ocultar o deshabilitar botones). Un error = inactiva.
 */
export async function estadoCaja(supabase) {
  const { data, error } = await supabase.rpc('luna28_caja_estado');
  if (error) { console.warn('[luna caja] estado', error.message); return { activa: false, permisos: {} }; }
  return { activa: data?.activa === true, permisos: data?.permisos || {}, motivo: data?.motivo || null };
}

export async function buscarCotizaciones(supabase, criterio) {
  const { data, error } = await supabase.rpc('luna28_caja_buscar', { p: criterio });
  if (error) throw error;
  return data;
}

/**
 * 2.8.3-A: un solo campo para el cajero. Decide qué es lo escrito:
 *   teléfono dominicano completo (809/829/849, +1, 1, 001, espacios, guiones,
 *   paréntesis) → teléfono · 4 a 7 dígitos → últimos dígitos (solo
 *   candidatos) · letras/números de 4+ (código corto) → código.
 * El nombre NUNCA es criterio. Null = no se puede buscar con eso.
 */
export function criterioDeTexto(texto) {
  const t = String(texto || '').trim();
  if (!t) return null;
  const d = t.replace(/\D/g, '');
  const soloTelefono = /^[\d\s().+-]+$/.test(t);
  if (soloTelefono && /^(00)?1?(809|829|849)\d{7}$/.test(d)) return { telefono: t };
  if (soloTelefono && d.length >= 4 && d.length <= 7) return { ultimos: d };
  if (/^[0-9a-f]{4,}$/i.test(t.replace(/\s/g, ''))) return { codigo: t.replace(/\s/g, '') };
  return null;
}

/**
 * Cotizado / en esta venta / pendiente por pieza (solo para mostrar; el
 * cálculo que cuenta lo hace la base al vincular). `pendiente` de la base es
 * lo que faltaba ANTES de esta venta.
 */
export function resumenCantidades(productos = [], items = []) {
  return (productos || []).map((p) => {
    const enVenta = (items || []).filter((x) => x?.producto_id && x.producto_id === p.id)
      .reduce((s, x) => s + (Number(x.cantidad) || 0), 0);
    const base = p.pendiente != null ? Number(p.pendiente) : (p.cotizada != null ? Number(p.cotizada) : null);
    return { id: p.id, descripcion: p.descripcion || 'Pieza', cotizada: p.cotizada ?? null, enVenta,
      pendienteTras: base == null ? null : Math.max(base - enVenta, 0) };
  });
}

export async function seleccionarCotizacion(supabase, oportunidad, metodo, caja = null) {
  const { data, error } = await supabase.rpc('luna28_caja_seleccionar', { p_oportunidad: oportunidad, p_metodo: metodo, p_caja: caja });
  if (error) throw error;
  return data;
}

export async function cancelarSeleccion(supabase, seleccion) {
  const { error } = await supabase.rpc('luna28_caja_cancelar', { p_seleccion: seleccion });
  if (error) throw error;
}

/**
 * Se llama con la factura YA guardada. Nunca lanza. Devuelve:
 *   { ok: true, clase }                       vinculado
 *   { ok: false, definitivo: true, error }    el servidor lo rechazó (no se reintenta)
 *   { ok: false, pendiente: true, error }     falla pasajera: incidente + reintento
 */
export async function vincularDespuesDeGuardar(supabase, seleccion, facturaId, { empresa: emp, usuario, almacen = almacenPorDefecto() } = {}) {
  const empresa = dueno(emp, usuario);
  if (!seleccion || !facturaId) return { ok: false, error: 'faltan datos', definitivo: true };
  let error = null;
  try {
    const r = await supabase.rpc('luna28_caja_vincular', { p_seleccion: seleccion, p_factura: facturaId });
    if (!r.error) {
      return { ok: true, clase: r.data?.clase, repetido: !!r.data?.repetido,
        cantidadPendiente: r.data?.cantidad_pendiente ?? null, cantidades: r.data?.cantidades ?? null };
    }
    error = r.error;
  } catch (e) {
    error = e; // red caída: fetch lanzó
  }
  const mensaje = String(error?.message || error).slice(0, 300);
  if (esDefinitivo(error)) return { ok: false, definitivo: true, error: mensaje };
  // Pasajera: incidente en la base (bloquea el seguimiento hasta resolverse)…
  try {
    const { error: errFallo } = await supabase.rpc('luna28_caja_registrar_fallo',
      { p_seleccion: seleccion, p_factura: facturaId, p_error: mensaje });
    if (errFallo) console.warn('[luna caja] no se pudo registrar el incidente', errFallo.message);
  } catch (e) {
    console.warn('[luna caja] no se pudo registrar el incidente', e?.message || e);
  }
  // …y reintento local SOLO del vínculo.
  editarCola(almacen, empresa, (cola) => [...cola.filter((x) => x.seleccion !== seleccion),
    { seleccion, factura: facturaId, intentos: 1, error: mensaje, en: new Date().toISOString() }]);
  return { ok: false, pendiente: true, error: mensaje };
}

/** Reintenta SOLO los vínculos pendientes de ESTA empresa (nunca la factura). */
export async function reintentarPendientes(supabase, { empresa: emp, usuario, almacen = almacenPorDefecto() } = {}) {
  const empresa = dueno(emp, usuario);
  const cola = leerCola(almacen, empresa);
  let hechos = 0;
  for (const x of cola) {
    let error = null;
    try {
      const r = await supabase.rpc('luna28_caja_vincular', { p_seleccion: x.seleccion, p_factura: x.factura });
      error = r.error;
    } catch (e) { error = e; }
    if (!error) hechos++;
    const quitar = !error || esDefinitivo(error) || x.intentos >= 10;
    if (error && esDefinitivo(error)) console.warn('[luna caja] vínculo pendiente rechazado por el servidor', error.message);
    editarCola(almacen, empresa, (actual) => actual.flatMap((y) => {
      if (y.seleccion !== x.seleccion) return [y];
      return quitar ? [] : [{ ...y, intentos: y.intentos + 1, error: String(error?.message || error).slice(0, 300) }];
    }));
  }
  return { hechos, pendientes: leerCola(almacen, empresa).length };
}

export const vinculosPendientes = ({ empresa, usuario, almacen = almacenPorDefecto() } = {}) => leerCola(almacen, dueno(empresa, usuario)).length;

export const CLASES_VINCULO = {
  completa: 'Compró lo cotizado',
  parcial: 'Compró una parte',
  diferente: 'Compró otra pieza',
  equivalente_revisada: 'Equivalente (revisado)',
  completa_adicional: 'Compró lo cotizado y algo más',
  cantidad_desconocida: 'Compró la pieza; cantidad cotizada desconocida (revisar)',
  unidad_distinta: 'Unidad distinta a la cotizada (revisar)',
  pendiente_confirmacion: 'Pendiente de confirmar',
  ambigua: 'Ambigua',
  incorrecta: 'Incorrecta',
  anulada: 'Anulada',
};
