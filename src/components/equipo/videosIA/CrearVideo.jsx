// =====================================================================
// Videos IA — Crear video (12/12/2026)
// ---------------------------------------------------------------------
// moto + foto → piezas reales (videos_ia_candidatos: existencia, foto,
// compatibilidad, ventas) → guion por fragmentos → voz → video → Paso 3.
//
// Independiente, como «Arte gratis con plantilla» (pedido del dueño 12/12):
// no pasa por Hermes ni por ninguna PC. La voz la graba la función videos-ia
// (la llave de ElevenLabs vive en los secretos de Supabase) y el MP4 se
// dibuja y se codifica AQUÍ, en el navegador (grabar.js), y se sube al bucket.
//
// Lo que cuesta se pide aparte y se ve antes: «Grabar la voz» gasta
// créditos de ElevenLabs (1 por letra) UNA vez por texto; cambiar fotos,
// orden de tiempos, colores o formato NO vuelve a grabarla (misma huella).
// Publicar NO se hace aquí: «Mandar a publicar» llena el Paso 3 de siempre
// (aprobar, programar en el calendario o publicar ya). Antes de mandarlo se
// vuelve a mirar la existencia: un agotado no se promociona.
// =====================================================================
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { useToast } from '@/components/ui/use-toast';
import { Button } from '@/components/ui/button';
import {
  ArrowDown, ArrowUp, Ban, Clapperboard, Download, GripVertical, Loader2, Mic, Save, Send, Sparkles, Trash2, Wand2,
} from 'lucide-react';
import {
  ESTADOS_VIDEO, ESTADOS_TRABAJANDO, FORMATOS, MAX_ESCENAS, VISTAS, VOZ_PREDETERMINADA, caracteresDe, elegirAutomatico,
  guionInicial, huellaNarracion, nombrePieza, textoParaRedes, unirGuion,
} from '@/lib/videosIA';
import { marcarConIA } from './marcarIA';
import { VistaPrevia } from './VistaPrevia';
import { grabarVideo, sinMp4 } from './grabar';
import { CTA_PREDETERMINADA } from './dibujo';

// Las funciones de Supabase devuelven el motivo en el cuerpo; invoke lo esconde.
async function llamar(cuerpo) {
  const { data, error } = await supabase.functions.invoke('videos-ia', { body: cuerpo });
  if (error) {
    let motivo = error.message;
    try { motivo = (await error.context.json())?.error || motivo; } catch { /* sin cuerpo */ }
    throw new Error(motivo);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

const rd = (n) => `RD$${Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
const CRITERIOS = {
  vendidos: 'Más vendidos (30 días)',
  alto_inventario: 'Más existencia',
  sin_rotacion: 'Más días sin venderse',
  no_promocionados: 'Más días sin promocionar',
};
const OPCIONES_INICIALES = { precios: false, codigos: false, subtitulos: false, musica: true, efectos: true, logo: true, mostrar_direccion: true, mostrar_cta: true };

export function CrearVideo({ proyecto: inicial, onGuardado, onMandarAPublicar }) {
  const { empresa, tenantId } = useAuth();
  const { toast } = useToast();
  const [motos, setMotos] = useState([]);
  const [p, setP] = useState(() => ({
    id: inicial?.id || null,
    titulo: inicial?.titulo || '',
    moto_id: inicial?.moto_id || '',
    foto_id: inicial?.foto_id || '',
    formato: inicial?.formato || 'vertical',
    escenas: inicial?.escenas || [],
    guion: inicial?.guion || null,
    ajustes: inicial?.ajustes || [],
    // whatsapp sin tocar (undefined) = el teléfono de la empresa; vacío = que no salga.
    opciones: { ...OPCIONES_INICIALES, ...(inicial?.opciones || {}) },
  }));
  const [estado, setEstado] = useState(() => ({
    estado: inicial?.estado || 'borrador', progreso: inicial?.progreso || 0, paso: inicial?.paso || null, error: inicial?.error || null,
    video_url: inicial?.video_url || null, narracion_id: inicial?.narracion_id || null, creditos_reales: inicial?.creditos_reales || 0,
  }));
  const [zonas, setZonas] = useState([]);
  const [candidatas, setCandidatas] = useState([]);
  const [cargandoCand, setCargandoCand] = useState(false);
  const [voz, setVoz] = useState(null);
  const [narracion, setNarracion] = useState(null);
  const [ocupado, setOcupado] = useState(null);
  const [criterio, setCriterio] = useState('vendidos');
  const [cantidad, setCantidad] = useState(4);
  const [sucio, setSucio] = useState(!inicial?.id);
  const arrastrando = useRef(null);
  const [grabando, setGrabando] = useState(null);   // 0..1 mientras se graba el MP4
  const corte = useRef(null);

  // El id del proyecto también en una ref: «Generar video» graba la voz (que guarda
  // y crea el proyecto) y luego vuelve a guardar dentro de la MISMA llamada; con
  // p.id del render viejo (null) se creaba un segundo borrador sin voz y la función
  // respondía «Ese video no tiene voz grabada» (13/12, Stryker).
  const idRef = useRef(inicial?.id || null);
  useEffect(() => { if (p.id) idRef.current = p.id; }, [p.id]);
  const cambiar = (parche) => { setP((x) => ({ ...x, ...parche })); setSucio(true); };
  const opcion = (k, v) => cambiar({ opciones: { ...p.opciones, [k]: v } });

  useEffect(() => {
    supabase.from('videos_ia_motos').select('id,marca,modelo,modelo_id,activa,videos_ia_fotos(id,vista,url,ancho,alto,version)')
      .eq('activa', true).order('marca').order('modelo')
      .then(({ data }) => setMotos(data || []));
    supabase.from('videos_ia_voz_config').select('*').maybeSingle().then(({ data }) => setVoz(data || null));
  }, []);

  const moto = motos.find((m) => m.id === p.moto_id) || null;
  const fotos = moto?.videos_ia_fotos || [];
  const foto = fotos.find((f) => f.id === p.foto_id) || null;
  useEffect(() => {
    if (moto && !foto && fotos.length) setP((x) => ({ ...x, foto_id: fotos[0].id }));
  }, [moto, foto, fotos]);

  // Zonas y candidatas de la foto elegida.
  const cargarCandidatas = useCallback(async () => {
    if (!p.foto_id) { setZonas([]); setCandidatas([]); return; }
    setCargandoCand(true);
    const [z, c] = await Promise.all([
      supabase.from('videos_ia_zonas').select('id,nombre,poligonos,punto,color,intensidad,revisar,orden').eq('foto_id', p.foto_id).order('orden'),
      supabase.rpc('videos_ia_candidatos', { p_foto: p.foto_id }),
    ]);
    setCargandoCand(false);
    if (z.error || c.error) { toast({ variant: 'destructive', title: 'No se pudieron leer las piezas', description: (z.error || c.error).message }); return; }
    setZonas(z.data || []);
    setCandidatas(c.data || []);
  }, [p.foto_id, toast]);
  useEffect(() => { cargarCandidatas(); }, [cargarCandidatas]);

  const motivoNo = (c) => {
    if (c.revisar) return 'zona por revisar';
    if (!c.activo) return 'inactivo';
    if (!(Number(c.existencia) > 0)) return 'agotado';
    if (!c.imagen_url) return 'sin foto';
    if (c.no_promocionar) return 'marcado «no promocionar»';
    return null;
  };
  const elegibles = candidatas.filter((c) => !motivoNo(c));

  // Lo que el video tiene, con todo lo que hace falta para la vista previa.
  const escenasVivas = useMemo(() => p.escenas.map((e) => {
    const z = zonas.find((x) => x.id === e.zona_id);
    const c = candidatas.find((x) => x.zona_id === e.zona_id && x.producto_id === e.producto_id);
    return {
      ...e, zona: z, cand: c,
      poligonos: z?.poligonos || [], punto: z?.punto, color: z?.color, intensidad: z?.intensidad,
      foto: c?.imagen_url, precio: c?.precio, codigo: c?.codigo, problema: !z ? 'la zona ya no existe' : c ? motivoNo(c) : 'ya no está vinculado',
    };
  }), [p.escenas, zonas, candidatas]); // eslint-disable-line react-hooks/exhaustive-deps

  const [separando, setSeparando] = useState(null);   // producto_id mientras la IA lo marca
  const meter = (zonaId, productoId, nombre) => {
    setP((x) => ({ ...x, escenas: [...x.escenas, { zona_id: zonaId, producto_id: productoId, nombre }], guion: x.guion ? { ...x.guion, piezas: [...x.guion.piezas, ''] } : null }));
    setSucio(true);
  };
  // El artículo comparte pieza con otro que ya está en el video (p. ej. un guardalodo
  // metido en «Amortiguador trasero»): la IA le marca su propio lugar en la foto,
  // se le crea su pieza, sale de la otra y entra al video.
  const separarYAgregar = async (c) => {
    const nombre = nombrePieza(c.descripcion, [moto?.marca, moto?.modelo]) || String(c.descripcion || '').slice(0, 30);
    if (!window.confirm(`«${c.descripcion}» está dentro de la pieza «${c.zona}», que ya está en el video.\n\n¿Lo separo? La IA le busca su propio lugar en la foto (unos segundos), le crea la pieza «${nombre}» y lo agrego al video. Después puedes corregir la zona en «Mis motocicletas».`)) return;
    setSeparando(c.producto_id);
    try {
      const [marca] = await marcarConIA({ foto, moto, piezas: [{ nombre, pista: c.descripcion, producto_id: c.producto_id }] });
      if (!marca) { toast({ variant: 'destructive', title: `La IA no encontró «${nombre}» en esta foto`, description: 'Márcalo a mano en «Mis motocicletas» (Agregar pieza → Dibujar zona).' }); return; }
      const orden = zonas.reduce((m, z) => Math.max(m, Number(z.orden) || 0), 0) + 1;
      const { data: nueva, error: e1 } = await supabase.from('videos_ia_zonas')
        .insert({ foto_id: foto.id, foto_version: foto.version, nombre, poligonos: marca.poligonos, punto: marca.punto, color: '#ff8314', intensidad: 1, orden }).select('id');
      if (e1) throw e1;
      const zonaNueva = nueva[0].id;
      const { error: e2 } = await supabase.from('videos_ia_zona_productos').insert({ zona_id: zonaNueva, producto_id: c.producto_id }).select('zona_id');
      if (e2) throw e2;
      const { error: e3 } = await supabase.from('videos_ia_zona_productos').delete().eq('zona_id', c.zona_id).eq('producto_id', c.producto_id).select('zona_id');
      if (e3) throw e3;
      await cargarCandidatas();
      meter(zonaNueva, c.producto_id, nombre);
      toast({ title: `«${nombre}» separado y agregado`, description: marca.soloCaja ? `Quedó como un rectángulo (${marca.soloCaja}); ajústalo en «Mis motocicletas».` : 'La IA marcó su lugar; si quedó corrido, corrígelo en «Mis motocicletas».' });
    } catch (e) {
      toast({ variant: 'destructive', title: 'No se pudo separar', description: e.message });
    } finally {
      setSeparando(null);
    }
  };
  const agregar = (c) => {
    if (p.escenas.length >= MAX_ESCENAS) { toast({ title: `Máximo ${MAX_ESCENAS} piezas por video` }); return; }
    if (p.escenas.some((e) => e.zona_id === c.zona_id)) { separarYAgregar(c); return; }
    meter(c.zona_id, c.producto_id, c.zona);
  };
  const quitar = (i) => {
    const escenas = p.escenas.filter((_, k) => k !== i);
    cambiar({ escenas, ajustes: [], guion: p.guion ? { ...p.guion, piezas: p.guion.piezas.filter((_, k) => k !== i) } : null });
  };
  const mover = (de, a) => {
    if (a < 0 || a >= p.escenas.length || de === a) return;
    const escenas = [...p.escenas];
    const [x] = escenas.splice(de, 1);
    escenas.splice(a, 0, x);
    let guion = p.guion;
    if (guion) {
      const piezas = [...guion.piezas];
      const [g] = piezas.splice(de, 1);
      piezas.splice(a, 0, g);
      guion = { ...guion, piezas };
    }
    cambiar({ escenas, guion, ajustes: [] });
  };
  const automatico = () => {
    const elegidas = elegirAutomatico(elegibles, { criterio, cantidad });
    if (!elegidas.length) { toast({ variant: 'destructive', title: 'No hay piezas que se puedan promocionar', description: 'Hacen falta artículos vinculados, con existencia y con foto.' }); return; }
    cambiar({ escenas: elegidas.map((c) => ({ zona_id: c.zona_id, producto_id: c.producto_id, nombre: c.zona })), guion: null, ajustes: [] });
  };
  const generarGuion = () => {
    if (!p.escenas.length) { toast({ title: 'Primero elige las piezas' }); return; }
    cambiar({ guion: guionInicial({ moto: moto ? `${moto.marca} ${moto.modelo}` : '', empresa: empresa?.nombre, escenas: p.escenas }), ajustes: [] });
  };
  const fragmento = (campo, valor, i = null) => {
    const g = { ...(p.guion || { intro: '', piezas: p.escenas.map(() => ''), cierre: '' }) };
    if (i === null) g[campo] = valor;
    else { g.piezas = [...g.piezas]; g.piezas[i] = valor; }
    cambiar({ guion: g });
  };

  // La voz con la que se grabaría ahora y su huella: si coincide con la guardada, no se paga otra vez.
  const vozActual = useMemo(() => {
    const v = { ...VOZ_PREDETERMINADA };
    ['proveedor', 'voz_id', 'voz_nombre', 'modelo', 'stability', 'similarity_boost', 'speed'].forEach((k) => { if (voz?.[k] != null) v[k] = voz[k]; });
    return v;
  }, [voz]);
  const texto = p.guion ? unirGuion(p.guion).texto : '';
  const huella = texto ? huellaNarracion(texto, vozActual) : null;
  const letras = p.guion ? caracteresDe(p.guion) : 0;

  useEffect(() => {
    if (!estado.narracion_id) { setNarracion(null); return; }
    supabase.from('videos_ia_narraciones').select('id,huella,audio_url,alineacion,duracion,creditos').eq('id', estado.narracion_id).maybeSingle()
      .then(({ data }) => setNarracion(data || null));
  }, [estado.narracion_id]);
  const vozVale = narracion && narracion.huella === huella;

  // Pedidos viejos de la cola (antes los armaba un worker): se miran cada 4 s hasta cancelarlos.
  const trabajando = ESTADOS_TRABAJANDO.includes(estado.estado);
  useEffect(() => {
    if (!trabajando || !p.id) return undefined;
    const id = setInterval(async () => {
      const { data } = await supabase.from('videos_ia_proyectos')
        .select('estado,progreso,paso,error,video_url,narracion_id,creditos_reales').eq('id', p.id).maybeSingle();
      if (data) setEstado(data);
    }, 4000);
    return () => clearInterval(id);
  }, [trabajando, p.id]);

  const guardar = async ({ silencioso = false } = {}) => {
    if (!p.moto_id || !p.foto_id) { toast({ variant: 'destructive', title: 'Elige la moto y la foto' }); return null; }
    const fila = {
      titulo: p.titulo || `${moto?.marca || ''} ${moto?.modelo || ''} · ${p.escenas.length} pieza(s)`.trim(),
      moto_id: p.moto_id, foto_id: p.foto_id, formato: p.formato, plantilla: 'repuestos_iluminados',
      escenas: p.escenas.map(({ zona_id, producto_id, nombre }) => ({ zona_id, producto_id, nombre })),
      guion: p.guion, ajustes: p.ajustes, opciones: p.opciones, voz: vozActual, creditos_estimados: vozVale ? 0 : letras,
    };
    const yaId = idRef.current || p.id;
    const r = yaId
      ? await supabase.from('videos_ia_proyectos').update(fila).eq('id', yaId).select('id,estado,video_url,narracion_id')
      : await supabase.from('videos_ia_proyectos').insert(fila).select('id,estado,video_url,narracion_id');
    if (r.error || !r.data?.length) {
      toast({ variant: 'destructive', title: 'No se guardó', description: r.error?.message || 'sin filas (¿se está armando?)' });
      return null;
    }
    const g = r.data[0];
    idRef.current = g.id;
    setP((x) => ({ ...x, id: g.id, titulo: fila.titulo }));
    setEstado((e) => ({ ...e, estado: g.estado, video_url: g.video_url, narracion_id: g.narracion_id }));
    setSucio(false);
    if (!silencioso) toast({ title: 'Borrador guardado' });
    onGuardado?.();
    return g.id;
  };

  const problemas = [
    !p.escenas.length && 'elige al menos una pieza',
    !p.guion && 'genera el guion',
    p.guion && p.guion.piezas.length !== p.escenas.length && 'cada pieza necesita su frase en el guion',
    p.guion && p.guion.piezas.some((x) => !String(x || '').trim()) && 'hay frases de pieza vacías',
    ...escenasVivas.filter((e) => e.problema).map((e) => `${e.nombre}: ${e.problema}`),
  ].filter(Boolean);

  // ── La voz: una sola petición a ElevenLabs, por la función videos-ia ──
  const grabarVoz = async ({ preguntar = true } = {}) => {
    if (problemas.length) { toast({ variant: 'destructive', title: 'Falta algo', description: problemas.join(' · ') }); return null; }
    if (vozVale) return narracion;
    if (preguntar) {
      const quedan = voz?.creditos?.limite != null ? voz.creditos.limite - voz.creditos.usados : null;
      if (!window.confirm(`Grabar la voz gasta unos ${letras} créditos de ElevenLabs${quedan != null ? ` (te quedan ${quedan.toLocaleString()})` : ''}. ¿Seguir?`)) return null;
    }
    setOcupado('narracion');
    try {
      const id = await guardar({ silencioso: true });
      if (!id) return null;
      const r = await llamar({ accion: 'voz', proyecto_id: id });
      setNarracion(r.narracion);
      setEstado((e) => ({ ...e, estado: r.proyecto?.estado || e.estado, narracion_id: r.narracion.id, creditos_reales: r.proyecto?.creditos_reales ?? e.creditos_reales }));
      toast({ title: r.reutilizada ? 'Esa voz ya estaba grabada' : 'Voz grabada', description: r.reutilizada ? 'No se gastaron créditos.' : `Se gastaron ${r.creditos} créditos. Dale play a la vista previa.` });
      return r.narracion;
    } catch (e) {
      toast({ variant: 'destructive', title: 'No se grabó la voz', description: e.message });
      return null;
    } finally {
      setOcupado(null);
    }
  };

  // ── El video: se dibuja y se graba aquí mismo, se sube y se anota ──
  const generarVideo = async () => {
    if (problemas.length) { toast({ variant: 'destructive', title: 'Falta algo', description: problemas.join(' · ') }); return; }
    const noSe = await sinMp4(p.formato);
    if (noSe) { toast({ variant: 'destructive', title: 'No se puede armar aquí', description: noSe }); return; }
    try {
      let nar = vozVale ? narracion : null;
      if (!nar) {
        const quedan = voz?.creditos?.limite != null ? voz.creditos.limite - voz.creditos.usados : null;
        if (!window.confirm(`Todavía no hay voz. Grabarla gasta unos ${letras} créditos de ElevenLabs${quedan != null ? ` (te quedan ${quedan.toLocaleString()})` : ''}. ¿Grabarla y armar el video?`)) return;
        nar = await grabarVoz({ preguntar: false });
        if (!nar) return;
      }
      setOcupado('video');
      const id = await guardar({ silencioso: true });
      if (!id) return;
      setGrabando(0);
      corte.current = new AbortController();
      const { blob, duracion } = await grabarVideo({
        formato: p.formato,
        moto: { marca: moto?.marca, modelo: moto?.modelo, foto: foto.url, ancho: foto.ancho, alto: foto.alto },
        escenas: escenasVivas, guion: p.guion, ajustes: p.ajustes, alineacion: nar.alineacion, audioUrl: nar.audio_url,
        opciones: p.opciones, empresa: { nombre: empresa?.nombre, logo: p.opciones.logo === false ? null : empresa?.logo_url, whatsapp: p.opciones.whatsapp ?? empresa?.telefono, direccion: p.opciones.mostrar_direccion ? (p.opciones.direccion ?? empresa?.direccion ?? '') : '' },
        alAvance: (x) => setGrabando(x), senal: corte.current.signal,
      });
      setGrabando(1);
      const ruta = `videos-ia/${tenantId}/videos/${id}-${p.formato}-${Date.now()}.mp4`;
      const up = await supabase.storage.from('ai-marketing').upload(ruta, blob, { contentType: 'video/mp4', upsert: false });
      if (up.error) throw new Error(`No se pudo subir el MP4: ${up.error.message}`);
      const url = supabase.storage.from('ai-marketing').getPublicUrl(ruta).data.publicUrl;
      const r = await llamar({ accion: 'video', proyecto_id: id, url, duracion });
      setEstado((e) => ({ ...e, estado: r.proyecto.estado, video_url: r.proyecto.video_url, progreso: 100, error: null }));
      setSucio(false);
      onGuardado?.();
      toast({ title: 'Video listo', description: `${(blob.size / 1048576).toFixed(1)} MB · ${duracion.toFixed(1)} s. Revísalo y dale «Mandar a publicar».` });
    } catch (e) {
      toast({ variant: 'destructive', title: 'No salió el video', description: e.message });
    } finally {
      corte.current = null;
      setGrabando(null);
      setOcupado(null);
    }
  };
  const cancelar = async () => {
    const { error } = await supabase.rpc('videos_ia_cancelar', { p_id: p.id });
    if (error) toast({ variant: 'destructive', title: 'No se canceló', description: error.message });
    else setEstado((e) => ({ ...e, estado: 'cancelado' }));
  };

  // Al Paso 3, con la existencia mirada otra vez.
  const mandar = async () => {
    if (!estado.video_url) return;
    if (sucio) { toast({ variant: 'destructive', title: 'Cambiaste algo después de armar el video', description: 'Vuelve a generarlo para que diga lo que ves.' }); return; }
    setOcupado('paso3');
    try {
      if (problemas.length) throw new Error(problemas.join(' · '));
      const agotados = [];
      for (const e of escenasVivas) {
        const { data } = await supabase.rpc('get_stock_actual', { producto_uuid: e.producto_id });
        if (!(Number(data) > 0)) agotados.push(e.nombre);
      }
      if (agotados.length) throw new Error(`Se agotó: ${agotados.join(', ')}. Quítalo y vuelve a generar el video.`);
      const primera = escenasVivas[0]?.cand;
      const { data: prod } = await supabase.from('productos').select('id,codigo,descripcion,precio,imagen_url').eq('id', primera.producto_id).maybeSingle();
      const { data: stock } = await supabase.rpc('get_stock_actual', { producto_uuid: primera.producto_id });
      const motoTxt = `${moto?.marca || ''} ${moto?.modelo || ''}`.trim();
      const txt = textoParaRedes({
        moto: motoTxt, empresa: empresa?.nombre, escenas: escenasVivas, whatsapp: p.opciones.whatsapp ?? empresa?.telefono,
        direccion: p.opciones.mostrar_direccion ? (p.opciones.direccion ?? empresa?.direccion ?? '') : '', conPrecio: p.opciones.precios,
      });
      onMandarAPublicar({
        producto: { ...prod, existencia: Number(stock || 0) },
        titulo: `${motoTxt}: ${escenasVivas.map((e) => e.nombre).join(', ')}`.slice(0, 120),
        sinDescuento: true,
        media: { imagen_feed: '', imagen_historia: '', video: estado.video_url },
        textos: { facebook: txt, instagram: txt, tiktok: txt, youtube: txt },
      });
      await supabase.rpc('videos_ia_enviado_paso3', { p_id: p.id });
      onGuardado?.();
    } catch (e) {
      toast({ variant: 'destructive', title: 'No se mandó', description: e.message });
    } finally {
      setOcupado(null);
    }
  };

  const E = ESTADOS_VIDEO[estado.estado] || ESTADOS_VIDEO.borrador;
  const seccion = 'rounded-xl border bg-white p-3 shadow-sm';
  const titulo = (n, t) => <div className="mb-2 flex items-center gap-2 text-sm font-bold text-slate-800"><span className="flex h-5 w-5 items-center justify-center rounded-full bg-violet-600 text-[11px] text-white">{n}</span>{t}</div>;

  return (
    <div className="grid gap-3 xl:grid-cols-[1fr_380px]">
      <div className="space-y-3">
        {/* 1 · Moto */}
        <div className={seccion}>
          {titulo(1, 'La moto')}
          <div className="grid gap-2 sm:grid-cols-4">
            <label className="text-xs sm:col-span-2">Moto
              <select className="h-8 w-full rounded border px-2 text-sm" value={p.moto_id} onChange={(e) => cambiar({ moto_id: e.target.value, foto_id: '', escenas: [], guion: null, ajustes: [] })}>
                <option value="">— elige —</option>
                {motos.map((m) => <option key={m.id} value={m.id}>{m.marca} {m.modelo}</option>)}
              </select>
            </label>
            <label className="text-xs">Vista
              <select className="h-8 w-full rounded border px-2 text-sm" value={p.foto_id} onChange={(e) => cambiar({ foto_id: e.target.value, escenas: [], guion: null, ajustes: [] })} disabled={!fotos.length}>
                {fotos.map((f) => <option key={f.id} value={f.id}>{VISTAS[f.vista] || f.vista}</option>)}
              </select>
            </label>
            <label className="text-xs">Formato
              <select className="h-8 w-full rounded border px-2 text-sm" value={p.formato} onChange={(e) => cambiar({ formato: e.target.value })}>
                {Object.entries(FORMATOS).map(([k, f]) => <option key={k} value={k}>{f.nombre}</option>)}
              </select>
            </label>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">Plantilla: <b>Repuestos iluminados</b> · Empresa: {empresa?.nombre || '—'}</div>
          {!motos.length && <p className="mt-1 text-xs text-amber-700">No hay motos activas: créalas en «Mis motocicletas».</p>}
        </div>

        {/* 2 · Piezas */}
        <div className={seccion}>
          {titulo(2, 'Las piezas')}
          <div className="mb-2 flex flex-wrap items-end gap-2 rounded-lg bg-slate-50 p-2">
            <label className="text-xs">Elegir solo por
              <select className="h-7 rounded border px-1 text-xs" value={criterio} onChange={(e) => setCriterio(e.target.value)}>
                {Object.entries(CRITERIOS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
              </select>
            </label>
            <label className="text-xs">Cantidad
              <input type="number" min="1" max={MAX_ESCENAS} className="h-7 w-14 rounded border px-1 text-xs" value={cantidad} onChange={(e) => setCantidad(Math.max(1, Math.min(MAX_ESCENAS, Number(e.target.value) || 1)))} />
            </label>
            <Button size="sm" variant="outline" className="h-7 text-xs" onClick={automatico} disabled={!elegibles.length}><Wand2 className="mr-1 h-3.5 w-3.5 text-violet-600" />Elegir automático</Button>
            <span className="text-[11px] text-slate-500">{elegibles.length} de {candidatas.length} se pueden promocionar (con existencia, foto y zona al día)</span>
          </div>
          {/* Las elegidas, en orden */}
          {p.escenas.length > 0 && (
            <div className="mb-2 space-y-1">
              {escenasVivas.map((e, i) => (
                <div key={`${e.zona_id}-${e.producto_id}`} draggable
                  onDragStart={() => { arrastrando.current = i; }}
                  onDragOver={(ev) => ev.preventDefault()}
                  onDrop={() => { mover(arrastrando.current, i); arrastrando.current = null; }}
                  className={`flex items-center gap-2 rounded-lg border p-1.5 text-xs ${e.problema ? 'border-red-300 bg-red-50' : 'bg-white'}`}>
                  <GripVertical className="h-4 w-4 cursor-grab text-slate-400" />
                  <span className="w-4 font-bold text-orange-600">{i + 1}</span>
                  {e.foto ? <img src={e.foto} alt="" className="h-9 w-9 rounded object-contain" /> : <div className="h-9 w-9 rounded bg-slate-100" />}
                  <div className="min-w-0 flex-1">
                    <input className="w-full rounded border border-transparent px-1 font-semibold hover:border-slate-200" value={e.nombre}
                      onChange={(ev) => { const escenas = [...p.escenas]; escenas[i] = { ...escenas[i], nombre: ev.target.value }; cambiar({ escenas }); }}
                      title="Así sale escrito en el video" />
                    <div className="truncate px-1 text-[11px] text-slate-500">
                      {e.cand ? `${e.cand.codigo} · ${e.cand.descripcion} · ${rd(e.cand.precio)} · exist. ${e.cand.existencia}` : ''}
                      {e.problema && <b className="text-red-600"> · {e.problema}</b>}
                    </div>
                  </div>
                  <button type="button" className="text-slate-400 hover:text-slate-700" onClick={() => mover(i, i - 1)} title="Subir"><ArrowUp className="h-3.5 w-3.5" /></button>
                  <button type="button" className="text-slate-400 hover:text-slate-700" onClick={() => mover(i, i + 1)} title="Bajar"><ArrowDown className="h-3.5 w-3.5" /></button>
                  <button type="button" className="text-slate-400 hover:text-red-600" onClick={() => quitar(i)} title="Quitar"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              ))}
            </div>
          )}
          {/* Las candidatas */}
          {cargandoCand ? <div className="flex items-center gap-2 text-xs text-slate-500"><Loader2 className="h-3.5 w-3.5 animate-spin" />Mirando el inventario…</div> : (
            <div className="max-h-64 overflow-y-auto rounded border">
              <table className="w-full text-[11px]">
                <thead className="sticky top-0 bg-slate-50 text-left text-slate-500">
                  <tr><th className="p-1">Pieza</th><th className="p-1">Artículo</th><th className="p-1 text-right">Precio</th><th className="p-1 text-right">Exist.</th><th className="p-1 text-right">Vend. 30d</th><th className="p-1" /></tr>
                </thead>
                <tbody>
                  {candidatas.map((c) => {
                    const no = motivoNo(c);
                    const ya = p.escenas.some((e) => e.zona_id === c.zona_id && e.producto_id === c.producto_id);
                    return (
                      <tr key={`${c.zona_id}-${c.producto_id}`} className={`border-t ${no ? 'text-slate-400' : ''}`}>
                        <td className="p-1 font-semibold">{c.zona}</td>
                        <td className="p-1">{c.codigo} · {c.descripcion}{c.compatible && <span className="ml-1 rounded bg-emerald-100 px-1 text-emerald-700">compatible</span>}</td>
                        <td className="p-1 text-right">{rd(c.precio)}</td>
                        <td className={`p-1 text-right ${Number(c.existencia) > 0 ? '' : 'font-semibold text-red-600'}`}>{Number(c.existencia)}</td>
                        <td className="p-1 text-right">{Number(c.vendidos_30d)}</td>
                        <td className="p-1 text-right">
                          {no ? <span className="text-[10px]">{no}</span> : (
                            <Button size="sm" variant="outline" className="h-5 px-1.5 text-[10px]" disabled={ya || !!separando} onClick={() => agregar(c)}>{ya ? 'en el video' : separando === c.producto_id ? <><Loader2 className="mr-1 h-3 w-3 animate-spin" />La IA lo busca…</> : 'Agregar'}</Button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {!candidatas.length && <tr><td colSpan={6} className="p-2 text-center text-slate-400">{p.foto_id ? 'Esta foto no tiene artículos vinculados: vincúlalos en «Mis motocicletas».' : 'Elige una moto.'}</td></tr>}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* 3 · Lo que se muestra */}
        <div className={seccion}>
          {titulo(3, 'Lo que se muestra')}
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
            {[['precios', 'Precios'], ['codigos', 'Códigos'], ['subtitulos', 'Subtítulos'], ['musica', 'Música de fondo'], ['efectos', 'Efectos de sonido'], ['logo', 'Logo']].map(([k, t]) => (
              <label key={k} className="flex items-center gap-1"><input type="checkbox" checked={!!p.opciones[k]} onChange={(e) => opcion(k, e.target.checked)} />{t}</label>
            ))}
          </div>
          <div className="mt-2 grid gap-2 sm:grid-cols-3">
            <label className="text-xs">WhatsApp en el cierre<input className="h-7 w-full rounded border px-2 text-xs" value={p.opciones.whatsapp ?? empresa?.telefono ?? ''} onChange={(e) => opcion('whatsapp', e.target.value)} placeholder="vacío = no sale" /></label>
            <label className="text-xs">
              <span className="flex items-center gap-1"><input type="checkbox" checked={!!p.opciones.mostrar_direccion} onChange={(e) => opcion('mostrar_direccion', e.target.checked)} />Dirección</span>
              {/* Ya viene escrita la de la empresa: solo se toca para cambiarla. */}
              <input className="h-7 w-full rounded border px-2 text-xs disabled:bg-slate-50 disabled:text-slate-400" value={p.opciones.direccion ?? empresa?.direccion ?? ''} onChange={(e) => opcion('direccion', e.target.value)} placeholder="escribe la dirección" disabled={!p.opciones.mostrar_direccion} />
            </label>
            <label className="text-xs">
              <span className="flex items-center gap-1"><input type="checkbox" checked={p.opciones.mostrar_cta !== false} onChange={(e) => opcion('mostrar_cta', e.target.checked)} />Llamada a la acción (2 renglones)</span>
              {/* Ya viene escrita: solo se toca para cambiarla. Sin marcar, el cierre lleva solo el nombre de la empresa. */}
              <textarea rows={2} className="w-full rounded border px-2 text-xs disabled:bg-slate-50 disabled:text-slate-400" value={p.opciones.cta ?? CTA_PREDETERMINADA} onChange={(e) => opcion('cta', e.target.value)} placeholder="2 renglones" disabled={p.opciones.mostrar_cta === false} />
            </label>
          </div>
        </div>

        {/* 4 · Guion */}
        <div className={seccion}>
          {titulo(4, 'El guion')}
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" className="h-7 text-xs" onClick={generarGuion} disabled={!p.escenas.length}><Sparkles className="mr-1 h-3.5 w-3.5 text-violet-600" />{p.guion ? 'Volver a generar' : 'Generar guion'}</Button>
            {p.guion && <span className="text-[11px] text-slate-500">{letras} letras · {vozVale ? <b className="text-emerald-700">voz ya grabada: 0 créditos</b> : <>~{letras} créditos de ElevenLabs al grabar</>}
              {voz?.creditos?.limite != null && <> · quedan {(voz.creditos.limite - voz.creditos.usados).toLocaleString()}</>}</span>}
          </div>
          {p.guion ? (
            <div className="space-y-1.5 text-xs">
              <label className="block">Entrada<textarea rows={2} className="w-full rounded border px-2 py-1" value={p.guion.intro} onChange={(e) => fragmento('intro', e.target.value)} /></label>
              {p.escenas.map((e, i) => (
                <label key={i} className="flex items-center gap-2">
                  <span className="w-28 shrink-0 truncate font-semibold text-orange-600" title={e.nombre}>{i + 1}. {e.nombre}</span>
                  <input className="h-7 flex-1 rounded border px-2" value={p.guion.piezas[i] || ''} onChange={(ev) => fragmento('piezas', ev.target.value, i)} />
                </label>
              ))}
              <label className="block">Cierre<textarea rows={2} className="w-full rounded border px-2 py-1" value={p.guion.cierre} onChange={(e) => fragmento('cierre', e.target.value)} /></label>
              <p className="rounded bg-slate-50 p-2 text-[11px] text-slate-600"><b>Lo que dirá la voz:</b> {texto}</p>
              <p className="text-[11px] text-slate-500">Cada frase está atada a su pieza: la pieza se ilumina cuando la voz llega a SU frase (no se buscan palabras). Escribe los números como se dicen («doscientos»).</p>
            </div>
          ) : <p className="text-xs text-slate-500">Elige las piezas y pulsa «Generar guion»; después lo corriges a tu gusto.</p>}
        </div>
      </div>

      {/* Columna derecha: vista previa y acciones */}
      <div className="space-y-3">
        <div className={`${seccion} xl:sticky xl:top-14`}>
          <div className="mb-2 flex items-center gap-2">
            <Clapperboard className="h-4 w-4 text-violet-600" />
            <span className="text-sm font-bold text-slate-800">Vista previa</span>
            <span className={`ml-auto rounded-full px-2 py-0.5 text-[10px] font-bold ${E.cls}`}>{E.txt}</span>
          </div>
          {foto && p.guion && p.escenas.length ? (
            <VistaPrevia formato={p.formato}
              moto={{ marca: moto?.marca, modelo: moto?.modelo, foto: foto.url, ancho: foto.ancho, alto: foto.alto }}
              escenas={escenasVivas} guion={p.guion} ajustes={p.ajustes} onAjustes={(a) => cambiar({ ajustes: a })}
              alineacion={vozVale ? narracion.alineacion : null} audioUrl={vozVale ? narracion.audio_url : null}
              opciones={p.opciones} empresa={{ nombre: empresa?.nombre, logo: p.opciones.logo === false ? null : empresa?.logo_url, whatsapp: p.opciones.whatsapp ?? empresa?.telefono, direccion: p.opciones.mostrar_direccion ? (p.opciones.direccion ?? empresa?.direccion ?? '') : '' }} />
          ) : <p className="py-8 text-center text-xs text-slate-400">Elige moto, piezas y guion para verla.</p>}

          {trabajando && (
            <div className="mt-2 space-y-1">
              <div className="flex items-center gap-2 text-xs text-slate-600"><Loader2 className="h-3.5 w-3.5 animate-spin" />{estado.paso || E.txt} · {estado.progreso}%</div>
              <div className="h-2 rounded bg-slate-100"><div className="h-2 rounded bg-violet-600 transition-all" style={{ width: `${estado.progreso}%` }} /></div>
              <p className="text-[11px] text-slate-500">Pedido viejo de la cola: cancélalo y vuelve a generarlo (ahora se arma aquí mismo).</p>
            </div>
          )}
          {grabando != null && (
            <div className="mt-2 space-y-1">
              <div className="flex items-center gap-2 text-xs text-slate-600"><Loader2 className="h-3.5 w-3.5 animate-spin" />{grabando < 1 ? `Armando el video · ${Math.round(grabando * 100)}%` : 'Subiendo el MP4…'}</div>
              <div className="h-2 rounded bg-slate-100"><div className="h-2 rounded bg-violet-600 transition-all" style={{ width: `${Math.round(grabando * 100)}%` }} /></div>
              <p className="text-[11px] text-slate-500">Se arma en este navegador, cuadro por cuadro: no cierres la pestaña hasta que termine.</p>
            </div>
          )}
          {estado.estado === 'error' && <p className="mt-2 rounded bg-red-50 p-2 text-xs text-red-700">No salió: {estado.error}</p>}
          {problemas.length > 0 && p.escenas.length > 0 && <p className="mt-2 text-[11px] text-amber-700">Falta: {problemas.join(' · ')}</p>}

          <div className="mt-3 grid grid-cols-2 gap-1.5">
            <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => guardar()} disabled={trabajando || !!ocupado}><Save className="mr-1 h-3.5 w-3.5" />Guardar borrador</Button>
            <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => grabarVoz()} disabled={trabajando || !!ocupado || !p.guion || vozVale}
              title={vozVale ? 'Ya está grabada: dale play arriba' : 'Graba la voz completa en una sola petición'}>
              {ocupado === 'narracion' ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Mic className="mr-1 h-3.5 w-3.5" />}{vozVale ? 'Voz grabada ✓' : 'Grabar la voz'}
            </Button>
            <Button size="sm" className="col-span-2 h-9 text-xs" onClick={generarVideo} disabled={trabajando || !!ocupado || !p.guion}>
              {ocupado === 'video' ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Clapperboard className="mr-1 h-3.5 w-3.5" />}Generar video
            </Button>
            {trabajando && <Button size="sm" variant="ghost" className="col-span-2 h-7 text-xs text-red-600" onClick={cancelar}><Ban className="mr-1 h-3.5 w-3.5" />Cancelar</Button>}
            {grabando != null && grabando < 1 && <Button size="sm" variant="ghost" className="col-span-2 h-7 text-xs text-red-600" onClick={() => corte.current?.abort()}><Ban className="mr-1 h-3.5 w-3.5" />Cancelar</Button>}
          </div>

          {estado.video_url && (
            <div className="mt-3 space-y-2 rounded-lg border border-emerald-200 bg-emerald-50 p-2">
              <video src={estado.video_url} controls preload="metadata" className="mx-auto max-h-80 rounded" />
              {sucio && <p className="text-[11px] text-amber-700">Cambiaste algo después de armarlo: este video es el anterior.</p>}
              <div className="grid grid-cols-2 gap-1.5">
                <a href={estado.video_url} download target="_blank" rel="noreferrer" className="inline-flex h-8 items-center justify-center rounded-md border bg-white text-xs font-medium hover:bg-slate-50">
                  <Download className="mr-1 h-3.5 w-3.5" />Descargar MP4
                </a>
                <Button size="sm" className="h-8 bg-emerald-600 text-xs hover:bg-emerald-700" onClick={mandar} disabled={!!ocupado || trabajando}>
                  {ocupado === 'paso3' ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Send className="mr-1 h-3.5 w-3.5" />}Mandar a publicar
                </Button>
              </div>
              <p className="text-[11px] text-emerald-800">«Mandar a publicar» lo pone en el Paso 3 de siempre: ahí lo apruebas, lo programas en el calendario o lo publicas. Antes se vuelve a mirar la existencia.</p>
            </div>
          )}
          {estado.creditos_reales > 0 && <p className="mt-1 text-[11px] text-slate-500">Gastado en voz: {estado.creditos_reales} créditos.</p>}
        </div>
      </div>
    </div>
  );
}
