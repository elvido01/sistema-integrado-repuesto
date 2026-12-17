// ════════════════════════════════════════════════════════════════════════
//  UN VIDEO VERTICAL A PARTIR DE UNA IMAGEN
// ════════════════════════════════════════════════════════════════════════
//  TikTok y YouTube Shorts piden video; el Comercial-Creativo entrega
//  imágenes. Mientras no haya video de verdad, el dueño lo pidió así: "que se
//  utilice la misma imagen tipo vertical para YouTube y TikTok".
//
//  La imagen de la historia en un lienzo 1080×1920, con un acercamiento lento
//  de 8 segundos para que no sea una foto congelada (las dos plataformas
//  empujan menos lo que no se mueve). Sin servidor y sin pagar un servicio.
//
//  (16/12/2026) Se arma CUADRO POR CUADRO con WebCodecs + mp4-muxer, a 30
//  cuadros por segundo fijos, como Videos IA. Antes se grababa en tiempo real
//  con MediaRecorder y en una PC ocupada salía a 14 cuadros por segundo:
//  TikTok (por Zernio) lo rechazó ("frame rate between 23-60 FPS").
//  MediaRecorder queda solo para un navegador sin WebCodecs.
// ════════════════════════════════════════════════════════════════════════
import { ArrayBufferTarget, Muxer } from 'mp4-muxer';

const TIPOS = [
  'video/mp4;codecs=avc1',
  'video/mp4',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
];
const CODECS_VIDEO = ['avc1.640028', 'avc1.4d0028', 'avc1.42e028'];

function cargarImagen(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    // Sin esto el lienzo queda "manchado" por venir de otro dominio y el
    // navegador se niega a grabarlo. El almacenamiento público lo permite.
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('No se pudo abrir la imagen de la historia.'));
    img.src = url;
  });
}

/** Qué formato de video sabe grabar este navegador con MediaRecorder, o null. */
export function formatoDeVideo() {
  if (typeof window === 'undefined' || !window.MediaRecorder?.isTypeSupported) return null;
  return TIPOS.find((t) => window.MediaRecorder.isTypeSupported(t)) || null;
}

// Ceder el turno sin setTimeout (que en una pestaña escondida espera 1 s).
const ceder = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(0); });

async function codecH264(ancho, alto, fps) {
  if (typeof window === 'undefined' || !window.VideoEncoder || !window.VideoFrame) return null;
  for (const codec of CODECS_VIDEO) {
    const cfg = { codec, width: ancho, height: alto, bitrate: 5_000_000, framerate: fps, avc: { format: 'avc' } };
    const r = await window.VideoEncoder.isConfigSupported(cfg).catch(() => null);
    if (r?.supported) return cfg;
  }
  return null;
}

/**
 * Graba un video vertical con la imagen.
 * @returns {Promise<{blob: Blob, mime: string, ext: string}>}
 */
export async function videoDesdeImagen(url, {
  segundos = 8, ancho = 1080, alto = 1920, fps = 30, acercamiento = 0.08,
} = {}) {
  const img = await cargarImagen(url);
  const lienzo = document.createElement('canvas');
  lienzo.width = ancho;
  lienzo.height = alto;
  const ctx = lienzo.getContext('2d');

  // "Cubrir": la imagen llena el 9:16 entero, recortando si no es exacta, y
  // se acerca poco a poco desde el centro.
  const dibujar = (t) => {
    const escala = Math.max(ancho / img.width, alto / img.height) * (1 + acercamiento * t);
    const w = img.width * escala;
    const h = img.height * escala;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, ancho, alto);
    ctx.drawImage(img, (ancho - w) / 2, (alto - h) / 2, w, h);
  };

  const cfg = await codecH264(ancho, alto, fps);
  if (cfg) return armarMp4({ cfg, lienzo, dibujar, segundos, ancho, alto, fps });
  return grabarEnVivo({ lienzo, dibujar, segundos, fps });
}

// El cuadro del segundo t se dibuja para t: sale a `fps` fijos aunque la PC
// vaya lenta o la pestaña se esconda.
async function armarMp4({ cfg, lienzo, dibujar, segundos, ancho, alto, fps }) {
  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: 'avc', width: ancho, height: alto, frameRate: fps },
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
  });
  let fallo = null;
  const ve = new window.VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: (e) => { fallo = fallo || e; } });
  try {
    ve.configure(cfg);
    const cuadros = Math.round(segundos * fps);
    for (let i = 0; i < cuadros; i += 1) {
      if (fallo) throw fallo;
      dibujar(cuadros > 1 ? i / (cuadros - 1) : 1);
      const fr = new window.VideoFrame(lienzo, { timestamp: Math.round((i * 1e6) / fps), duration: Math.round(1e6 / fps) });
      ve.encode(fr, { keyFrame: i % (fps * 2) === 0 });
      fr.close();
      while (ve.encodeQueueSize > 6) await ceder();
      if (i % 10 === 0) await ceder();
    }
    await ve.flush();
    if (fallo) throw fallo;
    muxer.finalize();
    const blob = new Blob([muxer.target.buffer], { type: 'video/mp4' });
    if (!blob.size) throw new Error('El video salió vacío. Vuelve a intentarlo.');
    return { blob, mime: 'video/mp4', ext: 'mp4' };
  } finally {
    if (ve.state !== 'closed') ve.close();
  }
}

// Respaldo para un navegador sin WebCodecs: grabación en tiempo real.
async function grabarEnVivo({ lienzo, dibujar, segundos, fps }) {
  const tipo = formatoDeVideo();
  if (!tipo) throw new Error('Este navegador no puede grabar video. Usa Chrome o Edge.');
  const flujo = lienzo.captureStream(fps);
  const grabadora = new MediaRecorder(flujo, { mimeType: tipo, videoBitsPerSecond: 6_000_000 });
  const trozos = [];
  grabadora.ondataavailable = (e) => { if (e.data && e.data.size) trozos.push(e.data); };
  const terminado = new Promise((resolve) => { grabadora.onstop = resolve; });

  dibujar(0);
  grabadora.start(250);
  const inicio = performance.now();
  // setInterval y no requestAnimationFrame: rAF se detiene si el dueño cambia
  // de pestaña mientras se graba, y el video se quedaba a medias.
  await new Promise((resolve) => {
    const reloj = setInterval(() => {
      const t = Math.min(1, (performance.now() - inicio) / (segundos * 1000));
      dibujar(t);
      if (t >= 1) { clearInterval(reloj); resolve(); }
    }, 1000 / fps);
  });

  grabadora.stop();
  await terminado;
  flujo.getTracks().forEach((pista) => pista.stop());

  const mime = tipo.split(';')[0];
  const blob = new Blob(trozos, { type: mime });
  if (!blob.size) throw new Error('El video salió vacío. Vuelve a intentarlo.');
  return { blob, mime, ext: mime === 'video/mp4' ? 'mp4' : 'webm' };
}
