import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Loader2, Palette, Search, Wand2 } from 'lucide-react';
import { supabase } from '@/lib/customSupabaseClient';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import {
  FORMATOS, PALETAS, ajustarFuente, cajaVisible, distribucion, encajar, nombreArchivo, partirEnLineas, precioTexto, textoSobre, tituloSugerido,
} from '@/lib/arteConPlantilla';

// ARTE GRATIS CON PLANTILLA (05/12/2026) · Sección NUEVA, aparte del flujo de Hermes.
// Dibuja la pieza en el navegador con código: foto real (con el fondo quitado aquí
// mismo, gratis), título, precio de catálogo, logo y teléfono. No usa la IA de
// imágenes, no escribe en la base, no encarga ni publica: solo descarga el PNG.

const hoyRD = () => new Date(Date.now() - 4 * 3600000).toISOString().slice(0, 10);
const FUENTE = (tam, peso = 800) => `${peso} ${tam}px Arial, Helvetica, sans-serif`;

async function cargarImagen(url, quitarFondo, cacheRef) {
  const clave = `${url}|${quitarFondo ? 1 : 0}`;
  if (cacheRef.current.has(clave)) return cacheRef.current.get(clave);
  const r = await fetch(url);
  if (!r.ok) throw new Error(`No se pudo bajar la foto (${r.status})`);
  let blob = await r.blob();
  if (quitarFondo) {
    const { removeBackground } = await import('@imgly/background-removal');
    blob = await removeBackground(blob);
  }
  let img = await createImageBitmap(blob);
  if (quitarFondo) {
    // Quitar el borde transparente: que el producto llene su espacio.
    const cv = document.createElement('canvas');
    cv.width = img.width; cv.height = img.height;
    const c = cv.getContext('2d', { willReadFrequently: true });
    c.drawImage(img, 0, 0);
    const caja = cajaVisible(c.getImageData(0, 0, img.width, img.height).data, img.width, img.height);
    if (caja && (caja.w < img.width || caja.h < img.height)) img = await createImageBitmap(img, caja.x, caja.y, caja.w, caja.h);
  }
  cacheRef.current.set(clave, img);
  return img;
}

function dibujar(ctx, d) {
  const L = distribucion(d.formato, { bullets: d.formato === 'historia' ? d.bullets.length : 0 });
  const tinta = textoSobre(d.fondo);
  const medir = (peso) => (t, tam) => { ctx.font = FUENTE(tam, peso); return ctx.measureText(t).width; };
  ctx.clearRect(0, 0, L.ancho, L.alto);
  ctx.fillStyle = d.fondo; // fondo liso
  ctx.fillRect(0, 0, L.ancho, L.alto);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Logo arriba (o el nombre si la empresa no tiene logo).
  if (d.logo) {
    const r = encajar(d.logo.width, d.logo.height, L.logo);
    ctx.drawImage(d.logo, r.x, r.y, r.w, r.h);
  } else if (d.empresa) {
    ctx.fillStyle = tinta;
    ctx.font = FUENTE(ajustarFuente(medir(800), d.empresa, L.logo.w, L.logo.h * 0.6));
    ctx.fillText(d.empresa, L.ancho / 2, L.logo.y + L.logo.h / 2);
  }

  // Título: lo que se LEE. Una palabra en el color de acento.
  const lineas = d.titulo.filter(Boolean);
  if (lineas.length) {
    const tamMax = Math.floor((L.titulo.h / lineas.length) * 0.92);
    const tam = Math.min(...lineas.map((l) => ajustarFuente(medir(900), l, L.titulo.w, tamMax)));
    ctx.font = FUENTE(tam, 900);
    const alto = tam * 1.05;
    const y0 = L.titulo.y + (L.titulo.h - alto * lineas.length) / 2 + alto / 2;
    lineas.forEach((linea, i) => {
      const palabras = linea.split(' ');
      const esp = ctx.measureText(' ').width;
      const total = palabras.reduce((s, p) => s + ctx.measureText(p).width, 0) + esp * (palabras.length - 1);
      let x = L.ancho / 2 - total / 2;
      ctx.textAlign = 'left';
      for (const p of palabras) {
        ctx.fillStyle = d.acento && p.toUpperCase() === d.acento.toUpperCase() ? d.colorAcento : tinta;
        ctx.fillText(p, x, y0 + i * alto);
        x += ctx.measureText(p).width + esp;
      }
      ctx.textAlign = 'center';
    });
  }

  // Cinta con la marca / subtítulo.
  if (d.subtitulo) {
    const tam = ajustarFuente(medir(700), d.subtitulo, L.cinta.w * 0.86, Math.floor(L.cinta.h * 0.62));
    ctx.font = FUENTE(tam, 700);
    const w = Math.min(L.cinta.w, ctx.measureText(d.subtitulo).width + tam * 1.6);
    ctx.fillStyle = d.colorAcento;
    ctx.fillRect(L.ancho / 2 - w / 2, L.cinta.y, w, L.cinta.h);
    ctx.fillStyle = textoSobre(d.colorAcento);
    ctx.fillText(d.subtitulo, L.ancho / 2, L.cinta.y + L.cinta.h / 2);
  }

  // El producto: lo más grande de la pieza, recortado sobre el fondo.
  if (d.producto) {
    const r = encajar(d.producto.width, d.producto.height, L.producto);
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.35)';
    ctx.shadowBlur = 40;
    ctx.shadowOffsetY = 18;
    ctx.drawImage(d.producto, r.x, r.y, r.w, r.h);
    ctx.restore();
  }

  // Ventajas (solo historia).
  if (d.formato === 'historia' && d.bullets.length) {
    const alto = L.lista.h / d.bullets.length;
    ctx.textAlign = 'left';
    d.bullets.forEach((b, i) => {
      const y = L.lista.y + alto * i + alto / 2;
      ctx.fillStyle = d.colorAcento;
      ctx.font = FUENTE(Math.floor(alto * 0.6), 900);
      ctx.fillText('✓', L.lista.x + L.lista.w * 0.18, y);
      ctx.fillStyle = tinta;
      ctx.font = FUENTE(Math.floor(alto * 0.5), 700);
      ctx.fillText(b, L.lista.x + L.lista.w * 0.18 + alto * 0.8, y);
    });
    ctx.textAlign = 'center';
  }

  // Precio de catálogo, en el color de acento.
  if (d.precio) {
    ctx.fillStyle = d.colorAcento;
    ctx.font = FUENTE(ajustarFuente(medir(900), d.precio, L.precio.w, Math.floor(L.precio.h * 0.85)), 900);
    ctx.fillText(d.precio, L.ancho / 2, L.precio.y + L.precio.h / 2);
  }

  // Teléfono abajo, siempre.
  ctx.fillStyle = d.colorAcento;
  ctx.fillRect(L.telefono.x, L.telefono.y, L.telefono.w, L.telefono.h);
  const tel = d.telefono ? `Tel. ${d.telefono}` : 'Falta el teléfono en Perfil de Empresa';
  ctx.fillStyle = textoSobre(d.colorAcento);
  ctx.font = FUENTE(ajustarFuente(medir(800), tel, L.telefono.w * 0.9, Math.floor(L.telefono.h * 0.5)));
  ctx.fillText(tel, L.ancho / 2, L.telefono.y + L.telefono.h / 2);
}

export function ArteConPlantilla() {
  const { empresa } = useAuth();
  const [abierto, setAbierto] = useState(false);
  const [deHoy, setDeHoy] = useState([]);
  const [codigo, setCodigo] = useState('');
  const [resultados, setResultados] = useState([]);
  const [pieza, setPieza] = useState(null);
  const [formato, setFormato] = useState('historia');
  const [titulo, setTitulo] = useState('');
  const [acento, setAcento] = useState('');
  const [subtitulo, setSubtitulo] = useState('');
  const [bullets, setBullets] = useState('');
  const [paleta, setPaleta] = useState(PALETAS[0]);
  const [quitarFondo, setQuitarFondo] = useState(true);
  const [imgs, setImgs] = useState({ producto: null, logo: null });
  const [estado, setEstado] = useState({ cargando: false, mensaje: '' });
  const canvasRef = useRef(null);
  const cache = useRef(new Map());

  // Las 3 de hoy, para no tener que buscarlas (solo lectura).
  useEffect(() => {
    if (!abierto) return;
    let vivo = true;
    (async () => {
      const { data: el } = await supabase.from('equipo_auto_elegidas').select('producto_id, rango').eq('fecha', hoyRD()).order('created_at');
      const ids = (el || []).map((e) => e.producto_id).filter(Boolean);
      if (!ids.length) { if (vivo) setDeHoy([]); return; }
      const { data: ps } = await supabase.from('productos').select('id, codigo, descripcion, precio, imagen_url').in('id', ids);
      if (vivo) setDeHoy(ids.map((id) => (ps || []).find((p) => p.id === id)).filter(Boolean));
    })();
    return () => { vivo = false; };
  }, [abierto]);

  const buscar = async () => {
    const c = codigo.trim();
    if (!c) return;
    setEstado({ cargando: true, mensaje: '' });
    const { data, error } = await supabase.from('productos').select('id, codigo, descripcion, precio, imagen_url')
      .ilike('codigo', `%${c}%`).order('codigo').limit(8);
    setEstado({ cargando: false, mensaje: error ? error.message : (data || []).length ? '' : 'No encontré ese código.' });
    setResultados(data || []);
  };

  const escoger = (p) => {
    setPieza(p);
    setResultados([]);
    const t = tituloSugerido(p.descripcion);
    setTitulo(t.join('\n'));
    setAcento(t[t.length - 1]?.split(' ').slice(-1)[0] || '');
    setSubtitulo('');
    setBullets('');
  };

  // Fotos: la del producto (con o sin fondo) y el logo de la empresa.
  useEffect(() => {
    if (!pieza) return;
    let vivo = true;
    (async () => {
      setEstado({ cargando: true, mensaje: quitarFondo ? 'Quitando el fondo de la foto (la primera vez tarda un poco)…' : 'Cargando la foto…' });
      try {
        const [producto, logo] = await Promise.all([
          pieza.imagen_url ? cargarImagen(pieza.imagen_url, quitarFondo, cache) : Promise.resolve(null),
          empresa?.logo_url ? cargarImagen(empresa.logo_url, false, cache).catch(() => null) : Promise.resolve(null),
        ]);
        if (!vivo) return;
        setImgs({ producto, logo });
        setEstado({ cargando: false, mensaje: pieza.imagen_url ? '' : 'Esta pieza no tiene foto: sube una en Inventario.' });
      } catch (e) {
        if (vivo) setEstado({ cargando: false, mensaje: `No se pudo preparar la foto: ${e.message}` });
      }
    })();
    return () => { vivo = false; };
  }, [pieza, quitarFondo, empresa?.logo_url]);

  // Si el dueño partió el título con Enter se respeta (2 renglones); si no, se parte solo.
  const lineas = titulo.includes('\n')
    ? titulo.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 2)
    : partirEnLineas(titulo);
  const listaBullets = bullets.split('\n').map((b) => b.trim()).filter(Boolean).slice(0, 3);

  const pintar = useCallback(() => {
    const cv = canvasRef.current;
    if (!cv || !pieza) return;
    const f = FORMATOS[formato];
    cv.width = f.ancho;
    cv.height = f.alto;
    dibujar(cv.getContext('2d'), {
      formato, titulo: lineas, acento, subtitulo: subtitulo.trim(), bullets: listaBullets,
      fondo: paleta.fondo, colorAcento: paleta.acento, precio: precioTexto(pieza.precio),
      producto: imgs.producto, logo: imgs.logo, telefono: empresa?.telefono || '', empresa: empresa?.nombre || '',
    });
  }, [pieza, formato, lineas.join('|'), acento, subtitulo, listaBullets.join('|'), paleta, imgs, empresa?.telefono, empresa?.nombre]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { pintar(); }, [pintar]);

  const descargar = () => {
    canvasRef.current?.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = nombreArchivo(pieza?.codigo, formato);
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }, 'image/png');
  };

  const palabrasTitulo = lineas.join(' ').split(' ').filter(Boolean);

  return (
    <div className="mb-4 rounded-xl border border-emerald-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-800">
            <Wand2 className="h-4 w-4 text-emerald-600" /> Arte gratis con plantilla
            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700">US$0 por pieza</span>
          </h2>
          <p className="text-xs text-slate-500">
            Se dibuja aquí con la foto real, sin IA de imágenes. No cambia lo de arriba ni publica: descargas el PNG.
          </p>
        </div>
        <button type="button" onClick={() => setAbierto((v) => !v)}
          className="rounded-md border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-50">
          {abierto ? 'Cerrar' : 'Abrir'}
        </button>
      </div>

      {abierto && (
        <div className="mt-3 grid gap-4 lg:grid-cols-[1fr_auto]">
          <div className="space-y-3 text-xs">
            <div>
              <div className="mb-1 font-semibold text-slate-600">1 · La pieza</div>
              {deHoy.length > 0 && (
                <div className="mb-2 flex flex-wrap gap-1">
                  <span className="self-center text-slate-400">Las de hoy:</span>
                  {deHoy.map((p) => (
                    <button key={p.id} type="button" onClick={() => escoger(p)}
                      className={`rounded-full border px-2 py-1 ${pieza?.id === p.id ? 'border-emerald-500 bg-emerald-50 text-emerald-800' : 'border-slate-300 text-slate-700 hover:bg-slate-50'}`}>
                      {p.codigo} · {p.descripcion?.slice(0, 28)}
                    </button>
                  ))}
                </div>
              )}
              <div className="flex gap-1">
                <input value={codigo} onChange={(e) => setCodigo(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') buscar(); }}
                  placeholder="O busca por código" className="w-48 rounded-md border border-slate-300 px-2 py-1" />
                <button type="button" onClick={buscar} className="flex items-center gap-1 rounded-md border border-slate-300 px-2 py-1 hover:bg-slate-50">
                  <Search className="h-3 w-3" /> Buscar
                </button>
              </div>
              {resultados.length > 0 && (
                <ul className="mt-1 max-h-40 overflow-auto rounded-md border border-slate-200">
                  {resultados.map((p) => (
                    <li key={p.id}>
                      <button type="button" onClick={() => escoger(p)} className="w-full px-2 py-1 text-left hover:bg-slate-50">
                        {p.codigo} · {p.descripcion} · {precioTexto(p.precio)}{p.imagen_url ? '' : ' · sin foto'}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {pieza && (
              <>
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="block">
                    <span className="font-semibold text-slate-600">2 · Título (máx. 3 palabras, 2 renglones)</span>
                    <textarea rows={2} value={titulo} onChange={(e) => setTitulo(e.target.value.toUpperCase())}
                      className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1 font-bold" />
                  </label>
                  <div className="space-y-2">
                    <label className="block">
                      <span className="font-semibold text-slate-600">Palabra en color</span>
                      <select value={acento} onChange={(e) => setAcento(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1">
                        <option value="">Ninguna</option>
                        {palabrasTitulo.map((p) => <option key={p} value={p}>{p}</option>)}
                      </select>
                    </label>
                    <label className="block">
                      <span className="font-semibold text-slate-600">Cinta (marca, opcional)</span>
                      <input value={subtitulo} onChange={(e) => setSubtitulo(e.target.value.toUpperCase())} placeholder="Ej.: RHYNO"
                        className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1" />
                    </label>
                  </div>
                </div>
                {formato === 'historia' && (
                  <label className="block">
                    <span className="font-semibold text-slate-600">Ventajas (hasta 3, una por renglón, 2-3 palabras)</span>
                    <textarea rows={3} value={bullets} onChange={(e) => setBullets(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1" />
                  </label>
                )}
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-semibold text-slate-600">3 · Formato</span>
                  {Object.entries(FORMATOS).map(([k, f]) => (
                    <button key={k} type="button" onClick={() => setFormato(k)}
                      className={`rounded-md border px-2 py-1 ${formato === k ? 'border-emerald-500 bg-emerald-50 text-emerald-800' : 'border-slate-300'}`}>{f.nombre}</button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="flex items-center gap-1 font-semibold text-slate-600"><Palette className="h-3 w-3" /> Colores</span>
                  {PALETAS.map((p) => (
                    <button key={p.nombre} type="button" onClick={() => setPaleta(p)} title={p.nombre}
                      className={`flex h-7 w-12 overflow-hidden rounded-md border-2 ${paleta.nombre === p.nombre ? 'border-emerald-500' : 'border-slate-200'}`}>
                      <span className="h-full w-2/3" style={{ background: p.fondo }} />
                      <span className="h-full w-1/3" style={{ background: p.acento }} />
                    </button>
                  ))}
                  <label className="ml-2 flex items-center gap-1">
                    <input type="checkbox" checked={quitarFondo} onChange={(e) => setQuitarFondo(e.target.checked)} /> Quitar el fondo de la foto
                  </label>
                </div>
                <p className="text-slate-500">
                  Precio de catálogo: <b>{precioTexto(pieza.precio) || 'sin precio'}</b> (no se edita). Teléfono y logo salen del Perfil de Empresa.
                </p>
              </>
            )}
            {estado.mensaje && (
              <p className={`flex items-center gap-1 ${estado.cargando ? 'text-slate-500' : 'text-amber-700'}`}>
                {estado.cargando && <Loader2 className="h-3 w-3 animate-spin" />} {estado.mensaje}
              </p>
            )}
          </div>

          {pieza && (
            <div className="flex flex-col items-center gap-2">
              <canvas ref={canvasRef} className="rounded-md border border-slate-200 shadow"
                style={{ width: formato === 'historia' ? 220 : 300, height: 'auto' }} />
              <button type="button" onClick={descargar} disabled={estado.cargando}
                className="flex items-center gap-1 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60">
                <Download className="h-3.5 w-3.5" /> Descargar PNG
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default ArteConPlantilla;
