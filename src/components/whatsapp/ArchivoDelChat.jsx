import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, FileText, ImageOff, Loader2, X } from 'lucide-react';
import { abrirArchivo, useArchivoChat } from '@/lib/archivoChat';

const Visor = ({ src, cerrar }) => {
  // En captura y cortando el paso: Esc cierra la foto, no la pantalla de atrás.
  useEffect(() => {
    const tecla = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); cerrar(); } };
    window.addEventListener('keydown', tecla, true); // revisado: solo existe con la foto abierta
    return () => window.removeEventListener('keydown', tecla, true);
  }, [cerrar]);
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Imagen" className="fixed inset-0 z-[200] flex items-center justify-center bg-black/85 p-6" onClick={cerrar}>
      <img src={src} alt="Imagen del chat" className="max-h-full max-w-full object-contain" onClick={(e) => e.stopPropagation()} />
      <div className="absolute right-4 top-4 flex gap-2 text-white">
        <a href={src} download="imagen-chat" target="_blank" rel="noreferrer" title="Descargar" className="rounded-full bg-black/50 p-2.5 hover:bg-black" onClick={(e) => e.stopPropagation()}><Download className="h-5 w-5" /></a>
        <button type="button" title="Cerrar" aria-label="Cerrar" className="rounded-full bg-black/50 p-2.5 hover:bg-black" onClick={cerrar}><X className="h-5 w-5" /></button>
      </div>
    </div>, document.body);
};

// Foto, sticker, video o documento de un mensaje.
const ArchivoDelChat = ({ id, url, tipo, alCargar }) => {
  const esFoto = tipo === 'image' || tipo === 'sticker';
  const seVe = esFoto || tipo === 'video';
  const { ref, src, error, cargar } = useArchivoChat(id, url, { alVerse: seVe });
  const [abierta, setAbierta] = useState(false);
  const [rota, setRota] = useState(false);
  const [bajando, setBajando] = useState(false);
  const [falloDoc, setFalloDoc] = useState(null);

  if (!seVe) {
    const descargar = async () => {
      setBajando(true); setFalloDoc(null);
      try {
        const a = document.createElement('a');
        a.href = await abrirArchivo(id, url);
        a.download = 'archivo-chat'; a.target = '_blank'; a.rel = 'noreferrer';
        a.click();
      } catch (e) { setFalloDoc(e.message); } finally { setBajando(false); }
    };
    return (
      <button type="button" onClick={descargar} disabled={bajando} className="flex w-64 max-w-full items-center gap-3 rounded-md bg-black/5 p-3 text-left hover:bg-black/10">
        <FileText className="h-8 w-8 shrink-0 text-slate-500" />
        <span className="min-w-0 flex-1 text-sm">Documento<span className="block text-xs text-slate-500">{falloDoc || 'Descargar'}</span></span>
        {bajando ? <Loader2 className="h-5 w-5 animate-spin text-slate-500" /> : <Download className="h-5 w-5 text-slate-500" />}
      </button>
    );
  }

  const motivo = error || (rota ? 'La imagen ya no está disponible' : null);
  return (
    <div ref={ref}>
      {motivo ? (
        <button type="button" onClick={() => { setRota(false); cargar(); }} title="Reintentar"
          className="flex h-32 w-60 max-w-full flex-col items-center justify-center gap-2 rounded-md bg-black/5 px-3 text-center text-xs text-slate-500">
          <ImageOff className="h-6 w-6" />{motivo}
        </button>
      ) : !src ? (
        <div className={`flex ${tipo === 'sticker' ? 'h-32 w-32' : 'h-56 w-60'} max-w-full items-center justify-center rounded-md bg-black/5`}><Loader2 className="h-6 w-6 animate-spin text-slate-400" /></div>
      ) : esFoto ? (
        <button type="button" onClick={() => setAbierta(true)} className="block max-w-full" title="Ver grande">
          <img src={src} alt="Imagen del chat" onLoad={alCargar} onError={() => setRota(true)}
            className={tipo === 'sticker' ? 'h-32 w-32 object-contain' : 'max-h-80 max-w-full rounded-md object-contain'} />
        </button>
      ) : <video controls src={src} preload="metadata" onLoadedMetadata={alCargar} className="max-h-80 max-w-full rounded-md" />}
      {abierta && src && <Visor src={src} cerrar={() => setAbierta(false)} />}
    </div>
  );
};

export default ArchivoDelChat;
