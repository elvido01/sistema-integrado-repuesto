// =====================================================================
// Videos IA — un trabajo de la cola, de punta a punta (12/12/2026)
// ---------------------------------------------------------------------
// Lo llama equipo-worker.mjs (el Comercial-Creativo de la PC) en cada vuelta:
//   1. hermes.videos_ia_tomar(): el proyecto con sus datos verificados AHORA
//      (existencia, precio, foto del artículo, zonas, logo, WhatsApp).
//   2. La voz: si ya existe una narración con la misma huella (texto + voz
//      + ajustes) se baja y se reutiliza — cero créditos. Si no, UNA
//      petición a ElevenLabs con marcas de tiempo; se sube y se guarda.
//   3. accion = 'video': motor.mjs arma el MP4 y se sube con un permiso de
//      un uso por creativo-escena. El worker no tiene la llave del
//      almacenamiento ni publica nada: publicar es el Paso 3, del dueño.
// Cada trabajo en su carpeta temporal; se borra al terminar.
// =====================================================================

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { renderizar, correr } from './motor.mjs';
import { narrar, listarVoces, creditos } from './elevenlabs.mjs';
import { VOZ_PREDETERMINADA, centroDe, huellaNarracion, nombreComercial, unirGuion } from '../../src/lib/videosIA.js';

const FFPROBE = process.env.FFPROBE_CMD || 'ffprobe';
const definitivo = (m) => new Error(`DEFINITIVO: ${m}`);
class Cancelado extends Error {}

/** Lo que la base trae de la voz, con lo de fábrica donde venga vacío. */
export function vozDe(v) {
  const out = { ...VOZ_PREDETERMINADA };
  Object.entries(v || {}).forEach(([k, val]) => { if (val !== null && val !== undefined && val !== '') out[k] = val; });
  return out;
}

/** Lo que no puede faltar antes de gastar (voz o render). */
export function problemasDe(t) {
  const p = [];
  const escenas = t.escenas || [];
  if (!escenas.length) p.push('el video no tiene piezas');
  const u = unirGuion(t.guion);
  if (u.piezas.length !== escenas.length) p.push(`el guion tiene ${u.piezas.length} frase(s) de pieza y el video ${escenas.length}`);
  if (!u.texto.trim()) p.push('el guion está vacío');
  if (u.texto.length > 2500) p.push('el guion pasa de 2.500 letras');
  if (t.accion === 'video') {
    if (!t.moto?.foto) p.push('falta la foto de la moto');
    escenas.forEach((e, i) => {
      const n = e.nombre || `pieza ${i + 1}`;
      if (!e.zona_id || !Array.isArray(e.poligonos) || !e.poligonos.length) p.push(`${n}: no tiene zona marcada en esta foto`);
      else if (e.revisar) p.push(`${n}: su zona está por revisar (cambió la foto)`);
      if (!e.producto_id) p.push(`${n}: el artículo ya no existe`);
      else if (!e.activo) p.push(`${n}: el artículo está inactivo`);
      else if (!(Number(e.existencia) > 0)) p.push(`${n}: está agotado (no se promociona)`);
      if (!e.foto) p.push(`${n}: el artículo no tiene foto`);
    });
  }
  return p;
}

/** La configuración del motor a partir de lo que entregó la base. */
export function configDelMotor(t) {
  const o = t.opciones || {};
  const modelo = String(t.moto?.modelo || '').trim();
  return {
    formato: t.formato,
    moto: { titulo: modelo, marca: t.moto?.marca, modelo, foto: t.moto?.foto, ancho: t.moto?.ancho, alto: t.moto?.alto },
    escenas: (t.escenas || []).map((e) => ({
      nombre: e.nombre, poligonos: e.poligonos, punto: e.punto || centroDe(e.poligonos), color: e.color,
      intensidad: e.intensidad, foto: e.foto, precio: e.precio, codigo: e.codigo,
    })),
    guion: t.guion,
    ajustes: t.ajustes || [],
    empresa: {
      nombre: nombreComercial(t.empresa?.nombre),
      logo: o.logo === false ? null : t.empresa?.logo,
      whatsapp: o.whatsapp === undefined ? t.empresa?.telefono : (o.whatsapp || ''),
      direccion: o.mostrar_direccion ? (o.direccion || t.empresa?.direccion || '') : '',
    },
    opciones: { precios: !!o.precios, codigos: !!o.codigos, subtitulos: !!o.subtitulos, musica: o.musica !== false, efectos: o.efectos !== false },
    textos: o.cta ? { cierre1: o.cta.split('\n')[0], cierre2: o.cta.split('\n')[1] || '' } : undefined,
  };
}

async function duracionDe(archivo) {
  const s = (await correr(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', archivo])).toString();
  return Number(s.trim()) || null;
}

async function subir(escribir, id, tipo, cuerpo, contentType) {
  const p = (await escribir('SELECT hermes.videos_ia_permiso($1,$2) AS r', [id, tipo])).rows[0]?.r;
  if (!p?.ok) {
    if (/no se está armando/.test(p?.motivo || '')) throw new Cancelado('cancelado');
    throw new Error(p?.motivo || 'la base no dio permiso para subir');
  }
  const r = await fetch(p.url, { method: 'POST', headers: { 'Content-Type': contentType, 'x-permiso-escena': p.token }, body: cuerpo });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j?.ok || !j.url) throw new Error(j?.error || `subida HTTP ${r.status}`);
  return j.url;
}

/** La voz con OpenAI (el proveedor de siempre de MotoFlow): sin marcas de tiempo, se reparte por largo. */
async function vozOpenAI(texto) {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw definitivo('Falta OPENAI_API_KEY para la voz de OpenAI.');
  const { INSTRUCCIONES_VOZ, VOZ } = await import('../armarReel.mjs');
  const r = await fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'gpt-4o-mini-tts', voice: VOZ, input: texto, response_format: 'mp3', instructions: INSTRUCCIONES_VOZ }),
  });
  if (!r.ok) throw new Error(`TTS ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return { mp3: Buffer.from(await r.arrayBuffer()), alineacion: null, caracteres: texto.length, creditos: 0 };
}

/**
 * Toma un video de la cola y lo procesa. Devuelve true si había trabajo.
 * escribir(sql, params) = la conexión del worker (hermes_readonly).
 * proveedorVoz: para pruebas (sin gastar): ({texto, voz}) => {mp3, alineacion, caracteres, creditos}.
 */
export async function procesarVideoIA({ escribir, log = () => {}, proveedorVoz = null }) {
  const t = (await escribir('SELECT hermes.videos_ia_tomar() AS r')).rows[0]?.r;
  if (!t) return false;
  log(`video IA ${t.id} · ${t.accion} · intento ${t.intento}`);
  let ultimo = { pct: -10, en: 0 };
  const avance = async (pct, paso, estado) => {
    if (pct - ultimo.pct < 5 && Date.now() - ultimo.en < 4000) return;
    ultimo = { pct, en: Date.now() };
    const r = (await escribir('SELECT hermes.videos_ia_avance($1,$2,$3,$4) AS r', [t.id, estado, pct, paso])).rows[0]?.r;
    if (!r?.ok) throw new Cancelado('cancelado desde la pantalla');
  };
  const dir = await mkdtemp(path.join(tmpdir(), 'video-ia-'));
  try {
    const problemas = problemasDe(t);
    if (problemas.length) throw definitivo(`No se puede: ${problemas.join('; ')}.`);

    // ── La voz ──
    const voz = vozDe(t.voz);
    const { texto } = unirGuion(t.guion);
    const huella = huellaNarracion(texto, voz);
    const audio = path.join(dir, 'voz.mp3');
    let nar = (await escribir('SELECT hermes.videos_ia_narracion_buscar($1,$2) AS r', [t.tenant_id, huella])).rows[0]?.r;
    if (nar) {
      log('  voz reutilizada (0 créditos)');
      const r = await fetch(nar.audio_url);
      if (!r.ok) throw new Error(`No se pudo bajar la voz guardada: HTTP ${r.status}`);
      await writeFile(audio, Buffer.from(await r.arrayBuffer()));
      await escribir('SELECT hermes.videos_ia_narracion_guardar($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9::jsonb,$10,$11,$12) AS r',
        [t.id, huella, nar.texto, nar.proveedor, nar.voz_id, nar.modelo, JSON.stringify(nar.ajustes || {}), nar.audio_url,
          nar.alineacion ? JSON.stringify(nar.alineacion) : null, nar.duracion, nar.caracteres, 0]);
    } else {
      await avance(3, 'grabando la voz', 'generando_narracion');
      const grabar = proveedorVoz || (voz.proveedor === 'openai' ? ({ texto: tx }) => vozOpenAI(tx) : narrar);
      const g = await grabar({ texto, voz });
      await writeFile(audio, g.mp3);
      const dur = await duracionDe(audio);
      const url = await subir(escribir, t.id, 'audio_ia', g.mp3, 'audio/mpeg');
      const ajustes = { stability: voz.stability, similarity_boost: voz.similarity_boost, speed: voz.speed };
      await escribir('SELECT hermes.videos_ia_narracion_guardar($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9::jsonb,$10,$11,$12) AS r',
        [t.id, huella, texto, voz.proveedor, voz.voz_id, voz.modelo, JSON.stringify(ajustes), url,
          g.alineacion ? JSON.stringify(g.alineacion) : null, dur, g.caracteres, g.creditos]);
      nar = { alineacion: g.alineacion };
      log(`  voz grabada: ${g.caracteres} letras, ${g.creditos} créditos${g.alineacion ? '' : ' (sin marcas de tiempo: se reparte por largo)'}`);
    }
    if (t.accion === 'narracion') { log('  voz lista para escuchar'); return true; }

    // ── El video ──
    await avance(6, 'preparando fotos', 'preparando_fotos');
    const salida = path.join(dir, 'video.mp4');
    const r = await renderizar({
      cfg: configDelMotor(t), audio, alineacion: nar.alineacion || null, dir, salida, log,
      avance: (pct, paso) => avance(pct, paso === 'renderizando' ? 'armando el video' : 'preparando fotos',
        paso === 'renderizando' ? 'renderizando' : 'preparando_fotos'),
    });
    const mp4 = await readFile(salida);
    const url = await subir(escribir, t.id, 'video_ia', mp4, 'video/mp4');
    const g = (await escribir('SELECT hermes.videos_ia_guardar($1,$2,$3) AS r', [t.id, url, r.duracion])).rows[0]?.r;
    log(g?.ok ? `  listo: ${url} (${(mp4.length / 1048576).toFixed(1)} MB, ${r.duracion.toFixed(1)} s)` : '  subido, pero ya no se esperaba (lo cancelaron)');
  } catch (e) {
    if (e instanceof Cancelado) log(`  ${e.message}: se deja`);
    else {
      log('  no salió:', e.message);
      await escribir('SELECT hermes.videos_ia_error($1,$2)', [t.id, e.message]).catch(() => {});
    }
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
  return true;
}

/** La pantalla pidió la lista de voces: se trae con la llave de la PC y se deja en la base. */
export async function procesarVoces({ escribir, log = () => {} }) {
  const t = (await escribir('SELECT hermes.videos_ia_voces_tomar() AS r')).rows[0]?.r;
  if (!t?.tenant_id) return false;
  try {
    const [voces, cr] = await Promise.all([listarVoces(), creditos()]);
    await escribir('SELECT hermes.videos_ia_voces_guardar($1,$2::jsonb,$3::jsonb)', [t.tenant_id, JSON.stringify(voces), JSON.stringify(cr)]);
    log(`  voces de ElevenLabs: ${voces.length}`);
  } catch (e) {
    await escribir('SELECT hermes.videos_ia_voces_guardar($1,$2::jsonb,$3::jsonb)',
      [t.tenant_id, JSON.stringify([]), JSON.stringify({ error: String(e.message).replace(/^DEFINITIVO:\s*/, '').slice(0, 160) })]).catch(() => {});
    log('  no se pudieron traer las voces:', e.message);
  }
  return true;
}
