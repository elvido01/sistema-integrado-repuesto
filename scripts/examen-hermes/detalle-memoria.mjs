import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {controles} from './controles.mjs'
const dir='node_modules/bench/'
const id=createHash('sha256').update(readFileSync(dir+'clave')).digest('hex').slice(0,16)
const filas=readFileSync(dir+id+'-memoria-v3.jsonl','utf8').trim().split('\n').map(s=>JSON.parse(s))
if(filas.length!==2*controles.length)throw Error('Faltan pares')
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const salida=controles.map(({p,lineas,encargos,objetivo},i)=>{
 const par=[0,1].map(b=>filas.find(x=>x.b===b&&x.i===200+i))
 return `<section><h2>${i+1} · ${esc(p)}</h2>
 <p>${lineas.map(l=>esc(l.texto)+' (hace '+l.dias+' días)').join(' · ')||'Encargo abierto de '+esc(encargos[0].producto_texto)}</p>
 <p>Objetivo · ${esc(objetivo)}</p><div>${par.map((x,j)=>`<article><strong>${j?'GPT-6 Luna':'GPT-4o mini'} · ${x.dec.enviar?'Aprobada':'Derivada'}</strong><p>${esc(x.respuesta)}</p><small>${esc(x.dec.motivo||'')}</small></article>`).join('')}</div></section>`
}).join('')
writeFileSync(process.argv[2]||dir+'memoria.html',`<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Hermes · Memoria</title><style>body{font:16px/1.5 system-ui;background:#eef3f8;color:#173150;margin:3% auto;max-width:1050px;padding:2%}section{background:white;padding:20px;margin:14px 0;border-radius:14px}div{display:grid;grid-template-columns:1fr 1fr;gap:24px}strong{color:#03665f}small{color:#566782}h2{font-size:19px}@media(max-width:620px){div{grid-template-columns:1fr}}</style><h1>Hermes · Memoria 2.2</h1>12 situaciones simuladas con historial controlado. Se comparan los borradores y la decisión del supervisor en la ronda final. Ninguna respuesta se envió. Una aprobación no garantiza un acierto.<main>${salida}</main></html>`)
