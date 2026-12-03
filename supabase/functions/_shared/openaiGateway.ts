// (03/12/2026) CAPA DE CONTROL: todas las llamadas del agente a OpenAI por un solo
// lugar, el AI Gateway de Cloudflare (panel con solicitudes, costo por día y por
// función). Se enciende con dos secretos de Supabase:
//   AI_GATEWAY_URL    https://gateway.ai.cloudflare.com/v1/<cuenta>/<gateway>/openai
//   AI_GATEWAY_TOKEN  la llave del gateway (Cloudflare obliga a que los nuevos la pidan)
// Sin los dos, va directo a api.openai.com como siempre. Si el gateway se cae o
// rechaza la llave, se reintenta directo: el cliente nunca se queda sin respuesta
// por culpa del panel.

const DIRECTO = 'https://api.openai.com/v1';
const REINTENTAR_DIRECTO = new Set([401, 403, 429, 500, 502, 503, 504, 520, 521, 522, 523, 524]);

export async function fetchOpenAI(ruta: string, funcion: string, init: RequestInit): Promise<Response> {
  const gw = (Deno.env.get('AI_GATEWAY_URL') || '').trim().replace(/\/+$/, '');
  const llave = (Deno.env.get('AI_GATEWAY_TOKEN') || '').trim();
  const camino = ruta.replace(/^\/+/, '');
  if (gw && llave) {
    try {
      const headers = new Headers(init.headers || {});
      headers.set('cf-aig-authorization', `Bearer ${llave}`);
      headers.set('cf-aig-metadata', JSON.stringify({ funcion }));
      const r = await fetch(`${gw}/${camino}`, { ...init, headers });
      // 429 propio de OpenAI también llega aquí; reintentarlo directo no hace daño.
      if (!REINTENTAR_DIRECTO.has(r.status)) return r;
      console.warn(`[gateway] ${funcion} HTTP ${r.status}: se reintenta directo`);
    } catch (e) {
      console.warn(`[gateway] ${funcion} caído: ${(e as Error)?.message}; se reintenta directo`);
    }
  }
  return fetch(`${DIRECTO}/${camino}`, init);
}
