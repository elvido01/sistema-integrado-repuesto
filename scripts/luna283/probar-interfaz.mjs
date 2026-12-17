// Etapa 2.8.3-A/B — pruebas de INTERFAZ con Chrome sin pantalla (protocolo
// DevTools; Playwright no está instalado y no se instala nada). Monta los
// componentes REALES (caja y administrador de Luna) con un Supabase FALSO y
// datos ficticios: no hay red, ni usuarios reales, ni sesiones reales.
//   node scripts/luna283/probar-interfaz.mjs
// Evidencia: docs/evidencias/luna283ab/pruebas-interfaz.json y capturas/*.png
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const banco = path.join(raiz, 'scripts/luna283/ui');
const capturas = path.join(raiz, 'docs/evidencias/luna283ab/capturas');
mkdirSync(capturas, { recursive: true });
const PUERTO = 5198;
const CDP = 9336;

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
const perfil = mkdtempSync(path.join(tmpdir(), 'luna283-chrome-'));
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

  // Calentamiento: la primera carga compila los componentes con Vite.
  await abrir('vista=caja'); await dormir(1500);
  await prueba('J01', 'Caja: usuario FUERA del piloto → no aparece nada y la venta sigue', async () => {
    await abrir('vista=caja&esc=fuera');
    exigir(await ev(`!!document.getElementById('venta-sigue')`), 'la venta no se montó');
    exigir(!(await ev(`document.body.innerText.includes('Cotización de WhatsApp')`)), 'aparece sin participar');
  });
  await prueba('J02', 'Caja (participante): botón discreto «¿Cotización de WhatsApp?» (opcional)', async () => {
    await abrir('vista=caja');
    exigir(await esperar(`document.body.innerText.includes('¿Cotización de WhatsApp?')`), 'no aparece');
    return { captura: await foto('01-caja-boton') };
  });
  await prueba('J03', 'Caja: el panel se abre EN LA MISMA PANTALLA (sin ventana emergente) con el foco en el campo', async () => {
    await abrir('vista=caja');
    exigir(await abrirPanel(), 'no se abrió el panel');
    exigir(!(await ev(`!!document.querySelector('[role=dialog]')`)), 'abrió una ventana emergente');
    exigir(await esperar(`document.activeElement === document.querySelector('[data-prueba=panel-cotizacion] input')`), 'el foco no está en el campo');
    return { captura: await foto('02-caja-panel') };
  });
  await prueba('J04', 'Caja: Enter busca; el resultado muestra pieza, cotizado, fecha, quién cotizó, precio informativo y teléfono oculto', async () => {
    await abrir('vista=caja');
    await abrirPanel();
    await escribir('[data-prueba=panel-cotizacion] input', '809-555-0100');
    await tecla('Enter');
    exigir(await esperar(`!!document.querySelector('[data-prueba=resultados]')`), 'Enter no buscó');
    const t = await ev(`document.querySelector('[data-prueba=resultados]').innerText`);
    for (const x of ['Kit de arrastre CG 125', 'cotizado 2', 'Luna', 'informativo', '809***0100']) exigir(t.includes(x), 'falta: ' + x);
    const ll = await llamadas();
    exigir(ll.includes('luna28_caja_buscar'), 'no llamó a la búsqueda');
    return { captura: await foto('03-caja-resultado') };
  });
  await prueba('J05', 'Caja: «Vincular a esta venta» → «Cotizado 2 · en esta venta 1 · pendiente 1» con Cambiar y Quitar', async () => {
    await abrir('vista=caja');
    await abrirPanel();
    await escribir('[data-prueba=panel-cotizacion] input', '8095550100');
    await clic('Buscar');
    await esperar(`!!document.querySelector('[data-prueba=resultados]')`);
    await clic('Vincular a esta venta');
    exigir(await esperar(`!!document.querySelector('[data-prueba=resumen-cantidades]')`), 'no muestra el resumen');
    const t = await ev(`document.querySelector('[data-prueba=resumen-cantidades]').innerText`);
    exigir(/cotizado 2/.test(t) && /en esta venta 1/.test(t) && /pendiente 1/.test(t), t);
    exigir(await ev(`document.body.innerText.includes('Cambiar') && document.body.innerText.includes('Quitar')`), 'faltan Cambiar/Quitar');
    return { texto: t, captura: await foto('04-caja-seleccionada') };
  });
  await prueba('J06', 'Caja: «Quitar» suelta la selección en la base y vuelve el botón', async () => {
    await abrir('vista=caja');
    await abrirPanel(); await escribir('[data-prueba=panel-cotizacion] input', '8095550100'); await clic('Buscar');
    await esperar(`!!document.querySelector('[data-prueba=resultados]')`); await clic('Vincular a esta venta');
    await esperar(`!!document.querySelector('[data-prueba=resumen-cantidades]')`);
    await clic('Quitar');
    exigir(await esperar(`document.body.innerText.includes('¿Cotización de WhatsApp?')`), 'no volvió el botón');
    exigir((await llamadas()).includes('luna28_caja_cancelar'), 'no se soltó en la base');
  });
  await prueba('J07', 'Caja: «Cambiar» aparta la nueva PRIMERO y solo después suelta la anterior; la actual dice «Ya seleccionada aquí»', async () => {
    await abrir('vista=caja');
    await abrirPanel(); await escribir('[data-prueba=panel-cotizacion] input', '8095550100'); await clic('Buscar');
    await esperar(`!!document.querySelector('[data-prueba=resultados]')`); await clic('Vincular a esta venta');
    await esperar(`!!document.querySelector('[data-prueba=resumen-cantidades]')`);
    await clic('Cambiar');
    await esperar(`!!document.querySelector('[data-prueba=panel-cotizacion] input')`);
    await escribir('[data-prueba=panel-cotizacion] input', '8095550100');
    await clic('Buscar');
    await esperar(`!!document.querySelector('[data-prueba=resultados]')`);
    exigir(await ev(`document.body.innerText.includes('Ya seleccionada aquí')`), 'la actual no se marca como propia');
    await clic('Vincular a esta venta');
    exigir(await esperar(`document.body.innerText.includes('D4E5F6')`), 'no cambió');
    const ll = await llamadas();
    exigir(ll.indexOf('luna28_caja_cancelar') > ll.lastIndexOf('luna28_caja_seleccionar'), 'no soltó la anterior DESPUÉS de apartar la nueva: ' + JSON.stringify(ll));
  });
  await prueba('J08', 'Caja: Esc cierra el panel sin tocar la venta', async () => {
    await abrir('vista=caja');
    await abrirPanel();
    await tecla('Escape');
    exigir(await esperar(`!document.querySelector('[data-prueba=panel-cotizacion]')`), 'Esc no cerró');
    exigir(await ev(`!!document.getElementById('venta-sigue')`), 'la venta desapareció');
  });
  await prueba('J09', 'Caja: un error de Luna NO interrumpe la venta (aviso discreto)', async () => {
    await abrir('vista=caja&esc=falla');
    await abrirPanel(); await escribir('[data-prueba=panel-cotizacion] input', '8095550100'); await clic('Buscar');
    exigir(await esperar(`document.body.innerText.includes('No se pudo buscar')`), 'no avisó');
    exigir(await ev(`!!document.getElementById('venta-sigue')`), 'la venta desapareció');
  });
  await prueba('J10', 'Caja: sin cotización → «Puede facturar normalmente» y «Continuar sin vincular»', async () => {
    await abrir('vista=caja&esc=vacio');
    await abrirPanel(); await escribir('[data-prueba=panel-cotizacion] input', '8095550100'); await clic('Buscar');
    exigir(await esperar(`document.body.innerText.includes('Puede facturar normalmente')`), 'sin mensaje');
    await clic('Continuar sin vincular');
    exigir(await esperar(`!document.querySelector('[data-prueba=panel-cotizacion]')`), 'no cerró');
  });
  await prueba('J11', 'Caja: un nombre NO busca (no se identifica a nadie por el nombre)', async () => {
    await abrir('vista=caja');
    await abrirPanel(); await escribir('[data-prueba=panel-cotizacion] input', 'Juan Pérez'); await clic('Buscar');
    await dormir(600);
    exigir(!(await llamadas()).includes('luna28_caja_buscar'), 'buscó por nombre');
  });
  await prueba('J12', 'Teléfono (390 px): panel y selección sin desbordarse a lo ancho', async () => {
    await abrir('vista=caja', 390, 844, true);
    await abrirPanel(); await escribir('[data-prueba=panel-cotizacion] input', '8095550100'); await clic('Buscar');
    await esperar(`!!document.querySelector('[data-prueba=resultados]')`);
    const a = await ev(`({ ancho: document.documentElement.scrollWidth, ventana: innerWidth })`);
    const f1 = await foto('05-caja-movil');
    await clic('Vincular a esta venta');
    await esperar(`!!document.querySelector('[data-prueba=resumen-cantidades]')`);
    const b2 = await ev(`({ ancho: document.documentElement.scrollWidth, ventana: innerWidth })`);
    exigir(a.ancho <= a.ventana + 1 && b2.ancho <= b2.ventana + 1, JSON.stringify({ a, b2 }));
    return { capturas: [f1, await foto('06-caja-movil-seleccionada')] };
  });
  await prueba('J13', 'Administrador: «PILOTO DE CAJA · REPUESTOS MORLA» con estado, fechas, participante, métricas y denominadores', async () => {
    await abrir('vista=panel');
    await ev(`(() => { document.querySelectorAll('details').forEach((d) => { d.open = true; d.dispatchEvent(new Event('toggle')); }); return true; })()`);
    exigir(await esperar(`!!document.querySelector('[data-prueba=piloto-caja]') && document.body.innerText.includes('Cajero Prueba')`), 'no cargó el piloto');
    const t = await ev(`document.querySelector('[data-prueba=piloto-caja]').innerText`);
    for (const x of ['Activo', 'Día 2 de 7', 'SIMULACIÓN', 'Ventas vinculadas', '% ventas vinculadas', 'NO es ingreso generado por Luna', 'Pausar ahora']) exigir(t.includes(x), 'falta: ' + x);
    await ev(`document.querySelector('[data-prueba=piloto-caja]').scrollIntoView()`);
    return { captura: await foto('07-admin-piloto') };
  });
  await prueba('J14', 'Administrador: tarjeta con respuesta posterior → texto exacto, acciones permitidas y SIN «forzar envío»', async () => {
    await abrir('vista=panel');
    await ev(`(() => { document.querySelector('details').open = true; document.querySelector('details').dispatchEvent(new Event('toggle')); return true; })()`);
    await clic('Actualizar');
    exigir(await esperar(`!!document.querySelector('[data-prueba=respuesta-posterior]')`), 'no muestra el aviso');
    const t = await ev(`document.querySelector('[data-prueba=respuesta-posterior]').innerText`);
    exigir(t.includes('Seguimiento suspendido. El cliente respondió después de la cotización. Revise la conversación antes de continuar.'), t);
    exigir(/Pidió no ser contactado/.test(t) && /Consentimiento/.test(t), t);
    await clic('Detalle y acciones');
    await esperar(`document.body.innerText.includes('Marcar como resuelto')`);
    const cuerpo = await ev('document.body.innerText');
    for (const x of ['Derivar a vendedor', 'Marcar como resuelto', 'Marcar como comprado', 'Registrar exclusión', 'Registrar consentimiento verificable']) exigir(cuerpo.includes(x), 'falta ' + x);
    for (const x of ['Forzar envío', 'Ignorar consentimiento', 'Enviar de todos modos']) exigir(!cuerpo.includes(x), 'existe ' + x);
    return { captura: await foto('08-admin-respuesta-posterior') };
  });
  await prueba('J15', 'Administrador: piloto SIN participantes → «Activar piloto» deshabilitado (no se presenta como operativo)', async () => {
    await abrir('vista=panel&esc=sinparticipantes');
    await ev(`(() => { document.querySelectorAll('details').forEach((d) => { d.open = true; d.dispatchEvent(new Event('toggle')); }); return true; })()`);
    exigir(await esperar(`document.body.innerText.includes('Activar piloto')`), 'sin botón');
    exigir(await ev(`[...document.querySelectorAll('button')].find((x) => x.textContent.includes('Activar piloto')).disabled`), 'se puede activar sin cajero');
    exigir(await ev(`document.body.innerText.includes('Nadie todavía')`), 'no explica que falta el cajero');
    return { captura: await foto('09-admin-piloto-sin-cajero') };
  });
  await prueba('J16', 'Administrador: registrar consentimiento verificable manda la solicitud y la respuesta detectadas (evidencia)', async () => {
    await abrir('vista=panel&esc=verificado');
    await ev(`(() => { document.querySelector('details').open = true; document.querySelector('details').dispatchEvent(new Event('toggle')); return true; })()`);
    await clic('Actualizar');
    await esperar(`!!document.querySelector('[data-prueba=respuesta-posterior]')`);
    await clic('Detalle y acciones');
    await esperar(`document.body.innerText.includes('Registrar consentimiento verificable')`);
    await clic('Registrar consentimiento verificable');
    await dormir(400);
    const args = await ev(`JSON.stringify((window.__llamadas || []).filter((x) => x.nombre === 'luna283_respuesta').map((x) => x.args))`);
    exigir(/"solicitud":"m8"/.test(args) && /"respuesta":"m9"/.test(args), args);
  });
} finally {
  try { ws?.close(); } catch { /* ya cerrado */ }
  chrome.kill();
  await servidor.close();
  await dormir(500);
  try { rmSync(perfil, { recursive: true, force: true }); } catch (e) { console.warn('No se pudo borrar el perfil temporal de Chrome:', e.message); }
}
const ok = resultados.filter((r) => r.ok).length;
writeFileSync(path.join(raiz, 'docs/evidencias/luna283ab/pruebas-interfaz.json'), JSON.stringify({
  etapa: '2.8.3-A/B', generado: new Date().toISOString(),
  herramienta: 'Chrome sin pantalla por protocolo DevTools + Vite (componentes reales, Supabase falso, datos ficticios)',
  nota: 'Playwright no está instalado en el proyecto; se usó el equivalente disponible. Sin red, sin usuarios ni sesiones reales.',
  total: resultados.length, aprobadas: ok, excepciones_js: excepciones, resultados,
}, null, 1) + '\n');
console.log(`\n${ok}/${resultados.length} pruebas de interfaz · excepciones JS: ${excepciones.length}`);
process.exitCode = ok === resultados.length && excepciones.length === 0 ? 0 : 1;
