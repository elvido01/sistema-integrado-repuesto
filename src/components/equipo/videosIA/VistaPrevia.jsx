// =====================================================================
// Videos IA — vista previa en el navegador (12/12/2026)
// ---------------------------------------------------------------------
// Dibuja en un canvas la MISMA plantilla que se graba en el MP4 (dibujo.js) para revisar animaciones y tiempos
// sin gastar: con la voz ya grabada, sincroniza con el audio de verdad; sin
// voz, estima el tiempo por el largo del texto.
// La línea de tiempo deja correr a mano la entrada de cada pieza (ajustes,
// en segundos): eso viaja al video sin volver a grabar la voz.
// =====================================================================
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Minus, Pause, Play, Plus, RotateCcw } from 'lucide-react';
import { disenoDe, tiemposDelGuion, unirGuion } from '@/lib/videosIA';
import { cargarImagenes, dibujarCuadro } from './dibujo';

const ESCALA = 0.5;                 // el canvas trabaja a la mitad: sobra para revisar
const LETRAS_POR_SEGUNDO = 13.5;    // ~ritmo de la voz del prototipo

export function VistaPrevia({ formato = 'vertical', moto, escenas, guion, ajustes = [], onAjustes, alineacion = null, audioUrl = null, opciones = {}, empresa = {} }) {
  const lienzo = useRef(null);
  const audio = useRef(null);
  const reloj = useRef({ inicio: 0, pausa: 0, corriendo: false });
  const [imgs, setImgs] = useState(null);
  const [t, setT] = useState(0);
  const [corriendo, setCorriendo] = useState(false);
  const [durAudio, setDurAudio] = useState(null);
  const D = useMemo(() => disenoDe(formato), [formato]);

  const texto = unirGuion(guion).texto;
  const duracion = audioUrl ? (durAudio || 0) : texto.length / LETRAS_POR_SEGUNDO;
  const tiempos = useMemo(() => tiemposDelGuion(guion, { alineacion: audioUrl ? alineacion : null, duracion, ajustes }),
    [guion, alineacion, audioUrl, duracion, ajustes]);

  const clave = `${moto?.foto}|${empresa?.logo}|${(escenas || []).map((e) => e.foto).join('|')}`;
  useEffect(() => {
    let vivo = true;
    cargarImagenes({ moto, empresa, escenas }).then((x) => { if (vivo) setImgs(x); });
    return () => { vivo = false; };
  }, [clave]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Un cuadro ──
  useEffect(() => {
    const c = lienzo.current;
    if (!c || !imgs) return;
    const ctx = c.getContext('2d');
    ctx.setTransform(ESCALA, 0, 0, ESCALA, 0, 0);
    dibujarCuadro(ctx, { D, t, tiempos, imgs, escenas, moto, empresa, opciones, guion });
  }, [t, imgs, D, tiempos, escenas, moto, empresa, opciones, guion]);

  // ── El reloj ──
  useEffect(() => {
    if (!corriendo) return undefined;
    let id;
    const paso = () => {
      const ahora = audioUrl && audio.current ? audio.current.currentTime : reloj.current.pausa + (performance.now() - reloj.current.inicio) / 1000;
      if (ahora >= tiempos.duracion) { setT(tiempos.duracion); setCorriendo(false); return; }
      setT(ahora);
      id = requestAnimationFrame(paso);
    };
    id = requestAnimationFrame(paso);
    return () => cancelAnimationFrame(id);
  }, [corriendo, audioUrl, tiempos.duracion]);

  const tocar = () => {
    if (corriendo) {
      setCorriendo(false);
      audio.current?.pause();
      reloj.current.pausa = t;
      return;
    }
    const desde = t >= tiempos.duracion - 0.05 ? 0 : t;
    reloj.current = { inicio: performance.now(), pausa: desde, corriendo: true };
    if (audioUrl && audio.current) { audio.current.currentTime = desde; audio.current.play().catch(() => {}); }
    setT(desde);
    setCorriendo(true);
  };
  const ir = (x) => {
    setT(x);
    reloj.current = { inicio: performance.now(), pausa: x, corriendo };
    if (audio.current) audio.current.currentTime = x;
  };
  const mover = (k, d) => {
    if (!onAjustes) return;
    const a = [...ajustes];
    while (a.length < escenas.length) a.push(0);
    a[k] = Math.round(((Number(a[k]) || 0) + d) * 10) / 10;
    onAjustes(a);
  };
  const anchoVista = formato === 'horizontal' ? 520 : formato === 'cuadrado' ? 360 : 300;

  return (
    <div className="space-y-2">
      <canvas ref={lienzo} width={D.W * ESCALA} height={D.H * ESCALA} className="mx-auto block rounded-lg border bg-white shadow-sm" style={{ width: anchoVista, maxWidth: '100%' }} />
      {audioUrl && <audio ref={audio} src={audioUrl} preload="auto" onLoadedMetadata={(e) => setDurAudio(e.currentTarget.duration)} onEnded={() => setCorriendo(false)} />}
      <div className="flex items-center gap-2">
        <Button size="sm" variant="outline" className="h-7 px-2" onClick={tocar} disabled={!imgs}>
          {corriendo ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
        </Button>
        <input type="range" min="0" max={tiempos.duracion || 1} step="0.04" value={t} onChange={(e) => ir(Number(e.target.value))} className="flex-1" />
        <span className="w-16 text-right text-[11px] tabular-nums text-slate-500">{t.toFixed(1)} / {tiempos.duracion.toFixed(1)} s</span>
      </div>
      <p className="text-[11px] text-slate-500">
        {audioUrl ? (alineacion ? 'Con la voz grabada y sus marcas de tiempo.' : 'Con la voz grabada (sin marcas: tiempos repartidos por largo).') : 'Sin voz todavía: tiempos estimados. Graba la voz para verlo exacto.'}
      </p>
      {/* La línea de tiempo: cuándo entra cada pieza, y moverla a mano */}
      <div className="relative h-6 rounded bg-slate-100">
        {tiempos.piezas.map(([a, b], k) => (
          <button key={k} type="button" title={`${escenas[k]?.nombre}: ${a.toFixed(2)}–${b.toFixed(2)} s`}
            onClick={() => ir(a + 0.05)}
            className="absolute top-0 h-6 overflow-hidden rounded border border-white bg-orange-400/80 px-1 text-left text-[9px] font-semibold text-white"
            style={{ left: `${(a / tiempos.duracion) * 100}%`, width: `${((b - a) / tiempos.duracion) * 100}%` }}>
            {k + 1}
          </button>
        ))}
        <div className="pointer-events-none absolute top-0 h-6 w-0.5 bg-violet-700" style={{ left: `${(t / (tiempos.duracion || 1)) * 100}%` }} />
      </div>
      {onAjustes && (
        <div className="grid gap-1 sm:grid-cols-2">
          {escenas.map((e, k) => (
            <div key={k} className="flex items-center gap-1 text-[11px]">
              <span className="w-4 font-bold text-orange-600">{k + 1}</span>
              <span className="min-w-0 flex-1 truncate">{e.nombre}</span>
              <span className="tabular-nums text-slate-500">{tiempos.piezas[k]?.[0].toFixed(2)} s</span>
              <button type="button" className="rounded border px-1" title="Antes (−0,1 s)" onClick={() => mover(k, -0.1)}><Minus className="h-3 w-3" /></button>
              <button type="button" className="rounded border px-1" title="Después (+0,1 s)" onClick={() => mover(k, 0.1)}><Plus className="h-3 w-3" /></button>
              {Number(ajustes[k]) ? <span className="text-violet-700">{ajustes[k] > 0 ? '+' : ''}{Number(ajustes[k]).toFixed(1)}</span> : null}
            </div>
          ))}
          {ajustes.some((x) => Number(x)) && (
            <button type="button" className="flex items-center gap-1 text-[11px] text-slate-500 hover:underline" onClick={() => onAjustes([])}>
              <RotateCcw className="h-3 w-3" />volver a los tiempos de la voz
            </button>
          )}
        </div>
      )}
    </div>
  );
}
