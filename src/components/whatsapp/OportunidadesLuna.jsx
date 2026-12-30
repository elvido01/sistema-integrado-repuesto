// (30/12/2026) Luna 3.2.6-A — «Oportunidades sin atender» GUARDADA. Una fila por SOLICITUD (no por mensaje); quién puede qué lo decide la base
// (3.2.6-B: hace falta el permiso «Sales Hub»; administrador y supervisor: todas; vendedor: las suyas y las libres). Aquí NADA le escribe al cliente: se abre la conversación.
// Mientras la base no tenga sql/luna_326a_cierre.sql, el dueño o administrador ve la versión de solo lectura.
import React, { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { usePanels } from '@/contexts/PanelContext';
import { Button } from '@/components/ui/button';
import { RefreshCw } from 'lucide-react';
import OportunidadesLunaLectura from '@/components/whatsapp/OportunidadesLunaLectura';
import { ESTADOS_BANDEJA, permisosDe, espera } from '../../../supabase/functions/_shared/luna326/bandeja.mjs';

const COLOR = { alta: 'bg-red-100 text-red-800', media: 'bg-amber-100 text-amber-800' };
const CANALES = { tiktok: 'TikTok', whatsapp: 'WhatsApp', instagram: 'Instagram', facebook: 'Messenger' };
const ACCION = { creada: 'Creada', tomar: 'La tomó', asignar: 'Asignada', estado: 'Cambió el estado', resolver: 'Resuelta', descartar: 'Descartada', reabrir: 'Reabierta' };
const fecha = (t) => (t ? new Date(t).toLocaleString('es-DO', { timeZone: 'America/Santo_Domingo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
const pesos = (n) => 'RD$' + Number(n || 0).toLocaleString('es-DO', { minimumFractionDigits: 2 });
const noExiste = (e) => e?.code === 'PGRST202' || e?.code === '42883' || /could not find the function/i.test(e?.message || '');
const Enlace = ({ children, ...p }) => <button type="button" className="block text-left text-blue-700 underline" {...p}>{children}</button>;

export default function OportunidadesLuna({ tenantId, esAdmin = false }) {
  const { openPanel } = usePanels();
  const [d, setD] = useState(null);
  const [sinBase, setSinBase] = useState(false);
  const [sinPermiso, setSinPermiso] = useState(false);
  const [canal, setCanal] = useState('');
  const [estado, setEstado] = useState('abiertas');
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(false);
  const [ocupada, setOcupada] = useState(null);
  const [cierre, setCierre] = useState(null); // { id, accion, motivo }
  const [ver, setVer] = useState(null);
  const [busquedas, setBusquedas] = useState({});

  const cargar = useCallback(async () => {
    setCargando(true); setError('');
    const { data, error: e } = await supabase.rpc('luna326_oportunidades', { p_canal: null, p_cuales: 'todas' });
    if (e) { setD(null); if (noExiste(e)) setSinBase(true); else if (e.code === '42501') setSinPermiso(true); else setError(e.message); } else { setSinPermiso(false); setD(data); }
    setCargando(false);
  }, []);
  useEffect(() => { cargar(); }, [cargar, tenantId]);

  if (sinBase) return esAdmin ? <OportunidadesLunaLectura tenantId={tenantId} /> : null;
  if (sinPermiso) return null; // la base dijo que esta persona no tiene el CRM: ni el título
  const accion = async (f, a, p = {}) => {
    setOcupada(f.id); setError('');
    const { data, error: e } = await supabase.rpc('luna326_oportunidad_accion', { p_id: f.id, p_accion: a, p });
    if (e) setError(e.message); else if (!data?.ok) setError('No se guardó.'); else setCierre(null);
    await cargar(); if (e) setError(e.message);
    setOcupada(null);
  };
  // Inventario de hoy, solo lectura (incluye agotados). No dice que le sirva a la moto.
  const buscar = async (f) => {
    const termino = window.prompt('¿Qué pieza busco en el inventario?', f.pieza || '')?.trim();
    if (!termino) return;
    const { data, error: e } = await supabase.rpc('get_productos_paginados', { p_limit: 6, p_offset: 0, p_search_term: termino, p_marca_filter: null, p_modelo_filter: null, p_include_zero_stock: true });
    setBusquedas((b) => ({ ...b, [f.id]: { termino, error: e?.message, productos: data || [] } })); setVer(f.id);
  };
  const todas = d?.filas || [], delCanal = todas.filter((f) => !canal || f.canal === canal);
  const pasa = { abiertas: (f) => f.abierta, mias: (f) => f.abierta && f.responsable === d?.yo, sin_dueno: (f) => f.abierta && !f.responsable }, visibles = delCanal.filter(pasa[estado] || ((f) => f.estado === estado));
  const opcion = (k, n) => <option key={k} value={k}>{n} ({delCanal.filter(pasa[k] || ((f) => f.estado === k)).length})</option>;

  return (
    <details className="rounded-xl border bg-white p-4 text-sm" open>
      <summary className="cursor-pointer font-semibold text-slate-800">Oportunidades sin atender ({todas.filter((f) => f.abierta).length} abiertas)</summary>
      <p className="my-2 text-xs text-slate-600">Aquí no se envía nada: abre la conversación para contestar. Lo que asignes o resuelvas queda guardado con tu nombre.</p>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <select aria-label="Canal" className="rounded border px-2 py-1" value={canal} onChange={(e) => setCanal(e.target.value)}><option value="">Todos los canales</option>{[...new Set(todas.map((f) => f.canal))].map((c) => <option key={c} value={c}>{CANALES[c] || c}</option>)}</select>
        <select aria-label="Estado" className="rounded border px-2 py-1" value={estado} onChange={(e) => setEstado(e.target.value)}>{opcion('abiertas', 'Abiertas')}{opcion('mias', 'Asignadas a mí')}{opcion('sin_dueno', 'Sin responsable')}{Object.entries(ESTADOS_BANDEJA).map(([k, n]) => opcion(k, n))}</select>
        <Button variant="outline" size="sm" className="ml-auto" onClick={cargar} disabled={cargando}><RefreshCw className={`mr-1 h-4 w-4 ${cargando ? 'animate-spin' : ''}`} />Actualizar</Button>
      </div>
      {error && <p role="alert" className="mt-2 text-xs text-red-700">{error}</p>}
      {d && !visibles.length && <p className="mt-3 text-xs text-slate-500">No hay solicitudes en este filtro.</p>}
      <ul className="mt-2 divide-y">{visibles.map((f) => { const p = permisosDe(d.papel, f, d.yo, d.edita), b = busquedas[f.id], abierto = ver === f.id, off = ocupada === f.id; return (
        <li key={f.id} data-oportunidad={f.id} className="grid gap-3 py-3 text-xs md:grid-cols-[1.4fr_1.6fr_1.2fr_auto]">
          <div>
            <p className="font-semibold text-slate-800">{f.pieza || 'Pieza sin identificar'}{f.moto ? ` · ${f.moto}` : ''}</p>
            <p className="text-slate-600">{f.cliente} · {CANALES[f.canal] || f.canal}</p>
            <p className="mt-1 text-slate-500">{f.abierta ? <>Espera {espera(Date.now() - Date.parse(f.creada_en))} {COLOR[f.prioridad] && <span className={`rounded px-1 ${COLOR[f.prioridad]}`}>{f.prioridad}</span>}</> : <>{fecha(f.resuelta_en)} · {f.resuelta_por_nombre || '—'}</>}</p>
          </div>
          <div>
            <p>«{f.solicitud || '—'}»</p>
            {f.motivo_resolucion && !f.abierta && <p className="mt-1 text-slate-600">Motivo: {f.motivo_resolucion}</p>}
            {f.motivo_omision && f.abierta && <p className="mt-1 text-slate-500">{f.motivo_omision}</p>}
            {f.sugerencia?.texto && <p className="mt-1 rounded bg-violet-50 p-1.5">Luna sugiere: {f.sugerencia.texto}</p>}
          </div>
          <div className="space-y-1">
            {p.estado ? <select aria-label="Estado de la solicitud" className="w-full rounded border px-1 py-1" disabled={off} value={f.estado} onChange={(e) => accion(f, 'estado', { estado: e.target.value })}>
              {Object.entries(ESTADOS_BANDEJA).filter(([k]) => k === f.estado || !['resuelta', 'descartada', 'envio_fallido'].includes(k)).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select> : <p className="font-medium">{ESTADOS_BANDEJA[f.estado] || f.estado}</p>}
            {p.asignar ? <select aria-label="Responsable" className="w-full rounded border px-1 py-1" disabled={off} value={f.responsable || ''} onChange={(e) => accion(f, 'asignar', { responsable: e.target.value })}>
              <option value="">Sin responsable</option>{d.personas.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select> : <p className="text-slate-600">{f.responsable_nombre || 'Sin responsable'}</p>}
          </div>
          <div className="space-y-1 whitespace-nowrap">
            <Enlace onClick={() => openPanel('whatsapp-crm', { conversationId: f.conversation_id })}>Abrir conversación</Enlace>
            <Enlace onClick={() => setVer(abierto ? null : f.id)}>{abierto ? 'Ocultar detalle' : 'Ver detalle'}</Enlace>
            <Enlace onClick={() => buscar(f)}>Buscar en inventario</Enlace>
            {p.tomar && <Enlace disabled={off} onClick={() => accion(f, 'tomar')}>Tomarla</Enlace>}
            {p.resolver && <Enlace disabled={off} onClick={() => setCierre({ id: f.id, accion: 'resolver', motivo: '' })}>Marcar resuelta</Enlace>}
            {p.descartar && <Enlace disabled={off} onClick={() => setCierre({ id: f.id, accion: 'descartar', motivo: '' })}>Descartar</Enlace>}
            {p.reabrir && <Enlace disabled={off} onClick={() => accion(f, 'reabrir')}>Reabrir</Enlace>}
          </div>
          {cierre?.id === f.id && <form className="flex flex-wrap items-center gap-2 rounded bg-slate-50 p-2 md:col-span-4" onSubmit={(e) => { e.preventDefault(); accion(f, cierre.accion, { motivo: cierre.motivo }); }}>
            <label className="flex flex-1 items-center gap-2">{cierre.accion === 'resolver' ? '¿Cómo se resolvió?' : '¿Por qué se descarta?'}<input autoFocus aria-label="Motivo" className="min-w-[200px] flex-1 rounded border px-2 py-1" maxLength={400} value={cierre.motivo} onChange={(e) => setCierre({ ...cierre, motivo: e.target.value })} /></label>
            <Button type="submit" size="sm" disabled={off || !cierre.motivo.trim()}>Guardar</Button><Button type="button" size="sm" variant="ghost" onClick={() => setCierre(null)}>Cancelar</Button></form>}
          {abierto && <div className="grid gap-3 rounded bg-slate-50 p-2 md:col-span-4 md:grid-cols-3">
            <div><p className="font-semibold">Lo que encontró Luna</p>{(f.hallazgos || []).length ? f.hallazgos.slice(0, 6).map((h, i) => <p key={i}><b>{h.codigo}</b> {h.descripcion} · {Number(h.existencia) > 0 ? 'había existencia' : 'agotado'}</p>) : <p className="text-slate-500">Nada en el inventario.</p>}
              {!!(f.dato_faltante || []).length && <p className="mt-1">Falta: {f.dato_faltante.join(', ')}</p>}{f.accion_recomendada && <p className="mt-1">Qué hacer: {f.accion_recomendada}</p>}</div>
            <div><p className="font-semibold">Inventario de hoy</p>{!b ? <p className="text-slate-500">Usa «Buscar en inventario».</p> : b.error ? <p className="text-red-700">{b.error}</p> : !b.productos.length ? <p>«{b.termino}»: no aparece.</p> : <>{b.productos.map((x) => <p key={x.id || x.codigo}><b>{x.codigo}</b> {x.descripcion} · {Number(x.existencia) > 0 ? `${x.existencia} · ${pesos(x.precio)}` : 'agotado'}</p>)}<p className="text-slate-500">Confirma que le sirva a la moto.</p></>}</div>
            <div><p className="font-semibold">Historial</p>{(f.historial || []).map((h, i) => <p key={i}>{fecha(h.en)} · {ACCION[h.accion] || h.accion}{h.a ? ` a ${h.a}` : ''}{h.antes && h.antes !== h.despues ? `: ${ESTADOS_BANDEJA[h.antes] || h.antes} → ${ESTADOS_BANDEJA[h.despues] || h.despues}` : ''}{h.por ? ` · ${h.por}` : ' · Luna'}{h.motivo ? ` · ${h.motivo}` : ''}</p>)}</div>
          </div>}
        </li>); })}</ul>
    </details>
  );
}
