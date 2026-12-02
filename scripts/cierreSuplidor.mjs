// =====================================================================
// El video del suplidor con NUESTRO cierre (02/12/2026)
// ---------------------------------------------------------------------
// El dueño lo hacía a mano en CapCut: bajaba el reel de Pedro Racing (un
// mayorista: las tiendas comparten su contenido) y al final le ponía
// "DISPONIBLE EN REPUESTOS MORLA" con el logo entrando despacio y una voz en
// off que lo dice. Aquí:
//   1. yt-dlp baja el reel (como estudioVideoSuplidor.mjs).
//   2. El cierre: la última imagen del reel desenfocada y oscura de fondo, el
//      logo oficial entra despacio (aparece y sube un poco), debajo
//      "DISPONIBLE EN" y el nombre de la empresa, y la voz lo dice.
//   3. Se pega al final, con el sonido del reel bajando en el último medio
//      segundo, y sale un MP4 del mismo tamaño que el original.
// Quien lo sube es equipo-worker.mjs (permiso 'video_sup' + creativo-escena).
// =====================================================================

import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { INSTRUCCIONES_VOZ, VOZ } from './armarReel.mjs';

const YTDLP = process.env.YTDLP_CMD || 'yt-dlp';
const FFMPEG = process.env.FFMPEG_CMD || 'ffmpeg';
const FFPROBE = process.env.FFPROBE_CMD || 'ffprobe';
const DIR_FUENTES = path.resolve(import.meta.dirname, '..', 'fuentes');
const fuente = (archivo, respaldo) => (existsSync(path.join(DIR_FUENTES, archivo)) ? path.join(DIR_FUENTES, archivo) : respaldo);
const FUENTE_GRANDE = process.env.REEL_FUENTE_TITULO || fuente('BarlowCondensed-BlackItalic.ttf', 'C:/Windows/Fonts/impact.ttf');
const FUENTE_CHICA = process.env.REEL_FUENTE_TEXTO || fuente('BarlowCondensed-Bold.ttf', 'C:/Windows/Fonts/arialbd.ttf');
const ACENTO = '0xF5A623';

const correr = (cmd, args, { timeout = 300_000 } = {}) => new Promise((resolve, reject) => {
  const p = spawn(cmd, args, { windowsHide: true });
  let out = '';
  let err = '';
  const reloj = setTimeout(() => { p.kill(); reject(new Error(`${path.basename(cmd)} tardó demasiado`)); }, timeout);
  p.stdout.on('data', (d) => { out += d; });
  p.stderr.on('data', (d) => { err += d; });
  p.on('error', (e) => { clearTimeout(reloj); reject(e); });
  p.on('close', (c) => { clearTimeout(reloj); c === 0 ? resolve(out) : reject(new Error(`${path.basename(cmd)}: ${err.slice(-400)}`)); });
});

// Rutas dentro de un filtro de ffmpeg: barras normales y los dos puntos escapados.
const rutaFiltro = (p) => p.replace(/\\/g, '/').replace(/:/g, '\\:');

async function medir(video) {
  const j = JSON.parse(await correr(FFPROBE, ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', video]));
  const v = (j.streams || []).find((s) => s.codec_type === 'video');
  if (!v) throw new Error('El archivo bajado no tiene imagen.');
  const rot = Math.abs(Number(v.tags?.rotate || v.side_data_list?.find((x) => x.rotation != null)?.rotation || 0)) % 180 === 90;
  const par = (n) => Math.max(2, Math.round(Number(n) / 2) * 2);
  return {
    ancho: par(rot ? v.height : v.width), alto: par(rot ? v.width : v.height),
    duracion: Number(j.format?.duration || v.duration || 0),
    audio: (j.streams || []).some((s) => s.codec_type === 'audio'),
  };
}

async function grabarVoz(texto, archivo) {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error('Falta OPENAI_API_KEY para la voz.');
  const pedir = (cuerpo) => fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo),
  });
  let r = await pedir({ model: 'gpt-4o-mini-tts', voice: VOZ, input: texto, response_format: 'mp3', instructions: INSTRUCCIONES_VOZ });
  if (!r.ok) r = await pedir({ model: 'tts-1', voice: 'onyx', input: texto, response_format: 'mp3' });
  if (!r.ok) throw new Error(`TTS ${r.status}: ${(await r.text()).slice(0, 200)}`);
  await writeFile(archivo, Buffer.from(await r.arrayBuffer()));
}

/** "REPUESTOS MORLA" desde el nombre de la empresa (sin SRL ni puntos raros). */
export function nombreParaCierre(empresa) {
  const n = String(empresa || '').replace(/\b(?:s\.?\s?r\.?\s?l\.?|s\.?\s?a\.?|eirl)\b\.?/gi, '').replace(/\s+/g, ' ').trim();
  return n || 'nuestra tienda';
}

/** Para la pantalla: en mayúsculas y, si es muy largo, cortado en una palabra entera. */
export function nombreEnPantalla(nombre, max = 28) {
  const N = String(nombre || '').toUpperCase();
  if (N.length <= max) return N;
  const corte = N.slice(0, max + 1).replace(/\s+\S*$/, '');
  return corte || N.slice(0, max);
}

/** "repuestos morla" → "Repuestos Morla" (también con tildes y ñ). */
export const tituloDe = (t) => String(t || '').toLowerCase().replace(/(^|\s)(\p{Ll})/gu, (_m, a, b) => a + b.toUpperCase());

// Los errores que no se arreglan reintentando van directo a 'error'.
const definitivo = (m) => new Error(`DEFINITIVO: ${m}`);
const MAX_SEG = 120;           // un reel; un video largo no se le pone cierre
const MAX_MB = 38;             // creativo-escena acepta hasta 40 MB

/**
 * Baja el reel y le pega el cierre. Devuelve { mp4: Buffer, duracion, cierre }.
 * logoUrl: el logo oficial de la empresa (config_empresa.logo_url).
 */
export async function armarCierreSuplidor({ url, empresa, logoUrl, archivo = null, vozArchivo = null, log = () => {} }) {
  const dir = await mkdtemp(path.join(tmpdir(), 'cierre-suplidor-'));
  try {
    // archivo: un MP4 ya bajado (pruebas).
    const video = archivo || path.join(dir, 'video.mp4');
    if (!archivo) await correr(YTDLP, ['--no-playlist', '--no-warnings', '--max-filesize', '200M', '-f', 'bv*[height<=1280]+ba/b[height<=1280]/b',
      '--merge-output-format', 'mp4', '-o', video, url], { timeout: 240_000 });
    if (!(await stat(video).catch(() => null))) throw new Error('yt-dlp no dejó el video (¿es privado?).');
    const m = await medir(video);
    const W = m.ancho;
    const H = m.alto;
    if (!(m.duracion > 1)) throw definitivo('El video bajado no tiene duración.');
    if (m.duracion > MAX_SEG) throw definitivo(`El video dura ${Math.round(m.duracion)} s: el cierre es para reels de hasta ${MAX_SEG} s.`);

    // La última imagen del reel, de fondo del cierre.
    const ultima = path.join(dir, 'ultima.jpg');
    await correr(FFMPEG, ['-v', 'error', '-sseof', '-0.25', '-i', video, '-frames:v', '1', '-q:v', '3', '-y', ultima]);

    if (!logoUrl) throw definitivo('La empresa no tiene logo en Perfil de Empresa.');
    const rl = await fetch(logoUrl);
    if (!rl.ok) throw new Error(`No se pudo bajar el logo: HTTP ${rl.status}`);
    const bytesLogo = Buffer.from(await rl.arrayBuffer());
    const esPng = bytesLogo.subarray(0, 4).toString('hex') === '89504e47';
    const esJpg = bytesLogo.subarray(0, 3).toString('hex') === 'ffd8ff';
    const esWebp = bytesLogo.subarray(8, 12).toString('latin1') === 'WEBP';
    if (!esPng && !esJpg && !esWebp) throw definitivo('El logo de la empresa tiene que ser PNG, JPG o WEBP.');
    const logo = path.join(dir, esPng ? 'logo.png' : esJpg ? 'logo.jpg' : 'logo.webp');
    await writeFile(logo, bytesLogo);
    const ml = JSON.parse(await correr(FFPROBE, ['-v', 'error', '-print_format', 'json', '-show_streams', logo])).streams?.[0] || {};
    const proporcion = Number(ml.height) > 0 && Number(ml.width) > 0 ? Number(ml.height) / Number(ml.width) : 1;

    const nombreCompleto = nombreParaCierre(empresa);
    const nombre = nombreEnPantalla(nombreCompleto);
    const frase = `¡Disponible en ${tituloDe(nombreCompleto)}!`;
    // vozArchivo: una voz ya grabada (pruebas, sin gastar en la voz).
    const voz = vozArchivo || path.join(dir, 'voz.mp3');
    if (!vozArchivo) await grabarVoz(frase, voz);
    const dVoz = Number(String(await correr(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', voz])).trim()) || 2;
    const L = Math.max(3.4, dVoz + 1.2);

    await writeFile(path.join(dir, 'l1.txt'), 'DISPONIBLE EN', 'utf8');
    await writeFile(path.join(dir, 'l2.txt'), nombre, 'utf8');
    const lado = Math.min(W, H);
    const tam1 = Math.round(lado * 0.075);
    const tam2 = Math.round(lado * 0.105 * Math.min(1, 16 / Math.max(10, nombre.length)));
    let anchoLogo = Math.round(W * (H > W ? 0.62 : 0.4));
    if (anchoLogo * proporcion > H * 0.36) anchoLogo = Math.round((H * 0.36) / proporcion);
    anchoLogo -= anchoLogo % 2;
    const altoLogo = Math.round(anchoLogo * proporcion);
    const arribaLogo = Math.round((H - altoLogo) / 2 - H * 0.09);
    // El logo entra despacio: aparece en 1.3 s y sube un poco mientras aparece.
    const yLogo = `(H-h)/2-${Math.round(H * 0.09)}+${Math.round(H * 0.06)}*max(0,1-t/1.3)`;
    const alfaTexto = (desde) => `alpha='if(lt(t,${desde}),0,min(1,(t-${desde})/0.5))'`;
    const yTexto1 = String(arribaLogo + altoLogo + Math.round(H * 0.035));
    const filtro = [
      `[0:v]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=24:2,eq=brightness=-0.32:saturation=0.7,setsar=1,fps=30[fondo]`,
      `[1:v]scale=${anchoLogo}:-1,format=rgba,fade=t=in:st=0.15:d=1.3:alpha=1[logo]`,
      `[fondo][logo]overlay=x=(W-w)/2:y='${yLogo}':format=auto[con_logo]`,
      `[con_logo]drawtext=fontfile='${rutaFiltro(FUENTE_CHICA)}':textfile='${rutaFiltro(path.join(dir, 'l1.txt'))}':fontsize=${tam1}:fontcolor=white:borderw=3:bordercolor=0x000000@0.6:x=(w-text_w)/2:y=${yTexto1}:${alfaTexto(0.9)},`
        + `drawtext=fontfile='${rutaFiltro(FUENTE_GRANDE)}':textfile='${rutaFiltro(path.join(dir, 'l2.txt'))}':fontsize=${tam2}:fontcolor=${ACENTO}:borderw=4:bordercolor=0x000000@0.7:x=(w-text_w)/2:y=${yTexto1}+${Math.round(tam1 * 1.25)}:${alfaTexto(1.15)},format=yuv420p[v]`,
      `[2:a]adelay=350|350,aresample=44100,aformat=channel_layouts=stereo,apad,atrim=0:${L.toFixed(2)}[a]`,
    ].join(';');
    const cierre = path.join(dir, 'cierre.mp4');
    await correr(FFMPEG, ['-v', 'error', '-loop', '1', '-t', L.toFixed(2), '-i', ultima, '-loop', '1', '-t', L.toFixed(2), '-i', logo, '-i', voz,
      '-filter_complex', filtro, '-map', '[v]', '-map', '[a]', '-t', L.toFixed(2),
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-r', '30', '-c:a', 'aac', '-b:a', '128k', '-y', cierre]);

    // El reel, al mismo formato, y el cierre pegado al final.
    const fin = Math.max(0, m.duracion - 0.5).toFixed(2);
    const final = path.join(dir, 'final.mp4');
    const entradas = ['-i', video, '-i', cierre];
    if (!m.audio) entradas.push('-f', 'lavfi', '-t', m.duracion.toFixed(2), '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100');
    const audioReel = m.audio ? '[0:a]' : '[2:a]';
    await correr(FFMPEG, ['-v', 'error', ...entradas, '-filter_complex', [
      `[0:v]scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p[v0]`,
      `${audioReel}aresample=44100,aformat=channel_layouts=stereo,afade=t=out:st=${fin}:d=0.5[a0]`,
      `[1:v]setsar=1,fps=30,format=yuv420p[v1]`,
      `[1:a]aresample=44100,aformat=channel_layouts=stereo[a1]`,
      '[v0][a0][v1][a1]concat=n=2:v=1:a=1[v][a]',
    ].join(';'), '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23',
    '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', '-y', final], { timeout: 600_000 });

    const mp4 = await readFile(final);
    if (mp4.length > MAX_MB * 1024 * 1024) throw definitivo(`El video con el cierre pesa ${(mp4.length / 1024 / 1024).toFixed(0)} MB; el máximo es ${MAX_MB} MB.`);
    log(`  cierre del suplidor: ${W}x${H}, ${(m.duracion + L).toFixed(1)} s, ${(mp4.length / 1024 / 1024).toFixed(1)} MB`);
    return { mp4, duracion: m.duracion + L, cierre: L };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
