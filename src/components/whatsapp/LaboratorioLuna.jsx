// Laboratorio de Luna (2.9.2.3-C): exámenes SIMULADOS con GPT-6 Luna real, dentro de Supabase.
// Esta pantalla solo pide y mira: los exámenes corren en el servidor aunque se cierre el navegador.
// No elige modelo, instrucciones ni direcciones; la base comprueba sesión, rol y empresa en cada acción.
// NO PUBLICADA: CrmAgentePage la muestra solo con «vite --mode laboratorio» (la web normal ni siquiera genera este archivo).
import React, { useCallback, useEffect, useState } from 'react'
import { supabase } from '@/lib/customSupabaseClient'
import { invocarConSesion } from '@/lib/edgeInvoke'
import { UNIDADES_LAB } from '@/lib/lunaLabUnidades'

const EN_MARCHA = ['VALIDANDO', 'PILOTO', 'EN_EJECUCION'], ACTIVOS = [...EN_MARCHA, 'PENDIENTE'], DETENIDOS = ['PAUSADO', 'BLOQUEADO', 'ERROR']
const nuevaConversacion = () => 'LAB-MORLA-' + Date.now() // 13 dígitos: no se repite ni parece un teléfono
const PESTANAS = ['Resumen', 'Conversación privada', 'Exámenes', 'Resultados', 'Memoria', 'Derivaciones', 'Errores comerciales', 'Consumo y costos', 'Oportunidades de aprendizaje']
const TIPO = { verificacion: 'Verificación del modelo', piloto: 'Piloto (5 conversaciones)', examen100: 'Examen de 100 conversaciones', envio830: 'Envío de las 8:30', morla: 'Inventario real de Morla', memoria: 'Memoria entre instancias' }
const COLOR = { COMPLETADO: 'bg-green-100 text-green-800', BLOQUEADO: 'bg-red-100 text-red-800', ERROR: 'bg-red-100 text-red-800', CANCELADO: 'bg-slate-200 text-slate-600', PAUSADO: 'bg-amber-100 text-amber-800' }
const usd = (n) => 'US$' + Number(n || 0).toFixed(4)
const Boton = (p) => <button type="button" {...p} className={'rounded border px-2 py-1 text-xs font-semibold disabled:opacity-40 ' + (p.className || 'border-indigo-300 text-indigo-700 hover:bg-indigo-50')} />
const Vacio = ({ children }) => <p className="py-3 text-xs text-slate-500">{children}</p>

async function panel(accion, p = {}) {
  const { data, error } = await supabase.rpc('luna_lab_panel', { p_accion: accion, p })
  if (error) throw new Error(/luna_lab_panel/.test(error.message) ? 'El laboratorio todavía no está instalado en Supabase.' : error.message)
  return data
}

function Turno({ t }) {
  return <div className="border-t py-2 text-xs">
    <p><b>Cliente:</b> {t.mensaje}</p>
    <p className="whitespace-pre-wrap"><b>Luna:</b> {t.texto || <i>(no responde)</i>}</p>
    <p className="text-slate-500">{t.accion}{t.decision_final ? ` · supervisor: ${t.decision_final}` : ''}{t.motivo ? ` · ${t.motivo}` : ''}{t.ms_modelo ? ` · ${t.ms_modelo} ms del modelo` : ''}</p>
    {(t.borradores || []).filter((b) => b.autorizada === false).map((b, i) => <p key={i} className="text-amber-800">Respuesta original bloqueada: «{b.respuesta || b.texto || '—'}» · {(b.bloqueos || []).map((x) => x.motivo || x).join('; ')}</p>)}
    {(t.fallas || []).map((f, i) => <p key={i} className={f.critica ? 'font-semibold text-red-700' : 'text-red-600'}>{f.critica ? 'CRÍTICO · ' : ''}{f.tipo}: {f.detalle}</p>)}
  </div>
}

function Conversacion() {
  const [id, setId] = useState(nuevaConversacion)
  const [texto, setTexto] = useState(''), [hilo, setHilo] = useState([]), [ocupado, setOcupado] = useState(false), [error, setError] = useState('')
  const enviar = async () => {
    const m = texto.trim(); if (!m || ocupado) return
    setOcupado(true); setError('')
    try { const r = await invocarConSesion('luna-laboratorio', { accion: 'conversar', conversacion: id, texto: m }); setHilo((h) => [...h, { m, r }]); setTexto('') }
    catch (e) { setError(e.message) } finally { setOcupado(false) }
  }
  return <div>
    <p className="text-xs text-slate-500">Conversación {id}. Escribe como si fueras el cliente. Usa el inventario real de Morla en solo lectura; no se envía nada a nadie. Cada mensaje gasta del presupuesto.</p>
    {hilo.map(({ m, r }, i) => <div key={i} className="my-2 rounded border p-2 text-xs">
      <p><b>Cliente:</b> {m}</p><p className="whitespace-pre-wrap"><b>Luna:</b> {r.texto || <i>(no responde: {r.resumen_interno})</i>}</p>
      <details><summary className="cursor-pointer text-indigo-700">Bitácora</summary>
        <p>Decisión: {r.accion} · intención: {r.intencion || '—'} · moto: {r.moto || '—'} · {usd(r.costo_usd)}</p>
        <p>Herramientas: {(r.herramientas || []).map((h) => `${h.nombre} (${h.estado})`).join(', ') || '—'}</p>
        {(r.lineas || []).map((l, k) => <p key={k}>{l.pieza}: {l.codigo || '—'} · {l.estado} · {l.precio == null ? '—' : 'RD$' + l.precio}</p>)}
        <p>Supervisor: {r.supervisor?.autorizada === false ? 'bloqueó' : 'autorizó'}{(r.borradores || []).length > 1 ? ' tras corregir' : ''}</p></details>
    </div>)}
    {error && <p className="text-xs text-red-700">{error}</p>}
    <div className="mt-2 flex gap-2"><input value={texto} maxLength={1000} onChange={(e) => setTexto(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && enviar()} placeholder="Mensaje del cliente simulado" className="flex-1 rounded border px-2 py-1 text-sm" />
      <Boton onClick={enviar} disabled={ocupado || !texto.trim()}>{ocupado ? 'Pensando…' : 'Probar'}</Boton>
      <Boton onClick={() => { setHilo([]); setId(nuevaConversacion()) }}>Nueva</Boton></div>
  </div>
}

export default function LaboratorioLuna() {
  const [tab, setTab] = useState('Resumen'), [d, setD] = useState(null), [error, setError] = useState(''), [sel, setSel] = useState(null), [det, setDet] = useState(null), [apr, setApr] = useState(null), [ocupado, setOcupado] = useState(false)
  const cargar = useCallback(async () => { try { setD(await panel('estado')); setError('') } catch (e) { setError(e.message) } }, [])
  useEffect(() => { cargar() }, [cargar])
  // Un PENDIENTE detrás de uno detenido no está en marcha: espera a que alguien reanude o cancele.
  const lista = d?.examenes || []
  const activo = lista.some((e) => EN_MARCHA.includes(e.estado)) || (lista.some((e) => e.estado === 'PENDIENTE') && !lista.some((e) => DETENIDOS.includes(e.estado)))
  const elegido = lista.find((e) => e.id === sel), avance = elegido ? `${elegido.estado}-${elegido.hechas}` : ''
  useEffect(() => { if (!activo) return undefined; const t = setInterval(cargar, 10000); return () => clearInterval(t) }, [activo, cargar]) // solo refresca mientras algo corre
  useEffect(() => { setDet(null) }, [sel])
  useEffect(() => { // se vuelve a pedir al cambiar de examen o cuando ese examen avanza
    if (!sel) return undefined
    let vivo = true
    panel('detalle', { examen: sel }).then((x) => vivo && setDet(x)).catch((e) => vivo && setError(e.message))
    return () => { vivo = false }
  }, [sel, avance])
  useEffect(() => { if (tab === 'Oportunidades de aprendizaje') panel('aprendizaje').then(setApr).catch((e) => setError(e.message)) }, [tab])
  const hacer = async (accion, p, confirmar) => {
    if (ocupado || (confirmar && !window.confirm(confirmar))) return
    setOcupado(true)
    try { await panel(accion, p); await cargar() } catch (e) { setError(e.message) } finally { setOcupado(false) }
  }
  const nuevo = (tipos, texto) => hacer('nuevo', { cadena: tipos.map((tipo) => ({ tipo, claves: UNIDADES_LAB[tipo] })) }, texto)
  const exportar = async () => { // siempre lo último, no lo que estaba en pantalla
    let x; try { x = await panel('detalle', { examen: sel }) } catch (e) { setError(e.message); return }
    setDet(x); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(x, null, 1)], { type: 'application/json' })); a.download = `laboratorio-${x.examen.codigo}.json`; a.click(); URL.revokeObjectURL(a.href) }
  const pr = d?.presupuesto || {}, unidades = det?.unidades || []
  const turnos = unidades.flatMap((u) => (u.resultado?.turnos || []).map((t) => ({ ...t, conv: u.clave, contacto: u.contacto })))
  const elegir = <select value={sel || ''} onChange={(e) => setSel(e.target.value || null)} className="mb-2 rounded border px-2 py-1 text-xs"><option value="">Elige un examen…</option>
    {(d?.examenes || []).map((e) => <option key={e.id} value={e.id}>{e.codigo} · {TIPO[e.tipo]} · {e.estado}</option>)}</select>

  return <div className="rounded-lg border border-indigo-200 bg-white p-3">
    <h2 className="font-bold text-indigo-900">Laboratorio de Luna</h2>
    <p className="my-2 rounded bg-amber-100 px-3 py-2 text-center text-xs font-bold text-amber-900">LABORATORIO PRIVADO — SIMULACIÓN<br />SIN CONTACTO CON CLIENTES</p>
    <div className="mb-2 flex flex-wrap gap-1">{PESTANAS.map((t) => <button type="button" key={t} onClick={() => setTab(t)} className={'rounded px-2 py-1 text-xs ' + (tab === t ? 'bg-indigo-700 text-white' : 'bg-slate-100 text-slate-700')}>{t}</button>)}</div>
    {error && <p className="my-1 rounded bg-red-50 p-2 text-xs text-red-700">{error}</p>}

    {tab === 'Resumen' && (d ? <div className="text-xs">
      <p>Presupuesto: <b>{usd(pr.gastado)}</b> de {usd(pr.limite)} (reservado {usd(pr.reservado)}) · {pr.llamadas || 0} llamadas pagadas</p>
      <div className="my-1 h-2 rounded bg-slate-200"><div className="h-2 rounded bg-indigo-600" style={{ width: `${Math.min(100, (100 * (pr.gastado || 0)) / (pr.limite || 1))}%` }} /></div>
      <p>{activo ? 'Hay un examen en marcha en el servidor. Puedes cerrar esta pantalla.' : 'No hay exámenes en marcha.'}</p></div> : <Vacio>Cargando…</Vacio>)}

    {tab === 'Conversación privada' && <Conversacion />}

    {tab === 'Exámenes' && <div>
      <div className="mb-2 flex flex-wrap gap-2">
        <Boton disabled={ocupado || activo} onClick={() => nuevo(['verificacion', 'piloto', 'examen100', 'envio830', 'morla', 'memoria'], '¿Correr la evaluación completa? Usa GPT-6 Luna real y gasta del presupuesto autorizado.')}>Nuevo examen completo</Boton>
        <Boton disabled={ocupado || activo} onClick={() => nuevo(['verificacion', 'piloto'], '¿Correr el piloto de 5 conversaciones? Gasta del presupuesto autorizado.')}>Ejecutar piloto</Boton>
        <Boton disabled={ocupado || activo} onClick={() => nuevo(['examen100'], '¿Correr las 100 conversaciones? Exige un piloto aprobado con este mismo código.')}>Ejecutar 100 conversaciones</Boton>
        <Boton onClick={cargar}>Actualizar</Boton>
      </div>
      {(d?.examenes || []).map((e) => <div key={e.id} className="border-t py-2 text-xs">
        <p><b>{e.codigo}</b> · {TIPO[e.tipo]} <span className={'rounded px-1.5 py-0.5 ' + (COLOR[e.estado] || 'bg-blue-100 text-blue-800')}>{e.estado}</span> · {e.hechas}/{e.total} · {usd(e.costo)}</p>
        {!!Object.keys(e.veredictos || {}).length && <p>{Object.entries(e.veredictos).map(([k, n]) => `${k} ${n}`).join(' · ')}</p>}
        {e.motivo && <p className="text-red-700">{e.motivo}</p>}
        <div className="mt-1 flex flex-wrap gap-1">
          {ACTIVOS.includes(e.estado) && <Boton disabled={ocupado} onClick={() => hacer('pausar', { examen: e.id })}>Pausar</Boton>}
          {DETENIDOS.includes(e.estado) && <Boton disabled={ocupado} onClick={() => hacer('reanudar', { examen: e.id }, '¿Reanudar? Sigue gastando del presupuesto autorizado.')}>Reanudar</Boton>}
          {!['COMPLETADO', 'CANCELADO'].includes(e.estado) && <Boton disabled={ocupado} className="border-red-300 text-red-700" onClick={() => hacer('cancelar', { examen: e.id }, '¿Cancelar este examen? No se puede reanudar.')}>Cancelar</Boton>}
          <Boton onClick={() => { setSel(e.id); setTab('Resultados') }}>Ver resultados</Boton></div>
      </div>)}
      {d && !d.examenes?.length && <Vacio>Todavía no se ha corrido ningún examen.</Vacio>}
    </div>}

    {['Resultados', 'Derivaciones', 'Errores comerciales', 'Memoria', 'Consumo y costos'].includes(tab) && elegir}
    {sel && !det && !error && ['Resultados', 'Derivaciones', 'Errores comerciales', 'Memoria', 'Consumo y costos'].includes(tab) && <Vacio>Cargando…</Vacio>}
    {tab === 'Resultados' && det && <div><Boton onClick={exportar}>Exportar</Boton>
      {unidades.map((u) => <details key={u.clave} className="border-t py-1 text-xs"><summary className="cursor-pointer">{u.contacto} · caso {u.clave} · <b>{u.veredicto || u.estado}</b>{u.critica ? ' · CRÍTICO' : ''}{u.error ? ` · ${u.error}` : ''}</summary>
        {(u.resultado?.turnos || []).map((t, i) => <Turno key={i} t={t} />)}
        {(u.resultado?.salidas || []).map((t, i) => <Turno key={i} t={t} />)}
        {(u.resultado?.comprobaciones || []).map((c, i) => <p key={i} className={c.resultado === 'PASS' ? 'text-green-700' : 'text-red-700'}>{c.resultado === 'PASS' ? '✓' : '✗'} {c.nombre} {c.detalle}</p>)}</details>)}</div>}
    {tab === 'Memoria' && det && (det.examen.tipo === 'memoria' ? <div className="text-xs">{(det.examen.resumen?.comprobaciones || []).map((c, i) => <p key={i} className={c.resultado === 'PASS' ? 'text-green-700' : 'text-red-700'}>{c.resultado === 'PASS' ? '✓' : '✗'} {c.nombre}</p>)}</div> : <Vacio>Elige un examen de memoria.</Vacio>)}
    {tab === 'Derivaciones' && det && (() => { const x = turnos.filter((t) => t.accion === 'derivar'); return x.length ? x.map((t, i) => <div key={i} className="border-t py-1 text-xs"><p><b>{t.contacto}</b> · {t.mensaje}</p><p className="text-slate-600">{t.motivo || t.resumen || '—'}</p></div>) : <Vacio>Sin derivaciones.</Vacio> })()}
    {tab === 'Errores comerciales' && det && (() => { const x = turnos.filter((t) => t.fallas?.length || (t.borradores || []).some((b) => b.autorizada === false)); return x.length ? x.map((t, i) => <div key={i}><p className="mt-2 text-xs font-bold">{t.contacto}</p><Turno t={t} /></div>) : <Vacio>Sin errores en este examen.</Vacio> })()}
    {tab === 'Consumo y costos' && det && <div className="text-xs"><p>Costo del examen: <b>{usd((d?.examenes || []).find((e) => e.id === sel)?.costo)}</b></p>
      {[...unidades].sort((a, b) => (b.resultado?.costo_oficial_usd || 0) - (a.resultado?.costo_oficial_usd || 0)).slice(0, 20).map((u) => <p key={u.clave}>{u.contacto}: {usd(u.resultado?.costo_oficial_usd ?? u.resultado?.uso?.costo_oficial_usd)} · {u.resultado?.llamadas ?? u.resultado?.uso?.llamadas ?? 0} llamadas</p>)}</div>}
    {tab === 'Oportunidades de aprendizaje' && (apr ? (apr.length ? apr.map((a) => <p key={a.id} className="border-t py-1 text-xs"><b>{a.tipo}</b> · {a.pregunta || a.correccion || '—'} · <i>{a.estado}</i></p>) : <Vacio>Nada pendiente de revisar.</Vacio>) : <Vacio>Cargando…</Vacio>)}
  </div>
}
