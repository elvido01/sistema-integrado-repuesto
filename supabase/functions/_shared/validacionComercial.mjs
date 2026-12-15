import {filtrarHermes} from './compatibilidadHermes.mjs'
// Evidencia de esta consulta únicamente. Nunca usar el costo como precio de venta.
import { sinSolicitudDeFoto } from './contextoMixto.mjs'
const normal=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
const tokens=s=>normal(s).match(/[a-z]+|\d+/g)||[]
const stock=p=>p?.existencia==null||String(p.existencia).trim()===''?NaN:Number(p.existencia)
export function suplidorVigente(f,ahora=Date.now()) {
  const edad=ahora-Date.parse(f?.actualizado_at)
  return f?.activo===true && f.disponible===true && Number(f.existencia_suplidor)>=1 &&
    edad>=0 && edad<=86400000
}

// Solo consulta con el JWT del usuario y devuelve un indicador, sin nombres ni costos.
export async function verificarSuplidores(db,tenant,piezas) {
  const codigos=[...new Set(piezas.filter(p=>stock(p)===0&&p.codigo).map(p=>p.codigo))]
  if(!tenant||!codigos.length)return piezas
  try {
    const {data:productos,error}=await db.from('productos').select('id,codigo').eq('tenant_id',tenant).eq('activo',true).in('codigo',codigos)
    if(error||!productos?.length)return piezas
    const idsProductos=productos.map(p=>p.id)
    const historial=typeof db.rpc==='function'
      ? Promise.resolve(db.rpc('crm_antecedentes_suplidores',{empresa:tenant,productos_ids:idsProductos})).then(r=>r.error?[]:r.data||[]).catch(()=>[])
      : []
    const [referencias,{data:filas,error:err}]=await Promise.all([historial,db.from('producto_suplidor_equivalencias')
      .select('producto_id,disponible,existencia_suplidor,actualizado_at,suplidores_locales!inner(activo,tenant_id)')
      .eq('tenant_id',tenant).eq('suplidores_locales.tenant_id',tenant).in('producto_id',idsProductos)])
    return piezas.map(p=>{
      const ids=productos.filter(o=>o.codigo===p.codigo)
      if(stock(p)!==0||ids.length!==1)return p
      const si=!err&&Array.isArray(filas)&&filas.some(f=>f.producto_id===ids[0].id&&f.suplidores_locales?.tenant_id===tenant&&suplidorVigente({...f,activo:f.suplidores_locales.activo}))
      const anterior=referencias.some(r=>r.producto_id===ids[0].id&&(r.compra_anterior===true||r.codigo_conocido===true))
      return {...p,suplidor_confirmado:si,...(anterior?{referencia_historica:true}:{})}
    })
  }catch{return piezas}
}

const dinero=/(?:rd\s*\$|\$|\brd\b|\b(?:cuesta|vale|sale en|precio de|precio es)\s+)\s*(\d[\d.,]*\d|\d)|(\d[\d.,]*\d|\d)\s*pesos\b/gi
const positivo=/\b(?:tengo|tenemos|hay|disponibles?|en stock|en inventario|en existencia|me queda[n]?)\b/
const negativo=/\b(?:agotad[ao]s?|no (?:l[ao]s? )?(?:hay|tengo|tenemos|queda[n]?|esta disponible|esta en existencia)|sin (?:stock|existencia))\b/
const promesa=/\b(?:consig\w*|conseguir\w*|encargar\w*|suplidor\w*|proveedor\w*|te (?:la |lo )?(?:traigo|traemos|pido|pedimos)|por encargo|consult\w* (?:el |un )?encargo)\b/
const plazo=/\b(?:llega\w*|entreg\w*|recib\w*|traigo|traemos)\b.{0,38}\b(?:hoy|manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo|horas?|dias?|semanas?|\d+)\b/
function coincide(p,linea,todas) {
  const atributo=normal(linea).replace(/(?:rd\s*)?\$[\d,. ]*/g,'').replace(/\b\d+\.\s*/g,'')
  if(!filtrarHermes({piezas:[p]},atributo).piezas.length)return false
  const propios=tokens(p.descripcion)
  const visibles=tokens(atributo).filter(t=>!['la','de','del','el','los','las','en','con','un','una','para','por','al'].includes(t)&&todas.some(x=>tokens(x.descripcion).includes(t)))
  return todas.length===1||visibles.length>0&&visibles.every(t=>propios.includes(t))
}
// Una reparación no acredita el precio ni la disponibilidad del conjunto.
export function confundeCaja(pregunta,borrador,piezas=[]) {
  const q=normal(pregunta), t=normal(borrador)
  const caja=/\bcaja\s+(?:de\s+)?(?:cloche|clutch|embrague)\b/
  const parcial=/\b(?:reparaci(?:on|ones)|kits?|reparar)\b/
  if(!caja.test(q)||parcial.test(q))return false
  if(!/[$]|\b(?:pesos|cuesta|precio|vale)\b/.test(t)&&!positivo.test(t)&&!negativo.test(t))return false
  const fichas=piezas.map(p=>normal(p?.descripcion)).filter(s=>caja.test(s))
  return parcial.test(t)||(fichas.length>0&&fichas.every(s=>parcial.test(s)))
}

// Si el turno solo identifica la moto, el resultado de búsqueda por sí solo
// no determina la pieza que quiso pedir el cliente.
export function faltaPieza(x) {
  if(x.foto?.ok || x.ultimo || x.memoria || x.promo) return false
  const q=tokens(x.pregunta)
  const modelo=/^(?:tvs|gato|tauro|crx|cg|ax|navi|lead|honda|yamaha|suzuki|bajaj|pulsar|platina|apache|boxer|loncin|dio|bws|wave|stryker|super|xpress|express)$/
  const vacia=/^(?:hola|buenos|buenas|dias|tardes|noches|ustedes|hay|tiene|tienen|disponible|precio|cuanto|cuesta|sale|vale|a|en|la|el|lo|un|una|de|del|para|y|o|me|esa|ese|pasola|motor|moto|\d+)$/
  if(!q.some(t=>modelo.test(t)) || q.some(t=>!modelo.test(t)&&!vacia.test(t)))return false
  const t=normal(x.borrador)
  return /[$]|\b(?:pesos|cuesta|precio|vale)\b/.test(t)||positivo.test(t)||negativo.test(t)
}

export function varianteSinEvidencia(x, piezas) {
  const t=normal(x.borrador), q=normal(x.pregunta)
  if (!/[$]|\b(?:pesos|cuesta|vale)\b/.test(t) && !positivo.test(t) && !negativo.test(t)) return ''
  if (/\b(?:varios|distintos|diferentes) colores\b/.test(t)) {
    const colores=new Set(piezas.filter(p=>stock(p)>0).flatMap(p=>
      normal(p.descripcion).match(/\b(?:negr|blanc|roj|azul|verd|dorad|platead|gris|amarill|morad)[aoe]?\b/g)||[]).map(s=>s.slice(0,4)))
    if (colores.size<2) return 'confirmar existencias por color'
  }
  if (x.foto?.ok || x.ultimo || x.memoria || x.promo) return ''
  if (/\b(?:esa|ese|esta|este) (?:bomba|defensa|manecilla|carburador|pieza|repuesto|tapa|aro|asiento)\b/.test(q)
    && !/\d|\b(?:navi|platina|apache|express|xpress|pulsar|loncin|cg|gato|tauro|tvs)\b/.test(q))
    return 'confirmar referencia de la pieza antes de ofrecer una variante'
  const desc=piezas.map(p=>normal(p.descripcion)).join(' ')
  for (const lado of ['delanter','traser','izquierd','derech']) {
    if(t.includes(lado)&&!desc.includes(lado)&&!q.includes(lado))return 'confirmar posición de la pieza'
  }
  return ''
}

export function validarComercio(dec,x) {
  if(!dec.enviar)return dec
  const retener=motivo=>({enviar:false,intencion:'otro',motivo:'Validación comercial: '+motivo})
  if(faltaPieza(x))return retener('identificar la pieza antes de cotizar por modelo')
  const texto=normal(x.borrador)
  if(plazo.test(texto))return retener('fecha de entrega sin confirmar')
  const lista=(x.herramientas||[]).filter(h=>!h.error&&['buscar_piezas','piezas_por_moto','ver_pieza'].includes(h.herramienta))
    .flatMap(h=>h.piezas||[h.pieza].filter(Boolean))
  if(confundeCaja(x.pregunta,x.borrador,lista))return retener('confirmar si busca la caja completa o su reparación')
  const variante=varianteSinEvidencia(x,lista)
  if(variante)return retener(variante)
  const unicas=new Map()
  for(const p of lista){
    const clave=p.codigo||p.descripcion
    const previa=unicas.get(clave)
    if(previa&&(Number(previa.precio)!==Number(p.precio)||stock(previa)!==stock(p)))
      return retener('resultados contradictorios para el mismo código')
    unicas.set(clave,p)
  }
  const piezas=[...unicas.values()]
  if(/\b(?:garantiz\w*|te aseguro|te prometo|seguro que llega)\b/.test(texto)&&promesa.test(texto))
    return retener('promesa de suministro')
  const compromisos=sinSolicitudDeFoto(texto.replace(/\bno (?:tengo|tenemos) confirmacion para conseguir(?:la|lo|las|los)?(?=[.?!,]|$)/g,''))
  if(promesa.test(compromisos)&&!(piezas.length===1&&stock(piezas[0])===0&&piezas[0].suplidor_confirmado===true))
    return retener('sin disponibilidad reciente del suplidor para esa pieza')
  const importes=[...texto.matchAll(dinero)]
  if((texto.match(/\$/g)||[]).length>importes.length||(!importes.length&&/\b(?:pesos|en \d+|precio[: ]+\d+)/.test(texto)))return retener('importe ambiguo')
  if(!importes.length&&!negativo.test(texto)&&!positivo.test(texto))return dec
  if(!importes.length&&['horario','ubicacion','envio','saludo'].includes(dec.intencion)&&!piezas.length)return dec
  if(!piezas.length)return retener('sin evidencia de inventario')
  if(!importes.length){
    if(negativo.test(texto)?!piezas.every(p=>stock(p)===0):!piezas.every(p=>stock(p)>0))
      return retener('existencia contradictoria o desconocida')
    return dec
  }
  if(importes.length>1&&/\b(?:total|subtotal|cada una|cada uno|por unidad|ambas por)\b|\b\d+\s*x\b/.test(texto))return retener('validar cantidades o total')
  let inicio=0
  const usados=new Set()
  for(const m of importes) {
    const bruto=m[1]||m[2]
    if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(bruto))return retener('formato de precio ambiguo')
    const importe=Number(bruto.replaceAll(',',''))
    const linea=texto.slice(Math.max(inicio,texto.lastIndexOf('\n',m.index)+1),m.index)
    inicio=m.index+m[0].length
    const identificadas=piezas.filter(p=>coincide(p,linea,piezas))
    if(importes.length>1&&(identificadas.length!==1||usados.has(identificadas[0])))return retener('desglose ambiguo o repetido')
    usados.add(identificadas[0])
    const candidatas=piezas.filter(p=>{
      const promo=x.promo?.codigo&&x.promo.codigo===p.codigo
      return importe>0&&Math.round(Number(promo?x.promo.precio:p.precio))===importe&&identificadas.includes(p)
    })
    if(candidatas.length!==1)return retener('precio sin coincidencia única con la pieza')
    const n=stock(candidatas[0])
    const fila=importes.length===1?texto:texto.split('\n')[texto.slice(0,m.index).split('\n').length-1]
    if(negativo.test(fila)?n!==0||!/ultimo precio|precio anterior|estaba en|costaba|tenia un precio/.test(fila):!(n>0))
      return retener('el precio no corresponde a la disponibilidad')
  }
  return dec
}
