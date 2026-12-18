// Banco de interfaz (2.8.3-B.2/B.3): monta los componentes REALES con datos FICTICIOS.
// Escenarios (?esc=): desactivada (de fábrica) · autorizada · sesion · consentido.
import React from 'react';
import { createRoot } from 'react-dom/client';
import '@/index.css';
import { Toaster } from '@/components/ui/toaster';
import { LunaLaboratorioWhatsApp } from '@/components/whatsapp/LunaLaboratorioWhatsApp.jsx';
import { LunaSeguimiento } from '@/components/whatsapp/LunaSeguimiento.jsx';

const p = new URLSearchParams(location.search);
const vista = p.get('vista') || 'laboratorio';
const esc = p.get('esc') || 'desactivada';
window.prompt = () => 'Nota de prueba';
window.confirm = () => true;

const configurado = esc !== 'desactivada';
const abierta = esc === 'sesion' || esc === 'consentido';
const estado = () => ({
  modos: { simulacion: { activa: true, texto: 'No se enviarán mensajes reales.' }, prueba_interna: { habilitada: configurado, texto: 'Solo número autorizado del propietario.' },
    produccion_comercial: { bloqueada: true, envio_real_solicitudes: false, captura_real: false, seguimiento_real: false } },
  zernio: { cuenta_whatsapp_conectada: true, webhook: 'zernio-webhook con firma HMAC; los botones de Luna se procesan en la base sin despertar al agente' },
  destinatario: { configurado, mascara: configurado ? '***-***-0123' : null, usted_es_el_autorizado: configurado },
  autorizacion_vence: configurado ? '2026-12-18T20:00:00Z' : null,
  ventana: { abierta: configurado, motivo: configurado ? null : 'destinatario_no_configurado', ultimo_mensaje: configurado ? '2026-12-18T19:00:00Z' : null },
  limites: { duracion_min: 30, max_mensajes: 5, destinatarios: 1, reintentos: 0 },
  sesion: abierta ? { id: 's1', estado: window.__cerrada ? 'cerrada' : 'abierta', creada: '2026-12-18T19:10:00Z', vence: '2026-12-18T19:40:00Z', usados: 1, restantes: 4 } : null,
  mensajes: abierta ? [{ tipo: 'solicitud', estado: 'enviado', creado: '2026-12-18T19:11:00Z', id_confirmado: true }] : [],
  eventos: esc === 'consentido' ? [{ resultado: 'aceptado', motivo: null, procesado: '2026-12-18T19:12:00Z', repeticiones: 0 }] : [],
  consentimiento: esc === 'consentido' ? { opcion: 'si', estado: 'vigente', canal: 'whatsapp', verificado: true } : null,
});
const botones = [{ opcion: 'si', titulo: 'Sí, escríbanme', ref: 'lc1.' + 'a'.repeat(64) }, { opcion: 'no', titulo: 'No, gracias', ref: 'lc1.' + 'b'.repeat(64) },
  { opcion: 'yo_aviso', titulo: 'Yo les aviso', ref: 'lc1.' + 'c'.repeat(64) }];
let nEv = 0; let resp = null;
function simulador(accion, q) {
  if (accion === 'crear') { resp = null; return { solicitud: 's1', texto: '¿Le gustaría que le escribamos más adelante para saber si pudo resolver con la pieza que le cotizamos?', botones }; }
  if (accion === 'limpiar') return { ok: true };
  if (accion === 'vendedor') return { ok: true, efecto: 'un vendedor retomó la conversación: el seguimiento se suspende' };
  if (accion === 'vencer') return { solicitudes: 1 };
  if (accion === 'compra') return { ok: true, efecto: 'compra registrada: el seguimiento se suspende' };
  if (accion === 'texto') return { resultado: 'texto_libre', motivo: 'no_es_evento_estructurado', evento_id: 'e' + (++nEv) };
  if (q.variante === 'sin_identificacion') return { resultado: 'rechazado', motivo: 'otro_destinatario', evento_id: 'e' + (++nEv) };
  if (q.variante === 'cambio_conversacion') return { resultado: 'rechazado', motivo: 'sin_referencia_al_mensaje_original', evento_id: 'e' + (++nEv) };
  if (q.variante === 'fuera_de_orden') return { resultado: 'rechazado', motivo: 'fuera_de_orden', evento_id: 'e' + (++nEv) };
  if (q.evento_id) return { resultado: 'duplicado', motivo: 'evento_ya_procesado', evento_id: q.evento_id };
  const op = botones.find((b) => b.ref === q.ref)?.opcion;
  resp = resp || op;
  return { resultado: 'aceptado', opcion: op, evento_id: 'e' + (++nEv) };
}
const tarjeta = { id: 'o1', codigo: 'A1B2C3', estado: 'evaluado', decision: 'bloqueado', motivo: 'sin_consentimiento', origen: 'mensaje', cotizador: 'luna',
  cliente: 'Cliente Prueba', cliente_vinculado: true, telefono: '809***0100', producto: 'Kit de arrastre CG 125', momento_precio: '2026-12-15T19:00:00Z',
  horas: 20, minutos_ventana: 120, consentimiento: 'ninguno', mensaje: '¡Saludos!', plantilla_id: 'P2', chat: 'chat-1', historial: [] };
const panel = { config: { existe: true, modo: 'simulacion', horas_espera: 18, hora_inicio: 9, hora_fin: 18, dias: [1, 2, 3, 4, 5, 6], dias_entre_cliente: 7,
  limite_diario: 20, pausa: false, aprobacion_horas: 4, margen_ventana_min: 60, envio_real_autorizado: false, consentimiento_auto: false,
  solo_plantillas_sistema: true, version: 1, efectiva: {}, plantillas: [], caja_activa: true }, bandeja: [tarjeta], metricas: {}, vendedores: [] };

window.__respuestas = async (nombre, args) => {
  if (nombre === 'luna283b3_laboratorio') { if (args.p_accion === 'cerrar') window.__cerrada = true; return { data: estado(), error: null }; }
  if (nombre === 'luna283b1_simulador') return { data: simulador(args.p_accion, args.p || {}), error: null };
  if (nombre === 'luna27_panel') return { data: panel, error: null };
  return null;
};
window.__funciones = async () => ({ data: { ok: true, estado: 'enviado', id_confirmado: true, restantes: 3 }, error: null });

createRoot(document.getElementById('root')).render(<>{vista === 'laboratorio'
  ? <div className="p-2"><LunaLaboratorioWhatsApp /></div> : <div className="p-2"><LunaSeguimiento /></div>}<Toaster /></>);
window.__listo = true;
