// Luna 3.2.6 — filas de «Oportunidades sin atender». Puro (lo usan la pantalla y las pruebas): recibe conversaciones y mensajes YA
// filtrados por empresa (RLS) y calcula qué quedó pendiente con el MISMO clasificador del agente. No escribe ni envía.
import { historialDe } from '../luna2924/produccion.mjs';
import { plano } from '../luna29/texto.mjs';
import { piezasNombradas } from '../luna29/intencion.mjs';
import { CONCEPTOS, CONCEPTOS_CANAL } from '../luna29/diccionario.mjs';
import { clasificarConversacion, ETIQUETAS, accionPara } from './pendientes.mjs';
import { estadoEnvio } from './envios.mjs';
import { entradaDe, puedeResponder } from './canales.mjs';

const TODOS = [...CONCEPTOS, ...CONCEPTOS_CANAL];
export const FILTROS = [
  ['todas', 'Abiertas', (f) => f.abierta], ['tiktok', 'TikTok', (f) => f.canal === 'tiktok' && f.abierta],
  ['sin_respuesta', 'Sin respuesta', (f) => f.abierta && f.sin_respuesta], ['vendedor', 'Esperando vendedor', (f) => f.estado === 'esperando_vendedor'],
  ['precio', 'Esperando precio', (f) => f.estado === 'esperando_precio'], ['fallo', 'Fallo de envío', (f) => f.estado === 'envio_fallido'],
  ['compromiso', 'Compromiso pendiente', (f) => ['compromiso_vencido', 'esperando_confirmacion'].includes(f.estado)],
  ['video', 'Video sin identificar', (f) => f.abierta && f.video_sin_identificar], ['resueltas', 'Resueltas', (f) => f.estado === 'resuelta'],
];
const ORDEN = { alta: 0, media: 1, baja: 2, ninguna: 3 };

/** conv: sales_conversations; mensajes: sales_messages en orden; accion: última de crm_agente_acciones; registrada: fila de luna326_oportunidades (si ya existe). */
export function filaDe({ conv, mensajes = [], accion = null, registrada = null, resuelta = null, responsables = new Map(), ahora = Date.now() }) {
  const porId = new Map(mensajes.map((m) => [m.id, m]));
  const hist = historialDe(mensajes).map((h) => { const m = porId.get(h.id); return { ...h, media_url: m?.media_url || null, ...(h.quien !== 'cliente' ? { envio: estadoEnvio({ fila: m }) } : {}) }; });
  const c = clasificarConversacion(hist, { ahora, resuelta });
  const cliente = hist.filter((h) => h.quien === 'cliente'), propios = cliente.slice(-8).map((h) => entradaDe(h));
  const texto = propios.map((e) => e.texto_cliente).filter(Boolean).join('\n');
  const piezas = [...new Set(piezasNombradas(plano(texto), TODOS).map((p) => p.nombre || p))].filter((x) => typeof x === 'string').slice(0, 4);
  const video = propios.some((e) => e.clase === 'video');
  return { id: conv.id, canal: conv.platform, cliente: conv.customer_name || 'Cliente', fecha: conv.last_message_at || null, desde: c.desde, esperando_ms: c.esperando_ms, estado: c.estado, etiqueta: ETIQUETAS[c.estado], abierta: c.abierta,
    porque: c.porque, prioridad: c.prioridad, ultima_solicitud: c.ultima_solicitud || registrada?.solicitud || null, producto: registrada?.solicitudes?.map((s) => s.pieza).filter(Boolean).join(', ') || piezas.join(', ') || null, moto: registrada?.moto || null, texto,
    responsable: responsables.get(registrada?.responsable || conv.assigned_to) || (c.humano_activo ? 'Persona que la atiende' : null),
    motivo_omision: registrada?.motivo_omision || (accion && accion.decision !== 'respondio' ? accion.motivo : null) || null, hallazgos: registrada?.hallazgos || [], sugerencia: registrada?.sugerencia?.texto || null, accion: registrada?.accion_recomendada || accionPara(c.estado),
    video_sin_identificar: video && !piezas.length, sin_respuesta: c.abierta && !hist.some((h) => h.quien !== 'cliente' && h.cuando > (c.desde || 0) && !['fallida', 'desconocida'].includes(h.envio?.estado)), ventana: puedeResponder({ canal: conv.platform, historial: hist, ahora }), registrada: registrada?.id || null };
}
/** Estados de la bandeja guardada (sql/luna_326a_cierre.sql). El color y el orden son de la pantalla. */
export const ESTADOS_BANDEJA = { pendiente_respuesta: 'Pendiente de respuesta', esperando_vendedor: 'Esperando vendedor', esperando_identificacion: 'Esperando identificación', esperando_precio: 'Esperando precio', esperando_disponibilidad: 'Esperando disponibilidad',
  esperando_cliente: 'Esperando cliente', compromiso_pendiente: 'Compromiso pendiente', envio_fallido: 'Envío fallido', resuelta: 'Resuelta', descartada: 'Descartada justificadamente' };
/**
 * Qué puede hacer cada papel (la base lo vuelve a exigir: sql/luna_326a_cierre.sql). f = fila guardada, yo = id de la persona,
 * edita = tiene permiso de EDITAR el CRM. Sin papel o sin edición: nada. Vendedor: toma lo libre y trabaja solo lo suyo.
 */
export function permisosDe(papel, f, yo, edita = false) {
  const jefe = !!edita && ['administrador', 'supervisor'].includes(papel), vende = !!edita && papel === 'vendedor', mia = !!yo && f.responsable === yo, trabaja = jefe || (vende && mia);
  return { tomar: f.abierta && !mia && (jefe || (vende && !f.responsable)), asignar: f.abierta && jefe, estado: f.abierta && trabaja, resolver: f.abierta && trabaja, descartar: f.abierta && jefe, reabrir: !f.abierta && jefe };
}
export const ordenarFilas = (fs) => [...fs].sort((a, b) => Number(b.abierta) - Number(a.abierta) || ORDEN[a.prioridad] - ORDEN[b.prioridad] || b.esperando_ms - a.esperando_ms);
export const espera = (ms) => { const h = ms / 3600e3; return !ms ? '—' : h < 1 ? `${Math.max(1, Math.round(ms / 60e3))} min` : h < 48 ? `${Math.round(h)} h` : `${Math.round(h / 24)} días`; };
