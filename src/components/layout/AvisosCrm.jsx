// ============================================================
// AvisosCrm — círculo rojo junto a «CRM» en el menú (16/12/2026)
// ------------------------------------------------------------
// Pedido del dueño: los avisos del agente («Contesta tú», cliente esperando)
// no se veían a tiempo en la campanita de abajo, mezclados con los del
// sistema. Aquí van aparte, arriba y en rojo. Clic en el círculo → lista;
// clic en un aviso → abre ese chat en el Sales Hub y lo da por visto.
// La campanita ya no los cuenta (TIPOS_AVISO_CRM en notificationsService).
// ============================================================
import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { supabase } from '@/lib/customSupabaseClient';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { usePanels } from '@/contexts/PanelContext';
import { useToast } from '@/components/ui/use-toast';
import { TIPOS_AVISO_CRM } from '@/services/notificationsService';

const hace = (fecha) => {
  const min = Math.floor((Date.now() - new Date(fecha).getTime()) / 60000);
  if (min < 1) return 'ahora';
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h} h`;
  return new Date(fecha).toLocaleDateString('es-DO', { day: '2-digit', month: 'short' });
};

export default function AvisosCrm({ compacto = false }) {
  const { user } = useAuth();
  const { openPanel } = usePanels();
  const { toast } = useToast();
  const [avisos, setAvisos] = useState([]);
  const [abierto, setAbierto] = useState(false);
  // Nombre de canal propio por instancia: el menú puede montarlo dos veces (abierto/cerrado).
  const [sufijo] = useState(() => Math.random().toString(36).slice(2, 8));
  const userId = user?.id;

  const cargar = useCallback(async () => {
    if (!userId) return;
    const { data, error } = await supabase.from('notificaciones')
      .select('id, tipo, titulo, mensaje, conversation_id, created_at')
      .eq('user_id', userId).in('tipo', TIPOS_AVISO_CRM).is('visto_at', null)
      .order('created_at', { ascending: false }).limit(50);
    if (error) { console.error('[AvisosCrm]', error.message); return; }
    setAvisos(data || []);
  }, [userId]);

  useEffect(() => { cargar(); }, [cargar]);

  // En vivo: cada aviso nuevo del CRM suma al círculo y sale un aviso en pantalla.
  useEffect(() => {
    if (!userId) return undefined;
    const canal = supabase.channel(`avisos-crm-${userId}-${sufijo}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notificaciones', filter: `user_id=eq.${userId}` }, ({ new: n }) => {
        if (!TIPOS_AVISO_CRM.includes(n?.tipo)) return;
        setAvisos((prev) => [n, ...prev.filter((a) => a.id !== n.id)].slice(0, 50));
        toast({ title: n.titulo || 'Aviso del CRM', description: n.mensaje || '', variant: 'destructive' });
      })
      .subscribe();
    // Otra pestaña o la campanita pudieron darlos por vistos: se recuenta cada 2 min.
    const reloj = setInterval(cargar, 120000);
    return () => { canal.unsubscribe(); clearInterval(reloj); };
  }, [userId, sufijo, toast, cargar]);

  const marcarVistos = async (ids) => {
    if (!ids.length) return true;
    const { data, error } = await supabase.from('notificaciones')
      .update({ visto_at: new Date().toISOString() }).in('id', ids).select('id');
    if (error || !data?.length) {
      toast({ title: 'No se pudo marcar como visto', description: error?.message || 'Inténtalo otra vez.', variant: 'destructive' });
      return false;
    }
    const hechos = new Set(data.map((d) => d.id));
    setAvisos((prev) => prev.filter((a) => !hechos.has(a.id)));
    return true;
  };

  const abrir = async (aviso) => {
    setAbierto(false);
    openPanel('whatsapp-crm', aviso.conversation_id ? { conversationId: aviso.conversation_id, t: Date.now() } : null);
    await marcarVistos([aviso.id]);
  };

  if (!avisos.length) return null;
  const n = avisos.length;

  return (
    <>
      <span
        role="button"
        tabIndex={0}
        title={`${n} aviso${n === 1 ? '' : 's'} del CRM: clic para verlos`}
        onClick={(e) => { e.stopPropagation(); setAbierto((v) => !v); }}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); setAbierto((v) => !v); } }}
        className={compacto
          ? 'absolute -top-1 -left-1 min-w-4 h-4 px-1 rounded-full text-[9px] font-black flex items-center justify-center bg-red-500 text-white shadow ring-2 ring-white animate-pulse'
          : 'min-w-5 h-5 px-1.5 rounded-full text-[10px] font-black flex items-center justify-center bg-red-500 text-white shadow-sm shadow-red-200 animate-pulse cursor-pointer'}
      >
        {n > 99 ? '99+' : n}
      </span>
      {abierto && createPortal(
        <>
          <div className="fixed inset-0 z-[100] bg-black/10" onClick={() => setAbierto(false)} />
          <div className="fixed left-1/2 top-20 z-[101] w-[92%] max-w-md -translate-x-1/2 overflow-hidden rounded-xl border border-red-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b bg-red-50 px-4 py-2.5">
              <span className="text-xs font-bold uppercase tracking-wider text-red-700">Avisos del CRM ({n})</span>
              <button type="button" className="text-[11px] font-semibold text-red-700 hover:underline"
                onClick={() => marcarVistos(avisos.map((a) => a.id))}>
                Marcar todos vistos
              </button>
            </div>
            <div className="max-h-[60vh] divide-y overflow-y-auto">
              {avisos.map((a) => (
                <button key={a.id} type="button" onClick={() => abrir(a)}
                  className="block w-full px-4 py-3 text-left hover:bg-red-50/60">
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-sm font-bold leading-tight text-gray-900">{a.titulo}</p>
                    <span className="whitespace-nowrap text-[10px] font-bold text-gray-400">{hace(a.created_at)}</span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-gray-600">{a.mensaje}</p>
                </button>
              ))}
            </div>
            <div className="border-t bg-gray-50 px-4 py-2 text-center text-[11px] text-gray-500">
              Clic en un aviso para abrir ese chat en el Sales Hub
            </div>
          </div>
        </>,
        document.body,
      )}
    </>
  );
}
