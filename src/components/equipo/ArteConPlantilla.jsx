import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Loader2, Palette, Search, Send, Wand2 } from 'lucide-react';
import { supabase } from '@/lib/customSupabaseClient';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import {
  FORMATOS, PALETAS, ESTILO_PIEZAS_BASE, ajustarFuente, cajaVisible, comoPaletaPiezas, distribucion, distribucionPiezas, encajar, mezclar,
  LIMITE_SOLIDO, fraccionSemitransparente, nombreArchivo, paletaDeMuestras, partirEnLineas, precioTexto, programarPara, rellenarContorno, semillas, textoSobre, textosPlantilla, tituloSugerido,
} from '@/lib/arteConPlantilla';

// ARTE GRATIS CON PLANTILLA (05/12/2026) · Sección NUEVA, aparte del flujo de Hermes.
// Dibuja la pieza en el navegador con código: foto real (con el fondo quitado aquí
// mismo, gratis), título, precio de catálogo, logo y teléfono. No usa la IA de
// imágenes, no escribe en la base, no encarga ni publica: solo descarga el PNG.

const hoyRD = () => new Date(Date.now() - 4 * 3600000).toISOString().slice(0, 10);
const FUENTE = (tam, peso = 800) => `${peso} ${tam}px Arial, Helvetica, sans-serif`;

const LADO_MAX = 1400; // la pieza mide 1080 de ancho: más no se ve y tarda

/** Recorta el borde transparente: que el producto llene su espacio. */
async function recortarVisible(img) {
  const cv = document.createElement('canvas');
  cv.width = img.width; cv.height = img.height;
  const c = cv.getContext('2d', { willReadFrequently: true });
  c.drawImage(img, 0, 0);
  const caja = cajaVisible(c.getImageData(0, 0, img.width, img.height).data, img.width, img.height);
  return caja && (caja.w < img.width || caja.h < img.height) ? createImageBitmap(img, caja.x, caja.y, caja.w, caja.h) : img;
}

/**
 * Sin quitar fondo → la foto. Quitando el fondo → { normal, solido, fraccion }:
 * la recortada tal cual, la rellena por dentro (piezas cromadas o claras) y qué
 * parte quedó semitransparente (para sugerir cuál usar).
 */
async function cargarImagen(url, quitarFondo, cacheRef) {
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

function dibujar(ctx, d) {
  const L = distribucion(d.formato, { bullets: d.formato === 'historia' ? d.bullets.length : 0 });
  const tinta = textoSobre(d.fondo);
  const medir = (peso) => (t, tam) => { ctx.font = FUENTE(tam, peso); return ctx.measureText(t).width; };
  ctx.clearRect(0, 0, L.ancho, L.alto);
  ctx.fillStyle = d.fondo; // fondo liso
  ctx.fillRect(0, 0, L.ancho, L.alto);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Logo arriba (o el nombre si la empresa no tiene logo).
  if (d.logo) {
    const r = encajar(d.logo.width, d.logo.height, L.logo);
    ctx.drawImage(d.logo, r.x, r.y, r.w, r.h);
  } else if (d.empresa) {
    ctx.fillStyle = tinta;
    ctx.font = FUENTE(ajustarFuente(medir(800), d.empresa, L.logo.w, L.logo.h * 0.6));
    ctx.fillText(d.empresa, L.ancho / 2, L.logo.y + L.logo.h / 2);
  }

  // Título: lo que se LEE. Una palabra en el color de acento.
  const lineas = d.titulo.filter(Boolean);
  if (lineas.length) {
    const tamMax = Math.floor((L.titulo.h / lineas.length) * 0.92);
    const tam = Math.min(...lineas.map((l) => ajustarFuente(medir(900), l, L.titulo.w, tamMax)));
    ctx.font = FUENTE(tam, 900);
    const alto = tam * 1.05;
    const y0 = L.titulo.y + (L.titulo.h - alto * lineas.length) / 2 + alto / 2;
    lineas.forEach((linea, i) => {
      const palabras = linea.split(' ');
      const esp = ctx.measureText(' ').width;
      const total = palabras.reduce((s, p) => s + ctx.measureText(p).width, 0) + esp * (palabras.length - 1);
      let x = L.ancho / 2 - total / 2;
      ctx.textAlign = 'left';
      for (const p of palabras) {
        ctx.fillStyle = d.acento && p.toUpperCase() === d.acento.toUpperCase() ? d.colorAcento : tinta;
        ctx.fillText(p, x, y0 + i * alto);
        x += ctx.measureText(p).width + esp;
      }
      ctx.textAlign = 'center';
    });
  }

  // Cinta con la marca / subtítulo.
  if (d.subtitulo) {
    const tam = ajustarFuente(medir(700), d.subtitulo, L.cinta.w * 0.86, Math.floor(L.cinta.h * 0.62));
    ctx.font = FUENTE(tam, 700);
    const w = Math.min(L.cinta.w, ctx.measureText(d.subtitulo).width + tam * 1.6);
    ctx.fillStyle = d.colorAcento;
    ctx.fillRect(L.ancho / 2 - w / 2, L.cinta.y, w, L.cinta.h);
    ctx.fillStyle = textoSobre(d.colorAcento);
    ctx.fillText(d.subtitulo, L.ancho / 2, L.cinta.y + L.cinta.h / 2);
  }

  // El producto: lo más grande de la pieza, recortado sobre el fondo.
  if (d.producto) {
    const r = encajar(d.producto.width, d.producto.height, L.producto);
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.35)';
    ctx.shadowBlur = 40;
    ctx.shadowOffsetY = 18;
    ctx.drawImage(d.producto, r.x, r.y, r.w, r.h);
    ctx.restore();
  }

  // Ventajas (solo historia).
  if (d.formato === 'historia' && d.bullets.length) {
    const alto = L.lista.h / d.bullets.length;
    ctx.textAlign = 'left';
    d.bullets.forEach((b, i) => {
      const y = L.lista.y + alto * i + alto / 2;
      ctx.fillStyle = d.colorAcento;
      ctx.font = FUENTE(Math.floor(alto * 0.6), 900);
      ctx.fillText('✓', L.lista.x + L.lista.w * 0.18, y);
      ctx.fillStyle = tinta;
      ctx.font = FUENTE(Math.floor(alto * 0.5), 700);
      ctx.fillText(b, L.lista.x + L.lista.w * 0.18 + alto * 0.8, y);
    });
    ctx.textAlign = 'center';
  }

  // Precio de catálogo, en el color de acento.
  if (d.precio) {
    ctx.fillStyle = d.colorAcento;
    ctx.font = FUENTE(ajustarFuente(medir(900), d.precio, L.precio.w, Math.floor(L.precio.h * 0.85)), 900);
    ctx.fillText(d.precio, L.ancho / 2, L.precio.y + L.precio.h / 2);
  }

  // Teléfono abajo, siempre.
  ctx.fillStyle = d.colorAcento;
  ctx.fillRect(L.telefono.x, L.telefono.y, L.telefono.w, L.telefono.h);
  const tel = d.telefono ? `Tel. ${d.telefono}` : 'Falta el teléfono en Perfil de Empresa';
  ctx.fillStyle = textoSobre(d.colorAcento);
  ctx.font = FUENTE(ajustarFuente(medir(800), tel, L.telefono.w * 0.9, Math.floor(L.telefono.h * 0.5)));
  ctx.fillText(tel, L.ancho / 2, L.telefono.y + L.telefono.h / 2);
}

// ── Estilo «Como tus piezas» (06/12/2026) ──────────────────────────────────
// Letra condensada y gruesa en itálica, como la de las piezas modelo. Impact viene
// en Windows y Mac; si no está, cae en Arial Black.
const GRUESA = (tam) => `${tam}px Impact, "Haettenschweiler", "Arial Narrow Bold", "Arial Black", sans-serif`;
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
  g.addColorStop(0, mezclar(acento, '#FFFFFF', 0.45));
  g.addColorStop(0.55, acento);
  g.addColorStop(1, mezclar(acento, '#000000', 0.2));
  return g;
}

function dibujarPiezas(ctx, d) {
  const L = distribucionPiezas(d.formato, { bullets: d.formato === 'historia' ? d.bullets.length : 0 });
  const W = L.ancho, H = L.alto;
  const oscuro = mezclar(d.fondo, '#000000', 0.55);
  const medirG = (t, tam) => { ctx.font = GRUESA(tam); return ctx.measureText(t).width * 1.06; };
  ctx.clearRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Fondo: oscuro con un brillo grande detrás del producto.
  ctx.fillStyle = d.fondo;
  ctx.fillRect(0, 0, W, H);
  const cx = W / 2, cy = L.producto.y + L.producto.h * 0.45;
  let g = ctx.createRadialGradient(cx, cy, 0, cx, cy, H * 0.62);
  g.addColorStop(0, d.brillo);
  g.addColorStop(0.45, mezclar(d.brillo, d.fondo, 0.6));
  g.addColorStop(1, oscuro);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // Rayos de luz diagonales y puntitos (fijos: semillas).
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const r = semillas(40, 11);
  for (let i = 0; i < 7; i++) {
    const x0 = r[i] * W * 1.4 - W * 0.2, ancho = 4 + r[i + 7] * 26;
    const lg = ctx.createLinearGradient(x0, 0, x0 + H * 0.5, H);
    const col = i % 3 === 0 ? d.colorAcento : mezclar(d.brillo, '#FFFFFF', 0.5);
    lg.addColorStop(0, 'rgba(0,0,0,0)'); lg.addColorStop(0.5, col); lg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = 0.10 + r[i + 14] * 0.12;
    ctx.strokeStyle = lg;
    ctx.lineWidth = ancho;
    ctx.beginPath(); ctx.moveTo(x0, 0); ctx.lineTo(x0 + H * 0.5, H); ctx.stroke();
  }
  for (let i = 0; i < 18; i++) {
    ctx.globalAlpha = 0.15 + r[(i + 21) % 40] * 0.35;
    ctx.fillStyle = i % 4 === 0 ? d.colorAcento : '#FFFFFF';
    ctx.beginPath();
    ctx.arc(r[i] * W, r[(i + 5) % 40] * H, 2 + r[(i + 9) % 40] * 7, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Logo grande arriba (o el nombre).
  if (d.logo) {
    const rr = encajar(d.logo.width, d.logo.height, L.logo);
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 24;
    ctx.drawImage(d.logo, rr.x, rr.y, rr.w, rr.h);
    ctx.restore();
  } else if (d.empresa) {
    const tam = ajustarFuente(medirG, d.empresa, L.logo.w, L.logo.h * 0.6);
    textoInclinado(ctx, d.empresa, W / 2, L.logo.y + L.logo.h / 2, tam, (c, t) => { c.fillStyle = '#FFFFFF'; c.fillText(t, 0, 0); });
  }

  // Título: blanco, una palabra en el color de acento, borde oscuro y sombra.
  const lineas = d.titulo.filter(Boolean);
  if (lineas.length) {
    const tamMax = Math.floor((L.titulo.h / lineas.length) * 0.98);
    const tam = Math.min(...lineas.map((l) => ajustarFuente(medirG, l, L.titulo.w, tamMax)));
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
        const enColor = d.acento && p.toUpperCase() === d.acento.toUpperCase();
        textoInclinado(ctx, p, x + anchos[j] / 2, y0 + i * alto, tam, (c, t, tm) => {
          c.lineJoin = 'round';
          c.shadowColor = 'rgba(0,0,0,0.55)'; c.shadowBlur = tm * 0.12; c.shadowOffsetY = tm * 0.05;
          c.strokeStyle = oscuro; c.lineWidth = tm * 0.1; c.strokeText(t, 0, 0);
          c.shadowColor = 'transparent';
          c.fillStyle = enColor ? degradadoAcento(c, d.colorAcento, tm) : '#FFFFFF';
          c.fillText(t, 0, 0);
        });
        x += anchos[j] + esp;
      });
    });
  }

  // Subtítulo (la marca) entre dos rayitas del color de acento.
  if (d.subtitulo) {
    const tam = Math.floor(L.subtitulo.h * 0.75);
    ctx.font = FUENTE(tam, 800);
    const w = ctx.measureText(d.subtitulo).width;
    const y = L.subtitulo.y + L.subtitulo.h / 2;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(d.subtitulo, W / 2, y);
    ctx.fillStyle = d.colorAcento;
    const largo = Math.min(W * 0.12, (L.subtitulo.w - w) / 2 - tam);
    if (largo > 10) {
      ctx.fillRect(W / 2 - w / 2 - tam * 0.5 - largo, y - 3, largo, 6);
      ctx.fillRect(W / 2 + w / 2 + tam * 0.5, y - 3, largo, 6);
    }
  }

  // Podio + producto encima.
  const cajaProd = { ...L.producto, h: L.producto.h * 0.9 };
  const rp = d.producto ? encajar(d.producto.width, d.producto.height, cajaProd) : null;
  const baseY = rp ? rp.y + rp.h : L.producto.y + L.producto.h * 0.9;
  const podW = Math.max(W * 0.5, Math.min(W * 0.8, (rp?.w || W * 0.5) * 1.25));
  const podH = podW * 0.14, podAlto = Math.min(L.producto.y + L.producto.h - baseY, podH * 0.9);
  ctx.save();
  // cuerpo del podio
  g = ctx.createLinearGradient(0, baseY, 0, baseY + podAlto + podH / 2);
  g.addColorStop(0, mezclar(d.fondo, '#FFFFFF', 0.12)); g.addColorStop(1, oscuro);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(cx, baseY + podAlto, podW / 2, podH / 2, 0, 0, Math.PI);
  ctx.lineTo(cx - podW / 2, baseY);
  ctx.ellipse(cx, baseY, podW / 2, podH / 2, 0, Math.PI, 0, true);
  ctx.closePath();
  ctx.fill();
  // tapa con borde de luz
  ctx.shadowColor = d.colorAcento; ctx.shadowBlur = 30;
  ctx.strokeStyle = mezclar(d.colorAcento, '#FFFFFF', 0.2); ctx.lineWidth = 5;
  g = ctx.createRadialGradient(cx, baseY, 0, cx, baseY, podW / 2);
  g.addColorStop(0, mezclar(d.brillo, '#FFFFFF', 0.25)); g.addColorStop(1, mezclar(d.fondo, '#FFFFFF', 0.05));
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.ellipse(cx, baseY, podW / 2, podH / 2, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.restore();
  if (d.producto && rp) {
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 40; ctx.shadowOffsetY = 14;
    ctx.drawImage(d.producto, rp.x, rp.y, rp.w, rp.h);
    ctx.restore();
  }

  // Ventajas (solo historia).
  if (d.formato === 'historia' && d.bullets.length) {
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

  // Precio de catálogo.
  if (d.precio) {
    const tam = ajustarFuente(medirG, d.precio, L.precio.w * 0.9, Math.floor(L.precio.h * 0.95));
    textoInclinado(ctx, d.precio, W / 2, L.precio.y + L.precio.h / 2, tam, (c, t, tm) => {
      c.lineJoin = 'round';
      c.shadowColor = 'rgba(0,0,0,0.6)'; c.shadowBlur = tm * 0.15;
      c.strokeStyle = oscuro; c.lineWidth = tm * 0.1; c.strokeText(t, 0, 0);
      c.shadowColor = 'transparent';
      c.fillStyle = '#FFFFFF'; c.fillText(t, 0, 0);
    });
  }

  // Cinta «YA DISPONIBLE» (paralelogramo del color de acento).
  if (d.sello) {
    const c = L.cinta, sesgo = c.h * 0.35;
    ctx.save();
    ctx.shadowColor = d.colorAcento; ctx.shadowBlur = 28;
    ctx.translate(0, c.y + c.h / 2);
    ctx.fillStyle = (() => { const lg = ctx.createLinearGradient(0, -c.h / 2, 0, c.h / 2); lg.addColorStop(0, mezclar(d.colorAcento, '#FFFFFF', 0.35)); lg.addColorStop(1, d.colorAcento); return lg; })();
    ctx.beginPath();
    ctx.moveTo(c.x + sesgo, -c.h / 2); ctx.lineTo(c.x + c.w + sesgo, -c.h / 2);
    ctx.lineTo(c.x + c.w - sesgo, c.h / 2); ctx.lineTo(c.x - sesgo, c.h / 2);
    ctx.closePath(); ctx.fill();
    ctx.restore();
    const tam = ajustarFuente(medirG, d.sello, c.w * 0.82, Math.floor(c.h * 0.78));
    textoInclinado(ctx, d.sello, W / 2, c.y + c.h / 2, tam, (cc, t) => { cc.fillStyle = textoSobre(d.colorAcento) === '#FFFFFF' ? '#FFFFFF' : oscuro; cc.fillText(t, 0, 0); });
  }

  // Pie: franja oscura con el teléfono.
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(L.pie.x, L.pie.y, L.pie.w, L.pie.h);
  ctx.fillStyle = d.colorAcento;
  ctx.fillRect(L.pie.x, L.pie.y, L.pie.w, 4);
  const tel = d.telefono || 'Falta el teléfono en Perfil de Empresa';
  const tamTel = ajustarFuente((t, tm) => { ctx.font = FUENTE(tm, 800); return ctx.measureText(t).width; }, tel, L.pie.w * 0.7, Math.floor(L.pie.h * 0.5));
  ctx.font = FUENTE(tamTel, 800);
  const wTel = ctx.measureText(tel).width, rad = tamTel * 0.62;
  const xIni = W / 2 - (wTel + rad * 2 + tamTel * 0.5) / 2;
  const yPie = L.pie.y + L.pie.h / 2 + 2;
  ctx.fillStyle = d.colorAcento;
  ctx.beginPath(); ctx.arc(xIni + rad, yPie, rad, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = textoSobre(d.colorAcento);
  ctx.font = FUENTE(Math.floor(rad * 1.1), 900);
  ctx.fillText('☎', xIni + rad, yPie);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = FUENTE(tamTel, 800);
  ctx.textAlign = 'left';
  ctx.fillText(tel, xIni + rad * 2 + tamTel * 0.5, yPie);
  ctx.textAlign = 'center';
}

/** Píxeles de las piezas modelo (achicadas) para sacar su paleta. Solo lectura. */
async function paletaDePiezasModelo(tenantId) {
  if (!tenantId) return null;
  const { data, error } = await supabase.storage.from('equipo-estilo').list(tenantId, { limit: 50, sortBy: { column: 'name', order: 'asc' } });
  if (error) return null;
  const rutas = (data || []).filter((f) => /\.(png|jpe?g|webp)$/i.test(f.name)).slice(0, 8).map((f) => `${tenantId}/${f.name}`);
  if (!rutas.length) return null;
  const { data: firmadas } = await supabase.storage.from('equipo-estilo').createSignedUrls(rutas, 600);
  const cv = document.createElement('canvas');
  cv.width = 40; cv.height = 50;
  const c = cv.getContext('2d', { willReadFrequently: true });
  const partes = [];
  for (const f of firmadas || []) {
    if (!f?.signedUrl) continue;
    try {
      const r = await fetch(f.signedUrl);
      if (!r.ok) continue;
      const img = await createImageBitmap(await r.blob());
      c.clearRect(0, 0, 40, 50);
      c.drawImage(img, 0, 0, 40, 50);
      partes.push(c.getImageData(0, 0, 40, 50).data);
    } catch { /* una que no baje no importa */ }
  }
  if (!partes.length) return null;
  const todo = new Uint8ClampedArray(partes.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of partes) { todo.set(p, o); o += p.length; }
  return { ...paletaDeMuestras(todo), muestras: partes.length };
}

export function ArteConPlantilla({ onUsar = null }) {
  const { empresa, tenantId } = useAuth();
  const [abierto, setAbierto] = useState(false);
  const [deHoy, setDeHoy] = useState([]);
  const [codigo, setCodigo] = useState('');
  const [resultados, setResultados] = useState([]);
  const [pieza, setPieza] = useState(null);
  const [estilo, setEstilo] = useState('piezas'); // 'piezas' (como tus piezas modelo) | 'sencillo'
  const [formato, setFormato] = useState('post');
  const [sello, setSello] = useState('YA DISPONIBLE');
  const [paletaPiezas, setPaletaPiezas] = useState(null); // sacada de las piezas modelo
  const [colorPiezas, setColorPiezas] = useState('De tus piezas');
  const [titulo, setTitulo] = useState('');
  const [acento, setAcento] = useState('');
  const [subtitulo, setSubtitulo] = useState('');
  const [bullets, setBullets] = useState('');
  const [paleta, setPaleta] = useState(PALETAS[0]);
  const [quitarFondo, setQuitarFondo] = useState(true);
  const [imgs, setImgs] = useState({ producto: null, logo: null });
  const [solido, setSolido] = useState(null); // null = lo decide la medición; true/false = a mano
  const [estado, setEstado] = useState({ cargando: false, mensaje: '' });
  const canvasRef = useRef(null);
  const cache = useRef(new Map());

  // Colores de las piezas modelo (solo lectura; una vez por apertura).
  useEffect(() => {
    if (!abierto || paletaPiezas) return;
    let vivo = true;
    paletaDePiezasModelo(tenantId).then((p) => { if (vivo) setPaletaPiezas(p || { ...ESTILO_PIEZAS_BASE, muestras: 0 }); })
      .catch(() => { if (vivo) setPaletaPiezas({ ...ESTILO_PIEZAS_BASE, muestras: 0 }); });
    return () => { vivo = false; };
  }, [abierto, tenantId, paletaPiezas]);

  // Las 3 de hoy, para no tener que buscarlas (solo lectura).
  useEffect(() => {
    if (!abierto) return;
    let vivo = true;
    (async () => {
      const { data: el } = await supabase.from('equipo_auto_elegidas').select('producto_id, rango, fecha, hora_publicar, trabajo_id').eq('fecha', hoyRD()).order('created_at');
      const ids = (el || []).map((e) => e.producto_id).filter(Boolean);
      if (!ids.length) { if (vivo) setDeHoy([]); return; }
      const { data: ps } = await supabase.from('productos').select('id, codigo, descripcion, precio, imagen_url').in('id', ids);
      // (06/12/2026) Con su hora de salida y su trabajo: «Mandar a publicar» llega al Paso 3
      // con la hora puesta y, si Hermes ya escribió los textos, con esos.
      if (vivo) {
        setDeHoy((el || []).filter((e) => e.producto_id).map((e) => {
          const p = (ps || []).find((x) => x.id === e.producto_id);
          return p ? { ...p, _hoy: { fecha: e.fecha, hora: e.hora_publicar, trabajo_id: e.trabajo_id } } : null;
        }).filter(Boolean));
      }
    })();
    return () => { vivo = false; };
  }, [abierto]);

  const buscar = async () => {
    const c = codigo.trim();
    if (!c) return;
    setEstado({ cargando: true, mensaje: '' });
    const { data, error } = await supabase.from('productos').select('id, codigo, descripcion, precio, imagen_url')
      .ilike('codigo', `%${c}%`).order('codigo').limit(8);
    setEstado({ cargando: false, mensaje: error ? error.message : (data || []).length ? '' : 'No encontré ese código.' });
    setResultados(data || []);
  };

  const escoger = (p) => {
    setPieza(p);
    setSolido(null);
    setResultados([]);
    const t = tituloSugerido(p.descripcion);
    setTitulo(t.join('\n'));
    setAcento(t[t.length - 1]?.split(' ').slice(-1)[0] || '');
    setSubtitulo('');
    setBullets('');
  };

  // Fotos: la del producto (con o sin fondo) y el logo de la empresa.
  useEffect(() => {
    if (!pieza) return;
    let vivo = true;
    (async () => {
      setEstado({ cargando: true, mensaje: quitarFondo ? 'Quitando el fondo de la foto (la primera vez tarda un poco)…' : 'Cargando la foto…' });
      try {
        const [producto, logo] = await Promise.all([
          pieza.imagen_url ? cargarImagen(pieza.imagen_url, quitarFondo, cache) : Promise.resolve(null),
          empresa?.logo_url ? cargarImagen(empresa.logo_url, false, cache).catch(() => null) : Promise.resolve(null),
        ]);
        if (!vivo) return;
        setImgs({ producto, logo });
        setEstado({ cargando: false, mensaje: pieza.imagen_url ? '' : 'Esta pieza no tiene foto: sube una en Inventario.' });
      } catch (e) {
        if (vivo) setEstado({ cargando: false, mensaje: `No se pudo preparar la foto: ${e.message}` });
      }
    })();
    return () => { vivo = false; };
  }, [pieza, quitarFondo, empresa?.logo_url]);

  // Si el dueño partió el título con Enter se respeta (2 renglones); si no, se parte solo.
  const lineas = titulo.includes('\n')
    ? titulo.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 2)
    : partirEnLineas(titulo);
  const listaBullets = bullets.split('\n').map((b) => b.trim()).filter(Boolean).slice(0, 3);

  const coloresPiezas = [paletaPiezas || ESTILO_PIEZAS_BASE, ...PALETAS.map(comoPaletaPiezas)];
  // Pieza cromada o clara (mucho semitransparente): sólida por dentro, salvo que el dueño diga otra cosa.
  const versiones = imgs.producto?.normal ? imgs.producto : null;
  const sugiereSolido = !!versiones && versiones.fraccion > LIMITE_SOLIDO;
  const usaSolido = solido ?? sugiereSolido;
  const fotoProducto = versiones ? (usaSolido ? versiones.solido : versiones.normal) : imgs.producto;

  // Dibuja la pieza en un lienzo y en el formato que se pida (la vista previa
  // usa el elegido; «Mandar a publicar» dibuja el feed y la historia).
  const pintarEn = useCallback((cv, fmt) => {
    if (!cv || !pieza) return;
    const f = FORMATOS[fmt];
    cv.width = f.ancho;
    cv.height = f.alto;
    const comun = {
      formato: fmt, titulo: lineas, acento, subtitulo: subtitulo.trim(), bullets: listaBullets, precio: precioTexto(pieza.precio),
      producto: fotoProducto, logo: imgs.logo, telefono: empresa?.telefono || '', empresa: empresa?.nombre || '',
    };
    if (estilo === 'piezas') {
      const p = coloresPiezas.find((x) => x.nombre === colorPiezas) || coloresPiezas[0];
      dibujarPiezas(cv.getContext('2d'), { ...comun, fondo: p.fondo, brillo: p.brillo, colorAcento: p.acento, sello: sello.trim() });
    } else {
      dibujar(cv.getContext('2d'), { ...comun, fondo: paleta.fondo, colorAcento: paleta.acento });
    }
  }, [pieza, estilo, sello, colorPiezas, paletaPiezas, fotoProducto, lineas.join('|'), acento, subtitulo, listaBullets.join('|'), paleta, imgs, empresa?.telefono, empresa?.nombre]); // eslint-disable-line react-hooks/exhaustive-deps

  const pintar = useCallback(() => pintarEn(canvasRef.current, formato), [pintarEn, formato]);

  useEffect(() => { pintar(); }, [pintar]);

  // ── (06/12/2026) «Mandar a publicar»: el mismo camino que «Usar esta pieza» del
  // Paso 2. Se suben el feed (4:5) y la historia (9:16) donde los sube el Paso 2
  // (ai-marketing, pública: Meta la descarga ella misma) y se llena el Paso 3. La
  // publicación la programa el dueño allí, como siempre; al quedar programada,
  // Hermes ya no encarga el arte de IA de esa pieza (equipo_auto_avanzar).
  const [mandando, setMandando] = useState(false);
  const subirArte = async (fmt) => {
    const cv = document.createElement('canvas');
    pintarEn(cv, fmt);
    const blob = await new Promise((ok, mal) => cv.toBlob((b) => (b ? ok(b) : mal(new Error('No se pudo dibujar la pieza'))), 'image/png'));
    const ruta = `promos/${Date.now()}-${Math.random().toString(36).slice(2)}-plantilla-${fmt}.png`;
    const { error } = await supabase.storage.from('ai-marketing').upload(ruta, blob, { contentType: 'image/png' });
    if (error) throw error;
    return supabase.storage.from('ai-marketing').getPublicUrl(ruta).data.publicUrl;
  };
  const mandarAPublicar = async () => {
    if (!pieza || !onUsar || mandando) return;
    setMandando(true);
    setEstado({ cargando: true, mensaje: 'Subiendo el arte (feed e historia)…' });
    try {
      const [feed, historia] = await Promise.all([subirArte('post'), subirArte('historia')]);
      const hoy = pieza._hoy || deHoy.find((p) => p.id === pieza.id)?._hoy || null;
      // Los textos que ya escribió Hermes para esta pieza, si los hay (solo lectura).
      let copy = null;
      if (hoy?.trabajo_id) {
        const { data: ap } = await supabase.from('equipo_aprobaciones').select('contenido, revision_num, creado_en')
          .eq('trabajo_id', hoy.trabajo_id).order('revision_num', { ascending: false }).order('creado_en', { ascending: false }).limit(1);
        copy = ap?.[0]?.contenido?.copy || null;
      }
      const base = textosPlantilla({ descripcion: pieza.descripcion, precio: pieza.precio, telefono: empresa?.telefono, empresa: empresa?.nombre });
      const texto = (x) => (typeof x === 'string' ? x : x?.texto || x?.text || '');
      const { _hoy, ...producto } = pieza;
      onUsar({
        programarPara: programarPara(hoy?.fecha, hoy?.hora),
        producto,
        sinDescuento: true,
        titulo: pieza.descripcion || '',
        media: { imagen_feed: feed, imagen_historia: historia },
        textos: {
          facebook: texto(copy?.facebook) || base.facebook,
          instagram: texto(copy?.instagram) || base.instagram,
          tiktok: base.tiktok,
          youtube: base.youtube,
        },
      });
      setEstado({ cargando: false, mensaje: '' });
    } catch (e) {
      setEstado({ cargando: false, mensaje: `No se pudo mandar a publicar: ${e.message}` });
    } finally {
      setMandando(false);
    }
  };

  const descargar = () => {
    canvasRef.current?.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = nombreArchivo(pieza?.codigo, formato);
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }, 'image/png');
  };

  const palabrasTitulo = lineas.join(' ').split(' ').filter(Boolean);

  return (
    <div className="mb-4 rounded-xl border border-emerald-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-800">
            <Wand2 className="h-4 w-4 text-emerald-600" /> Arte gratis con plantilla
            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700">US$0 por pieza</span>
          </h2>
          <p className="text-xs text-slate-500">
            Se dibuja aquí con la foto real, sin IA de imágenes. No cambia lo de arriba ni publica: descargas el PNG.
          </p>
        </div>
        <button type="button" onClick={() => setAbierto((v) => !v)}
          className="rounded-md border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-50">
          {abierto ? 'Cerrar' : 'Abrir'}
        </button>
      </div>

      {abierto && (
        <div className="mt-3 grid gap-4 lg:grid-cols-[1fr_auto]">
          <div className="space-y-3 text-xs">
            <div>
              <div className="mb-1 font-semibold text-slate-600">1 · La pieza</div>
              {deHoy.length > 0 && (
                <div className="mb-2 flex flex-wrap gap-1">
                  <span className="self-center text-slate-400">Las de hoy:</span>
                  {deHoy.map((p) => (
                    <button key={p.id} type="button" onClick={() => escoger(p)}
                      className={`rounded-full border px-2 py-1 ${pieza?.id === p.id ? 'border-emerald-500 bg-emerald-50 text-emerald-800' : 'border-slate-300 text-slate-700 hover:bg-slate-50'}`}>
                      {p.codigo} · {p.descripcion?.slice(0, 28)}
                    </button>
                  ))}
                </div>
              )}
              <div className="flex gap-1">
                <input value={codigo} onChange={(e) => setCodigo(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') buscar(); }}
                  placeholder="O busca por código" className="w-48 rounded-md border border-slate-300 px-2 py-1" />
                <button type="button" onClick={buscar} className="flex items-center gap-1 rounded-md border border-slate-300 px-2 py-1 hover:bg-slate-50">
                  <Search className="h-3 w-3" /> Buscar
                </button>
              </div>
              {resultados.length > 0 && (
                <ul className="mt-1 max-h-40 overflow-auto rounded-md border border-slate-200">
                  {resultados.map((p) => (
                    <li key={p.id}>
                      <button type="button" onClick={() => escoger(p)} className="w-full px-2 py-1 text-left hover:bg-slate-50">
                        {p.codigo} · {p.descripcion} · {precioTexto(p.precio)}{p.imagen_url ? '' : ' · sin foto'}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {pieza && (
              <>
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="block">
                    <span className="font-semibold text-slate-600">2 · Título (máx. 3 palabras, 2 renglones)</span>
                    <textarea rows={2} value={titulo} onChange={(e) => setTitulo(e.target.value.toUpperCase())}
                      className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1 font-bold" />
                  </label>
                  <div className="space-y-2">
                    <label className="block">
                      <span className="font-semibold text-slate-600">Palabra en color</span>
                      <select value={acento} onChange={(e) => setAcento(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1">
                        <option value="">Ninguna</option>
                        {palabrasTitulo.map((p) => <option key={p} value={p}>{p}</option>)}
                      </select>
                    </label>
                    <label className="block">
                      <span className="font-semibold text-slate-600">Cinta (marca, opcional)</span>
                      <input value={subtitulo} onChange={(e) => setSubtitulo(e.target.value.toUpperCase())} placeholder="Ej.: RHYNO"
                        className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1" />
                    </label>
                  </div>
                </div>
                {formato === 'historia' && (
                  <label className="block">
                    <span className="font-semibold text-slate-600">Ventajas (hasta 3, una por renglón, 2-3 palabras)</span>
                    <textarea rows={3} value={bullets} onChange={(e) => setBullets(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1" />
                  </label>
                )}
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-semibold text-slate-600">Estilo</span>
                  {[['piezas', 'Como tus piezas'], ['sencillo', 'Sencillo']].map(([k, t]) => (
                    <button key={k} type="button" onClick={() => setEstilo(k)}
                      className={`rounded-md border px-2 py-1 ${estilo === k ? 'border-emerald-500 bg-emerald-50 text-emerald-800' : 'border-slate-300'}`}>{t}</button>
                  ))}
                  {estilo === 'piezas' && (
                    <span className="text-slate-400">
                      {paletaPiezas == null ? 'leyendo los colores de tus piezas modelo…'
                        : paletaPiezas.muestras ? `colores sacados de ${paletaPiezas.muestras} pieza(s) modelo` : 'sin piezas modelo: colores de la casa'}
                    </span>
                  )}
                </div>
                {estilo === 'piezas' && (
                  <label className="block">
                    <span className="font-semibold text-slate-600">Cinta de abajo</span>
                    <input value={sello} onChange={(e) => setSello(e.target.value.toUpperCase())} placeholder="YA DISPONIBLE (vacío = sin cinta)"
                      className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1 sm:w-64" />
                  </label>
                )}
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-semibold text-slate-600">3 · Formato</span>
                  {Object.entries(FORMATOS).map(([k, f]) => (
                    <button key={k} type="button" onClick={() => setFormato(k)}
                      className={`rounded-md border px-2 py-1 ${formato === k ? 'border-emerald-500 bg-emerald-50 text-emerald-800' : 'border-slate-300'}`}>{f.nombre}</button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="flex items-center gap-1 font-semibold text-slate-600"><Palette className="h-3 w-3" /> Colores</span>
                  {(estilo === 'piezas' ? coloresPiezas : PALETAS).map((p) => {
                    const activo = estilo === 'piezas' ? colorPiezas === p.nombre : paleta.nombre === p.nombre;
                    return (
                      <button key={p.nombre} type="button" title={p.nombre}
                        onClick={() => (estilo === 'piezas' ? setColorPiezas(p.nombre) : setPaleta(p))}
                        className={`flex h-7 w-12 overflow-hidden rounded-md border-2 ${activo ? 'border-emerald-500' : 'border-slate-200'}`}>
                        <span className="h-full w-2/3" style={{ background: p.brillo ? `radial-gradient(circle, ${p.brillo}, ${p.fondo})` : p.fondo }} />
                        <span className="h-full w-1/3" style={{ background: p.acento }} />
                      </button>
                    );
                  })}
                  <label className="ml-2 flex items-center gap-1">
                    <input type="checkbox" checked={quitarFondo} onChange={(e) => setQuitarFondo(e.target.checked)} /> Quitar el fondo de la foto
                  </label>
                  {quitarFondo && versiones && (
                    <label className="flex items-center gap-1" title="Para piezas cromadas o claras: el quitador de fondo las deja transparentes; esto las rellena con la foto original.">
                      <input type="checkbox" checked={usaSolido} onChange={(e) => setSolido(e.target.checked)} /> Producto sólido
                      <span className="text-slate-400">
                        {solido == null ? (sugiereSolido ? `(automático: quedaba ${Math.round(versiones.fraccion * 100)}% transparente)` : '(automático)') : ''}
                      </span>
                    </label>
                  )}
                </div>
                <p className="text-slate-500">
                  Precio de catálogo: <b>{precioTexto(pieza.precio) || 'sin precio'}</b> (no se edita). Teléfono y logo salen del Perfil de Empresa.
                </p>
              </>
            )}
            {estado.mensaje && (
              <p className={`flex items-center gap-1 ${estado.cargando ? 'text-slate-500' : 'text-amber-700'}`}>
                {estado.cargando && <Loader2 className="h-3 w-3 animate-spin" />} {estado.mensaje}
              </p>
            )}
          </div>

          {pieza && (
            <div className="flex flex-col items-center gap-2">
              <canvas ref={canvasRef} className="rounded-md border border-slate-200 shadow"
                style={{ width: formato === 'historia' ? 220 : 300, height: 'auto' }} />
              <button type="button" onClick={descargar} disabled={estado.cargando}
                className="flex items-center gap-1 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60">
                <Download className="h-3.5 w-3.5" /> Descargar PNG
              </button>
              {onUsar && (
                <button type="button" onClick={mandarAPublicar} disabled={estado.cargando || mandando}
                  title="Sube el arte (feed e historia) y llena «Publicar una promoción» (Paso 3) con la pieza, el precio, los textos y la hora. Ahí lo programas, como el arte de Hermes."
                  className="flex items-center gap-1 rounded-md bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-700 disabled:opacity-60">
                  {mandando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />} Mandar a publicar
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default ArteConPlantilla;
