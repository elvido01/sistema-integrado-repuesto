// Etapa 2.8.2.1 — pruebas de INTERFAZ con Chrome sin pantalla (protocolo
// DevTools; Playwright no está instalado y no se instala nada). Monta los
// componentes REALES (caja y administrador de Luna) con un Supabase FALSO y
// datos ficticios: no hay red, ni usuarios reales, ni sesiones reales.
//   node scripts/luna2821/probar-interfaz.mjs
// Evidencia: docs/evidencias/luna2821/pruebas-interfaz.json y capturas/*.png
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const banco = path.join(raiz, 'scripts/luna2821/ui');
const capturas = path.join(raiz, 'docs/evidencias/luna2821/capturas');
mkdirSync(capturas, { recursive: true });
const PUERTO = 5199;
const CDP = 9335;

const servidor = await createServer({
  configFile: false, root: banco, logLevel: 'error', plugins: [react()],
  define: { __BUILD_TIME__: JSON.stringify('banco') },
  resolve: { alias: [
    { find: '@/lib/customSupabaseClient', replacement: path.join(banco, 'supabaseFalso.js') },
    { find: '@', replacement: path.join(raiz, 'src') },
  ] },
  server: { host: '127.0.0.1', port: PUERTO, strictPort: true, fs: { allow: [raiz] } },
});
await servidor.listen();
const perfil = mkdtempSync(path.join(tmpdir(), 'luna2821-chrome-'));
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

  await prueba('H01', 'Caja: sin permiso o bandera apagada → el botón de WhatsApp NO aparece y la venta sigue', async () => {
    await abrir('vista=caja&esc=inactiva');
    exigir(await ev(`!!document.getElementById('venta-sigue')`), 'la venta no se montó');
    exigir(!(await ev(`document.body.innerText.includes('Vincular cotización de WhatsApp')`)), 'el botón aparece sin permiso');
  });
  await prueba('H02', 'Caja activa: aparece «Vincular cotización de WhatsApp» (opcional)', async () => {
    await abrir('vista=caja');
    exigir(await esperar(`document.body.innerText.includes('Vincular cotización de WhatsApp')`), 'no aparece');
    return { captura: await foto('caja-boton-escritorio') };
  });
  await prueba('H03', 'Caja: la búsqueda muestra cantidades cotizadas, compradas y pendientes', async () => {
    await abrir('vista=caja');
    await clic('Vincular cotización de WhatsApp');
    await esperar(`!!document.querySelector('[role=dialog] input')`);
    await ev(`(() => { const i = document.querySelector('[role=dialog] input'); const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; s.call(i, '8095550100'); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await clic('Buscar');
    exigir(await esperar(`!!document.querySelector('[data-prueba=cantidades]')`), 'no se ven cantidades');
    const txt = await ev(`document.querySelector('[data-prueba=cantidades]').innerText`);
    exigir(/cotizado 4/.test(txt) && /comprado 1/.test(txt) && /pendiente 3/.test(txt), 'texto: ' + txt);
    exigir(await ev(`document.body.innerText.includes('Compra parcial: faltan piezas')`), 'no avisa la compra parcial');
    return { texto: txt, captura: await foto('caja-cantidades-escritorio') };
  });
  await prueba('H04', 'Caja: sin permiso de seleccionar → resultado DESHABILITADO (la base además lo niega)', async () => {
    await abrir('vista=caja&esc=sinpermiso');
    await clic('Vincular cotización de WhatsApp');
    await esperar(`!!document.querySelector('[role=dialog] input')`);
    await ev(`(() => { const i = document.querySelector('[role=dialog] input'); const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; s.call(i, '8095550100'); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await clic('Buscar');
    await esperar(`!!document.querySelector('[data-prueba=cantidades]')`);
    exigir(await ev(`document.querySelector('[data-prueba=cantidades]').closest('button').disabled`), 'se puede elegir sin permiso');
  });
  await prueba('H05', 'Caja: un error de Luna NO interrumpe la venta (aviso y la pantalla sigue)', async () => {
    await abrir('vista=caja&esc=falla');
    await clic('Vincular cotización de WhatsApp');
    await esperar(`!!document.querySelector('[role=dialog] input')`);
    await ev(`(() => { const i = document.querySelector('[role=dialog] input'); const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; s.call(i, '8095550100'); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await clic('Buscar');
    exigir(await esperar(`document.body.innerText.includes('No se pudo buscar')`), 'no avisó el error');
    exigir(await ev(`!!document.getElementById('venta-sigue')`), 'la venta desapareció');
  });
  await prueba('H06', 'Administrador: tarjeta con aprobación SUSPENDIDA explica el motivo en lenguaje claro', async () => {
    await abrir('vista=panel&esc=suspendida');
    await clic('Actualizar');
    exigir(await esperar(`!!document.querySelector('[data-prueba=suspension]')`), 'no muestra la suspensión');
    const txt = await ev(`document.querySelector('[data-prueba=suspension]').textContent`);
    exigir(/volvió a escribir después de la aprobación/.test(txt) && /nueva aprobación/.test(txt), txt);
    exigir(await ev(`document.body.textContent.includes('Aprobación suspendida: el cliente volvió a escribir')`), 'motivo sin traducir');
    return { texto: txt, captura: await foto('panel-suspendida-escritorio') };
  });
  await prueba('H07', 'Administrador: muestra la restricción por canal (WhatsApp bloqueado, correo preferido)', async () => {
    await abrir('vista=panel&esc=canales');
    await clic('Actualizar');
    exigir(await esperar(`!!document.querySelector('[data-prueba=canales]')`), 'no muestra canales');
    const txt = await ev(`document.querySelector('[data-prueba=canales]').textContent`);
    exigir(/WhatsApp bloqueado/.test(txt) && /Correo preferido/.test(txt), txt);
  });
  await prueba('H08', 'Administrador: compra parcial con cantidades y pendientes', async () => {
    await abrir('vista=panel&esc=cantidades');
    await clic('Actualizar');
    exigir(await esperar(`!!document.querySelector('[data-prueba=cantidades]')`), 'no muestra cantidades');
    const txt = await ev(`document.querySelector('[data-prueba=cantidades]').textContent`);
    exigir(/Compra parcial/.test(txt) && /pendiente 3/.test(txt), txt);
    return { texto: txt };
  });
  await prueba('H09', 'Administrador: «Aprobar» envía la huella de lo que la persona VIO (para detectar mensajes posteriores)', async () => {
    await abrir('vista=panel&esc=normal');
    await clic('Actualizar');
    await esperar(`document.body.innerText.includes('Detalle y acciones')`);
    await clic('Detalle y acciones');
    await esperar(`[...document.querySelectorAll('button')].some((b) => b.textContent === 'Aprobar')`);
    await ev(`[...document.querySelectorAll('button')].find((b) => b.textContent === 'Aprobar').click()`);
    exigir(await esperar(`(window.__llamadas || []).some((l) => l.nombre === 'luna27_accion')`), 'no llamó a aprobar');
    const args = await ev(`(window.__llamadas || []).find((l) => l.nombre === 'luna27_accion').args`);
    exigir(args.p_accion === 'aprobar' && args.p_datos?.entrada === 'huella-vista-123', JSON.stringify(args));
    return { p_datos: args.p_datos };
  });
  await prueba('H10', 'Teléfono (375 px): caja y administrador sin desbordarse a lo ancho', async () => {
    await abrir('vista=caja', 375, 760, true);
    await clic('Vincular cotización de WhatsApp');
    await esperar(`!!document.querySelector('[role=dialog] input')`);
    await ev(`(() => { const i = document.querySelector('[role=dialog] input'); const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; s.call(i, '8095550100'); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await clic('Buscar');
    await esperar(`!!document.querySelector('[data-prueba=cantidades]')`);
    const caja = await ev(`({ ancho: document.documentElement.scrollWidth, ventana: innerWidth })`);
    const fotoCaja = await foto('caja-cantidades-movil');
    await abrir('vista=panel&esc=suspendida', 375, 760, true);
    await clic('Actualizar');
    await esperar(`!!document.querySelector('[data-prueba=suspension]')`);
    const pan = await ev(`({ ancho: document.documentElement.scrollWidth, ventana: innerWidth })`);
    const fotoPanel = await foto('panel-suspendida-movil');
    exigir(caja.ancho <= caja.ventana + 1, 'caja se desborda: ' + JSON.stringify(caja));
    exigir(pan.ancho <= pan.ventana + 1, 'panel se desborda: ' + JSON.stringify(pan));
    return { caja, panel: pan, capturas: [fotoCaja, fotoPanel] };
  });
} finally {
  try { ws?.close(); } catch { /* ya cerrado */ }
  chrome.kill();
  await servidor.close();
  await dormir(500);
  try { rmSync(perfil, { recursive: true, force: true }); } catch (e) { console.warn('No se pudo borrar el perfil temporal de Chrome:', e.message); }
}
const ok = resultados.filter((r) => r.ok).length;
writeFileSync(path.join(raiz, 'docs/evidencias/luna2821/pruebas-interfaz.json'), JSON.stringify({
  etapa: '2.8.2.1', generado: new Date().toISOString(),
  herramienta: 'Chrome sin pantalla por protocolo DevTools + Vite (componentes reales, Supabase falso, datos ficticios)',
  nota: 'Playwright no está instalado en el proyecto; se usó el equivalente disponible. Sin red, sin usuarios ni sesiones reales.',
  total: resultados.length, aprobadas: ok, excepciones_js: excepciones, resultados,
}, null, 1) + '\n');
console.log(`\n${ok}/${resultados.length} pruebas de interfaz · excepciones JS: ${excepciones.length}`);
process.exitCode = ok === resultados.length && excepciones.length === 0 ? 0 : 1;
