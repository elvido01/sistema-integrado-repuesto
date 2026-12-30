// Luna 3.2.6-A — N2/N4 para videos PROPIOS, por la vía oficial: TikTok Display API /v2/video/query/ (scope video.list) solo devuelve videos que
// pertenecen a la cuenta que autorizó la app; de un video ajeno no dice nada, y ahí se queda (no se descarga ni se raspa nada).
// Documentación leída el 30/12/2026: developers.tiktok.com/doc/tiktok-api-v2-video-query · la portada vence a las 6 horas (por eso no se guarda).
// Zernio, al compartir un video por mensaje, solo entrega el enlace del reproductor. SIN CONECTAR: falta autorizar su uso (ver informe 3.2.6-A).
export function crearVideoPropio({ token, fetchImpl }) {
  return async (id) => {
    if (!token || !fetchImpl || !/^\d{8,25}$/.test(String(id))) return null;
    const r = await fetchImpl('https://open.tiktokapis.com/v2/video/query/?fields=id,title,video_description,cover_image_url', { method: 'POST', signal: AbortSignal.timeout(8000),
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=UTF-8' }, body: `{"filters":{"video_ids":["${id}"]}}` });
    const j = await r.json().catch(() => null);
    if (!r.ok || (j?.error?.code && j.error.code !== 'ok')) throw new Error('TikTok: ' + (j?.error?.code || 'HTTP ' + r.status));
    const v = (j?.data?.videos || []).find((x) => String(x.id) === String(id)); // no aparece = no es nuestro
    return v ? { propio: true, descripcion: [v.title, v.video_description].filter((x, i, a) => x && a.indexOf(x) === i).join('. ').slice(0, 300) || null, portada: /^https:\/\//.test(v.cover_image_url || '') ? v.cover_image_url : null } : null;
  };
}
/** Dependencias de resolverVideo a partir de esa lectura (una sola por video) y del reconocimiento visual existente. La portada solo se mira si es propia. */
export function depsVideoPropio(videoPropio, analizarImagen = null) {
  if (!videoPropio) return {};
  const m = new Map(), leer = (id) => { if (!m.has(id)) m.set(id, videoPropio(id)); return m.get(id); };
  return { metadatos: async (id) => { const v = await leer(id); return v?.descripcion ? { descripcion: v.descripcion } : null; },
    ...(analizarImagen ? { miniatura: async (id) => { const v = await leer(id); if (!v?.propio || !v.portada) return null; const a = await analizarImagen(v.portada); return a?.es_pieza ? { pieza: a.pieza || null, resumen: [a.pieza, a.familia].filter(Boolean).join(' '), certeza: a.certeza } : null; } } : {}) };
}
