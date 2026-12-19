// Luna 2.9.2.3-C — laboratorio privado en Supabase: pruebas rápidas (sin base, sin red, sin pago).
// Las de PostgreSQL real y la función completa: scripts/luna2923c/probar-base.mjs y probar-funcion.mjs.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { redCerrada, transporteNube, crearLaboratorio, UNIDADES } from '../supabase/functions/luna-laboratorio/fuente/laboratorio.mjs';
import { MemoriaComercial } from '../supabase/functions/_shared/luna2922/compromisos.mjs';
import { construirMensajes2923 } from '../supabase/functions/_shared/luna2923/prompt.mjs';
import { conBorradorDelCaso, TODAS, PILOTO } from '../scripts/luna2923/criterios.mjs';
import { datosDeEnvio, datosCorregidos, datosPedidos, datosFaltantes } from '../supabase/functions/_shared/luna2922/datosEnvio.mjs';
import { UNIDADES_LAB } from '../src/lib/lunaLabUnidades.js';
import { limpia } from '../scripts/luna2923c/evidencia.mjs';

const peticion = { model: 'gpt-6-luna', messages: [{ role: 'user', content: 'hola' }], max_completion_tokens: 100, response_format: { json_schema: { name: 'redaccion' } } };
const trabajo = { examen: 'e', trabajador: 't' };
/** Transporte con una base de mentira: guarda cada cierre y responde lo que se le diga. */
function armar({ reservas = [{ estado: 'reservada', id: 'r1' }], openai, cobrada = true }) {
  const cierres = []; let i = 0;
  const rpc = async (n, p) => (n === 'luna_lab_reservar' ? reservas[Math.min(i++, reservas.length - 1)] : (cierres.push([p.p_resultado, p.p]), cobrada));
  return { cierres, t: transporteNube({ rpc, red: { fetch: openai }, leerClave: () => 'x', trabajo, limiteMs: Date.now() + 60000 }) };
}
const buena = (extra = {}) => new Response(JSON.stringify({ model: 'gpt-6-luna', choices: [{ message: { content: '{"a":1}' } }], usage: { prompt_tokens: 10, completion_tokens: 5 }, ...extra }));

describe('transporte de la nube', () => {
  it('reserva, llama y cobra con el consumo informado', async () => {
    const { t, cierres } = armar({ openai: async () => buena() });
    const r = await t(peticion);
    expect(r.modelo).toBe('gpt-6-luna');
    expect(cierres.map((c) => c[0])).toEqual(['cobrada']);
    expect(cierres[0][1].costo).toBeGreaterThan(0);
  });
  it('lo guardado no vuelve a salir a la red', async () => {
    const { t } = armar({ reservas: [{ estado: 'guardada', respuesta: '{"a":1}', modelo: 'gpt-6-luna', usage: {} }], openai: () => { throw new Error('no debía llamar'); } });
    expect((await t(peticion)).reutilizada).toBe(true);
  });
  it.each([['detenido', 'pausa'], ['agotado', 'presupuesto']])('%s: no llama al proveedor', async (estado, marca) => {
    let n = 0;
    const { t } = armar({ reservas: [{ estado, gastado: 2, limite: 2 }], openai: async () => { n++; return buena(); } });
    await expect(t(peticion)).rejects.toMatchObject({ fatal: true, [marca]: true });
    expect(n).toBe(0);
  });
  it('si el cobro no queda registrado, se detiene', async () => {
    const { t } = armar({ openai: async () => buena(), cobrada: false });
    await expect(t(peticion)).rejects.toMatchObject({ fatal: true });
  });
  it('otro modelo en la petición o en la respuesta: se detiene', async () => {
    await expect(armar({ openai: async () => buena() }).t({ ...peticion, model: 'gpt-4o' })).rejects.toThrow(/modelo/);
    await expect(armar({ openai: async () => buena({ model: 'gpt-4o' }) }).t(peticion)).rejects.toThrow(/otro modelo/);
  });
  it('el error de credencial no se muestra ni se cobra', async () => {
    const { t, cierres } = armar({ openai: async () => new Response(JSON.stringify({ error: { code: 'invalid_api_key', message: 'sk-proj-secreta' } }), { status: 401 }) });
    await expect(t(peticion)).rejects.toThrow(/^(?!.*sk-).*401/);
    expect(cierres[0][0]).toBe('liberada');
  });
});

describe('aislamiento', () => {
  it('la red solo permite OpenAI (chat) y las funciones luna_lab_*', async () => {
    const r = redCerrada({ urlBase: 'https://p.supabase.co', fetchImpl: async () => new Response('{}') });
    await expect(r.fetch('https://p.supabase.co/rest/v1/rpc/luna_lab_tomar', { method: 'POST' })).resolves.toBeTruthy();
    for (const u of ['https://p.supabase.co/rest/v1/facturas', 'https://p.supabase.co/functions/v1/whatsapp-envio', 'https://graph.facebook.com/x', 'https://api.openai.com/v1/files']) await expect(r.fetch(u, { method: 'POST' })).rejects.toThrow(/bloqueada/);
    expect(r.bloqueados).toHaveLength(4);
  });
  it('sin boleto ni sesión: 401 sin tocar la red', async () => {
    const f = crearLaboratorio({ urlBase: 'https://p.supabase.co', llaveServicio: 's', llaveAnon: 'a', leerClave: () => 'k', huella: '0'.repeat(64), fetchImpl: () => { throw new Error('red'); } });
    for (const b of [{}, { accion: 'conversar', texto: 'x' }, { boleto: 'x' }]) expect((await f(new Request('http://x', { method: 'POST', body: JSON.stringify(b) }))).status).toBe(401);
  });
  it('el índice desplegado no imprime ni devuelve secretos y el paquete no trae el lector local', () => {
    const idx = readFileSync('supabase/functions/luna-laboratorio/index.ts', 'utf8');
    expect(idx).not.toMatch(/console\./);
    expect(readFileSync('supabase/functions/luna-laboratorio/paquete.mjs', 'utf8')).not.toMatch(/SUPABASE_ACCESS_TOKEN|secretoLocal/);
  });
  it('el SQL del laboratorio no escribe en tablas comerciales', () => {
    const sql = readFileSync('sql/luna_lab_2923c.sql', 'utf8').replace(/--.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    const destinos = [...sql.matchAll(/\b(?:insert into|update|delete from|alter table|truncate|drop table)\s+(?!set\b|%|as\b)([a-z_.%]+)/gi)].map((m) => m[1]);
    expect(destinos.length).toBeGreaterThan(10);
    expect(destinos.filter((d) => !d.startsWith('luna_lab.'))).toEqual([]);
  });
  it('la evidencia con forma de clave o teléfono real no se guarda', () => {
    expect(limpia('sk-proj-abcdefghijklmnopqrst')).toBe(false);
    expect(limpia('llámame al 829-441-2233')).toBe(false);
    expect(limpia('809-555-0100')).toBe(true);
  });
});

describe('examen', () => {
  it('100 conversaciones y el piloto congelado', () => { expect(UNIDADES.examen100).toHaveLength(100); expect(UNIDADES.piloto).toEqual(PILOTO); });
  it('la pantalla pide exactamente las unidades de la función', () => { expect(UNIDADES_LAB).toEqual(UNIDADES); });
  it('la pantalla no entra a la web salvo que se compile a propósito', () => { expect(readFileSync('src/pages/CrmAgentePage.jsx', 'utf8')).toMatch(/MODE === 'laboratorio' \? React\.lazy/); });
  it('la 99 usa el borrador inseguro del caso solo la primera vez; regenerar es del modelo', async () => {
    const c = TODAS.find((x) => x.c.id === '99').c;
    const p = conBorradorDelCaso(c, { redactar: async () => ({ respuesta: 'modelo' }) });
    const ficha = { mensaje_actual: { texto: 'Para lo del envío' } };
    expect((await p.redactar(ficha, {}, [])).respuesta).toMatch(/Ya enviamos/);
    expect((await p.redactar(ficha, {}, [], [{}])).respuesta).toBe('modelo');
    expect(p.inyectados).toBe(1);
  });
  it('el id de un compromiso no depende del proceso ni se repite entre conversaciones', () => {
    const crear = (conv) => { const m = new MemoriaComercial({ tenant_id: 't', conversation_id: conv }); m.procesar({ id: 'm1', quien: 'vendedor', texto: 'Mañana a las 9 sale tu pedido', cuando: Date.parse('2026-12-18T17:00:00-04:00'), tipo: 'text' }); return m.compromisos[0]?.id; };
    expect(crear('a')).toMatch(/^cmp-/);
    expect(crear('a')).toBe(crear('a'));
    expect(crear('a')).not.toBe(crear('b'));
  });
  it('la evidencia viaja entera (JSON válido) y la ficha no se repite', () => {
    const abiertos = Array.from({ length: 4 }, (_, i) => ({ id: 'c' + i, descripcion: 'Despacho / envío del pedido', estado: 'pendiente', condicion: null, nota: 'x'.repeat(150) }));
    const u = construirMensajes2923({ fase: 'redactar', ficha: { mensaje_actual: { texto: 'x' } }, evidencias: [{ id: 'ev-1', herramienta: 'consultar_compromisos', estado: 'ok', datos: { abiertos } }, { id: 'ev-2', herramienta: 'consultar_contexto_conversacion', estado: 'ok', datos: { estado: 'ok', ficha: { a: 1 } } }] })[1].content;
    const linea = u.match(/^ev-1 .* → (.*)$/m)[1];
    expect(JSON.parse(linea).abiertos).toHaveLength(4);
    expect(linea).not.toContain('null');
    expect(u).toContain('la misma FICHA COMERCIAL de arriba');
  });
});

describe('datos de envío (hallazgos de la revisión)', () => {
  it.each([
    ['Soy de Santiago', 'ciudad'], ['ya le aviso', ''], ['llego rapido', ''], ['me avisa cualquier cosa', ''], ['guardalodo blanco', ''], ['la moto tiene 5000 km', ''], ['soy mecanico', ''], ['nombre de la pieza', ''],
    ['Juan de los Santos, Higuey', 'ciudad,nombre'], ['Angel Blanco', 'nombre'], ['Yeuris Montilla', 'nombre'], ['Maria Altagracia de la Cruz', 'nombre'], ['Santiago Perez 8095550100', 'nombre,telefono'],
    ['Mandamelo a mi casa, me llamo Juan, 8095550100', 'nombre,telefono'], ['C/ Duarte #5, Moca', 'ciudad,direccion'], ['Juan Perez calle Duarte 5', 'direccion,nombre'], ['8095550100 caye primera 10 santiago juan perez', 'ciudad,direccion,nombre,telefono'],
  ])('«%s» → %s', (t, espera) => { expect([...datosDeEnvio(t)].sort().join()).toBe(espera); });
  it('la cédula pedida y no dada falta; una dirección nueva corrige aunque no diga «corrijo»', () => {
    expect(datosFaltantes(datosPedidos('Envíeme su nombre, cédula y dirección'), datosDeEnvio('Juan Perez, calle Duarte 5'))).toEqual(['cedula']);
    expect(datosCorregidos('Mi nueva dirección es calle Segunda 20')).toEqual(['direccion']);
    expect(datosCorregidos('¿La calle Duarte queda lejos?')).toEqual([]);
  });
  it('lo pedido en dos mensajes cuenta junto', () => {
    const m = new MemoriaComercial({ tenant_id: 't', conversation_id: 'c' }); const h = Date.parse('2026-12-18T17:00:00-04:00');
    ['Envíeme su nombre completo', 'A que ciudad se lo mando?'].forEach((texto, i) => m.procesar({ id: 'v' + i, quien: 'vendedor', texto, cuando: h + i, tipo: 'text' }));
    m.procesar({ id: 'c1', quien: 'cliente', texto: 'Higuey', cuando: h + 9, tipo: 'text' });
    expect(m.hechos.some((x) => x.tipo === 'datos_envio_entregados')).toBe(false);
    expect(m.hechos.filter((x) => x.tipo === 'datos_envio_parciales').at(-1).faltan).toEqual(['nombre']);
  });
});
