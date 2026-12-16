// Luna 2.8.2 — «Vincular cotización de WhatsApp» (OPCIONAL).
// Solo aparece si la base dice que está activa para la empresa. No cambia
// nada de la venta: ni precio, ni cliente, ni totales. Solo anota qué
// cotización corresponde; el vínculo se hace DESPUÉS de guardar la factura.
// 2.8.2.1: muestra cantidades cotizadas/compradas/pendientes y respeta los
// permisos que da la base (que además los vuelve a validar en cada RPC).
import React, { useEffect, useState } from 'react';
import { MessageCircle, Search, X, Loader2 } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/customSupabaseClient';
import { estadoCaja, buscarCotizaciones, seleccionarCotizacion, cancelarSeleccion, reintentarPendientes } from '@/lib/lunaCaja';

const METODOS = [
  { id: 'telefono', etiqueta: 'Teléfono', ayuda: '809-555-0000' },
  { id: 'ultimos', etiqueta: 'Últimos dígitos', ayuda: '4 a 7 dígitos (solo candidatos)' },
  { id: 'codigo', etiqueta: 'Código', ayuda: 'Código corto de 6 caracteres' },
  { id: 'solicitud', etiqueta: 'Solicitud', ayuda: 'Número de solicitud' },
  { id: 'pendientes', etiqueta: 'Pendientes', ayuda: 'Cotizaciones de los últimos 30 días' },
];

const COMPRA = { parcial: 'Compra parcial: faltan piezas', desconocida: 'Cantidad cotizada desconocida', unidad_distinta: 'Unidad distinta: revisar',
  devolucion: 'Con devolución', anulada: 'Factura anulada', diferente: 'Compró otra pieza' };
const cantidad = (v) => (v == null ? '¿?' : Number(v).toLocaleString('es-DO'));
const lineaCantidad = (p) => `${p.descripcion || 'Pieza'}: cotizado ${cantidad(p.cotizada)}${p.unidad ? ' ' + p.unidad : ''}`
  + (Number(p.comprada) > 0 ? ` · comprado ${cantidad(p.comprada)}` : '')
  + (p.pendiente != null && Number(p.pendiente) > 0 ? ` · pendiente ${cantidad(p.pendiente)}` : '');

const fecha = (v) => (v ? new Date(v).toLocaleString('es-DO', { dateStyle: 'short', timeStyle: 'short' }) : '');

export default function VincularWhatsAppCaja({ seleccion, onSeleccion, clienteId, empresaId, usuarioId }) {
  const { toast } = useToast();
  const [activa, setActiva] = useState(false);
  const [permisos, setPermisos] = useState({});
  const [abierto, setAbierto] = useState(false);
  const [metodo, setMetodo] = useState('telefono');
  const [texto, setTexto] = useState('');
  const [buscando, setBuscando] = useState(false);
  const [resultado, setResultado] = useState(null);

  useEffect(() => {
    let vivo = true;
    estadoCaja(supabase).then(({ activa: a, permisos: p }) => {
      if (!vivo) return;
      setActiva(a);
      setPermisos(p || {});
      // Vínculos que fallaron en una venta anterior: se reintenta SOLO el vínculo.
      if (a && empresaId) reintentarPendientes(supabase, { empresa: empresaId, usuario: usuarioId })
        .then((r) => { if (r.hechos) console.info('[luna caja] vínculos pendientes completados:', r.hechos); })
        .catch((e) => console.warn('[luna caja] reintento', e?.message || e));
    });
    return () => { vivo = false; };
  }, [empresaId, usuarioId]);

  // Sin cliente en la venta, la búsqueda «por cliente» no existe: vuelve a teléfono.
  useEffect(() => { if (metodo === 'cliente' && !clienteId) setMetodo('telefono'); }, [metodo, clienteId]);

  if (!activa) return null;

  const buscar = async () => {
    const criterio = metodo === 'pendientes' ? { pendientes: true }
      : metodo === 'cliente' ? { cliente_id: clienteId } : { [metodo]: texto };
    setBuscando(true);
    try {
      setResultado(await buscarCotizaciones(supabase, criterio));
    } catch (e) {
      toast({ variant: 'destructive', title: 'No se pudo buscar', description: e.message });
    } finally { setBuscando(false); }
  };

  const elegir = async (r) => {
    try {
      const s = await seleccionarCotizacion(supabase, r.oportunidad, resultado?.metodo || metodo, 'ventas');
      onSeleccion({ seleccion: s.seleccion, codigo: r.codigo, producto: r.producto, nombre: r.nombre, clienteId: clienteId || null });
      setAbierto(false);
      toast({ title: 'Cotización anotada', description: 'Se vinculará cuando se guarde la factura. El precio de la venta no cambia.' });
    } catch (e) {
      toast({ variant: 'destructive', title: 'No se pudo seleccionar', description: e.message });
    }
  };

  const quitar = async () => {
    if (!seleccion) return;
    try {
      await cancelarSeleccion(supabase, seleccion.seleccion);
      onSeleccion(null);
    } catch (e) {
      // Si no se soltó en la base, la cotización sigue apartada: no se esconde.
      toast({ variant: 'destructive', title: 'No se pudo quitar la cotización', description: e.message });
    }
  };

  return (
    <div className="flex items-center gap-2 px-3 py-1 text-xs">
      {seleccion ? (
        <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-1 text-emerald-800 border border-emerald-200">
          <MessageCircle className="h-3.5 w-3.5" />
          WhatsApp {seleccion.codigo}{seleccion.producto ? ` · ${seleccion.producto}` : ''}
          <button type="button" onClick={quitar} title="Continuar sin vincular" className="ml-1 hover:text-red-600">
            <X className="h-3.5 w-3.5" />
          </button>
        </span>
      ) : (
        <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={() => { setResultado(null); setAbierto(true); }}>
          <MessageCircle className="mr-1 h-3.5 w-3.5" /> Vincular cotización de WhatsApp
        </Button>
      )}

      <Dialog open={abierto} onOpenChange={setAbierto}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Vincular cotización de WhatsApp</DialogTitle>
            <DialogDescription>
              Opcional. No cambia la factura: el precio del chat es solo informativo y se cobra el precio actual.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap gap-1">
            {[...METODOS, ...(clienteId ? [{ id: 'cliente', etiqueta: 'Cliente de la venta', ayuda: '' }] : [])].map((m) => (
              <Button key={m.id} type="button" size="sm" variant={metodo === m.id ? 'default' : 'outline'} className="h-7 text-xs"
                onClick={() => { setMetodo(m.id); setResultado(null); }}>{m.etiqueta}</Button>
            ))}
          </div>
          {!['pendientes', 'cliente'].includes(metodo) && (
            <Input autoFocus value={texto} onChange={(e) => setTexto(e.target.value)}
              placeholder={METODOS.find((m) => m.id === metodo)?.ayuda}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); buscar(); } }} />
          )}
          <Button type="button" onClick={buscar} disabled={buscando} className="w-fit">
            {buscando ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Search className="mr-1 h-4 w-4" />} Buscar
          </Button>
          {resultado && (
            <div className="max-h-80 overflow-y-auto border rounded">
              {resultado.solo_candidatos && (
                <p className="bg-amber-50 px-3 py-1 text-xs text-amber-800">Son candidatos: confirme con el cliente antes de elegir.</p>
              )}
              {resultado.resultados?.length ? resultado.resultados.map((r) => (
                <button key={r.oportunidad} type="button" disabled={r.seleccionada || permisos.seleccionar === false} onClick={() => elegir(r)}
                  className="block w-full border-b px-3 py-2 text-left text-sm hover:bg-slate-50 disabled:opacity-50">
                  <div className="flex justify-between gap-2">
                    <span className="font-medium">{r.nombre || 'Cliente sin nombre'} · {r.telefono}</span>
                    <span className="font-mono text-xs text-slate-500">{r.codigo}</span>
                  </div>
                  <div className="text-xs text-slate-600">
                    {fecha(r.fecha)} · {r.producto || (r.productos || []).map((p) => p.descripcion).join(', ') || 'Pieza sin identificar'}
                  </div>
                  {(r.productos || []).length > 0 && (
                    <ul className="text-xs text-slate-700" data-prueba="cantidades">
                      {r.productos.map((p) => <li key={p.id}>{lineaCantidad(p)}</li>)}
                    </ul>
                  )}
                  {COMPRA[r.compra] && <div className="text-xs text-amber-700">{COMPRA[r.compra]}</div>}
                  <div className="text-xs text-slate-500">
                    {r.precio_cotizado ? `Precio en el chat (informativo): ${r.precio_cotizado} · ` : ''}
                    Cotizó: {r.cotizador === 'luna' ? 'Luna' : r.cotizador}{r.seleccionada ? ' · En uso por otra caja' : ''}
                  </div>
                </button>
              )) : <p className="px-3 py-2 text-sm text-slate-500">No hay cotizaciones con ese dato.</p>}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
