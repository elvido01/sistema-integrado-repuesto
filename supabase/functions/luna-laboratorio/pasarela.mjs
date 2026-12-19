// Luna 2.9.2.3-B — pasarela PRIVADA del laboratorio hacia GPT-6 Luna.
//
// Hace UNA cosa: recibe una petición del examen local, la valida contra una lista cerrada y la manda a
// OpenAI con la clave que ya está en Supabase. Devuelve la respuesta tal cual (modelo y consumo reales).
// - No importa el cliente de Supabase ni lee la llave de servicio: no puede tocar la base, ni el
//   inventario, ni las conversaciones, ni enviar mensajes.
// - La clave nunca sale: no se devuelve, no se registra, y los 401 de OpenAI (que citan parte de la
//   clave) se sustituyen por un texto fijo.
// - Solo gpt-6-luna, solo texto, tope de entrada y de salida. Sin respaldo en otro modelo y sin reintentos
//   (los cuenta el presupuesto local).
// - Exige la llave temporal del laboratorio además del JWT que ya pide Supabase; vence sola.
// - Sin CORS: no se puede usar desde una página web.

export const MODELO = 'gpt-6-luna';
export const LIMITES = { caracteres: 30000, mensajes: 4, salida: 900, espera_ms: 40000 };
const OPENAI = 'https://api.openai.com/v1';
const CAMPOS = new Set(['model', 'messages', 'response_format', 'reasoning_effort', 'max_completion_tokens']);
const ESQUEMAS = new Set(['interpretacion', 'redaccion']);

const responder = (status, cuerpo, marca, extra = {}) => new Response(JSON.stringify(cuerpo), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'x-luna-lab': marca, ...extra } });
const rechazo = (status, motivo) => responder(status, { error: { message: `pasarela: ${motivo}`, type: 'pasarela' } }, 'rechazo');

async function sha256(x) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(x)))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function iguales(a, b) { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }

/** null si la petición es una de las del examen; si no, el motivo. */
export function validarPeticion(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return 'cuerpo inválido';
  const extra = Object.keys(p).filter((k) => !CAMPOS.has(k));
  if (extra.length) return `campo no permitido: ${extra[0].slice(0, 40)}`;
  if (p.model !== MODELO) return 'modelo no autorizado';
  if (p.reasoning_effort !== 'none') return 'reasoning_effort debe ser none';
  if (!Number.isInteger(p.max_completion_tokens) || p.max_completion_tokens < 1 || p.max_completion_tokens > LIMITES.salida) return 'límite de salida inválido';
  if (!Array.isArray(p.messages) || !p.messages.length || p.messages.length > LIMITES.mensajes) return 'mensajes inválidos';
  if (p.messages.some((m) => !m || !['system', 'user'].includes(m.role) || typeof m.content !== 'string' || Object.keys(m).length !== 2)) return 'solo mensajes de texto';
  if (JSON.stringify(p).length > LIMITES.caracteres) return 'petición demasiado grande';
  if (p.response_format !== undefined && (p.response_format?.type !== 'json_schema' || !ESQUEMAS.has(p.response_format?.json_schema?.name))) return 'esquema no permitido';
  return null;
}

export function crearPasarela({ permiso, leerClave, fetchImpl = (...a) => fetch(...a), ahora = Date.now, esperaMs = LIMITES.espera_ms }) {
  return async function atender(req) {
    const ruta = new URL(req.url).pathname;
    const charla = req.method === 'POST' && ruta.endsWith('/luna-laboratorio/chat/completions');
    const modelo = req.method === 'GET' && ruta.endsWith(`/luna-laboratorio/models/${MODELO}`);
    if (!charla && !modelo) return rechazo(404, 'ruta inexistente');
    const vence = Date.parse(permiso?.vence || '');
    if (!/^[0-9a-f]{64}$/.test(permiso?.huella || '') || !Number.isFinite(vence)) return rechazo(403, 'cerrada');
    if (!iguales(await sha256(req.headers.get('x-luna-lab-llave') || ''), permiso.huella)) return rechazo(403, 'no autorizado');
    if (ahora() >= vence) return rechazo(403, 'permiso vencido');
    let cuerpo;
    if (charla) {
      const texto = await req.text();
      if (texto.length > LIMITES.caracteres) return rechazo(400, 'petición demasiado grande');
      let p; try { p = JSON.parse(texto); } catch { return rechazo(400, 'JSON inválido'); }
      const motivo = validarPeticion(p);
      if (motivo) return rechazo(400, motivo);
      cuerpo = JSON.stringify(p);
    }
    const clave = leerClave();
    if (!clave) return rechazo(403, 'falta la clave en el servidor');
    try {
      const r = await fetchImpl(charla ? `${OPENAI}/chat/completions` : `${OPENAI}/models/${MODELO}`, { method: req.method, signal: AbortSignal.timeout(esperaMs),
        headers: { Authorization: `Bearer ${clave}`, ...(charla ? { 'Content-Type': 'application/json' } : {}) }, ...(charla ? { body: cuerpo } : {}) });
      const j = await r.json(); // si el cuerpo no llega completo, el cobro es incierto (catch)
      const extra = {};
      for (const h of ['x-request-id', 'retry-after']) if (r.headers.get(h)) extra[h] = r.headers.get(h);
      if (r.status === 401 || r.status === 403) return responder(r.status, { error: { message: 'OpenAI rechazó la credencial del servidor', type: 'credencial' } }, 'openai', extra);
      return responder(r.status, JSON.parse(JSON.stringify(j).replace(/sk-[\w*-]{6,}/g, '[clave]')), 'openai', extra);
    } catch {
      // Pudo haberse cobrado: el laboratorio lo carga al presupuesto por el máximo.
      return responder(504, { error: { message: 'pasarela: OpenAI no terminó de responder', type: 'incierto' } }, 'incierto');
    }
  };
}
