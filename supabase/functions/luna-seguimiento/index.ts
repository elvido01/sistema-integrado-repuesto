// Etapa 2.7 — envío de seguimientos de Luna (cotizaciones sin respuesta).
// La llama el programador de Supabase (luna_privada.disparar_envio_27) con la
// llave de luna_privada.ajustes_27 en x-luna-cron. Desplegada sin JWT: sin la
// llave no hace nada, y la llave solo vive en la base.
//
// Llave 3 de 3 del envío real: el secreto LUNA_27_ENVIO_REAL debe valer 'si'.
// Sin él, la función solo cuenta lo pendiente y NO llama a Zernio.
//
// 2.8.3-C: con el cuerpo {"accion":"consentimiento"} envía las SOLICITUDES DE PERMISO
// con botones (luna283c_servicio). Exige ADEMÁS el secreto LUNA_283C_SOLICITUD_REAL='si'
// y que la base tenga encendido consentimiento_c (todo apagado por defecto).
// 2.8.3-C.1: {"accion":"laboratorio"} es la PRUEBA PRIVADA, con su propio secreto
// LUNA_283C_LABORATORIO='si' y su propia ruta. Ninguna de las dos acciones sirve para la otra.
// @ts-nocheck
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.3'
import { ejecutarLote } from '../_shared/seguimientoLuna.mjs'
import { ejecutarSolicitudes, ejecutarSeguimientosLab } from '../_shared/consentimientoReal.mjs'
import { enviarZernio } from '../_shared/consentimientoBotones.mjs'

const BASE = 'https://zernio.com/api/v1'

async function zernioConLimite(ruta: string, init: RequestInit, ms = 15000) {
  const key = Deno.env.get('ZERNIO_API_KEY')
  if (!key) throw new Error('sin_clave')
  const r = await fetch(BASE + ruta, {
    ...init,
    headers: { Authorization: `Bearer ${key}`, ...(init.headers || {}) },
    signal: AbortSignal.timeout(ms),
  })
  const texto = await r.text()
  let body: any
  try { body = JSON.parse(texto) } catch { body = { raw: texto.slice(0, 300) } }
  return { ok: r.ok, status: r.status, body }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response(null, { status: 405 })
  const llave = req.headers.get('x-luna-cron') || ''
  if (!/^[a-f0-9-]{36}$/i.test(llave)) return new Response(null, { status: 403 })
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

  const rpc = async (nombre: string, args: Record<string, unknown>) => {
    const { data, error } = await db.rpc(nombre, { p_llave: llave, ...args })
    if (error) throw new Error(error.code === '42501' ? 'llave' : 'rpc')
    return data
  }

  let cuerpo: any = {}
  try { cuerpo = await req.json() } catch { cuerpo = {} }

  if (cuerpo?.accion === 'consentimiento' || cuerpo?.accion === 'laboratorio') {
    try {
      const lab = cuerpo.accion === 'laboratorio'
      const secreto = lab ? 'LUNA_283C_LABORATORIO' : 'LUNA_283C_SOLICITUD_REAL'
      const envioReal = Deno.env.get(secreto) === 'si' && !!Deno.env.get('ZERNIO_API_KEY')
      const deps = {
        servicio: (accion: string, p: Record<string, unknown> = {}) => rpc('luna283c_servicio', { p_accion: accion, p }),
        envioReal,
        entorno: lab ? 'laboratorio' : 'comercial',
        enviar: ({ conversacion, cuenta, texto, botones, clave }) =>
          enviarZernio({ base: BASE, apiKey: Deno.env.get('ZERNIO_API_KEY'), conversacion, cuenta, texto, botones, clave }),
        avisar: (m: string) => console.warn('[luna-seguimiento 283c]', m),
      }
      const res = await ejecutarSolicitudes(deps)
      return Response.json(lab ? { solicitudes: res, seguimientos: await ejecutarSeguimientosLab(deps) } : res)
    } catch (e) {
      return new Response(null, { status: e?.message === 'llave' ? 403 : 500 })
    }
  }

  try {
    const envioReal = Deno.env.get('LUNA_27_ENVIO_REAL') === 'si' && !!Deno.env.get('ZERNIO_API_KEY')
    const res = await ejecutarLote({
      rpc,
      envioReal,
      enviar: ({ conversacion, cuenta, texto, clave }) =>
        zernioConLimite(`/inbox/conversations/${encodeURIComponent(conversacion)}/messages`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': clave },
          body: JSON.stringify({ accountId: cuenta, message: texto }),
        }),
      historial: ({ conversacion, cuenta }) =>
        zernioConLimite(`/inbox/conversations/${encodeURIComponent(conversacion)}/messages?accountId=${encodeURIComponent(cuenta)}&limit=50&sortOrder=desc`, { method: 'GET' }),
    })
    return Response.json(res)
  } catch (e) {
    // Sin detalles: ni claves ni datos de clientes en la respuesta.
    return new Response(null, { status: e?.message === 'llave' ? 403 : 500 })
  }
})
