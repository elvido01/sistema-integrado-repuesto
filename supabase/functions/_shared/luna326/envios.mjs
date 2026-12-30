// Luna 3.2.6 — QUÉ PASÓ DE VERDAD con una respuesta. «status = sent» en sales_messages significa «el proveedor la aceptó», no
// «el cliente la recibió». Un fallo o una duda nunca cuenta como atención, y una duda NUNCA se reenvía sola.
export const ESTADOS_ENVIO = ['propuesta', 'autorizada', 'enviada_al_proveedor', 'aceptada', 'entregada', 'fallida', 'desconocida'];
const ATENDIDO = new Set(['aceptada', 'entregada']);
const TEMPORAL = /\b(?:429|50[0234]|rate.?limit|temporar)/i;
const INCIERTO = /timeout|timed out|abort|network|fetch failed|socket|ECONN|sin respuesta/i;

/** Estado de una respuesta a partir de la fila de sales_messages (o de una decisión que no se mandó). */
export function estadoEnvio({ fila = null, autorizada = false, respuestaProveedor = undefined, error = null, simulacion = false } = {}) {
  if (simulacion || !fila) return { estado: autorizada ? 'autorizada' : 'propuesta', atendido: false, reintento: 'no aplica' };
  const pr = respuestaProveedor ?? fila.provider_response ?? null, raw = fila.raw_data || {};
  const e = String(error || raw.dispatch_error || pr?.error || '');
  if (raw.entregado_en || fila.status === 'delivered' || fila.status === 'read') return { estado: 'entregada', atendido: true, reintento: 'no' };
  if (e && INCIERTO.test(e)) return { estado: 'desconocida', atendido: false, reintento: 'nunca automático: el proveedor pudo haberla recibido; lo revisa una persona', error: e.slice(0, 160) };
  if (fila.status === 'failed' || e) return { estado: 'fallida', atendido: false, reintento: TEMPORAL.test(e) ? 'manual, con la MISMA llave de idempotencia' : 'no: corregir la causa', error: e.slice(0, 160) || null };
  if (fila.status === 'sent') return pr?.success === true || pr?.data?.messageId || fila.external_message_id ? { estado: 'aceptada', atendido: true, reintento: 'no' }
    : { estado: 'enviada_al_proveedor', atendido: false, reintento: 'no' };
  if (fila.status === 'queued') return { estado: 'autorizada', atendido: false, reintento: 'no' };
  return { estado: 'desconocida', atendido: false, reintento: 'nunca automático' };
}
export const fueAtendido = (e) => ATENDIDO.has(e?.estado);

/** Un webhook repetido (mismo id del proveedor) o dos llamadas por el mismo mensaje dan UNA respuesta. */
export function filtroDuplicados(vistos = new Set()) {
  return { nuevo(m) { const k = [m.tenant_id, m.canal, m.externo || m.id].join('|'); if (vistos.has(k)) return false; vistos.add(k); return true; }, vistos };
}
/** Fuera de orden: manda la hora del cliente, no la de llegada; sin duplicados. */
export function ordenar(mensajes) {
  const f = filtroDuplicados();
  return [...mensajes].sort((a, b) => a.cuando - b.cuando || String(a.id).localeCompare(String(b.id))).filter((m) => f.nuevo(m));
}
export const llaveEnvio = ({ tenant_id, conversacion, mensaje_id }) => `luna326|${tenant_id}|${conversacion}|${mensaje_id}`;
