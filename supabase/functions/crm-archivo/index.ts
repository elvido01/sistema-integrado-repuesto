// ============================================================
// crm-archivo — audios, fotos y archivos de WhatsApp en el Sales Hub
// ============================================================
// (30/12/2026) Zernio guarda los archivos de WhatsApp detrás de su llave: el
// navegador los pedía directo y recibía 401 (audio en 0:00, foto rota). Esta
// función los baja con la llave, que nunca sale del servidor, y los entrega.
//
//   GET /functions/v1/crm-archivo?id=<id de sales_messages>
//   Authorization: Bearer <sesión del usuario>
//
// Solo lee: no guarda copia ni toca el mensaje. Quién puede ver qué lo decide
// la RLS (se consulta con la sesión de quien pide), y además la cuenta de
// Zernio de la dirección tiene que ser de la misma empresa que el mensaje.
// ============================================================
// @ts-nocheck
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.3';
import { archivoDeZernio, tipoSeguro, MAX_ARCHIVO } from '../_shared/archivoChat.mjs';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const fallo = (motivo: string, status: number) => new Response(JSON.stringify({ ok: false, motivo }), {
  status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
});

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'GET') return fallo('metodo', 405);
  try {
    const autorizacion = req.headers.get('Authorization') || '';
    const token = autorizacion.replace(/^Bearer\s+/i, '');
    if (!token) return fallo('sin_sesion', 401);
    const url = Deno.env.get('SUPABASE_URL')!;
    const comoUsuario = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: u } = await comoUsuario.auth.getUser(token);
    if (!u?.user) return fallo('sin_sesion', 401);

    const id = new URL(req.url).searchParams.get('id') || '';
    if (!/^[0-9a-f-]{36}$/i.test(id)) return fallo('id', 400);
    const { data: m, error } = await comoUsuario.from('sales_messages')
      .select('tenant_id, media_url').eq('id', id).maybeSingle();
    if (error) { console.error('[crm-archivo] mensaje', error.message); return fallo('error', 500); }
    const origen = archivoDeZernio(m?.media_url);
    if (!m || !origen) return fallo('no_existe', 404);

    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: cuenta, error: ec } = await admin.from('zernio_cuentas').select('tenant_id')
      .eq('zernio_account_id', origen.cuenta).eq('tenant_id', m.tenant_id).limit(1); // revisado: existencia, cualquier fila sirve
    if (ec) { console.error('[crm-archivo] cuenta', ec.message); return fallo('error', 500); }
    if (!cuenta?.length) return fallo('no_existe', 404);

    const llave = Deno.env.get('ZERNIO_API_KEY');
    if (!llave) { console.error('[crm-archivo] sin ZERNIO_API_KEY'); return fallo('error', 500); }
    const r = await fetch(m.media_url, {
      headers: { Authorization: `Bearer ${llave}` }, signal: AbortSignal.timeout(30_000),
    });
    if (!r.ok) {
      console.warn('[crm-archivo] Zernio', r.status);
      await r.body?.cancel();
      return [400, 404, 410].includes(r.status) ? fallo('vencido', 410) : fallo('zernio', 502);
    }
    const tipo = tipoSeguro(r.headers.get('content-type'));
    if (!tipo) { await r.body?.cancel(); return fallo('vencido', 410); }
    if (Number(r.headers.get('content-length') || 0) > MAX_ARCHIVO) { await r.body?.cancel(); return fallo('muy_grande', 413); }
    return new Response(r.body, {
      headers: { ...cors, 'Content-Type': tipo, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=86400' },
    });
  } catch (e) {
    console.error('[crm-archivo]', e?.message);
    return fallo('error', 500);
  }
});
