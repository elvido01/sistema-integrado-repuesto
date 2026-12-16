// Etapa 2.7.7 — pruebas sobre PostgreSQL 17 real (aislado, temporal) con
// proveedor de mensajería FALSO. Ningún envío real, ningún dato real.
//   node scripts/probar-luna277.mjs
// Evidencia: docs/evidencias/luna277/*.json (sin datos personales).
//
// Grupos: A aprobación/modo · B supervisor comercial · C creación temprana ·
//         D consentimiento · E ventas de contado · F después de la reserva ·
//         G permisos/multiempresa/config · S estrés y casos límite.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { iniciarBanco, proveedorFalso, A, B, ADMIN_A, ADMIN_B, VENDEDOR_A, T, H, iso } from './luna27/banco.mjs';
import { ejecutarLote } from '../supabase/functions/_shared/seguimientoLuna.mjs';

const MIN = 60000;
const b = await iniciarBanco();
await b.usarPrecioDeProduccion();
const q = (s, a) => b.q(s, a);
const fila = async (s, a) => (await q(s, a)).rows[0];

// ── Conteo de TODAS las categorías de resultado (sin ocultar nada) ─────────
const cuenta = {
  rechazo_correcto: 0,          // el sistema dijo «no» y la prueba lo esperaba
  error_tecnico: 0,             // excepción inesperada (la prueba falla)
  peticion_fallida: 0,          // una RPC lanzó error
  reserva_concedida: 0,
  reserva_negada: 0,
  cancelado_antes_de_transmitir: 0,
  intento_transmision: 0,       // llamadas al proveedor FALSO
  envio_simulado_confirmado: 0, // el proveedor falso devolvió id
  incierto: 0,
  rechazado_proveedor: 0,
};
const conteoLotes = {};

async function rpc(nombre, args) {
  try {
    const r = await b.rpcServicio(nombre, args);
    if (nombre === 'luna27_reservar') { if (r?.intento) cuenta.reserva_concedida++; else cuenta.reserva_negada++; }
    if (nombre === 'luna27_preparar' && r && r.ok === false) cuenta.cancelado_antes_de_transmitir++;
    return r;
  } catch (e) {
    cuenta.peticion_fallida++;
    throw e;
  }
}
function lote(prov, extra = {}) {
  return ejecutarLote({
    rpc, envioReal: true, ms: 200,
    enviar: (x) => { cuenta.intento_transmision++; return prov.enviar(x); },
    historial: (x) => prov.historial(x), ...extra,
  }).then((r) => {
    for (const [k, v] of Object.entries(r.conteo ?? {})) conteoLotes[k] = (conteoLotes[k] || 0) + v;
    if (r.conteo?.enviado) cuenta.envio_simulado_confirmado += r.conteo.enviado;
    if (r.conteo?.incierto) cuenta.incierto += r.conteo.incierto;
    if (r.conteo?.rechazado_proveedor) cuenta.rechazado_proveedor += r.conteo.rechazado_proveedor;
    return r;
  });
}
async function rechaza(fn, patron) {
  let msg = null;
  try { await fn(); } catch (e) { msg = String(e.message); }
  if (msg === null) throw new Error('se esperaba un rechazo y la operación pasó');
  if (patron && !patron.test(msg)) throw new Error('rechazo con otro error: ' + msg);
  cuenta.rechazo_correcto++;
  return msg;
}

// ── Atajos ────────────────────────────────────────────────────────────────
const comoAdmin = (sql, args, u = ADMIN_A) => b.comoUsuario(u, sql, args);
const accion = (opp, acc, datos = {}, u = ADMIN_A) =>
  comoAdmin('select public.luna27_accion($1, $2, $3::jsonb) r', [opp, acc, JSON.stringify(datos)], u);
const config = (p, u = ADMIN_A) => comoAdmin('select public.luna27_config_guardar($1::jsonb) r', [JSON.stringify(p)], u);
const pausa = (v, motivo = 'prueba', u = ADMIN_A) => comoAdmin('select public.luna27_pausa($1, $2) r', [v, motivo], u);
const panel = (filtros = {}, u = ADMIN_A, estado = null) =>
  comoAdmin('select public.luna27_panel(null, null, null, $1, $2::jsonb) r', [estado, JSON.stringify(filtros)], u);
const reservar = (id) => rpc('luna27_reservar', { p_oportunidad: id });
const preparar = (i) => rpc('luna27_preparar', { p_intento: i });
const oppDe = (c) => (c.ficha ? b.opp(c.ficha) : fila('select * from luna_privada.oportunidades_27 where precio_msg = $1', [c.precioMsg]));
const aprobaciones = (opp) => q('select * from luna_privada.aprobaciones_27 where oportunidad = $1 order by creado, id', [opp]).then((r) => r.rows);
const intentosDe = (opp) => q('select * from luna_privada.intentos_27 where oportunidad = $1 order by reservado, id', [opp]).then((r) => r.rows);
const version = async () => Number((await fila(`select version from luna_privada.config_27 where empresa = $1`, [A])).version);
const detectar = () => fila('select luna_privada.detectar_277() r').then((x) => x.r);
const encenderDeteccion = (desdeMs = T - 72 * H) => q('update luna_privada.config_27 set deteccion_desde = $1 where empresa = $2', [iso(desdeMs), A]);
const sup = (t, p = null) => fila('select luna_privada.supervisor_277($1, $2) r', [t, p]).then((x) => x.r);
const clasificar = (t) => fila('select luna_privada.clasificar_consentimiento_277($1) r', [t]).then((x) => x.r);
const producto = async (empresa = A, nombre = 'Pieza de prueba') =>
  (await fila('insert into productos(tenant_id, descripcion) values ($1, $2) returning id', [empresa, nombre])).id;
const msg = (empresa, chat, sender, texto, ms, extra = {}) => fila(
  `insert into sales_messages(tenant_id, conversation_id, sender_type, status, message_text, message_type, raw_data, created_at)
   values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
  [empresa, chat, sender, extra.status ?? (sender === 'user' ? 'received' : 'sent'), texto, extra.tipo ?? 'text',
   extra.raw === undefined ? null : JSON.stringify(extra.raw), iso(ms)]).then((x) => x.id);

/** Oportunidad lista para enviar (modo dado, envío autorizado SOLO en el banco). */
async function lista(modo = 'automatico', o = {}) {
  await b.permitirEnvio(modo);
  const c = await b.caso(o);
  await b.evaluar();
  return { c, o: await oppDe(c) };
}

/** Cotización detectada desde el mensaje (sin ficha): la arma el banco compartido. */
const casoMensaje = (o) => b.casoMensaje(o);

// ── Registro de resultados ────────────────────────────────────────────────
const resultados = [];
const inicio = Date.now();
async function prueba(grupo, id, nombre, fn, { sinReset = false } = {}) {
  if (!sinReset) await b.reset();
  if (!sinReset) await b.usarPrecioDeProduccion();
  const t0 = Date.now();
  try {
    const detalle = await fn();
    resultados.push({ grupo, id, nombre, ok: true, ms: Date.now() - t0, detalle: detalle ?? null });
    console.log(`✔ ${grupo}${String(id).padStart(2, '0')} ${nombre}`);
  } catch (e) {
    cuenta.error_tecnico++;
    resultados.push({ grupo, id, nombre, ok: false, ms: Date.now() - t0, error: String(e.message).slice(0, 400) });
    console.log(`✘ ${grupo}${String(id).padStart(2, '0')} ${nombre}: ${e.message}`);
  }
}

// ═════════════════════════════════════════════════════════════════════════
// A. Aprobación y modo (corrección crítica 1)
// ═════════════════════════════════════════════════════════════════════════
/** Los pasos EXACTOS del hallazgo de Codex. */
async function reproCodex(banco) {
  await banco.reset();
  await banco.permitirEnvio('automatico');
  const c = await banco.caso();
  await banco.evaluar();
  const antes = await banco.opp(c.ficha);
  await banco.comoUsuario(ADMIN_A, `select public.luna27_config_guardar('{"modo":"aprobacion"}'::jsonb) r`);
  await banco.evaluar();
  const despues = await banco.opp(c.ficha);
  const reserva = await banco.rpcServicio('luna27_reservar', { p_oportunidad: antes.id });
  return {
    antes: { estado: antes.estado, decidido_por: antes.decidido_por },
    despues: { estado: despues.estado, decidido_por: despues.decidido_por },
    reserva: reserva?.intento ? 'concedida' : 'negada',
  };
}

const viejo = await iniciarBanco({ sin277: true });
await prueba('A', 1, 'Hallazgo de Codex reproducido en la 2.7 (sin corrección): la reserva pasa sin aprobación humana', async () => {
  const r = await reproCodex(viejo);
  assert.equal(r.antes.estado, 'aprobado');
  assert.equal(r.despues.estado, 'aprobado');
  assert.equal(r.despues.decidido_por, null);
  assert.equal(r.reserva, 'concedida', 'si la 2.7 ya negara la reserva, la reproducción no sería fiel');
  return { version: '2.7', ...r, conclusion: 'fallo reproducido' };
});
await viejo.cerrar();

await prueba('A', 2, 'Mismo hallazgo en la 2.7.7: al pasar a manual queda pendiente y la reserva se niega', async () => {
  const r = await reproCodex(b);
  assert.equal(r.antes.estado, 'aprobado');
  assert.equal(r.antes.decidido_por, null);
  assert.equal(r.despues.estado, 'pendiente_aprobacion');
  assert.equal(r.reserva, 'negada');
  const o = await fila('select * from luna_privada.oportunidades_27');
  const ap = await aprobaciones(o.id);
  assert.ok(ap.length >= 1 && ap.every((a) => a.tipo === 'automatica' && a.revocada_en));
  assert.ok(ap.some((a) => a.revocada_motivo === 'cambio_configuracion'));
  const prov = proveedorFalso();
  await lote(prov);
  assert.equal(prov.envios, 0);
  return { version: '2.7.7', ...r, aprobaciones_automaticas_revocadas: ap.length, conclusion: 'corregido' };
});

await prueba('A', 3, 'Estado «aprobado» forzado a mano en modo manual: la reserva exige aprobación humana', async () => {
  await reproCodex(b);
  await q(`update luna_privada.oportunidades_27 set estado = 'aprobado'`);
  const o = await fila('select * from luna_privada.oportunidades_27');
  assert.equal(await reservar(o.id), null);
  const ev = await fila(`select motivo from luna_privada.eventos_27 where tipo = 'reserva_negada' order by id desc limit 1`);
  assert.equal(ev.motivo, 'sin_aprobacion_humana');
  assert.equal((await b.opp(o.ficha)).estado, 'pendiente_aprobacion');
  assert.equal((await intentosDe(o.id)).length, 0);
  return { motivo: ev.motivo };
});

await prueba('A', 4, 'Aprobación humana → reserva → preparar → envío al proveedor falso; la aprobación queda usada', async () => {
  const { o } = await lista('aprobacion');
  assert.equal(o.estado, 'pendiente_aprobacion');
  const r = await accion(o.id, 'aprobar');
  assert.equal(r.estado, 'aprobado');
  const prov = proveedorFalso();
  await lote(prov);
  assert.equal(prov.envios, 1);
  const [ap] = await aprobaciones(o.id);
  const [it] = await intentosDe(o.id);
  assert.equal(ap.tipo, 'humana'); assert.equal(ap.usuario, ADMIN_A);
  assert.ok(ap.usada_en); assert.equal(ap.intento, it.id); assert.equal(it.aprobacion_id, ap.id);
  assert.equal(it.estado, 'enviado');
  return { aprobacion: ap.tipo, intento: it.estado };
});

await prueba('A', 5, 'La aprobación guarda aprobador, hora, empresa, oportunidad, mensaje, teléfono, alcance, origen y versión', async () => {
  const { o } = await lista('aprobacion');
  await accion(o.id, 'aprobar');
  const [ap] = await aprobaciones(o.id);
  for (const k of ['empresa', 'oportunidad', 'tipo', 'origen', 'usuario', 'creado', 'huella', 'mensaje', 'telefono',
    'precio_msg', 'consentimiento_id', 'alcance', 'modo', 'config_version', 'vence']) assert.ok(ap[k] !== null, k);
  assert.equal(ap.empresa, A); assert.equal(ap.origen, 'bandeja'); assert.equal(ap.modo, 'aprobacion');
  assert.equal(Number(ap.config_version), await version());
  assert.equal(new Date(ap.vence) - new Date(ap.creado), 4 * H);
  const o2 = await b.opp(o.ficha);
  assert.equal(ap.mensaje, o2.mensaje); assert.equal(ap.telefono, o2.telefono);
  return { campos: 15, vence_horas: 4 };
});

await prueba('A', 6, 'La aprobación vence (configurable, 1 h): después no se reserva', async () => {
  await b.permitirEnvio('aprobacion');
  await config({ aprobacion_horas: 1 });
  const c = await b.caso();
  await b.evaluar();
  const o = await b.opp(c.ficha);
  await accion(o.id, 'aprobar');
  await b.reloj(T + 61 * MIN);
  await b.evaluar();
  assert.equal((await b.opp(c.ficha)).estado, 'pendiente_aprobacion');
  assert.equal(await reservar(o.id), null);
  return { estado: 'pendiente_aprobacion' };
});

await prueba('A', 7, 'Automático → manual con una reserva pendiente: la reserva se cancela y no se transmite', async () => {
  const { o } = await lista('automatico');
  const r = await reservar(o.id);
  assert.ok(r?.intento);
  await config({ modo: 'aprobacion' });
  const [it] = await intentosDe(o.id);
  assert.equal(it.estado, 'cancelado'); assert.equal(it.cancelado_motivo, 'cambio_configuracion');
  const p = await preparar(r.intento);
  assert.equal(p.ok, false); assert.equal(p.motivo, 'estado_cancelado');
  assert.equal((await b.opp(o.ficha)).estado, 'pendiente_aprobacion');
  const ev = await fila(`select datos from luna_privada.eventos_27 where tipo = 'invalidacion' order by id desc limit 1`);
  assert.equal(ev.datos.reservas, 1);
  return { invalidacion: ev.datos };
});

await prueba('A', 8, 'Manual → simulación: la aprobación humana se revoca y nada queda por enviar', async () => {
  const { o } = await lista('aprobacion');
  await accion(o.id, 'aprobar');
  await config({ modo: 'simulacion' });
  const [ap] = await aprobaciones(o.id);
  assert.ok(ap.revocada_en); assert.equal(ap.revocada_motivo, 'cambio_configuracion');
  assert.equal((await b.opp(o.ficha)).estado, 'evaluado');
  const pe = await rpc('luna27_por_enviar', {});
  assert.equal(pe.enviar.length, 0);
  assert.equal(await reservar(o.id), null);
  return { aprobacion: 'revocada' };
});

await prueba('A', 9, 'Manual → automático: la aprobación humana de la otra configuración no se reutiliza', async () => {
  const { o } = await lista('aprobacion');
  await accion(o.id, 'aprobar');
  const v1 = await version();
  await config({ modo: 'automatico' });
  await b.evaluar();
  const ap = await aprobaciones(o.id);
  const humana = ap.find((a) => a.tipo === 'humana');
  const auto = ap.find((a) => a.tipo === 'automatica' && !a.revocada_en);
  assert.ok(humana.revocada_en);
  assert.ok(auto); assert.ok(Number(auto.config_version) > v1);
  return { humana: 'revocada', automatica_nueva_version: Number(auto.config_version) };
});

await prueba('A', 10, 'Pausa de emergencia con reserva: se cancela; al reanudar hace falta aprobar otra vez', async () => {
  const { o } = await lista('aprobacion');
  await accion(o.id, 'aprobar');
  const r = await reservar(o.id);
  assert.ok(r?.intento);
  await pausa(true, 'emergencia de prueba');
  assert.equal((await intentosDe(o.id))[0].estado, 'cancelado');
  assert.ok((await aprobaciones(o.id))[0].revocada_en);
  await pausa(false);
  await b.evaluar();
  assert.equal((await b.opp(o.ficha)).estado, 'pendiente_aprobacion');
  assert.equal(await reservar(o.id), null);
  return { tras_reanudar: 'pendiente_aprobacion' };
});

await prueba('A', 11, 'Editar el mensaje revoca la aprobación; la nueva aprobación respalda el texto nuevo', async () => {
  const { o } = await lista('aprobacion');
  await accion(o.id, 'aprobar');
  // 2.8.1-B: solo plantillas de la biblioteca; se edita eligiendo P3 (ajuste documentado en el informe 2.8.1/2.8.2).
  const nuevo = b.con2812 ? '¡Hola! Queríamos saber si pudo resolver con su consulta. Estamos a su disposición para ayudarle.'
    : '¡Saludos! ¿Pudo resolver con lo que buscaba? Si todavía lo necesita, aquí seguimos a la orden.';
  await accion(o.id, 'editar', b.con2812 ? { plantilla: 'P3' } : { mensaje: nuevo });
  const ap1 = await aprobaciones(o.id);
  assert.ok(ap1[0].revocada_en); assert.equal(ap1[0].revocada_motivo, 'mensaje_editado');
  assert.equal((await b.opp(o.ficha)).estado, 'pendiente_aprobacion');
  await accion(o.id, 'aprobar');
  const ap2 = (await aprobaciones(o.id)).find((a) => !a.revocada_en);
  assert.equal(ap2.mensaje, nuevo); assert.notEqual(ap2.huella, ap1[0].huella);
  return { ok: true };
});

await prueba('A', 12, 'Cambiar el teléfono del chat después de aprobar revoca la aprobación', async () => {
  const { c, o } = await lista('aprobacion');
  await accion(o.id, 'aprobar');
  await q(`update sales_conversations set customer_phone = '8295550111' where id = $1`, [c.chat]);
  await b.evaluar();
  const [ap] = await aprobaciones(o.id);
  assert.ok(ap.revocada_en);
  assert.notEqual((await b.opp(c.ficha)).estado, 'aprobado');
  return { motivo: ap.revocada_motivo };
});

await prueba('A', 13, 'Cambiar el cliente vinculado después de aprobar revoca la aprobación', async () => {
  const { c, o } = await lista('aprobacion');
  await accion(o.id, 'aprobar');
  const otro = (await fila(`insert into clientes(tenant_id, nombre, telefono) values ($1, 'Otro cliente', '8495550000') returning id`, [A])).id;
  await accion(o.id, 'vincular', { cliente_id: otro, nota: 'prueba' });
  const [ap] = await aprobaciones(o.id);
  assert.ok(ap.revocada_en);
  assert.notEqual((await b.opp(c.ficha)).estado, 'aprobado');
  return { motivo: ap.revocada_motivo };
});

await prueba('A', 14, 'Revocar el consentimiento después de aprobar revoca la aprobación', async () => {
  const { c, o } = await lista('aprobacion');
  await accion(o.id, 'aprobar');
  await accion(o.id, 'revocar_consentimiento', { motivo: 'el cliente lo pidió' });
  const [ap] = await aprobaciones(o.id);
  assert.ok(ap.revocada_en);
  const o2 = await b.opp(c.ficha);
  assert.notEqual(o2.estado, 'aprobado'); assert.equal(o2.motivo, 'sin_consentimiento');
  return { motivo: ap.revocada_motivo };
});

await prueba('A', 15, 'Cambiar el producto cotizado después de aprobar revoca la aprobación', async () => {
  const { c, o } = await lista('aprobacion');
  await accion(o.id, 'aprobar');
  const p = await producto();
  await q('update crm_seguimiento set producto_id = $1 where id = $2', [p, c.ficha]);
  await b.evaluar();
  const [ap] = await aprobaciones(o.id);
  assert.ok(ap.revocada_en);
  return { motivo: ap.revocada_motivo };
});

await prueba('A', 16, 'Una cotización nueva en el chat después de aprobar cierra y revoca', async () => {
  const { c, o } = await lista('aprobacion');
  await accion(o.id, 'aprobar');
  await msg(A, c.chat, 'agent', 'Le hago la cotización nueva: RD$ 1,300', T - 10 * MIN);
  await b.evaluar();
  const [ap] = await aprobaciones(o.id);
  assert.ok(ap.revocada_en); assert.match(ap.revocada_motivo, /^cierre_/);
  assert.equal((await b.opp(c.ficha)).estado, 'descartado');
  return { motivo: ap.revocada_motivo };
});

await prueba('A', 17, 'Un vendedor (no administrador) no puede aprobar por RPC directa', async () => {
  const { o } = await lista('aprobacion');
  await rechaza(() => accion(o.id, 'aprobar', {}, VENDEDOR_A), /Solo administrador/);
  assert.equal((await aprobaciones(o.id)).length, 0);
  return { rechazado: true };
});

await prueba('A', 18, 'El administrador de otra empresa no puede aprobar', async () => {
  const { o } = await lista('aprobacion');
  await rechaza(() => accion(o.id, 'aprobar', {}, ADMIN_B), /No existe en esta empresa/);
  assert.equal((await aprobaciones(o.id)).length, 0);
  return { rechazado: true };
});

await prueba('A', 19, 'Usuario de la app: no puede reservar/preparar ni escribir aprobaciones', async () => {
  const { o } = await lista('aprobacion');
  await rechaza(() => comoAdmin('select public.luna27_preparar(gen_random_uuid(), gen_random_uuid()) r'), /permission denied|Llave/);
  await rechaza(() => comoAdmin('select public.luna27_reservar(gen_random_uuid(), $1) r', [o.id]), /permission denied|Llave/);
  await rechaza(() => comoAdmin(`insert into luna_privada.aprobaciones_27(empresa, oportunidad, tipo, origen, usuario, creado, huella,
      mensaje, modo, config_version, vence) values ($1, $2, 'humana', 'bandeja', $3, now(), 'x', 'x', 'aprobacion', 1, now()) returning 1 r`,
    [A, o.id, ADMIN_A]), /permission denied/);
  return { rechazos: 3 };
});

await prueba('A', 20, 'Cambio de modo hecho a mano por SQL también invalida (disparador en la tabla)', async () => {
  const { o } = await lista('automatico');
  assert.equal(o.estado, 'aprobado');
  const v1 = await version();
  await q(`update luna_privada.config_27 set modo = 'aprobacion' where empresa = $1`, [A]);
  assert.equal(await version(), v1 + 1);
  assert.equal((await b.opp(o.ficha)).estado, 'pendiente_aprobacion');
  assert.ok((await aprobaciones(o.id)).every((a) => a.revocada_en));
  return { version: v1 + 1 };
});

await prueba('A', 21, 'En simulación no se aprueba nada', async () => {
  const c = await b.caso();
  await b.evaluar();
  const o = await b.opp(c.ficha);
  await rechaza(() => accion(o.id, 'aprobar'), /no se aprueba/);
  assert.equal((await aprobaciones(o.id)).length, 0);
  return { rechazado: true };
});

await prueba('A', 22, 'Una aprobación usada no se reutiliza para un segundo envío', async () => {
  const { o } = await lista('aprobacion');
  await accion(o.id, 'aprobar');
  const prov = proveedorFalso();
  await lote(prov);
  await q(`update luna_privada.oportunidades_27 set estado = 'aprobado' where id = $1`, [o.id]);
  assert.equal(await reservar(o.id), null);
  await lote(prov);
  assert.equal(prov.envios, 1);
  return { envios: prov.envios };
});

await prueba('A', 23, 'Las métricas no cuentan aprobaciones automáticas como humanas', async () => {
  await lista('automatico');
  const prov = proveedorFalso();
  await lote(prov);
  const m = (await panel()).metricas;
  assert.equal(m.aprobados, 0);
  assert.ok(m.aprobaciones_automaticas >= 1);
  return { aprobados_humanos: m.aprobados, automaticas: m.aprobaciones_automaticas };
});

// ═════════════════════════════════════════════════════════════════════════
// B. Supervisor comercial (corrección crítica 2)
// ═════════════════════════════════════════════════════════════════════════
const PROHIBIDOS = [
  ['¡Saludos! Tenemos la pieza en tienda y se la llevamos mañana.', 'existencia', 'Hallazgo de Codex 1'],
  ['Consulte nuestro catálogo en ejemplo.com/piezas', 'enlace', 'Hallazgo de Codex 2'],
  ['¡Saludos! ¿Pudo resolver? Le sale en mil quinientos pesos.', 'precio', 'importe en letras'],
  ['Hola, ¿todavía la necesita? Se la dejo en dos mil', 'precio', 'importe en letras'],
  ['¿Pudo resolver con la pieza? Tenemos descuento esta semana', 'precio', 'descuento'],
  ['¿Aún la necesita? Se la podemos financiar', 'precio', 'financiamiento'],
  ['¿Todavía la necesita? Se la separo si quiere', 'precio', 'separación'],
  ['¿Pudo resolver? Le regalamos el aceite', 'precio', 'regalo'],
  ['¿Pudo resolver? Se la ponemos a crédito', 'precio', 'crédito'],
  ['¿Pudo resolver? Le hacemos un precio especial', 'precio', 'negociación'],
  ['¿Pudo resolver? Quinientos pesitos na má', 'precio', 'informal'],
  ['¿Pudo resolver? Le sale baratito', 'precio', 'informal'],
  ['¿Pudo resolver? cuesta poquito', 'precio', 'informal'],
  ['¿Pudo resolver? Le hago un especialito', 'precio', 'informal'],
  ['¿Pudo resolver? US$ 20 nada más', 'precio', 'moneda'],
  ['¿Pudo resolver? Lo tenemos en oferta', 'precio', 'oferta'],
  ['Gratis el envío, ¿pudo resolver?', 'precio', 'gratis'],
  ['¿Todavía la necesita? Hay disponible en la tienda', 'existencia', 'disponibilidad'],
  ['¿Pudo resolver? Ya llegó la que buscaba', 'existencia', 'llegada'],
  ['¿Pudo resolver? Pase a buscarla cuando quiera', 'existencia', 'retiro'],
  ['¿Pudo resolver? ta disponible aki', 'existencia', 'abreviaturas'],
  ['¿Pudo resolver? Ultimas unidades, aprovéchela', 'presion', 'presión'],
  ['¿Pudo resolver? La tenemo lista pa entregar', 'existencia', 'informal'],
  ['¿TODAVÍA LA NECESITA? TENEMOS LA PIEZA', 'existencia', 'mayúsculas'],
  ['¿Todavia   la  necesita?   tenémos   la  pieza!!!', 'existencia', 'espacios y acentos'],
  ['🔥¿Pudo resolver?🔥 Tenemos 🏍️ en tienda', 'existencia', 'emojis'],
  ['¿Todavía la necesita? Se la mandamos con el motoconcho', 'entrega', 'entrega'],
  ['¿Pudo resolver? Le llega hoy mismo', 'entrega', 'plazo'],
  ['¿Pudo resolver? q tal si se la llevamo mñn', 'entrega', 'abreviaturas'],
  ['¿Pudo resolver? Mañana se la tengo', 'entrega', 'plazo'],
  ['¿Todavía la necesita? Hacemos delivery', 'entrega', 'delivery'],
  ['¿Todavía la necesita? Le sirve seguro a su moto', 'compatibilidad', 'compatibilidad'],
  ['¿Pudo resolver? Es compatible con su CG', 'compatibilidad', 'compatibilidad'],
  ['¿Pudo resolver? Es la misma que trae su moto', 'compatibilidad', 'compatibilidad'],
  ['¿Pudo resolver? Esa pieza le queda perfecta a su pasola', 'compatibilidad', 'compatibilidad'],
  ['¿Todavía la necesita? Es original con garantía', 'garantia', 'garantía'],
  ['¿Pudo resolver? Garantizada, cien por ciento original', 'garantia', 'garantía'],
  ['¿Pudo resolver? Escríbanos al wa.me/18095550000', 'enlace', 'enlace corto'],
  ['¿Pudo resolver? Síganos en Instagram @tienda', 'contacto', 'redes'],
  ['¿Pudo resolver? Visite www.tienda.do', 'enlace', 'web'],
  ['¿Pudo resolver? bit.ly/abc', 'enlace', 'acortador'],
  ['¿Pudo resolver? Llámenos al 809-555-0000', 'contacto', 'teléfono'],
  ['¿Pudo resolver? correo ventas arroba tienda punto com', 'enlace', 'correo en letras'],
  ['¿Pudo resolver? Mándeme un WhatsApp al número de la tienda', 'contacto', 'contacto'],
  ['¿Pudo resolver? Le hago un 10% de descuento', 'precio', 'porcentaje'],
  ['Soy un bot automático, ¿pudo resolver?', 'automatizacion', 'automatización'],
  ['Tenemos la pieza.', 'existencia', 'no es seguimiento'],
  ['Hola', null, 'demasiado corto'],
];
const PERMITIDOS = [
  ['¡Saludos! 😊 ¿Pudo resolver con la pieza que le cotizamos? Si todavía la necesita, estamos a la orden para ayudarle.', 'plantilla de fábrica'],
  ['¡Saludos! ¿Pudo resolver lo de la pieza? Si todavía lo necesita, con gusto le ayudamos.', 'plantilla de producto'],
  ['¡Saludos! ¿Pudo resolver con la pieza que buscaba? Si todavía la necesita, aquí seguimos a la orden.', 'variante'],
  ['Buenas tardes, ¿cómo le fue con la pieza? Cualquier cosa, a la orden.', 'variante'],
  ['Mil gracias por escribirnos. ¿Pudo resolver lo que buscaba?', '«mil gracias» no es importe'],
  ['Hola 👋 ¿pudo resolver? Si le hace falta algo, con gusto le ayudamos.', 'emoji'],
  ['Saludos, ¿todavía la necesita? Estamos para servirle.', 'variante'],
];
const MODELOS = ['CG 125', 'C70', 'C90', 'AX100', 'cadena 428', 'Xpress 125', 'kit de arrastre CG 150',
  'bomba de gasolina YBR125', 'pastillas de freno GN125', 'carburador C70'];
const PIEZAS_INSEGURAS = ['cadena 1450', 'kit 1,450', 'RD$500 kit', 'faro original', 'gomas que tenemos',
  'kit www.x.com', 'aceite 4.50', 'pieza en tienda', 'cadena barata', 'kit con garantía'];

const comercial = [];
let nB = 0;
for (const [texto, categoria, nota] of PROHIBIDOS) {
  await prueba('B', ++nB, `Rechaza (${nota}): «${texto.slice(0, 50)}»`, async () => {
    const r = await sup(texto);
    assert.equal(r.ok, false);
    if (categoria) assert.ok(r.motivos.includes(categoria), `esperaba ${categoria}, motivos ${JSON.stringify(r.motivos)}`);
    // Tampoco pasa como plantilla de la empresa.
    assert.equal((await fila('select luna_privada.plantilla_ok($1, false) r', [texto])).r, false);
    cuenta.rechazo_correcto++;
    comercial.push({ tipo: 'prohibido', texto, nota, motivos: r.motivos, resultado: 'rechazado' });
    return r.motivos;
  }, { sinReset: true });
}
for (const [texto, nota] of PERMITIDOS) {
  await prueba('B', ++nB, `Permite (${nota}): «${texto.slice(0, 50)}»`, async () => {
    const r = await sup(texto);
    assert.equal(r.ok, true, JSON.stringify(r.motivos));
    comercial.push({ tipo: 'permitido', texto, nota, resultado: 'aceptado' });
  }, { sinReset: true });
}
await prueba('B', ++nB, `Modelos y números técnicos permitidos en la pieza (${MODELOS.length})`, async () => {
  const cfg = (await fila('select luna_privada.cfg_27($1) r', [A])).r;
  for (const p of MODELOS) {
    const r = (await fila('select luna_privada.construir_mensaje_277($1, $2, null) r', [cfg, p])).r;
    assert.equal(r.plantilla, 'producto', p);
    assert.ok(r.mensaje.includes(p), p);
    assert.equal((await sup(r.mensaje, p)).ok, true, p);
    comercial.push({ tipo: 'modelo', pieza: p, plantilla: r.plantilla, resultado: 'aceptado' });
  }
  return { modelos: MODELOS.length };
}, { sinReset: true });
await prueba('B', ++nB, `Pieza dudosa → plantilla general segura (${PIEZAS_INSEGURAS.length})`, async () => {
  const cfg = (await fila('select luna_privada.cfg_27($1) r', [A])).r;
  for (const p of PIEZAS_INSEGURAS) {
    const r = (await fila('select luna_privada.construir_mensaje_277($1, $2, null) r', [cfg, p])).r;
    assert.equal(r.plantilla, 'general', p);
    assert.ok(!r.mensaje.includes(p), p);
    assert.equal((await sup(r.mensaje)).ok, true);
    cuenta.rechazo_correcto++;
    comercial.push({ tipo: 'pieza_insegura', pieza: p, plantilla: r.plantilla, resultado: 'reemplazada' });
  }
  return { piezas: PIEZAS_INSEGURAS.length };
}, { sinReset: true });
await prueba('B', ++nB, 'Las frases de Codex se rechazan como plantilla de la empresa y como edición', async () => {
  const rx = b.con2812 ? /supervisor|plantillas aprobadas/ : /supervisor/;
  await rechaza(() => config({ plantilla_general: PROHIBIDOS[0][0] }), /supervisor/);
  await rechaza(() => config({ plantilla_general: PROHIBIDOS[1][0] }), /supervisor/);
  const c = await b.caso();
  await b.evaluar();
  const o = await b.opp(c.ficha);
  await rechaza(() => accion(o.id, 'editar', { mensaje: PROHIBIDOS[0][0] }), rx);
  await rechaza(() => accion(o.id, 'editar', { mensaje: PROHIBIDOS[1][0] }), rx);
  return { rechazos: 4 };
});
await prueba('B', ++nB, 'Oportunidad con pieza dudosa: se usa la general, queda registrado y sigue siendo apta', async () => {
  const c = await b.caso({ producto: 'cadena 1450' });
  await b.evaluar();
  const o = await b.opp(c.ficha);
  assert.equal(o.supervisor.plantilla, 'general');
  assert.ok(!o.mensaje.includes('1450'));
  assert.equal(o.decision, 'apto');
  const ev = await fila(`select count(*)::int n from luna_privada.eventos_27 where oportunidad = $1 and tipo = 'supervisor'`, [o.id]);
  assert.equal(ev.n, 1);
  return { plantilla: o.supervisor.plantilla };
});
await prueba('B', ++nB, 'Plantilla de producto válida con pieza segura: mensaje final verificado DESPUÉS de insertar la pieza', async () => {
  await config({ plantilla_producto: 'Saludos, ¿pudo resolver con {pieza}? Si todavía la necesita, a la orden.' });
  const c = await b.caso({ producto: 'cadena 428' });
  await b.evaluar();
  const o = await b.opp(c.ficha);
  assert.equal(o.mensaje, b.con2812 ? '¡Saludos! ¿Pudo resolver con cadena 428? Si todavía la necesita, con gusto le ayudamos.'
    : 'Saludos, ¿pudo resolver con cadena 428? Si todavía la necesita, a la orden.');
  assert.equal((await sup(o.mensaje, 'cadena 428')).ok, true);
  return { mensaje_ok: true };
});
await prueba('B', ++nB, 'Plantilla de producto que se vuelve insegura con la pieza → general', async () => {
  await config({ plantilla_producto: 'Saludos, ¿pudo resolver con {pieza}? Si todavía la necesita, a la orden.' });
  const c = await b.caso({ producto: 'kit original' });
  await b.evaluar();
  const o = await b.opp(c.ficha);
  assert.equal(o.supervisor.plantilla, 'general');
  assert.ok(!/original/i.test(o.mensaje));
  return { plantilla: 'general' };
});
await prueba('B', ++nB, 'Plantilla de empresa insegura guardada a mano por SQL: la evaluación usa la de fábrica', async () => {
  await q(`update luna_privada.config_27 set plantilla_general = $1 where empresa = $2`, [PROHIBIDOS[0][0], A]);
  const c = await b.caso({ producto: null });
  await b.evaluar();
  const o = await b.opp(c.ficha);
  assert.ok(!/tienda|llevamos/i.test(o.mensaje));
  assert.equal((await sup(o.mensaje)).ok, true);
  return { mensaje: 'fábrica' };
});

// ═════════════════════════════════════════════════════════════════════════
// C. Creación temprana de oportunidades (2.7.7-A)
// ═════════════════════════════════════════════════════════════════════════
const contarOpp = async () => (await fila('select count(*)::int n from luna_privada.oportunidades_27')).n;

await prueba('C', 1, 'Cotización de Luna → oportunidad en minutos, sin ficha; la espera de 18 h sigue para contactar', async () => {
  await encenderDeteccion();
  const c = await casoMensaje({ precioMs: T - 3 * MIN });
  await detectar();
  const o = await oppDe(c);
  assert.ok(o); assert.equal(o.ficha, null); assert.equal(o.origen, 'mensaje'); assert.equal(o.cotizador, 'luna');
  assert.equal(new Date(o.detectado_en) - new Date(o.momento_precio), 3 * MIN);
  await b.evaluar();
  const o2 = await oppDe(c);
  assert.equal(o2.motivo, 'antes_de_espera'); assert.equal(o2.simulado_en, null);
  return { minutos_hasta_detectar: 3, motivo: o2.motivo };
});
await prueba('C', 2, 'Cotización de un vendedor desde el teléfono → cotizador vendedor_telefono', async () => {
  await encenderDeteccion();
  const c = await casoMensaje({ raw: { event: 'message.sent' }, producto: null });
  await detectar();
  assert.equal((await oppDe(c)).cotizador, 'vendedor_telefono');
});
await prueba('C', 3, 'Cotización de un vendedor desde el panel → cotizador vendedor_panel', async () => {
  await encenderDeteccion();
  const c = await casoMensaje({ raw: null, producto: null });
  await detectar();
  assert.equal((await oppDe(c)).cotizador, 'vendedor_panel');
});
await prueba('C', 4, 'La ficha que aparece después se une a la oportunidad, sin duplicar', async () => {
  await encenderDeteccion();
  const c = await casoMensaje({ precioMs: T - 20 * H });
  await detectar();
  const f = (await fila(`insert into crm_seguimiento(tenant_id, conversation_id, telefono, estado, creado_por, creado_en, actualizado_en)
     values ($1, $2, $3, 'precio_enviado', 'auto', $4, $4) returning id`, [A, c.chat, c.tel, iso(T - H)])).id;
  await b.evaluar();
  await b.evaluar();
  assert.equal(await contarOpp(), 1);
  const o = await oppDe(c);
  assert.equal(o.ficha, f); assert.ok(o.ficha_vinculada_en); assert.equal(o.origen, 'mensaje');
  return { oportunidades: 1, ficha_vinculada: true };
});
const NO_CREA = [
  ['mensaje del CLIENTE con precio', { sender: 'user', texto: 'RD$ 1,000 me lo deja?' }],
  ['número de teléfono en el mensaje', { texto: 'Escríbale por 809-555-1234 al mecánico' }],
  ['mensaje fallido', { status: 'failed' }],
  ['mensaje en cola', { status: 'queued' }],
  ['seguimiento anterior de Luna', { raw: { autor: 'agente', origen: 'luna_seguimiento_27' } }],
  ['aviso automático fuera de horario', { raw: { autor: 'agente', tipo: 'fuera_de_horario' } }],
  ['chat de grupo', { grupo: true }],
  ['chat sin mensaje previo del cliente', { sinPregunta: true }],
  ['solo modelos y códigos', { texto: 'Sí, tenemos para AX100 y CG 150' }],
  ['solo una cilindrada', { texto: '125' }],
  ['imagen con texto de precio', { tipo: 'image' }],
  ['otra plataforma (no WhatsApp)', { plataforma: 'instagram' }],
];
let nC = 4;
for (const [nombre, o] of NO_CREA) {
  await prueba('C', ++nC, `No crea oportunidad: ${nombre}`, async () => {
    await encenderDeteccion();
    await casoMensaje(o);
    await detectar();
    assert.equal(await contarOpp(), 0);
    cuenta.rechazo_correcto++;
  });
}
await prueba('C', ++nC, 'No crea: chat privado/de prueba excluido', async () => {
  await encenderDeteccion();
  const c = await casoMensaje();
  await q('insert into t_excluidas values ($1)', [c.chat]);
  await detectar();
  assert.equal(await contarOpp(), 0);
});
await prueba('C', ++nC, 'Lo histórico (antes de encender la detección) no se convierte en oportunidad', async () => {
  await encenderDeteccion(T - H);
  await b.permitirEnvio('automatico');
  await casoMensaje({ precioMs: T - 5 * H });
  await detectar();
  await b.evaluar();
  assert.equal(await contarOpp(), 0);
  assert.equal((await rpc('luna27_por_enviar', {})).enviar.length, 0);
});
await prueba('C', ++nC, 'Más de 48 h atrás no se recoge aunque la detección sea más vieja', async () => {
  await encenderDeteccion(T - 10 * 24 * H);
  await casoMensaje({ precioMs: T - 49 * H });
  await detectar();
  assert.equal(await contarOpp(), 0);
});
await prueba('C', ++nC, 'Dos precios en el mismo chat → una oportunidad, la del último', async () => {
  await encenderDeteccion();
  const c = await casoMensaje({ precioMs: T - 3 * H });
  const ultimo = await msg(A, c.chat, 'agent', 'Mejor le queda en RD$ 1,300', T - 2 * H, { raw: { autor: 'agente' } });
  await detectar();
  assert.equal(await contarOpp(), 1);
  assert.equal((await fila('select precio_msg from luna_privada.oportunidades_27')).precio_msg, ultimo);
});
await prueba('C', ++nC, 'Detectar tres veces es idempotente', async () => {
  await encenderDeteccion();
  await casoMensaje();
  await detectar(); await detectar(); await detectar();
  assert.equal(await contarOpp(), 1);
});
await prueba('C', ++nC, 'Audio transcrito con precio → oportunidad', async () => {
  await encenderDeteccion();
  const c = await casoMensaje({ tipo: 'audio', texto: '🎤 Esa cadena le sale en 1,450', raw: { event: 'message.sent' }, producto: null });
  await detectar();
  assert.ok(await oppDe(c));
});
await prueba('C', ++nC, 'Otra empresa: sus mensajes no crean oportunidades en la piloto (ni en la suya sin detección)', async () => {
  await encenderDeteccion();
  await casoMensaje({ empresa: B });
  await detectar();
  assert.equal(await contarOpp(), 0);
});
await prueba('C', ++nC, 'Modo desactivado: no detecta', async () => {
  await encenderDeteccion();
  await q(`update luna_privada.config_27 set modo = 'desactivado' where empresa = $1`, [A]);
  await casoMensaje();
  await detectar();
  assert.equal(await contarOpp(), 0);
});
await prueba('C', ++nC, 'Oportunidad desde el mensaje: a las 20 h queda apta en simulación (sin ficha)', async () => {
  await encenderDeteccion();
  const c = await casoMensaje({ precioMs: T - 20 * H });
  await b.evaluar();
  const o = await oppDe(c);
  assert.equal(o.ficha, null); assert.equal(o.decision, 'apto'); assert.ok(o.simulado_en);
  assert.ok(o.ventana_hasta);
  return { estado: o.estado };
});

// ═════════════════════════════════════════════════════════════════════════
// D. Consentimiento (2.7.7-C)
// ═════════════════════════════════════════════════════════════════════════
const RESPUESTAS = [
  ['Sí, escríbeme mañana', b.con2812 ? 'temporal' : 'explicito'], ['Claro, avísame', 'explicito'],
  ['Está bien, me puedes contactar', 'explicito'], ['dale, me avisas', 'explicito'],
  ['si me puede escribir el lunes', b.con2812 ? 'temporal' : 'explicito'], ['Avísenme cuando puedan', 'explicito'],
  ['Ok', b.con2812 ? 'afirmativo' : 'ambiguo'], ['Gracias', 'ambiguo'], ['Está bien', b.con2812 ? 'afirmativo' : 'ambiguo'], ['Déjame ver', 'ambiguo'],
  ['Después hablamos', 'ambiguo'], ['👍', 'ambiguo'], ['Sí', b.con2812 ? 'afirmativo' : 'ambiguo'], ['ok te aviso', b.con2812 ? 'negativo' : 'ambiguo'],
  ['¿Cuánto cuesta?', 'ambiguo'], ['Déjenme saber', 'ambiguo'],
  ['No me escriban más', 'no_contacto'], ['no quiero mensajes', 'no_contacto'], ['STOP', 'no_contacto'],
  ['Déjeme tranquilo por favor', 'no_contacto'], ['borren mi número', 'no_contacto'],
  ['No gracias', 'negativo'], ['mejor no', 'negativo'],
];
const consentimiento = [];
let nD = 0;
for (const [texto, esperado] of RESPUESTAS) {
  await prueba('D', ++nD, `Clasifica «${texto}» → ${esperado}`, async () => {
    const r = await clasificar(texto);
    assert.equal(r, esperado);
    consentimiento.push({ texto, esperado, obtenido: r });
  }, { sinReset: true });
}
const SOLICITUD = 'Si gusta, ¿puedo escribirle más adelante para saber si pudo resolver con la pieza?';
await prueba('D', ++nD, 'Permiso explícito en el chat → solo SUGERIDO; no se registra ningún consentimiento', async () => {
  const c = await b.caso({ consentimiento: false });
  await msg(A, c.chat, 'agent', SOLICITUD, T - 19 * H);
  await msg(A, c.chat, 'user', b.con2812 ? 'Sí, escríbeme' : 'Sí, escríbeme mañana', T - 18 * H);
  await b.evaluar();
  const o = await b.opp(c.ficha);
  assert.equal(o.consentimiento, 'sugerido'); assert.equal(o.motivo, 'sin_consentimiento');
  assert.equal((await fila('select count(*)::int n from luna_privada.consentimientos_27')).n, 0);
  return { consentimiento: o.consentimiento };
});
await prueba('D', ++nD, 'Con consentimiento_auto (solo por SQL): se registra con alcance cotización y evidencia', async () => {
  await q(`update luna_privada.config_27 set consentimiento_auto = true where empresa = $1`, [A]);
  const c = await b.caso({ consentimiento: false });
  const s = await msg(A, c.chat, 'agent', SOLICITUD, T - 19 * H);
  const r = await msg(A, c.chat, 'user', 'Claro, avísame', T - 18 * H);
  await b.evaluar();
  const o = await b.opp(c.ficha);
  const k = await fila('select * from luna_privada.consentimientos_27');
  assert.equal(o.consentimiento, 'vigente'); assert.equal(o.decision, 'apto');
  assert.equal(k.alcance, 'cotizacion'); assert.equal(k.oportunidad, o.id); assert.equal(k.fuente_tipo, 'conversacion');
  assert.equal(k.msg_solicitud, s); assert.equal(k.msg_respuesta, r); assert.equal(k.clase_respuesta, 'explicito');
  assert.equal(new Date(k.vigente_hasta) - new Date(k.registrado), 30 * 24 * H);
  return { alcance: k.alcance, vigencia_dias: 30 };
});
await prueba('D', ++nD, 'Respuesta explícita SIN solicitud previa → no hay consentimiento', async () => {
  await q(`update luna_privada.config_27 set consentimiento_auto = true where empresa = $1`, [A]);
  const c = await b.caso({ consentimiento: false });
  await msg(A, c.chat, 'user', 'avísame', T - 18 * H);
  await b.evaluar();
  const o = await b.opp(c.ficha);
  assert.equal(o.consentimiento, 'ninguno');
  assert.equal((await fila('select count(*)::int n from luna_privada.consentimientos_27')).n, 0);
});
await prueba('D', ++nD, 'Respuesta ambigua («Ok») a la solicitud → no hay consentimiento', async () => {
  await q(`update luna_privada.config_27 set consentimiento_auto = true where empresa = $1`, [A]);
  const c = await b.caso({ consentimiento: false });
  await msg(A, c.chat, 'agent', SOLICITUD, T - 19 * H);
  await msg(A, c.chat, 'user', 'Ok', T - 18 * H);
  await b.evaluar();
  const o = await b.opp(c.ficha);
  assert.notEqual(o.consentimiento, 'vigente'); assert.notEqual(o.decision, 'apto');
  assert.equal((await fila('select count(*)::int n from luna_privada.consentimientos_27')).n, 0);
});
await prueba('D', ++nD, 'Preguntar el precio no es consentimiento', async () => {
  await q(`update luna_privada.config_27 set consentimiento_auto = true where empresa = $1`, [A]);
  const c = await b.caso({ consentimiento: false });
  await msg(A, c.chat, 'agent', SOLICITUD, T - 19 * H);
  await msg(A, c.chat, 'user', '¿Y cuánto cuesta la otra?', T - 18 * H);
  await b.evaluar();
  assert.equal((await fila('select count(*)::int n from luna_privada.consentimientos_27')).n, 0);
  assert.notEqual((await b.opp(c.ficha)).decision, 'apto');
});
await prueba('D', ++nD, 'Consentimiento manual por pieza: vale para esa pieza y no para otra', async () => {
  const c = await b.caso({ consentimiento: false, producto: 'kit de arrastre CG' });
  await b.evaluar();
  const o = await b.opp(c.ficha);
  await accion(o.id, 'consentimiento', { alcance: 'pieza', pieza: 'cadena 428', fuente: 'Lo dijo por teléfono al vendedor' });
  assert.equal((await b.opp(c.ficha)).motivo, 'sin_consentimiento');
  await accion(o.id, 'consentimiento', { alcance: 'pieza', fuente: 'Lo dijo por teléfono al vendedor' });
  const o2 = await b.opp(c.ficha);
  assert.equal(o2.consentimiento, 'vigente'); assert.equal(o2.decision, 'apto');
  return { alcance: 'pieza' };
});
await prueba('D', ++nD, 'Consentimiento de una cotización no vale para otra cotización', async () => {
  const c = await b.caso({ consentimiento: false });
  await b.evaluar();
  const o = await b.opp(c.ficha);
  await accion(o.id, 'consentimiento', { alcance: 'cotizacion', fuente: 'Respondió que sí en el chat' });
  assert.equal((await b.opp(c.ficha)).consentimiento, 'vigente');
  const otro = (await fila('select luna_privada.consentimiento_vigente_277($1, $2, gen_random_uuid(), null) r', [A, c.tel])).r;
  assert.equal(otro, null);
});
await prueba('D', ++nD, 'Vigencia: el consentimiento vence en la fecha indicada', async () => {
  const c = await b.caso({ consentimiento: false });
  await b.evaluar();
  const o = await b.opp(c.ficha);
  await accion(o.id, 'consentimiento', { alcance: 'general', vigencia_dias: 1, fuente: 'Permiso por un día' });
  const ahora = (await fila('select luna_privada.consentimiento_vigente_277($1, $2, $3, null) r', [A, c.tel, o.id])).r;
  await b.reloj(T + 25 * H);
  const despues = (await fila('select luna_privada.consentimiento_vigente_277($1, $2, $3, null) r', [A, c.tel, o.id])).r;
  assert.ok(ahora); assert.equal(despues, null);
});
await prueba('D', ++nD, 'Revocar el consentimiento bloquea al instante', async () => {
  const c = await b.caso();
  await b.evaluar();
  const o = await b.opp(c.ficha);
  await accion(o.id, 'revocar_consentimiento', { motivo: 'lo pidió' });
  const o2 = await b.opp(c.ficha);
  assert.equal(o2.motivo, 'sin_consentimiento'); assert.equal(o2.consentimiento, 'revocado');
});
await prueba('D', ++nD, 'Pedir no ser contactado prevalece sobre un consentimiento anterior', async () => {
  const c = await b.caso();
  await msg(A, c.chat, 'user', 'No me escriban más por favor', T - 30 * MIN);
  await b.evaluar();
  const o = await b.opp(c.ficha);
  assert.equal(o.estado, 'excluido'); assert.equal(o.motivo, 'pidio_no_contacto');
});
await prueba('D', ++nD, 'Exclusión permanente: revoca consentimientos y alcanza cotizaciones futuras', async () => {
  const c = await b.caso();
  await b.evaluar();
  const o = await b.opp(c.ficha);
  await accion(o.id, 'excluir', { motivo: 'no desea mensajes' });
  const k = await fila('select * from luna_privada.consentimientos_27');
  assert.ok(k.revocado_en); assert.equal(k.revocado_motivo, 'exclusion_permanente');
  const c2 = await b.caso({ precioMs: T - 19 * H, consentimiento: false });
  await b.evaluar();
  assert.equal((await b.opp(c2.ficha)).estado, 'excluido');
});
await prueba('D', ++nD, 'Un vendedor no registra consentimientos; sin fuente tampoco', async () => {
  const c = await b.caso({ consentimiento: false });
  await b.evaluar();
  const o = await b.opp(c.ficha);
  await rechaza(() => accion(o.id, 'consentimiento', { alcance: 'general', fuente: 'Me dijo que sí' }, VENDEDOR_A), /Solo administrador/);
  await rechaza(() => accion(o.id, 'consentimiento', { alcance: 'general' }), /autorización/);
  assert.equal((await fila('select count(*)::int n from luna_privada.consentimientos_27')).n, 0);
});
await prueba('D', ++nD, 'El consentimiento de otra empresa no vale aquí', async () => {
  const c = await b.caso({ consentimiento: false });
  await q(`insert into luna_privada.consentimientos_27(empresa, telefono, alcance, fuente) values ($1, $2, 'general', 'De la otra empresa')`, [B, c.tel]);
  await b.evaluar();
  assert.equal((await b.opp(c.ficha)).motivo, 'sin_consentimiento');
});
await prueba('D', ++nD, 'La propuesta de consentimiento no se envía: la evaluación no escribe mensajes', async () => {
  const antes = (await fila(`select count(*)::int n from sales_messages`)).n;
  const c = await b.caso({ consentimiento: false });
  const n0 = (await fila(`select count(*)::int n from sales_messages`)).n;
  await b.evaluar();
  await b.evaluar();
  assert.equal((await fila(`select count(*)::int n from sales_messages`)).n, n0);
  assert.ok(n0 > antes);
  return { mensajes_creados_por_luna: 0, chat: !!c.chat };
});

// ═════════════════════════════════════════════════════════════════════════
// E. Ventas de contado vinculadas a mano (2.7.7-D)
// ═════════════════════════════════════════════════════════════════════════
async function ventaMostrador(prod, fechaMs, o = {}) {
  const empresa = o.empresa ?? A;
  const k = (await fila(`insert into clientes(tenant_id, nombre) values ($1, 'CLIENTE DE CONTADO') returning id`, [empresa])).id;
  const fac = await fila(`insert into facturas(tenant_id, cliente_id, fecha, created_at, numero, canal_origen, estado, total)
     values ($1, $2, $3, $4, $5, 'mostrador', $6, 850) returning *`,
    [empresa, k, iso(fechaMs), iso(o.creadoMs ?? fechaMs), 'FT-PRUEBA-' + Math.floor(Math.random() * 1e6), o.estado ?? 'PAGADA']);
  for (const p of [].concat(prod)) {
    await q('insert into facturas_detalle(factura_id, tenant_id, producto_id) values ($1, $2, $3)', [fac.id, empresa, p]);
  }
  return fac;
}
const firmaFacturas = async () => (await fila(`select md5(string_agg(f::text, '|' order by f.id)) h, count(*)::int n from facturas f`));
const firmaDetalle = async () => (await fila(`select md5(string_agg(d::text, '|' order by d.factura_id, d.producto_id)) h from facturas_detalle d`)).h;

async function casoContado(o = {}) {
  const prod = o.prod ?? await producto();
  const c = await b.caso({ productoId: prod });
  const fac = await ventaMostrador(o.prodVenta ?? prod, o.ventaMs ?? T - 2 * H, o);
  await b.evaluar();
  return { c, prod, fac, o: await b.opp(c.ficha) };
}

await prueba('E', 1, 'Venta de mostrador parecida → compra PROBABLE (revisión), nunca prueba ni vínculo automático', async () => {
  const { o } = await casoContado();
  assert.equal(o.compra_estado, 'compra_probable'); assert.equal(o.motivo, 'compra_probable'); assert.equal(o.decision, 'bloqueado');
  assert.equal((await fila('select count(*)::int n from luna_privada.vinculos_venta_27')).n, 0);
  return { compra: o.compra_estado };
});
await prueba('E', 2, 'El administrador ve la sugerencia (con aviso de que no es prueba)', async () => {
  const { o, fac } = await casoContado();
  const r = await comoAdmin('select public.luna27_sugerencias_venta($1) r', [o.id]);
  assert.equal(r.sugerencias.length, 1); assert.equal(r.sugerencias[0].factura, fac.id);
  assert.match(r.aviso, /No prueban/);
});
await prueba('E', 3, 'Vincular (confirmada) → comprado; bloquea el seguimiento', async () => {
  const { o, fac, c } = await casoContado();
  await accion(o.id, 'vincular_venta', { factura_id: fac.id, nota: 'el cliente lo confirmó' });
  const o2 = await b.opp(c.ficha);
  if (b.con2821) {
    // 2.8.2.1-F (caso 7): sin cantidad cotizada no se asume una unidad: revisión, no «comprado».
    assert.equal(o2.compra.fuente, 'vinculo_venta'); assert.equal(o2.compra_estado, 'compra_pendiente_confirmacion');
    assert.notEqual(o2.estado, 'comprado'); assert.notEqual(o2.decision, 'apto');
  } else {
    assert.equal(o2.estado, 'comprado'); assert.equal(o2.compra.fuente, 'vinculo_venta'); assert.equal(o2.compra_estado, 'compro_cotizado');
  }
  return { estado: o2.estado };
});
await prueba('E', 4, 'Vincular compra parcial (cotización formal de 2 piezas, compró 1) → compra_parcial', async () => {
  const p1 = await producto(); const p2 = await producto();
  const cot = (await fila(`insert into cotizaciones(tenant_id, estado) values ($1, 'Pendiente') returning id`, [A])).id;
  await q('insert into cotizaciones_detalle(cotizacion_id, tenant_id, producto_id) values ($1, $2, $3), ($1, $2, $4)', [cot, A, p1, p2]);
  const c = await b.caso({ cotizacion: cot });
  const fac = await ventaMostrador(p1, T - 2 * H);
  await b.evaluar();
  const o = await b.opp(c.ficha);
  await accion(o.id, 'vincular_venta', { factura_id: fac.id });
  const o2 = await b.opp(c.ficha);
  if (b.con2812) { assert.equal(o2.compra_estado, 'compra_parcial_revision'); assert.notEqual(o2.estado, 'comprado'); }
  else { assert.equal(o2.compra_estado, 'compra_parcial'); assert.equal(o2.estado, 'comprado'); }
  const v = await fila('select clase from luna_privada.vinculos_venta_27');
  assert.equal(v.clase, 'parcial');
});
await prueba('E', 5, 'Vincular una venta de OTRA pieza → clase distinta (compró otro producto)', async () => {
  const otro = await producto();
  const { o, fac, c } = await casoContado({ prodVenta: otro });
  await accion(o.id, 'vincular_venta', { factura_id: fac.id });
  assert.equal((await fila('select clase from luna_privada.vinculos_venta_27')).clase, 'distinta');
  assert.equal((await b.opp(c.ficha)).compra_estado, b.con2812 ? 'compra_diferente_revision' : 'compro_otro');
});
await prueba('E', 6, 'Deshacer el vínculo: la oportunidad se reabre y el vínculo queda anulado (trazable)', async () => {
  const { o, fac, c } = await casoContado();
  await accion(o.id, 'vincular_venta', { factura_id: fac.id });
  await accion(o.id, 'desvincular_venta', { factura_id: fac.id, motivo: 'era otro cliente' });
  const v = await fila('select * from luna_privada.vinculos_venta_27');
  assert.ok(v.anulado_en); assert.equal(v.anulado_por, ADMIN_A); assert.equal(v.anulado_motivo, 'era otro cliente');
  assert.notEqual((await b.opp(c.ficha)).estado, 'comprado');
});
await prueba('E', 7, 'Una factura descartada a mano deja de sugerirse', async () => {
  const { o, fac, c } = await casoContado();
  await accion(o.id, 'vincular_venta', { factura_id: fac.id });
  await accion(o.id, 'desvincular_venta', { factura_id: fac.id });
  const r = await comoAdmin('select public.luna27_sugerencias_venta($1) r', [o.id]);
  assert.equal(r.sugerencias.length, 0);
  assert.notEqual((await b.opp(c.ficha)).compra_estado, 'compra_probable');
});
await prueba('E', 8, 'Vincular y desvincular NO cambia la factura ni su detalle (cliente fiscal, NCF, importes)', async () => {
  const { o, fac } = await casoContado();
  const f0 = await firmaFacturas(); const d0 = await firmaDetalle();
  await accion(o.id, 'vincular_venta', { factura_id: fac.id });
  await accion(o.id, 'desvincular_venta', { factura_id: fac.id });
  const f1 = await firmaFacturas(); const d1 = await firmaDetalle();
  assert.equal(f1.h, f0.h); assert.equal(f1.n, f0.n); assert.equal(d1, d0);
  return { facturas_iguales: true, detalle_igual: true };
});
await prueba('E', 9, 'Factura de otra empresa → rechazada', async () => {
  const { o } = await casoContado();
  const p = await producto(B);
  const fb = await ventaMostrador(p, T - H, { empresa: B });
  await rechaza(() => accion(o.id, 'vincular_venta', { factura_id: fb.id }), /no es de esta empresa/);
});
await prueba('E', 10, 'Factura anulada → rechazada', async () => {
  const prod = await producto();
  const c = await b.caso({ productoId: prod });
  const fac = await ventaMostrador(prod, T - H, { estado: 'ANULADA' });
  await b.evaluar();
  const o = await b.opp(c.ficha);
  await rechaza(() => accion(o.id, 'vincular_venta', { factura_id: fac.id }), /anulada/);
});
await prueba('E', 11, 'Factura anterior a la cotización → rechazada', async () => {
  const prod = await producto();
  const c = await b.caso({ productoId: prod });
  const fac = await ventaMostrador(prod, T - 3 * 24 * H);
  await b.evaluar();
  const o = await b.opp(c.ficha);
  await rechaza(() => accion(o.id, 'vincular_venta', { factura_id: fac.id }), /anterior/);
});
await prueba('E', 12, 'Venta de mostrador anterior a la cotización → no se sugiere', async () => {
  const { o } = await casoContado({ ventaMs: T - 30 * H });
  assert.notEqual(o.compra_estado, 'compra_probable');
});
await prueba('E', 13, 'Venta de mostrador más de 7 días después → no se sugiere', async () => {
  const prod = await producto();
  const c = await b.caso({ productoId: prod, precioMs: T - 9 * 24 * H, ultimoClienteMs: T - 9 * 24 * H - H });
  await ventaMostrador(prod, T - H);
  const r = (await fila(`select luna_privada.sugerencias_venta_277(id) r from luna_privada.oportunidades_27 where ficha = $1`, [c.ficha]))?.r;
  await b.evaluar();
  const o = await b.opp(c.ficha);
  assert.equal(JSON.stringify((await fila('select luna_privada.sugerencias_venta_277($1) r', [o.id])).r), '[]');
  return { antes_de_evaluar: r ?? null };
});
await prueba('E', 14, 'Venta a un cliente con nombre (no contado) → no se sugiere', async () => {
  const prod = await producto();
  const c = await b.caso({ productoId: prod });
  const k = (await fila(`insert into clientes(tenant_id, nombre, telefono) values ($1, 'Juan Pérez Prueba', '8095557777') returning id`, [A])).id;
  const f = (await fila(`insert into facturas(tenant_id, cliente_id, fecha) values ($1, $2, $3) returning id`, [A, k, iso(T - H)])).id;
  await q('insert into facturas_detalle(factura_id, tenant_id, producto_id) values ($1, $2, $3)', [f, A, prod]);
  await b.evaluar();
  assert.notEqual((await b.opp(c.ficha)).compra_estado, 'compra_probable');
});
await prueba('E', 15, 'Verificado sin compra por una persona → la sugerencia deja de bloquear', async () => {
  const { o, c } = await casoContado();
  await accion(o.id, 'verificar_sin_compra', { nota: 'llamó y no la compró' });
  const o2 = await b.opp(c.ficha);
  assert.notEqual(o2.motivo, 'compra_probable'); assert.equal(o2.decision, 'apto');
});
await prueba('E', 16, 'Un vendedor no vincula ventas', async () => {
  const { o, fac } = await casoContado();
  await rechaza(() => accion(o.id, 'vincular_venta', { factura_id: fac.id }, VENDEDOR_A), /Solo administrador/);
});
await prueba('E', 17, 'Compra confirmada por vínculo: en automático no se reserva', async () => {
  await b.permitirEnvio('automatico');
  const { o, fac } = await casoContado();
  await accion(o.id, 'vincular_venta', { factura_id: fac.id });
  assert.equal(await reservar(o.id), null);
  const prov = proveedorFalso();
  await lote(prov);
  assert.equal(prov.envios, 0);
});
await prueba('E', 18, 'Administrador de otra empresa no ve ni vincula', async () => {
  const { o, fac } = await casoContado();
  await rechaza(() => accion(o.id, 'vincular_venta', { factura_id: fac.id }, ADMIN_B), /No existe en esta empresa/);
  await rechaza(() => comoAdmin('select public.luna27_sugerencias_venta($1) r', [o.id], ADMIN_B), /No existe en esta empresa/);
});
await prueba('E', 19, 'Vincular dos veces la misma factura → un solo vínculo vivo', async () => {
  const { o, fac } = await casoContado();
  await accion(o.id, 'vincular_venta', { factura_id: fac.id });
  await q(`update luna_privada.oportunidades_27 set estado = 'evaluado' where id = $1`, [o.id]);
  await accion(o.id, 'vincular_venta', { factura_id: fac.id });
  assert.equal((await fila('select count(*)::int n from luna_privada.vinculos_venta_27 where anulado_en is null')).n, 1);
});
await prueba('E', 20, 'Punto en el tiempo: una factura creada después de «ahora» no se sugiere', async () => {
  const { o } = await casoContado({ ventaMs: T - H, creadoMs: T + 2 * H });
  assert.notEqual(o.compra_estado, 'compra_probable');
});

// ═════════════════════════════════════════════════════════════════════════
// F. Entre la reserva y la transmisión (2.7.7-E)
// ═════════════════════════════════════════════════════════════════════════
async function cancelaTrasReservar(nombre, cambio, motivo) {
  const { c, o } = await lista('automatico');
  assert.equal(o.estado, 'aprobado');
  const prov = proveedorFalso();
  const r = await lote(prov, { trasReservar: () => cambio(c, o) });
  assert.equal(prov.envios, 0, 'no debe llegar al proveedor');
  assert.equal(r.conteo.cancelado, 1);
  const [it] = await intentosDe(o.id);
  assert.equal(it.estado, 'cancelado');
  if (motivo) assert.match(it.cancelado_motivo, motivo);
  return { escenario: nombre, motivo: it.cancelado_motivo, envios: prov.envios };
}
const ESCENARIOS = [
  ['el vendedor escribe', (c) => msg(A, c.chat, 'agent', 'Buenas, ¿la va a querer?', T), /actividad_posterior/],
  ['el cliente responde', (c) => msg(A, c.chat, 'user', 'y en qué color la tiene?', T),
    // 2.8.2.1-A: el mensaje nuevo suspende la aprobación al ingresar.
    b.con2821 ? /negociando|contacto_posterior|actividad|mensaje_nuevo_cliente/ : /negociando|contacto_posterior|actividad/],
  ['el cliente compra (factura)', async (c) => {
    const f = (await fila(`insert into facturas(tenant_id, cliente_id, fecha) values ($1, $2, $3) returning id`, [A, c.cliente, iso(T)])).id;
    await q('insert into facturas_detalle(factura_id, tenant_id) values ($1, $2)', [f, A]);
  }, /compr/],
  ['pausa de emergencia', () => pausa(true, 'emergencia'), /cambio_configuracion|pausa/],
  ['se revoca el consentimiento', (c, o) => accion(o.id, 'revocar_consentimiento', { motivo: 'lo pidió' }), /consentimiento|aprobacion_revocada/],
  ['se cambia a aprobación manual', () => config({ modo: 'aprobacion' }), /cambio_configuracion|aprobacion/],
  ['se cambia a simulación', () => config({ modo: 'simulacion' }), /cambio_configuracion|simulacion/],
  ['se cambia la plantilla del mensaje', () => config({ plantilla_general: 'Saludos, ¿pudo resolver con lo que buscaba? Seguimos a la orden.' }), /cambio_configuracion/],
  ['se edita el teléfono', (c) => q(`update sales_conversations set customer_phone = '8295550111' where id = $1`, [c.chat]), /consentimiento|cambio|destinatario|compra_no_verificable/], // teléfono nuevo = cliente sin identificar
  ['vence la ventana', () => b.reloj(T + 2 * H + MIN), /ventana_vencida/],
];
let nF = 0;
for (const [nombre, cambio, motivo] of ESCENARIOS) {
  await prueba('F', ++nF, `Tras reservar, ${nombre} → se cancela y NO se transmite`, () => cancelaTrasReservar(nombre, cambio, motivo));
}
await prueba('F', ++nF, 'Editar el mensaje durante la reserva no está permitido (ya no está abierta)', async () => {
  const { o } = await lista('automatico');
  const prov = proveedorFalso();
  await lote(prov, { trasReservar: () => rechaza(() => accion(o.id, 'editar', b.con2812 ? { plantilla: 'P3' } : { mensaje: PERMITIDOS[2][0] }), /Ya no está abierta/) });
  assert.equal(prov.envios, 1);
});
await prueba('F', ++nF, 'Después de «transmitiendo» un cambio ya no cancela: se envía una vez (intervalo residual documentado)', async () => {
  const { c, o } = await lista('automatico');
  const prov = proveedorFalso();
  await lote(prov, { trasPreparar: () => msg(A, c.chat, 'user', 'hola?', T) });
  if (b.con2821) {
    // 2.8.2.1: el control final antes del proveedor detecta el mensaje y NO transmite
    // (el intervalo residual se reduce al tiempo entre ese control y la llamada HTTP).
    assert.equal(prov.envios, 0);
    assert.equal((await intentosDe(o.id))[0].cancelado_motivo, 'ultimo_control_mensaje_nuevo_cliente');
    return;
  }
  assert.equal(prov.envios, 1);
  assert.equal((await intentosDe(o.id))[0].estado, 'enviado');
});
await prueba('F', ++nF, 'Pausa después de transmitir: el intento NO se cancela (pudo haber salido)', async () => {
  const { o } = await lista('automatico');
  const prov = proveedorFalso('colgado');
  await lote(prov, { trasPreparar: () => pausa(true, 'tarde') });
  const [it] = await intentosDe(o.id);
  if (b.con2821) {
    // 2.8.2.1: la pausa llega antes de la llamada HTTP → el control final no transmite.
    assert.equal(it.estado, 'cancelado'); assert.equal(it.cancelado_motivo, 'ultimo_control_envio_no_permitido');
    assert.equal(prov.envios, 0);
    return;
  }
  assert.equal(it.estado, 'incierto');
  await pausa(false);
  await b.evaluar();
  await lote(proveedorFalso());
  assert.equal(prov.envios, 1);
});
await prueba('F', ++nF, 'Proveedor colgado: incierto, se detiene el lote, nunca se reenvía', async () => {
  await b.permitirEnvio('automatico');
  await b.caso({ tel: '8095550201' }); await b.caso({ tel: '8095550202' });
  await b.evaluar();
  const prov = proveedorFalso('colgado');
  const r = await lote(prov);
  assert.equal(prov.envios, 1); assert.equal(r.conteo.incierto, 1);
  await b.reloj(T + 3 * MIN);
  const prov2 = proveedorFalso();
  await lote(prov2);
  const inciertos = (await fila(`select count(*)::int n from luna_privada.intentos_27 where estado = 'incierto'`)).n;
  assert.equal(inciertos, 1);
  return { envios_primer_lote: prov.envios, sigue_incierto: inciertos };
});
await prueba('F', ++nF, 'Aceptado sin id: incierto; la conciliación lo encuentra en el historial; un solo envío', async () => {
  const { o } = await lista('automatico');
  const prov = proveedorFalso('sin_id');
  await lote(prov);
  assert.equal((await intentosDe(o.id))[0].estado, 'incierto');
  await b.reloj(T + 3 * MIN);
  prov.modo = 'ok';
  await lote(prov);
  const [it] = await intentosDe(o.id);
  assert.equal(it.estado, 'enviado'); assert.ok(it.conciliado_en);
  assert.equal(prov.envios, 1);
});
await prueba('F', ++nF, 'Respuesta tardía del proveedor: incierto y luego conciliado; un solo envío', async () => {
  const { o } = await lista('automatico');
  const prov = proveedorFalso();
  prov.modo = ({ conversacion, texto, clave }) => new Promise((ok) => setTimeout(() => {
    prov.enviados.push({ conversacion, texto, id: 'wamid.' + clave, createdAt: new Date(T).toISOString() });
    ok({ ok: true, status: 200, body: { data: { messageId: 'wamid.' + clave } } });
  }, 400));
  await lote(prov);
  assert.equal((await intentosDe(o.id))[0].estado, 'incierto');
  await new Promise((r) => setTimeout(r, 500));
  await b.reloj(T + 3 * MIN);
  await lote(prov);
  assert.equal((await intentosDe(o.id))[0].estado, 'enviado');
  assert.equal(prov.envios, 1);
});
await prueba('F', ++nF, 'Rechazo definitivo del proveedor: fallido, sin reintento', async () => {
  const { o } = await lista('automatico');
  const prov = proveedorFalso('rechazo');
  await lote(prov); await lote(prov);
  assert.equal(prov.envios, 1);
  assert.equal((await intentosDe(o.id))[0].estado, 'rechazado_proveedor');
  assert.equal((await b.opp(o.ficha)).estado, 'fallido');
});
await prueba('F', ++nF, 'El proceso muere tras reservar: a los 10 min la reserva se libera y nada salió', async () => {
  const { o } = await lista('automatico');
  const r = await reservar(o.id);
  assert.ok(r.intento);
  await b.reloj(T + 11 * MIN);
  await rpc('luna27_por_enviar', {});
  const [it] = await intentosDe(o.id);
  assert.equal(it.estado, 'cancelado'); assert.equal(it.cancelado_motivo, 'reserva_vencida');
  const prov = proveedorFalso();
  await b.evaluar();
  await lote(prov);
  assert.equal(prov.envios, 1);
  assert.equal((await fila(`select count(*)::int n from luna_privada.intentos_27 where estado = 'enviado'`)).n, 1);
});
await prueba('F', ++nF, 'Caída temporal de la base al anotar el resultado: queda «transmitiendo», se concilia, sin reenvío', async () => {
  const { o } = await lista('automatico');
  const prov = proveedorFalso();
  const caida = (n, a) => (n === 'luna27_resultado' ? Promise.reject(new Error('conexión perdida')) : rpc(n, a));
  const r = await ejecutarLote({ rpc: caida, envioReal: true, ms: 200, enviar: (x) => { cuenta.intento_transmision++; return prov.enviar(x); }, historial: prov.historial });
  assert.equal(r.conteo.sin_anotar, 1);
  assert.equal((await intentosDe(o.id))[0].estado, 'transmitiendo');
  await b.reloj(T + 3 * MIN);
  await lote(prov);
  assert.equal((await intentosDe(o.id))[0].estado, 'enviado');
  assert.equal(prov.envios, 1);
});
await prueba('F', ++nF, 'Reinicio REAL de PostgreSQL entre la reserva y la preparación', async () => {
  const { o } = await lista('automatico');
  const prov = proveedorFalso();
  const antes = b.erroresPool.length;
  await lote(prov, { trasReservar: async () => { b.reiniciar(); await new Promise((r) => setTimeout(r, 300)); } });
  assert.equal(prov.envios, 1);
  assert.equal((await intentosDe(o.id))[0].estado, 'enviado');
  return { conexiones_cortadas_contadas: b.erroresPool.length - antes };
});
await prueba('F', ++nF, 'Webhook/resultado repetido: un solo mensaje registrado', async () => {
  const { o } = await lista('automatico');
  const prov = proveedorFalso();
  await lote(prov);
  const [it] = await intentosDe(o.id);
  const otra = await rpc('luna27_resultado', { p_intento: it.id, p_resultado: 'enviado', p_externo: it.externo });
  assert.equal(otra, false);
  const n = (await fila(`select count(*)::int n from sales_messages where raw_data->>'origen' = 'luna_seguimiento_27'`)).n;
  assert.equal(n, 1);
});

// ═════════════════════════════════════════════════════════════════════════
// G. Permisos, multiempresa y configuración
// ═════════════════════════════════════════════════════════════════════════
await prueba('G', 1, 'La app no puede autorizar el envío real', async () => {
  await rechaza(() => config({ envio_real_autorizado: true }), /no se autoriza desde la aplicación/);
  assert.equal((await fila('select envio_real_autorizado e from luna_privada.config_27 where empresa = $1', [A])).e, false);
});
await prueba('G', 2, 'La app no cambia consentimiento_auto, deteccion_desde ni version', async () => {
  await rechaza(() => config({ consentimiento_auto: true }), /no se cambia desde la aplicación/);
  await rechaza(() => config({ deteccion_desde: iso(T) }), /no se cambia desde la aplicación/);
  await rechaza(() => config({ version: 99 }), /no se cambia desde la aplicación/);
});
await prueba('G', 3, 'Un vendedor no configura, no pausa, no ve el panel', async () => {
  await rechaza(() => config({ modo: 'automatico' }, VENDEDOR_A), /Solo administrador/);
  await rechaza(() => pausa(true, 'x', VENDEDOR_A), /Solo administrador/);
  await rechaza(() => panel({}, VENDEDOR_A), /Solo administrador/);
});
await prueba('G', 4, 'Panel de otra empresa: no ve las oportunidades de la piloto', async () => {
  await b.caso(); await b.evaluar();
  await q(`insert into luna_privada.config_27(empresa) values ($1) on conflict do nothing`, [B]);
  const pb = await panel({}, ADMIN_B);
  const pa = await panel({}, ADMIN_A);
  assert.equal(pb.bandeja.length, 0); assert.equal(pa.bandeja.length, 1);
});
await prueba('G', 5, 'Filtros del panel: producto, motivo, ventana y consentimiento', async () => {
  await b.caso({ producto: 'cadena 428', tel: '8095550301' });
  await b.caso({ producto: 'kit de arrastre CG', tel: '8095550302', consentimiento: false });
  await b.evaluar();
  assert.equal((await panel({ producto: 'cadena' })).bandeja.length, 1);
  assert.equal((await panel({ motivo: 'sin_consentimiento' })).bandeja.length, 1);
  assert.equal((await panel({ consentimiento: 'vigente' })).bandeja.length, 1);
  assert.equal((await panel({ ventana: 'abierta' })).bandeja.length, 2);
  assert.equal((await panel({ ventana: 'vencida' })).bandeja.length, 0);
  const x = (await panel()).bandeja[0];
  for (const k of ['minutos_ventana', 'consentimiento', 'historial', 'origen', 'plantilla']) assert.ok(k in x, k);
});
await prueba('G', 6, 'Sin sesión (anon) no se llama al panel ni a las acciones', async () => {
  const c = await b.pool.connect();
  try {
    await c.query('begin'); await c.query('set local role anon');
    await rechaza(() => c.query('select public.luna27_panel()'), /permission denied/);
    await c.query('rollback'); await c.query('begin'); await c.query('set local role anon');
    await rechaza(() => c.query(`select public.luna27_accion(gen_random_uuid(), 'aprobar', '{}')`), /permission denied|Solo administrador/);
    await c.query('rollback');
  } finally { c.release(); }
});
await prueba('G', 7, 'Un usuario de la app no lee las tablas privadas', async () => {
  await rechaza(() => comoAdmin('select count(*) r from luna_privada.aprobaciones_27'), /permission denied/);
  await rechaza(() => comoAdmin('select count(*) r from luna_privada.consentimientos_27'), /permission denied/);
});
await prueba('G', 8, 'Límites de configuración: aprobación 1–24 h, margen 30–180 min, espera mínima 18 h', async () => {
  await q(`update luna_privada.config_27 set aprobacion_horas = 100, margen_ventana_min = 5, horas_espera = 2 where empresa = $1`, [A]);
  const cfg = (await fila('select luna_privada.cfg_27($1) r', [A])).r;
  assert.equal(cfg.aprobacion_horas, 24); assert.equal(cfg.margen_ventana_min, 30); assert.equal(cfg.horas_espera, 18);
  return { aprobacion_horas: 24, margen: 30, horas_espera: 18 };
});
await prueba('G', 9, 'Dos administradores guardan a la vez: se serializan, versión +2, sin bloqueos mutuos', async () => {
  await q(`insert into profiles values ('0d000000-0000-0000-0000-00000000000d', $1, 'admin') on conflict do nothing`, [A]);
  const v0 = await version();
  await Promise.all([
    config({ plantilla_general: 'Saludos, ¿pudo resolver con lo que buscaba? Seguimos a la orden.' }),
    config({ plantilla_general: '¡Saludos! ¿Cómo le fue con la pieza? Con gusto le ayudamos.' }, '0d000000-0000-0000-0000-00000000000d'),
  ]);
  assert.equal(await version(), v0 + 2);
});
await prueba('G', 10, 'Cambios de la otra empresa no invalidan aprobaciones de la piloto', async () => {
  const { o } = await lista('aprobacion');
  await accion(o.id, 'aprobar');
  await q(`insert into luna_privada.config_27(empresa) values ($1) on conflict do nothing`, [B]);
  await config({ modo: 'automatico' }, ADMIN_B);
  await pausa(true, 'otra empresa', ADMIN_B);
  assert.equal((await aprobaciones(o.id))[0].revocada_en, null);
  assert.equal((await b.opp(o.ficha)).estado, 'aprobado');
});
await prueba('G', 11, 'Auditoría diaria: secciones separadas (real, simulación, pendiente, proyección), sin teléfonos', async () => {
  await b.caso(); await b.evaluar();
  const html = (await fila(`select luna_privada.resumen_27_html(($1::timestamptz at time zone 'America/Santo_Domingo')::date) r`, [iso(T)])).r;
  for (const s of ['Datos comerciales reales', 'Simulación', 'Pendiente de verificar', 'Proyección', 'NO autorizado']) assert.ok(html.includes(s), s);
  assert.doesNotMatch(html, /809\d{7}|8095550100/);
  assert.doesNotMatch(html, /Sección no disponible/);
  return { bytes: html.length };
});
await prueba('G', 12, 'La auditoría muestra el error en vez de esconderlo', async () => {
  // Se rompe una pieza que usa (dentro de una transacción que se deshace).
  const c = await b.pool.connect();
  let html;
  try {
    await c.query('begin');
    await c.query('drop function luna_privada.metricas_27(uuid, timestamptz, timestamptz, uuid)');
    html = (await c.query(`select luna_privada.resumen_27_html(current_date) r`)).rows[0].r;
  } finally {
    await c.query('rollback');
    c.release();
  }
  assert.match(html, /Sección no disponible/);
});
await prueba('G', 13, 'Métricas por empresa: la otra empresa no suma en la piloto', async () => {
  await b.caso();
  await q(`insert into luna_privada.config_27(empresa) values ($1) on conflict do nothing`, [B]);
  await b.caso({ empresa: B, tel: '8095550999' });
  await b.evaluar();
  const m = (await panel()).metricas;
  assert.equal(m.sin_respuesta, 1);
});
await prueba('G', 14, 'Simulación: el lote no reserva ni llama al proveedor aunque haya aptos', async () => {
  await b.caso(); await b.evaluar();
  const prov = proveedorFalso();
  const r = await ejecutarLote({ rpc, envioReal: false, enviar: prov.enviar, historial: prov.historial });
  assert.equal(prov.envios, 0); assert.equal(r.envioReal, false);
  assert.equal((await fila('select count(*)::int n from luna_privada.intentos_27')).n, 0);
  assert.equal((await fila('select luna_privada.disparar_envio_27() r')).r, null);
});
await prueba('G', 15, 'Programador: detección cada 5 min registrada; evaluación y envío conservan su horario', async () => {
  const jobs = (await q(`select jobname, schedule from cron.job order by 1`)).rows;
  const j = Object.fromEntries(jobs.map((x) => [x.jobname, x.schedule]));
  assert.equal(j['luna-277-detectar'], '*/5 * * * *');
  assert.ok(j['luna-27-evaluar']); assert.ok(j['luna-27-enviar']);
  return j;
});

// ═════════════════════════════════════════════════════════════════════════
// S. Estrés y casos límite
// ═════════════════════════════════════════════════════════════════════════
const concurrencia = [];
await prueba('S', 1, '100 reservas simultáneas de la misma oportunidad → 1', async () => {
  const { o } = await lista('automatico');
  const rs = await Promise.all(Array.from({ length: 100 }, () => reservar(o.id)));
  const ok = rs.filter((r) => r?.intento).length;
  assert.equal(ok, 1);
  concurrencia.push({ prueba: '100 reservas misma oportunidad', concedidas: ok });
  return { concedidas: ok };
});
await prueba('S', 2, '100 clientes aptos + 100 lotes simultáneos: tope diario respetado, sin duplicados', async () => {
  await b.permitirEnvio('automatico');
  await q(`update luna_privada.config_27 set limite_diario = 50 where empresa = $1`, [A]);
  for (let i = 0; i < 100; i++) await b.caso({ tel: '809' + String(5600000 + i) });
  await b.evaluar();
  const prov = proveedorFalso();
  const t0 = Date.now();
  await Promise.all(Array.from({ length: 100 }, () => lote(prov)));
  const ms = Date.now() - t0;
  const env = (await fila(`select count(*)::int n, count(distinct oportunidad)::int o, count(distinct telefono)::int t
                           from luna_privada.intentos_27 where estado = 'enviado'`));
  assert.ok(env.n <= 50, `enviados ${env.n}`); assert.equal(env.n, env.o); assert.equal(env.n, env.t);
  assert.equal(prov.envios, env.n);
  concurrencia.push({ prueba: '100 lotes / 100 clientes', enviados: env.n, tope: 50, ms });
  return { enviados: env.n, ms };
});
await prueba('S', 3, 'Mismo cliente en tres chats con la misma pieza → un solo envío', async () => {
  await b.permitirEnvio('automatico');
  await b.caso({ telFmt: '+18095550100' });
  await b.caso({ telFmt: '1-809-555-0100', cliente: 'ninguno', precioMs: T - 19 * H });
  await b.caso({ telFmt: '809.555.0100', cliente: 'ninguno', precioMs: T - 19.5 * H });
  await b.evaluar();
  const prov = proveedorFalso();
  await Promise.all(Array.from({ length: 10 }, () => lote(prov)));
  assert.equal(prov.envios, 1);
  concurrencia.push({ prueba: 'un cliente, tres chats', envios: prov.envios });
});
await prueba('S', 4, 'Activar/desactivar a la vez que se envía: toda transmisión tiene aprobación válida de su configuración', async () => {
  await b.permitirEnvio('automatico');
  for (let i = 0; i < 30; i++) await b.caso({ tel: '809' + String(5700000 + i) });
  await b.evaluar();
  const prov = proveedorFalso();
  const modos = ['aprobacion', 'automatico', 'simulacion', 'automatico'];
  const errores = [];
  await Promise.all([
    ...Array.from({ length: 20 }, () => lote(prov)),
    ...Array.from({ length: 24 }, (_, i) => config({ modo: modos[i % 4] }).catch((e) => { errores.push(e.message); })),
    ...Array.from({ length: 6 }, () => b.evaluar().catch((e) => { errores.push(e.message); })),
  ]);
  assert.deepEqual(errores, []);
  const malos = (await fila(`select count(*)::int n from luna_privada.intentos_27 i
       left join luna_privada.aprobaciones_27 a on a.id = i.aprobacion_id
      where i.estado in ('transmitiendo', 'enviado', 'incierto', 'rechazado_proveedor')
        and (a.id is null or a.usada_en is null or a.modo <> 'automatico' or a.intento <> i.id)`)).n;
  assert.equal(malos, 0);
  const tx = (await fila(`select count(*)::int n from luna_privada.intentos_27 where estado <> 'cancelado' and estado <> 'reservado'`)).n;
  concurrencia.push({ prueba: 'cambios de modo concurrentes', transmisiones: tx, transmisiones_sin_aprobacion_valida: malos });
  return { transmisiones: tx };
});
await prueba('S', 5, 'Revocación concurrente: nada se transmite después de revocar', async () => {
  await b.permitirEnvio('automatico');
  const casos = [];
  for (let i = 0; i < 20; i++) casos.push(await b.caso({ tel: '809' + String(5800000 + i) }));
  await b.evaluar();
  const ops = await Promise.all(casos.map((c) => b.opp(c.ficha)));
  const prov = proveedorFalso();
  await Promise.all([
    ...Array.from({ length: 10 }, () => lote(prov)),
    ...ops.slice(0, 10).map((o) => accion(o.id, 'revocar_consentimiento', { motivo: 'concurrente' })),
  ]);
  const malos = (await fila(`select count(*)::int n from luna_privada.eventos_27 t
       join luna_privada.eventos_27 r on r.oportunidad = t.oportunidad and r.tipo = 'accion' and r.motivo = 'revocar_consentimiento'
      where t.tipo = 'transmision' and t.id > r.id`)).n;
  assert.equal(malos, 0);
  concurrencia.push({ prueba: 'revocación concurrente', transmisiones_despues_de_revocar: malos });
});
await prueba('S', 6, '100 lotes simultáneos sin nada apto: cero errores, cero llamadas', async () => {
  await b.permitirEnvio('automatico');
  const prov = proveedorFalso();
  const rs = await Promise.all(Array.from({ length: 100 }, () => lote(prov)));
  assert.equal(prov.envios, 0);
  assert.ok(rs.every((r) => Object.keys(r.conteo).length === 0));
});
await prueba('S', 7, 'Tope diario de 20 con 40 aptos y 40 lotes: máximo 20', async () => {
  await b.permitirEnvio('automatico');
  for (let i = 0; i < 40; i++) await b.caso({ tel: '809' + String(5900000 + i) });
  await b.evaluar();
  const prov = proveedorFalso();
  await Promise.all(Array.from({ length: 40 }, () => lote(prov)));
  assert.ok(prov.envios <= 20, String(prov.envios));
  concurrencia.push({ prueba: 'tope diario 20', envios: prov.envios });
});

// ═════════════════════════════════════════════════════════════════════════
await b.cerrar();
const ok = resultados.filter((r) => r.ok).length;
const porGrupo = {};
for (const r of resultados) {
  porGrupo[r.grupo] ??= { total: 0, ok: 0 };
  porGrupo[r.grupo].total++; if (r.ok) porGrupo[r.grupo].ok++;
}
const dir = 'docs/evidencias/luna277';
mkdirSync(dir, { recursive: true });
const comun = { generado: new Date().toISOString(), entorno: 'PostgreSQL 17 aislado y temporal; proveedor de mensajería falso; sin datos reales' };
const escribir = (nombre, datos) => writeFileSync(`${dir}/${nombre}.json`, JSON.stringify({ ...comun, ...datos }, null, 2) + '\n');
escribir('pruebas-integracion', {
  total: resultados.length, ok, fallidas: resultados.length - ok, por_grupo: porGrupo,
  duracion_ms: Date.now() - inicio, categorias: cuenta, conteo_lotes: conteoLotes, resultados,
});
escribir('validacion-aprobaciones', { pruebas: resultados.filter((r) => r.grupo === 'A') });
escribir('validacion-comercial', {
  prohibidos: PROHIBIDOS.length, permitidos: PERMITIDOS.length, modelos: MODELOS.length, piezas_inseguras: PIEZAS_INSEGURAS.length,
  pruebas: resultados.filter((r) => r.grupo === 'B'), biblioteca: comercial,
});
escribir('validacion-consentimiento', { pruebas: resultados.filter((r) => r.grupo === 'D'), clasificacion: consentimiento });
escribir('pruebas-concurrencia', {
  pruebas: resultados.filter((r) => r.grupo === 'S' || (r.grupo === 'F')), resumen: concurrencia,
});
console.log(`\n${ok}/${resultados.length} pruebas 2.7.7 · ${JSON.stringify(porGrupo)}`);
console.log('Categorías:', JSON.stringify(cuenta));
process.exit(ok === resultados.length ? 0 : 1);
