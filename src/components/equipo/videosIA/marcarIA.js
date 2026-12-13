// La IA marca piezas en la foto de la moto (13/12/2026). Lo usan el editor
// de «Mis motocicletas» (Detectar piezas) y «Crear video» (separar un
// artículo que comparte pieza con otro). La función videos-ia llama a Gemini;
// aquí la máscara se vuelve polígono.
import { supabase } from '@/lib/customSupabaseClient';
import { poligonosDeMascara } from '@/lib/videosIA';

export const TANDA = 4;   // piezas por llamada (la función tiene 150 s)
// La vista de la foto, en inglés para Gemini.
const VISTAS_EN = { lateral_der: 'right side', lateral_izq: 'left side', frontal: 'front', trasera: 'rear' };
export const normNombre = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// La máscara que devuelve Gemini (PNG gris, recortado a su caja) → brillo por píxel.
async function leerMascara(dataUrl) {
  const src = dataUrl.startsWith('data:') ? dataUrl : `data:image/png;base64,${dataUrl}`;
  const img = await new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = mal; i.src = src; });
  const w = img.naturalWidth, h = img.naturalHeight;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  const px = g.getImageData(0, 0, w, h).data;
  const alfa = new Uint8Array(w * h);
  // Gris (R=G=B) o con transparencia: se toma lo más claro de los dos.
  let max = 0;
  for (let i = 0; i < w * h; i += 1) { const v = Math.min(px[i * 4], px[i * 4 + 3]); alfa[i] = v; if (v > max) max = v; }
  // Si la máscara viene tenue, el corte va a la mitad de su máximo.
  return { alfa, w, h, umbral: max > 0 && max <= 127 ? Math.floor(max / 2) : 127 };
}

/**
 * Una tanda (hasta TANDA piezas). piezas: [{ nombre, pista?, producto_id? }].
 * Devuelve, en el mismo orden, { poligonos, punto } o null si no la encontró.
 */
export async function marcarConIA({ foto, moto, piezas }) {
  const { data, error } = await supabase.functions.invoke('videos-ia', { body: {
    accion: 'detectar', foto_url: foto.url, moto: `${moto?.marca || ''} ${moto?.modelo || ''}`.trim(), vista: VISTAS_EN[foto.vista] || '',
    piezas: piezas.map((t) => ({ nombre: t.nombre, pista: t.pista || '', producto_id: t.producto_id || null })),
  } });
  if (error) {
    let msg = error.message;
    try { msg = (await error.context.json()).error || msg; } catch { /* sin cuerpo */ }
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  const lista = data?.piezas || [];
  const usadas = new Set();
  const buscarLa = (nombre) => {
    const k = normNombre(nombre);
    let j = lista.findIndex((h, n) => !usadas.has(n) && normNombre(h.label) === k);
    if (j < 0) j = lista.findIndex((h, n) => !usadas.has(n) && normNombre(h.label) && (normNombre(h.label).includes(k) || k.includes(normNombre(h.label))));
    return j;
  };
  const salida = [];
  for (const t of piezas) {
    const j = buscarLa(t.nombre);
    if (j < 0) { salida.push(null); continue; }
    usadas.add(j);
    const h = lista[j];
    let m = { alfa: null, w: 0, h: 0 };
    try { if (h.mask) m = await leerMascara(h.mask); } catch { /* queda la caja */ }
    const poligonos = poligonosDeMascara({ ...m, box_2d: h.box_2d });
    const P = poligonos[0] || [];
    const punto = P.length ? [P.reduce((s, p) => s + p[0], 0) / P.length, P.reduce((s, p) => s + p[1], 0) / P.length] : null;
    salida.push({ poligonos, punto });
  }
  return salida;
}
