// =====================================================================
// Videos IA (12/12/2026) — la lógica que comparten la pantalla y el motor
// ---------------------------------------------------------------------
// Sin imports a propósito: la usan React (src/) y el worker de la PC
// (scripts/videosIA/motor.mjs). Nada aquí habla con la base ni con
// ElevenLabs: son cuentas puras y por eso tienen pruebas.
//
// La idea central del guion: NO se adivina qué pieza dice la voz buscando
// palabras en el texto (plurales, «doscientos», nombres repetidos fallan).
// El guion se arma por FRAGMENTOS, cada uno atado a su escena; al unirlos
// se sabe el carácter exacto donde empieza cada pieza, y ElevenLabs
// devuelve el segundo de cada carácter. Ese cruce es exacto.
// =====================================================================

export const FORMATOS = {
  vertical: { ancho: 1080, alto: 1920, nombre: 'Vertical 9:16 (Reels, TikTok, Estados)' },
  cuadrado: { ancho: 1080, alto: 1080, nombre: 'Cuadrado 1:1' },
  horizontal: { ancho: 1920, alto: 1080, nombre: 'Horizontal 16:9' },
};

export const VISTAS = {
  lateral_der: 'Lateral derecha',
  lateral_izq: 'Lateral izquierda',
  frontal: 'Frontal',
  trasera: 'Trasera',
  principal: 'Principal',
  otra: 'Otra',
};

// Los estados de un video, en el orden en que pasan.
export const ESTADOS_VIDEO = {
  borrador: { txt: 'Borrador', cls: 'bg-slate-100 text-slate-600' },
  pendiente: { txt: 'En cola', cls: 'bg-amber-100 text-amber-700' },
  generando_guion: { txt: 'Generando guion', cls: 'bg-sky-100 text-sky-700' },
  generando_narracion: { txt: 'Grabando la voz', cls: 'bg-sky-100 text-sky-700' },
  narracion_lista: { txt: 'Voz lista', cls: 'bg-indigo-100 text-indigo-700' },
  preparando_fotos: { txt: 'Preparando fotos', cls: 'bg-sky-100 text-sky-700' },
  renderizando: { txt: 'Armando el video', cls: 'bg-violet-100 text-violet-700' },
  completado: { txt: 'Listo', cls: 'bg-emerald-100 text-emerald-700' },
  pendiente_aprobacion: { txt: 'En el Paso 3', cls: 'bg-fuchsia-100 text-fuchsia-700' },
  publicado: { txt: 'Publicado', cls: 'bg-emerald-600 text-white' },
  error: { txt: 'Error', cls: 'bg-red-100 text-red-700' },
  cancelado: { txt: 'Cancelado', cls: 'bg-slate-200 text-slate-500' },
};
export const ESTADOS_TRABAJANDO = ['pendiente', 'generando_guion', 'generando_narracion', 'preparando_fotos', 'renderizando'];

// La voz que sonó bien en el prototipo (Pruss-ElevenLabs.mp4).
export const VOZ_PREDETERMINADA = {
  proveedor: 'elevenlabs',
  voz_id: 'UcpB3f4Ne4RRTJYYSYto',
  voz_nombre: 'Veronica - Warm Latin American Spanish',
  modelo: 'eleven_multilingual_v2',
  stability: 0.42,
  similarity_boost: 0.78,
  speed: 0.97,
};

export const MAX_ESCENAS = 8;

// ── Coordenadas ──────────────────────────────────────────────────────
// Se guardan de 0 a 1 respecto a la foto ORIGINAL: valen igual a cualquier
// tamaño. 5 decimales = una décima de píxel en una foto de 4000 px.
const r5 = (n) => Math.round(Number(n) * 100000) / 100000;
const entre01 = (n) => Math.min(1, Math.max(0, r5(n)));

export function normalizarPunto([x, y], ancho, alto) {
  return [entre01(x / ancho), entre01(y / alto)];
}
export function normalizarPoligonos(poligonos, ancho, alto) {
  return (poligonos || [])
    .map((p) => (p || []).map((pt) => normalizarPunto(pt, ancho, alto)))
    .filter((p) => p.length >= 3);
}
export function aPixeles(poligonos, ancho, alto) {
  return (poligonos || []).map((p) => p.map(([x, y]) => [x * ancho, y * alto]));
}
/** Un polígono es válido si tiene 3+ puntos dentro de 0..1 y área. */
export function poligonoValido(p) {
  if (!Array.isArray(p) || p.length < 3) return false;
  if (!p.every((pt) => Array.isArray(pt) && pt.length === 2 && pt.every((v) => Number.isFinite(v) && v >= 0 && v <= 1))) return false;
  return Math.abs(area(p)) > 1e-6;
}
export function area(p) {
  let s = 0;
  for (let i = 0; i < p.length; i += 1) {
    const [x1, y1] = p[i];
    const [x2, y2] = p[(i + 1) % p.length];
    s += x1 * y2 - x2 * y1;
  }
  return s / 2;
}
/** El centro de los polígonos: punto de la línea por defecto. */
export function centroDe(poligonos) {
  const pts = (poligonos || []).flat();
  if (!pts.length) return [0.5, 0.5];
  const [sx, sy] = pts.reduce(([a, b], [x, y]) => [a + x, b + y], [0, 0]);
  return [r5(sx / pts.length), r5(sy / pts.length)];
}

// ── Números en letras (la voz dice «doscientos», la pantalla «200») ──
const UNIDADES = ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez',
  'once', 'doce', 'trece', 'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte',
  'veintiuno', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve'];
const DECENAS = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
const CENTENAS = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos'];

export function numeroEnLetras(n) {
  n = Math.trunc(Number(n));
  if (!Number.isFinite(n) || n < 0 || n > 999999) return String(n);
  if (n < 30) return UNIDADES[n];
  if (n < 100) {
    const d = Math.trunc(n / 10);
    const u = n % 10;
    return u ? `${DECENAS[d]} y ${UNIDADES[u]}` : DECENAS[d];
  }
  if (n === 100) return 'cien';
  if (n < 1000) {
    const c = Math.trunc(n / 100);
    const r = n % 100;
    return r ? `${CENTENAS[c]} ${numeroEnLetras(r)}` : CENTENAS[c];
  }
  const m = Math.trunc(n / 1000);
  const r = n % 1000;
  const miles = m === 1 ? 'mil' : `${numeroEnLetras(m).replace(/uno$/, 'un')} mil`;
  return r ? `${miles} ${numeroEnLetras(r)}` : miles;
}

/** «Pruss 200» → «Pruss doscientos»; «CG125» → «CG ciento veinticinco». */
export function paraLaVoz(texto) {
  return String(texto || '')
    .replace(/([A-Za-zÁÉÍÓÚÑáéíóúñ])(\d)/g, '$1 $2')
    .replace(/\b\d{1,6}\b/g, (m) => numeroEnLetras(Number(m)))
    .replace(/\s+/g, ' ')
    .trim();
}

// ── El guion por fragmentos ──────────────────────────────────────────
const FEMENINAS = /(a|as|ión|iones|dad|dades)$/i;
const MASCULINAS_EN_A = /^(sistema|problema|tema|mapa|clima|día|dia)s?$/i;
/** «Farol delantero» → «el farol delantero»; «Gomas» → «las gomas». */
export function conArticulo(nombre) {
  const n = String(nombre || '').replace(/\s+/g, ' ').trim().toLowerCase();
  if (!n) return '';
  const primera = n.split(' ')[0];
  const plural = /s$/.test(primera) && !/(is|us)$/.test(primera);
  const fem = FEMENINAS.test(primera) && !MASCULINAS_EN_A.test(primera);
  const art = fem ? (plural ? 'las' : 'la') : (plural ? 'los' : 'el');
  return `${art} ${n}`;
}

/** Nombre de la empresa sin SRL ni puntos: «REPUESTOS MORLA SRL» → «Repuestos Morla». */
export function nombreComercial(empresa) {
  const n = String(empresa || '').replace(/\b(?:s\.?\s?r\.?\s?l\.?|s\.?\s?a\.?|eirl)\b\.?/gi, '').replace(/\s+/g, ' ').trim();
  return (n || 'nuestra tienda').toLowerCase().replace(/(^|\s)(\p{Ll})/gu, (_m, a, b) => a + b.toUpperCase());
}

/**
 * El guion de arranque (se edita antes de grabar la voz).
 * escenas: [{ nombre }] — una frase por pieza.
 */
export function guionInicial({ moto, empresa, escenas }) {
  const motoVoz = paraLaVoz(moto || 'tu moto');
  const emp = nombreComercial(empresa);
  const articuloMoto = /^(una|un)\s/i.test(motoVoz) ? '' : 'una ';
  return {
    intro: `¿Tienes ${articuloMoto}${motoVoz}? En ${emp} tenemos`,
    piezas: (escenas || []).map((e, i) => (i === 0 ? `${conArticulo(e.nombre)} para tu moto` : conArticulo(e.nombre))),
    cierre: `¡Escríbenos y pide el tuyo en ${emp}!`,
  };
}

/**
 * Une los fragmentos y dice dónde empieza y termina cada uno.
 * Devuelve { texto, intro:[a,b], piezas:[[a,b]...], cierre:[a,b] } (b exclusivo).
 */
export function unirGuion(guion) {
  const piezas = (guion?.piezas || []).map((p) => String(p || '').replace(/\s+/g, ' ').trim());
  let texto = '';
  const tramo = (t) => {
    const a = texto.length;
    texto += t;
    return [a, texto.length];
  };
  const intro = tramo(String(guion?.intro || '').replace(/\s+/g, ' ').trim());
  const pos = [];
  piezas.forEach((p, i) => {
    texto += i === 0 ? (intro[1] > intro[0] ? ' ' : '') : (i === piezas.length - 1 ? ' y ' : ', ');
    pos.push(tramo(p));
  });
  if (piezas.length) texto += '.';
  const c = String(guion?.cierre || '').replace(/\s+/g, ' ').trim();
  if (c) texto += ' ';
  const cierre = tramo(c);
  return { texto, intro, piezas: pos, cierre };
}

/** Caracteres que cobra ElevenLabs (cobra por carácter del texto). */
export const caracteresDe = (guion) => unirGuion(guion).texto.length;

/**
 * Los segundos de cada tramo.
 * alineacion: { characters, character_start_times_seconds, character_end_times_seconds } de ElevenLabs
 *   (o null: se reparte por largo del texto).
 * ajustes: segundos que el dueño movió a mano en la línea de tiempo, uno por pieza.
 * Devuelve { intro:[0,t], piezas:[[t0,t1]...], cierre:[t,fin], duracion }.
 */
export function tiemposDelGuion(guion, { alineacion = null, duracion, ajustes = [] } = {}) {
  const u = unirGuion(guion);
  const largo = u.texto.length || 1;
  const dur = Number(duracion) || 0;
  const inicioDe = (pos) => {
    if (alineacion?.character_start_times_seconds?.length) {
      const arr = alineacion.character_start_times_seconds;
      // El primer carácter que no es espacio del tramo.
      let i = pos;
      while (i < u.texto.length - 1 && /\s/.test(u.texto[i])) i += 1;
      return Number(arr[Math.min(i, arr.length - 1)]) || 0;
    }
    return (pos / largo) * dur;
  };
  const n = u.piezas.length;
  const ini = u.piezas.map(([a], i) => Math.max(0, inicioDe(a) + (Number(ajustes[i]) || 0)));
  const tCierre = u.cierre[1] > u.cierre[0] ? inicioDe(u.cierre[0]) : dur;
  // Nunca hacia atrás: cada pieza empieza después de la anterior.
  for (let i = 1; i < n; i += 1) if (ini[i] < ini[i - 1] + 0.4) ini[i] = ini[i - 1] + 0.4;
  const fin = Math.max(dur, (ini[n - 1] || 0) + 0.8);
  const piezas = ini.map((t, i) => [t, i < n - 1 ? ini[i + 1] : Math.max(t + 0.8, Math.min(tCierre, fin))]);
  return {
    intro: [0, n ? ini[0] : tCierre],
    piezas,
    cierre: [n ? piezas[n - 1][1] : tCierre, fin],
    duracion: fin,
  };
}

/** Qué tramo suena en el segundo t: { tipo: 'intro'|'pieza'|'cierre', k, u } (u = 0..1 dentro del tramo). */
export function tramoEn(t, tiempos) {
  const { piezas } = tiempos;
  for (let k = 0; k < piezas.length; k += 1) {
    const [a, b] = piezas[k];
    if (t >= a && t < b) return { tipo: 'pieza', k, u: (t - a) / Math.max(0.001, b - a), dur: b - a, desde: t - a };
  }
  if (!piezas.length || t < piezas[0][0]) return { tipo: 'intro', k: -1, u: t / Math.max(0.001, tiempos.intro[1]), desde: t };
  return { tipo: 'cierre', k: piezas.length, u: (t - tiempos.cierre[0]) / Math.max(0.001, tiempos.cierre[1] - tiempos.cierre[0]), desde: t - tiempos.cierre[0] };
}

/** La huella de una narración: mismo texto + misma voz + mismos ajustes = mismo audio (no se paga dos veces). */
export function huellaNarracion(texto, voz) {
  const v = voz || {};
  const base = JSON.stringify([String(texto || '').trim(), v.proveedor || 'elevenlabs', v.voz_id || '', v.modelo || '',
    Number(v.stability ?? 0).toFixed(2), Number(v.similarity_boost ?? 0).toFixed(2), Number(v.speed ?? 1).toFixed(2)]);
  // FNV-1a de 64 bits en dos mitades: estable entre el navegador y Node, sin crypto.
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < base.length; i += 1) {
    const c = base.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x5bd1e995) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0') + base.length.toString(16);
}

// ── Lo que se publica ────────────────────────────────────────────────
/**
 * El texto de las redes para el Paso 3. Sin precios cuando hay varias piezas:
 * el Paso 3 compara cualquier «RD$» con el precio de UNA pieza y lo frenaría.
 */
export function textoParaRedes({ moto, empresa, escenas, whatsapp, direccion, conPrecio = false }) {
  const emp = nombreComercial(empresa);
  const lista = (escenas || []).map((e) => `• ${String(e.nombre || '').replace(/\s+/g, ' ').trim()}`).join('\n');
  const precio = conPrecio && escenas?.length === 1 && Number(escenas[0].precio) > 0
    ? `\nRD$${Number(escenas[0].precio).toLocaleString('en-US', { maximumFractionDigits: 2 })}` : '';
  const pie = [whatsapp ? `WhatsApp ${whatsapp}` : '', direccion || ''].filter(Boolean).join(' · ');
  return `¿Tienes una ${moto}? En ${emp} tenemos:\n${lista}${precio}\nDisponible en ${emp}.${pie ? `\n${pie}` : ''}`;
}

/**
 * Elige piezas automáticamente entre las candidatas que da la base
 * (videos_ia_candidatos: ya vienen solo con existencia, foto y relación confirmada).
 * criterio: 'vendidos' | 'alto_inventario' | 'sin_rotacion' | 'no_promocionados'.
 * Una pieza por zona: dos faroles en el mismo video iluminan lo mismo dos veces.
 */
export function elegirAutomatico(candidatas, { criterio = 'vendidos', cantidad = 4 } = {}) {
  const valor = {
    vendidos: (c) => Number(c.vendidos_30d || 0),
    alto_inventario: (c) => Number(c.existencia || 0),
    sin_rotacion: (c) => Number(c.dias_sin_venta ?? 9999),
    no_promocionados: (c) => Number(c.dias_sin_promo ?? 9999),
  }[criterio] || ((c) => Number(c.vendidos_30d || 0));
  const orden = [...(candidatas || [])]
    .filter((c) => Number(c.existencia) > 0 && c.imagen_url)
    .sort((a, b) => valor(b) - valor(a) || String(a.descripcion).localeCompare(String(b.descripcion)));
  const zonas = new Set();
  const salida = [];
  for (const c of orden) {
    if (zonas.has(c.zona_id)) continue;
    zonas.add(c.zona_id);
    salida.push(c);
    if (salida.length >= Math.min(MAX_ESCENAS, cantidad)) break;
  }
  return salida;
}

// ── El diseño de la plantilla «Repuestos iluminados» ─────────────────
// Lo usan el motor (scripts/videosIA/motor.mjs) y la vista previa del
// navegador: así lo que se ve en pantalla es lo que se arma.
export const AZUL_OSCURO = '#071944';
export const AZUL = '#10389c';
export const NARANJA = '#ff8314';
export const CELESTE = '#aec9ff';

/** Corta un nombre en renglones de hasta `max` letras (palabras enteras), a lo sumo `lineas`. */
export function renglones(texto, max, lineas = 3) {
  const palabras = String(texto || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const out = [];
  let actual = '';
  for (const p of palabras) {
    if (!actual) actual = p;
    else if ((actual + ' ' + p).length <= max) actual += ' ' + p;
    else { out.push(actual); actual = p; }
  }
  if (actual) out.push(actual);
  if (out.length > lineas) {
    const resto = out.slice(lineas - 1).join(' ');
    out.length = lineas - 1;
    out.push(resto.length > max ? `${resto.slice(0, max - 1).trimEnd()}…` : resto);
  }
  return out;
}

// El vertical es el prototipo (720×1280) × 1,5. Los otros dos se
// reacomodan con las mismas piezas.
export function disenoDe(formato) {
  const { ancho: W, alto: H } = FORMATOS[formato] || FORMATOS.vertical;
  if (formato === 'horizontal') {
    return {
      W, H,
      fondo: [
        { poly: [[0, 0], [700, 0], [680, 12], [0, 12]], color: AZUL },
        { poly: [[1250, 0], [1920, 0], [1920, 1080], [1190, 1080]], color: AZUL_OSCURO },
        { poly: [[1228, 0], [1250, 0], [1190, 1080], [1168, 1080]], color: NARANJA },
      ],
      logo: { x: 50, y: 34, w: 104, h: 124 },
      empresa: { x: 172, y: 92, tam: 40 }, sub: { x: 173, y: 136, tam: 24 },
      titulo: { x: 600, y: 238, tam: 92, ancho: 1000 },
      moto: { cx: 600, cy: 650, ancho: 960, anchoIntro: [890, 958] },
      tarjeta: { x: 1440, y: 250, w: 400, h: 380, r: 34, borde: 6, foto: [340, 320] },
      linea: (X, Y) => [[X, Y], [1170, Y + 30], [1390, 440], [1440, 440]],
      enInventario: { x: 1300, y: 702, tam: 30 },
      nombre: { x: 1298, y: 760, tam: 56, max: 18, lineas: 2, alto: 60 },
      contador: { x: 1300, y: 1000, tam: 26 },
      barra: { x: 1300, y: 1032, ancho: 560, alto: 10 },
      intro: { cx: 1560, y: [420, 512, 600], tam: [56, 70, 28], ancho: 600 },
      pie: { cx: 1560, y: [690, 740], tam: [34, 24] },
      subtitulos: { cx: 600, y: 1020, tam: 34, max: 44 },
    };
  }
  if (formato === 'cuadrado') {
    return {
      W, H,
      fondo: [
        { poly: [[0, 0], [675, 0], [662, 10], [0, 10]], color: AZUL },
        { poly: [[690, 0], [945, 0], [932, 10], [677, 10]], color: NARANJA },
        { poly: [[0, 790], [1080, 790], [1080, 1080], [0, 1080]], color: AZUL_OSCURO },
        { poly: [[0, 776], [1080, 730], [1080, 792], [0, 792]], color: AZUL_OSCURO },
        { poly: [[0, 766], [1080, 720], [1080, 730], [0, 776]], color: NARANJA },
      ],
      logo: { x: 40, y: 28, w: 84, h: 100 },
      empresa: { x: 142, y: 72, tam: 34 }, sub: { x: 143, y: 108, tam: 20 },
      titulo: { x: 540, y: 172, tam: 64, ancho: 1000 },
      moto: { cx: 540, cy: 455, ancho: 640, anchoIntro: [592, 638] },
      tarjeta: { x: 772, y: 800, w: 270, h: 250, r: 26, borde: 5, foto: [230, 210] },
      linea: (X, Y) => [[X, Y], [1005, Y + 26], [1005, 770], [940, 800]],
      enInventario: { x: 48, y: 830, tam: 22 },
      nombre: { x: 46, y: 872, tam: 44, max: 24, lineas: 2, alto: 48 },
      contador: { x: 48, y: 1010, tam: 20 },
      barra: { x: 48, y: 1036, ancho: 690, alto: 8 },
      intro: { cx: 540, y: [870, 945, 1018], tam: [48, 58, 22], ancho: 1000 },
      pie: { cx: 540, y: [1050, 1050], tam: [24, 0] },
      subtitulos: { cx: 540, y: 690, tam: 26, max: 46 },
    };
  }
  // vertical
  return {
    W, H,
    fondo: [
      { poly: [[0, 0], [675, 0], [646, 14], [0, 14]], color: AZUL },
      { poly: [[690, 0], [945, 0], [916, 14], [661, 14]], color: NARANJA },
      { poly: [[0, 1242], [1080, 1242], [1080, 1920], [0, 1920]], color: AZUL_OSCURO },
      { poly: [[0, 1239], [1080, 1170], [1080, 1265], [0, 1265]], color: AZUL_OSCURO },
      { poly: [[0, 1227], [1080, 1158], [1080, 1172], [0, 1241]], color: NARANJA },
    ],
    logo: { x: 66, y: 57, w: 144, h: 172 },
    empresa: { x: 248, y: 126, tam: 48 }, sub: { x: 249, y: 180, tam: 30 },
    titulo: { x: 540, y: 345, tam: 124, ancho: 1000 },
    moto: { cx: 540, cy: 785, ancho: 915, anchoIntro: [848, 914] },
    tarjeta: { x: 614, y: 1304, w: 362, h: 357, r: 39, borde: 6, foto: [309, 288] },
    linea: (X, Y) => [[X, Y], [990, Y + 42], [990, 1245], [900, 1335]],
    enInventario: { x: 72, y: 1357, tam: 34 },
    nombre: { x: 69, y: 1452, tam: 64, max: 14, lineas: 3, alto: 66 },
    contador: { x: 72, y: 1646, tam: 33 },
    barra: { x: 73, y: 1713, ancho: 933, alto: 11 },
    intro: { cx: 540, y: [1421, 1540, 1700], tam: [82, 100, 37], ancho: 1000 },
    pie: { cx: 540, y: [1790, 1846], tam: [40, 28] },
    subtitulos: { cx: 540, y: 1110, tam: 38, max: 40 },
  };
}

// ── El sonido (lo usan el navegador y el motor de Node) ─────────────
/** Voz + música suave (la del prototipo) + un toque discreto al entrar cada pieza. */
export function mezclar(voz, muestrasTotales, { musica = true, efectos = true, entradas = [], tasa = 24000 } = {}) {
  const TASA = tasa;
  const s = new Float32Array(muestrasTotales);
  let pico = 0;
  for (let i = 0; i < voz.length; i += 1) pico = Math.max(pico, Math.abs(voz[i]));
  const kv = pico ? 0.79 / pico : 1;
  for (let i = 0; i < Math.min(voz.length, s.length); i += 1) s[i] = voz[i] * kv;
  if (musica) {
    const golpe = TASA / 2;
    for (let n = 0, j = 0; n < s.length; n += golpe, j += 1) {
      const hz = [110, 146.83, 164.81, 130.81][Math.floor(j / 6) % 4];
      const arm = [4, 6, 8, 6, 9, 8][j % 6];
      for (let i = 0; i < golpe && n + i < s.length; i += 1) {
        const t = i / TASA;
        s[n + i] += 0.055 * Math.sin(6.283 * hz * t) * Math.exp(-7 * t)
          + 0.075 * Math.sin(6.283 * (58 * t - 1.1 * Math.exp(-60 * t))) * Math.exp(-18 * t)
          + 0.018 * Math.sin(6.283 * hz * arm * t) * Math.exp(-12 * t);
      }
    }
  }
  if (efectos) {
    for (const t0 of entradas) {
      const n = Math.round(t0 * TASA);
      for (let i = 0; i < TASA * 0.18 && n + i < s.length; i += 1) {
        const t = i / TASA;
        s[n + i] += 0.05 * Math.sin(6.283 * 1320 * t) * Math.exp(-28 * t) + 0.03 * Math.sin(6.283 * 1980 * t) * Math.exp(-40 * t);
      }
    }
  }
  return s;
}

// ── De la máscara de Gemini a polígonos del editor (detección automática) ──
// alfa: Uint8Array (w*h, 0..255) de la máscara recortada a la caja;
// box_2d: [ymin, xmin, ymax, xmax] en 0..1000 sobre la foto entera.
// Devuelve polígonos normalizados (0..1 de la foto): el pedazo más grande y
// los que pasen de 25 % de él (una pieza puede verse en dos partes).
const DIRS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];

function componentes(m, w, h) {
  const etiqueta = new Int32Array(w * h).fill(-1);
  const lista = [];
  for (let i = 0; i < w * h; i += 1) {
    if (!m[i] || etiqueta[i] >= 0) continue;
    const id = lista.length;
    const pila = [i];
    etiqueta[i] = id;
    let n = 0;
    let inicio = i;
    while (pila.length) {
      const k = pila.pop();
      n += 1;
      if (k < inicio) inicio = k;
      const x = k % w;
      const y = (k - x) / w;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const X = x + dx;
        const Y = y + dy;
        if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
        const q = Y * w + X;
        if (m[q] && etiqueta[q] < 0) { etiqueta[q] = id; pila.push(q); }
      }
    }
    lista.push({ id, n, inicio });
  }
  return { etiqueta, lista };
}

// Borde exterior por vecindad de Moore, empezando por el píxel de más arriba a la izquierda.
function borde(etiqueta, id, w, h, inicio) {
  const dentro = (x, y) => x >= 0 && y >= 0 && x < w && y < h && etiqueta[y * w + x] === id;
  const x0 = inicio % w;
  const y0 = (inicio - x0) / w;
  const pts = [[x0, y0]];
  let x = x0;
  let y = y0;
  let dir = 7;
  for (let paso = 0; paso < 4 * w * h + 8; paso += 1) {
    let k = 0;
    for (; k < 8; k += 1) {
      const d = (dir + k) % 8;
      if (dentro(x + DIRS[d][0], y + DIRS[d][1])) { dir = d; break; }
    }
    if (k === 8) break;
    x += DIRS[dir][0];
    y += DIRS[dir][1];
    if (x === x0 && y === y0) break;
    pts.push([x, y]);
    dir = (dir + 6) % 8;
  }
  return pts;
}

function simplificar(pts, eps) {
  if (pts.length < 4) return pts;
  const dist = (p, a, b) => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const L = Math.hypot(dx, dy) || 1;
    return Math.abs(dy * p[0] - dx * p[1] + b[0] * a[1] - b[1] * a[0]) / L;
  };
  const dp = (a, b) => {
    let max = 0;
    let idx = -1;
    for (let i = a + 1; i < b; i += 1) {
      const d = dist(pts[i], pts[a], pts[b]);
      if (d > max) { max = d; idx = i; }
    }
    if (max <= eps || idx < 0) return [pts[a]];
    return [...dp(a, idx), ...dp(idx, b)];
  };
  // Contorno cerrado: se parte en el punto más lejano al primero.
  let lejos = 0;
  let dl = -1;
  pts.forEach((p, i) => { const d = Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]); if (d > dl) { dl = d; lejos = i; } });
  return [...dp(0, lejos), ...dp(lejos, pts.length - 1), pts[pts.length - 1]];
}

export function poligonosDeMascara({ alfa, w, h, box_2d: caja, umbral = 127, maxPuntos = 40 }) {
  const [ymin, xmin, ymax, xmax] = caja.map((v) => Math.min(1000, Math.max(0, Number(v))));
  const aFoto = ([px, py]) => [
    Math.min(1, Math.max(0, (xmin + ((px + 0.5) / w) * (xmax - xmin)) / 1000)),
    Math.min(1, Math.max(0, (ymin + ((py + 0.5) / h) * (ymax - ymin)) / 1000)),
  ];
  const rect = () => [[[xmin / 1000, ymin / 1000], [xmax / 1000, ymin / 1000], [xmax / 1000, ymax / 1000], [xmin / 1000, ymax / 1000]]];
  if (!alfa || !w || !h) return rect();
  const m = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i += 1) m[i] = alfa[i] > umbral ? 1 : 0;
  const { etiqueta, lista } = componentes(m, w, h);
  if (!lista.length) return rect();
  lista.sort((a, b) => b.n - a.n);
  const grandes = lista.filter((c) => c.n >= Math.max(12, lista[0].n * 0.25));
  return grandes.map((c) => {
    let pts = borde(etiqueta, c.id, w, h, c.inicio);
    let eps = Math.max(0.6, Math.hypot(w, h) * 0.006);
    let s = simplificar(pts, eps);
    while (s.length > maxPuntos) { eps *= 1.4; s = simplificar(pts, eps); }
    return s.map(aFoto);
  }).filter((P) => P.length >= 3);
}

// ── Nombre corto de la pieza a partir de la descripción del catálogo ──
// «CIGUENAL STRYKER125/HLX125/HLX150 TVS 125» → «Ciguenal»;
// «GUARDALODO DELT STRAYKER 125 ROJO TVS» → «Guardalodo delantero».
// Se corta en la primera palabra que es marca, modelo, medida o relleno.
const RELLENO = new Set(['TVS', 'STRYKER', 'STRAYKER', 'STRIKER', 'LONCIN', 'PRUSS', 'APACHE', 'HLX', 'RAIDER', 'SPORT', 'BAJAJ', 'HONDA', 'YAMAHA', 'SUZUKI', 'HAOJUE', 'JINCHENG', 'VINI', 'ENDURIX', 'ORIGINAL', 'GENERICO', 'GENERICA', 'STD', 'STDANDAR', 'STANDARD', 'ESTANDAR', 'COMPLETO', 'COMPLETA', 'UNIDAD', 'PAR', 'JUEGO', 'BANDA', 'NEGRO', 'NEGRA', 'ROJO', 'ROJA', 'AZUL', 'BLANCO', 'BLANCA', 'GRIS', 'VERDE', 'CROMADO', 'CROMADA', 'MARGARITA']);
const ABREVIADO = { DELT: 'DELANTERO', DEL: 'DELANTERO', DELA: 'DELANTERO', TRAS: 'TRASERO', TRAC: 'TRASERO', IZQ: 'IZQUIERDO', DER: 'DERECHO' };
const CONECTOR = new Set(['Y', 'DE', 'DEL', 'CON', 'PARA', 'P/', 'C/']);
export function nombrePieza(descripcion, extras = []) {
  const fuera = new Set([...RELLENO, ...extras.flatMap((e) => String(e || '').toUpperCase().split(/\s+/)).filter(Boolean)]);
  const sinTilde = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '');
  const palabras = String(descripcion || '').toUpperCase().split(/\s+/).filter(Boolean);
  const quedan = [];
  for (const crudo of palabras) {
    const p = ABREVIADO[sinTilde(crudo)] || crudo;
    const malo = /[\d/]/.test(p) || fuera.has(sinTilde(p)) || !/[A-ZÁÉÍÓÚÑ]/.test(p);
    if (malo) { if (quedan.length) break; continue; }
    quedan.push(p);
    if (quedan.length === 3) break;
  }
  while (quedan.length > 1 && CONECTOR.has(quedan[quedan.length - 1])) quedan.pop();
  const t = quedan.join(' ').toLowerCase();
  return t ? t[0].toUpperCase() + t.slice(1) : '';
}
