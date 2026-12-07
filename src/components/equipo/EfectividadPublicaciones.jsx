// ============================================================
// EfectividadPublicaciones — ¿qué publicación vende?
// ============================================================
// (10/10/2026) El dueño subió el presupuesto de IA a US$20/mes y quiere
// dedicar el esfuerzo a lo que vende. Por cada promoción: lo que costó, el
// alcance (Metricool) y las ventas de ESA pieza 7 días antes vs 7 días
// después de publicarla (rpc efectividad_publicaciones). No depende de que
// el cliente diga un código: funciona con o sin descuento.
// Solo con config_empresa.feat_medicion_publicaciones (hoy: Repuestos Morla).
// ============================================================
import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { BarChart3, ChevronDown, ChevronUp, Loader2, Repeat2 } from 'lucide-react';
import { useToast } from '@/components/ui/use-toast';
import { prefillDesdeBundle } from '@/lib/reusoPublicacion';
import { ganadorasParaRepetir, fechaRepetir, MIN_UDS_DESPUES } from '@/lib/repetirGanadoras';
import { compararGanchos, ganchoPorBundle, GANCHOS, MINIMO_PARA_COMPARAR } from '@/lib/compararGanchos';
import { porBundleNoSeguidores, pctNoSeguidores, resumenNoSeguidores, resumenInstagramDia } from '@/lib/publicoNoSeguidores';

const rd = (n) => `RD$${Math.round(Number(n) || 0).toLocaleString('es-DO')}`;
const num = (n) => (Number(n) || 0).toLocaleString('es-DO');
// (19/10/2026) El objetivo de cada pieza de la publicación diaria
// (sql/publicacion_diaria_objetivos.sql). Lo que hay que mirar es el alcance
// de las de educar y conversación contra las de venta.
const OBJETIVO = { venta: '💰 Venta', educativo: '📚 Educar', interaccion: '💬 Conversación', manual: '✋ A mano' };

// Lectura de una fila: cómo le fue a la pieza después de publicarla.
function efecto(r) {
  const dias = Number(r.dias_despues) || 0;
  if (dias < 3) return { txt: 'Muy pronto', cls: 'bg-slate-100 text-slate-500' };
  const a = Number(r.uds_dia_antes) || 0;
  const d = Number(r.uds_dia_despues) || 0;
  if (a === 0 && d === 0) return { txt: 'Sin ventas', cls: 'bg-slate-100 text-slate-600' };
  if (d > a * 1.2) return { txt: 'Subió', cls: 'bg-emerald-100 text-emerald-700' };
  if (d < a * 0.8) return { txt: 'Bajó', cls: 'bg-red-100 text-red-700' };
  return { txt: 'Igual', cls: 'bg-amber-50 text-amber-700' };
}

export function EfectividadPublicaciones({ onReusar = null }) {
  const { empresa } = useAuth();
  const { toast } = useToast();
  const [abriendo, setAbriendo] = useState(null);
  const activo = !!empresa?.feat_medicion_publicaciones;
  const [filas, setFilas] = useState(null);
  const [error, setError] = useState(null);
  const [abierto, setAbierto] = useState(true);

  useEffect(() => {
    if (!activo) return;
    let vivo = true;
    supabase.rpc('efectividad_publicaciones', { p_dias: 60 }).then(({ data, error: e }) => {
      if (!vivo) return;
      if (e) setError(e.message); else setFilas(data || []);
    });
    return () => { vivo = false; };
  }, [activo]);

  const resumen = useMemo(() => {
    if (!filas?.length) return null;
    const medibles = filas.filter((r) => Number(r.dias_despues) >= 3);
    const porGrupo = (clave) => {
      const g = {};
      for (const r of medibles) {
        const k = clave(r);
        g[k] ||= { n: 0, subio: 0, extra: 0, alcance: 0, costo: 0 };
        g[k].n += 1;
        if (efecto(r).txt === 'Subió') g[k].subio += 1;
        g[k].extra += (Number(r.ventas_despues) || 0) - (Number(r.ventas_antes) || 0);
        g[k].alcance += Number(r.alcance) || 0;
        g[k].costo += Number(r.costo_ia_usd) || 0;
      }
      return g;
    };
    return {
      costo: filas.reduce((s, r) => s + (Number(r.costo_ia_usd) || 0), 0),
      alcanceProm: Math.round(filas.reduce((s, r) => s + (Number(r.alcance) || 0), 0) / filas.length),
      medibles: medibles.length,
      subieron: medibles.filter((r) => efecto(r).txt === 'Subió').length,
      porDescuento: porGrupo((r) => (r.con_descuento ? 'Con descuento' : 'Sin descuento')),
      porFormato: porGrupo((r) => (r.formato === 'reel' ? 'Reel' : 'Imagen')),
      // Por objetivo cuenta TODAS (no solo las de 3+ días): el alcance se ve
      // desde el primer día; las ventas, en la columna de cada fila.
      porObjetivo: filas.reduce((g, r) => {
        const k = r.objetivo || 'manual';
        g[k] ||= { n: 0, alcance: 0, interacciones: 0 };
        g[k].n += 1;
        g[k].alcance += Number(r.alcance) || 0;
        g[k].interacciones += Number(r.interacciones) || 0;
        return g;
      }, {}),
    };
  }, [filas]);

  // (06/12/2026) Prueba de dos ganchos: qué gancho llevó cada promoción, leído del
  // nombre de sus archivos (solo lectura).
  const [porBundle, setPorBundle] = useState({});
  useEffect(() => {
    const ids = (filas || []).map((r) => r.bundle_id).filter(Boolean);
    if (!ids.length) return undefined;
    let vivo = true;
    supabase.from('hermes_publication_jobs').select('publication_bundle_id, image_url, media_url')
      .in('publication_bundle_id', ids)
      .then(({ data }) => { if (vivo) setPorBundle(ganchoPorBundle(data || [])); }, () => {});
    return () => { vivo = false; };
  }, [filas]);
  const ganchos = useMemo(() => compararGanchos(filas || [], porBundle), [filas, porBundle]);

  // (06/12/2026) ¿Llega a gente que no te sigue? Facebook da las vistas de
  // seguidores / no seguidores por publicación; Instagram solo los seguidores
  // ganados en feed e historias (rpc publico_no_seguidores, solo lectura).
  const [publico, setPublico] = useState({});
  useEffect(() => {
    if (!activo) return undefined;
    let vivo = true;
    supabase.rpc('publico_no_seguidores', { p_dias: 60 })
      .then(({ data }) => { if (vivo) setPublico(porBundleNoSeguidores(data || [])); }, () => {});
    return () => { vivo = false; };
  }, [activo]);
  const resumenPublico = useMemo(() => resumenNoSeguidores(publico), [publico]);
  // (07/12/2026) Instagram por día, de toda la cuenta (por publicación no lo da).
  const [igDia, setIgDia] = useState(null);
  useEffect(() => {
    if (!activo) return undefined;
    let vivo = true;
    supabase.rpc('ig_publico_por_dia', { p_dias: 30 })
      .then(({ data }) => { if (vivo) setIgDia(resumenInstagramDia(data || [])); }, () => {});
    return () => { vivo = false; };
  }, [activo]);

  // (06/12/2026) «Repite lo que funciona»: las que subieron las ventas de verdad
  // (2+ unidades después), para volver a publicarlas a las 3 semanas. Llena el
  // Paso 3 con el arte de esa promoción y texto nuevo; el dueño la programa.
  const ganadoras = useMemo(() => ganadorasParaRepetir(filas || []), [filas]);
  const repetir = async (r) => {
    if (!onReusar || abriendo) return;
    setAbriendo(r.bundle_id);
    const cuando = fechaRepetir(r.publicado_at);
    const { prefill, error: e } = await prefillDesdeBundle({
      bundleId: r.bundle_id, productoId: r.producto_id, programarPara: cuando, semilla: cuando || '',
    });
    setAbriendo(null);
    if (e) { toast({ variant: 'destructive', title: 'No se puede repetir', description: e }); return; }
    onReusar(prefill);
  };

  if (!activo) return null;


  return (
    <div className="mb-4 rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
      <button type="button" onClick={() => setAbierto((v) => !v)}
        className="mb-2 flex w-full flex-wrap items-center gap-x-3 gap-y-1 text-left">
        <span className="flex items-center gap-1.5 text-sm font-bold text-slate-800">
          <BarChart3 className="h-4 w-4 text-violet-600" />
          ¿Qué publicación vende?
        </span>
        <span className="flex-1 text-[11px] text-slate-500">
          Ventas de la pieza 7 días antes vs 7 días después de publicarla, con lo que costó y su alcance.
          Últimos 60 días.
        </span>
        {abierto ? <ChevronUp className="h-4 w-4 text-slate-400" /> : <ChevronDown className="h-4 w-4 text-slate-400" />}
      </button>

      {abierto && (
        <>
          {error && <p className="text-xs text-red-700">No se pudo cargar: {error}</p>}
          {!filas && !error && (
            <p className="flex items-center gap-2 text-xs text-slate-500"><Loader2 className="h-3 w-3 animate-spin" /> Calculando…</p>
          )}
          {filas && !filas.length && <p className="text-xs text-slate-500">Aún no hay promociones publicadas en estos 60 días.</p>}

          {resumen && (
            <div className="mb-3 grid grid-cols-2 gap-2 text-[11px] md:grid-cols-4">
              <div className="rounded-lg bg-slate-50 p-2">
                <p className="text-slate-500">Promociones</p>
                <p className="text-base font-bold text-slate-800">{filas.length}</p>
                <p className="text-slate-500">IA estimada: US${resumen.costo.toFixed(2)}</p>
              </div>
              <div className="rounded-lg bg-slate-50 p-2">
                <p className="text-slate-500">Alcance promedio</p>
                <p className="text-base font-bold text-slate-800">{num(resumen.alcanceProm)}</p>
                <p className="text-slate-500">personas por promoción</p>
              </div>
              <div className="rounded-lg bg-slate-50 p-2">
                <p className="text-slate-500">Subieron las ventas</p>
                <p className="text-base font-bold text-slate-800">{resumen.subieron} de {resumen.medibles}</p>
                <p className="text-slate-500">con 3+ días para medir</p>
              </div>
              <div className="rounded-lg bg-slate-50 p-2">
                <p className="mb-0.5 text-slate-500">Por tipo (subieron / medidas)</p>
                {[...Object.entries(resumen.porDescuento), ...Object.entries(resumen.porFormato)].map(([k, g]) => (
                  <p key={k} className="text-slate-700"><b>{k}:</b> {g.subio}/{g.n} · {g.extra >= 0 ? '+' : ''}{rd(g.extra)}</p>
                ))}
              </div>
            </div>
          )}

          {filas?.length > 0 && (
            <div className="mb-3 rounded-lg border border-sky-100 bg-sky-50/50 p-2 text-[11px] text-slate-700">
              <p className="font-semibold">¿Llega a gente que todavía no te sigue?</p>
              {igDia && (igDia.pctAlcance !== null || igDia.pctVistas !== null) && (
                <p>
                  Instagram (toda la cuenta, {igDia.dias} {igDia.dias === 1 ? 'día' : 'días'}):
                  {igDia.pctAlcance !== null && <> <b>{igDia.pctAlcance}%</b> de las personas alcanzadas no te siguen</>}
                  {igDia.pctAlcance !== null && igDia.pctVistas !== null && ' ·'}
                  {igDia.pctVistas !== null && <> <b>{igDia.pctVistas}%</b> de las vistas</>}.
                  <span className="ml-1 text-slate-500">
                    {igDia.ultimos.filter((d) => d.pct !== null).map((d) => `${String(d.fecha).slice(8, 10)}/${String(d.fecha).slice(5, 7)}: ${d.pct}%`).join(' · ')}
                  </span>
                </p>
              )}
              {!resumenPublico ? (
                <p className="text-slate-500">Midiendo desde el 06/12: los números salen en las publicaciones nuevas.</p>
              ) : (
                <p>
                  {resumenPublico.pct !== null && (
                    <>Facebook: <b>{resumenPublico.pct}%</b> de las vistas fueron de gente que no te sigue ({resumenPublico.medidas} publicaciones, {num(resumenPublico.vistas)} vistas). </>
                  )}
                  {resumenPublico.conGanados > 0 && (
                    <>Instagram (imágenes e historias): <b>+{num(resumenPublico.ganados)}</b> seguidores ganados.</>
                  )}
                </p>
              )}
              <p className="text-slate-400">Instagram no da seguidores / no seguidores por publicación (solo el total del día), y TikTok no lo da sin cuenta de empresa.</p>
            </div>
          )}

          {resumen && Object.keys(resumen.porObjetivo).length > 1 && (
            <div className="mb-3 rounded-lg border border-violet-100 bg-violet-50/40 p-2 text-[11px]">
              <p className="mb-1 font-semibold text-slate-700">Por objetivo: alcance e interacciones promedio por publicación</p>
              <div className="flex flex-wrap gap-x-5 gap-y-1">
                {Object.entries(resumen.porObjetivo).map(([k, g]) => (
                  <span key={k} className="text-slate-700">
                    <b>{OBJETIVO[k] || k}</b> ({g.n}): {num(Math.round(g.alcance / g.n))} personas · {num(Math.round(g.interacciones / g.n))} interacc.
                  </span>
                ))}
              </div>
            </div>
          )}

          {!!filas?.length && (
            <div className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50/50 p-2 text-[11px]">
              <p className="mb-1 flex items-center gap-1 font-semibold text-emerald-800">
                <Repeat2 className="h-3.5 w-3.5" /> Para repetir: subieron las ventas de verdad
              </p>
              {!ganadoras.length && (
                <p className="text-slate-500">
                  Ninguna todavía: hace falta una semana medida con {MIN_UDS_DESPUES} o más unidades vendidas después y más que antes
                  (una sola venta no prueba nada).
                </p>
              )}
              <div className="space-y-1">
                {ganadoras.map((r) => {
                  const cuando = fechaRepetir(r.publicado_at);
                  const dia = cuando ? new Date(`${cuando}:00`).toLocaleDateString('es-DO', { weekday: 'short', day: '2-digit', month: '2-digit' }) : '';
                  return (
                    <div key={r.bundle_id} className="flex flex-wrap items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-slate-700" title={r.codigo}>
                        <b>{r.descripcion}</b> · {num(r.uds_antes)} → {num(r.uds_despues)} uds · {r.extra >= 0 ? '+' : ''}{rd(r.extra)}
                        <span className="text-slate-400"> · publicada el {new Date(r.publicado_at).toLocaleDateString('es-DO', { day: '2-digit', month: '2-digit' })}</span>
                      </span>
                      {onReusar && (
                        <button type="button" disabled={!!abriendo} onClick={() => repetir(r)}
                          title="Llena el Paso 3 con el arte de esa promoción y texto nuevo, para 3 semanas después a la misma hora. Tú la programas."
                          className="flex items-center gap-1 rounded-md border border-emerald-300 bg-white px-2 py-0.5 font-bold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50">
                          {abriendo === r.bundle_id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Repeat2 className="h-3 w-3" />}
                          Repetir {dia}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {ganchos.length > 0 && (
            <div className="mb-3 rounded-lg border border-violet-100 bg-violet-50/40 p-2 text-[11px]">
              <p className="mb-1 font-semibold text-slate-700">
                Prueba de ganchos: promedio por publicación
                <span className="ml-1 font-normal text-slate-500">
                  (el Arte gratis alterna ¿Pregunta? y Nombre cada día; con menos de {MINIMO_PARA_COMPARAR} de cada uno, todavía no concluyas)
                </span>
              </p>
              <table className="w-full">
                <thead className="text-left text-slate-500">
                  <tr><th className="pr-2 font-normal">Gancho</th><th className="pr-2 text-right font-normal">Publicaciones</th><th className="pr-2 text-right font-normal">Vistas</th><th className="pr-2 text-right font-normal">Alcance</th><th className="pr-2 text-right font-normal">Interacc.</th><th className="text-right font-normal">Uds. vendidas después</th></tr>
                </thead>
                <tbody>
                  {ganchos.map((g, i) => (
                    <tr key={g.gancho} className={g.suficiente ? 'text-slate-800' : 'text-slate-400'}>
                      <td className="pr-2">{i === 0 && g.suficiente ? '🏆 ' : ''}{GANCHOS[g.gancho] || g.gancho}</td>
                      <td className="pr-2 text-right">{g.n}{g.suficiente ? '' : ' (pocas)'}</td>
                      <td className="pr-2 text-right font-semibold">{num(g.vistas)}</td>
                      <td className="pr-2 text-right">{num(g.alcance)}</td>
                      <td className="pr-2 text-right">{g.interacciones}</td>
                      <td className="text-right">{g.uds}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {!!filas?.length && (
            <div className="max-h-80 overflow-auto">

              <table className="w-full text-[11px]">
                <thead className="sticky top-0 bg-white text-left text-slate-500">
                  <tr>
                    <th className="py-1 pr-2">Fecha</th>
                    <th className="py-1 pr-2">Pieza</th>
                    <th className="py-1 pr-2">Tipo</th>
                    <th className="py-1 pr-2 text-right">Alcance</th>
                    <th className="py-1 pr-2 text-right">Vistas</th>
                    <th className="py-1 pr-2 text-right">Interacc.</th>
                    <th className="py-1 pr-2 text-right" title="% de las vistas de Facebook que fueron de gente que no te sigue · seguidores ganados en Instagram">No te siguen</th>
                    <th className="py-1 pr-2 text-right">Uds/día antes → después</th>
                    <th className="py-1 pr-2 text-right">Vendido antes → después</th>
                    <th className="py-1">Efecto</th>
                  </tr>
                </thead>
                <tbody>
                  {filas.map((r) => {
                    const e = efecto(r);
                    return (
                      <tr key={r.bundle_id} className="border-t border-slate-100">
                        <td className="py-1 pr-2 whitespace-nowrap">{new Date(r.publicado_at).toLocaleDateString('es-DO', { day: '2-digit', month: '2-digit' })}</td>
                        <td className="py-1 pr-2" title={r.codigo}>
                          {r.descripcion}
                          {r.objetivo && r.objetivo !== 'manual' && (
                            <span className="ml-1 whitespace-nowrap text-[10px] text-violet-700">{OBJETIVO[r.objetivo]}</span>
                          )}
                        </td>
                        <td className="py-1 pr-2 whitespace-nowrap">
                          {r.formato === 'reel' ? 'Reel' : 'Imagen'}
                          <span className={`ml-1 rounded px-1 ${r.con_descuento ? 'bg-amber-50 text-amber-700' : 'text-slate-400'}`}>
                            {r.con_descuento ? `5%${r.codigo_promo ? ` #${r.codigo_promo}` : ''}` : 'sin desc.'}
                          </span>
                        </td>
                        <td className="py-1 pr-2 text-right">{num(r.alcance)}</td>
                        <td className="py-1 pr-2 text-right">{num(r.vistas)}</td>
                        <td className="py-1 pr-2 text-right">{num(r.interacciones)}</td>
                        <td className="py-1 pr-2 text-right whitespace-nowrap">
                          {(() => {
                            const p = publico[r.bundle_id];
                            const pct = pctNoSeguidores(p);
                            const g = Number(p?.seguidores_ganados) || 0;
                            if (pct === null && !g) return <span className="text-slate-300">—</span>;
                            return <>{pct !== null ? `${pct}%` : ''}{g ? <span className="ml-1 text-emerald-700">+{g} seg.</span> : ''}</>;
                          })()}
                        </td>
                        <td className="py-1 pr-2 text-right whitespace-nowrap">{Number(r.uds_dia_antes).toFixed(2)} → {Number(r.uds_dia_despues).toFixed(2)}</td>
                        <td className="py-1 pr-2 text-right whitespace-nowrap">{rd(r.ventas_antes)} → {rd(r.ventas_despues)}</td>
                        <td className="py-1"><span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${e.cls}`}>{e.txt}</span></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-2 text-[10px] text-slate-400">
            "Subió" = más de 20% de unidades por día después de publicar. Con pocas ventas por pieza, una sola venta mueve
            mucho el número: hay que mirar varias semanas antes de sacar conclusiones.
          </p>
        </>
      )}
    </div>
  );
}
