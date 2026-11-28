// Avisos de la campanita en la app (28/11/2026).
// Los da app_mis_avisos() (sql/avisos_app_conversacion.sql): los de la persona
// en la empresa activa, y si el aviso es de una conversación, su red y cliente.
import { supabase } from '@/src/supabase/client';

export type Aviso = {
  id: string;
  tipo: string | null;
  titulo: string | null;
  mensaje: string | null;
  created_at: string;
  visto_at: string | null;
  conversation_id: string | null;
  platform: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  customer_external_id: string | null;
};

export async function cargarAvisos(limite = 60): Promise<Aviso[]> {
  const { data, error } = await supabase.rpc('app_mis_avisos', { p_limite: limite });
  if (error) throw new Error(error.message);
  return (Array.isArray(data) ? data : []) as Aviso[];
}

/** Marca vistos (uno o varios). Devuelve cuántos cambió. */
export async function marcarVistos(ids: string[]): Promise<number> {
  if (!ids.length) return 0;
  const { data, error } = await supabase.from('notificaciones')
    .update({ visto_at: new Date().toISOString() })
    .in('id', ids).is('visto_at', null).select('id');
  if (error) throw new Error(error.message);
  return data?.length || 0;
}

/**
 * Número de WhatsApp del cliente para wa.me (solo dígitos, con 1 delante si es
 * de RD con 10 dígitos). Un id interno de WhatsApp ("DO.3786…", @lid) no es
 * número: null, y se busca el chat por el nombre.
 */
export function numeroWhatsApp(a: Pick<Aviso, 'customer_phone' | 'customer_external_id'>): string | null {
  for (const v of [a.customer_phone, a.customer_external_id]) {
    const s = String(v || '').trim();
    if (!/^\+?[\d\s()\-.]+$/.test(s)) continue;
    let d = s.replace(/\D/g, '');
    if (d.length === 10 && /^(809|829|849)/.test(d)) d = `1${d}`;
    if (d.length >= 8 && d.length <= 15) return d;
  }
  return null;
}

export const NOMBRE_RED: Record<string, string> = {
  whatsapp: 'WhatsApp', instagram: 'Instagram', facebook: 'Messenger', tiktok: 'TikTok',
};

/** "hace 5 min", "hoy 3:40 PM", "27/11 9:15 AM" */
export function cuando(iso: string): string {
  const d = new Date(iso);
  const min = Math.round((Date.now() - d.getTime()) / 60000);
  if (min < 1) return 'ahora';
  if (min < 60) return `hace ${min} min`;
  const hora = d.toLocaleTimeString('es-DO', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Santo_Domingo' });
  const dia = d.toLocaleDateString('en-CA', { timeZone: 'America/Santo_Domingo' });
  const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santo_Domingo' });
  if (dia === hoy) return `hoy ${hora}`;
  const [, m, dd] = dia.split('-');
  return `${dd}/${m} ${hora}`;
}
