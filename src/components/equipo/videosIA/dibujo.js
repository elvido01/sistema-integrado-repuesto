// =====================================================================
// Videos IA — un cuadro de la plantilla «Repuestos iluminados» (12/12/2026)
// ---------------------------------------------------------------------
// Lo usan la vista previa (a media escala) y la grabación del MP4 en el
// navegador (a tamaño real): lo que se ve es exactamente lo que se publica.
// Las medidas salen de disenoDe (src/lib/videosIA.js).
// =====================================================================
import { AZUL, AZUL_OSCURO, CELESTE, NARANJA, renglones, tramoEn } from '@/lib/videosIA';

// La llamada a la acción del cierre si no se escribe otra (2 renglones).
export const CTA_PREDETERMINADA = '¡Escríbenos y pide\nel tuyo!';

export const FUENTE = (t) => `bold ${t}px "Segoe UI", Arial, sans-serif`;
const dinero = (n) => `RD$${Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
const contener = (img, w, h) => {
  const k = Math.min(w / img.width, h / img.height);
  return [img.width * k, img.height * k];
};

/** Abre una imagen sin «manchar» el lienzo (si no, el navegador no deja grabarlo). */
export function cargarImagen(url) {
  return new Promise((resolve) => {
    if (!url) { resolve(null); return; }
    const i = new Image();
    i.crossOrigin = 'anonymous';
    i.onload = () => resolve(i);
    i.onerror = () => resolve(null);
    i.src = url;
  });
}

/** Las imágenes de un video: moto, logo y la foto de cada pieza. */
export async function cargarImagenes({ moto, empresa, escenas }) {
  const [m, l, ...fotos] = await Promise.all([cargarImagen(moto?.foto), cargarImagen(empresa?.logo), ...(escenas || []).map((e) => cargarImagen(e.foto))]);
  return { moto: m, logo: l, fotos };
}

/**
 * Dibuja el cuadro del segundo t en coordenadas del diseño (D.W × D.H).
 * El que llama pone la escala con ctx.setTransform.
 */
export function dibujarCuadro(ctx, { D, t, tiempos, imgs, escenas, moto, empresa = {}, opciones = {}, guion }) {
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, D.W, D.H);
  D.fondo.forEach((f) => {
    ctx.beginPath();
    f.poly.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = f.color;
    ctx.fill();
  });
  const corre = imgs.logo ? 0 : -(D.empresa.x - D.logo.x);
  if (imgs.logo) {
    const [w, h] = contener(imgs.logo, D.logo.w, D.logo.h);
    ctx.drawImage(imgs.logo, D.logo.x + (D.logo.w - w) / 2, D.logo.y + (D.logo.h - h) / 2, w, h);
  }
  ctx.textAlign = 'left';
  ctx.fillStyle = AZUL_OSCURO;
  ctx.font = FUENTE(D.empresa.tam);
  ctx.fillText(String(empresa?.nombre || '').toUpperCase(), D.empresa.x + corre, D.empresa.y);
  ctx.fillStyle = AZUL;
  ctx.font = FUENTE(D.sub.tam);
  ctx.fillText(`CATÁLOGO   /   ${String(moto?.marca || '').toUpperCase()}`, D.sub.x + corre, D.sub.y);
  ctx.textAlign = 'center';
  ctx.fillStyle = AZUL_OSCURO;
  ctx.font = FUENTE(D.titulo.tam);
  ctx.fillText(String(moto?.modelo || '').toUpperCase(), D.titulo.x, D.titulo.y, D.titulo.ancho);

  const tr = tramoEn(t, tiempos);
  const n = (escenas || []).length;
  const activa = tr.tipo === 'pieza' && escenas[tr.k];
  let bw = D.moto.ancho;
  if (!activa) {
    const [a, b] = D.moto.anchoIntro;
    const desde = tr.tipo === 'intro' ? t : t - tiempos.cierre[0];
    bw = a + (b - a) * Math.min(1, desde / 2.7);
  }
  const fa = moto?.ancho || imgs.moto?.width || 1;
  const fh = moto?.alto || imgs.moto?.height || 1;
  const bh = bw * fh / fa;
  const mx = D.moto.cx - bw / 2;
  const my = D.moto.cy - bh / 2;
  if (imgs.moto) ctx.drawImage(imgs.moto, mx, my, bw, bh);

  if (activa) {
    const e = escenas[tr.k];
    const potencia = Math.max(0, Math.min(1, tr.desde * 7 + 0.1, (tr.dur - tr.desde) * 8));
    const pulso = 0.75 + 0.25 * Math.cos(8 * tr.desde);
    const color = e.color || NARANJA;
    const k = Number(e.intensidad ?? 1);
    const camino = () => {
      ctx.beginPath();
      (e.poligonos || []).forEach((P) => {
        P.forEach(([x, y], i) => (i ? ctx.lineTo(mx + x * bw, my + y * bh) : ctx.moveTo(mx + x * bw, my + y * bh)));
        ctx.closePath();
      });
    };
    ctx.save();
    ctx.shadowColor = color;
    ctx.shadowBlur = 26 * (bw / 773);
    ctx.globalAlpha = Math.min(1, 0.62 * potencia * k);
    ctx.fillStyle = color;
    camino();
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.globalAlpha = Math.min(1, 0.48 * pulso * potencia * Math.min(1.4, k));
    ctx.fillStyle = '#ffae14';
    camino();
    ctx.fill();
    ctx.globalAlpha = 0.97 * potencia;
    ctx.strokeStyle = color;
    ctx.lineWidth = 6 * (bw / 773);
    ctx.lineJoin = 'round';
    camino();
    ctx.stroke();
    ctx.restore();
    // La línea hasta la tarjeta, que se dibuja sola en 0,35 s.
    const [px, py] = e.punto || [0.5, 0.5];
    const X = mx + px * bw;
    const Y = my + py * bh;
    const pts = D.linea(X, Y);
    let largo = 0;
    for (let i = 1; i < pts.length; i += 1) largo += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    const avance = Math.min(1, tr.desde / 0.35) * largo;
    [['#fff', 13.5], [color, 7.5]].forEach(([c2, w]) => {
      ctx.save();
      ctx.strokeStyle = c2;
      ctx.lineWidth = w;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.setLineDash([avance, largo]);
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
      ctx.restore();
    });
    ctx.beginPath();
    ctx.arc(X, Y, 15, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 4.5;
    ctx.strokeStyle = '#fff';
    ctx.stroke();
    // La tarjeta con la foto real.
    const off = 30 * (D.W / 720) * (1 - potencia);
    const T = D.tarjeta;
    ctx.beginPath();
    ctx.roundRect(T.x + T.borde / 2, T.y + off + T.borde / 2, T.w - T.borde, T.h - T.borde, T.r);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.lineWidth = T.borde;
    ctx.strokeStyle = color;
    ctx.stroke();
    const foto = imgs.fotos[tr.k];
    if (foto) {
      const [w, h] = contener(foto, T.foto[0], T.foto[1]);
      ctx.drawImage(foto, T.x + (T.w - w) / 2, T.y + off + (T.h - h) / 2, w, h);
    } else {
      ctx.fillStyle = '#ef4444';
      ctx.font = FUENTE(26);
      ctx.textAlign = 'center';
      ctx.fillText('SIN FOTO', T.x + T.w / 2, T.y + off + T.h / 2);
    }
    if (opciones.precios && Number(e.precio) > 0) {
      const tp = Math.round(D.nombre.tam * 0.62);
      const et = dinero(e.precio);
      const ancho = et.length * tp * 0.6 + tp * 1.2;
      const alto = tp * 1.5;
      const cx = T.x + T.w / 2;
      // En el borde de abajo de la tarjeta, pero sin salirse del video (en el cuadrado quedaba cortado).
      const cy = Math.min(T.y + T.h + off, D.H - alto / 2 - 10);
      ctx.beginPath();
      ctx.roundRect(cx - ancho / 2, cy - alto / 2, ancho, alto, alto / 2);
      ctx.fillStyle = NARANJA;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = FUENTE(tp);
      ctx.textAlign = 'center';
      ctx.fillText(et, cx, cy + tp * 0.36);
    }
    ctx.textAlign = 'left';
    const EI = D.enInventario;
    ctx.beginPath();
    ctx.arc(EI.x + EI.tam * 0.32, EI.y - EI.tam * 0.34, EI.tam * 0.28, 0, Math.PI * 2);
    ctx.fillStyle = '#22c55e';
    ctx.fill();
    ctx.fillStyle = NARANJA;
    ctx.font = FUENTE(EI.tam);
    ctx.fillText('EN INVENTARIO', EI.x + EI.tam * 0.8, EI.y);
    ctx.fillStyle = '#fff';
    ctx.font = FUENTE(D.nombre.tam);
    renglones(e.nombre, D.nombre.max, D.nombre.lineas).forEach((l, i) => ctx.fillText(l, D.nombre.x, D.nombre.y + off + i * D.nombre.alto));
    ctx.fillStyle = CELESTE;
    ctx.font = FUENTE(D.contador.tam);
    ctx.fillText(`${String(tr.k + 1).padStart(2, '0')}   /   ${String(n).padStart(2, '0')}`, D.contador.x, D.contador.y);
    if (opciones.codigos && e.codigo) {
      ctx.font = FUENTE(Math.round(D.contador.tam * 0.8));
      ctx.fillText(`Cód. ${e.codigo}`, D.contador.x + D.contador.tam * 6.4, D.contador.y);
    }
    const B = D.barra;
    const hueco = B.ancho * 0.02;
    const w = (B.ancho - hueco * (n - 1)) / n;
    for (let i = 0; i < n; i += 1) {
      const L = B.x + i * (w + hueco);
      ctx.fillStyle = '#304677';
      ctx.beginPath(); ctx.roundRect(L, B.y, w, B.alto, B.alto / 2); ctx.fill();
      if (i <= tr.k) {
        ctx.fillStyle = NARANJA;
        ctx.beginPath(); ctx.roundRect(L, B.y, w * (i < tr.k ? 1 : Math.min(1, tr.u)), B.alto, B.alto / 2); ctx.fill();
      }
    }
  } else {
    const I = D.intro;
    const intro = tr.tipo === 'intro';
    const l = intro
      ? [`¿Tienes una ${moto?.marca || ''}`.trim(), `${moto?.modelo || ''}?`, `CONOCE ESTOS ${n} REPUESTOS`]
      : opciones.mostrar_cta === false
        ? ['', String(empresa?.nombre || '').toUpperCase(), '']
        : [...(opciones.cta ?? CTA_PREDETERMINADA).split('\n').concat('').slice(0, 2), String(empresa?.nombre || '').toUpperCase()];
    ctx.textAlign = 'center';
    [['#fff', 0], [NARANJA, 1], ['#fff', 2]].forEach(([c2, i]) => {
      ctx.fillStyle = c2;
      ctx.font = FUENTE(I.tam[i]);
      ctx.fillText(l[i], I.cx, I.y[i], I.ancho);
    });
    if (!intro && empresa?.whatsapp) {
      ctx.fillStyle = '#fff';
      ctx.font = FUENTE(D.pie.tam[0]);
      ctx.fillText(`WhatsApp ${empresa.whatsapp}`, D.pie.cx, D.pie.y[0]);
    }
    // La dirección, debajo (el cuadrado no tiene renglón para ella: va solo en el texto de redes).
    if (!intro && empresa?.direccion && D.pie.tam[1] > 0) {
      ctx.fillStyle = '#cfd8ea';
      ctx.font = FUENTE(D.pie.tam[1]);
      ctx.fillText(empresa.direccion, D.pie.cx, empresa?.whatsapp ? D.pie.y[1] : D.pie.y[0], I.ancho);
    }
  }
  if (opciones.subtitulos) {
    const frase = tr.tipo === 'pieza' ? guion?.piezas?.[tr.k] : tr.tipo === 'intro' ? guion?.intro : guion?.cierre;
    if (frase) {
      const S = D.subtitulos;
      const ls = renglones(frase, S.max, 2);
      const alto = ls.length * S.tam * 1.25 + S.tam * 0.6;
      const ancho = Math.min(D.W - 60, Math.max(...ls.map((x) => x.length)) * S.tam * 0.56 + S.tam * 1.4);
      ctx.fillStyle = 'rgba(7,25,68,0.78)';
      ctx.beginPath(); ctx.roundRect(S.cx - ancho / 2, S.y - alto, ancho, alto, S.tam * 0.5); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = FUENTE(S.tam);
      ctx.textAlign = 'center';
      ls.forEach((x, i) => ctx.fillText(x, S.cx, S.y - alto + S.tam * 1.15 + i * S.tam * 1.25));
    }
  }
}
