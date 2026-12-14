// Proyección reproducible del historial persistido en sales_messages.
// El modelo recibe solo términos de catálogo. Sin copias de chats ni precios.
const limpiar=t=>String(t??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()

// Solo una aclaración de catálogo, nunca una autorización para vender o enviar.
export function aclaracionMemoria(ctx) {
  if(!ctx.memoria || ctx.hubo_foto || ctx.fotos?.length || ctx.promo_previa?.promo || ctx.escogio)return ''
  const q=limpiar(ctx.pregunta)
  if(!q || q.length>140 || /\b(?:no|queja|reclamo|garantia|devolucion|cambio|pago|entrega|envio|encargo|prestamo|vendedor|persona|precio anterior|direccion|ubicacion|horario|otra|otro)\b|\d/.test(q))return ''
  const referencia=ctx.memoria.match(/^Piezas consultadas anteriormente: ([a-z]+)\.$/m)?.[1]
  if(referencia&&!piezas(q).length)return 'Confirma en una sola pregunta si se refiere a '+referencia+'.'
  if(!piezas(q).length || motos(q).length)return ''
  const moto=ctx.memoria.match(/^Motos que ha nombrado: ([A-Z0-9 ]+)\.$/m)?.[1]
  if(moto)return 'Pregunta al comprador si es para su moto. Usa «¿Es para la '+moto+'?». Nunca preguntes si es compatible.'
  return ctx.memoria.includes('Varias motos anteriores')?'Pregunta solo por la marca y el modelo de la moto.':''
}
const motos=t=>[...new Set(limpiar(t).match(/\b(?:platina|boxer|discover|apache|pulsar|navi|lead|xpress|express|cg|crx|ax|ybr|loncin|tvs|bws|wave|crypton|stryker|pruss|gixxer|address|super gato)(?:[ -]?(?:50|70|90|100|110|115|125|135|150|160|180|190|200|220|250|300)\b|\b)/g)?.map(x=>x.replace(/-?(\d+)/,' $1').replace(/ +/g,' ').toUpperCase())||[])]
const piezas=t=>limpiar(t).match(/\b(?:careta|farol|foco|goma|neumatico|aro|aceite|filtro|bujia|cadena|pastilla|banda|freno|disco|bateria|cilindro|piston|amortiguador|espejo|asiento|tanque|cable|cloche|carburador|bobina|mica|tapa|plastico|mofle|culata|manecilla|defensa|switch|guaya|bomba|kit|leva|casco)s?\b/g)||[]

export function memoriaHermes(mem,pregunta,recientes=[],ahora=Date.now()) {
  const lista=Array.isArray(mem?.lineas)?mem.lineas:[]
  const actuales=[...recientes.filter(x=>x?.quien==='cliente').slice(-3).map(x=>x.texto),pregunta]
  const cambio=actuales.some(t=>motos(t).length||/\b(?:otra moto|otro motor|ya no|olv[ií]da|olvida|borra|vend[ií]|cambi[eé])\b/i.test(t))
  const candidatas=new Set(), temas=new Set(), cotizadas=new Set()
  for(const l of lista.slice(-80)){
    const fecha=Date.parse(l?.cuando)
    if(!Number.isFinite(fecha)||fecha>ahora||ahora-fecha>180*86400000)continue
    const s=limpiar(l.texto)
    if(l.quien==='cliente'){
      if(/\b(?:olvida|borra|ya no tengo|vendi|cambie de moto|no es|ahora tengo)\b/.test(s)){
        candidatas.clear();temas.clear();cotizadas.clear()
        if(!s.includes('ahora tengo'))continue
      }
      if(/\b(?:no|otra persona|amigo|vecino|hermano)\b/.test(s))continue
      for(const m of motos(s))candidatas.add(m)
      for(const p of piezas(s))temas.add(p)
    }else if(l.quien==='nosotros'&&/\$|\bpesos\b/.test(s)){
      for(const p of piezas(s))cotizadas.add(p)
    }
  }
  const sal=[]
  if(!cambio&&candidatas.size===1)sal.push('Motos que ha nombrado: '+[...candidatas][0]+'.')
  if(!cambio&&candidatas.size>1)sal.push('Varias motos anteriores. Pregunta cuál sin suponer.')
  const retoma=/\b(?:aquell[ao]|anterior|pasad[ao]|ayer|hablamos|cotizaste|pendiente|otra vez|la misma|lo mismo|encargue|quedo)\b/.test(limpiar(pregunta))
  if(retoma&&!cambio&&temas.size)sal.push('Piezas consultadas anteriormente: '+[...temas].slice(-5).join(', ')+'.')
  if(retoma&&!cambio&&cotizadas.size)sal.push('Cotizaciones históricas sin vigencia: '+[...cotizadas].slice(-4).join(', ')+'. Consulta de nuevo antes de cotizar.')
  return sal.join('\n')
}
