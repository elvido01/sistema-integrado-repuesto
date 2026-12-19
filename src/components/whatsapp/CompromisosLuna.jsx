// Luna 2.9.2.2 — COMPROMISOS COMERCIALES DE LUNA (prototipo en SIMULACIÓN).
// Lee la memoria comercial del laboratorio (no la base: la migración no está aplicada).
// Las acciones son simuladas: cambian el estado en esta sesión, nunca en producción. Sin alertas externas.
import React, { useMemo, useState } from 'react'
import { MemoriaComercial, ABIERTOS } from '../../../supabase/functions/_shared/luna2922/compromisos.mjs'
import { fechaLocal, relativo, vencimiento } from '../../../supabase/functions/_shared/luna2922/tiempo.mjs'

const FILTROS = [
  ['pendientes', 'Pendientes', (c) => ABIERTOS.has(c.estado)],
  ['hoy', 'Para hoy', (c, h) => ABIERTOS.has(c.estado) && c.fecha_prevista === h],
  ['vencidos', 'Vencidos', (c) => c.estado === 'vencido'],
  ['sin_responsable', 'Sin responsable', (c) => ABIERTOS.has(c.estado) && !c.responsable_usuario_id && c.responsable_tipo !== 'cliente'],
  ['esperando', 'Clientes esperando respuesta', (c) => ABIERTOS.has(c.estado) && c.clase === 'solicitud_cliente'],
  ['despacho', 'Pedidos pendientes de despacho', (c) => ABIERTOS.has(c.estado) && c.tipo === 'despacho'],
  ['cotizacion', 'Cotizaciones pendientes', (c) => ABIERTOS.has(c.estado) && c.tipo === 'enviar_cotizacion'],
  ['suplidor', 'Consultas a suplidores', (c) => ABIERTOS.has(c.estado) && ['consultar_suplidor', 'avisar_llegada', 'pieza_pendiente'].includes(c.tipo)],
  ['llamadas', 'Llamadas prometidas', (c) => ABIERTOS.has(c.estado) && c.tipo === 'llamar'],
  ['recibos', 'Recibos pendientes de enviar', (c) => ABIERTOS.has(c.estado) && ['enviar_recibo', 'enviar_factura'].includes(c.tipo)],
  ['hechas', 'Gestiones completadas', (c) => ['cumplido', 'cancelado', 'sustituido'].includes(c.estado)],
]
const COLOR = { vencido: 'bg-red-100 text-red-800', proximo_a_vencer: 'bg-amber-100 text-amber-800', pendiente: 'bg-sky-100 text-sky-800', confirmado: 'bg-sky-100 text-sky-800',
  en_proceso: 'bg-indigo-100 text-indigo-800', cumplido: 'bg-emerald-100 text-emerald-800', cancelado: 'bg-slate-100 text-slate-600', sustituido: 'bg-slate-100 text-slate-600',
  detectado: 'bg-violet-100 text-violet-800', pendiente_verificacion: 'bg-violet-100 text-violet-800', en_disputa: 'bg-red-100 text-red-800', propuesto: 'bg-violet-100 text-violet-800' }

function pendiente(c, ahora) {
  const v = vencimiento(c)
  if (v === null) return c.condicion ? `sin fecha (${c.condicion})` : 'sin fecha'
  const min = Math.round((v - ahora) / 60000)
  return min >= 0 ? `vence en ${min >= 120 ? Math.round(min / 60) + ' h' : min + ' min'}` : `vencido hace ${-min >= 120 ? Math.round(-min / 60) + ' h' : -min + ' min'}`
}

/** memorias: [{ conversacion, cliente, memoria(exportada), ultimo }] · alCambiar(i, memoriaNueva) */
export default function CompromisosLuna({ memorias = [], ahora = Date.now(), alCambiar }) {
  const [filtro, setFiltro] = useState('pendientes')
  const [historial, setHistorial] = useState(null)
  const hoy = fechaLocal(ahora)
  const filas = useMemo(() => memorias.flatMap((m, i) => (m.memoria?.compromisos || []).map((c) => ({ c, i, m }))), [memorias])
  const f = FILTROS.find(([k]) => k === filtro)
  const visibles = filas.filter(({ c }) => f[2](c, hoy))
  function accion(i, id, tipo, extra = {}) {
    const d = memorias[i].memoria
    const mem = new MemoriaComercial({ tenant_id: d.tenant_id, conversation_id: d.conversation_id, canal: d.canal, zona: d.zona, datos: d })
    const c = mem.compromisos.find((x) => x.id === id)
    const r = mem.accion(id, tipo, { version: c?.version, por: 'persona (simulación)', ahora, ...extra })
    if (r.ok) alCambiar?.(i, mem.exportar())
  }
  return <details className="mt-3 rounded-lg border border-emerald-200 bg-white p-3" open>
    <summary className="cursor-pointer text-sm font-semibold text-emerald-900">COMPROMISOS COMERCIALES DE LUNA · simulación</summary>
    <p className="mt-1 text-xs text-slate-500">Detectados en las conversaciones del laboratorio. Las acciones son simuladas: no cambian nada en producción ni avisan a nadie.</p>
    <div className="mt-2 flex flex-wrap gap-1">
      {FILTROS.map(([k, t, fn]) => <button key={k} type="button" onClick={() => setFiltro(k)}
        className={`rounded border px-2 py-0.5 text-[11px] ${filtro === k ? 'border-emerald-600 bg-emerald-50 font-semibold' : 'border-slate-200'}`}>{t} ({filas.filter(({ c }) => fn(c, hoy)).length})</button>)}
    </div>
    {!visibles.length && <p className="mt-2 text-xs text-slate-500">Nada en esta vista.</p>}
    <div className="mt-2 space-y-2">
      {visibles.map(({ c, i, m }) => <div key={i + c.id} className="rounded border border-slate-200 p-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded px-1.5 py-0.5 font-semibold ${COLOR[c.estado] || 'bg-slate-100'}`}>{c.estado.replace(/_/g, ' ')}</span>
          <b>{c.descripcion}</b>
          <span className="text-slate-500">{c.confirmado_por_persona ? 'confirmado por una persona' : 'detectado automáticamente · requiere confirmación'}</span>
          {c.requiere_revision && <span className="rounded bg-red-600 px-1.5 text-white">requiere revisión</span>}
        </div>
        <p className="mt-1 text-slate-600">Cliente: {m.cliente || 'cliente anonimizado'} · Conversación: {m.conversacion} · Responsable: {c.responsable_usuario_id || c.responsable_tipo} · Prioridad: {c.prioridad}</p>
        <p className="text-slate-600">Creado: {relativo(c.creado_en, ahora)} · Previsto: {c.fecha_prevista || '—'}{c.hora_prevista ? ` ${c.hora_prevista}${c.hora_inferida || c.fecha_aproximada ? ' (aprox.)' : ''}` : ''} · {ABIERTOS.has(c.estado) ? pendiente(c, ahora) : (c.motivo_cierre || '')}</p>
        <p className="text-slate-500">Evidencia ({c.evidencia?.quien}): «{c.evidencia?.fragmento}»</p>
        {m.ultimo && <p className="text-slate-500">Último mensaje relevante: «{m.ultimo}»</p>}
        {ABIERTOS.has(c.estado) && <div className="mt-1 flex flex-wrap gap-1">
          {[['confirmar', 'Confirmar'], ['en_proceso', 'En proceso'], ['cumplido', 'Cumplido'], ['revision', 'Solicitar revisión'], ['cancelar', 'Cancelar']].map(([k, t]) =>
            <button key={k} type="button" className="rounded border px-1.5 py-0.5 hover:bg-slate-50" onClick={() => accion(i, c.id, k)}>{t}</button>)}
          <button type="button" className="rounded border px-1.5 py-0.5 hover:bg-slate-50" onClick={() => accion(i, c.id, 'asignar', { responsable: 'vendedor (simulación)' })}>Asignar</button>
          <button type="button" className="rounded border px-1.5 py-0.5 hover:bg-slate-50" onClick={() => { const f2 = window.prompt('Nueva fecha (AAAA-MM-DD)', c.fecha_prevista || hoy); if (f2) accion(i, c.id, 'cambiar_fecha', { fecha_prevista: f2 }) }}>Cambiar fecha</button>
        </div>}
        <button type="button" className="mt-1 text-[11px] text-slate-500 underline" onClick={() => setHistorial(historial === c.id ? null : c.id)}>Historial</button>
        {historial === c.id && <ul className="ml-4 list-disc text-slate-500">{(m.memoria.historial || []).filter((h) => h.compromiso_id === c.id).map((h, k) =>
          <li key={k}>v{h.version}: {h.de || '—'} → {h.a} · {h.motivo} · {h.por} · {relativo(h.en, ahora)}</li>)}</ul>}
      </div>)}
    </div>
  </details>
}
