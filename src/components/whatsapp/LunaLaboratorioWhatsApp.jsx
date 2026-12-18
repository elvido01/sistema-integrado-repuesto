// Luna 2.8.3-B.3 — «Laboratorio de WhatsApp» (administrador de Luna).
// Tres modos separados: SIMULACIÓN · PRUEBA INTERNA (solo el número autorizado
// del propietario; desactivada hasta su autorización) · PRODUCCIÓN COMERCIAL
// (bloqueada). Aquí NO hay ningún botón que active envíos comerciales reales.
// El número del propietario nunca llega al navegador: solo su máscara. La base
// y la Edge Function luna-prueba-interna deciden y vuelven a comprobar todo.
import React, { useState } from 'react'
import { supabase } from '@/lib/customSupabaseClient'

const fecha = (v) => (v ? new Date(v).toLocaleString('es-DO', { dateStyle: 'short', timeStyle: 'medium', timeZone: 'America/Santo_Domingo' }) : '—')
const MOTIVOS = {
  sin_sesion: 'no hay una sesión abierta', prueba_interna_desactivada: 'la prueba interna está desactivada',
  autorizacion_vencida: 'la autorización temporal venció', usuario_no_autorizado: 'su usuario no es el autorizado',
  sin_permiso_administrativo: 'su usuario ya no es administrador', destinatario_no_configurado: 'falta el número autorizado del propietario',
  fuera_de_ventana: 'la ventana de 24 h está cerrada: escriba primero desde el WhatsApp autorizado', limite_de_mensajes: 'se llegó al límite de mensajes',
  sin_permiso_boton_valido: 'no hay un «Sí» válido por botón', solicitud_pendiente_en_la_sesion: 'ya hay una solicitud esperando respuesta',
  sesion_vencida: 'la sesión venció', conversacion_o_cuenta_cambio: 'cambió la conversación o la cuenta',
}
const leer = (m) => MOTIVOS[m] || String(m || '').replace(/_/g, ' ')
const PREVIA = 'PRUEBA INTERNA MOTOFLOW\n\n¿Le gustaría que le escribamos más adelante para saber si pudo resolver con la pieza que le cotizamos?'

export function LunaLaboratorioWhatsApp() {
  const [d, setD] = useState(null)
  const [aviso, setAviso] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [sim, setSim] = useState(null)
  const [log, setLog] = useState([])

  const lab = async (accion, p = {}) => {
    setOcupado(true); setAviso('')
    const { data, error } = await supabase.rpc('luna283b3_laboratorio', { p_accion: accion, p })
    setOcupado(false)
    if (error) { setAviso(error.message); return }
    setD(data)
  }
  const enviar = async (accion) => {
    setOcupado(true); setAviso('')
    const { data, error } = await supabase.functions.invoke('luna-prueba-interna', { body: { accion } })
    setOcupado(false)
    setAviso(error ? 'No se pudo: ' + error.message : data?.ok ? `Enviado (id ${data.id_confirmado ? 'confirmado' : 'sin confirmar'}).` : `No se envió: ${leer(data?.motivo || data?.estado)}`)
    lab('estado')
  }
  const simular = async (accion, p = {}, etiqueta = accion) => {
    setOcupado(true); setAviso('')
    const { data, error } = await supabase.rpc('luna283b1_simulador', { p_accion: accion, p })
    setOcupado(false)
    if (error) { setAviso(error.message); return }
    if (accion === 'crear') { setSim(data); setLog([]) } else if (accion === 'limpiar') { setSim(null); setLog([]) }
    else setLog((l) => [{ etiqueta, r: data }, ...l].slice(0, 12))
  }
  const ref = (op) => sim?.botones?.find((b) => b.opcion === op)?.ref
  const boton = (op, variante, etiqueta) => simular('boton', { solicitud: sim.solicitud, ref: ref(op), variante }, etiqueta)
  const ultimo = log.find((x) => x.r?.evento_id)?.r?.evento_id

  const m = d?.modos
  const s = d?.sesion
  const abierta = s?.estado === 'abierta'
  return (
    <details onToggle={(e) => { if (e.currentTarget.open && !d) lab('estado') }} className="rounded-lg border p-2" data-prueba="laboratorio">
      <summary className="cursor-pointer text-xs font-semibold">Laboratorio de WhatsApp</summary>
      {aviso && <div className="mt-2 rounded bg-amber-50 p-1 text-xs text-amber-900" role="status">{aviso}</div>}
      {d && <div className="mt-2 space-y-2 text-xs">
        <div className="grid gap-2 sm:grid-cols-3" data-prueba="lab-modos">
          <div className="rounded border-2 border-sky-500 bg-sky-50 p-2"><div className="font-bold">SIMULACIÓN</div><div>No se enviarán mensajes reales.</div><div>Estado: <b>{m.simulacion.activa ? 'activa' : 'apagada'}</b></div></div>
          <div className="rounded border-2 border-amber-500 bg-amber-50 p-2"><div className="font-bold">PRUEBA INTERNA</div><div>Solo número autorizado del propietario.</div>
            <div>Estado: <b>{m.prueba_interna.habilitada ? 'AUTORIZADA (temporal)' : 'DESACTIVADA'}</b>{d.autorizacion_vence ? ` · vence ${fecha(d.autorizacion_vence)}` : ''}</div></div>
          <div className="rounded border-2 border-red-500 bg-red-50 p-2"><div className="font-bold">PRODUCCIÓN COMERCIAL</div><div>Bloqueada.</div>
            <div>Solicitudes reales: <b>{m.produccion_comercial.envio_real_solicitudes ? 'sí' : 'no'}</b> · captura real: <b>{m.produccion_comercial.captura_real ? 'sí' : 'no'}</b> · seguimientos reales: <b>{m.produccion_comercial.seguimiento_real ? 'sí' : 'no'}</b></div></div>
        </div>
        <div className="grid gap-1 sm:grid-cols-2" data-prueba="lab-estado">
          <div className="rounded border p-1">Zernio: <b>{d.zernio.cuenta_whatsapp_conectada ? 'cuenta de WhatsApp conectada' : 'sin cuenta de WhatsApp'}</b></div>
          <div className="rounded border p-1">Webhook: {d.zernio.webhook}</div>
          <div className="rounded border p-1">Destinatario autorizado: <b data-prueba="lab-mascara">{d.destinatario.configurado ? d.destinatario.mascara : 'pendiente (el propietario debe entregarlo)'}</b>{d.destinatario.usted_es_el_autorizado ? ' · usted es el usuario autorizado' : ''}</div>
          <div className="rounded border p-1">Ventana de 24 h: <b>{d.ventana.abierta ? 'abierta' : 'cerrada'}</b>{d.ventana.motivo ? ` (${leer(d.ventana.motivo)})` : ''}</div>
          <div className="rounded border p-1">Límites: {d.limites.duracion_min} min · {d.limites.max_mensajes} mensajes · {d.limites.destinatarios} destinatario · reintentos {d.limites.reintentos}</div>
          <div className="rounded border p-1" data-prueba="lab-sesion">Sesión: <b>{s ? s.estado : 'ninguna'}</b>{s ? ` · usados ${s.usados} · restantes ${s.restantes} · vence ${fecha(s.vence)}` : ''}{s?.cierre_motivo ? ` · cierre: ${leer(s.cierre_motivo)}` : ''}</div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={ocupado || !m.prueba_interna.habilitada || abierta} className="rounded bg-amber-600 px-2 py-0.5 text-white disabled:opacity-40"
            title={!m.prueba_interna.habilitada ? 'Desactivada hasta la autorización expresa del propietario' : ''} onClick={() => lab('iniciar')}>Iniciar sesión de prueba</button>
          <button type="button" disabled={ocupado || !abierta} className="rounded border px-2 py-0.5 disabled:opacity-40" onClick={() => enviar('solicitud')}>Enviar solicitud de prueba</button>
          <button type="button" disabled={ocupado || !abierta || d.consentimiento?.estado !== 'vigente'} className="rounded border px-2 py-0.5 disabled:opacity-40" onClick={() => enviar('seguimiento')}>Enviar seguimiento de prueba</button>
          <button type="button" disabled={ocupado} className="rounded bg-red-600 px-2 py-0.5 text-white" onClick={() => lab('cerrar', { motivo: 'cierre_manual' })}>Cerrar sesión ahora</button>
          <button type="button" disabled={ocupado} className="rounded border px-2 py-0.5" onClick={() => lab('estado')}>Actualizar</button>
        </div>
        {d.consentimiento && <div className="rounded border p-1" data-prueba="lab-consentimiento">Respuesta: <b>{d.consentimiento.opcion}</b> · permiso: <b>{d.consentimiento.estado}</b> · canal {d.consentimiento.canal} · {d.consentimiento.verificado ? 'evento verificado' : 'sin evento verificado'}</div>}
        {(d.mensajes || []).length > 0 && <ul className="space-y-0.5" data-prueba="lab-mensajes">{d.mensajes.map((x, i) => <li key={i} className="rounded bg-slate-50 px-1">{fecha(x.creado)} · {x.tipo} · <b>{x.estado}</b> · id {x.id_confirmado ? 'confirmado' : 'sin confirmar'}{x.resultado ? ` · ${leer(x.resultado)}` : ''}</li>)}</ul>}
        {(d.eventos || []).length > 0 && <ul className="space-y-0.5" data-prueba="lab-eventos">{d.eventos.map((x, i) => <li key={i} className="rounded bg-slate-50 px-1">{fecha(x.procesado)} · {x.resultado}{x.motivo ? ` (${leer(x.motivo)})` : ''}{x.repeticiones ? ` · repetido ${x.repeticiones}` : ''}</li>)}</ul>}
      </div>}

      <div className="mt-2 rounded border p-2 text-xs" data-prueba="lab-simulador">
        <div className="mb-1 font-semibold">Simulación (datos ficticios; no se envía nada)</div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="w-full max-w-xs rounded-lg bg-[#e5ddd5] p-2" data-prueba="lab-vista">
            <div className="whitespace-pre-line rounded-lg bg-white p-2 text-[13px] shadow">{sim?.texto ? 'PRUEBA INTERNA MOTOFLOW\n\n' + sim.texto : PREVIA}</div>
            {['Sí, escríbanme', 'No, gracias', 'Yo les aviso'].map((t, i) => (
              <button key={t} type="button" disabled={!sim || ocupado} data-opcion={['si', 'no', 'yo_aviso'][i]} onClick={() => boton(['si', 'no', 'yo_aviso'][i], 'normal', `Pulsó «${t}»`)}
                className="mt-1 w-full rounded-lg bg-white py-1 text-[13px] font-medium text-sky-700 shadow disabled:opacity-60">{t}</button>))}
          </div>
          <div className="flex flex-1 flex-col gap-1">
            <div className="flex flex-wrap gap-1">
              {!sim && <button type="button" disabled={ocupado} className="rounded bg-sky-700 px-2 py-0.5 text-white" onClick={() => simular('crear')}>Crear escenario de prueba</button>}
              {sim && <>
                <button type="button" disabled={ocupado} className="rounded border px-2 py-0.5" onClick={() => simular('texto', { solicitud: sim.solicitud, texto: 'No me escriban más' }, 'Revocación')}>Revocación</button>
                <button type="button" disabled={ocupado || !ultimo} className="rounded border px-2 py-0.5" onClick={() => simular('boton', { solicitud: sim.solicitud, ref: ref('si'), evento_id: ultimo }, 'Evento duplicado')}>Evento duplicado</button>
                <button type="button" disabled={ocupado} className="rounded border px-2 py-0.5" onClick={() => boton('si', 'fuera_de_orden', 'Fuera de orden')}>Fuera de orden</button>
                <button type="button" disabled={ocupado} className="rounded border px-2 py-0.5" onClick={() => simular('vencer', { solicitud: sim.solicitud }, 'Vencimiento')}>Vencimiento</button>
                <button type="button" disabled={ocupado} className="rounded border px-2 py-0.5" onClick={() => simular('compra', { solicitud: sim.solicitud }, 'Compra posterior')}>Compra posterior</button>
                <button type="button" disabled={ocupado} className="rounded border px-2 py-0.5" onClick={() => boton('si', 'cambio_conversacion', 'Cambio de conversación')}>Cambio de conversación</button>
                <button type="button" disabled={ocupado} className="rounded border px-2 py-0.5" onClick={() => simular('vendedor', { solicitud: sim.solicitud }, 'Intervención de vendedor')}>Intervención de vendedor</button>
                <button type="button" disabled={ocupado} className="rounded border px-2 py-0.5" onClick={() => boton('si', 'sin_identificacion', 'Mensaje sin identificación válida')}>Sin identificación válida</button>
                <button type="button" disabled={ocupado} className="rounded border px-2 py-0.5 text-red-700" onClick={() => simular('limpiar')}>Limpiar</button>
              </>}
            </div>
            <ul className="space-y-0.5" data-prueba="lab-resultados">
              {log.map((x, i) => <li key={i} className="rounded bg-slate-50 px-1"><b>{x.etiqueta}</b>: {x.r?.resultado || x.r?.efecto || (x.r?.ok ? 'ok' : JSON.stringify(x.r))}{x.r?.motivo ? ` — ${leer(x.r.motivo)}` : ''}</li>)}
            </ul>
          </div>
        </div>
      </div>
    </details>
  )
}
