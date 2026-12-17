// Luna 2.8.3-A — «PILOTO DE CAJA · REPUESTOS MORLA» en el administrador de Luna.
// Solo propietario/administrador (la base lo vuelve a comprobar en
// luna283_piloto). Desde aquí se agrega o retira al cajero, se pausa,
// reanuda o prorroga el piloto y se ven sus resultados. Nada de esto activa
// los mensajes de WhatsApp (siguen en simulación) ni concede permisos: solo
// puede participar quien YA tiene ventas Ver+Editar.
import React, { useState } from 'react'
import { supabase } from '@/lib/customSupabaseClient'

const ESTADO = { sin_configurar: 'Sin configurar', configurado: 'Configurado (no activo)', activo: 'Activo', pausado: 'En pausa', finalizado: 'Finalizado' }
const COLOR = { activo: 'bg-emerald-100 border-emerald-400 text-emerald-900', pausado: 'bg-amber-100 border-amber-400 text-amber-900',
  finalizado: 'bg-slate-100 border-slate-400 text-slate-800', configurado: 'bg-sky-100 border-sky-400 text-sky-900', sin_configurar: 'bg-slate-100 border-slate-300 text-slate-700' }
const ACCIONES = { configurar: 'Configurado', activar: 'Activado', pausar: 'Pausado', reanudar: 'Reanudado', prorrogar: 'Prorrogado',
  finalizar: 'Finalizado', agregar: 'Participante agregado', retirar: 'Participante retirado' }
const fecha = (v) => (v ? new Date(v).toLocaleString('es-DO', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Santo_Domingo' }) : '—')
const dinero = (n) => 'RD$ ' + Number(n || 0).toLocaleString('es-DO', { maximumFractionDigits: 0 })
const pct = (v) => (v == null ? '—' : v + ' %')

export function LunaPilotoCaja() {
  const [datos, setDatos] = useState(null)
  const [aviso, setAviso] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [candidato, setCandidato] = useState('')
  const [filtro, setFiltro] = useState({ desde: '', hasta: '', cajero: '', cotizador: '', estado: '' })

  const cargar = async (f = filtro) => {
    setOcupado(true)
    const { data, error } = await supabase.rpc('luna283_piloto', { p_accion: 'estado', p: f })
    setOcupado(false)
    if (error) { setAviso(error.message); return }
    setDatos(data)
  }
  const hacer = async (accion, p = {}, ok = 'Listo.') => {
    if (ocupado) return
    setOcupado(true); setAviso('')
    const { error } = await supabase.rpc('luna283_piloto', { p_accion: accion, p })
    setOcupado(false)
    if (error) { setAviso(error.message); return }
    setAviso(ok)
    await cargar()
  }
  const conMotivo = (accion, pregunta, extra = {}, ok) => {
    const motivo = window.prompt(pregunta)
    if (motivo) hacer(accion, { ...extra, motivo }, ok)
  }

  const pl = datos?.piloto
  const m = datos?.metricas
  const est = pl?.estado || 'sin_configurar'
  const activos = (datos?.participantes || []).filter((x) => x.estado === 'activo')

  return (
    <details onToggle={(e) => { if (e.currentTarget.open && !datos) cargar() }} className="rounded-lg border p-2" data-prueba="piloto-caja">
      <summary className="cursor-pointer text-xs font-semibold">PILOTO DE CAJA · REPUESTOS MORLA</summary>
      {datos && <div className="mt-2 space-y-2 text-xs">
        <div className={'rounded border-2 p-2 ' + (COLOR[est] || '')} role="status">
          <div className="text-sm font-semibold">{ESTADO[est] || est}{pl?.vigente && activos.length === 0 ? ' — sin participantes: nadie puede usarlo' : ''}</div>
          <div>Inicio: {fecha(pl?.inicio)} · Fin: {fecha(pl?.fin)}{pl?.dia ? ` · Día ${pl.dia} de ${pl.dias}` : ''}{pl?.dias_restantes != null ? ` · Quedan ${pl.dias_restantes} día(s)` : ''}</div>
          <div>Vinculación en caja (bandera): <b>{datos.bandera ? 'encendida' : 'apagada'}</b> · Mensajes de seguimiento: <b>{datos.seguimiento?.modo === 'simulacion' ? 'SIMULACIÓN (no se envían)' : datos.seguimiento?.modo}</b>{datos.seguimiento?.envio_real_autorizado ? '' : ' · envío real NO autorizado'}</div>
        </div>
        <p className="text-slate-600">Activar la caja NO activa WhatsApp. El cajero solo relaciona una venta legítima con la cotización; la factura no cambia (precio, cliente, NCF, ITBIS, totales, inventario).</p>

        <div className="flex flex-wrap gap-2">
          {est === 'sin_configurar' && <button type="button" disabled={ocupado} className="rounded border px-2 py-0.5" onClick={() => hacer('configurar', { dias: 7 }, 'Piloto configurado (7 días).')}>Configurar (7 días)</button>}
          {est === 'configurado' && <button type="button" disabled={ocupado || activos.length === 0} title={activos.length === 0 ? 'Primero agregue al cajero' : ''} className="rounded bg-emerald-600 px-2 py-0.5 text-white disabled:opacity-40"
            onClick={() => { if (window.confirm('¿Activar el piloto por 7 días desde ahora?')) hacer('activar', {}, 'Piloto activo.') }}>Activar piloto</button>}
          {est === 'activo' && <button type="button" disabled={ocupado} className="rounded bg-red-600 px-2 py-0.5 text-white" onClick={() => conMotivo('pausar', 'Motivo de la pausa:', {}, 'Piloto en pausa: nadie inicia selecciones.')}>Pausar ahora</button>}
          {est === 'pausado' && <button type="button" disabled={ocupado} className="rounded border px-2 py-0.5" onClick={() => hacer('reanudar', {}, 'Piloto reanudado.')}>Reanudar</button>}
          {['activo', 'pausado', 'finalizado'].includes(est) && <button type="button" disabled={ocupado} className="rounded border px-2 py-0.5" onClick={() => {
            const d = window.prompt('¿Cuántos días más? (1 a 14)', '7'); if (d) conMotivo('prorrogar', 'Motivo de la prórroga:', { dias: +d }, 'Piloto prorrogado.')
          }}>Prorrogar</button>}
          {['activo', 'pausado'].includes(est) && <button type="button" disabled={ocupado} className="rounded border border-red-300 px-2 py-0.5 text-red-700" onClick={() => conMotivo('finalizar', 'Motivo para terminar el piloto ahora:', {}, 'Piloto finalizado.')}>Terminar ahora</button>}
          <button type="button" disabled={ocupado} className="rounded border px-2 py-0.5" onClick={() => cargar()}>{ocupado ? 'Cargando…' : 'Actualizar'}</button>
        </div>

        <div className="rounded border p-2">
          <div className="font-semibold">Participantes (cajeros autorizados)</div>
          {(datos.participantes || []).length === 0 && <p className="text-slate-500">Nadie todavía. Elija al cajero: debe tener ya el permiso de ventas (Ver y Editar).</p>}
          <ul className="pl-4 list-disc">
            {(datos.participantes || []).map((x) => <li key={x.id}>
              <b>{x.nombre}</b> · {x.estado === 'activo' ? 'activo' : 'retirado ' + fecha(x.retirado_en)} · desde {fecha(x.incorporado_en)}
              {x.estado === 'activo' && !x.ventas ? <span className="text-red-700"> · perdió el permiso de ventas: no puede usarlo</span> : null}
              {x.estado === 'activo' && <button type="button" disabled={ocupado} className="ml-2 underline text-red-700"
                onClick={() => conMotivo('retirar', `¿Por qué se retira a ${x.nombre}?`, { usuario: x.usuario }, 'Participante retirado.')}>Retirar</button>}
            </li>)}
          </ul>
          {['configurado', 'activo', 'pausado'].includes(est) && <div className="mt-1 flex flex-wrap items-center gap-2">
            <select className="rounded border p-0.5" value={candidato} onChange={(e) => setCandidato(e.target.value)} aria-label="Usuario para agregar al piloto">
              <option value="">Elegir usuario con permiso de ventas…</option>
              {(datos.candidatos || []).map((c) => <option key={c.usuario} value={c.usuario}>{c.nombre}</option>)}
            </select>
            <button type="button" disabled={ocupado || !candidato} className="rounded border px-2 py-0.5" onClick={() => {
              const c = (datos.candidatos || []).find((x) => x.usuario === candidato)
              if (window.confirm(`¿Agregar a ${c?.nombre || 'este usuario'} al piloto de caja?`)) hacer('agregar', { usuario: candidato, motivo: 'Cajero del piloto' }, 'Participante agregado.').then(() => setCandidato(''))
            }}>Agregar</button>
          </div>}
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col">Desde<input type="date" className="rounded border p-0.5" value={filtro.desde} onChange={(e) => setFiltro({ ...filtro, desde: e.target.value })} /></label>
          <label className="flex flex-col">Hasta<input type="date" className="rounded border p-0.5" value={filtro.hasta} onChange={(e) => setFiltro({ ...filtro, hasta: e.target.value })} /></label>
          <label className="flex flex-col">Cajero<select className="rounded border p-0.5" value={filtro.cajero} onChange={(e) => setFiltro({ ...filtro, cajero: e.target.value })}>
            <option value="">Todos</option>{(datos.participantes || []).map((x) => <option key={x.id} value={x.usuario}>{x.nombre}</option>)}</select></label>
          <label className="flex flex-col">Cotizó<select className="rounded border p-0.5" value={filtro.cotizador} onChange={(e) => setFiltro({ ...filtro, cotizador: e.target.value })}>
            <option value="">Todos</option><option value="luna">Luna</option><option value="vendedor_panel">Vendedor (panel)</option><option value="vendedor_telefono">Vendedor (teléfono)</option></select></label>
          <label className="flex flex-col">Estado<select className="rounded border p-0.5" value={filtro.estado} onChange={(e) => setFiltro({ ...filtro, estado: e.target.value })}>
            <option value="">Todos</option><option value="vinculada">Vinculada</option><option value="parcial">Parcial</option><option value="completa">Completa</option>
            <option value="diferente">Otra pieza</option><option value="fallo">Fallo</option><option value="anulada">Anulada</option></select></label>
          <button type="button" disabled={ocupado} className="rounded border px-2 py-0.5" onClick={() => cargar()}>Aplicar</button>
        </div>

        {m && <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-6">
          {[['Cajeros que lo usaron', m.cajeros_que_usaron], ['Búsquedas', m.busquedas], ['Con resultado', m.busquedas_con_coincidencias], ['Sin resultado', m.busquedas_sin_coincidencias],
            ['Seleccionadas', m.seleccionadas], ['Selecciones canceladas', m.selecciones_canceladas], ['Ventas vinculadas', m.ventas_vinculadas],
            ['Compras completas', m.compras_completas], ['Compras parciales', m.compras_parciales], ['Otra pieza', m.compras_diferentes],
            ['Cantidad desconocida', m.cantidades_desconocidas], ['Vínculos pendientes', m.vinculos_pendientes], ['Vínculos fallidos', m.vinculos_fallidos],
            ['Vínculos anulados', m.vinculos_anulados], ['Duplicados evitados', m.duplicados_evitados], ['Clientes identificados', m.clientes_identificados],
            ['Seguimientos potencialmente evitados', m.seguimientos_potencialmente_evitados], ['Monto vinculado', dinero(m.monto_vinculado)],
            ['Búsqueda (ms, servidor)', m.tiempo_busqueda_ms ?? '—'], ['Selección → venta (s)', m.tiempo_vinculacion_s ?? '—'],
            ['% ventas vinculadas', pct(m.pct_ventas_vinculadas)], ['% búsquedas con resultado', pct(m.pct_busquedas_con_coincidencias)],
            ['% selecciones con venta', pct(m.pct_selecciones_con_venta)], ['% vínculos en revisión', pct(m.pct_vinculos_en_revision)],
            ['% contado identificadas', pct(m.pct_contado_identificadas)],
            ['Cotizó Luna / vendedor panel / teléfono', `${m.por_cotizador?.luna ?? 0} / ${m.por_cotizador?.vendedor_panel ?? 0} / ${m.por_cotizador?.vendedor_telefono ?? 0}`]].map(([t, n]) =>
            <div key={t} className="rounded border p-2"><div className="text-slate-500">{t}</div><div className="text-base font-semibold">{n ?? 0}</div></div>)}
          <div className="col-span-2 rounded border bg-slate-50 p-2 text-slate-600 sm:col-span-3 md:col-span-6">
            <b>Cómo se calcula</b>: {Object.entries(m.definiciones || {}).map(([k, t]) => <span key={k} className="block">· {t}</span>)}
          </div>
        </div>}

        {(datos.historial || []).length > 0 && <details className="rounded border p-2">
          <summary className="cursor-pointer">Historial del piloto</summary>
          <ul className="pl-4 list-disc">
            {datos.historial.map((h, i) => <li key={i}>{fecha(h.creado)} · {ACCIONES[h.accion] || h.accion}{h.motivo ? ': ' + h.motivo : ''}</li>)}
          </ul>
        </details>}
      </div>}
      <p role="status" className="mt-1 text-xs text-blue-800">{aviso}</p>
    </details>
  )
}
