// Luna 2.8.3-B.1 — «Consentimiento de WhatsApp» en el administrador de Luna.
// SOLO SIMULACIÓN: aquí no hay ningún botón que envíe mensajes reales ni que
// active la captura real (la base lo impide con un CHECK). El simulador usa
// clientes y cotizaciones FICTICIOS (teléfono 555) separados de los datos
// reales; la base vuelve a comprobar que quien lo usa es administrador.
import React, { useState } from 'react'
import { supabase } from '@/lib/customSupabaseClient'

const AVISO = 'SIMULACIÓN — No se enviarán mensajes a clientes.'
const RES = { aceptado: 'Aceptado', rechazado: 'Rechazado', duplicado: 'Duplicado (ya procesado)', texto_libre: 'Texto libre: no crea permiso' }
const MOTIVO = {
  evento_ya_procesado: 'el proveedor repitió el mismo evento', misma_opcion_ya_registrada: 'ya estaba registrada esa opción',
  negativa_previa_prevalece: 'antes dijo que no: prevalece la negativa', negativa_prevalece: 'la negativa reemplaza al sí',
  referencia_desconocida: 'el botón no corresponde a ninguna solicitud', sin_referencia_al_mensaje_original: 'no responde al mensaje original',
  otra_conversacion: 'viene de otra conversación', otro_destinatario: 'viene de otro cliente', otro_canal: 'viene de otro canal',
  fuera_de_orden: 'llegó antes de la solicitud', vencida: 'la solicitud ya venció', solicitud_cancelada: 'la solicitud se canceló',
  no_es_evento_estructurado: 'no es una pulsación de botón', compra_posterior: 'el cliente ya compró',
}
const n = (v) => (v == null ? 0 : v)

export function LunaConsentimientoB1() {
  const [datos, setDatos] = useState(null)
  const [sim, setSim] = useState(null)
  const [log, setLog] = useState([])
  const [libre, setLibre] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')

  const cargar = async () => {
    const { data, error: e } = await supabase.rpc('luna283b1_estado')
    if (e) { setError(e.message); return }
    setDatos(data)
  }
  const simular = async (accion, p = {}, etiqueta = accion) => {
    if (ocupado) return null
    setOcupado(true); setError('')
    const { data, error: e } = await supabase.rpc('luna283b1_simulador', { p_accion: accion, p })
    setOcupado(false)
    if (e) { setError(e.message); return null }
    if (accion === 'crear') { setSim(data); setLog([]) } else if (accion === 'limpiar') { setSim(null); setLog([]) }
    else setLog((l) => [{ etiqueta, r: data }, ...l].slice(0, 12))
    cargar()
    return data
  }
  const ref = (op) => sim?.botones?.find((b) => b.opcion === op)?.ref
  const boton = (op, variante = 'normal', etiqueta) => simular('boton', { solicitud: sim.solicitud, ref: ref(op), variante }, etiqueta)
  const ultimoEvento = log.find((x) => x.r?.evento_id)?.r?.evento_id

  const c = datos?.consentimientos
  return (
    <details onToggle={(e) => { if (e.currentTarget.open && !datos) cargar() }} className="rounded-lg border p-2" data-prueba="consentimiento-b1">
      <summary className="cursor-pointer text-xs font-semibold">Consentimiento de WhatsApp</summary>
      <div className="mt-2 space-y-2 text-xs">
        <div className="rounded border-2 border-amber-500 bg-amber-50 p-2 text-sm font-bold text-amber-900" role="status" data-prueba="aviso-simulacion">{AVISO}</div>
        {error && <div className="rounded bg-red-50 p-1 text-red-800" role="alert">{error}</div>}
        {datos && <>
          <div className="grid grid-cols-2 gap-1 sm:grid-cols-4" data-prueba="b1-banderas">
            <div className="rounded border p-1">Simulación de botones: <b>{datos.banderas.simulacion ? 'activa' : 'apagada'}</b></div>
            <div className="rounded border p-1">Envío real de solicitudes: <b>DESACTIVADO</b></div>
            <div className="rounded border p-1">Captura real de respuestas: <b>DESACTIVADA</b></div>
            <div className="rounded border p-1">Seguimientos reales: <b>{datos.banderas.seguimiento_real ? 'autorizados' : 'DESACTIVADOS'}</b></div>
          </div>
          <div className="rounded border p-1 text-slate-700">
            <b>Proveedor (Zernio):</b> {datos.proveedor.botones}. {datos.proveedor.webhook}. Ventana: {datos.proveedor.ventana}. <b>{datos.proveedor.estado}</b>.
          </div>
          <div className="grid grid-cols-2 gap-1 sm:grid-cols-4" data-prueba="b1-contadores">
            {[['Propuestas (7 días)', datos.propuestas_ultimos_7_dias], ['Solicitudes simuladas', datos.real.solicitudes_simuladas], ['Solicitudes reales', datos.real.solicitudes],
              ['Permisos positivos', c.positivos], ['Respuestas negativas', c.negativos], ['«Yo les aviso»', c.yo_aviso], ['Vencidos', c.vencidos], ['Revocados', c.revocados],
              ['Pendientes de revisión', c.suspendidos_revision], ['Duplicados evitados', datos.eventos.duplicados_evitados], ['Eventos rechazados', datos.eventos.rechazados],
              ['Permisos reales', c.reales]].map(([k, v]) => (
              <div key={k} className="rounded border p-1"><div className="text-slate-500">{k}</div><div className="text-base font-semibold">{n(v)}</div></div>))}
          </div>
          {datos.motivos_no_propuesta && Object.keys(datos.motivos_no_propuesta).length > 0 && (
            <div className="text-slate-600">Por qué no se propondría pedir permiso (7 días): {Object.entries(datos.motivos_no_propuesta).map(([k, v]) => `${k.replace(/_/g, ' ')} ${v}`).join(' · ')}</div>)}
        </>}

        <div className="rounded border p-2" data-prueba="simulador">
          <div className="mb-1 font-semibold">Simulador (cliente y cotización ficticios)</div>
          {!sim && <button type="button" disabled={ocupado} className="rounded bg-sky-700 px-2 py-0.5 text-white" onClick={() => simular('crear')}>Crear solicitud de prueba</button>}
          {sim && <div className="flex flex-col gap-2 sm:flex-row">
            <div className="w-full max-w-xs rounded-lg bg-[#e5ddd5] p-2" data-prueba="vista-whatsapp" aria-label="Vista previa de WhatsApp (simulación)">
              <div className="rounded-lg bg-white p-2 shadow">
                <div className="text-[13px]">{sim.texto}</div>
                <div className="mt-1 text-right text-[10px] text-slate-400">simulación</div>
              </div>
              {sim.botones.map((b) => (
                <button key={b.opcion} type="button" disabled={ocupado} data-opcion={b.opcion} onClick={() => boton(b.opcion, 'normal', `Pulsó «${b.titulo}»`)}
                  className="mt-1 w-full rounded-lg bg-white py-1 text-[13px] font-medium text-sky-700 shadow">{b.titulo}</button>))}
            </div>
            <div className="flex flex-1 flex-col gap-1">
              <div className="flex flex-wrap gap-1">
                <button type="button" disabled={ocupado || !ultimoEvento} className="rounded border px-2 py-0.5" onClick={() => simular('boton', { solicitud: sim.solicitud, ref: ref('si'), evento_id: ultimoEvento }, 'Webhook duplicado')}>Webhook duplicado</button>
                <button type="button" disabled={ocupado} className="rounded border px-2 py-0.5" onClick={() => boton('si', 'fuera_de_orden', 'Mensaje fuera de orden')}>Fuera de orden</button>
                <button type="button" disabled={ocupado} className="rounded border px-2 py-0.5" onClick={() => boton('si', 'otra_conversacion', 'Respuesta de otra conversación')}>Otra conversación</button>
                <button type="button" disabled={ocupado} className="rounded border px-2 py-0.5" onClick={() => simular('texto', { solicitud: sim.solicitud, texto: 'No me escriban más' }, 'Revocación')}>Revocación</button>
                <button type="button" disabled={ocupado} className="rounded border px-2 py-0.5" onClick={() => simular('vencer', { solicitud: sim.solicitud }, 'Vencimiento')}>Vencimiento</button>
                <button type="button" disabled={ocupado} className="rounded border px-2 py-0.5" onClick={() => simular('compra', { solicitud: sim.solicitud }, 'Compra posterior')}>Compra posterior</button>
                <button type="button" disabled={ocupado} className="rounded border px-2 py-0.5" onClick={() => simular('consumir', { solicitud: sim.solicitud }, 'Intentar el seguimiento (simulado)')}>Intentar seguimiento</button>
                <button type="button" disabled={ocupado} className="rounded border px-2 py-0.5 text-red-700" onClick={() => simular('limpiar')}>Limpiar simulación</button>
              </div>
              <form className="flex gap-1" onSubmit={(e) => { e.preventDefault(); if (libre.trim()) { simular('texto', { solicitud: sim.solicitud, texto: libre }, `Escribió «${libre}»`); setLibre('') } }}>
                <input value={libre} onChange={(e) => setLibre(e.target.value)} placeholder="Respuesta libre del cliente (prueba)" className="flex-1 rounded border px-1" aria-label="Respuesta libre" />
                <button type="submit" disabled={ocupado} className="rounded border px-2">Enviar (simulado)</button>
              </form>
              <ul className="space-y-0.5" data-prueba="b1-resultados">
                {log.map((x, i) => (
                  <li key={i} className="rounded bg-slate-50 px-1">
                    <b>{x.etiqueta}</b>: {x.r?.ok === true ? 'el seguimiento se habría enviado (simulado, una sola vez)' : x.r?.ok === false ? `no se envía (${(x.r.motivo || '').replace(/_/g, ' ')})`
                      : RES[x.r?.resultado] || x.r?.efecto || JSON.stringify(x.r)}{x.r?.motivo && x.r?.ok === undefined ? ` — ${MOTIVO[x.r.motivo] || x.r.motivo.replace(/_/g, ' ')}` : ''}{x.r?.efecto ? ` — ${x.r.efecto}` : ''}
                  </li>))}
              </ul>
            </div>
          </div>}
        </div>
        <p className="text-slate-500">Un texto escrito («Sí, escríbanme», 👍, audio o foto) nunca es permiso: solo la pulsación de un botón verificable. Las negativas y revocaciones escritas sí se aplican siempre.</p>
      </div>
    </details>
  )
}
