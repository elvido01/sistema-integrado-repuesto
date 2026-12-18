export function normalizarPedido(texto) {
  return texto.replace(/\bloncin[gk]?\s+(?:200\s+pru(?:ss?)?|pru(?:ss?)?\s+200)\b/gi, 'Loncin Pruss 200')
    .replace(/\bguarda\s+lodos?\b/gi, 'guardalodo')
}

// No mezclar el modelo de una consulta anterior con otra moto.
export function pedidoPruss(texto) {
  const s = normalizarPedido(texto).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  if (!s.includes('loncin pruss 200') || /\b(?:tauro|honda|yamaha|bajaj|gato|platina|otra moto|cg\s*\d+)\b/.test(s)) return []
  const filas = []
  const add = (nombre, termino, patron, duda = '') => filas.push({nombre, termino, patron, duda})
  if (/guardalodo/.test(s) && /(?:adelante|alante|delanter[oa])\s+blanc/.test(s))
    add('Guardalodo delantero blanco', 'guardalodo', /GUARDALODO.*DELANT.*BLANC/)
  if (/\bcareta\b/.test(s))
    add('Careta', 'careta', /CARETA/, 'Confirmar color y si incluye el foco')
  if (/mica|direccional/.test(s) && /derecha?\s+de atras|derech[oa].{0,12}traser|traser[oa].{0,12}derech/.test(s))
    add('Mica trasera derecha', 'farol dir', /DIRECCIONAL.*TRASER.*DERECH/, 'Farol completo. Verificar si necesita solo la mica')
  for (const lado of ['derecho','izquierdo']) {
    if (/\bespejos\b/.test(s) || s.includes('espejo ' + lado))
      add('Espejo ' + lado, 'espejo', new RegExp('ESPEJO.*' + lado.toUpperCase()))
  }
  if (/pedal|palanca/.test(s) && /freno/.test(s))
    add('Pedal de freno trasero', 'freno', /(?:PEDAL|PALANCA).*FRENO.*TRASER|FRENO.*TRASER.*(?:PEDAL|PALANCA)/)
  return filas
}

export async function consultarVentas(filas, buscar) {
  const grupos = new Map()
  for (const {termino} of filas) {
    if (!grupos.has(termino)) grupos.set(termino, await buscar(termino, 'prus', 'loncin'))
  }
  return filas.map(({nombre, termino, patron, duda}) => {
    const productos = grupos.get(termino).filter(p => patron.test(p.descripcion.toUpperCase()))
    const disponibles = productos.filter(p => Number(p.existencia) > 0)
    const p = disponibles.length === 1 ? disponibles[0] : productos.length === 1 ? productos[0] : null
    if (!p) return {nombre, estado: productos.length ? 'Revisar variantes' : 'Sin coincidencia en Ventas'}
    const pres = p.presentaciones || []
    const precio = Number((pres.find(x => x.afecta_ft) || pres[0])?.precio1) || Number(p.precio)
    return {nombre, codigo:p.codigo, descripcion:p.descripcion, duda,
      estado: Number(p.existencia) > 0 ? 'En existencia' : 'Sin existencia',
      importe: Number(p.existencia) > 0 && precio > 0 ? precio : 0}
  })
}
