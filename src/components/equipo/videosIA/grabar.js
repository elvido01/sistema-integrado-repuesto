// =====================================================================
// Videos IA — el MP4 se arma en el navegador (12/12/2026)
// ---------------------------------------------------------------------
// Como «Arte gratis con plantilla»: sin worker, sin Hermes, sin PC encendida.
// Cada cuadro (30 por segundo, a tamaño real: 1080×1920, 1080×1080 o
// 1920×1080) se dibuja con dibujarCuadro —el mismo de la vista previa— y se
// codifica con WebCodecs (H.264); la voz + música + efectos (mezclar, el
// mismo sonido del motor de Node) va en AAC. mp4-muxer los junta en un MP4
// con el índice al principio (faststart), como lo piden Facebook/Instagram.
//
// NO se graba en tiempo real: el cuadro del segundo t se dibuja para t, así
// que sale igual de fluido en una PC lenta que en una rápida, y no importa
// si la pestaña se esconde. (La primera versión grababa la pantalla con
// MediaRecorder y en una PC lenta salía a 12 cuadros por segundo.)
// =====================================================================
import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { disenoDe, mezclar, tiemposDelGuion } from '@/lib/videosIA';
import { cargarImagenes, dibujarCuadro } from './dibujo';

const FPS = 30;
const TASA = 44100;
const COLA = 0.5;            // medio segundo quieto al final, como el motor
const CLAVE_CADA = FPS * 2;  // un cuadro completo cada 2 s
const CODECS_VIDEO = ['avc1.640028', 'avc1.4d0028', 'avc1.42e028'];

const configVideo = (codec, W, H) => ({ codec, width: W, height: H, bitrate: 5_000_000, framerate: FPS, avc: { format: 'avc' } });
const configAudio = { codec: 'mp4a.40.2', sampleRate: TASA, numberOfChannels: 1, bitrate: 160_000 };

// Ceder el turno sin setTimeout (que en una pestaña escondida espera 1 s).
const ceder = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(0); });

/** null si este navegador puede armar el MP4; si no, el motivo. */
export async function sinMp4(formato = 'vertical') {
  if (typeof window === 'undefined' || !window.VideoEncoder || !window.AudioEncoder || !window.VideoFrame) {
    return 'Este navegador no sabe armar video. Usa Chrome o Edge actualizados.';
  }
  const D = disenoDe(formato);
  const [v, a] = await Promise.all([elegirCodec(D.W, D.H), window.AudioEncoder.isConfigSupported(configAudio).catch(() => null)]);
  if (!v) return 'Este navegador no codifica H.264 a ese tamaño. Usa Chrome o Edge actualizados.';
  if (!a?.supported) return 'Este navegador no codifica el audio AAC. Usa Chrome o Edge actualizados.';
  return null;
}

async function elegirCodec(W, H) {
  for (const c of CODECS_VIDEO) {
    const r = await window.VideoEncoder.isConfigSupported(configVideo(c, W, H)).catch(() => null);
    if (r?.supported) return c;
  }
  return null;
}

/**
 * Arma el video completo.
 * @param {object} o  formato, moto {marca,modelo,foto,ancho,alto}, escenas, guion, ajustes,
 *                    alineacion, audioUrl, opciones, empresa {nombre,logo,whatsapp},
 *                    alAvance(0..1), senal (AbortSignal)
 * @returns {Promise<{blob: Blob, mime: string, duracion: number, cuadros: number}>}
 */
export async function grabarVideo({
  formato = 'vertical', moto, escenas, guion, ajustes = [], alineacion = null, audioUrl,
  opciones = {}, empresa = {}, alAvance = () => {}, senal = null,
}) {
  const motivo = await sinMp4(formato);
  if (motivo) throw new Error(motivo);
  if (!audioUrl) throw new Error('Primero graba la voz.');
  const D = disenoDe(formato);
  const codec = await elegirCodec(D.W, D.H);
  const cortar = () => { if (senal?.aborted) throw new Error('Cancelado.'); };

  // ── El sonido: la voz decodificada a 44,1 kHz + música + efectos ──
  const r = await fetch(audioUrl);
  if (!r.ok) throw new Error(`No se pudo bajar la voz (${r.status}).`);
  const buf = await new OfflineAudioContext(1, TASA, TASA).decodeAudioData(await r.arrayBuffer());
  const tiempos = tiemposDelGuion(guion, { alineacion, duracion: buf.duration, ajustes });
  const total = tiempos.duracion + COLA;
  const cuadros = Math.ceil(total * FPS);
  const sonido = mezclar(buf.getChannelData(0), Math.round((cuadros / FPS) * TASA), {
    tasa: TASA, musica: opciones.musica !== false, efectos: opciones.efectos !== false,
    entradas: tiempos.piezas.map(([a]) => a),
  });

  // ── Las imágenes ──
  const imgs = await cargarImagenes({ moto, empresa, escenas });
  if (!imgs.moto) throw new Error('No se pudo abrir la foto de la moto.');
  const sinFoto = (escenas || []).filter((_, i) => !imgs.fotos[i]).map((e) => e.nombre);
  if (sinFoto.length) throw new Error(`No se pudo abrir la foto de: ${sinFoto.join(', ')}.`);
  cortar();

  const lienzo = document.createElement('canvas');
  lienzo.width = D.W;
  lienzo.height = D.H;
  const ctx = lienzo.getContext('2d');

  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: 'avc', width: D.W, height: D.H, frameRate: FPS },
    audio: { codec: 'aac', numberOfChannels: 1, sampleRate: TASA },
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
  });
  let fallo = null;
  const ve = new window.VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: (e) => { fallo = fallo || e; } });
  const ae = new window.AudioEncoder({ output: (c, m) => muxer.addAudioChunk(c, m), error: (e) => { fallo = fallo || e; } });
  try {
    ve.configure(configVideo(codec, D.W, D.H));
    ae.configure(configAudio);

    // Audio de una vez, en trozos de 0,1 s.
    const trozo = TASA / 10;
    for (let i = 0; i < sonido.length; i += trozo) {
      const n = Math.min(trozo, sonido.length - i);
      const ad = new window.AudioData({ format: 'f32-planar', sampleRate: TASA, numberOfFrames: n, numberOfChannels: 1, timestamp: Math.round((i / TASA) * 1e6), data: sonido.slice(i, i + n) });
      ae.encode(ad);
      ad.close();
    }

    // Video cuadro por cuadro.
    for (let i = 0; i < cuadros; i += 1) {
      cortar();
      if (fallo) throw fallo;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      dibujarCuadro(ctx, { D, t: Math.min(i / FPS, total), tiempos, imgs, escenas, moto, empresa, opciones, guion });
      const fr = new window.VideoFrame(lienzo, { timestamp: Math.round((i * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
      ve.encode(fr, { keyFrame: i % CLAVE_CADA === 0 });
      fr.close();
      // No llenar la cola del codificador más rápido de lo que la vacía.
      while (ve.encodeQueueSize > 6) await ceder();
      if (i % 5 === 0) { alAvance(i / cuadros); await ceder(); }
    }
    await Promise.all([ve.flush(), ae.flush()]);
    if (fallo) throw fallo;
    muxer.finalize();
    alAvance(1);
    const blob = new Blob([muxer.target.buffer], { type: 'video/mp4' });
    return { blob, mime: 'video/mp4', duracion: cuadros / FPS, cuadros };
  } finally {
    if (ve.state !== 'closed') ve.close();
    if (ae.state !== 'closed') ae.close();
  }
}
