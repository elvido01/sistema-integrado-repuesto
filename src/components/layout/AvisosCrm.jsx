// ============================================================
// AvisosCrm — círculo rojo junto a «CRM» en el menú (16/12/2026)
// ------------------------------------------------------------
// Pedido del dueño: los avisos del agente («Contesta tú», cliente esperando)
// no se veían a tiempo en la campanita de abajo, mezclados con los del
// sistema. Aquí van aparte, arriba y en rojo, diciendo DÓNDE: cada aviso
// lleva su red (TikTok, WhatsApp…) y el número sale también en «Sales Hub»,
// en las pestañas del Sales Hub y en el chat (ver src/lib/avisosCrm.js).
// Clic en el círculo → lista; clic en un aviso → abre ese chat y lo da por visto.
// ============================================================
import React, { useCallback, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { usePanels } from '@/contexts/PanelContext';
import { useToast } from '@/components/ui/use-toast';
import { useAvisosCrm, marcarAvisosVistos, contarAvisos, NOMBRE_RED, abrirAvisoCrm, nombreEmpresa } from '@/lib/avisosCrm';

const hace = (fecha) => {
  const min = Math.floor((Date.now() - new Date(fecha).getTime()) / 60000);
  if (min < 1) return 'ahora';
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h} h`;
  return new Date(fecha).toLocaleDateString('es-DO', { day: '2-digit', month: 'short' });
};

const COLOR_RED = {
  tiktok: 'bg-slate-900 text-white',
  whatsapp: 'bg-emerald-100 text-emerald-800',
  instagram: 'bg-pink-100 text-pink-800',
  facebook: 'bg-blue-100 text-blue-800',
};

export const EtiquetaRed = ({ red }) => (red
  ? <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${COLOR_RED[red] || 'bg-slate-100 text-slate-700'}`}>{NOMBRE_RED[red] || red}</span>
  : null);

export default function AvisosCrm({ compacto = false }) {
  const { user, tenantId } = useAuth();
  const { openPanel } = usePanels();
  const { toast } = useToast();
  const [abierto, setAbierto] = useState(false);

  const alLlegar = useCallback((n) => {
    toast({ title: `${n.red ? `${NOMBRE_RED[n.red] || n.red} · ` : ''}${n.titulo || 'Aviso del CRM'}`, description: n.mensaje || '', variant: 'destructive' });
  }, [toast]);
  const avisos = useAvisosCrm(user?.id, tenantId, alLlegar);

  const marcar = async (ids) => {
    try { await marcarAvisosVistos(ids); } catch (e) {
      toast({ title: 'No se pudo marcar como visto', description: e.message, variant: 'destructive' });
    }
  };

  const abrir = async (aviso) => {
    setAbierto(false);
    await marcar([aviso.id]);
    try { await abrirAvisoCrm(aviso, { tenantId, openPanel }); } catch (e) {
      toast({ title: 'No se pudo cambiar a la empresa del aviso', description: e.message, variant: 'destructive' });
    }
  };

  if (!avisos.length) return null;
  const { total, porRed } = contarAvisos(avisos);
  const resumen = Object.entries(porRed).map(([r, c]) => `${NOMBRE_RED[r] || r}: ${c}`).join(' · ');

  return (
    <>
      <span
        role="button"
        tabIndex={0}
        title={`${total} aviso${total === 1 ? '' : 's'} del CRM${resumen ? ` (${resumen})` : ''}: clic para verlos`}
        onClick={(e) => { e.stopPropagation(); setAbierto((v) => !v); }}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); setAbierto((v) => !v); } }}
        className={compacto
          ? 'absolute -top-1 -left-1 min-w-4 h-4 px-1 rounded-full text-[9px] font-black flex items-center justify-center bg-red-500 text-white shadow ring-2 ring-white animate-pulse'
          : 'min-w-5 h-5 px-1.5 rounded-full text-[10px] font-black flex items-center justify-center bg-red-500 text-white shadow-sm shadow-red-200 animate-pulse cursor-pointer'}
      >
        {total > 99 ? '99+' : total}
      </span>
      {abierto && createPortal(
        <>
          <div className="fixed inset-0 z-[100] bg-black/10" onClick={() => setAbierto(false)} />
          <div className="fixed left-1/2 top-20 z-[101] w-[92%] max-w-md -translate-x-1/2 overflow-hidden rounded-xl border border-red-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b bg-red-50 px-4 py-2.5">
              <span className="text-xs font-bold uppercase tracking-wider text-red-700">Avisos del CRM ({total})</span>
              <button type="button" className="text-[11px] font-semibold text-red-700 hover:underline"
                onClick={() => marcar(avisos.map((a) => a.id))}>
                Marcar todos vistos
              </button>
            </div>
            {resumen && (
              <div className="flex flex-wrap gap-1.5 border-b px-4 py-2">
                {Object.entries(porRed).map(([r, c]) => (
                  <span key={r} className="inline-flex items-center gap-1 text-[11px] text-gray-600"><EtiquetaRed red={r} /> {c}</span>
                ))}
              </div>
            )}
            <div className="max-h-[60vh] divide-y overflow-y-auto">
              {avisos.map((a) => (
                <button key={a.id} type="button" onClick={() => abrir(a)}
                  className="block w-full px-4 py-3 text-left hover:bg-red-50/60">
                  <div className="flex items-start justify-between gap-3">
                    <p className="flex items-center gap-1.5 text-sm font-bold leading-tight text-gray-900">
                      <EtiquetaRed red={a.red} /> <span>{a.titulo}</span>
                      {a.tenant_id && tenantId && a.tenant_id !== tenantId && (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">{nombreEmpresa(a.tenant_id)}</span>
                      )}
                    </p>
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
