// Luna 2.9.2.2 — Laboratorio «Ver decisiones de Luna» + comparador + compromisos (SIMULACIÓN).
// Todo corre en el navegador con inventario y registros FICTICIOS y un proveedor SIMULADO
// (no es GPT-6 Luna): sin red, sin envíos, sin escrituras, sin llamadas de pago.
// El orquestador es el MISMO que usaría el agente futuro; aquí solo cambian las fuentes.
import React, { useMemo, useState } from 'react'
import { orquestarTurno, estadoInicial2922 } from '../../../supabase/functions/_shared/luna2922/orquestador.mjs'
import { proveedorSimulado } from '../../../supabase/functions/_shared/luna2922/proveedores.mjs'
import { sistemaFicticio } from '../../../supabase/functions/_shared/luna2922/sistemaComercial.mjs'
import { turnoActual } from '../../../supabase/functions/_shared/luna2922/comportamientoActual.mjs'
import { VERSION_PROMPT } from '../../../supabase/functions/_shared/luna2922/prompt.mjs'
import { atenderTurno } from '../../../supabase/functions/_shared/luna29/motor.mjs'
import { crearCatalogo, EMPRESA_A } from '../../../supabase/functions/_shared/luna29/catalogoFicticio.mjs'
import { fuenteFicticia, metadatosFicticios } from '../../../supabase/functions/_shared/luna29/inventarioFicticio.mjs'
import { HISTORIAL_18, TURNOS_19 } from '../../../scripts/luna2922/casos/envio830.mjs'
import { CONVERSACIONES_51_100 } from '../../../scripts/luna2922/examen100/conversaciones51a100.mjs'
import CompromisosLuna from './CompromisosLuna'

const TIENDA = { nombre: 'Empresa de prueba', direccion1: 'Av. Principal esq. Calle 1 (dirección de prueba)',
  crm_agente_info: 'Enviamos a todo el país por Caribe Pack, APTPRA y Sitrabapu.\nLunes a sábado de 8:00 a.m. a 6:00 p.m.' }
const rd = (s) => { const [d, h] = s.split(' '); return Date.parse(`2026-12-${d}T${h}:00-04:00`) }
const EJEMPLOS = [
  { id: 'e830', titulo: 'Caso real: envío de las 8:30 (anonimizado)', historial: HISTORIAL_18, inicio: TURNOS_19[0].cuando, sugeridos: TURNOS_19.map((t) => t.texto) },
  ...CONVERSACIONES_51_100.filter((c) => ['52', '56', '58', '62', '63', '67', '77', '92', '96'].includes(c.id)).map((c) => ({ id: c.id, titulo: `${c.id} · ${c.titulo}`, sistema: c.sistema, cliente_id: c.cliente_id,
    historial: (c.historial || []).map(([quien, cuando, texto, tipo], i) => ({ id: `h${c.id}-${i}`, quien, cuando: rd(cuando), texto, tipo: tipo || 'text' })), inicio: rd(c.inicio),
    sugeridos: c.turnos.filter(Array.isArray).map((t) => t[0]) })),
]
const ACC = { responder: 'Responder', cotizar: 'Cotizar', cotizar_parcial: 'Cotizar parcialmente', aclarar: 'Aclarar', derivar: 'Derivar con resumen', omitir: 'No responde' }

function Bloque({ l, t, children }) { return <div className="border-t pt-1"><p className="text-[11px] font-bold text-indigo-900">{l}. {t}</p><div className="text-[11px] text-slate-700">{children}</div></div> }

function VerDecisiones({ r }) {
  const f = r.ficha || {}
  return <details className="mt-1 rounded border border-indigo-100 bg-white p-2">
    <summary className="cursor-pointer text-xs font-semibold text-indigo-700">Ver decisiones de Luna</summary>
    <div className="mt-1 space-y-1">
      <Bloque l="A" t="Mensaje del cliente">{f.mensaje_actual?.texto}</Bloque>
      <Bloque l="B" t="Contexto recuperado">Estado: {f.conversacion?.estado} · última intervención: {f.conversacion?.ultima_intervencion || '—'} ({f.conversacion?.ultima_interaccion || '—'}) · atención humana activa: {f.conversacion?.humano_activo ? 'sí' : 'no'} · cliente {f.cliente?.tipo}{f.cliente?.identidad_verificada ? ' (vinculado)' : ' (sin vínculo con el sistema)'}</Bloque>
      <Bloque l="C" t="Motocicleta y productos recordados">{f.motocicleta?.texto || 'sin moto'} · {(f.productos_recordados || []).map((p) => `${p.nombre}${p.codigo ? ' ' + p.codigo : ''}`).join(', ') || 'sin piezas'}</Bloque>
      <Bloque l="D" t="Compromisos detectados">{(r.compromisos || []).length ? (r.compromisos || []).map((c) => `${c.tipo} · ${c.estado}${c.fecha_prevista ? ' · ' + c.fecha_prevista : ''}${c.hora_prevista ? ' ' + c.hora_prevista : ''}${c.requiere_revision ? ' · REVISAR' : ''}`).join(' | ') : 'ninguno abierto'}</Bloque>
      <Bloque l="E" t="Estado comercial">Pago: {f.pago?.comprobante_recibido ? 'comprobante recibido' : 'sin comprobante'} · verificado: {f.pago?.verificado ? 'sí' : 'no'} · envío coordinado: {f.envio?.coordinado ? 'sí' : 'no'} · datos de envío dados: {f.envio?.datos_entregados ? 'sí' : 'no'}{(f.contradicciones || []).length ? ' · contradicciones: ' + f.contradicciones.join('; ') : ''}</Bloque>
      <Bloque l="F" t="Intención identificada">{r.intencion_luna || '—'} (motor: {f.interpretacion_motor?.intencion || r.intencion?.intencion || '—'})</Bloque>
      <Bloque l="G" t="Herramientas utilizadas">{(r.herramientas || []).map((h) => `${h.herramienta} → ${h.estado} [${h.evidencia}]`).join(' · ') || 'ninguna'}{(r.herramientas_quitadas || []).length ? ` · quitadas por la política: ${r.herramientas_quitadas.join(', ')}` : ''}</Bloque>
      <Bloque l="H" t="Resultados comprobados">{(r.evidencias || []).map((e) => `${e.id} ${e.herramienta}: ${e.estado}`).join(' · ') || '—'}{r.cotizacion ? ` · subtotal provisional RD$${(r.cotizacion.subtotal_provisional / 100).toFixed(2)}` : ''}</Bloque>
      <Bloque l="I" t="Información que falta">{(f.faltantes || []).join(', ') || '—'}</Bloque>
      <Bloque l="J" t="Respuesta propuesta">{r.texto || '(sin texto)'}{r.resumen_interno ? <><br /><i>Resumen interno: {r.resumen_interno}</i></> : null}</Bloque>
      <Bloque l="K" t="Verificación del supervisor">{r.supervisor ? `${r.supervisor.autorizada ? 'Autorizada' : 'Bloqueada'} · regeneraciones: ${r.supervisor.regeneraciones || 0}${(r.supervisor.bloqueos || []).length ? ' · bloqueos: ' + r.supervisor.bloqueos.map((b) => b.motivo).join('; ') : ''}` : r.motivo || '—'}</Bloque>
      <Bloque l="L" t="Acción seleccionada">{ACC[r.accion] || r.accion}{r.motivo && !r.resumen_interno ? ' · ' + r.motivo : ''}</Bloque>
      <Bloque l="M" t="Tiempo de procesamiento">{r.rendimiento?.total_ms} ms · consultas al inventario: {r.consultas ?? 0}</Bloque>
      <Bloque l="N" t="Tokens y costo">{r.rendimiento?.medicion === 'real' ? 'medido' : 'ESTIMADO (proveedor simulado)'}: {r.rendimiento?.tokens_estimados?.entrada ?? 0} entrada · {r.rendimiento?.tokens_estimados?.salida ?? 0} salida · US${(r.rendimiento?.costo_usd_estimado ?? 0).toFixed(5)}</Bloque>
      <Bloque l="O" t="Modelo y versiones">{r.proveedor} · orquestador {r.version} · motor {r.motor} · prompt {r.prompt || VERSION_PROMPT}</Bloque>
    </div>
  </details>
}

export default function LunaDecisiones() {
  const [ej, setEj] = useState(EJEMPLOS[0].id)
  const [sesion, setSesion] = useState(() => nuevaSesion(EJEMPLOS[0]))
  const [texto, setTexto] = useState('')
  const [vendedor, setVendedor] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  const ejemplo = useMemo(() => EJEMPLOS.find((e) => e.id === ej), [ej])

  function nuevaSesion(e) {
    const datos = crearCatalogo()
    return { env: { inventario: fuenteFicticia(datos, EMPRESA_A), metadatos: metadatosFicticios(datos, EMPRESA_A), sistema: sistemaFicticio({ tienda: TIENDA, ...(e.sistema || {}) }) },
      estadoC: estadoInicial2922({ tenant_id: EMPRESA_A, conversation_id: 'lab-' + e.id, canal: 'whatsapp' }), estadoB: null, proveedor: proveedorSimulado(),
      historial: [...(e.historial || [])], reloj: e.inicio || Date.now(), turnos: [], cliente_id: e.cliente_id || null, n: 0 }
  }
  function cargar(id) { const e = EJEMPLOS.find((x) => x.id === id); setEj(id); setSesion(nuevaSesion(e)); setTexto(''); setError('') }

  async function enviarCliente(ev) {
    ev.preventDefault()
    const msg = texto.trim()
    if (!msg || ocupado) return
    setOcupado(true); setError('')
    try {
      const s = sesion
      const id = `lab-${s.n + 1}`
      const A = turnoActual({ pregunta: msg, historial: s.historial, tienda: TIENDA, ahora: s.reloj })
      const histMotor = s.historial.map((h) => ({ quien: h.quien === 'vendedor' ? 'persona' : h.quien, texto: h.texto, cuando: new Date(h.cuando).toISOString() }))
      const B = await atenderTurno({ mensaje: msg, historial: s.estadoB ? undefined : histMotor, estado: s.estadoB || undefined, fuente: s.env.inventario, metadatos: s.env.metadatos, empresa: EMPRESA_A, ahora: s.reloj, opciones: { tienda: TIENDA } })
      const C = await orquestarTurno({ mensaje: { id, texto: msg, cuando: s.reloj, tipo: 'text', tenant_id: EMPRESA_A }, historial: s.historial,
        conversacion: { id: 'lab-' + ej, tenant_id: EMPRESA_A, cliente_id: s.cliente_id, canal: 'whatsapp' }, estado: s.estadoC, ahora: s.reloj,
        fuentes: { inventario: s.env.inventario, metadatos: s.env.metadatos, sistema: s.env.sistema, tienda: TIENDA }, proveedor: s.proveedor })
      const historial = [...s.historial, { id, quien: 'cliente', texto: msg, cuando: s.reloj, tipo: 'text' }, ...(C.texto && C.accion !== 'omitir' ? [{ id: id + '-r', quien: 'luna', texto: C.texto, cuando: s.reloj + 30000, tipo: 'text' }] : [])]
      setSesion({ ...s, n: s.n + 1, historial, estadoB: B.estado, estadoC: C.estado, reloj: s.reloj + 120000, turnos: [...s.turnos, { msg, A, B, C }] })
      setTexto('')
    } catch (err) { setError(String(err?.message || err)) } finally { setOcupado(false) }
  }
  function agregarVendedor() {
    const t = vendedor.trim()
    if (!t) return
    setSesion({ ...sesion, historial: [...sesion.historial, { id: `v-${sesion.historial.length}`, quien: 'vendedor', texto: t, cuando: sesion.reloj, tipo: 'text' }], reloj: sesion.reloj + 60000, turnos: [...sesion.turnos, { vendedor: t }] })
    setVendedor('')
  }
  const avanzar = (h) => setSesion({ ...sesion, reloj: sesion.reloj + h * 3600000 })
  const memorias = sesion.estadoC?.memoria ? [{ conversacion: 'lab-' + ej, cliente: 'cliente anonimizado', memoria: sesion.estadoC.memoria, ultimo: sesion.historial.at(-1)?.texto?.slice(0, 80) }] : []

  return <details className="rounded-xl border border-violet-200 bg-white p-4 text-sm">
    <summary className="cursor-pointer font-semibold text-violet-900">Luna 2.9.2.2 · Ver decisiones de Luna (simulación)</summary>
    <p className="my-2 text-xs text-slate-600">Inventario y registros ficticios · proveedor SIMULADO (no es GPT-6 Luna) · sin red, sin envíos, sin escrituras. Compara el comportamiento actual (A), el motor 2.9.2.1 (B) y la arquitectura 2.9.2.2 (C).</p>
    <div className="flex flex-wrap items-center gap-2">
      <select className="rounded border px-2 py-1 text-xs" value={ej} onChange={(e) => cargar(e.target.value)}>{EJEMPLOS.map((e) => <option key={e.id} value={e.id}>{e.titulo}</option>)}</select>
      <span className="text-xs text-slate-500">Hora simulada: {new Date(sesion.reloj).toLocaleString('es-DO', { timeZone: 'America/Santo_Domingo' })}</span>
      <button type="button" className="text-xs text-violet-700 underline" onClick={() => avanzar(1)}>+1 h</button>
      <button type="button" className="text-xs text-violet-700 underline" onClick={() => avanzar(24)}>+1 día</button>
      <button type="button" className="text-xs text-violet-700 underline" onClick={() => cargar(ej)}>Reiniciar</button>
    </div>
    {!!ejemplo?.sugeridos?.length && <div className="mt-1 flex flex-wrap gap-1">{ejemplo.sugeridos.map((s, i) => <button key={i} type="button" className="rounded bg-violet-50 px-1.5 py-0.5 text-[11px] text-violet-800" onClick={() => setTexto(s)}>{s.slice(0, 40)}</button>)}</div>}
    {!!sesion.historial.length && <details className="mt-2 text-xs text-slate-600"><summary className="cursor-pointer">Historial anterior ({sesion.historial.length} mensajes)</summary>
      {sesion.historial.slice(-14).map((h) => <p key={h.id}><b>{h.quien}</b>: {String(h.texto).slice(0, 140)}</p>)}</details>}
    {sesion.turnos.map((t, i) => t.vendedor ? <p key={i} className="mt-2 text-xs text-amber-800">Vendedor: {t.vendedor}</p> : <div key={i} className="mt-3">
      <p className="text-right text-slate-700">{t.msg}</p>
      <div className="mt-1 grid gap-2 md:grid-cols-3">
        <div className="rounded bg-slate-50 p-2 text-xs"><p className="font-semibold">A · comportamiento actual</p><p>{t.A.texto || (t.A.decision === 'modelo' ? 'GPT-6 Luna redactaría (no verificable sin llamada de pago)' : t.A.decision)}</p><p className="text-slate-500">{t.A.regla}</p></div>
        <div className="rounded bg-slate-50 p-2 text-xs"><p className="font-semibold">B · motor 2.9.2.1 · {t.B.decision}</p><p className="whitespace-pre-wrap">{t.B.texto || '—'}</p></div>
        <div className="rounded bg-violet-50 p-2 text-xs"><p className="font-semibold">C · 2.9.2.2 · {ACC[t.C.accion] || t.C.accion}</p><p className="whitespace-pre-wrap">{t.C.texto || (t.C.accion === 'omitir' ? '(No responde: ' + (t.C.motivo || '') + ')' : '—')}</p><VerDecisiones r={t.C} /></div>
      </div>
    </div>)}
    <form className="mt-3 flex gap-2" onSubmit={enviarCliente}>
      <input className="grow rounded border px-2 py-1" placeholder="Mensaje del cliente" value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={500} />
      <button className="rounded bg-violet-700 px-3 py-1 text-white" disabled={ocupado}>{ocupado ? '…' : 'Simular'}</button>
    </form>
    <div className="mt-1 flex gap-2"><input className="grow rounded border px-2 py-1 text-xs" placeholder="Mensaje de un vendedor (simulado)" value={vendedor} onChange={(e) => setVendedor(e.target.value)} maxLength={300} />
      <button type="button" className="rounded border px-2 py-1 text-xs" onClick={agregarVendedor}>Agregar</button></div>
    {error && <p className="mt-2 text-xs text-red-700">{error}</p>}
    <CompromisosLuna memorias={memorias} ahora={sesion.reloj} alCambiar={(_, mem) => setSesion({ ...sesion, estadoC: { ...sesion.estadoC, memoria: mem } })} />
  </details>
}
