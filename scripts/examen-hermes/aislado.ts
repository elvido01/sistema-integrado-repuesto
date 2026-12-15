// Fragmento empaquetado por preparar.mjs con el redactor y el supervisor de Hermes.
// Solo se acepta un índice de la muestra cerrada y uno de los dos modelos.
Deno.serve(async req=>{
 const secreto=req.headers.get('x-examen')||''
 const firma=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(secreto))),n=>n.toString(16).padStart(2,'0')).join('')
 if(req.method!=='POST'||firma!==huella||Date.now()>caduca) return new Response(null,{status:403})
 const {i,b,visual}=await req.json()
 if(visual===true){
   if(!Number.isInteger(i)||!fotosPrueba[i]||![0,1,2].includes(b))return new Response(null,{status:400})
   const modelo=['gpt-4o-mini','gpt-6-luna','gpt-4o'][b], llamadas=[]
   try {
     const vista=await reconocerFoto(modelo,[{url:await imagenCiega(fotosPrueba[i])}],'',async body=>{
       const r=await pedir('chat/completions','examen-foto',{method:'POST',headers:{Authorization:'Bearer '+Deno.env.get('OPENAI_API_KEY'),'Content-Type':'application/json'},body:JSON.stringify(body)})
       if(r.ok){
         const {model,usage}=await r.clone().json()
         if(model!==modelo&&!model.startsWith(modelo+'-20'))throw Error('Modelo distinto')
         llamadas.push({model,in:usage.prompt_tokens,out:usage.completion_tokens})
       }
       return r
     })
     return Response.json({vista,llamadas})
   }catch(e){return Response.json({error:String(e.message).slice(0,110)},{status:502})}
 }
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
   const datos=catalogo.length?{piezas:candidatos(args.arguments?.texto,catalogo,indice)}:
     piezas.length?{piezas}:{error:'Sin datos verificables en esta muestra. No equivale a agotado.'}
   return {content:[{type:'text',text:JSON.stringify(datos)}]}
 }
 const memoria=memoriaHermes({lineas:lineas.map(l=>({...l,cuando:new Date(Date.now()-l.dias*86400000).toISOString()}))},p)
 const ctx={pregunta:p,canal:'WhatsApp',empresa:'Repuestos Morla',historial:[],ejemplos:[],promociones:[],fotos:[],ultimo_nuestro:'',mensajes_cliente:[p],memoria,encargos}
 const {texto,usadas}=await redactar(modelos,ctx,Deno.env.get('OPENAI_API_KEY'),'','')
 const respuesta=limpiarRespuesta(sinCentavos(texto))
 if(!respuesta)throw Error('Sin texto')
 const dec=respuesta==='NO_RESPONDER'?{enviar:false,intencion:'silencio'}:await decidir(modelos,{pregunta:p,borrador:respuesta,modo:'auto_limitado',tieneInfo:false,herramientas:usadas,huboFoto:false,memoria,encargos:encargos.map(e=>({pieza:e.producto_texto,cantidad:1}))})
 const evidencia=catalogo.length?usadas.map(h=>({texto:h.argumentos?.texto,alternativa:h.alternativa,piezas:h.piezas||[]})):undefined
 return {respuesta,dec,llamadas,busco:usadas.length>0,evidencia}
