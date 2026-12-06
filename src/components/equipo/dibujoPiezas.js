// Dibujo del estilo «Como tus piezas» del Arte gratis con plantilla (06/12/2026).
// Aparte del componente para poder verlo en una página de prueba sin la base.
// Solo dibuja en un canvas y prepara la foto: no lee ni escribe en la base.
import {
  ajustarFuente, cajaPrincipal, distribucionPiezas, encajar, fraccionSemitransparente, mezclar, rellenarContorno, semillas, textoSobre, vaEnColor,
} from '@/lib/arteConPlantilla';
import '@fontsource/anton/400.css';

export const FUENTE = (tam, peso = 800) => `${peso} ${tam}px Arial, Helvetica, sans-serif`;

const LADO_MAX = 1400; // la pieza mide 1080 de ancho: más no se ve y tarda

/** Recorta el borde transparente: que el producto llene su espacio. */
async function recortarVisible(img) {
  const cv = document.createElement('canvas');
  cv.width = img.width; cv.height = img.height;
  const c = cv.getContext('2d', { willReadFrequently: true });
  c.drawImage(img, 0, 0);
  const caja = cajaPrincipal(c.getImageData(0, 0, img.width, img.height).data, img.width, img.height);
  return caja && (caja.w < img.width || caja.h < img.height) ? createImageBitmap(img, caja.x, caja.y, caja.w, caja.h) : img;
}

/**
 * Sin quitar fondo → la foto. Quitando el fondo → { normal, solido, fraccion }:
 * la recortada tal cual, la rellena por dentro (piezas cromadas o claras) y qué
 * parte quedó semitransparente (para sugerir cuál usar).
 */
export async function cargarImagen(url, quitarFondo, cacheRef) {
  const clave = `${url}|${quitarFondo ? 1 : 0}`;
  if (cacheRef.current.has(clave)) return cacheRef.current.get(clave);
  const r = await fetch(url);
  if (!r.ok) throw new Error(`No se pudo bajar la foto (${r.status})`);
  const original = await r.blob();
  if (!quitarFondo) {
    const img = await createImageBitmap(original);
    cacheRef.current.set(clave, img);
    return img;
  }
  const { removeBackground } = await import('@imgly/background-removal');
  const [sinFondo, foto] = await Promise.all([removeBackground(original).then((b) => createImageBitmap(b)), createImageBitmap(original)]);
  const esc = Math.min(1, LADO_MAX / Math.max(sinFondo.width, sinFondo.height));
  const w = Math.max(1, Math.round(sinFondo.width * esc)), h = Math.max(1, Math.round(sinFondo.height * esc));
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const c = cv.getContext('2d', { willReadFrequently: true });
  c.drawImage(foto, 0, 0, w, h);
  const orig = c.getImageData(0, 0, w, h).data;
  c.clearRect(0, 0, w, h);
  c.drawImage(sinFondo, 0, 0, w, h);
  const datos = c.getImageData(0, 0, w, h);
  const fraccion = fraccionSemitransparente(datos.data);
  const normal = await recortarVisible(await createImageBitmap(datos));
  rellenarContorno(datos.data, orig, w, h, { borde: Math.max(2, Math.round(Math.min(w, h) * 0.003)) });
  const solido = await recortarVisible(await createImageBitmap(datos));
  const res = { normal, solido, fraccion };
  cacheRef.current.set(clave, res);
  return res;
}

// ── Estilo «Como tus piezas» (06/12/2026) ──────────────────────────────────
// Letra condensada y gruesa en itálica, como la de las piezas modelo. Impact viene
// en Windows y Mac; si no está, cae en Arial Black.
// (06/12/2026) Anton (la letra de los artes de Hermes) viene con la app; si no
// carga, cae en Impact como antes.
const GRUESA = (tam) => `${tam}px Anton, Impact, "Haettenschweiler", "Arial Narrow Bold", "Arial Black", sans-serif`;

/** Espera a que Anton esté lista (el canvas no la espera solo). Nunca falla. */
export function cargarLetra() {
  if (typeof document === 'undefined' || !document.fonts?.load) return Promise.resolve(false);
  return document.fonts.load('64px Anton', '¿TE SIRVE ÑÁ$0123456789').then((f) => f.length > 0).catch(() => false);
}
const INCLINA = -0.16;

/** Texto inclinado (itálica) centrado en x. pinta(ctx) pone relleno/borde. */
function textoInclinado(ctx, texto, x, y, tam, pinta) {
  ctx.save();
  ctx.translate(x, y);
  ctx.transform(1, 0, INCLINA, 1, 0, 0);
  ctx.font = GRUESA(tam);
  pinta(ctx, texto, tam);
  ctx.restore();
}

function degradadoAcento(ctx, acento, tam) {
  const g = ctx.createLinearGradient(0, -tam / 2, 0, tam / 2);
  g.addColorStop(0, mezclar(acento, '#FFF3B0', 0.55));
  g.addColorStop(0.5, acento);
  g.addColorStop(1, mezclar(acento, '#000000', 0.25));
  return g;
}

/** Blanco con brillo de metal (arriba blanco, abajo gris claro), como las piezas de Hermes. */
function degradadoBlanco(ctx, tam) {
  const g = ctx.createLinearGradient(0, -tam / 2, 0, tam / 2);
  g.addColorStop(0, '#FFFFFF');
  g.addColorStop(0.55, '#F1F5F9');
  g.addColorStop(1, '#AEB8C6');
  return g;
}

/** Letra gruesa con relieve: sombra, capas oscuras abajo (3D), borde oscuro y relleno. */
function letraConRelieve(c, t, tm, relleno, oscuro) {
  c.lineJoin = 'round';
  c.lineWidth = tm * 0.09;
  const prof = Math.max(2, Math.round(tm * 0.06));
  const capa = mezclar(oscuro, '#000000', 0.35);
  c.shadowColor = 'rgba(0,0,0,0.65)'; c.shadowBlur = tm * 0.2; c.shadowOffsetY = tm * 0.08;
  c.strokeStyle = capa; c.fillStyle = capa;
  c.strokeText(t, prof * 0.35, prof); c.fillText(t, prof * 0.35, prof);
  c.shadowColor = 'transparent';
  for (let k = prof - 1; k > 0; k--) { c.strokeText(t, k * 0.35, k); c.fillText(t, k * 0.35, k); }
  c.strokeStyle = oscuro; c.strokeText(t, 0, 0);
  c.fillStyle = relleno; c.fillText(t, 0, 0);
}

/** Rectángulo de esquinas redondas (camino solamente). */
function redondo(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Círculo verde de WhatsApp con el globito y el teléfono en blanco. */
function iconoWhatsApp(ctx, x, y, r) {
  ctx.save();
  ctx.fillStyle = '#25D366';
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#FFFFFF'; ctx.fillStyle = '#FFFFFF';
  ctx.lineWidth = r * 0.12;
  const rb = r * 0.58;
  ctx.beginPath(); ctx.arc(x, y, rb, Math.PI * 0.78, Math.PI * 2.62); ctx.stroke(); // globito
  ctx.beginPath(); // colita abajo a la izquierda
  ctx.moveTo(x + rb * Math.cos(Math.PI * 0.62), y + rb * Math.sin(Math.PI * 0.62));
  ctx.lineTo(x - rb * 0.95, y + rb * 0.95);
  ctx.lineTo(x + rb * Math.cos(Math.PI * 0.78), y + rb * Math.sin(Math.PI * 0.78));
  ctx.stroke();
  ctx.lineCap = 'round'; ctx.lineWidth = r * 0.15; // auricular
  const ra = rb * 0.48;
  ctx.beginPath(); ctx.arc(x, y, ra, Math.PI * 0.6, Math.PI * 1.4); ctx.stroke();
  for (const ang of [Math.PI * 0.6, Math.PI * 1.4]) {
    ctx.beginPath(); ctx.arc(x + ra * Math.cos(ang), y + ra * Math.sin(ang), r * 0.1, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

export function dibujarPiezas(ctx, d) {
  const hi = d.formato === 'historia';
  const L = distribucionPiezas(d.formato, { bullets: hi ? d.bullets.length : 0, subtitulo: !!d.subtitulo });
  d = { ...d, margenSello: L.margen };
  const W = L.ancho, H = L.alto;
  const oscuro = mezclar(d.fondo, '#000000', 0.55);
  const negro = mezclar(d.fondo, '#000000', 0.82);
  const medirG = (t, tam) => { ctx.font = GRUESA(tam); return ctx.measureText(t).width * 1.06; };
  const r = semillas(400, 11);
  ctx.clearRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // ── Podio y producto: se miden primero (el fondo se ilumina detrás de ellos).
  const podH0 = W * (hi ? 0.8 : 0.72) * 0.16;
  const podAlto = podH0 * 0.55;
  const zona = { ...L.producto, h: L.producto.h - podH0 * 0.5 - podAlto };
  const rp = d.producto ? encajar(d.producto.width, d.producto.height, zona) : null;
  const podW = Math.min(W * 0.88, Math.max(W * (hi ? 0.66 : 0.58), (rp?.w || 0) * 1.3));
  const podH = podH0;
  const baseY = zona.y + zona.h; // donde se para el producto
  const topY = baseY - podH * 0.18; // centro de la tapa del podio
  const cx = W / 2, cy = rp ? rp.y + rp.h * 0.5 : zona.y + zona.h * 0.5;

  // ── Fondo: casi negro, un brillo detrás del producto y humo de color.
  ctx.fillStyle = negro;
  ctx.fillRect(0, 0, W, H);
  let g = ctx.createRadialGradient(cx, cy, 0, cx, cy, H * 0.6);
  g.addColorStop(0, mezclar(d.brillo, d.fondo, 0.15));
  g.addColorStop(0.4, mezclar(d.fondo, negro, 0.2));
  g.addColorStop(1, negro);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  for (let i = 0; i < 9; i++) { // humo
    const hx = (i % 2 ? 0.75 + r[i] * 0.35 : -0.1 + r[i] * 0.35) * W;
    const hy = (0.35 + r[i + 9] * 0.6) * H;
    const hr = W * (0.25 + r[i + 18] * 0.25);
    const hg = ctx.createRadialGradient(hx, hy, 0, hx, hy, hr);
    const col = i % 3 === 0 ? d.colorAcento : d.brillo;
    hg.addColorStop(0, col); hg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = i % 3 === 0 ? 0.1 : 0.22;
    ctx.fillStyle = hg;
    ctx.fillRect(hx - hr, hy - hr, hr * 2, hr * 2);
  }
  ctx.restore();

  // Estelas de velocidad desde los lados hacia el producto, y chispas.
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  for (let i = 0; i < 44; i++) {
    const izq = i % 2 === 0;
    const y0 = (0.12 + r[30 + i] * 0.85) * H;
    const x0 = izq ? -W * 0.05 : W * 1.05;
    const largo = W * (0.18 + r[80 + i] * 0.38);
    const ang = Math.atan2(cy - y0, cx - x0) + (r[130 + i] - 0.5) * 0.25;
    const x1 = x0 + Math.cos(ang) * largo, y1 = y0 + Math.sin(ang) * largo;
    const lg = ctx.createLinearGradient(x0, y0, x1, y1);
    const col = r[180 + i] < 0.75 ? d.colorAcento : mezclar(d.colorAcento, '#FFFFFF', 0.6);
    lg.addColorStop(0, 'rgba(0,0,0,0)'); lg.addColorStop(0.35, col); lg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = 0.35 + r[230 + i] * 0.55;
    ctx.strokeStyle = lg;
    ctx.lineWidth = 1.5 + r[280 + i] * (W / 260);
    ctx.shadowColor = d.colorAcento; ctx.shadowBlur = 10;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  }
  for (let i = 0; i < 46; i++) { // chispas, más abajo y a los lados
    const sx = r[(i * 7) % 400] * W;
    const sy = (0.3 + Math.pow(r[(i * 11 + 3) % 400], 0.6) * 0.65) * H;
    if (Math.abs(sx - cx) < W * 0.18 && sy < baseY) continue; // no encima del producto
    ctx.globalAlpha = 0.45 + r[(i * 13 + 5) % 400] * 0.55;
    ctx.fillStyle = r[(i * 3 + 1) % 400] < 0.7 ? d.colorAcento : '#FFE7A8';
    ctx.shadowColor = d.colorAcento; ctx.shadowBlur = 12;
    ctx.beginPath(); ctx.arc(sx, sy, 1.2 + r[(i * 17 + 2) % 400] * (W / 360), 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();

  // ── Logo grande arriba (o el nombre).
  if (d.logo) {
    const rr = encajar(d.logo.width, d.logo.height, L.logo);
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 28; ctx.shadowOffsetY = 6;
    ctx.drawImage(d.logo, rr.x, rr.y, rr.w, rr.h);
    ctx.restore();
  } else if (d.empresa) {
    const tam = ajustarFuente(medirG, d.empresa, L.logo.w, L.logo.h * 0.6);
    textoInclinado(ctx, d.empresa, W / 2, L.logo.y + L.logo.h / 2, tam, (c, t, tm) => letraConRelieve(c, t, tm, degradadoBlanco(c, tm), negro));
  }

  // ── Título: blanco metálico con relieve; la palabra de acento en degradado.
  const lineas = d.titulo.filter(Boolean);
  if (lineas.length) {
    const tamMax = Math.floor((L.titulo.h / lineas.length) * 0.98);
    const tam = Math.min(...lineas.map((l) => ajustarFuente(medirG, l, L.titulo.w * 0.96, tamMax)));
    const alto = tam * 0.98;
    const y0 = L.titulo.y + (L.titulo.h - alto * lineas.length) / 2 + alto / 2;
    lineas.forEach((linea, i) => {
      ctx.font = GRUESA(tam);
      const palabras = linea.split(' ');
      const esp = ctx.measureText(' ').width;
      const anchos = palabras.map((p) => ctx.measureText(p).width);
      const total = anchos.reduce((s, a) => s + a, 0) + esp * (palabras.length - 1);
      let x = W / 2 - total / 2;
      palabras.forEach((p, j) => {
        const enColor = vaEnColor(d.acento, p, i);
        textoInclinado(ctx, p, x + anchos[j] / 2, y0 + i * alto, tam, (c, t, tm) =>
          letraConRelieve(c, t, tm, enColor ? degradadoAcento(c, d.colorAcento, tm) : degradadoBlanco(c, tm), negro));
        x += anchos[j] + esp;
      });
    });
  }

  // ── Subtítulo (la marca): letras separadas, en itálica, entre dos rayas de luz.
  if (d.subtitulo) {
    const tam = Math.floor(L.subtitulo.h * 0.7);
    const y = L.subtitulo.y + L.subtitulo.h / 2;
    ctx.save();
    ctx.font = `italic 800 ${tam}px Arial, Helvetica, sans-serif`;
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${Math.round(tam * 0.3)}px`;
    const w = ctx.measureText(d.subtitulo).width;
    ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 8;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(d.subtitulo, W / 2 + tam * 0.15, y);
    ctx.restore();
    const largo = Math.min(W * 0.2, (L.subtitulo.w - w) / 2 - tam);
    if (largo > 10) {
      ctx.save();
      ctx.shadowColor = d.colorAcento; ctx.shadowBlur = 10;
      for (const lado of [-1, 1]) {
        const xa = lado < 0 ? W / 2 - w / 2 - tam * 0.7 : W / 2 + w / 2 + tam * 0.7;
        const xb = xa + lado * largo;
        const lg = ctx.createLinearGradient(xa, 0, xb, 0);
        lg.addColorStop(0, d.colorAcento); lg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = lg;
        ctx.fillRect(Math.min(xa, xb), y - 2.5, largo, 5);
      }
      ctx.restore();
    }
  }

  // ── Podio de dos pisos con aro de luz, y el producto parado encima.
  ctx.save();
  ctx.globalCompositeOperation = 'lighter'; // luz en el piso
  g = ctx.createRadialGradient(cx, topY + podAlto, 0, cx, topY + podAlto, podW * 0.75);
  g.addColorStop(0, mezclar(d.colorAcento, '#000000', 0.35)); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.save(); ctx.translate(cx, topY + podAlto); ctx.scale(1, 0.3); ctx.translate(-cx, -(topY + podAlto));
  ctx.beginPath(); ctx.arc(cx, topY + podAlto, podW * 0.75, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  ctx.restore();
  const piso = (w, h, yTop, alto, claro) => {
    const gg = ctx.createLinearGradient(cx - w / 2, 0, cx + w / 2, 0);
    gg.addColorStop(0, negro); gg.addColorStop(0.5, mezclar(d.fondo, '#FFFFFF', claro)); gg.addColorStop(1, negro);
    ctx.fillStyle = gg;
    ctx.beginPath();
    ctx.ellipse(cx, yTop + alto, w / 2, h / 2, 0, 0, Math.PI);
    ctx.lineTo(cx - w / 2, yTop);
    ctx.ellipse(cx, yTop, w / 2, h / 2, 0, Math.PI, 0, true);
    ctx.closePath();
    ctx.fill();
  };
  ctx.save();
  // piso de abajo, más ancho y oscuro
  piso(podW * 1.12, podH * 1.12, topY + podAlto * 0.55, podAlto * 0.5, 0.06);
  ctx.shadowColor = d.colorAcento; ctx.shadowBlur = 18;
  ctx.strokeStyle = mezclar(d.colorAcento, '#000000', 0.2); ctx.lineWidth = 2;
  ctx.beginPath(); ctx.ellipse(cx, topY + podAlto * 1.05, podW * 0.56, podH * 0.56, 0, 0, Math.PI); ctx.stroke();
  ctx.shadowColor = 'transparent';
  // piso de arriba
  piso(podW, podH, topY, podAlto * 0.6, 0.1);
  // tapa oscura con reflejo
  g = ctx.createRadialGradient(cx, topY - podH * 0.1, 0, cx, topY, podW / 2);
  g.addColorStop(0, mezclar(d.fondo, '#FFFFFF', 0.12)); g.addColorStop(0.7, mezclar(d.fondo, '#000000', 0.5)); g.addColorStop(1, negro);
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.ellipse(cx, topY, podW / 2, podH / 2, 0, 0, Math.PI * 2); ctx.fill();
  // aro de luz: uno ancho difuso y uno fino brillante
  ctx.shadowColor = d.colorAcento; ctx.shadowBlur = 40;
  ctx.strokeStyle = d.colorAcento; ctx.lineWidth = Math.max(4, W / 160);
  ctx.beginPath(); ctx.ellipse(cx, topY, podW / 2, podH / 2, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.shadowBlur = 12;
  ctx.strokeStyle = mezclar(d.colorAcento, '#FFFFFF', 0.55); ctx.lineWidth = Math.max(1.5, W / 480);
  ctx.beginPath(); ctx.ellipse(cx, topY, podW / 2, podH / 2, 0, 0, Math.PI * 2); ctx.stroke();
  // franja de luz al frente del piso de arriba
  ctx.shadowBlur = 16;
  ctx.strokeStyle = mezclar(d.colorAcento, '#000000', 0.1); ctx.lineWidth = 3;
  ctx.beginPath(); ctx.ellipse(cx, topY + podAlto * 0.6, podW / 2, podH / 2, 0, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke();
  ctx.restore();

  if (d.producto && rp) {
    ctx.save(); // sombra de contacto sobre la tapa
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.filter = `blur(${Math.round(W / 90)}px)`;
    ctx.beginPath(); ctx.ellipse(cx, baseY - podH * 0.04, Math.min(rp.w * 0.5, podW * 0.42), podH * 0.22, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 36; ctx.shadowOffsetY = 10;
    ctx.drawImage(d.producto, rp.x, rp.y, rp.w, rp.h);
    ctx.restore();
  }

  // ── (06/12/2026) Sello de prueba social: «+70 VENDIDAS EN 30 DÍAS» (dato real).
  if (d.vendidos) {
    const rs = W * (hi ? 0.12 : 0.105);
    const sx = W - d.margenSello - rs, sy = zona.y + rs * 1.05;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(-0.2);
    ctx.shadowColor = d.colorAcento; ctx.shadowBlur = 30;
    const gs = ctx.createRadialGradient(-rs * 0.3, -rs * 0.3, 0, 0, 0, rs);
    gs.addColorStop(0, mezclar(d.colorAcento, '#FFFFFF', 0.35)); gs.addColorStop(1, mezclar(d.colorAcento, '#000000', 0.15));
    ctx.fillStyle = gs;
    ctx.beginPath(); ctx.arc(0, 0, rs, 0, Math.PI * 2); ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = Math.max(3, rs * 0.06);
    ctx.beginPath(); ctx.arc(0, 0, rs * 0.86, 0, Math.PI * 2); ctx.stroke();
    const tg = ajustarFuente(medirG, d.vendidos.grande, rs * 1.35, Math.floor(rs * 0.72));
    ctx.font = GRUESA(tg); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round'; ctx.strokeStyle = negro; ctx.lineWidth = tg * 0.08;
    ctx.strokeText(d.vendidos.grande, 0, -rs * 0.2); ctx.fillStyle = '#FFFFFF'; ctx.fillText(d.vendidos.grande, 0, -rs * 0.2);
    d.vendidos.chico.forEach((linea, k) => {
      const tc = ajustarFuente(medirG, linea, rs * 1.3, Math.floor(rs * 0.24));
      ctx.font = GRUESA(tc); ctx.lineWidth = tc * 0.12;
      const y = rs * (0.3 + k * 0.28);
      ctx.strokeText(linea, 0, y); ctx.fillText(linea, 0, y);
    });
    ctx.restore();
  }

  // ── Ventajas (solo historia).
  if (hi && d.bullets.length) {
    const alto = L.lista.h / d.bullets.length;
    ctx.textAlign = 'left';
    d.bullets.forEach((b, i) => {
      const y = L.lista.y + alto * i + alto / 2;
      const x = L.lista.x + L.lista.w * 0.16;
      ctx.fillStyle = d.colorAcento;
      ctx.beginPath(); ctx.arc(x, y, alto * 0.32, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = textoSobre(d.colorAcento);
      ctx.font = FUENTE(Math.floor(alto * 0.42), 900);
      ctx.textAlign = 'center'; ctx.fillText('✓', x, y);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#FFFFFF';
      ctx.font = FUENTE(Math.floor(alto * 0.5), 800);
      ctx.fillText(b.toUpperCase(), x + alto * 0.6, y);
    });
    ctx.textAlign = 'center';
  }

  // ── Precio de catálogo: blanco metálico con relieve.
  if (d.precio) {
    const tam = ajustarFuente(medirG, d.precio, L.precio.w * 0.9, Math.floor(L.precio.h * 0.95));
    textoInclinado(ctx, d.precio, W / 2, L.precio.y + L.precio.h / 2, tam, (c, t, tm) => letraConRelieve(c, t, tm, degradadoBlanco(c, tm), negro));
  }

  // ── «YA DISPONIBLE»: placa oscura inclinada con borde de luz.
  if (d.sello) {
    const c = L.cinta, sesgo = c.h * 0.3;
    const tam = ajustarFuente(medirG, d.sello, c.w * 0.8, Math.floor(c.h * 0.7));
    const ancho = Math.min(c.w, medirG(d.sello, tam) + c.h * 1.4);
    const x0 = W / 2 - ancho / 2;
    ctx.save();
    ctx.translate(0, c.y + c.h / 2);
    ctx.beginPath();
    ctx.moveTo(x0 + sesgo, -c.h / 2); ctx.lineTo(x0 + ancho + sesgo, -c.h / 2);
    ctx.lineTo(x0 + ancho - sesgo, c.h / 2); ctx.lineTo(x0 - sesgo, c.h / 2);
    ctx.closePath();
    const lg = ctx.createLinearGradient(0, -c.h / 2, 0, c.h / 2);
    lg.addColorStop(0, mezclar(d.fondo, '#000000', 0.3)); lg.addColorStop(1, negro);
    ctx.fillStyle = lg;
    ctx.shadowColor = d.colorAcento; ctx.shadowBlur = 30;
    ctx.fill();
    ctx.lineJoin = 'round';
    ctx.strokeStyle = d.colorAcento; ctx.lineWidth = Math.max(3, c.h * 0.07);
    ctx.stroke();
    ctx.restore();
    textoInclinado(ctx, d.sello, W / 2, c.y + c.h / 2, tam, (cc, t, tm) => {
      cc.shadowColor = 'rgba(0,0,0,0.7)'; cc.shadowBlur = tm * 0.15; cc.shadowOffsetY = tm * 0.05;
      cc.fillStyle = degradadoBlanco(cc, tm); cc.fillText(t, 0, 0);
    });
  }

  // ── Pie: cápsula oscura con el ícono de WhatsApp y el teléfono.
  const tel = d.telefono || 'Falta el teléfono en Perfil de Empresa';
  const ph = L.pie.h * 0.8, py = L.pie.y + (L.pie.h - ph) / 2 - L.pie.h * 0.06;
  const rad = ph * 0.36;
  const tamTel = ajustarFuente(medirG, tel, W * 0.62, Math.floor(ph * 0.62));
  const wTel = medirG(tel, tamTel);
  const pw = rad * 2 + ph * 0.35 + wTel + ph * 0.7;
  const px = W / 2 - pw / 2;
  ctx.save();
  redondo(ctx, px, py, pw, ph, ph * 0.28);
  ctx.fillStyle = 'rgba(0,0,0,0.62)';
  ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 16;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = 'rgba(255,255,255,0.28)'; ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
  iconoWhatsApp(ctx, px + ph * 0.35 + rad, py + ph / 2, rad);
  textoInclinado(ctx, tel, px + ph * 0.35 + rad * 2 + ph * 0.25 + wTel / 2, py + ph / 2, tamTel, (c, t, tm) => {
    c.shadowColor = 'rgba(0,0,0,0.7)'; c.shadowBlur = tm * 0.12;
    c.fillStyle = degradadoBlanco(c, tm); c.fillText(t, 0, 0);
  });
}
