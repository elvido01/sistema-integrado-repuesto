// ============================================================
// crm-aviso-llegada — "ya llegó tu pieza", al cliente, solo
// ------------------------------------------------------------
// (30/11/2026) La llama el cron cada 10 min. No recibe datos: qué se avisa lo
// decide crm_llegadas_tomar() (llegó, sigue habiendo, horario, no privado, una
// sola vez). Aquí solo se envía:
//   * dentro de las 24 h del último mensaje del cliente → texto normal;
//   * después, por WhatsApp → plantilla "pieza_llego" aprobada por Meta (se
//     crea sola la primera vez; Meta la revisa, hasta 24 h). Meta cobra las
//     plantillas fuera de la ventana;
//   * si no se puede → queda "manual" y al dueño le llega "Avísale tú".
// ============================================================
// @ts-nocheck
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.3';
import { hayZernio, zernio, enviarPorZernio, ventanaCerrada } from '../_shared/zernio.ts';

const PLANTILLA = 'pieza_llego';
const IDIOMA = 'es';
const json = (p: unknown, status = 200) => new Response(JSON.stringify(p), { status, headers: { 'Content-Type': 'application/json' } });

const rd = (n: any) => Number(n || 0).toLocaleString('en-US');
// Meta no admite saltos de línea ni muchos espacios en una variable.
const limpio = (t: any, n = 100) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, n);

export function textoAviso(x: any) {
  return `Hola, te escribimos de ${limpio(x.empresa, 60)}: ya llegó la pieza que nos encargaste: ${limpio(x.pieza)}.`
    + `${Number(x.precio) > 0 ? ` Precio: RD$ ${rd(x.precio)}.` : ''} Si quieres que te la guardemos, respóndenos por aquí.`;
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json({ ok: false, error: 'method' }, 405);
  if (!hayZernio()) return json({ ok: false, error: 'sin_zernio' });
  const admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { persistSession: false, autoRefreshToken: false } });

  // Que la plantilla esté lista ANTES de que llegue la primera pieza.
  const plantillas = await asegurarPlantillas(admin).catch((e) => [`error: ${String(e?.message || e).slice(0, 200)}`]);

  const { data: lista, error } = await admin.rpc('crm_llegadas_tomar', { p_limite: 10 });
  if (error) return json({ ok: false, error: error.message }, 500);
  let enviados = 0;
  for (const x of (Array.isArray(lista) ? lista : [])) {
    let r: { ok: boolean; detalle: string };
    try { r = await avisar(admin, x); } catch (e) { r = { ok: false, detalle: String(e?.message || e).slice(0, 200) }; }
    const { error: ec } = await admin.rpc('crm_llegada_cerrar', { p_solicitud_id: x.solicitud_id, p_enviado: r.ok, p_detalle: r.detalle });
    if (ec) console.error('[crm-aviso-llegada] cerrar', x.solicitud_id, ec.message);
    if (r.ok) enviados += 1;
  }
  return json({ ok: true, tomados: (lista || []).length, enviados, plantillas });
});

async function avisar(admin: any, x: any): Promise<{ ok: boolean; detalle: string }> {
  const zConv = x.metadata?.zernio_conversation_id;
  const zCuenta = x.metadata?.zernio_account_id;
  if (!zConv || !zCuenta) return { ok: false, detalle: 'ese chat no entró por Zernio' };
  const { data: ligada } = await admin.from('zernio_cuentas').select('zernio_account_id')
    .eq('zernio_account_id', zCuenta).eq('tenant_id', x.tenant_id).eq('activo', true).maybeSingle();
  if (!ligada) return { ok: false, detalle: 'la cuenta ya no está conectada' };
  if (!x.ventana && x.platform !== 'whatsapp') return { ok: false, detalle: 'pasaron las 24 horas y esa red no deja escribirle' };

  const texto = textoAviso(x);
  let conPlantilla = !x.ventana;
  if (conPlantilla) {
    const estado = await estadoPlantilla(zCuenta);
    if (estado !== 'APPROVED') return { ok: false, detalle: `pasaron las 24 horas y la plantilla de WhatsApp está ${estado || 'sin crear'}` };
    if (!(Number(x.precio) > 0)) return { ok: false, detalle: 'la pieza no tiene precio' };
  }

  // Queda en el chat antes de salir; su id hace que no se mande dos veces.
  const { data: msg, error: em } = await admin.from('sales_messages').insert({
    tenant_id: x.tenant_id, conversation_id: x.conversation_id, platform: x.platform,
    sender_type: 'agent', message_type: 'text', message_text: texto, status: 'queued',
    external_message_id: `llegada:${x.solicitud_id}`,
    raw_data: { autor: 'agente', tipo: 'aviso_llegada', solicitud_id: x.solicitud_id },
  }).select('id').single();
  if (em) return { ok: false, detalle: `no se guardó el mensaje: ${em.message}` };

  let z = conPlantilla ? await mandarPlantilla(zConv, zCuenta, x, msg.id)
    : await enviarPorZernio({ conversationId: zConv, accountId: zCuenta, texto, idMensaje: msg.id });
  // La ventana se cerró justo ahora (o Zernio la cuenta distinto): con plantilla.
  if (!conPlantilla && !salio(z) && x.platform === 'whatsapp' && cerrada(z.body) && Number(x.precio) > 0 && await estadoPlantilla(zCuenta) === 'APPROVED') {
    conPlantilla = true;
    z = await mandarPlantilla(zConv, zCuenta, x, msg.id);
  }
  const ok = salio(z);
  const { data: fila, error: eu } = await admin.from('sales_messages').update({
    status: ok ? 'sent' : 'failed',
    ...(ok && z.body?.data?.messageId ? { external_message_id: z.body.data.messageId } : {}),
    raw_data: { autor: 'agente', tipo: 'aviso_llegada', solicitud_id: x.solicitud_id, via: 'zernio', plantilla: conPlantilla ? PLANTILLA : null, provider_response: z.body,
      ...(ok ? {} : { dispatch_error: `zernio_${z.status}` }) },
  }).eq('id', msg.id).select('id');
  if (eu || !fila?.length) console.error('[crm-aviso-llegada] mensaje sin cerrar', msg.id, eu?.message);
  if (ok) return { ok: true, detalle: conPlantilla ? 'plantilla' : 'texto' };
  if (esPago(z.body)) return { ok: false, detalle: 'falta la tarjeta en WhatsApp (Meta) para escribir pasadas las 24 horas' };
  return { ok: false, detalle: `WhatsApp no lo dejó salir (${z.status})` };
}

const salio = (z: any) => z.ok && z.body?.success !== false;
const codigos = (b: any) => [b?.code, b?.errorCode, b?.error?.code, b?.platformError?.code, b?.platformError?.subcode].map((c) => String(c ?? ''));
const cerrada = (b: any) => ventanaCerrada(b) || codigos(b).some((c) => c === '131047' || c === 'TEMPLATE_REQUIRED');
const esPago = (b: any) => codigos(b).some((c) => c === '131042' || c === 'payment_required');

function mandarPlantilla(zConv: string, zCuenta: string, x: any, id: string) {
  return zernio(`/inbox/conversations/${encodeURIComponent(zConv)}/messages`, {
    method: 'POST', idempotencia: `${id}:plantilla`,
    body: { accountId: zCuenta, template: { elements: [{ name: PLANTILLA, language: IDIOMA, components: [
      { type: 'body', parameters: [{ type: 'text', text: limpio(x.pieza) }, { type: 'text', text: rd(x.precio) }] },
    ] }] } },
  });
}

async function estadoPlantilla(zCuenta: string): Promise<string | null> {
  const r = await zernio(`/whatsapp/templates?accountId=${encodeURIComponent(zCuenta)}&name=${PLANTILLA}&language=${IDIOMA}`);
  if (!r.ok) throw new Error(`plantillas ${r.status}`);
  const t = (r.body?.templates || []).find((p: any) => p.name === PLANTILLA && p.language === IDIOMA);
  return t ? String(t.status || '').toUpperCase() : null;
}

// Una plantilla por número de WhatsApp con el agente encendido. Si ya existe
// (en cualquier estado, también RECHAZADA) no se vuelve a crear.
async function asegurarPlantillas(admin: any) {
  const { data: cuentas } = await admin.from('zernio_cuentas').select('zernio_account_id, tenant_id').eq('platform', 'whatsapp').eq('activo', true);
  const salida: string[] = [];
  for (const c of cuentas || []) {
    const { data: cfg } = await admin.from('config_empresa').select('nombre, crm_agente_modo, crm_agente_canales').eq('tenant_id', c.tenant_id).maybeSingle();
    if (!['auto_limitado', 'auto'].includes(cfg?.crm_agente_modo) || !(cfg?.crm_agente_canales || []).includes('whatsapp') || !cfg?.nombre) continue;
    const estado = await estadoPlantilla(c.zernio_account_id);
    if (estado) { salida.push(estado); continue; }
    const r = await zernio('/whatsapp/templates', { method: 'POST', idempotencia: `${c.zernio_account_id}:${PLANTILLA}`, body: {
      accountId: c.zernio_account_id, name: PLANTILLA, category: 'UTILITY', language: IDIOMA, parameter_format: 'POSITIONAL',
      components: [{ type: 'body',
        text: `Hola, te escribimos de ${limpio(cfg.nombre, 60)}: ya llegó la pieza que nos encargaste: {{1}}. Precio: RD$ {{2}}. Si quieres que te la guardemos, respóndenos por aquí.`,
        example: { body_text: [['FILTRO ACEITE ADDRESS 125', '125']] } }],
    } });
    salida.push(r.ok ? 'creada' : `no se creó ${r.status}: ${JSON.stringify(r.body).slice(0, 250)}`);
  }
  return salida;
}
