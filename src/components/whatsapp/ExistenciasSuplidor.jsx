import React,{useState} from 'react'
import {supabase} from '@/lib/customSupabaseClient'
import {encabezadoExistencias,leerExistencias} from '@/lib/existenciasSuplidor.mjs'

export function ExistenciasSuplidor({tenantId}){
  const [lista,setLista]=useState([]), [local,setLocal]=useState('')
  // descripciones: código MotoFlow → descripción. Excel le quita los ceros a
  // la izquierda (001 → 1); con la descripción al lado se ve si un código
  // apunta a otra pieza antes de confirmar.
  const [descripciones,setDescripciones]=useState({})
  const [previa,setPrevia]=useState(null), [aviso,setAviso]=useState(''), [ocupado,setOcupado]=useState(false)
  const cargar=async e=>{
    if(!e.currentTarget.open||lista.length)return
    const {data,error}=await supabase.from('suplidores_locales').select('id,nombre').eq('tenant_id',tenantId).eq('activo',true).order('nombre')
    if(error||!data?.length)setAviso(error?.message||'No hay suplidores locales activos.')
    else{setLista(data);setAviso('')}
  }
  const procesar=async(guardar,archivo)=>{
    if(ocupado||!local||(!guardar&&!archivo))return
    setOcupado(true);setAviso('')
    try{
      if(archivo?.size>512000)throw Error('Archivo demasiado grande. Máximo 500 KB.')
      const filas=guardar?previa:leerExistencias(await archivo.text())
      const {data,error}=await supabase.rpc('crm_importar_existencias_suplidor',{p_empresa:tenantId,p_local:local,p_filas:filas,p_guardar:guardar})
      if(error)throw error
      if(!guardar){
        const {data:prods,error:eProd}=await supabase.from('productos').select('codigo,descripcion').eq('tenant_id',tenantId).eq('activo',true).in('codigo',filas.map(r=>r.codigo))
        if(eProd)throw eProd
        setDescripciones(Object.fromEntries((prods||[]).map(p=>[p.codigo,p.descripcion])))
      }
      setPrevia(guardar?null:filas)
      setAviso(guardar?'Existencias actualizadas para '+data+' productos.':data+' filas verificadas. Mira que cada descripción sea la pieza correcta (Excel quita los ceros a la izquierda) antes de guardar.')
    }catch(e){if(!guardar)setPrevia(null);setAviso(e.message)}finally{setOcupado(false)}
  }
  return <details onToggle={cargar} className="rounded-xl border bg-white p-4 text-sm space-y-3">
    <summary className="cursor-pointer font-semibold">Existencias de suplidores locales</summary>
    <p>Usa un CSV separado por punto y coma con los códigos como texto. La cantidad cero indica agotado. Solo se actualizan las filas incluidas. Las confirmaciones vencen a las 24 horas.</p>
    <p>Fecha con zona horaria, por ejemplo <code>2026-12-14T10:00:00-04:00</code>. Usa la fecha real del reporte.</p>
    <a className="text-blue-700 underline" download="existencias-suplidor.csv" href={'data:text/csv;charset=utf-8,'+encodeURIComponent(encabezadoExistencias+'\r\n')}>Descargar plantilla</a>
    <div className="flex gap-3 flex-wrap">
      <select aria-label="Suplidor local" disabled={ocupado} className="rounded border p-2" value={local} onChange={e=>{setLocal(e.target.value);setPrevia(null);setAviso('')}}>
        <option value="">Seleccionar suplidor</option>
        {lista.map(s=><option key={s.id} value={s.id}>{s.nombre}</option>)}
      </select>
      <input type="file" aria-label="Revisar existencias CSV" accept=".csv" disabled={ocupado||!local} onChange={e=>{const f=e.target.files[0];e.target.value='';setPrevia(null);procesar(false,f)}}/>
    </div>
    <p role="status">{ocupado?'Procesando…':aviso}</p>
    {previa&&<><div className="max-h-56 overflow-auto"><table className="w-full text-left"><thead><tr><th>MotoFlow</th><th>Descripción</th><th>Suplidor</th><th>Cantidad</th><th>Confirmación</th></tr></thead><tbody>{previa.map(r=><tr key={r.codigo}><td>{r.codigo}</td><td>{descripciones[r.codigo]||'—'}</td><td>{r.externo}</td><td>{r.cantidad}</td><td>{new Date(r.fecha).toLocaleString('es-DO')}</td></tr>)}</tbody></table></div>
    <button type="button" disabled={ocupado} className="rounded bg-blue-600 text-white p-2" onClick={()=>procesar(true)}>Confirmar actualización de {previa.length} productos</button>
    <button type="button" className="ml-3" disabled={ocupado} onClick={()=>{setPrevia(null);setAviso('')}}>Cancelar</button></>}
  </details>
}
