// (30/12/2026) Luna 3.2.6-A — videos que los clientes comparten y Luna no puede ver. Luna pregunta «¿a qué producto corresponde?»; el dueño o
// administrador mira el video, elige el producto y aprueba. No se guardan precios ni existencias. Necesita sql/luna_326a_cierre.sql.
import React, { useEffect, useState } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { Button } from '@/components/ui/button';

const ESTADOS = [['pendiente', 'Por identificar'], ['identificada', 'Identificados'], ['insuficiente', 'Información insuficiente'], ['rechazada', 'Rechazados']];
const CAMPOS = [['pieza', 'Pieza'], ['marca', 'Marca de la moto'], ['modelo', 'Modelo'], ['variante', 'Variante (color, medida)'], ['compatibilidades', 'También le sirve a']];
const nuevo = (p) => ({ codigo: p.codigo, descripcion: p.descripcion || '', pieza: p.pieza || '', marca: p.marca || '', modelo: p.modelo || '', variante: p.variante || '', unidad: p.unidad || '', compatibilidades: p.compatibilidades || '' });

function Video({ v, BuscarProducto, onListo }) {
  const [prods, setProds] = useState(() => (v.productos || []).filter((p) => p.estado === 'aprobada' && p.codigo).map(nuevo));
  const [nota, setNota] = useState(v.nota || '');
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const propuestas = (v.productos || []).filter((p) => p.estado === 'propuesta');
  const poner = (i, k, x) => setProds((l) => l.map((p, j) => (j === i ? { ...p, [k]: x } : p)));
  const decidir = async (d) => {
    setOcupado(true); setError('');
    const { data, error: e } = await supabase.rpc('luna326_video_decidir', { p_publicacion: v.id, p_decision: d, p_productos: d === 'aprobar' ? prods.map(({ descripcion, ...p }) => p) : [], p_nota: nota || null });
    setOcupado(false);
    if (e || !data?.ok) setError(e?.message || 'No se guardó.'); else onListo();
  };
  return <article data-video={v.id} className="space-y-2 rounded border p-3 text-xs">
    <p className="text-sm font-semibold">¿A qué producto del inventario corresponde este video?</p>
    <div className="flex gap-3">
      {v.miniatura && <img src={v.miniatura} alt="Portada de nuestra publicación" className="h-24 w-16 rounded object-cover" />}
      <div className="space-y-1">
        {v.enlace && <a className="text-blue-700 underline" href={v.enlace} target="_blank" rel="noreferrer noopener">Ver el video en TikTok</a>}
        <p className="text-slate-600">{v.propia ? 'Es una publicación nuestra.' : 'No está entre nuestras publicaciones registradas.'} Lo compartieron {v.veces} {v.veces === 1 ? 'vez' : 'veces'}.</p>
        {v.descripcion && <p>Descripción: {v.descripcion}</p>}
        {(v.contexto || []).map((c, i) => <p key={i}>El cliente escribió: «{c.dijo}»</p>)}
        {propuestas.map((p) => <p key={p.id} className="text-violet-800">Luna propone (sin confirmar): {[p.pieza, p.marca, p.modelo, p.codigo].filter(Boolean).join(' · ')}</p>)}
      </div>
    </div>
    <BuscarProducto onElegir={(p) => setProds((l) => (l.some((x) => x.codigo === p.codigo) || l.length >= 12 ? l : [...l, { ...nuevo({ ...p, pieza: (propuestas[0] || v.productos?.[0])?.pieza }) }]))} />
    {prods.map((p, i) => <div key={p.codigo} className="rounded bg-slate-50 p-2">
      <div className="flex justify-between gap-2"><p><b>{p.codigo}</b> {p.descripcion}</p><button type="button" className="text-red-700 underline" onClick={() => setProds((l) => l.filter((_, j) => j !== i))}>Quitar</button></div>
      <div className="mt-1 grid gap-2 sm:grid-cols-3">{CAMPOS.map(([k, n]) => <label key={k} className="flex flex-col text-slate-600">{n}<input className="rounded border px-2 py-1 text-slate-900" value={p[k]} onChange={(e) => poner(i, k, e.target.value)} /></label>)}
        <label className="flex flex-col text-slate-600">Se vende por<select className="rounded border px-2 py-1 text-slate-900" value={p.unidad} onChange={(e) => poner(i, 'unidad', e.target.value)}><option value="">Sin indicar</option><option value="unidad">Unidad</option><option value="juego">Juego</option><option value="kit">Kit</option></select></label></div>
    </div>)}
    <label className="flex flex-col text-slate-600">Nota (opcional)<input className="rounded border px-2 py-1 text-slate-900" maxLength={400} value={nota} onChange={(e) => setNota(e.target.value)} /></label>
    {error && <p role="alert" className="text-red-700">{error}</p>}
    <div className="flex flex-wrap gap-2">
      <Button size="sm" disabled={ocupado || !prods.length} onClick={() => decidir('aprobar')}>{v.estado === 'identificada' ? 'Guardar corrección' : 'Aprobar'}</Button>
      <Button size="sm" variant="outline" disabled={ocupado} onClick={() => decidir('insuficiente')}>Información insuficiente</Button>
      <Button size="sm" variant="outline" disabled={ocupado} onClick={() => decidir('rechazar')}>Rechazar</Button></div>
  </article>;
}

export function VideosLuna({ BuscarProducto }) {
  const [estado, setEstado] = useState('pendiente');
  const [filas, setFilas] = useState(null);
  const [error, setError] = useState('');
  const cargar = async () => {
    const { data, error: e } = await supabase.rpc('luna326_videos', { p_estado: estado });
    setError(e ? (e.code === 'PGRST202' ? 'Todavía no está activado: falta aplicar la migración de la etapa 3.2.6-A.' : e.message) : ''); setFilas(e ? null : data || []);
  };
  useEffect(() => { setFilas(null); cargar(); }, [estado]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="space-y-2">
    <p className="text-xs text-slate-600">Luna no puede ver los videos que comparten por mensaje. Cuando apruebas el producto, la próxima vez que alguien mande ese mismo video lo reconoce y consulta precio y existencia de ese momento.</p>
    <select aria-label="Estado de los videos" className="rounded border px-2 py-1 text-xs" value={estado} onChange={(e) => setEstado(e.target.value)}>{ESTADOS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
    {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
    {filas && !filas.length && <p className="text-xs text-slate-500">No hay videos en esta lista.</p>}
    {(filas || []).map((v) => <Video key={v.id + v.actualizado_en} v={v} BuscarProducto={BuscarProducto} onListo={cargar} />)}
  </div>;
}
