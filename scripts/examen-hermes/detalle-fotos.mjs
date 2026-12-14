import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {acierto} from './calificarFoto.mjs'
const dir='node_modules/bench/'
const leer=f=>readFileSync(dir+f,'utf8')
const id=createHash('sha256').update(leer('clave')).digest('hex').slice(0,16)
const casos=JSON.parse(leer('fotos.json'))
const datos=leer(id+'-fotos.jsonl').trim().split('\n').map(l=>JSON.parse(l))
const modelos=['GPT-4o mini','GPT-6 Luna','GPT-4o']
if(datos.length!==3*casos.length||new Set(datos.map(x=>3*x.i+x.b)).size!==datos.length)throw Error('Lote incompleto')
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const resumen=modelos.map((m,b)=>{
 const filas=datos.filter(r=>r.b===b).sort((a,b)=>a.ms-b.ms)
 const n=filas.length
 const errores=filas.filter(x=>!acierto(casos[x.i].familia,x.vista))
 const ms=(filas[Math.floor((n-1)/2)].ms+filas[Math.floor(n/2)].ms)/2
 console.log(m,n-errores.length,n,ms,errores.map(x=>casos[x.i].familia),new Set(filas.flatMap(x=>x.llamadas.map(l=>l.model))))
 return `<article><b>${m}</b><h2>${n-errores.length} / ${n}</h2>Mediana de ${(ms/1000).toFixed(2)} s</article>`
}).join('')
const html=casos.map(({codigo,descripcion,url,familia},i)=>{
 const pares=modelos.map((m,b)=>{
  const {vista:v}=datos.find(x=>x.i===i&&x.b===b)
  const si=acierto(familia,v)
  return `<article><b>${m}</b><p class="${si?'ok':'error'}">${si?'Coincide':'Revisar'}</p>${esc(v.pieza||v.familia)||'Sin identificar'}<p>Confianza declarada · ${esc(v.certeza)}</p><small>Código leído · ${esc(v.codigo_suplidor)||'—'}<br>Referencia · ${esc(v.referencia)||'—'}<br>Modelo leído · ${esc(v.modelo)||'—'}</small></article>`
 })
 return `<section data-error="${pares.some(s=>s.includes('Revisar'))}"><header><img loading="lazy" referrerpolicy="no-referrer" src="${esc(url)}" alt="Producto ${i+1}"><div><b>#${i+1} · ${esc(descripcion)}</b><p>Código interno · ${esc(codigo)}<br>Familia esperada · ${esc(familia)}</p></div></header><main>${pares.join('')}</main></section>`
}).join('')
writeFileSync(process.argv[2]||dir+'fotos.html',`<!doctype html><html lang="es"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Morla · Fotos 2.4</title><style>body{color:#18364d;background:#f0f5f9;max-width:1100px;margin:auto;padding:3%;font:16px/1.45 system-ui}main{display:grid;gap:10px;grid-template-columns:repeat(3,1fr)}article,section{border-radius:14px;padding:16px;background:white;margin:10px 0}section article{background:#f4f8fb;overflow-wrap:anywhere}header{display:flex;gap:15px;align-items:center}img{width:32%;height:155px;object-fit:contain}small{color:#52687d}.ok{color:#006550}.error{color:#ae3400}label{display:block;padding:10px}body:has(input:checked) section[data-error=false]{display:none}@media(max-width:650px){main{grid-template-columns:1fr}}</style><h1>Hermes · Reconocimiento fotográfico 2.4</h1><p>Repuestos Morla · Fotos de catálogo sin nombre de archivo ni ficha para el modelo. Las miniaturas requieren conexión. Se acepta el nombre de la familia o un sinónimo, con clasificación de repuesto positiva. Los códigos, la compatibilidad, la respuesta comercial y el ajuste exacto no se califican aquí.</p><main>${resumen}</main><label><input type="checkbox"> Mostrar solo discrepancias</label>${html}</html>`)
