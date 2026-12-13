// =====================================================================
// Videos IA — Mis motocicletas (12/12/2026)
// ---------------------------------------------------------------------
// Ficha de la moto, sus fotos por vista y, en cada foto, las piezas marcadas
// (EditorZonas) con los artículos REALES del inventario vinculados a cada
// una. Nada se vincula solo: las sugerencias (por código del prototipo o por
// compatibilidad del catálogo) se confirman una por una.
// Escribe solo en las tablas videos_ia_* (RLS por empresa). No toca
// productos, precios ni existencias.
// =====================================================================
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { useToast } from '@/components/ui/use-toast';
import { Button } from '@/components/ui/button';
import { ArrowLeft, Bike, Copy, ImagePlus, Link2, Loader2, Plus, RefreshCw, Save, Search, Sparkles, Unlink, Upload } from 'lucide-react';
import { VISTAS, nombrePieza, normalizarPunto, poligonosDeMascara } from '@/lib/videosIA';
import PRUSS from '@/lib/videosIAPruss.json';
import { EditorZonas, ListaZonas, NOMBRE_SIN_PONER } from './EditorZonas';
import { ponerFotoProducto } from '@/lib/fotoProducto';

const BUCKET = 'ai-marketing';
const rd = (n) => `RD$${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

/** Medidas reales de una imagen (las coordenadas son relativas a ellas). */
const medidas = (src) => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve({ ancho: img.naturalWidth, alto: img.naturalHeight });
  img.onerror = () => reject(new Error('No se pudo leer la imagen.'));
  img.src = src;
});

async function subirFoto(tenantId, motoId, vista, archivo) {
  if (!/^image\/(png|jpe?g|webp)$/.test(archivo.type)) throw new Error('Solo PNG, JPG o WEBP.');
  if (archivo.size > 12 * 1024 * 1024) throw new Error('La foto pasa de 12 MB.');
  const url = URL.createObjectURL(archivo);
  try {
    const { ancho, alto } = await medidas(url);
    const ext = archivo.type === 'image/png' ? 'png' : archivo.type === 'image/webp' ? 'webp' : 'jpg';
    const ruta = `videos-ia/${tenantId}/motos/${motoId}/${vista}-${Date.now()}.${ext}`;
    const { error } = await supabase.storage.from(BUCKET).upload(ruta, archivo, { contentType: archivo.type, upsert: false });
    if (error) throw new Error(error.message);
    const { data } = supabase.storage.from(BUCKET).getPublicUrl(ruta);
    return { url: data.publicUrl, ancho, alto };
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ── La foto del artículo: doble clic para ponerla o cambiarla ───────
// Es la foto del artículo en todo MotoFlow (catálogo, tienda, promociones):
// cambiar una que ya existe se confirma. No toca precio ni existencia.
function FotoArticulo({ producto, tam = 'h-9 w-9', onFoto }) {
  const { tenantId } = useAuth();
  const { toast } = useToast();
  const entrada = useRef(null);
  const [subiendo, setSubiendo] = useState(false);
  const abrir = () => {
    if (subiendo) return;
    if (producto.imagen_url && !window.confirm(`¿Cambiar la foto de «${producto.descripcion}»? Se cambia en todo MotoFlow (catálogo, tienda y promociones).`)) return;
    entrada.current?.click();
  };
  const subir = async (e) => {
    const archivo = e.target.files?.[0];
    e.target.value = '';
    if (!archivo) return;
    setSubiendo(true);
    try {
      const url = await ponerFotoProducto({ tenantId, producto, archivo });
      onFoto?.(producto.id, url);
      toast({ title: 'Foto puesta', description: `${producto.codigo} · ${producto.descripcion}` });
    } catch (err) {
      toast({ variant: 'destructive', title: 'No se subió la foto', description: err.message || 'Inténtalo otra vez.' });
    } finally {
      setSubiendo(false);
    }
  };
  const titulo = producto.imagen_url ? 'Doble clic para cambiar la foto' : 'Doble clic para poner la foto';
  return (
    <div className={`relative shrink-0 cursor-pointer ${tam}`} onDoubleClick={abrir} title={titulo}>
      {producto.imagen_url
        ? <img src={producto.imagen_url} alt="" className="h-full w-full rounded object-contain" />
        : <div className="flex h-full w-full items-center justify-center rounded border border-dashed border-slate-300 bg-slate-100 text-center text-[9px] leading-tight text-slate-400 hover:border-violet-400 hover:text-violet-600">sin foto</div>}
      {subiendo && <div className="absolute inset-0 flex items-center justify-center rounded bg-white/70"><Loader2 className="h-4 w-4 animate-spin text-violet-600" /></div>}
      <input ref={entrada} type="file" accept="image/*" className="hidden" onChange={subir} />
    </div>
  );
}

// ── Buscar artículos reales para una zona ────────────────────────────
function BuscarArticulos({ moto, yaVinculados, sugeridos, onVincular, onFoto }) {
  const [q, setQ] = useState('');
  const ids = moto?.modelos_ids?.length ? moto.modelos_ids : (moto?.modelo_id ? [moto.modelo_id] : []);
  const clave = ids.join(',');
  const [compatibles, setCompatibles] = useState(ids.length > 0);
  const [lista, setLista] = useState([]);
  const [cargando, setCargando] = useState(false);

  const buscar = useCallback(async () => {
    setCargando(true);
    try {
      if (compatibles && ids.length) {
        let c = supabase.from('productos').select('id,codigo,referencia,descripcion,precio,imagen_url,activo')
          .overlaps('modelos_ids', ids).eq('activo', true).order('descripcion').limit(40);
        const t = q.trim();
        if (t) c = c.or(`codigo.ilike.%${t}%,referencia.ilike.%${t}%,descripcion.ilike.%${t}%`);
        const { data, error } = await c;
        if (error) throw error;
        const conStock = await Promise.all((data || []).map(async (p) => {
          const { data: s } = await supabase.rpc('get_stock_actual', { producto_uuid: p.id });
          return { ...p, existencia: Number(s || 0), compatible: true };
        }));
        setLista(conStock);
      } else {
        if (q.trim().length < 2) { setLista([]); return; }
        const { data, error } = await supabase.rpc('get_productos_paginados', {
          p_limit: 30, p_offset: 0, p_search_term: q.trim(), p_marca_filter: null, p_modelo_filter: null, p_include_zero_stock: true,
        });
        if (error) throw error;
        setLista((data || []).map((p) => ({ ...p, existencia: Number(p.existencia || 0), compatible: false })));
      }
    } finally {
      setCargando(false);
    }
  }, [q, compatibles, clave]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (compatibles) buscar(); }, [compatibles]); // eslint-disable-line react-hooks/exhaustive-deps

  const fila = (p, sugerido = false) => {
    const ya = yaVinculados.has(p.id);
    return (
      <div key={p.id} className={`flex items-center gap-2 rounded border p-1.5 text-[11px] ${sugerido ? 'border-amber-300 bg-amber-50' : 'bg-white'}`}>
        <FotoArticulo producto={p} onFoto={(id, url) => { setLista((l) => l.map((x) => (x.id === id ? { ...x, imagen_url: url } : x))); onFoto?.(id, url); }} />
        <div className="min-w-0 flex-1">
          <div className="break-words font-semibold leading-tight">{p.descripcion}</div>
          <div className="text-slate-500">
            {p.codigo} · {rd(p.precio)} · <span className={p.existencia > 0 ? 'text-emerald-700' : 'font-semibold text-red-600'}>exist. {p.existencia}</span>
            {p.compatible && <span className="ml-1 rounded bg-emerald-100 px-1 text-emerald-700">compatible</span>}
          </div>
        </div>
        <Button size="sm" variant={ya ? 'ghost' : 'outline'} className="h-6 px-2 text-[10px]" disabled={ya} onClick={() => onVincular(p)}>
          {ya ? 'vinculado' : <><Link2 className="mr-1 h-3 w-3" />Vincular</>}
        </Button>
      </div>
    );
  };

  return (
    <div className="space-y-1.5">
      {sugeridos?.length > 0 && (
        <div className="space-y-1">
          <div className="text-[11px] font-semibold text-amber-700">Sugeridos (confírmalos tú: no se vinculan solos)</div>
          {sugeridos.map((p) => fila(p, true))}
        </div>
      )}
      <div className="flex gap-1">
        <input className="h-7 min-w-0 flex-1 rounded border px-2 text-xs" placeholder="Código, referencia o descripción"
          value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') buscar(); }} />
        <Button size="sm" variant="outline" className="h-7 px-2" onClick={buscar} disabled={cargando}>
          {cargando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
        </Button>
      </div>
      {ids.length ? (
        <label className="flex items-center gap-1 text-[11px] text-slate-600">
          <input type="checkbox" checked={compatibles} onChange={(e) => setCompatibles(e.target.checked)} />
          Solo los que el catálogo dice que sirven para {moto.marca} {moto.modelo}
        </label>
      ) : (
        <p className="text-[11px] text-amber-700">Esta moto no está atada a un modelo del catálogo: no hay compatibilidad confirmada. Vincula a mano.</p>
      )}
      <div className="max-h-[55vh] space-y-1 overflow-y-auto pr-1">
        {lista.map((p) => fila(p))}
        {!cargando && !lista.length && <p className="text-[11px] text-slate-400">Busca un artículo para vincularlo a esta pieza.</p>}
      </div>
    </div>
  );
}

// ── El editor de una foto: zonas + artículos ─────────────────────────
// La máscara que devuelve Gemini (PNG gris, recortado a su caja) → brillo por píxel.
async function leerMascara(dataUrl) {
  const src = dataUrl.startsWith('data:') ? dataUrl : `data:image/png;base64,${dataUrl}`;
  const img = await new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = mal; i.src = src; });
  const w = img.naturalWidth, h = img.naturalHeight;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  const px = g.getImageData(0, 0, w, h).data;
  const alfa = new Uint8Array(w * h);
  // Gris (R=G=B) o con transparencia: se toma lo más claro de los dos.
  let max = 0;
  for (let i = 0; i < w * h; i += 1) { const v = Math.min(px[i * 4], px[i * 4 + 3]); alfa[i] = v; if (v > max) max = v; }
  // Si la máscara viene tenue, el corte va a la mitad de su máximo.
  return { alfa, w, h, umbral: max > 0 && max <= 127 ? Math.floor(max / 2) : 127 };
}
// La vista de la foto, en inglés para Gemini.
const TANDA = 4;
const VISTAS_EN = { lateral_der: 'right side', lateral_izq: 'left side', frontal: 'front', trasera: 'rear' };
const normNombre = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function EditorFoto({ moto, foto, onVolver }) {
  const { toast } = useToast();
  const [zonas, setZonas] = useState([]);
  const [originales, setOriginales] = useState([]);
  const [sel, setSel] = useState(0);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [sugeridos, setSugeridos] = useState({});
  const [sucio, setSucio] = useState(false);
  const [detectando, setDetectando] = useState(false);
  const [avance, setAvance] = useState('');

  const cargar = useCallback(async () => {
    setCargando(true);
    const { data, error } = await supabase.from('videos_ia_zonas')
      .select('id,nombre,poligonos,punto,color,intensidad,orden,revisar,foto_version,videos_ia_zona_productos(producto_id,productos(id,codigo,descripcion,precio,imagen_url,activo))')
      .eq('foto_id', foto.id).order('orden');
    setCargando(false);
    if (error) { toast({ variant: 'destructive', title: 'No se pudieron leer las piezas', description: error.message }); return; }
    const z = (data || []).map((r) => ({
      ...r, productos: (r.videos_ia_zona_productos || []).map((x) => x.productos).filter(Boolean),
    }));
    setZonas(z);
    setOriginales(z);
    setSel(0);
    setSucio(false);
  }, [foto.id, toast]);
  useEffect(() => { cargar(); }, [cargar]);

  // Sugerencias del prototipo (solo la Pruss): por código exacto, para confirmar.
  useEffect(() => {
    const esPruss = /loncin/i.test(moto.marca) && /pruss/i.test(moto.modelo);
    if (!esPruss) return;
    const codigos = Object.values(PRUSS.sugerencias).flat();
    if (!codigos.length) return;
    (async () => {
      const { data } = await supabase.from('productos').select('id,codigo,descripcion,precio,imagen_url,activo').in('codigo', codigos).eq('activo', true).order('codigo');
      const conStock = await Promise.all((data || []).map(async (p) => {
        const { data: s } = await supabase.rpc('get_stock_actual', { producto_uuid: p.id });
        return { ...p, existencia: Number(s || 0), compatible: true };
      }));
      const porNombre = {};
      Object.entries(PRUSS.sugerencias).forEach(([nombre, cods]) => {
        porNombre[nombre.toLowerCase()] = conStock.filter((p) => cods.includes(p.codigo));
      });
      setSugeridos(porNombre);
    })();
  }, [moto.marca, moto.modelo]);

  const z = zonas[sel];
  const vinculados = useMemo(() => new Set((z?.productos || []).map((p) => p.id)), [z]);
  const sugeridosZona = (sugeridos[String(z?.nombre || '').toLowerCase()] || []).filter((p) => !vinculados.has(p.id));

  const cambiar = (n) => { setZonas(n); setSucio(true); };
  // La foto nueva de un artículo, en todas partes donde se ve (no es un cambio de piezas: no ensucia).
  const fotoPuesta = (id, url) => {
    const poner = (lista) => lista.map((x) => ({ ...x, productos: (x.productos || []).map((p) => (p.id === id ? { ...p, imagen_url: url } : p)) }));
    setZonas(poner);
    setOriginales(poner);
    setSugeridos((sg) => Object.fromEntries(Object.entries(sg).map(([k, l]) => [k, l.map((p) => (p.id === id ? { ...p, imagen_url: url } : p))])));
  };
  // Si la pieza aún se llama «Pieza N», toma el nombre del artículo («GUARDALODO DELT STRAYKER 125» → «Guardalodo delantero»).
  const nombreDe = (desc) => nombrePieza(desc, [moto.marca, moto.modelo]);
  const vincular = (p) => {
    const actual = zonas[sel];
    const nombre = NOMBRE_SIN_PONER.test(String(actual?.nombre || '').trim()) ? nombreDe(p.descripcion) : '';
    const n = zonas.map((x, i) => (i === sel ? { ...x, ...(nombre ? { nombre } : {}), productos: [...(x.productos || []), p] } : x));
    cambiar(n);
    if (nombre) toast({ title: `Le puse de nombre «${nombre}»`, description: 'Así sale escrito en el video. Cámbialo a la derecha si quieres.' });
  };
  const desvincular = (id) => {
    const n = zonas.map((x, i) => (i === sel ? { ...x, productos: (x.productos || []).filter((p) => p.id !== id) } : x));
    cambiar(n);
  };

  // La IA marca las piezas en la foto, sola:
  //  · las piezas con nombre que aún no están marcadas, y
  //  · los artículos del catálogo de esta moto que tienen foto y todavía no
  //    están en ninguna pieza (se agrupan por nombre: «Aro trasero», …).
  // Va en tandas de 4 (la función tiene 150 s); todo queda «por revisar» hasta «Guardar piezas».
  const detectar = async () => {
    const ids = moto?.modelos_ids?.length ? moto.modelos_ids : (moto?.modelo_id ? [moto.modelo_id] : []);
    const yaEnPieza = new Set(zonas.flatMap((x) => (x.productos || []).map((p) => p.id)));
    // 1) piezas con nombre y sin marcar
    const tareas = zonas.map((x, i) => ({ x, i }))
      .filter(({ x }) => !(x.poligonos || []).length && String(x.nombre || '').trim() && !NOMBRE_SIN_PONER.test(String(x.nombre).trim()))
      .map(({ x, i }) => ({ i, nombre: x.nombre.trim(), productos: x.productos || [] }));
    // 2) artículos compatibles con foto que no están en ninguna pieza
    if (ids.length) {
      const { data, error } = await supabase.from('productos').select('id,codigo,descripcion,precio,imagen_url,activo')
        .overlaps('modelos_ids', ids).eq('activo', true).not('imagen_url', 'is', null).order('descripcion').limit(300);
      if (error) { toast({ variant: 'destructive', title: 'No se pudo leer el catálogo', description: error.message }); return; }
      const nombres = new Set(tareas.map((t) => normNombre(t.nombre)));
      const grupos = new Map();
      (data || []).filter((p) => p.imagen_url && !yaEnPieza.has(p.id)).forEach((p) => {
        const nombre = nombreDe(p.descripcion);
        const k = normNombre(nombre);
        if (!k || nombres.has(k)) return;
        if (!grupos.has(k)) grupos.set(k, { i: null, nombre, productos: [] });
        grupos.get(k).productos.push(p);
      });
      tareas.push(...grupos.values());
    }
    // 3) artículos metidos en una pieza que es otra cosa (p. ej. un guardalodo
    //    dentro de «Amortiguador trasero»): se separan a su propia pieza.
    const mal = [];
    zonas.forEach((x, zi) => {
      const prods = x.productos || [];
      if (prods.length < 2) return;
      const propio = new Set([normNombre(x.nombre), normNombre(nombreDe(prods[0].descripcion))]);
      prods.forEach((p) => {
        const nombre = nombreDe(p.descripcion);
        const k = normNombre(nombre);
        if (!k || propio.has(k) || [...propio].some((n) => n && (n.startsWith(k) || k.startsWith(n)))) return;
        mal.push({ p, zi, nombre, k, zona: x.nombre });
      });
    });
    if (mal.length && window.confirm(`Estos artículos están dentro de una pieza que parece otra cosa:\n\n${mal.map((m) => `· ${m.p.descripcion}  (en «${m.zona}»)`).join('\n')}\n\n¿Separarlos para que la IA les marque su propio lugar? (Si no los encuentra, se quedan donde están.)`)) {
      mal.forEach((m) => {
        let t = tareas.find((x) => x.i == null && normNombre(x.nombre) === m.k);
        if (!t) { t = { i: null, nombre: m.nombre, productos: [], sacar: [] }; tareas.push(t); }
        t.productos.push(m.p);
        (t.sacar = t.sacar || []).push({ zi: m.zi, id: m.p.id });
      });
    }
    if (!tareas.length) {
      toast({ title: 'No hay nada nuevo que marcar', description: 'Todos los artículos con foto de esta moto ya están en una pieza. A los que no tienen foto, ponle una (doble clic en el cuadrito) y vuelve a pulsar.' });
      return;
    }
    if (tareas.length > TANDA && !window.confirm(`La IA va a buscar ${tareas.length} piezas en la foto (${Math.ceil(tareas.length / TANDA)} tandas, cerca de 1 minuto cada una):\n\n${tareas.map((t) => t.nombre).join(', ')}\n\n¿Seguir?`)) return;
    setDetectando(true);
    let actuales = zonas;
    const halladas = [];
    const faltan = [];
    try {
      for (let a = 0; a < tareas.length; a += TANDA) {
        const tanda = tareas.slice(a, a + TANDA);
        setAvance(`${Math.min(a + TANDA, tareas.length)} de ${tareas.length}`);
        const { data, error } = await supabase.functions.invoke('videos-ia', { body: {
          accion: 'detectar', foto_url: foto.url, moto: `${moto.marca} ${moto.modelo}`, vista: VISTAS_EN[foto.vista] || '',
          piezas: tanda.map((t) => ({ nombre: t.nombre, pista: t.productos[0]?.descripcion || '', producto_id: t.productos.find((p) => p.imagen_url)?.id || null })),
        } });
        if (error) {
          let msg = error.message;
          try { msg = (await error.context.json()).error || msg; } catch { /* sin cuerpo */ }
          throw new Error(msg);
        }
        const lista = data?.piezas || [];
        const usadas = new Set();
        const buscarLa = (nombre) => {
          const k = normNombre(nombre);
          let j = lista.findIndex((h, n) => !usadas.has(n) && normNombre(h.label) === k);
          if (j < 0) j = lista.findIndex((h, n) => !usadas.has(n) && (normNombre(h.label).includes(k) || k.includes(normNombre(h.label))) && normNombre(h.label));
          return j;
        };
        for (const t of tanda) {
          const j = buscarLa(t.nombre);
          if (j < 0) { faltan.push(t.nombre); continue; }
          usadas.add(j);
          const h = lista[j];
          let m = { alfa: null, w: 0, h: 0 };
          try { if (h.mask) m = await leerMascara(h.mask); } catch { /* queda la caja */ }
          const poligonos = poligonosDeMascara({ ...m, box_2d: h.box_2d });
          const P = poligonos[0] || [];
          const punto = P.length ? [P.reduce((s2, p) => s2 + p[0], 0) / P.length, P.reduce((s2, p) => s2 + p[1], 0) / P.length] : null;
          const marca = { poligonos, punto, revisar: true, detectada: true };
          if (t.i != null) actuales = actuales.map((x, n) => (n === t.i ? { ...x, ...marca } : x));
          else {
            // Si venían de otra pieza, salen de allí (se agregan al final: los índices de antes no cambian).
            (t.sacar || []).forEach(({ zi, id }) => {
              actuales = actuales.map((x, n) => (n === zi ? { ...x, productos: (x.productos || []).filter((p) => p.id !== id) } : x));
            });
            actuales = [...actuales, { nombre: t.nombre, color: '#ff8314', intensidad: 1, productos: t.productos, ...marca }];
          }
          halladas.push(t.nombre);
        }
        cambiar(actuales);
      }
    } catch (e) {
      toast({ variant: 'destructive', title: halladas.length ? `Se cortó después de marcar ${halladas.length}` : 'No se pudo detectar', description: e.message });
      return;
    } finally {
      setDetectando(false);
      setAvance('');
    }
    toast({
      variant: halladas.length ? 'default' : 'destructive',
      title: halladas.length ? `La IA marcó ${halladas.length} pieza(s)` : 'La IA no encontró las piezas',
      description: [halladas.length ? 'Revisa cada zona punteada, corrígela si hace falta y pulsa «Guardar piezas».' : '', faltan.length ? `No están en esta foto: ${faltan.join(', ')}.` : ''].filter(Boolean).join(' '),
    });
  };

  const guardar = async () => {
    const malas = zonas.filter((x) => !String(x.nombre || '').trim());
    if (malas.length) { toast({ variant: 'destructive', title: 'Cada pieza necesita nombre' }); return; }
    const sinMarcar = zonas.filter((x) => !(x.poligonos || []).length);
    if (sinMarcar.length) { toast({ variant: 'destructive', title: 'Hay piezas sin marcar', description: sinMarcar.map((x) => x.nombre).join(', ') }); return; }
    setGuardando(true);
    try {
      const vivos = new Set(zonas.filter((x) => x.id).map((x) => x.id));
      const borrar = originales.filter((o) => !vivos.has(o.id)).map((o) => o.id);
      if (borrar.length) {
        const { data, error } = await supabase.from('videos_ia_zonas').delete().in('id', borrar).select('id');
        if (error) throw error;
        if ((data || []).length !== borrar.length) throw new Error('No se pudieron borrar todas las piezas quitadas.');
      }
      const finales = [];
      for (let i = 0; i < zonas.length; i += 1) {
        const x = zonas[i];
        const fila = { nombre: x.nombre.trim(), poligonos: x.poligonos, punto: x.punto, color: x.color || '#ff8314', intensidad: Number(x.intensidad ?? 1), orden: i };
        let id = x.id;
        if (id) {
          const { data, error } = await supabase.from('videos_ia_zonas').update(fila).eq('id', id).select('id');
          if (error) throw error;
          if (!data?.length) throw new Error(`No se guardó «${x.nombre}» (¿la borraron en otra pantalla?).`);
        } else {
          const { data, error } = await supabase.from('videos_ia_zonas').insert({ ...fila, foto_id: foto.id, foto_version: foto.version }).select('id');
          if (error) throw error;
          id = data[0].id;
        }
        // Los artículos de la pieza: lo nuevo entra, lo quitado sale.
        const antes = new Set((originales.find((o) => o.id === x.id)?.productos || []).map((p) => p.id));
        const ahora = new Set((x.productos || []).map((p) => p.id));
        const entra = [...ahora].filter((p) => !antes.has(p));
        const sale = [...antes].filter((p) => !ahora.has(p));
        if (entra.length) {
          const { error } = await supabase.from('videos_ia_zona_productos').insert(entra.map((producto_id) => ({ zona_id: id, producto_id }))).select('zona_id');
          if (error) throw error;
        }
        if (sale.length) {
          const { error } = await supabase.from('videos_ia_zona_productos').delete().eq('zona_id', id).in('producto_id', sale).select('zona_id');
          if (error) throw error;
        }
        finales.push(id);
      }
      toast({ title: 'Piezas guardadas', description: `${finales.length} pieza(s) en la foto ${VISTAS[foto.vista] || foto.vista}.` });
      await cargar();
    } catch (e) {
      toast({ variant: 'destructive', title: 'No se guardó', description: e.message });
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => { if (!sucio || window.confirm('Hay cambios sin guardar. ¿Salir igual?')) onVolver(); }}>
          <ArrowLeft className="mr-1 h-3.5 w-3.5" />Volver
        </Button>
        <h3 className="text-sm font-bold text-slate-800">{moto.marca} {moto.modelo} · {VISTAS[foto.vista] || foto.vista} <span className="font-normal text-slate-400">(versión {foto.version})</span></h3>
        <div className="ml-auto flex gap-2">
          {sucio && <span className="self-center text-[11px] text-amber-600">cambios sin guardar</span>}
          <Button size="sm" variant="outline" className="h-7 text-xs" onClick={detectar} disabled={detectando || guardando || cargando}
            title="La IA marca sola los artículos con foto de esta moto que aún no están en una pieza (y las piezas con nombre sin marcar)">
            {detectando ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Sparkles className="mr-1 h-3.5 w-3.5" />}{detectando ? `Buscando… ${avance}` : 'Detectar piezas'}
          </Button>
          <Button size="sm" className="h-7 text-xs" onClick={guardar} disabled={guardando || cargando}>
            {guardando ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Save className="mr-1 h-3.5 w-3.5" />}Guardar piezas
          </Button>
        </div>
      </div>
      {zonas.some((x) => x.revisar) && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-800">
          {zonas.some((x) => x.revisar && !x.detectada) ? 'Cambió la foto: revisa' : 'La IA marcó piezas: revisa'} que cada zona punteada esté encima de su pieza (corrígela si hace falta) y pulsa «Guardar piezas». Hasta entonces no se usan en videos.
        </div>
      )}
      {cargando ? <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />Cargando…</div> : (
        // La columna de la foto mide lo que la foto (su alto tope es 62vh); el resto es para las piezas y artículos.
        <div className="grid gap-3 lg:grid-cols-[minmax(0,var(--ancho-foto))_minmax(360px,1fr)]"
          style={{ '--ancho-foto': `min(calc(62vh * ${foto.ancho || 4} / ${foto.alto || 3}), 62%)` }}>
          <EditorZonas foto={foto} zonas={zonas} onCambiar={cambiar} seleccion={sel} onSeleccion={setSel} />
          <div className="space-y-3">
            <ListaZonas zonas={zonas} seleccion={sel} onSeleccion={setSel} onCambiar={cambiar} />
            {z && (
              <div className="space-y-2 rounded-lg border bg-white p-2">
                <div className="text-xs font-bold text-slate-700">Artículos de «{z.nombre}»</div>
                {(z.productos || []).map((p) => (
                  <div key={p.id} className="flex items-center gap-2 rounded bg-slate-50 p-1 text-[11px]">
                    <FotoArticulo producto={p} tam="h-8 w-8" onFoto={fotoPuesta} />
                    <div className="min-w-0 flex-1"><div className="break-words font-semibold leading-tight">{p.descripcion}</div><div className="text-slate-500">{p.codigo} · {rd(p.precio)}{!p.imagen_url && ' · sin foto (no entra en videos: doble clic en el cuadrito)'}</div></div>
                    <button type="button" title="Desvincular" className="text-slate-400 hover:text-red-600" onClick={() => desvincular(p.id)}><Unlink className="h-3.5 w-3.5" /></button>
                  </div>
                ))}
                <BuscarArticulos moto={moto} yaVinculados={vinculados} sugeridos={sugeridosZona} onVincular={vincular} onFoto={fotoPuesta} />
                <p className="text-[10px] text-slate-400">Doble clic en el cuadrito de un artículo para ponerle o cambiarle la foto.</p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Ficha de la moto ─────────────────────────────────────────────────
// Para comparar nombres del catálogo: «Stryker 125» y «STRYKER-125» son lo mismo.
const norm = (t) => String(t || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9]+/g, ' ').trim();
// Modelos que parecen la misma moto: uno empieza con el otro («STRYKER» / «STRYKER 125»).
const parecido = (a, b) => { const x = norm(a); const y = norm(b); return !!x && !!y && (x === y || x.startsWith(`${y} `) || y.startsWith(`${x} `)); };
const ccDe = (t) => { const m = String(t || '').match(/\b(\d{2,4})\b/); return m && Number(m[1]) >= 50 && Number(m[1]) <= 1500 ? Number(m[1]) : null; };

// La moto se elige del catálogo (marcas → modelos): de ahí sale la compatibilidad
// confirmada (productos.modelos_ids). Como el catálogo a veces tiene la misma
// moto repartida en varios modelos, se pueden marcar todos los que son ella.
function FichaMoto({ moto, onGuardada, onCancelar }) {
  const { toast } = useToast();
  const [cat, setCat] = useState(null);   // { marcas: [{nombre, ids}], modelos: [{id, nombre, marca_id}] }
  const [f, setF] = useState(() => ({
    marca: moto?.marca || '', modelo: moto?.modelo || '', cilindraje: moto?.cilindraje || '',
    anio_desde: moto?.anio_desde || '', anio_hasta: moto?.anio_hasta || '', activa: moto?.activa ?? true,
    modelos_ids: moto?.modelos_ids?.length ? moto.modelos_ids : (moto?.modelo_id ? [moto.modelo_id] : []),
  }));
  const [conteo, setConteo] = useState({});
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    Promise.all([
      supabase.from('marcas').select('id,nombre').eq('activo', true).order('nombre').limit(2000),
      supabase.from('modelos').select('id,nombre,marca_id').eq('activo', true).order('nombre').limit(5000),
    ]).then(([ma, mo]) => {
      const porNombre = new Map();
      (ma.data || []).forEach((m) => {
        const k = norm(m.nombre);
        if (!k) return;
        if (!porNombre.has(k)) porNombre.set(k, { nombre: m.nombre.trim(), ids: [] });
        porNombre.get(k).ids.push(m.id);
      });
      setCat({ marcas: [...porNombre.values()].sort((x, y) => x.nombre.localeCompare(y.nombre)), modelos: mo.data || [] });
    });
  }, []);

  const marca = cat?.marcas.find((m) => norm(m.nombre) === norm(f.marca)) || null;
  // Los modelos de esa marca, juntando los que se llaman igual.
  const modelos = useMemo(() => {
    if (!cat || !marca) return [];
    const porNombre = new Map();
    cat.modelos.filter((m) => marca.ids.includes(m.marca_id)).forEach((m) => {
      const k = norm(m.nombre);
      if (!porNombre.has(k)) porNombre.set(k, { nombre: m.nombre.trim(), ids: [] });
      porNombre.get(k).ids.push(m.id);
    });
    return [...porNombre.values()].sort((x, y) => x.nombre.localeCompare(y.nombre));
  }, [cat, marca]);
  const modelo = modelos.find((m) => norm(m.nombre) === norm(f.modelo)) || null;

  // Cuántos artículos tiene atados cada modelo: ayuda a ver cuál es el bueno.
  useEffect(() => {
    let vivo = true;
    (async () => {
      const r = {};
      await Promise.all(modelos.map(async (m) => {
        const { count } = await supabase.from('productos').select('id', { count: 'exact', head: true }).overlaps('modelos_ids', m.ids);
        r[norm(m.nombre)] = count || 0;
      }));
      if (vivo) setConteo(r);
    })();
    return () => { vivo = false; };
  }, [modelos]);

  // Una moto vieja (sin catálogo) cuyo nombre sí está: se ata sola al abrirla; se guarda al darle Guardar.
  useEffect(() => {
    if (modelo && !f.modelos_ids.length) {
      setF((x) => ({ ...x, modelos_ids: modelos.filter((m) => parecido(m.nombre, modelo.nombre)).flatMap((m) => m.ids) }));
    }
  }, [modelo]); // eslint-disable-line react-hooks/exhaustive-deps

  const elegirMarca = (nombre) => setF({ ...f, marca: nombre, modelo: '', modelos_ids: [] });
  const elegirModelo = (nombre) => {
    const m = modelos.find((x) => x.nombre === nombre);
    if (!m) { setF({ ...f, modelo: '', modelos_ids: [] }); return; }
    // El elegido primero (es el principal) y después los que parecen la misma moto.
    const ids = [...m.ids, ...modelos.filter((x) => x !== m && parecido(x.nombre, m.nombre)).flatMap((x) => x.ids)];
    setF({ ...f, modelo: m.nombre, modelos_ids: ids, cilindraje: f.cilindraje || ccDe(m.nombre) || '' });
  };
  const alternar = (m, si) => {
    const sin = f.modelos_ids.filter((id) => !m.ids.includes(id));
    setF({ ...f, modelos_ids: si ? [...sin, ...m.ids] : sin });
  };

  const n = (v) => (v === '' || v === null ? null : Number(v));
  const guardar = async () => {
    if (!marca || !modelo) { toast({ variant: 'destructive', title: 'Elige la marca y el modelo del catálogo' }); return; }
    // El principal va primero.
    const ids = [...modelo.ids.filter((id) => f.modelos_ids.includes(id)), ...f.modelos_ids.filter((id) => !modelo.ids.includes(id))];
    if (!ids.length) { toast({ variant: 'destructive', title: 'Marca al menos un modelo del catálogo' }); return; }
    setGuardando(true);
    const fila = {
      marca: marca.nombre, modelo: modelo.nombre, cilindraje: n(f.cilindraje), anio_desde: n(f.anio_desde), anio_hasta: n(f.anio_hasta),
      modelos_ids: ids, modelo_id: ids[0], activa: f.activa,
    };
    const r = moto?.id
      ? await supabase.from('videos_ia_motos').update(fila).eq('id', moto.id).select('*')
      : await supabase.from('videos_ia_motos').insert(fila).select('*');
    setGuardando(false);
    if (r.error || !r.data?.length) { toast({ variant: 'destructive', title: 'No se guardó', description: r.error?.message || 'sin filas' }); return; }
    onGuardada(r.data[0]);
  };

  const campo = 'h-8 w-full rounded border px-2 text-sm';
  if (!cat) return <div className="flex items-center gap-2 rounded-xl border bg-white p-3 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />Leyendo el catálogo…</div>;
  return (
    <div className="space-y-2 rounded-xl border bg-white p-3">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-xs">Marca (del catálogo)
          <select className={campo} value={marca?.nombre || ''} onChange={(e) => elegirMarca(e.target.value)}>
            <option value="">— elige —</option>
            {cat.marcas.map((m) => <option key={m.nombre} value={m.nombre}>{m.nombre}</option>)}
          </select>
        </label>
        <label className="text-xs">Modelo (del catálogo)
          <select className={campo} value={modelo?.nombre || ''} onChange={(e) => elegirModelo(e.target.value)} disabled={!marca}>
            <option value="">{marca ? '— elige —' : 'elige la marca'}</option>
            {modelos.map((m) => <option key={m.nombre} value={m.nombre}>{m.nombre}{conteo[norm(m.nombre)] != null ? ` · ${conteo[norm(m.nombre)]} artículos` : ''}</option>)}
          </select>
        </label>
        <label className="text-xs">Cilindraje<input className={campo} type="number" value={f.cilindraje} onChange={(e) => setF({ ...f, cilindraje: e.target.value })} /></label>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs">Año desde<input className={campo} type="number" value={f.anio_desde} onChange={(e) => setF({ ...f, anio_desde: e.target.value })} /></label>
          <label className="text-xs">hasta<input className={campo} type="number" value={f.anio_hasta} onChange={(e) => setF({ ...f, anio_hasta: e.target.value })} /></label>
        </div>
      </div>
      {f.marca && !marca && <p className="text-[11px] text-amber-700">«{f.marca}» no está en el catálogo de marcas: elige la que corresponde.</p>}
      {marca && f.modelo && !modelo && <p className="text-[11px] text-amber-700">«{f.modelo}» no está en el catálogo de {marca.nombre}: elige el modelo que corresponde.</p>}
      {modelo && modelos.length > 1 && (
        <div className="rounded-lg bg-slate-50 p-2 text-xs">
          <div className="mb-1 font-semibold text-slate-700">Modelos del catálogo que son esta moto <span className="font-normal text-slate-500">(la compatibilidad sale de todos los marcados)</span></div>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {modelos.map((m) => (
              <label key={m.nombre} className="flex items-center gap-1">
                <input type="checkbox" checked={m.ids.every((id) => f.modelos_ids.includes(id))} disabled={m === modelo}
                  onChange={(e) => alternar(m, e.target.checked)} />
                {m.nombre}{conteo[norm(m.nombre)] != null && <span className="text-slate-400">({conteo[norm(m.nombre)]})</span>}
              </label>
            ))}
          </div>
        </div>
      )}
      <div className="flex items-center justify-end gap-3">
        <label className="mr-auto flex items-center gap-2 text-xs"><input type="checkbox" checked={f.activa} onChange={(e) => setF({ ...f, activa: e.target.checked })} />Activa</label>
        <Button size="sm" variant="ghost" className="h-8 text-xs" onClick={onCancelar}>Cancelar</Button>
        <Button size="sm" className="h-8 text-xs" onClick={guardar} disabled={guardando || !modelo}>{guardando && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}Guardar moto</Button>
      </div>
    </div>
  );
}

// ── La pantalla ──────────────────────────────────────────────────────
export function MotosIA() {
  const { tenantId } = useAuth();
  const { toast } = useToast();
  const [motos, setMotos] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [ficha, setFicha] = useState(null);        // null | {} (nueva) | moto
  const [editando, setEditando] = useState(null);  // { moto, foto }
  const [ocupado, setOcupado] = useState(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    const { data, error } = await supabase.from('videos_ia_motos')
      .select('*, videos_ia_fotos(id,vista,url,ancho,alto,version,activa,created_at)')
      .order('marca').order('modelo');
    setCargando(false);
    if (error) { toast({ variant: 'destructive', title: 'No se pudieron leer las motos', description: error.message }); return; }
    setMotos(data || []);
  }, [toast]);
  useEffect(() => { cargar(); }, [cargar]);

  const subir = async (moto, vista, archivo, foto = null) => {
    if (foto && !window.confirm('Al cambiar la foto, sus piezas marcadas quedan «por revisar» hasta que las acomodes y guardes. ¿Seguir?')) return;
    setOcupado(`${moto.id}-${vista}`);
    try {
      const s = await subirFoto(tenantId, moto.id, vista, archivo);
      if (foto) {
        const { data, error } = await supabase.from('videos_ia_fotos').update({ url: s.url, ancho: s.ancho, alto: s.alto }).eq('id', foto.id).select('id');
        if (error || !data?.length) throw new Error(error?.message || 'no se actualizó');
      } else {
        const { error } = await supabase.from('videos_ia_fotos').insert({ moto_id: moto.id, vista, ...s }).select('id');
        if (error) throw error;
      }
      toast({ title: 'Foto guardada' });
      await cargar();
    } catch (e) {
      toast({ variant: 'destructive', title: 'No se subió la foto', description: e.message });
    } finally {
      setOcupado(null);
    }
  };

  const copiarZonas = async (moto, a) => {
    const otras = (moto.videos_ia_fotos || []).filter((f) => f.id !== a.id);
    if (!otras.length) return;
    const desde = otras.length === 1 ? otras[0] : otras.find((f) => f.vista === window.prompt(`¿Desde qué vista? (${otras.map((f) => f.vista).join(', ')})`));
    if (!desde) return;
    const { data, error } = await supabase.rpc('videos_ia_duplicar_zonas', { p_desde: desde.id, p_a: a.id });
    if (error) toast({ variant: 'destructive', title: 'No se copiaron', description: error.message });
    else toast({ title: `${data?.zonas || 0} pieza(s) copiadas`, description: 'Quedan «por revisar»: acomódalas sobre esta foto y guarda.' });
  };

  // La Loncin Pruss 200 del prototipo: foto + 4 piezas marcadas (los artículos se confirman en el editor).
  const yaHayPruss = motos.some((m) => /loncin/i.test(m.marca) && /pruss/i.test(m.modelo));
  const importarPruss = async () => {
    setOcupado('pruss');
    try {
      const r = await fetch(PRUSS.foto);
      if (!r.ok) throw new Error('No se encontró la foto de la Pruss en la web.');
      const blob = await r.blob();
      const { data: mods } = await supabase.from('modelos').select('id,nombre,marcas(nombre)').ilike('nombre', '%pruss%').eq('activo', true).order('nombre');
      const loncin = (mods || []).filter((m) => /loncin/i.test(m.marcas?.nombre || ''));
      const { data: m, error: e1 } = await supabase.from('videos_ia_motos')
        .insert({
          marca: loncin[0]?.marcas?.nombre || PRUSS.marca, modelo: loncin[0]?.nombre || PRUSS.modelo, cilindraje: PRUSS.cilindraje,
          modelos_ids: loncin.map((x) => x.id), modelo_id: loncin[0]?.id || null,
        }).select('*');
      if (e1) throw e1;
      const archivo = new File([blob], 'loncin-pruss-200.png', { type: 'image/png' });
      const s = await subirFoto(tenantId, m[0].id, PRUSS.vista, archivo);
      const { data: f, error: e2 } = await supabase.from('videos_ia_fotos').insert({ moto_id: m[0].id, vista: PRUSS.vista, ...s }).select('*');
      if (e2) throw e2;
      // Las coordenadas ya vienen de 0 a 1; se recalculan por si la foto subida midiera distinto (no debería).
      const filas = PRUSS.zonas.map((z, i) => ({
        foto_id: f[0].id, foto_version: f[0].version, orden: i, nombre: z.nombre, color: z.color, intensidad: z.intensidad,
        poligonos: z.poligonos, punto: normalizarPunto([z.punto[0] * PRUSS.ancho, z.punto[1] * PRUSS.alto], PRUSS.ancho, PRUSS.alto),
      }));
      const { error: e3 } = await supabase.from('videos_ia_zonas').insert(filas).select('id');
      if (e3) throw e3;
      toast({ title: 'Loncin Pruss 200 importada', description: 'Abre la foto y confirma los artículos sugeridos de cada pieza.' });
      await cargar();
      setEditando({ moto: m[0], foto: f[0] });
    } catch (e) {
      toast({ variant: 'destructive', title: 'No se importó', description: e.message });
    } finally {
      setOcupado(null);
    }
  };

  if (editando) {
    return <EditorFoto moto={editando.moto} foto={editando.foto} onVolver={() => { setEditando(null); cargar(); }} />;
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" className="h-8 text-xs" onClick={() => setFicha({})}><Plus className="mr-1 h-3.5 w-3.5" />Nueva moto</Button>
        {!cargando && !yaHayPruss && (
          <Button size="sm" variant="outline" className="h-8 text-xs" onClick={importarPruss} disabled={ocupado === 'pruss'}>
            {ocupado === 'pruss' ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Sparkles className="mr-1 h-3.5 w-3.5 text-violet-600" />}
            Importar la Loncin Pruss 200 del prototipo
          </Button>
        )}
        <Button size="sm" variant="ghost" className="ml-auto h-8 px-2" onClick={cargar} title="Actualizar"><RefreshCw className="h-3.5 w-3.5" /></Button>
      </div>
      {ficha && <FichaMoto moto={ficha.id ? ficha : null} onCancelar={() => setFicha(null)} onGuardada={() => { setFicha(null); cargar(); }} />}
      {cargando ? <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />Cargando…</div> : !motos.length ? (
        <div className="rounded-xl border border-dashed bg-white p-6 text-center text-sm text-slate-500">
          <Bike className="mx-auto mb-2 h-8 w-8 text-slate-300" />
          Todavía no hay motos. Crea una o importa la Pruss del prototipo.
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {motos.map((m) => {
            const fotos = m.videos_ia_fotos || [];
            const libres = Object.keys(VISTAS).filter((v) => !fotos.some((f) => f.vista === v));
            return (
              <div key={m.id} className={`rounded-xl border bg-white p-3 shadow-sm ${m.activa ? '' : 'opacity-60'}`}>
                <div className="flex items-center gap-2">
                  <Bike className="h-4 w-4 text-violet-600" />
                  <div className="font-bold text-slate-800">{m.marca} {m.modelo}</div>
                  <div className="text-xs text-slate-500">{m.cilindraje ? `${m.cilindraje} cc` : ''}{m.anio_desde ? ` · ${m.anio_desde}${m.anio_hasta && m.anio_hasta !== m.anio_desde ? `–${m.anio_hasta}` : ''}` : ''}</div>
                  {!(m.modelos_ids?.length || m.modelo_id) && <span className="rounded bg-amber-100 px-1 text-[10px] text-amber-700" title="Sin compatibilidad del catálogo">sin catálogo</span>}
                  {!m.activa && <span className="rounded bg-slate-200 px-1 text-[10px]">inactiva</span>}
                  <button type="button" className="ml-auto text-[11px] text-violet-700 hover:underline" onClick={() => setFicha(m)}>editar ficha</button>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {fotos.map((f) => (
                    <div key={f.id} className="rounded-lg border p-1.5">
                      <button type="button" className="block w-full" onClick={() => setEditando({ moto: m, foto: f })} title="Marcar piezas">
                        <img src={f.url} alt="" className="h-28 w-full rounded object-contain" />
                      </button>
                      <div className="mt-1 flex items-center gap-1 text-[10px]">
                        <span className="font-semibold">{VISTAS[f.vista] || f.vista}</span>
                        <span className="text-slate-400">v{f.version}</span>
                        <label className="ml-auto cursor-pointer text-slate-500 hover:text-violet-700" title="Reemplazar la foto">
                          <Upload className="h-3 w-3" />
                          <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden"
                            onChange={(e) => { const a = e.target.files?.[0]; e.target.value = ''; if (a) subir(m, f.vista, a, f); }} />
                        </label>
                        {fotos.length > 1 && (
                          <button type="button" className="text-slate-500 hover:text-violet-700" title="Copiar las piezas de otra vista" onClick={() => copiarZonas(m, f)}>
                            <Copy className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                      <Button size="sm" variant="outline" className="mt-1 h-6 w-full text-[10px]" onClick={() => setEditando({ moto: m, foto: f })}>Marcar piezas</Button>
                    </div>
                  ))}
                  {libres.length > 0 && (
                    <div className={`flex h-full min-h-[8rem] flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed text-[11px] text-slate-500 ${ocupado?.startsWith(m.id) ? 'pointer-events-none opacity-60' : ''}`}>
                      <select className="rounded border px-1 text-[10px]" id={`vista-${m.id}`} defaultValue={libres[0]}>
                        {libres.map((v) => <option key={v} value={v}>{VISTAS[v]}</option>)}
                      </select>
                      <label className="flex cursor-pointer items-center gap-1 rounded border bg-white px-2 py-1 hover:bg-slate-50">
                        {ocupado?.startsWith(m.id) ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
                        Subir foto
                        <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden"
                          onChange={(e) => {
                            const a = e.target.files?.[0];
                            e.target.value = '';
                            const v = document.getElementById(`vista-${m.id}`)?.value || libres[0];
                            if (a) subir(m, v, a);
                          }} />
                      </label>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <p className="text-[11px] text-slate-500">Nada aquí cambia productos, precios ni existencias: solo se marcan piezas y se vinculan artículos.</p>
    </div>
  );
}
