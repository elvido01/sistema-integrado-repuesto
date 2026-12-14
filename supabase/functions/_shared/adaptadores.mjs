// ════════════════════════════════════════════════════════════════════════
//  ADAPTADORES DE PUBLICACIÓN — uno por red y formato
// ════════════════════════════════════════════════════════════════════════
//
//  Reglas de la casa, que valen para todos:
//
//   1. `fetch` ENTRA POR PARÁMETRO. Así estas funciones se prueban sin red y
//      sin tocar ninguna cuenta de verdad (tests/publicadorAdaptadores.test.js).
//      Es también la razón de que este archivo sea .mjs plano: lo importa la
//      Edge Function en Deno y lo importa vitest en Node, sin dos copias que
//      se separen con el tiempo.
//
//   2. EL TOKEN NUNCA VA EN LA URL. Va en la cabecera Authorization. En la URL
//      acaba en los registros de Meta, en los de cualquier proxy por el medio
//      y en los nuestros. Hay una prueba que lo vigila.
//
//   3. TODOS DEVUELVEN LA MISMA FORMA:
//        { ok, external_post_id, external_url, error, http, paso,
//          token_vencido, sin_autorizar }
//      El que llama no tiene que saber de qué red viene.
//
//   4. NADIE INVENTA UN ÉXITO. Si la plataforma no devuelve un id, es un
//      fallo, por mucho que el HTTP diga 200.
// ════════════════════════════════════════════════════════════════════════

import { youtubeShort } from './youtube.mjs';
import { tiktokBandeja, tiktokDirecto } from './tiktok.mjs';

export const V_META = 'v22.0';

/** Meta avisa del token muerto con el código 190 (y subcódigos 463/467). */
function esTokenVencido(err) {
  if (!err) return false;
  const code = Number(err.code);
  const sub = Number(err.error_subcode);
  return code === 190 || sub === 463 || sub === 467;
}

/** Una llamada a Meta: token en la cabecera, datos en el cuerpo. */
async function meta(fetchFn, url, token, cuerpo) {
  const r = await fetchFn(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(cuerpo),
  });
  let body = null;
  try { body = await r.json(); } catch { /* puede no venir JSON */ }
  return { http: r.status, ok: r.ok && !body?.error, body, err: body?.error || null };
}

/** Una lectura a Meta (GET), con el token también en la cabecera. */
async function metaLeer(fetchFn, url, token) {
  const r = await fetchFn(url, { method: 'GET', headers: { Authorization: `Bearer ${token}` } });
  let body = null;
  try { body = await r.json(); } catch { /* puede no venir JSON */ }
  return { http: r.status, ok: r.ok && !body?.error, body, err: body?.error || null };
}

/** Instagram todavía no terminó de procesar el contenedor: se reintenta. */
function noEstaLista(err) {
  if (!err) return false;
  return Number(err.code) === 9007 || Number(err.error_subcode) === 2207027;
}

const pausa = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

function fallo(res, paso) {
  return {
    ok: false,
    paso,
    http: res.http,
    error: res.err?.message || `HTTP ${res.http}`,
    token_vencido: esTokenVencido(res.err),
  };
}

// ── FACEBOOK ────────────────────────────────────────────────────────────
export async function facebookFeed({ fetchFn, token, cuentaId, media, texto }) {
  const res = await meta(fetchFn, `https://graph.facebook.com/${V_META}/${cuentaId}/photos`,
    token, { url: media.imagen, caption: texto });
  if (!res.ok) return fallo(res, 'publicar');
  const id = res.body?.post_id || res.body?.id;
  if (!id) return { ok: false, paso: 'publicar', http: res.http, error: 'Facebook contestó 200 pero sin id de publicación.' };
  return { ok: true, external_post_id: String(id), external_url: `https://facebook.com/${id}` };
}

// La historia de una página tiene su propio camino: se sube la foto SIN
// publicarla (published=false) y después se convierte en historia.
export async function facebookHistoria({ fetchFn, token, cuentaId, media, esperar = pausa }) {
  // (14/12/2026) Sin imagen vertical pero con video (Videos IA): historia de video.
  if (!media.imagen && media.video) return facebookHistoriaVideo({ fetchFn, token, cuentaId, media, esperar });
  const subida = await meta(fetchFn, `https://graph.facebook.com/${V_META}/${cuentaId}/photos`,
    token, { url: media.imagen, published: false });
  if (!subida.ok) return fallo(subida, 'subir');
  const photoId = subida.body?.id;
  if (!photoId) return { ok: false, paso: 'subir', http: subida.http, error: 'Facebook no devolvió el id de la foto.' };

  const hist = await meta(fetchFn, `https://graph.facebook.com/${V_META}/${cuentaId}/photo_stories`,
    token, { photo_id: photoId });
  if (!hist.ok) return fallo(hist, 'historia');
  const id = hist.body?.post_id || hist.body?.id;
  if (!id) return { ok: false, paso: 'historia', http: hist.http, error: 'Facebook no devolvió el id de la historia.' };
  // facebook.com/<id de la historia> no abre nada ("Este contenido no está
  // disponible", 29/09): las historias se ven desde las de la página, 24 horas.
  return { ok: true, external_post_id: String(id), external_url: `https://www.facebook.com/stories/${cuentaId}` };
}

// (14/12/2026) Historia de VIDEO de la página: como el reel, en tres pasos
// (start → subir por URL a rupload → finish) contra /video_stories.
export async function facebookHistoriaVideo({ fetchFn, token, cuentaId, media, esperar = pausa }) {
  if (!media.video) return { ok: false, paso: 'iniciar', error: 'Falta el video de la historia.' };
  const ini = await meta(fetchFn, `https://graph.facebook.com/${V_META}/${cuentaId}/video_stories`, token, { upload_phase: 'start' });
  if (!ini.ok) return fallo(ini, 'iniciar');
  const id = ini.body?.video_id;
  if (!id) return { ok: false, paso: 'iniciar', http: ini.http, error: 'Facebook no dio el id de la historia de video.' };
  const up = await fetchFn(ini.body?.upload_url || `https://rupload.facebook.com/video-upload/${V_META}/${id}`, {
    method: 'POST',
    headers: { Authorization: `OAuth ${token}`, file_url: media.video },
  });
  let upBody = null;
  try { upBody = await up.json(); } catch { /* puede no venir JSON */ }
  if (!up.ok || upBody?.error || upBody?.success === false) {
    return { ok: false, paso: 'subir', http: up.status, error: upBody?.error?.message || upBody?.debug_info?.message || `HTTP ${up.status}`, token_vencido: esTokenVencido(upBody?.error) };
  }
  // Facebook baja el video por su cuenta (file_url). El finish antes de que
  // termine de bajarlo contesta "Invalid parameter" (14/12, Stryker: 3 intentos
  // fallidos así). Se mira el estado de la subida hasta 60 s y luego el finish.
  for (let i = 0; i < 12; i += 1) {
    await esperar(5000);
    const st = await metaLeer(fetchFn, `https://graph.facebook.com/${V_META}/${id}?fields=status`, token);
    const s2 = st.body?.status;
    if (s2?.uploading_phase?.status === 'error' || s2?.video_status === 'error') {
      return { ok: false, paso: 'subir', http: st.http, error: `Facebook no pudo bajar el video de la historia: ${s2?.uploading_phase?.error?.message || 'error'}` };
    }
    if (s2?.uploading_phase?.status === 'complete' || s2?.video_status === 'ready' || s2?.processing_phase?.status) break;
  }
  let fin = null;
  for (let i = 0; i < 4; i += 1) {
    if (i > 0) await esperar(5000);
    fin = await meta(fetchFn, `https://graph.facebook.com/${V_META}/${cuentaId}/video_stories`, token, { upload_phase: 'finish', video_id: id });
    if (fin.ok && fin.body?.success !== false) break;
  }
  if (!fin.ok || fin.body?.success === false) {
    const r = fallo(fin, 'historia');
    return { ...r, error: `historia de video (finish): ${r.error}` };
  }
  const postId = fin.body?.post_id || id;
  return { ok: true, external_post_id: String(postId), external_url: `https://www.facebook.com/stories/${cuentaId}` };
}

// (20/10/2026) Video vertical en la página (promo de MotoFlow por las redes
// de Morla). /videos con file_url: Facebook baja el video él mismo y, si es
// vertical y corto, lo muestra también como reel.
export async function facebookVideo({ fetchFn, token, cuentaId, media, texto, esperar = pausa }) {
  if (!media.video) return { ok: false, paso: 'publicar', error: 'Falta el video.' };
  const res = await meta(fetchFn, `https://graph.facebook.com/${V_META}/${cuentaId}/videos`,
    token, { file_url: media.video, description: texto });
  if (!res.ok) return fallo(res, 'publicar');
  const id = res.body?.id;
  if (!id) return { ok: false, paso: 'publicar', http: res.http, error: 'Facebook contestó 200 pero sin id del video.' };
  // Facebook procesa el video unos segundos después de aceptarlo; mientras
  // tanto no deja comentar (el primer comentario del 20/10 se perdió así).
  // Se espera a que diga publicado, hasta 60 s; si no, sale igual.
  for (let i = 0; i < 12; i += 1) {
    await esperar(5000);
    const st = await metaLeer(fetchFn, `https://graph.facebook.com/${V_META}/${id}?fields=status`, token);
    const fase = st.body?.status;
    if (fase?.video_status === 'error') {
      return { ok: false, paso: 'procesar', http: st.http, error: 'Facebook no pudo procesar el video.' };
    }
    if (fase?.publishing_phase?.publish_status === 'published') break;
  }
  return { ok: true, external_post_id: String(id), external_url: `https://www.facebook.com/${cuentaId}/videos/${id}` };
}

// (01/11/2026) REEL de Facebook por la API de Reels (video_reels), no por
// /videos: un video normal no entra en la pestaña de Reels y llega a menos
// gente. Tres pasos: start (Facebook da el id), subir por URL (rupload) y
// finish con el texto. "Piezas de la semana" es horizontal y de minutos:
// su texto trae la línea "[video largo]" y sale como video normal.
const VIDEO_LARGO = /^\s*\[video largo\]\s*$/im;

export async function facebookReel({ fetchFn, token, cuentaId, media, texto = '', esperar = pausa }) {
  if (!media.video) return { ok: false, paso: 'publicar', error: 'Falta el video.' };
  const limpio = String(texto).split(/\r?\n/).filter((l) => !VIDEO_LARGO.test(l)).join('\n').trim();
  if (VIDEO_LARGO.test(String(texto))) {
    return facebookVideo({ fetchFn, token, cuentaId, media, texto: limpio, esperar });
  }

  const ini = await meta(fetchFn, `https://graph.facebook.com/${V_META}/${cuentaId}/video_reels`,
    token, { upload_phase: 'start' });
  if (!ini.ok) return fallo(ini, 'iniciar');
  const id = ini.body?.video_id;
  if (!id) return { ok: false, paso: 'iniciar', http: ini.http, error: 'Facebook no dio el id del reel.' };

  // La subida va a rupload con el token como "OAuth" (así lo pide Meta) y
  // la URL pública del video en la cabecera file_url: Facebook lo descarga.
  const up = await fetchFn(ini.body?.upload_url || `https://rupload.facebook.com/video-upload/${V_META}/${id}`, {
    method: 'POST',
    headers: { Authorization: `OAuth ${token}`, file_url: media.video },
  });
  let upBody = null;
  try { upBody = await up.json(); } catch { /* puede no venir JSON */ }
  if (!up.ok || upBody?.error || upBody?.success === false) {
    return { ok: false, paso: 'subir', http: up.status, error: upBody?.error?.message || upBody?.debug_info?.message || `HTTP ${up.status}`, token_vencido: esTokenVencido(upBody?.error) };
  }

  const fin = await meta(fetchFn, `https://graph.facebook.com/${V_META}/${cuentaId}/video_reels`,
    token, { upload_phase: 'finish', video_id: id, video_state: 'PUBLISHED', description: limpio });
  if (!fin.ok || fin.body?.success === false) return fallo(fin, 'publicar');

  // Facebook procesa el reel después del finish; hasta 90 s mirando el estado.
  for (let i = 0; i < 18; i += 1) {
    await esperar(5000);
    const st = await metaLeer(fetchFn, `https://graph.facebook.com/${V_META}/${id}?fields=status`, token);
    const s = st.body?.status;
    if (s?.video_status === 'error' || s?.processing_phase?.status === 'error' || s?.publishing_phase?.status === 'error') {
      const msg = s?.processing_phase?.error?.message || s?.publishing_phase?.error?.message;
      return { ok: false, paso: 'procesar', http: st.http, error: `Facebook no pudo procesar el reel${msg ? `: ${msg}` : '.'}` };
    }
    if (s?.publishing_phase?.status === 'complete' || s?.video_status === 'ready') break;
  }
  return { ok: true, external_post_id: String(id), external_url: `https://www.facebook.com/reel/${id}` };
}

// (20/10/2026) El primer comentario de la propia cuenta (el enlace de
// registro de la promo de MotoFlow). Solo Facebook e Instagram dejan
// comentar por la API. Si falla, la publicación sigue publicada.
export async function comentarPrimero({ fetchFn, token, platform, postId, texto }) {
  if (!texto || !postId) return { ok: false, error: 'sin texto o sin id' };
  let url;
  if (platform === 'facebook') url = `https://graph.facebook.com/${V_META}/${postId}/comments`;
  else if (platform === 'instagram') {
    const host = String(token).startsWith('IGAA') ? 'graph.instagram.com' : 'graph.facebook.com';
    url = `https://${host}/${V_META}/${postId}/comments`;
  } else return { ok: false, error: `${platform} no deja comentar por la API` };
  const res = await meta(fetchFn, url, token, { message: texto });
  if (!res.ok) return fallo(res, 'comentar');
  return { ok: true, id: res.body?.id || null };
}

// ── INSTAGRAM (siempre dos pasos: contenedor y publicación) ─────────────
async function instagram({ fetchFn, token, cuentaId, contenedor, esperar = pausa }) {
  const host = String(token).startsWith('IGAA') ? 'graph.instagram.com' : 'graph.facebook.com';
  const ident = String(token).startsWith('IGAA') ? 'me' : cuentaId;

  const c = await meta(fetchFn, `https://${host}/${V_META}/${ident}/media`, token, contenedor);
  if (!c.ok) return fallo(c, 'contenedor');
  const creationId = c.body?.id;
  if (!creationId) return { ok: false, paso: 'contenedor', http: c.http, error: 'Instagram no devolvió el id del contenedor.' };

  // (04/10/2026) Un REEL no se publica hasta que Instagram termina de bajar
  // y procesar el video (status_code FINISHED). Suele ser de 20 a 60 s. Se
  // pregunta cada 5 s hasta 90 s; si no, se dice y la próxima vuelta del
  // publicador lo intenta de nuevo con un contenedor nuevo.
  // (14/12/2026) También la historia de video: el video tiene que procesarse antes.
  if (contenedor.media_type === 'REELS' || contenedor.video_url) {
    let listo = false;
    for (let i = 0; i < 18 && !listo; i += 1) {
      await esperar(5000);
      const st = await metaLeer(fetchFn, `https://${host}/${V_META}/${creationId}?fields=status_code,status`, token);
      const code = st.body?.status_code;
      if (code === 'FINISHED') listo = true;
      else if (code === 'ERROR' || code === 'EXPIRED') {
        return { ok: false, paso: 'procesar', http: st.http, error: `Instagram no pudo procesar el video: ${st.body?.status || code}` };
      }
    }
    if (!listo) return { ok: false, paso: 'procesar', error: 'Instagram sigue procesando el video del reel; se reintenta en la próxima vuelta.' };
  }

  // Instagram a veces necesita un momento para procesar la imagen del
  // contenedor, y el segundo paso contesta "media not ready" (9007). Eso NO
  // es un fallo: se espera y se reintenta. Hasta tres veces; si no, sí falla.
  let p = null;
  for (let intento = 0; intento < 4; intento += 1) {
    if (intento > 0) await esperar(3000);
    p = await meta(fetchFn, `https://${host}/${V_META}/${ident}/media_publish`, token, { creation_id: creationId });
    if (p.ok || !noEstaLista(p.err)) break;
  }
  if (!p.ok) return fallo(p, 'publicar');
  const id = p.body?.id;
  if (!id) return { ok: false, paso: 'publicar', http: p.http, error: 'Instagram contestó 200 pero sin id.' };

  // El enlace NO se arma a mano: instagram.com/p/<...> lleva el código corto
  // de la publicación, no este id, y armado a mano daba un enlace roto. Se le
  // pide a Instagram. Si no lo da, queda sin enlace — publicado igual, porque
  // el id sí es de verdad; lo que nunca se hace es inventar la URL.
  const l = await metaLeer(fetchFn, `https://${host}/${V_META}/${id}?fields=permalink`, token);
  const permalink = l.ok ? (l.body?.permalink || null) : null;
  return { ok: true, external_post_id: String(id), external_url: permalink, creation_id: creationId };
}

export const instagramFeed = ({ fetchFn, token, cuentaId, media, texto, esperar }) =>
  instagram({ fetchFn, token, cuentaId, esperar, contenedor: { image_url: media.imagen, caption: texto } });

// El reel sale también en el feed del perfil (share_to_feed), como hace la
// app cuando uno sube un reel a mano.
export const instagramReel = ({ fetchFn, token, cuentaId, media, texto, esperar }) => (media.video
  ? instagram({ fetchFn, token, cuentaId, esperar,
      // (22/10/2026) La portada: el cuadro a 0.4 s, ya con la pieza y el gancho
      // (antes Instagram tomaba el primero, que salía blanco).
      contenedor: { media_type: 'REELS', video_url: media.video, caption: texto, share_to_feed: true, thumb_offset: 400 } })
  : Promise.resolve({ ok: false, paso: 'contenedor', error: 'Falta el video del reel.' }));

// (14/12/2026) Sin imagen vertical pero con video (Videos IA): historia de video.
export const instagramHistoria = ({ fetchFn, token, cuentaId, media, esperar }) =>
  instagram({ fetchFn, token, cuentaId, esperar, contenedor: (!media.imagen && media.video)
    ? { video_url: media.video, media_type: 'STORIES' }
    : { image_url: media.imagen, media_type: 'STORIES' } });

// ── TIKTOK: a la bandeja del dueño ──────────────────────────────────────
// Desde el 30/09/2026 el video va como BORRADOR a la bandeja de TikTok del
// dueño (video.upload), que lo publica él desde el teléfono. Vive en
// tiktok.mjs. La publicación directa no se usa: sin la auditoría exige poner
// la cuenta entera en privado. Que una promoción salga a TikTok sigue
// dependiendo de la cuenta conectada y habilitada, como las demás redes.
// (01/11/2026) Si el dueño eligió "publicar directo" en la pantalla
// (media.tiktok.modo = 'directo', con a quién se muestra y los interruptores),
// va por video.publish; si no, a la bandeja como siempre.
export function tiktokVideo({ fetchFn, token, media, texto }) {
  if (media?.tiktok?.modo === 'directo') return tiktokDirecto({ fetchFn, token, media, texto, opciones: media.tiktok });
  return tiktokBandeja({ fetchFn, token, media });
}

// YouTube ya sube de verdad (29/09/2026): el canal está conectado por OAuth
// con youtube.upload. Vive en youtube.mjs y sube en PRIVADO por defecto;
// Google además fuerza privado mientras el proyecto no pase su auditoría.
// Que una promoción real salga a YouTube sigue dependiendo de la cuenta
// (`publicacion_habilitada`), que el publicador revisa antes de llamar aquí.
export { youtubeShort };

// ── El de mentira, para probar y para ensayar sin publicar ──────────────
export function adaptadorDePrueba(guion = {}) {
  const llamadas = [];
  const fn = async ({ destino }) => {
    const clave = `${destino.platform}:${destino.placement}`;
    llamadas.push(clave);
    const r = guion[clave] ?? guion.porDefecto ?? { ok: true };
    if (r.ok === false) return r;
    return {
      ok: true,
      external_post_id: r.external_post_id || `FALSO-${clave}-${llamadas.length}`,
      external_url: r.external_url || `https://ejemplo/${clave}/${llamadas.length}`,
    };
  };
  fn.llamadas = llamadas;
  return fn;
}

// ── El mapa ─────────────────────────────────────────────────────────────
export const ADAPTADORES = {
  'facebook:feed': facebookFeed,
  'facebook:story': facebookHistoria,
  'facebook:reel': facebookReel,
  'instagram:feed': instagramFeed,
  'instagram:story': instagramHistoria,
  'instagram:reel': instagramReel,
  'tiktok:reel': tiktokVideo,
  'tiktok:short': tiktokVideo,
  'youtube:short': youtubeShort,
  'youtube:reel': youtubeShort,
};

/**
 * Publica UN destino.
 *
 * Lo primero que hace es no publicar: si el destino ya trae id o enlace, ya
 * salió, y volver a mandarlo sería publicarlo dos veces. La base también lo
 * impide con un disparador; esto lo impide antes de gastar una llamada.
 */
export async function publicarDestino({ fetchFn, destino, cuenta, media, texto, adaptadores = ADAPTADORES }) {
  if (destino.external_post_id || destino.external_url) {
    return { ok: true, ya_estaba: true, external_post_id: destino.external_post_id, external_url: destino.external_url };
  }
  if (destino.bloqueo_motivo) {
    return { ok: false, sin_autorizar: true, error: destino.bloqueo_motivo };
  }

  const clave = `${destino.platform}:${destino.placement}`;
  const adaptador = adaptadores[clave];
  if (!adaptador) return { ok: false, error: `No hay adaptador para ${clave}.` };

  // Los de "todavía no" contestan sin token y sin red: no hay nada que pedirle
  // a una plataforma que no deja publicar.
  if (adaptador.sinAutorizar) return adaptador({ destino });

  if (!cuenta?.token) {
    return { ok: false, error: `No hay token para ${destino.platform}: la cuenta no está conectada.` };
  }

  try {
    // `privacidad` solo la usa YouTube (los demás la ignoran) y solo viaja
    // si la cuenta la trae: sin ella, youtubeShort sube en privado.
    const extra = cuenta.privacidad ? { privacidad: cuenta.privacidad } : {};
    return await adaptador({ fetchFn, token: cuenta.token, cuentaId: cuenta.external_account_id, media, texto, destino, ...extra });
  } catch (e) {
    return { ok: false, error: e?.message || String(e) };
  }
}

/**
 * Publica una promoción entera.
 *
 * Que un destino falle NO detiene a los demás: se publica todo lo que se
 * pueda y se devuelve el detalle de cada uno. Una promoción a medias tiene
 * que verse como lo que es, no como un fallo entero ni como un éxito entero.
 */
export async function publicarPromocion({ fetchFn, destinos, cuentas, media, textos, adaptadores = ADAPTADORES }) {
  const resultados = [];
  for (const destino of destinos) {
    const r = await publicarDestino({
      fetchFn,
      destino,
      cuenta: cuentas?.[destino.platform],
      media,
      texto: textos?.[destino.platform] || '',
      adaptadores,
    });
    resultados.push({ ...r, platform: destino.platform, placement: destino.placement, id: destino.id });
  }
  const publicados = resultados.filter((r) => r.ok).length;
  return {
    resultados,
    publicados,
    fallidos: resultados.filter((r) => !r.ok && !r.sin_autorizar).length,
    sin_autorizar: resultados.filter((r) => r.sin_autorizar).length,
    estado: publicados === 0 ? 'FALLO' : publicados === resultados.length ? 'PUBLICADO' : 'PARCIAL',
  };
}
