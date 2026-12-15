// Genera un informe privado, sin dependencias de red.
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
const read=f=>readFileSync('node_modules/bench/'+f,'utf8')
const id=createHash('sha256').update(read('clave')).digest('hex').slice(0,16)
import {revisarLote} from './revisar.mjs'
import {validarPares} from './validarPares.mjs'
const originales=read(id+'.jsonl').trim().split('\n').map(x=>JSON.parse(x))
const casos=JSON.parse(read('casos.json'))
import {esDinamico,piezasDe,revisarIdentificacion} from './evidencia.mjs'
const dinamico=esDinamico(originales,process.argv.includes('--revision'))
const lista=ps=>ps.map(p=>esc(p.descripcion)+' · RD$ '+esc(p.precio)+' · '+(p.existencia==null?'Sin verificar':p.existencia?'Disponible':'Agotado')).join('<br>')
const evidencia=x=>(x.evidencia||[]).map(h=>'<details><summary>'+esc(h.texto||'Búsqueda')+(h.alternativa?' → '+esc(h.alternativa):'')+' · '+h.piezas.length+' candidatos</summary>'+lista(h.piezas)+'</details>').join('')
const variantes=process.argv.includes('--variantes')
const datos=process.argv.includes('--revision')?revisarLote(originales,casos):variantes||process.argv.includes('--identificacion')?revisarIdentificacion(originales,casos,variantes):originales
if(casos.length!==200)throw Error('Muestra incorrecta')
validarPares(datos,200,['gpt-4o-mini','gpt-6-luna'])
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const votos=['Mini','Luna'].map((_,b)=>datos.filter(x=>x.b===b&&x.dec.enviar).length)
const ficha=x=>`<article><b class="${x.dec.enviar?'ok':''}">${x.dec.enviar?'Aprobada':x.dec.intencion==='silencio'?'Silencio':'Derivada'}</b> · ${(x.ms/1000).toFixed(1)} s<p>${esc(x.respuesta)}</p><small>${esc(x.dec.motivo||'')}</small>${evidencia(x)}</article>`
const html=`<!doctype html><html lang="es"><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Hermes · Comparación Morla</title>
<style>body{font:16px/1.45 system-ui;background:#f2f6fa;color:#17243c;margin:auto;padding:3%;max-width:1120px}
h1{letter-spacing:-1px}header{position:sticky;top:0;background:#17243c;color:white;padding:12px;border-radius:10px}
input,select{padding:8px;max-width:90%;font:inherit;border:0;border-radius:5px;margin:4px}
section{background:white;margin:16px 0;padding:16px;border-radius:10px}div{display:grid;grid-template-columns:1fr 1fr;gap:16px}
article{min-width:0;overflow-wrap:anywhere}small{color:#566782}p{white-space:pre-line}.ok{color:#03735c}summary{cursor:pointer;color:#285492;margin:8px 0}b{color:#935422}</style>
<h1>Hermes · Repuestos Morla</h1>
${variantes?'<p>Etapa 2.6.3 · Revisión local posterior de identificación, posición y colores sobre las respuestas originales.</p>':''}
${process.argv.includes('--identificacion')?'<p>Etapa 2.6.2 · Revisión local posterior para distinguir la caja de cloche de su reparación y detectar cotizaciones sin pieza identificada. Las respuestas originales se conservan.</p>':''}
${process.argv.includes('--revision')?'<p>Etapa 2.1 · Incluye revisión local posterior de afirmaciones sin respaldo. Los candidatos mostrados son los originales antes del filtro. La revisión utiliza la pregunta y desconoce los términos intermedios que eligió cada modelo.</p>':''}
<p>200 consultas de texto anonimizadas. Prueba aislada, sin envíos. Una aprobación indica que el supervisor permitiría responder. La precisión de la pieza requiere revisión. Las palabras fuera de la lista permitida se omitieron. ${dinamico?'Cada modelo buscó en una copia del catálogo. Abre las búsquedas para revisar qué productos recibió.':'Cada consulta tuvo hasta tres candidatos fijos, sin acceso al catálogo completo.'}</p>
<header><input id="q" placeholder="Buscar pieza o respuesta" aria-label="Buscar"><select id="f" aria-label="Filtrar"><option value="">Todos</option><option value="dif">Decisión diferente</option><option value="cat">Con candidatos</option><option value="igual">Sin palabras omitidas</option><option value="aclara">Aclaraciones de la etapa 2.6</option></select> <span id="n">200</span>
<div><strong>GPT-4o mini · ${votos[0]} aprobadas</strong><strong>GPT-6 Luna · ${votos[1]} aprobadas</strong></div></header>
${casos.map(({p,d,piezas},i)=>{
 const [a,b]=[0,1].map(b=>datos.find(x=>x.i===i&&x.b===b))
 return `<section data-f="${[a,b].some(x=>x.dec.enviar && x.dec.motivo==='Aclaración de pieza sin oferta comercial')?'aclara':''} ${a.dec.enviar!==b.dec.enviar||((a.dec.intencion==='silencio')!==(b.dec.intencion==='silencio'))?'dif':''} ${[a,b].some(x=>piezasDe(x,casos).length)?'cat':''} ${d===0?'igual':''}"><strong>#${i+1} · ${esc(p)}</strong> <small>· ${d} término(s) omitido(s)</small>
${dinamico?'':'<details><summary>'+piezas.length+' candidatos</summary>'+lista(piezas)+'</details>'}
 <div>${ficha(a)}${ficha(b)}</div></section>`
}).join('')}
<script>const q=document.querySelector('#q'),f=document.querySelector('#f');q.oninput=f.onchange=()=>{let n=0;for(const s of document.querySelectorAll('section')){s.hidden=!s.dataset.f.includes(f.value)||!s.textContent.toLowerCase().includes(q.value.toLowerCase());if(!s.hidden)n++}document.querySelector('#n').textContent=n}</script></html>`
writeFileSync(process.argv.slice(2).find(s=>!s.startsWith('--'))||'node_modules/bench/informe.html',html)
