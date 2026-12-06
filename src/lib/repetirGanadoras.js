// Repetir las ganadoras (06/12/2026) · del video de tendencias 2027: «si funcionó,
// súbelo otra vez» a las 2-3 semanas. Lógica pura (sin imports): qué publicaciones
// de «¿Qué publicación vende?» (efectividad_publicaciones) vale la pena repetir y
// para cuándo. La repetición la programa el dueño en el Paso 3, como siempre.
//
// Ganadora = semana completa medida, al menos MIN_UDS_DESPUES unidades vendidas
// después (una sola venta no prueba nada: «0 → 1» era casi todo lo que «subió») y
// más de 20% de unidades por día que antes. Sin repetir ya: si la misma pieza se
// volvió a publicar después, no sale.

export const MIN_UDS_DESPUES = 2;
export const DIAS_PARA_REPETIR = 21;
const RD_MS = 4 * 3600000; // República Dominicana: UTC-4 todo el año

export function ganadorasParaRepetir(filas = [], { maximo = 3 } = {}) {
  const lista = Array.isArray(filas) ? filas : [];
  const ultimaDe = new Map();
  for (const r of lista) {
    const t = Date.parse(r.publicado_at) || 0;
    if (r.producto_id && t > (ultimaDe.get(r.producto_id) || 0)) ultimaDe.set(r.producto_id, t);
  }
  return lista
    .filter((r) => {
      const a = Number(r.uds_dia_antes) || 0, d = Number(r.uds_dia_despues) || 0;
      return r.bundle_id && r.producto_id
        && Number(r.dias_despues) >= 7
        && (Number(r.uds_despues) || 0) >= MIN_UDS_DESPUES
        && d > a * 1.2
        && (Date.parse(r.publicado_at) || 0) >= (ultimaDe.get(r.producto_id) || 0);
    })
    .map((r) => ({ ...r, extra: (Number(r.ventas_despues) || 0) - (Number(r.ventas_antes) || 0) }))
    .sort((x, y) => y.extra - x.extra || (Number(y.vistas) || 0) - (Number(x.vistas) || 0))
    .slice(0, maximo);
}

/**
 * Para cuándo: 3 semanas después de la publicación, a la MISMA hora (hora de RD);
 * si eso ya pasó, mañana a esa hora. Devuelve 'AAAA-MM-DDTHH:MM' (como el Paso 3).
 */
export function fechaRepetir(publicadoAt, ahora = new Date(), dias = DIAS_PARA_REPETIR) {
  const t = Date.parse(publicadoAt);
  if (!Number.isFinite(t)) return null;
  const local = new Date(t - RD_MS); // en UTC se leen la fecha y la hora de RD
  let objetivo = new Date(local.getTime() + dias * 86400000);
  const hoyLocal = new Date(ahora.getTime() - RD_MS);
  const manana = new Date(Date.UTC(hoyLocal.getUTCFullYear(), hoyLocal.getUTCMonth(), hoyLocal.getUTCDate() + 1,
    local.getUTCHours(), local.getUTCMinutes()));
  if (objetivo.getTime() < hoyLocal.getTime()) objetivo = manana;
  return objetivo.toISOString().slice(0, 16);
}
