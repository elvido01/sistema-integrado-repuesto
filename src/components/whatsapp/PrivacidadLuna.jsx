import React, { useEffect, useState } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { MODOS_LUNA } from '@/components/whatsapp/EstadoLunaContacto';

// (23/12/2026) Luna 2.9.2.5: privacidad y control de conversaciones (dueño/administrador; la base lo exige).
// Conteos sin textos privados. Los modos se cambian aquí o en la cabecera de la conversación del Sales Hub.
const OPCIONES = [
  ['personal', '🔒 Luna no debe responder (personal)'],
  ['solo_humano', '🟡 Solo atención humana'],
  ['observacion', '👁 Modo observación'],
  ['pausa:1', '⏸ Pausar 1 hora'], ['pausa:6', '⏸ Pausar 6 horas'], ['pausa:12', '⏸ Pausar 12 horas'],
  ['pausa:24', '⏸ Pausar 24 horas'], ['pausa:168', '⏸ Pausar 7 días'], ['pausa:', '⏸ Pausar hasta reactivar'],
  ['suplidor', 'Suplidor'], ['interno', 'Empleado / interno'], ['cliente', 'Cliente comercial'],
  ['automatico', '🟢 Reactivar atención de Luna'],
];
const INDICADORES = [
  ['protegidos', 'Contactos protegidos'], ['atencion_humana', 'Atención humana'], ['observacion', 'En observación'], ['pausados', 'Pausados'],
  ['lista_privada', 'Lista privada («No copiar»)'], ['personales_omitidas', 'Personales omitidas'], ['protegidas_omitidas', 'Mensajes de protegidos (sin IA)'],
  ['comerciales', 'Comerciales detectadas'], ['ambiguas', 'Ambiguas (silencio)'], ['confusiones', 'Desconciertos'], ['a_una_persona', 'Pasadas a una persona'],
  ['frenadas_antes_de_enviar', 'Frenadas antes de enviar'], ['falsos_positivos_reportados', 'Falsos positivos reportados'], ['retro_pendiente', 'Correcciones por validar'],
];
const hora = (t) => (t ? new Date(t).toLocaleString('es-DO', { dateStyle: 'short', timeStyle: 'short' }) : '—');
const nombreModo = (m, hasta) => `${MODOS_LUNA[m]?.icono || ''} ${MODOS_LUNA[m]?.texto || m}${m === 'pausa' && hasta ? ` hasta ${hora(hasta)}` : ''}`;

export function PrivacidadLuna() {
  const [panel, setPanel] = useState(null);
  const [buscar, setBuscar] = useState('');
  const [dias, setDias] = useState(7);
  const [mensaje, setMensaje] = useState('');
  const [ocupado, setOcupado] = useState(false);

  async function cargar(q = buscar, d = dias) {
    const { data, error } = await supabase.rpc('luna_privacidad_panel', { p_buscar: q || null, p_dias: d });
    setPanel(error ? null : data);
  }
  useEffect(() => { cargar('', 7); }, []);

  async function cambiar(conversationId, valor) {
    if (!valor) return;
    const [modo, h] = valor.split(':');
    if (modo === 'automatico' && !window.confirm('¿Reactivar la atención de Luna para este contacto?')) return;
    setOcupado(true); setMensaje('');
    const { data, error } = await supabase.rpc('luna_contacto_cambiar', { p_conversation_id: conversationId, p_modo: modo, p_horas: h ? Number(h) : null, p_motivo: 'Administrador de IA', p_por_telefono: true });
    setMensaje(error ? error.message : `Listo: ${nombreModo(data.modo, data.pausa_hasta)}${data.sigue_en_lista_privada ? ' · sigue en la lista privada («No copiar»)' : ''}.`);
    await cargar(); setOcupado(false);
  }

  if (!panel) return null;
  const ind = panel.indicadores || {};
  const Selector = ({ id }) => <select className="rounded border px-1 py-1 text-xs" disabled={ocupado} defaultValue="" onChange={(e) => { cambiar(id, e.target.value); e.target.value = ''; }} aria-label="Cambiar atención de Luna">
    <option value="">Cambiar…</option>{OPCIONES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
  </select>;
  return <section className="space-y-3 rounded-lg border bg-white p-4 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-semibold">Privacidad y control de conversaciones</h2>
      <span className={`rounded px-2 py-1 ${panel.contexto_activo ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-100'}`}>
        {panel.contexto_activo ? 'Revisión de contexto activa (antes de cualquier IA)' : 'Solo modos por contacto'}
      </span>
    </div>
    <p className="text-xs text-slate-600">
      Antes de contestar, Luna revisa si el mensaje es del negocio. Lo personal, familiar, de salud o privado no se contesta ni se manda a la IA.
      Un contacto protegido no se lee con IA, no se transcriben sus audios y no recibe avisos automáticos. Clasificación sin costo de IA.
    </p>
    <div className="flex flex-wrap items-center gap-2 text-xs">
      Últimos {[1, 7, 30].map((d) => <Button key={d} size="sm" variant={dias === d ? 'default' : 'outline'} onClick={() => { setDias(d); cargar(buscar, d); }}>{d === 1 ? '1 día' : `${d} días`}</Button>)}
    </div>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
      {INDICADORES.map(([k, t]) => <p key={k} className="rounded border p-2 text-xs">{t}<br /><b className="text-base">{ind[k] ?? 0}</b></p>)}
    </div>
    {panel.pausas_por_vencer > 0 && <p className="text-xs text-amber-700">{panel.pausas_por_vencer} pausa(s) vencen en las próximas 24 horas.</p>}

    <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); cargar(buscar); }}>
      <Input className="max-w-xs" placeholder="Buscar por nombre o teléfono" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
      <Button type="submit" variant="outline" disabled={ocupado}>Buscar</Button>
    </form>
    {(panel.resultados || []).length > 0 && <ul className="space-y-1">{panel.resultados.map((r) => <li key={r.conversation_id} className="flex flex-wrap items-center justify-between gap-2 rounded border p-2 text-xs">
      <span><b>{r.nombre || 'Sin nombre'}</b> · {r.telefono || '—'} · {r.canal} · {nombreModo(r.modo)}{r.fuente === 'lista_privada' ? ' (lista privada)' : r.fuente === 'bot_off' ? ' (Bot OFF)' : ''}</span>
      <Selector id={r.conversation_id} />
    </li>)}</ul>}
    <p role="status" className="text-xs">{ocupado ? 'Procesando…' : mensaje}</p>

    <details open={(panel.contactos || []).length > 0}>
      <summary className="cursor-pointer font-medium">Contactos con modo especial ({(panel.contactos || []).length})</summary>
      <ul className="mt-2 space-y-1">{(panel.contactos || []).map((c) => <li key={c.clave} className="flex flex-wrap items-center justify-between gap-2 rounded border p-2 text-xs">
        <span><b>{c.nombre || 'Sin nombre'}</b> · {c.telefono || '—'} · {nombreModo(c.modo, c.pausa_hasta)} · {c.cambiado_por || '—'} · {hora(c.cambiado_en)}</span>
        {c.conversation_id && <span className="flex gap-1">
          <Button size="sm" variant="outline" disabled={ocupado} onClick={() => cambiar(c.conversation_id, 'automatico')}>Reactivar</Button>
          <Selector id={c.conversation_id} />
        </span>}
      </li>)}</ul>
    </details>
    <details>
      <summary className="cursor-pointer font-medium">Por categoría y frenos</summary>
      <p className="mt-1 text-xs">{Object.entries(panel.por_categoria || {}).map(([k, n]) => `${k.toLowerCase().replace(/_/g, ' ')} ${n}`).join(' · ') || 'sin mensajes todavía'}</p>
      <p className="text-xs">Frenos antes de enviar: {Object.entries(panel.frenos || {}).map(([k, n]) => `${k.replace(/_/g, ' ')} ${n}`).join(' · ') || 'ninguno'}</p>
      <p className="text-xs">Correcciones por validar (etapa 3.1): {Object.entries(panel.retro || {}).map(([k, n]) => `${k.replace(/_/g, ' ')} ${n}`).join(' · ') || 'ninguna'}</p>
    </details>
    <details>
      <summary className="cursor-pointer font-medium">Últimos cambios</summary>
      <ul className="mt-1 space-y-1 text-xs">{(panel.historial || []).map((h, i) => <li key={i}>{hora(h.creado_en)} · {h.nombre || 'Sin nombre'} · {nombreModo(h.de)} → {nombreModo(h.a, h.pausa_hasta)} · {h.por || '—'}</li>)}</ul>
    </details>
  </section>;
}
