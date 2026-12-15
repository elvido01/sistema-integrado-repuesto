import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.3'
import { hayZernio, enviarPorZernio } from '../_shared/zernio.ts'
import { procesarSeguimiento } from '../_shared/seguimientoLuna.mjs'

Deno.serve(async req => {
  if (req.method !== 'POST') return new Response(null, { status: 405 })
  const llave = req.headers.get('x-luna-cron')
  if (!llave || !/^[a-f0-9-]{36}$/i.test(llave)) return new Response(null, { status: 403 })
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  async function rpc(args: Record<string, string> = {}) {
    const { data, error } = await db.rpc('luna_seguimiento_27', { p_llave: llave, ...args })
    if (error) throw new Error('Error de seguimiento')
    return data
  }
  try {
    const lote = await rpc()
    const activo = lote.activo === true && hayZernio() && (await req.json())?.simular === false
    const conteo: Record<string, number> = {}
    let intentos = 0
    for (const fila of lote.filas) {
      if (intentos >= 5) break
      const estado = await procesarSeguimiento(fila, {
        activo, ahora: Date.now,
        reservar: () => rpc({ p_ficha: fila.ficha, p_precio: fila.precio }),
        enviar: enviarPorZernio,
        confirmar: (id: string, externo: string, texto: string) =>
          rpc({ p_intento: id, p_externo: externo, p_texto: texto }),
      })
      conteo[estado] = (conteo[estado] || 0) + 1
      if (estado === 'enviado') intentos++
      if (estado === 'incierto') break
    }
    return Response.json({ activo, conteo })
  } catch {
    return new Response(null, { status: 500 })
  }
})
