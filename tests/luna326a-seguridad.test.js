// Luna 3.2.6-A §14 — ningún camino produce un contacto real. El transporte es una TRAMPA: cualquier intento de red o de envío fuera de lo permitido revienta la prueba.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { orquestarCanal } from '../supabase/functions/_shared/luna326/turno.mjs';
import { atenderCanal, canalPropio, depsCanal } from '../supabase/functions/_shared/luna326/runtime.mjs';
import { crearVideoPropio, depsVideoPropio } from '../supabase/functions/_shared/luna326/fuentes-video.mjs';
import { proveedorSimulado } from '../supabase/functions/_shared/luna2922/proveedores.mjs';
import { redCerrada, CORRER_PARA_PRUEBAS } from '../supabase/functions/luna-laboratorio/fuente/laboratorio.mjs';
import { permisosDe } from '../supabase/functions/_shared/luna326/bandeja.mjs';
import { fuenteGrabada } from '../scripts/luna326/examen326.mjs';

const A = '00000000-0000-0000-0000-000000000001', G = JSON.parse(readFileSync(new URL('../docs/evidencias/luna326a/inventario-grabado.json', import.meta.url), 'utf8'));
const red = []; let real; beforeAll(() => { real = globalThis.fetch; globalThis.fetch = async (u) => { red.push(String(u)); throw new Error('TRAMPA: intento de red ' + u); }; }); afterAll(() => { globalThis.fetch = real; });
/** crm-agente por dentro con base falsa. `permitido`: solo un caso explícito puede llegar a enviar (a un transporte que no existe). */
function mundo({ puede = () => ({ actuar: true, tenant_id: A, platform: 'tiktok', pregunta: 'precio del aro' }), motor = {}, protegido = false, errPrevio = null, reservado = false, enviar = null } = {}) {
  const L = { rpc: [], envios: 0, motor: 0, deps: null, n: 0 };
  const admin = { rpc: async (n, p) => { L.rpc.push([n, p]); return { data: n === 'luna_contexto_previo' ? { existe: true, protegido } : n === 'luna_prod_motor_para' ? { motor: 'nuevo', origen: 'canal' } : n === 'luna326_video' ? { propia: null, asociaciones: [] } : n === 'luna326_oportunidad' ? ['op1'] : {}, error: n === 'luna_contexto_previo' ? errPrevio : null }; },
    from: () => ({ insert: () => ({ select: () => ({ single: async () => (reservado ? { data: null, error: { code: '23505' } } : { data: { id: 'a1' }, error: null }) }) }), update: () => ({ eq: () => ({ select: async () => ({ data: [{ id: 'a1' }], error: null }) }) }) }) };
  const F = { base: {}, esperar: async () => {}, revisar: async () => ({ ok: true }), puede: async () => puede(L.n++), avisar: async () => true, enviar: async (...a) => { L.envios++; if (!enviar) throw new Error('TRAMPA: intento de envío'); return enviar(...a); },
    motor: async (a, deps) => { L.motor++; L.deps = deps; return typeof motor === 'function' ? motor(a, deps) : { ok: true, accion: 'responder', texto: 'hola', decision_id: 'd1', oportunidad: { estado: 'esperando_cliente', solicitud: 'necesito el aro' }, ...motor }; } };
  return { L, correr: () => atenderCanal({ admin, conversationId: 'c1', messageId: 'm1', sel: { tenant_id: A, canal: 'tiktok' } }, F), de: (n) => L.rpc.filter((x) => x[0] === n).map((x) => x[1]) };
}
const turno = (x = {}, opc = {}) => orquestarCanal({ mensaje: { id: 'm9', texto: 'precio del aro', cuando: 1e12, tipo: 'text', tenant_id: A }, historial: [], conversacion: { id: 'c1', tenant_id: A, canal: 'tiktok' }, ahora: 1e12 + 1000, fuentes: { inventario: fuenteGrabada(G, []), metadatos: G.metadatos, tienda: G.metadatos.tienda, sistema: null, conocimiento: null }, opciones: { revisionEnvio: true }, proveedor: proveedorSimulado(), ...x }, { canal: 'tiktok', ...opc });

describe('§14: cero contacto real', () => {
  it('conversación protegida, o no se sabe si lo está: ni se lee ni se envía', async () => { for (const o of [{ protegido: true }, { errPrevio: { message: 'x' } }]) { const w = mundo(o); await w.correr(); expect([w.L.motor, w.L.envios]).toEqual([0, 0]); } });
  it('cliente bloqueado', async () => { const w = mundo({ puede: () => ({ actuar: false, motivo: 'contacto bloqueado' }) }); expect((await w.correr()).fin).toBe('frenado'); expect([w.L.motor, w.L.envios]).toEqual([0, 0]); });
  it('persona atendiendo: sugerencia, cero envíos', async () => { const w = mundo({ puede: () => ({ actuar: false, motivo: 'una persona está atendiendo esta conversación' }), motor: { accion: 'omitir', texto: null, sugerencia_interna: { texto: 's' } } }); await w.correr(); expect(w.L.envios).toBe(0); expect(w.de('luna326_oportunidad')).toHaveLength(1); });
  it('una persona contesta justo antes del envío: se calla', async () => { const w = mundo({ puede: (n) => (n === 0 ? { actuar: true, pregunta: 'aro' } : { actuar: false, motivo: 'una persona está atendiendo' }) }); expect((await w.correr()).fin).toBe('callado'); expect(w.L.envios).toBe(0); });
  it('error de OpenAI', async () => { const w = mundo({ motor: { ok: false, error: 'HTTP 500', texto: null } }); expect((await w.correr()).fin).toBe('error'); expect(w.L.envios).toBe(0); });
  it('webhook repetido o mensaje duplicado', async () => { for (const o of [{ reservado: true }, { motor: { duplicado: true, motivo: 'ya se contestó' } }]) { const w = mundo(o); expect((await w.correr()).fin).toBe('duplicado'); expect(w.L.envios).toBe(0); } });
  it('error del proveedor: un solo intento, queda como envío fallido', async () => { const w = mundo({ enviar: async () => ({ ok: false, error: 'HTTP 500' }) }); expect((await w.correr()).fin).toBe('fallida'); expect(w.L.envios).toBe(1); expect(w.de('luna326_oportunidad').at(-1).p.estado).toBe('envio_fallido'); });
  it('la trampa funciona: un envío no previsto se detecta', async () => { const w = mundo(); expect((await w.correr()).error).toMatch(/TRAMPA/); });
  it('simulación, sombra del motor y sin migración no entran al camino que envía', async () => {
    const adm = (data) => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 'c', tenant_id: A, platform: 'tiktok' } }) }) }) }), rpc: async () => ({ data, error: null }) });
    expect(await canalPropio(adm({ motor: 'nuevo', origen: 'canal', simulacion: true }), 'c')).toBe(null); expect(await canalPropio(adm(null), 'c')).toBe(null); expect((await canalPropio(adm({ motor: 'sombra', origen: 'canal' }), 'c')).motor).toBe('sombra');
    const ix = readFileSync(new URL('../supabase/functions/crm-agente/index.ts', import.meta.url), 'utf8'), i = ix.indexOf('async function sombraDeCanal'), f = ix.slice(i, ix.indexOf('\n}\n', i)); expect(f).toContain('evaluarSombra('); expect(f).not.toMatch(/enviarDelAgente\(|meta-send|atenderCanal|avisar\(/);
  });
  it('ventana vencida: Luna no contesta', async () => { const viejo = { id: 'v', quien: 'cliente', texto: 'precio del aro', cuando: 1e12, tipo: 'text' }, r = await turno({ mensaje: { ...viejo, tenant_id: A }, ahora: 1e12 + 49 * 3600e3 }); expect(r.texto).toBe(null); expect(r.accion).toBe('omitir'); });
  it('una propuesta de aprendizaje se guarda sin aprobar y no envía', async () => { const w = mundo({ motor: async (_, d) => { d.videosVistos.set('9000000003000', { propia: null, asociaciones: [] }); return { ok: true, accion: 'omitir', texto: null, motivo: 'x', oportunidad: { estado: 'esperando_identificacion', solicitud: 'solo el aro' }, propuesta_aprendizaje: [{ publicacion_id: '9000000003000', pieza: 'aro', codigos: [] }] }; } }); await w.correr();
    const p = w.de('luna326_video_proponer'); expect(p).toHaveLength(1); expect(p[0].p).toMatchObject({ canal: 'tiktok', publicacion_id: '9000000003000', pieza: 'aro', dijo: 'solo el aro' }); expect(JSON.stringify(p)).not.toMatch(/aprob|precio|exist/); expect(w.L.envios).toBe(0); expect(w.de('luna326_oportunidad')[0].p.mencionadas).toContain('aro'); });
  it('el laboratorio no tiene ruta de envío y su red rechaza cualquier otra', async () => {
    const paq = readFileSync(new URL('../supabase/functions/luna-laboratorio/paquete.mjs', import.meta.url), 'utf8'); expect(paq).not.toMatch(/meta-send-queued|graph\.facebook|zernio\.com\/api|api\.zernio|outbound_messages/);
    const r = redCerrada({ urlBase: 'https://base.local', fetchImpl: async () => { throw new Error('salió'); } }); for (const u of ['https://zernio.com/api/v1/inbox', 'https://graph.facebook.com/v20.0/x/messages', 'https://base.local/functions/v1/meta-send-queued', 'https://open.tiktokapis.com/v2/']) await expect((async () => r.fetch(u, { method: 'POST' }))()).rejects.not.toThrow('salió'); expect(r.bloqueados.length).toBe(4);
    expect(typeof CORRER_PARA_PRUEBAS).not.toBe('undefined');
  });
  it('nada de lo anterior tocó la red', () => expect(red).toEqual([]));
});
describe('límites entre canales y personas', () => {
  it('las fotos de TikTok usan su camino; WhatsApp conserva el suyo', () => { const d = depsCanal({ uno: 1 }, { admin: {}, tenant_id: A, canal: 'tiktok' }); expect(d.fotosPorTurno).toBe(3); expect(d.uno).toBe(1); const ix = readFileSync(new URL('../supabase/functions/crm-agente/index.ts', import.meta.url), 'utf8'); expect(ix).not.toMatch(/depsCanal\(/); });
  it('permisos de la bandeja', () => { const f = { abierta: true, responsable: 'otro' }; expect(permisosDe('vendedor', f, 'yo', true)).toMatchObject({ tomar: false, asignar: false, resolver: false, descartar: false }); expect(permisosDe('vendedor', { abierta: true }, 'yo', true)).toMatchObject({ tomar: true, asignar: false, resolver: false, descartar: false }); expect(permisosDe('vendedor', { abierta: true, responsable: 'yo' }, 'yo', true)).toMatchObject({ tomar: false, estado: true, resolver: true }); expect(permisosDe('supervisor', f, 'yo', true)).toMatchObject({ asignar: true, descartar: true }); for (const [p, e] of [[null, true], ['vendedor', false], ['supervisor', false], ['administrador', undefined]]) expect(Object.values(permisosDe(p, { abierta: true }, 'yo', e)).some(Boolean)).toBe(false); });
  it('video propio: solo id numérico y solo si TikTok lo devuelve como nuestro; la portada ajena no se mira', async () => {
    const pedidos = [], f = (videos) => async (u, i) => { pedidos.push([u, i.body]); return { ok: true, json: async () => ({ data: { videos }, error: { code: 'ok' } }) }; };
    expect(await crearVideoPropio({ token: 't', fetchImpl: f([]) })('9000000003000')).toBe(null); expect(await crearVideoPropio({ token: 't', fetchImpl: f([]) })('x"}')).toBe(null); expect(pedidos).toHaveLength(1);
    let miradas = 0; const d = depsVideoPropio(crearVideoPropio({ token: 't', fetchImpl: f([]) }), async () => { miradas++; return { es_pieza: true, pieza: 'aro' }; }); expect(await d.miniatura('9000000003000')).toBe(null); expect(miradas).toBe(0);
    const p = depsVideoPropio(crearVideoPropio({ token: 't', fetchImpl: f([{ id: '9000000003000', title: 'Aros 17', video_description: 'Aros 17', cover_image_url: 'https://x/c.jpg' }]) }), async () => ({ es_pieza: true, pieza: 'aro', familia: '', certeza: 'alta' })); expect(await p.metadatos('9000000003000')).toEqual({ descripcion: 'Aros 17' }); expect((await p.miniatura('9000000003000')).pieza).toBe('aro'); expect(depsVideoPropio(null)).toEqual({}); });
});
