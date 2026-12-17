// ════════════════════════════════════════════════════════════════════════
//  PUBLICAR POR ZERNIO — TikTok y YouTube (16/12/2026)
// ════════════════════════════════════════════════════════════════════════
//  Por la app propia, TikTok solo deja mandar un BORRADOR a la bandeja (sin
//  su auditoría) y YouTube sube en PRIVADO (sin la de Google). Zernio ya
//  tiene las dos aprobadas: una cuenta de TikTok conectada como Business
//  publica directo y público, y YouTube sube público.
//  Docs: https://docs.zernio.com/platforms/tiktok · /platforms/youtube
//
//  Reglas de adaptadores.mjs que valen aquí también: fetch por parámetro (se
//  prueba sin red), la llave en la cabecera, y NADIE INVENTA UN ÉXITO: sin
//  post de Zernio es un fallo; si Zernio todavía procesa, se dice que procesa.
// ════════════════════════════════════════════════════════════════════════

export const ZERNIO_BASE = 'https://zernio.com/api/v1';
export const PROCESANDO = 'zernio_procesando';

const pausa = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** Las redes que salen por Zernio si la empresa tiene la cuenta ligada. */
export const REDES_ZERNIO = ['tiktok', 'youtube'];

// YouTube: título hasta 100 caracteres, de la primera línea con texto.
export function tituloYoutube(texto) {
  const linea = String(texto || '').split(/\r?\n/).map((l) => l.trim()).find(Boolean) || 'Repuestos';
  return linea.length > 100 ? `${linea.slice(0, 97).trimEnd()}...` : linea;
}

/** El cuerpo de POST /posts. `opciones` = channel_config.tiktok (interruptores de la pantalla). */
export function cuerpoZernio({ platform, accountId, video, texto, opciones = null }) {
  const cuerpo = {
    content: String(texto || ''),
    mediaItems: [{ type: 'video', url: video }],
    platforms: [{ platform, accountId }],
    publishNow: true,
  };
  if (platform === 'tiktok') {
    // Con los interruptores de la pantalla, se respetan tal cual (como
    // tiktok.mjs). Sin ellos (promoción de Hermes, sin pantalla), lo normal de
    // una tienda: comentarios, dúo y stitch abiertos.
    // Solo el modo «directo» de la pantalla trae interruptores escogidos; en
    // «bandeja» (lo que sale puesto) vienen todos apagados sin que nadie los
    // tocara: ahí no se respetan (16/12, CARETA FAROL salía sin comentarios).
    const o = opciones?.modo === 'directo' ? opciones : { comentarios: true, duo: true, stitch: true };
    // Cuenta conectada por la app Business de TikTok: el video directo tiene
    // que ser público (cualquier otro nivel lo rechaza).
    cuerpo.content = cuerpo.content.slice(0, 2200);
    // Contenido comercial: la etiqueta que TikTok exige (como tiktok.mjs).
    const deMarca = !!(o.comercial && o.contenido_de_marca);
    const propia = !!(o.comercial && o.tu_marca);
    cuerpo.tiktokSettings = {
      privacy_level: 'PUBLIC_TO_EVERYONE',
      allow_comment: !!o.comentarios,
      allow_duet: !!o.duo,
      allow_stitch: !!o.stitch,
      commercialContentType: deMarca ? 'brand_content' : (propia ? 'brand_organic' : 'none'),
      isBrandOrganicPost: propia,
      content_preview_confirmed: true,
      express_consent_given: true,
      video_cover_timestamp_ms: 400,
    };
  }
  if (platform === 'youtube') {
    cuerpo.content = cuerpo.content.slice(0, 5000);
    cuerpo.platforms[0].platformSpecificData = {
      title: tituloYoutube(texto),
      visibility: 'public',
      categoryId: '2', // Autos y vehículos
      madeForKids: false,
    };
  }
  return cuerpo;
}

/** Lo que dice Zernio de ESA red dentro del post. */
export function leerPlataforma(body, platform) {
  const post = body?.post || body;
  const p = (post?.platforms || []).find((x) => x?.platform === platform) || null;
  const r = (body?.platformResults || []).find((x) => x?.platform === platform) || null;
  return {
    postId: post?._id ? String(post._id) : (post?.id ? String(post.id) : null),
    estado: p?.status || r?.status || post?.status || null,
    platformPostId: p?.platformPostId ? String(p.platformPostId) : null,
    url: p?.platformPostUrl || null,
    error: p?.errorMessage || r?.error || null,
  };
}

async function llamar(fetchFn, apiKey, ruta, { method = 'GET', body = null, idempotencia = null } = {}) {
  const headers = { Authorization: `Bearer ${apiKey}` };
  if (body) headers['Content-Type'] = 'application/json';
  if (idempotencia) headers['Idempotency-Key'] = idempotencia;
  const r = await fetchFn(`${ZERNIO_BASE}${ruta}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let j = null;
  try { j = await r.json(); } catch { /* puede no venir JSON */ }
  return { http: r.status, ok: r.ok, body: j };
}

/** Cómo va un post de Zernio en esa red. */
export async function estadoZernio({ fetchFn, apiKey, postId, platform }) {
  const r = await llamar(fetchFn, apiKey, `/posts/${encodeURIComponent(postId)}`);
  if (!r.ok) return { ok: false, http: r.http, error: r.body?.error || r.body?.message || `HTTP ${r.http}` };
  return { ok: true, ...leerPlataforma(r.body, platform) };
}

/**
 * Publica el video por Zernio. Devuelve la forma de los adaptadores más
 * `provider_job_id` (el post de Zernio) y `privacidad`:
 *   'public'            ya salió y tiene enlace
 *   'zernio_procesando' Zernio lo aceptó y lo está subiendo/publicando
 *                       (el publicador lo vigila y llena id y enlace)
 */
export async function publicarPorZernio({
  fetchFn, apiKey, platform, accountId, media, texto, idempotencia, esperar = pausa, vueltas = 0,
}) {
  if (!apiKey) return { ok: false, paso: 'zernio', error: 'ZERNIO_API_KEY no configurada.' };
  if (!media?.video) return { ok: false, paso: 'zernio', error: 'Falta el video.' };
  const cuerpo = cuerpoZernio({ platform, accountId, video: media.video, texto, opciones: media.tiktok });
  const r = await llamar(fetchFn, apiKey, '/posts', { method: 'POST', body: cuerpo, idempotencia });
  let v = leerPlataforma(r.body, platform);
  if (!r.ok || !v.postId) {
    return { ok: false, paso: 'zernio', http: r.http, error: v.error || r.body?.error || r.body?.message || `Zernio HTTP ${r.http} sin post.` };
  }

  // publishNow publica dentro de la llamada; TikTok/YouTube pueden seguir
  // procesando un rato: eso lo sigue el vigilante del publicador (vueltas = 0
  // para no alargar la ronda; las pruebas lo usan).
  for (let i = 0; i < vueltas && !['published', 'failed', 'cancelled'].includes(v.estado); i += 1) {
    await esperar(5000);
    const e = await estadoZernio({ fetchFn, apiKey, postId: v.postId, platform });
    if (e.ok) v = { ...e, postId: v.postId };
  }

  if (v.estado === 'failed' || v.estado === 'cancelled') {
    return { ok: false, paso: 'zernio', http: r.http, error: v.error || `Zernio: ${v.estado}`, provider_job_id: v.postId };
  }
  const listo = v.estado === 'published' && v.platformPostId && v.url;
  return {
    ok: true,
    external_post_id: v.platformPostId || null,
    external_url: listo ? v.url : null,
    provider_job_id: v.postId,
    privacidad: listo ? 'public' : PROCESANDO,
  };
}
