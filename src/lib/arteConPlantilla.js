// =====================================================================
// Arte gratis con plantilla (05/12/2026)
// ---------------------------------------------------------------------
// Lógica pura del arte que se dibuja en el navegador con código (canvas):
// foto real recortada, título, precio de catálogo, logo y teléfono. No llama a
// ninguna IA de imágenes: cada pieza cuesta US$0. No escribe en la base ni publica;
// solo se descarga. El flujo actual (Hermes → Comercial-Creativo) no cambia.
// Aquí no hay imports: se prueba en Node sin navegador.
// =====================================================================

export const FORMATOS = {
  historia: { nombre: 'Historia / Reel (9:16)', ancho: 1080, alto: 1920 },
  post: { nombre: 'Post (4:5)', ancho: 1080, alto: 1350 },
  cuadrado: { nombre: 'Cuadrado (1:1)', ancho: 1080, alto: 1080 },
};

// Fondo liso + un color de acento (precio, palabra del título, cinta).
export const PALETAS = [
  { nombre: 'Noche', fondo: '#0F172A', acento: '#F59E0B' },
  { nombre: 'Rojo', fondo: '#B91C1C', acento: '#FDE047' },
  { nombre: 'Blanco', fondo: '#F8FAFC', acento: '#DC2626' },
  { nombre: 'Azul', fondo: '#1E3A8A', acento: '#22D3EE' },
  { nombre: 'Negro', fondo: '#000000', acento: '#84CC16' },
];

// Palabras del catálogo que no sirven de titular (medidas, colores, relleno).
const RELLENO = new Set(['DE', 'DEL', 'LA', 'EL', 'LOS', 'LAS', 'PARA', 'CON', 'Y', 'A', 'EN', 'PC', 'UND', 'UNID', 'JGO', 'JUEGO',
  'NEGRO', 'NEGRA', 'ROJO', 'ROJA', 'AZUL', 'BLANCO', 'BLANCA', 'GRIS', 'VERDE', 'AMARILLO', 'NIQUELADO', 'CROMADO', 'GENERICO', 'GENERICA']);

/** Título sugerido: las 2–3 primeras palabras con sentido de la descripción, en 2 renglones. */
export function tituloSugerido(descripcion = '') {
  const palabras = String(descripcion).toUpperCase().replace(/[^A-ZÁÉÍÓÚÑÜ0-9 /-]/g, ' ').split(/\s+/)
    .filter((p) => p && !RELLENO.has(p) && !/\d/.test(p) && p.length > 1);
  return partirEnLineas(palabras.slice(0, 3).join(' '));
}

/** Máximo 3 palabras fuertes, partidas en 2 renglones como mucho. */
export function partirEnLineas(texto = '', maxPalabras = 3) {
  const ps = String(texto).trim().split(/\s+/).filter(Boolean).slice(0, maxPalabras);
  if (ps.length <= 1) return ps;
  if (ps.length === 2) return [ps[0], ps[1]];
  // 3 palabras: la línea más corta arriba si así quedan más parejas.
  const a = [`${ps[0]} ${ps[1]}`, ps[2]];
  const b = [ps[0], `${ps[1]} ${ps[2]}`];
  const dif = (l) => Math.abs(l[0].length - l[1].length);
  return dif(a) <= dif(b) ? a : b;
}

/** Precio de catálogo SIN retocar: los centavos solo se quitan si son .00. */
export function precioTexto(precio) {
  const n = Number(precio);
  if (!Number.isFinite(n) || n <= 0) return '';
  const centavos = Math.round(n * 100) % 100 !== 0;
  return `RD$${n.toLocaleString('en-US', { minimumFractionDigits: centavos ? 2 : 0, maximumFractionDigits: 2 })}`;
}

/** Negro o blanco, lo que se lea mejor sobre ese color. */
export function textoSobre(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return '#FFFFFF';
  const n = parseInt(m[1], 16);
  const lin = (c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return L > 0.45 ? '#111827' : '#FFFFFF';
}

/**
 * Dónde va cada cosa. Reglas de la casa: logo arriba, teléfono abajo SIEMPRE,
 * el producto es lo más grande y el precio se ve de un vistazo.
 */
export function distribucion(formato = 'post', { bullets = 0 } = {}) {
  const f = FORMATOS[formato] || FORMATOS.post;
  const W = f.ancho, H = f.alto, m = Math.round(W * 0.06);
  const alto = (p) => Math.round(H * p);
  const logo = { x: m, y: m, w: W - 2 * m, h: alto(formato === 'historia' ? 0.06 : 0.085) };
  const titulo = { x: m, y: logo.y + logo.h + alto(0.02), w: W - 2 * m, h: alto(formato === 'historia' ? 0.15 : formato === 'post' ? 0.17 : 0.19) };
  const cinta = { x: m, y: titulo.y + titulo.h + alto(0.008), w: W - 2 * m, h: alto(formato === 'historia' ? 0.035 : 0.045) };
  const telefono = { x: 0, y: H - alto(formato === 'historia' ? 0.07 : 0.09), w: W, h: alto(formato === 'historia' ? 0.07 : 0.09) };
  const precio = { x: m, y: telefono.y - alto(formato === 'historia' ? 0.09 : 0.11) - alto(0.015), w: W - 2 * m, h: alto(formato === 'historia' ? 0.09 : 0.11) };
  const listaAlto = formato === 'historia' && bullets > 0 ? alto(0.035) * bullets + alto(0.01) : 0;
  const lista = { x: m, y: precio.y - listaAlto - alto(0.01), w: W - 2 * m, h: listaAlto };
  const yProd = cinta.y + cinta.h + alto(0.02);
  const producto = { x: m, y: yProd, w: W - 2 * m, h: (listaAlto ? lista.y : precio.y) - alto(0.015) - yProd };
  return { ancho: W, alto: H, margen: m, logo, titulo, cinta, producto, lista, precio, telefono };
}

/** El tamaño de letra más grande (entre min y max) con el que el texto cabe en el ancho. */
export function ajustarFuente(medir, texto, anchoMax, tamMax, tamMin = 12) {
  let lo = tamMin, hi = tamMax, mejor = tamMin;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (medir(texto, mid) <= anchoMax) { mejor = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return mejor;
}

/** Rectángulo donde cabe la imagen sin deformarla, centrada. */
export function encajar(iw, ih, caja) {
  if (!iw || !ih) return { ...caja };
  const s = Math.min(caja.w / iw, caja.h / ih);
  const w = Math.round(iw * s), h = Math.round(ih * s);
  return { x: Math.round(caja.x + (caja.w - w) / 2), y: Math.round(caja.y + (caja.h - h) / 2), w, h };
}

/**
 * Caja de lo que no es transparente (RGBA plano). Al quitar el fondo la foto queda
 * del mismo tamaño con mucho borde vacío: se recorta para que el producto llene su sitio.
 * Sin nada visible → null.
 */
export function cajaVisible(rgba, ancho, alto, umbral = 16, margen = 0.02) {
  let x0 = ancho, y0 = alto, x1 = -1, y1 = -1;
  for (let y = 0; y < alto; y++) {
    for (let x = 0; x < ancho; x++) {
      if (rgba[(y * ancho + x) * 4 + 3] > umbral) {
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  const mx = Math.round((x1 - x0 + 1) * margen), my = Math.round((y1 - y0 + 1) * margen);
  const x = Math.max(0, x0 - mx), y = Math.max(0, y0 - my);
  return { x, y, w: Math.min(ancho, x1 + mx + 1) - x, h: Math.min(alto, y1 + my + 1) - y };
}

export function nombreArchivo(codigo, formato) {
  const c = String(codigo || 'pieza').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'pieza';
  return `arte-${c}-${formato}.png`;
}

// ---------------------------------------------------------------------
// Aviso de saldo de OpenAI. OpenAI no deja leer el saldo prepagado con la llave
// de la app; lo que sí se sabe es si el último trabajo falló por falta de crédito.
// ---------------------------------------------------------------------
const SIN_CREDITO = /credit_balance_exhausted|insufficient_quota|no credits remaining|exceeded your current quota/i;

/**
 * { sinCredito, desde, trabajo } con los trabajos de equipo_panel(). Se apaga solo
 * cuando un trabajo termina bien DESPUÉS del fallo (señal de que ya hay saldo).
 */
export function estadoSaldoOpenAI(trabajos = []) {
  const terminados = (trabajos || []).filter((t) => t?.terminado_en && ['completed', 'failed'].includes(t.estado))
    .sort((a, b) => new Date(b.terminado_en) - new Date(a.terminado_en));
  for (const t of terminados) {
    if (t.estado === 'completed') return { sinCredito: false, desde: null, trabajo: null };
    if (SIN_CREDITO.test(String(t.error || ''))) return { sinCredito: true, desde: t.terminado_en, trabajo: t.titulo || null };
  }
  return { sinCredito: false, desde: null, trabajo: null };
}
