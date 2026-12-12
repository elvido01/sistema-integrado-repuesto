// =====================================================================
// Videos IA (12/12/2026) — la pestaña de Equipo IA
// ---------------------------------------------------------------------
// Crear video · Mis motocicletas · Plantillas · Historial · Voces.
// Independiente, como «Arte gratis con plantilla»: no depende de Hermes ni
// de ninguna PC. Los datos reales salen de la base (videos_ia_candidatos:
// existencia, precio, foto, compatibilidad), la voz de la función videos-ia
// (ElevenLabs, llave en los secretos de Supabase) y el MP4 se graba en el
// navegador (grabar.js). Se publica por el Paso 3 de siempre (onMandarAPublicar).
// Durante pruebas nada se publica solo: el video espera en el Paso 3.
// =====================================================================
import React, { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { useToast } from '@/components/ui/use-toast';
import { Button } from '@/components/ui/button';
import {
  Bike, Clapperboard, Copy, Download, History, LayoutTemplate, Loader2, Mic2, Pencil, Play, RefreshCw, Send, Volume2,
} from 'lucide-react';
import { ESTADOS_VIDEO, ESTADOS_TRABAJANDO, VOZ_PREDETERMINADA } from '@/lib/videosIA';
import { CrearVideo } from './CrearVideo';
import { MotosIA } from './MotosIA';

const SECCIONES = [
  { id: 'crear', nombre: 'Crear video', icono: Clapperboard },
  { id: 'motos', nombre: 'Mis motocicletas', icono: Bike },
  { id: 'plantillas', nombre: 'Plantillas', icono: LayoutTemplate },
  { id: 'historial', nombre: 'Historial', icono: History },
  { id: 'voces', nombre: 'Voces', icono: Mic2 },
];
const PUBLICACION = {
  published: { txt: 'Publicado', cls: 'bg-emerald-600 text-white' },
  partially_published: { txt: 'Publicado en parte', cls: 'bg-emerald-100 text-emerald-700' },
  failed: { txt: 'Falló al publicar', cls: 'bg-red-100 text-red-700' },
  draft: { txt: 'En el Paso 3', cls: 'bg-fuchsia-100 text-fuchsia-700' },
};

// ── Historial ────────────────────────────────────────────────────────
function Historial({ onEditar, onDuplicar, onMandar }) {
  const { toast } = useToast();
  const [lista, setLista] = useState([]);
  const [cargando, setCargando] = useState(true);
  const cargar = useCallback(async () => {
    setCargando(true);
    const { data, error } = await supabase.rpc('videos_ia_lista', { p_limite: 60 });
    setCargando(false);
    if (error) { toast({ variant: 'destructive', title: 'No se pudo leer el historial', description: error.message }); return; }
    setLista(Array.isArray(data) ? data : []);
  }, [toast]);
  useEffect(() => { cargar(); }, [cargar]);
  const enCola = lista.some((v) => ESTADOS_TRABAJANDO.includes(v.estado));
  useEffect(() => {
    if (!enCola) return undefined;
    const t = setInterval(cargar, 6000);
    return () => clearInterval(t);
  }, [enCola, cargar]);

  if (cargando && !lista.length) return <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />Cargando…</div>;
  if (!lista.length) return <p className="rounded-xl border border-dashed bg-white p-6 text-center text-sm text-slate-500">Todavía no hay videos.</p>;
  return (
    <div className="space-y-2">
      <div className="flex justify-end"><Button size="sm" variant="ghost" className="h-7 px-2" onClick={cargar}><RefreshCw className="h-3.5 w-3.5" /></Button></div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {lista.map((v) => {
          const E = v.publicacion ? PUBLICACION[v.publicacion] : (ESTADOS_VIDEO[v.estado] || ESTADOS_VIDEO.borrador);
          return (
            <div key={v.id} className="rounded-xl border bg-white p-2 shadow-sm">
              {v.video_url
                ? <video src={v.video_url} controls preload="metadata" className="h-56 w-full rounded bg-slate-900 object-contain" />
                : <div className="flex h-56 items-center justify-center rounded bg-slate-100 text-xs text-slate-400">{ESTADOS_TRABAJANDO.includes(v.estado) ? <><Loader2 className="mr-1 h-4 w-4 animate-spin" />{v.paso || 'en cola'} · {v.progreso}%</> : 'sin video todavía'}</div>}
              <div className="mt-2 flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-bold text-slate-800">{v.moto || v.titulo}</div>
                  <div className="truncate text-[11px] text-slate-500">{(v.escenas || []).map((e) => e.nombre).join(' · ')}</div>
                </div>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${E?.cls}`}>{E?.txt}</span>
              </div>
              <div className="mt-1 grid grid-cols-2 gap-x-2 text-[10px] text-slate-500">
                <span>{new Date(v.created_at).toLocaleString('es-DO', { dateStyle: 'short', timeStyle: 'short' })}</span>
                <span className="text-right">{v.duracion ? `${Number(v.duracion).toFixed(0)} s` : '—'} · {v.formato}</span>
                <span className="truncate">{v.voz?.voz_nombre || '—'}</span>
                <span className="text-right">{v.creditos_reales || 0} créditos</span>
                <span className="col-span-2 truncate">{v.creador || ''}</span>
              </div>
              {v.estado === 'error' && <p className="mt-1 text-[11px] text-red-600">{v.error}</p>}
              <div className="mt-2 flex flex-wrap gap-1">
                <Button size="sm" variant="outline" className="h-6 px-2 text-[10px]" onClick={() => onEditar(v)}><Pencil className="mr-1 h-3 w-3" />Editar</Button>
                <Button size="sm" variant="outline" className="h-6 px-2 text-[10px]" onClick={() => onDuplicar(v)}><Copy className="mr-1 h-3 w-3" />Duplicar</Button>
                {v.video_url && (
                  <>
                    <a href={v.video_url} download target="_blank" rel="noreferrer" className="inline-flex h-6 items-center rounded-md border px-2 text-[10px] hover:bg-slate-50"><Download className="mr-1 h-3 w-3" />MP4</a>
                    <Button size="sm" variant="outline" className="h-6 px-2 text-[10px]" onClick={() => onMandar(v)}><Send className="mr-1 h-3 w-3 text-emerald-600" />Publicar</Button>
                  </>
                )}
                {v.audio_url && <Button size="sm" variant="ghost" className="h-6 px-2 text-[10px]" onClick={() => new Audio(v.audio_url).play()}><Volume2 className="mr-1 h-3 w-3" />Voz</Button>}
              </div>
            </div>
          );
        })}
      </div>
      <p className="text-[11px] text-slate-500">«Regenerar» o «Cambiar narración»: abre con Editar, cambia lo que quieras y pulsa Generar video. Si el texto y la voz no cambian, la voz se reutiliza (0 créditos).</p>
    </div>
  );
}

// ── Voces ────────────────────────────────────────────────────────────
function Voces() {
  const { toast } = useToast();
  const [cfg, setCfg] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [trayendo, setTrayendo] = useState(false);
  const cargar = useCallback(async () => {
    const { data } = await supabase.from('videos_ia_voz_config').select('*').maybeSingle();
    setCfg(data || { ...VOZ_PREDETERMINADA, nuevo: true });
    setCargando(false);
    return data;
  }, []);
  useEffect(() => { cargar(); }, [cargar]);
  // Solo lectura en ElevenLabs: no gasta créditos.
  const pedirVoces = async () => {
    setTrayendo(true);
    try {
      const { data, error } = await supabase.functions.invoke('videos-ia', { body: { accion: 'voces' } });
      let motivo = error?.message || data?.error;
      if (error) { try { motivo = (await error.context.json())?.error || motivo; } catch { /* sin cuerpo */ } }
      if (motivo) throw new Error(motivo);
      await cargar();
      toast({ title: `${data.voces.length} voces traídas` });
    } catch (e) {
      toast({ variant: 'destructive', title: 'No se pudieron traer las voces', description: e.message });
    } finally {
      setTrayendo(false);
    }
  };
  const guardar = async () => {
    setGuardando(true);
    const fila = {
      proveedor: cfg.proveedor, voz_id: cfg.voz_id, voz_nombre: cfg.voz_nombre, modelo: cfg.modelo,
      stability: Number(cfg.stability), similarity_boost: Number(cfg.similarity_boost), speed: Number(cfg.speed),
    };
    const r = cfg.nuevo
      ? await supabase.from('videos_ia_voz_config').insert(fila).select('*')
      : await supabase.from('videos_ia_voz_config').update(fila).eq('tenant_id', cfg.tenant_id).select('*');
    setGuardando(false);
    if (r.error || !r.data?.length) { toast({ variant: 'destructive', title: 'No se guardó', description: r.error?.message || 'sin filas' }); return; }
    setCfg(r.data[0]);
    toast({ title: 'Voz guardada', description: 'Es la voz de esta empresa para los videos nuevos.' });
  };
  if (cargando) return <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />Cargando…</div>;
  const voces = Array.isArray(cfg.voces) ? cfg.voces : [];
  const cr = cfg.creditos || null;
  const deslizador = (k, t, min, max, paso) => (
    <label className="text-xs">{t}: <b>{Number(cfg[k]).toFixed(2)}</b>
      <input type="range" min={min} max={max} step={paso} value={cfg[k]} onChange={(e) => setCfg({ ...cfg, [k]: Number(e.target.value) })} className="w-full" />
    </label>
  );
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <div className="space-y-3 rounded-xl border bg-white p-3 shadow-sm">
        <div className="text-sm font-bold text-slate-800">La voz de la empresa</div>
        <label className="text-xs">Proveedor
          <select className="h-8 w-full rounded border px-2 text-sm" value={cfg.proveedor} onChange={(e) => setCfg({ ...cfg, proveedor: e.target.value })}>
            <option value="elevenlabs">ElevenLabs (con marcas de tiempo: sincronía exacta)</option>
          </select>
        </label>
        {cfg.proveedor === 'elevenlabs' && (
          <>
            <div className="rounded-lg bg-slate-50 p-2 text-xs">
              <div><b>{cfg.voz_nombre}</b></div>
              <div className="text-slate-500">{cfg.voz_id} · {cfg.modelo}</div>
            </div>
            {deslizador('stability', 'Estabilidad', 0, 1, 0.01)}
            {deslizador('similarity_boost', 'Similitud', 0, 1, 0.01)}
            {deslizador('speed', 'Velocidad', 0.7, 1.2, 0.01)}
          </>
        )}
        <div className="flex gap-2">
          <Button size="sm" className="h-8 text-xs" onClick={guardar} disabled={guardando}>{guardando && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}Guardar como voz de la empresa</Button>
          <Button size="sm" variant="ghost" className="h-8 text-xs" onClick={() => setCfg({ ...cfg, ...VOZ_PREDETERMINADA })}>La del prototipo</Button>
        </div>
        <p className="text-[11px] text-slate-500">
          La llave de ElevenLabs vive en los secretos del servidor (Supabase) y nunca pasa por el navegador.
          Un video de 4 piezas gasta ~220 créditos (1 por letra) la primera vez; con el mismo texto y la misma voz se reutiliza gratis.
        </p>
      </div>
      <div className="space-y-2 rounded-xl border bg-white p-3 shadow-sm">
        <div className="flex items-center gap-2">
          <div className="text-sm font-bold text-slate-800">Voces de la cuenta</div>
          <Button size="sm" variant="outline" className="ml-auto h-7 text-xs" onClick={pedirVoces} disabled={trayendo || cfg.nuevo}
            title={cfg.nuevo ? 'Guarda primero la voz de la empresa' : ''}>
            {trayendo ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="mr-1 h-3.5 w-3.5" />}Traer voces y créditos
          </Button>
        </div>
        {cr && !cr.error && cr.limite != null && (
          <div className="rounded-lg bg-violet-50 p-2 text-xs">
            Créditos: <b>{(cr.limite - cr.usados).toLocaleString()}</b> de {cr.limite.toLocaleString()} libres · plan {cr.plan}
            {cr.renueva && <> · renueva {new Date(cr.renueva).toLocaleDateString('es-DO')}</>}
            <div className="mt-1 h-1.5 rounded bg-violet-100"><div className="h-1.5 rounded bg-violet-600" style={{ width: `${Math.min(100, (cr.usados / cr.limite) * 100)}%` }} /></div>
          </div>
        )}
        {cr?.error && <p className="text-xs text-red-600">{cr.error}</p>}
        {cfg.voces_at && <p className="text-[10px] text-slate-400">Traídas {new Date(cfg.voces_at).toLocaleString('es-DO')}</p>}
        <div className="max-h-96 space-y-1 overflow-y-auto">
          {voces.map((v) => (
            <div key={v.voice_id} className={`flex items-center gap-2 rounded border p-1.5 text-[11px] ${v.voice_id === cfg.voz_id ? 'border-violet-400 bg-violet-50' : ''}`}>
              <div className="min-w-0 flex-1"><div className="truncate font-semibold">{v.nombre}</div><div className="text-slate-500">{[v.genero, v.acento, v.idioma, v.categoria].filter(Boolean).join(' · ')}</div></div>
              {v.muestra && <Button size="sm" variant="ghost" className="h-6 px-1.5" title="Escuchar la muestra (gratis)" onClick={() => new Audio(v.muestra).play()}><Play className="h-3 w-3" /></Button>}
              <Button size="sm" variant={v.voice_id === cfg.voz_id ? 'default' : 'outline'} className="h-6 px-2 text-[10px]"
                onClick={() => setCfg({ ...cfg, proveedor: 'elevenlabs', voz_id: v.voice_id, voz_nombre: v.nombre })}>
                {v.voice_id === cfg.voz_id ? 'elegida' : 'Elegir'}
              </Button>
            </div>
          ))}
          {!voces.length && <p className="text-xs text-slate-400">Pulsa «Traer voces y créditos» (no gasta créditos).</p>}
        </div>
      </div>
    </div>
  );
}

// ── Plantillas ───────────────────────────────────────────────────────
function Plantillas() {
  const [lista, setLista] = useState([]);
  useEffect(() => { supabase.from('videos_ia_plantillas').select('*').eq('activa', true).order('nombre').then(({ data }) => setLista(data || [])); }, []);
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {lista.map((t) => (
        <div key={t.clave} className="rounded-xl border bg-white p-3 shadow-sm">
          <img src="/videos-ia/plantilla-repuestos-iluminados.jpg" alt="" className="w-full rounded border" />
          <div className="mt-2 text-sm font-bold text-slate-800">{t.nombre}</div>
          <p className="text-xs text-slate-600">{t.descripcion}</p>
          <p className="mt-1 text-[11px] text-slate-500">Formatos: vertical 1080×1920, cuadrado 1080×1080, horizontal 1920×1080 · de 1 a {t.config?.max_piezas || 8} piezas · MP4 H.264 + AAC.</p>
        </div>
      ))}
      {!lista.length && <p className="text-sm text-slate-500">Sin plantillas (¿falta correr sql/videos_ia.sql?).</p>}
    </div>
  );
}

// ── La pestaña ───────────────────────────────────────────────────────
export function VideosIA({ onMandarAPublicar }) {
  const { toast } = useToast();
  const [seccion, setSeccion] = useState('crear');
  const [proyecto, setProyecto] = useState({ datos: null, en: Date.now() });
  const [listo, setListo] = useState(null);      // null = mirando; false = falta el SQL

  useEffect(() => {
    supabase.from('videos_ia_plantillas').select('clave').order('clave').limit(1)
      .then(({ error }) => setListo(!error));
  }, []);

  const abrir = (datos) => { setProyecto({ datos, en: Date.now() }); setSeccion('crear'); };
  const mandarDesdeHistorial = (v) => {
    // Desde el historial se abre el proyecto: ahí se vuelve a mirar la existencia antes del Paso 3.
    abrir(v);
    toast({ title: 'Abierto en «Crear video»', description: 'Pulsa «Mandar a publicar»: antes se vuelve a mirar la existencia.' });
  };

  if (listo === false) {
    return (
      <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-800">
        Videos IA todavía no está instalado en la base (falta aplicar <code>sql/videos_ia.sql</code>).
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1 rounded-lg bg-white p-1 shadow-sm">
        {SECCIONES.map((s) => (
          <button key={s.id} type="button" onClick={() => setSeccion(s.id)}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${seccion === s.id ? 'bg-violet-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>
            <s.icono className="h-3.5 w-3.5" />{s.nombre}
          </button>
        ))}
        {seccion === 'crear' && proyecto.datos && (
          <Button size="sm" variant="ghost" className="ml-auto h-7 text-xs" onClick={() => abrir(null)}>+ Video nuevo</Button>
        )}
      </div>
      {seccion === 'crear' && (
        <CrearVideo key={proyecto.en} proyecto={proyecto.datos} onMandarAPublicar={onMandarAPublicar} />
      )}
      {seccion === 'motos' && <MotosIA />}
      {seccion === 'plantillas' && <Plantillas />}
      {seccion === 'historial' && (
        <Historial
          onEditar={abrir}
          onDuplicar={(v) => abrir({ ...v, id: null, estado: 'borrador', video_url: null, progreso: 0, error: null, titulo: `${v.titulo || ''} (copia)` })}
          onMandar={mandarDesdeHistorial}
        />
      )}
      {seccion === 'voces' && <Voces />}
    </div>
  );
}
