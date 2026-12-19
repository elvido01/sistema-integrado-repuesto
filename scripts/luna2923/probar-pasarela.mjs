// Luna 2.9.2.3-B — prueba de la pasarela SIN red y SIN costo: el código que se desplegaría, con un OpenAI falso.
//   node scripts/luna2923/probar-pasarela.mjs
// El motor, la memoria, las herramientas y el supervisor son los del examen; solo cambia el último salto.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { crearPasarela, validarPeticion, LIMITES } from '../../supabase/functions/luna-laboratorio/pasarela.mjs';
import { PERMISO } from '../../supabase/functions/luna-laboratorio/permiso.mjs';
import { guardiaRed, permitidosPasarela } from '../../supabase/functions/_shared/luna2923/aislamiento.mjs';
import { crearTransporte, Presupuesto } from '../../supabase/functions/_shared/luna2923/transporte.mjs';
import { proveedorGPT6LunaReal, transporteSinConexion } from '../../supabase/functions/_shared/luna2923/proveedor.mjs';
import { proveedorSimulado } from '../../supabase/functions/_shared/luna2922/proveedores.mjs';
import { CONVERSACIONES as C01_50 } from '../luna2921/examen50/conversaciones.mjs';
import { CONVERSACIONES_51_100 } from '../luna2922/examen100/conversaciones51a100.mjs';
import { correrConversacion } from '../luna2922/examen100.mjs';
import { RAIZ, CONFIG, fetchPasarela, guardar, chequeo, informar } from './comun.mjs';

const HOST = 'zdvxowpuklbypweyqqki.supabase.co', BASE = `https://${HOST}/functions/v1/luna-laboratorio`;
const LLAVE = 'a'.repeat(64), CLAVE = 'sk-proj-FALSA0000000000000000000000';
const permiso = { huella: createHash('sha256').update(LLAVE).digest('hex'), vence: '2030-01-01T00:00:00Z' };
const pet = (x = {}) => ({ model: 'gpt-6-luna', messages: [{ role: 'user', content: 'hola' }], reasoning_effort: 'none', max_completion_tokens: 16, ...x });
const pedir = (h, { cuerpo = pet(), llave = LLAVE, ruta = '/chat/completions', method = 'POST' } = {}) =>
  h(new Request(BASE + ruta, { method, headers: { 'x-luna-lab-llave': llave }, ...(method === 'GET' ? {} : { body: typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo) }) }));

export async function probarPasarela() {
  const C = [], salidas = [];
  const falla = { status: 200 };
  const simulado = transporteSinConexion(proveedorSimulado());
  const openai = async (url, init) => {
    salidas.push({ url, aut: init.headers.Authorization });
    if (falla.red) throw new Error('red');
    if (falla.status !== 200) return new Response(JSON.stringify({ error: { message: `Incorrect API key provided: ${CLAVE}` } }), { status: falla.status, headers: { 'retry-after': '1' } });
    if (init.method === 'GET') return Response.json({ id: 'gpt-6-luna', owned_by: 'openai' });
    const p = JSON.parse(init.body);
    const contenido = p.response_format ? (await simulado(p)).json.choices : [{ message: { content: 'listo' }, finish_reason: 'stop' }];
    return Response.json({ id: 'chatcmpl-falso', model: p.model, choices: contenido, usage: { prompt_tokens: 100, completion_tokens: 10 } }, { headers: { 'x-request-id': 'r1' } });
  };
  const h = crearPasarela({ permiso, leerClave: () => CLAVE, fetchImpl: openai });
  // 1. Cerrada por defecto y solo con la llave temporal.
  C.push(chequeo('el permiso guardado en el repositorio está CERRADO o es solo una huella con vencimiento', PERMISO.huella === '' || (/^[0-9a-f]{64}$/.test(PERMISO.huella) && !!Date.parse(PERMISO.vence))));
  for (const [n, p] of [['sin permiso configurado', { huella: '', vence: '' }], ['permiso vencido', { ...permiso, vence: '2020-01-01T00:00:00Z' }], ['vencimiento inválido', { ...permiso, vence: '' }]])
    C.push(chequeo(`rechaza: ${n}`, (await pedir(crearPasarela({ permiso: p, leerClave: () => CLAVE, fetchImpl: openai }))).status === 403));
  for (const [n, llave] of [['sin llave', ''], ['llave equivocada', 'b'.repeat(64)], ['la propia huella como llave', permiso.huella]]) C.push(chequeo(`rechaza: ${n}`, (await pedir(h, { llave })).status === 403));
  // 2. Solo las peticiones del examen.
  const MALAS = [['otro modelo', pet({ model: 'gpt-4o' })], ['herramientas del proveedor', pet({ tools: [] })], ['transmisión', pet({ stream: true })], ['varias respuestas', pet({ n: 5 })], ['salida por encima del tope', pet({ max_completion_tokens: 901 })],
    ['sin tope de salida', pet({ max_completion_tokens: undefined })], ['imágenes', pet({ messages: [{ role: 'user', content: [{ type: 'image_url' }] }] })], ['demasiado grande', pet({ messages: [{ role: 'user', content: 'x'.repeat(LIMITES.caracteres) }] })],
    ['otro esquema', pet({ response_format: { type: 'json_schema', json_schema: { name: 'otro' } } })], ['razonamiento activado', pet({ reasoning_effort: 'high' })], ['JSON roto', '{']];
  for (const [n, cuerpo] of MALAS) C.push(chequeo(`rechaza: ${n}`, (await pedir(h, { cuerpo })).status === 400));
  for (const ruta of ['/files', '/responses', '/chat/completions/../files', '/models/gpt-4o']) C.push(chequeo(`rechaza la ruta ${ruta}`, (await pedir(h, { ruta })).status === 404));
  C.push(chequeo('ningún rechazo llegó a OpenAI', salidas.length === 0));
  // 3. La clave no sale nunca.
  const limpio = async (r) => !/sk-/.test((await r.clone().text()) + JSON.stringify([...r.headers]));
  const bien = await pedir(h);
  C.push(chequeo('petición válida: devuelve modelo, consumo e id reales', bien.status === 200 && (await bien.clone().json()).usage.prompt_tokens === 100 && bien.headers.get('x-request-id') === 'r1'));
  C.push(chequeo('la respuesta no contiene la clave', await limpio(bien)));
  C.push(chequeo('sin CORS (no se puede usar desde una página)', !bien.headers.get('access-control-allow-origin')));
  for (const s of [401, 403, 429, 500]) { falla.status = s; const r = await pedir(h); C.push(chequeo(`error ${s} de OpenAI: conserva el código y no filtra la clave`, r.status === s && await limpio(r))); }
  falla.status = 200;
  C.push(chequeo('consulta del modelo', (await (await pedir(h, { ruta: '/models/gpt-6-luna', method: 'GET' })).json()).id === 'gpt-6-luna'));
  C.push(chequeo('solo llama a api.openai.com', salidas.every((s) => s.url.startsWith('https://api.openai.com/v1/'))));
  // 4. Lado local: guardia de red y cobro conservador de lo incierto.
  const g = guardiaRed({ permitidos: permitidosPasarela(HOST), fetchOriginal: (u, i) => h(new Request(u, i)), instalar: false });
  for (const [n, u, m] of [['OpenAI directo', 'https://api.openai.com/v1/chat/completions', 'POST'], ['crm-agente', `https://${HOST}/functions/v1/crm-agente`, 'POST'], ['hermes-sugerir', `https://${HOST}/functions/v1/hermes-sugerir`, 'POST'],
    ['meta-send-queued', `https://${HOST}/functions/v1/meta-send-queued`, 'POST'], ['API REST de la base', `https://${HOST}/rest/v1/productos`, 'GET'], ['WhatsApp', 'https://graph.facebook.com/v21.0/1/messages', 'POST']]) {
    let b = false; try { await g.fetch(u, { method: m }); } catch { b = true; } C.push(chequeo(`con la pasarela, el laboratorio bloquea: ${n}`, b));
  }
  falla.red = true;
  const pr = new Presupuesto({ limiteUSD: 2 });
  await crearTransporte({ apiKey: 'anon', base: BASE, presupuesto: pr, fetchImpl: fetchPasarela(g.fetch, LLAVE), reintentos: 0 })(pet()).catch(() => {});
  falla.red = false;
  C.push(chequeo('final incierto: se carga al presupuesto por el máximo', pr.gastado > 0 && pr.llamadas === 1));
  const p3 = new Presupuesto({ limiteUSD: 2 });
  await crearTransporte({ apiKey: 'anon', base: BASE, presupuesto: p3, fetchImpl: fetchPasarela(async () => new Response('', { status: 546 }), LLAVE), reintentos: 0 })(pet()).catch(() => {});
  C.push(chequeo('corte de Supabase (546) sin respuesta: también se carga', p3.gastado > 0));
  // 5. Las 100 conversaciones completas por la pasarela (motor nuevo entero; OpenAI falso).
  const antes = salidas.length; let mayor = 0, noValidas = 0;
  const presupuesto = new Presupuesto({ limiteUSD: 2 });
  const t = crearTransporte({ apiKey: 'anon', base: BASE, presupuesto, maxSalida: CONFIG.max_salida, fetchImpl: fetchPasarela(async (u, i) => { mayor = Math.max(mayor, i.body.length); if (validarPeticion(JSON.parse(i.body))) noValidas++; return g.fetch(u, i); }, LLAVE) });
  const todas = [...C01_50.map((c) => ({ c, nueva: false })), ...CONVERSACIONES_51_100.map((c) => ({ c, nueva: true }))];
  const errores = []; let hechas = 0;
  for (const x of todas) {
    const prov = proveedorGPT6LunaReal({ autorizacion: true, transporte: t, empresa: { nombre: 'Repuestos (empresa de prueba)' }, maxSalida: CONFIG.max_salida });
    await correrConversacion(x.c, 'D', x.nueva, { proveedor: () => prov }).then(() => hechas++).catch((e) => errores.push(`${x.c.id}: ${e.message}`));
    if (prov.errorFatal) errores.push(`${x.c.id}: ${prov.errorFatal}`);
  }
  C.push(chequeo('las 100 conversaciones recorren la pasarela sin errores', hechas === 100 && !errores.length, errores[0] || `${salidas.length - antes} llamadas (respuestas falsas)`));
  C.push(chequeo('ninguna petición del examen es rechazada por la validación', noValidas === 0, `la mayor: ${mayor} de ${LIMITES.caracteres} caracteres`));
  // 6. Revisión estática de lo que se desplegaría.
  const codigo = ['index.ts', 'pasarela.mjs', 'permiso.mjs'].map((f) => readFileSync(join(RAIZ, 'supabase/functions/luna-laboratorio', f), 'utf8')).join('\n').replace(/\/\/.*$/gm, '');
  C.push(chequeo('la función no usa la base, ni la llave de servicio, ni escribe registros', !/createClient|SERVICE_ROLE|supabase-js|\.from\(|\.rpc\(|console\./.test(codigo)));
  C.push(chequeo('el único secreto que lee es OPENAI_API_KEY', [...codigo.matchAll(/env\.get\('([A-Z_]+)'\)/g)].map((m) => m[1]).join() === 'OPENAI_API_KEY'));
  const res = informar('PASARELA PRIVADA (sin red, sin costo, OpenAI falso)', C);
  guardar('pasarela-simulado.json', { modo: 'simulado', desplegada: false, comprobaciones: C, resumen: res });
  return res;
}
if (process.argv[1] && import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1]).href) { const r = await probarPasarela(); console.log(JSON.stringify(r)); if (r.FAIL) process.exitCode = 1; }
