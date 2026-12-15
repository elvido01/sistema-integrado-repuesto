import { validarPares } from "./validarPares.mjs"
import {esDinamico,piezasDe,revisarIdentificacion} from './evidencia.mjs'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
const dir='node_modules/bench/'
const read=f=>readFileSync(dir+f,'utf8')
const casos=JSON.parse(read('casos.json'))
const id=createHash('sha256').update(read('clave')).digest('hex').slice(0,16)
import {revisarLote} from './revisar.mjs'
const originales=read(id+'.jsonl').trim().split('\n').map(x=>JSON.parse(x))
const dinamico=esDinamico(originales,process.argv.includes('--revision'))
const variantes=process.argv.includes('--variantes')
const datos=process.argv.includes('--revision')?revisarLote(originales,casos):variantes||process.argv.includes('--identificacion')?revisarIdentificacion(originales,casos,variantes):originales
validarPares(datos,200,['gpt-4o-mini','gpt-6-luna'])
for(const b of [0,1]){
 const modelo=b?'gpt-6-luna':'gpt-4o-mini'
 const grupo=datos.filter(x=>x.b===b).sort((a,b)=>a.ms-b.ms)
 const llamadas=grupo.flatMap(x=>x.llamadas)
 if(grupo.length!==200||llamadas.some(x=>!x.model.startsWith(modelo)))throw Error('Modelo inesperado')
 const suma=k=>llamadas.reduce((a,x)=>a+x[k],0)
 const entrada=suma('in'),cache=suma('cache'),salida=suma('out')
 const usd=((entrada-cache)*(b?.1:.15)+cache*(b?.01:.075)+salida*(b?.5:.6))/1e6
 const respuestas=grupo.filter(x=>x.dec.enviar)
 const silencio=grupo.filter(x=>x.dec.intencion==='silencio').length
 const precios=x=>[...x.respuesta.matchAll(/(?:RD\s*)?\$\s*([\d,]+(?:\.\d+)?)/gi)].map(m=>Number(m[1].replaceAll(',','')))
 const cotiza=respuestas.filter(x=>precios(x).length)
 // Coincidencia numérica con la muestra. La compatibilidad requiere revisión aparte.
 const revisar=cotiza.filter(x=>precios(x).some(n=>!x.busco||!piezasDe(x,casos).some(y=>Math.round(y.precio)===n))).map(x=>x.i+1)
 console.log({modelo,retenidas:grupo.filter(x=>x.retenida).length,llamadas:llamadas.length,entrada,cache,salida,usd,mediana:(grupo[99].ms+grupo[100].ms)/2,p95:grupo[189].ms,
 aprobadas:respuestas.length,silencio,derivadas:200-respuestas.length-silencio,cotiza:cotiza.length,revisar,
 dinamico,conCandidatos:grupo.filter(x=>piezasDe(x,casos).length).length,
 sinCandidatos:respuestas.filter(x=>!piezasDe(x,casos).length).length,
 completas:respuestas.filter(x=>!casos[x.i].d).length,
 preguntas:respuestas.filter(x=>x.respuesta.includes('?')).length})
}
