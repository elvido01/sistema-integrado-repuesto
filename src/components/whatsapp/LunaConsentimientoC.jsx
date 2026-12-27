// Luna 2.8.3-C — «Permisos de seguimiento (botones reales)» en el administrador de Luna.
// Solo dueño/administrador: la base vuelve a comprobarlo (luna_privada.admin_27) y
// nunca cruza empresas. Desde aquí se puede VER, SUSPENDER, REVOCAR, PAUSAR y bajar
// límites. NO hay botón para activar, reanudar ni registrar una aceptación: activar
// es un procedimiento en la base (docs/CRM_LUNA_ETAPA_2_8_3_C_AUDITORIA_CODEX.md).
import React, { useState } from 'react'
import { supabase } from '@/lib/customSupabaseClient'

const SOL = { pendiente: 'Pendientes', enviada: 'Enviadas', respondida: 'Respondidas', vencida: 'Vencidas', cancelada: 'Canceladas', incierta: 'Inciertas' }
const n = (v) => (v == null ? 0 : v)
const fecha = (v) => (v ? new Date(v).toLocaleString('es-DO', { dateStyle: 'short', timeStyle: 'short' }) : '—')

export function LunaConsentimientoC() {
  const [datos, setDatos] = useState(null)
  const [evidencia, setEvidencia] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  const [aviso, setAviso] = useState('')

  const llamar = async (accion, p = {}) => {
    if (ocupado) return null
    setOcupado(true); setAviso('')
    const { data, error } = await supabase.rpc('luna283c_admin', { p_accion: accion, p })
    setOcupado(false)
    if (error) { setAviso(error.message); return null }
    return data
  }
  const cargar = async () => { const d = await llamar('estado'); if (d) setDatos(d) }
  const hacer = async (accion, p, texto) => {
    const d = await llamar(accion, p)
    if (d) { setAviso(texto); cargar() }
  }

  const k = datos?.controles
  const resp = datos?.respuestas || {}
  const suma = (pref) => Object.entries(resp).filter(([x]) => x.startsWith(pref)).reduce((a, [, v]) => a + v, 0)
  return (
    <details onToggle={(e) => { if (e.currentTarget.open && !datos) cargar() }} className="rounded-lg border p-2" data-prueba="consentimiento-c">
      <summary className="cursor-pointer text-xs font-semibold">Permisos de seguimiento (botones reales)</summary>
      <div className="mt-2 space-y-2 text-xs">
        {aviso && <div className="rounded bg-slate-100 p-1" role="status">{aviso}</div>}
        {k && <>
          <div className={'rounded border-2 p-2 font-semibold ' + (k.solicitud ? 'border-amber-500 bg-amber-50 text-amber-900' : 'border-sky-400 bg-sky-50 text-sky-900')} role="status">
            {k.pausa ? 'PAUSA: no se piden permisos ni se envían seguimientos del piloto.'
              : k.solicitud ? `ACTIVO (${k.modo === 'laboratorio' ? 'solo lista de prueba' : 'piloto'}): Luna pide permiso con botones, máximo ${k.limite_solicitudes_dia} por día.`
              : 'APAGADO: Luna no pide permisos reales a ningún cliente.'}
          </div>
          <div className="grid grid-cols-2 gap-1 sm:grid-cols-4">
            <div className="rounded border p-1">Solicitudes reales: <b>{k.solicitud_real ? 'encendidas' : 'apagadas'}</b></div>
            <div className="rounded border p-1">Captura de respuestas: <b>{k.captura_real ? 'encendida' : 'apagada'}</b></div>
            <div className="rounded border p-1">Seguimiento del piloto: <b>{k.seguimiento_piloto ? 'encendido' : 'apagado'}</b> (máx. {k.limite_seguimientos_dia}/día)</div>
            <div className="rounded border p-1">Pausa: <b>{k.pausa ? 'sí' : 'no'}</b>{k.pausa_motivo ? ' — ' + k.pausa_motivo : ''}</div>
          </div>
          <div className="grid grid-cols-3 gap-1 sm:grid-cols-6">
            {Object.entries(SOL).map(([c, t]) => <div key={c} className="rounded border p-1">{t}: <b>{n(datos.solicitudes[c])}</b></div>)}
          </div>
          <div className="grid grid-cols-2 gap-1 sm:grid-cols-4">
            <div className="rounded border p-1">Aceptadas: <b>{suma('si/')}</b></div>
            <div className="rounded border p-1">Rechazadas: <b>{suma('no/')}</b></div>
            <div className="rounded border p-1">Revocadas: <b>{n(resp['si/revocado'])}</b></div>
            <div className="rounded border p-1">Duplicados evitados: <b>{n(datos.duplicados_evitados)}</b></div>
            <div className="rounded border p-1">Seguimientos autorizados: <b>{n(datos.seguimientos.autorizados)}</b></div>
            <div className="rounded border p-1">Bloqueados: <b>{n(datos.seguimientos.bloqueados)}</b></div>
            <div className="rounded border p-1">Enviados: <b>{n(datos.seguimientos.enviados)}</b> (inciertos {n(datos.seguimientos.inciertos)})</div>
            <div className="rounded border p-1">Compraron antes del seguimiento: <b>{n(datos.compras_antes_del_seguimiento)}</b></div>
          </div>
          {Object.keys(datos.motivos_bloqueo || {}).length > 0 && <div>Motivos de bloqueo: {Object.entries(datos.motivos_bloqueo).map(([m, v]) => `${m} (${v})`).join(' · ')}</div>}
          {Object.keys(datos.eventos_rechazados || {}).length > 0 && <div>Pulsaciones rechazadas: {Object.entries(datos.eventos_rechazados).map(([m, v]) => `${m} (${v})`).join(' · ')}</div>}
          <ul className="divide-y rounded border">
            {(datos.recientes || []).map((s) => <li key={s.id} className="flex flex-wrap items-center gap-2 p-1">
              <span>{fecha(s.creada)}</span><span>{s.destinatario}</span><span>{s.producto || '—'}</span>
              <span className="font-semibold">{s.respuesta || s.estado}{s.envio_estado === 'incierto' ? ' (incierta)' : ''}</span>
              {s.consentimiento && <>
                <button type="button" className="rounded border px-1" disabled={ocupado} onClick={async () => setEvidencia(await llamar('evidencia', { consentimiento: s.consentimiento }))}>Evidencia</button>
                {String(s.respuesta).startsWith('si/') && !/revocado|consumido/.test(s.respuesta) &&
                  <button type="button" className="rounded border border-red-400 px-1 text-red-700" disabled={ocupado}
                    onClick={() => { if (window.confirm('¿Revocar este permiso? No se le escribirá a este cliente por esta cotización.')) hacer('revocar', { consentimiento: s.consentimiento }, 'Permiso revocado.') }}>Revocar</button>}
              </>}
            </li>)}
          </ul>
          {evidencia && <pre className="max-h-48 overflow-auto rounded bg-slate-50 p-1 text-[10px]" data-prueba="c-evidencia">{JSON.stringify(evidencia, null, 1)}</pre>}
          <div className="flex flex-wrap gap-2">
            {!k.pausa && <button type="button" className="rounded bg-red-600 px-2 py-1 font-semibold text-white" disabled={ocupado}
              onClick={() => { const m = window.prompt('Motivo de la pausa'); if (m !== null) hacer('pausar', { motivo: m }, 'Piloto de permisos en pausa.') }}>Pausar el piloto</button>}
            <button type="button" className="rounded border px-2 py-1" disabled={ocupado} onClick={cargar}>Actualizar</button>
          </div>
          <p className="text-slate-500">Reanudar o activar no se hace desde aquí: requiere el procedimiento en la base. Nadie puede registrar una aceptación a mano.</p>
        </>}
      </div>
    </details>
  )
}
