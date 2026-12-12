// =====================================================================
// Videos IA — el motor de la plantilla «Repuestos iluminados» (12/12/2026)
// ---------------------------------------------------------------------
// Porta a Node el prototipo de Codex (Pruss/continua.py): la moto completa
// en pantalla, la pieza que nombra la voz se ilumina (relleno cálido +
// contorno + resplandor), una línea la une con la foto REAL del artículo
// en su tarjeta, nombre, disponibilidad y barra de avance.
//
// Por qué Node y no Python: el worker que arma los videos ya es Node, en la
// PC de Hermes no hay Python, y sharp (libvips + librsvg) ya está instalado
// y hace lo mismo que Pillow para esto. FFmpeg codifica igual que antes.
//
// Diferencias con el prototipo:
//   · Cualquier cantidad de piezas (1 a 8) y tres formatos.
//   · Sin rutas fijas: todo entra por la configuración (JSON de MotoFlow).
//   · Los tiempos salen de los fragmentos del guion + las marcas de tiempo
//     de ElevenLabs (src/lib/videosIA.js), no de buscar palabras.
//   · Se dibuja directo a la resolución final (no 720 y estirar).
//   · Cada trabajo en su carpeta temporal propia.
//
// Las fotos de los artículos NO se tocan: se escalan para caber en la
// tarjeta y nada más (sin IA, sin recortes que cambien la pieza).
// =====================================================================

import sharp from 'sharp';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { FORMATOS, tiemposDelGuion, tramoEn, unirGuion, disenoDe, renglones, AZUL_OSCURO, AZUL, NARANJA, CELESTE } from '../../src/lib/videosIA.js';
export { disenoDe, renglones };

const FFMPEG = process.env.FFMPEG_CMD || 'ffmpeg';
const FPS = 24;
const TASA = 24000;           // muestras por segundo del audio de trabajo
const FUENTE = "'Segoe UI', 'Arial', sans-serif";

// ── Utilidades ───────────────────────────────────────────────────────
const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const hexARgb = (h) => {
  const m = String(h || NARANJA).replace('#', '').match(/^([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [255, 131, 20];
};
const dinero = (n) => `RD$${Number(n).toLocaleString('en-US', { minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;

export function correr(cmd, args, { entrada = null, timeout = 600_000 } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { windowsHide: true });
    const out = [];
    let err = '';
    const reloj = setTimeout(() => { p.kill(); reject(new Error(`${path.basename(cmd)} tardó demasiado`)); }, timeout);
    p.stdout.on('data', (d) => out.push(d));
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', (e) => { clearTimeout(reloj); reject(e); });
    p.on('close', (c) => {
      clearTimeout(reloj);
      if (c === 0) resolve(Buffer.concat(out));
      else reject(new Error(`${path.basename(cmd)}: ${err.slice(-400)}`));
    });
    if (entrada) p.stdin.end(entrada);
  });
}

export async function cargarImagen(src) {
  if (!src) throw new Error('Falta una imagen.');
  if (Buffer.isBuffer(src)) return src;
  if (/^https?:\/\//i.test(src)) {
    const r = await fetch(src);
    if (!r.ok) throw new Error(`No se pudo bajar ${src.slice(0, 90)}: HTTP ${r.status}`);
    return Buffer.from(await r.arrayBuffer());
  }
  return readFile(src);
}

/** Tamaño de letra que cabe en `ancho` px (Segoe UI Bold ≈ 0.56 em por letra). */
const cabe = (texto, tam, ancho) => Math.max(12, Math.min(tam, Math.floor(ancho / (Math.max(1, String(texto).length) * 0.56))));

// ── Lo que no cambia en todo el video ────────────────────────────────
async function fondoFijo(D, cfg, logo) {
  const partes = D.fondo.map((f) => `<polygon points="${f.poly.map((p) => p.join(',')).join(' ')}" fill="${f.color}"/>`);
  const tx = logo ? 0 : -(D.empresa.x - D.logo.x);
  const empresa = String(cfg.empresa?.nombre || '').toUpperCase();
  const sub = `CATÁLOGO   /   ${String(cfg.moto?.marca || '').toUpperCase()}`;
  const titulo = String(cfg.moto?.titulo || '').toUpperCase();
  partes.push(`<g font-family="${FUENTE}" font-weight="700">
    <text x="${D.empresa.x + tx}" y="${D.empresa.y}" font-size="${cabe(empresa, D.empresa.tam, D.W - D.empresa.x - 40)}" fill="${AZUL_OSCURO}">${esc(empresa)}</text>
    <text x="${D.sub.x + tx}" y="${D.sub.y}" font-size="${D.sub.tam}" fill="${AZUL}" xml:space="preserve">${esc(sub)}</text>
    <text x="${D.titulo.x}" y="${D.titulo.y}" font-size="${cabe(titulo, D.titulo.tam, D.titulo.ancho)}" fill="${AZUL_OSCURO}" text-anchor="middle">${esc(titulo)}</text>
  </g>`);
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${D.W}" height="${D.H}">${partes.join('')}</svg>`);
  const capas = [{ input: svg, left: 0, top: 0 }];
  if (logo) {
    const l = await sharp(logo).resize(D.logo.w, D.logo.h, { fit: 'inside' }).png().toBuffer();
    const m = await sharp(l).metadata();
    capas.push({ input: l, left: D.logo.x + Math.round((D.logo.w - m.width) / 2), top: D.logo.y + Math.round((D.logo.h - m.height) / 2) });
  }
  return sharp({ create: { width: D.W, height: D.H, channels: 3, background: '#ffffff' } })
    .composite(capas).removeAlpha().raw().toBuffer();
}

/** La moto a un ancho dado, RGB crudo sobre blanco. */
async function motoA(foto, ancho, alto) {
  return sharp(foto).flatten({ background: '#ffffff' }).resize(ancho, alto, { fit: 'fill' }).removeAlpha().raw().toBuffer();
}

/** Máscaras de una pieza al tamaño de la moto: dentro, contorno (dilatado) y resplandor (difuso). */
async function mascaras(zona, bw, bh, escala) {
  const polys = (zona.poligonos || []).map((p) => p.map(([x, y]) => `${(x * bw).toFixed(1)},${(y * bh).toFixed(1)}`).join(' '));
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${bw}" height="${bh}"><rect width="100%" height="100%" fill="#000"/>${polys.map((p) => `<polygon points="${p}" fill="#fff"/>`).join('')}</svg>`);
  const dentro = await sharp(svg).extractChannel(0).raw().toBuffer();
  const crudo = { raw: { width: bw, height: bh, channels: 1 } };
  // MaxFilter(9) del prototipo ≈ 4 px a escala 773: un desenfoque corto con umbral bajo.
  const difusoCorto = await sharp(dentro, crudo).blur(Math.max(0.6, 2.6 * escala)).extractChannel(0).raw().toBuffer();
  const contorno = Buffer.alloc(bw * bh);
  for (let i = 0; i < contorno.length; i += 1) contorno[i] = difusoCorto[i] > 14 ? 255 : Math.min(255, difusoCorto[i] * 18);
  const resplandor = await sharp(dentro, crudo).blur(Math.max(1, 11 * escala)).extractChannel(0).raw().toBuffer();
  // La caja donde hay algo: lo de fuera no se recorre en cada cuadro.
  let x0 = bw; let y0 = bh; let x1 = 0; let y1 = 0;
  for (let y = 0; y < bh; y += 1) {
    for (let x = 0; x < bw; x += 1) {
      if (resplandor[y * bw + x] > 2 || contorno[y * bw + x]) {
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
  }
  return { dentro, contorno, resplandor, caja: x1 >= x0 ? [x0, y0, x1, y1] : [0, 0, 0, 0] };
}

/** La tarjeta blanca con la foto del artículo, RGBA. */
async function tarjeta(D, foto, colorBorde) {
  const T = D.tarjeta;
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${T.w}" height="${T.h}"><rect x="${T.borde / 2}" y="${T.borde / 2}" width="${T.w - T.borde}" height="${T.h - T.borde}" rx="${T.r}" fill="#fff" stroke="${colorBorde}" stroke-width="${T.borde}"/></svg>`);
  const capas = [];
  if (foto) {
    const img = await sharp(foto).flatten({ background: '#ffffff' }).resize(T.foto[0], T.foto[1], { fit: 'inside', withoutEnlargement: false }).png().toBuffer();
    const m = await sharp(img).metadata();
    capas.push({ input: img, left: Math.round((T.w - m.width) / 2), top: Math.round((T.h - m.height) / 2) });
  }
  return sharp(svg).composite(capas).ensureAlpha().raw().toBuffer();
}

// Mezcla RGBA sobre el cuadro RGB.
function pegarRGBA(cuadro, W, H, rgba, w, h, x0, y0) {
  for (let y = 0; y < h; y += 1) {
    const Y = y + y0;
    if (Y < 0 || Y >= H) continue;
    for (let x = 0; x < w; x += 1) {
      const X = x + x0;
      if (X < 0 || X >= W) continue;
      const s = (y * w + x) * 4;
      const a = rgba[s + 3];
      if (!a) continue;
      const d = (Y * W + X) * 3;
      if (a === 255) { cuadro[d] = rgba[s]; cuadro[d + 1] = rgba[s + 1]; cuadro[d + 2] = rgba[s + 2]; continue; }
      const f = a / 255;
      cuadro[d] += (rgba[s] - cuadro[d]) * f;
      cuadro[d + 1] += (rgba[s + 1] - cuadro[d + 1]) * f;
      cuadro[d + 2] += (rgba[s + 2] - cuadro[d + 2]) * f;
    }
  }
}
function pegarRGB(cuadro, W, rgb, w, h, x0, y0) {
  for (let y = 0; y < h; y += 1) {
    const d = ((y + y0) * W + x0) * 3;
    rgb.copy(cuadro, d, y * w * 3, (y + 1) * w * 3);
  }
}

/** La moto con la pieza k encendida (potencia 0..1). */
function iluminar(base, bw, m, color, potencia, pulso, intensidad) {
  const out = Buffer.from(base);
  const [cr, cg, cb] = color;
  // El relleno: la moto teñida hacia una versión clara del color (#ffae14 para el naranja).
  const lr = cr; const lg = Math.min(255, (cg + 208) / 2); const lb = Math.min(255, cb / 2);
  const kRes = 0.62 * potencia * intensidad;
  const kCon = 0.97 * potencia;
  const kDen = 0.48 * pulso * potencia * Math.min(1.4, intensidad);
  const [x0, y0, x1, y1] = m.caja;
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const i = y * bw + x;
      const p = i * 3;
      let r = out[p]; let g = out[p + 1]; let b = out[p + 2];
      const a1 = (m.resplandor[i] / 255) * kRes;
      if (a1 > 0) { r += (cr - r) * a1; g += (cg - g) * a1; b += (cb - b) * a1; }
      const a2 = (m.contorno[i] / 255) * kCon;
      if (a2 > 0) { r += (cr - r) * a2; g += (cg - g) * a2; b += (cb - b) * a2; }
      const a3 = m.dentro[i] / 255;
      if (a3 > 0) {
        const br = base[p] + (lr - base[p]) * kDen;
        const bg = base[p + 1] + (lg - base[p + 1]) * kDen;
        const bb = base[p + 2] + (lb - base[p + 2]) * kDen;
        r += (br - r) * a3; g += (bg - g) * a3; b += (bb - b) * a3;
      }
      out[p] = r; out[p + 1] = g; out[p + 2] = b;
    }
  }
  return out;
}

// ── El sonido ────────────────────────────────────────────────────────
async function aFlotante(archivo) {
  const b = await correr(FFMPEG, ['-v', 'error', '-i', archivo, '-ar', String(TASA), '-ac', '1', '-f', 'f32le', '-']);
  return new Float32Array(b.buffer, b.byteOffset, Math.floor(b.length / 4));
}

/** Voz + música suave (la del prototipo) + un toque discreto al entrar cada pieza. */
export function mezclar(voz, muestrasTotales, { musica = true, efectos = true, entradas = [] } = {}) {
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

// ── Preparar todo lo que se reutiliza en cada cuadro ─────────────────
export async function preparar(cfg, { log = () => {} } = {}) {
  const formato = FORMATOS[cfg.formato] ? cfg.formato : 'vertical';
  const D = disenoDe(formato);
  const foto = await cargarImagen(cfg.moto.foto);
  const meta = await sharp(foto).metadata();
  const fa = cfg.moto.ancho || meta.width;
  const fh = cfg.moto.alto || meta.height;
  const bw = D.moto.ancho;
  const bh = Math.round(bw * fh / fa);
  const logo = cfg.empresa?.logo ? await cargarImagen(cfg.empresa.logo).catch((e) => { log(`  sin logo: ${e.message}`); return null; }) : null;
  const base = await fondoFijo(D, cfg, logo);
  const moto = await motoA(foto, bw, bh);
  const escala = bw / fa;
  const escenas = [];
  for (const e of cfg.escenas) {
    const m = await mascaras(e, bw, bh, escala * (fa / 773));
    const imagen = e.foto ? await cargarImagen(e.foto) : null;
    escenas.push({ ...e, m, color: hexARgb(e.color), tarjeta: await tarjeta(D, imagen, e.color || NARANJA) });
  }
  return { D, formato, foto, fa, fh, bw, bh, base, moto, escenas, cacheMoto: new Map() };
}

// ── Un cuadro ────────────────────────────────────────────────────────
export async function cuadro(P, cfg, tiempos, t) {
  const { D, escenas } = P;
  const out = Buffer.from(P.base);
  const tr = tramoEn(t, tiempos);
  const n = escenas.length;
  const activa = tr.tipo === 'pieza';
  let bw = P.bw;
  let bh = P.bh;
  let moto = P.moto;
  let potencia = 0;
  if (activa) {
    const e = escenas[tr.k];
    potencia = Math.max(0, Math.min(1, tr.desde * 7 + 0.1, (tr.dur - tr.desde) * 8));
    const pulso = 0.75 + 0.25 * Math.cos(8 * tr.desde);
    moto = iluminar(P.moto, bw, e.m, e.color, potencia, pulso, Number(e.intensidad ?? 1));
  } else {
    // Entrada y cierre: la moto se acerca despacio (2,7 s), como el prototipo.
    const [a, b] = D.moto.anchoIntro;
    const desde = tr.tipo === 'intro' ? t : t - tiempos.cierre[0];
    bw = Math.round(a + (b - a) * Math.min(1, desde / 2.7));
    bw -= bw % 2;
    bh = Math.round(bw * P.fh / P.fa);
    if (!P.cacheMoto.has(bw)) P.cacheMoto.set(bw, await motoA(P.foto, bw, bh));
    moto = P.cacheMoto.get(bw);
  }
  const mx = Math.round(D.moto.cx - bw / 2);
  const my = Math.round(D.moto.cy - bh / 2);
  pegarRGB(out, D.W, moto, bw, bh, mx, my);

  const svg = [];
  const txt = (x, y, tam, color, texto, extra = '') => `<text x="${x}" y="${y}" font-size="${tam}" fill="${color}" ${extra}>${esc(texto)}</text>`;
  if (activa) {
    const e = escenas[tr.k];
    const [px, py] = e.punto || [0.5, 0.5];
    const X = Math.round(mx + px * bw);
    const Y = Math.round(my + py * bh);
    const pts = D.linea(X, Y).map((p) => p.join(',')).join(' ');
    const avance = Math.min(1, tr.desde / 0.35);
    const off = Math.round(30 * (D.W / 720) * (1 - potencia));
    svg.push(`<polyline points="${pts}" fill="none" stroke="#fff" stroke-width="13.5" stroke-linejoin="round" stroke-linecap="round" pathLength="1" stroke-dasharray="${avance} 1"/>`);
    svg.push(`<polyline points="${pts}" fill="none" stroke="${e.color ? `rgb(${e.color.join(',')})` : NARANJA}" stroke-width="7.5" stroke-linejoin="round" stroke-linecap="round" pathLength="1" stroke-dasharray="${avance} 1"/>`);
    svg.push(`<circle cx="${X}" cy="${Y}" r="15" fill="rgb(${e.color.join(',')})" stroke="#fff" stroke-width="4.5"/>`);
    // Texto de la pieza
    const N = D.nombre;
    const lineas = renglones(e.nombre, N.max, N.lineas);
    svg.push(`<g font-family="${FUENTE}" font-weight="700">`);
    svg.push(`<circle cx="${D.enInventario.x + D.enInventario.tam * 0.32}" cy="${D.enInventario.y - D.enInventario.tam * 0.34}" r="${D.enInventario.tam * 0.28}" fill="#22c55e"/>`);
    svg.push(txt(D.enInventario.x + D.enInventario.tam * 0.8, D.enInventario.y, D.enInventario.tam, NARANJA, 'EN INVENTARIO', 'letter-spacing="1"'));
    lineas.forEach((l, i) => svg.push(txt(N.x, N.y + off + i * N.alto, N.tam, '#ffffff', l)));
    // El precio: etiqueta naranja montada en el borde de abajo de la tarjeta
    // (debajo del nombre chocaba con el contador cuando el nombre lleva 3 renglones).
    if (cfg.opciones?.precios && Number(e.precio) > 0) {
      const T = D.tarjeta;
      const tp = Math.round(N.tam * 0.62);
      const etiqueta = dinero(e.precio);
      const ancho = Math.round(etiqueta.length * tp * 0.6 + tp * 1.2);
      const alto = Math.round(tp * 1.5);
      const cx = T.x + T.w / 2;
      const cy = T.y + T.h + off;
      svg.push(`<rect x="${cx - ancho / 2}" y="${cy - alto / 2}" width="${ancho}" height="${alto}" rx="${alto / 2}" fill="${NARANJA}" stroke="#fff" stroke-width="3"/>`);
      svg.push(txt(cx, cy + tp * 0.36, tp, '#ffffff', etiqueta, 'text-anchor="middle"'));
    }
    const contador = `${String(tr.k + 1).padStart(2, '0')}   /   ${String(n).padStart(2, '0')}`;
    svg.push(txt(D.contador.x, D.contador.y, D.contador.tam, CELESTE, contador, 'xml:space="preserve"'));
    if (cfg.opciones?.codigos && e.codigo) {
      svg.push(txt(D.contador.x + D.contador.tam * 6.4, D.contador.y, Math.round(D.contador.tam * 0.8), CELESTE, `Cód. ${e.codigo}`));
    }
    svg.push('</g>');
    // La barra de avance: una rayita por pieza.
    const B = D.barra;
    const hueco = Math.round(B.ancho * 0.02);
    const w = (B.ancho - hueco * (n - 1)) / n;
    for (let i = 0; i < n; i += 1) {
      const L = B.x + i * (w + hueco);
      svg.push(`<rect x="${L}" y="${B.y}" width="${w}" height="${B.alto}" rx="${B.alto / 2}" fill="#304677"/>`);
      if (i <= tr.k) svg.push(`<rect x="${L}" y="${B.y}" width="${(w * (i < tr.k ? 1 : Math.min(1, tr.u))).toFixed(1)}" height="${B.alto}" rx="${B.alto / 2}" fill="${NARANJA}"/>`);
    }
    // La tarjeta va aparte (RGBA ya hecho), sube con la potencia.
    const T = D.tarjeta;
    pegarRGBA(out, D.W, D.H, e.tarjeta, T.w, T.h, T.x, T.y + off);
  } else {
    const I = D.intro;
    const intro = tr.tipo === 'intro';
    const tx = cfg.textos || {};
    const l = intro
      ? [tx.intro1 || `¿Tienes una ${cfg.moto?.marca || ''}`.trim(), tx.intro2 || `${cfg.moto?.modelo || ''}?`, tx.intro3 || `CONOCE ESTOS ${n} REPUESTOS`]
      : [tx.cierre1 || '¡Escríbenos y pide', tx.cierre2 || 'el tuyo!', tx.cierre3 || String(cfg.empresa?.nombre || '').toUpperCase()];
    svg.push(`<g font-family="${FUENTE}" font-weight="700" text-anchor="middle">`);
    svg.push(txt(I.cx, I.y[0], cabe(l[0], I.tam[0], I.ancho), '#ffffff', l[0]));
    svg.push(txt(I.cx, I.y[1], cabe(l[1], I.tam[1], I.ancho), NARANJA, l[1]));
    svg.push(txt(I.cx, I.y[2], cabe(l[2], I.tam[2], I.ancho), '#ffffff', l[2], 'letter-spacing="2"'));
    if (!intro) {
      const P2 = D.pie;
      const wa = cfg.empresa?.whatsapp ? `WhatsApp ${cfg.empresa.whatsapp}` : '';
      if (wa) svg.push(txt(P2.cx, P2.y[0], P2.tam[0], '#ffffff', wa));
      if (cfg.empresa?.direccion && P2.tam[1]) svg.push(txt(P2.cx, P2.y[1], cabe(cfg.empresa.direccion, P2.tam[1], I.ancho), CELESTE, cfg.empresa.direccion));
    }
    svg.push('</g>');
  }
  // Subtítulos: el fragmento que suena.
  if (cfg.opciones?.subtitulos && cfg.guion) {
    const g = cfg.guion;
    const frase = tr.tipo === 'pieza' ? g.piezas?.[tr.k] : tr.tipo === 'intro' ? g.intro : g.cierre;
    if (frase) {
      const S = D.subtitulos;
      const ls = renglones(frase, S.max, 2);
      const alto = ls.length * S.tam * 1.25 + S.tam * 0.6;
      const ancho = Math.min(D.W - 60, Math.max(...ls.map((x) => x.length)) * S.tam * 0.56 + S.tam * 1.4);
      svg.push(`<rect x="${S.cx - ancho / 2}" y="${S.y - alto}" width="${ancho}" height="${alto}" rx="${S.tam * 0.5}" fill="#071944" fill-opacity="0.78"/>`);
      svg.push(`<g font-family="${FUENTE}" font-weight="700" text-anchor="middle">${ls.map((x, i) => txt(S.cx, S.y - alto + S.tam * 1.15 + i * S.tam * 1.25, S.tam, '#ffffff', x)).join('')}</g>`);
    }
  }
  if (svg.length) {
    const capa = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${D.W}" height="${D.H}">${svg.join('')}</svg>`))
      .ensureAlpha().raw().toBuffer();
    pegarRGBA(out, D.W, D.H, capa, D.W, D.H, 0, 0);
  }
  return out;
}

/**
 * Arma el MP4.
 * cfg: { formato, moto:{titulo, marca, modelo, foto, ancho, alto}, escenas:[{nombre, poligonos, punto, color,
 *        intensidad, foto, precio, codigo}], guion:{intro, piezas[], cierre}, ajustes:[], empresa:{nombre, logo,
 *        whatsapp, direccion}, opciones:{precios, codigos, subtitulos, musica, efectos}, textos? }
 * audio: ruta del MP3 de la voz. alineacion: la de ElevenLabs (o null).
 */
export async function renderizar({ cfg, audio, alineacion = null, dir, salida, log = () => {}, avance = () => {} }) {
  if (!cfg?.escenas?.length) throw new Error('El video necesita al menos una pieza.');
  const u = unirGuion(cfg.guion);
  if (u.piezas.length !== cfg.escenas.length) throw new Error(`El guion nombra ${u.piezas.length} pieza(s) y el video tiene ${cfg.escenas.length}.`);
  await avance(2, 'preparando_fotos');
  const P = await preparar(cfg, { log });
  const voz = await aFlotante(audio);
  const durVoz = voz.length / TASA;
  const tiempos = tiemposDelGuion(cfg.guion, { alineacion, duracion: durVoz, ajustes: cfg.ajustes || [] });
  const cuadros = Math.ceil(tiempos.duracion * FPS) + 12;
  const sonido = mezclar(voz, cuadros * (TASA / FPS), {
    musica: cfg.opciones?.musica !== false, efectos: cfg.opciones?.efectos !== false,
    entradas: tiempos.piezas.map(([a]) => a),
  });
  const crudo = path.join(dir, 'audio.f32');
  await writeFile(crudo, Buffer.from(sonido.buffer));
  await avance(8, 'renderizando');
  const { W, H } = P.D;
  const ff = spawn(FFMPEG, ['-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${H}`, '-r', String(FPS), '-i', '-',
    '-f', 'f32le', '-ar', String(TASA), '-ac', '1', '-i', crudo,
    '-af', 'loudnorm=I=-16:TP=-1.5:LRA=8', '-ar', '48000', '-c:a', 'aac', '-b:a', '160k',
    '-c:v', 'libx264', '-crf', '20', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-level', '4.1',
    '-shortest', '-movflags', '+faststart', salida], { windowsHide: true });
  let err = '';
  ff.stderr.on('data', (d) => { err += d; });
  const fin = new Promise((resolve, reject) => {
    ff.on('error', reject);
    ff.on('close', (c) => (c === 0 ? resolve() : reject(new Error(`ffmpeg: ${err.slice(-400)}`))));
  });
  let ultimo = 0;
  try {
    for (let i = 0; i < cuadros; i += 1) {
      const buf = await cuadro(P, cfg, tiempos, i / FPS);
      if (!ff.stdin.write(buf)) await once(ff.stdin, 'drain');
      const pct = 8 + Math.floor((i / cuadros) * 90);
      if (pct >= ultimo + 3) { ultimo = pct; await avance(pct, 'renderizando'); }
    }
  } catch (e) {
    // Cancelado o error a mitad: ffmpeg no se queda colgado esperando cuadros.
    ff.kill();
    fin.catch(() => {});
    throw e;
  }
  ff.stdin.end();
  await fin;
  await avance(99, 'renderizando');
  return { salida, duracion: cuadros / FPS, tiempos, cuadros };
}

/** Seis cuadros en una lámina (como Vista-Eleven.jpg) para revisar sin ver el video entero. */
export async function lamina({ cfg, tiempos, archivo, momentos = null }) {
  const P = await preparar(cfg);
  const ts = momentos || [
    tiempos.intro[1] * 0.5,
    ...tiempos.piezas.slice(0, 4).map(([a, b]) => a + (b - a) * 0.5),
    tiempos.cierre[0] + 0.8,
  ];
  const w = Math.round(P.D.W / 5);
  const h = Math.round(P.D.H / 5);
  const capas = [];
  for (let i = 0; i < ts.length; i += 1) {
    const c = await cuadro(P, cfg, tiempos, ts[i]);
    const peq = await sharp(c, { raw: { width: P.D.W, height: P.D.H, channels: 3 } }).resize(w, h).png().toBuffer();
    capas.push({ input: peq, left: i * w, top: 0 });
  }
  await sharp({ create: { width: w * ts.length, height: h, channels: 3, background: '#000' } }).composite(capas).jpeg({ quality: 92 }).toFile(archivo);
  return archivo;
}
