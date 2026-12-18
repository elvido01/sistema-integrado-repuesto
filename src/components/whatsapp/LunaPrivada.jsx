// Luna privada · laboratorio interno (2.9.1/2.9.2).
// El MISMO motor comercial que usará el agente (supabase/functions/_shared/luna29).
// Aquí solo cambia la fuente: inventario ficticio o el real en solo lectura.
// No envía mensajes, no reserva, no escribe inventario ni conversaciones.
import React, { useEffect, useMemo, useState } from 'react'
import { supabase } from '@/lib/customSupabaseClient'
import { invocarConSesion } from '@/lib/edgeInvoke'
import { atenderTurno } from '../../../supabase/functions/_shared/luna29/motor.mjs'
import { crearCatalogo, EMPRESA_A } from '../../../supabase/functions/_shared/luna29/catalogoFicticio.mjs'
import { fuenteFicticia, metadatosFicticios } from '../../../supabase/functions/_shared/luna29/inventarioFicticio.mjs'
import { ESTADOS } from '../../../supabase/functions/_shared/luna29/cotizacion.mjs'
import { crearFuenteVentas, leerMetadatos, leerDiccionarioEmpresa, proponerCorreccion } from '@/lib/lunaFuenteVentas'

const ejemplo = 'Me gustaría cotizar algunas piezas de un loncing 200 pru. El guarda lodo de alante blanco la careta sin el foco y la parte de atrás la mica derecha de atrás los dos espejos y el pedal de frenos de atrás'
const dinero = (c) => c === null || c === undefined ? '—' : 'RD$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const MODOS = [
  { k: 'ficticio', t: '1 · Inventario ficticio', d: 'Datos de prueba en memoria. Sin red.' },
  { k: 'real', t: '2 · Inventario real (solo lectura)', d: 'Las mismas funciones de Ventas de la empresa activa. Solo lee.' },
  { k: 'atencion', t: '3 · Atención real', d: 'Desactivada: requiere una autorización posterior.', apagado: true },
]
const CORRECCIONES = [
  ['producto_correcto', 'Producto correcto'], ['producto_incorrecto', 'Producto incorrecto'], ['elegir_otro_producto', 'Elegir otro producto'],
  ['corregir_modelo', 'Corregir modelo'], ['agregar_sinonimo', 'Agregar sinónimo'], ['corregir_interpretacion', 'Corregir interpretación'],
  ['confirmar_equivalencia', 'Confirmar equivalencia'], ['solicitar_revision', 'Solicitar revisión'], ['descartar_sugerencia', 'Descartar sugerencia'],
]
const DECISION = { responder: 'Responder', cotizar: 'Cotizar', cotizar_parcial: 'Cotizar parcialmente', aclarar: 'Solicitar aclaración', derivar: 'Derivar a una persona', omitir: 'Omitir' }

function Bloque({ letra, titulo, children }) {
  return <div className="border-t pt-2"><p className="text-xs font-bold text-indigo-900">{letra}. {titulo}</p><div className="mt-1 text-xs text-slate-700">{children}</div></div>
}

function ComoBusco({ r }) {
  const i = r.interpretacion || {}
  return <details className="mt-2 rounded border border-indigo-100 bg-white p-2">
    <summary className="cursor-pointer text-xs font-semibold text-indigo-700">Ver cómo buscó Luna</summary>
    <div className="mt-2 space-y-2">
      <Bloque letra="A" titulo="Mensaje original"><p className="whitespace-pre-wrap">{r.mensaje}</p></Bloque>
      <Bloque letra="B" titulo="Interpretación comercial">
        <p>Intención: <b>{r.intencion?.intencion}</b>{i.secundarias?.length ? ` (también: ${i.secundarias.join(', ')})` : ''}</p>
        <p>Marca: {i.marca || '—'} · Modelo: {i.modelo || '—'} · Cilindraje: {i.cc || '—'} · Año: {i.anio || '—'} · Moto: {i.moto_estado || 'sin identificar'}{i.moto_cambio ? ' · cambió de moto' : ''}</p>
        {!!i.productos?.length && <ul className="ml-4 list-disc">{i.productos.map((p, k) => <li key={k}>{p.nombre} · cantidad {p.cantidad}{p.de_par ? ' (de un par)' : ''}
          {[p.lado, p.posicion, p.color].filter(Boolean).length ? ' · ' + [p.lado, p.posicion, p.color].filter(Boolean).join(', ') : ''}
          {Object.keys(p.specs || {}).length ? ' · medidas: ' + Object.entries(p.specs).map(([a, b]) => `${a} ${b}`).join(', ') : ''}
          {p.marca_pieza ? ' · marca del repuesto: ' + p.marca_pieza : ''}{p.original ? ' · original' : ''}{p.alterno ? ' · alterno' : ''}{p.juego ? ' · juego' : ''}</li>)}</ul>}
        {!!i.operaciones?.length && <p>Cambios a la lista: {i.operaciones.map((o) => o.tipo + (o.k ? ' ' + o.k : '') + (o.color ? ' ' + o.color : '') + (o.tipo === 'ajustar' ? ` «${o.texto}»${o.nuevo ? ' (otra pieza igual)' : ''}` : '')).join(', ')}</p>}
        {!!r.traza_pedido?.length && <p className="text-slate-500">Pasos del lector: {r.traza_pedido.map((t) => t.paso + (t.pieza ? ' ' + t.pieza : '') + (t.de ? ` «${t.de}»` : '') + (t.pares ? ` ×${t.pares}` : '')).join(' · ')}</p>}
      </Bloque>
      <Bloque letra="C" titulo="Normalización">
        {r.normalizacion?.length ? <ul className="ml-4 list-disc">{r.normalizacion.map((n, k) => <li key={k}>{n.de} → {n.a} {n.aplicado ? '' : '(posible, no se reemplazó)'} · confianza {n.confianza} · {n.fuente}</li>)}</ul> : 'Sin cambios.'}
      </Bloque>
      <Bloque letra="D" titulo="Filtros utilizados">
        {(r.busquedas || []).map((b) => <div key={b.item_id} className="mb-1"><b>{b.nombre}</b>
          <ul className="ml-4 list-disc">{b.niveles.map((n, k) => <li key={k}>Nivel {n.nivel}: {n.filtros
            ? `Descripción: ${n.filtros.descripcion ?? n.filtros.equivalentes_de ?? n.filtros.codigo ?? '—'} · Modelo: ${n.filtros.modelo || '—'} · Marca: ${n.filtros.marca || '—'} · Incluir existencia cero: ${n.filtros.incluir_cero === false ? 'no' : 'sí'} → ${n.resultados ?? '—'} resultado(s)${n.cache ? ' (caché)' : ''}${n.error ? ' · error: ' + n.error : ''}`
            : (n.conclusion || n.omitido)}</li>)}</ul></div>)}
        {!r.busquedas?.length && 'No se buscó en el inventario.'}
      </Bloque>
      <Bloque letra="E" titulo="Resultados de búsqueda">
        {(r.cotizacion?.lineas || []).map((l) => <div key={l.item_id} className="mb-1">
          <p><b>{l.nombre}</b>: {l.codigo || '—'} · {l.descripcion || '—'} · existencia {l.evidencia?.existencia ?? '—'} · {dinero(l.precio_unitario)} · pedidas {l.cantidad_solicitada ?? 1}{l.importe ? ` · importe ${dinero(l.importe)}` : ''} · <i>{ESTADOS[l.estado] || l.estado}</i>{l.en_provisional ? ' · entra al subtotal' : ' · no suma'}</p>
          {!!l.dudas?.length && <p className="text-amber-800">Por confirmar: {l.dudas.join('; ')}</p>}
          {(r.busquedas || []).find((b) => b.item_id === l.item_id)?.descartados?.slice(0, 6).map((d, k) => <p key={k} className="text-slate-500">Descartado {d.codigo} ({d.descripcion || '—'} · existencia {d.existencia ?? '—'} · precio de lista {Number.isFinite(d.precio) ? dinero(Math.round(d.precio * 100)) : '—'}): {d.motivo}</p>)}
        </div>)}
        {!r.cotizacion && '—'}
      </Bloque>
      <Bloque letra="F" titulo="Decisión comercial"><p><b>{DECISION[r.decision] || r.decision}</b>{r.motivo ? ` · ${r.motivo}` : ''}</p>
        {r.cotizacion && <p>Subtotal confirmado {dinero(r.cotizacion.subtotal_confirmado)} · provisional {dinero(r.cotizacion.subtotal_provisional)}</p>}
        {!!r.cambios_detectados?.length && <p className="text-amber-800">Cambió antes de responder: {r.cambios_detectados.map((c) => c.codigo).join(', ')}</p>}
      </Bloque>
      <Bloque letra="G" titulo="Supervisor">
        {r.supervisor ? <>
          <p>{r.supervisor.autorizada ? 'Autorizado' : 'Bloqueado'} · {r.supervisor.comprobaciones.map((c) => (c.ok ? '✓ ' : '✗ ') + c.nombre).join(' · ')}</p>
          {!!r.supervisor.autorizadas?.length && <p>Afirmaciones autorizadas: {r.supervisor.autorizadas.map((a) => `${a.afirmacion} (${a.respaldo})`).join(', ')}</p>}
          {!!r.supervisor.bloqueadas?.length && <p className="text-red-700">Bloqueadas: {r.supervisor.bloqueadas.map((b) => `${b.afirmacion}: ${b.motivo}`).join('; ')}</p>}
        </> : 'Sin precios que supervisar.'}
      </Bloque>
      <Bloque letra="H" titulo="Rendimiento"><p>{Math.round(r.rendimiento?.total_ms || 0)} ms · {r.rendimiento?.consultas ?? 0} consulta(s) · {r.rendimiento?.modelo} · costo estimado US${(r.rendimiento?.costo_usd ?? 0).toFixed(4)}</p>
        <p className="text-slate-500">Interpretación {r.rendimiento?.interpretacion_ms} · normalización {r.rendimiento?.normalizacion_ms} · búsqueda {r.rendimiento?.busqueda_ms} · validación {r.rendimiento?.validacion_ms} · respuesta {r.rendimiento?.respuesta_ms} · supervisión {r.rendimiento?.supervision_ms} ms</p></Bloque>
    </div>
  </details>
}

// Formato «luna_correccion_v1» (lo leerá la memoria visual 3.0): texto ↔ producto confirmado por una persona.
// La columna admite < 8000 bytes: se recorta (máx. 8 piezas/líneas) y, si aún no cabe, solo quedan los conteos.
const MAX_EVIDENCIA = 7000
export function evidenciaCorreccion(r) {
  const piezas = (r.interpretacion?.productos || []).map((p) => ({ nombre: p.nombre, cantidad: p.cantidad, lado: p.lado, posicion: p.posicion, color: p.color, specs: p.specs, marca_pieza: p.marca_pieza }))
  const lineas = (r.cotizacion?.lineas || []).map((l) => ({ nombre: l.nombre, codigo: l.codigo, estado: l.estado, precio_centavos: l.precio_unitario, existencia: l.evidencia?.existencia ?? null }))
  const base = { formato: 'luna_correccion_v1', motor: r.motor, decision: r.decision, intencion: r.intencion?.intencion, moto: r.interpretacion?.modelo || null,
    total_piezas: piezas.length, total_lineas: lineas.length }
  const e = { ...base, piezas: piezas.slice(0, 8), lineas: lineas.slice(0, 8) }
  return new TextEncoder().encode(JSON.stringify(e)).length <= MAX_EVIDENCIA ? e : { ...base, recortada: true }
}

function Correcciones({ r, alProponer }) {
  const [abierto, setAbierto] = useState(null)
  const [texto, setTexto] = useState('')
  const [codigo, setCodigo] = useState('')
  return <div className="mt-2 flex flex-wrap gap-1">
    {CORRECCIONES.map(([k, t]) => <button key={k} type="button" className="rounded border px-2 py-0.5 text-[11px] text-indigo-800 hover:bg-indigo-50" onClick={() => { setAbierto(k); setTexto(''); setCodigo('') }}>{t}</button>)}
    {abierto && <form className="mt-1 flex w-full flex-wrap gap-1" onSubmit={(e) => { e.preventDefault(); alProponer({ tipo: abierto, expresion: r.mensaje.slice(0, 300), interpretacion: texto.trim() || null, codigo: codigo.trim() || null,
      ambito: abierto === 'corregir_modelo' ? 'modelo' : ['agregar_sinonimo', 'confirmar_equivalencia', 'corregir_interpretacion', 'producto_correcto', 'producto_incorrecto', 'elegir_otro_producto'].includes(abierto) ? 'pieza' : null,
      evidencia: evidenciaCorreccion(r) }); setAbierto(null) }}>
      <input className="grow rounded border px-2 py-1 text-xs" placeholder="Interpretación corregida (ej.: Loncin Pruss 200)" value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={200} />
      <input className="w-36 rounded border px-2 py-1 text-xs" placeholder="Código (opcional)" value={codigo} onChange={(e) => setCodigo(e.target.value)} maxLength={60} />
      <button className="rounded bg-indigo-700 px-2 py-1 text-xs text-white">Proponer</button>
      <button type="button" className="text-xs text-slate-500" onClick={() => setAbierto(null)}>Cancelar</button>
    </form>}
  </div>
}

export default function LunaPrivada({ tenantId }) {
  const [modo, setModo] = useState('ficticio')
  const [chat, setChat] = useState([])
  const [estado, setEstado] = useState(null)
  const [texto, setTexto] = useState('')
  const [foto, setFoto] = useState(null)
  const [refs, setRefs] = useState(new Map())
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [propuestas, setPropuestas] = useState([])
  const [sinCentavos, setSinCentavos] = useState(false)
  const sesion = useMemo(() => 'lab-' + Math.random().toString(36).slice(2, 10), [])
  const ficticio = useMemo(() => { const d = crearCatalogo(); return { fuente: fuenteFicticia(d, EMPRESA_A), metadatos: metadatosFicticios(d, EMPRESA_A) } }, [])
  const [real, setReal] = useState(null)
  useEffect(() => () => { if (foto) URL.revokeObjectURL(foto.url) }, [foto])

  function reiniciar() { setChat([]); setEstado(null); setTexto(''); setFoto(null); setRefs(new Map()); setError('') }
  async function cambiarModo(k) { if (k === 'atencion' || ocupado) return; setModo(k); reiniciar() }

  async function adjuntar(e) {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    setError('')
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(f.type) || f.size > 8 * 1024 * 1024) return setError('Usa una foto JPG, PNG o WebP de hasta 8 MB.')
    setOcupado(true)
    try {
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', await f.arrayBuffer())).join('-')
      setFoto({ hash, url: URL.createObjectURL(f) })
      setTexto(refs.get(hash) || '')
    } catch { setError('No se pudo abrir la foto. Usa una conexión HTTPS.') } finally { setOcupado(false) }
  }

  async function contexto() {
    if (modo === 'ficticio') return { ...ficticio, empresa: EMPRESA_A, diccionarioEmpresa: [] }
    const { data, error: err } = await supabase.rpc('get_user_tenant')
    if (err || data !== tenantId) throw Error('Comprueba la empresa activa antes de continuar.')
    if (real?.tenantId === tenantId) return real
    if (real?.reintentoDe?.tenantId === tenantId) {
      const dic = await leerDiccionarioEmpresa()
      const c = { ...real.reintentoDe, diccionarioEmpresa: dic.entradas }
      setAviso(dic.aviso || '')
      setReal(dic.error ? { tenantId: null, reintentoDe: c } : c)
      return c
    }
    const [metadatos, dic, tienda] = await Promise.all([leerMetadatos(tenantId), leerDiccionarioEmpresa(),
      supabase.from('config_empresa').select('nombre, direccion1, direccion, crm_agente_info').eq('tenant_id', tenantId).maybeSingle().then((r) => r.data || null)])
    const c = { tenantId, fuente: crearFuenteVentas(tenantId), metadatos, empresa: tenantId, diccionarioEmpresa: dic.entradas, tienda }
    setAviso(dic.aviso || '')
    // Si el diccionario falló, se guardan marcas y modelos pero el diccionario se vuelve a pedir en el próximo turno.
    setReal(dic.error ? { ...c, tenantId: null, reintentoDe: c } : c)
    return c
  }

  async function enviar(e) {
    e.preventDefault()
    const pregunta = texto.trim()
    if (!pregunta || ocupado) return
    setError('')
    if (foto) {
      setRefs(new Map(refs).set(foto.hash, pregunta))
      setChat([...chat, { nota: 'Referencia de foto confirmada en esta sesión', respuesta: pregunta }])
      setFoto(null); setTexto('')
      return
    }
    setOcupado(true)
    try {
      const c = await contexto()
      const r = await atenderTurno({ mensaje: pregunta, estado, fuente: c.fuente, metadatos: c.metadatos, empresa: c.empresa,
        diccionarioEmpresa: c.diccionarioEmpresa, ahora: Date.now(), opciones: { sinCentavos, tienda: c.tienda || null } })
      setEstado(r.estado)
      setChat([...chat, { pregunta, r }])
      setTexto('')
    } catch (err) { setError(err.message) } finally { setOcupado(false) }
  }

  async function compararConAnterior(i) {
    // Llamada de pago al simulador publicado (GPT-6 Luna): solo si el administrador la pide.
    const item = chat[i]
    setOcupado(true)
    try {
      const historial = chat.slice(0, i).filter((x) => x.pregunta).slice(-5).flatMap((x) => [{ quien: 'cliente', texto: x.pregunta }, ...(x.r?.texto ? [{ quien: 'nosotros', texto: x.r.texto }] : [])])
      const r = await invocarConSesion('crm-agente', { simular: { historial, pregunta: item.pregunta, canal: 'WhatsApp' } })
      if (!r?.ok) throw Error('El simulador anterior no pudo responder.')
      const anterior = r.decision === 'respondio' ? r.respuesta : 'Revisión interna · ' + (r.motivo || r.decision)
      setChat(chat.map((x, k) => (k === i ? { ...x, anterior } : x)))
    } catch (err) { setError(err.message) } finally { setOcupado(false) }
  }

  async function proponer(p) {
    if (modo !== 'real') { setPropuestas([...propuestas, { ...p, guardada: false, motivo: 'modalidad ficticia: queda en esta sesión' }]); return }
    const r = await proponerCorreccion({ ...p, sesion })
    setPropuestas([...propuestas, { ...p, ...r }])
  }

  return <details className="rounded-xl border border-indigo-200 bg-white p-4 text-sm">
    <summary className="cursor-pointer font-semibold text-indigo-900">Luna privada · Pruebas internas (motor 2.9)</summary>
    <p className="my-2 text-slate-600">Tu cuenta de administrador · Sin envíos a clientes · Sin reservas ni escrituras. Es el mismo motor que usará el agente; aquí solo cambia de dónde lee.</p>
    <div className="mb-2 grid gap-1 sm:grid-cols-3">
      {MODOS.map((m) => <button key={m.k} type="button" disabled={m.apagado || ocupado} onClick={() => cambiarModo(m.k)} title={m.d}
        className={`rounded border px-2 py-1 text-left text-xs ${modo === m.k ? 'border-indigo-600 bg-indigo-50 font-semibold' : 'border-slate-200'} ${m.apagado ? 'cursor-not-allowed opacity-50' : ''}`}>
        {m.t}<br /><span className="font-normal text-slate-500">{m.d}</span></button>)}
    </div>
    {aviso && modo === 'real' && <p className="mb-2 text-xs text-amber-800">{aviso}</p>}
    <div className="flex flex-wrap gap-3 text-indigo-700">
      <button type="button" disabled={ocupado || !!foto} onClick={() => setTexto(ejemplo)}>Cargar pedido Loncin</button>
      <label className="cursor-pointer underline">Revisar foto<input className="sr-only" type="file" disabled={ocupado} accept="image/jpeg,image/png,image/webp" onChange={adjuntar} /></label>
      <button type="button" disabled={ocupado} onClick={reiniciar}>Borrar sesión</button>
      <label className="text-xs text-slate-600"><input type="checkbox" checked={sinCentavos} onChange={(e) => setSinCentavos(e.target.checked)} /> Precios sin centavos (regla 16)</label>
    </div>
    {estado?.moto && <p className="mt-2 text-xs text-slate-600">Moto actual: <b>{estado.moto.texto}</b> ({estado.moto.estado}) · piezas en la lista: {estado.items.filter((x) => x.estado !== 'eliminado').length}{estado.motos.length ? ` · motos anteriores: ${estado.motos.map((m) => m.texto).join(', ')}` : ''}</p>}
    {chat.map((m, i) => <div key={i} className="mt-3 break-words">
      <p className="text-right text-slate-600">{m.pregunta || m.nota}</p>
      <div className="mt-1 rounded-lg bg-indigo-50 p-3">
        {m.r ? <>
          <p className="text-[11px] font-semibold text-indigo-700">Luna · {DECISION[m.r.decision] || m.r.decision}</p>
          <p className="whitespace-pre-wrap">{m.r.texto || (m.r.decision === 'omitir' ? '(No respondería)' : 'Lo atendería una persona del equipo.')}</p>
          <ComoBusco r={m.r} />
          <Correcciones r={m.r} alProponer={proponer} />
          <button type="button" disabled={ocupado} className="mt-1 text-[11px] text-slate-500 underline" onClick={() => compararConAnterior(i)}>Comparar con el simulador anterior (GPT-6 Luna, consume una llamada)</button>
          {m.anterior && <p className="mt-1 rounded bg-white p-2 text-xs text-slate-600">Simulador anterior: {m.anterior}</p>}
        </> : m.respuesta}
      </div>
    </div>)}
    {!!propuestas.length && <div className="mt-3 rounded border border-amber-200 bg-amber-50 p-2 text-xs">
      <p className="font-semibold">Correcciones propuestas (ninguna se aplica sin aprobación)</p>
      <ul className="ml-4 list-disc">{propuestas.map((p, k) => <li key={k}>{CORRECCIONES.find(([c]) => c === p.tipo)?.[1]}: «{p.expresion.slice(0, 60)}» → {p.interpretacion || '—'}{p.codigo ? ` · ${p.codigo}` : ''} · {p.guardada ? 'guardada para revisión' : `sin guardar (${p.motivo})`}</li>)}</ul>
    </div>}
    {foto && <div className="my-3">
      <img className="max-h-60 max-w-full rounded" src={foto.url} alt="Foto para identificar" />
      <b>Luna · {refs.has(foto.hash) ? 'Ya revisamos esta foto. ¿Confirmas la referencia?' : '¿A qué marca, modelo y año pertenece esta foto? ¿Qué pieza se ve?'}</b>
      <p>Identificación manual. Solo se reconoce el mismo archivo durante esta sesión.</p>
      <button type="button" onClick={() => { setFoto(null); setTexto('') }}>Cancelar foto</button>
    </div>}
    <form onSubmit={enviar} className="mt-3 flex flex-wrap gap-2">
      <textarea className="min-w-0 grow rounded border p-2" maxLength={1000} disabled={ocupado} aria-label="Mensaje privado a Luna" placeholder={foto ? 'Marca, modelo, año y pieza' : 'Escribe como si fueras un cliente'} value={texto} onChange={(e) => setTexto(e.target.value)} />
      <button className="rounded bg-indigo-700 px-4 py-2 text-white disabled:opacity-50" disabled={ocupado || !texto.trim()}>{ocupado ? 'Consultando…' : foto ? 'Confirmar referencia' : 'Probar'}</button>
    </form>
    {error && <p role="alert" className="text-red-700">{error}</p>}
  </details>
}
