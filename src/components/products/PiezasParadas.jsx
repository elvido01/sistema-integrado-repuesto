import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Copy, Loader2, RefreshCw } from 'lucide-react';
import { supabase } from '@/lib/customSupabaseClient';
import { useToast } from '@/components/ui/use-toast';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { consejoParada, porMover, textoParadas, totalParado } from '@/lib/piezasParadas';

// (01/12/2026) Piezas con 6 meses o más en el estante, sin venta ni entrada, que tienen
// en su grupo otra que SÍ se vende. Sale de get_piezas_paradas (sql/piezas_paradas_semanal.sql).
const rd = (n) => (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const PiezasParadas = ({ tenantId }) => {
  const { toast } = useToast();
  const [lista, setLista] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(null);
  const pedido = useRef(0);

  const cargar = useCallback(async () => {
    const n = (pedido.current += 1);
    setCargando(true);
    setError(null);
    const { data, error: e } = await supabase.rpc('get_piezas_paradas');
    if (n !== pedido.current) return;
    if (e) setError(e.message);
    setLista(e ? [] : (data || []));
    setCargando(false);
  }, []);

  useEffect(() => { setLista([]); cargar(); }, [cargar, tenantId]);

  const alternar = async (p) => {
    if (guardando) return;
    setGuardando(p.id);
    try {
      const nuevo = !p.solo_por_encargo;
      const { data, error: e } = await supabase.from('productos').update({ solo_por_encargo: nuevo })
        .eq('id', p.id).eq('tenant_id', tenantId).select('id');
      if (e || !data?.length) {
        toast({ variant: 'destructive', title: 'No se pudo guardar', description: e?.message || 'No tienes permiso para cambiar esta pieza.' });
        return;
      }
      setLista((l) => l.map((x) => (x.id === p.id ? { ...x, solo_por_encargo: nuevo } : x)));
      toast({ title: nuevo ? `${p.codigo}: no se volverá a sugerir en las órdenes` : `${p.codigo}: se puede volver a pedir` });
    } finally { setGuardando(null); }
  };

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(textoParadas(porMover(lista)));
      toast({ title: 'Lista copiada', description: 'Pégala donde quieras.' });
    } catch { toast({ variant: 'destructive', title: 'No se pudo copiar' }); }
  };

  if (cargando) return <div className="p-8 text-center"><Loader2 className="mx-auto h-6 w-6 animate-spin" /></div>;
  if (error) return <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">No se pudo cargar: {error} <button type="button" className="font-bold underline" onClick={cargar}>Reintentar</button></div>;
  if (!lista.length) return <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">No hay piezas paradas con una hermana que se venda.</div>;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
        <span><b className="text-slate-800">{porMover(lista).length} piezas · RD$ {rd(totalParado(porMover(lista)))}</b> al costo{lista.length > porMover(lista).length ? ` (y ${lista.length - porMover(lista).length} que ya no se piden)` : ''}. Llevan 6 meses o más sin moverse y tienen otra igual que sí se vende.</span>
        <Button size="sm" variant="outline" className="ml-auto h-7 text-xs" onClick={copiar}><Copy className="mr-1 h-3 w-3" /> Copiar lista</Button>
        <Button size="sm" variant="outline" className="h-7 text-xs" onClick={cargar}><RefreshCw className="mr-1 h-3 w-3" /> Actualizar</Button>
      </div>
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Parada</TableHead><TableHead className="text-right">Hay</TableHead><TableHead className="text-right">Precio</TableHead>
              <TableHead className="text-right">Dinero parado</TableHead><TableHead className="text-right">Meses</TableHead>
              <TableHead>La que se vende (90 días)</TableHead><TableHead>Qué hacer</TableHead><TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {lista.map((p) => (
              <TableRow key={p.id} className="text-xs">
                <TableCell><span className="font-mono font-bold">{p.codigo}</span> {p.descripcion}</TableCell>
                <TableCell className="text-right">{Number(p.existencia)}</TableCell>
                <TableCell className="text-right">{rd(p.precio)}</TableCell>
                <TableCell className="text-right font-semibold">{rd(p.valor)}</TableCell>
                <TableCell className="text-right">{p.meses}</TableCell>
                <TableCell><span className="font-mono">{p.hermana_codigo}</span> {p.hermana_descripcion} · {rd(p.hermana_precio)} · vendidas {Number(p.hermana_vendidas)}</TableCell>
                <TableCell>{consejoParada(p)}</TableCell>
                <TableCell>
                  <button type="button" disabled={!!guardando} onClick={() => alternar(p)}
                    title={p.solo_por_encargo ? 'Ya no se sugiere en las órdenes. Clic para volver a pedirla.' : 'Que la Orden Automática no la vuelva a sugerir'}
                    className={`whitespace-nowrap rounded border px-2 py-0.5 font-semibold disabled:opacity-50 ${p.solo_por_encargo ? 'border-slate-300 bg-slate-100 text-slate-600' : 'border-rose-300 text-rose-700 hover:bg-rose-50'}`}>
                    {p.solo_por_encargo ? 'No se pide ✓' : 'No pedir más'}
                  </button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
};

export default PiezasParadas;
