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

// ---------------------------------------------------------------------
// (06/12/2026) Título en pregunta, como el arte de Hermes: «¿TE SIRVE / ESTA BASE?».
// El nombre de la pieza (la primera palabra fuerte) decide ESTE/ESTA/ESTOS/ESTAS;
// el resto del título sugerido pasa a la cinta de abajo para que se sepa qué es.
// ---------------------------------------------------------------------
export const ACENTO_RENGLON2 = '__renglon2'; // «palabra en color» = todo el 2º renglón

// Femeninas que no terminan en A, y masculinas que sí.
const FEMENINAS = new Set(['BASE', 'LLAVE', 'CLAVE', 'LUZ', 'MOTO', 'MANO', 'FOTO', 'POLEA', 'NARIZ', 'CRUZ', 'RED', 'PARED', 'FUENTE', 'NAVE', 'CORRIENTE', 'TECLA']);
const MASCULINAS_A = new Set(['SISTEMA', 'PROBLEMA', 'DIA', 'MAPA', 'CLIMA', 'TEMA', 'PROGRAMA', 'PLANETA', 'IDIOMA', 'ESQUEMA', 'DIAGRAMA', 'PIJAMA', 'SOFA', 'RADIOGRAMA']);

/** «este», «esta», «estos» o «estas» según el nombre (en mayúsculas). */
export function demostrativo(nombre = '') {
  let n = String(nombre).toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-ZÑ]/g, '');
  if (!n) return 'ESTE';
  const plural = n.length > 3 && /S$/.test(n) && !/(IS|US)$/.test(n);
  if (plural) n = /CES$/.test(n) ? `${n.slice(0, -3)}Z` : /[^AEIOU]ES$/.test(n) && !FEMENINAS.has(n.slice(0, -1)) ? n.slice(0, -2) : n.slice(0, -1);
  const fem = FEMENINAS.has(n) || (!MASCULINAS_A.has(n) && (/A$/.test(n) || /(CION|SION|DAD|TUD|UMBRE)$/.test(n)));
  return plural ? (fem ? 'ESTAS' : 'ESTOS') : (fem ? 'ESTA' : 'ESTE');
}

/** { lineas, acento, subtitulo } para el título en pregunta; sin palabras fuertes → null. */
export function tituloPregunta(descripcion = '') {
  const palabras = tituloSugerido(descripcion).join(' ').split(' ').filter(Boolean);
  if (!palabras.length) return null;
  const [nombre, ...resto] = palabras;
  const este = demostrativo(nombre);
  return { lineas: [/S$/.test(este) ? '¿TE SIRVEN' : '¿TE SIRVE', `${este} ${nombre}?`], acento: ACENTO_RENGLON2, subtitulo: resto.join(' ') };
}

/** ¿Esta palabra del renglón i va en el color de acento? (sin contar ¿?¡!.,) */
export function vaEnColor(acento, palabra, renglon) {
  if (!acento) return false;
  if (acento === ACENTO_RENGLON2) return renglon === 1;
  const limpia = (t) => String(t).toUpperCase().replace(/[¿?¡!.,:;]/g, '');
  return limpia(palabra) === limpia(acento);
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

// ---------------------------------------------------------------------
// (06/12/2026) Estilo «Como tus piezas»: el de las piezas modelo del
// Comercial-Creativo (fondo oscuro con brillo al centro, rayos de luz, podio,
// título grueso en itálica con una palabra en color, cinta «YA DISPONIBLE» y
// pie con el teléfono). Los colores se sacan de las piezas modelo de la empresa.
// ---------------------------------------------------------------------
export const ESTILO_PIEZAS_BASE = { nombre: 'De tus piezas', fondo: '#061238', brillo: '#1D4ED8', acento: '#FF8A00' };

const hexDe = (r, g, b) => `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
const rgbDe = (hex) => { const n = parseInt(String(hex).replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };

/** Mezcla dos colores: t=0 → a, t=1 → b. */
export function mezclar(a, b, t) {
  const x = rgbDe(a), y = rgbDe(b);
  return hexDe(...x.map((v, i) => v + (y[i] - v) * t));
}

function hsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? ((g - b) / d + (g < b ? 6 : 0)) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s, l };
}
const distHue = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };

/**
 * Paleta de las piezas modelo a partir de sus píxeles (RGBA plano, varias fotos
 * juntas). fondo = el oscuro con color que más se repite; brillo = ese mismo tono
 * más claro; acento = el color vivo más repetido de OTRO tono (el naranja/amarillo
 * de los títulos). Si no hay de dónde sacar, la base.
 */
export function paletaDeMuestras(rgba) {
  const n = Math.floor((rgba?.length || 0) / 4);
  if (!n) return { ...ESTILO_PIEZAS_BASE };
  const cubos = (filtro) => {
    const m = new Map();
    for (let i = 0; i < n; i++) {
      const r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2], a = rgba[i * 4 + 3];
      if (a < 200) continue;
      const c = hsl(r, g, b);
      if (!filtro(c)) continue;
      const k = Math.floor(c.h / 20);
      const v = m.get(k) || { n: 0, r: 0, g: 0, b: 0, h: 0 };
      v.n++; v.r += r; v.g += g; v.b += b; v.h += c.h;
      m.set(k, v);
    }
    let mejor = null;
    for (const v of m.values()) if (!mejor || v.n > mejor.n) mejor = v;
    return mejor && mejor.n >= n * 0.02 ? { hex: hexDe(mejor.r / mejor.n, mejor.g / mejor.n, mejor.b / mejor.n), h: mejor.h / mejor.n } : null;
  };
  const oscuro = cubos((c) => c.l < 0.28 && c.l > 0.04 && c.s > 0.35);
  if (!oscuro) return { ...ESTILO_PIEZAS_BASE };
  const vivo = cubos((c) => c.s > 0.6 && c.l > 0.42 && c.l < 0.72 && distHue(c.h, oscuro.h) > 60);
  const fondo = mezclar(oscuro.hex, '#000000', 0.25);
  // El brillo del centro: el mismo tono del fondo, claro y vivo (como el resplandor de las piezas).
  return { nombre: 'De tus piezas', fondo, brillo: hexDeHsl(oscuro.h, 0.8, 0.42), acento: vivo ? vivo.hex : ESTILO_PIEZAS_BASE.acento };
}

function hexDeHsl(h, s, l) {
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return hexDe(f(0) * 255, f(8) * 255, f(4) * 255);
}

/** Las paletas sencillas también sirven en el estilo de las piezas (brillo = fondo aclarado). */
export const comoPaletaPiezas = (p) => ({ nombre: p.nombre, fondo: p.fondo, brillo: mezclar(p.fondo, '#FFFFFF', 0.3), acento: p.acento });

/**
 * Dónde va cada cosa en el estilo de las piezas: logo grande arriba, título,
 * subtítulo, producto sobre el podio (lo más grande), precio, cinta y pie.
 */
export function distribucionPiezas(formato = 'post', { bullets = 0, subtitulo = true } = {}) {
  const f = FORMATOS[formato] || FORMATOS.post;
  const W = f.ancho, H = f.alto, m = Math.round(W * 0.06);
  const hi = formato === 'historia';
  const alto = (p) => Math.round(H * p);
  // (06/12/2026) Más espacio para el producto: logo y título un poco más bajos y,
  // sin marca escrita, su renglón no ocupa lugar.
  const logo = { x: m, y: alto(0.02), w: W - 2 * m, h: alto(hi ? 0.095 : 0.12) };
  const titulo = { x: m, y: logo.y + logo.h + alto(0.008), w: W - 2 * m, h: alto(hi ? 0.14 : 0.16) };
  const sub = { x: m, y: titulo.y + titulo.h + alto(0.004), w: W - 2 * m, h: subtitulo ? alto(hi ? 0.028 : 0.036) : 0 };
  const pie = { x: 0, y: H - alto(hi ? 0.06 : 0.08), w: W, h: alto(hi ? 0.06 : 0.08) };
  const cinta = { x: Math.round(W * 0.18), y: pie.y - alto(hi ? 0.045 : 0.058) - alto(0.01), w: Math.round(W * 0.64), h: alto(hi ? 0.045 : 0.058) };
  const precio = { x: m, y: cinta.y - alto(hi ? 0.07 : 0.085) - alto(0.006), w: W - 2 * m, h: alto(hi ? 0.07 : 0.085) };
  const listaAlto = hi && bullets > 0 ? alto(0.032) * bullets + alto(0.01) : 0;
  const lista = { x: m, y: precio.y - listaAlto - alto(0.008), w: W - 2 * m, h: listaAlto };
  const yProd = sub.y + sub.h + alto(0.01);
  const finProd = (listaAlto ? lista.y : precio.y) - alto(0.004);
  const producto = { x: Math.round(W * 0.04), y: yProd, w: W - 2 * Math.round(W * 0.04), h: finProd - yProd };
  return { ancho: W, alto: H, margen: m, logo, titulo, subtitulo: sub, producto, lista, precio, cinta, pie };
}

/**
 * (06/12/2026) Como cajaVisible, pero sin los puntitos sueltos que deja el quitador
 * de fondo lejos de la pieza (la base X-1373 traía un 20% de alto casi vacío arriba
 * y salía chiquita). Desde cada borde se quitan filas/columnas mientras lo quitado
 * no pase de `resto` (fracción de todo lo visible).
 */
export function cajaPrincipal(rgba, ancho, alto, { umbral = 16, resto = 0.004, margen = 0.02 } = {}) {
  const filas = new Float64Array(alto), cols = new Float64Array(ancho);
  let total = 0;
  for (let y = 0; y < alto; y++) {
    for (let x = 0; x < ancho; x++) {
      if (rgba[(y * ancho + x) * 4 + 3] > umbral) { filas[y]++; cols[x]++; total++; }
    }
  }
  if (!total) return null;
  const tope = total * resto;
  const recorta = (v) => {
    let i0 = 0, i1 = v.length - 1, s0 = 0, s1 = 0;
    while (i0 < i1 && (v[i0] === 0 || s0 + v[i0] <= tope)) s0 += v[i0++];
    while (i1 > i0 && (v[i1] === 0 || s1 + v[i1] <= tope)) s1 += v[i1--];
    return [i0, i1];
  };
  const [y0, y1] = recorta(filas), [x0, x1] = recorta(cols);
  const mx = Math.round((x1 - x0 + 1) * margen), my = Math.round((y1 - y0 + 1) * margen);
  const x = Math.max(0, x0 - mx), y = Math.max(0, y0 - my);
  return { x, y, w: Math.min(ancho, x1 + mx + 1) - x, h: Math.min(alto, y1 + my + 1) - y };
}

/** Números «al azar» fijos (luces del fondo): el dibujo no cambia en cada repintado. */
export function semillas(cantidad, semilla = 7) {
  let s = semilla >>> 0;
  return Array.from({ length: cantidad }, () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; });
}

// ---------------------------------------------------------------------
// (06/12/2026) Piezas cromadas o claras: el quitador de fondo las deja casi
// transparentes (X-1380: 66% del producto; una goma o una batería: 3-4%). Se
// mide y, si pasa del límite, se rellena por dentro con la foto original.
// ---------------------------------------------------------------------
// (06/12/2026 tarde) 0.35 → 0.25: la base X-1373 (cromada) midió 0.31 y salía transparente.
export const LIMITE_SOLIDO = 0.25;

/** Qué parte de lo visible quedó semitransparente (alfa entre 17 y 229). */
export function fraccionSemitransparente(rgba) {
  let vis = 0, parcial = 0;
  for (let i = 3; i < rgba.length; i += 4) { const a = rgba[i]; if (a > 16) { vis++; if (a < 230) parcial++; } }
  return vis ? parcial / vis : 0;
}

/**
 * Rellena el producto por dentro: lo de AFUERA es lo casi transparente que se
 * alcanza desde el borde de la foto; todo lo demás queda opaco con el color de la
 * foto original. Una franja de `borde` px pegada a lo de afuera conserva el
 * recorte suave (sin filo blanco). Cambia `rec` en el sitio.
 */
export function rellenarContorno(rec, orig, w, h, { umbral = 24, borde = 2 } = {}) {
  const fuera = new Uint8Array(w * h);
  const pila = [];
  const empuja = (i) => { if (!fuera[i] && rec[i * 4 + 3] <= umbral) { fuera[i] = 1; pila.push(i); } };
  for (let x = 0; x < w; x++) { empuja(x); empuja((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { empuja(y * w); empuja(y * w + w - 1); }
  while (pila.length) {
    const i = pila.pop(), x = i % w, y = (i / w) | 0;
    if (x > 0) empuja(i - 1); if (x < w - 1) empuja(i + 1);
    if (y > 0) empuja(i - w); if (y < h - 1) empuja(i + w);
  }
  // Distancia (en pasos) a lo de afuera, hasta `borde`.
  const dist = new Uint8Array(w * h).fill(255);
  let frente = [];
  for (let i = 0; i < w * h; i++) if (fuera[i]) { dist[i] = 0; frente.push(i); }
  for (let d = 1; d <= borde && frente.length; d++) {
    const sig = [];
    for (const i of frente) {
      const x = i % w, y = (i / w) | 0;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
        if (j >= 0 && dist[j] === 255) { dist[j] = d; sig.push(j); }
      }
    }
    frente = sig;
  }
  for (let i = 0; i < w * h; i++) {
    if (dist[i] <= borde) continue; // afuera o en la franja del borde: tal cual
    rec[i * 4] = orig[i * 4]; rec[i * 4 + 1] = orig[i * 4 + 1]; rec[i * 4 + 2] = orig[i * 4 + 2]; rec[i * 4 + 3] = 255;
  }
  return rec;
}

// ---------------------------------------------------------------------
// (06/12/2026) «Mandar a publicar»: el arte de plantilla sigue el camino de
// siempre (Paso 3, «Publicar una promoción»). Si Hermes no escribió los textos
// de esa pieza, se arman aquí con el precio de catálogo (sin IA, US$0).
// ---------------------------------------------------------------------
const titulo1 = (t) => String(t || '').trim().toLowerCase().replace(/(^|\s)\S/g, (m) => m.toUpperCase());

export function textosPlantilla({ descripcion = '', precio, telefono = '', empresa = '' } = {}) {
  const pieza = titulo1(descripcion);
  const p = precioTexto(precio);
  const linPrecio = p ? `Precio: ${p}` : '';
  const contacto = telefono ? `Escríbenos al ${telefono} o pasa por la tienda.` : 'Escríbenos o pasa por la tienda.';
  const tag = titulo1(empresa).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]/g, '');
  const tags = tag ? `#${tag} #RepuestosDeMotos` : '#RepuestosDeMotos';
  const corto = [`${pieza}${p ? ` · ${p}` : ''}`, contacto].join('\n');
  return {
    facebook: [`✅ Ya disponible: ${pieza}`, linPrecio, contacto].filter(Boolean).join('\n'),
    instagram: [`✅ Ya disponible: ${pieza}`, linPrecio, contacto, tags].filter(Boolean).join('\n'),
    tiktok: `${corto}\n${tags}`,
    youtube: corto,
  };
}

/** La hora de salida de una de las de hoy, como la quiere el Paso 3 ("2026-12-06T13:00"). */
export const programarPara = (fecha, hora) => (fecha && hora ? `${fecha}T${String(hora).slice(0, 5)}` : null);

// ---------------------------------------------------------------------
// (06/12/2026) Del video de tendencias 2027: prueba social REAL en el arte y
// textos que digan para qué moto sirve (así te encuentran Google y las IA).
// Los datos vienen de equipo_datos_arte (sql/equipo_datos_arte.sql).
// ---------------------------------------------------------------------
export const MINIMO_SELLO_VENDIDOS = 10; // con menos, el número no ayuda

/** Sello «+70 VENDIDAS EN 30 DÍAS» (redondeado hacia abajo, nunca de más); poco → null. */
export function selloVendidos(vendidos, descripcion = '') {
  const n = Math.floor(Number(vendidos) || 0);
  if (n < MINIMO_SELLO_VENDIDOS) return null;
  const nombre = tituloSugerido(descripcion).join(' ').split(' ')[0] || '';
  const fem = /^ESTA/.test(demostrativo(nombre));
  return { grande: n >= 20 ? `+${Math.floor(n / 10) * 10}` : String(n), chico: [fem ? 'VENDIDAS' : 'VENDIDOS', 'EN 30 DÍAS'] };
}

/** «🏍️ Sirve para: Bajaj Platina y Ecospeed Xpress.» (hasta 4 motos); sin motos → ''. */
export function lineaParaQueMoto(modelos = []) {
  const ms = [...new Set((Array.isArray(modelos) ? modelos : []).map((m) => titulo1(m)).filter(Boolean))];
  if (!ms.length) return '';
  const vis = ms.slice(0, 4);
  const lista = ms.length > 4 ? `${vis.join(', ')} y más`
    : vis.length === 1 ? vis[0] : `${vis.slice(0, -1).join(', ')} y ${vis[vis.length - 1]}`;
  return `🏍️ Sirve para: ${lista}.`;
}

/** Pone la línea de motos debajo del primer renglón de cada texto (si no la tiene ya). */
export function conParaQueMoto(textos = {}, linea = '') {
  if (!linea) return textos;
  const out = { ...textos };
  for (const [red, t] of Object.entries(textos)) {
    if (typeof t !== 'string' || !t.trim() || t.includes('Sirve para:')) continue;
    const i = t.indexOf('\n');
    out[red] = i < 0 ? `${t}\n${linea}` : `${t.slice(0, i)}\n${linea}${t.slice(i)}`;
  }
  return out;
}
