// Luna 2.9.2.3 — AISLAMIENTO del simulador, impuesto desde el código.
//
// guardiaRed(): reemplaza globalThis.fetch por una versión que SOLO deja salir a:
//   · api.openai.com  POST /v1/chat/completions (modelo autorizado) y GET /v1/models/<modelo>
//   · api.supabase.com POST /v1/projects/<ref>/database/query (consultas de solo lectura del
//     inventario; la transacción READ ONLY la impone lecturaMorla). Nada más de Supabase
//     (2.9.2.3-B: se quitó la lectura de funciones/secretos: el laboratorio no la necesita)
// Todo lo demás se BLOQUEA y se registra: graph.facebook.com (WhatsApp/Instagram/Messenger),
// Zernio, correo, la API REST/Edge Functions de Supabase (escrituras en CRM, pedidos, productos,
// seguimientos), cualquier otro host. Los canales de salida son adaptadores simulados.

export const PERMITIDOS_POR_DEFECTO = [
  { host: 'api.openai.com', metodo: 'POST', ruta: /^\/v1\/chat\/completions$/ },
  { host: 'api.openai.com', metodo: 'GET', ruta: /^\/v1\/models\/[a-z0-9.-]+$/ },
  { host: 'api.supabase.com', metodo: 'POST', ruta: /^\/v1\/projects\/[a-z0-9]+\/database\/query$/ },
];

/** Con la pasarela del laboratorio: OpenAI directo queda BLOQUEADO y solo se abre esa función (2 rutas). */
export const permitidosPasarela = (host) => [
  { host, metodo: 'POST', ruta: /^\/functions\/v1\/luna-laboratorio\/chat\/completions$/ },
  { host, metodo: 'GET', ruta: /^\/functions\/v1\/luna-laboratorio\/models\/gpt-6-luna$/ },
  ...PERMITIDOS_POR_DEFECTO.filter((p) => p.host !== 'api.openai.com'),
];

export function guardiaRed({ permitidos = PERMITIDOS_POR_DEFECTO, fetchOriginal = globalThis.fetch, instalar = true } = {}) {
  const bloqueados = [], permitidas = [];
  const previo = globalThis.fetch; // se restaura ESTE (no el fetch envuelto)
  const guardia = async (url, init = {}) => {
    let u;
    try { u = new URL(typeof url === 'string' ? url : url.url); } catch { bloqueados.push({ url: String(url).slice(0, 120), motivo: 'URL inválida' }); throw new Error('aislamiento: URL inválida'); }
    const metodo = String(init.method || 'GET').toUpperCase();
    const ok = permitidos.some((p) => p.host === u.hostname && p.metodo === metodo && p.ruta.test(u.pathname));
    if (!ok) { bloqueados.push({ host: u.hostname, metodo, ruta: u.pathname.slice(0, 120), en: new Date().toISOString() }); throw new Error(`aislamiento: salida bloqueada a ${u.hostname}${u.pathname}`); }
    permitidas.push({ host: u.hostname, metodo, ruta: u.pathname });
    return fetchOriginal(url, init);
  };
  if (instalar) globalThis.fetch = guardia;
  return { fetch: guardia, bloqueados, permitidas, restaurar: () => { if (instalar && globalThis.fetch === guardia) globalThis.fetch = previo; } };
}

/** Canal de salida SIMULADO: registra lo que se «enviaría». Nunca llama a ningún proveedor. */
export function canalSimulado(nombre) {
  const enviados = [];
  return { nombre, enviados, async enviar(destino, texto) { enviados.push({ canal: nombre, destino: '[anonimizado]', caracteres: String(texto || '').length, en: new Date().toISOString() }); return { ok: true, simulado: true }; } };
}
