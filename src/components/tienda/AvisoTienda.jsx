import React, { useState, useEffect } from 'react';
import { X, BellRing, Check } from 'lucide-react';
import { avisarCuandoVuelva } from '@/services/ecommerceService';
import { telefonoValido } from '@/lib/tiendaCatalogo';
import ImagenPieza from './ImagenPieza';

// «Avísame cuando vuelva»: entra como solicitud de cliente (el mismo aviso de
// reposición del sistema). Una sola por pieza y teléfono; si ya la tenía, se le dice.
// No promete fecha.
const MOTIVOS = {
  telefono: 'Escribe un WhatsApp de RD (809, 829 u 849).',
  nombre: 'Escribe tu nombre.',
  hay: 'Esta pieza ya está disponible: puedes agregarla al carrito.',
  pieza: 'Esta pieza ya no está en la tienda.',
  limite: 'Ya registraste muchos avisos hoy. Escríbenos por WhatsApp.',
  tienda: 'La tienda no está disponible ahora.',
  error: 'No se pudo registrar. Intenta de nuevo.',
};

export default function AvisoTienda({ producto, dominio, onClose }) {
  const [nombre, setNombre] = useState('');
  const [telefono, setTelefono] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState(null);

  useEffect(() => { setNombre(''); setTelefono(''); setResultado(null); setEnviando(false); }, [producto?.id]);
  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape') onClose(); };
    // revisado: tienda pública, fuera de los paneles; solo vive mientras el aviso está abierto
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);

  if (!producto) return null;
  const listo = nombre.trim().length >= 2 && telefonoValido(telefono);

  const enviar = async (e) => {
    e.preventDefault();
    if (!listo || enviando) return;
    setEnviando(true);
    const r = await avisarCuandoVuelva(dominio, producto.id, nombre.trim(), telefono);
    setEnviando(false);
    setResultado(r);
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-[#142334a6] p-0 sm:p-4" role="dialog" aria-modal="true" aria-label="Avísame cuando vuelva">
      <div className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#d8e1e8]">
          <h3 className="font-bold text-[#142334] flex items-center gap-2"><BellRing className="w-4 h-4 text-[#e68e37]" /> Avísame cuando vuelva</h3>
          <button onClick={onClose} className="p-2 -mr-2 text-[#546579]" aria-label="Cerrar"><X className="w-5 h-5" /></button>
        </div>
        <div className="p-4">
          <div className="flex gap-3 items-center mb-4">
            <div className="w-16 h-16 rounded-lg overflow-hidden border border-[#d8e1e8] flex-shrink-0"><ImagenPieza producto={producto} chica /></div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#142334] line-clamp-2">{producto.descripcion}</p>
              <p className="text-xs text-[#546579]">Código {producto.codigo}</p>
            </div>
          </div>

          {resultado?.ok ? (
            <div className="text-center py-4" data-aviso={resultado.duplicado ? 'duplicado' : 'nuevo'}>
              <div className="w-12 h-12 mx-auto mb-3 rounded-full bg-green-100 text-green-700 flex items-center justify-center"><Check className="w-6 h-6" /></div>
              <p className="font-bold text-[#142334]">{resultado.duplicado ? 'Ya tenías un aviso para esta pieza' : 'Aviso registrado'}</p>
              <p className="text-sm text-[#546579] mt-1">
                {resultado.duplicado
                  ? 'No hace falta pedirlo otra vez: te escribimos al mismo número cuando vuelva.'
                  : 'Te escribimos por WhatsApp cuando vuelva. No podemos prometer fecha.'}
              </p>
              <button onClick={onClose} className="mt-4 w-full rounded-lg border border-[#d8e1e8] py-2.5 font-semibold text-[#223c56]">Listo</button>
            </div>
          ) : (
            <form onSubmit={enviar} className="space-y-3">
              <label className="block">
                <span className="text-xs font-semibold text-[#314c65]">Tu nombre</span>
                <input value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={80} autoComplete="name"
                  className="mt-1 w-full rounded-lg border border-[#d8e1e8] px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#fead58]" />
              </label>
              <label className="block">
                <span className="text-xs font-semibold text-[#314c65]">Tu WhatsApp</span>
                <input value={telefono} onChange={(e) => setTelefono(e.target.value)} inputMode="tel" autoComplete="tel" placeholder="809 000 0000"
                  className="mt-1 w-full rounded-lg border border-[#d8e1e8] px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#fead58]" />
              </label>
              {resultado && !resultado.ok && (
                <p className="text-sm text-[#8a4a13] bg-orange-50 rounded-lg px-3 py-2" role="alert">{MOTIVOS[resultado.motivo] || MOTIVOS.error}</p>
              )}
              <button type="submit" disabled={!listo || enviando}
                className="w-full rounded-lg border border-[#e68e37] bg-[#ffba70] py-3 font-bold text-[#1c2a38] disabled:bg-[#e9eef2] disabled:border-[#d8e1e8] disabled:text-[#46596d]">
                {enviando ? 'Registrando…' : 'Avísame'}
              </button>
              <p className="text-[11px] text-[#546579] text-center">Solo lo usamos para avisarte de esta pieza. No es una compra ni una reserva.</p>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
