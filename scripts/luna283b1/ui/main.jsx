// Banco de interfaz (2.8.3-B.1): monta los componentes REALES con datos FICTICIOS.
// El «simulador» del backend se imita aquí con reglas mínimas para ver la
// pantalla; la lógica real se prueba en PostgreSQL (scripts/probar-luna283b1.mjs).
import React from 'react';
import { createRoot } from 'react-dom/client';
import '@/index.css';
import { Toaster } from '@/components/ui/toaster';
import { LunaConsentimientoB1 } from '@/components/whatsapp/LunaConsentimientoB1.jsx';
import { LunaSeguimiento } from '@/components/whatsapp/LunaSeguimiento.jsx';

document.title = 'Banco de interfaz Luna 2.8.3-B.1';
const p = new URLSearchParams(location.search);
const vista = p.get('vista') || 'consentimiento';
window.prompt = () => 'Nota de prueba';
window.confirm = () => true;

const estado = {
  aviso: 'SIMULACIÓN — No se enviarán mensajes a clientes.',
  banderas: { simulacion: true, envio_real_solicitudes: false, captura_real: false, seguimiento_real: false },
  proveedor: { nombre: 'Zernio', botones: 'documentado: hasta 3 botones de respuesta, título ≤ 20, id ≤ 256 (Meta)',
    webhook: 'documentado: interactiveType=button_reply, interactiveId = id del botón, quotedMessageId = context.id; firma HMAC; id de evento para duplicados',
    ventana: 'solo dentro de las 24 h de atención (mensaje de sesión)', estado: 'integración real NO activada: probado solo con proveedor ficticio' },
  propuestas_ultimos_7_dias: 3, motivos_no_propuesta: { fuera_de_ventana: 12, sin_cotizacion_valida: 4 },
  real: { solicitudes: 0, solicitudes_simuladas: 0 },
  consentimientos: { positivos: 0, negativos: 0, yo_aviso: 0, vencidos: 0, revocados: 0, suspendidos_revision: 0, consumidos: 0, reales: 0 },
  eventos: { duplicados_evitados: 0, rechazados: 0, texto_libre: 0 }, pruebas_del_simulador: { solicitudes: 0 }, ultimos_eventos_prueba: [],
};
let sim = null; const vistos = new Set(); let respuesta = null;
const botones = [{ opcion: 'si', titulo: 'Sí, escríbanme', ref: 'lc1.' + 'a'.repeat(64) }, { opcion: 'no', titulo: 'No, gracias', ref: 'lc1.' + 'b'.repeat(64) },
  { opcion: 'yo_aviso', titulo: 'Yo les aviso', ref: 'lc1.' + 'c'.repeat(64) }];
let nEv = 0;
function simulador(accion, q) {
  if (accion === 'crear') { sim = { solicitud: 's1', texto: '¿Le gustaría que le escribamos más adelante para saber si pudo resolver con la pieza que le cotizamos?', botones, modo: 'simulacion' }; respuesta = null; return sim; }
  if (accion === 'limpiar') { sim = null; respuesta = null; vistos.clear(); return { ok: true }; }
  if (accion === 'vencer') return { solicitudes: 1, consentimientos: respuesta === 'si' ? 1 : 0 };
  if (accion === 'compra') return { ok: true, efecto: 'compra registrada: el seguimiento se suspende' };
  if (accion === 'consumir') return respuesta === 'si' ? { ok: true } : { ok: false, motivo: respuesta ? 'permiso_' + respuesta : 'sin_consentimiento' };
  const evento_id = q.evento_id || 'sim-ev-' + (++nEv);
  if (vistos.has(evento_id)) return { resultado: 'duplicado', motivo: 'evento_ya_procesado', evento_id };
  vistos.add(evento_id);
  if (accion === 'texto') {
    if (/no me escriban/i.test(q.texto)) { respuesta = 'revocado'; return { resultado: 'texto_libre', motivo: 'no_es_evento_estructurado', efecto: 'revocado', clase: 'no_contacto', evento_id }; }
    return { resultado: 'texto_libre', motivo: 'no_es_evento_estructurado', efecto: 'sin_permiso_afectado', permiso_creado: false, evento_id };
  }
  if (q.variante === 'fuera_de_orden') return { resultado: 'rechazado', motivo: 'fuera_de_orden', evento_id };
  if (q.variante === 'otra_conversacion') return { resultado: 'rechazado', motivo: 'sin_referencia_al_mensaje_original', evento_id };
  const op = botones.find((b) => b.ref === q.ref)?.opcion;
  if (!op) return { resultado: 'rechazado', motivo: 'referencia_desconocida', evento_id };
  if (respuesta === op) return { resultado: 'duplicado', motivo: 'misma_opcion_ya_registrada', evento_id };
  if (respuesta && op === 'si') return { resultado: 'rechazado', motivo: 'negativa_previa_prevalece', evento_id };
  respuesta = op === 'si' ? 'si' : op === 'no' ? 'rechazado' : 'yo_aviso';
  return { resultado: 'aceptado', opcion: op, evento_id };
}
const tarjeta = { id: 'o1', codigo: 'A1B2C3', estado: 'evaluado', decision: 'bloqueado', motivo: 'respuesta_posterior', origen: 'mensaje', cotizador: 'luna',
  cliente: 'Cliente Prueba', cliente_vinculado: true, telefono: '809***0100', producto: 'Kit de arrastre CG 125', momento_precio: '2026-12-15T19:00:00Z',
  horas: 20, minutos_ventana: 120, consentimiento: 'vigente', mensaje: '¡Saludos!', plantilla_id: 'P2', chat: 'chat-1', solicitud_permiso: 'm8', historial: [],
  respuesta_posterior: { hay: true, tipo: 'consentimiento_aparente', ultimo_momento: '2026-12-16T13:00:00Z', ultimo_msg: 'm9', conteo: 1, base: null } };
const panel = { config: { existe: true, modo: 'simulacion', horas_espera: 18, hora_inicio: 9, hora_fin: 18, dias: [1, 2, 3, 4, 5, 6], dias_entre_cliente: 7,
  limite_diario: 20, pausa: false, aprobacion_horas: 4, margen_ventana_min: 60, envio_real_autorizado: false, consentimiento_auto: false,
  solo_plantillas_sistema: true, version: 1, efectiva: {}, plantillas: [], caja_activa: true }, bandeja: [tarjeta], metricas: {}, vendedores: [] };

window.__respuestas = async (nombre, args) => {
  if (nombre === 'luna283b1_estado') return { data: estado, error: null };
  if (nombre === 'luna283b1_simulador') return { data: simulador(args.p_accion, args.p || {}), error: null };
  if (nombre === 'luna27_panel') return { data: panel, error: null };
  if (nombre === 'luna283_respuesta' || nombre === 'luna27_accion') return { data: { estado: 'descartado' }, error: null };
  if (nombre === 'luna283_piloto') return { data: { piloto: { existe: true, estado: 'activo', vigente: true, dias: 7, dia: 1, dias_restantes: 7, participantes: 1 },
    bandera: true, seguimiento: { modo: 'simulacion' }, participantes: [], candidatos: [], metricas: {}, historial: [] }, error: null };
  return null;
};

createRoot(document.getElementById('root')).render(<>{vista === 'consentimiento'
  ? <div className="p-2"><LunaConsentimientoB1 /></div> : <div className="p-2"><LunaSeguimiento /></div>}<Toaster /></>);
window.__listo = true;
