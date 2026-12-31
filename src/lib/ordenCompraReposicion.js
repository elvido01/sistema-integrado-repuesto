// Orden de Compra: reglas puras de la reposición y del guardado (31/12/2026).
//
// Cuánto pedir lo decide la base (_calculo_reposicion): la Orden Automática, la
// venta y el borrador usan la misma cuenta. Aquí vive lo que la pantalla hace con
// ese resultado, separado de React para poder probarlo.

/** Decisiones que van en el pedido. Las demás se graban, pero no se piden ni suman. */
export const DECISIONES_QUE_PIDEN = ['pedir_hoy', 'pedido', 'pendiente_ult_compra', 'agotado_en_venta'];
export const vaEnLaOrden = (d) => DECISIONES_QUE_PIDEN.includes(d?.decision_estado || 'pedir_hoy');

/** Marcada "no suplida": quedó cerrada. Es historial, no vuelve a la orden. */
export const cerradaNoSuplida = (d) => d?.estado_linea === 'cancelada' && !!d?.cerrada_motivo;

const num = (v) => Number(v) || 0;
const esBorrador = (estado) => (estado || 'Pendiente') === 'Pendiente';
const mismoProducto = (a, b) => !!a?.producto_id && !!b?.producto_id && String(a.producto_id) === String(b.producto_id);

/**
 * Lo pedido, recibido y pendiente de una línea al grabar.
 * En un borrador lo pedido ES la cantidad que se ve. Antes se conservaba el
 * número viejo: subir de 1 a 5 dejaba 1 pedido, y a Compras pasaba 1.
 * En una orden ya enviada, la línea que nadie tocó se queda como estaba (con su
 * recepción y su "no suplida"); la que cambió se recalcula.
 */
export function recepcionDeLinea(d, estadoOrden) {
  const recibida = num(d.cantidad_recibida);
  const vacias = { cerrada_motivo: null, cerrada_at: null, reclamada_at: null, reclamada_en_orden: null };
  if (!vaEnLaOrden(d)) {
    return { cantidad_pedida: 0, cantidad_recibida: recibida, cantidad_pendiente: 0, estado_linea: 'cancelada', ...vacias };
  }
  const descartadaQueVuelve = d.estado_linea === 'cancelada' && !d.cerrada_motivo;
  const sinTocar = !esBorrador(estadoOrden) && d._cantidad_cargada != null && d.estado_linea
    && num(d._cantidad_cargada) === num(d.cantidad) && !descartadaQueVuelve;
  if (sinTocar) {
    const pedida = d.cantidad_pedida ?? num(d.cantidad);
    return {
      cantidad_pedida: pedida,
      cantidad_recibida: recibida,
      cantidad_pendiente: d.estado_linea === 'cancelada' ? 0 : (d.cantidad_pendiente ?? Math.max(0, num(pedida) - recibida)),
      estado_linea: d.estado_linea,
      cerrada_motivo: d.cerrada_motivo ?? null,
      cerrada_at: d.cerrada_at ?? null,
      reclamada_at: d.reclamada_at ?? null,
      reclamada_en_orden: d.reclamada_en_orden ?? null,
    };
  }
  const pedida = num(d.cantidad);
  const pendiente = Math.max(0, pedida - recibida);
  return {
    cantidad_pedida: pedida,
    cantidad_recibida: recibida,
    cantidad_pendiente: pendiente,
    estado_linea: recibida <= 0 ? 'pendiente' : (pendiente <= 0 ? 'recibida' : 'parcial'),
    ...vacias,
  };
}

/** Cuánto de esta línea falta por comprar (para pasarla a Compras). */
export function cantidadPorRecibir(d, estadoOrden) {
  if (!vaEnLaOrden(d)) return 0;
  if (esBorrador(estadoOrden)) return Math.max(0, num(d.cantidad) - num(d.cantidad_recibida));
  if (d.estado_linea === 'cancelada' || d.estado_linea === 'recibida') return 0;
  return num(d.cantidad_pendiente ?? d.cantidad);
}

/**
 * Mete lo que propone la Orden Automática. La base ya restó lo GRABADO en el
 * borrador, así que lo que devuelve es lo que FALTA: si la pieza está en la orden,
 * se completa hasta (grabado + lo que falta). Antes se botaba. Pulsar el botón dos
 * veces no suma dos veces. Lo descartado no revive, pero se cuenta para decirlo.
 * `quitadas`: estaban grabadas, la persona las borró de la pantalla y la base cree
 * que siguen en la orden.
 */
export function mezclarSugeridas(detalles, sugeridas, grabadas = new Map(), { borrador = true, ocultas = new Set() } = {}) {
  let completadas = 0;
  let yaEnviadas = 0;
  let descartadas = 0;
  const nuevas = [];
  const lista = [...(detalles || [])];
  for (const s of sugeridas || []) {
    const esta = (d) => mismoProducto(d, s)
      || (!d.producto_id && !!d.codigo && String(d.codigo).trim().toUpperCase() === String(s.codigo || '').trim().toUpperCase());
    // La misma pieza puede estar en dos líneas: manda la que va en el pedido.
    let i = lista.findIndex((d) => esta(d) && vaEnLaOrden(d));
    if (i < 0) i = lista.findIndex(esta);
    const meta = num(grabadas.get(String(s.producto_id))) + num(s.cantidad);
    if (i < 0) { nuevas.push({ ...s, cantidad: meta, _auto: meta }); continue; }
    const linea = lista[i];
    if (!vaEnLaOrden(linea)) { descartadas += 1; continue; }
    if (!linea.producto_id) continue;
    // A una orden ya enviada no se le cambia lo pedido: el suplidor tiene la suya.
    if (!borrador) { yaEnviadas += 1; continue; }
    const yaPedidas = lista.filter((d) => mismoProducto(d, s) && vaEnLaOrden(d)).reduce((t, d) => t + num(d.cantidad), 0);
    if (meta > yaPedidas) {
      const cantidad = num(linea.cantidad) + meta - yaPedidas;
      lista[i] = { ...linea, cantidad, sugerida: cantidad, _auto: cantidad };
      completadas += 1;
    }
  }
  const presentes = new Set([...lista, ...(sugeridas || [])].map((d) => String(d.producto_id || '')));
  const quitadas = [...grabadas.keys()].filter((id) => !presentes.has(String(id)) && !ocultas.has(String(id))).length;
  return { detalles: lista, nuevas, completadas, yaEnviadas, descartadas, quitadas };
}

/**
 * ¿Se queda esta línea al abrir el borrador? Solo sale si tiene existencia por
 * encima de su mínimo Y la regla de reposición dice que está cubierta. Lo que una
 * persona confirmó con el suplidor no se toca.
 * `cubiertas`: Map producto_id → true/false; la que la base no evaluó (sin ventas,
 * por encargo) la puso una persona: se queda.
 * `null` = no se pudo consultar: no se quita nada.
 */
export function seQuedaEnBorrador(d, cubiertas) {
  if (!cubiertas || !d?.producto_id || d.decision_estado === 'pedido') return true;
  const min = num(d._min_stock);
  const existencia = num(d.existencia);
  const necesita = min > 0 ? existencia <= min : existencia <= 0;
  if (necesita) return true;
  return cubiertas.get(String(d.producto_id)) !== true;
}

/**
 * La orden se abrió hace rato y mientras tanto una venta le agregó piezas (o se
 * recibió mercancía). Antes, al grabar, todo eso se borraba.
 * @param {Map<string,{cantidad:number}>} cargadas  líneas que había al abrir (por id)
 * @param {Array} enBase      líneas que hay ahora en la base
 * @param {Array} detalles    líneas de la pantalla
 * @param {Set<string>} cerradas  marcadas "no suplida" aquí: quedan en la base como historial
 */
export function conciliarLineas({ cargadas = new Map(), enBase = [], detalles = [], cerradas = new Set() }) {
  const idsBase = new Set(enBase.map((r) => String(r.id)));
  const desaparecidas = [...cargadas.keys()].filter((id) => !idsBase.has(String(id)));
  const lista = [...detalles];
  const reemplazar = [];
  let agregadas = 0;

  // Lo que puso la Orden Automática sin grabar y lo que pidió la venta son la MISMA
  // falta (la base no ve lo que no se ha grabado): vale el mayor. Lo tecleado sí se suma.
  const unir = (linea, fila, aumento) => (linea._auto != null && num(linea._auto) === num(linea.cantidad)
    ? Math.max(num(linea.cantidad), num(fila.cantidad))
    : num(linea.cantidad) + aumento);
  const sumar = (fila, cantidad) => {
    const i = lista.findIndex((d) => mismoProducto(d, fila));
    if (i < 0) lista.push({ ...fila, cantidad });
    else if (vaEnLaOrden(lista[i])) lista[i] = { ...lista[i], cantidad: unir(lista[i], fila, cantidad) };
    else return; // la descartó quien tiene la orden abierta: manda su decisión
    agregadas += 1;
  };

  for (const fila of enBase) {
    const id = String(fila.id);
    if (cerradas.has(id)) continue;
    if (cerradaNoSuplida(fila)) {
      // La cerraron en otra pantalla: queda como historial y sale de esta.
      const c = lista.findIndex((d) => String(d.id) === id);
      if (c >= 0) lista.splice(c, 1);
      continue;
    }
    reemplazar.push(fila.id);
    const antes = cargadas.get(id);
    if (!antes) {
      if (vaEnLaOrden(fila)) sumar(fila, num(fila.cantidad));
      else if (!lista.some((d) => mismoProducto(d, fila))) lista.push({ ...fila });
      continue;
    }
    const i = lista.findIndex((d) => String(d.id) === id);
    if (i >= 0) {
      // Lo recibido lo escribe Compras: vale lo de la base, no lo que se cargó.
      lista[i] = {
        ...lista[i],
        cantidad_pedida: fila.cantidad_pedida, cantidad_recibida: fila.cantidad_recibida,
        cantidad_pendiente: fila.cantidad_pendiente, estado_linea: fila.estado_linea,
        cerrada_motivo: fila.cerrada_motivo, cerrada_at: fila.cerrada_at,
        reclamada_at: fila.reclamada_at, reclamada_en_orden: fila.reclamada_en_orden,
      };
    }
    const subio = num(fila.cantidad) - num(antes.cantidad);
    if (subio > 0 && vaEnLaOrden(fila)) {
      if (i >= 0) {
        if (vaEnLaOrden(lista[i])) {
          lista[i] = { ...lista[i], cantidad: unir(lista[i], fila, subio) };
          agregadas += 1;
        }
      // Si la quitó el sistema al abrir (estaba repuesta) y volvió a faltar, vuelve completa.
      } else sumar(fila, antes.oculta ? num(fila.cantidad) : subio);
    }
  }
  return { detalles: lista, reemplazar, agregadas, desaparecidas };
}

/**
 * Se decidió grabar encima de lo que otra pantalla cambió. Aun así lo recibido y lo
 * cerrado como "no suplida" son hechos: no se borran.
 */
export function pisarConservandoRecibido({ enBase = [], detalles = [], cerradas = new Set() }) {
  const filas = enBase.filter((r) => !cerradas.has(String(r.id)) && !cerradaNoSuplida(r));
  const usadas = new Set();
  const lista = detalles.map((d) => {
    const fila = filas.find((r) => !usadas.has(r.id) && (String(r.id) === String(d.id) || mismoProducto(r, d)));
    if (!fila) return d;
    usadas.add(fila.id);
    return {
      ...d,
      _cantidad_cargada: num(fila.cantidad),
      cantidad_pedida: fila.cantidad_pedida, cantidad_recibida: fila.cantidad_recibida,
      cantidad_pendiente: fila.cantidad_pendiente, estado_linea: fila.estado_linea,
    };
  });
  const recibidasSinLinea = filas.filter((r) => !usadas.has(r.id) && num(r.cantidad_recibida) > 0);
  const conservar = new Set(recibidasSinLinea.map((r) => r.id));
  return { detalles: lista, reemplazar: filas.filter((r) => !conservar.has(r.id)).map((r) => r.id) };
}

/**
 * Lo disponible para ESTA orden. El presupuesto ya resta lo enviado sin llegar: si
 * se está editando una de esas, lo que se restó por ella (lo dice la base) se devuelve.
 */
export function disponibleParaOrden(presupuesto, restadoPropio = 0) {
  if (!presupuesto) return 0;
  if (!(num(restadoPropio) > 0) || presupuesto.disponible_bruto == null) return num(presupuesto.disponible);
  return Math.max(0, num(presupuesto.disponible_bruto) + num(restadoPropio));
}

/**
 * Desde cuándo cuenta la línea. Grabar borra e inserta las líneas: si la decisión no
 * cambió, conserva su fecha (un "no lo tiene" vale 30 días, no para siempre).
 */
export function fechaDeLinea(d, ahora = new Date().toISOString()) {
  const cambio = d._decision_cargada !== undefined && d._decision_cargada !== (d.decision_estado || 'pedir_hoy');
  return d.created_at && !cambio ? d.created_at : ahora;
}

/**
 * "Es la misma": la existencia de la parecida cubre la línea, entera o en parte.
 */
export function cubrirConParecida(d, codigo, existencia) {
  const queda = num(d.cantidad) - num(existencia);
  if (queda > 0) return { ...d, cantidad: queda };
  return { ...d, decision_estado: 'sustituido', decision_motivo: `Hay ${num(existencia)} de ${codigo}, que es la misma` };
}
