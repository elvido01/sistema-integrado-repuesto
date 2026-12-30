// (30/12/2026) Luna 3.2.6 — «Oportunidades sin atender» (primera versión: TikTok). Lee las conversaciones de la empresa (RLS) y dice qué
// quedó pendiente con el mismo clasificador del agente. NO envía, no asigna y no guarda nada en la base: asignar y resolver quedan en esta
// pantalla hasta que se autorice sql/luna_326_canales.sql.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { usePanels } from '@/contexts/PanelContext';
import { Button } from '@/components/ui/button';
import { RefreshCw } from 'lucide-react';
import { filaDe, ordenarFilas, espera, FILTROS } from '../../../supabase/functions/_shared/luna326/bandeja.mjs';

const DIAS = 30;
const COLOR = { alta: 'bg-red-100 text-red-800', media: 'bg-amber-100 text-amber-800', baja: 'bg-slate-100 text-slate-700', ninguna: 'bg-slate-50 text-slate-500' };
const fecha = (t) => (t ? new Date(t).toLocaleString('es-DO', { timeZone: 'America/Santo_Domingo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
const pesos = (n) => 'RD$' + Number(n || 0).toLocaleString('es-DO', { minimumFractionDigits: 2 });

export default function OportunidadesLuna({ tenantId }) {
  const { openPanel } = usePanels();
  const [datos, setDatos] = useState([]);
  const [personas, setPersonas] = useState([]);
  const [filtro, setFiltro] = useState('todas');
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');
  const [local, setLocal] = useState({}); // { [conversación]: { resuelta, responsable, busqueda } } — solo en esta pantalla

  const cargar = useCallback(async () => {
    setCargando(true); setError('');
    try {
      const { data: convs, error: e1 } = await supabase.from('sales_conversations').select('id, platform, customer_name, assigned_to, last_message_at, metadata')
        .eq('tenant_id', tenantId).eq('platform', 'tiktok').gte('last_message_at', new Date(Date.now() - DIAS * 864e5).toISOString()).order('last_message_at', { ascending: false }).limit(60);
      if (e1) throw e1;
      const ids = (convs || []).map((c) => c.id);
      const [porConv, { data: accs }, { data: gente }] = await Promise.all([
        Promise.all(ids.map(async (id) => {
          const { data, error: e } = await supabase.from('sales_messages').select('id, conversation_id, sender_type, message_type, message_text, media_url, status, raw_data, external_message_id, enviado_en, created_at')
            .eq('conversation_id', id).order('created_at', { ascending: false }).limit(60);
          if (e) throw e;
          return [id, (data || []).sort((a, b) => Date.parse(a.enviado_en || a.created_at) - Date.parse(b.enviado_en || b.created_at))];
        })),
        ids.length ? supabase.from('crm_agente_acciones').select('conversation_id, decision, motivo, created_at').in('conversation_id', ids).order('created_at', { ascending: false }).limit(500) : { data: [] },
        supabase.from('profiles').select('id, full_name').eq('tenant_id', tenantId).order('full_name').limit(100),
      ]);
      const mapa = new Map(porConv);
      setPersonas(gente || []);
      setDatos((convs || []).map((conv) => ({ conv, mensajes: mapa.get(conv.id) || [], accion: (accs || []).find((a) => a.conversation_id === conv.id) || null })));
    } catch (e) { setError(e?.message || String(e)); } finally { setCargando(false); }
  }, [tenantId]);
  useEffect(() => { cargar(); }, [cargar]);

  const responsables = useMemo(() => new Map(personas.map((p) => [p.id, p.full_name || 'Sin nombre'])), [personas]);
  const filas = useMemo(() => ordenarFilas(datos.map((d) => filaDe({ ...d, responsables, resuelta: local[d.conv.id]?.resuelta || null }))), [datos, responsables, local]);
  const visibles = filas.filter(FILTROS.find((f) => f[0] === filtro)[2]);
  const poner = (id, x) => setLocal((l) => ({ ...l, [id]: { ...(l[id] || {}), ...x } }));

  // Inventario de hoy, solo lectura (incluye agotados). No dice que le sirva a la moto.
  const buscar = async (f) => {
    const termino = window.prompt('¿Qué pieza busco en el inventario?', f.producto || '');
    if (!termino?.trim()) return;
    const { data, error: e } = await supabase.rpc('get_productos_paginados', { p_limit: 6, p_offset: 0, p_search_term: termino.trim(), p_marca_filter: null, p_modelo_filter: null, p_include_zero_stock: true });
    poner(f.id, { busqueda: { termino: termino.trim(), error: e?.message || null, productos: data || [] } });
  };

  return (
    <details className="rounded-xl border bg-white p-4 text-sm" open>
      <summary className="cursor-pointer font-semibold text-slate-800">Oportunidades sin atender · TikTok ({filas.filter((f) => f.abierta).length} abiertas)</summary>
      <p className="my-2 text-xs text-slate-600">Últimos {DIAS} días. Aquí no se envía nada: abre la conversación para contestar. Asignar y marcar resuelta todavía no se guardan (se pierden al salir).</p>
      <div className="flex flex-wrap items-center gap-1">
        {FILTROS.map(([k, n, fn]) => <button key={k} type="button" onClick={() => setFiltro(k)} className={`rounded-full border px-2 py-1 text-xs ${filtro === k ? 'bg-slate-800 text-white' : 'bg-white'}`}>{n} ({filas.filter(fn).length})</button>)}
        <Button variant="outline" size="sm" className="ml-auto" onClick={cargar} disabled={cargando}><RefreshCw className={`mr-1 h-4 w-4 ${cargando ? 'animate-spin' : ''}`} />Actualizar</Button>
      </div>
      {error && <p className="mt-2 text-xs text-red-700">No se pudo cargar: {error}</p>}
      {!cargando && !error && !visibles.length && <p className="mt-3 text-xs text-slate-500">No hay conversaciones en este filtro.</p>}
      {!!visibles.length && <div className="mt-2 overflow-x-auto"><table className="w-full min-w-[1100px] text-xs">
        <thead><tr className="border-b text-left text-slate-500">{['Canal', 'Fecha', 'Esperando', 'Última solicitud', 'Producto · moto', 'Estado', 'Responsable', 'Por qué no se atendió', 'Búsqueda', 'Qué hacer', ''].map((h, i) => <th key={i} className="p-1.5 font-medium">{h}</th>)}</tr></thead>
        <tbody>{visibles.map((f) => { const l = local[f.id] || {}; return (
          <tr key={f.id} className="border-b align-top">
            <td className="p-1.5">TikTok<br /><span className="text-slate-500">{f.cliente}</span></td>
            <td className="whitespace-nowrap p-1.5">{fecha(f.fecha)}</td>
            <td className="whitespace-nowrap p-1.5">{f.abierta ? espera(f.esperando_ms) : '—'}<br /><span className={`rounded px-1 ${COLOR[f.prioridad]}`}>{f.prioridad}</span></td>
            <td className="max-w-[200px] p-1.5">{f.ultima_solicitud || '—'}</td>
            <td className="p-1.5">{f.producto || (f.video_sin_identificar ? 'Video sin identificar' : '—')}{f.moto ? ` · ${f.moto}` : ''}</td>
            <td className="p-1.5" title={f.porque}>{f.etiqueta}{!f.ventana.ok && f.abierta && <><br /><span className="text-red-700">{f.ventana.motivo}</span></>}</td>
            <td className="p-1.5"><select className="max-w-[120px] rounded border" value={l.responsable || ''} onChange={(e) => poner(f.id, { responsable: e.target.value })}>
              <option value="">{f.responsable || 'Sin asignar'}</option>{personas.map((p) => <option key={p.id} value={p.id}>{p.full_name || 'Sin nombre'}</option>)}</select></td>
            <td className="max-w-[180px] p-1.5">{f.motivo_omision || '—'}</td>
            <td className="max-w-[230px] p-1.5">{l.busqueda ? <>{l.busqueda.error ? <span className="text-red-700">{l.busqueda.error}</span> : l.busqueda.productos.length ? l.busqueda.productos.map((p) => <p key={p.id || p.codigo}><b>{p.codigo}</b> {p.descripcion} · {Number(p.existencia) > 0 ? `${p.existencia} · ${pesos(p.precio)}` : 'agotado'}</p>) : `«${l.busqueda.termino}»: no aparece`}
              {!l.busqueda.error && !!l.busqueda.productos.length && <p className="text-slate-500">Confirma que le sirva a la moto.</p>}</> : '—'}</td>
            <td className="max-w-[180px] p-1.5">{f.accion || '—'}{f.sugerencia && <p className="mt-1 rounded bg-violet-50 p-1">Luna sugiere: {f.sugerencia}</p>}</td>
            <td className="space-y-1 whitespace-nowrap p-1.5">
              <button type="button" className="block text-blue-700 underline" onClick={() => openPanel('whatsapp-crm', { conversationId: f.id })}>Abrir conversación</button>
              <button type="button" className="block text-blue-700 underline" onClick={() => buscar(f)}>Revisar producto</button>
              <button type="button" className="block text-blue-700 underline" onClick={() => poner(f.id, { resuelta: l.resuelta ? null : Date.now() })}>{l.resuelta ? 'Reabrir' : 'Marcar resuelta'}</button>
              <button type="button" className="block cursor-not-allowed text-slate-400" disabled title="Escribiría al cliente: se habilita cuando se autorice TikTok">Pedir identificación</button>
            </td>
          </tr>); })}</tbody>
      </table></div>}
    </details>
  );
}
