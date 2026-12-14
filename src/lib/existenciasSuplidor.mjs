export const encabezadoExistencias='codigo_motoflow;codigo_suplidor;existencia;confirmado_en'
export function leerExistencias(texto,ahora=Date.now()){
  const [cabecera,...filas]=texto.trim().split(/\r?\n/)
  if(cabecera!==encabezadoExistencias)throw Error('Usa los encabezados de la plantilla y separa con punto y coma.')
  if(!filas.length||filas.length>500)throw Error('Se requieren entre 1 y 500 productos.')
  const internos=new Set(), externos=new Set()
  return filas.map((linea,i)=>{
    const campos=linea.split(';').map(s=>s.trim())
    const [codigo,externo,n,fecha]=campos
    const error=motivo=>{throw Error('Línea '+(i+2)+' · '+motivo)}
    if(campos.length!==4||!codigo||!externo||!/^(\d{1,9})$/.test(n))error('Verifica códigos y cantidad entera no negativa.')
    if(internos.has(codigo)||externos.has(externo.toUpperCase()))error('Código repetido.')
    internos.add(codigo);externos.add(externo.toUpperCase())
    const tiempo=Date.parse(fecha)
    if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?(Z|[+-]\d\d:\d\d)$/.test(fecha)||!Number.isFinite(tiempo)||tiempo>ahora||ahora-tiempo>86400000)error('Se requiere una confirmación de las últimas 24 horas con zona horaria.')
    return {codigo,externo,cantidad:Number(n),fecha:new Date(tiempo).toISOString()}
  })
}
