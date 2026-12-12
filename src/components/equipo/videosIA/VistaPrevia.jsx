// =====================================================================
// Videos IA — vista previa en el navegador (12/12/2026)
// ---------------------------------------------------------------------
// Dibuja en un canvas la MISMA plantilla que arma el worker (el diseño sale
// de disenoDe en src/lib/videosIA.js) para revisar animaciones y tiempos
// sin gastar: con la voz ya grabada, sincroniza con el audio de verdad; sin
// voz, estima el tiempo por el largo del texto.
// La línea de tiempo deja correr a mano la entrada de cada pieza (ajustes,
// en segundos): eso viaja al video sin volver a grabar la voz.
// =====================================================================
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Minus, Pause, Play, Plus, RotateCcw } from 'lucide-react';
import { AZUL, AZUL_OSCURO, CELESTE, NARANJA, disenoDe, renglones, tiemposDelGuion, tramoEn, unirGuion } from '@/lib/videosIA';

const ESCALA = 0.5;                 // el canvas trabaja a la mitad: sobra para revisar
const LETRAS_POR_SEGUNDO = 13.5;    // ~ritmo de la voz del prototipo
const FUENTE = (t) => `bold ${t}px "Segoe UI", Arial, sans-serif`;

function cargar(url) {
  return new Promise((resolve) => {
    if (!url) { resolve(null); return; }
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => resolve(null);
    i.src = url;
  });
}
const contener = (img, w, h) => {
  const k = Math.min(w / img.width, h / img.height);
  return [img.width * k, img.height * k];
};
const dinero = (n) => `RD$${Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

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
    (async () => {
      const [m, l, ...fotos] = await Promise.all([cargar(moto?.foto), cargar(empresa?.logo), ...(escenas || []).map((e) => cargar(e.foto))]);
      if (vivo) setImgs({ moto: m, logo: l, fotos });
    })();
    return () => { vivo = false; };
  }, [clave]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Un cuadro ──
  useEffect(() => {
    const c = lienzo.current;
    if (!c || !imgs) return;
    const ctx = c.getContext('2d');
    ctx.setTransform(ESCALA, 0, 0, ESCALA, 0, 0);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, D.W, D.H);
    D.fondo.forEach((f) => {
      ctx.beginPath();
      f.poly.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      ctx.fillStyle = f.color;
      ctx.fill();
    });
    const corre = imgs.logo ? 0 : -(D.empresa.x - D.logo.x);
    if (imgs.logo) {
      const [w, h] = contener(imgs.logo, D.logo.w, D.logo.h);
      ctx.drawImage(imgs.logo, D.logo.x + (D.logo.w - w) / 2, D.logo.y + (D.logo.h - h) / 2, w, h);
    }
    ctx.textAlign = 'left';
    ctx.fillStyle = AZUL_OSCURO;
    ctx.font = FUENTE(D.empresa.tam);
    ctx.fillText(String(empresa?.nombre || '').toUpperCase(), D.empresa.x + corre, D.empresa.y);
    ctx.fillStyle = AZUL;
    ctx.font = FUENTE(D.sub.tam);
    ctx.fillText(`CATÁLOGO   /   ${String(moto?.marca || '').toUpperCase()}`, D.sub.x + corre, D.sub.y);
    ctx.textAlign = 'center';
    ctx.fillStyle = AZUL_OSCURO;
    ctx.font = FUENTE(D.titulo.tam);
    ctx.fillText(String(moto?.modelo || '').toUpperCase(), D.titulo.x, D.titulo.y, D.titulo.ancho);

    const tr = tramoEn(t, tiempos);
    const n = (escenas || []).length;
    const activa = tr.tipo === 'pieza' && escenas[tr.k];
    let bw = D.moto.ancho;
    if (!activa) {
      const [a, b] = D.moto.anchoIntro;
      const desde = tr.tipo === 'intro' ? t : t - tiempos.cierre[0];
      bw = a + (b - a) * Math.min(1, desde / 2.7);
    }
    const fa = moto?.ancho || imgs.moto?.width || 1;
    const fh = moto?.alto || imgs.moto?.height || 1;
    const bh = bw * fh / fa;
    const mx = D.moto.cx - bw / 2;
    const my = D.moto.cy - bh / 2;
    if (imgs.moto) ctx.drawImage(imgs.moto, mx, my, bw, bh);

    if (activa) {
      const e = escenas[tr.k];
      const potencia = Math.max(0, Math.min(1, tr.desde * 7 + 0.1, (tr.dur - tr.desde) * 8));
      const pulso = 0.75 + 0.25 * Math.cos(8 * tr.desde);
      const color = e.color || NARANJA;
      const k = Number(e.intensidad ?? 1);
      const camino = () => {
        ctx.beginPath();
        (e.poligonos || []).forEach((P) => {
          P.forEach(([x, y], i) => (i ? ctx.lineTo(mx + x * bw, my + y * bh) : ctx.moveTo(mx + x * bw, my + y * bh)));
          ctx.closePath();
        });
      };
      ctx.save();
      ctx.shadowColor = color;
      ctx.shadowBlur = 26 * (bw / 773);
      ctx.globalAlpha = Math.min(1, 0.62 * potencia * k);
      ctx.fillStyle = color;
      camino();
      ctx.fill();
      ctx.restore();
      ctx.save();
      ctx.globalAlpha = Math.min(1, 0.48 * pulso * potencia * Math.min(1.4, k));
      ctx.fillStyle = '#ffae14';
      camino();
      ctx.fill();
      ctx.globalAlpha = 0.97 * potencia;
      ctx.strokeStyle = color;
      ctx.lineWidth = 6 * (bw / 773);
      ctx.lineJoin = 'round';
      camino();
      ctx.stroke();
      ctx.restore();
      // La línea hasta la tarjeta, que se dibuja sola en 0,35 s.
      const [px, py] = e.punto || [0.5, 0.5];
      const X = mx + px * bw;
      const Y = my + py * bh;
      const pts = D.linea(X, Y);
      let largo = 0;
      for (let i = 1; i < pts.length; i += 1) largo += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      const avance = Math.min(1, tr.desde / 0.35) * largo;
      [['#fff', 13.5], [color, 7.5]].forEach(([c2, w]) => {
        ctx.save();
        ctx.strokeStyle = c2;
        ctx.lineWidth = w;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.setLineDash([avance, largo]);
        ctx.beginPath();
        pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.stroke();
        ctx.restore();
      });
      ctx.beginPath();
      ctx.arc(X, Y, 15, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.lineWidth = 4.5;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
      // La tarjeta con la foto real.
      const off = 30 * (D.W / 720) * (1 - potencia);
      const T = D.tarjeta;
      ctx.beginPath();
      ctx.roundRect(T.x + T.borde / 2, T.y + off + T.borde / 2, T.w - T.borde, T.h - T.borde, T.r);
      ctx.fillStyle = '#fff';
      ctx.fill();
      ctx.lineWidth = T.borde;
      ctx.strokeStyle = color;
      ctx.stroke();
      const foto = imgs.fotos[tr.k];
      if (foto) {
        const [w, h] = contener(foto, T.foto[0], T.foto[1]);
        ctx.drawImage(foto, T.x + (T.w - w) / 2, T.y + off + (T.h - h) / 2, w, h);
      } else {
        ctx.fillStyle = '#ef4444';
        ctx.font = FUENTE(26);
        ctx.textAlign = 'center';
        ctx.fillText('SIN FOTO', T.x + T.w / 2, T.y + off + T.h / 2);
      }
      if (opciones.precios && Number(e.precio) > 0) {
        const tp = Math.round(D.nombre.tam * 0.62);
        const et = dinero(e.precio);
        const ancho = et.length * tp * 0.6 + tp * 1.2;
        const alto = tp * 1.5;
        const cx = T.x + T.w / 2;
        const cy = T.y + T.h + off;
        ctx.beginPath();
        ctx.roundRect(cx - ancho / 2, cy - alto / 2, ancho, alto, alto / 2);
        ctx.fillStyle = NARANJA;
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#fff';
        ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.font = FUENTE(tp);
        ctx.textAlign = 'center';
        ctx.fillText(et, cx, cy + tp * 0.36);
      }
      ctx.textAlign = 'left';
      const EI = D.enInventario;
      ctx.beginPath();
      ctx.arc(EI.x + EI.tam * 0.32, EI.y - EI.tam * 0.34, EI.tam * 0.28, 0, Math.PI * 2);
      ctx.fillStyle = '#22c55e';
      ctx.fill();
      ctx.fillStyle = NARANJA;
      ctx.font = FUENTE(EI.tam);
      ctx.fillText('EN INVENTARIO', EI.x + EI.tam * 0.8, EI.y);
      ctx.fillStyle = '#fff';
      ctx.font = FUENTE(D.nombre.tam);
      renglones(e.nombre, D.nombre.max, D.nombre.lineas).forEach((l, i) => ctx.fillText(l, D.nombre.x, D.nombre.y + off + i * D.nombre.alto));
      ctx.fillStyle = CELESTE;
      ctx.font = FUENTE(D.contador.tam);
      ctx.fillText(`${String(tr.k + 1).padStart(2, '0')}   /   ${String(n).padStart(2, '0')}`, D.contador.x, D.contador.y);
      if (opciones.codigos && e.codigo) {
        ctx.font = FUENTE(Math.round(D.contador.tam * 0.8));
        ctx.fillText(`Cód. ${e.codigo}`, D.contador.x + D.contador.tam * 6.4, D.contador.y);
      }
      const B = D.barra;
      const hueco = B.ancho * 0.02;
      const w = (B.ancho - hueco * (n - 1)) / n;
      for (let i = 0; i < n; i += 1) {
        const L = B.x + i * (w + hueco);
        ctx.fillStyle = '#304677';
        ctx.beginPath(); ctx.roundRect(L, B.y, w, B.alto, B.alto / 2); ctx.fill();
        if (i <= tr.k) {
          ctx.fillStyle = NARANJA;
          ctx.beginPath(); ctx.roundRect(L, B.y, w * (i < tr.k ? 1 : Math.min(1, tr.u)), B.alto, B.alto / 2); ctx.fill();
        }
      }
    } else {
      const I = D.intro;
      const intro = tr.tipo === 'intro';
      const l = intro
        ? [`¿Tienes una ${moto?.marca || ''}`.trim(), `${moto?.modelo || ''}?`, `CONOCE ESTOS ${n} REPUESTOS`]
        : [...(opciones.cta ? [opciones.cta.split('\n')[0], opciones.cta.split('\n')[1] || ''] : ['¡Escríbenos y pide', 'el tuyo!']), String(empresa?.nombre || '').toUpperCase()];
      ctx.textAlign = 'center';
      [['#fff', 0], [NARANJA, 1], ['#fff', 2]].forEach(([c2, i]) => {
        ctx.fillStyle = c2;
        ctx.font = FUENTE(I.tam[i]);
        ctx.fillText(l[i], I.cx, I.y[i], I.ancho);
      });
      if (!intro && empresa?.whatsapp) {
        ctx.fillStyle = '#fff';
        ctx.font = FUENTE(D.pie.tam[0]);
        ctx.fillText(`WhatsApp ${empresa.whatsapp}`, D.pie.cx, D.pie.y[0]);
      }
    }
    if (opciones.subtitulos) {
      const frase = tr.tipo === 'pieza' ? guion?.piezas?.[tr.k] : tr.tipo === 'intro' ? guion?.intro : guion?.cierre;
      if (frase) {
        const S = D.subtitulos;
        const ls = renglones(frase, S.max, 2);
        const alto = ls.length * S.tam * 1.25 + S.tam * 0.6;
        const ancho = Math.min(D.W - 60, Math.max(...ls.map((x) => x.length)) * S.tam * 0.56 + S.tam * 1.4);
        ctx.fillStyle = 'rgba(7,25,68,0.78)';
        ctx.beginPath(); ctx.roundRect(S.cx - ancho / 2, S.y - alto, ancho, alto, S.tam * 0.5); ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.font = FUENTE(S.tam);
        ctx.textAlign = 'center';
        ls.forEach((x, i) => ctx.fillText(x, S.cx, S.y - alto + S.tam * 1.15 + i * S.tam * 1.25));
      }
    }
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
