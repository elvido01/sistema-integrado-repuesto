// ============================================================
// EmbudoCrm — el embudo de ventas que se mueve solo
// ------------------------------------------------------------
// (07/10/2026) Cada 10 minutos el clasificador (Edge Function
// crm-clasificar, gpt-4o-mini) lee las conversaciones con mensajes nuevos y
// pone a cada cliente en su etapa. Aqui solo se mira y, si hace falta, se
// corrige a mano (crm_mover_etapa): lo movido por una persona se respeta 48 h.
//
// Arriba sale "lo que pidieron y no teníamos": las conversaciones perdidas
// porque la tienda no tenía la pieza. Es demanda que se fue.
//
// (12/11/2026) Idea del video del "ARM":
// · "Dónde se te caen las ventas": el embudo del período en números y el
//   paso con peor conversión (sql/crm_reporte_embudo.sql). El mismo resumen
//   llega por Telegram los lunes (semana) y el día 1 (mes).
// · En cada tarjeta, para CUÁNDO lo necesita y CUÁNTO quiere gastar (el
//   clasificador los saca de la conversación; "no_dice" no se muestra).
//
// (28/11/2026) TABLERO DE ETAPAS: el mismo tablero, ahora también como
// página propia (CRM → Tablero de etapas), para venderlo con el Agente IA:
// · se ARRASTRA la tarjeta a otra columna (o se cambia en su selector);
// · la empresa ACTIVA (antes profiles.tenant_id: con varias empresas salía
//   la de la ficha, no la escogida);
// · entran también las conversaciones que el clasificador no ha leído (en
//   las empresas sin clasificador salía vacío): quedan en "Nuevo";
// · filtro por red y buscador;
// · con el agente en automático, cada tarjeta deja pausarlo/reanudarlo.
// ============================================================
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { formatDistanceToNow } from 'date-fns';
import { es } from 'date-fns/locale';
import { Loader2, RefreshCw, MessageCircle, Flame, PackageX, TrendingDown, Search, Bot, PauseCircle, PlayCircle } from 'lucide-react';
import { supabase } from '@/lib/customSupabaseClient';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { useToast } from '@/components/ui/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

const ETAPAS = [
  { value: 'nuevo', label: 'Nuevo', color: 'bg-slate-100 text-slate-700', borde: 'border-slate-300' },
  { value: 'interesado', label: 'Interesado', color: 'bg-sky-100 text-sky-800', borde: 'border-sky-300' },
  { value: 'cotizado', label: 'Cotizado', color: 'bg-violet-100 text-violet-800', borde: 'border-violet-300' },
  { value: 'listo_para_comprar', label: 'Listo para comprar', color: 'bg-amber-100 text-amber-800', borde: 'border-amber-400' },
  { value: 'ganado', label: 'Ganado', color: 'bg-emerald-100 text-emerald-800', borde: 'border-emerald-400' },
  { value: 'perdido', label: 'Perdido', color: 'bg-rose-100 text-rose-800', borde: 'border-rose-300' },
  { value: 'spam', label: 'Spam', color: 'bg-zinc-100 text-zinc-500', borde: 'border-zinc-300' },
];
const COLUMNAS = ETAPAS.filter((e) => e.value !== 'spam');
const RED = { whatsapp: 'WhatsApp', instagram: 'Instagram', facebook: 'Messenger', tiktok: 'TikTok', youtube: 'YouTube' };

const CUANDO = { hoy: '⏱ Lo necesita hoy', esta_semana: '📅 Esta semana', sin_prisa: '🐢 Sin prisa' };
const PRESUPUESTO = { economico: '💲 Busca económico', original: '⭐ Quiere original' };
const pct = (a, b) => (b > 0 ? Math.round((100 * a) / b) : null);
const minutos = (m) => {
  if (m == null) return '—';
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return h < 48 ? `${h} h` : `${Math.round(h / 24)} días`;
};
const norm = (v) => String(v || '').toLowerCase().trim();

const hace = (f) => {
  try { return f ? formatDistanceToNow(new Date(f), { addSuffix: true, locale: es }) : ''; } catch { return ''; }
};

// ── El tablero (sirve en el diálogo del Sales Hub y en su página) ──
export function TableroEtapas({ activo = true, onAbrirConversacion }) {
  const { tenantId } = useAuth();
  const { toast } = useToast();
  const [dias, setDias] = useState(30);
  const [filas, setFilas] = useState([]);
  const [cargando, setCargando] = useState(false);
  const [reporte, setReporte] = useState(null);
  const [red, setRed] = useState('');
  const [q, setQ] = useState('');
  const [arrastrando, setArrastrando] = useState(null);
  const [sobre, setSobre] = useState(null);
  const [agente, setAgente] = useState(null);

  const cargar = useCallback(async () => {
    if (!tenantId) { setFilas([]); return; }
    setCargando(true);
    const desde = new Date(Date.now() - dias * 86400000).toISOString();
    const { data, error } = await supabase
      .from('sales_conversations')
      .select('id, platform, customer_name, customer_phone, etapa, etapa_motivo, etapa_cambiada_at, lead_score, clasificacion, clasificado_at, last_user_message_at, crm_whatsapp_conversation_id, metadata')
      .eq('tenant_id', tenantId)
      .gte('last_user_message_at', desde)
      .order('lead_score', { ascending: false, nullsFirst: false })
      .order('last_user_message_at', { ascending: false })
      .limit(500);
    if (error) toast({ variant: 'destructive', title: 'No se pudo cargar el tablero', description: error.message });
    else setFilas(data || []);
    // El resumen y el agente van aparte: si fallan, el tablero se sigue viendo.
    const [{ data: rep, error: eRep }, { data: ag }] = await Promise.all([
      supabase.rpc('crm_reporte_embudo_mio', { p_dias: dias }),
      supabase.rpc('crm_agente_estado'),
    ]);
    setReporte(eRep ? null : rep);
    setAgente(ag || null);
    setCargando(false);
  }, [tenantId, dias, toast]);

  useEffect(() => { if (activo) cargar(); }, [activo, cargar]);

  const visibles = useMemo(() => {
    const t = norm(q);
    return filas.filter((f) => {
      if (red && f.platform !== red) return false;
      if (!t) return true;
      const c = f.clasificacion || {};
      return [f.customer_name, f.customer_phone, c.producto, c.moto, c.resumen].some((v) => norm(v).includes(t));
    });
  }, [filas, red, q]);

  const porEtapa = useMemo(() => {
    const m = Object.fromEntries(ETAPAS.map((e) => [e.value, []]));
    for (const f of visibles) (m[f.etapa] || m.nuevo).push(f);
    return m;
  }, [visibles]);

  const noTeniamos = useMemo(
    () => filas.filter((f) => f.etapa === 'perdido' && /^no lo tenemos/i.test(f.etapa_motivo || '')),
    [filas],
  );

  const mover = async (fila, etapa) => {
    if (!fila || etapa === fila.etapa) return;
    const antes = filas;
    setFilas((prev) => prev.map((f) => (f.id === fila.id ? { ...f, etapa, etapa_motivo: 'Movida a mano' } : f)));
    const { error } = await supabase.rpc('crm_mover_etapa', { p_conversation_id: fila.id, p_etapa: etapa });
    if (error) {
      setFilas(antes);
      toast({ variant: 'destructive', title: 'No se pudo mover', description: error.message });
    }
  };

  const agenteAutomatico = ['auto_limitado', 'auto'].includes(agente?.modo);
  const canalesAgente = agente?.canales || [];
  const pausar = async (fila, pausado) => {
    const { error } = await supabase.rpc('crm_agente_pausar', { p_conversation_id: fila.id, p_pausado: pausado });
    if (error) { toast({ variant: 'destructive', title: 'No se pudo cambiar', description: error.message }); return; }
    setFilas((prev) => prev.map((f) => (f.id === fila.id ? { ...f, metadata: { ...(f.metadata || {}), agente_pausado: pausado } } : f)));
    toast({ title: pausado ? 'Agente pausado en esta conversación' : 'El agente vuelve a contestar aquí', description: pausado ? undefined : 'Desde ya, aunque una persona haya escrito hace poco.' });
  };

  const soltar = (etapa) => {
    const fila = filas.find((f) => f.id === arrastrando);
    setArrastrando(null);
    setSobre(null);
    mover(fila, etapa);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="absolute left-2 top-2 h-4 w-4 text-slate-400" />
          <Input className="h-8 w-56 pl-7 text-xs" placeholder="Buscar cliente, pieza o moto…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select value={red} onChange={(e) => setRed(e.target.value)} className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs">
          <option value="">Todas las redes</option>
          {Object.entries(RED).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select value={dias} onChange={(e) => setDias(Number(e.target.value))} className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs">
          <option value={7}>Últimos 7 días</option>
          <option value={30}>Últimos 30 días</option>
          <option value={60}>Últimos 60 días</option>
        </select>
        <Button variant="outline" size="sm" onClick={cargar} disabled={cargando}>
          <RefreshCw className={`h-4 w-4 ${cargando ? 'animate-spin' : ''}`} />
        </Button>
        <span className="text-[11px] text-slate-500">
          Arrastra una tarjeta a otra columna para cambiarla de etapa. Lo que muevas a mano se respeta 48 horas.
          {porEtapa.spam.length ? ` · ${porEtapa.spam.length} spam escondido.` : ''}
        </span>
      </div>

      {reporte && reporte.llegaron > 0 && (() => {
        const r = reporte;
        const pasos = [
          { k: 'llegaron', label: 'Escribieron', n: r.llegaron },
          { k: 'contestar', label: 'Contestados', n: r.contestadas, de: r.llegaron },
          { k: 'preguntaron', label: 'Pidieron pieza', n: r.preguntaron },
          { k: 'precio', label: 'Con precio', n: r.cotizados, de: r.preguntaron },
          { k: 'listos', label: 'Listos', n: r.listos },
          { k: 'cierre', label: 'Compraron', n: r.ganados, de: r.cotizados },
        ];
        const flojo = r.paso_flojo?.paso;
        return (
          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
            <div className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              <span className="flex items-center gap-1.5 font-bold text-slate-800">
                <TrendingDown className="h-4 w-4 text-rose-500" /> Dónde se te caen las ventas
              </span>
              {r.paso_flojo && (
                <span className="rounded-full bg-rose-100 px-2 py-0.5 font-semibold text-rose-800">
                  Paso más flojo: {r.paso_flojo.nombre} ({r.paso_flojo.pasaron} de {r.paso_flojo.base}, {r.paso_flojo.pct}%)
                </span>
              )}
              {r.sin_contestar > 0 && (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-800">
                  {r.sin_contestar} esperando respuesta (últimas 48 h)
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-stretch gap-1">
              {pasos.map((p, i) => {
                const porc = p.de != null ? pct(p.n, p.de) : null;
                const malo = flojo && p.k === flojo;
                return (
                  <React.Fragment key={p.k}>
                    {i > 0 && <span className="self-center text-slate-300">›</span>}
                    <div className={`min-w-[5.5rem] rounded-md border px-2 py-1 text-center ${malo ? 'border-rose-300 bg-rose-50' : 'border-slate-200 bg-slate-50'}`}>
                      <div className="text-base font-black text-slate-900">{p.n}</div>
                      <div className="text-[10px] text-slate-600">{p.label}{porc != null ? ` · ${porc}%` : ''}</div>
                    </div>
                  </React.Fragment>
                );
              })}
            </div>
            <div className="mt-1.5 text-[11px] text-slate-500">
              Primera respuesta: la mitad en {minutos(r.mediana_min)}
              {r.medidas_resp > 0 ? ` · ${pct(r.en_15min, r.medidas_resp)}% en 15 min o menos` : ''}
              {r.mediana_min_ig != null ? ` · Instagram/Messenger: ${minutos(r.mediana_min_ig)}` : ''}
              {r.dijeron_cuando > 0 ? ` · ${r.dijeron_cuando} dijeron para cuándo (${r.para_hoy} para hoy)` : ''}
              {' '}· sin TikTok (el espejo no trae la hora real).
            </div>
          </div>
        );
      })()}

      {noTeniamos.length > 0 && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2">
          <div className="mb-1 flex items-center gap-1.5 text-xs font-bold text-rose-800">
            <PackageX className="h-4 w-4" /> Lo que pidieron y no teníamos ({noTeniamos.length})
          </div>
          <div className="flex flex-wrap gap-1.5">
            {noTeniamos.map((f) => (
              <span key={f.id} className="rounded-full border border-rose-200 bg-white px-2 py-0.5 text-[11px] text-rose-900" title={f.clasificacion?.resumen || ''}>
                {(f.etapa_motivo || '').replace(/^no lo tenemos:\s*/i, '')}
                {f.clasificacion?.moto ? ` · ${f.clasificacion.moto}` : ''}
              </span>
            ))}
          </div>
        </div>
      )}

      {cargando && !filas.length ? (
        <div className="flex flex-1 items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-slate-400" /></div>
      ) : (
        <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto pb-2">
          {COLUMNAS.map((col) => (
            <div
              key={col.value}
              className={`flex w-64 min-w-[16rem] flex-col rounded-lg transition-colors ${sobre === col.value ? 'bg-blue-50 ring-2 ring-blue-300' : 'bg-slate-50'}`}
              onDragOver={(e) => { if (arrastrando) { e.preventDefault(); setSobre(col.value); } }}
              onDragLeave={() => setSobre((s) => (s === col.value ? null : s))}
              onDrop={(e) => { e.preventDefault(); soltar(col.value); }}
            >
              <div className={`flex items-center justify-between rounded-t-lg px-3 py-2 text-xs font-bold ${col.color}`}>
                <span>{col.label}</span>
                <span>{porEtapa[col.value].length}</span>
              </div>
              <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-2">
                {porEtapa[col.value].map((f) => {
                  const c = f.clasificacion || {};
                  const pausado = f.metadata?.agente_pausado === true;
                  const conAgente = agenteAutomatico && canalesAgente.includes(f.platform);
                  return (
                    <div
                      key={f.id}
                      draggable
                      onDragStart={(e) => { setArrastrando(f.id); e.dataTransfer.effectAllowed = 'move'; }}
                      onDragEnd={() => { setArrastrando(null); setSobre(null); }}
                      className={`cursor-grab rounded-md border-l-4 ${col.borde} bg-white p-2 text-xs shadow-sm active:cursor-grabbing ${arrastrando === f.id ? 'opacity-50' : ''}`}
                    >
                      <div className="flex items-start justify-between gap-1">
                        <div className="min-w-0">
                          <div className="truncate font-semibold text-slate-900">{f.customer_name || f.customer_phone || 'Cliente'}</div>
                          <div className="text-[10px] text-slate-500">{RED[f.platform] || f.platform} · {hace(f.last_user_message_at)}</div>
                        </div>
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${f.lead_score >= 70 ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600'}`}
                          title="Qué tan cerca está de comprar (0-100)"
                        >
                          {f.lead_score ?? 0}
                        </span>
                      </div>
                      {(c.producto || c.moto) && (
                        <div className="mt-1 font-medium text-slate-800">{[c.producto, c.moto].filter(Boolean).join(' · ')}</div>
                      )}
                      {(CUANDO[c.cuando] || PRESUPUESTO[c.presupuesto] || c.presupuesto_detalle) && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {CUANDO[c.cuando] && (
                            <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${c.cuando === 'hoy' ? 'bg-rose-100 text-rose-800' : 'bg-slate-100 text-slate-700'}`}>{CUANDO[c.cuando]}</span>
                          )}
                          {(PRESUPUESTO[c.presupuesto] || c.presupuesto_detalle) && (
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                              {c.presupuesto === 'monto' || !PRESUPUESTO[c.presupuesto] ? `💲 ${c.presupuesto_detalle}` : PRESUPUESTO[c.presupuesto]}
                            </span>
                          )}
                        </div>
                      )}
                      {c.resumen && <div className="mt-1 text-slate-600">{c.resumen}</div>}
                      {!f.clasificado_at && !c.resumen && <div className="mt-1 text-[10px] italic text-slate-400">Sin leer por el clasificador</div>}
                      {c.siguiente_paso && <div className="mt-1 text-[11px] font-medium text-emerald-700">→ {c.siguiente_paso}</div>}
                      {c.urgente && <div className="mt-1 text-[10px] font-bold text-rose-600">⚠ Urgente</div>}
                      {conAgente && (
                        <div className={`mt-1 flex items-center justify-between gap-1 rounded px-1.5 py-0.5 text-[10px] ${pausado ? 'bg-slate-100 text-slate-600' : 'bg-blue-50 text-blue-800'}`}>
                          <span className="flex items-center gap-1"><Bot className="h-3 w-3" />{pausado ? 'Agente pausado aquí' : 'El agente contesta aquí'}</span>
                          <span className="flex items-center gap-2">
                            {/* Devolver: el agente vuelve a contestar aunque una persona haya escrito hace poco (no espera las 6 h). */}
                            {!pausado && (
                              <button type="button" className="font-semibold hover:underline" title="El agente vuelve a contestar aquí ya, sin esperar 6 horas desde lo último que escribió una persona" onClick={() => pausar(f, false)}>Devolver</button>
                            )}
                            <button type="button" className="flex items-center gap-0.5 font-semibold hover:underline" onClick={() => pausar(f, !pausado)}>
                              {pausado ? <><PlayCircle className="h-3 w-3" />Reanudar</> : <><PauseCircle className="h-3 w-3" />Pausar</>}
                            </button>
                          </span>
                        </div>
                      )}
                      <div className="mt-2 flex items-center gap-1">
                        <select
                          value={f.etapa}
                          onChange={(e) => mover(f, e.target.value)}
                          className="h-7 min-w-0 flex-1 rounded border border-slate-200 bg-white px-1 text-[11px]"
                          title="Cambiar la etapa a mano"
                        >
                          {ETAPAS.map((e) => <option key={e.value} value={e.value}>{e.label}</option>)}
                        </select>
                        {onAbrirConversacion && (
                          <Button size="icon" variant="ghost" className="h-7 w-7" title="Abrir la conversación" onClick={() => onAbrirConversacion(f)}>
                            <MessageCircle className="h-4 w-4 text-emerald-600" />
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
                {!porEtapa[col.value].length && <div className="py-6 text-center text-[11px] text-slate-400">{sobre === col.value ? 'Suelta aquí' : 'Nadie aquí'}</div>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── El diálogo del Sales Hub (como siempre) ──
export default function EmbudoCrm({ open, onOpenChange, onAbrirConversacion }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[min(1400px,96vw)] h-[90vh] flex flex-col gap-3 p-4">
        <DialogHeader className="space-y-1">
          <DialogTitle className="flex items-center gap-2 pr-8">
            <Flame className="h-5 w-5 text-amber-500" /> Embudo de ventas
          </DialogTitle>
          <DialogDescription className="text-xs">
            Hermes lee cada conversación con mensajes nuevos cada 10 minutos y la pone en su etapa. Si una está mal, arrástrala a su columna.
          </DialogDescription>
        </DialogHeader>
        <TableroEtapas activo={open} onAbrirConversacion={onAbrirConversacion} />
      </DialogContent>
    </Dialog>
  );
}
