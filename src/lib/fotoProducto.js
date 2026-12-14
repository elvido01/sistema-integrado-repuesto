// La foto de un artículo (productos.imagen_url), subida desde Equipo IA.
// La usan «Fotos del día» y los artículos de Videos IA (doble clic en el
// cuadrito). Se achica en el navegador (las del teléfono pasan de 5 MB), va al
// bucket product-images y la guarda equipo_foto_guardar: solo cambia
// imagen_url del artículo de esta empresa; no toca precio ni existencia.
import { supabase } from '@/lib/customSupabaseClient';

const LADO_MAX = 1200;

export const achicar = (file) => new Promise((resolve, reject) => {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    const escala = Math.min(1, LADO_MAX / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * escala);
    canvas.height = Math.round(img.height * escala);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';   // los PNG transparentes no quedan negros en JPG
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    URL.revokeObjectURL(url);
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('No se pudo leer la imagen.'))), 'image/jpeg', 0.85);
  };
  img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Ese archivo no es una imagen.')); };
  img.src = url;
});

/** Sube la foto y la deja como imagen del artículo. Devuelve la URL pública. */
export async function ponerFotoProducto({ tenantId, producto, archivo, verificar }) {
  const blob = await achicar(archivo);
  const codigo = String(producto.codigo || 'pieza').replace(/[^a-zA-Z0-9]/g, '_');
  const ruta = `fotos/${tenantId}/${codigo}_${Date.now()}.jpg`;
  const { error: upErr } = await supabase.storage.from('product-images')
    .upload(ruta, blob, { contentType: 'image/jpeg', cacheControl: '3600', upsert: false });
  if (upErr) throw upErr;
  const { data: pub } = supabase.storage.from('product-images').getPublicUrl(ruta);
  if (verificar) {
    try {
      const actual = await verificar(producto.id);
      if (actual.imagen_url !== producto.imagen_url || actual.codigo !== producto.codigo || actual.descripcion !== producto.descripcion) {
        throw new Error('El artículo cambió. Cierra y vuelve a revisar la foto actual.');
      }
    } catch (e) {
      await supabase.storage.from('product-images').remove([ruta]);
      throw e;
    }
  }
  const { error } = await supabase.rpc('equipo_foto_guardar', { p_producto_id: producto.id, p_url: pub.publicUrl });
  if (error) {
    await supabase.storage.from('product-images').remove([ruta]);
    throw error;
  }
  window.dispatchEvent(new CustomEvent('equipo-ia:foto-puesta'));
  return pub.publicUrl;
}
