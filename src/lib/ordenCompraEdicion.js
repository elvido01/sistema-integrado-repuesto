// Orden de Compra: editar una línea sin pisarla con otra pieza (08/12/2026).
//
// Con doble clic en una línea, la fila amarilla se llena con ella para cambiarle
// cantidad, precio o descuento. Si ahí se cargaba OTRA pieza, el Ok pisaba la
// línea editada con esa pieza, sin pasar por la regla que junta repetidos: el
// farol TVS003686 terminó 10+ veces en la ORD-0141 (1 UND cada vez) en lugar de
// las piezas que había.
//
// La pieza se decide por la FICHA (producto_id), no por el texto del código: una
// línea guardada puede tener un código viejo (Cambio de Código) o el del suplidor
// y sigue siendo la misma pieza. Teclear otro código sobre una pieza cargada la
// suelta (conCodigoTecleado) hasta buscarlo con Enter.
export const mismoCodigo = (a, b) => String(a ?? '').trim().toUpperCase() === String(b ?? '').trim().toUpperCase();

/** ¿La fila amarilla trae otra pieza que la línea editada? Solo si las dos tienen ficha y son distintas. */
export function esOtroProducto(editada, staging) {
  if (!editada?.producto_id || !staging?.producto_id) return false;
  return String(staging.producto_id) !== String(editada.producto_id);
}

/**
 * ¿Esta línea de la orden es la misma pieza que la fila amarilla (para sumarle la
 * cantidad en vez de agregar otra)? Por ficha cuando las dos la tienen; por
 * código (sin mayúsculas ni espacios) solo si a alguna le falta: dos fichas
 * distintas con el mismo código escrito distinto NO se suman.
 */
export function esLaMismaPieza(linea, staging) {
  if (linea?.producto_id && staging?.producto_id) return String(linea.producto_id) === String(staging.producto_id);
  const c = String(staging?.codigo ?? '').trim();
  return !!c && mismoCodigo(linea?.codigo, c);
}

/**
 * La fila amarilla con el código tecleado. Si traía una pieza cargada (ficha) y
 * el código ya no es el de esa pieza, la suelta: sin ficha, descripción, costo
 * ni existencia, hasta buscar el nuevo con Enter. La cantidad, unidad y
 * descuento se quedan. Si se vuelve a teclear el código cargado, no hace falta
 * nada más que Enter para recuperarla.
 */
export function conCodigoTecleado(staging, valor, codigoCargado = '') {
  const s = { ...staging, codigo: valor };
  if (staging?.producto_id && !mismoCodigo(valor, codigoCargado)) {
    return { ...s, producto_id: '', descripcion: '', precio: 0, itbis_pct: 0, existencia: 0 };
  }
  return s;
}

/**
 * ¿Hay algo que impida devolver la fila amarilla a la línea editada? null si se
 * puede; si no, { titulo, texto } para avisar (y no tocar la línea).
 *  · Línea del catálogo con otro código tecleado y sin buscar (la fila soltó la
 *    ficha): se pide Enter, o la X para dejarla como estaba.
 *  · Línea sin ficha (Suplidor Virtual) completada con una pieza que YA está en
 *    otra línea: quedaría dos veces en la orden.
 */
export function bloqueoEdicion(editada, staging, detalles = []) {
  if (!editada || !staging) return null;
  const c = String(staging.codigo ?? '').trim();
  if (editada.producto_id && !staging.producto_id && c && !mismoCodigo(c, editada.codigo)) {
    return { titulo: 'Busca la pieza primero',
      texto: `Presiona Enter en el código ${c} para cargarla, o la X de la fila amarilla para dejar la línea como estaba.` };
  }
  if (!editada.producto_id && (staging.producto_id || c)) {
    const otra = (detalles || []).find((d) => d.id !== editada.id && esLaMismaPieza(d, staging));
    if (otra) {
      return { titulo: 'Esa pieza ya está en la orden',
        texto: `${otra.codigo || c} ya tiene su línea: súmale ahí la cantidad y borra esta.` };
    }
  }
  return null;
}

/**
 * La línea editada, devuelta con lo de la fila amarilla. Si la fila amarilla
 * perdió el producto (se borró el código), la línea conserva el suyo: una línea
 * del catálogo no se vuelve huérfana.
 */
export function devolverEdicion(linea, staging) {
  // Sin ficha en la fila amarilla (se tocó el código y se dejó como estaba, o se
  // borró): la línea del catálogo conserva su descripción, costo, ITBIS y
  // existencia; solo cambia lo que se editó (cantidad, descuento, unidad…).
  const conservar = linea.producto_id && !staging.producto_id
    ? { descripcion: linea.descripcion, precio: linea.precio, itbis_pct: linea.itbis_pct, existencia: linea.existencia }
    : {};
  return {
    ...linea,
    ...staging,
    ...conservar,
    id: linea.id,
    producto_id: staging.producto_id || linea.producto_id,
    codigo: String(staging.codigo ?? '').trim() ? staging.codigo : linea.codigo,
  };
}
