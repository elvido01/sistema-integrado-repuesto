// Luna 3.2.6 — VIDEOS COMPARTIDOS: de qué producto habla el video que mandó el cliente. Resolución progresiva; se detiene en cuanto
// hay evidencia. Lo que TikTok/Zernio entrega de verdad al compartir un video es un enlace al reproductor con su id (ni descripción,
// ni autor, ni miniatura). Si no se identifica, se dice: nunca se finge haberlo visto ni se descarga el video.
import { plano } from '../luna29/texto.mjs';

const RE = [/tiktok\.com\/player\/v1\/(\d{8,25})/i, /tiktok\.com\/@[\w.-]+\/(?:video|photo)\/(\d{8,25})/i, /tiktok\.com\/embed(?:\/v\d)?\/(\d{8,25})/i];
export function idDeVideo(url) {
  for (const re of RE) { const m = String(url || '').match(re); if (m) return m[1]; }
  return null;
}
/** Lo único que se guarda del enlace: el id. Los parámetros (temporales o privados) se botan. */
export const urlCanonica = (id) => (/^\d{8,25}$/.test(String(id)) ? `https://www.tiktok.com/player/v1/${id}` : null);

const vigente = (a, ahora) => a.estado === 'aprobada' && (!a.revisar_en || Date.parse(a.revisar_en) > ahora);

/**
 * deps (todas opcionales, SOLO LECTURA y ya filtradas por empresa):
 *   propias(id)       → { producto_id, codigo, descripcion } | null     publicaciones propias ya ligadas a un producto (social_posts)
 *   asociaciones(id)  → [{ tenant_id, canal, estado, codigo, pieza, marca, modelo, revisar_en }]   memoria de publicaciones
 *   metadatos(id)     → { descripcion } | null                          descripción si el proveedor autorizado la da
 *   analizar(texto)   → { piezas:[{k,nombre}], moto }                   lector del motor (sin IA)
 *   miniatura(id)     → { resumen, certeza } | null                     solo si hay una imagen autorizada (hoy no se usa)
 */
export async function resolverVideo({ id, tenant_id, canal = 'tiktok', ahora = Date.now() }, deps = {}) {
  const pasos = [];
  const fin = (estado, nivel, x = {}) => ({ id, canal, estado, nivel, productos: [], pieza: null, moto: null, ...x, pasos });
  if (!id) return fin('sin_id', 0, { motivo: 'el proveedor no dio el id del video' });
  const probar = async (n, nombre, fn) => {
    if (!fn) { pasos.push({ n, nombre, resultado: 'no disponible' }); return null; }
    try { const r = await fn(id); const hay = Array.isArray(r) ? r.length > 0 : !!r; pasos.push({ n, nombre, resultado: hay ? 'encontrado' : 'sin datos' }); return hay ? r : null; }
    catch (e) { pasos.push({ n, nombre, resultado: 'error: ' + String(e?.message || e).slice(0, 60) }); return null; }
  };
  // N1 y N3: relación ya APROBADA por una persona, o publicación propia creada desde un producto.
  const propia = await probar(1, 'publicación propia ligada a un producto', deps.propias);
  if (propia?.codigo) return fin('identificado', 1, { productos: [{ codigo: propia.codigo, producto_id: propia.producto_id || null }], descripcion: propia.descripcion || null, evidencia: 'publicada desde MotoFlow con ese producto' });
  const as = ((await probar(3, 'asociaciones del Centro de Aprendizaje', deps.asociaciones)) || []).filter((a) => a.tenant_id === tenant_id && a.canal === canal);
  const ok = as.filter((a) => vigente(a, ahora));
  if (ok.length) return fin('identificado', 3, { productos: ok.map((a) => ({ codigo: a.codigo || null, pieza: a.pieza || null, marca: a.marca || null, modelo: a.modelo || null })), pieza: ok.length === 1 ? ok[0].pieza || null : null,
    moto: ok.length === 1 ? [ok[0].marca, ok[0].modelo].filter(Boolean).join(' ') || null : null, evidencia: 'asociación aprobada por una persona' });
  // N2: descripción del video (orientativa: dice de qué habla, no qué código es).
  const md = await probar(2, 'descripción del video', deps.metadatos);
  if (md?.descripcion && deps.analizar) {
    const a = deps.analizar(md.descripcion);
    if (a?.piezas?.length) return fin('orientativo', 2, { pieza: a.piezas.length === 1 ? a.piezas[0].nombre : null, piezas: a.piezas.map((p) => p.nombre), moto: a.moto || null, descripcion: String(md.descripcion).slice(0, 300), evidencia: 'descripción del video (sin confirmar el producto)' });
  }
  // N4: imagen autorizada, solo si lo anterior no bastó.
  const mini = await probar(4, 'miniatura autorizada', deps.miniatura);
  if (mini?.resumen) return fin('orientativo', 4, { pieza: mini.pieza || null, evidencia: 'miniatura: ' + mini.resumen });
  // N5: se le pregunta al cliente un dato concreto.
  pasos.push({ n: 5, nombre: 'aclaración con el cliente', resultado: 'necesaria' });
  return fin('sin_identificar', 5, { motivo: 'no hay producto, descripción ni imagen autorizada de ese video', pendientes: as.filter((a) => a.estado === 'propuesta').length });
}

/** Propuesta interna (NUNCA aprobada sola, sin precio ni existencia) cuando el cliente dice qué pieza del video quería. */
export function propuestaPublicacion({ video, tenant_id, canal = 'tiktok', cuenta = null, pieza = null, moto = null, codigos = [], mensaje_id = null }) {
  if (!video?.id || video.estado === 'identificado' || !(pieza || codigos.length)) return null;
  return { tenant_id, canal, cuenta, publicacion_id: video.id, pieza: pieza ? plano(pieza) : null, marca: moto?.marca || null, modelo: moto?.modelo || null, codigos: codigos.slice(0, 4),
    estado: 'propuesta', evidencia: { fuente: 'lo que pidió el cliente después de compartirlo', mensaje_id } };
}
