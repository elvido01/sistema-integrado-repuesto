// Solo se llama con las URL fijas verificadas por preparar.mjs.
export async function imagenCiega(url){
 const r=await fetch(url,{redirect:'error'})
 const mime=r.headers.get('content-type')?.split(';')[0]
 if(!r.ok||!['image/jpeg','image/webp','image/png'].includes(mime))throw Error('Imagen no disponible '+r.status+' '+mime)
 const bytes=new Uint8Array(await r.arrayBuffer())
 if(!bytes.length||bytes.length>5*1024*1024)throw Error('Tamaño fuera de rango')
 let bin=''
 for(let i=0;i<bytes.length;i+=8192)bin+=String.fromCharCode(...bytes.subarray(i,i+8192))
 return 'data:'+mime+';base64,'+btoa(bin)
}
