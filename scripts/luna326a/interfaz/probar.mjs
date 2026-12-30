// Luna 3.2.6-A — FASE C: la interfaz REAL contra un Postgres desechable, en Chrome sin ventana. Datos inventados; todo host externo se bloquea y se cuenta.
//   PGLITE=… FUNCIONES=… TEMPORAL=<carpeta> [CHROME=…] node scripts/luna326a/interfaz/probar.mjs
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import { crearBase, M, O, U } from '../base-local.mjs';
const AQUI = fileURLToPath(new URL('.', import.meta.url)), RAIZ = fileURLToPath(new URL('../../../', import.meta.url)), EV = join(RAIZ, 'docs/evidencias/luna326a'), TMP = mkdtempSync(join(process.env.TEMPORAL, 'banco-'));
const R = [], ok = (n, v, d) => { R.push({ prueba: n, ok: !!v, ...(v ? {} : { detalle: d }) }); console.log(v ? '✓' : '✗', n, v ? '' : JSON.stringify(d)?.slice(0, 500)); };
const { db, q, como, rpc } = await crearBase();
// ── Datos inventados ──
const cs = (await q(`select id, platform from public.sales_conversations where tenant_id = '${M}' order by platform desc, id`)), tk = cs.filter((c) => c.platform === 'tiktok'), wa = cs.filter((c) => c.platform === 'whatsapp'), m = (n) => '40000000-0000-0000-0000-' + String(n).padStart(12, '0');
const reg = (c, n, p) => rpc('luna326_oportunidad', { p_tenant: M, p_conversation_id: c.id, p_message_id: m(n), p });
await reg(tk[0], 1, { estado: 'esperando_vendedor', prioridad: 'alta', solicitud: 'farol delantero y botellas para SX3', mencionadas: ['Farol', 'Botella'], solicitudes: [{ pieza: 'Farol', moto: 'Loncin SX3' }, { pieza: 'Botella', moto: 'Loncin SX3' }], accion_recomendada: 'Confirmar si se puede pedir', dato_faltante: ['posición'] });
await reg(tk[1], 2, { estado: 'video_pendiente', prioridad: 'media', solicitud: '¿está disponible?', solicitudes: [] });
await reg(tk[2], 3, { estado: 'envio_fallido', prioridad: 'alta', solicitud: '¿qué precio tiene la leva?', solicitudes: [{ pieza: 'Eje de levas', moto: 'Pasola' }] });
await reg(tk[3], 4, { estado: 'compromiso_vencido', prioridad: 'alta', solicitud: 'quedaron en avisarme', solicitudes: [{ pieza: 'Amortiguador', moto: 'Loncin Pruss 200' }], sugerencia: { texto: 'El amortiguador que te mencionamos sigue agotado. ¿Quieres que te avisemos cuando llegue?' }, hallazgos: [{ pieza: 'Amortiguador', codigo: 'P-3', descripcion: 'AMORTIGUADOR DE PRUEBA', existencia: 0 }] });
await reg(wa[0], 5, { estado: 'esperando_precio', prioridad: 'media', solicitud: 'precio de la goma', solicitudes: [{ pieza: 'Goma', moto: null }] });
await rpc('luna326_video_proponer', { p_tenant: M, p: { canal: 'tiktok', publicacion_id: '9000000003000', pieza: 'aro', dijo: '¿Qué precio tiene solo el aro?', evidencia: { mensaje_id: m(6) } } });
// ── Servidor ──
const llamadas = [], prohibidos = [], LECTURA = new Set(['luna326_oportunidades', 'luna326_videos', 'luna31_panel', 'luna31_productos', 'get_productos_paginados', 'luna31_conflictos']), ESCRIBE = new Set(['luna326_oportunidad_accion', 'luna326_video_decidir']);
let cola = Promise.resolve(), sinMigracion = false;
const atender = async ({ rpc: n, args, uid, prohibido }) => {
  if (prohibido) { prohibidos.push(prohibido); return { data: null, error: { message: 'prohibido' } }; }
  llamadas.push(n);
  if (!LECTURA.has(n) && !ESCRIBE.has(n)) { prohibidos.push(n); return { data: null, error: { message: 'no permitido en el banco: ' + n } }; }
  if (sinMigracion && n.startsWith('luna326')) return { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } };
  if (n === 'luna31_panel') return { data: { config: { conocimiento_modo: 'desactivado' }, reales_aprobados: 1 }, error: null };
  if (n === 'luna31_conflictos') return { data: [], error: null };
  if (n === 'luna31_productos' || n === 'get_productos_paginados') return { data: (await q(`select id producto_id, id, codigo, descripcion, 1000 precio, 2 existencia from public.productos where tenant_id = '${M}' and (descripcion ilike $1 or codigo ilike $1) order by codigo`, [`%${args.p_buscar || args.p_search_term}%`])), error: null };
  await como(U[uid], uid === 'ajeno' ? O : M); try { await db.exec('set role authenticated'); const ks = Object.keys(args); const r = await db.query(`select public.${n}(${ks.map((k, i) => `${k} => $${i + 1}`).join(', ')}) r`, ks.map((k) => (Array.isArray(args[k]) ? JSON.stringify(args[k]) : args[k]))); return { data: r.rows[0].r, error: null }; }
  catch (e) { return { data: null, error: { code: e.code, message: e.message } }; } finally { await db.exec('reset role'); }
};
mkdirSync(join(TMP, 'env'));
const vite = await createServer({ configFile: false, root: RAIZ, envDir: join(TMP, 'env'), cacheDir: join(TMP, 'vite'), logLevel: 'error', server: { port: 0, host: '127.0.0.1', hmr: false, watch: null }, optimizeDeps: { entries: ['scripts/luna326a/interfaz/pagina.jsx'] },
  resolve: { alias: [{ find: '@/lib/customSupabaseClient', replacement: join(AQUI, 'cliente-falso.js') }, { find: '@/contexts/PanelContext', replacement: join(AQUI, 'paneles-falsos.js') }, { find: '@', replacement: join(RAIZ, 'src') }] },
  plugins: [react(), { name: 'banco', configureServer(s) { s.middlewares.use('/banco', (req, res) => { let b = ''; req.on('data', (x) => { b += x; }); req.on('end', () => { cola = cola.then(() => atender(JSON.parse(b))).then((r) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(r)); }, (e) => { res.statusCode = 500; res.end(String(e)); }); }); });
    s.middlewares.use('/pagina', async (req, res) => { res.setHeader('content-type', 'text/html'); res.end(await s.transformIndexHtml('/pagina', '<!doctype html><html lang="es"><meta charset="utf-8"><body><div id="root"></div><script type="module" src="/scripts/luna326a/interfaz/pagina.jsx"></script></body></html>')); }); } }] });
await vite.listen(); const URL0 = `http://127.0.0.1:${vite.httpServer.address().port}/pagina`;
// ── Chrome por CDP ──
const chrome = spawn(process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${join(TMP, 'perfil')}`, '--no-first-run', '--disable-background-networking', '--disable-component-update', '--disable-sync', '--window-size=1200,900', 'about:blank'], { stdio: 'ignore' });
const dormir = (ms) => new Promise((s) => setTimeout(s, ms)), pf = join(TMP, 'perfil', 'DevToolsActivePort'); for (let i = 0; i < 100 && !existsSync(pf); i++) await dormir(200);
const puerto = readFileSync(pf, 'utf8').split('\n')[0], pag = (await (await fetch(`http://127.0.0.1:${puerto}/json`)).json()).find((x) => x.type === 'page');
const ws = new WebSocket(pag.webSocketDebuggerUrl); await new Promise((s) => { ws.onopen = s; }); let nid = 0; const esperan = new Map(), externos = [], consola = [];
ws.onmessage = (e) => { const d = JSON.parse(e.data); if (d.id) { esperan.get(d.id)?.(d); esperan.delete(d.id); return; }
  if (d.method === 'Fetch.requestPaused') { const u = new URL(d.params.request.url), local = u.hostname === '127.0.0.1' || ['data:', 'blob:'].includes(u.protocol); if (!local) externos.push(u.origin); cdp(local ? 'Fetch.continueRequest' : 'Fetch.failRequest', { requestId: d.params.requestId, ...(local ? {} : { errorReason: 'BlockedByClient' }) }); }
  if (d.method === 'Runtime.exceptionThrown') consola.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text); };
const cdp = (method, params = {}) => new Promise((s) => { const id = ++nid; esperan.set(id, s); ws.send(JSON.stringify({ id, method, params })); });
const js = async (x) => { const r = await cdp('Runtime.evaluate', { expression: `(async () => { ${x} })()`, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description); return r.result?.result?.value; };
const hasta = async (x, ms = 20000) => { const t = Date.now(); let v; while (Date.now() - t < ms) { try { v = await js(`const v = (${x}); return typeof v === "string" ? v : !!v`); } catch { v = null; } if (v) return v; await dormir(120); } return null; };
await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `window.F = (t) => [...document.querySelectorAll('[data-oportunidad]')].find((x) => x.querySelector('p').textContent.includes(t)); window.B = (r, t) => [...r.querySelectorAll('button')].find((x) => x.textContent.trim() === t); window.P = (e, v) => { const p = e.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(p, 'value').set.call(e, v); e.dispatchEvent(new Event(e.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); return true; }; window.L = (t) => document.querySelector('[aria-label="' + t + '"]'); window.prompt = () => 'aro';` });
const ir = async (u, extra = '') => { await cdp('Page.navigate', { url: `${URL0}?u=${u}${extra}` }); return hasta(extra.includes('videos') ? `document.querySelector('nav')` : `document.querySelector('[aria-label="Canal"]')`, 60000); };
const foto = async (n) => { const h = await js('return document.documentElement.scrollHeight'); await cdp('Emulation.setDeviceMetricsOverride', { width: 1100, height: Math.min(1800, Math.max(500, h)), deviceScaleFactor: 1, mobile: false }); await dormir(250); const r = await cdp('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(EV, n), Buffer.from(r.result.data, 'base64')); };
const cuantas = () => js(`return document.querySelectorAll('[data-oportunidad]').length`), alerta = () => hasta(`document.querySelector('[role=alert]')?.textContent`, 4000);
try {
  ok('abre la bandeja con las solicitudes', await ir('supervisor') && await hasta(`document.querySelectorAll('[data-oportunidad]').length === 6`), await cuantas()); await foto('bandeja-abiertas.png');
  ok('dos piezas de una conversación = dos filas', await js(`return !!F('Farol') && !!F('Botella')`));
  await js(`P(L('Canal'), 'whatsapp')`); ok('filtra por canal', await hasta(`document.querySelectorAll('[data-oportunidad]').length === 1 && F('Goma')`)); await js(`P(L('Canal'), '')`);
  await js(`P(L('Estado'), 'envio_fallido')`); ok('filtra por estado (envío fallido)', await hasta(`document.querySelectorAll('[data-oportunidad]').length === 1 && F('Eje de levas')`)); await js(`P(L('Estado'), 'esperando_identificacion')`); ok('videos sin identificar', await hasta(`document.querySelectorAll('[data-oportunidad]').length === 1 && F('Pieza sin identificar')`)); await js(`P(L('Estado'), 'compromiso_pendiente')`);
  ok('compromisos, con la sugerencia de Luna', await hasta(`document.querySelectorAll('[data-oportunidad]').length === 1 && F('Amortiguador').textContent.includes('Luna sugiere')`)); await js(`P(L('Estado'), 'abiertas')`);
  await js(`P(F('Farol').querySelector('[aria-label="Responsable"]'), '${U.vendedorA}')`); ok('asigna un vendedor', await hasta(`F('Farol').querySelector('[aria-label="Responsable"]').value === '${U.vendedorA}' && !F('Farol').querySelector('[aria-label="Responsable"]').disabled`));
  await ir('supervisor'); ok('al recargar sigue asignada', await hasta(`F('Farol')?.querySelector('[aria-label="Responsable"]').value === '${U.vendedorA}'`));
  await js(`P(F('Farol').querySelector('[aria-label="Responsable"]'), '${U.vendedorB}')`); ok('cambia el responsable', await hasta(`F('Farol').querySelector('[aria-label="Responsable"]').value === '${U.vendedorB}'`));
  await js(`B(F('Amortiguador'), 'Buscar en inventario').click()`); ok('busca en el inventario (solo lectura) y avisa que hay que confirmar', await hasta(`F('Amortiguador').textContent.includes('ARO DE PRUEBA 17') && F('Amortiguador').textContent.includes('Confirma que le sirva')`)); await foto('bandeja-detalle.png');
  await js(`B(F('Amortiguador'), 'Abrir conversación').click()`); ok('abre la conversación correcta', (await js('return window.__abierto'))?.datos?.conversationId === tk[3].id);
  await ir('vendedorA'); ok('vendedor: ve, pero no asigna a otros ni descarta', await hasta(`F('Farol') && !L('Responsable') && !B(document, 'Descartar')`)); ok('vendedor: lo de otra persona no lo puede cerrar', await js(`return !B(F('Farol'), 'Marcar resuelta') && !!B(F('Botella'), 'Marcar resuelta')`)); await foto('bandeja-vendedor.png');
  await js(`B(F('Botella'), 'Tomarla').click()`); ok('vendedor toma una sin dueño', await hasta(`F('Botella').textContent.includes('Vendedor A (prueba)')`));
  await js(`B(F('Botella'), 'Marcar resuelta').click()`); await hasta(`L('Motivo')`); ok('sin motivo no se puede guardar', await js(`return B(F('Botella'), 'Guardar').disabled`)); await js(`P(L('Motivo'), 'Se le consiguió con el suplidor')`); await hasta(`!B(F('Botella'), 'Guardar').disabled`); await js(`B(F('Botella'), 'Guardar').click()`); ok('resuelta: sale de las abiertas', await hasta(`!F('Botella')`));
  await ir('vendedorA'); await js(`P(L('Estado'), 'resuelta')`); ok('al recargar sigue resuelta, con quién y motivo', await hasta(`F('Botella')?.textContent.includes('Se le consiguió con el suplidor') && F('Botella').textContent.includes('Vendedor A (prueba)')`));
  await js(`B(F('Botella'), 'Ver detalle').click()`); ok('el historial cuenta lo que pasó', await hasta(`F('Botella').textContent.includes('La tomó') && F('Botella').textContent.includes('Creada')`)); await foto('bandeja-resuelta.png');
  await js(`B(F('Botella'), 'Reabrir').click()`); await hasta(`!F('Botella')`); await ir('vendedorA'); ok('reabierta y se conserva al recargar', await hasta(`!!F('Botella')`));
  await db.exec(`update luna_prod.oportunidades set responsable = '${U.vendedorB}' where pieza = 'Botella'`); await js(`B(F('Botella'), 'Marcar resuelta').click()`); await hasta(`L('Motivo')`); await js(`P(L('Motivo'), 'x')`); await hasta(`!B(F('Botella'), 'Guardar').disabled`); await js(`B(F('Botella'), 'Guardar').click()`); ok('si otra persona la tomó mientras tanto, la base lo rechaza y se ve el aviso', /otra persona/.test(await alerta() || ''));
  await ir('ajeno'); ok('otra empresa: bandeja vacía', await cuantas() === 0 && !!(await hasta(`document.body.textContent.includes('No hay solicitudes')`)));
  // Videos
  const verVideos = async (u) => { await ir(u, '&v=videos'); await js(`B(document, 'Videos de clientes').click()`); };
  await verVideos('admin'); ok('Luna pregunta por el video y muestra lo que dijo el cliente', await hasta(`document.querySelector('[data-video]')?.textContent.includes('¿A qué producto del inventario corresponde') && document.querySelector('[data-video]').textContent.includes('solo el aro')`));
  ok('la propuesta no viene aprobada', await js(`return document.querySelector('[data-video]').textContent.includes('sin confirmar') && B(document.querySelector('[data-video]'), 'Aprobar').disabled`));
  const elegir = async (texto, cod) => { await js(`P(document.querySelector('[data-video] input[placeholder^="Buscar"]'), '${texto}')`); await hasta(`!B(document.querySelector('[data-video]'), 'Buscar').disabled`); await js(`B(document.querySelector('[data-video]'), 'Buscar').click()`); await hasta(`[...document.querySelectorAll('[data-video] li')].some((x) => x.textContent.includes('${cod}'))`); await js(`B([...document.querySelectorAll('[data-video] li')].find((x) => x.textContent.includes('${cod}')), 'Elegir').click()`); return hasta(`document.querySelector('[data-video]').textContent.includes('Quitar')`); };
  await elegir('aro', 'P-1'); await foto('videos-pregunta.png'); await js(`B(document.querySelector('[data-video]'), 'Aprobar').click()`); ok('aprobado: sale de los pendientes', await hasta(`document.body.textContent.includes('No hay videos en esta lista')`));
  await verVideos('admin'); await hasta(`L('Estado de los videos')`); await js(`P(L('Estado de los videos'), 'identificada')`); ok('al recargar sigue identificado', await hasta(`document.querySelector('[data-video]')?.textContent.includes('P-1')`));
  await js(`B(document.querySelector('[data-video]'), 'Quitar').click()`); await hasta(`!document.querySelector('[data-video]').textContent.includes('Quitar')`); await elegir('aro', 'P-2'); await foto('videos-correccion.png'); await js(`B(document.querySelector('[data-video]'), 'Guardar corrección').click()`); await dormir(800);
  const as = (await rpc('luna326_video', { p_tenant: M, p_canal: 'tiktok', p_publicacion: '9000000003000' })).asociaciones; ok('corregido: Luna recupera solo el producto correcto', as.length === 1 && as[0].codigo === 'P-2' && as[0].estado === 'aprobada', as);
  sinMigracion = true; await cdp('Page.navigate', { url: `${URL0}?u=vendedorA` }); ok('sin la migración, un vendedor no ve nada roto', await hasta(`document.body.textContent.includes('Banco local') && !document.querySelector('[role=alert]') && !document.querySelector('details')`)); sinMigracion = false;
  ok('cero llamadas comerciales o de envío', prohibidos.length === 0, prohibidos); const fuera = [...new Set(externos)].filter((x) => x !== 'https://fonts.googleapis.com'); ok('cero conexiones fuera de esta máquina (la hoja de estilos pide su tipografía a Google Fonts: bloqueada)', fuera.length === 0, fuera); ok('cero errores de la página', consola.length === 0, consola.slice(0, 3));
} finally { try { ws.close(); } catch { /* ya cerrado */ } chrome.kill(); await vite.close(); }
const n = R.filter((x) => x.ok).length; console.log(`${n}/${R.length}`);
writeFileSync(join(EV, 'interfaz-local.json'), JSON.stringify({ donde: 'Chrome sin ventana, 127.0.0.1, Postgres desechable, datos inventados', rpc_usadas: [...new Set(llamadas)], intentos_externos_bloqueados: [...new Set(externos)], aprobadas: n, total: R.length, pruebas: R }, null, 1) + '\n'); process.exit(n === R.length ? 0 : 1);
