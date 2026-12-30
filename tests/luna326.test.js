// Luna 3.2.6 — TikTok con el motor compartido. Los mismos T01–T07 (inventario grabado, proveedor SIMULADO) y las comprobaciones técnicas:
// aislamiento, piloto por canal, duplicados, fallos del proveedor, respeto a la persona y cero envíos. Sin red, sin GPT, sin base.
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { huellaCasos } from '../scripts/luna326/examen326.mjs';
import { examen } from '../scripts/luna326a/examen326a.mjs'; // 3.2.6-A: los mismos casos con la evidencia antes de redactar
import { CASOS_326 } from '../scripts/luna326/casos326.mjs';
import { orquestarCanal } from '../supabase/functions/_shared/luna326/turno.mjs';
import { motorDe, PROPUESTA_326 } from '../supabase/functions/_shared/luna326/piloto.mjs';
import { estadoEnvio, fueAtendido, ordenar } from '../supabase/functions/_shared/luna326/envios.mjs';
import { identidadDe, puedeResponder, entradaDe } from '../supabase/functions/_shared/luna326/canales.mjs';
import { idDeVideo, urlCanonica, resolverVideo, propuestaPublicacion } from '../supabase/functions/_shared/luna326/videos.mjs';
import { leerMensaje, clasificarConversacion } from '../supabase/functions/_shared/luna326/pendientes.mjs';
import { filaDe } from '../supabase/functions/_shared/luna326/bandeja.mjs';
import { atenderCanal, canalPropio } from '../supabase/functions/_shared/luna326/runtime.mjs';
import { proveedorSimulado } from '../supabase/functions/_shared/luna2922/proveedores.mjs';
import { analizarMensaje } from '../supabase/functions/_shared/luna29/motor.mjs';
import { prepararMetadatos } from '../supabase/functions/_shared/luna29/moto.mjs';

const A = '00000000-0000-0000-0000-000000000001', B = '00000000-0000-0000-0000-000000000002';
const grabado = JSON.parse(readFileSync(new URL('../docs/evidencias/luna326a/inventario-grabado.json', import.meta.url), 'utf8'));
let R;
beforeAll(async () => { R = await examen(grabado); }, 60000);

describe('T01–T07 (historial real anonimizado, proveedor simulado)', () => {
  it('los casos están congelados', () => expect(huellaCasos()).toBe(JSON.parse(readFileSync(new URL('../scripts/luna326/casos326.huella.json', import.meta.url), 'utf8')).sha256));
  it('el inventario grabado alcanza: no se consultó nada que no esté', () => expect(R.faltan).toEqual([]));
  for (const id of Object.keys(CASOS_326)) it(`${id} ${CASOS_326[id].titulo}`, () => {
    const c = R.casos.find((x) => x.id === id);
    expect(c.criterios.filter((x) => !x.ok).map((x) => x.criterio)).toEqual([]); expect(c.errores_comerciales).toEqual([]);
    expect(c.turnos.every((t) => !t.enviado)).toBe(true);
  });
});

describe('piloto por canal', () => {
  const config = { tenant_id: A, motor: 'controlado', porcentaje: 50, canales: ['whatsapp'] };
  it('WhatsApp al 50 % igual con y sin la fila de TikTok', () => { for (let b = 0; b < 100; b++) expect(motorDe({ tenant_id: A, canal: 'whatsapp', bucket: b, config, canales: PROPUESTA_326.map((x) => ({ ...x, tenant_id: A })) })).toEqual(motorDe({ tenant_id: A, canal: 'whatsapp', bucket: b, config })); });
  it('TikTok queda en simulación; Instagram y Messenger siguen igual', () => { const canales = PROPUESTA_326.map((x) => ({ ...x, tenant_id: A })); expect(motorDe({ tenant_id: A, canal: 'tiktok', bucket: 0, config, canales })).toMatchObject({ motor: 'anterior', simulacion: true }); for (const canal of ['instagram', 'facebook']) expect(motorDe({ tenant_id: A, canal, bucket: 0, config, canales }).motor).toBe('anterior'); });
  it('las palabras nuevas no entran al motor sin canal', () => {
    const meta = prepararMetadatos({ marcas: ['X1000'], modelos: ['CG200'] });
    expect(analizarMensaje('necesito la leva de CG200', { meta }).pedido.items.some((x) => x.k === 'leva')).toBe(false);
  });
});

describe('aislamiento', () => {
  const entrada = (x = {}) => ({ mensaje: { id: 'm1', texto: 'precio del aro', cuando: 1e12, tipo: 'text', tenant_id: A }, historial: [], conversacion: { id: 'c1', tenant_id: A, canal: 'tiktok' }, estado: null, ahora: 1e12, fuentes: { inventario: {}, metadatos: {} }, proveedor: proveedorSimulado(), ...x });
  it('mensaje de otra empresa u otro canal: no se procesa', async () => {
    for (const r of [await orquestarCanal(entrada({ mensaje: { id: 'm1', texto: 'x', cuando: 1e12, tenant_id: B } }), { canal: 'tiktok' }), await orquestarCanal(entrada({ conversacion: { id: 'c1', tenant_id: A, canal: 'whatsapp' } }), { canal: 'tiktok' })]) expect(r).toMatchObject({ accion: 'omitir', bloqueo: 'seguridad', texto: null });
  });
  it('Instagram y Messenger no tienen adaptador', async () => { for (const canal of ['instagram', 'facebook']) await expect(orquestarCanal(entrada({ conversacion: { id: 'c', tenant_id: A, canal } }), { canal })).rejects.toThrow(/sin adaptador/); });
  it('un id de TikTok no es teléfono y el mismo nombre no une clientes', () => {
    const t = identidadDe({ tenant_id: A, platform: 'tiktok', id: 'c1', external_user_id: '8095551234', customer_name: 'Ana', telefono: '8095551234' }), w = identidadDe({ tenant_id: A, platform: 'whatsapp', id: 'c1', customer_name: 'Ana', telefono: '8095551234' });
    expect(t.telefono).toBe(null); expect(t.clave).not.toBe(w.clave); expect(t.cliente_id).toBe(null);
  });
  it('la asociación de otra empresa, otro canal, sin aprobar o vencida no identifica el video', async () => {
    const de = (x) => resolverVideo({ id: '9000000000001', tenant_id: A, canal: 'tiktok', ahora: 1e12 }, { asociaciones: async () => [{ tenant_id: A, canal: 'tiktok', estado: 'aprobada', codigo: 'X', ...x }] });
    expect((await de({})).estado).toBe('identificado');
    for (const x of [{ tenant_id: B }, { canal: 'instagram' }, { estado: 'propuesta' }, { revisar_en: '2001-01-01' }]) expect((await de(x)).estado).toBe('sin_identificar');
  });
});

describe('videos', () => {
  it('saca el id y bota los parámetros del enlace', () => { const id = '9000000000001'; expect(idDeVideo(`https://www.tiktok.com/player/v1/${id}?token=privado`)).toBe(id); expect(urlCanonica(id)).not.toMatch(/token/); expect(idDeVideo('https://otro.com/player/v1/' + id)).toBe(null); });
  it('la descripción orienta pero no confirma el producto', async () => { const r = await resolverVideo({ id: '9000000000001', tenant_id: A }, { metadatos: async () => ({ descripcion: 'aros de colores' }), analizar: () => ({ piezas: [{ k: 'aro', nombre: 'Aro' }], moto: null }) }); expect(r).toMatchObject({ estado: 'orientativo', pieza: 'Aro', productos: [] }); });
  it('la propuesta va sin aprobar, sin precio ni existencia', () => { const p = propuestaPublicacion({ video: { id: '9', estado: 'sin_identificar' }, tenant_id: A, pieza: 'Aro' }); expect(p.estado).toBe('propuesta'); expect(JSON.stringify(p)).not.toMatch(/precio|existencia/); });
});

describe('pendientes: lo corto se lee contra lo anterior', () => {
  const m = (quien, texto, x = {}) => ({ quien, texto, tipo: 'text', cuando: x.cuando ?? 1, id: texto, ...x });
  const pidio = [m('cliente', 'precio del amortiguador de la platina 125'), m('luna', '¿Quieres que te lo verifique?')], contestado = [pidio[0], m('luna', 'Está a RD$500.')];
  it('cierres no abren', () => { for (const t of ['Gracias', 'Ok', '👍', 'Está bien', 'Te escribo luego']) expect(leerMensaje(m('cliente', t), contestado).abre, t).toBe(false); });
  it('continuaciones sí', () => { for (const t of ['Sí, por favor', 'Está disponible', '¿Cuánto cuesta?', '¿Y para el mío?', '2026', '¿Lo conseguiste?', '¿Dónde puedo conseguirla?']) expect(leerMensaje(m('cliente', t), pidio).abre, t).toBe(true); expect(leerMensaje(m('cliente', '📎 Imagen', { tipo: 'image' }), pidio).abre).toBe(true); });
  it('una respuesta fallida no cuenta como atención', () => {
    const h = [m('cliente', 'precio del aro', { cuando: 1000 }), m('luna', 'RD$500', { cuando: 2000, envio: { estado: 'fallida' } })];
    expect(clasificarConversacion(h, { ahora: 3000 })).toMatchObject({ estado: 'envio_fallido', abierta: true });
  });
  it('la bandeja lo muestra igual', () => {
    const t = (n) => new Date(1e12 + n * 60000).toISOString(), f = filaDe({ ahora: 1e12 + 36e5, conv: { id: 'c', platform: 'tiktok' }, mensajes: [{ id: '1', sender_type: 'user', message_type: 'text', message_text: 'precio del aro', status: 'received', created_at: t(0) }, { id: '2', sender_type: 'agent', message_type: 'text', message_text: 'RD$500', status: 'failed', raw_data: { autor: 'agente', dispatch_error: 'zernio_tiktok' }, created_at: t(1) }] });
    expect(f).toMatchObject({ estado: 'envio_fallido', abierta: true, sin_respuesta: true, producto: 'aro' });
  });
});

describe('envíos', () => {
  it('aceptada ≠ entregada; la duda nunca se reenvía sola', () => {
    expect(estadoEnvio({ fila: { status: 'sent', external_message_id: 'x' } }).estado).toBe('aceptada');
    const d = estadoEnvio({ fila: { status: 'failed' }, error: 'network timeout' }); expect(d.estado).toBe('desconocida'); expect(fueAtendido(d)).toBe(false); expect(d.reintento).toMatch(/nunca/);
    expect(estadoEnvio({ fila: { status: 'failed' }, error: 'HTTP 429' }).reintento).toMatch(/MISMA llave/); expect(estadoEnvio({ simulacion: true }).estado).toBe('propuesta');
  });
  it('repetidos y fuera de orden', () => expect(ordenar([{ id: 'b', cuando: 2 }, { id: 'a', cuando: 1 }, { id: 'b', cuando: 2 }]).map((x) => x.id)).toEqual(['a', 'b']));
  it('ventana de 48 h y 10 mensajes', () => {
    const c = [{ quien: 'cliente', cuando: 0 }], H = 36e5; expect(puedeResponder({ canal: 'tiktok', historial: c, ahora: 47 * H }).ok).toBe(true); expect(puedeResponder({ canal: 'tiktok', historial: c, ahora: 49 * H }).ok).toBe(false);
    expect(puedeResponder({ canal: 'tiktok', historial: [...c, ...Array.from({ length: 10 }, (_, i) => ({ quien: 'luna', cuando: i + 1 }))], ahora: H }).ok).toBe(false); expect(puedeResponder({ canal: 'tiktok', historial: [], ahora: 1 }).ok).toBe(false);
  });
  it('la etiqueta del adjunto no es texto del cliente', () => expect(entradaDe({ texto: '📎 Video compartido', tipo: 'unknown', media_url: 'https://www.tiktok.com/player/v1/9000000000001' })).toMatchObject({ clase: 'video', texto_cliente: '' }));
});

// ── crm-agente por dentro: base y proveedor FALSOS en memoria ──
function mundo({ motivo = null, protegido = false, envio = { ok: true, message_id: 'x1' }, motor = {}, reservado = false } = {}) {
  const L = { rpc: [], envios: [], avisos: [], acciones: [], motor: 0 };
  const admin = {
    rpc: async (n, p) => { L.rpc.push([n, p]); return { data: n === 'luna_contexto_previo' ? { existe: true, protegido } : n === 'luna_prod_motor_para' ? { motor: 'nuevo', origen: 'canal' } : n === 'luna326_oportunidad' ? 'op1' : {}, error: null }; },
    from: () => ({ insert: (f) => ({ select: () => ({ single: async () => (reservado ? { data: null, error: { code: '23505' } } : (L.acciones.push(f), { data: { id: 'a1' }, error: null })) }) }), update: (f) => ({ eq: () => ({ select: async () => (L.acciones.push(f), { data: [{ id: 'a1' }], error: null }) }) }) }),
  };
  const F = { base: {}, esperar: async () => {}, revisar: async () => ({ ok: true }), puede: async () => (motivo ? { actuar: false, motivo } : { actuar: true, tenant_id: A, platform: 'tiktok', pregunta: 'precio del aro' }),
    motor: async (_, deps) => { L.motor++; L.deps = deps; return { ok: true, accion: 'responder', texto: 'hola', decision_id: 'd1', oportunidad: { estado: 'esperando_cliente', solicitud: 'aro' }, ...motor }; },
    enviar: async (...a) => { L.envios.push(a); return envio; }, avisar: async (...a) => { L.avisos.push(a); return true; } };
  return { L, correr: () => atenderCanal({ admin, conversationId: 'c1', messageId: 'm1', sel: { tenant_id: A, canal: 'tiktok' } }, F), op: () => L.rpc.filter((x) => x[0] === 'luna326_oportunidad').map((x) => x[1].p) };
}
describe('recorrido dentro de crm-agente (todo simulado)', () => {
  it('camino normal: un envío y la oportunidad registrada', async () => { const w = mundo(); expect((await w.correr()).fin).toBe('responder'); expect(w.L.envios.length).toBe(1); expect(w.op().length).toBe(1); expect(w.L.deps.version).toBe('luna-3.2.6-A'); });
  it('contacto protegido: ni se lee', async () => { const w = mundo({ protegido: true }); expect((await w.correr()).fin).toBe('protegido'); expect(w.L.motor + w.L.envios.length + w.L.acciones.length).toBe(0); });
  it('persona atendiendo: cero envíos, sugerencia y oportunidad', async () => { const w = mundo({ motivo: 'una persona está atendiendo esta conversación', motor: { accion: 'omitir', texto: null, sugerencia_interna: { texto: 'sug' }, oportunidad: { estado: 'esperando_vendedor' } } }); expect((await w.correr()).fin).toBe('omitido'); expect(w.L.envios.length).toBe(0); expect(w.op()[0].estado).toBe('esperando_vendedor'); });
  it('webhook repetido: no contesta dos veces', async () => { const w = mundo({ reservado: true }); expect((await w.correr()).fin).toBe('duplicado'); expect(w.L.motor + w.L.envios.length).toBe(0); });
  it('el proveedor falla: queda como fallo de envío, con aviso y sin reintento', async () => { const w = mundo({ envio: { ok: false, message_id: 'x1', error: 'HTTP 400' } }); expect((await w.correr()).fin).toBe('fallida'); expect(w.L.envios.length).toBe(1); expect(w.op()[0].estado).toBe('envio_fallido'); expect(w.L.avisos.length).toBe(1); expect(w.L.rpc.find((x) => x[0] === 'luna_prod_marcar_envio')[1].p_enviado).toBe(false); });
  it('no se sabe si llegó: tampoco se reenvía', async () => { const w = mundo({ envio: { ok: false, error: 'fetch failed: timeout' } }); expect((await w.correr()).fin).toBe('desconocida'); expect(w.L.envios.length).toBe(1); });
  it('el motor falla: la solicitud no se pierde', async () => { const w = mundo({ motor: { ok: false, error: 'GPT caído', texto: null } }); expect((await w.correr()).fin).toBe('error'); expect(w.L.envios.length).toBe(0); expect(w.op()[0].estado).toBe('esperando_vendedor'); });
  it('sin la migración, en simulación o en otro canal: camino de siempre', async () => {
    const admin = (platform, data, error = null) => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 'c', tenant_id: A, platform } }) }) }) }), rpc: async () => ({ data, error }) });
    for (const a of [admin('tiktok', { motor: 'anterior' }), admin('tiktok', { motor: 'anterior', origen: 'canal', simulacion: true }), admin('tiktok', null, { message: 'x' }), admin('whatsapp', { motor: 'nuevo' }), admin('instagram', { motor: 'nuevo', origen: 'canal' })]) expect(await canalPropio(a, 'c')).toBe(null);
    expect((await canalPropio(admin('tiktok', { motor: 'nuevo', origen: 'canal' }), 'c')).motor).toBe('nuevo');
  });
});
