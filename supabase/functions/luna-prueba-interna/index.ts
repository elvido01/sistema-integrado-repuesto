// Luna 2.8.3-B.3 — PRUEBA INTERNA DE WHATSAPP (solo el número autorizado del propietario).
//
// La llama el Laboratorio de WhatsApp (administrador de Luna) con la sesión del
// usuario. Esta función:
//   1. Verifica el usuario con su JWT (no confía en nada del navegador).
//   2. Pide a la base (luna283b3_servicio) que autorice ESE mensaje: prueba
//      interna habilitada por el propietario (solo SQL), autorización temporal
//      vigente, usuario autorizado y administrador, sesión abierta (≤ 30 min),
//      destinatario único desde Vault, conversación y cuenta verificadas,
//      ventana de 24 h abierta y límite de mensajes (≤ 5). El navegador NUNCA
//      manda un teléfono ni un destino: la base los resuelve.
//   3. Control final inmediatamente antes del HTTP.
//   4. Envía a Zernio UNA vez (Idempotency-Key = clave de la base); sin reintentos.
//   5. Registra el resultado; un 200 sin id, un timeout o un 5xx = INCIERTO.
// Hoy la prueba interna está DESACTIVADA: la base rechaza en el paso 2.
// @ts-nocheck
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.3';
import { enviarZernio } from '../_shared/consentimientoBotones.mjs';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return json({ ok: false, motivo: 'metodo' }, 405);
  const url = Deno.env.get('SUPABASE_URL')!;
  const jwt = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!jwt) return json({ ok: false, motivo: 'sin_sesion' }, 401);
  const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: u, error: eu } = await db.auth.getUser(jwt);
  if (eu || !u?.user?.id) return json({ ok: false, motivo: 'sesion_invalida' }, 401);

  let cuerpo: any = {};
  try { cuerpo = await req.json(); } catch { /* vacío */ }
  const accion = cuerpo?.accion === 'seguimiento' ? 'seguimiento' : cuerpo?.accion === 'solicitud' ? 'solicitud' : null;
  if (!accion) return json({ ok: false, motivo: 'accion_invalida' }, 400);

  // Sin la clave de Zernio no se reserva nada (no se gasta un mensaje ni un permiso).
  if (!Deno.env.get('ZERNIO_API_KEY')) return json({ ok: false, motivo: 'sin_clave_zernio' });
  const servicio = async (a: string, p: unknown = {}) => {
    const { data, error } = await db.rpc('luna283b3_servicio', { p_accion: a, p_usuario: u.user.id, p });
    if (error) throw new Error(error.message);
    return data;
  };
  try {
    const reserva = await servicio(accion);
    if (!reserva?.ok) return json({ ok: false, motivo: reserva?.motivo || 'no_autorizado' });
    const control = await servicio('control');
    if (!control?.ok) {
      await servicio('registrar', { mensaje: reserva.mensaje, respuesta: { status: 400, body: { error: 'control_final:' + control?.motivo } } });
      return json({ ok: false, motivo: control?.motivo || 'control_final' });
    }
    const r = await enviarZernio({
      apiKey: Deno.env.get('ZERNIO_API_KEY'), conversacion: reserva.conversacion, cuenta: reserva.cuenta,
      texto: reserva.texto, botones: reserva.botones, clave: reserva.clave,
    });
    const resultado = await servicio('registrar', { mensaje: reserva.mensaje, respuesta: r });
    // Sin datos del destinatario ni del proveedor en la respuesta al navegador.
    return json({ ok: resultado?.estado === 'enviado', estado: resultado?.estado, motivo: resultado?.motivo ?? null,
                  id_confirmado: !!resultado?.messageId, restantes: reserva.restantes });
  } catch (e) {
    console.warn('[luna-prueba-interna]', e?.message || e);
    return json({ ok: false, motivo: 'error' }, 500);
  }
});
