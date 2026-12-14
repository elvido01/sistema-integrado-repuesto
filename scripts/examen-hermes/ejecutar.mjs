import {readFileSync,appendFileSync,existsSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {setTimeout as esperar} from 'node:timers/promises'
import {controles} from './controles.mjs'
import {comercio} from './comercio.mjs'
const comercial=process.argv.includes('--comercio')
const memoria=process.argv.includes('--memoria')
const visual=process.argv.includes('--fotos')
process.loadEnvFile('.env.production')
const dir='node_modules/bench/',url=process.env.VITE_SUPABASE_URL
if(url!=='https://zdvxowpuklbypweyqqki.supabase.co') throw Error('Proyecto incorrecto')
const clave=readFileSync(dir+'clave','utf8'),key=process.env.VITE_SUPABASE_ANON_KEY
const file=dir+createHash('sha256').update(clave).digest('hex').slice(0,16)+(visual?'-fotos':comercial?'-comercio':memoria?'-memoria-v3':'')+'.jsonl'
const id=({i,b})=>(visual?3:2)*i+b
const list=existsSync(file)?readFileSync(file,'utf8').trim().split('\n').map(s=>JSON.parse(s)):[]
const done=new Set(list.map(id))
const queue=visual?Array.from({length:3*(process.argv.includes('--piloto')?1:JSON.parse(readFileSync(dir+'fotos.json','utf8')).length)},(_,j)=>({i:Math.floor(j/3),b:j%3,visual:true})).filter(x=>!done.has(id(x))):Array.from({length:process.argv.includes('--piloto')?2:comercial?2*comercio.length:memoria?2*controles.length:400},(_,j)=>({i:(comercial?200+controles.length:memoria?200:0)+(j>>1),b:(j%2)^((j>>1)%2)})).filter(x=>!done.has(id(x)))
let fallos=0
async function worker(){
 while(queue.length&&fallos<8){
  const x=queue.shift()
  try{
   const t=Date.now()
   const r=await fetch(url+'/functions/v1/examen-hermes-morla-temporal',{method:'POST',headers:{Authorization:'Bearer '+key,apikey:key,'x-examen':clave,'Content-Type':'application/json'},body:JSON.stringify(x),signal:AbortSignal.timeout(90000)})
   const y=await r.json().catch(()=>({}))
   if(!r.ok||!y.llamadas?.length)throw Error(r.status+' '+(y.error||y.message||'sin resultado'))
   appendFileSync(file,JSON.stringify({...x,...y,ms:Date.now()-t})+'\n')
   done.add(id(x))
   if(done.size%20===0||done.size<=3)console.log(done.size,y.llamadas.map(l=>l.model),visual?y.vista.familia:y.dec.intencion)
  }catch(e){console.log(x.i,x.b,e.message);fallos++;await esperar(2000)}
 }
}
await Promise.all(Array.from({length:6},worker))
console.log('Completados',done.size,'fallos',fallos)
if(fallos)process.exitCode=1
