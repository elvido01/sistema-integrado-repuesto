// Luna 2.9.2 — cotización parcial inteligente.
//
// Cada artículo queda en un estado y SOLO lo que está disponible entra en un
// total. Todo el dinero va en centavos enteros (sin sumas de decimales).
// El precio es el de Ventas (presentación con afecta_ft) y ya trae el ITBIS
// incluido: no se le suma otra vez. Nunca se usa el costo.

import { sumarCentavos } from './texto.mjs';

export const ESTADOS = {
  disponible: 'Disponible y confirmado',
  pendiente_variante: 'Disponible, falta confirmar la variante',
  agotado: 'Agotado',
  existencia_insuficiente: 'Existencia insuficiente para la cantidad pedida',
  otra_ubicacion: 'Disponible en otra ubicación verificada',
  disponible_suplidor: 'Disponible con suplidor confirmado',
  posible_alternativa: 'Posible alternativa (compatibilidad sin verificar)',
  sin_precio_valido: 'Registrado sin precio válido',
  no_encontrado: 'No encontrado',
  incluido_en_par: 'Incluido en la presentación por par',
  requiere_aclaracion: 'Requiere aclaración',
  requiere_revision: 'Requiere revisión humana',
};
// Entran en el subtotal confirmado / en el provisional.
const CONFIRMADO = new Set(['disponible']);
const PROVISIONAL = new Set(['disponible', 'pendiente_variante', 'existencia_insuficiente']);

/**
 * items: los del estado (con nombre, cantidad). busquedas: salida de buscarItem
 * en el mismo orden. Devuelve { lineas, subtotal_confirmado, subtotal_provisional,
 * pendientes, excluidos }.
 */
export function armarCotizacion(items, busquedas, { empresa, ahora } = {}) {
  const lineas = items.map((it, i) => {
    const b = busquedas[i] || { estado: 'requiere_revision' };
    const r = b.resultado;
    const precio = r?.precio?.centavos;
    const disp = r ? Math.max(0, Math.floor(r.existencia)) : 0;
    const cantidadCobrable = b.estado === 'existencia_insuficiente' ? Math.min(disp, it.cantidad) : it.cantidad;
    const cuenta = PROVISIONAL.has(b.estado) && Number.isInteger(precio) && precio > 0 && disp > 0;
    return {
      item_id: it.id, nombre: it.nombre, k: it.k, lado: it.lado || null, posicion: it.posicion || null, estado: b.estado, estado_texto: ESTADOS[b.estado],
      // Lo que se PIDIÓ (el supervisor vuelve a comparar el producto contra esto).
      pedido: { k: it.k, lado: it.lado || null, posicion: it.posicion || null, color: it.color || null, specs: it.specs || {}, medida: it.medida || null,
        complemento: it.complemento || '', sin: it.sin || [], con: it.con || [], original: !!it.original, de_par: !!it.de_par, ambiguo_cantidad: !!it.ambiguo_cantidad, juego: !!it.juego,
        alterno: !!it.alterno, marca_pieza: it.marca_pieza || null, ...(it.de_publicacion ? { de_publicacion: true } : {}) }, // 3.2.6-A: solo TikTok, código aprobado por una persona
      cantidad_solicitada: it.cantidad, cantidad_disponible: disp,
      precio_unitario: Number.isInteger(precio) ? precio : null,
      importe: cuenta ? precio * cantidadCobrable : 0,
      en_confirmado: cuenta && CONFIRMADO.has(b.estado),
      en_provisional: cuenta,
      codigo: r?.codigo || null, descripcion: r?.descripcion || null,
      dudas: r?.dudas || [], opciones: b.opciones || [], equivalente_de: r?.equivalente_de || null,
      // 3.1.1: solo con conocimiento aprobado que condiciona la compatibilidad (año, versión…): qué hay que preguntar.
      ...(r?.compat_conocimiento ? { compat_conocimiento: r.compat_conocimiento, pregunta_compat: r.pregunta_compat || null } : {}),
      // 3.1.2: variante agotada en una familia (pieza sola / conjunto completo): se dice expresamente.
      ...(r?.aviso_disponibilidad ? { aviso_disponibilidad: r.aviso_disponibilidad } : {}),
      evidencia: r ? {
        empresa: r.empresa || empresa || null, producto_id: r.producto_id, codigo: r.codigo,
        presentacion: r.precio?.presentacion || null, precio_origen: r.precio?.origen || null,
        precio_centavos: Number.isInteger(precio) ? precio : null, existencia: r.existencia,
        existencia_negativa: !!r.existencia_negativa, compatibilidad: r.compat, consultado_en: r.consultado_en ?? ahora, modelos: r.modelos || null, marca_producto: r.marca_producto || null,
        fuente: r.fuente || null,
      } : null,
    };
  });
  // «Par» en una sola presentación: si los dos lados eligieron el MISMO producto, se cobra una vez.
  const vistos = new Map();
  for (const l of lineas) {
    if (!l.pedido.de_par || !l.codigo || !l.en_provisional) continue;
    const otro = vistos.get(l.codigo);
    if (otro && otro.k === l.k && otro.lado !== l.lado) Object.assign(l, { estado: 'incluido_en_par', estado_texto: ESTADOS.incluido_en_par, en_provisional: false, en_confirmado: false, importe: 0 });
    else vistos.set(l.codigo, l);
  }
  const confirmado = sumarCentavos(lineas.filter((l) => l.en_confirmado).map((l) => l.importe));
  const provisional = sumarCentavos(lineas.filter((l) => l.en_provisional).map((l) => l.importe));
  return {
    lineas,
    subtotal_confirmado: confirmado,
    subtotal_provisional: provisional,
    pendientes: lineas.filter((l) => !l.en_provisional).map((l) => ({ item_id: l.item_id, nombre: l.nombre, estado: l.estado })),
    excluidos: lineas.filter((l) => !l.en_provisional && l.precio_unitario).map((l) => l.item_id),
    creada_en: ahora,
  };
}
