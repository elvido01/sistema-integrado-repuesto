import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { dibujarRecorte, editarZona, kitPedro, original } from '@/lib/recorteCatalogo';

const boton = 'rounded-md border bg-white px-3 py-2 text-sm disabled:opacity-50';

function punto(e) {
  const r = e.currentTarget.getBoundingClientRect();
  return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]
    .map(n => Math.max(0, Math.min(1, n)));
}

export function ConfirmarFotoCatalogo({ file, candidato, consultarProducto, guardarFoto, terminar }) {
  const [producto, setProducto] = useState(null);
  const [imagen, setImagen] = useState(null);
  const [historial, setHistorial] = useState([original]);
  const [modo, setModo] = useState('recortar');
  const [zona, setZona] = useState(null);
  const [acepto, setAcepto] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const canvas = useRef(null);
  const edicion = historial[historial.length - 1];

  useEffect(() => {
    let vigente = true;
    let bitmap;
    consultarProducto(candidato.id).then(p => {
      if (vigente) setProducto(p);
    }).catch(() => { if (vigente) setError('No se pudo comprobar la foto actual. Vuelve a abrir el artículo.'); });
    createImageBitmap(file).then(img => {
      if (!vigente) return img.close();
      bitmap = img;
      setImagen(img);
    }).catch(() => { if (vigente) setError('No se pudo abrir esta imagen.'); });
    return () => { vigente = false; bitmap?.close(); };
  }, [file, candidato.id, consultarProducto]);

  useLayoutEffect(() => {
    if (imagen && canvas.current) dibujarRecorte(canvas.current, imagen, edicion);
  }, [imagen, edicion]);

  function aplicar(cambio) {
    setAcepto(false);
    setHistorial(prev => [...prev, cambio]);
  }

  async function guardar() {
    if (!acepto || ocupado || !producto || !imagen || zona) return;
    setOcupado(true);
    setError('');
    try {
      const archivo = await new Promise(resolve => canvas.current.toBlob(resolve, 'image/png'));
      if (!archivo) throw new Error('No se pudo preparar el recorte.');
      const url = await guardarFoto(producto, archivo);
      terminar({ producto, url });
    } catch (e) {
      setError(e.message || 'No se pudo guardar. Comprueba la conexión y los permisos.');
      setOcupado(false);
    }
  }

  return <Dialog open onOpenChange={open => { if (!open && !ocupado) terminar(); }}>
    <DialogContent className="max-h-[92dvh] max-w-4xl overflow-y-auto p-4 sm:p-6">
      <DialogTitle>Revisar pieza y fotografía</DialogTitle>
      <DialogDescription>{(producto || candidato).codigo} · {(producto || candidato).descripcion}</DialogDescription>
      <div className="grid gap-4 sm:grid-cols-[1fr_2fr]">
        <div>
          <strong>Foto actual</strong>
          {!producto ? <p>Consultando…</p> : producto.imagen_url
            ? <a href={producto.imagen_url} target="_blank" rel="noreferrer"><img className="mt-2 max-h-48 w-full object-contain" src={producto.imagen_url} alt="Abrir foto actual" /></a>
            : <p className="mt-2 rounded border border-dashed p-4 text-sm">Sin foto en MotoFlow</p>}
        </div>
        <div className="min-w-0">
          <strong>Vista previa de la nueva foto</strong>
          <div className="my-2 flex flex-wrap gap-2">
            <button type="button" disabled={ocupado} className={boton} onClick={() => aplicar(kitPedro)}>Plantilla kit Pedro Racing</button>
            {['recortar', 'borrar'].map(m => <button key={m} type="button" disabled={ocupado} aria-pressed={modo === m}
              className={boton + (modo === m ? ' ring-2 ring-blue-600' : '')} onClick={() => setModo(m)}>
              {m === 'recortar' ? 'Recortar' : 'Cubrir en blanco'}
            </button>)}
            <button type="button" className={boton} disabled={ocupado || historial.length < 2}
              onClick={() => { setAcepto(false); setHistorial(h => h.slice(0, -1)); }}>Deshacer</button>
            <button type="button" className={boton} disabled={ocupado} onClick={() => aplicar(original)}>Original</button>
          </div>
          <p className="mb-2 text-sm">Arrastra sobre la foto para {modo === 'recortar' ? 'conservar el área seleccionada' : 'ocultar un logo, empaque o texto'}. Comprueba que se vean todas las piezas.</p>
          <div className="flex justify-center rounded bg-slate-100 p-2">
            <div className="relative max-w-full">
              <canvas ref={canvas} aria-label="Recorte para el catálogo" className="block max-h-[40dvh] max-w-full touch-none cursor-crosshair"
                onPointerDown={e => {
                  if (!imagen || ocupado || !e.isPrimary) return;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setZona([punto(e), punto(e)]);
                }}
                onPointerMove={e => { if (zona && e.isPrimary) setZona([zona[0], punto(e)]); }}
                onPointerCancel={() => setZona(null)}
                onPointerUp={e => {
                  if (!zona || !e.isPrimary) return;
                  const cambio = editarZona(edicion, zona[0], punto(e), modo);
                  if (cambio !== edicion) aplicar(cambio);
                  setZona(null);
                }} />
              {zona && <div className="pointer-events-none absolute border-2 border-blue-600 bg-blue-400/20" style={{
                left: Math.min(zona[0][0], zona[1][0]) * 100 + '%', top: Math.min(zona[0][1], zona[1][1]) * 100 + '%',
                width: Math.abs(zona[0][0] - zona[1][0]) * 100 + '%', height: Math.abs(zona[0][1] - zona[1][1]) * 100 + '%',
              }} />}
            </div>
          </div>
        </div>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <label className="flex items-start gap-2 text-sm">
        <input className="mt-1" type="checkbox" checked={acepto} disabled={!imagen || !producto || ocupado}
          onChange={e => setAcepto(e.target.checked)} />
        Confirmo que es la pieza {candidato.codigo} y que la vista previa está lista para {producto?.imagen_url ? 'reemplazar la foto actual' : 'usarse en el catálogo'}.
      </label>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={boton} disabled={ocupado} onClick={() => terminar()}>Cancelar</button>
        <button type="button" className={boton} disabled={ocupado || !producto}
          onClick={() => terminar({ producto })}>Confirmar solo en este lote, sin cambiar foto</button>
        <button type="button" disabled={!acepto || ocupado || !!zona} onClick={guardar}
          className="rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
          {ocupado ? 'Guardando…' : producto?.imagen_url ? 'Reemplazar foto actual' : 'Guardar foto'}
        </button>
      </div>
    </DialogContent>
  </Dialog>;
}
