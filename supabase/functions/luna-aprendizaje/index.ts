// Luna 3.1 — fotos del Centro de Aprendizaje (solo dueño o administrador de la empresa).
//
// La bandeja visual guarda las fotos COMERCIALES que Luna no reconoció en un almacén PRIVADO (luna-referencias),
// separado por empresa. Nadie las ve por enlace público: esta función entrega URLs firmadas de 10 minutos.
// No llama a ninguna IA, no envía mensajes, no aprende sola: guardar una foto como referencia NO es entrenar.
//
//   POST { accion: 'ver', imagen_id }                      → { url } (copia al almacén privado la primera vez)
//   POST { accion: 'recorte', imagen_id, jpeg_base64 }     → guarda el recorte como la referencia (máx. 2 MB)
//   POST { accion: 'borrar', imagen_id }                   → borra el archivo del almacén
// La decisión (referencia / rechazar / eliminar) la guarda luna31_imagen_decidir con la sesión del administrador.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.3';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const URL_SUPA = Deno.env.get('SUPABASE_URL')!;
const BUCKET = 'luna-referencias';
const MAX = 6 * 1024 * 1024;
const MAX_RECORTE = 2 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function descargar(url: string): Promise<{ bytes: Uint8Array; mime: string } | null> {
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  const headers: Record<string, string> = {};
  const propio = new URL(URL_SUPA).hostname;
  if (u.hostname === 'zernio.com' || u.hostname.endsWith('.zernio.com')) {
    // La llave de Zernio solo va a Zernio.
    const llave = Deno.env.get('ZERNIO_API_KEY');
    if (!llave) return null;
    headers.Authorization = `Bearer ${llave}`;
  } else if (u.hostname !== propio && !u.hostname.endsWith('.fbcdn.net') && !u.hostname.endsWith('.cdninstagram.com') && u.hostname !== 'lookaside.fbsbx.com') {
    return null; // solo orígenes conocidos de los medios del Sales Hub
  }
  const r = await fetch(u.toString(), { headers });
  if (!r.ok) return null;
  const mime = String(r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!/^image\/(jpeg|jpg|png|webp)$/.test(mime)) return null;
  const b = new Uint8Array(await r.arrayBuffer());
  if (!b.byteLength || b.byteLength > MAX) return null;
  return { bytes: b, mime };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Solo POST' }, 405);
  const auth = req.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ')) return json({ error: 'Sin sesión' }, 401);
  const usuario = createClient(URL_SUPA, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
  const servicio = createClient(URL_SUPA, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  let cuerpo: any = {};
  try { cuerpo = await req.json(); } catch { return json({ error: 'Cuerpo inválido' }, 400); }
  const { accion, imagen_id } = cuerpo || {};
  if (!UUID.test(String(imagen_id || ''))) return json({ error: 'Falta la foto' }, 400);

  // Permiso: el panel solo responde a dueño/administrador de una empresa con el Centro (luna_conocimiento._admin).
  const { error: ep } = await usuario.rpc('luna31_panel');
  if (ep) return json({ error: 'Solo el dueño o un administrador' }, 403);
  const { data: tenant, error: et } = await usuario.rpc('get_user_tenant');
  if (et || !tenant) return json({ error: 'Sin empresa' }, 403);
  // La foto debe ser de ESA empresa, de una conversación no privada, y estar pendiente o como referencia.
  const { data: img, error: ei } = await servicio.rpc('luna31_imagen_interna', { p_id: imagen_id, p_tenant: tenant });
  if (ei || !img) return json({ error: 'Esa foto no existe o no se puede mostrar' }, 404);

  if (accion === 'ver') {
    let ruta = img.ruta as string | null;
    if (!ruta) {
      const archivo = img.media_url ? await descargar(img.media_url) : null;
      if (!archivo) return json({ error: 'La foto original ya no está disponible' }, 404);
      ruta = `pendientes/${tenant}/${img.id}.${archivo.mime.includes('png') ? 'png' : archivo.mime.includes('webp') ? 'webp' : 'jpg'}`;
      const { error: eu } = await servicio.storage.from(BUCKET).upload(ruta, archivo.bytes, { contentType: archivo.mime, upsert: true });
      if (eu) return json({ error: 'No se pudo guardar en el almacén privado' }, 500);
      await servicio.rpc('luna31_imagen_ruta', { p_id: img.id, p_tenant: tenant, p_ruta: ruta });
    }
    const { data: f, error: es } = await servicio.storage.from(BUCKET).createSignedUrl(ruta, 600);
    if (es || !f?.signedUrl) return json({ error: 'No se pudo firmar' }, 500);
    return json({ url: f.signedUrl, expira_s: 600 });
  }

  if (accion === 'recorte') {
    const b64 = String(cuerpo.jpeg_base64 || '').replace(/^data:image\/jpeg;base64,/, '');
    let bytes: Uint8Array;
    try { bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0)); } catch { return json({ error: 'Recorte inválido' }, 400); }
    if (!bytes.byteLength || bytes.byteLength > MAX_RECORTE || bytes[0] !== 0xff || bytes[1] !== 0xd8) return json({ error: 'El recorte debe ser una imagen JPEG de hasta 2 MB' }, 400);
    const ruta = `referencias/${tenant}/${img.id}.jpg`;
    const { error: eu } = await servicio.storage.from(BUCKET).upload(ruta, bytes, { contentType: 'image/jpeg', upsert: true });
    if (eu) return json({ error: 'No se pudo guardar el recorte' }, 500);
    if (img.ruta && img.ruta !== ruta) await servicio.storage.from(BUCKET).remove([img.ruta]);
    await servicio.rpc('luna31_imagen_ruta', { p_id: img.id, p_tenant: tenant, p_ruta: ruta });
    return json({ ok: true });
  }

  if (accion === 'borrar') {
    if (img.ruta) await servicio.storage.from(BUCKET).remove([img.ruta]);
    await servicio.rpc('luna31_imagen_ruta', { p_id: img.id, p_tenant: tenant, p_ruta: null });
    return json({ ok: true });
  }
  return json({ error: 'Acción inválida' }, 400);
});
