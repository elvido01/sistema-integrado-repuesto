// Etapa 2.8.3-B.1 — pruebas de INTERFAZ (Chrome sin pantalla por protocolo
// DevTools) del «Consentimiento de WhatsApp» y de las acciones del registro
// manual. Componentes REALES, Supabase FALSO, datos ficticios; sin red.
//   node scripts/luna283b1/probar-interfaz.mjs
// Evidencia: docs/evidencias/luna283b1/pruebas-interfaz.json y capturas/*.png
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const banco = path.join(raiz, 'scripts/luna283b1/ui');
const capturas = path.join(raiz, 'docs/evidencias/luna283b1/capturas');
mkdirSync(capturas, { recursive: true });
const PUERTO = 5199;
const CDP = 9337;

const servidor = await createServer({
  configFile: false, root: banco, logLevel: 'error', plugins: [react()],
  define: { __BUILD_TIME__: JSON.stringify('banco') },
  resolve: { alias: [
    { find: '@/lib/customSupabaseClient', replacement: path.join(raiz, 'scripts/luna283/ui/supabaseFalso.js') },
    { find: '@', replacement: path.join(raiz, 'src') },
  ] },
  server: { host: '127.0.0.1', port: PUERTO, strictPort: true, fs: { allow: [raiz] } },
});
await servidor.listen();
const perfil = mkdtempSync(path.join(tmpdir(), 'luna283b1-chrome-'));
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', `--remote-debugging-port=${CDP}`, `--user-data-dir=${perfil}`, '--no-first-run', '--window-size=1366,900', 'about:blank',
], { stdio: 'ignore' });
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

const resultados = [];
const excepciones = [];
let ws; let n = 0; const pend = new Map();
const cdp = (method, params = {}) => new Promise((r) => { n += 1; pend.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (x) => (await cdp('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true })).result?.result?.value;
async function abrir(query, ancho = 1366, alto = 900, movil = false) {
  await cdp('Emulation.setDeviceMetricsOverride', { width: ancho, height: alto, deviceScaleFactor: 1, mobile: movil });
  await cdp('Page.navigate', { url: `http://127.0.0.1:${PUERTO}/?${query}` });
  for (let i = 0; i < 120; i += 1) { await dormir(150); if (await ev('window.__listo === true')) break; }
  await dormir(500);
}
const esperar = async (expr, ms = 6000) => {
  for (let t = 0; t < ms; t += 100) { if (await ev(expr)) return true; await dormir(100); }
  return false;
};
const clic = (texto) => ev(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes(${JSON.stringify(texto)})); if (b) b.click(); return !!b; })()`);
async function foto(nombre) {
  const r = await cdp('Page.captureScreenshot', { format: 'png' });
  writeFileSync(path.join(capturas, nombre + '.png'), Buffer.from(r.result.data, 'base64'));
  return 'capturas/' + nombre + '.png';
}
async function prueba(id, nombre, fn) {
  const t0 = Date.now();
  try {
    const detalle = await fn();
    resultados.push({ id, nombre, ok: true, ms: Date.now() - t0, detalle: detalle ?? null });
    console.log('✔', id, nombre);
  } catch (e) {
    resultados.push({ id, nombre, ok: false, ms: Date.now() - t0, error: String(e.message).slice(0, 300) });
    console.log('✘', id, nombre, e.message);
  }
}
const exigir = (c, m) => { if (!c) throw new Error(m); };

try {
  let t;
  for (let i = 0; i < 60 && !t; i += 1) { await dormir(250); try { t = await (await fetch(`http://127.0.0.1:${CDP}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { /* Chrome arrancando */ } }
  exigir(t, 'Chrome no respondió');
  ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') excepciones.push(m.params.exceptionDetails?.exception?.description?.slice(0, 200));
  });
  await cdp('Runtime.enable'); await cdp('Page.enable');

  const escribir = (sel, valor) => ev(`(() => { const i = document.querySelector(${JSON.stringify(sel)}); const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; s.call(i, ${JSON.stringify(valor)}); i.dispatchEvent(new Event('input', { bubbles: true })); i.focus(); return true; })()`);
  const tecla = (key) => ev(`(() => { const i = document.activeElement; i.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true })); return true; })()`);
  const abrirPanel = async () => { await clic('¿Cotización de WhatsApp?'); return esperar(`!!document.querySelector('[data-prueba=panel-cotizacion] input')`); };
  const llamadas = () => ev('JSON.stringify((window.__llamadas || []).map((x) => x.nombre))').then((x) => JSON.parse(x || '[]'));

  const abrirB1 = async (movil = false) => {
    await abrir('vista=consentimiento', movil ? 390 : 1366, movil ? 844 : 900, movil);
    await ev(`(() => { const d = document.querySelector('[data-prueba=consentimiento-b1]'); d.open = true; d.dispatchEvent(new Event('toggle')); return true; })()`);
    return esperar(`!!document.querySelector('[data-prueba=b1-contadores]')`);
  };
  const crear = async () => { await clic('Crear solicitud de prueba'); return esperar(`!!document.querySelector('[data-prueba=vista-whatsapp]')`); };
  const resultado = () => ev(`document.querySelector('[data-prueba=b1-resultados]')?.innerText || ''`);
  const hay = (t) => esperar(`(document.querySelector('[data-prueba=b1-resultados]')?.innerText || '').includes(${JSON.stringify(t)})`);
  const pulsar = (op) => ev(`(() => { const b = document.querySelector('[data-prueba=vista-whatsapp] button[data-opcion=${op}]'); b?.click(); return !!b; })()`);

  await abrir('vista=consentimiento'); await dormir(1500);
  await prueba('I01', 'Aviso permanente «SIMULACIÓN — No se enviarán mensajes a clientes.»', async () => {
    exigir(await abrirB1(), 'no cargó');
    exigir(await ev(`document.querySelector('[data-prueba=aviso-simulacion]').innerText.trim() === 'SIMULACIÓN — No se enviarán mensajes a clientes.'`), 'texto distinto');
    return { captura: await foto('10-consentimiento-escritorio') };
  });
  await prueba('I02', 'Banderas: envío real de solicitudes y captura real DESACTIVADOS; seguimientos reales DESACTIVADOS', async () => {
    await abrirB1();
    const t = await ev(`document.querySelector('[data-prueba=b1-banderas]').innerText`);
    for (const x of ['Envío real de solicitudes: DESACTIVADO', 'Captura real de respuestas: DESACTIVADA', 'Seguimientos reales: DESACTIVADOS', 'Simulación de botones: activa']) exigir(t.includes(x), 'falta: ' + x);
  });
  await prueba('I03', 'No existe ningún botón para activar envíos reales, forzar o ignorar el consentimiento', async () => {
    await abrirB1(); await crear();
    const malos = await ev(`[...document.querySelectorAll('button')].map((b) => b.textContent).filter((t) => /activar env|env[ií]o real|forzar|ignorar|de todos modos|captura real/i.test(t))`);
    exigir(malos.length === 0, JSON.stringify(malos));
  });
  await prueba('I04', 'Contadores con su nombre (propuestas, simuladas, reales, positivos, negativos, revocados, duplicados…)', async () => {
    await abrirB1();
    const t = await ev(`document.querySelector('[data-prueba=b1-contadores]').innerText`);
    for (const x of ['Propuestas (7 días)', 'Solicitudes simuladas', 'Solicitudes reales', 'Permisos positivos', 'Respuestas negativas', '«Yo les aviso»', 'Vencidos', 'Revocados', 'Pendientes de revisión', 'Duplicados evitados', 'Eventos rechazados', 'Permisos reales']) exigir(t.includes(x), 'falta: ' + x);
  });
  await prueba('I05', 'Vista previa de WhatsApp con el texto y los tres botones', async () => {
    await abrirB1(); exigir(await crear(), 'no creó');
    const t = await ev(`document.querySelector('[data-prueba=vista-whatsapp]').innerText`);
    for (const x of ['¿Le gustaría que le escribamos más adelante', 'Sí, escríbanme', 'No, gracias', 'Yo les aviso']) exigir(t.includes(x), 'falta: ' + x);
    return { captura: await foto('11-vista-whatsapp-botones') };
  });
  await prueba('I06', 'Pulsar «Sí, escríbanme» (simulado) → Aceptado', async () => {
    await abrirB1(); await crear(); await pulsar('si');
    exigir(await hay('Aceptado'), await resultado());
  });
  await prueba('I07', 'Webhook duplicado → «Duplicado (ya procesado)»', async () => {
    await abrirB1(); await crear(); await pulsar('si'); await hay('Aceptado');
    await clic('Webhook duplicado');
    exigir(await hay('Duplicado'), await resultado());
  });
  await prueba('I08', 'Respuesta libre «Sí, escríbanme» → «Texto libre: no crea permiso»', async () => {
    await abrirB1(); await crear();
    await escribir('input[aria-label="Respuesta libre"]', 'Sí, escríbanme'); await clic('Enviar (simulado)');
    exigir(await hay('no crea permiso'), await resultado());
    return { captura: await foto('12-texto-libre-no-es-permiso') };
  });
  await prueba('I09', 'Fuera de orden y otra conversación → rechazados con motivo en palabras', async () => {
    await abrirB1(); await crear(); await clic('Fuera de orden'); await hay('llegó antes'); await clic('Otra conversación');
    exigir(await hay('no responde al mensaje original'), await resultado());
    exigir((await resultado()).includes('llegó antes de la solicitud'), await resultado());
  });
  await prueba('I10', 'Pulsar No y luego Sí → prevalece la negativa', async () => {
    await abrirB1(); await crear(); await pulsar('no'); await hay('Aceptado'); await pulsar('si');
    exigir(await hay('prevalece la negativa'), await resultado());
  });
  await prueba('I11', 'Revocación, compra e «Intentar seguimiento» se muestran en palabras', async () => {
    await abrirB1(); await crear(); await clic('Revocación'); await hay('revocado'); await clic('Compra posterior'); await hay('Compra posterior'); await clic('Intentar seguimiento');
    exigir(await hay('no se envía'), await resultado());
    exigir((await resultado()).includes('revocado'), await resultado());
  });
  await prueba('I12', '«Limpiar simulación» vuelve al inicio', async () => {
    await abrirB1(); await crear(); await clic('Limpiar simulación');
    exigir(await esperar(`[...document.querySelectorAll('button')].some((b) => b.textContent.includes('Crear solicitud de prueba'))`), 'no volvió');
  });
  await prueba('I13', 'Móvil (390 px): sin desbordes horizontales y botones visibles', async () => {
    exigir(await abrirB1(true), 'no cargó en móvil'); await crear();
    exigir(await ev(`document.documentElement.scrollWidth <= window.innerWidth + 1`), 'desborda: ' + await ev('document.documentElement.scrollWidth'));
    exigir(await ev(`[...document.querySelectorAll('[data-prueba=vista-whatsapp] button')].every((b) => b.getBoundingClientRect().width > 100)`), 'botones muy pequeños');
    return { captura: await foto('13-consentimiento-movil') };
  });
  await prueba('I14', 'Registro manual: ya no existe «Registrar consentimiento verificable»; sí observación, negativa, revocación y reevaluar', async () => {
    await abrir('vista=panel');
    await ev(`(() => { document.querySelector('details').open = true; document.querySelector('details').dispatchEvent(new Event('toggle')); return true; })()`);
    await clic('Actualizar'); await esperar(`!!document.querySelector('[data-prueba=respuesta-posterior]')`);
    await clic('Detalle y acciones'); await esperar(`document.body.innerText.includes('Registrar negativa')`);
    exigir(!(await ev(`document.body.innerText.includes('Registrar consentimiento verificable')`)), 'sigue el botón retirado');
    for (const x of ['Observación', 'Registrar negativa', 'Registrar revocación', 'Pedir nueva evaluación']) exigir(await ev(`document.body.innerText.includes(${JSON.stringify(x)})`), 'falta ' + x);
    await clic('Registrar negativa'); await dormir(400);
    const a = await ev(`JSON.stringify((window.__llamadas || []).filter((x) => x.nombre === 'luna283_respuesta').map((x) => x.args.p_accion))`);
    exigir(/negativa/.test(a), a);
    return { captura: await foto('14-registro-manual') };
  });
  await prueba('I15', 'La pantalla solo habla con la base (luna283b1_*): ninguna llamada a Zernio ni a la red', async () => {
    await abrirB1(); await crear(); await pulsar('si'); await dormir(300);
    const ll = await llamadas();
    exigir(ll.every((x) => /^luna283b1_/.test(x)), JSON.stringify(ll));
    const red = await ev(`performance.getEntriesByType('resource').map((r) => r.name).filter((u) => !u.startsWith(location.origin) && /zernio|graph\.facebook|whatsapp/i.test(u))`);
    exigir(red.length === 0, JSON.stringify(red));
  });
} finally {
  try { ws?.close(); } catch { /* ya cerrado */ }
  chrome.kill();
  await servidor.close();
  await dormir(500);
  try { rmSync(perfil, { recursive: true, force: true }); } catch (e) { console.warn('No se pudo borrar el perfil temporal de Chrome:', e.message); }
}
const ok = resultados.filter((r) => r.ok).length;
writeFileSync(path.join(raiz, 'docs/evidencias/luna283b1/pruebas-interfaz.json'), JSON.stringify({
  etapa: '2.8.3-B.1', generado: new Date().toISOString(),
  herramienta: 'Chrome sin pantalla por protocolo DevTools + Vite (componentes reales, Supabase falso, datos ficticios)',
  nota: 'Playwright no está instalado en el proyecto; se usó el equivalente disponible. Sin red, sin usuarios ni sesiones reales.',
  total: resultados.length, aprobadas: ok, excepciones_js: excepciones, resultados,
}, null, 1) + '\n');
console.log(`\n${ok}/${resultados.length} pruebas de interfaz · excepciones JS: ${excepciones.length}`);
process.exitCode = ok === resultados.length && excepciones.length === 0 ? 0 : 1;
