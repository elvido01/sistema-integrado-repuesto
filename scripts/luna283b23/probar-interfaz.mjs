// Etapa 2.8.3-B.2/B.3 — pruebas de INTERFAZ (Chrome sin pantalla por protocolo
// DevTools) del «Consentimiento de WhatsApp» y de las acciones del registro
// manual. Componentes REALES, Supabase FALSO, datos ficticios; sin red.
//   node scripts/luna283b23/probar-interfaz.mjs
// Evidencia: docs/evidencias/luna283b23/pruebas-interfaz.json y capturas/*.png
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const banco = path.join(raiz, 'scripts/luna283b23/ui');
const capturas = path.join(raiz, 'docs/evidencias/luna283b23/capturas');
mkdirSync(capturas, { recursive: true });
const PUERTO = 5201;
const CDP = 9339;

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
const perfil = mkdtempSync(path.join(tmpdir(), 'luna283b23-chrome-'));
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

  const abrirLab = async (esc = 'desactivada', movil = false) => {
    await abrir('vista=laboratorio&esc=' + esc, movil ? 390 : 1366, movil ? 844 : 900, movil);
    await ev(`(() => { const d = document.querySelector('[data-prueba=laboratorio]'); d.open = true; d.dispatchEvent(new Event('toggle')); return true; })()`);
    return esperar(`!!document.querySelector('[data-prueba=lab-modos]')`);
  };
  const texto = (sel) => ev(`document.querySelector(${JSON.stringify(sel)})?.innerText || ''`);
  const boton = (t) => ev(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes(${JSON.stringify(t)})); return b ? { existe: true, deshabilitado: b.disabled } : { existe: false }; })()`);
  const resultados = () => texto('[data-prueba=lab-resultados]');

  await abrir('vista=laboratorio'); await dormir(1500);
  await prueba('M01', 'Tres modos separados: SIMULACIÓN · PRUEBA INTERNA · PRODUCCIÓN COMERCIAL (bloqueada)', async () => {
    exigir(await abrirLab(), 'no cargó');
    const t = await texto('[data-prueba=lab-modos]');
    for (const x of ['SIMULACIÓN', 'No se enviarán mensajes reales.', 'PRUEBA INTERNA', 'Solo número autorizado del propietario.', 'PRODUCCIÓN COMERCIAL', 'Bloqueada.']) exigir(t.includes(x), 'falta: ' + x);
    return { captura: await foto('20-laboratorio-desactivado') };
  });
  await prueba('M02', 'De fábrica: PRUEBA INTERNA DESACTIVADA e «Iniciar sesión» deshabilitado', async () => {
    await abrirLab(); exigir((await texto('[data-prueba=lab-modos]')).includes('DESACTIVADA'), 'no dice desactivada');
    exigir((await boton('Iniciar sesión de prueba')).deshabilitado, 'se puede iniciar');
  });
  await prueba('M03', 'Sin número del propietario: «pendiente (el propietario debe entregarlo)»', async () => {
    await abrirLab(); exigir((await texto('[data-prueba=lab-mascara]')).includes('pendiente'), await texto('[data-prueba=lab-mascara]'));
  });
  await prueba('M04', 'Con número: solo la máscara ***-***-0123; ningún teléfono completo en la página', async () => {
    await abrirLab('autorizada'); exigir((await texto('[data-prueba=lab-mascara]')).includes('***-***-0123'), 'sin máscara');
    exigir(!(await ev(`/\\b\\d{10}\\b/.test(document.body.innerText)`)), 'hay un teléfono completo');
  });
  await prueba('M05', 'No existe ningún botón para activar envíos comerciales reales', async () => {
    await abrirLab('consentido');
    const malos = await ev(`[...document.querySelectorAll('button')].map((b) => b.textContent).filter((t) => /comercial|producci[oó]n|activar env|env[ií]o real|seguimientos reales|forzar|ignorar/i.test(t))`);
    exigir(malos.length === 0, JSON.stringify(malos));
  });
  await prueba('M06', 'Sesión abierta: usados, restantes y vencimiento visibles', async () => {
    await abrirLab('sesion'); const t = await texto('[data-prueba=lab-sesion]');
    for (const x of ['abierta', 'usados 1', 'restantes 4', 'vence']) exigir(t.includes(x), 'falta: ' + x);
    return { captura: await foto('21-laboratorio-sesion') };
  });
  await prueba('M07', '«Cerrar sesión ahora» llama al cierre en la base', async () => {
    await abrirLab('sesion'); await clic('Cerrar sesión ahora'); await dormir(300);
    exigir(await ev(`(window.__llamadas || []).some((x) => x.nombre === 'luna283b3_laboratorio' && x.args.p_accion === 'cerrar')`), 'no cerró');
  });
  await prueba('M08', '«Enviar solicitud de prueba» llama a la Edge Function SIN teléfono ni destino', async () => {
    await abrirLab('sesion'); await clic('Enviar solicitud de prueba'); await dormir(400);
    const ll = await ev(`JSON.stringify(window.__funcionesLlamadas || [])`);
    exigir(/luna-prueba-interna/.test(ll) && /"accion":"solicitud"/.test(ll), ll);
    exigir(!/telefono|destin|\d{10}/.test(ll), 'manda datos del destinatario: ' + ll);
  });
  await prueba('M09', 'Seguimiento de prueba: deshabilitado sin «Sí» vigente; habilitado con él', async () => {
    await abrirLab('sesion'); exigir((await boton('Enviar seguimiento de prueba')).deshabilitado, 'habilitado sin permiso');
    await abrirLab('consentido'); exigir(!(await boton('Enviar seguimiento de prueba')).deshabilitado, 'deshabilitado con permiso');
    exigir((await texto('[data-prueba=lab-consentimiento]')).includes('evento verificado'), 'sin verificación');
    return { captura: await foto('22-laboratorio-consentimiento') };
  });
  await prueba('M10', 'Vista previa: «PRUEBA INTERNA MOTOFLOW» y los tres botones', async () => {
    await abrirLab(); const t = await texto('[data-prueba=lab-vista]');
    for (const x of ['PRUEBA INTERNA MOTOFLOW', '¿Le gustaría que le escribamos', 'Sí, escríbanme', 'No, gracias', 'Yo les aviso']) exigir(t.includes(x), 'falta: ' + x);
  });
  await prueba('M11', 'Simulador: crear escenario y pulsar «Sí» → aceptado', async () => {
    await abrirLab(); await clic('Crear escenario de prueba'); await dormir(300);
    await ev(`document.querySelector('[data-prueba=lab-vista] button[data-opcion=si]').click()`);
    exigir(await esperar(`(document.querySelector('[data-prueba=lab-resultados]')?.innerText || '').includes('aceptado')`), await resultados());
  });
  await prueba('M12', 'Simulador: vendedor, sin identificación, cambio de conversación, duplicado y fuera de orden', async () => {
    await abrirLab(); await clic('Crear escenario de prueba'); await dormir(300);
    await ev(`document.querySelector('[data-prueba=lab-vista] button[data-opcion=si]').click()`); await dormir(200);
    for (const b of ['Intervención de vendedor', 'Sin identificación válida', 'Cambio de conversación', 'Evento duplicado', 'Fuera de orden']) { await clic(b); await dormir(200); }
    const t = await resultados();
    for (const x of ['vendedor', 'otro destinatario', 'mensaje original', 'duplicado', 'fuera de orden']) exigir(t.includes(x), 'falta: ' + x + ' en ' + t);
    return { captura: await foto('23-laboratorio-simulador') };
  });
  await prueba('M13', 'Móvil (390 px): sin desbordes horizontales', async () => {
    exigir(await abrirLab('sesion', true), 'no cargó');
    exigir(await ev(`document.documentElement.scrollWidth <= window.innerWidth + 1`), 'desborda');
    return { captura: await foto('24-laboratorio-movil') };
  });
  await prueba('M14', 'Bandeja: el registro manual de consentimiento ya no existe', async () => {
    await abrir('vista=panel');
    await ev(`(() => { document.querySelector('details').open = true; document.querySelector('details').dispatchEvent(new Event('toggle')); return true; })()`);
    await clic('Actualizar'); await dormir(500); await clic('Detalle y acciones'); await dormir(400);
    exigir(await ev(`!!document.querySelector('[data-prueba=sin-registro-manual]')`), 'no aparece el aviso');
    exigir(!(await ev(`[...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Registrar')`)), 'sigue el botón Registrar');
    exigir(!(await ev(`(window.__llamadas || []).some((x) => x.args?.p_accion === 'consentimiento')`)), 'llamó a consentimiento');
  });
  await prueba('M15', 'Historial de mensajes y eventos y estado de la ventana', async () => {
    await abrirLab('consentido');
    exigir((await texto('[data-prueba=lab-mensajes]')).includes('solicitud'), 'sin mensajes');
    exigir((await texto('[data-prueba=lab-eventos]')).includes('aceptado'), 'sin eventos');
    exigir((await texto('[data-prueba=lab-estado]')).includes('Ventana de 24 h: abierta'), 'sin ventana');
  });
} finally {
  try { ws?.close(); } catch { /* ya cerrado */ }
  chrome.kill();
  await servidor.close();
  await dormir(500);
  try { rmSync(perfil, { recursive: true, force: true }); } catch (e) { console.warn('No se pudo borrar el perfil temporal de Chrome:', e.message); }
}
const ok = resultados.filter((r) => r.ok).length;
writeFileSync(path.join(raiz, 'docs/evidencias/luna283b23/pruebas-interfaz.json'), JSON.stringify({
  etapa: '2.8.3-B.2/B.3', generado: new Date().toISOString(),
  herramienta: 'Chrome sin pantalla por protocolo DevTools + Vite (componentes reales, Supabase falso, datos ficticios)',
  nota: 'Playwright no está instalado en el proyecto; se usó el equivalente disponible. Sin red, sin usuarios ni sesiones reales.',
  total: resultados.length, aprobadas: ok, excepciones_js: excepciones, resultados,
}, null, 1) + '\n');
console.log(`\n${ok}/${resultados.length} pruebas de interfaz · excepciones JS: ${excepciones.length}`);
process.exitCode = ok === resultados.length && excepciones.length === 0 ? 0 : 1;
