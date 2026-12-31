// ════════════════════════════════════════════════════════════════════════
//  PROMOCIÓN — de la pieza a los seis destinos, con una sola hora
// ════════════════════════════════════════════════════════════════════════
//  Es el PASO 3 del camino del dueño (28/09/2026), que es lineal:
//
//    1 elijo el producto → 2 apruebo o corrijo la imagen
//    → 3 publico ahora o programo → 4 historial con sus números
//
//  Antes este formulario tenía cuatro botones (Crear borrador, Confirmar
//  existencia, Aprobar, Programar): cuatro permisos para una sola decisión.
//  Quedan dos, "Publicar ahora" y "Programar", y cada uno da solo los pasos
//  de antes, en el mismo orden y con las mismas reglas de la base.
//
//  Dos cosas que no se negocian, y que por eso están dentro y no en un
//  documento que nadie lee:
//
//   · La existencia se confirma mirando el estante. La cifra del sistema se
//     enseña como referencia y nada más: promocionar algo que no hay es peor
//     que no promocionar. Sin marcar "fui al estante", los dos botones están
//     apagados (y la base, además, no deja aprobar sin eso).
//
//   · El precio va en el TEXTO de cada red, no encima del arte. El aviso
//     aparece mientras se escribe, y la base lo vuelve a comprobar al crear.
//
//  La hora se escribe en hora de Santo Domingo y se manda con su huso pegado
//  (-04:00, que aquí no hay horario de verano), no en la hora del navegador:
//  si alguien programa desde una laptop con el reloj en otro país, la
//  promoción saldría a deshora.
// ════════════════════════════════════════════════════════════════════════
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { indicadoresRedes } from '@/lib/estadoRedesSociales';
import ConectarRedes from './ConectarRedes';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { Loader2, Search, Upload, CheckCircle2, AlertTriangle, Clock, RotateCcw, Ban, Film, Copy, Download, Clapperboard } from 'lucide-react';
import { enlaceDescarga } from '@/lib/enlaceDescarga';
import { videoDesdeImagen, formatoDeVideo } from '@/lib/videoDesdeImagen';
import TikTokOpciones, { OPCIONES_TIKTOK_INICIALES } from '@/components/equipo/TikTokOpciones';

// La hora de Santo Domingo (UTC-4, sin horario de verano) como la pide un
// datetime-local: "AAAA-MM-DDTHH:MM".
const enSantoDomingo = (fecha) => new Date(fecha.getTime() - 4 * 3600 * 1000).toISOString().slice(0, 16);
const ahoraLocal = () => enSantoDomingo(new Date());
// La próxima hora en punto con al menos 15 minutos de margen.
const proximaHora = () => {
  const d = new Date(Date.now() + 15 * 60 * 1000);
  d.setUTCMinutes(0, 0, 0);
  d.setUTCHours(d.getUTCHours() + 1);
  return enSantoDomingo(d);
};

const REDES = [
  { platform: 'facebook', placement: 'feed', nombre: 'Facebook · feed', media: 'imagen_feed' },
  { platform: 'facebook', placement: 'story', nombre: 'Facebook · historia', media: 'imagen_historia' },
  // (01/11/2026) El mismo reel del Creativo también a Facebook Reels.
  { platform: 'facebook', placement: 'reel', nombre: 'Facebook · reel', media: 'video' },
  { platform: 'instagram', placement: 'feed', nombre: 'Instagram · feed', media: 'imagen_feed' },
  { platform: 'instagram', placement: 'story', nombre: 'Instagram · historia', media: 'imagen_historia' },
  // (04/10/2026) El reel del Creativo también a Instagram: sale en Reels y en
  // el feed del perfil (share_to_feed). Mismo permiso de Meta que el feed.
  { platform: 'instagram', placement: 'reel', nombre: 'Instagram · reel', media: 'video' },
  { platform: 'tiktok', placement: 'reel', nombre: 'TikTok · video', media: 'video' },
  { platform: 'youtube', placement: 'short', nombre: 'YouTube · Short', media: 'video' },
  // A MANO: WhatsApp no tiene API para los Estados. No va al publicador: la
  // imagen baja sola a la carpeta de la PC (scripts/estados-whatsapp-pc.mjs),
  // el dueño la sube a su Estado y marca "Ya lo publiqué" en el historial.
  { platform: 'whatsapp', placement: 'estado', nombre: 'WhatsApp · estado (a mano)', media: 'imagen_historia', manual: true },
];
const ES_MANUAL = new Set(REDES.filter((r) => r.manual).map((r) => `${r.platform}:${r.placement}`));

const COLOR_ESTADO = {
  PUBLICADO: 'bg-emerald-100 text-emerald-800 border-emerald-300',
  PARCIAL: 'bg-amber-100 text-amber-800 border-amber-300',
  PUBLICANDO: 'bg-blue-100 text-blue-800 border-blue-300',
  PROGRAMADO: 'bg-indigo-100 text-indigo-800 border-indigo-300',
  APROBADO: 'bg-slate-100 text-slate-700 border-slate-300',
  BORRADOR: 'bg-slate-100 text-slate-600 border-slate-300',
  FALLO: 'bg-red-100 text-red-800 border-red-300',
  'SIN CONFIRMAR': 'bg-amber-100 text-amber-800 border-amber-300',
  'SIN AUTORIZAR': 'bg-zinc-200 text-zinc-700 border-zinc-400',
  PRIVADO: 'bg-amber-100 text-amber-800 border-amber-300',
  'EN TU TIKTOK': 'bg-fuchsia-100 text-fuchsia-800 border-fuchsia-300',
};

// Un color por estado de la cuenta (ver src/lib/estadoRedesSociales.js).
const COLOR_RED = {
  lista: 'border-emerald-300 bg-emerald-50 text-emerald-700',
  pendiente: 'border-amber-300 bg-amber-50 text-amber-800',
  sin_conectar: 'border-zinc-300 bg-zinc-100 text-zinc-600',
  reconectar: 'border-red-300 bg-red-50 text-red-700',
};

const rd = (n) => `RD$${Number(n || 0).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// Los números de un destino publicado, tal como los trae Metricool. Cada red
// da campos distintos (Facebook impresiones, Instagram vistas): se enseña lo
// que haya y nada más, sin rellenar con ceros lo que la red no mide.
const METRICAS = [
  ['vistas', 'vistas'], ['alcance', 'alcance'], ['impresiones', 'impresiones'],
  ['me_gusta', 'me gusta'], ['comentarios', 'coment.'], ['compartidos', 'compart.'],
  ['guardados', 'guard.'], ['clics', 'clics'],
];
const num = (n) => Number(n || 0).toLocaleString('es-DO');

// ¿Se movió el producto más de lo que se mueve solo? Vendidas desde que salió
// la promoción (7 días como mucho) contra el promedio de los 30 días previos
// en ese mismo tiempo. No dice quién vino por la promoción: eso no se sabe
// sin preguntarle al cajero, y no se le pregunta.
// Los comentarios de la promoción en Facebook e Instagram, con respuesta en
// público. Plegado por defecto: lo que importa a primera vista es cuántos
// esperan respuesta. Los que esperan salen primero y abiertos a responder.
function ComentariosDeLaPromocion({ bundleId, datos, onRespondido }) {
  const lista = datos?.comentarios || [];
  const pendientes = lista.filter((c) => !c.respondido);
  const [abierto, setAbierto] = useState(false);
  const [texto, setTexto] = useState({});
  const [enviando, setEnviando] = useState(null);
  const [aviso, setAviso] = useState({});

  if (!lista.length && !(datos?.errores || []).length) return null;

  const responder = async (c) => {
    setEnviando(c.id);
    setAviso((a) => ({ ...a, [c.id]: null }));
    try {
      const { data, error } = await supabase.functions.invoke('promo-comentarios', {
        body: { accion: 'responder', bundle_id: bundleId, platform: c.platform, comment_id: c.id, texto: texto[c.id] || '' },
      });
      // Con status 422 supabase-js deja el cuerpo en error.context.
      const r = data || (await error?.context?.json?.().catch(() => null)) || {};
      if (r.ok) {
        setTexto((t) => ({ ...t, [c.id]: '' }));
        onRespondido?.();
      } else {
        setAviso((a) => ({ ...a, [c.id]: r }));
      }
    } finally {
      setEnviando(null);
    }
  };

  const ordenados = [...pendientes, ...lista.filter((c) => c.respondido)];
  return (
    <div className="mt-1 text-[11px]">
      <button type="button" onClick={() => setAbierto((v) => !v)}
        className={`font-semibold ${pendientes.length ? 'text-amber-700' : 'text-slate-600'}`}>
        💬 {lista.length} {lista.length === 1 ? 'comentario' : 'comentarios'}
        {pendientes.length > 0 && ` · ${pendientes.length} sin responder`} {abierto ? '▾' : '▸'}
      </button>
      {abierto && (
        <div className="mt-1 space-y-1.5">
          {(datos.errores || []).map((e) => <div key={e} className="text-red-600">No se pudo leer {e}</div>)}
          {ordenados.map((c) => (
            <div key={c.id} className={`rounded border px-2 py-1 ${c.respondido ? 'border-slate-200 bg-white' : 'border-amber-300 bg-amber-50'}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <b className="text-slate-700">{c.autor || 'Alguien'}</b>
                  <span className="text-slate-400"> · {c.platform} · {c.fecha ? new Date(c.fecha).toLocaleString('es-DO') : ''}</span>
                </span>
                {c.respondido && <span className="font-semibold text-emerald-700">respondido</span>}
              </div>
              <div className="text-slate-800">{c.texto}</div>
              {c.respuestas?.filter((x) => x.propia).map((x, i) => (
                <div key={i} className="ml-3 text-slate-500">↳ {x.texto}</div>
              ))}
              {!c.respondido && (
                <div className="mt-1 space-y-1">
                  <div className="flex gap-1">
                    <input className="flex-1 rounded border px-1.5 py-1 text-[11px]" placeholder="Escribe la respuesta pública…"
                      value={texto[c.id] || ''} onChange={(e) => setTexto((t) => ({ ...t, [c.id]: e.target.value }))} />
                    <Button size="sm" className="h-7 bg-emerald-600 px-2 text-[11px] text-white hover:bg-emerald-700"
                      disabled={enviando === c.id || !(texto[c.id] || '').trim()} onClick={() => responder(c)}>
                      {enviando === c.id ? 'Enviando…' : 'Responder'}
                    </Button>
                  </div>
                  {datos.sugerida && !(texto[c.id] || '').trim() && (
                    <button type="button" className="text-violet-700 underline"
                      onClick={() => setTexto((t) => ({ ...t, [c.id]: datos.sugerida }))}>
                      Usar: “{datos.sugerida}”
                    </button>
                  )}
                  {aviso[c.id] && (
                    <div className="text-red-700">
                      {aviso[c.id].motivo === 'permiso'
                        ? <>Facebook todavía no deja responder desde MotoFlow (falta el permiso pages_manage_engagement en el token). {c.enlace && <a className="underline" href={c.enlace} target="_blank" rel="noreferrer">Responder en Facebook</a>}</>
                        : aviso[c.id].error || 'No se pudo responder.'}
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// Cuánta gente escribió por la promoción en sus primeros 7 días: comentó en
// la publicación o nombró la pieza por cualquier canal (sql/chats_de_cada_promocion.sql).
// Es el paso entre "la vieron" (métricas) y "se vendió" (ventas).
const NOMBRE_CANAL = { whatsapp: 'WhatsApp', facebook: 'Facebook', instagram: 'Instagram', tiktok: 'TikTok' };
function ChatsDeLaPromocion({ c }) {
  const n = Number(c.chats || 0);
  const canales = Object.entries(c.por_canal || {})
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `${NOMBRE_CANAL[k] || k} ${v}`)
    .join(' · ');
  return (
    <div className={`mt-0.5 text-[11px] ${n > 0 ? 'text-sky-700' : 'text-slate-500'}`}>
      🙋 <b>{num(n)}</b> {n === 1 ? 'persona preguntó' : 'personas preguntaron'} por ella
      {canales && <span> ({canales})</span>}
    </div>
  );
}

function VentasDeLaPromocion({ v }) {
  const vendidas = Number(v.vendidas || 0);
  const normal = Number(v.normal || 0);
  const dias = Number(v.dias || 0);
  const tiempo = dias < 1 ? 'en sus primeras horas' : `en ${dias.toLocaleString('es-DO')} días`;
  return (
    <div className={`mt-0.5 text-[11px] ${vendidas > normal ? 'text-emerald-700' : 'text-slate-600'}`}>
      🛒 <b>{num(vendidas)}</b> vendidas {tiempo}
      {Number(v.monto) > 0 && ` (${rd(v.monto)})`}
      <span className="text-slate-500"> · lo normal en ese tiempo: {normal.toLocaleString('es-DO')}</span>
      {vendidas > normal && <b> · se vendió más de lo normal</b>}
    </div>
  );
}

/**
 * (04/10/2026) El precio en el texto es OPCIONAL (decisión del dueño); lo que
 * no se permite es uno EQUIVOCADO. Devuelve el primer monto (RD$ o $) que no
 * es el del catálogo —ni exacto ni redondeado—, o null. Misma regla que
 * promo_crear (sql/precio_opcional_en_el_texto.sql).
 */
const precioEquivocado = (texto, precio) => {
  const p = Number(precio);
  if (!p) return null;
  for (const m of String(texto || '').matchAll(/(?:RD\s*\$|\$)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/gi)) {
    const v = Number(m[1].replace(/,/g, ''));
    if (Math.abs(v - p) >= 0.01 && v !== Math.round(p) && v !== Math.trunc(p)) return m[1];
  }
  return null;
};
const mencionaPrecio = (texto) => /(?:RD\s*\$|\$)\s*[0-9]/i.test(String(texto || ''));

export default function PromocionPublicar({ prefill = null, onLibre = null }) {
  const { toast } = useToast();

  const [redesEstado, setRedesEstado] = useState([]);
  const [promos, setPromos] = useState([]);
  // Lo que se vendió del producto desde que salió cada promoción, por bundle.
  const [ventasDe, setVentasDe] = useState({});
  // Cuántas conversaciones preguntaron por cada promoción, por canal.
  const [chatsDe, setChatsDe] = useState({});
  // Los comentarios de Facebook/Instagram de cada promoción, leídos de la red.
  const [comentariosDe, setComentariosDe] = useState({});
  const [cargando, setCargando] = useState(true);
  const [trabajando, setTrabajando] = useState(false);
  const [verAnteriores, setVerAnteriores] = useState(false);

  const [busqueda, setBusqueda] = useState('');
  const [resultados, setResultados] = useState([]);
  const [producto, setProducto] = useState(null);
  const [precio, setPrecio] = useState('');
  const [existenciaOk, setExistenciaOk] = useState(false);

  const [titulo, setTitulo] = useState('');
  const [textos, setTextos] = useState({ facebook: '', instagram: '', tiktok: '', youtube: '' });
  const [media, setMedia] = useState({ imagen_feed: '', imagen_historia: '', video: '' });

  // Copiada, se pega en WhatsApp Web o Escritorio (Ctrl+V) sin guardar archivo.
  const copiarImagen = async (url) => {
    try {
      // El portapapeles solo acepta PNG: si viene en otro formato, se convierte.
      const png = async () => {
        const r = await fetch(url);
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const b = await r.blob();
        if (b.type === 'image/png') return b;
        const img = await createImageBitmap(b);
        const c = document.createElement('canvas');
        c.width = img.width; c.height = img.height;
        c.getContext('2d').drawImage(img, 0, 0);
        return new Promise((ok, mal) => c.toBlob((x) => (x ? ok(x) : mal(new Error('no se pudo convertir'))), 'image/png'));
      };
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png() })]);
      toast({ title: 'Imagen copiada', description: 'Pégala con Ctrl+V en WhatsApp.' });
    } catch (e) {
      toast({ variant: 'destructive', title: 'No se pudo copiar', description: 'Usa "Descargar imagen".' });
    }
  };
  const [subiendo, setSubiendo] = useState('');
  const [elegidos, setElegidos] = useState(() => REDES.map((r) => `${r.platform}:${r.placement}`));
  // (01/11/2026) Cómo sale a TikTok: a la bandeja o directo con sus opciones.
  const [tiktokOpc, setTiktokOpc] = useState(OPCIONES_TIKTOK_INICIALES);
  const [tiktokProblema, setTiktokProblema] = useState(null);
  const [cuando, setCuando] = useState('');
  const [dialogoProgramar, setDialogoProgramar] = useState(false);
  const [cuandoDialogo, setCuandoDialogo] = useState('');
  // Con descuento nace el código (T101, I101…) y el texto lo dice; sin él, no.
  // (05/10/2026) El 5% solo a mano: desmarcada salvo que el encargo lo traiga.
  const [conDescuento, setConDescuento] = useState(false);
  const [bundle, setBundle] = useState(null);
  const [creandoVideo, setCreandoVideo] = useState(false);
  // Videos del suplidor que ya tienen tu cierre (Lo que anuncia tu suplidor).
  const [videosSuplidor, setVideosSuplidor] = useState([]);
  const [menuVideo, setMenuVideo] = useState(false);
  const entradaVideo = useRef(null);
  useEffect(() => {
    let vivo = true;
    supabase.rpc('equipo_videos_suplidor_lista').then(({ data, error }) => {
      if (!vivo || error) return;
      setVideosSuplidor((Array.isArray(data) ? data : [])
        .filter((v) => v.cierre_estado === 'listo' && v.cierre_url)
        .map((v) => ({ ...v, titulo: v.pieza }))
        .slice(0, 8));
    });
    return () => { vivo = false; };
  }, [prefill]);
  // Programar desde el historial una promoción ya aprobada: { id, cuando }.
  const [programandoHist, setProgramandoHist] = useState(null);

  // >>> EL VIDEO VERTICAL, CON LA IMAGEN DE LA HISTORIA <<<
  // TikTok y YouTube Shorts piden video y el creativo entrega imágenes. El
  // dueño pidió usar la misma imagen vertical: se graba un video de 8 s con
  // ella (con un acercamiento lento) y se sube igual que lo demás.
  const crearVideo = useCallback(async (urlHistoria, { lanzarError = false } = {}) => {
    if (!urlHistoria) return '';
    setCreandoVideo(true);
    try {
      const { blob, mime, ext } = await videoDesdeImagen(urlHistoria);
      const ruta = `promos/${Date.now()}-${Math.random().toString(36).slice(2)}-vertical.${ext}`;
      const { error } = await supabase.storage.from('ai-marketing').upload(ruta, blob, { contentType: mime });
      if (error) throw error;
      const { data } = supabase.storage.from('ai-marketing').getPublicUrl(ruta);
      setMedia((m) => ({ ...m, video: data.publicUrl }));
      return data.publicUrl;
    } catch (e) {
      if (lanzarError) throw new Error(`No se pudo crear el video de 8 s: ${e.message}`);
      toast({ variant: 'destructive', title: 'No se pudo crear el video', description: e.message, duration: 10000 });
      return '';
    } finally {
      setCreandoVideo(false);
    }
  }, [toast]);

  // >>> LO QUE LLEGA DE LA PIEZA ACEPTADA <<<
  // Cuando el dueño acepta el arte del Comercial-Creativo arriba, el formulario
  // se llena con la pieza, su precio, el título, las dos imágenes y el texto
  // de Facebook e Instagram. Lo que falte —el video, los textos de TikTok y
  // YouTube— lo pone él.
  //
  // Lo que NUNCA se llena solo: "fui al estante y la pieza está". La cifra del
  // sistema no prueba nada, y aceptar una imagen tampoco.
  useEffect(() => {
    if (!prefill) return;
    // (02/12/2026) La MISMA pieza que ya está en el formulario: lo nuevo se
    // suma, no borra. El arte del Paso 2 y el video del suplidor con tu cierre
    // llegan por botones distintos; el segundo borraba al primero.
    const mismaPieza = !!(prefill.producto?.id && producto?.id === prefill.producto.id);
    // El video del suplidor puede enseñar varias piezas (el dueño: "en el video
    // hay 2 piezas de diferentes colores, puedo usar cualquier código"). Si el
    // Paso 3 ya tiene el arte de OTRA pieza, se le pregunta si lo junta ahí.
    const unirOtra = !mismaPieza && !!prefill.completar && !!producto
      && !!(media.imagen_feed || media.imagen_historia)
      && window.confirm(`El Paso 3 ya tiene el arte de «${producto.descripcion || producto.codigo}».\n\n`
        + 'Aceptar = ponerle este video a esa promoción (se queda esa pieza, su arte y sus textos).\n'
        + `Cancelar = empezar de nuevo con «${prefill.producto?.descripcion || 'la pieza del video'}» (sin imágenes).`);
    const unir = mismaPieza || unirOtra;
    // «completar»: los textos solo llenan lo vacío (el video del suplidor trae
    // textos genéricos que no deben pisar los del Creativo). El video sí entra.
    const soloVacios = unir && !!prefill.completar;
    const videoQueHabia = unir ? media.video : '';
    if (unirOtra) {
      // Se queda la pieza, el precio, el título y la hora; solo entra el video.
      setMedia((m) => ({ ...m, video: prefill.media?.video || m.video }));
      if (prefill.textos) {
        setTextos((t) => {
          const n = { ...t };
          Object.entries(prefill.textos).forEach(([red, txt]) => { if (txt && !n[red]) n[red] = txt; });
          return n;
        });
      }
      return;
    }
    if (prefill.producto) {
      setProducto(prefill.producto);
      setPrecio(String(prefill.producto.precio ?? ''));
      setBusqueda(prefill.producto.codigo || '');
      setResultados([]);
    }
    setExistenciaOk(false);
    setConDescuento(!prefill.sinDescuento);
    // Es una promoción nueva: la anterior, si había, no se toca. (21/11/2026)
    // Antes esto iba al final y borraba la hora de la publicación diaria
    // recién puesta: "la hora ya viene puesta" no se cumplía.
    setBundle(null);
    setCuando('');
    // La hora de la publicación diaria de Hermes, si todavía no ha pasado.
    if (prefill.programarPara && new Date(`${prefill.programarPara}:00-04:00`) > new Date()) {
      setCuando(prefill.programarPara);
    }
    if (prefill.titulo) setTitulo(prefill.titulo);
    if (prefill.media) {
      setMedia((m) => {
        if (!mismaPieza) return { ...m, ...prefill.media };
        const n = { ...m };
        Object.entries(prefill.media).forEach(([k, v]) => { if (v) n[k] = v; });
        return n;
      });
    }
    if (prefill.textos) {
      setTextos((t) => {
        const nuevos = { ...t };
        Object.entries(prefill.textos).forEach(([red, txt]) => { if (txt && !(soloVacios && nuevos[red])) nuevos[red] = txt; });
        // TikTok y YouTube: el creativo solo escribe para Facebook e
        // Instagram. Se les pone el de Instagram, que es el que más se les
        // parece; el dueño lo cambia si quiere. Solo si están vacíos.
        const base = nuevos.instagram || nuevos.facebook || '';
        ['tiktok', 'youtube'].forEach((red) => { if (!nuevos[red] && base) nuevos[red] = base; });
        return nuevos;
      });
    }
    // (02/12/2026) El video de 8 s YA NO se graba al aprobar la imagen: el
    // dueño muchas veces usa el del suplidor o uno suyo y ese trabajo se
    // botaba. Se hace al publicar, solo si hace falta y nadie eligió otro
    // (ver «lanzar»). Si ya había un video de esta pieza, se queda.
    if (prefill.media?.imagen_historia && !prefill.media?.video && !videoQueHabia) {
      setMedia((m) => ({ ...m, video: '' }));
    }
    // (14/12/2026) Llega SOLO un video (Videos IA): sin imagen no hay feed. Se
    // desmarcan los feed; reels, historias (con el video), TikTok y YouTube quedan.
    if (!mismaPieza && prefill.media?.video && !prefill.media?.imagen_feed && !prefill.media?.imagen_historia) {
      setElegidos(REDES.filter((r) => r.placement !== 'feed').map((r) => `${r.platform}:${r.placement}`));
    }
  }, [prefill]); // eslint-disable-line react-hooks/exhaustive-deps

  // Una cuenta por red (la conexión vigente manda sobre el registro manual
  // antiguo) y lo que se puede decir de ella. La MISMA cuenta decide el
  // indicador de arriba y si el destino queda bloqueado abajo.
  // Ver src/lib/estadoRedesSociales.js.
  const indicadores = useMemo(() => indicadoresRedes(redesEstado), [redesEstado]);
  const indicadorDe = useMemo(
    () => Object.fromEntries(indicadores.map((i) => [i.platform, i])),
    [indicadores],
  );

  // El "ver" de cada destino publicado.
  //  · Historia de Facebook: facebook.com/<id de la historia> no abre nada
  //    ("Este contenido no está disponible"); se ven desde las historias de la
  //    página. Las viejas guardaron el enlace malo y la base no deja
  //    reescribirlo (publicación confirmada): se corrige aquí, al mostrarlo.
  //  · TikTok publicado desde la bandeja no deja enlace propio: el perfil.
  const enlaceVer = (d) => {
    if (d.platform === 'facebook' && d.placement === 'story' && d.estado === 'PUBLICADO') {
      const pagina = indicadorDe.facebook?.cuenta?.external_account_id;
      if (pagina) return `https://www.facebook.com/stories/${pagina}`;
    }
    if (d.external_url) return d.external_url;
    if (d.platform === 'tiktok' && d.estado === 'PUBLICADO') return indicadorDe.tiktok?.cuenta?.perfil_url || null;
    return null;
  };

  // Sin tokens: esta pantalla solo necesita saber el estado.
  const cargar = useCallback(async () => {
    const [{ data: cuentas }, { data: panel }] = await Promise.all([
      supabase.from('social_accounts')
        .select('id, platform, account_name, external_account_id, status, connected_at, publicacion_habilitada, verificado_at, verificacion_detalle, perfil_url:meta->>perfil_url'),
      supabase.rpc('promo_panel', { p_limite: verAnteriores ? 25 : 3 }),
    ]);
    setRedesEstado(cuentas || []);
    const lista = Array.isArray(panel) ? panel : [];
    setPromos(lista);
    setCargando(false);
    // Aparte y sin bloquear: si falla, el historial se ve igual, sin ventas.
    const ids = lista.map((p) => p.bundle_id).filter(Boolean);
    if (ids.length) {
      const [{ data: ventas }, { data: chats }] = await Promise.all([
        supabase.rpc('promo_ventas_de_promociones', { p_bundle_ids: ids }),
        supabase.rpc('promo_chats_de_promociones', { p_bundle_ids: ids }),
      ]);
      setVentasDe(Object.fromEntries((Array.isArray(ventas) ? ventas : []).map((v) => [v.bundle_id, v])));
      setChatsDe(Object.fromEntries((Array.isArray(chats) ? chats : []).map((c) => [c.bundle_id, c])));
      // Lo más lento (va a Facebook/Instagram) va de último y tampoco bloquea.
      const { data: com } = await supabase.functions.invoke('promo-comentarios', { body: { accion: 'listar', bundle_ids: ids } });
      if (com?.ok) setComentariosDe(com.promos || {});
    }
  }, [verAnteriores]);

  useEffect(() => { cargar(); }, [cargar]);

  // >>> AL VOLVER DE AUTORIZAR, Y CON "ACTUALIZAR" <<<
  // La autorización se hace en otra ventana (ConectarRedes) para no perder la
  // promoción a medio llenar. Al volver a esta pestaña se relee el estado; y
  // el botón Actualizar de la página avisa con un evento. Solo se recargan
  // las cuentas y el historial: el formulario no se toca.
  const ultimaLectura = useRef(0);
  useEffect(() => {
    const releer = () => {
      if (document.visibilityState === 'hidden') return;
      if (Date.now() - ultimaLectura.current < 3000) return;
      ultimaLectura.current = Date.now();
      cargar();
    };
    window.addEventListener('focus', releer);
    document.addEventListener('visibilitychange', releer);
    window.addEventListener('equipo-ia:actualizar', cargar);
    return () => {
      window.removeEventListener('focus', releer);
      document.removeEventListener('visibilitychange', releer);
      window.removeEventListener('equipo-ia:actualizar', cargar);
    };
  }, [cargar]);

  const buscar = async () => {
    if (!busqueda.trim()) return;
    const { data } = await supabase.rpc('get_productos_paginados', {
      p_limit: 8, p_offset: 0, p_search_term: busqueda.trim(),
      p_marca_filter: null, p_modelo_filter: null, p_include_zero_stock: true, p_tipo_filter: null,
    });
    setResultados(data || []);
  };

  const elegirProducto = (p) => {
    setProducto(p);
    setResultados([]);
    setPrecio(String(p.precio ?? ''));
    setExistenciaOk(false);
    if (!titulo) setTitulo(p.descripcion || '');
  };

  const subir = async (campo, file) => {
    if (!file) return;
    setSubiendo(campo);
    try {
      const ext = file.name.split('.').pop();
      const ruta = `promos/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
      const { error } = await supabase.storage.from('ai-marketing').upload(ruta, file);
      if (error) throw error;
      // Meta descarga la imagen ELLA MISMA: la URL tiene que ser pública y
      // alcanzable desde fuera, no una firmada que caduca.
      const { data } = supabase.storage.from('ai-marketing').getPublicUrl(ruta);
      setMedia((m) => ({ ...m, [campo]: data.publicUrl }));
    } catch (e) {
      toast({ variant: 'destructive', title: 'No se pudo subir', description: e.message });
    } finally {
      setSubiendo('');
    }
  };

  // Los que publica el servidor. El Estado de WhatsApp va aparte (a mano).
  const destinos = useMemo(
    () => REDES.filter((r) => !r.manual && elegidos.includes(`${r.platform}:${r.placement}`))
      .map((r) => ({ platform: r.platform, placement: r.placement })),
    [elegidos],
  );
  const conEstadoWhatsapp = elegidos.some((c) => ES_MANUAL.has(c));

  const plataformasElegidas = useMemo(() => [...new Set(destinos.map((d) => d.platform))], [destinos]);

  // Qué video está puesto, dicho en corto debajo del ✓.
  const origenVideo = useMemo(() => {
    const u = String(media.video || '');
    if (!u) return '';
    const sup = videosSuplidor.find((v) => v.cierre_url === u);
    if (sup) return `suplidor: ${sup.titulo || 'video'}`;
    if (/\/reels\//.test(u)) return 'reel';
    if (/-vertical\.(?:mp4|webm)/.test(u)) return 'de 8 s con la imagen';
    if (/\/suplidor\//.test(u)) return 'del suplidor';
    return 'subido';
  }, [media.video, videosSuplidor]);

  // >>> PUBLICACIÓN GENERAL, SIN PIEZA (31/12/2026) <<<
  // Un video propio ("FELIZ 2027") no promociona ningún producto: sale sin
  // pieza, sin precio, sin estante y sin código de descuento. La base ya lo
  // admitía (producto_id vacío = is_general); solo lo impedía esta pantalla.
  // El título, si falta, es la primera línea del texto.
  const precioUsado = producto ? precio : '';
  const tituloFinal = titulo.trim() || (producto ? '' : (plataformasElegidas
    .map((plat) => String(textos[plat] || '').trim().split('\n')[0].trim())
    .find(Boolean) || '').slice(0, 90));

  // Con video y sin imagen, los feed no pueden salir: se desmarcan solos y
  // vuelven al llegar la imagen (o al vaciar el formulario).
  const feedsQuitados = useRef([]);
  useEffect(() => {
    if (media.video && !media.imagen_feed) {
      const feeds = elegidos.filter((c) => c.endsWith(':feed'));
      if (!feeds.length) return;
      feedsQuitados.current = feeds;
      setElegidos((xs) => xs.filter((c) => !feeds.includes(c)));
    } else if (feedsQuitados.current.length) {
      const vuelven = feedsQuitados.current;
      feedsQuitados.current = [];
      setElegidos((xs) => [...new Set([...xs, ...vuelven])]);
    }
  }, [media.video, media.imagen_feed]); // eslint-disable-line react-hooks/exhaustive-deps

  const problemas = useMemo(() => {
    const p = [];
    // El estante primero: es lo único que ninguna máquina puede comprobar.
    // Escribir un código sin elegirlo NO es una publicación general.
    if (!producto) {
      if (busqueda.trim()) p.push(`Escribiste «${busqueda.trim()}» pero no elegiste la pieza: búscala y elígela, o borra el texto para publicar sin pieza.`);
    } else if (!existenciaOk) p.push('Falta marcar "Fui al estante y la pieza está".');
    if (!tituloFinal) p.push('Falta el título.');
    if (!destinos.length) p.push('Elige al menos una red además del Estado de WhatsApp.');
    plataformasElegidas.forEach((plat) => {
      if (!textos[plat]?.trim()) p.push(`Falta el texto de ${plat}.`);
      else if (precioEquivocado(textos[plat], precioUsado)) {
        p.push(`El texto de ${plat} dice RD$ ${precioEquivocado(textos[plat], precioUsado)} y el precio es ${rd(precioUsado)}.`);
      }
    });
    if (destinos.some((d) => d.placement === 'feed') && !media.imagen_feed) p.push('Falta la imagen del feed.');
    // (14/12/2026) La historia puede ir con el video (Videos IA solo entrega el MP4).
    if (destinos.some((d) => d.placement === 'story') && !media.imagen_historia && !media.video) p.push('Falta la imagen o el video de la historia.');
    // Sin video pero con la historia: el de 8 s se graba al publicar («lanzar»).
    if (destinos.some((d) => ['reel', 'short'].includes(d.placement)) && !media.video
      && !(media.imagen_historia && formatoDeVideo())) p.push('Falta el video vertical.');
    if (conEstadoWhatsapp && !media.imagen_historia && !media.video) p.push('Para el Estado de WhatsApp falta la imagen de la historia o el video.');
    if (plataformasElegidas.includes('tiktok') && tiktokProblema) p.push(tiktokProblema);
    return p;
  }, [producto, busqueda, existenciaOk, tituloFinal, destinos, conEstadoWhatsapp, plataformasElegidas, textos, precioUsado, media, tiktokProblema]);

  const limpiar = () => {
    setBundle(null); setProducto(null); setPrecio(''); setTitulo(''); setBusqueda('');
    setTextos({ facebook: '', instagram: '', tiktok: '', youtube: '' });
    setMedia({ imagen_feed: '', imagen_historia: '', video: '' });
    setExistenciaOk(false); setCuando(''); setConDescuento(true);
    // A quién se muestra se elige en cada publicación (regla de TikTok); el modo se queda.
    setTiktokOpc((o) => ({ ...OPCIONES_TIKTOK_INICIALES, modo: o.modo }));
    // (04/10/2026) El Paso 2 espera a que esto quede libre para retomar el
    // siguiente encargo; si no, se veían dos piezas distintas a la vez.
    if (onLibre) onLibre();
  };

  // >>> UN CLIC, LOS PASOS DE SIEMPRE <<<
  // Crear → confirmar existencia → aprobar → publicar ahora | programar.
  // Son las mismas funciones de la base que antes tenían un botón cada una;
  // sus reglas no se tocan. Si algo falla a mitad, lo ya creado se conserva
  // (`bundle`) y el siguiente clic sigue desde ahí: confirmar y aprobar se
  // pueden repetir sin efecto, y crear no se repite.
  //
  // "Publicar ahora" no manda la hora desde aquí: la pone el servidor
  // (promo_publicar_ahora, un minuto de SU reloj). Con el de la PC atrasado,
  // "dentro de un minuto" llegaría como pasado y la base lo rechazaría.
  const lanzar = async (modo, cuandoElegido = cuando) => {
    if (trabajando || problemas.length > 0) return;
    if (modo === 'programar' && !cuandoElegido) return;
    setTrabajando(true);
    try {
      let id = bundle;
      // El video de 8 s con la historia: solo ahora y solo si hace falta.
      let mediaFinal = media;
      if (!id && !media.video && media.imagen_historia
        && destinos.some((d) => ['reel', 'short'].includes(d.placement))) {
        const url = await crearVideo(media.imagen_historia, { lanzarError: true });
        mediaFinal = { ...media, video: url };
      }
      if (!id) {
        const { data, error } = await supabase.rpc('promo_crear', {
          p_titulo: tituloFinal,
          p_producto_id: producto?.id || null,
          p_precio: Number(precioUsado) || null,
          p_textos: textos,
          p_media: {
            ...mediaFinal, sin_descuento: !conDescuento || !producto,
            ...(plataformasElegidas.includes('tiktok') ? { tiktok: tiktokOpc } : {}),
          },
          p_destinos: destinos,
          p_idempotency_key: null,
          p_design_id: null,
        });
        if (error) throw error;
        id = data.bundle_id;
        setBundle(id);
      }
      // El Estado de WhatsApp: se apunta para que la PC baje la imagen a la
      // carpeta. Repetirlo no duplica (la base lo ignora).
      if (conEstadoWhatsapp) {
        const { error } = await supabase.rpc('promo_whatsapp_pedir', {
          p_bundle_id: id, p_titulo: tituloFinal,
          p_imagen: mediaFinal.imagen_historia || null, p_video: mediaFinal.video || null,
        });
        if (error) throw error;
      }
      // Sin pieza no hay estante que mirar, pero la base pide esta marca para
      // aprobar cualquier publicación.
      const pasos = [
        ['promo_confirmar_existencia', { p_bundle_id: id }],
        ['promo_aprobar', { p_bundle_id: id }],
        modo === 'ahora'
          ? ['promo_publicar_ahora', { p_bundle_id: id }]
          // Hora de Santo Domingo, con su huso pegado. Aquí no hay horario de verano.
          : ['promo_programar', { p_bundle_id: id, p_cuando: new Date(`${cuandoElegido}:00-04:00`).toISOString() }],
      ];
      let res = null;
      for (const [rpc, args] of pasos) {
        const { data, error } = await supabase.rpc(rpc, args);
        if (error) throw error;
        res = data;
      }
      const bloqueados = Number(res?.sin_autorizar || 0);
      toast({
        title: modo === 'ahora'
          ? 'Sale en un minuto'
          : `Programada para el ${new Date(res?.cuando).toLocaleString('es-DO', { timeZone: 'America/Santo_Domingo' })}`,
        description: bloqueados
          ? `${bloqueados} destino(s) sin autorizar no salen. Lo demás, míralo abajo en el historial.`
          : 'Míralo abajo, en el historial.',
      });
      // Lo mandado a publicar sale de "Qué promocionar hoy" por 30 días.
      window.dispatchEvent(new CustomEvent('equipo-ia:candidatas-cambian'));
      // (21/11/2026) Y el resto de la pantalla se entera YA: el Paso 2 cierra
      // la pieza, "Esperando tu aprobación", el calendario y la publicación
      // diaria se releen. Antes seguían como antes de publicar.
      window.dispatchEvent(new CustomEvent('equipo-ia:publicada', { detail: { productoId: producto?.id || null } }));
      limpiar();
    } catch (e) {
      toast({ variant: 'destructive', title: 'No se pudo', description: e.message, duration: 10000 });
    } finally {
      setTrabajando(false);
      cargar();
    }
  };

  // >>> LAS APROBADAS QUE SE QUEDARON SIN FECHA <<<
  // Con los cuatro botones de antes, "Aprobar" no publicaba: faltaba
  // "Programar". El 28/09 el amortiguador se aprobó dos veces y se quedó en
  // borrador para siempre, porque aprobado sin fecha nunca sale. Desde el
  // historial se les da la salida que les faltó, con las mismas funciones.
  const sacar = async (bundleId, cuandoLocal = null) => {
    if (trabajando) return;
    setTrabajando(true);
    try {
      const { data, error } = cuandoLocal
        ? await supabase.rpc('promo_programar', {
          p_bundle_id: bundleId, p_cuando: new Date(`${cuandoLocal}:00-04:00`).toISOString(),
        })
        : await supabase.rpc('promo_publicar_ahora', { p_bundle_id: bundleId });
      if (error) throw error;
      const bloqueados = Number(data?.sin_autorizar || 0);
      toast({
        title: cuandoLocal
          ? `Programada para el ${new Date(data?.cuando).toLocaleString('es-DO', { timeZone: 'America/Santo_Domingo' })}`
          : 'Sale en un minuto',
        description: bloqueados ? `${bloqueados} destino(s) sin autorizar no salen.` : undefined,
      });
      setProgramandoHist(null);
    } catch (e) {
      toast({ variant: 'destructive', title: 'No se pudo', description: e.message, duration: 10000 });
    } finally {
      setTrabajando(false);
      cargar();
    }
  };

  // (16/12/2026) TikTok rechazó el video de 8 s por los cuadros por segundo
  // (los viejos se grababan en vivo y salían a ~14). Se rehace aquí a 30 fijos
  // con la imagen vertical de la promoción y se reintenta ese destino.
  const rehacerVideo = async (p, d) => {
    setTrabajando(true);
    try {
      const { blob, mime, ext } = await videoDesdeImagen(p.whatsapp_estado.imagen_url);
      const ruta = `promos/${Date.now()}-${Math.random().toString(36).slice(2)}-vertical.${ext}`;
      const { error: eS } = await supabase.storage.from('ai-marketing').upload(ruta, blob, { contentType: mime });
      if (eS) throw eS;
      const { data: pub } = supabase.storage.from('ai-marketing').getPublicUrl(ruta);
      const { error } = await supabase.rpc('promo_rehacer_video', { p_target_id: d.id, p_video: pub.publicUrl });
      if (error) throw error;
      toast({ title: 'Video rehecho a 30 cuadros por segundo', description: 'Se vuelve a mandar en el próximo minuto.' });
      cargar();
    } catch (e) {
      toast({ variant: 'destructive', title: 'No se pudo rehacer el video', description: e.message, duration: 10000 });
    } finally { setTrabajando(false); }
  };

  const paso = async (rpc, args, ok) => {
    setTrabajando(true);
    try {
      const { data, error } = await supabase.rpc(rpc, args);
      if (error) throw error;
      toast({ title: ok, description: typeof data === 'object' ? JSON.stringify(data) : undefined });
      cargar();
    } catch (e) {
      toast({ variant: 'destructive', title: 'No se pudo', description: e.message, duration: 10000 });
    } finally { setTrabajando(false); }
  };


  return (
    <section id="publicar-promocion" className="mb-4 rounded-xl border bg-white p-4 shadow-sm" aria-label="Publicar una promoción">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-slate-800">Paso 3 · Publica ahora o prográmala</h2>
          <p className="text-xs text-slate-500">
            Con la imagen aprobada arriba esto ya viene lleno: revisa, marca el estante y elige cuándo sale.
          </p>
        </div>
        <div className="flex flex-wrap gap-1">
          {indicadores.map((i) => (
            <span key={i.platform}
              title={i.detalle || 'sin comprobar'}
              className={`rounded border px-2 py-0.5 text-[10px] font-bold ${COLOR_RED[i.clave]}`}>
              {i.platform}: {i.etiqueta}
            </span>
          ))}
        </div>
      </div>

      {/* El porqué de lo que no está listo, a la vista y no solo al pasar el
          mouse: "conectado" y "puede publicar" no son lo mismo. */}
      {indicadores.some((i) => !i.puede && i.detalle) && (
        <ul className="mb-3 space-y-0.5 text-[11px] text-slate-600">
          {indicadores.filter((i) => !i.puede && i.detalle).map((i) => (
            <li key={i.platform}><b className="capitalize">{i.platform}</b> · {i.etiqueta}: {i.detalle}</li>
          ))}
        </ul>
      )}

      {!cargando && !indicadores.some((i) => i.puede) && (
        <div className="mb-3 flex items-start gap-2 rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Ahora mismo <b>ninguna red puede publicar</b>. Se puede dejar la promoción preparada y aprobada, pero sus
            destinos van a quedar <b>sin autorizar</b> hasta reconectar las cuentas. Para volver a comprobarlo:
            <code className="mx-1 rounded bg-amber-100 px-1">node scripts/social-estado.mjs</code>
          </span>
        </div>
      )}

      <ConectarRedes />

      {/* ── La pieza ── */}
      <div className="mb-3 rounded border border-slate-200 p-3">
        <div className="mb-2 text-xs font-bold text-slate-700">
          La pieza <span className="font-normal text-slate-500">(opcional: déjala vacía si tu publicación no es de un producto)</span>
        </div>
        <div className="flex flex-wrap gap-2">
          <input className="min-w-[220px] flex-1 rounded border px-2 py-1 text-xs" placeholder="Código o descripción"
            value={busqueda} onChange={(e) => setBusqueda(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); buscar(); } }} />
          <Button variant="outline" size="sm" onClick={buscar}><Search className="mr-1 h-3 w-3" /> Buscar</Button>
        </div>
        {resultados.length > 0 && (
          <div className="mt-2 max-h-40 overflow-y-auto rounded border">
            {resultados.map((p) => (
              <button key={p.id} type="button" onClick={() => elegirProducto(p)}
                className="block w-full border-b px-2 py-1 text-left text-xs hover:bg-blue-50">
                <b>{p.codigo}</b> — {p.descripcion} · {rd(p.precio)} · el sistema dice {p.existencia ?? 0}
              </button>
            ))}
          </div>
        )}
        {producto && (
          <div className="mt-2 rounded bg-slate-50 p-2 text-xs">
            <div className="flex items-start justify-between gap-2">
              <span className="font-bold text-slate-800">{producto.codigo} — {producto.descripcion}</span>
              {!bundle && (
                <button type="button" className="shrink-0 text-red-600 underline"
                  onClick={() => { setProducto(null); setPrecio(''); setBusqueda(''); setExistenciaOk(false); }}>
                  Quitar la pieza
                </button>
              )}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-1">
                Precio a promocionar:
                <input className="w-28 rounded border px-2 py-0.5 text-xs" value={precio}
                  onChange={(e) => setPrecio(e.target.value)} />
              </label>
              <span className="text-slate-500">el sistema dice que hay <b>{producto.existencia ?? 0}</b></span>
            </div>
            <label className="mt-2 flex items-start gap-2 rounded border border-amber-300 bg-amber-50 p-2">
              <input type="checkbox" className="mt-0.5" checked={existenciaOk}
                onChange={(e) => setExistenciaOk(e.target.checked)} />
              <span className="text-amber-900">
                <b>Fui al estante y la pieza está.</b> La cifra de arriba es del sistema y no prueba nada:
                puede estar vendida, prestada o mal contada.
              </span>
            </label>
          </div>
        )}
      </div>

      {/* ── Arte y textos ── */}
      <div className="mb-3 rounded border border-slate-200 p-3">
        <div className="mb-2 text-xs font-bold text-slate-700">Arte y texto</div>
        <input className="mb-2 w-full rounded border px-2 py-1 text-xs" placeholder="Título interno de la promoción"
          value={titulo} onChange={(e) => setTitulo(e.target.value)} />
        <div className="mb-2 grid gap-2 md:grid-cols-3">
          {[['imagen_feed', 'Imagen del feed'], ['imagen_historia', 'Imagen de la historia']].map(([campo, etiqueta]) => (
            <label key={campo} className="cursor-pointer rounded border border-dashed p-2 text-center text-[11px] hover:bg-slate-50">
              <input type="file" className="hidden" accept={campo === 'video' ? 'video/*' : 'image/*'}
                onChange={(e) => subir(campo, e.target.files?.[0])} />
              {subiendo === campo || (campo === 'video' && creandoVideo)
                ? (
                  <span className="text-violet-700">
                    <Loader2 className="mx-auto mb-1 h-4 w-4 animate-spin" />
                    {campo === 'video' && creandoVideo ? 'Creando el video (8 s)…' : 'Subiendo…'}
                  </span>
                )
                : media[campo]
                  ? <span className="font-bold text-emerald-700"><CheckCircle2 className="mx-auto mb-1 h-4 w-4" />{etiqueta} ✓</span>
                  : campo === 'imagen_historia' && media.video
                    ? <span className="text-emerald-700"><CheckCircle2 className="mx-auto mb-1 h-4 w-4" />La historia sale con el video<span className="block text-slate-500">o sube una imagen</span></span>
                  : <span className="text-slate-500"><Upload className="mx-auto mb-1 h-4 w-4" />{etiqueta}</span>}
            </label>
          ))}
          {/* (03/12/2026) EL VIDEO VERTICAL, UN SOLO CUADRO CON SU MENÚ. Antes la franja del
              suplidor salía en TODAS las promociones (la de las manecillas en la de una goma)
              y no había forma de cambiar un video ya puesto. Ahora se elige aquí: el tuyo, el
              del suplidor con tu cierre o el de 8 s con la imagen; y se cambia o se quita. */}
          <div className="relative">
            <input ref={entradaVideo} type="file" className="hidden" accept="video/*"
              onChange={(e) => { setMenuVideo(false); subir('video', e.target.files?.[0]); e.target.value = ''; }} />
            <button type="button" onClick={() => setMenuVideo((v) => !v)} disabled={subiendo === 'video' || creandoVideo}
              className="w-full rounded border border-dashed p-2 text-center text-[11px] hover:bg-slate-50">
              {subiendo === 'video' || creandoVideo
                ? (
                  <span className="text-violet-700">
                    <Loader2 className="mx-auto mb-1 h-4 w-4 animate-spin" />
                    {creandoVideo ? 'Creando el video (8 s)…' : 'Subiendo…'}
                  </span>
                )
                : media.video
                  ? (
                    <span className="font-bold text-emerald-700">
                      <CheckCircle2 className="mx-auto mb-1 h-4 w-4" />Video vertical ✓
                      <span className="block font-normal text-slate-500">{origenVideo} · cambiar</span>
                    </span>
                  )
                  : (
                    <span className="text-slate-500">
                      <Upload className="mx-auto mb-1 h-4 w-4" />Video vertical
                      <span className="block text-[10px] text-slate-400">elegir · si no, se hace el de 8 s al publicar</span>
                    </span>
                  )}
            </button>
            {media.video && !menuVideo && (
              <a href={media.video} target="_blank" rel="noreferrer" className="absolute right-1 top-1 text-[10px] text-blue-600 underline">ver</a>
            )}
            {menuVideo && <div className="fixed inset-0 z-20" onClick={() => setMenuVideo(false)} />}
            {menuVideo && (
              <div className="absolute right-0 z-30 mt-1 w-72 rounded-md border bg-white p-1 text-left text-[11px] shadow-lg">
                <button type="button" className="flex w-full items-center gap-2 rounded px-2 py-1.5 hover:bg-slate-100"
                  onClick={() => entradaVideo.current?.click()}>
                  <Upload className="h-3.5 w-3.5 text-slate-500" /> Subir un video mío
                </button>
                {media.imagen_historia && formatoDeVideo() && (
                  <button type="button" className="flex w-full items-center gap-2 rounded px-2 py-1.5 hover:bg-slate-100"
                    onClick={() => { setMenuVideo(false); crearVideo(media.imagen_historia); }}>
                    <Film className="h-3.5 w-3.5 text-violet-600" /> Hacer el de 8 s con la imagen de la historia (gratis)
                  </button>
                )}
                {videosSuplidor.length > 0 && (
                  <>
                    <div className="mt-1 border-t px-2 pb-0.5 pt-1.5 text-[10px] font-semibold uppercase text-fuchsia-700">
                      Del suplidor, con tu cierre
                    </div>
                    {videosSuplidor.map((v) => {
                      const puesto = media.video === v.cierre_url;
                      return (
                        <div key={v.id} className="flex items-center gap-1 rounded px-2 py-1 hover:bg-fuchsia-50">
                          <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left"
                            onClick={() => { setMedia((m) => ({ ...m, video: v.cierre_url })); setMenuVideo(false); }}>
                            <Clapperboard className="h-3.5 w-3.5 shrink-0 text-fuchsia-600" />
                            <span className={puesto ? "truncate font-semibold text-emerald-700" : "truncate"}>{puesto ? '✓ ' : ''}{v.titulo || v.producto?.descripcion || 'video'}</span>
                          </button>
                          <a href={v.cierre_url} target="_blank" rel="noreferrer" className="shrink-0 text-blue-600 underline">ver</a>
                        </div>
                      );
                    })}
                  </>
                )}
                {media.video && (
                  <button type="button" className="mt-1 flex w-full items-center gap-2 rounded border-t px-2 py-1.5 text-red-600 hover:bg-red-50"
                    onClick={() => { setMedia((m) => ({ ...m, video: '' })); setMenuVideo(false); }}>
                    <Ban className="h-3.5 w-3.5" /> Quitar este video
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
        <div className="grid gap-2 md:grid-cols-2">
          {['facebook', 'instagram', 'tiktok', 'youtube'].map((plat) => (
            <div key={plat}>
              <div className="mb-1 flex items-center justify-between text-[11px] font-bold text-slate-600">
                <span>Texto de {plat}</span>
                {textos[plat] && precioEquivocado(textos[plat], precioUsado) && (
                  <span className="text-red-600">precio equivocado</span>
                )}
                {textos[plat] && producto && !precioEquivocado(textos[plat], precioUsado) && !mencionaPrecio(textos[plat]) && (
                  <span className="text-slate-400">sin precio (está bien si así lo quieres)</span>
                )}
                {/* El creativo escribe para Facebook e Instagram, no para
                    TikTok ni YouTube: con un clic se trae el de Instagram. */}
                {!textos[plat] && ['tiktok', 'youtube'].includes(plat) && (textos.instagram || textos.facebook) && (
                  <button type="button"
                    onClick={() => setTextos((t) => ({ ...t, [plat]: t.instagram || t.facebook }))}
                    className="font-semibold text-violet-600 hover:underline">
                    usar el de {textos.instagram ? 'Instagram' : 'Facebook'}
                  </button>
                )}
              </div>
              <textarea rows={3} className="w-full rounded border px-2 py-1 text-xs"
                value={textos[plat]} onChange={(e) => setTextos((t) => ({ ...t, [plat]: e.target.value }))}
                placeholder={precioUsado ? `Texto para esta red (el precio es opcional: ${rd(precioUsado)})` : 'Texto para esta red'} />
            </div>
          ))}
        </div>
      </div>

      {/* ── Destinos y hora ── */}
      <div className="mb-3 rounded border border-slate-200 p-3">
        <div className="mb-2 text-xs font-bold text-slate-700">Destinos y hora</div>
        <div className="mb-2 flex flex-wrap gap-2">
          {REDES.map((r) => {
            const clave = `${r.platform}:${r.placement}`;
            // La misma cuenta que pinta el indicador. Sin ninguna fila de esa
            // red no se marca aquí (igual que antes): la base lo decide al crear.
            const bloqueada = indicadorDe[r.platform] ? !indicadorDe[r.platform].puede : false;
            return (
              <label key={clave}
                className={`flex items-center gap-1 rounded border px-2 py-1 text-[11px] ${bloqueada ? 'border-zinc-300 bg-zinc-100 text-zinc-500' : 'border-slate-300'}`}>
                <input type="checkbox" checked={elegidos.includes(clave)}
                  onChange={(e) => setElegidos((xs) => (e.target.checked ? [...xs, clave] : xs.filter((x) => x !== clave)))} />
                {r.nombre}
                {bloqueada && <Ban className="h-3 w-3" title="Esta red no puede publicar todavía" />}
              </label>
            );
          })}
        </div>
        {plataformasElegidas.includes('tiktok') && (
          <TikTokOpciones opciones={tiktokOpc} onChange={setTiktokOpc} video={media.video} onProblema={setTiktokProblema} />
        )}
        {producto && <label className="mt-2 flex cursor-pointer items-center gap-2 text-xs"
          title="Con descuento, cada red lleva su código (T, I, F, Y, W) con 5% en caja. Sin descuento no hay código.">
          <input type="checkbox" checked={conDescuento} onChange={(e) => setConDescuento(e.target.checked)} />
          <span><b>Con 5% de descuento</b> (código por red en el texto y en la página de la bio)</span>
        </label>}
      </div>

      {problemas.length > 0 && (
        <ul className="mb-2 list-disc rounded border border-amber-300 bg-amber-50 px-6 py-2 text-[11px] text-amber-900">
          {problemas.map((p) => <li key={p}>{p}</li>)}
        </ul>
      )}

      {!producto && problemas.length === 0 && (
        <p className="mb-2 text-[11px] text-slate-600">
          Sale <b>sin pieza</b>, con el título «{tituloFinal}»: no lleva precio ni descuento y no mide ventas.
        </p>
      )}

      {/* Dos botones, una decisión: cuándo sale. Programar pide la hora de
          arriba; publicar ahora no la mira. */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={trabajando || problemas.length > 0} onClick={() => lanzar('ahora')}
          className="bg-emerald-600 text-white hover:bg-emerald-700">
          {trabajando ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <CheckCircle2 className="mr-1 h-3.5 w-3.5" />}
          Publicar ahora
        </Button>
        {/* (02/12/2026) Programar: primero el botón, después el calendario y
            «Aceptar». Antes había que poner la hora arriba y el botón quedaba
            apagado sin que se viera por qué. */}
        <Button size="sm" variant="outline" disabled={trabajando || problemas.length > 0}
          onClick={() => { setCuandoDialogo(cuando && new Date(`${cuando}:00-04:00`) > new Date() ? cuando : proximaHora()); setDialogoProgramar(true); }}>
          <Clock className="mr-1 h-3.5 w-3.5" />
          Programar publicación
        </Button>
        {dialogoProgramar && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setDialogoProgramar(false)}>
            <div className="w-full max-w-sm rounded-lg bg-white p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
              <div className="mb-1 flex items-center gap-2 text-sm font-bold text-slate-800">
                <Clock className="h-4 w-4" /> ¿Cuándo sale?
              </div>
              <div className="mb-3 text-[11px] text-slate-500">Fecha y hora de Santo Domingo.</div>
              <input type="datetime-local" autoFocus className="mb-2 w-full rounded border px-2 py-2 text-sm"
                min={ahoraLocal()} value={cuandoDialogo} onChange={(e) => setCuandoDialogo(e.target.value)} />
              {cuandoDialogo && new Date(`${cuandoDialogo}:00-04:00`) <= new Date() && (
                <div className="mb-2 text-[11px] text-red-600">Esa hora ya pasó. Elige una más tarde o usa «Publicar ahora».</div>
              )}
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="ghost" onClick={() => setDialogoProgramar(false)}>Cancelar</Button>
                <Button size="sm" className="bg-emerald-600 text-white hover:bg-emerald-700"
                  disabled={trabajando || !cuandoDialogo || new Date(`${cuandoDialogo}:00-04:00`) <= new Date()}
                  onClick={async () => { setCuando(cuandoDialogo); setDialogoProgramar(false); await lanzar('programar', cuandoDialogo); }}>
                  Aceptar
                </Button>
              </div>
            </div>
          </div>
        )}
        {cuando && (
          <span className="text-[11px] text-slate-500">
            Hora sugerida: {new Date(`${cuando}:00-04:00`).toLocaleString('es-DO', { timeZone: 'America/Santo_Domingo', dateStyle: 'short', timeStyle: 'short' })}
          </span>
        )}
        {bundle && (
          <span className="text-[11px] text-slate-500">
            Ya se creó y un paso falló: al pulsar otra vez sigue desde ahí.
            {' '}Si cambiaste algo arriba,{' '}
            <button type="button" className="underline" onClick={limpiar}>empieza otra</button>.
          </span>
        )}
      </div>

      {/* ── Paso 4: el historial, con lo que pasó de verdad ── */}
      <h3 className="mb-1 text-xs font-bold text-slate-700">Paso 4 · Historial y resultados</h3>
      <p className="mb-2 text-[10px] text-slate-500">
        MotoFlow mide cada 30 minutos; Facebook tarda unas horas en dar sus números. Las historias de Facebook no traen números; TikTok da vistas y me gusta, sin alcance.
        "Vendidas" cuenta todas las ventas del producto (tienda incluida) en los 7 días después de publicar, contra lo que vende normalmente en ese tiempo.
      </p>
      {promos.length === 0 && <p className="text-xs text-slate-500">Todavía no hay ninguna.</p>}
      <div className="space-y-2">
        {promos.map((p) => {
          // El total de la promoción: lo que se sabe, sumado. Las redes que
          // no dan un campo no suman cero, simplemente no cuentan.
          const medidos = (p.destinos || []).filter((d) => d.metricas);
          const alcance = medidos.reduce((s, d) => s + Number(d.metricas.alcance || 0), 0);
          const vistas = medidos.reduce((s, d) => s + Number(d.metricas.vistas || 0), 0);
          return (
            <div key={p.bundle_id} className="rounded border border-slate-200 p-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-slate-800">{p.titulo}</div>
                <span className="flex items-center gap-2">
                  {medidos.length > 0 && (
                    <span className="text-[10px] font-semibold text-violet-700">
                      {alcance > 0 && `alcance ${num(alcance)}`}
                      {alcance > 0 && vistas > 0 && ' · '}
                      {vistas > 0 && `${num(vistas)} vistas`}
                    </span>
                  )}
                  <span className={`rounded border px-2 py-0.5 text-[10px] font-bold ${COLOR_ESTADO[p.estado] || ''}`}>{p.estado}</span>
                </span>
              </div>
              <div className="text-[10px] text-slate-500">
                {p.precio ? `${rd(p.precio)} · ` : ''}
                {p.programada ? `programada ${new Date(p.programada).toLocaleString('es-DO')}` : 'sin programar'}
                {/* Sin precio = publicación general: no hay existencia de la que hablar. */}
                {p.precio ? (p.existencia_confirmada ? ' · existencia confirmada' : ' · SIN confirmar existencia') : ''}
              </div>
              {chatsDe[p.bundle_id] && <ChatsDeLaPromocion c={chatsDe[p.bundle_id]} />}
              {ventasDe[p.bundle_id] && <VentasDeLaPromocion v={ventasDe[p.bundle_id]} />}
              {comentariosDe[p.bundle_id] && (
                <ComentariosDeLaPromocion bundleId={p.bundle_id} datos={comentariosDe[p.bundle_id]} onRespondido={cargar} />
              )}
              {p.estado === 'APROBADO' && !p.programada && (
                <div className="mt-1 flex flex-wrap items-center gap-2 rounded border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] text-amber-900">
                  <span className="flex-1">Aprobada pero sin fecha: así no sale nunca.</span>
                  <Button size="sm" disabled={trabajando} onClick={() => sacar(p.bundle_id)}
                    className="h-7 bg-emerald-600 px-2 text-[11px] text-white hover:bg-emerald-700">
                    Publicar ahora
                  </Button>
                  {programandoHist?.id === p.bundle_id ? (
                    <>
                      <input type="datetime-local" className="rounded border px-1 py-0.5 text-[11px]"
                        value={programandoHist.cuando}
                        onChange={(e) => setProgramandoHist({ id: p.bundle_id, cuando: e.target.value })} />
                      <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]"
                        disabled={trabajando || !programandoHist.cuando}
                        onClick={() => sacar(p.bundle_id, programandoHist.cuando)}>
                        Programar
                      </Button>
                    </>
                  ) : (
                    <button type="button" className="font-semibold underline"
                      onClick={() => setProgramandoHist({ id: p.bundle_id, cuando: '' })}>
                      Programar…
                    </button>
                  )}
                </div>
              )}
              <div className="mt-1 grid gap-1 md:grid-cols-2">
                {p.whatsapp_estado && (
                  <div className="rounded bg-slate-50 px-2 py-1 text-[11px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-700">whatsapp · estado</span>
                      <span className="flex items-center gap-2">
                        {p.whatsapp_estado.estado === 'PENDIENTE' && (
                          <button type="button" disabled={trabajando} className="font-semibold text-emerald-700 underline"
                            onClick={() => paso('promo_whatsapp_publicado', { p_bundle_id: p.bundle_id }, 'Estado de WhatsApp marcado como publicado')}>
                            ya lo publiqué
                          </button>
                        )}
                        <span className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${COLOR_ESTADO[p.whatsapp_estado.estado === 'PUBLICADO' ? 'PUBLICADO' : 'EN TU TIKTOK'] || ''}`}>
                          {p.whatsapp_estado.estado === 'PUBLICADO' ? 'PUBLICADO' : 'A MANO'}
                        </span>
                      </span>
                    </div>
                    {p.whatsapp_estado.estado === 'PENDIENTE' && (
                      <div className="mt-0.5 text-[10px] text-fuchsia-800">
                        {p.whatsapp_estado.archivo
                          ? <>En tu PC: <b>C:\RepuestosMorla\Publicaciones\Pendientes\{p.whatsapp_estado.archivo}</b>. Súbela a tu Estado y pulsa "ya lo publiqué".</>
                          : 'La imagen todavía no bajó a la carpeta de la PC (se descarga en menos de un minuto si el programa está abierto).'}
                        {/* (01/12/2026) Desde cualquier PC, aunque no tenga el programa. */}
                        {(p.whatsapp_estado.imagen_url || p.whatsapp_estado.video_url) && (
                          <div className="mt-1 flex flex-wrap gap-2">
                            {p.whatsapp_estado.imagen_url && (
                              <a href={enlaceDescarga(p.whatsapp_estado.imagen_url, p.whatsapp_estado.archivo || p.titulo)}
                                className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2 py-0.5 font-bold text-white hover:bg-emerald-700">
                                <Download className="h-3 w-3" /> Descargar imagen
                              </a>
                            )}
                            {p.whatsapp_estado.imagen_url && (
                              <button type="button" onClick={() => copiarImagen(p.whatsapp_estado.imagen_url)}
                                className="inline-flex items-center gap-1 rounded border border-emerald-600 px-2 py-0.5 font-bold text-emerald-700 hover:bg-emerald-50">
                                <Copy className="h-3 w-3" /> Copiar imagen
                              </button>
                            )}
                            {p.whatsapp_estado.video_url && (
                              <a href={enlaceDescarga(p.whatsapp_estado.video_url, p.titulo)}
                                className="inline-flex items-center gap-1 rounded border border-fuchsia-600 px-2 py-0.5 font-bold text-fuchsia-800 hover:bg-fuchsia-50">
                                <Download className="h-3 w-3" /> Descargar video
                              </a>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
                {(p.destinos || []).map((d) => (
                  <div key={d.id} className="rounded bg-slate-50 px-2 py-1 text-[11px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-700">{d.platform} · {d.placement}</span>
                      <span className="flex items-center gap-2">
                        {/* Privado: el enlace útil es el de YouTube Studio, donde
                            se pone público; ver el Short no sirve para nada. */}
                        {d.estado === 'PRIVADO' && d.external_post_id ? (
                          <a href={`https://studio.youtube.com/video/${encodeURIComponent(d.external_post_id)}/edit`}
                            target="_blank" rel="noreferrer" className="font-semibold text-amber-700 underline">
                            ponerlo público
                          </a>
                        ) : enlaceVer(d) && (
                          <a href={enlaceVer(d)} target="_blank" rel="noreferrer" className="text-blue-600 underline">ver</a>
                        )}
                        {d.estado === 'FALLO' && ['tiktok', 'youtube'].includes(d.platform) && /frame rate|fps/i.test(d.error || '')
                          && p.whatsapp_estado?.imagen_url && (
                          <button type="button" className="font-semibold text-amber-700 underline" disabled={trabajando}
                            title="El video tenía pocos cuadros por segundo: se rehace a 30 y se vuelve a mandar"
                            onClick={() => rehacerVideo(p, d)}>
                            <RotateCcw className="inline h-3 w-3" /> rehacer video y reintentar
                          </button>
                        )}
                        {d.estado === 'FALLO' && !(['tiktok', 'youtube'].includes(d.platform) && /frame rate|fps/i.test(d.error || '') && p.whatsapp_estado?.imagen_url) && (
                          <button type="button" className="text-amber-700 underline"
                            onClick={() => paso('promo_reintentar', { p_bundle_id: p.bundle_id, p_target_id: d.id }, 'Reintentando')}>
                            <RotateCcw className="inline h-3 w-3" /> reintentar
                          </button>
                        )}
                        <span className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${COLOR_ESTADO[d.estado] || ''}`}
                          title={d.bloqueo_motivo || d.error || ''}>
                          {d.estado}
                        </span>
                      </span>
                    </div>
                    {/* Hasta la auditoría de Google, YouTube sube en privado:
                        el dueño lo abre a mano y el publicador lo nota solo. */}
                    {d.estado === 'PRIVADO' && d.external_post_id && (
                      <div className="mt-0.5 text-[10px] text-amber-800">
                        Subido en privado: nadie lo ve todavía.{' '}
                        <a href={`https://studio.youtube.com/video/${encodeURIComponent(d.external_post_id)}/edit`}
                          target="_blank" rel="noreferrer" className="font-semibold underline">
                          Abrir en YouTube Studio y ponerlo público
                        </a>
                        . MotoFlow lo nota solo en unos 5 minutos.
                      </div>
                    )}
                    {/* TikTok no publica solo: el video llega como borrador a
                        la bandeja de la app y el dueño lo publica desde ahí. */}
                    {d.platform === 'tiktok' && d.privacidad === 'tiktok_enviado' && (
                      <div className="mt-0.5 text-[10px] text-fuchsia-800">
                        Enviado directo a TikTok: lo está procesando. El enlace aparece aquí en unos minutos.
                      </div>
                    )}
                    {d.privacidad === 'zernio_procesando' && (
                      <div className="mt-0.5 text-[10px] text-blue-800">
                        Enviado por Zernio: {d.platform === 'youtube' ? 'YouTube' : 'TikTok'} lo está procesando. El enlace aparece aquí solo.
                      </div>
                    )}
                    {d.estado === 'EN TU TIKTOK' && (
                      <div className="mt-0.5 text-[10px] text-fuchsia-800">
                        Está como borrador en tu TikTok. Abre la app en el teléfono, toca la notificación
                        (o la bandeja de entrada), ponle música si quieres y publícalo.
                      </div>
                    )}
                    {d.estado === 'PUBLICADO' && (
                      d.metricas ? (
                        <div className="mt-0.5 flex flex-wrap gap-x-2 text-[10px] text-slate-600"
                          title={`Medido el ${new Date(d.metricas.medido_en).toLocaleString('es-DO')}`}>
                          {METRICAS.filter(([k]) => d.metricas[k] !== null && d.metricas[k] !== undefined)
                            .map(([k, etiqueta]) => (
                              <span key={k}><b className="text-slate-800">{num(d.metricas[k])}</b> {etiqueta}</span>
                            ))}
                        </div>
                      ) : (
                        <div className="mt-0.5 text-[10px] text-slate-400">
                          {d.placement === 'story' ? 'Las historias no traen números.' : 'Todavía sin medir.'}
                        </div>
                      )
                    )}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      {promos.length >= 3 && (
        <button type="button" className="mt-2 text-[11px] text-blue-700 underline" onClick={() => setVerAnteriores((v) => !v)}>
          {verAnteriores ? 'ver solo las 3 últimas' : 'ver anteriores'}
        </button>
      )}
    </section>
  );
}
