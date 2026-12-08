import React, { useState, useEffect } from 'react';
import { X, Minus, Plus, Trash2, MessageCircle, ShoppingCart, AlertTriangle, RefreshCw } from 'lucide-react';
import { revisarCarritoTienda } from '@/services/ecommerceService';
import {
  subtotal, unidades, formatoRD, ENTREGAS, itemsParaRevisar, aplicarRevision,
  mensajeSolicitud, urlWhatsApp,
} from '@/lib/tiendaCatalogo';
import ImagenPieza from './ImagenPieza';

// ============================================================
// El carrito de la tienda.
// «Revisar solicitud» pide al servidor el precio y la existencia de HOY. Si algo
// cambió, se enseña y el carrito se pone al día ANTES de abrir WhatsApp; el
// cliente lo vuelve a revisar y entonces manda. Es una solicitud: no confirma
// compra ni reserva, no cobra y no descuenta inventario.
// ============================================================

const TEXTO_CAMBIO = {
  precio: (c) => `Cambió el precio: antes ${formatoRD(c.antes)}, ahora ${formatoRD(c.ahora)}.`,
  cantidad: (c) => `Solo quedan ${c.ahora}: se bajó de ${c.antes} a ${c.ahora}.`,
  agotada: () => 'Se agotó: se quitó del carrito (puedes pedir el aviso en su ficha).',
  retirada: () => 'Ya no está en la tienda: se quitó del carrito.',
};

export default function CarritoTienda({ abierto, onClose, carrito, setCarrito, onCambiarCantidad, onQuitar, dominio, telefono, nombreTienda, entrega, setEntrega }) {
  const [estado, setEstado] = useState(''); // '' | revisando | error
  const [cambios, setCambios] = useState([]);
  // El carrito tal como quedó revisado. Si después lo toca, hay que volver a revisar.
  const [revisadoDe, setRevisadoDe] = useState(null);

  useEffect(() => { if (!abierto) { setEstado(''); setCambios([]); setRevisadoDe(null); } }, [abierto]);

  if (!abierto) return null;
  const n = unidades(carrito);
  const clave = JSON.stringify(itemsParaRevisar(carrito));
  const fase = estado || (revisadoDe === clave ? 'revisado' : (cambios.length ? 'cambios' : 'lista'));

  const revisar = async () => {
    setEstado('revisando');
    const r = await revisarCarritoTienda(dominio, itemsParaRevisar(carrito));
    if (!r?.ok) { setEstado('error'); return; }
    const { carrito: nuevo, cambios: lista } = aplicarRevision(carrito, r);
    setCambios(lista);
    setCarrito(nuevo);
    setRevisadoDe(lista.length ? null : JSON.stringify(itemsParaRevisar(nuevo)));
    setEstado('');
  };

  const enviar = () => {
    const url = urlWhatsApp(telefono, mensajeSolicitud({ tienda: nombreTienda, carrito, entrega }));
    if (url) window.open(url, '_blank', 'noopener');
  };

  return (
    <>
      <div className="fixed inset-0 z-50 bg-[#142334a6]" onClick={onClose} />
      <aside className="fixed inset-y-0 right-0 z-50 w-full max-w-md bg-white shadow-2xl flex flex-col" role="dialog" aria-modal="true" aria-label="Tu carrito">
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#d8e1e8]">
          <h2 className="font-bold text-lg text-[#142334] flex items-center gap-2"><ShoppingCart className="w-5 h-5" /> Tu carrito</h2>
          <button onClick={onClose} className="rounded-lg border border-[#d8e1e8] px-3 py-1.5 text-sm text-[#223c56]" aria-label="Cerrar carrito">Cerrar</button>
        </div>

        <div className="flex-1 overflow-y-auto px-4">
          {fase === 'cambios' && cambios.length > 0 && (
            <div className="my-3 rounded-xl border border-orange-200 bg-orange-50 p-3" role="alert" data-cambios={cambios.length}>
              <p className="font-semibold text-[#8a4a13] flex items-center gap-2 text-sm"><AlertTriangle className="w-4 h-4" /> Algo cambió desde que lo agregaste</p>
              <ul className="mt-2 space-y-1.5 text-sm text-[#5b3a12]">
                {cambios.map((c, i) => (
                  <li key={`${c.id}-${c.tipo}-${i}`}><strong>{c.descripcion}</strong>: {TEXTO_CAMBIO[c.tipo](c)}</li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-[#8a4a13]">Revisa tu carrito con los datos de hoy y vuelve a tocar «Revisar solicitud».</p>
            </div>
          )}

          {carrito.length === 0 ? (
            <p className="py-10 text-center text-[#546579]">Tu carrito está vacío.</p>
          ) : (
            carrito.map((l) => (
              <div key={l.id} className="flex gap-3 py-3 border-b border-[#d8e1e8]" data-linea={l.codigo}>
                <div className="w-16 h-16 rounded-lg overflow-hidden border border-[#d8e1e8] flex-shrink-0"><ImagenPieza producto={l} chica /></div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-[#142334] line-clamp-2">{l.descripcion}</p>
                  <p className="text-xs text-[#546579]">Código {l.codigo} · {formatoRD(l.precio)}</p>
                  <div className="mt-1.5 flex items-center gap-2">
                    <button onClick={() => onCambiarCantidad(l.id, l.cantidad - 1)} className="w-8 h-8 rounded-lg border border-[#d8e1e8] flex items-center justify-center" aria-label={`Quitar una unidad de ${l.descripcion}`}><Minus className="w-3.5 h-3.5" /></button>
                    <span className="w-6 text-center font-semibold" aria-label="Cantidad">{l.cantidad}</span>
                    <button onClick={() => onCambiarCantidad(l.id, l.cantidad + 1)} disabled={l.cantidad >= Math.floor(l.existencia)}
                      className="w-8 h-8 rounded-lg border border-[#d8e1e8] flex items-center justify-center disabled:opacity-40" aria-label={`Agregar una unidad de ${l.descripcion}`}><Plus className="w-3.5 h-3.5" /></button>
                    <button onClick={() => onQuitar(l.id)} className="ml-auto p-2 text-[#546579] hover:text-red-600" aria-label={`Quitar ${l.descripcion} del carrito`}><Trash2 className="w-4 h-4" /></button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {carrito.length > 0 && (
          <div className="border-t border-[#d8e1e8] bg-[#eff5fa] p-4 space-y-3">
            <div className="flex justify-between items-baseline">
              <span className="text-sm text-[#546579]">Subtotal ({n} {n === 1 ? 'unidad' : 'unidades'})</span>
              <strong className="text-xl text-[#142334]" data-subtotal>{formatoRD(subtotal(carrito))}</strong>
            </div>
            <label className="block text-sm">
              <span className="font-semibold text-[#314c65]">Entrega</span>
              <select value={entrega} onChange={(e) => setEntrega(e.target.value)} className="mt-1 w-full rounded-lg border border-[#d8e1e8] bg-white px-3 py-2.5">
                {Object.entries(ENTREGAS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>

            {fase === 'revisado' ? (
              <button onClick={enviar} disabled={!telefono}
                className="w-full rounded-lg bg-green-600 hover:bg-green-700 py-3 font-bold text-white flex items-center justify-center gap-2 disabled:opacity-50">
                <MessageCircle className="w-5 h-5" /> Enviar solicitud por WhatsApp
              </button>
            ) : (
              <button onClick={revisar} disabled={fase === 'revisando'}
                className="w-full rounded-lg border border-[#e68e37] bg-[#ffba70] py-3 font-bold text-[#1c2a38] flex items-center justify-center gap-2 disabled:opacity-60">
                <RefreshCw className={`w-4 h-4 ${fase === 'revisando' ? 'animate-spin' : ''}`} />
                {fase === 'revisando' ? 'Revisando precios y existencia…' : 'Revisar solicitud'}
              </button>
            )}
            {fase === 'revisado' && <p className="text-xs text-green-800 text-center" role="status">Precios y existencia revisados ahora mismo.</p>}
            {fase === 'error' && <p className="text-xs text-red-700 text-center" role="alert">No se pudo revisar. Intenta de nuevo.</p>}
            <p className="text-[11px] text-[#546579] text-center">
              Se abre WhatsApp con tu lista. Es una solicitud: no confirma la compra ni separa las piezas. El costo de envío se confirma aparte.
            </p>
          </div>
        )}
      </aside>
    </>
  );
}
