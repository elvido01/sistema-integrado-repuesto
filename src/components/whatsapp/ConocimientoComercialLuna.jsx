// Luna 3.1.2 §19 — tarjeta «CONOCIMIENTO COMERCIAL DE LUNA» del Administrador de IA. Solo lee (luna312_indicador):
// modo, % del piloto, conocimiento real aprobado y vigente, usos de hoy, preguntas pendientes y riesgos.
// Lo real va separado de lo sintético: los conocimientos de prueba viven solo en el laboratorio, nunca aquí.
import React, { useEffect, useState } from 'react';
import { supabase } from '@/lib/customSupabaseClient';

const MODO = { desactivado: 'Desactivado', solo_laboratorio: 'Solo laboratorio', sombra: 'Sombra (anota, no aplica)', activo_en_piloto: 'Activo en el piloto' };
const fecha = (s) => (s ? new Date(s).toLocaleString('es-DO', { dateStyle: 'short', timeStyle: 'short' }) : '—');

export function ConocimientoComercialLuna() {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  async function cargar() {
    const { data, error: e } = await supabase.rpc('luna312_indicador');
    if (e) { setError(e.message); setD(null); } else { setError(''); setD(data); }
  }
  useEffect(() => { cargar(); }, []);
  if (error || !d?.habilitado) return null;
  const r = d.riesgos || {};
  const riesgos = [r.conflictos && `${r.conflictos} en conflicto`, r.con_rechazos && `${r.con_rechazos} con respuestas corregidas`, r.revision_vencida && `${r.revision_vencida} con revisión vencida`,
    r.seguridad_sin_evidencia && `${r.seguridad_sin_evidencia} de seguridad sin evidencia`].filter(Boolean);
  const aplica = d.aplica_en_produccion;
  return <div className="space-y-2 rounded-lg border p-3" aria-label="Conocimiento comercial de Luna">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-xs font-bold tracking-wide">CONOCIMIENTO COMERCIAL DE LUNA</h3>
      <span className={`rounded px-2 py-0.5 text-[11px] font-semibold ${aplica ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-100 text-slate-700'}`}>{MODO[d.modo] || d.modo}</span>
    </div>
    <div className="grid gap-2 text-xs sm:grid-cols-4">
      <p>Piloto<br /><b>{d.piloto_pct} %</b></p>
      <p>Reales aprobados<br /><b>{d.reales_aprobados}</b></p>
      <p>Vigentes para Luna<br /><b>{d.vigentes}</b></p>
      <p>Usos hoy<br /><b>{d.usos_hoy}</b>{d.sombra_hoy ? ` · ${d.sombra_hoy} en sombra` : ''}</p>
      <p>Preguntas pendientes<br /><b>{d.preguntas_pendientes}</b></p>
      <p>Última actualización<br /><b>{fecha(d.ultima_actualizacion)}</b></p>
      <p>Sintéticos en producción<br /><b className={d.sinteticos_en_produccion ? 'text-red-700' : ''}>{d.sinteticos_en_produccion}</b></p>
      <p>Riesgos<br /><b className={riesgos.length ? 'text-red-700' : ''}>{riesgos.length ? riesgos.join(' · ') : 'ninguno'}</b></p>
    </div>
    <p className="text-[11px] text-slate-600">
      {aplica ? 'Luna usa el conocimiento aprobado por el dueño solo dentro del piloto.'
        : d.reales_aprobados ? 'Hay conocimiento aprobado, pero Luna todavía no lo usa con clientes.'
          : 'Luna todavía no usa conocimiento con clientes: no hay conocimiento real aprobado. Las pruebas del laboratorio usan datos de prueba que nunca se guardan aquí.'}
    </p>
  </div>;
}
