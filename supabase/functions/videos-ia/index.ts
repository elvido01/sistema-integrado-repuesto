// ════════════════════════════════════════════════════════════════════════
//  videos-ia — la voz de ElevenLabs para la pestaña Videos IA (12/12/2026)
// ════════════════════════════════════════════════════════════════════════
//  El dueño lo pidió así: "este nuevo módulo no puede depender de Hermes,
//  tiene que funcionar independiente como lo hace Arte gratis con plantilla".
//  El video se dibuja y se graba en el navegador; lo ÚNICO que necesita un
//  servidor es la voz, porque la llave de ElevenLabs no puede ir al navegador.
//  Vive en los secretos de Supabase (ELEVENLABS_API_KEY), como la de OpenAI.
//
//  Entra con la sesión del usuario (JWT) y solo si equipo_ia_permitido().
//  La empresa sale de get_user_tenant(), nunca del cuerpo.
//
//  Acciones (POST { accion, ... }):
//   · voz    { proyecto_id }  → graba el guion GUARDADO del proyecto (no un
//            texto que mande el navegador) con la voz de la empresa. Si ya hay
//            una narración con la misma huella (texto + voz + ajustes), se
//            reutiliza sin gastar créditos.
//   · video  { proyecto_id, url, duracion } → el navegador ya subió el MP4 a
//            ai-marketing/videos-ia/<empresa>/videos/; aquí se anota en el
//            proyecto (el trigger no deja que la pantalla lo haga sola).
//   · voces  {} → voces y créditos de la cuenta (solo lectura, no gasta).
//   · detectar { foto_url, moto, piezas: [{ nombre, producto_id? }] } → Gemini
//            busca cada pieza en la foto (con la foto del artículo como
//            referencia) y devuelve caja + máscara; la pantalla las vuelve
//            zonas «por revisar». No guarda nada. (detectar.js)
// ════════════════════════════════════════════════════════════════════════

// @ts-nocheck
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.3';
import { VOZ_PREDETERMINADA, huellaNarracion, unirGuion } from './comun.js';
import { detectarPiezas, imagenDe } from './detectar.js';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (cuerpo, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const URL_SUPA = Deno.env.get('SUPABASE_URL');
const BUCKET = 'ai-marketing';
const MAX_LETRAS = 2500;
const TRABAJANDO = ['pendiente', 'generando_guion', 'generando_narracion', 'preparando_fotos', 'renderizando'];
const API = 'https://api.elevenlabs.io';

class Fallo extends Error {
  constructor(msg, status = 400) { super(msg); this.status = status; }
}

async function eleven(ruta, init = {}) {
  const clave = Deno.env.get('ELEVENLABS_API_KEY');
  if (!clave) throw new Fallo('ElevenLabs no está conectado en el servidor (falta el secreto ELEVENLABS_API_KEY).', 503);
  const r = await fetch(`${API}${ruta}`, { ...init, headers: { ...(init.headers || {}), 'xi-api-key': clave } });
  if (r.ok) return r;
  const t = await r.text().catch(() => '');
  if (r.status === 401) throw new Fallo('ElevenLabs rechazó la llave (401).', 502);
  if (/quota|credits/i.test(t)) throw new Fallo('Se acabaron los créditos de ElevenLabs.', 402);
  throw new Fallo(`ElevenLabs respondió ${r.status}: ${t.slice(0, 160)}`, 502);
}

async function vozDeLaEmpresa(usuario) {
  const { data } = await usuario.from('videos_ia_voz_config').select('*').maybeSingle();
  const v = { ...VOZ_PREDETERMINADA };
  ['proveedor', 'voz_id', 'voz_nombre', 'modelo', 'stability', 'similarity_boost', 'speed'].forEach((k) => { if (data?.[k] != null) v[k] = data[k]; });
  return v;
}

async function proyectoDe(usuario, id) {
  if (!id) throw new Fallo('Falta el proyecto.');
  // Con la sesión del usuario: RLS deja ver solo los de su empresa.
  const { data, error } = await usuario.from('videos_ia_proyectos')
    .select('id,tenant_id,estado,guion,narracion_id,creditos_reales').eq('id', id).maybeSingle();
  if (error) throw new Fallo(error.message, 500);
  if (!data) throw new Fallo('Ese video no existe o no es de tu empresa.', 404);
  return data;
}

async function voz(usuario, servicio, tenant, { proyecto_id }) {
  const p = await proyectoDe(usuario, proyecto_id);
  if (TRABAJANDO.includes(p.estado)) throw new Fallo('Ese video está en cola: cancélalo primero.', 409);
  const texto = unirGuion(p.guion).texto.trim();
  if (!texto) throw new Fallo('El guion está vacío: genéralo y guárdalo.');
  if (texto.length > MAX_LETRAS) throw new Fallo(`El guion tiene ${texto.length} letras; el máximo es ${MAX_LETRAS}.`);
  const v = await vozDeLaEmpresa(usuario);
  if (v.proveedor !== 'elevenlabs') throw new Fallo('Solo está conectada la voz de ElevenLabs.');
  const huella = huellaNarracion(texto, v);
  const campos = 'id,huella,audio_url,alineacion,duracion,creditos';

  let { data: nar } = await servicio.from('videos_ia_narraciones').select(campos)
    .eq('tenant_id', tenant).eq('huella', huella).maybeSingle();
  let gastados = 0;
  if (!nar) {
    const r = await eleven(`/v1/text-to-speech/${encodeURIComponent(v.voz_id)}/with-timestamps?output_format=mp3_44100_128`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: texto,
        model_id: v.modelo || 'eleven_multilingual_v2',
        voice_settings: { stability: Number(v.stability), similarity_boost: Number(v.similarity_boost), speed: Number(v.speed) },
      }),
    });
    const j = await r.json();
    if (!j?.audio_base64) throw new Fallo('ElevenLabs no devolvió audio.', 502);
    const al = j.alignment || j.normalized_alignment || null;
    // Las marcas valen solo si coinciden letra por letra con el texto enviado.
    const alineacion = al?.characters?.join('') === texto ? al : null;
    const costo = Number(r.headers.get('character-cost') || r.headers.get('x-character-count'));
    gastados = Number.isFinite(costo) && costo > 0 ? costo : texto.length;
    const fin = alineacion?.character_end_times_seconds;
    const duracion = fin?.length ? Number(fin[fin.length - 1]) : null;

    const bytes = Uint8Array.from(atob(j.audio_base64), (c) => c.charCodeAt(0));
    const ruta = `videos-ia/${tenant}/voz/${p.id}-${Date.now()}.mp3`;
    const up = await servicio.storage.from(BUCKET).upload(ruta, bytes, { contentType: 'audio/mpeg', upsert: false });
    if (up.error) throw new Fallo(`No se pudo guardar el audio: ${up.error.message}`, 500);
    const audio_url = servicio.storage.from(BUCKET).getPublicUrl(ruta).data.publicUrl;

    const ins = await servicio.from('videos_ia_narraciones').insert({
      tenant_id: tenant, huella, texto, proveedor: v.proveedor, voz_id: v.voz_id, modelo: v.modelo,
      ajustes: { stability: v.stability, similarity_boost: v.similarity_boost, speed: v.speed },
      audio_url, alineacion, duracion, caracteres: texto.length, creditos: gastados,
    }).select(campos);
    if (ins.error) {
      // Otro clic grabó la misma a la vez: se usa la que quedó.
      const otra = await servicio.from('videos_ia_narraciones').select(campos).eq('tenant_id', tenant).eq('huella', huella).maybeSingle();
      if (!otra.data) throw new Fallo(`No se guardó la narración: ${ins.error.message}`, 500);
      nar = otra.data;
    } else nar = ins.data[0];
  }

  const upd = await servicio.from('videos_ia_proyectos')
    .update({
      narracion_id: nar.id,
      creditos_reales: Number(p.creditos_reales || 0) + gastados,
      ...(p.estado === 'borrador' ? { estado: 'narracion_lista' } : {}),
    })
    .eq('id', p.id).eq('tenant_id', tenant).select('id,estado,narracion_id,creditos_reales');
  if (upd.error || !upd.data?.length) throw new Fallo(`La voz se grabó pero no se anotó en el video: ${upd.error?.message || 'sin filas'}`, 500);
  return { ok: true, narracion: nar, creditos: gastados, reutilizada: gastados === 0, proyecto: upd.data[0] };
}

async function video(usuario, servicio, tenant, { proyecto_id, url, duracion }) {
  const p = await proyectoDe(usuario, proyecto_id);
  if (TRABAJANDO.includes(p.estado)) throw new Fallo('Ese video está en cola: cancélalo primero.', 409);
  if (!p.narracion_id) throw new Fallo('Ese video no tiene voz grabada.');
  const prefijo = `${URL_SUPA}/storage/v1/object/public/${BUCKET}/videos-ia/${tenant}/videos/`;
  if (typeof url !== 'string' || !url.startsWith(prefijo) || !/\.mp4$/i.test(url) || url.includes('..')) {
    throw new Fallo('Esa dirección de video no es de tu empresa.');
  }
  const h = await fetch(url, { method: 'HEAD' });
  if (!h.ok) throw new Fallo('El MP4 no está en el almacenamiento.');
  const d = Number(duracion);
  const upd = await servicio.from('videos_ia_proyectos')
    .update({ estado: 'completado', video_url: url, duracion: Number.isFinite(d) && d > 0 ? Math.round(d * 100) / 100 : null, progreso: 100, paso: null, error: null })
    .eq('id', p.id).eq('tenant_id', tenant).select('id,estado,video_url,duracion');
  if (upd.error || !upd.data?.length) throw new Fallo(`No se anotó el video: ${upd.error?.message || 'sin filas'}`, 500);
  return { ok: true, proyecto: upd.data[0] };
}

async function voces(servicio, tenant) {
  const [rv, rc] = await Promise.all([
    eleven('/v2/voices?page_size=100'),
    eleven('/v1/user/subscription').catch((e) => ({ error: e.message })),
  ]);
  const jv = await rv.json();
  const lista = (jv.voices || []).map((v) => ({
    voice_id: v.voice_id, nombre: v.name, categoria: v.category || null, genero: v.labels?.gender || null,
    acento: v.labels?.accent || null, idioma: v.labels?.language || v.verified_languages?.[0]?.language || null,
    muestra: v.preview_url || null,
  }));
  let creditos;
  if (rc.error) creditos = { error: String(rc.error).slice(0, 160) };
  else {
    const j = await rc.json();
    creditos = {
      usados: j.character_count ?? null, limite: j.character_limit ?? null, plan: j.tier ?? null,
      renueva: j.next_character_count_reset_unix ? new Date(j.next_character_count_reset_unix * 1000).toISOString() : null,
    };
  }
  const fila = { voces: lista, creditos, voces_at: new Date().toISOString(), pedir_voces: false };
  const upd = await servicio.from('videos_ia_voz_config').update(fila).eq('tenant_id', tenant).select('tenant_id');
  if (upd.error) throw new Fallo(upd.error.message, 500);
  if (!upd.data?.length) {
    const ins = await servicio.from('videos_ia_voz_config').insert({ tenant_id: tenant, ...fila }).select('tenant_id');
    if (ins.error) throw new Fallo(ins.error.message, 500);
  }
  return { ok: true, voces: lista, creditos };
}

async function detectar(usuario, { foto_url, moto, vista, piezas }) {
  if (!Array.isArray(piezas) || !piezas.length) throw new Fallo('Falta decir qué piezas buscar.');
  if (piezas.length > 8) throw new Fallo('Máximo 8 piezas por foto.');
  const nombres = piezas.map((p) => String(p?.nombre || '').trim().slice(0, 80));
  if (nombres.some((n) => !n)) throw new Fallo('Cada pieza necesita nombre.');
  // Solo imágenes de nuestro almacenamiento o de la web de MotoFlow.
  const permitidos = [`${URL_SUPA}/storage/v1/object/public/`, 'https://motoflow.com.do/', 'https://repuestosmorla.com/'];
  const foto = await imagenDe(String(foto_url || ''), permitidos);
  // La foto de referencia de cada pieza: la del artículo vinculado (con RLS: solo de esta empresa).
  const ids = [...new Set(piezas.map((p) => p?.producto_id).filter(Boolean))].slice(0, 8);
  const fotos = {};
  if (ids.length) {
    const { data } = await usuario.from('productos').select('id,imagen_url').in('id', ids);
    await Promise.all((data || []).filter((p) => p.imagen_url).map(async (p) => {
      try { fotos[p.id] = await imagenDe(p.imagen_url, permitidos); } catch { /* sin referencia */ }
    }));
  }
  const r = await detectarPiezas({
    apiKey: Deno.env.get('GEMINI_API_KEY'), moto: String(moto || '').slice(0, 80), vista: String(vista || '').slice(0, 40), foto,
    piezas: piezas.map((p, i) => ({ nombre: nombres[i], pista: String(p?.pista || '').slice(0, 120), foto: fotos[p?.producto_id] || null })),
  });
  return { ok: true, ...r };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Solo POST' }, 405);
  try {
    const auth = req.headers.get('Authorization') || '';
    if (!auth.startsWith('Bearer ')) throw new Fallo('Sin sesión.', 401);
    const usuario = createClient(URL_SUPA, Deno.env.get('SUPABASE_ANON_KEY'), { global: { headers: { Authorization: auth } } });
    const { data: { user } } = await usuario.auth.getUser(auth.slice(7));
    if (!user) throw new Fallo('Sesión vencida: vuelve a entrar.', 401);
    const [{ data: permitido }, { data: tenant }] = await Promise.all([
      usuario.rpc('equipo_ia_permitido'), usuario.rpc('get_user_tenant'),
    ]);
    if (!permitido) throw new Fallo('Tu usuario no tiene acceso a Equipo IA.', 403);
    if (!tenant) throw new Fallo('No se encontró tu empresa.', 403);
    const servicio = createClient(URL_SUPA, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'));
    const cuerpo = await req.json().catch(() => ({}));
    if (cuerpo.accion === 'voz') return json(await voz(usuario, servicio, tenant, cuerpo));
    if (cuerpo.accion === 'video') return json(await video(usuario, servicio, tenant, cuerpo));
    if (cuerpo.accion === 'voces') return json(await voces(servicio, tenant));
    if (cuerpo.accion === 'detectar') return json(await detectar(usuario, cuerpo));
    throw new Fallo('Acción desconocida.');
  } catch (e) {
    return json({ error: e.message || String(e) }, e.status || 500);
  }
});
