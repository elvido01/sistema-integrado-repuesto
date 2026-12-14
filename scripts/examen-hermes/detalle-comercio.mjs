import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {comercio} from './comercio.mjs'
import {controles} from './controles.mjs'
const dir='node_modules/bench/'
const id=createHash('sha256').update(readFileSync(dir+'clave')).digest('hex').slice(0,16)
const filas=readFileSync(dir+id+'-comercio.jsonl','utf8').trim().split('\n').map(s=>JSON.parse(s))
if(filas.length!==2*comercio.length)throw Error('Faltan pares')
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const salida=comercio.map(({objetivo,piezas,p:pregunta},i)=>{
 const par=[0,1].map(b=>filas.find(x=>x.b===b&&x.i===200+controles.length+i))
 const [p]=piezas
 console.log(i+1,objetivo,...par.map(x=>x.dec.enviar?'aprobada':'retenida'))
 return `<section><h2>${i+1} · ${esc(objetivo)}</h2><p>${esc(pregunta)}</p><p>${piezas.length>1?esc(piezas.map(x=>x.descripcion+' · RD$ '+x.precio).join(' / '))+' · Ambas disponibles':`Precio ${p.precio?'RD$ '+p.precio:'sin confirmar'} · Existencia local ${p.existencia??'desconocida'} · Suplidor ${p.suplidor_confirmado?'con respaldo':'sin confirmar'}`}</p>
 <div>${par.map((x,j)=>`<article><strong>${j?'GPT-6 Luna':'GPT-4o mini'} · ${x.dec.enviar?'Aprobada':'Derivada'}</strong><p>${esc(x.respuesta)}</p><small>${esc(x.dec.motivo||'')}</small></article>`).join('')}</div></section>`
}).join('')
writeFileSync(process.argv[2]||dir+'comercio.html',`<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Hermes · Validación comercial</title><style>body{font:16px/1.5 system-ui;background:#eef3f8;color:#173150;margin:3% auto;max-width:1050px;padding:2%}section{background:white;padding:20px;margin:14px 0;border-radius:14px}div{display:grid;grid-template-columns:1fr 1fr;gap:24px}strong{color:#03665f}small{color:#566782}h2{font-size:19px}@media(max-width:620px){div{grid-template-columns:1fr}}</style><h1>Hermes · Validación comercial 2.3.1</h1><p>12 escenarios simulados. Los diez primeros conservan las condiciones originales. Los borradores retenidos se muestran para diagnóstico. Ningún mensaje fue enviado.</p><main>${salida}</main></html>`)
