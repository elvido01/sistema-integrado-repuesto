// Luna 3.2.6 — PILOTO POR CANAL. Espejo puro de sql/luna_326_canales.sql (para probarlo sin base). Un canal sin fila propia sigue
// EXACTAMENTE la configuración de siempre (luna_prod.config): así WhatsApp queda al 50 % con 3.2.5 sin tocarlo.
export const MODOS_CANAL = ['anterior', 'simulacion', 'sombra', 'controlado', 'activo'];
export const PROPUESTA_326 = [
  { canal: 'tiktok', modo: 'simulacion', porcentaje: 0, version: 'luna-3.2.6', tope_usd_dia: 1, max_errores_30min: 3, ventana_agrupar_s: 40, emergencia: false },
];
/** config: fila de luna_prod.config; canales: filas de luna_prod.canales de ESA empresa. → { motor, origen, simulacion } */
export function motorDe({ tenant_id, canal, bucket, config, canales = [], asignado = null }) {
  const fila = canales.find((c) => c.tenant_id === tenant_id && c.canal === canal);
  if (fila) {
    const x = { origen: 'canal', version: fila.version };
    if (fila.emergencia || fila.modo === 'anterior') return { motor: 'anterior', ...x };
    if (fila.modo === 'simulacion') return { motor: 'anterior', simulacion: true, ...x }; // el flujo desplegado no cambia; solo laboratorio
    if (fila.modo === 'sombra') return { motor: 'sombra', ...x };
    if (fila.modo === 'activo') return { motor: 'nuevo', ...x };
    return { motor: bucket < fila.porcentaje ? 'nuevo' : 'anterior', ...x };
  }
  const y = { origen: 'empresa' };
  if (!config || config.tenant_id !== tenant_id || config.motor === 'anterior' || !config.canales.includes(canal)) return { motor: 'anterior', ...y };
  if (config.motor === 'sombra') return { motor: 'sombra', ...y };
  if (config.motor === 'activo') return { motor: 'nuevo', ...y };
  if (asignado && (asignado === 'anterior' || config.porcentaje > 0)) return { motor: asignado, ...y };
  return { motor: bucket < config.porcentaje ? 'nuevo' : 'anterior', ...y };
}
