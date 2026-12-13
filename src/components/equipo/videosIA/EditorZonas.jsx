// =====================================================================
// Videos IA — el editor de zonas (12/12/2026)
// ---------------------------------------------------------------------
// Se marca cada pieza UNA vez sobre la foto de la moto y sirve para todos
// los videos que vengan. Las coordenadas se guardan de 0 a 1 respecto a la
// foto original (src/lib/videosIA.js): valen a cualquier tamaño.
//
// SVG puro (sin Konva): la foto es el fondo y cada zona son polígonos.
//   · Dibujar: clic = punto; clic en el primero (o Enter) = cerrar.
//   · Editar: arrastrar puntos; clic en el puntito del medio = punto nuevo;
//     Alt+clic o clic derecho en un punto = borrarlo.
//   · Línea: clic = dónde nace la línea que va a la foto del artículo.
//   · Rueda = zoom; arrastrar el fondo = mover la foto.
//   · Ctrl+Z / Ctrl+Y solo con el editor enfocado (los paneles escondidos
//     oyen el teclado global: aquí el oído es del recuadro, no de window).
// =====================================================================
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Check, Eye, EyeOff, Hand, MousePointer2, PenTool, Plus, Redo2, Target, Trash2, Undo2, ZoomIn, ZoomOut } from 'lucide-react';
import { centroDe, poligonoValido } from '@/lib/videosIA';

const COLORES = ['#ff8314', '#ffb000', '#ff3b30', '#22c55e', '#0ea5e9', '#a855f7'];
const MAX_HISTORIA = 60;

const copiar = (z) => JSON.parse(JSON.stringify(z));
export const NOMBRE_SIN_PONER = /^Pieza \d+$/;

// ── La guía: qué le falta a la pieza y qué hacer ahora (13/12, el dueño no
// entendía el orden de los pasos) ──
function Guia({ z, modo, puntos, onDibujar, onOrigen }) {
  if (!z) {
    return <div className="rounded-lg border border-violet-200 bg-violet-50 p-2 text-xs text-violet-900"><b>Para empezar:</b> pulsa «Agregar pieza» a la derecha.</div>;
  }
  const pasos = [
    { txt: 'Marcarla en la foto', ok: (z.poligonos || []).length > 0 },
    { txt: 'Vincular el artículo', ok: (z.productos || []).length > 0 },
    { txt: 'Ponerle nombre', ok: !!String(z.nombre || '').trim() && !NOMBRE_SIN_PONER.test(String(z.nombre).trim()) },
  ];
  let ahora;
  if (modo === 'dibujar') {
    ahora = puntos === 0 ? <>Haz <b>clic en el borde de la pieza</b> en la foto, punto por punto, rodeándola. Con la rueda del ratón te acercas.</>
      : puntos < 3 ? <>Sigue rodeando la pieza con clics ({puntos} punto{puntos === 1 ? '' : 's'}; hacen falta al menos 3).</>
        : <>Para cerrar la zona: <b>clic en el primer punto</b> (el morado) o tecla <b>Enter</b>. Esc la cancela.</>;
  } else if (modo === 'punto') {
    ahora = <>Haz clic donde debe <b>nacer la línea</b> que va a la foto del artículo (normalmente en medio de la pieza). Es opcional: si no, sale del centro.</>;
  } else if (!pasos[0].ok) {
    ahora = <>Pulsa <Button size="sm" className="mx-1 h-6 px-2 text-[11px]" onClick={onDibujar}><PenTool className="mr-1 h-3 w-3" />Dibujar zona</Button> y rodea «{z.nombre}» en la foto con clics.</>;
  } else if (!pasos[1].ok) {
    ahora = <>Ahora, a la derecha, busca el artículo y pulsa <b>«Vincular»</b>. Es lo que se va a promocionar cuando esta pieza se ilumine.</>;
  } else if (!pasos[2].ok) {
    ahora = <>Cámbiale el nombre «{z.nombre}» a la derecha por cómo se llama la pieza (así sale escrito en el video).</>;
  } else {
    ahora = <>«{z.nombre}» está lista. Pulsa <b>«Guardar piezas»</b> arriba, o «Agregar pieza» para la siguiente.
      {' '}<button type="button" className="text-violet-700 underline" onClick={onOrigen}>Mover dónde nace la línea</button> · <button type="button" className="text-violet-700 underline" onClick={onDibujar}>marcar otra zona de la misma pieza</button></>;
  }
  return (
    <div className="space-y-1 rounded-lg border border-violet-200 bg-violet-50 p-2 text-xs text-violet-900">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <b>«{z.nombre}»:</b>
        {pasos.map((p, i) => (
          <span key={p.txt} className={`flex items-center gap-1 ${p.ok ? 'text-emerald-700' : 'text-slate-600'}`}>
            {p.ok ? <Check className="h-3.5 w-3.5" /> : <span className="flex h-4 w-4 items-center justify-center rounded-full border border-slate-400 text-[10px]">{i + 1}</span>}
            {p.txt}
          </span>
        ))}
      </div>
      <div>{ahora}</div>
    </div>
  );
}

/**
 * foto: { url, ancho, alto }
 * zonas: [{ id?, nombre, poligonos, punto, color, intensidad, revisar, ... }]
 * onCambiar(zonas): cada cambio (el padre guarda cuando el dueño pulsa Guardar).
 * seleccion / onSeleccion: índice de la zona activa.
 */
export function EditorZonas({ foto, zonas, onCambiar, seleccion, onSeleccion }) {
  const svgRef = useRef(null);
  const cajaRef = useRef(null);
  const [modo, setModo] = useState('editar');          // 'editar' | 'dibujar' | 'punto'
  const [borrador, setBorrador] = useState([]);        // polígono a medio dibujar
  const [vista, setVista] = useState({ z: 1, tx: 0, ty: 0 });
  const [previa, setPrevia] = useState(false);
  const [px, setPx] = useState(1);                     // unidades de la foto por píxel de pantalla
  const arrastre = useRef(null);
  const historia = useRef({ atras: [], adelante: [] });
  const [, refrescar] = useState(0);

  const W = foto?.ancho || 1;
  const H = foto?.alto || 1;
  const z = zonas[seleccion] || null;

  // El tamaño de los puntos no cambia con el zoom.
  const medir = useCallback(() => {
    const r = svgRef.current?.getBoundingClientRect();
    if (r?.width) setPx(W / r.width);
  }, [W]);
  useEffect(() => { medir(); }, [medir, vista]);
  useEffect(() => {
    window.addEventListener('resize', medir);
    return () => window.removeEventListener('resize', medir);
  }, [medir]);

  const cambiar = useCallback((nuevas, { guardarHistoria = true } = {}) => {
    if (guardarHistoria) {
      const h = historia.current;
      h.atras.push(copiar(zonas));
      if (h.atras.length > MAX_HISTORIA) h.atras.shift();
      h.adelante = [];
    }
    onCambiar(nuevas);
    refrescar((n) => n + 1);
  }, [zonas, onCambiar]);

  const deshacer = useCallback(() => {
    const h = historia.current;
    if (!h.atras.length) return;
    h.adelante.push(copiar(zonas));
    onCambiar(h.atras.pop());
    refrescar((n) => n + 1);
  }, [zonas, onCambiar]);
  const rehacer = useCallback(() => {
    const h = historia.current;
    if (!h.adelante.length) return;
    h.atras.push(copiar(zonas));
    onCambiar(h.adelante.pop());
    refrescar((n) => n + 1);
  }, [zonas, onCambiar]);

  const aFoto = (e) => {
    const svg = svgRef.current;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM().inverse());
    return [Math.min(1, Math.max(0, p.x / W)), Math.min(1, Math.max(0, p.y / H))];
  };

  const cerrarBorrador = useCallback(() => {
    if (borrador.length < 3 || !z) { setBorrador([]); return; }
    if (!poligonoValido(borrador)) { setBorrador([]); return; }
    const nuevas = copiar(zonas);
    nuevas[seleccion].poligonos = [...(nuevas[seleccion].poligonos || []), borrador];
    if (!nuevas[seleccion].punto) nuevas[seleccion].punto = centroDe(nuevas[seleccion].poligonos);
    setBorrador([]);
    setModo('editar');
    cambiar(nuevas);
  }, [borrador, z, zonas, seleccion, cambiar]);

  const teclado = (e) => {
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z' && !e.shiftKey) { e.preventDefault(); deshacer(); }
    else if ((e.ctrlKey || e.metaKey) && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); rehacer(); }
    else if (k === 'enter' && modo === 'dibujar') { e.preventDefault(); cerrarBorrador(); }
    else if (k === 'escape') setBorrador([]);
  };

  // ── Ratón ──
  const alBajar = (e) => {
    cajaRef.current?.focus();
    if (e.button === 1 || (modo === 'editar' && e.target === svgRef.current) || e.target?.dataset?.fondo) {
      if (modo === 'editar' || e.button === 1) {
        arrastre.current = { tipo: 'mover', x: e.clientX, y: e.clientY, tx: vista.tx, ty: vista.ty };
        return;
      }
    }
    if (e.button !== 0) return;
    if (!z) return;
    if (modo === 'dibujar') {
      const p = aFoto(e);
      if (borrador.length >= 3) {
        const [x0, y0] = borrador[0];
        if (Math.hypot((p[0] - x0) * W, (p[1] - y0) * H) < 10 * px) { cerrarBorrador(); return; }
      }
      setBorrador((b) => [...b, p]);
    } else if (modo === 'punto') {
      const nuevas = copiar(zonas);
      nuevas[seleccion].punto = aFoto(e);
      setModo('editar');
      cambiar(nuevas);
    }
  };
  const alMover = (e) => {
    const a = arrastre.current;
    if (!a) return;
    if (a.tipo === 'mover') {
      setVista((v) => ({ ...v, tx: a.tx + (e.clientX - a.x), ty: a.ty + (e.clientY - a.y) }));
    } else if (a.tipo === 'punto') {
      const p = aFoto(e);
      const nuevas = copiar(zonas);
      nuevas[a.zona].poligonos[a.poly][a.i] = p;
      onCambiar(nuevas);
    } else if (a.tipo === 'origen') {
      const nuevas = copiar(zonas);
      nuevas[a.zona].punto = aFoto(e);
      onCambiar(nuevas);
    }
  };
  const alSoltar = () => { arrastre.current = null; };

  const tomarPunto = (e, zona, poly, i) => {
    if (modo !== 'editar') return;
    e.stopPropagation();
    if (e.altKey || e.button === 2) {
      e.preventDefault();
      const nuevas = copiar(zonas);
      const P = nuevas[zona].poligonos[poly];
      if (P.length <= 3) nuevas[zona].poligonos.splice(poly, 1);
      else P.splice(i, 1);
      cambiar(nuevas);
      return;
    }
    // Una foto de la historia ANTES de arrastrar: deshacer vuelve a donde estaba.
    historia.current.atras.push(copiar(zonas));
    historia.current.adelante = [];
    arrastre.current = { tipo: 'punto', zona, poly, i };
  };
  const insertarPunto = (e, zona, poly, i) => {
    e.stopPropagation();
    const nuevas = copiar(zonas);
    const P = nuevas[zona].poligonos[poly];
    const [a, b] = [P[i], P[(i + 1) % P.length]];
    P.splice(i + 1, 0, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
    cambiar(nuevas);
    arrastre.current = { tipo: 'punto', zona, poly, i: i + 1 };
  };

  const rueda = (e) => {
    const r = cajaRef.current.getBoundingClientRect();
    const cx = e.clientX - r.left;
    const cy = e.clientY - r.top;
    setVista((v) => {
      const z2 = Math.min(8, Math.max(1, v.z * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
      if (z2 === 1) return { z: 1, tx: 0, ty: 0 };
      return { z: z2, tx: cx - (cx - v.tx) * (z2 / v.z), ty: cy - (cy - v.ty) * (z2 / v.z) };
    });
  };
  // La rueda sin desplazar la página (React registra wheel como pasivo).
  useEffect(() => {
    const c = cajaRef.current;
    if (!c) return undefined;
    const no = (e) => e.preventDefault();
    c.addEventListener('wheel', no, { passive: false });
    return () => c.removeEventListener('wheel', no);
  }, []);

  const pts = (P) => P.map(([x, y]) => `${x * W},${y * H}`).join(' ');
  const radio = 6 * px;
  const sigma = 11 * (W / 773);

  const zonasDibujo = useMemo(() => zonas.map((zz, iz) => ({ zz, iz })), [zonas]);
  const { atras, adelante } = historia.current;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1">
        {[
          { id: 'editar', icono: MousePointer2, txt: 'Editar' },
          { id: 'dibujar', icono: PenTool, txt: 'Dibujar zona' },
          { id: 'punto', icono: Target, txt: 'Origen de la línea' },
        ].map((m) => (
          <Button key={m.id} size="sm" variant={modo === m.id ? 'default' : 'outline'} className="h-7 px-2 text-xs"
            onClick={() => { setModo(m.id); setBorrador([]); cajaRef.current?.focus(); }} disabled={!z && m.id !== 'editar'}>
            <m.icono className="mr-1 h-3.5 w-3.5" />{m.txt}
          </Button>
        ))}
        <span className="mx-1 h-5 w-px bg-slate-200" />
        <Button size="sm" variant="outline" className="h-7 px-2" title="Deshacer (Ctrl+Z)" onClick={deshacer} disabled={!atras.length}><Undo2 className="h-3.5 w-3.5" /></Button>
        <Button size="sm" variant="outline" className="h-7 px-2" title="Rehacer (Ctrl+Y)" onClick={rehacer} disabled={!adelante.length}><Redo2 className="h-3.5 w-3.5" /></Button>
        <Button size="sm" variant="outline" className="h-7 px-2" title="Acercar" onClick={() => setVista((v) => ({ ...v, z: Math.min(8, v.z * 1.25) }))}><ZoomIn className="h-3.5 w-3.5" /></Button>
        <Button size="sm" variant="outline" className="h-7 px-2" title="Alejar" onClick={() => setVista((v) => (v.z / 1.25 <= 1 ? { z: 1, tx: 0, ty: 0 } : { ...v, z: v.z / 1.25 }))}><ZoomOut className="h-3.5 w-3.5" /></Button>
        <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => setVista({ z: 1, tx: 0, ty: 0 })}><Hand className="mr-1 h-3.5 w-3.5" />Encuadrar</Button>
        <Button size="sm" variant={previa ? 'default' : 'outline'} className="h-7 px-2 text-xs" onClick={() => setPrevia((p) => !p)} disabled={!z}>
          {previa ? <EyeOff className="mr-1 h-3.5 w-3.5" /> : <Eye className="mr-1 h-3.5 w-3.5" />}Ver iluminación
        </Button>
      </div>
      {!previa && (
        <Guia z={z} modo={modo} puntos={borrador.length}
          onDibujar={() => { setModo('dibujar'); setBorrador([]); cajaRef.current?.focus(); }}
          onOrigen={() => { setModo('punto'); setBorrador([]); cajaRef.current?.focus(); }} />
      )}

      <div ref={cajaRef} tabIndex={0} onKeyDown={teclado} onWheel={rueda}
        onPointerMove={alMover} onPointerUp={alSoltar} onPointerLeave={alSoltar}
        onContextMenu={(e) => e.preventDefault()}
        className={`relative overflow-hidden rounded-lg border bg-slate-50 outline-none focus:ring-2 focus:ring-violet-400 ${modo === 'dibujar' || modo === 'punto' ? 'cursor-crosshair' : 'cursor-grab'}`}
        style={{ aspectRatio: `${W} / ${H}`, maxHeight: '62vh' }}>
        <div style={{ transform: `translate(${vista.tx}px, ${vista.ty}px) scale(${vista.z})`, transformOrigin: '0 0', width: '100%', height: '100%' }}>
          <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="h-full w-full select-none" onPointerDown={alBajar}>
            <defs>
              <filter id="vi-brillo" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation={sigma} /></filter>
            </defs>
            <image href={foto?.url} x="0" y="0" width={W} height={H} data-fondo="1" preserveAspectRatio="none" />
            {zonasDibujo.map(({ zz, iz }) => {
              const activa = iz === seleccion;
              const color = zz.color || '#ff8314';
              const k = Number(zz.intensidad ?? 1);
              if (previa && activa) {
                return (
                  <g key={iz} pointerEvents="none">
                    {(zz.poligonos || []).map((P, ip) => <polygon key={`g${ip}`} points={pts(P)} fill={color} opacity={Math.min(1, 0.62 * k)} filter="url(#vi-brillo)" />)}
                    {(zz.poligonos || []).map((P, ip) => <polygon key={`c${ip}`} points={pts(P)} fill="#ffae14" fillOpacity={Math.min(0.8, 0.45 * k)} stroke={color} strokeWidth={4 * (W / 773)} strokeLinejoin="round" />)}
                  </g>
                );
              }
              return (
                <g key={iz} onPointerDown={(e) => { if (modo === 'editar' && !activa) { e.stopPropagation(); onSeleccion(iz); } }}>
                  {(zz.poligonos || []).map((P, ip) => (
                    <polygon key={ip} points={pts(P)} fill={color} fillOpacity={activa ? 0.28 : 0.12}
                      stroke={color} strokeOpacity={activa ? 1 : 0.55} strokeWidth={(activa ? 2.5 : 1.5) * px}
                      strokeDasharray={zz.revisar ? `${6 * px} ${4 * px}` : undefined} className={activa ? '' : 'cursor-pointer'} />
                  ))}
                </g>
              );
            })}
            {/* Puntos y puntitos del medio de la zona activa */}
            {z && modo === 'editar' && !previa && (z.poligonos || []).map((P, ip) => (
              <g key={`h${ip}`}>
                {P.map((p, i) => {
                  const q = P[(i + 1) % P.length];
                  return (
                    <circle key={`m${i}`} cx={((p[0] + q[0]) / 2) * W} cy={((p[1] + q[1]) / 2) * H} r={radio * 0.6}
                      fill="#fff" stroke={z.color || '#ff8314'} strokeWidth={px} opacity={0.85} className="cursor-copy"
                      onPointerDown={(e) => insertarPunto(e, seleccion, ip, i)} />
                  );
                })}
                {P.map(([x, y], i) => (
                  <circle key={`p${i}`} cx={x * W} cy={y * H} r={radio} fill={z.color || '#ff8314'} stroke="#fff" strokeWidth={1.5 * px}
                    className="cursor-move" onPointerDown={(e) => tomarPunto(e, seleccion, ip, i)} />
                ))}
              </g>
            ))}
            {/* El polígono a medio dibujar */}
            {borrador.length > 0 && (
              <g pointerEvents="none">
                <polyline points={pts(borrador)} fill="none" stroke="#7c3aed" strokeWidth={2 * px} strokeDasharray={`${5 * px} ${3 * px}`} />
                {borrador.map(([x, y], i) => <circle key={i} cx={x * W} cy={y * H} r={i === 0 ? radio * 1.3 : radio * 0.8} fill={i === 0 ? '#7c3aed' : '#fff'} stroke="#7c3aed" strokeWidth={1.5 * px} />)}
              </g>
            )}
            {/* Origen de la línea de la zona activa */}
            {z?.punto && (
              <g onPointerDown={(e) => {
                if (modo === 'dibujar') return;
                e.stopPropagation();
                historia.current.atras.push(copiar(zonas));
                historia.current.adelante = [];
                arrastre.current = { tipo: 'origen', zona: seleccion };
              }} className="cursor-move">
                <circle cx={z.punto[0] * W} cy={z.punto[1] * H} r={radio * 1.6} fill={z.color || '#ff8314'} stroke="#fff" strokeWidth={2.5 * px} />
                <line x1={z.punto[0] * W} y1={z.punto[1] * H} x2={z.punto[0] * W + 40 * px} y2={z.punto[1] * H + 12 * px} stroke={z.color || '#ff8314'} strokeWidth={3 * px} strokeLinecap="round" />
              </g>
            )}
          </svg>
        </div>
        {!z && (
          <div className="pointer-events-none absolute inset-x-0 bottom-2 text-center text-xs text-slate-500">
            Agrega una pieza a la derecha y márcala con «Dibujar zona».
          </div>
        )}
      </div>
      <p className="text-[11px] text-slate-500">
        Rueda = zoom · arrastrar el fondo = mover · en Editar: arrastra los puntos, clic en el puntito blanco = punto nuevo,
        Alt+clic o clic derecho = borrar el punto · el círculo grande es donde nace la línea.
      </p>
    </div>
  );
}

/** Lista de piezas (zonas) con nombre, color e intensidad. */
export function ListaZonas({ zonas, seleccion, onSeleccion, onCambiar }) {
  const cambiar = (i, campo, valor) => {
    const n = copiar(zonas);
    n[i][campo] = valor;
    onCambiar(n);
  };
  const agregar = () => {
    const n = copiar(zonas);
    n.push({ nombre: `Pieza ${n.length + 1}`, poligonos: [], punto: null, color: '#ff8314', intensidad: 1, revisar: false, productos: [] });
    onCambiar(n);
    onSeleccion(n.length - 1);
  };
  const quitar = (i) => {
    if (!window.confirm(`¿Quitar «${zonas[i].nombre}» y sus artículos vinculados? (Se borra al guardar.)`)) return;
    const n = copiar(zonas);
    n.splice(i, 1);
    onCambiar(n);
    onSeleccion(Math.max(0, Math.min(i, n.length - 1)));
  };
  return (
    <div className="space-y-1.5">
      {zonas.map((z, i) => (
        <div key={z.id || `n${i}`} onClick={() => onSeleccion(i)}
          className={`cursor-pointer rounded-lg border p-2 text-xs ${i === seleccion ? 'border-violet-400 bg-violet-50' : 'bg-white hover:bg-slate-50'}`}>
          <div className="flex items-center gap-1.5">
            <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: z.color || '#ff8314' }} />
            <input className="min-w-0 flex-1 rounded border border-slate-200 bg-white px-1.5 py-0.5 font-semibold focus:border-violet-400"
              value={z.nombre} onChange={(e) => cambiar(i, 'nombre', e.target.value)}
              placeholder="Nombre de la pieza" title="Así sale escrito en el video" />
            <button type="button" className="text-slate-400 hover:text-red-600" title="Quitar pieza" onClick={(e) => { e.stopPropagation(); quitar(i); }}>
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
            <span>{(z.poligonos || []).length} zona(s)</span>
            <span>{(z.productos || []).length} artículo(s)</span>
            {z.revisar && <span className="rounded bg-amber-100 px-1 font-semibold text-amber-700">{z.detectada ? 'revisar: la marcó la IA' : 'revisar: cambió la foto'}</span>}
            {!(z.poligonos || []).length && <span className="text-amber-600">sin marcar</span>}
          </div>
          {i === seleccion && (
            <div className="mt-1.5 flex flex-wrap items-center gap-2" onClick={(e) => e.stopPropagation()}>
              <div className="flex gap-1">
                {COLORES.map((c) => (
                  <button key={c} type="button" title={c} onClick={() => cambiar(i, 'color', c)}
                    className={`h-4 w-4 rounded-full border-2 ${z.color === c ? 'border-slate-800' : 'border-white'}`} style={{ background: c }} />
                ))}
              </div>
              <label className="flex items-center gap-1 text-[11px]">
                Intensidad
                <input type="range" min="0.2" max="2" step="0.1" value={z.intensidad ?? 1} onChange={(e) => cambiar(i, 'intensidad', Number(e.target.value))} />
                <span className="w-6 text-right">{Number(z.intensidad ?? 1).toFixed(1)}</span>
              </label>
              {(z.poligonos || []).length > 0 && (
                <button type="button" className="text-[11px] text-red-600 hover:underline"
                  onClick={() => { const n = copiar(zonas); n[i].poligonos.pop(); onCambiar(n); }}>
                  borrar la última zona dibujada
                </button>
              )}
            </div>
          )}
        </div>
      ))}
      <Button size="sm" variant="outline" className="h-7 w-full text-xs" onClick={agregar}>
        <Plus className="mr-1 h-3.5 w-3.5" /> Agregar pieza
      </Button>
    </div>
  );
}
