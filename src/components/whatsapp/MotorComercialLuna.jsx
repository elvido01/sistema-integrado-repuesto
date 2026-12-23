import React, { useEffect, useState } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { Button } from '@/components/ui/button';

// (21/12/2026) Luna 2.9.2.4: motor comercial nuevo (GPT-6 Luna + orquestador) por empresa.
// Solo dueño/administrador (la base lo exige). Las demás empresas no lo ven (habilitada = false).
const ESTADOS = {
  anterior: 'Motor anterior',
  sombra: 'Sombra: el anterior contesta, el nuevo solo propone',
  controlado: 'Controlado',
  activo: 'Activo para todas las conversaciones',
};
const PASOS = [10, 25, 50, 100];
const FILTROS = [['', 'Todas'], ['derivadas', 'Derivadas'], ['bloqueadas', 'Supervisor'], ['errores', 'Errores'], ['busquedas', 'Con búsqueda'], ['compromisos', 'Compromisos']];
// (23/12/2026) Luna 2.9.2.5: correcciones del administrador. Quedan «pendiente de validación» para la etapa 3.1:
// nada se aprende ni se aplica solo.
const RETRO = [['no_debio_responder', 'Luna no debió responder'], ['es_personal', 'Esta conversación es personal'], ['si_era_comercial', 'Sí era comercial'],
  ['producto_existe', 'El producto sí existe'], ['modelo_mal_interpretado', 'Interpretó mal el modelo'], ['respuesta_correcta', 'La respuesta fue correcta'],
  ['derivacion_innecesaria', 'La derivación era innecesaria']];
const hora = (t) => (t ? new Date(t).toLocaleString('es-DO', { dateStyle: 'short', timeStyle: 'short' }) : '—');

export function MotorComercialLuna() {
  const [panel, setPanel] = useState();
  const [decisiones, setDecisiones] = useState([]);
  const [filtro, setFiltro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [mensaje, setMensaje] = useState('');

  async function cargar(f = filtro) {
    const { data, error } = await supabase.rpc('luna_motor_panel');
    if (error) { setPanel(null); return; }
    setPanel(data);
    if (data?.habilitada) {
      const { data: d, error: ed } = await supabase.rpc('luna_motor_decisiones', { p_limite: 40, p_solo: f || null });
      if (!ed) setDecisiones(d || []);
    }
  }
  useEffect(() => { cargar(); }, []);

  async function cambiar(motor, porcentaje) {
    const texto = motor === 'activo' ? 'el motor nuevo para TODAS las conversaciones' : motor === 'controlado' ? `el motor nuevo para el ${porcentaje} % de las conversaciones` : 'la sombra (no envía nada)';
    if (!window.confirm(`¿Poner ${texto}?`)) return;
    setOcupado(true); setMensaje('');
    const { data, error } = await supabase.rpc('luna_motor_cambiar', { p_motor: motor, p_porcentaje: porcentaje ?? null, p_motivo: 'Administrador de IA' });
    setMensaje(error ? error.message : `Listo: ${ESTADOS[data.motor]}${data.motor === 'controlado' ? ` al ${data.porcentaje} %` : ''}.`);
    await cargar(); setOcupado(false);
  }
  async function corregir(d, tipo) {
    const { error } = await supabase.rpc('luna_retro_registrar', { p_conversation_id: null, p_tipo: tipo, p_decision_id: d.id, p_nota: null });
    setMensaje(error ? error.message : 'Corrección guardada (pendiente de validación; no cambia nada sola).');
  }
  async function regresar() {
    if (!window.confirm('¿Regresar TODAS las conversaciones al motor anterior ahora?')) return;
    setOcupado(true); setMensaje('');
    const { error } = await supabase.rpc('luna_motor_regresar', { p_motivo: 'botón REGRESAR AL MOTOR ANTERIOR' });
    setMensaje(error ? error.message : 'Listo: todas las conversaciones vuelven al motor anterior desde el próximo mensaje.');
    await cargar(); setOcupado(false);
  }

  if (!panel?.habilitada) return null;
  const c = panel.config, hoy = panel.hoy || {};
  const usdHoy = (panel.consumo || []).filter((x) => x.dia === new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santo_Domingo' })).reduce((s, x) => s + Number(x.usd || 0), 0);
  const conPrueba = panel.prueba_reversion && Date.now() - Date.parse(panel.prueba_reversion) < 30 * 86400000;
  return <section className="space-y-3 rounded-lg border bg-white p-4 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-semibold">Motor comercial de Luna</h2>
      <span className={`rounded px-2 py-1 ${c.motor === 'anterior' ? 'bg-slate-100' : 'bg-emerald-100 text-emerald-900'}`}>
        {ESTADOS[c.motor]}{c.motor === 'controlado' ? ` · ${c.porcentaje} %` : ''}
      </span>
    </div>
    <div className="grid gap-2 sm:grid-cols-4">
      <p>Modelo<br /><b>GPT-6 Luna</b></p>
      <p>Versión<br /><b>{panel.version || 'luna-2.9.2.4'}</b></p>
      <p>Canales<br /><b>{(c.canales || []).join(', ')}</b></p>
      <p>Memoria · Buscador · Fotos · Supervisor<br /><b>activos en el motor nuevo</b></p>
    </div>
    <div className="grid gap-2 sm:grid-cols-4">
      <p>Hoy<br /><b>{hoy.nuevo || 0}</b> atendidos · <b>{hoy.enviadas || 0}</b> enviados</p>
      <p>Sombra<br /><b>{hoy.sombra || 0}</b> propuestas (no enviadas)</p>
      <p>Derivados / avisos<br /><b>{hoy.derivadas || 0}</b> / <b>{panel.avisos_hoy || 0}</b></p>
      <p>Errores / supervisor<br /><b>{hoy.errores || 0}</b> / <b>{hoy.bloqueadas || 0}</b></p>
      <p>Búsquedas / fotos<br /><b>{hoy.busquedas || 0}</b> / <b>{hoy.fotos || 0}</b></p>
      <p>Consumo de hoy<br /><b>US${usdHoy.toFixed(4)}</b> (tope US${Number(c.tope_usd_dia).toFixed(2)})</p>
      <p>Seguimientos<br /><b>en simulación</b></p>
      <p>Auditoría diaria<br /><b>{panel.auditoria_diaria?.programada ? '8:00 a. m.' : 'no programada'}</b></p>
    </div>
    <p className="text-xs text-slate-600">
      Se regresa solo al motor anterior si hay {c.max_errores_30min} errores en 30 minutos, si el gasto del día pasa el tope o si sale un mensaje repetido.
      Prueba de reversión: {panel.prueba_reversion ? hora(panel.prueba_reversion) : 'pendiente'}. Cada conversación conserva su motor mientras tenga actividad (12 h).
    </p>
    <div className="flex flex-wrap gap-2">
      <Button variant="destructive" disabled={ocupado || c.motor === 'anterior'} onClick={regresar}>REGRESAR AL MOTOR ANTERIOR</Button>
      {c.motor !== 'sombra' && <Button variant="outline" disabled={ocupado} onClick={() => cambiar('sombra')}>Sombra</Button>}
      {PASOS.map((p) => <Button key={p} variant="outline" disabled={ocupado || !conPrueba || (c.motor === 'controlado' && c.porcentaje === p) || (p === 100 && c.motor === 'activo')}
        onClick={() => (p === 100 ? cambiar('activo') : cambiar('controlado', p))}>{p} %</Button>)}
      <Button variant="ghost" disabled={ocupado} onClick={() => cargar()}>Actualizar</Button>
    </div>
    {!conPrueba && <p className="text-xs text-amber-700">Para activar un porcentaje primero hay que probar la reversión.</p>}
    <p role="status">{ocupado ? 'Procesando…' : mensaje}</p>

    <details>
      <summary className="cursor-pointer font-medium">Eventos ({(panel.eventos || []).length})</summary>
      <ul className="mt-1 space-y-1 text-xs">{(panel.eventos || []).map((e, i) => <li key={i}>{hora(e.creado_en)} · <b>{e.tipo}</b>{e.a ? ` → ${e.a}` : ''}{e.porcentaje ? ` (${e.porcentaje} %)` : ''}{e.motivo ? ` · ${e.motivo}` : ''}</li>)}</ul>
    </details>
    {Object.keys(panel.aprendizaje || {}).length > 0 && <p className="text-xs">Para revisar (etapa 3.1): {Object.entries(panel.aprendizaje).map(([k, n]) => `${k.replace(/_/g, ' ')} ${n}`).join(' · ')}</p>}
    <details>
      <summary className="cursor-pointer font-medium">Decisiones recientes</summary>
      <div className="mt-2 flex flex-wrap gap-1">{FILTROS.map(([k, t]) => <Button key={k} size="sm" variant={filtro === k ? 'default' : 'outline'} onClick={() => { setFiltro(k); cargar(k); }}>{t}</Button>)}</div>
      <ul className="mt-2 space-y-2">{decisiones.map((d) => <li key={d.id} className="rounded border p-2 text-xs">
        <div className="flex flex-wrap justify-between gap-1"><span>{hora(d.creado_en)} · {d.canal} · <b>{d.modo === 'sombra' ? 'sombra' : d.enviado ? 'enviado' : 'no enviado'}</b> · {d.accion || 'error'}</span><span>US${Number(d.costo_usd || 0).toFixed(4)} · {d.ms ? (d.ms / 1000).toFixed(1) + ' s' : ''}</span></div>
        {d.pregunta && <p className="text-slate-600">Cliente: {d.pregunta}</p>}
        {d.texto && <p>Luna: {d.texto}</p>}
        {d.motor_anterior && <p className="text-slate-500">Anterior: {d.motor_anterior.decision}{d.motor_anterior.respuesta ? ` · ${d.motor_anterior.respuesta}` : ''}</p>}
        {d.resumen_interno && <p className="text-slate-500">Resumen: {d.resumen_interno}</p>}
        {d.error && <p className="text-red-700">Error: {d.error}</p>}
        {d.envio_error && <p className="text-red-700">No salió: {d.envio_error}</p>}
        {(d.rechazadas || []).length > 0 && <p className="text-amber-700">Supervisor: {(d.rechazadas || []).map((r) => r.motivo || r).join(' · ')}</p>}
        <select className="mt-1 rounded border px-1 py-0.5" defaultValue="" aria-label="Corregir esta decisión"
          onChange={(e) => { if (e.target.value) corregir(d, e.target.value); e.target.value = ''; }}>
          <option value="">Corregir…</option>{RETRO.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
        </select>
      </li>)}</ul>
    </details>
  </section>;
}
