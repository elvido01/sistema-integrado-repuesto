// ============================================================
// zernio-admin — conectar redes por Zernio sin tener la llave en la PC
// ------------------------------------------------------------
// (28/11/2026) La llave de Zernio vive en los secretos de Supabase
// (ZERNIO_API_KEY) y en la PC de Hermes; en las demás PCs no está. Esta
// función hace con esa llave lo que antes hacía scripts/zernio-conectar.mjs,
// solo para el SUPERADMIN (is_superadmin):
//
//   { accion: 'estado' }                → cuentas de Zernio, cuáles están
//                                         ligadas a qué empresa y a cuáles
//                                         escucha el webhook
//   { accion: 'conectar_whatsapp', profileId? }
//                                       → enlace de Meta para conectar un
//                                         número (coexistencia: sigue en la
//                                         app WhatsApp Business del teléfono)
//   { accion: 'conectar_tiktok', profileId? }  (29/11/2026)
//                                       → enlace de TikTok (cuenta Business) para los DM
//   { accion: 'conectar_youtube', profileId? }  (16/12/2026)
//                                       → enlace de Google para el canal (publicar Shorts públicos)
//   { accion: 'quitar', zernio_account_id }  (16/12/2026)
//                                       → desconecta de Zernio una cuenta SIN LIGAR
//                                         (conectada por error); las ligadas no se tocan
//   { accion: 'vincular', zernio_account_id, tenant_id }
//                                       → liga la cuenta a la empresa
//                                         (zernio_cuentas) y la añade al webhook
// ============================================================
// @ts-nocheck
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.3';
import { zernio } from '../_shared/zernio.ts';

const URL_BASE = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const URL_WEBHOOK = `${URL_BASE}/functions/v1/zernio-webhook`;

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (p: unknown, status = 200) => new Response(JSON.stringify(p), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== 'POST') return json({ ok: false, error: 'method' }, 405);
  const token = req.headers.get('Authorization')?.replace('Bearer ', '').trim();
  if (!token) return json({ ok: false, error: 'Falta la sesión' }, 401);

  const usuario = createClient(URL_BASE, ANON, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } });
  const { data: esSuper, error: es } = await usuario.rpc('is_superadmin');
  if (es || esSuper !== true) return json({ ok: false, error: 'Solo el superadministrador conecta redes por Zernio' }, 403);

  let body: any = {};
  try { body = await req.json(); } catch { return json({ ok: false, error: 'json_invalido' }, 400); }
  const admin = createClient(URL_BASE, SERVICE, { auth: { persistSession: false } });

  try {
    if (body.accion === 'estado') return json({ ok: true, ...(await estado(admin)) });
    if (body.accion === 'conectar_whatsapp') return json(await conectarWhatsapp(admin, body));
    if (body.accion === 'conectar_tiktok') return json(await conectarTiktok(admin, body));
    if (body.accion === 'conectar_youtube') return json(await conectarYoutube(admin, body));
    if (body.accion === 'vincular') return json(await vincular(admin, body));
    if (body.accion === 'quitar') return json(await quitar(admin, body));
    if (body.accion === 'sincronizar_webhook') return json(await sincronizarWebhook(admin));
    return json({ ok: false, error: 'accion desconocida' }, 400);
  } catch (e) {
    return json({ ok: false, error: String(e?.message || e).slice(0, 500) }, 500);
  }
});

// Lo que Zernio devuelve en /accounts no está documentado con certeza: se lee
// con cuidado (accounts | data | arreglo) y se devuelve también lo crudo
// recortado para poder revisarlo.
function compactar(a: any) {
  return {
    id: String(a?._id || a?.id || a?.accountId || ''),
    platform: a?.platform || null,
    profileId: String(a?.profileId?._id || a?.profileId?.id || a?.profileId || a?.profile?._id || a?.profile?.id || a?.profile || '') || null,
    nombre: a?.displayName || a?.name || a?.username || a?.pageName || null,
    telefono: a?.phoneNumber || a?.displayPhoneNumber || a?.metadata?.phoneNumber || a?.metadata?.displayPhoneNumber || null,
    phoneNumberId: a?.phoneNumberId || a?.metadata?.phoneNumberId || null,
    externo: a?.platformAccountId || a?.pageId || a?.instagramAccountId || a?.externalId || a?.platformUserId || null,
    activo: a?.isActive !== false,
  };
}

async function cuentasZernio() {
  const r = await zernio('/accounts');
  if (!r.ok) throw new Error(`Zernio /accounts ${r.status}: ${JSON.stringify(r.body).slice(0, 200)}`);
  const lista = Array.isArray(r.body) ? r.body : (r.body?.accounts || r.body?.data || []);
  return { lista: lista.map(compactar), crudo: lista.slice(0, 8).map((a: any) => JSON.stringify(a).slice(0, 600)) };
}

async function webhookActual() {
  const r = await zernio('/webhooks/settings');
  if (!r.ok) throw new Error(`Zernio /webhooks/settings ${r.status}`);
  const lista = r.body?.webhooks || r.body?.data || [];
  return lista.find((w: any) => w.url === URL_WEBHOOK) || null;
}

async function estado(admin: any) {
  const [{ lista, crudo }, wh, ligadasR, perfilesR] = await Promise.all([
    cuentasZernio(),
    webhookActual(),
    admin.from('zernio_cuentas').select('zernio_account_id, tenant_id, platform, external_account_id, activo, tenants:tenant_id (nombre)'),
    zernio('/profiles'),
  ]);
  // Si no se pudo leer quién está ligado, NO se enseña todo como "sin ligar":
  // ligar desde ahí movería una cuenta de empresa.
  if (ligadasR.error) throw new Error(`zernio_cuentas: ${ligadasR.error.message}`);
  const mapa = new Map((ligadasR.data || []).map((l: any) => [l.zernio_account_id, l]));
  const enWebhook = new Set(wh?.accountIds || []);
  // YouTube no tiene mensajes: el webhook no lo escucha y no "falta".
  const faltan = (ligadasR.data || []).filter((l: any) => l.activo && l.platform !== 'youtube' && !enWebhook.has(l.zernio_account_id)).map((l: any) => l.zernio_account_id);
  return {
    cuentas: lista.map((c: any) => {
      const l: any = mapa.get(c.id);
      return { ...c, ligada: l ? { tenant_id: l.tenant_id, empresa: l.tenants?.nombre, activo: l.activo } : null };
    }),
    perfiles: (perfilesR.ok ? (perfilesR.body?.profiles || []) : []).map((p: any) => ({ id: String(p._id || p.id), nombre: p.name })),
    webhook: wh ? { id: String(wh._id || wh.id), activo: wh.isActive !== false, cuentas: wh.accountIds || [], eventos: wh.events || [], fallos: wh.failureCount || 0 } : null,
    faltan_en_webhook: faltan,
    crudo,
  };
}

// El perfil de Zernio de las cuentas que ya están ligadas (Repuestos Morla).
async function perfilLigado(admin: any) {
  const { lista } = await cuentasZernio();
  const { data: ligadas } = await admin.from('zernio_cuentas').select('zernio_account_id').eq('activo', true);
  const ids = new Set((ligadas || []).map((l: any) => l.zernio_account_id));
  return lista.find((c: any) => ids.has(c.id) && c.profileId)?.profileId || '';
}

// (29/11/2026) TikTok: los DM exigen la conexión por la app Business de TikTok
// (Zernio la usa al conectar desde aquí); cuenta Business, fuera de UE/UK/CH.
async function conectarTiktok(admin: any, body: any) {
  const profileId = String(body.profileId || '') || await perfilLigado(admin);
  if (!profileId) return { ok: false, error: 'No sé en qué perfil de Zernio conectarlo: pasa profileId' };
  const q = new URLSearchParams({ profileId, redirect_url: 'https://motoflow.com.do/' });
  const r = await zernio(`/connect/tiktok?${q.toString()}`);
  if (!r.ok) return { ok: false, error: `Zernio ${r.status}: ${JSON.stringify(r.body).slice(0, 300)}`, status: r.status };
  const url = r.body?.authUrl || r.body?.url;
  if (!url) return { ok: false, error: `Zernio no devolvió el enlace: ${JSON.stringify(r.body).slice(0, 300)}` };
  return { ok: true, authUrl: url, profileId };
}

// (16/12/2026) YouTube: solo para PUBLICAR (Shorts públicos); no tiene mensajes.
async function conectarYoutube(admin: any, body: any) {
  const profileId = String(body.profileId || '') || await perfilLigado(admin);
  if (!profileId) return { ok: false, error: 'No sé en qué perfil de Zernio conectarlo: pasa profileId' };
  const q = new URLSearchParams({ profileId, redirect_url: 'https://motoflow.com.do/' });
  const r = await zernio(`/connect/youtube?${q.toString()}`);
  if (!r.ok) return { ok: false, error: `Zernio ${r.status}: ${JSON.stringify(r.body).slice(0, 300)}`, status: r.status };
  const url = r.body?.authUrl || r.body?.url;
  if (!url) return { ok: false, error: `Zernio no devolvió el enlace: ${JSON.stringify(r.body).slice(0, 300)}` };
  return { ok: true, authUrl: url, profileId };
}

async function conectarWhatsapp(admin: any, body: any) {
  let profileId = String(body.profileId || '');
  if (!profileId) {
    // El perfil de las cuentas que ya están ligadas (Repuestos Morla).
    const { lista } = await cuentasZernio();
    const { data: ligadas } = await admin.from('zernio_cuentas').select('zernio_account_id').eq('activo', true);
    const ids = new Set((ligadas || []).map((l: any) => l.zernio_account_id));
    profileId = lista.find((c: any) => ids.has(c.id) && c.profileId)?.profileId || '';
  }
  if (!profileId) return { ok: false, error: 'No sé en qué perfil de Zernio conectarlo: pasa profileId' };
  const q = new URLSearchParams({ profileId, onboarding: 'business_app', signup: 'hosted', language: 'es', redirect_url: 'https://motoflow.com.do/' });
  const r = await zernio(`/connect/whatsapp?${q.toString()}`);
  if (!r.ok) return { ok: false, error: `Zernio ${r.status}: ${JSON.stringify(r.body).slice(0, 300)}`, status: r.status };
  const url = r.body?.authUrl || r.body?.url;
  if (!url) return { ok: false, error: `Zernio no devolvió el enlace: ${JSON.stringify(r.body).slice(0, 300)}` };
  return { ok: true, authUrl: url, profileId };
}

// El webhook escucha SOLO las cuentas ligadas y activas.
async function sincronizarWebhook(admin: any) {
  // YouTube no tiene mensajes: el webhook no lo escucha.
  const { data: activas, error } = await admin.from('zernio_cuentas').select('zernio_account_id').eq('activo', true).neq('platform', 'youtube');
  if (error) return { ok: false, error: `zernio_cuentas: ${error.message}` };
  const ids = [...new Set((activas || []).map((a: any) => a.zernio_account_id))];
  const wh = await webhookActual();
  if (!wh) return { ok: false, error: 'No encontré el webhook de MotoFlow en Zernio' };
  const r = await zernio('/webhooks/settings', { method: 'PUT', body: { webhookId: String(wh._id || wh.id), accountIds: ids } });
  if (!r.ok) return { ok: false, error: `Zernio ${r.status}: ${JSON.stringify(r.body).slice(0, 200)}` };
  return { ok: true, webhook_cuentas: ids.length };
}

// Una cuenta ligada a una empresa NUNCA se quita desde aquí: se le borraría el
// canal a esa empresa. Solo las que quedaron sin ligar (conectadas por error).
async function quitar(admin: any, body: any) {
  const id = String(body.zernio_account_id || '');
  if (!id) return { ok: false, error: 'Falta zernio_account_id' };
  const { data: ligada, error: el } = await admin.from('zernio_cuentas').select('tenant_id').eq('zernio_account_id', id).maybeSingle();
  if (el) return { ok: false, error: `zernio_cuentas: ${el.message}` };
  if (ligada) return { ok: false, error: 'Esa cuenta está ligada a una empresa: no se quita desde aquí.' };
  const { lista } = await cuentasZernio();
  if (!lista.some((c: any) => c.id === id)) return { ok: false, error: 'Esa cuenta no está en Zernio' };
  const r = await zernio(`/accounts/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!r.ok) return { ok: false, error: `Zernio ${r.status}: ${JSON.stringify(r.body).slice(0, 300)}` };
  return { ok: true };
}

async function vincular(admin: any, body: any) {
  const id = String(body.zernio_account_id || '');
  const tenantId = String(body.tenant_id || '');
  if (!id || !tenantId) return { ok: false, error: 'Faltan zernio_account_id o tenant_id' };
  const { lista } = await cuentasZernio();
  const c = lista.find((x: any) => x.id === id);
  if (!c) return { ok: false, error: 'Esa cuenta no está en Zernio' };
  if (!['whatsapp', 'instagram', 'facebook', 'tiktok', 'youtube'].includes(c.platform)) return { ok: false, error: `Red ${c.platform} no soportada todavía` };

  // Nunca mover una cuenta de una empresa a otra desde aquí.
  const { data: previa, error: ep } = await admin.from('zernio_cuentas').select('tenant_id').eq('zernio_account_id', id).maybeSingle();
  if (ep) return { ok: false, error: `zernio_cuentas: ${ep.message}` };
  if (previa && previa.tenant_id !== tenantId) return { ok: false, error: 'Esa cuenta ya está ligada a otra empresa. No se movió.' };

  // WhatsApp: el id del número de Meta; si Zernio no lo da, el teléfono SOLO en dígitos.
  const externo = c.platform === 'whatsapp'
    ? String(c.phoneNumberId || String(c.telefono || '').replace(/\D/g, '') || c.id)
    : String(c.externo || c.id);

  const { data: g, error: ei } = await admin.from('zernio_cuentas').upsert({
    zernio_account_id: id, tenant_id: tenantId, platform: c.platform, external_account_id: externo, activo: true,
  }, { onConflict: 'zernio_account_id' }).select('zernio_account_id');
  if (ei || !g?.length) return { ok: false, error: `zernio_cuentas: ${ei?.message || 'no se guardó'}` };

  const s = await sincronizarWebhook(admin);
  // La cuenta quedó ligada aunque el webhook falle: se dice y se puede reintentar.
  if (!s.ok) return { ok: true, externo, aviso: `Cuenta ligada, pero el webhook no se actualizó (${s.error}). Pulsa "Sincronizar webhook".` };
  return { ok: true, externo, webhook_cuentas: s.webhook_cuentas };
}
