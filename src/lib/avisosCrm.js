// ============================================================
// avisosCrm — avisos del agente del CRM sin ver, compartidos (16/12/2026)
// ------------------------------------------------------------
// Un solo lugar carga los avisos (notificaciones crm_agente / crm_caliente sin
// ver) con la RED de cada chat, y los reparte a quien los muestre: el círculo
// junto a CRM, «Sales Hub» en el menú, las pestañas del Sales Hub y la lista
// de chats. Pedido del dueño: el aviso tiene que decir DÓNDE está.
// ============================================================
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { TIPOS_AVISO_CRM } from '@/services/notificationsService';

let avisos = [];
let usuario = null;
// (18/12/2026) Solo los avisos de la empresa ACTIVA. El dueño es owner/admin de
// varias empresas y recibe los avisos de todas; mostrarlos en otra empresa
// mezclaba chats de Repuestos Morla dentro de MotoPréstamos.
let empresa = null;
let usos = 0;
let canal = null;
let reloj = null;
const oyentes = new Set();
const oyentesNuevo = new Set();

const publicar = (lista) => { avisos = lista; oyentes.forEach((f) => f(avisos)); };

// La red de cada chat (sales_conversations.platform).
// Nombre de cada empresa del usuario: el aviso dice de cuál es si no es la activa.
let empresas = {};
async function leerEmpresas() {
  const { data, error } = await supabase.rpc('get_mis_empresas');
  if (error) { console.error('[avisosCrm] empresas', error.message); return; }
  empresas = Object.fromEntries((data || []).map((e) => [e.tenant_id, e.nombre]));
}
export const nombreEmpresa = (tenantId) => empresas[tenantId] || 'otra empresa';

async function conRed(lista) {
  const ids = [...new Set(lista.map((a) => a.conversation_id).filter(Boolean))];
  if (!ids.length) return lista;
  const { data, error } = await supabase.from('sales_conversations').select('id, platform').in('id', ids);
  if (error) { console.error('[avisosCrm] red', error.message); return lista; }
  const red = Object.fromEntries((data || []).map((c) => [c.id, c.platform || 'whatsapp']));
  return lista.map((a) => ({ ...a, red: red[a.conversation_id] || null }));
}

export async function recargarAvisosCrm() {
  if (!usuario || !empresa) return;
  const yo = usuario;
  const { data, error } = await supabase.from('notificaciones')
    .select('id, tipo, titulo, mensaje, conversation_id, created_at, tenant_id')
    .eq('user_id', yo).eq('tenant_id', empresa).in('tipo', TIPOS_AVISO_CRM).is('visto_at', null)
    .order('created_at', { ascending: false }).limit(100);
  if (error) { console.error('[avisosCrm]', error.message); return; }
  await leerEmpresas();
  const lista = await conRed(data || []);
  if (usuario === yo) publicar(lista);
}

function arrancar(userId, tenantId) {
  usuario = userId;
  empresa = tenantId;
  recargarAvisosCrm();
  canal = supabase.channel(`avisos-crm-${userId}`)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notificaciones', filter: `user_id=eq.${userId}` }, async ({ new: n }) => {
      if (!TIPOS_AVISO_CRM.includes(n?.tipo) || n?.tenant_id !== empresa) return;
      const [conR] = await conRed([n]);
      publicar([conR, ...avisos.filter((a) => a.id !== n.id)].slice(0, 100));
      oyentesNuevo.forEach((f) => f(conR));
    })
    .subscribe();
  // Otra pestaña pudo darlos por vistos: se recuenta cada 2 min.
  reloj = setInterval(recargarAvisosCrm, 120000);
}

function parar() {
  if (canal) canal.unsubscribe();
  if (reloj) clearInterval(reloj);
  canal = null; reloj = null; usuario = null; empresa = null;
  publicar([]);
}

/** Avisos sin ver del usuario EN LA EMPRESA ACTIVA (cada uno con .red). Mantiene viva la carga mientras alguien lo use. */
export function useAvisosCrm(userId, tenantId, alLlegar) {
  const [lista, setLista] = useState(avisos);
  useEffect(() => {
    if (!userId || !tenantId) return undefined;
    if (usuario && (usuario !== userId || empresa !== tenantId)) parar();
    if (!usuario) arrancar(userId, tenantId);
    usos += 1;
    oyentes.add(setLista);
    setLista(avisos);
    return () => {
      oyentes.delete(setLista);
      usos -= 1;
      if (usos <= 0) { usos = 0; parar(); }
    };
  }, [userId, tenantId]);
  useEffect(() => {
    if (!alLlegar) return undefined;
    oyentesNuevo.add(alLlegar);
    return () => oyentesNuevo.delete(alLlegar);
  }, [alLlegar]);
  return lista;
}

/** Da por vistos esos avisos. Devuelve cuántos marcó la base. */
export async function marcarAvisosVistos(ids) {
  if (!ids?.length) return 0;
  const { data, error } = await supabase.from('notificaciones')
    .update({ visto_at: new Date().toISOString() }).in('id', ids).select('id');
  if (error) throw new Error(error.message);
  const hechos = new Set((data || []).map((d) => d.id));
  publicar(avisos.filter((a) => !hechos.has(a.id)));
  return hechos.size;
}

/** Cuántos avisos hay por red, por chat y en total. */
export function contarAvisos(lista) {
  const porRed = {}; const porChat = {}; let conChat = 0;
  for (const a of lista) {
    if (a.conversation_id) conChat += 1;
    if (a.red) porRed[a.red] = (porRed[a.red] || 0) + 1;
    if (a.conversation_id) porChat[a.conversation_id] = (porChat[a.conversation_id] || 0) + 1;
  }
  // total: todos (el círculo de CRM); conChat: los que tienen chat (pestañas del Sales Hub).
  return { total: lista.length, conChat, porRed, porChat };
}

export const NOMBRE_RED = { whatsapp: 'WhatsApp', tiktok: 'TikTok', instagram: 'Instagram', facebook: 'Messenger' };

// (16/12/2026) El aviso puede ser de una empresa que no es la activa (el chat
// WKL7 era de Morla y el usuario estaba en Morla Vieja): ahí el Sales Hub no
// ve ese chat y «Abrir» no hacía nada. Se cambia a la empresa del aviso
// (recarga, como el selector del menú) y al volver se abre el chat.
const CHAT_PENDIENTE = 'mf:abrir-chat-crm';

/** Abre el chat del aviso; si es de otra empresa, cambia a ella primero. Devuelve 'cambio' si recarga. */
export async function abrirAvisoCrm(aviso, { tenantId, openPanel }) {
  const id = aviso?.conversation_id || null;
  if (id && aviso.tenant_id && tenantId && aviso.tenant_id !== tenantId) {
    sessionStorage.setItem(CHAT_PENDIENTE, id);
    const { error } = await supabase.rpc('cambiar_empresa_activa', { p_tenant: aviso.tenant_id });
    if (error) { sessionStorage.removeItem(CHAT_PENDIENTE); throw new Error(error.message); }
    window.location.reload();
    return 'cambio';
  }
  openPanel('whatsapp-crm', id ? { conversationId: id, t: Date.now() } : null);
  return 'abierto';
}

/** El chat que quedó por abrir al cambiar de empresa (se toma una sola vez). */
export function tomarChatPendiente() {
  const id = sessionStorage.getItem(CHAT_PENDIENTE);
  if (id) sessionStorage.removeItem(CHAT_PENDIENTE);
  return id;
}
