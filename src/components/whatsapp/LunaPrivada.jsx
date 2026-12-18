import React, { useEffect, useState } from 'react'
import { supabase } from '@/lib/customSupabaseClient'
import { invocarConSesion } from '@/lib/edgeInvoke'
import { normalizarPedido, pedidoPruss, consultarVentas } from '../../../supabase/functions/_shared/pedidoLuna.mjs'

const ejemplo = 'Me gustaría cotizar algunas piezas de un loncing 200 pru. El guarda lodo de alante blanco la careta sin el foco y la parte de atrás la mica derecha de atrás los dos espejos y el pedal de frenos de atrás'
const dinero = n => 'RD$' + n.toLocaleString('en-US', {minimumFractionDigits:2, maximumFractionDigits:2})

function Resultado({filas}) {
  return <div className="divide-y">
    {filas.map(f => <div key={f.nombre} className="py-2">
      <div className="flex justify-between gap-2"><b>{f.nombre}</b><span>{f.importe ? dinero(f.importe) : f.estado}</span></div>
      {f.codigo && <p className="text-xs">{f.codigo} · {f.descripcion} · {f.estado}</p>}
      {f.duda && <p className="text-amber-800">{f.duda}</p>}
    </div>)}
    <p className="pt-2 font-semibold">Subtotal provisional en existencia · {dinero(filas.reduce((n,f) => n + (f.importe || 0), 0))}</p>
    <small>Verifica compatibilidad y variantes antes de cotizar. No se reservó mercancía.</small>
  </div>
}

export default function LunaPrivada({tenantId}) {
  const [chat, setChat] = useState([])
  const [texto, setTexto] = useState('')
  const [foto, setFoto] = useState(null)
  const [refs, setRefs] = useState(new Map())
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => () => { if (foto) URL.revokeObjectURL(foto.url) }, [foto])
  async function adjuntar(e) {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    setError('')
    if (!['image/jpeg','image/png','image/webp'].includes(f.type) || f.size > 8*1024*1024)
      return setError('Usa una foto JPG, PNG o WebP de hasta 8 MB.')
    setOcupado(true)
    try {
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', await f.arrayBuffer())).join('-')
      setFoto({hash, url:URL.createObjectURL(f)})
      setTexto(refs.get(hash) || '')
    } catch { setError('No se pudo abrir la foto. Usa una conexión HTTPS.') }
    finally { setOcupado(false) }
  }
  async function enviar(e) {
    e.preventDefault()
    const pregunta = texto.trim()
    if (!pregunta || ocupado) return
    setError('')
    if (foto) {
      setRefs(new Map(refs).set(foto.hash, pregunta))
      setChat([...chat, {nota:'Referencia de foto confirmada en esta sesión', respuesta:pregunta}])
      setFoto(null)
      setTexto('')
      return
    }
    setOcupado(true)
    try {
      const {data, error:err} = await supabase.rpc('get_user_tenant')
      if (err || data !== tenantId) throw Error('Comprueba la empresa activa antes de continuar.')
      const turnos = chat.filter(x => x.pregunta).slice(-5)
      const historial = turnos.flatMap(x => [{quien:'cliente', texto:normalizarPedido(x.pregunta)}, {quien:'nosotros',texto:x.respuesta}])
      const anterior = normalizarPedido(turnos.at(-1)?.pregunta || '')
      const filas = pedidoPruss((anterior.includes('Loncin Pruss 200') && !/\d{2,}/.test(pregunta) ? 'Loncin Pruss 200 ' : '') + pregunta)
      let respuesta, productos
      if (filas.length && /guard[a ]|careta|espejo|mica|direccional|pedal|palanca/i.test(pregunta)) {
        productos = await consultarVentas(filas, async (termino, modelo, marca) => {
          const {data:items, error:fallo} = await supabase.rpc('get_productos_paginados', {
            p_limit:100, p_offset:0, p_search_term:termino, p_modelo_filter:modelo,
            p_marca_filter:marca, p_include_zero_stock:true
          })
          if (fallo || !items || Number(items[0]?.total_count) > items.length) throw Error('No pude verificar todos los resultados de Ventas.')
          return items
        })
        respuesta = 'Posible Loncin Pruss 200 · Coincidencias en Ventas para revisar'
      } else {
        const r = await invocarConSesion('crm-agente', {simular:{historial, pregunta:normalizarPedido(pregunta), canal:'WhatsApp'}})
        if (!r?.ok) throw Error('El simulador no pudo responder.')
        respuesta = r.decision === 'respondio' ? r.respuesta : 'Revisión interna · ' + (r.motivo || r.decision)
      }
      setChat([...chat, {pregunta, respuesta, productos}])
      setTexto('')
    } catch (err) { setError(err.message) }
    finally { setOcupado(false) }
  }
  return <details className="rounded-xl border border-indigo-200 bg-white p-4 text-sm">
    <summary className="cursor-pointer font-semibold text-indigo-900">Luna privada · Pruebas internas</summary>
    <p className="my-2 text-slate-600">Tu cuenta de administrador · Sin envíos a clientes. El texto usa el simulador o los filtros de Ventas. Las fotos quedan en esta pestaña.</p>
    <div className="flex flex-wrap gap-3 text-indigo-700">
      <button type="button" disabled={ocupado || !!foto} onClick={()=>setTexto(ejemplo)}>Cargar pedido Loncin</button>
      <label className="cursor-pointer underline">Revisar foto<input className="sr-only" type="file" disabled={ocupado} accept="image/jpeg,image/png,image/webp" onChange={adjuntar}/></label>
      <button type="button" disabled={ocupado} onClick={()=>{setChat([]);setTexto('');setFoto(null);setRefs(new Map());setError('')}}>Borrar sesión</button>
    </div>
    {chat.map((m,i)=><div key={i} className="mt-3 break-words">
      <p className="text-right text-slate-600">{m.pregunta || m.nota}</p>
      <div className="mt-1 rounded-lg bg-indigo-50 p-3">{m.respuesta}{m.productos && <Resultado filas={m.productos}/>}</div>
    </div>)}
    {foto && <div className="my-3">
      <img className="max-h-60 max-w-full rounded" src={foto.url} alt="Foto para identificar"/>
      <b>Luna · {refs.has(foto.hash) ? 'Ya revisamos esta foto. ¿Confirmas la referencia?' : '¿A qué marca, modelo y año pertenece esta foto? ¿Qué pieza se ve?'}</b>
      <p>Identificación manual. Solo se reconoce el mismo archivo durante esta sesión.</p>
      <button type="button" onClick={()=>{setFoto(null);setTexto('')}}>Cancelar foto</button>
    </div>}
    <form onSubmit={enviar} className="mt-3 flex flex-wrap gap-2">
      <textarea className="min-w-0 grow rounded border p-2" maxLength={1000} disabled={ocupado} aria-label="Mensaje privado a Luna" placeholder={foto?'Marca, modelo, año y pieza':'Escribe como si fueras un cliente'} value={texto} onChange={e=>setTexto(e.target.value)}/>
      <button className="rounded bg-indigo-700 px-4 py-2 text-white disabled:opacity-50" disabled={ocupado || !texto.trim()}>{ocupado?'Consultando…':foto?'Confirmar referencia':'Probar'}</button>
    </form>
    {error && <p role="alert" className="text-red-700">{error}</p>}
  </details>
}
