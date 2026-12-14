// Fragmento empaquetado por preparar.mjs con el redactor y el supervisor de Hermes.
// Solo se acepta un índice de la muestra cerrada y uno de los dos modelos.
Deno.serve(async req=>{
 const secreto=req.headers.get('x-examen')||''
 const firma=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(secreto))),n=>n.toString(16).padStart(2,'0')).join('')
 if(req.method!=='POST'||firma!==huella||Date.now()>caduca) return new Response(null,{status:403})
 const {i,b}=await req.json()
 if(!Number.isInteger(i)||!lote[i]||![0,1].includes(b))return new Response(null,{status:400})
 try{return Response.json(await evaluar(lote[i],b))}
 catch(e){return Response.json({error:String(e.message).slice(0,110)},{status:502})}
})
async function evaluar({p,piezas,lineas=[],encargos=[]},b){
 const modelos=modelosCRM(b?'prueba':'anterior',true)
 const llamadas=[]
 async function fetchOpenAI(ruta,_,init){
   const r=await pedir(ruta,'examen-hermes',init)
   if(!r.ok) throw Error('HTTP '+r.status)
   const {model,usage}=await r.clone().json()
   if(!model?.startsWith(modelos.texto)) throw Error('Modelo distinto')
   llamadas.push({model,in:usage.prompt_tokens,out:usage.completion_tokens,cache:usage.prompt_tokens_details?.cached_tokens||0})
   return r
 }
 async function mcp(_,__,metodo,args){
   if(metodo==='tools/list')return {tools:TOOLS.filter(t=>t.name==='buscar_piezas')}
   const datos=piezas.length?{piezas}:{error:'Sin datos verificables en esta muestra. No equivale a agotado.'}
   return {content:[{type:'text',text:JSON.stringify(datos)}]}
 }
 const memoria=memoriaHermes({lineas:lineas.map(l=>({...l,cuando:new Date(Date.now()-l.dias*86400000).toISOString()}))},p)
 const ctx={pregunta:p,canal:'WhatsApp',empresa:'Repuestos Morla',historial:[],ejemplos:[],promociones:[],fotos:[],ultimo_nuestro:'',mensajes_cliente:[p],memoria,encargos}
 const {texto,usadas}=await redactar(modelos,ctx,Deno.env.get('OPENAI_API_KEY'),'','')
 const respuesta=limpiarRespuesta(sinCentavos(texto))
 if(!respuesta)throw Error('Sin texto')
 const dec=respuesta==='NO_RESPONDER'?{enviar:false,intencion:'silencio'}:await decidir(modelos,{pregunta:p,borrador:respuesta,modo:'auto_limitado',tieneInfo:false,herramientas:usadas,huboFoto:false,memoria,encargos:encargos.map(e=>({pieza:e.producto_texto,cantidad:1}))})
 return {respuesta,dec,llamadas,busco:usadas.length>0}
