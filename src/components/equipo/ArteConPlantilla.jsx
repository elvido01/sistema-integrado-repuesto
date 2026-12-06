import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Loader2, Palette, Search, Send, Wand2 } from 'lucide-react';
import { supabase } from '@/lib/customSupabaseClient';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import {
  FORMATOS, PALETAS, ESTILO_PIEZAS_BASE, ajustarFuente, comoPaletaPiezas, distribucion, encajar,
  LIMITE_SOLIDO, nombreArchivo, paletaDeMuestras, partirEnLineas, precioTexto, programarPara, textoSobre, textosPlantilla, tituloSugerido, tituloPregunta, vaEnColor, ACENTO_RENGLON2, selloVendidos,
} from '@/lib/arteConPlantilla';
import { FUENTE, cargarImagen, cargarLetra, dibujarPiezas } from './dibujoPiezas';
import { ganchoDelDia } from '@/lib/compararGanchos';

// ARTE GRATIS CON PLANTILLA (05/12/2026) · Sección NUEVA, aparte del flujo de Hermes.
// Dibuja la pieza en el navegador con código: foto real (con el fondo quitado aquí
// mismo, gratis), título, precio de catálogo, logo y teléfono. No usa la IA de
// imágenes, no escribe en la base, no encarga ni publica: solo descarga el PNG.

const hoyRD = () => new Date(Date.now() - 4 * 3600000).toISOString().slice(0, 10);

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
        ctx.fillStyle = vaEnColor(d.acento, p, i) ? d.colorAcento : tinta;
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


/** Píxeles de las piezas modelo (achicadas) para sacar su paleta. Solo lectura. */
async function paletaDePiezasModelo(tenantId) {
  if (!tenantId) return null;
  const { data, error } = await supabase.storage.from('equipo-estilo').list(tenantId, { limit: 50, sortBy: { column: 'name', order: 'asc' } });
  if (error) return null;
  const rutas = (data || []).filter((f) => /\.(png|jpe?g|webp)$/i.test(f.name)).slice(0, 8).map((f) => `${tenantId}/${f.name}`);
  if (!rutas.length) return null;
  const { data: firmadas } = await supabase.storage.from('equipo-estilo').createSignedUrls(rutas, 600);
  const cv = document.createElement('canvas');
  cv.width = 40; cv.height = 50;
  const c = cv.getContext('2d', { willReadFrequently: true });
  const partes = [];
  for (const f of firmadas || []) {
    if (!f?.signedUrl) continue;
    try {
      const r = await fetch(f.signedUrl);
      if (!r.ok) continue;
      const img = await createImageBitmap(await r.blob());
      c.clearRect(0, 0, 40, 50);
      c.drawImage(img, 0, 0, 40, 50);
      partes.push(c.getImageData(0, 0, 40, 50).data);
    } catch { /* una que no baje no importa */ }
  }
  if (!partes.length) return null;
  const todo = new Uint8ClampedArray(partes.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of partes) { todo.set(p, o); o += p.length; }
  return { ...paletaDeMuestras(todo), muestras: partes.length };
}

export function ArteConPlantilla({ onUsar = null, abrirCon = null }) {
  const { empresa, tenantId } = useAuth();
  const [abierto, setAbierto] = useState(false);
  const [deHoy, setDeHoy] = useState([]);
  const [codigo, setCodigo] = useState('');
  const [resultados, setResultados] = useState([]);
  const [pieza, setPieza] = useState(null);
  const [estilo, setEstilo] = useState('piezas'); // 'piezas' (como tus piezas modelo) | 'sencillo'
  const [formato, setFormato] = useState('post');
  const [sello, setSello] = useState('YA DISPONIBLE');
  const [paletaPiezas, setPaletaPiezas] = useState(null); // sacada de las piezas modelo
  const [colorPiezas, setColorPiezas] = useState('De tus piezas');
  const [titulo, setTitulo] = useState('');
  // (06/12) 'pregunta' «¿TE SIRVE ESTA BASE?» | 'nombre'. Se alterna cada día (prueba de
  // dos ganchos): el que se use queda en el nombre del archivo y se compara en
  // «¿Qué publicación vende?» (src/lib/compararGanchos.js).
  const ganchoHoy = ganchoDelDia(hoyRD());
  const [tipoTitulo, setTipoTitulo] = useState(ganchoHoy);
  const [acento, setAcento] = useState('');
  const [subtitulo, setSubtitulo] = useState('');
  const [bullets, setBullets] = useState('');
  const [paleta, setPaleta] = useState(PALETAS[0]);
  const [quitarFondo, setQuitarFondo] = useState(true);
  const [imgs, setImgs] = useState({ producto: null, logo: null });
  const [datosArte, setDatosArte] = useState(null); // (06/12) { vendidos_30d, modelos } de equipo_datos_arte
  const [conSelloVendidos, setConSelloVendidos] = useState(true);
  const [solido, setSolido] = useState(null); // null = lo decide la medición; true/false = a mano
  const [estado, setEstado] = useState({ cargando: false, mensaje: '' });
  const [letraLista, setLetraLista] = useState(false); // Anton cargada → se repinta
  const canvasRef = useRef(null);
  const cache = useRef(new Map());

  useEffect(() => { let vivo = true; cargarLetra().then(() => { if (vivo) setLetraLista(true); }); return () => { vivo = false; }; }, []);

  // Colores de las piezas modelo (solo lectura; una vez por apertura).
  useEffect(() => {
    if (!abierto || paletaPiezas) return;
    let vivo = true;
    paletaDePiezasModelo(tenantId).then((p) => { if (vivo) setPaletaPiezas(p || { ...ESTILO_PIEZAS_BASE, muestras: 0 }); })
      .catch(() => { if (vivo) setPaletaPiezas({ ...ESTILO_PIEZAS_BASE, muestras: 0 }); });
    return () => { vivo = false; };
  }, [abierto, tenantId, paletaPiezas]);

  // Las 3 de hoy, para no tener que buscarlas (solo lectura).
  useEffect(() => {
    if (!abierto) return;
    let vivo = true;
    (async () => {
      const { data: el } = await supabase.from('equipo_auto_elegidas').select('producto_id, rango, fecha, hora_publicar, trabajo_id').eq('fecha', hoyRD()).order('created_at');
      const ids = (el || []).map((e) => e.producto_id).filter(Boolean);
      if (!ids.length) { if (vivo) setDeHoy([]); return; }
      const { data: ps } = await supabase.from('productos').select('id, codigo, descripcion, precio, imagen_url').in('id', ids);
      // (06/12/2026) Con su hora de salida y su trabajo: «Mandar a publicar» llega al Paso 3
      // con la hora puesta y, si Hermes ya escribió los textos, con esos.
      if (vivo) {
        setDeHoy((el || []).filter((e) => e.producto_id).map((e) => {
          const p = (ps || []).find((x) => x.id === e.producto_id);
          return p ? { ...p, _hoy: { fecha: e.fecha, hora: e.hora_publicar, trabajo_id: e.trabajo_id } } : null;
        }).filter(Boolean));
      }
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

  // (06/12/2026) Desde el Paso 1: «Arte gratis con plantilla» abre esta sección con
  // la pieza elegida ya cargada (abrirCon = { pieza, en }).
  const cajaRef = useRef(null);
  useEffect(() => {
    if (!abrirCon?.pieza) return;
    setAbierto(true);
    escoger(abrirCon.pieza);
    setTimeout(() => cajaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  }, [abrirCon?.en]); // eslint-disable-line react-hooks/exhaustive-deps

  const escoger = (p) => {
    setPieza(p);
    setSolido(null);
    setResultados([]);
    ponerTitulo(p, tipoTitulo);
    setBullets('');
  };

  // (06/12/2026) Título en pregunta (como el arte de Hermes) o con el nombre de la pieza.
  const ponerTitulo = (p, tipo) => {
    const q = tipo === 'pregunta' ? tituloPregunta(p?.descripcion) : null;
    if (q) {
      setTitulo(q.lineas.join('\n'));
      setAcento(q.acento);
      setSubtitulo(q.subtitulo);
      return;
    }
    const t = tituloSugerido(p?.descripcion);
    setTitulo(t.join('\n'));
    setAcento(t[t.length - 1]?.split(' ').slice(-1)[0] || '');
    setSubtitulo('');
  };

  // (06/12/2026) Vendidas en 30 días (para el sello) y motos de la pieza. Solo lectura.
  useEffect(() => {
    setDatosArte(null);
    if (!pieza?.id) return undefined;
    let vivo = true;
    supabase.rpc('equipo_datos_arte', { p_producto: pieza.id })
      .then(({ data }) => { if (vivo) setDatosArte(data || null); }, () => {});
    return () => { vivo = false; };
  }, [pieza?.id]);
  const sello30 = selloVendidos(datosArte?.vendidos_30d, pieza?.descripcion);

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

  const coloresPiezas = [paletaPiezas || ESTILO_PIEZAS_BASE, ...PALETAS.map(comoPaletaPiezas)];
  // Pieza cromada o clara (mucho semitransparente): sólida por dentro, salvo que el dueño diga otra cosa.
  const versiones = imgs.producto?.normal ? imgs.producto : null;
  const sugiereSolido = !!versiones && versiones.fraccion > LIMITE_SOLIDO;
  const usaSolido = solido ?? sugiereSolido;
  const fotoProducto = versiones ? (usaSolido ? versiones.solido : versiones.normal) : imgs.producto;

  // Dibuja la pieza en un lienzo y en el formato que se pida (la vista previa
  // usa el elegido; «Mandar a publicar» dibuja el feed y la historia).
  const pintarEn = useCallback((cv, fmt) => {
    if (!cv || !pieza) return;
    const f = FORMATOS[fmt];
    cv.width = f.ancho;
    cv.height = f.alto;
    const comun = {
      formato: fmt, titulo: lineas, acento, subtitulo: subtitulo.trim(), bullets: listaBullets, precio: precioTexto(pieza.precio),
      producto: fotoProducto, logo: imgs.logo, telefono: empresa?.telefono || '', empresa: empresa?.nombre || '',
    };
    if (estilo === 'piezas') {
      const p = coloresPiezas.find((x) => x.nombre === colorPiezas) || coloresPiezas[0];
      dibujarPiezas(cv.getContext('2d'), { ...comun, fondo: p.fondo, brillo: p.brillo, colorAcento: p.acento, sello: sello.trim(), vendidos: conSelloVendidos ? sello30 : null });
    } else {
      dibujar(cv.getContext('2d'), { ...comun, fondo: paleta.fondo, colorAcento: paleta.acento });
    }
  }, [letraLista, sello30?.grande, sello30?.chico?.[0], conSelloVendidos, pieza, estilo, sello, colorPiezas, paletaPiezas, fotoProducto, lineas.join('|'), acento, subtitulo, listaBullets.join('|'), paleta, imgs, empresa?.telefono, empresa?.nombre]); // eslint-disable-line react-hooks/exhaustive-deps

  const pintar = useCallback(() => pintarEn(canvasRef.current, formato), [pintarEn, formato]);

  useEffect(() => { pintar(); }, [pintar]);

  // ── (06/12/2026) «Mandar a publicar»: el mismo camino que «Usar esta pieza» del
  // Paso 2. Se suben el feed (4:5) y la historia (9:16) donde los sube el Paso 2
  // (ai-marketing, pública: Meta la descarga ella misma) y se llena el Paso 3. La
  // publicación la programa el dueño allí, como siempre; al quedar programada,
  // Hermes ya no encarga el arte de IA de esa pieza (equipo_auto_avanzar).
  const [mandando, setMandando] = useState(false);
  const subirArte = async (fmt) => {
    const cv = document.createElement('canvas');
    pintarEn(cv, fmt);
    const blob = await new Promise((ok, mal) => cv.toBlob((b) => (b ? ok(b) : mal(new Error('No se pudo dibujar la pieza'))), 'image/png'));
    // El gancho va en el nombre: así se mide cuál para más gente, sin tocar la base.
    const ruta = `promos/${Date.now()}-${Math.random().toString(36).slice(2)}-plantilla-${tipoTitulo}-${fmt}.png`;
    const { error } = await supabase.storage.from('ai-marketing').upload(ruta, blob, { contentType: 'image/png' });
    if (error) throw error;
    return supabase.storage.from('ai-marketing').getPublicUrl(ruta).data.publicUrl;
  };
  const mandarAPublicar = async () => {
    if (!pieza || !onUsar || mandando) return;
    setMandando(true);
    setEstado({ cargando: true, mensaje: 'Subiendo el arte (feed e historia)…' });
    try {
      const [feed, historia] = await Promise.all([subirArte('post'), subirArte('historia')]);
      const hoy = pieza._hoy || deHoy.find((p) => p.id === pieza.id)?._hoy || null;
      // Los textos que ya escribió Hermes para esta pieza, si los hay (solo lectura).
      let copy = null;
      if (hoy?.trabajo_id) {
        const { data: ap } = await supabase.from('equipo_aprobaciones').select('contenido, revision_num, creado_en')
          .eq('trabajo_id', hoy.trabajo_id).order('revision_num', { ascending: false }).order('creado_en', { ascending: false }).limit(1);
        copy = ap?.[0]?.contenido?.copy || null;
      }
      const base = textosPlantilla({ descripcion: pieza.descripcion, precio: pieza.precio, telefono: empresa?.telefono, empresa: empresa?.nombre });
      const texto = (x) => (typeof x === 'string' ? x : x?.texto || x?.text || '');
      const { _hoy, ...producto } = pieza;
      // (06/12/2026) Con la existencia del sistema, como la manda el arte de Hermes
      // (EncargoArte): sin ella el Paso 3 decía «el sistema dice que hay 0». Solo lectura.
      const { data: stock } = await supabase.rpc('get_stock_actual', { producto_uuid: pieza.id });
      producto.existencia = Number(stock || 0);
      onUsar({
        programarPara: programarPara(hoy?.fecha, hoy?.hora),
        producto,
        sinDescuento: true,
        titulo: pieza.descripcion || '',
        media: { imagen_feed: feed, imagen_historia: historia },
        textos: {
          facebook: texto(copy?.facebook) || base.facebook,
          instagram: texto(copy?.instagram) || base.instagram,
          tiktok: base.tiktok,
          youtube: base.youtube,
        },
      });
      setEstado({ cargando: false, mensaje: '' });
    } catch (e) {
      setEstado({ cargando: false, mensaje: `No se pudo mandar a publicar: ${e.message}` });
    } finally {
      setMandando(false);
    }
  };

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

  const palabrasTitulo = [...new Set(lineas.join(' ').replace(/[¿?¡!.,:;]/g, '').split(' ').filter(Boolean))];

  return (
    <div ref={cajaRef} className="mb-4 scroll-mt-4 rounded-xl border border-emerald-200 bg-white p-4 shadow-sm">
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
                    <span className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-600">2 · Título (2 renglones)
                        <span className="ml-1 font-normal text-slate-400" title="Se alterna cada día para comparar los dos ganchos en «¿Qué publicación vende?». Puedes cambiarlo.">
                          · hoy toca {ganchoHoy === 'pregunta' ? '¿Pregunta?' : 'Nombre'}
                        </span>
                      </span>
                      <span className="inline-flex overflow-hidden rounded-md border border-slate-300">
                        {[['pregunta', '¿Pregunta?'], ['nombre', 'Nombre']].map(([v, t]) => (
                          <button key={v} type="button" onClick={() => { setTipoTitulo(v); ponerTitulo(pieza, v); }}
                            className={`px-2 py-0.5 text-[11px] font-semibold ${tipoTitulo === v ? 'bg-violet-600 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'}`}>{t}</button>
                        ))}
                      </span>
                    </span>
                    <textarea rows={2} value={titulo} onChange={(e) => setTitulo(e.target.value.toUpperCase())}
                      className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1 font-bold" />
                  </label>
                  <div className="space-y-2">
                    <label className="block">
                      <span className="font-semibold text-slate-600">Palabra en color</span>
                      <select value={acento} onChange={(e) => setAcento(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1">
                        <option value="">Ninguna</option>
                        {lineas.length > 1 && <option value={ACENTO_RENGLON2}>Todo el 2º renglón</option>}
                        {palabrasTitulo.map((p) => <option key={p} value={p}>{p}</option>)}
                      </select>
                    </label>
                    <label className="block">
                      <span className="font-semibold text-slate-600">Cinta (qué pieza es o la marca, opcional)</span>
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
                  <span className="font-semibold text-slate-600">Estilo</span>
                  {[['piezas', 'Como tus piezas'], ['sencillo', 'Sencillo']].map(([k, t]) => (
                    <button key={k} type="button" onClick={() => setEstilo(k)}
                      className={`rounded-md border px-2 py-1 ${estilo === k ? 'border-emerald-500 bg-emerald-50 text-emerald-800' : 'border-slate-300'}`}>{t}</button>
                  ))}
                  {estilo === 'piezas' && (
                    <span className="text-slate-400">
                      {paletaPiezas == null ? 'leyendo los colores de tus piezas modelo…'
                        : paletaPiezas.muestras ? `colores sacados de ${paletaPiezas.muestras} pieza(s) modelo` : 'sin piezas modelo: colores de la casa'}
                    </span>
                  )}
                </div>
                {estilo === 'piezas' && (
                  <label className="block">
                    <span className="font-semibold text-slate-600">Cinta de abajo</span>
                    <input value={sello} onChange={(e) => setSello(e.target.value.toUpperCase())} placeholder="YA DISPONIBLE (vacío = sin cinta)"
                      className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1 sm:w-64" />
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
                  {(estilo === 'piezas' ? coloresPiezas : PALETAS).map((p) => {
                    const activo = estilo === 'piezas' ? colorPiezas === p.nombre : paleta.nombre === p.nombre;
                    return (
                      <button key={p.nombre} type="button" title={p.nombre}
                        onClick={() => (estilo === 'piezas' ? setColorPiezas(p.nombre) : setPaleta(p))}
                        className={`flex h-7 w-12 overflow-hidden rounded-md border-2 ${activo ? 'border-emerald-500' : 'border-slate-200'}`}>
                        <span className="h-full w-2/3" style={{ background: p.brillo ? `radial-gradient(circle, ${p.brillo}, ${p.fondo})` : p.fondo }} />
                        <span className="h-full w-1/3" style={{ background: p.acento }} />
                      </button>
                    );
                  })}
                  <label className="ml-2 flex items-center gap-1">
                    <input type="checkbox" checked={quitarFondo} onChange={(e) => setQuitarFondo(e.target.checked)} /> Quitar el fondo de la foto
                  </label>
                  {estilo === 'piezas' && sello30 && (
                    <label className="flex items-center gap-1" title="Dato real: unidades vendidas en los últimos 30 días (la misma cuenta del Paso 1). Sale solo con 10 o más.">
                      <input type="checkbox" checked={conSelloVendidos} onChange={(e) => setConSelloVendidos(e.target.checked)} />
                      Sello «{sello30.grande} {sello30.chico.join(' ').toLowerCase()}»
                    </label>
                  )}
                  {quitarFondo && versiones && (
                    <label className="flex items-center gap-1" title="Para piezas cromadas o claras: el quitador de fondo las deja transparentes; esto las rellena con la foto original.">
                      <input type="checkbox" checked={usaSolido} onChange={(e) => setSolido(e.target.checked)} /> Producto sólido
                      <span className="text-slate-400">
                        {solido == null ? (sugiereSolido ? `(automático: quedaba ${Math.round(versiones.fraccion * 100)}% transparente)` : '(automático)') : ''}
                      </span>
                    </label>
                  )}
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
              {onUsar && (
                <button type="button" onClick={mandarAPublicar} disabled={estado.cargando || mandando}
                  title="Sube el arte (feed e historia) y llena «Publicar una promoción» (Paso 3) con la pieza, el precio, los textos y la hora. Ahí lo programas, como el arte de Hermes."
                  className="flex items-center gap-1 rounded-md bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-700 disabled:opacity-60">
                  {mandando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />} Mandar a publicar
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default ArteConPlantilla;
