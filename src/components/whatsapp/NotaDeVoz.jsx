import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Mic, Pause, Play, RotateCcw } from 'lucide-react';
import { useArchivoChat } from '@/lib/archivoChat';
import { barrasDeOnda, relojAudio } from '@/lib/ondaAudio';

// Nota de voz como en WhatsApp Web (30/12/2026): onda, punto para adelantar,
// velocidad 1x/1.5x/2x, una sola a la vez y al terminar sigue la próxima.
const VELOCIDADES = [1, 1.5, 2];
const BARRAS = 44;
const PLANA = Array(BARRAS).fill(0);
let sonando = null; // el <audio> que suena ahora
let velocidadElegida = 1; // se conserva de un audio al otro, como WhatsApp
const enPantalla = new Map(); // id del mensaje → reproducir()

async function leerOnda(src) {
  const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const datos = await (await fetch(src)).arrayBuffer();
  const audio = await new Ctx(1, 1, 16000).decodeAudioData(datos);
  return { barras: barrasDeOnda(audio.getChannelData(0), BARRAS), duracion: audio.duration };
}

const NotaDeVoz = ({ id, url, mine, avatar, siguienteId, pie }) => {
  const { ref, src, error, cargando, cargar } = useArchivoChat(id, url);
  const audioRef = useRef(null);
  const quiereSonar = useRef(false);
  const [onda, setOnda] = useState(null);
  const [duracion, setDuracion] = useState(0);
  const [tiempo, setTiempo] = useState(0);
  const [suena, setSuena] = useState(false);
  const [velocidad, setVelocidad] = useState(velocidadElegida);
  const [noAbre, setNoAbre] = useState(false);

  useEffect(() => {
    if (!src) return undefined;
    let vivo = true;
    leerOnda(src).then((o) => {
      if (vivo) { setOnda(o.barras); setDuracion(o.duracion); }
    }).catch(() => {}); // sin onda igual suena: queda la línea de puntos
    return () => { vivo = false; };
  }, [src]);

  const arrancar = useCallback(() => {
    const a = audioRef.current;
    if (!a) return;
    if (sonando && sonando !== a) sonando.pause();
    sonando = a;
    a.playbackRate = velocidadElegida;
    setVelocidad(velocidadElegida);
    a.play().catch((e) => { if (e?.name === 'NotSupportedError') setNoAbre(true); });
  }, []);

  const reproducir = useCallback(async () => {
    if (audioRef.current?.src) { arrancar(); return; }
    quiereSonar.current = true;
    if (!(await cargar())) quiereSonar.current = false;
  }, [arrancar, cargar]);

  // Le dio a reproducir antes de que bajara: suena en cuanto llega.
  useEffect(() => {
    if (src && quiereSonar.current) { quiereSonar.current = false; arrancar(); }
  }, [src, arrancar]);

  useEffect(() => {
    enPantalla.set(id, reproducir);
    return () => { if (enPantalla.get(id) === reproducir) enPantalla.delete(id); };
  }, [id, reproducir]);

  useEffect(() => {
    const a = audioRef.current;
    return () => { a?.pause(); if (sonando === a) sonando = null; };
  }, []);

  // timeupdate avisa 4 veces por segundo: el punto iría a saltos.
  useEffect(() => {
    if (!suena) return undefined;
    let cuadro;
    const paso = () => { setTiempo(audioRef.current?.currentTime || 0); cuadro = requestAnimationFrame(paso); };
    cuadro = requestAnimationFrame(paso);
    return () => cancelAnimationFrame(cuadro);
  }, [suena]);

  const cambiarVelocidad = () => {
    const nueva = VELOCIDADES[(VELOCIDADES.indexOf(velocidad) + 1) % VELOCIDADES.length];
    velocidadElegida = nueva;
    setVelocidad(nueva);
    if (audioRef.current) audioRef.current.playbackRate = nueva;
  };

  const irA = (segundos) => {
    if (!audioRef.current?.src || !duracion) return;
    audioRef.current.currentTime = segundos;
    setTiempo(segundos);
  };

  const avance = duracion ? Math.min(1, tiempo / duracion) : 0;
  const empezado = suena || tiempo > 0;
  const motivo = error || (noAbre ? 'Este navegador no puede abrir el audio' : null);

  const lado = (
    <div className={`relative h-[52px] w-[52px] shrink-0 ${mine ? '' : 'order-last'}`}>
      {suena ? (
        <button type="button" onClick={cambiarVelocidad} title="Velocidad" aria-label={`Velocidad ${velocidad}x`}
          className="absolute left-1 top-3.5 h-6 w-11 rounded-full bg-slate-500 text-xs font-bold text-white hover:bg-slate-600">
          {velocidad}×
        </button>
      ) : (
        <>
          {avatar}
          <Mic className={`absolute bottom-0 h-5 w-5 ${mine ? '-right-1' : '-left-1'} ${empezado ? 'text-sky-500' : 'text-emerald-600'}`}
            fill="currentColor" strokeWidth={1.5} aria-hidden />
        </>
      )}
    </div>
  );

  return (
    <div ref={ref} className={`flex w-[330px] max-w-full items-center gap-2.5 py-1`}>
      <audio ref={audioRef} src={src || undefined} preload="metadata" className="hidden"
        onLoadedMetadata={(e) => { const d = e.currentTarget.duration; if (Number.isFinite(d)) setDuracion((v) => v || d); }}
        onPlay={() => setSuena(true)}
        onPause={() => setSuena(false)}
        onError={() => { if (src) setNoAbre(true); }}
        onEnded={() => { setSuena(false); setTiempo(0); if (siguienteId) enPantalla.get(siguienteId)?.(); }} />
      {lado}
      <button type="button" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-500 hover:text-slate-700"
        title={motivo ? 'Reintentar' : suena ? 'Pausar' : 'Reproducir'} aria-label={motivo ? 'Reintentar' : suena ? 'Pausar' : 'Reproducir'}
        onClick={() => {
          if (error) reproducir();
          else if (suena) audioRef.current?.pause();
          else reproducir();
        }}>
        {cargando ? <Loader2 className="h-6 w-6 animate-spin" />
          : error ? <RotateCcw className="h-6 w-6" />
            : suena ? <Pause className="h-7 w-7" fill="currentColor" strokeWidth={0} />
              : <Play className="h-7 w-7" fill="currentColor" strokeWidth={0} />}
      </button>
      <div className="min-w-0 flex-1 self-end">
        {motivo ? <p className="pb-1 text-xs text-slate-500">{motivo}</p> : (
          <div className="relative flex h-8 items-center">
            <div className="flex h-full w-full items-center justify-between" aria-hidden>
              {(onda || PLANA).map((b, i) => (
                <span key={i} className={`w-[3px] shrink-0 rounded-full ${(i + 0.5) / BARRAS <= avance ? 'bg-slate-500' : mine ? 'bg-emerald-700/30' : 'bg-slate-300'}`}
                  style={{ height: `${Math.max(3, Math.round(b * 26))}px` }} />
              ))}
            </div>
            <span className={`pointer-events-none absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full ${empezado ? 'bg-sky-500' : 'bg-emerald-500'}`}
              style={{ left: `${avance * 100}%` }} aria-hidden />
            <input type="range" min={0} max={duracion || 1} step={0.05} value={Math.min(tiempo, duracion || 1)}
              onChange={(e) => irA(Number(e.target.value))} disabled={!duracion}
              aria-label="Adelantar la nota de voz" className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
          </div>
        )}
        <div className="flex items-center justify-between gap-2 text-[11px] leading-none text-slate-500">
          <span className="tabular-nums">{relojAudio(empezado ? tiempo : Math.round(duracion))}</span>
          {pie}
        </div>
      </div>
    </div>
  );
};

export default NotaDeVoz;
