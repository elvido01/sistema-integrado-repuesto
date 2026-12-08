// ============================================================
// tiendaCatalogo.js — lo que la tienda pública decide sin pantalla
// ------------------------------------------------------------
// (08/12/2026) Aparte de TiendaPage para poder probarlo: el estado que viaja
// en la URL (enlace para compartir), qué dibujo lleva una pieza sin foto, el
// carrito y el mensaje de WhatsApp.
//
// El pedido por WhatsApp es una SOLICITUD: no confirma compra ni reserva, no
// cobra y no descuenta inventario. Antes de mandarlo, el servidor revisa
// precio y existencia (revisar_carrito_tienda) y los cambios se enseñan.
// ============================================================

export const ETIQUETA_ILUSTRATIVA = 'Imagen ilustrativa';
export const MAX_POR_LINEA = 99;
export const MAX_LINEAS = 40;

const limpio = (v) => String(v ?? '').trim();

// ── El estado en la URL ─────────────────────────────────────
// /tienda?marca=loncin&moto=pruss&agotados=1&q=freno&tipo=bandas
// El enlace que se comparte (o que manda el agente) abre la tienda igual.
const SLUG_OK = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const soloSlug = (v) => {
  const s = limpio(v).toLowerCase();
  return SLUG_OK.test(s) && s.length <= 80 ? s : '';
};

export function leerEstadoUrl(search = '') {
  const p = new URLSearchParams(search);
  return {
    marca: soloSlug(p.get('marca')),
    moto: soloSlug(p.get('moto')),
    agotados: p.get('agotados') === '1',
    q: limpio(p.get('q')).slice(0, 80),
    tipo: soloSlug(p.get('tipo')),
  };
}

export function urlDeEstado(estado = {}, base = '/tienda') {
  const p = new URLSearchParams();
  if (estado.marca && estado.moto) { p.set('marca', estado.marca); p.set('moto', estado.moto); }
  if (estado.agotados) p.set('agotados', '1');
  if (limpio(estado.q)) p.set('q', limpio(estado.q));
  if (estado.tipo) p.set('tipo', estado.tipo);
  const qs = p.toString();
  return qs ? `${base}?${qs}` : base;
}

/** El slug de la ficha en /tienda/<slug>, o ''. */
export function slugDeRuta(pathname = '') {
  const m = /^\/tienda\/([^/?#]+)\/?$/.exec(pathname);
  if (!m) return '';
  try { return decodeURIComponent(m[1]); } catch { return ''; }
}

// ── El dibujo de una pieza sin foto ─────────────────────────
// Primero por la DESCRIPCIÓN y después por el tipo: en el catálogo hay tipos
// mal puestos ("CALIPER DELANTERO" con tipo CIGÜEÑAL) y la descripción manda.
// El orden importa: "BANDA FRENO" es freno antes que nada; "KIT CADENITA" es
// motor (distribución), no cadena de arrastre.
const REGLAS = [
  ['casco', /\bcasco/],
  ['aceite', /\b(aceite|lubricante|coolan|coolant|refrigerante|liquido de freno|grasa)\b/],
  ['bujia', /\bbujia/],
  ['bateria', /\bbateria/],
  ['filtro', /\bfiltro/],
  // El aro/los rayos antes que el freno: "ARO TRASERO ... BANDA" es la rueda.
  ['goma', /\b(aro|aros|rin|rayo|rayos)\b/],
  ['freno', /\b(freno|banda|bandas|pastilla|pastillas|caliper|disco de freno|zapata|bomba de freno)\b/],
  ['motor', /\b(cadenita|distribucion|cigue[nñ]al|piston|anillas?|valvula|cilindro|biela|empaque|junta|culata|arbol de leva|balancin|pianito|piano)\b/],
  ['cadena', /\b(cadena|kit de arrastre|kit arrastre)\b/],
  ['catalina', /\b(catalina|pinon|piñon|sprocket|corona|estrella)\b/],
  ['amortiguador', /\b(amortiguador|amortiguadores|suspension|barra telescopica|telescopico|bushing)\b/],
  ['manecilla', /\b(manecilla|manigueta|maneta|palanca|mango|puño|puno)\b/],
  ['cable', /\b(cable|guaya)\b/],
  ['espejo', /\b(espejo|retrovisor)\b/],
  ['bombillo', /\b(bombillo|farol|faro|luz|stop|direccional|led|optica|foco)\b/],
  ['goma', /\b(goma|llanta|neumatico|tubo|aro|rayo|rayos|rin)\b/],
  ['electrico', /\b(cdi|regulador|bobina|switch|interruptor|arranque|bendix|estator|magneto|rele|flasher|corneta|bocina)\b/],
  ['carroceria', /\b(cover|guardalodo|guardafango|plastico|tapa|careta|defensa|asiento|tanque|carenado|protector)\b/],
];

const sinTildes = (s) => limpio(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ñ/g, 'n');

export function tipoDeIlustracion(producto = {}) {
  for (const texto of [producto.descripcion, producto.tipo_nombre]) {
    const t = sinTildes(texto);
    if (!t) continue;
    for (const [clave, re] of REGLAS) if (re.test(t)) return clave;
  }
  return 'generico';
}

// ── El carrito ──────────────────────────────────────────────
// Se guarda lo mínimo para enseñarlo; precio y existencia se vuelven a pedir al servidor.
const tope = (existencia) => {
  const e = Number(existencia);
  return Number.isFinite(e) && e > 0 ? Math.min(Math.floor(e), MAX_POR_LINEA) : 0;
};

export function lineaDeProducto(p, cantidad = 1) {
  return {
    id: p.id,
    codigo: p.codigo,
    descripcion: p.descripcion,
    precio: Number(p.precio) || 0,
    imagen_url: p.imagen_url || null,
    tipo_nombre: p.tipo_nombre || null,
    slug: p.slug || p.ecommerce_slug || null,
    existencia: Number(p.existencia) || 0,
    cantidad,
  };
}

/** Agrega una unidad. Devuelve { carrito, ok, motivo }. */
export function agregarAlCarrito(carrito, producto) {
  const max = tope(producto?.existencia);
  if (!producto?.id || max === 0) return { carrito, ok: false, motivo: 'agotado' };
  const ya = carrito.find((l) => l.id === producto.id);
  if (ya) {
    if (ya.cantidad >= max) return { carrito, ok: false, motivo: 'maximo' };
    return { carrito: carrito.map((l) => (l.id === producto.id ? { ...l, cantidad: l.cantidad + 1, existencia: producto.existencia } : l)), ok: true };
  }
  if (carrito.length >= MAX_LINEAS) return { carrito, ok: false, motivo: 'lleno' };
  return { carrito: [...carrito, lineaDeProducto(producto, 1)], ok: true };
}

export function cambiarCantidad(carrito, id, cantidad) {
  const n = Math.floor(Number(cantidad));
  if (!Number.isFinite(n) || n < 1) return carrito.filter((l) => l.id !== id);
  return carrito.map((l) => (l.id === id ? { ...l, cantidad: Math.min(n, tope(l.existencia) || 1) } : l));
}

export const quitarDelCarrito = (carrito, id) => carrito.filter((l) => l.id !== id);
export const unidades = (carrito) => carrito.reduce((s, l) => s + l.cantidad, 0);
export const subtotal = (carrito) => Math.round(carrito.reduce((s, l) => s + l.precio * l.cantidad, 0) * 100) / 100;

/** Lo que se manda a revisar_carrito_tienda. */
export const itemsParaRevisar = (carrito) =>
  carrito.slice(0, MAX_LINEAS).map((l) => ({ id: l.id, cantidad: l.cantidad, precio: l.precio }));

/** Lee el carrito guardado sin fiarse de él (lo pudo tocar cualquiera). */
export function carritoGuardado(texto) {
  try {
    const a = JSON.parse(texto || '[]');
    if (!Array.isArray(a)) return [];
    return a
      .filter((l) => l && typeof l.id === 'string' && Number(l.cantidad) >= 1)
      .slice(0, MAX_LINEAS)
      .map((l) => ({ ...lineaDeProducto(l, Math.min(Math.floor(Number(l.cantidad)), MAX_POR_LINEA)) }));
  } catch {
    return [];
  }
}

/**
 * Aplica la revisión del servidor. Devuelve el carrito con los datos de HOY y
 * la lista de cambios para enseñarlos ANTES de mandar nada:
 *   retirada  — ya no está en la tienda (se quita)
 *   agotada   — no queda (se quita)
 *   cantidad  — hay menos de lo que pidió (se baja a lo que hay)
 *   precio    — cambió el precio (se pone el de hoy)
 */
export function aplicarRevision(carrito, revision) {
  const porId = new Map((revision?.items || []).map((r) => [r.id, r]));
  const cambios = [];
  const nuevo = [];
  for (const l of carrito) {
    const r = porId.get(l.id);
    if (!r || !r.publicado) { cambios.push({ id: l.id, tipo: 'retirada', descripcion: l.descripcion }); continue; }
    const hay = tope(r.existencia);
    if (hay === 0) { cambios.push({ id: l.id, tipo: 'agotada', descripcion: r.descripcion || l.descripcion }); continue; }
    const linea = { ...l, descripcion: r.descripcion || l.descripcion, codigo: r.codigo || l.codigo, existencia: Number(r.existencia), slug: r.slug || l.slug, imagen_url: r.imagen_url ?? l.imagen_url };
    if (Number(r.precio) !== Number(l.precio)) {
      cambios.push({ id: l.id, tipo: 'precio', descripcion: linea.descripcion, antes: Number(l.precio), ahora: Number(r.precio) });
      linea.precio = Number(r.precio);
    }
    if (l.cantidad > hay) {
      cambios.push({ id: l.id, tipo: 'cantidad', descripcion: linea.descripcion, antes: l.cantidad, ahora: hay });
      linea.cantidad = hay;
    }
    nuevo.push(linea);
  }
  return { carrito: nuevo, cambios };
}

// ── WhatsApp ────────────────────────────────────────────────
export const ENTREGAS = {
  retiro: 'Retiro en tienda',
  envio: 'Envío a mi ciudad (el costo se confirma aparte)',
};

export const formatoRD = (n) =>
  `RD$ ${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function mensajeSolicitud({ tienda, carrito, entrega }) {
  const lineas = carrito.map((l, i) =>
    `${i + 1}. ${l.descripcion}\n   Código: ${l.codigo} · Cantidad: ${l.cantidad} · ${formatoRD(l.precio)} c/u`);
  return [
    `Hola${tienda ? ` ${tienda}` : ''}, quiero hacer una solicitud de pedido desde la tienda en línea:`,
    '',
    ...lineas,
    '',
    `Subtotal: ${formatoRD(subtotal(carrito))}`,
    `Entrega: ${ENTREGAS[entrega] || ENTREGAS.retiro}`,
    '',
    'Sé que esto es una solicitud: no confirma la compra ni separa las piezas. Quedo atento a su confirmación.',
  ].join('\n');
}

/** wa.me con el número de la tienda (10 dígitos de RD → con el 1 delante). */
export function urlWhatsApp(telefono, texto) {
  const d = String(telefono || '').replace(/\D/g, '');
  if (d.length < 10) return '';
  const n = d.length === 10 ? `1${d}` : d;
  return `https://wa.me/${n}?text=${encodeURIComponent(texto || '')}`;
}

/** Teléfono de RD para el aviso: 809/829/849 + 7 dígitos (con o sin el 1). */
export function telefonoValido(t) {
  const d = String(t || '').replace(/\D/g, '');
  return (d.length === 10 && /^(809|829|849)/.test(d)) || (d.length === 11 && /^1(809|829|849)/.test(d));
}
