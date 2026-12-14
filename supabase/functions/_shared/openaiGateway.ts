// (03/12/2026) CAPA DE CONTROL: todas las llamadas del agente a OpenAI por un solo
// lugar, el AI Gateway de Cloudflare (panel con solicitudes, costo por día y por
// función). Se enciende con dos secretos de Supabase:
//   AI_GATEWAY_URL    https://gateway.ai.cloudflare.com/v1/<cuenta>/<gateway>/openai
//   AI_GATEWAY_TOKEN  la llave del gateway (Cloudflare obliga a que los nuevos la pidan)
// Sin los dos, va directo a api.openai.com como siempre. Si el gateway se cae o
// rechaza la llave, se reintenta directo: el cliente nunca se queda sin respuesta
// por culpa del panel.

import { contratoOpenAI } from './crmModelos.mjs';
const DIRECTO = 'https://api.openai.com/v1';
const REINTENTAR_DIRECTO = new Set([401, 403, 429, 500, 502, 503, 504, 520, 521, 522, 523, 524]);

export async function fetchOpenAI(ruta: string, funcion: string, init: RequestInit): Promise<Response> {
  const gw = (Deno.env.get('AI_GATEWAY_URL') || '').trim().replace(/\/+$/, '');
  const llave = (Deno.env.get('AI_GATEWAY_TOKEN') || '').trim();
  const camino = ruta.replace(/^\/+/, '');
  if (camino === 'chat/completions' && typeof init.body === 'string') {
    init = { ...init, body: JSON.stringify(contratoOpenAI(JSON.parse(init.body))) };
  }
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
  // (11/12/2026) 05-06/12: siete «no se pudo revisar (OpenAI 429)» seguidos; el cliente se
  // quedaba sin respuesta con una respuesta buena lista. Directo, hasta tres intentos con
  // espera (la que pida OpenAI en retry-after, máximo 6 s; si no, 1.5 s y 4 s).
  // Sin crédito (insufficient_quota) no se reintenta: no se arregla esperando y quien llama
  // tiene su respaldo (Gemini). Solo 429 y 502/503 (no procesado); tope total de 7 s de espera.
  const ESPERAS = [1500, 3500];
  let r = await fetch(`${DIRECTO}/${camino}`, init);
  let esperado = 0;
  for (const espera of ESPERAS) {
    if (r.status !== 429 && r.status !== 502 && r.status !== 503) return r;
    if (r.status === 429) {
      const cuerpo = await r.clone().text().catch(() => '');
      if (/insufficient_quota|billing/i.test(cuerpo)) return r;
    }
    const pide = Number(r.headers.get('retry-after'));
    const ms = Number.isFinite(pide) && pide > 0 ? Math.min(pide * 1000, 3500) : espera;
    if (esperado + ms > 7000) return r;
    esperado += ms;
    console.warn(`[openai] ${funcion} HTTP ${r.status}: se reintenta en ${ms} ms`);
    await r.body?.cancel().catch(() => {});
    await new Promise((ok) => setTimeout(ok, ms));
    r = await fetch(`${DIRECTO}/${camino}`, init);
  }
  return r;
}
