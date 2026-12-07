// ════════════════════════════════════════════════════════════════════════
//  LOS NÚMEROS DE CADA PUBLICACIÓN, POR LAS APIS OFICIALES
// ════════════════════════════════════════════════════════════════════════
//  30/09/2026. Los números los traía Metricool desde fuera, y dejó de traerlos
//  el 28/09: las promociones publicadas por MotoFlow se quedaban "Todavía sin
//  medir". Ahora MotoFlow mide lo suyo con las MISMAS cuentas con que publica.
//
//  Cada función devuelve números normalizados a las columnas de
//  social_post_metrics. Un número que la red no da (o no deja ver con el
//  permiso que tenemos) queda en null: nunca se inventa un cero. `raw` guarda
//  lo que contestó la red, para poder revisar.
//
//  Facebook feed: reacciones, comentarios, compartidos (+ alcance si el token
//    tiene read_insights) y vistas de seguidores / NO seguidores (06/12).
//    Historias de Facebook: la API no da números.
//  Instagram: seguidores ganados por pieza solo en feed e historias (06/12).
//  Instagram feed e historias: me gusta, comentarios, alcance, vistas,
//    guardados, compartidos (las historias solo mientras viven, 24 h).
//  YouTube: vistas, me gusta, comentarios (videos.list, 1 unidad de cuota).
//  TikTok: pide otro permiso (video.list) que no está en la revisión.
// ════════════════════════════════════════════════════════════════════════

export const V_META = 'v22.0';

const num = (v) => (v === undefined || v === null || v === '' || Number.isNaN(Number(v)) ? null : Number(v));

async function leer(fetchFn, url, token) {
  const r = await fetchFn(url, { method: 'GET', headers: { Authorization: `Bearer ${token}` } });
  let body = null;
  try { body = await r.json(); } catch { /* sin JSON */ }
  return { ok: r.ok && !body?.error, http: r.status, body, error: body?.error?.message || (r.ok ? null : `HTTP ${r.status}`) };
}

// Las insights de Meta vienen como [{name, values:[{value}]}] o [{name, total_value:{value}}].
function insightsAMapa(data = []) {
  const m = {};
  for (const x of data) {
    const v = x?.total_value?.value ?? x?.values?.[0]?.value;
    if (x?.name) m[x.name] = typeof v === 'object' && v !== null ? null : num(v);
  }
  return m;
}

/**
 * (06/12/2026) Vistas de seguidores y de NO seguidores (del video de tendencias
 * 2027: lo que importa es llegar a gente que todavía no te sigue). Meta las da
 * con breakdown=is_from_followers; la forma exacta de la respuesta cambia según
 * el nodo, así que se aceptan las dos que documenta: total_value.breakdowns
 * (resultados con dimension_values ['true'|'false']) o un objeto {true, false}.
 * Devuelve { seguidores, no_seguidores } o null si no vino nada que se entienda.
 */
export function porSeguidores(data = []) {
  const x = (Array.isArray(data) ? data : []).find((d) => d && (d.total_value || d.values));
  if (!x) return null;
  let si = null, no = null;
  const res = x.total_value?.breakdowns?.[0]?.results;
  const CLAVES = ['is_from_followers', 'follow_type', 'follower_type'];
  const filas = Array.isArray(x.values) ? x.values.filter((v) => v && CLAVES.some((c) => c in v)) : [];
  if (filas.length) {
    // Lo que de verdad contesta Facebook (visto el 07/12/2026):
    // values: [{ value: 2, is_from_followers: "1" }, { value: 0, is_from_followers: "0" }]
    for (const v of filas) {
      const k = String(v[CLAVES.find((c) => c in v)]).toLowerCase();
      if (k === '1' || k === 'true' || k === 'follower') si = (si ?? 0) + (num(v.value) ?? 0);
      else if (k === '0' || k === 'false' || k === 'non_follower') no = (no ?? 0) + (num(v.value) ?? 0);
    }
  } else if (Array.isArray(res)) {
    for (const r of res) {
      const k = String(r?.dimension_values?.[0] ?? '').toLowerCase();
      if (k === 'true' || k === 'follower') si = (si ?? 0) + (num(r.value) ?? 0);
      else if (k === 'false' || k === 'non_follower') no = (no ?? 0) + (num(r.value) ?? 0);
    }
  } else {
    const v = x.values?.[0]?.value ?? x.total_value?.value;
    if (v && typeof v === 'object') {
      for (const [k0, val] of Object.entries(v)) {
        const k = k0.toLowerCase();
        if (k === 'true' || k === 'follower') si = num(val);
        else if (k === 'false' || k === 'non_follower') no = num(val);
      }
    }
  }
  return si === null && no === null ? null : { seguidores: si ?? 0, no_seguidores: no ?? 0 };
}

// Pregunta aparte (si Meta no la acepta para ese nodo, lo demás sigue igual).
async function vistasPorSeguidores(fetchFn, token, id, ruta = 'insights', metrica = 'post_media_view') {
  const r = await leer(fetchFn,
    `https://graph.facebook.com/${V_META}/${encodeURIComponent(id)}/${ruta}?metric=${metrica}&breakdown=is_from_followers`, token);
  return r.ok ? { valor: porSeguidores(r.body?.data), raw: r.body } : { valor: null, raw: { error: r.error } };
}

/** Una publicación del feed de una página de Facebook ("pagina_post"). */
export async function metricasFacebook({ fetchFn, token, id }) {
  // Dos caminos, y vale cualquiera de los dos. Leer reacciones/comentarios
  // del post pide pages_read_user_content, que la app no tiene (30/09); las
  // ESTADÍSTICAS (read_insights) dan alcance, clics y reacciones por tipo.
  const base = await leer(fetchFn,
    `https://graph.facebook.com/${V_META}/${encodeURIComponent(id)}?fields=shares,reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0)`,
    token);
  // Una por una: Meta va retirando métricas, y con una inválida en la lista
  // rechaza TODA la petición ("The value must be a valid insights metric").
  const datos = [];
  const errores = [];
  for (const metrica of ['post_total_media_view_unique', 'post_clicks', 'post_reactions_by_type_total', 'post_media_view']) {
    const r = await leer(fetchFn,
      `https://graph.facebook.com/${V_META}/${encodeURIComponent(id)}/insights?metric=${metrica}`, token);
    if (r.ok) datos.push(...(r.body?.data || []));
    else errores.push(`${metrica}: ${r.error}`);
  }
  const ins = { ok: datos.length > 0, body: { data: datos }, error: errores.join(' | ') };
  if (!base.ok && !ins.ok) return { ok: false, error: `${base.error} | ${ins.error}` };
  const seg = await vistasPorSeguidores(fetchFn, token, id);
  const m = ins.ok ? insightsAMapa(ins.body?.data) : {};
  // Las reacciones por tipo vienen como objeto {like: 3, love: 1}: se suman.
  const porTipo = ins.ok ? (ins.body?.data || []).find((x) => x?.name === 'post_reactions_by_type_total') : null;
  const objTipos = porTipo?.values?.[0]?.value ?? porTipo?.total_value?.value;
  const reaccionesIns = objTipos && typeof objTipos === 'object'
    ? Object.values(objTipos).reduce((a, v) => a + (Number(v) || 0), 0) : null;
  return {
    ok: true,
    likes: base.ok ? num(base.body?.reactions?.summary?.total_count) : reaccionesIns,
    comments: base.ok ? num(base.body?.comments?.summary?.total_count) : null,
    shares: base.ok ? (num(base.body?.shares?.count) ?? 0) : null,   // Meta omite "shares" cuando es cero
    // Meta retiró post_impressions* en 2025: el alcance es ahora quienes lo vieron.
    reach: m.post_total_media_view_unique ?? null,
    impressions: m.post_media_view ?? null,
    views: m.post_media_view ?? null,
    clicks: m.post_clicks ?? null,
    vistas_seguidores: seg.valor?.seguidores ?? null,
    vistas_no_seguidores: seg.valor?.no_seguidores ?? null,
    raw: { base: base.ok ? base.body : { error: base.error }, insights: ins.body, insights_errores: ins.error || null, por_seguidores: seg.raw },
  };
}

/**
 * (01/11/2026) Un reel o video de Facebook (id del video). Las reacciones y
 * comentarios salen del video; las vistas y el alcance de video_insights,
 * una métrica por petición (con una inválida Meta rechaza todas).
 */
export async function metricasFacebookVideo({ fetchFn, token, id }) {
  const base = await leer(fetchFn,
    `https://graph.facebook.com/${V_META}/${encodeURIComponent(id)}?fields=likes.summary(total_count).limit(0),comments.summary(total_count).limit(0)`,
    token);
  const datos = [];
  const errores = [];
  for (const metrica of ['blue_reels_play_count', 'total_video_views', 'post_impressions_unique', 'total_video_impressions_unique']) {
    const r = await leer(fetchFn,
      `https://graph.facebook.com/${V_META}/${encodeURIComponent(id)}/video_insights?metric=${metrica}`, token);
    if (r.ok) datos.push(...(r.body?.data || []));
    else errores.push(`${metrica}: ${r.error}`);
  }
  if (!base.ok && datos.length === 0) return { ok: false, error: `${base.error} | ${errores.join(' | ')}` };
  const m = insightsAMapa(datos);
  // Los reels NO aceptan el desglose seguidores/no seguidores: el 07/12/2026 Meta
  // contestó «(#100) Tried accessing nonexisting field (insights)». No se pregunta.
  return {
    ok: true,
    likes: base.ok ? num(base.body?.likes?.summary?.total_count) : null,
    comments: base.ok ? num(base.body?.comments?.summary?.total_count) : null,
    views: m.blue_reels_play_count ?? m.total_video_views ?? null,
    reach: m.post_impressions_unique ?? m.total_video_impressions_unique ?? null,
    raw: { base: base.ok ? base.body : { error: base.error }, insights: datos, insights_errores: errores.join(' | ') || null },
  };
}

/**
 * Una publicación o historia de Instagram (id del media). (06/12/2026) En feed e
 * historias, también «follows» (seguidores que ganó esa pieza). En los reels
 * Instagram no lo da: ni eso ni seguidores/no seguidores por publicación.
 */
export async function metricasInstagram({ fetchFn, token, id, historia = false, reel = false }) {
  const base = await leer(fetchFn,
    `https://graph.facebook.com/${V_META}/${encodeURIComponent(id)}?fields=like_count,comments_count`,
    token);
  if (!base.ok) return { ok: false, error: base.error };
  const metricas = historia ? 'reach,views,replies,shares' : 'reach,views,saved,shares';
  const ins = await leer(fetchFn,
    `https://graph.facebook.com/${V_META}/${encodeURIComponent(id)}/insights?metric=${metricas}`,
    token);
  const m = ins.ok ? insightsAMapa(ins.body?.data) : {};
  // Aparte: con una métrica que el formato no acepta, Meta rechaza toda la lista.
  const fol = reel ? null : await leer(fetchFn,
    `https://graph.facebook.com/${V_META}/${encodeURIComponent(id)}/insights?metric=follows`, token);
  const follows = fol?.ok ? (insightsAMapa(fol.body?.data).follows ?? null) : null;
  return {
    ok: true,
    followers_gained: follows,
    likes: historia ? null : num(base.body?.like_count),
    comments: historia ? (m.replies ?? null) : num(base.body?.comments_count),
    reach: m.reach ?? null,
    views: m.views ?? null,
    saves: historia ? null : (m.saved ?? null),
    shares: m.shares ?? null,
    raw: { base: base.body, insights: ins.ok ? ins.body : { error: ins.error },
      ...(fol ? { follows: fol.ok ? fol.body : { error: fol.error } } : {}) },
  };
}

/**
 * (07/12/2026) Instagram por DÍA, de toda la cuenta: cuántas personas alcanzadas
 * (reach, breakdown=follow_type) y cuántas vistas (views, breakdown=follow_type: el 07/12 Meta rechazó follower_type)
 * fueron de seguidores y de NO seguidores. Instagram no lo da por publicación;
 * esto es lo más cerca. `fecha` = 'AAAA-MM-DD' en hora de RD (UTC-4).
 * Cada métrica va en su propia petición: si una falla, la otra sigue.
 */
export async function publicoInstagramDia({ fetchFn, token, igUserId, fecha }) {
  if (!token || !igUserId || !/^\d{4}-\d{2}-\d{2}$/.test(fecha || '')) return { ok: false, error: 'faltan datos' };
  const [y, mo, d] = fecha.split('-').map(Number);
  const since = Math.floor(Date.UTC(y, mo - 1, d, 4) / 1000);   // 00:00 en RD
  const until = since + 86400;
  const pedir = (metrica, desglose) => leer(fetchFn,
    `https://graph.facebook.com/${V_META}/${encodeURIComponent(igUserId)}/insights?metric=${metrica}&period=day&metric_type=total_value&breakdown=${desglose}&since=${since}&until=${until}`,
    token);
  const alc = await pedir('reach', 'follow_type');
  const vis = await pedir('views', 'follow_type');
  const pa = alc.ok ? porSeguidores(alc.body?.data) : null;
  const pv = vis.ok ? porSeguidores(vis.body?.data) : null;
  if (!pa && !pv) return { ok: false, error: [alc.error, vis.error].filter(Boolean).join(' | ') || 'sin desglose', raw: { reach: alc.body, views: vis.body } };
  return {
    ok: true,
    alcance_seguidores: pa?.seguidores ?? null,
    alcance_no_seguidores: pa?.no_seguidores ?? null,
    vistas_seguidores: pv?.seguidores ?? null,
    vistas_no_seguidores: pv?.no_seguidores ?? null,
    raw: { reach: alc.ok ? alc.body : { error: alc.error }, views: vis.ok ? vis.body : { error: vis.error } },
  };
}

/** Un video de YouTube. */
export async function metricasYoutube({ fetchFn, token, id }) {
  const r = await leer(fetchFn,
    `https://www.googleapis.com/youtube/v3/videos?part=statistics&id=${encodeURIComponent(id)}`,
    token);
  if (!r.ok) return { ok: false, error: r.error };
  const s = r.body?.items?.[0]?.statistics;
  if (!s) return { ok: false, error: 'YouTube no devolvió ese video.' };
  return {
    ok: true,
    views: num(s.viewCount),
    likes: num(s.likeCount),
    comments: num(s.commentCount),
    raw: r.body,
  };
}

/** Mide UN destino publicado según su red y formato. null si esa red/formato no se mide. */
export async function medirDestino({ fetchFn, token, platform, placement, id }) {
  if (!token || !id) return null;
  if (platform === 'facebook' && placement === 'feed') return metricasFacebook({ fetchFn, token, id });
  if (platform === 'facebook' && placement === 'reel') return metricasFacebookVideo({ fetchFn, token, id });
  if (platform === 'instagram') return metricasInstagram({ fetchFn, token, id, historia: placement === 'story', reel: placement === 'reel' });
  if (platform === 'youtube') return metricasYoutube({ fetchFn, token, id });
  return null;
}
