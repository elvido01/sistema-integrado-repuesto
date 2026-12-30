// Luna 3.2.6 — un mensaje real de un canal con piloto PROPIO (hoy TikTok), de punta a punta, dentro de crm-agente. Se usa SOLO si la base
// dice origen=«canal» (sql/luna_326_canales.sql, sin aplicar): sin esa fila, crm-agente sigue por el camino de siempre.
// Reutiliza atenderMotorNuevo (candado, memoria, fotos, conocimiento, GPT-6 Luna, bitácora); solo le cambia el orquestador por el del canal.
//   protegido → nadie contesta · persona atendiendo → sugerencia interna · frenado o cerrado → la solicitud queda en la bandeja
//   enviado → se guarda lo que dijo el proveedor; un fallo o una duda NUNCA se reenvía solo.
import { orquestarCanal, VERSION_326 } from './turno.mjs';
import { estadoEnvio, fueAtendido } from './envios.mjs';
import { abrirFotoCanal } from './fotos.mjs';
import { depsVideoPropio } from './fuentes-video.mjs';
import { piezasNombradas } from '../luna29/intencion.mjs';
import { plano } from '../luna29/texto.mjs';
import { TODOS } from './catalogo.mjs';

const PERSONA = /persona est[aá] atendiendo|agente pausado en esta/i;
const TOPE = /veces hoy en esta conversaci|tope diario/i;

/** ¿Este canal tiene piloto propio? null = seguir como siempre (canal sin fila, función sin instalar, error, simulación, comentario o la base tarda: nunca retrasa al motor activo). */
export async function canalPropio(admin, conversationId, canales = ['tiktok'], { messageId = null, limiteMs = 1500 } = {}) {
  let reloj;
  try { return await Promise.race([buscarCanal(admin, conversationId, canales, messageId), new Promise((ok) => { reloj = setTimeout(() => ok(null), limiteMs); })]); } finally { clearTimeout(reloj); }
}
async function buscarCanal(admin, conversationId, canales, messageId) {
  try {
    const { data: c } = await admin.from('sales_conversations').select('id, tenant_id, platform').eq('id', conversationId).maybeSingle();
    if (!c || !canales.includes(c.platform)) return null;
    const { data, error } = await admin.rpc('luna_prod_motor_para', { p_conversation_id: conversationId });
    if (error || data?.origen !== 'canal' || data.simulacion || !['nuevo', 'sombra'].includes(data.motor)) return null;
    // Los comentarios públicos siguen siempre con el motor anterior.
    if (messageId) { const { data: m, error: em } = await admin.from('sales_messages').select('id, message_type').eq('id', messageId).maybeSingle(); if (em || m?.message_type === 'comment') return null; }
    return { ...data, tenant_id: c.tenant_id, canal: c.platform };
  } catch { return null; }
}

/** Justo antes de enviar: ¿sigue siendo Luna quien contesta aquí? Si alguien apagó el canal mientras pensaba (o no se puede saber), no sale nada. */
export async function sigueEnElCanal(admin, conversationId) {
  try { const { data, error } = await admin.rpc('luna_prod_motor_para', { p_conversation_id: conversationId }); return !error && data?.origen === 'canal' && data.motor === 'nuevo'; } catch { return false; }
}

/** Piezas que el cliente nombró en ESTE mensaje: solo esas pueden volver a abrir algo que una persona ya cerró. */
export const mencionadasEn = (texto) => [...new Set(piezasNombradas(plano(texto || ''), TODOS).map((p) => (typeof p === 'string' ? p : p.nombre)).filter(Boolean))];

/** Lo que el motor de producción necesita para hablar por este canal. */
export function depsCanal(base, { admin, tenant_id, canal, humanoActivo = false }) {
  const video = new Map();
  const leer = async (id) => { if (!video.has(id)) { const { data, error } = await admin.rpc('luna326_video', { p_tenant: tenant_id, p_canal: canal, p_publicacion: id }); if (error) throw new Error(error.message); video.set(id, data || {}); } return video.get(id); };
  // Fotos: TikTok manda varias seguidas (T05: tres) y con el tipo mal declarado; WhatsApp sigue con dos por turno y su camino.
  return { ...base, version: VERSION_326, fotosPorTurno: 3, abrirFoto: abrirFotoCanal, videosVistos: video, orquestar: (e) => orquestarCanal(e, { canal, humanoActivo, videos: { ...depsVideoPropio(base?.videoPropio, base?.analizarPortada), propias: async (id) => (await leer(id)).propia || null, asociaciones: async (id) => (await leer(id)).asociaciones || [] } }) };
}

/**
 * F = lo que aporta crm-agente: { motor(args, deps), base, puede(accionId?), enviar(p, accionId, texto, extra), avisar(cliente, motivo, texto, titulo), revisar(texto, faltaModelo), esperar(ms) }
 * → { fin, ... } (para la bitácora y las pruebas)
 */
export async function atenderCanal({ admin, conversationId, messageId, sel, espera = 0 }, F) {
  const { tenant_id, canal } = sel;
  const oportunidad = async (o, extra = {}) => {
    if (!o) return null;
    const { data, error } = await admin.rpc('luna326_oportunidad', { p_tenant: tenant_id, p_conversation_id: conversationId, p_message_id: messageId, p: { ...o, ...extra, mencionadas: mencionadasEn(o.solicitud) } });
    if (error) console.error('[luna326] oportunidad', error.message);
    return data || null;
  };
  // Contacto protegido por una persona: ni se lee con IA. Si no se puede saber, tampoco (falla cerrada).
  const { data: pre, error: ec } = await admin.rpc('luna_contexto_previo', { p_conversation_id: conversationId, p_message_id: messageId });
  if (ec || pre?.protegido) return { fin: ec ? 'sin_contexto' : 'protegido' };
  if (espera > 0) await F.esperar(espera);

  let p = await F.puede(null);
  const humano = !p?.actuar && PERSONA.test(String(p?.motivo || '')), tope = !p?.actuar && TOPE.test(String(p?.motivo || ''));
  if (!p?.actuar && !humano && !tope) return { fin: 'frenado', motivo: p?.motivo || 'sin permiso' };

  // Reserva (índice único por mensaje): un webhook repetido no da dos respuestas.
  const { data: reserva, error: er } = await admin.from('crm_agente_acciones').insert({ tenant_id, conversation_id: conversationId, message_id: messageId, modo: p.modo || 'auto', decision: 'omitido', motivo: 'procesando',
    pregunta: String(p.pregunta || '').slice(0, 1000) }).select('id').single();
  if (er) return { fin: 'duplicado' };
  const accionId = reserva.id, intencion = 'luna_326';
  const cerrar = async (campos) => { const { data, error } = await admin.from('crm_agente_acciones').update({ intencion, modelo: 'gpt-6-luna', ...campos }).eq('id', accionId).select('id'); if (error || !data?.length) console.error('[luna326] no se cerró la acción', error?.message); };
  let r = null;
  const marcar = async (ok, msg, err, avisado = false) => { if (!r?.decision_id) return; const { error } = await admin.rpc('luna_prod_marcar_envio', { p_decision_id: r.decision_id, p_enviado: ok, p_message_id: msg, p_error: err, p_avisado: avisado }); if (error) console.error('[luna326] marcar envío', error.message); };
  const salud = async () => { const { error } = await admin.rpc('luna_prod_salud_canal', { p_tenant: tenant_id, p_canal: canal }); if (error) console.error('[luna326] salud', error.message); };

  try {
    const deps = depsCanal(F.base, { admin, tenant_id, canal, humanoActivo: humano });
    for (let vuelta = 0; ; vuelta++) {
      r = await F.motor({ conversationId, messageId, modo: 'nuevo' }, deps);
      if (!r.ocupado || r.decision_id || vuelta >= 12) break;
      await F.esperar(5000);
    }
    // Lo que Luna no supo queda como PREGUNTA para el administrador (propuesta, nunca aprobada): el video y, si se sabe, la pieza.
    for (const [id, v] of deps.videosVistos) if (r.ok && !v.propia && !(v.asociaciones || []).some((a) => a.estado === 'aprobada')) {
      const x = (r.propuesta_aprendizaje || []).find((y) => y.publicacion_id === id), base = { canal, publicacion_id: id, dijo: r.oportunidad?.solicitud || null, evidencia: { fuente: 'conversación', mensaje_id: messageId } };
      for (const codigo of x?.codigos?.length ? x.codigos : [null]) { const { error } = await admin.rpc('luna326_video_proponer', { p_tenant: tenant_id, p: { ...base, ...(x ? { pieza: x.pieza, marca: x.marca, modelo: x.modelo, codigo } : {}) } }); if (error) console.error('[luna326] video', error.message); }
    }
    if (r.ocupado || r.duplicado) { await cerrar({ motivo: 'Luna 3.2.6: ' + r.motivo }); return { fin: 'duplicado' }; }
    if (!r.ok) {
      await oportunidad({ estado: 'esperando_vendedor', prioridad: 'alta', solicitud: p.pregunta || null, motivo: 'Luna tuvo un error y no contestó', accion_recomendada: 'Contestarle.' });
      await cerrar({ decision: 'error', motivo: 'Luna 3.2.6: ' + r.error }); await F.avisar(p.cliente, 'el agente tuvo un error y no contestó'); await salud();
      return { fin: 'error', error: r.error };
    }
    const op = r.oportunidad || null;
    if (r.llego_otro) { await cerrar({ motivo: 'Luna 3.2.6: el cliente escribió otra vez' }); await marcar(false, null, null); return { fin: 'llego_otro' }; }
    if (r.accion === 'omitir' || tope || (!r.texto && r.accion !== 'derivar')) {
      const motivo = tope ? p.motivo : r.motivo || 'no hace falta contestar';
      await oportunidad(op, tope && op ? { estado: 'esperando_vendedor', motivo_omision: motivo, sugerencia: r.texto ? { accion: r.accion, texto: r.texto, para: 'equipo' } : op.sugerencia } : {});
      await cerrar({ decision: op ? 'omitido' : 'no_responder', respuesta: r.sugerencia_interna?.texto || null, motivo: 'Luna 3.2.6: ' + motivo }); await marcar(false, null, null); await salud();
      if (tope) await F.avisar(p.cliente, motivo, r.texto);
      return { fin: 'omitido', motivo, oportunidad: op, sugerencia: r.sugerencia_interna || null };
    }
    let envio = null, callado = null;
    if (r.texto) {
      const rv = await F.revisar(r.texto, !!r.falta_modelo);
      if (!rv.ok) callado = 'revisión antes de enviar: ' + rv.motivo; else if (rv.texto) r.texto = rv.texto;
      if (!callado) { p = { ...p, ...(await F.puede(accionId)) }; if (!p.actuar) callado = 'al enviar: ' + (p.motivo || 'sin permiso'); } // pudo contestar una persona mientras tanto
      if (!callado && !(await sigueEnElCanal(admin, conversationId))) callado = 'al enviar: apagaron el motor nuevo de este canal';
      if (!callado) {
        const e = await F.enviar(p, accionId, r.texto, { motor: 'luna-2924', version: VERSION_326, decision_id: r.decision_id, accion: r.accion });
        envio = { ...estadoEnvio({ fila: { status: e.ok ? 'sent' : 'failed', external_message_id: e.ok ? e.message_id : null }, error: e.ok ? null : e.error || 'no salió' }), message_id: e.message_id || null };
      }
    }
    const salio = fueAtendido(envio), avisa = r.accion === 'derivar' && (r.aviso_nuevo || r.forzado_humano);
    if (callado || (envio && !salio)) {
      const motivo = callado || (envio.estado === 'desconocida' ? 'no se sabe si TikTok recibió la respuesta: revisar antes de volver a escribir' : 'la respuesta no salió: ' + envio.error);
      await oportunidad(op || { solicitud: p.pregunta || null }, { estado: envio ? 'envio_fallido' : 'esperando_vendedor', prioridad: 'alta', motivo_omision: motivo, sugerencia: { accion: r.accion, texto: r.texto, para: 'equipo' } });
      await marcar(false, envio?.message_id || null, motivo); await cerrar({ decision: envio ? 'error' : 'omitido', respuesta: r.texto, motivo: 'Luna 3.2.6: ' + motivo, enviado_message_id: envio?.message_id || null });
      if (!envio && /apagaron/.test(motivo)) await F.avisar(p.cliente, 'se apagó el motor nuevo mientras preparaba la respuesta: contéstale tú', r.texto);
      if (envio) await F.avisar(p.cliente, envio.estado === 'desconocida' ? motivo : 'el agente contestó pero el mensaje NO SALIÓ: contéstale tú', r.texto);
      await salud(); return { fin: envio ? envio.estado : 'callado', motivo, envio };
    }
    await oportunidad(op, r.accion === 'derivar' && op ? { estado: 'esperando_vendedor' } : {});
    let avisado = false;
    if (avisa) avisado = !!(await F.avisar(p.cliente, String(r.resumen_interno || r.motivo || 'necesita una persona').slice(0, 400), r.texto, `🤖 Luna pasa el caso: ${p.cliente || 'un cliente'}`));
    await marcar(salio, envio?.message_id || null, null, avisado);
    await cerrar({ decision: r.accion === 'derivar' ? 'escalo' : 'respondio', respuesta: r.texto || null, motivo: 'Luna 3.2.6: ' + (r.accion === 'derivar' ? String(r.resumen_interno || r.motivo || 'necesita una persona').slice(0, 300) : r.accion), enviado_message_id: envio?.message_id || null });
    await salud();
    return { fin: r.accion, envio, oportunidad: op };
  } catch (e) {
    const m = String(e?.message || e).slice(0, 300);
    await oportunidad({ estado: 'esperando_vendedor', prioridad: 'alta', solicitud: p?.pregunta || null, motivo: 'Luna tuvo un error: ' + m.slice(0, 120), accion_recomendada: 'Contestarle.' }).catch(() => {});
    await cerrar({ decision: 'error', motivo: 'Luna 3.2.6: ' + m }); await F.avisar(p?.cliente, 'el agente tuvo un error y no contestó'); await salud();
    return { fin: 'error', error: m };
  }
}
