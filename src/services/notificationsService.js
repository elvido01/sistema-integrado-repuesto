import { supabase } from '@/lib/customSupabaseClient';

// (16/12/2026) Los avisos del agente del CRM (contesta tú, cliente esperando) van
// arriba, en el círculo rojo junto a CRM (AvisosCrm), no en la campanita del sistema.
export const TIPOS_AVISO_CRM = ['crm_agente', 'crm_caliente'];
const SIN_CRM = `(${TIPOS_AVISO_CRM.join(',')})`;

/**
 * Count unread notifications for a user.
 */
export async function fetchUnreadCount(userId) {
    const { count, error } = await supabase
        .from('notificaciones')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', userId)
        .not('tipo', 'in', SIN_CRM)
        .is('visto_at', null);

    if (error) throw error;
    return count || 0;
}

/**
 * Fetch recent notifications for a user.
 */
export async function fetchRecent(userId, limit = 10) {
    const { data, error } = await supabase
        .from('notificaciones')
        .select('*')
        .eq('user_id', userId)
        .not('tipo', 'in', SIN_CRM)
        .order('created_at', { ascending: false })
        .limit(limit);

    if (error) throw error;
    return data || [];
}

/**
 * Mark notifications as read.
 */
export async function markAsRead(ids) {
    if (!ids || ids.length === 0) return;

    const { error } = await supabase
        .from('notificaciones')
        .update({ visto_at: new Date().toISOString() })
        .in('id', ids);

    if (error) throw error;
}

/**
 * Trigger server-side check for overdue credit invoices.
 * The DB function creates one notification per overdue client (no duplicates per day).
 */
export async function checkOverdueCredits(userId) {
    const { data, error } = await supabase.rpc('fn_check_creditos_vencidos', { p_user_id: userId });
    if (error) {
        console.error('[Notifications] Error checking overdue credits:', error);
        return 0;
    }
    return data || 0;
}

/**
 * Subscribe to realtime INSERT events on notificaciones.
 * Returns the channel so the caller can unsubscribe.
 */
export function subscribeRealtime(userId, onInsert) {
    const channel = supabase
        .channel('notificaciones-realtime')
        .on(
            'postgres_changes',
            {
                event: 'INSERT',
                schema: 'public',
                table: 'notificaciones',
                filter: `user_id=eq.${userId}`,
            },
            (payload) => {
                onInsert(payload.new);
            }
        )
        .subscribe();

    return channel;
}
