// Seguimiento automático de Luna (etapas 2.7 y 2.7.7). Solo dueño/administrador;
// la base vuelve a comprobarlo (luna_privada.admin_27) y nunca cruza empresas.
// El envío real NO se autoriza desde aquí: requiere un cambio en la base y
// una variable del servidor. En simulación no se envía nada a nadie.
// 2.7.7: carteles de modo, aprobación humana con vencimiento, consentimiento
// con alcance, ventas de contado vinculadas a mano, filtros y vista en tarjetas
// (sirve igual en computadora y en teléfono).
// 2.8.1/2.8.2: biblioteca cerrada de plantillas (P1–P4), revocaciones,
// clase de cotización, código corto y vínculos de caja (detrás de bandera).
import React, { useContext, useState } from 'react'
import { supabase } from '@/lib/customSupabaseClient'
import { PanelContext } from '@/contexts/panelCore'
import { LunaPilotoCaja } from '@/components/whatsapp/LunaPilotoCaja'
import { LunaConsentimientoB1 } from '@/components/whatsapp/LunaConsentimientoB1'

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
  compra_probable: 'Posible venta de contado: revisar',
  plan_inactivo: 'Plan inactivo', producto_agotado: 'Pieza agotada', sin_consentimiento: 'Sin consentimiento',
  duplicado_cotizacion: 'Ya se le dio seguimiento', duplicado_cliente: 'Seguimiento reciente al cliente', limite_diario: 'Límite del día',
  pausa: 'En pausa', pospuesto: 'Pospuesto', antes_de_espera: 'Aún no toca', dia_no_permitido: 'Día no permitido', fuera_horario: 'Fuera de horario',
  modo_desactivado: 'Seguimiento desactivado', supervisor: 'Mensaje rechazado por el supervisor',
  // 2.8.1 / 2.8.2
  prohibio_whatsapp: 'Pidió que no le escriban por WhatsApp', negativa_cliente: 'Dijo que no (posterior)',
  restriccion_temporal: 'Permiso con fecha/hora: revisar', no_es_cotizacion: 'No era una cotización',
  cotizacion_probable: 'Posible cotización: revisar', plantilla_no_autorizada: 'Texto fuera de la biblioteca',
  vinculo_caja_pendiente: 'Venta en caja en curso', vinculo_factura_anulada: 'Factura vinculada anulada: revisar',
  vinculo_con_devolucion: 'Factura vinculada con devolución: revisar', compra_parcial_revision: 'Compró una parte: revisar',
  compra_diferente_revision: 'Compró otra pieza: revisar', compra_pendiente_confirmacion: 'Compra por confirmar',
  revision_vinculo_anulado: 'Vínculo anulado: revisar', revision_factura_anulada: 'Factura anulada: revisar',
  // 2.8.2.1
  aprobacion_suspendida: 'Aprobación suspendida: el cliente volvió a escribir', mensaje_nuevo_cliente: 'Mensaje nuevo del cliente',
  aprobacion_sin_evidencia: 'Aprobación sin evidencia del último mensaje', mensaje_nuevo_antes_de_aprobar: 'El cliente escribió antes de aprobar',
  diferida_programador_ocupado: 'Mensaje nuevo (se comprobó al reservar)', prefiere_otro_canal: 'Pidió otro canal: WhatsApp suspendido',
  permiso_condicionado: 'Permiso solo para un aviso específico: revisar', consentimiento_contradictorio: 'Respuesta contradictoria: revisar',
  rechazo_promociones: 'No quiere promociones', revision_devolucion: 'Devolución en la compra: revisar',
  revision_cantidad_cambio: 'Cambió la compra vinculada: revisar', ultimo_control_mensaje_nuevo_cliente: 'Control final: el cliente escribió',
  ultimo_control_envio_no_permitido: 'Control final: envío no permitido', ultimo_control_vinculo_caja: 'Control final: venta en caja',
  // 2.8.3-B
  respuesta_posterior: 'El cliente respondió después de la cotización', resuelto_tras_respuesta: 'Resuelto tras la respuesta del cliente',
}
// 2.8.3-B: cualquier respuesta posterior a la cotización suspende el seguimiento por abandono.
const RESPUESTA = 'Seguimiento suspendido. El cliente respondió después de la cotización. Revise la conversación antes de continuar.'
const MOTIVOS_RESPUESTA = ['respuesta_posterior', 'contacto_posterior', 'negociando', 'rechazo']
const TIPO_RESPUESTA = { exclusion_permanente: 'Pidió no ser contactado', revocacion: 'Revocó / niega haber dado permiso', prohibicion_canal: 'No quiere WhatsApp',
  negativa_comercial: 'Dijo que no', producto_adquirido: 'Ya lo compró', continua_por_su_cuenta: 'Él avisará', conversacion_activa: 'Sigue conversando',
  respuesta_ambigua: 'Respuesta ambigua', restriccion_temporal: 'Con fecha u hora', consentimiento_aparente: 'Parece permiso (verificar con evidencia)',
  fotografia: 'Envió una foto', audio: 'Envió un audio', audio_sin_transcripcion: 'Audio sin transcribir', documento: 'Envió un documento',
  sticker: 'Sticker', emoji: 'Solo un emoji', video: 'Video', vacio: 'Mensaje vacío', otro_contenido: 'Otro contenido' }
const SUSPENSION = 'El cliente volvió a escribir después de la aprobación. El seguimiento se suspendió para evitar un mensaje fuera de contexto y requiere una nueva aprobación.'
const CANAL = { whatsapp: 'WhatsApp', llamada: 'Llamada', correo: 'Correo', instagram: 'Instagram', messenger: 'Messenger', promociones: 'Promociones' }
const COMPRA_CANT = { completa: 'Compra completa', completa_adicional: 'Compra completa (con adicional)', parcial: 'Compra parcial',
  diferente: 'Compró otra pieza', desconocida: 'Cantidad desconocida: revisar', unidad_distinta: 'Unidad distinta: revisar',
  devolucion: 'Con devolución: revisar', anulada: 'Vínculo con factura anulada: revisar', equivalente_revisada: 'Equivalente confirmada' }
const num = (v) => (v == null ? '¿?' : Number(v).toLocaleString('es-DO'))
const CLASE_COT = { cotizacion_confirmada: 'Cotización confirmada', cotizacion_probable: 'Cotización probable' }
const PLANTILLAS = [['P1', 'P1 · general'], ['P2', 'P2 · con la pieza'], ['P3', 'P3 · consulta'], ['P4', 'P4 · información']]
const CONSENTIMIENTO = { vigente: 'Vigente', sugerido: 'El cliente dijo que sí en el chat (registrar a mano)', revocado: 'Revocado', ninguno: 'Sin consentimiento' }
const COTIZADOR = { luna: 'Luna', vendedor_telefono: 'Vendedor (teléfono)', vendedor_panel: 'Vendedor (panel)' }
const EVENTOS = { apto: 'Apto', bloqueo: 'Bloqueo', cierre: 'Cierre', accion: 'Acción', reserva: 'Reserva', reserva_negada: 'Reserva negada',
  cancelacion: 'Cancelado antes de enviar', transmision: 'Transmisión', resultado: 'Resultado', supervisor: 'Supervisor', invalidacion: 'Invalidación',
  revocacion: 'El cliente revocó', caja: 'Caja', suspension: 'Aprobación suspendida', revision: 'A revisión humana' }
const ABIERTOS = ['nuevo', 'evaluado', 'pendiente_aprobacion', 'aprobado', 'pospuesto']
const hoy = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santo_Domingo' })
const haceDias = (n) => new Date(Date.now() - n * 864e5).toLocaleDateString('en-CA', { timeZone: 'America/Santo_Domingo' })
const fecha = (v) => (v ? new Date(v).toLocaleString('es-DO', { dateStyle: 'short', timeStyle: 'short' }) : '—')
const dinero = (n) => 'RD$ ' + Number(n || 0).toLocaleString('es-DO', { maximumFractionDigits: 0 })
const ventana = (min) => {
  if (min == null) return '—'
  if (min <= 0) return 'cerrada'
  return `cierra en ${Math.floor(min / 60)} h ${min % 60} min`
}

/** Cartel del modo: siempre visible, imposible de confundir. */
function CartelModo({ cfg }) {
  if (!cfg) return null
  const real = cfg.envio_real_autorizado
  const c = {
    simulacion: ['bg-sky-100 border-sky-400 text-sky-900', 'SIMULACIÓN — NO SE ENVIARÁN MENSAJES', 'Luna solo anota a quién le habría escrito.'],
    aprobacion: ['bg-violet-100 border-violet-400 text-violet-900', 'APROBACIÓN MANUAL', real ? 'Cada mensaje sale solo si una persona lo aprueba.' : 'Envío real NO autorizado: aunque apruebe, no sale nada.'],
    automatico: ['bg-amber-100 border-amber-400 text-amber-900', 'AUTOMÁTICO', real ? 'Luna envía sola lo que pase todas las reglas.' : 'Envío real NO autorizado: no sale nada.'],
    desactivado: ['bg-slate-100 border-slate-400 text-slate-800', 'DESACTIVADO', 'Luna no revisa cotizaciones.'],
  }[cfg.modo] || ['bg-slate-100 border-slate-400', cfg.modo, '']
  return (
    <div className="space-y-1" role="status" aria-live="polite">
      <div className={'rounded-lg border-2 p-3 font-semibold ' + c[0]}>
        <div className="text-base tracking-wide">{c[1]}</div>
        <div className="text-xs font-normal">{c[2]} Envío real: <b>{real ? 'autorizado por el propietario' : 'NO autorizado'}</b>.</div>
      </div>
      {cfg.pausa && <div className="rounded-lg border-2 border-red-500 bg-red-50 p-2 font-semibold text-red-800">
        PAUSA DE EMERGENCIA activa{cfg.pausa_motivo ? ': ' + cfg.pausa_motivo : ''}. No se reserva ni se envía nada.
      </div>}
    </div>
  )
}

export function LunaSeguimiento() {
  // Sin proveedor (banco de pruebas) no hay navegación: el botón no aparece.
  const openPanel = useContext(PanelContext)?.openPanel
  const [datos, setDatos] = useState(null)
  const [cfg, setCfg] = useState(null)
  const [filtro, setFiltro] = useState({ desde: haceDias(30), hasta: hoy(), vendedor: '', estado: '', producto: '', motivo: '', ventana: '', consentimiento: '' })
  const [aviso, setAviso] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [abierta, setAbierta] = useState(null) // oportunidad con el detalle abierto
  const [texto, setTexto] = useState('')
  const [buscar, setBuscar] = useState('')
  const [clientes, setClientes] = useState([])
  const [ventas, setVentas] = useState(null)
  const [permiso, setPermiso] = useState({ alcance: 'cotizacion', dias: 30 })
  const [plantilla, setPlantilla] = useState('P2')

  const cargar = async (f = filtro) => {
    setOcupado(true)
    const { data, error } = await supabase.rpc('luna27_panel', {
      p_desde: f.desde || null, p_hasta: f.hasta || null, p_vendedor: f.vendedor || null, p_estado: f.estado || null,
      p_filtros: { producto: f.producto || null, motivo: f.motivo || null, ventana: f.ventana || null, consentimiento: f.consentimiento || null },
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
  const guardar = () => {
    if (datos?.config?.modo && cfg.modo !== datos.config.modo
      && !window.confirm(`¿Cambiar de «${MODOS[datos.config.modo]}» a «${MODOS[cfg.modo]}»? Se anulan las aprobaciones y las reservas pendientes.`)) return
    correr(() => supabase.rpc('luna27_config_guardar', { p: {
      modo: cfg.modo, horas_espera: +cfg.horas_espera, hora_inicio: +cfg.hora_inicio, hora_fin: +cfg.hora_fin,
      dias: cfg.dias, dias_entre_cliente: +cfg.dias_entre_cliente, limite_diario: +cfg.limite_diario,
      aprobacion_horas: +cfg.aprobacion_horas, margen_ventana_min: +cfg.margen_ventana_min,
      plantilla_general: cfg.plantilla_general || '', plantilla_producto: cfg.plantilla_producto || '',
    } }), 'Configuración guardada. Los valores fuera de rango se ajustan a los límites seguros.')
  }
  const pausar = (p) => {
    const motivo = p ? window.prompt('Motivo de la pausa de emergencia:', 'Pausa manual') : null
    if (p && motivo === null) return
    correr(() => supabase.rpc('luna27_pausa', { p_pausa: p, p_motivo: motivo }), p ? 'Seguimiento en pausa.' : 'Seguimiento reanudado.')
  }
  const respuestaAccion = (o, a, extra = {}) => correr(
    () => supabase.rpc('luna283_respuesta', { p_oportunidad: o.id, p_accion: a, p: extra }), 'Listo.')
  const accion = (o, a, extra = {}) => correr(
    () => supabase.rpc('luna27_accion', { p_oportunidad: o.id, p_accion: a, p_datos: extra }), 'Listo.')
  const buscarClientes = async () => {
    const { data, error } = await supabase.rpc('luna27_buscar_cliente', { p_texto: buscar })
    if (error) setAviso(error.message); else setClientes(data || [])
  }
  const verVentas = async (o) => {
    const { data, error } = await supabase.rpc('luna27_sugerencias_venta', { p_oportunidad: o.id })
    if (error) setAviso(error.message); else setVentas(data)
  }
  const abrir = (o) => {
    setAbierta(abierta === o.id ? null : o.id)
    setTexto(o.mensaje || ''); setClientes([]); setBuscar(''); setVentas(null); setPlantilla(o.producto ? 'P2' : 'P1')
  }

  const m = datos?.metricas
  const v = m?.ventas
  const campo = (k, etiqueta, min, max) => (
    <label className="flex flex-col text-xs">{etiqueta}
      <input type="number" min={min} max={max} className="rounded border p-1 w-24" value={cfg[k] ?? ''}
        onChange={(e) => setCfg({ ...cfg, [k]: e.target.value })} />
    </label>
  )
  const sel = (k, etiqueta, opciones) => (
    <label className="flex flex-col text-xs">{etiqueta}
      <select className="rounded border p-1" value={filtro[k]} onChange={(e) => setFiltro({ ...filtro, [k]: e.target.value })}>
        <option value="">Todos</option>
        {opciones.map(([val, t]) => <option key={val} value={val}>{t}</option>)}
      </select>
    </label>
  )

  return (
    <details onToggle={(e) => { if (e.currentTarget.open && !datos) cargar() }} className="rounded-xl border bg-white p-3 md:p-4 text-sm space-y-4">
      <summary className="cursor-pointer font-semibold">Seguimiento automático de Luna</summary>
      <CartelModo cfg={cfg} />
      <p className="text-slate-600">Luna detecta cada cotización enviada (por ella o por un vendedor) y propone un mensaje corto de seguimiento. Solo escribe dentro de la ventana de 24 horas de WhatsApp, con permiso del cliente, una vez por cotización, sin precios, existencia, entregas ni descuentos. Lo dudoso queda para que una persona decida.</p>

      {datos && !cfg && <p className="text-amber-700">Esta empresa todavía no tiene configuración de seguimiento.</p>}
      <LunaPilotoCaja />
      <LunaConsentimientoB1 />
      {cfg && <details className="rounded-lg border p-2">
        <summary className="cursor-pointer text-xs font-semibold">Configuración</summary>
        <div className="flex flex-wrap gap-3 items-end mt-2">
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
          {campo('aprobacion_horas', 'Una aprobación vale (horas, 1–24)', 1, 24)}
          {campo('margen_ventana_min', 'Margen antes de que cierre la ventana (min, 30–180)', 30, 180)}
          <div className="flex gap-1 items-center text-xs flex-wrap">Días:
            {DIAS.map(([n, t]) => <label key={n} className="flex items-center gap-0.5">
              <input type="checkbox" checked={(cfg.dias || []).includes(n)}
                onChange={(e) => setCfg({ ...cfg, dias: e.target.checked ? [...(cfg.dias || []), n].sort() : (cfg.dias || []).filter((d) => d !== n) })} />{t}
            </label>)}
          </div>
        </div>
        <div className="mt-2 rounded border bg-slate-50 p-2 text-xs">
          <div className="font-semibold">Biblioteca de plantillas{cfg.solo_plantillas_sistema !== false ? ' — durante el piloto solo se envían las del sistema' : ''}</div>
          <ul className="pl-4 list-disc">
            {(cfg.plantillas || []).map((p) => <li key={p.id + '-' + p.version}>
              <b>{p.id}</b> v{p.version} · {p.origen === 'sistema' ? 'sistema' : 'propuesta de la empresa'} · {p.estado}
              {p.aprobado_por ? ' · aprobó ' + p.aprobado_por + ' ' + fecha(p.aprobado_en) : ''}: «{p.texto}»
            </li>)}
          </ul>
          <div className="mt-1">Vinculación con caja: <b>{cfg.caja_activa ? 'activa' : 'apagada'}</b> (solo la enciende el propietario en la base).</div>
        </div>
        <label className="flex flex-col text-xs mt-2">Proponer mensaje general (queda pendiente de aprobación; hoy se usa «{cfg.defecto_general}»)
          <textarea rows={2} className="rounded border p-1" value={cfg.plantilla_general || ''} onChange={(e) => setCfg({ ...cfg, plantilla_general: e.target.value })} />
        </label>
        <label className="flex flex-col text-xs mt-2">Proponer mensaje con la pieza, lleva {'{pieza}'} (hoy se usa «{cfg.defecto_producto}»)
          <textarea rows={2} className="rounded border p-1" value={cfg.plantilla_producto || ''} onChange={(e) => setCfg({ ...cfg, plantilla_producto: e.target.value })} />
        </label>
        <p className="text-xs text-slate-500 mt-1">Solo salen textos idénticos a una plantilla aprobada, revisados después de poner la pieza. El supervisor además rechaza números, precios, descuentos, financiamiento, existencia, entregas, compatibilidad, garantías, enlaces y contactos. Si la pieza genera dudas se usa el mensaje general. Cambiar el modo o las reglas anula las aprobaciones y las reservas pendientes.</p>
        <div className="flex gap-2 flex-wrap mt-2">
          <button type="button" disabled={ocupado} className="rounded bg-blue-600 text-white px-3 py-1" onClick={guardar}>Guardar configuración</button>
          {cfg.pausa
            ? <button type="button" disabled={ocupado} className="rounded border px-3 py-1" onClick={() => pausar(false)}>Quitar pausa</button>
            : <button type="button" disabled={ocupado} className="rounded bg-red-600 text-white px-3 py-1" onClick={() => pausar(true)}>Pausa de emergencia</button>}
        </div>
      </details>}

      <div className="flex flex-wrap gap-2 items-end border-t pt-3">
        <label className="flex flex-col text-xs">Desde<input type="date" className="rounded border p-1" value={filtro.desde} onChange={(e) => setFiltro({ ...filtro, desde: e.target.value })} /></label>
        <label className="flex flex-col text-xs">Hasta<input type="date" className="rounded border p-1" value={filtro.hasta} onChange={(e) => setFiltro({ ...filtro, hasta: e.target.value })} /></label>
        {sel('vendedor', 'Vendedor (métricas)', (datos?.vendedores || []).map((x) => [x.id, x.nombre]))}
        {sel('estado', 'Estado', ['evaluado', 'pendiente_aprobacion', 'aprobado', 'pospuesto', 'reservado', 'enviado', 'incierto', 'rechazado', 'derivado', 'comprado', 'excluido', 'vencido', 'descartado'].map((s) => [s, s.replace('_', ' ')]))}
        {sel('motivo', 'Motivo', Object.entries(MOTIVOS))}
        {sel('ventana', 'Ventana', [['abierta', 'Abierta'], ['por_vencer', 'Cierra en < 3 h'], ['vencida', 'Cerrada']])}
        {sel('consentimiento', 'Consentimiento', Object.entries(CONSENTIMIENTO).map(([k, t]) => [k, t.split(' (')[0]]))}
        <label className="flex flex-col text-xs">Pieza<input className="rounded border p-1 w-32" value={filtro.producto} placeholder="cadena, CG…" onChange={(e) => setFiltro({ ...filtro, producto: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') cargar() }} /></label>
        <button type="button" disabled={ocupado} className="rounded border px-3 py-1" onClick={() => cargar()}>{ocupado ? 'Cargando…' : 'Actualizar'}</button>
      </div>
      <p role="status" className="text-blue-800">{aviso}</p>

      {m && <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2 text-xs">
        {[['Cotizaciones', m.cotizaciones], ['Cotizaciones hoy', m.cotizaciones_hoy], ['Desde el mensaje', m.desde_mensaje], ['Desde la ficha', m.desde_ficha],
          ['Activas', m.activas], ['Sin respuesta', m.sin_respuesta], ['Identificados', m.identificados], ['Sin identificar', m.sin_identificar],
          ['Consentimientos válidos', m.consentimientos_validos], ['Dijeron que sí (sin registrar)', m.consentimiento_sugerido],
          ['Ventanas por cerrar (3 h)', m.ventanas_por_vencer], ['Ventanas cerradas', m.ventanas_vencidas],
          ['Compras confirmadas', m.compras_confirmadas], ['Posibles ventas de contado', m.compras_probables], ['Compra no verificable', m.compras_no_verificables],
          ['Revisión humana', m.revision_humana], ['Simulados', m.simulados], ['Por aprobar', m.pendientes_aprobacion],
          ['Aprobados por una persona', m.aprobados], ['Aprobaciones automáticas', m.aprobaciones_automaticas], ['Cancelados antes de enviar', m.cancelados_antes_de_transmitir],
          ['Enviados', m.enviados], ['Entregados', m.entregados], ['Respondieron', m.respondieron], ['Inciertos', m.inciertos], ['Errores', m.errores_envio],
          ['Duplicados evitados', m.duplicados_bloqueados], ['Mensajes corregidos por el supervisor', m.fallos_validacion], ['Compraron antes', m.compraron_antes],
          ['Cotizaciones confirmadas', m.cotizaciones_confirmadas], ['Cotizaciones probables', m.cotizaciones_probables], ['Precios ambiguos', m.precios_ambiguos],
          ['Descartadas', m.oportunidades_descartadas], ['Exclusiones por consentimiento', m.exclusiones_consentimiento], ['Revocaciones', m.revocaciones],
          ['Pedidos de permiso (simulados)', m.solicitudes_permiso_simuladas], ['Compraron en mostrador', m.compraron_en_mostrador],
          ['Ventas completas vinculadas', m.ventas_completas_vinculadas], ['Ventas parciales vinculadas', m.ventas_parciales_vinculadas],
          ['Compraron otra pieza', m.ventas_productos_diferentes], ['Vínculos pendientes', m.vinculos_pendientes], ['Vínculos fallidos', m.vinculos_fallidos],
          ['Vínculos anulados', m.vinculos_anulados], ['Seguimientos evitados por compra', m.seguimientos_evitados_por_compra], ['Monto relacionado', dinero(m.monto_relacionado)],
          ['Aprobaciones suspendidas (mensaje nuevo)', m.aprobaciones_suspendidas], ['Requieren nueva aprobación', m.requieren_nueva_aprobacion],
          ['Restricciones de canal', m.restricciones_canal], ['Compras parciales (cantidad)', m.compras_parciales_cantidad],
          ['Cantidad desconocida (revisar)', m.compras_cantidad_desconocida],
          ['Conversión', m.conversion_pct == null ? '—' : m.conversion_pct + ' %']].map(([t, n]) =>
          <div key={t} className="rounded border p-2"><div className="text-slate-500">{t}</div><div className="text-lg font-semibold">{n ?? 0}</div></div>)}
        <div className="rounded border p-2 col-span-2 sm:col-span-3 md:col-span-6">
          Ventas tras seguimiento enviado — <b>confirmadas</b> (misma pieza, 7 días): {v?.enviados_confirmadas ?? 0} ({dinero(v?.enviados_monto_confirmado)}) ·
          <b> potenciales</b> (otra compra del cliente): {v?.enviados_potenciales ?? 0} ({dinero(v?.enviados_monto_potencial)}) ·
          simulados que compraron solos (línea base): {v?.simulados_con_venta ?? 0} · ventas de contado vinculadas a mano: {v?.vinculadas_a_mano ?? 0}. Lo demás no se atribuye a Luna. Costo IA: 0.
        </div>
        {m.atribucion && <div className="rounded border p-2 col-span-2 sm:col-span-3 md:col-span-6">
          Atribución — relacionada con la cotización: <b>{m.atribucion.relacionada_cotizacion ?? 0}</b> · posiblemente influenciada: {m.atribucion.posiblemente_influenciada ?? 0} ·
          recuperada por seguimiento real: {m.atribucion.recuperada_seguimiento_real ?? 0} · espontánea: {m.atribucion.espontanea ?? 0}. <span className="text-slate-500">{m.atribucion.nota}</span>
        </div>}
        {m.bloqueos_por_motivo && Object.keys(m.bloqueos_por_motivo).length > 0 && <div className="col-span-2 sm:col-span-3 md:col-span-6 text-slate-600">
          Bloqueos: {Object.entries(m.bloqueos_por_motivo).map(([k, n]) => `${MOTIVOS[k] || k}: ${n}`).join(' · ')}
        </div>}
      </div>}

      {datos && <div className="space-y-2 max-h-[40rem] overflow-auto">
        {(datos.bandeja || []).length === 0 && <p className="py-3 text-slate-500">No hay cotizaciones con esos filtros.</p>}
        {(datos.bandeja || []).map((o) => <div key={o.id} className="rounded-lg border p-2">
          <div className="grid grid-cols-2 md:grid-cols-6 gap-x-3 gap-y-1 text-xs">
            <div className="col-span-2 md:col-span-1"><b>{o.cliente}</b>{o.cliente_vinculado ? '' : ' (sin vincular)'}<div className="text-slate-500">{o.telefono || 'sin teléfono'}</div></div>
            <div><span className="text-slate-500">Pieza</span><div>{o.producto || '—'}</div>
              <div className="text-slate-500 font-mono">{o.codigo}{o.clase_cotizacion ? ' · ' + (CLASE_COT[o.clase_cotizacion] || o.clase_cotizacion) : ''}</div></div>
            <div><span className="text-slate-500">Cotizó</span><div>{COTIZADOR[o.cotizador] || (o.origen === 'ficha' ? 'Ficha del CRM' : '—')} · {fecha(o.momento_precio)} ({o.horas} h)</div></div>
            <div><span className="text-slate-500">Ventana</span><div className={o.minutos_ventana > 0 && o.minutos_ventana <= 180 ? 'text-amber-700' : ''}>{ventana(o.minutos_ventana)}</div></div>
            <div><span className="text-slate-500">Consentimiento</span><div>{CONSENTIMIENTO[o.consentimiento] || '—'}</div></div>
            <div><span className="text-slate-500">Decisión</span><div className={o.decision === 'apto' ? 'text-green-700' : 'text-amber-700'}>{MOTIVOS[o.motivo] || o.motivo}</div></div>
          </div>
          <div className="mt-1 text-xs flex flex-wrap gap-x-3 items-center">
            <span><span className="text-slate-500">Mensaje:</span> {o.mensaje}{o.editado ? ' (editado)' : ''}{o.plantilla === 'general' && o.producto ? ' (general: la pieza no se nombra)' : ''}</span>
            <span className="text-slate-500">Estado: {o.estado}{o.simulado_en ? ' · simulado ' + fecha(o.simulado_en) : ''}{o.envio ? ' · envío ' + o.envio : ''}{o.compra ? ' · compra: ' + o.compra : ''}</span>
            {o.plantilla_id && <span className="text-slate-500">Plantilla {o.plantilla_id}</span>}
            {o.revision_humana && <span className="text-amber-700">Revisión: {MOTIVOS['revision_' + o.revision_humana] || o.revision_humana}</span>}
            {(MOTIVOS_RESPUESTA.includes(o.motivo) || o.respuesta_posterior?.hay) && !o.respuesta_posterior?.base && <span className="w-full rounded bg-amber-50 px-1 text-amber-900" data-prueba="respuesta-posterior">
              <b>{RESPUESTA}</b> Cotización: {fecha(o.momento_precio)} · Última interacción del cliente: {fecha(o.respuesta_posterior?.ultimo_momento || o.ultimo_cliente)}
              {o.respuesta_posterior?.tipo ? ' · Tipo: ' + (TIPO_RESPUESTA[o.respuesta_posterior.tipo] || o.respuesta_posterior.tipo) : ''} · Motivo: {MOTIVOS[o.motivo] || o.motivo}
              {' · Consentimiento: ' + (CONSENTIMIENTO[o.consentimiento] || 'sin consentimiento').split(' (')[0]}
              {o.canales && Object.keys(o.canales).length ? ' · Canal: ' + Object.entries(o.canales).map(([k, v]) => (CANAL[k] || k) + ' ' + v).join(', ') : ''}
              {o.respuesta_posterior?.otro_chat ? ' · respondió desde otro chat del mismo teléfono' : ''}{o.respuesta_posterior?.fuera_de_orden ? ' · llegó fuera de orden' : ''}
            </span>}
            {o.consentimiento_verificado && <span className="text-emerald-800" data-prueba="consentimiento-verificado">Consentimiento verificado {fecha(o.consentimiento_verificado.registrado)} (vence {fecha(o.consentimiento_verificado.vence)}): «{o.consentimiento_verificado.evidencia?.respuesta}» a «{o.consentimiento_verificado.evidencia?.solicitud}»</span>}
            {o.suspendida && <span className="text-amber-800 bg-amber-50 rounded px-1" data-prueba="suspension">{SUSPENSION}{o.suspendida.tipo_mensaje && o.suspendida.tipo_mensaje !== 'text' ? ' (envió ' + o.suspendida.tipo_mensaje + ')' : ''}</span>}
            {o.canales && Object.keys(o.canales).length > 0 && <span className="text-slate-600" data-prueba="canales">Canales: {Object.entries(o.canales).map(([k, v]) => (CANAL[k] || k) + ' ' + v).join(' · ')}</span>}
            {o.cantidades && o.cantidades.estado !== 'sin_vinculo' && <span className="text-emerald-800" data-prueba="cantidades">{COMPRA_CANT[o.cantidades.estado] || o.cantidades.estado}
              {(o.cantidades.lineas || []).map((l) => ' · ' + (l.descripcion || 'pieza') + ': cotizado ' + num(l.cotizada) + ', comprado ' + num(l.neta) + (l.pendiente != null && Number(l.pendiente) > 0 ? ', pendiente ' + num(l.pendiente) : '')).join('')}</span>}
            {(o.caja || []).length > 0 && <span className="text-emerald-700">Caja: {o.caja.map((k) => k.estado + (k.clase ? ' (' + k.clase + ')' : '') + (k.numero ? ' ' + k.numero : '')).join(', ')}</span>}
            {o.aprobacion && <span className="text-violet-700">Aprobación {o.aprobacion.tipo === 'humana' ? 'de una persona' : 'automática'}, vence {fecha(o.aprobacion.vence)}</span>}
            <button type="button" className="underline ml-auto" onClick={() => abrir(o)}>{abierta === o.id ? 'Cerrar' : 'Detalle y acciones'}</button>
          </div>

          {abierta === o.id && <div className="mt-2 rounded bg-slate-50 p-2 space-y-2 text-xs">
            <div className="grid md:grid-cols-2 gap-2">
              <div>
                <div><span className="text-slate-500">Último mensaje del cliente:</span> {fecha(o.ultimo_cliente)}</div>
                <div><span className="text-slate-500">Vista previa del chat:</span> {o.ultimo_mensaje || '—'}</div>
                <div><span className="text-slate-500">Identificación:</span> {o.identificacion || '—'} · <span className="text-slate-500">Cotización formal:</span> {o.cotizacion_formal ? 'sí' : 'no'}</div>
                <div><span className="text-slate-500">Detectada:</span> {fecha(o.detectado_en)} ({o.origen === 'mensaje' ? 'desde el mensaje' : 'desde la ficha'})</div>
                {o.nota && <div><span className="text-slate-500">Nota:</span> {o.nota}</div>}
              </div>
              <div>
                <div className="text-slate-500">Historial de decisiones</div>
                <ul className="pl-4 list-disc max-h-32 overflow-auto">
                  {(o.historial || []).map((e, i) => <li key={i}>{fecha(e.creado)} · {EVENTOS[e.tipo] || e.tipo}: {MOTIVOS[e.motivo] || e.motivo}{e.persona ? ' (persona)' : ''}</li>)}
                </ul>
              </div>
            </div>

            {(MOTIVOS_RESPUESTA.includes(o.motivo) || o.respuesta_posterior?.hay) && o.motivo !== 'resuelto_tras_respuesta' && <div className="flex flex-wrap items-center gap-2 rounded border border-amber-300 bg-amber-50 p-1">
              <span className="font-semibold">El cliente respondió:</span>
              {o.chat && openPanel && <button type="button" className="rounded border px-2 py-0.5" onClick={() => openPanel('whatsapp-crm', { conversationId: o.chat, t: Date.now() })}>Revisar conversación</button>}
              {ABIERTOS.includes(o.estado) ? <>
                <button type="button" disabled={ocupado} className="rounded border px-2 py-0.5" onClick={() => accion(o, 'derivar')}>Derivar a vendedor</button>
                <button type="button" disabled={ocupado} className="rounded border px-2 py-0.5" onClick={() => { const n = window.prompt('Nota (opcional):'); if (n !== null) respuestaAccion(o, 'resuelto', { nota: n || undefined }) }}>Marcar como resuelto</button>
                <button type="button" disabled={ocupado} className="rounded border px-2 py-0.5" onClick={() => accion(o, 'comprado')}>Marcar como comprado</button>
              </> : <span className="text-slate-600">Ya cerrada ({o.estado}): solo se puede revisar, anotar, registrar una negativa o revocación, o excluir.</span>}
              <button type="button" disabled={ocupado || !o.telefono} className="rounded border border-red-300 px-2 py-0.5 text-red-700" onClick={() => {
                if (window.confirm('¿Registrar exclusión de este número?')) accion(o, 'excluir', { motivo: 'Exclusión registrada tras la respuesta del cliente' })
              }}>Registrar exclusión</button>
              {/* 2.8.3-B.1: una persona ya NO convierte un texto en permiso; solo registra lo que ve. */}
              <button type="button" disabled={ocupado} className="rounded border px-2 py-0.5" onClick={() => { const n = window.prompt('Observación:'); if (n) respuestaAccion(o, 'observacion', { nota: n }) }}>Observación</button>
              <button type="button" disabled={ocupado} className="rounded border border-red-300 px-2 py-0.5 text-red-700" onClick={() => { const n = window.prompt('¿Qué dijo el cliente? (negativa a esta cotización)'); if (n) respuestaAccion(o, 'negativa', { nota: n }) }}>Registrar negativa</button>
              <button type="button" disabled={ocupado} className="rounded border border-red-300 px-2 py-0.5 text-red-700" onClick={() => { const n = window.prompt('¿Qué dijo el cliente? (revoca todo contacto de seguimiento)'); if (n) respuestaAccion(o, 'revocacion', { nota: n }) }}>Registrar revocación</button>
              <button type="button" disabled={ocupado} className="rounded border px-2 py-0.5" onClick={() => respuestaAccion(o, 'reevaluar')}>Pedir nueva evaluación</button>
            </div>}
            {ABIERTOS.includes(o.estado) ? <>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={ocupado || !['aprobacion', 'automatico'].includes(cfg?.modo) || o.decision !== 'apto'} className="rounded bg-green-600 text-white px-2 py-0.5 disabled:opacity-40"
                  title={!['aprobacion', 'automatico'].includes(cfg?.modo) ? 'Solo en aprobación manual o automático' : ''} onClick={() => accion(o, 'aprobar', { entrada: o.entrada || null })}>Aprobar</button>
                {o.aprobacion && <button type="button" disabled={ocupado} className="rounded border px-2 py-0.5" onClick={() => accion(o, 'revocar_aprobacion')}>Quitar aprobación</button>}
                <button type="button" disabled={ocupado} className="rounded border px-2 py-0.5" onClick={() => accion(o, 'rechazar', { nota: window.prompt('Nota (opcional):') || undefined })}>Rechazar</button>
                <button type="button" disabled={ocupado} className="rounded border px-2 py-0.5" onClick={() => {
                  const d = window.prompt('Posponer hasta (AAAA-MM-DD, máximo 7 días):', haceDias(-2)); if (d) accion(o, 'posponer', { hasta: d + 'T09:00:00-04:00' })
                }}>Posponer</button>
                <button type="button" disabled={ocupado} className="rounded border px-2 py-0.5" onClick={() => accion(o, 'comprado')}>Marcar comprado</button>
                <button type="button" disabled={ocupado} className="rounded border px-2 py-0.5" onClick={() => accion(o, 'verificar_sin_compra', { nota: 'Verificado en caja: no compró' })}>Verificado: no compró</button>
                <button type="button" disabled={ocupado} className="rounded border px-2 py-0.5" onClick={() => accion(o, 'derivar')}>Derivar a vendedor</button>
                <button type="button" disabled={ocupado || !o.telefono} className="rounded border border-red-300 text-red-700 px-2 py-0.5" onClick={() => {
                  if (window.confirm('¿Excluir este número de todos los seguimientos?')) accion(o, 'excluir', { motivo: 'Excluido desde la bandeja de Luna' })
                }}>Excluir</button>
              </div>
              <div className="flex gap-2 items-center flex-wrap">
                <span>Cambiar mensaje (solo plantillas aprobadas):</span>
                <select className="rounded border p-0.5" value={plantilla} onChange={(e) => setPlantilla(e.target.value)}>
                  {PLANTILLAS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
                </select>
                {['P2', 'P4'].includes(plantilla) && <input className="rounded border p-0.5 w-40" placeholder="Pieza (ej.: cadena 428)" value={texto} onChange={(e) => setTexto(e.target.value)} />}
                <button type="button" disabled={ocupado} className="rounded border px-2 py-0.5" onClick={() => accion(o, 'editar', { plantilla, pieza: ['P2', 'P4'].includes(plantilla) ? texto : undefined })}>Usar plantilla</button>
              </div>
            </> : <p className="text-slate-500">Ya no está abierta ({o.estado}).</p>}
            {o.revision_humana && <button type="button" disabled={ocupado} className="rounded border px-2 py-0.5" onClick={() => {
              const n = window.prompt('¿Por qué se reactiva? (queda en el historial)'); if (n) accion(o, 'reactivar', { nota: n })
            }}>Revisado: reactivar</button>}

            <div className="flex gap-2 items-center flex-wrap border-t pt-2">
              <span className="font-semibold">Consentimiento:</span>
              <select className="rounded border p-0.5" value={permiso.alcance} onChange={(e) => setPermiso({ ...permiso, alcance: e.target.value })}>
                <option value="cotizacion">Solo esta cotización</option>
                <option value="pieza">Esta pieza</option>
                <option value="general">Cualquier seguimiento</option>
              </select>
              <label>vale <input type="number" min={1} max={180} className="rounded border p-0.5 w-16" value={permiso.dias} onChange={(e) => setPermiso({ ...permiso, dias: e.target.value })} /> días</label>
              <button type="button" disabled={ocupado || !o.telefono} className="rounded border px-2 py-0.5" onClick={() => {
                const f = window.prompt('¿Cómo autorizó el cliente que le escribieran? (ej.: «respondió "sí, escríbeme" en el chat»)')
                if (f) accion(o, 'consentimiento', { fuente: f, alcance: permiso.alcance, vigencia_dias: +permiso.dias || 30, canal: 'whatsapp', proposito: 'seguimiento_cotizacion' })
              }}>Registrar</button>
              {o.consentimiento === 'vigente' && <button type="button" disabled={ocupado} className="rounded border border-red-300 text-red-700 px-2 py-0.5" onClick={() => {
                if (window.confirm('¿Revocar el consentimiento de este número?')) accion(o, 'revocar_consentimiento', { motivo: 'Revocado desde la bandeja' })
              }}>Revocar</button>}
            </div>

            <div className="border-t pt-2 space-y-1">
              <div className="flex gap-2 items-center flex-wrap">
                <span className="font-semibold">Ventas de contado:</span>
                <button type="button" disabled={ocupado} className="underline" onClick={() => verVentas(o)}>Ver posibles ventas</button>
                <span className="text-slate-500">Relacionar no cambia la factura (cliente fiscal, NCF, montos, inventario).</span>
              </div>
              {ventas && <>
                <p className="text-amber-800">{ventas.aviso}</p>
                {(ventas.sugerencias || []).length === 0 && <p className="text-slate-500">No hay ventas de contado parecidas.</p>}
                <ul className="pl-4 list-disc">
                  {(ventas.sugerencias || []).map((s) => <li key={s.factura}>{s.numero || 'Factura'} · {fecha(s.fecha)}{s.canal ? ' · ' + s.canal : ''}{' '}
                    <button type="button" disabled={ocupado} className="underline" onClick={() => {
                      if (window.confirm('¿Confirmar que esa venta fue de este cliente? Se puede deshacer.')) accion(o, 'vincular_venta', { factura_id: s.factura, nota: 'Confirmado desde la bandeja' })
                    }}>Es este cliente</button></li>)}
                </ul>
                {(ventas.vinculos || []).length > 0 && <ul className="pl-4 list-disc">
                  {ventas.vinculos.map((x) => <li key={x.factura + x.creado}>{x.numero || 'Factura'} · {x.clase} · {x.anulado ? 'deshecho' : 'vinculada'}{' '}
                    {!x.anulado && <button type="button" disabled={ocupado} className="underline" onClick={() => accion(o, 'desvincular_venta', { factura_id: x.factura, motivo: window.prompt('¿Por qué se deshace?') || 'Vínculo incorrecto' })}>Deshacer</button>}
                  </li>)}
                </ul>}
              </>}
            </div>

            <div className="flex gap-2 items-center flex-wrap border-t pt-2">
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
          </div>}
        </div>)}
      </div>}
    </details>
  )
}
