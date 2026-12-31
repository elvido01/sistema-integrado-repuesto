// ============================================================
// AvisosReposicion.jsx — dos avisos debajo de la Orden de Compra
// ============================================================
//   LENTAS: cuestan RD$1,000 o más y se vendieron en una factura o ninguna en
//   180 días. La Orden Automática no las mete sola: las decide una persona.
//
//   PARECIDAS: una pieza de la orden se llama casi igual que otra que TIENE
//   existencia. El sistema pregunta y lo recuerda; nunca las une solo.
// ============================================================

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Hourglass, Copy, Loader2 } from 'lucide-react';
import { supabase } from '@/lib/customSupabaseClient';
import { useToast } from '@/components/ui/use-toast';
import { Button } from '@/components/ui/button';

const fmt = (n) => Number(n || 0).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fecha = (f) => (f ? String(f).slice(0, 10).split('-').reverse().join('/') : null);

export function LentasPorDecidir({ lentas = [], onPedir, onAhoraNo, onPorEncargo }) {
  if (!lentas.length) return null;
  const total = lentas.reduce((s, l) => s + Number(l.cantidad || 0) * Number(l.precio || 0), 0);
  return (
    <div className="mb-3 rounded border border-slate-300 bg-slate-50">
      <div className="flex items-center gap-2 px-3 py-1.5 border-b border-slate-200 text-[12px]">
        <Hourglass className="h-4 w-4 text-slate-500" />
        <span className="font-bold text-slate-700">Lentas: decide tú</span>
        <span className="text-slate-500">
          {lentas.length} pieza{lentas.length !== 1 ? 's' : ''} con una venta o ninguna en 6 meses · RD$ {fmt(total)} · no están en la orden
        </span>
      </div>
      <div className="max-h-48 overflow-y-auto divide-y divide-slate-200">
        {lentas.map((l) => (
          <div key={l.producto_id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1 text-[11px]">
            <span className="font-mono text-slate-600 w-28 truncate" title={l.codigo}>{l.codigo}</span>
            <span className="flex-1 min-w-[180px]">{l.descripcion}</span>
            <span className="text-slate-500">Exist. {l.existencia ?? 0}</span>
            <span className="text-slate-500">{l.ultima_venta ? `Última venta ${fecha(l.ultima_venta)}` : 'Sin ventas'}</span>
            <span className="font-bold w-24 text-right">RD$ {fmt(l.precio)}</span>
            <Button size="sm" className="h-6 px-2 text-[10px] bg-emerald-600 hover:bg-emerald-700 text-white" onClick={() => onPedir(l)}>
              Pedir {l.cantidad}
            </Button>
            <Button size="sm" variant="outline" className="h-6 px-2 text-[10px]" onClick={() => onAhoraNo(l)}>Ahora no</Button>
            <Button size="sm" variant="outline" className="h-6 px-2 text-[10px]" onClick={() => onPorEncargo(l)}
              title="Solo se pide cuando un cliente la encarga. Se quita en la ficha de la pieza.">
              Solo por encargo
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ParecidasConExistencia({ piezas = [], onEsLaMisma }) {
  const { toast } = useToast();
  const [avisos, setAvisos] = useState([]);
  const [guardando, setGuardando] = useState(null);
  const preguntadas = useRef(new Set());
  const ids = useMemo(() => [...new Set(piezas.map((p) => p.producto_id).filter(Boolean).map(String))].sort(), [piezas]);
  const clave = ids.join(',');

  useEffect(() => {
    let cancel = false;
    const nuevas = ids.filter((id) => !preguntadas.current.has(id));
    if (!nuevas.length) return undefined;
    // Se espera a que la lista se asiente: la Orden Automática la llena de golpe.
    const t = setTimeout(async () => {
      const { data, error } = await supabase.rpc('piezas_parecidas_con_existencia', { p_ids: nuevas });
      if (cancel) return;
      if (error) { console.warn('[OrdenCompra] parecidas:', error.message); return; }
      nuevas.forEach((id) => preguntadas.current.add(id));
      if (data?.length) {
        setAvisos((prev) => [...prev.filter((a) => !data.some((b) => b.producto_id === a.producto_id)), ...data]);
      }
    }, 700);
    return () => { cancel = true; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave]);

  const visibles = avisos.filter((a) => ids.includes(String(a.producto_id)));
  if (!visibles.length) return null;

  const decidir = async (a, misma) => {
    setGuardando(a.producto_id);
    try {
      const { data, error } = await supabase.rpc('decidir_pieza_parecida', { p_a: a.producto_id, p_b: a.parecida_id, p_misma: misma });
      if (error) throw error;
      setAvisos((prev) => prev.filter((x) => x.producto_id !== a.producto_id));
      if (misma) onEsLaMisma?.(a, data);
      else toast({ title: 'Anotado: son distintas', description: 'No se vuelve a preguntar por esas dos.' });
    } catch (e) {
      toast({ variant: 'destructive', title: 'No se guardó', description: e.message });
    } finally {
      setGuardando(null);
    }
  };

  return (
    <div className="mb-3 rounded border border-purple-300 bg-purple-50">
      <div className="flex items-center gap-2 px-3 py-1.5 border-b border-purple-200 text-[12px]">
        <Copy className="h-4 w-4 text-purple-600" />
        <span className="font-bold text-purple-800">Tienes existencia de una parecida</span>
        <span className="text-purple-700">Si es la misma, no hace falta comprarla otra vez.</span>
      </div>
      <div className="max-h-48 overflow-y-auto divide-y divide-purple-200">
        {visibles.map((a) => {
          const p = piezas.find((x) => String(x.producto_id) === String(a.producto_id));
          return (
            <div key={a.producto_id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1 text-[11px]">
              <div className="flex-1 min-w-[240px]">
                <p className="text-slate-600">Pides: <b>{p?.codigo}</b> {p?.descripcion}</p>
                <p className="text-purple-900">Tienes {a.parecida_existencia}: <b>{a.parecida_codigo}</b> {a.parecida_descripcion}</p>
              </div>
              <Button size="sm" className="h-6 px-2 text-[10px] bg-purple-600 hover:bg-purple-700 text-white" disabled={!!guardando} onClick={() => decidir(a, true)}>
                {guardando === a.producto_id ? <Loader2 className="h-3 w-3 animate-spin" /> : 'Es la misma'}
              </Button>
              <Button size="sm" variant="outline" className="h-6 px-2 text-[10px]" disabled={!!guardando} onClick={() => decidir(a, false)}>Es distinta</Button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
