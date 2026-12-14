// Filtro de candidatos, no certificación de montaje. Nunca ampliar una búsqueda
// a otra moto porque no haya stock. Conservar las restricciones del cliente.
const normal = t => String(t ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'')
  .replace(/([a-z])(?=\d)|(\d)(?=[a-z])/g,'$1$2 ').replace(/[^a-z0-9]+/g,' ').trim()
const familias = [
  [/\b(?:llave|cachimbo) (?:de )?bujia\b/, /^(?:llave|cachimbo) (?:de )?bujia\b/],
  [/\bkit (?:de )?carburador\b/, /^kit (?:de )?carburador\b/],
  [/\b(?:caja (?:de )?bolas?|rodamiento)\b/, /\b(?:caja (?:de )?bolas?|rodamiento)\b/],
  [/\b(?:cover|cubierta) (?:del? )?tanque\b/, /^(?:cover|cubierta) (?:del? )?tanque\b/],
  [/\b(?:baterias?)\b/, /^bateria\b/],
  [/\bculatas?\b/, /^culata\b/],
  [/\bcilindros?\b/, /^(?:kit )?cilindro\b/],
  [/\basientos?\b/, /^asiento\b/],
  [/\b(?:punos?|manoplas?)\b/, /\b(?:punos?|manoplas?)\b/],
  [/\b(?:gomas?|neumaticos?|llantas?)\b/, /^(?:(?:jgo|juego|kit) )?(?:gomas?|neumaticos?|llantas?)\b/, /\b(?:sello|punos?|valvula|pedal|soporte|buje|amortiguador|reposapie|posapie|manubrio)\b/],
  [/\bcaja (?:de )?(?:cloche|clutch)\b/, /\bcaja (?:de )?(?:cloche|clutch)\b/],
  [/\beje (?:de )?cambios?\b/, /\beje (?:de )?cambios?\b/],
  [/\btapa (?:de )?(?:la )?catalina\b/, /\btapa (?:de )?catalina\b/],
  [/\btapa (?:del? )?tanque\b/, /\btapa (?:del? )?tanque\b/],
  [/\btanques?\b/, /^tanque\b/, /\b(?:coolant|refrigerante|aceite)\b/],
  [/\bbujias?\b/, /^(?:jgo )?bujias?\b/],
  [/\bcarburador(?:es)?\b/, /^carburador\b/],
  [/\bbombas?\b/, /^bomba\b/],
  [/\bmanecillas?\b/, /^(?:jgo |set )?manecillas?\b/],
  [/\bbandas?\b/, /^banda\b/],
  [/\baros?\b/, /^aro\b/],
  [/\bplasticos?\b/, /^(?:(?:juego|jgo|kit|set) )?plasticos?\b/],
]
const modelos = /\b(?:cg|crx|ax|navi|lead|platina|pulsar|boxer|discover|crypton|xpress|express|gato|bws|wave|apache|dio|jog|stryker|pruss|loncin|tauro|tvs|yamaha|suzuki|bajaj|kawasaki)\b/g
const colores = /\b(negr|azul|roj|blanc|platead|dorad|verd)(?:o|a|e)?s?\b/g
const lados = [[/\b(?:delanter[oa]s?|frontal|delant)\b/,/\b(?:traser[oa]s?|tras)\b/],
  [/\b(?:izquierd[oa]|izq|lh)\b/,/\b(?:derech[oa]|der|rh)\b/]]
function compatible(q,p) {
  const desc=normal(p.descripcion)
  const ficha=normal([p.descripcion,p.modelo,p.modelos,p.marca].filter(Boolean).join(' '))
  const familia=familias.find(([r])=>r.test(q))
  if(familia && (!familia[1].test(desc)||familia[2]?.test(desc))) return false
  for(const par of lados) {
    const pedidos=par.filter(r=>r.test(q))
    if(pedidos.length===1 && !pedidos[0].test(desc)) return false
    if(pedidos.length>1) return false
  }
  const coloresFicha=[...desc.matchAll(colores)].map(m=>m[1])
  if([...q.matchAll(colores)].some(m=>!coloresFicha.includes(m[1]))) return false
  const motos=q.match(modelos)||[]
  if(motos.some(m=>!ficha.split(' ').includes(m)))return false
  const medidas=q.match(/\b(?:[1-9]\d{1,2}|(?:19|20)\d\d)\b/g)||[]
  if(medidas.some(n=>!ficha.split(' ').includes(n)))return false
  if(/\b(?:mm|pulgadas?)\b/.test(q)&&!ficha.includes(q.match(/\b(?:mm|pulgadas?)\b/)[0]))return false
  const medidaGoma=q.match(/\b\d{2,3} \d{2}(?: \d{2})?\b/)
  if(/\b(?:gomas?|neumaticos?|llantas?)\b/.test(q)&&medidaGoma&&!desc.includes(medidaGoma[0]))return false
  return true
}
export function filtrarHermes(datos,pregunta,busqueda='') {
  if(!Array.isArray(datos?.piezas)||!datos.piezas.length||datos.error)return datos
  const q=normal(pregunta), termino=normal(busqueda)
  const piezas=datos.piezas.filter(p=>p?.descripcion&&compatible(q,p)&&compatible(termino,p))
  if(piezas.length===datos.piezas.length)return datos
  if(!piezas.length)return {piezas:[],compatibilidad:'Sin coincidencia verificada. Pregunta por el modelo, medida o foto que falte. No afirmes que está agotada ni prometas conseguirla.'}
  return {...datos,piezas,total:piezas.length,compatibilidad:'Solo candidatos. Confirma la variante si falta información.'}
}

// Última comprobación determinista. Una búsqueda sin evidencia no autoriza
// afirmar existencia, agotamiento, precio ni disponibilidad del suplidor.
export function revisarCompatibilidad(dec, texto, herramientas=[], promo=null) {
  if(!dec?.enviar || promo || !Array.isArray(herramientas))return dec
  const consultas=herramientas.filter(h=>['buscar_piezas','piezas_por_moto','ver_pieza'].includes(h.herramienta))
  if(!consultas.length || consultas.some(h=>h.piezas?.length || h.pieza))return dec
  if(!consultas.some(h=>h.compatibilidad || h.error))return dec
  const t=normal(texto)
  if(!/\b(?:rd|pesos|tengo|tenemos|hay(?! (?:varios|distintos) modelos)|queda|quedan|contamos|disponibles?|agotad[oa]s?|existencia|stock|suplidor|conseguir|consig\w+|cuesta|sale en|cuando llegue)\b/.test(t)
     && !String(texto).includes('$'))return dec
  return {enviar:false,intencion:'otro',motivo:'Sin coincidencia verificada para confirmar existencia, precio o encargo.'}
}
