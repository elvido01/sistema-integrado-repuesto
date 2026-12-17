// Luna 2.8.2 / 2.8.3-A — «Cotización de WhatsApp» en caja (OPCIONAL).
// Solo aparece si la base dice que está activa para ESTE usuario: bandera de
// la empresa + piloto vigente + participante del piloto + ventas Ver/Editar
// (la base lo vuelve a validar en cada RPC). No cambia nada de la venta: ni
// precio, ni cliente, ni totales. Solo anota qué cotización corresponde; el
// vínculo se hace DESPUÉS de guardar la factura (VentasPage).
// 2.8.3-A: panel en la misma pantalla (sin ventana emergente), teclado
// (Enter busca, Esc cierra, Ctrl+1..9 elige), y después de elegir muestra
// Cotizado / En esta venta / Pendiente con Cambiar y Quitar.
import React, { useEffect, useRef, useState } from 'react';
import { MessageCircle, Search, X, Loader2, RefreshCw, Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/customSupabaseClient';
import { estadoCaja, buscarCotizaciones, seleccionarCotizacion, cancelarSeleccion, reintentarPendientes, criterioDeTexto, resumenCantidades } from '@/lib/lunaCaja';

const COMPRA = { parcial: 'Compra parcial anterior: faltan piezas', desconocida: 'Cantidad cotizada desconocida', unidad_distinta: 'Unidad distinta: revisar',
  devolucion: 'Con devolución', anulada: 'Factura anulada', diferente: 'Compró otra pieza' };
const COTIZADOR = { luna: 'Luna', vendedor_panel: 'Vendedor (panel)', vendedor_telefono: 'Vendedor (teléfono)' };
const cantidad = (v) => (v == null ? '¿?' : Number(v).toLocaleString('es-DO'));
const fecha = (v) => (v ? new Date(v).toLocaleString('es-DO', { dateStyle: 'short', timeStyle: 'short' }) : '');

export default function VincularWhatsAppCaja({ seleccion, onSeleccion, clienteId, empresaId, usuarioId, items = [] }) {
  const { toast } = useToast();
  const [estado, setEstado] = useState({ activa: false, permisos: {} });
  const [abierto, setAbierto] = useState(false);
  const [texto, setTexto] = useState('');
  const [buscando, setBuscando] = useState(false);
  const [eligiendo, setEligiendo] = useState(null);
  const [resultado, setResultado] = useState(null);
  const entrada = useRef(null);

  useEffect(() => {
    let vivo = true;
    estadoCaja(supabase).then((e) => {
      if (!vivo) return;
      setEstado(e);
      // Vínculos que fallaron en una venta anterior: se reintenta SOLO el vínculo.
      // Depende del permiso de VINCULAR (ventas), no del piloto: lo pendiente se
      // completa aunque el piloto se pause, termine o retiren al cajero.
      if (e.permisos?.vincular && empresaId) reintentarPendientes(supabase, { empresa: empresaId, usuario: usuarioId })
        .then((r) => { if (r.hechos) console.info('[luna caja] vínculos pendientes completados:', r.hechos); })
        .catch((err) => console.warn('[luna caja] reintento', err?.message || err));
    });
    return () => { vivo = false; };
  }, [empresaId, usuarioId]);

  useEffect(() => { if (abierto) setTimeout(() => entrada.current?.focus(), 0); }, [abierto]);

  if (!estado.activa) return null;

  const buscar = async (criterio = null) => {
    const c = criterio || criterioDeTexto(texto);
    if (!c) { toast({ title: 'Escriba el teléfono, los últimos 4 dígitos o el código', duration: 2500 }); return; }
    setBuscando(true);
    try {
      let r = await buscarCotizaciones(supabase, c);
      // Un código corto puede ser solo números (6 cifras): si como «últimos
      // dígitos» no aparece nada, se prueba como código.
      if (c.ultimos && /^\d{6}$/.test(c.ultimos) && !r?.resultados?.length) r = await buscarCotizaciones(supabase, { codigo: c.ultimos });
      setResultado(r);
    } catch (e) {
      toast({ variant: 'destructive', title: 'No se pudo buscar', description: e.message });
    } finally { setBuscando(false); }
  };

  const elegir = async (r) => {
    if (eligiendo) return;
    setEligiendo(r.oportunidad);
    try {
      // «Cambiar»: PRIMERO se aparta la nueva; solo si eso sale bien se suelta
      // la anterior. Si la nueva falla, la venta conserva la que tenía.
      const s = await seleccionarCotizacion(supabase, r.oportunidad, resultado?.metodo || 'telefono', 'ventas');
      if (seleccion?.seleccion && seleccion.seleccion !== s.seleccion) {
        await cancelarSeleccion(supabase, seleccion.seleccion)
          .catch((e) => console.warn('[luna caja] no se soltó la selección anterior (vence sola en 2 h)', e?.message || e));
      }
      onSeleccion({ seleccion: s.seleccion, oportunidad: r.oportunidad, codigo: r.codigo, producto: r.producto, nombre: r.nombre,
        clienteId: clienteId || null, productos: r.productos || [], cotizador: r.cotizador, fecha: r.fecha });
      setAbierto(false); setResultado(null); setTexto('');
    } catch (e) {
      toast({ variant: 'destructive', title: 'No se pudo seleccionar', description: e.message });
    } finally { setEligiendo(null); }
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

  const teclas = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setAbierto(false); return; }
    if (e.key === 'Enter' && e.target === entrada.current) { e.preventDefault(); e.stopPropagation(); buscar(); return; }
    // Ctrl + 1..9 elige el resultado (el teléfono escrito lleva números).
    if (e.ctrlKey && /^[1-9]$/.test(e.key) && resultado?.resultados?.[Number(e.key) - 1]) {
      e.preventDefault(); e.stopPropagation(); elegir(resultado.resultados[Number(e.key) - 1]);
    }
  };

  const resumen = seleccion ? resumenCantidades(seleccion.productos, items) : [];

  return (
    <div className="px-3 py-1 text-xs" data-prueba="cotizacion-whatsapp">
      {seleccion ? (
        <div className="flex flex-wrap items-center gap-2 rounded border border-emerald-200 bg-emerald-50 px-2 py-1 text-emerald-900">
          <Check className="h-3.5 w-3.5" />
          <span className="font-semibold">Cotización de WhatsApp seleccionada</span>
          <span className="font-mono">{seleccion.codigo}</span>
          {resumen.length ? resumen.map((p) => (
            <span key={p.id} className="rounded bg-white/70 px-1.5" data-prueba="resumen-cantidades">
              {p.descripcion}: cotizado {cantidad(p.cotizada)} · en esta venta {cantidad(p.enVenta)} · pendiente {cantidad(p.pendienteTras)}
            </span>
          )) : <span>{seleccion.producto || 'Pieza sin identificar'}</span>}
          <button type="button" className="underline" onClick={() => { setAbierto(true); setResultado(null); }}>Cambiar</button>
          <button type="button" className="inline-flex items-center gap-0.5 underline hover:text-red-700" onClick={quitar}>
            <X className="h-3 w-3" /> Quitar
          </button>
        </div>
      ) : !abierto && (
        <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={() => { setResultado(null); setAbierto(true); }}>
          <MessageCircle className="mr-1 h-3.5 w-3.5" /> ¿Cotización de WhatsApp?
        </Button>
      )}

      {abierto && (
        <div className="mt-1 rounded border bg-white p-2 shadow-sm" onKeyDown={teclas} data-prueba="panel-cotizacion">
          <div className="mb-1 flex items-center justify-between">
            <span className="font-semibold text-slate-700">💬 Cotización de WhatsApp <span className="font-normal text-slate-400">(opcional · no cambia la factura)</span></span>
            <button type="button" title="Cerrar (Esc)" aria-label="Cerrar" onClick={() => setAbierto(false)}><X className="h-4 w-4 text-slate-500" /></button>
          </div>
          <div className="flex flex-wrap gap-1">
            <Input ref={entrada} value={texto} onChange={(e) => setTexto(e.target.value)} className="h-8 min-w-[12rem] flex-1 text-sm"
              placeholder="Teléfono (809…), últimos 4 dígitos o código" aria-label="Teléfono o referencia de la cotización" />
            <Button type="button" size="sm" className="h-8" onClick={() => buscar()} disabled={buscando}>
              {buscando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />} Buscar
            </Button>
            {clienteId && (
              <Button type="button" size="sm" variant="outline" className="h-8" onClick={() => buscar({ cliente_id: clienteId })}>Del cliente</Button>
            )}
            <Button type="button" size="sm" variant="ghost" className="h-8" title="Cotizaciones abiertas de los últimos 30 días" aria-label="Ver cotizaciones abiertas"
              onClick={() => buscar({ pendientes: true })}>
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
          </div>
          {resultado && (
            <div className="mt-1 max-h-72 overflow-y-auto rounded border" data-prueba="resultados">
              {resultado.solo_candidatos && (
                <p className="bg-amber-50 px-2 py-1 text-amber-800">Son candidatos: confirme con el cliente antes de elegir.</p>
              )}
              {resultado.resultados?.length ? resultado.resultados.map((r, i) => (
                <div key={r.oportunidad} className="border-b px-2 py-1.5 last:border-b-0">
                  <div className="flex justify-between gap-2">
                    <span className="font-medium">{i < 9 ? <span className="mr-1 text-slate-400">{i + 1}.</span> : null}{r.nombre || 'Cliente sin nombre'} · {r.telefono}</span>
                    <span className="font-mono text-slate-500">{r.codigo}</span>
                  </div>
                  <div className="text-slate-600">
                    {(r.productos || []).length
                      ? r.productos.map((p) => `${p.descripcion || 'Pieza'} · cotizado ${cantidad(p.cotizada)}${Number(p.comprada) > 0 ? ` · pendiente ${cantidad(p.pendiente)}` : ''}`).join(' | ')
                      : (r.producto || 'Pieza sin identificar')}
                  </div>
                  <div className="text-slate-500">
                    {fecha(r.fecha)} · {COTIZADOR[r.cotizador] || r.cotizador || 'Luna'}
                    {r.precio_cotizado ? ` · precio en el chat ${r.precio_cotizado} (informativo)` : ''}
                    {COMPRA[r.compra] ? <span className="text-amber-700"> · {COMPRA[r.compra]}</span> : null}
                  </div>
                  <div className="mt-1">
                    <Button type="button" size="sm" className="h-6 text-xs" disabled={r.seleccionada || !estado.permisos?.seleccionar || !!eligiendo}
                      onClick={() => elegir(r)}>
                      {eligiendo === r.oportunidad ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null}
                      {r.oportunidad === seleccion?.oportunidad ? 'Ya seleccionada aquí' : r.seleccionada ? 'En uso por otra caja' : 'Vincular a esta venta'}
                    </Button>
                  </div>
                </div>
              )) : <p className="px-2 py-2 text-slate-500">No hay cotizaciones con ese dato. Puede facturar normalmente.</p>}
            </div>
          )}
          <div className="mt-1 text-right">
            <button type="button" className="text-slate-500 underline" onClick={() => setAbierto(false)}>Continuar sin vincular</button>
          </div>
        </div>
      )}
    </div>
  );
}
