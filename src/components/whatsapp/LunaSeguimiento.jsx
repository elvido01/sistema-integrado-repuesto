// Seguimiento automático de Luna (etapa 2.7). Solo dueño/administrador; la
// base vuelve a comprobarlo (luna_privada.admin_27) y nunca cruza empresas.
// El envío real NO se autoriza desde aquí: requiere un cambio en la base y
// una variable del servidor. En simulación no se envía nada a nadie.
import React, { useState } from 'react'
import { supabase } from '@/lib/customSupabaseClient'

const MODOS = {
  desactivado: 'Desactivado',
  simulacion: 'Simulación (no envía)',
  aprobacion: 'Aprobación manual',
  automatico: 'Automático',
}
const DIAS = [[1, 'Lu'], [2, 'Ma'], [3, 'Mi'], [4, 'Ju'], [5, 'Vi'], [6, 'Sá'], [7, 'Do']]
const MOTIVOS = {
  apto: 'Listo para seguimiento',
  ficha_cerrada: 'Ficha cerrada', compra_confirmada: 'Ya compró', chat_inexistente: 'Chat no existe',
  intervencion_humana: 'Una persona lo atendió', excluido: 'Excluido', pidio_no_contacto: 'Pidió no ser contactado',
  actividad_posterior: 'Hubo mensajes después', compro_cotizado: 'Compró lo cotizado', compra_parcial: 'Compra parcial',
  compro_otro: 'Compró otra pieza', rechazo: 'Dijo que no', contacto_posterior: 'Quedó en avisar', negociando: 'Sigue conversando',
  sin_mensaje_cliente: 'Sin mensaje del cliente', ventana_vencida: 'Ventana de 24 h cerrada', canal_no_soportado: 'Canal no soportado',
  sin_telefono: 'Sin teléfono dominicano', asignado_vendedor: 'Asignado a vendedor', derivado_por_luna: 'Luna lo pasó a una persona',
  pedido_pendiente: 'Pedido o encargo abierto', identidad_ambigua: 'Cliente ambiguo: revisar', compra_no_verificable: 'No se puede verificar la compra',
  plan_inactivo: 'Plan inactivo', producto_agotado: 'Pieza agotada', sin_consentimiento: 'Sin consentimiento',
  duplicado_cotizacion: 'Ya se le dio seguimiento', duplicado_cliente: 'Seguimiento reciente al cliente', limite_diario: 'Límite del día',
  pausa: 'En pausa', pospuesto: 'Pospuesto', antes_de_espera: 'Aún no toca', dia_no_permitido: 'Día no permitido', fuera_horario: 'Fuera de horario',
  modo_desactivado: 'Seguimiento desactivado',
}
const ABIERTOS = ['nuevo', 'evaluado', 'pendiente_aprobacion', 'aprobado', 'pospuesto']
const hoy = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santo_Domingo' })
const haceDias = (n) => new Date(Date.now() - n * 864e5).toLocaleDateString('en-CA', { timeZone: 'America/Santo_Domingo' })
const fecha = (v) => (v ? new Date(v).toLocaleString('es-DO', { dateStyle: 'short', timeStyle: 'short' }) : '—')
const dinero = (n) => 'RD$ ' + Number(n || 0).toLocaleString('es-DO', { maximumFractionDigits: 0 })

export function LunaSeguimiento() {
  const [datos, setDatos] = useState(null)
  const [cfg, setCfg] = useState(null)
  const [filtro, setFiltro] = useState({ desde: haceDias(30), hasta: hoy(), vendedor: '', estado: '' })
  const [aviso, setAviso] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [abierta, setAbierta] = useState(null) // oportunidad con el panel de acciones abierto
  const [texto, setTexto] = useState('')
  const [buscar, setBuscar] = useState('')
  const [clientes, setClientes] = useState([])

  const cargar = async (f = filtro) => {
    setOcupado(true)
    const { data, error } = await supabase.rpc('luna27_panel', {
      p_desde: f.desde || null, p_hasta: f.hasta || null, p_vendedor: f.vendedor || null, p_estado: f.estado || null,
    })
    setOcupado(false)
    if (error) { setAviso(error.message); return }
    setDatos(data)
    setCfg(data?.config?.existe ? { ...data.config } : null)
  }
  const correr = async (fn, ok) => {
    if (ocupado) return
    setOcupado(true); setAviso('')
    try {
      const { error } = await fn()
      if (error) throw error
      setAviso(ok)
      setOcupado(false)
      await cargar()
    } catch (e) { setAviso(e.message); setOcupado(false) }
  }
  const guardar = () => correr(() => supabase.rpc('luna27_config_guardar', { p: {
    modo: cfg.modo, horas_espera: +cfg.horas_espera, hora_inicio: +cfg.hora_inicio, hora_fin: +cfg.hora_fin,
    dias: cfg.dias, dias_entre_cliente: +cfg.dias_entre_cliente, limite_diario: +cfg.limite_diario,
    plantilla_general: cfg.plantilla_general || '', plantilla_producto: cfg.plantilla_producto || '',
  } }), 'Configuración guardada. Los valores fuera de rango se ajustan a los límites seguros.')
  const pausar = (p) => {
    const motivo = p ? window.prompt('Motivo de la pausa de emergencia:', 'Pausa manual') : null
    if (p && motivo === null) return
    correr(() => supabase.rpc('luna27_pausa', { p_pausa: p, p_motivo: motivo }), p ? 'Seguimiento en pausa.' : 'Seguimiento reanudado.')
  }
  const accion = (o, a, extra = {}) => correr(
    () => supabase.rpc('luna27_accion', { p_oportunidad: o.id, p_accion: a, p_datos: extra }), 'Listo.')
  const buscarClientes = async () => {
    const { data, error } = await supabase.rpc('luna27_buscar_cliente', { p_texto: buscar })
    if (error) setAviso(error.message); else setClientes(data || [])
  }

  const m = datos?.metricas
  const v = m?.ventas
  const campo = (k, etiqueta, min, max) => (
    <label className="flex flex-col text-xs">{etiqueta}
      <input type="number" min={min} max={max} className="rounded border p-1 w-24" value={cfg[k] ?? ''}
        onChange={(e) => setCfg({ ...cfg, [k]: e.target.value })} />
    </label>
  )

  return (
    <details onToggle={(e) => { if (e.currentTarget.open && !datos) cargar() }} className="rounded-xl border bg-white p-4 text-sm space-y-4">
      <summary className="cursor-pointer font-semibold">Seguimiento automático de Luna</summary>
      <p className="text-slate-600">Luna revisa las cotizaciones sin respuesta y propone un mensaje corto de seguimiento. Solo escribe dentro de la ventana de 24 horas de WhatsApp, una vez por cotización, sin precios, existencia ni descuentos. Cliente dudoso o compra que no se puede verificar → queda para que una persona decida.</p>

      {datos && !cfg && <p className="text-amber-700">Esta empresa todavía no tiene configuración de seguimiento.</p>}
      {cfg && <>
        <div className={'rounded-lg p-3 border ' + (cfg.envio_real_autorizado ? 'bg-amber-50 border-amber-300' : 'bg-slate-50')}>
          <b>Envío real: {cfg.envio_real_autorizado ? 'autorizado por el propietario' : 'NO autorizado'}</b>
          {!cfg.envio_real_autorizado && <span> — mientras tanto Luna solo simula: anota a quién le habría escrito, sin enviar nada.</span>}
          {cfg.pausa && <div className="text-red-700 mt-1">PAUSA DE EMERGENCIA activa{cfg.pausa_motivo ? ': ' + cfg.pausa_motivo : ''}.</div>}
        </div>

        <div className="flex flex-wrap gap-3 items-end">
          <label className="flex flex-col text-xs">Modo
            <select className="rounded border p-1" value={cfg.modo} onChange={(e) => setCfg({ ...cfg, modo: e.target.value })}>
              {Object.entries(MODOS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
            </select>
          </label>
          {campo('horas_espera', 'Horas después de cotizar (18–23)', 18, 23)}
          {campo('hora_inicio', 'Desde (hora, 9–17)', 9, 17)}
          {campo('hora_fin', 'Hasta (hora, 10–18)', 10, 18)}
          {campo('dias_entre_cliente', 'Días entre seguimientos al mismo cliente (7–90)', 7, 90)}
          {campo('limite_diario', 'Máximo por día (1–50)', 1, 50)}
          <div className="flex gap-1 items-center text-xs">Días:
            {DIAS.map(([n, t]) => <label key={n} className="flex items-center gap-0.5">
              <input type="checkbox" checked={(cfg.dias || []).includes(n)}
                onChange={(e) => setCfg({ ...cfg, dias: e.target.checked ? [...(cfg.dias || []), n].sort() : (cfg.dias || []).filter((d) => d !== n) })} />{t}
            </label>)}
          </div>
        </div>
        <label className="flex flex-col text-xs">Mensaje general (vacío = el de fábrica: «{cfg.defecto_general}»)
          <textarea rows={2} className="rounded border p-1" value={cfg.plantilla_general || ''} onChange={(e) => setCfg({ ...cfg, plantilla_general: e.target.value })} />
        </label>
        <label className="flex flex-col text-xs">Mensaje con la pieza, lleva {'{pieza}'} (vacío = «{cfg.defecto_producto}»)
          <textarea rows={2} className="rounded border p-1" value={cfg.plantilla_producto || ''} onChange={(e) => setCfg({ ...cfg, plantilla_producto: e.target.value })} />
        </label>
        <p className="text-xs text-slate-500">Sin números, precios, descuentos, existencia ni promesas de entrega. Exclusiones: use «Excluir» en la bandeja; también respeta la lista «No seguir» y los chats privados.</p>
        <div className="flex gap-2 flex-wrap">
          <button type="button" disabled={ocupado} className="rounded bg-blue-600 text-white px-3 py-1" onClick={guardar}>Guardar configuración</button>
          {cfg.pausa
            ? <button type="button" disabled={ocupado} className="rounded border px-3 py-1" onClick={() => pausar(false)}>Quitar pausa</button>
            : <button type="button" disabled={ocupado} className="rounded bg-red-600 text-white px-3 py-1" onClick={() => pausar(true)}>Pausa de emergencia</button>}
        </div>
      </>}

      <div className="flex flex-wrap gap-2 items-end border-t pt-3">
        <label className="flex flex-col text-xs">Desde<input type="date" className="rounded border p-1" value={filtro.desde} onChange={(e) => setFiltro({ ...filtro, desde: e.target.value })} /></label>
        <label className="flex flex-col text-xs">Hasta<input type="date" className="rounded border p-1" value={filtro.hasta} onChange={(e) => setFiltro({ ...filtro, hasta: e.target.value })} /></label>
        <label className="flex flex-col text-xs">Vendedor (métricas)
          <select className="rounded border p-1" value={filtro.vendedor} onChange={(e) => setFiltro({ ...filtro, vendedor: e.target.value })}>
            <option value="">Todos</option>
            {(datos?.vendedores || []).map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
          </select>
        </label>
        <label className="flex flex-col text-xs">Estado
          <select className="rounded border p-1" value={filtro.estado} onChange={(e) => setFiltro({ ...filtro, estado: e.target.value })}>
            <option value="">Todos</option>
            {['evaluado', 'pendiente_aprobacion', 'aprobado', 'pospuesto', 'enviado', 'incierto', 'rechazado', 'derivado', 'comprado', 'excluido', 'vencido'].map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
          </select>
        </label>
        <button type="button" disabled={ocupado} className="rounded border px-3 py-1" onClick={() => cargar()}>{ocupado ? 'Cargando…' : 'Actualizar'}</button>
      </div>
      <p role="status" className="text-blue-800">{aviso}</p>

      {m && <div className="grid grid-cols-2 md:grid-cols-5 gap-2 text-xs">
        {[['Cotizaciones', m.cotizaciones], ['Sin respuesta', m.sin_respuesta], ['Aptos', m.elegibles], ['Bloqueados', m.bloqueados],
          ['Revisión humana', m.revision_humana], ['Simulados', m.simulados], ['Por aprobar', m.pendientes_aprobacion], ['Enviados', m.enviados],
          ['Entregados', m.entregados], ['Respondieron', m.respondieron], ['Inciertos', m.inciertos], ['Errores', m.errores_envio],
          ['Duplicados evitados', m.duplicados_bloqueados], ['Compraron antes', m.compraron_antes],
          ['Conversión', m.conversion_pct == null ? '—' : m.conversion_pct + ' %']].map(([t, n]) =>
          <div key={t} className="rounded border p-2"><div className="text-slate-500">{t}</div><div className="text-lg font-semibold">{n ?? 0}</div></div>)}
        <div className="rounded border p-2 col-span-2 md:col-span-5">
          Ventas tras seguimiento enviado — <b>confirmadas</b> (misma pieza, 7 días): {v?.enviados_confirmadas ?? 0} ({dinero(v?.enviados_monto_confirmado)}) ·
          <b> potenciales</b> (otra compra del cliente): {v?.enviados_potenciales ?? 0} ({dinero(v?.enviados_monto_potencial)}) ·
          simulados que compraron solos (línea base): {v?.simulados_con_venta ?? 0}. Lo demás no se atribuye a Luna. Costo IA: 0.
        </div>
        {m.bloqueos_por_motivo && Object.keys(m.bloqueos_por_motivo).length > 0 && <div className="col-span-2 md:col-span-5 text-slate-600">
          Bloqueos: {Object.entries(m.bloqueos_por_motivo).map(([k, n]) => `${MOTIVOS[k] || k}: ${n}`).join(' · ')}
        </div>}
      </div>}

      {datos && <div className="overflow-auto max-h-[32rem]">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 bg-white"><tr>
            <th>Cliente</th><th>Teléfono</th><th>Identificación</th><th>Pieza</th><th>Cotizado</th><th>Último mensaje</th>
            <th>Compra</th><th>Decisión</th><th>Mensaje propuesto</th><th>Estado</th><th></th>
          </tr></thead>
          <tbody>
            {(datos.bandeja || []).length === 0 && <tr><td colSpan={11} className="py-3 text-slate-500">No hay cotizaciones en ese rango.</td></tr>}
            {(datos.bandeja || []).map((o) => <React.Fragment key={o.id}>
              <tr className="border-t align-top">
                <td>{o.cliente}{o.cliente_vinculado ? '' : ' (sin vincular)'}</td>
                <td>{o.telefono || '—'}</td>
                <td>{o.identificacion || '—'}</td>
                <td>{o.producto || '—'}</td>
                <td>{fecha(o.momento_precio)} <span className="text-slate-500">({o.horas} h)</span></td>
                <td className="max-w-[12rem] truncate" title={o.ultimo_mensaje}>{o.ultimo_mensaje}</td>
                <td>{o.compra || '—'}</td>
                <td className={o.decision === 'apto' ? 'text-green-700' : 'text-amber-700'}>{MOTIVOS[o.motivo] || o.motivo}</td>
                <td className="max-w-[16rem]">{o.mensaje}{o.editado ? ' (editado)' : ''}</td>
                <td>{o.estado}{o.simulado_en ? ' · simulado ' + fecha(o.simulado_en) : ''}{o.envio ? ' · envío ' + o.envio : ''}</td>
                <td><button type="button" className="underline" onClick={() => { setAbierta(abierta === o.id ? null : o.id); setTexto(o.mensaje || ''); setClientes([]); setBuscar('') }}>Acciones</button></td>
              </tr>
              {abierta === o.id && <tr><td colSpan={11} className="bg-slate-50 p-2 space-y-2">
                {ABIERTOS.includes(o.estado) ? <>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" disabled={ocupado || cfg?.modo === 'simulacion' || o.decision !== 'apto'} className="rounded bg-green-600 text-white px-2 py-0.5 disabled:opacity-40"
                      title={cfg?.modo === 'simulacion' ? 'En simulación no se aprueba' : ''} onClick={() => accion(o, 'aprobar')}>Aprobar</button>
                    <button type="button" disabled={ocupado} className="rounded border px-2 py-0.5" onClick={() => accion(o, 'rechazar', { nota: window.prompt('Nota (opcional):') || undefined })}>Rechazar</button>
                    <button type="button" disabled={ocupado} className="rounded border px-2 py-0.5" onClick={() => {
                      const d = window.prompt('Posponer hasta (AAAA-MM-DD, máximo 7 días):', haceDias(-2)); if (d) accion(o, 'posponer', { hasta: d + 'T09:00:00-04:00' })
                    }}>Posponer</button>
                    <button type="button" disabled={ocupado} className="rounded border px-2 py-0.5" onClick={() => accion(o, 'comprado')}>Marcar comprado</button>
                    <button type="button" disabled={ocupado} className="rounded border px-2 py-0.5" onClick={() => accion(o, 'verificar_sin_compra', { nota: 'Verificado en caja: no compró' })}>Verificado: no compró</button>
                    <button type="button" disabled={ocupado} className="rounded border px-2 py-0.5" onClick={() => accion(o, 'derivar')}>Derivar a vendedor</button>
                    <button type="button" disabled={ocupado || !o.telefono} className="rounded border px-2 py-0.5" onClick={() => {
                      const f = window.prompt('¿Cómo autorizó el cliente que le escribieran?'); if (f) accion(o, 'consentimiento', { fuente: f, alcance: 'cotizacion' })
                    }}>Registrar consentimiento</button>
                    <button type="button" disabled={ocupado || !o.telefono} className="rounded border border-red-300 text-red-700 px-2 py-0.5" onClick={() => {
                      if (window.confirm('¿Excluir este número de todos los seguimientos?')) accion(o, 'excluir', { motivo: 'Excluido desde la bandeja de Luna' })
                    }}>Excluir</button>
                  </div>
                  <div className="flex gap-2 items-start">
                    <textarea rows={2} className="rounded border p-1 flex-1" value={texto} onChange={(e) => setTexto(e.target.value)} />
                    <button type="button" disabled={ocupado} className="rounded border px-2 py-0.5" onClick={() => accion(o, 'editar', { mensaje: texto })}>Guardar mensaje</button>
                  </div>
                </> : <p className="text-slate-500">Ya no está abierta ({o.estado}).</p>}
                <div className="flex gap-2 items-center flex-wrap">
                  <span>Vincular cliente (lo decide usted; nunca se vincula solo por el nombre):</span>
                  <input className="rounded border p-1" placeholder="Nombre o teléfono" value={buscar} onChange={(e) => setBuscar(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') buscarClientes() }} />
                  <button type="button" className="rounded border px-2 py-0.5" onClick={buscarClientes}>Buscar</button>
                  {o.cliente_vinculado && <button type="button" disabled={ocupado} className="underline" onClick={() => accion(o, 'desvincular')}>Desvincular</button>}
                </div>
                {clientes.length > 0 && <ul className="pl-4 list-disc">
                  {clientes.map((c) => <li key={c.id}>{c.nombre} {c.telefono ? '· ' + c.telefono : ''}{' '}
                    <button type="button" disabled={ocupado || !o.telefono} className="underline" onClick={() => {
                      if (window.confirm(`¿Vincular el teléfono ${o.telefono} con ${c.nombre}?`)) accion(o, 'vincular', { cliente_id: c.id })
                    }}>Vincular</button></li>)}
                </ul>}
              </td></tr>}
            </React.Fragment>)}
          </tbody>
        </table>
      </div>}
    </details>
  )
}
