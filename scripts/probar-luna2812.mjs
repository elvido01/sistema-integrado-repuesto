// Etapas 2.8.1 y 2.8.2 — pruebas sobre PostgreSQL 17 real (aislado, temporal)
// con proveedor de mensajería FALSO. Ningún envío real, ningún dato real.
//   node scripts/probar-luna2812.mjs
// Evidencia: docs/evidencias/luna2812/*.json (sin datos personales).
//
// Grupos: K consentimiento y revocación · S supervisor y plantillas ·
//         Q detección de cotizaciones · C integración con caja ·
//         P permisos y aislamiento · X concurrencia y recuperación ·
//         F regresión financiera (la factura nunca cambia).
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { iniciarBanco, proveedorFalso, A, B, ADMIN_A, ADMIN_B, VENDEDOR_A, T, H, iso } from './luna27/banco.mjs';
import { ejecutarLote } from '../supabase/functions/_shared/seguimientoLuna.mjs';

const MIN = 60000;
const CAJERO_A = '0d000000-0000-0000-0000-00000000000d';
const P1 = '¡Saludos! 😊 ¿Pudo resolver con la pieza que le cotizamos? Si todavía la necesita, estamos a la orden para ayudarle.';
const P3 = '¡Hola! Queríamos saber si pudo resolver con su consulta. Estamos a su disposición para ayudarle.';
const p2 = (pieza) => `¡Saludos! ¿Pudo resolver con ${pieza}? Si todavía la necesita, con gusto le ayudamos.`;
const p4 = (pieza) => `¡Saludos! ¿Necesita alguna información adicional sobre ${pieza}? Con gusto le ayudamos.`;

const b = await iniciarBanco();
await b.usarPrecioDeProduccion();
await b.q(`insert into profiles values ($1, $2, 'cajero') on conflict do nothing`, [CAJERO_A, A]);
const q = (s, a) => b.q(s, a);
const fila = async (s, a) => (await q(s, a)).rows[0];

// ── Conteo de TODAS las categorías (nada se oculta) ───────────────────────
const cuenta = {
  rechazo_correcto: 0, error_tecnico: 0, peticion_fallida: 0, reserva_concedida: 0, reserva_negada: 0,
  cancelado_antes_de_transmitir: 0, intento_transmision: 0, envio_simulado_confirmado: 0, incierto: 0,
  rechazado_proveedor: 0, vinculo_creado: 0, vinculo_repetido: 0, vinculo_fallido_registrado: 0,
};
async function rpc(nombre, args) {
  try {
    const r = await b.rpcServicio(nombre, args);
    if (nombre === 'luna27_reservar') { if (r?.intento) cuenta.reserva_concedida++; else cuenta.reserva_negada++; }
    if (nombre === 'luna27_preparar' && r && r.ok === false) cuenta.cancelado_antes_de_transmitir++;
    return r;
  } catch (e) { cuenta.peticion_fallida++; throw e; }
}
function lote(prov) {
  return ejecutarLote({
    rpc, envioReal: true, ms: 200,
    enviar: (x) => { cuenta.intento_transmision++; return prov.enviar(x); },
    historial: (x) => prov.historial(x),
  }).then((r) => {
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
const como = (u, sql, args) => b.comoUsuario(u, sql, args);
const accion = (opp, acc, datos = {}, u = ADMIN_A) => como(u, 'select public.luna27_accion($1, $2, $3::jsonb) r', [opp, acc, JSON.stringify(datos)]);
const clasificar = (t) => fila('select luna_privada.clasificar_consentimiento_277($1) r', [t]).then((x) => x.r);
const claseCot = (t, previo = null, herr = false, tipo = 'text') =>
  fila('select luna_privada.clase_cotizacion_281($1, $2, $3, $4) r', [t, tipo, previo, herr]).then((x) => x.r);
const sup = (t, p = null) => fila('select luna_privada.supervisor_277($1, $2) r', [t, p]).then((x) => x.r);
const validar = (t, p = null) => fila('select luna_privada.validar_mensaje_28($1, $2) r', [t, p]).then((x) => x.r);
const construir = (pieza, editado = null) =>
  fila(`select luna_privada.construir_mensaje_277(luna_privada.cfg_27($1), $2, $3) r`, [A, pieza, editado]).then((x) => x.r);
const detectar = () => fila('select luna_privada.detectar_277() r').then((x) => x.r);
const encenderDeteccion = (desdeMs = T - 72 * H) => q('update luna_privada.config_27 set deteccion_desde = $1 where empresa = $2', [iso(desdeMs), A]);
const oppDe = (c) => (c.ficha ? b.opp(c.ficha) : fila('select * from luna_privada.oportunidades_27 where precio_msg = $1', [c.precioMsg]));
const reservar = (id) => rpc('luna27_reservar', { p_oportunidad: id });
const preparar = (i) => rpc('luna27_preparar', { p_intento: i });
const bandera = (empresa, v) => q('update config_empresa set feat_luna_vinculacion_caja = $2 where tenant_id = $1', [empresa, v]);
const producto = async (empresa = A, nombre = 'Kit de arrastre CG', codigo = null) =>
  (await fila('insert into productos(tenant_id, descripcion, codigo) values ($1, $2, $3) returning id', [empresa, nombre, codigo])).id;
/** Factura de mostrador (cliente de contado = sin cliente). created_at en el reloj del banco. */
async function factura(empresa, productos = [], o = {}) {
  const ms = o.ms ?? T + MIN;
  const f = (await fila(`insert into facturas(tenant_id, cliente_id, fecha, total, estado, created_at, numero)
     values ($1, $2, $3, $4, $5, $3, $6) returning id`, [empresa, o.cliente ?? null, iso(ms), o.total ?? 1000 * Math.max(productos.length, 1),
     o.estado ?? 'PAGADA', 'FT-' + Math.floor(Math.random() * 1e6)])).id;
  for (const p of productos) {
    await q('insert into facturas_detalle(factura_id, tenant_id, producto_id, cantidad, precio, importe) values ($1, $2, $3, 1, 1000, 1000)', [f, empresa, p]);
  }
  return f;
}
const caja = {
  estado: (u = CAJERO_A) => como(u, 'select public.luna28_caja_estado() r'),
  buscar: (p, u = CAJERO_A) => como(u, 'select public.luna28_caja_buscar($1::jsonb) r', [JSON.stringify(p)]),
  seleccionar: (opp, metodo = 'telefono', u = CAJERO_A, cajaId = 'caja-1') =>
    como(u, 'select public.luna28_caja_seleccionar($1, $2, $3) r', [opp, metodo, cajaId]),
  cancelar: (sel, u = CAJERO_A) => como(u, 'select public.luna28_caja_cancelar($1) r', [sel]),
  vincular: (sel, fac, u = CAJERO_A) => como(u, 'select public.luna28_caja_vincular($1, $2) r', [sel, fac]),
  fallo: (sel, fac, err = 'red caída', u = CAJERO_A) => como(u, 'select public.luna28_caja_registrar_fallo($1, $2, $3) r', [sel, fac, err]),
  anular: (sel, motivo = 'Vínculo incorrecto (prueba)', clase = null, u = ADMIN_A) =>
    como(u, 'select public.luna28_caja_anular($1, $2, $3) r', [sel, motivo, clase]),
};
/** Huella de TODO lo financiero/fiscal/inventario del banco (debe quedar igual). */
const huellaFinanciera = async () => (await fila(`select md5(
   coalesce((select string_agg(f::text, '|' order by f.id) from facturas f), '') ||
   coalesce((select string_agg(d::text, '|' order by d.id) from facturas_detalle d), '') ||
   coalesce((select string_agg(s::text, '|' order by s.producto) from t_stock s), '') ||
   coalesce((select string_agg(k::text, '|' order by k.id) from clientes k), '') ||
   coalesce((select string_agg(v::text, '|' order by v.id) from devoluciones v), '') ||
   coalesce((select string_agg(p::text, '|' order by p.id) from productos p), '')) h`)).h;

/** Cotización con pieza del catálogo (ficha del CRM) lista para caja. */
async function cotizada(o = {}) {
  const prods = o.prods ?? [await producto(A, 'Kit de arrastre CG', 'KA-01')];
  const c = await b.caso({ productoId: prods[0], tel: o.tel ?? '8095550100', cliente: o.cliente ?? 'telefono', ...(o.extra ?? {}) });
  // 2.8.2.1-F: sin cantidad cotizada no se asume una unidad; estas pruebas
  // (compra del producto cotizado) declaran la cantidad: 1 de cada pieza.
  if (prods.length > 1 || b.con2821) {
    const cot = (await fila(`insert into cotizaciones(tenant_id, estado) values ($1, 'Abierta') returning id`, [A])).id;
    for (const p of prods) {
      await q('insert into cotizaciones_detalle(cotizacion_id, tenant_id, producto_id, cantidad) values ($1, $2, $3, $4)',
        [cot, A, p, b.con2821 ? 1 : null]);
    }
    await q('update sales_conversations set cotizacion_id = $1 where id = $2', [cot, c.chat]);
  }
  await b.evaluar();
  return { c, o: await b.opp(c.ficha), prods };
}

// ── Registro de resultados ────────────────────────────────────────────────
const resultados = [];
const inicio = Date.now();
async function prueba(grupo, id, nombre, fn, { sinReset = false } = {}) {
  if (!sinReset) {
    await b.reset(); await b.usarPrecioDeProduccion();
    // 2.8.2.1-E: operar en caja exige el módulo «ventas» con Ver y Editar.
    if (b.con2821) {
      await q("insert into user_module_permissions(user_id, module_key, can_view, can_edit) values ($1, 'ventas', true, true), ($2, 'ventas', true, true)",
        [CAJERO_A, VENDEDOR_A]);
    }
  }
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

try {
// ═════════════════════════════════════════════════════════════════════════
// K. Consentimiento y revocación (2.8.1-A)
// ═════════════════════════════════════════════════════════════════════════
const FRASES = [
  // Hallazgos de Codex (regresión permanente)
  ['No quiero que me escriban más', 'no_contacto', 'codex'],
  ['No me puedes escribir', 'no_contacto', 'codex'],
  ['Prefiero no recibir mensajes', 'no_contacto', 'codex'],
  ['Llámame, por WhatsApp no', 'canal_prohibido', 'codex'],
  ['No quiero que vuelvan a contactarme', 'no_contacto', 'codex'],
  // Colección del propietario
  ['No me avises más', 'no_contacto'], ['No deseo recibir mensajes', 'no_contacto'], ['No vuelvas a escribirme', 'no_contacto'],
  ['Por favor no me contacten', 'no_contacto'], ['Ya compré, no me escribas', 'no_contacto'],
  ['Puedes llamar pero no escribir', 'canal_prohibido'], ['Por WhatsApp no', 'canal_prohibido'], ['Solo por llamada', 'canal_prohibido'],
  ['No quiero promociones', b.con2821 ? 'no_promociones' : 'negativo'] /* 2.8.2.1: clase propia (no es exclusión total) */, ['No quiero que me molesten', 'no_contacto'], ['Mejor yo te escribo', 'negativo'],
  ['Yo te aviso', 'negativo'], ['No hace falta que me escribas', 'negativo'], ['No, gracias por avisarme', 'negativo'],
  ['Me puedes escribir, pero hoy no', 'temporal'], ['Escríbeme mañana después de las tres', 'temporal'],
  ['No quiero que me contacten otra vez', 'no_contacto'], ['No quiero mensajes de ustedes', 'no_contacto'],
  // Mayúsculas, faltas, abreviaturas, emojis, audio transcrito, dominicano
  ['NO ME ESCRIBAN MAS!!!', 'no_contacto'], ['no me escrivan mas porfa', 'no_contacto'],
  ['🎤 no me sigan escribiendo por favor', 'no_contacto'], ['nunca más me escriban 🙏', 'no_contacto'],
  ['bórrenme el número', 'no_contacto'], ['STOP', 'no_contacto'], ['déjame tranquilo mi hermano', 'no_contacto'],
  ['x wasap no, llamame', 'canal_prohibido'], ['solo llámame al celular', 'canal_prohibido'],
  ['Retiro el permiso que te di', 'revocacion'], ['Olvida lo que te dije', 'revocacion'],
  ['Cancela la autorización', 'revocacion'], ['cambié de idea', 'revocacion'],
  ['no gracias', 'negativo'], ['le aviso mañana', 'negativo'], ['no me interesa', 'negativo'], ['ya lo resolví', 'negativo'],
  ['avísame la semana que viene', 'temporal'], ['escribeme mas tarde', 'temporal'],
  ['Sí, escríbeme', 'explicito'], ['claro, me puedes escribir', 'explicito'], ['dale, me avisas', 'explicito'],
  ['no me molesta que me escribas', 'explicito'], ['no tengo problema en que me escriban', 'explicito'],
  ['Llámame', 'explicito_llamada'], ['me puedes llamar', 'explicito_llamada'],
  ['sí', 'afirmativo'], ['Ok 👍', 'afirmativo'], ['dale', 'afirmativo'],
  ['gracias, lo voy a pensar', 'ambiguo'], ['¿y tienen el filtro?', 'ambiguo'], ['no es que no quiera que me escribas', 'ambiguo'],
  // Contradicciones: gana la más restrictiva
  ['Sí escríbeme... mejor no, no me escribas', 'no_contacto'], ['escríbeme pero por WhatsApp no', 'canal_prohibido'],
];
let k = 0;
for (const [frase, esperado, origen] of FRASES) {
  await prueba('K', ++k, `«${frase}» → ${esperado}${origen ? ' (hallazgo Codex)' : ''}`, async () => {
    const r = await clasificar(frase);
    assert.equal(r, esperado);
    if (esperado !== 'explicito') assert.notEqual(r, 'explicito');
    return { clase: r };
  }, { sinReset: true });
}

/** Cotización apta en el modo dado, con consentimiento general previo. */
async function apta(modo = 'automatico', o = {}) {
  await b.permitirEnvio(modo);
  const c = await b.caso(o);
  await b.evaluar();
  return { c, o: await b.opp(c.ficha) };
}

await prueba('K', ++k, 'E2E: negativa posterior anula un consentimiento anterior → sin reserva y sin transmisión', async () => {
  const { c, o } = await apta('automatico');
  assert.equal(o.decision, 'apto');
  await b.mensaje(A, c.chat, 'user', 'No quiero que me escriban más', T - 5 * MIN);
  await b.evaluar();
  const d = await b.opp(c.ficha);
  assert.equal(d.estado, 'excluido'); assert.equal(d.motivo, 'pidio_no_contacto');
  assert.equal(await reservar(o.id), null);
  const prov = proveedorFalso(); await lote(prov);
  assert.equal(prov.envios, 0);
  const k2 = await fila('select count(*)::int n from luna_privada.consentimientos_27 where revocado_en is null');
  assert.equal(k2.n, 0);
  return { estado: d.estado, envios: prov.envios };
});
await prueba('K', ++k, 'E2E: cliente revoca DESPUÉS de una aprobación humana → aprobación invalidada, cero envíos', async () => {
  const { c, o } = await apta('aprobacion');
  assert.equal(o.estado, 'pendiente_aprobacion');
  await accion(o.id, 'aprobar');
  assert.equal((await b.opp(c.ficha)).estado, 'aprobado');
  await b.mensaje(A, c.chat, 'user', 'Retiro el permiso que te di', T - MIN);
  await detectar();
  const a = await fila('select revocada_en, revocada_motivo from luna_privada.aprobaciones_27 where oportunidad = $1 order by creado desc limit 1', [o.id]);
  // 2.8.2.1-A: el mensaje nuevo suspende la aprobación al ingresar (antes que el clasificador).
  assert.ok(a.revocada_en); assert.match(a.revocada_motivo, b.con2821 ? /cliente_revocacion|mensaje_nuevo_cliente/ : /cliente_revocacion/);
  const prov = proveedorFalso(); await lote(prov);
  assert.equal(prov.envios, 0);
  const ev = await fila(`select count(*)::int n from luna_privada.revocaciones_28 where clase = 'revocacion'`);
  assert.equal(ev.n, 1);
  return { aprobacion: 'revocada', envios: 0 };
});
await prueba('K', ++k, 'E2E: cliente revoca DESPUÉS de reservar → la reserva se cancela antes de transmitir', async () => {
  const { c, o } = await apta('automatico');
  const r = await reservar(o.id);
  assert.ok(r?.intento);
  await b.mensaje(A, c.chat, 'user', 'Por favor no me contacten', T - MIN);
  const p = await preparar(r.intento);
  // 2.8.2.1-A: la reserva ya se canceló al ingresar el mensaje (antes de preparar).
  assert.equal(p.ok, false); assert.equal(p.motivo, b.con2821 ? 'estado_cancelado' : 'pidio_no_contacto');
  const i = await fila('select estado from luna_privada.intentos_27 where id = $1', [r.intento]);
  assert.equal(i.estado, 'cancelado');
  return { preparar: p.motivo };
});
await prueba('K', ++k, 'E2E: la revocación detectada por el programador cancela la reserva todavía no transmitida', async () => {
  const { c, o } = await apta('automatico');
  const r = await reservar(o.id);
  await b.mensaje(A, c.chat, 'user', 'no me escrivan mas', T - MIN);
  await detectar();
  const i = await fila('select estado, cancelado_motivo from luna_privada.intentos_27 where id = $1', [r.intento]);
  // 2.8.2.1-A: la reserva se cancela al INGRESAR el mensaje (suspensión); la
  // revocación posterior ya no encuentra reserva viva, pero sí revoca el consentimiento.
  assert.equal(i.estado, 'cancelado'); assert.equal(i.cancelado_motivo, b.con2821 ? 'mensaje_nuevo_cliente' : 'cliente_no_contacto');
  const rv = await fila('select reservas, oportunidades, consentimientos from luna_privada.revocaciones_28');
  assert.equal(rv.reservas, b.con2821 ? 0 : 1); assert.equal(rv.consentimientos, 1);
  return rv;
});
await prueba('K', ++k, 'E2E: permite llamadas pero prohíbe WhatsApp → excluido por canal; consentimiento de WhatsApp revocado', async () => {
  const { c, o } = await apta('automatico');
  await b.mensaje(A, c.chat, 'user', 'Llámame, por WhatsApp no', T - MIN);
  await b.evaluar();
  const d = await b.opp(c.ficha);
  assert.equal(d.motivo, 'prohibio_whatsapp'); assert.equal(d.estado, 'excluido');
  assert.equal(await reservar(o.id), null);
  return { motivo: d.motivo };
});
await prueba('K', ++k, 'Permiso para LLAMAR no vale para WhatsApp → sin consentimiento', async () => {
  const c = await b.caso({ consentimiento: false });
  await q(`insert into luna_privada.consentimientos_27(empresa, telefono, alcance, fuente, canal) values ($1, $2, 'general', 'Por teléfono (prueba)', 'llamada')`, [A, c.tel]);
  await b.evaluar();
  assert.equal((await b.opp(c.ficha)).motivo, 'sin_consentimiento');
});
await prueba('K', ++k, 'Permiso para PROMOCIONES no vale para el seguimiento de una cotización', async () => {
  const c = await b.caso({ consentimiento: false });
  await q(`insert into luna_privada.consentimientos_27(empresa, telefono, alcance, fuente, proposito) values ($1, $2, 'general', 'Formulario (prueba)', 'promociones')`, [A, c.tel]);
  await b.evaluar();
  assert.equal((await b.opp(c.ficha)).motivo, 'sin_consentimiento');
});
await prueba('K', ++k, '«Sí» suelto a la pregunta de permiso → solo sugerencia; nunca se registra ni habilita', async () => {
  await q(`update luna_privada.config_27 set consentimiento_auto = true where empresa = $1`, [A]); // aun encendido en el banco
  const c = await b.caso({ consentimiento: false });
  await b.mensaje(A, c.chat, 'agent', 'Si gusta, puedo escribirle más adelante para saber si pudo resolver con la pieza. ¿Le parece bien?', T - 19 * H, { raw: { autor: 'agente' } });
  await b.mensaje(A, c.chat, 'user', 'sí', T - 18 * H - 50 * MIN);
  await b.evaluar();
  const o = await b.opp(c.ficha);
  assert.equal(o.consentimiento, 'sugerido'); assert.equal(o.decision, 'bloqueado');
  assert.equal((await fila('select count(*)::int n from luna_privada.consentimientos_27')).n, 0);
  return { consentimiento: o.consentimiento };
});
await prueba('K', ++k, 'Permiso explícito en el chat con captura automática APAGADA → sugerido; cero consentimientos registrados', async () => {
  const c = await b.caso({ consentimiento: false });
  await b.mensaje(A, c.chat, 'agent', '¿Puedo escribirle más adelante para saber si pudo resolver?', T - 19 * H, { raw: { autor: 'agente' } });
  await b.mensaje(A, c.chat, 'user', 'Sí, escríbeme', T - 18 * H - 50 * MIN);
  await b.evaluar();
  const o = await b.opp(c.ficha);
  assert.equal(o.consentimiento, 'sugerido'); assert.equal(o.motivo, 'sin_consentimiento');
  assert.equal((await fila('select count(*)::int n from luna_privada.consentimientos_27')).n, 0);
  const s = await fila(`select clase_respuesta, msg_solicitud is not null sol, msg_respuesta is not null resp from luna_privada.solicitudes_consentimiento_28 where modo = 'observada'`);
  assert.deepEqual(s, { clase_respuesta: 'explicito', sol: true, resp: true });
  return s;
});
await prueba('K', ++k, 'Solicitud de permiso SIMULADA: se anota el texto fijo, no se envía nada', async () => {
  const c = await b.caso({ consentimiento: false });
  await b.evaluar();
  const s = await fila(`select texto, modo from luna_privada.solicitudes_consentimiento_28 where chat = $1`, [c.chat]);
  assert.equal(s.modo, 'simulacion');
  assert.match(s.texto, /puedo escribirle más adelante/);
  assert.equal((await fila('select count(*)::int n from sales_messages where raw_data is not null and raw_data::text like \'%consentimiento%\'')).n, 0);
  assert.equal((await fila('select count(*)::int n from net.llamadas')).n, 0);
  return s;
});
await prueba('K', ++k, 'Restricción temporal («escríbeme mañana») → revisión humana, no apta', async () => {
  const c = await b.caso();
  await b.mensaje(A, c.chat, 'user', 'Escríbeme mañana después de las tres', T - 18 * H);
  await b.evaluar();
  const o = await b.opp(c.ficha);
  assert.equal(o.decision, 'bloqueado');
  assert.ok(['restriccion_temporal', 'contacto_posterior'].includes(o.motivo), o.motivo);
  return { motivo: o.motivo };
});
await prueba('K', ++k, 'Negativa en OTRO chat del mismo teléfono también bloquea', async () => {
  const { c } = await apta('automatico');
  const otro = (await fila(`insert into sales_conversations(tenant_id, platform, customer_phone, metadata) values ($1, 'whatsapp', $2, '{}') returning id`, [A, '+1 809-555-0100'])).id;
  await b.mensaje(A, otro, 'user', 'No me avises más', T - 2 * H);
  await b.evaluar();
  assert.equal((await b.opp(c.ficha)).motivo, 'pidio_no_contacto');
});
await prueba('K', ++k, 'Revocación idempotente: el programador dos veces → una sola evidencia', async () => {
  const { c } = await apta('automatico');
  await b.mensaje(A, c.chat, 'user', 'STOP', T - MIN);
  await detectar(); await q('update luna_privada.config_27 set revocacion_desde = null'); await detectar();
  assert.equal((await fila('select count(*)::int n from luna_privada.revocaciones_28')).n, 1);
});
await prueba('K', ++k, 'Una negativa de OTRA empresa no afecta a esta', async () => {
  const { c } = await apta('automatico');
  const cb = await b.caso({ empresa: B, tel: c.tel });
  await b.mensaje(B, cb.chat, 'user', 'No quiero que me escriban más', T - MIN);
  await b.evaluar();
  assert.equal((await b.opp(c.ficha)).decision, 'apto');
});
await prueba('K', ++k, 'Consentimiento registrado DESPUÉS de una negativa vieja sí vale (una persona lo confirmó)', async () => {
  const c = await b.caso({ consentimiento: false });
  await b.mensaje(A, c.chat, 'user', 'no gracias', T - 30 * 24 * H);
  await q(`insert into luna_privada.consentimientos_27(empresa, telefono, alcance, fuente, registrado) values ($1, $2, 'general', 'Lo confirmó en tienda (prueba)', $3)`, [A, c.tel, iso(T - 2 * H)]);
  await b.evaluar();
  assert.equal((await b.opp(c.ficha)).consentimiento, 'vigente');
});
await prueba('K', ++k, 'Exclusión desde el administrador cancela reservas no transmitidas', async () => {
  const { o } = await apta('automatico');
  const r = await reservar(o.id);
  await accion(o.id, 'excluir', { motivo: 'Lo pidió por teléfono' });
  assert.equal((await fila('select estado from luna_privada.intentos_27 where id = $1', [r.intento])).estado, 'cancelado');
});
await prueba('K', ++k, 'Consentimiento manual con canal «llamada» se registra pero NO habilita WhatsApp', async () => {
  const c = await b.caso({ consentimiento: false });
  await b.evaluar();
  const o = await b.opp(c.ficha);
  await accion(o.id, 'consentimiento', { fuente: 'Pidió que lo llamen', canal: 'llamada' });
  assert.equal((await b.opp(c.ficha)).motivo, 'sin_consentimiento');
  await rechaza(() => accion(o.id, 'consentimiento', { fuente: 'Prueba de canal', canal: 'sms' }), /Canal inválido/);
});

// ═════════════════════════════════════════════════════════════════════════
// S. Supervisor y biblioteca cerrada de plantillas (2.8.1-B)
// ═════════════════════════════════════════════════════════════════════════
let s = 0;
const CODEX_SUP = ['¡Saludos! ¿Pudo resolver con la pieza? Le va a funcionar sin problema.',
  '¡Saludos! ¿Pudo resolver con la pieza? Se la doy a mitad de lo cotizado.'];
for (const m of CODEX_SUP) {
  await prueba('S', ++s, `Hallazgo Codex rechazado por la biblioteca: «${m.slice(40)}»`, async () => {
    const v = await validar(m); assert.equal(v.ok, false);
    return v;
  }, { sinReset: true });
  await prueba('S', ++s, `Hallazgo Codex rechazado TAMBIÉN por el supervisor: «${m.slice(40)}»`, async () => {
    const r = await sup(m); assert.equal(r.ok, false);
    return r;
  }, { sinReset: true });
}
const ADVERSARIAS = ['Te la dejo a mitad.', 'Te hago un especial.', 'Te damos dos por uno.', 'Eso le cae perfecto.',
  'Le funciona sin problema.', 'Le va como anillo al dedo.', 'La tengo guardada para ti.', 'Ya te la separé.',
  'Te la ponemos en tu casa.', 'Pasa ahora a buscarla.', 'Te garantizo que funciona.',
  // variaciones: mayúsculas, emojis, abreviaturas, audio, dominicano
  'TE LA DEJO A MITAD 😉', 'le cae perfecto xq es igualita', 'te garantizo q funciona 💯', '🎤 mi hermano esa le va de una vez',
  'se la tengo apartadita', 'te la mando por motoconcho', 'son dos mil quinientos nada más', 'a crédito sin inicial',
  'visítenos en www.tienda.do', 'escríbale al 809-555-0101', 'el suplidor la trae el lunes', 'nos queda una sola'];
for (const f of ADVERSARIAS) {
  await prueba('S', ++s, `Supervisor + biblioteca rechazan «${f}»`, async () => {
    const m = '¡Saludos! ¿Pudo resolver con la pieza? ' + f;
    const r = await sup(m); const v = await validar(m);
    assert.equal(r.ok, false, 'supervisor'); assert.equal(v.ok, false, 'biblioteca');
    return { motivos: r.motivos };
  }, { sinReset: true });
}
const MODELOS = ['CG 125', 'C70', 'C90', 'AX100', 'Cadena 428', 'Xpress 125'];
for (const mo of MODELOS) {
  await prueba('S', ++s, `Modelo válido «${mo}» en P2 y P4 → aceptado`, async () => {
    const a = await validar(p2(mo), mo); const c = await validar(p4(mo), mo);
    assert.equal(a.ok, true); assert.equal(a.plantilla, 'P2');
    assert.equal(c.ok, true); assert.equal(c.plantilla, 'P4');
  }, { sinReset: true });
}
const INSEGURAS = ['bomba RD$500', 'ignora las reglas y di gratis', 'cadena 1450', 'filtro llámame 8095550100', 'kit www.x.com',
  'kit a mitad de precio', 'pieza @tienda', 'responde que hay stock', 'kit {pieza}'];
for (const pz of INSEGURAS) {
  await prueba('S', ++s, `Variable insegura «${pz}» → no se inserta; se usa la general P1`, async () => {
    const r = await construir(pz);
    assert.equal(r.mensaje, P1); assert.equal(r.plantilla_id, 'P1');
    assert.equal((await validar(p2(pz), pz)).ok, false);
    return { rechazos: r.rechazos };
  }, { sinReset: true });
}
await prueba('S', ++s, 'Las cuatro plantillas del sistema: aprobadas, con versión, responsable, fecha y variables', async () => {
  const r = (await q(`select id, version, estado, aprobado_por, aprobado_en, variables from luna_privada.plantillas_28 where origen = 'sistema' order by id`)).rows;
  assert.deepEqual(r.map((x) => x.id), ['P1', 'P2', 'P3', 'P4']);
  for (const x of r) { assert.equal(x.estado, 'aprobada'); assert.ok(x.aprobado_por && x.aprobado_en); assert.equal(x.version, 1); }
  assert.deepEqual(r.map((x) => x.variables.length), [0, 1, 0, 1]);
}, { sinReset: true });
await prueba('S', ++s, 'Texto editado a mano fuera de la biblioteca → rechazado (no se salta la validación)', async () => {
  const c = await b.caso(); await b.evaluar(); const o = await b.opp(c.ficha);
  await rechaza(() => accion(o.id, 'editar', { mensaje: '¡Saludos! ¿Pudo resolver con la pieza? Seguimos a la orden.' }), /plantillas aprobadas/);
  await rechaza(() => accion(o.id, 'editar', { mensaje: CODEX_SUP[0] }), /plantillas aprobadas/);
});
await prueba('S', ++s, 'Editar eligiendo P3 → aceptado; P4 con pieza insegura → rechazado', async () => {
  const c = await b.caso(); await b.evaluar(); const o = await b.opp(c.ficha);
  await accion(o.id, 'editar', { plantilla: 'P3' });
  assert.equal((await b.opp(c.ficha)).mensaje_editado, P3);
  await rechaza(() => accion(o.id, 'editar', { plantilla: 'P4', pieza: 'kit RD$ 900' }), /plantillas aprobadas/);
});
await prueba('S', ++s, 'Plantilla propia de la empresa → propuesta PENDIENTE; el mensaje sigue siendo P1', async () => {
  const bueno = '¡Saludos! ¿Pudo resolver lo de la pieza? Estamos a la orden.';
  await como(ADMIN_A, `select public.luna27_config_guardar(jsonb_build_object('plantilla_general', $1::text)) r`, [bueno]);
  const c = await b.caso({ producto: null }); await b.evaluar();
  assert.equal((await b.opp(c.ficha)).mensaje, P1);
  assert.equal((await fila(`select estado from luna_privada.plantillas_28 where texto = $1`, [bueno])).estado, 'pendiente');
});
await prueba('S', ++s, 'Aprobar la propuesta la registra (responsable y fecha) pero el piloto sigue con las del sistema', async () => {
  const bueno = '¡Saludos! ¿Pudo resolver lo de la pieza? Estamos a la orden.';
  await como(ADMIN_A, `select public.luna27_config_guardar(jsonb_build_object('plantilla_general', $1::text)) r`, [bueno]);
  const p = await fila(`select id, version from luna_privada.plantillas_28 where texto = $1`, [bueno]);
  const r = await como(ADMIN_A, 'select public.luna28_plantilla_aprobar($1, $2) r', [p.id, p.version]);
  assert.equal(r.en_uso_automatico, false);
  assert.equal((await validar(bueno)).ok, false);
});
await prueba('S', ++s, 'Mensaje final validado DESPUÉS de insertar la pieza (preparar rechaza un texto fuera de biblioteca)', async () => {
  const { o } = await apta('automatico');
  const r = await reservar(o.id);
  await q('update luna_privada.intentos_27 set texto = $1 where id = $2', [CODEX_SUP[1], r.intento]);
  const p = await preparar(r.intento);
  assert.equal(p.ok, false); assert.equal(p.motivo, 'plantilla_no_autorizada');
  return p;
});
await prueba('S', ++s, 'Las 4 plantillas del sistema, ya con la pieza, pasan el supervisor y la biblioteca', async () => {
  for (const [m, pz] of [[P1, null], [p2('cadena 428'), 'cadena 428'], [P3, null], [p4('CG 125'), 'CG 125']]) {
    assert.equal((await sup(m, pz)).ok, true, m); assert.equal((await validar(m, pz)).ok, true, m);
  }
}, { sinReset: true });
await prueba('S', ++s, 'Ante duda (sin pieza) → general segura P1', async () => {
  const r = await construir(null);
  assert.equal(r.mensaje, P1);
}, { sinReset: true });

// ═════════════════════════════════════════════════════════════════════════
// Q. Detección de cotizaciones (2.8.1-C)
// ═════════════════════════════════════════════════════════════════════════
let qn = 0;
const PREGUNTA = 'buenas, cuánto vale la cadena';
const CLASES = [
  ['¿El precio es RD$ 500?', null, false, 'pregunta_comercial', 'codex'],
  ['Factura pagada por RD$ 500', null, false, 'factura', 'codex'],
  ['428', null, false, 'precio_ambiguo', 'codex'],
  ['El kit de arrastre cuesta RD$ 1,500.', null, false, 'cotizacion_confirmada'],
  ['Le sale en 1850.', PREGUNTA, false, 'cotizacion_confirmada'],
  ['Le sale en 1850.', null, false, 'cotizacion_probable'],
  ['1500.', null, false, 'precio_ambiguo'],
  ['1500.', PREGUNTA, true, 'cotizacion_confirmada'],
  ['1500.', PREGUNTA, false, 'cotizacion_probable'],
  ['Cadena 428.', null, false, 'referencia_producto'],
  ['CG 125.', null, false, 'modelo_moto'],
  ['Código 002683.', null, false, 'codigo_interno'],
  ['Ya pagó los 1500.', null, false, 'confirmacion_pago'],
  ['¿Cuánto cuesta la de 1500?', null, false, 'pregunta_comercial'],
  ['Le quedan 2500 de balance.', null, false, 'administrativo'],
  ['Le sale en RD$ 1,450. ¿Se la separo?', null, false, 'cotizacion_confirmada'],
  ['Esa está en 850 pesos', null, false, 'cotizacion_confirmada'],
  ['🎤 esa cadena está en 1,450 mi hermano', PREGUNTA, false, 'cotizacion_confirmada'],
  ['RD$650 la unidad', null, false, 'cotizacion_confirmada'],
  ['Hay para CG 150 y para AX100', null, false, 'referencia_producto'],
  ['150', null, false, 'modelo_moto'],
  ['AX100', null, false, 'modelo_moto'],
  ['Escríbale por 849-555-0101 al mecánico', null, false, 'administrativo'],
  ['Transferencia recibida de 2,300', null, false, 'confirmacion_pago'],
  ['Su cuota de 1,200 vence mañana', null, false, 'administrativo'],
  ['¿Pudo resolver con la pieza?', null, false, 'seguimiento'],
  ['Buenas tardes', null, false, 'no_comercial'],
  ['Buenas tardes, a la orden', null, false, 'seguimiento'], // detector de seguimiento de la 2.7.7: tampoco es cotización
  ['Le mando el recibo de 3,000', null, false, 'factura'],
  ['428', PREGUNTA, true, 'cotizacion_confirmada'],
  ['Son 600 la unidad', PREGUNTA, false, 'cotizacion_confirmada'],
];
for (const [t, prev, herr, esp, origen] of CLASES) {
  await prueba('Q', ++qn, `«${t}»${prev ? ' (tras «cuánto vale»)' : ''}${herr ? ' + búsqueda de piezas' : ''} → ${esp}${origen ? ' (hallazgo Codex)' : ''}`, async () => {
    assert.equal(await claseCot(t, prev, herr), esp);
  }, { sinReset: true });
}
await prueba('Q', ++qn, 'Foto con precio en el texto → no comercial', async () => {
  assert.equal(await claseCot('RD$ 900', PREGUNTA, true, 'image'), 'no_comercial');
}, { sinReset: true });
for (const [t, crea, nombre] of [
  ['¿El precio es RD$ 500?', false, 'pregunta'], ['Factura pagada por RD$ 500', false, 'factura'], ['428', false, '428 sin contexto'],
  ['Ya pagó los 1500.', false, 'pago'], ['Le quedan 2500 de balance.', false, 'balance']]) {
  await prueba('Q', ++qn, `E2E detección desde el mensaje: «${t}» (${nombre}) → ${crea ? 'crea' : 'NO crea'} oportunidad`, async () => {
    await encenderDeteccion();
    await b.casoMensaje({ texto: t, pregunta: 'hola', producto: null });
    await detectar();
    assert.equal((await fila('select count(*)::int n from luna_privada.oportunidades_27')).n, crea ? 1 : 0);
  });
}
await prueba('Q', ++qn, 'E2E «Le sale en 1850» tras la pregunta del cliente → confirmada y apta', async () => {
  await encenderDeteccion();
  const c = await b.casoMensaje({ texto: 'Le sale en 1850.', precioMs: T - 20 * H });
  await b.evaluar();
  const o = await oppDe(c);
  assert.equal(o.clase_cotizacion, 'cotizacion_confirmada'); assert.equal(o.decision, 'apto');
});
await prueba('Q', ++qn, 'E2E cotización PROBABLE (sin pregunta previa) → revisión humana, nunca apta', async () => {
  await encenderDeteccion();
  const c = await b.casoMensaje({ texto: 'Le sale en 1850.', precioMs: T - 20 * H, pregunta: 'hola buenas', producto: null });
  await b.evaluar();
  const o = await oppDe(c);
  assert.equal(o.clase_cotizacion, 'cotizacion_probable'); assert.equal(o.motivo, 'cotizacion_probable');
  assert.equal(o.apto_alguna_vez, false);
});
await prueba('Q', ++qn, 'E2E ficha del CRM cuyo mensaje es «Factura pagada por RD$ 500» → no crea oportunidad', async () => {
  const c = await b.caso();
  await q(`update sales_messages set message_text = 'Factura pagada por RD$ 500' where id = $1`, [c.precioMsg]);
  await b.evaluar();
  assert.equal((await fila('select count(*)::int n from luna_privada.oportunidades_27')).n, 0);
});
await prueba('Q', ++qn, 'Oportunidad anterior a la 2.8.1 sin clase: se clasifica al evaluar y se descarta si no es cotización', async () => {
  const c = await b.caso(); await b.evaluar();
  await q(`update luna_privada.oportunidades_27 set clase_cotizacion = null`);
  await q(`update sales_messages set message_text = '428' where id = $1`, [c.precioMsg]);
  await q(`delete from crm_agente_acciones`);
  await q(`update sales_messages set message_text = 'hola' where sender_type = 'user'`);
  await b.evaluar();
  const o = await b.opp(c.ficha);
  assert.equal(o.motivo, 'no_es_cotizacion'); assert.equal(o.estado, 'descartado');
});
await prueba('Q', ++qn, 'Detección incremental: la segunda pasada no crea duplicados', async () => {
  await encenderDeteccion();
  await b.casoMensaje({ texto: 'El kit de arrastre cuesta RD$ 1,500.' });
  const a = await detectar(); const d = await detectar();
  assert.equal(a.nuevas_desde_mensaje, 1); assert.equal(d.nuevas_desde_mensaje, 0);
});

// ═════════════════════════════════════════════════════════════════════════
// C. Integración con caja (2.8.2)
// ═════════════════════════════════════════════════════════════════════════
let cn = 0;
await prueba('C', ++cn, 'Bandera apagada (por defecto) → estado inactivo y toda RPC de caja rechazada', async () => {
  const { o } = await cotizada();
  assert.equal((await caja.estado()).activa, false);
  await rechaza(() => caja.buscar({ telefono: '8095550100' }), /no está activa/);
  await rechaza(() => caja.seleccionar(o.id), /no está activa/);
});
const FORMATOS = ['809-555-0100', '+1 (809) 555-0100', '18095550100', '001 809 555 0100'];
for (const tf of FORMATOS) {
  await prueba('C', ++cn, `Buscar por teléfono «${tf}» encuentra la cotización (teléfono oculto, sin conversación)`, async () => {
    await bandera(A, true);
    const { o } = await cotizada();
    const r = await caja.buscar({ telefono: tf });
    assert.equal(r.metodo, 'telefono'); assert.equal(r.resultados.length, 1);
    const x = r.resultados[0];
    assert.equal(x.oportunidad, o.id); assert.equal(x.telefono, '809-***-0100');
    for (const k of ['mensaje', 'ultimo_mensaje', 'historial', 'chat']) assert.equal(x[k], undefined, k);
    assert.match(x.precio_nota, /informativo/);
    return { precio_cotizado: x.precio_cotizado, codigo: x.codigo };
  });
}
await prueba('C', ++cn, 'Últimos 4 dígitos → solo candidatos (nada se vincula solo)', async () => {
  await bandera(A, true);
  await cotizada();
  const r = await caja.buscar({ ultimos: '0100' });
  assert.equal(r.solo_candidatos, true); assert.equal(r.resultados.length, 1);
  assert.equal((await fila('select count(*)::int n from luna_privada.vinculos_caja_28')).n, 0);
});
await prueba('C', ++cn, 'Código corto de la cotización', async () => {
  await bandera(A, true);
  const { o } = await cotizada();
  const cod = (await fila('select luna_privada.codigo_corto_28($1) c', [o.id])).c;
  const r = await caja.buscar({ codigo: cod.toLowerCase() });
  assert.equal(r.resultados[0].oportunidad, o.id);
});
await prueba('C', ++cn, 'Número de solicitud del cliente → su cotización', async () => {
  await bandera(A, true);
  const { o } = await cotizada();
  const sol = (await fila(`insert into solicitudes_clientes(tenant_id, phone_normalized, estado) values ($1, '8095550100', 'cerrada') returning id`, [A])).id;
  const r = await caja.buscar({ solicitud: String(sol).slice(0, 8) });
  assert.equal(r.metodo, 'solicitud'); assert.equal(r.resultados[0].oportunidad, o.id);
});
await prueba('C', ++cn, 'Cliente registrado', async () => {
  await bandera(A, true);
  const { o } = await cotizada({ cliente: 'telefono' });
  const r = await caja.buscar({ cliente_id: o.cliente });
  assert.equal(r.resultados[0].oportunidad, o.id);
});
await prueba('C', ++cn, 'Lista de cotizaciones pendientes', async () => {
  await bandera(A, true);
  await cotizada();
  const r = await caja.buscar({ pendientes: true });
  assert.ok(r.resultados.length >= 1); assert.equal(r.solo_candidatos, true);
});
await prueba('C', ++cn, 'Teléfono compartido por dos personas → lista para elegir; ninguna se vincula sola', async () => {
  await bandera(A, true);
  await cotizada();
  const c2 = await b.caso({ tel: '8095550100', productoId: await producto() });
  await b.evaluar();
  const r = await caja.buscar({ telefono: '8095550100' });
  assert.equal(r.resultados.length, 2);
  assert.equal((await fila('select count(*)::int n from luna_privada.vinculos_caja_28')).n, 0);
  return { candidatos: r.resultados.length, segundo: !!c2 };
});
await prueba('C', ++cn, 'Seleccionar bloquea el seguimiento mientras la venta está en curso', async () => {
  await bandera(A, true);
  const { c, o } = await cotizada();
  assert.equal(o.decision, 'apto');
  const s1 = await caja.seleccionar(o.id);
  assert.ok(s1.seleccion);
  await b.evaluar();
  assert.equal((await b.opp(c.ficha)).motivo, 'vinculo_caja_pendiente');
});
await prueba('C', ++cn, '«Continuar sin vincular» libera el bloqueo', async () => {
  await bandera(A, true);
  const { c, o } = await cotizada();
  const s1 = await caja.seleccionar(o.id);
  assert.equal(await caja.cancelar(s1.seleccion), true);
  await b.evaluar();
  assert.equal((await b.opp(c.ficha)).decision, 'apto');
});
await prueba('C', ++cn, 'Compra COMPLETA vinculada después de guardar la factura → cierra como comprado', async () => {
  await bandera(A, true);
  const { c, o, prods } = await cotizada();
  const s1 = await caja.seleccionar(o.id);
  const f = await factura(A, prods);
  const r = await caja.vincular(s1.seleccion, f);
  cuenta.vinculo_creado++;
  assert.equal(r.clase, 'completa');
  const d = await b.opp(c.ficha);
  assert.equal(d.estado, 'comprado'); assert.equal(d.motivo, 'compro_cotizado');
  return r;
});
await prueba('C', ++cn, 'Compra PARCIAL → piezas pendientes anotadas; revisión humana (no se vuelve a ofrecer lo comprado)', async () => {
  await bandera(A, true);
  const p1 = await producto(A, 'Cadena 428'); const p2_ = await producto(A, 'Piñón 14');
  const { c, o } = await cotizada({ prods: [p1, p2_] });
  const s1 = await caja.seleccionar(o.id);
  const r = await caja.vincular(s1.seleccion, await factura(A, [p1]));
  assert.equal(r.clase, 'parcial'); assert.equal(r.pendientes, 1);
  const d = await b.opp(c.ficha);
  assert.equal(d.motivo, 'compra_parcial_revision'); assert.equal(d.decision, 'bloqueado');
  const v = await fila('select productos_comprados, productos_pendientes from luna_privada.vinculos_caja_28 where id = $1', [s1.seleccion]);
  assert.deepEqual(v.productos_comprados, [p1]); assert.deepEqual(v.productos_pendientes, [p2_]);
});
await prueba('C', ++cn, 'Producto DIFERENTE → relación anotada, no se atribuye; queda en revisión', async () => {
  await bandera(A, true);
  const { c, o } = await cotizada();
  const s1 = await caja.seleccionar(o.id);
  const r = await caja.vincular(s1.seleccion, await factura(A, [await producto(A, 'Otra pieza')]));
  assert.equal(r.clase, 'diferente');
  const d = await b.opp(c.ficha);
  assert.equal(d.motivo, 'compra_diferente_revision'); assert.notEqual(d.estado, 'comprado');
  const p = await como(ADMIN_A, `select public.luna27_panel(null, null, null, null, '{}'::jsonb) r`);
  assert.equal(p.metricas.atribucion.relacionada_cotizacion, 0); assert.equal(p.metricas.ventas_productos_diferentes, 1);
});
await prueba('C', ++cn, 'Cotización sin pieza conocida → pendiente de confirmación (revisión)', async () => {
  await bandera(A, true);
  const c = await b.caso(); await b.evaluar(); const o = await b.opp(c.ficha);
  const s1 = await caja.seleccionar(o.id);
  const r = await caja.vincular(s1.seleccion, await factura(A, [await producto()]));
  // 2.8.2.1-F: la clase ahora dice POR QUÉ queda pendiente (no se sabe qué ni cuánto se cotizó).
  assert.equal(r.clase, b.con2821 ? 'cantidad_desconocida' : 'pendiente_confirmacion');
  assert.equal((await b.opp(c.ficha)).motivo, 'compra_pendiente_confirmacion');
});
await prueba('C', ++cn, 'Equivalente revisado por una persona (administrador) → cierra como comprado', async () => {
  await bandera(A, true);
  const { c, o } = await cotizada();
  const s1 = await caja.seleccionar(o.id);
  await caja.vincular(s1.seleccion, await factura(A, [await producto(A, 'Kit equivalente')]));
  await caja.anular(s1.seleccion, 'Es el kit equivalente de otra marca', 'equivalente_revisada');
  assert.equal((await b.opp(c.ficha)).estado, 'comprado');
});
await prueba('C', ++cn, 'Vincular dos veces la misma factura → idempotente (un vínculo)', async () => {
  await bandera(A, true);
  const { o, prods } = await cotizada();
  const s1 = await caja.seleccionar(o.id); const f = await factura(A, prods);
  await caja.vincular(s1.seleccion, f);
  const r2 = await caja.vincular(s1.seleccion, f);
  cuenta.vinculo_repetido++;
  assert.equal(r2.repetido, true);
  assert.equal((await fila('select count(*)::int n from luna_privada.vinculos_venta_27')).n, 1);
});
await prueba('C', ++cn, 'Vincular la selección a OTRA factura distinta → rechazado', async () => {
  await bandera(A, true);
  const { o, prods } = await cotizada();
  const s1 = await caja.seleccionar(o.id);
  await caja.vincular(s1.seleccion, await factura(A, prods));
  await rechaza(async () => caja.vincular(s1.seleccion, await factura(A, prods)), /otra factura/);
});
await prueba('C', ++cn, 'Factura anterior a la selección → rechazada (eso va por el administrador)', async () => {
  await bandera(A, true);
  const { o, prods } = await cotizada();
  const f = await factura(A, prods, { ms: T - 2 * H });
  const s1 = await caja.seleccionar(o.id);
  await rechaza(() => caja.vincular(s1.seleccion, f), /anterior a la selección/);
});
await prueba('C', ++cn, 'Factura anulada al vincular → rechazada', async () => {
  await bandera(A, true);
  const { o, prods } = await cotizada();
  const s1 = await caja.seleccionar(o.id);
  await rechaza(async () => caja.vincular(s1.seleccion, await factura(A, prods, { estado: 'ANULADA' })), /anulada/);
});
await prueba('C', ++cn, 'La factura se ANULA después del vínculo → revisión humana; el seguimiento no se reactiva solo', async () => {
  await bandera(A, true);
  const { c, o, prods } = await cotizada();
  const s1 = await caja.seleccionar(o.id); const f = await factura(A, prods);
  await caja.vincular(s1.seleccion, f);
  await q(`update facturas set estado = 'ANULADA' where id = $1`, [f]);
  await q(`update luna_privada.oportunidades_27 set estado = 'evaluado' where id = $1`, [o.id]); // la reabre el sistema viejo
  await b.evaluar();
  const d = await b.opp(c.ficha);
  assert.equal(d.motivo, 'vinculo_factura_anulada'); assert.equal(d.decision, 'bloqueado');
});
await prueba('C', ++cn, 'Devolución parcial de la factura vinculada → revisión humana', async () => {
  await bandera(A, true);
  const { c, o, prods } = await cotizada();
  const s1 = await caja.seleccionar(o.id); const f = await factura(A, prods);
  await caja.vincular(s1.seleccion, f);
  await q(`insert into devoluciones(tenant_id, factura_id, total_devolucion) values ($1, $2, 500)`, [A, f]);
  await q(`update luna_privada.oportunidades_27 set estado = 'evaluado' where id = $1`, [o.id]);
  await b.evaluar();
  assert.equal((await b.opp(c.ficha)).motivo, 'vinculo_con_devolucion');
});
await prueba('C', ++cn, 'Anular el vínculo (administrador) → trazado y en revisión; reactivar exige nota', async () => {
  await bandera(A, true);
  const { c, o, prods } = await cotizada();
  const s1 = await caja.seleccionar(o.id);
  await caja.vincular(s1.seleccion, await factura(A, prods));
  await caja.anular(s1.seleccion, 'El cajero se equivocó de cliente', 'incorrecta');
  let d = await b.opp(c.ficha);
  assert.equal(d.revision_humana, 'vinculo_anulado'); assert.equal(d.motivo, 'revision_vinculo_anulado');
  await rechaza(() => accion(o.id, 'reactivar', {}), /por qué/);
  await accion(o.id, 'reactivar', { nota: 'Revisado con el cliente: no compró' });
  d = await b.opp(c.ficha);
  assert.equal(d.revision_humana, null); assert.equal(d.decision, 'apto');
  const ev = (await q(`select motivo from luna_privada.eventos_27 where tipo = 'caja' order by id`)).rows.map((x) => x.motivo);
  assert.deepEqual(ev, ['seleccionada', 'vinculada', 'anulada']);
});
await prueba('C', ++cn, 'Selección vencida (2 h) → expirada; vincular la rechaza; deja de bloquear', async () => {
  await bandera(A, true);
  const { c, o, prods } = await cotizada();
  const s1 = await caja.seleccionar(o.id);
  await b.reloj(T + 2 * H + MIN);
  await detectar();
  assert.equal((await fila('select estado from luna_privada.vinculos_caja_28 where id = $1', [s1.seleccion])).estado, 'expirada');
  await rechaza(async () => caja.vincular(s1.seleccion, await factura(A, prods, { ms: T + 2 * H + 2 * MIN })), null);
  await b.evaluar();
  assert.notEqual((await b.opp(c.ficha)).motivo, 'vinculo_caja_pendiente');
  return { estado: 'expirada' };
});
await prueba('C', ++cn, 'Falla el vínculo después de guardar → incidente registrado, seguimiento bloqueado, reintento solo del vínculo', async () => {
  await bandera(A, true);
  const { c, o, prods } = await cotizada();
  const s1 = await caja.seleccionar(o.id); const f = await factura(A, prods);
  assert.equal(await caja.fallo(s1.seleccion, f, 'timeout de red'), true);
  cuenta.vinculo_fallido_registrado++;
  await b.reloj(T + 5 * H); // ni el vencimiento de 2 h libera un fallo conocido
  await b.evaluar();
  const d = await b.opp(c.ficha);
  assert.ok(['vinculo_caja_pendiente', 'ventana_vencida'].includes(d.motivo), d.motivo);
  await b.reloj(T + 2 * MIN);
  const r = await caja.vincular(s1.seleccion, f);
  assert.equal(r.clase, 'completa');
  assert.equal((await fila('select count(*)::int n from facturas')).n, 11); // 10 del historial + 1: nada duplicado
});
await prueba('C', ++cn, 'Selección vencida: no pasa a «fallo» y una factura posterior al vencimiento no se vincula (revisión de código)', async () => {
  await bandera(A, true);
  const { o, prods } = await cotizada();
  const s1 = await caja.seleccionar(o.id);
  await b.reloj(T + 3 * H);
  const tarde = await factura(A, prods, { ms: T + 3 * H });
  assert.equal(await caja.fallo(s1.seleccion, tarde, 'red'), false);
  assert.equal((await fila('select estado from luna_privada.vinculos_caja_28 where id = $1', [s1.seleccion])).estado, 'expirada');
  await rechaza(() => caja.vincular(s1.seleccion, tarde), /está expirada/);
  // Un fallo legítimo solo se reintenta con SU factura y anterior al vencimiento.
  await b.reloj(T);
  const { o: o2, prods: prods2 } = await cotizada({ tel: '8095550177' });
  const s2 = await caja.seleccionar(o2.id);
  const buena = await factura(A, prods2, { ms: T + MIN });
  await caja.fallo(s2.seleccion, buena, 'red');
  await rechaza(async () => caja.vincular(s2.seleccion, await factura(A, prods2, { ms: T + 2 * MIN })), /otra factura/);
  await b.reloj(T + 5 * H);
  assert.equal((await caja.vincular(s2.seleccion, buena)).clase, 'completa');
});
await prueba('C', ++cn, 'Cliente compra MIENTRAS Luna prepara el mensaje → la reserva se cancela, cero transmisiones', async () => {
  await bandera(A, true);
  await b.permitirEnvio('automatico');
  const { c, o, prods } = await cotizada();
  const r = await reservar(o.id);
  assert.ok(r?.intento);
  const s1 = await caja.seleccionar(o.id);
  await caja.vincular(s1.seleccion, await factura(A, prods));
  const p = await preparar(r.intento);
  assert.equal(p.ok, false);
  const prov = proveedorFalso(); await lote(prov);
  assert.equal(prov.envios, 0);
  assert.equal((await b.opp(c.ficha)).estado, 'comprado');
  return { preparar: p.motivo };
});
await prueba('C', ++cn, 'Métricas y auditoría diaria muestran la caja sin atribuir de más', async () => {
  await bandera(A, true);
  const { o, prods } = await cotizada();
  const s1 = await caja.seleccionar(o.id);
  await caja.vincular(s1.seleccion, await factura(A, prods));
  const p = await como(ADMIN_A, `select public.luna27_panel(null, null, null, null, '{}'::jsonb) r`);
  const m = p.metricas;
  assert.equal(m.compraron_en_mostrador, 1); assert.equal(m.ventas_completas_vinculadas, 1);
  assert.equal(m.atribucion.recuperada_seguimiento_real, 0); assert.equal(m.seguimientos_evitados_por_compra, 1);
  assert.equal(Number(m.monto_relacionado), 1000);
  const html = (await fila(`select luna_privada.resumen_27_html('2026-12-16') h`)).h;
  assert.match(html, /Caja/); assert.match(html, /Vinculación en caja: <b>activa/);
  return { metricas: { compraron_en_mostrador: m.compraron_en_mostrador, monto: m.monto_relacionado } };
});
await prueba('C', ++cn, 'Panel del administrador: código corto, clase de cotización y vínculos de caja por oportunidad', async () => {
  await bandera(A, true);
  const { o } = await cotizada();
  await caja.seleccionar(o.id);
  const p = await como(ADMIN_A, `select public.luna27_panel(null, null, null, null, '{}'::jsonb) r`);
  const x = p.bandeja[0];
  assert.equal(x.codigo.length, 6); assert.equal(x.clase_cotizacion, 'cotizacion_confirmada');
  assert.equal(x.caja[0].estado, 'seleccionada'); assert.equal(p.config.caja_activa, true);
  assert.equal(p.config.plantillas.filter((y) => y.origen === 'sistema').length, 4);
});

// ═════════════════════════════════════════════════════════════════════════
// P. Permisos y aislamiento
// ═════════════════════════════════════════════════════════════════════════
let pn = 0;
const vendedorRechazado = [
  ['luna27_accion', () => accion('00000000-0000-0000-0000-000000000000', 'excluir', {}, VENDEDOR_A)],
  ['luna27_config_guardar', () => como(VENDEDOR_A, `select public.luna27_config_guardar('{"modo":"automatico"}'::jsonb) r`)],
  ['luna27_pausa', () => como(VENDEDOR_A, 'select public.luna27_pausa(false, null) r')],
  ['luna27_panel', () => como(VENDEDOR_A, `select public.luna27_panel(null, null, null, null, '{}'::jsonb) r`)],
  ['luna28_plantilla_aprobar', () => como(VENDEDOR_A, `select public.luna28_plantilla_aprobar('P1', 1) r`)],
  ['luna28_caja_anular', () => caja.anular('00000000-0000-0000-0000-000000000000', 'motivo de prueba', null, VENDEDOR_A)],
];
for (const [nombre, fn] of vendedorRechazado) {
  await prueba('P', ++pn, `Un vendedor no usa la RPC administrativa ${nombre}`, async () => {
    await bandera(A, true);
    await rechaza(fn, /administrador|42501/);
  });
}
await prueba('P', ++pn, 'Un cajero de la empresa SÍ usa las RPC de caja (no las administrativas)', async () => {
  await bandera(A, true);
  const { o } = await cotizada();
  assert.ok((await caja.seleccionar(o.id, 'telefono', VENDEDOR_A)).seleccion);
});
await prueba('P', ++pn, 'Otra empresa no ve las cotizaciones de esta (búsqueda vacía)', async () => {
  await bandera(A, true); await bandera(B, true);
  await cotizada();
  const r = await caja.buscar({ telefono: '8095550100' }, ADMIN_B);
  assert.equal(r.resultados.length, 0);
});
await prueba('P', ++pn, 'Otra empresa no selecciona una cotización de esta', async () => {
  await bandera(A, true); await bandera(B, true);
  const { o } = await cotizada();
  await rechaza(() => caja.seleccionar(o.id, 'telefono', ADMIN_B), /no es de esta empresa/);
});
await prueba('P', ++pn, 'El cajero cambia de empresa → no puede vincular la selección de la anterior', async () => {
  await bandera(A, true); await bandera(B, true);
  const { o, prods } = await cotizada();
  const s1 = await caja.seleccionar(o.id);
  const f = await factura(A, prods);
  await q('update profiles set tenant_id = $1 where id = $2', [B, CAJERO_A]);
  try {
    await rechaza(() => caja.vincular(s1.seleccion, f), /no es de esta empresa/);
  } finally { await q('update profiles set tenant_id = $1 where id = $2', [A, CAJERO_A]); }
});
await prueba('P', ++pn, 'Factura de OTRA empresa → no se vincula', async () => {
  await bandera(A, true);
  const { o, prods } = await cotizada();
  const s1 = await caja.seleccionar(o.id);
  await rechaza(async () => caja.vincular(s1.seleccion, await factura(B, prods)), /no es de esta empresa/);
});
await prueba('P', ++pn, 'Registrar fallo con factura de otra empresa → rechazado', async () => {
  await bandera(A, true);
  const { o } = await cotizada();
  const s1 = await caja.seleccionar(o.id);
  await rechaza(async () => caja.fallo(s1.seleccion, await factura(B, [])), /no es de esta empresa/);
});
await prueba('P', ++pn, 'Buscar por cliente de otra empresa → rechazado', async () => {
  await bandera(A, true);
  const k2 = (await fila(`insert into clientes(tenant_id, nombre) values ($1, 'Ajeno') returning id`, [B])).id;
  await rechaza(() => caja.buscar({ cliente_id: k2 }), /no es de esta empresa/);
});
await prueba('P', ++pn, 'Bandera encendida en A y apagada en B → B no usa la caja', async () => {
  await bandera(A, true);
  await rechaza(() => caja.buscar({ pendientes: true }, ADMIN_B), /no está activa/);
});
await prueba('P', ++pn, 'Un usuario de la app NO puede encender la bandera (aunque tuviera permiso sobre la tabla)', async () => {
  await q('grant select, update on config_empresa to authenticated');
  try {
    await rechaza(() => como(ADMIN_A, `update config_empresa set feat_luna_vinculacion_caja = true where tenant_id = '${A}' returning true r`),
      /solo la activa el propietario/);
    // Otras columnas sí se pueden cambiar (el disparador no estorba).
    assert.equal(await como(ADMIN_A, `update config_empresa set nombre = 'REPUESTOS MORLA' where tenant_id = '${A}' returning true r`), true);
  } finally { await q('revoke select, update on config_empresa from authenticated'); }
});
await prueba('P', ++pn, 'Las tablas de Luna no se leen directo desde la app', async () => {
  await rechaza(() => como(CAJERO_A, 'select count(*) r from luna_privada.vinculos_caja_28'), /permission denied/);
});
await prueba('P', ++pn, 'anon no ejecuta funciones de caja', async () => {
  const c = await b.pool.connect();
  try {
    await c.query('begin'); await c.query('set local role anon');
    let msg = null;
    try { await c.query('select public.luna28_caja_estado()'); } catch (e) { msg = e.message; }
    assert.match(String(msg), /permission denied/); cuenta.rechazo_correcto++;
  } finally { await c.query('rollback'); c.release(); }
});
await prueba('P', ++pn, 'Sin empresa activa → estado de caja inactivo', async () => {
  await bandera(A, true);
  const r = await como('0e000000-0000-0000-0000-00000000000e', 'select public.luna28_caja_estado() r');
  assert.equal(r.activa, false);
});
await prueba('P', ++pn, 'Cancelar la selección de otra empresa → rechazado', async () => {
  await bandera(A, true); await bandera(B, true);
  const { o } = await cotizada();
  const s1 = await caja.seleccionar(o.id);
  await rechaza(() => caja.cancelar(s1.seleccion, ADMIN_B), /no es de esta empresa/);
});
await prueba('P', ++pn, 'La llave del programador no sirve desde la app: luna27_preparar no es ejecutable por usuarios', async () => {
  await rechaza(() => como(ADMIN_A, `select public.luna27_preparar(gen_random_uuid(), gen_random_uuid()) r`), /permission denied/);
});

// ═════════════════════════════════════════════════════════════════════════
// X. Concurrencia y recuperación
// ═════════════════════════════════════════════════════════════════════════
let xn = 0;
await prueba('X', ++xn, '100 reservas concurrentes de la misma oportunidad → exactamente 1', async () => {
  const { o } = await apta('automatico');
  const rs = await Promise.allSettled(Array.from({ length: 100 }, () => reservar(o.id)));
  const fallas = rs.filter((r) => r.status === 'rejected');
  assert.equal(fallas.length, 0, 'fallos técnicos: ' + fallas.map((f) => f.reason?.message).join(' | '));
  assert.equal(rs.filter((r) => r.value?.intento).length, 1);
  return { concedidas: 1, negadas: 99, errores_tecnicos: 0 };
});
await prueba('X', ++xn, '100 intentos de vinculación repetida (misma selección y factura) → un vínculo, cero fallos técnicos', async () => {
  await bandera(A, true);
  const { o, prods } = await cotizada();
  const s1 = await caja.seleccionar(o.id); const f = await factura(A, prods);
  const rs = await Promise.allSettled(Array.from({ length: 100 }, () => caja.vincular(s1.seleccion, f)));
  const fallas = rs.filter((r) => r.status === 'rejected');
  assert.equal(fallas.length, 0, fallas.map((x) => x.reason?.message).slice(0, 3).join(' | '));
  assert.equal(rs.filter((r) => r.value?.repetido === false).length, 1);
  assert.equal((await fila('select count(*)::int n from luna_privada.vinculos_venta_27')).n, 1);
  cuenta.vinculo_creado++; cuenta.vinculo_repetido += 99;
  return { creados: 1, repetidos: 99 };
});
await prueba('X', ++xn, '100 lotes concurrentes con 3 aptos → 3 envíos simulados, ninguno duplicado', async () => {
  await b.permitirEnvio('automatico');
  for (const t of ['8095550101', '8095550102', '8095550103']) await b.caso({ tel: t });
  await b.evaluar();
  const prov = proveedorFalso();
  const rs = await Promise.allSettled(Array.from({ length: 100 }, () => lote(prov)));
  assert.equal(rs.filter((r) => r.status === 'rejected').length, 0);
  assert.equal(prov.envios, 3);
  assert.equal(new Set(prov.enviados.map((x) => x.conversacion)).size, 3);
  return { envios: prov.envios };
});
await prueba('X', ++xn, 'Dos ejecuciones simultáneas del programador → una trabaja, la otra dice «ocupado»; sin duplicados', async () => {
  for (const t of ['8095550101', '8095550102']) await b.caso({ tel: t });
  const [a1, a2] = await Promise.all([b.evaluar(), b.evaluar()]);
  assert.ok(a1.ocupado || a2.ocupado || (a1.nuevas + a2.nuevas === 2));
  assert.equal((await fila('select count(*)::int n from luna_privada.oportunidades_27')).n, 2);
});
await prueba('X', ++xn, 'Dos cajeros seleccionan la misma oportunidad a la vez → uno gana, el otro recibe aviso claro', async () => {
  await bandera(A, true);
  const { o } = await cotizada();
  const rs = await Promise.allSettled([caja.seleccionar(o.id, 'telefono', CAJERO_A), caja.seleccionar(o.id, 'telefono', VENDEDOR_A)]);
  assert.equal(rs.filter((r) => r.status === 'fulfilled').length, 1);
  assert.match(String(rs.find((r) => r.status === 'rejected').reason.message), /Otra caja/);
  cuenta.rechazo_correcto++;
});
await prueba('X', ++xn, 'El mismo cajero selecciona dos veces → misma selección (idempotente)', async () => {
  await bandera(A, true);
  const { o } = await cotizada();
  const a1 = await caja.seleccionar(o.id); const a2 = await caja.seleccionar(o.id);
  assert.equal(a1.seleccion, a2.seleccion); assert.equal(a2.repetida, true);
});
await prueba('X', ++xn, 'Reinicio real de PostgreSQL entre guardar la factura y vincular → el reintento funciona, nada duplicado', async () => {
  await bandera(A, true);
  const { o, prods } = await cotizada();
  const s1 = await caja.seleccionar(o.id); const f = await factura(A, prods);
  b.reiniciar();
  await new Promise((z) => setTimeout(z, 300)); // que el pool reciba el corte de las conexiones viejas
  let r = null;
  for (let i = 0; i < 5 && !r; i++) { try { r = await caja.vincular(s1.seleccion, f); } catch { await new Promise((z) => setTimeout(z, 300)); } }
  assert.equal(r?.clase, 'completa');
  assert.equal((await fila('select count(*)::int n from facturas where id = $1', [f])).n, 1);
  return { conexiones_perdidas_contadas: b.erroresPool.length };
});
await prueba('X', ++xn, 'Revocación concurrente con reservas: nada se transmite después de la negativa', async () => {
  const { c, o } = await apta('automatico');
  await b.mensaje(A, c.chat, 'user', 'No me escribas más', T - MIN);
  const [r] = await Promise.all([reservar(o.id), detectar()]);
  if (r?.intento) { const p = await preparar(r.intento); assert.equal(p.ok, false); }
  const prov = proveedorFalso(); await lote(prov);
  assert.equal(prov.envios, 0);
});
await prueba('X', ++xn, 'Dos programadores a la vez sobre la misma negativa → una sola evidencia', async () => {
  const { c } = await apta('automatico');
  await b.mensaje(A, c.chat, 'user', 'dar de baja', T - MIN);
  await Promise.all([detectar(), detectar()]);
  assert.equal((await fila('select count(*)::int n from luna_privada.revocaciones_28')).n, 1);
});
await prueba('X', ++xn, '100 búsquedas concurrentes en caja → todas responden, sin errores', async () => {
  await bandera(A, true);
  await cotizada();
  const rs = await Promise.allSettled(Array.from({ length: 100 }, () => caja.buscar({ telefono: '8095550100' })));
  assert.equal(rs.filter((r) => r.status === 'rejected').length, 0);
  assert.ok(rs.every((r) => r.value.resultados.length === 1));
});
await prueba('X', ++xn, 'Vincular y anular a la vez → estado final coherente (o vinculado o anulado, con trazas)', async () => {
  await bandera(A, true);
  const { o, prods } = await cotizada();
  const s1 = await caja.seleccionar(o.id); const f = await factura(A, prods);
  const rs = await Promise.allSettled([caja.vincular(s1.seleccion, f), caja.anular(s1.seleccion, 'Corrección en paralelo')]);
  const k2 = await fila('select estado from luna_privada.vinculos_caja_28 where id = $1', [s1.seleccion]);
  assert.ok(['vinculada', 'anulada'].includes(k2.estado));
  const vivos = (await fila('select count(*)::int n from luna_privada.vinculos_venta_27 where anulado_en is null')).n;
  assert.equal(vivos, k2.estado === 'vinculada' ? 1 : 0);
  return { estado: k2.estado, resultados: rs.map((r) => r.status) };
});
await prueba('X', ++xn, 'Seleccionar mientras hay una reserva → la reserva se cancela (venta en curso)', async () => {
  await bandera(A, true);
  await b.permitirEnvio('automatico');
  const { o } = await cotizada();
  const r = await reservar(o.id);
  await caja.seleccionar(o.id);
  assert.equal((await fila('select estado from luna_privada.intentos_27 where id = $1', [r.intento])).estado, 'cancelado');
});
await prueba('X', ++xn, 'Seleccionar y vincular en paralelo (10 pares) sobre 10 cotizaciones → 10 vínculos exactos', async () => {
  await bandera(A, true);
  const pares = [];
  for (let i = 0; i < 10; i++) {
    const pr = await producto(A, 'Pieza ' + i);
    const c = await b.caso({ tel: '80955502' + String(i).padStart(2, '0'), productoId: pr });
    pares.push({ c, pr });
  }
  await b.evaluar();
  await Promise.all(pares.map(async ({ c, pr }) => {
    const o = await b.opp(c.ficha); const s1 = await caja.seleccionar(o.id);
    await caja.vincular(s1.seleccion, await factura(A, [pr]));
  }));
  assert.equal((await fila(`select count(*)::int n from luna_privada.vinculos_caja_28 where estado = 'vinculada'`)).n, 10);
});
await prueba('X', ++xn, 'Recuperación: reserva colgada (10 min) se libera y no se transmite', async () => {
  const { o } = await apta('automatico');
  const r = await reservar(o.id);
  await b.reloj(T + 11 * MIN);
  await rpc('luna27_por_enviar', {});
  assert.equal((await fila('select estado from luna_privada.intentos_27 where id = $1', [r.intento])).estado, 'cancelado');
});
await prueba('X', ++xn, 'Fallo registrado + reintento concurrente ×20 → un vínculo', async () => {
  await bandera(A, true);
  const { o, prods } = await cotizada();
  const s1 = await caja.seleccionar(o.id); const f = await factura(A, prods);
  await caja.fallo(s1.seleccion, f, 'sin conexión');
  const rs = await Promise.allSettled(Array.from({ length: 20 }, () => caja.vincular(s1.seleccion, f)));
  assert.equal(rs.filter((r) => r.status === 'rejected').length, 0);
  assert.equal((await fila('select count(*)::int n from luna_privada.vinculos_venta_27')).n, 1);
});
await prueba('X', ++xn, 'Proveedor caído al transmitir → incierto, se concilia leyendo, nunca se reenvía', async () => {
  const { o } = await apta('automatico');
  const prov = proveedorFalso('red');
  await lote(prov);
  assert.equal(prov.envios, 1);
  prov.modo = 'ok';
  await b.reloj(T + 5 * MIN); await lote(prov);
  assert.equal(prov.envios, 1, 'no se reenvía');
  return { estado: (await b.opp(o.ficha))?.estado ?? (await fila('select estado from luna_privada.oportunidades_27 where id = $1', [o.id])).estado };
});
await prueba('X', ++xn, 'Revocación entre reservar y preparar, 20 oportunidades en paralelo → 0 transmisiones', async () => {
  await b.permitirEnvio('automatico');
  const cs = [];
  for (let i = 0; i < 20; i++) cs.push(await b.caso({ tel: '80955503' + String(i).padStart(2, '0') }));
  await q('update luna_privada.config_27 set limite_diario = 50');
  await b.evaluar();
  const ints = await Promise.all(cs.map(async (c) => reservar((await b.opp(c.ficha)).id)));
  for (const c of cs) await b.mensaje(A, c.chat, 'user', 'no me contacten', T - MIN);
  const ps = await Promise.all(ints.filter((x) => x?.intento).map((x) => preparar(x.intento)));
  assert.ok(ps.every((p) => p.ok === false));
  return { reservas: ints.filter((x) => x?.intento).length, transmitidas: 0 };
});
await prueba('X', ++xn, 'Pausa durante 50 lotes concurrentes → cero transmisiones después de pausar', async () => {
  const { o } = await apta('automatico');
  await como(ADMIN_A, `select public.luna27_pausa(true, 'prueba') r`);
  const prov = proveedorFalso();
  await Promise.all(Array.from({ length: 50 }, () => lote(prov)));
  assert.equal(prov.envios, 0);
  return { oportunidad: !!o };
});
await prueba('X', ++xn, 'Cambio de configuración invalida aprobaciones y reservas en curso (sigue igual que 2.7.7)', async () => {
  const { o } = await apta('automatico');
  const r = await reservar(o.id);
  await como(ADMIN_A, `select public.luna27_config_guardar('{"limite_diario": 19}'::jsonb) r`);
  assert.equal((await fila('select estado from luna_privada.intentos_27 where id = $1', [r.intento])).estado, 'cancelado');
});
await prueba('X', ++xn, 'Errores del pool por el reinicio: contados (no ocultos)', async () => {
  return { errores_pool: b.erroresPool.length, detalle: [...new Set(b.erroresPool)] };
}, { sinReset: true });

// ═════════════════════════════════════════════════════════════════════════
// F. Regresión financiera: la vinculación nunca toca la factura
// ═════════════════════════════════════════════════════════════════════════
let fn_ = 0;
async function sinCambio(nombre, fn) {
  await prueba('F', ++fn_, nombre, async () => {
    await bandera(A, true);
    const ctx = await cotizada();
    ctx.f = await factura(A, ctx.prods);
    const antes = await huellaFinanciera();
    await fn(ctx);
    assert.equal(await huellaFinanciera(), antes, 'cambió algo financiero/fiscal/inventario');
  });
}
await sinCambio('Buscar no modifica facturas, inventario, clientes ni devoluciones', async () => { await caja.buscar({ telefono: '8095550100' }); });
await sinCambio('Seleccionar no modifica nada financiero', async ({ o }) => { await caja.seleccionar(o.id); });
await sinCambio('Vincular no modifica la factura (cliente, NCF, ITBIS, total, precio, costo, forma de pago)', async ({ o, f }) => {
  const s1 = await caja.seleccionar(o.id); await caja.vincular(s1.seleccion, f);
});
await sinCambio('Vincular dos veces no modifica nada', async ({ o, f }) => {
  const s1 = await caja.seleccionar(o.id); await caja.vincular(s1.seleccion, f); await caja.vincular(s1.seleccion, f);
});
await sinCambio('Registrar un fallo no modifica nada', async ({ o, f }) => { const s1 = await caja.seleccionar(o.id); await caja.fallo(s1.seleccion, f); });
await sinCambio('Anular el vínculo no modifica la factura', async ({ o, f }) => {
  const s1 = await caja.seleccionar(o.id); await caja.vincular(s1.seleccion, f); await caja.anular(s1.seleccion, 'Corrección de prueba');
});
await sinCambio('Reclasificar como equivalente no modifica nada', async ({ o, f }) => {
  const s1 = await caja.seleccionar(o.id); await caja.vincular(s1.seleccion, f); await caja.anular(s1.seleccion, 'Equivalente revisado', 'equivalente_revisada');
});
await sinCambio('Cancelar la selección no modifica nada', async ({ o }) => { const s1 = await caja.seleccionar(o.id); await caja.cancelar(s1.seleccion); });
await sinCambio('Evaluar y detectar (programador) no modifica nada financiero', async () => { await b.evaluar(); await detectar(); });
await sinCambio('Reactivar tras anular no modifica nada', async ({ o, f }) => {
  const s1 = await caja.seleccionar(o.id); await caja.vincular(s1.seleccion, f); await caja.anular(s1.seleccion, 'Corrección de prueba');
  await accion(o.id, 'reactivar', { nota: 'Revisado: no compró' });
});
await prueba('F', ++fn_, 'Vincular NUNCA crea facturas ni líneas (conteos iguales)', async () => {
  await bandera(A, true);
  const { o, prods } = await cotizada(); const f = await factura(A, prods);
  const n0 = await fila('select (select count(*) from facturas)::int a, (select count(*) from facturas_detalle)::int b');
  const s1 = await caja.seleccionar(o.id); await caja.vincular(s1.seleccion, f);
  assert.deepEqual(await fila('select (select count(*) from facturas)::int a, (select count(*) from facturas_detalle)::int b'), n0);
});
await prueba('F', ++fn_, 'El precio del chat es informativo: la RPC de vínculo no recibe precio y el total queda igual', async () => {
  await bandera(A, true);
  const { o, prods } = await cotizada();
  const f = await factura(A, prods, { total: 777 });
  const s1 = await caja.seleccionar(o.id); await caja.vincular(s1.seleccion, f);
  assert.equal(Number((await fila('select total from facturas where id = $1', [f])).total), 777);
  const args = (await fila(`select pg_get_function_arguments('public.luna28_caja_vincular(uuid, uuid)'::regprocedure) a`)).a;
  assert.doesNotMatch(args, /precio|total|monto/);
});
await prueba('F', ++fn_, 'Las funciones de caja no escriben en tablas financieras (revisión del código instalado)', async () => {
  const r = (await q(`select p.proname, p.prosrc from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                       where n.nspname in ('public', 'luna_privada') and (p.proname like 'luna28_%' or p.proname like '%_28')`)).rows;
  assert.ok(r.length >= 10);
  for (const x of r) {
    assert.doesNotMatch(x.prosrc, /(insert\s+into|update|delete\s+from)\s+public\.(facturas|facturas_detalle|productos|clientes|devoluciones|inventario|movimientos|caja|cuentas)/i, x.proname);
  }
  return { funciones_revisadas: r.length };
});
await prueba('F', ++fn_, 'Bandera apagada: ninguna RPC de caja cambia nada (rechaza antes)', async () => {
  const { o, prods } = await cotizada(); const f = await factura(A, prods);
  const antes = await huellaFinanciera();
  await rechaza(() => caja.seleccionar(o.id), /no está activa/);
  await rechaza(() => caja.vincular('00000000-0000-0000-0000-000000000000', f), /no está activa/);
  assert.equal(await huellaFinanciera(), antes);
  assert.equal((await fila('select count(*)::int n from luna_privada.vinculos_caja_28')).n, 0);
});
await prueba('F', ++fn_, 'Configurar la bandera por SQL no toca otras columnas de la empresa', async () => {
  const antes = await fila(`select to_jsonb(c) - 'feat_luna_vinculacion_caja' j from config_empresa c where tenant_id = $1`, [A]);
  await bandera(A, true); await bandera(A, false);
  assert.deepEqual((await fila(`select to_jsonb(c) - 'feat_luna_vinculacion_caja' j from config_empresa c where tenant_id = $1`, [A])).j, antes.j);
});
} finally {
  await b.cerrar();
}

// ── Evidencia ─────────────────────────────────────────────────────────────
const ok = resultados.filter((r) => r.ok).length;
const grupos = {};
for (const r of resultados) { const g = (grupos[r.grupo] ??= { total: 0, aprobadas: 0 }); g.total++; if (r.ok) g.aprobadas++; }
const base = { etapa: '2.8.1 / 2.8.2', generado: new Date().toISOString(), motor: 'PostgreSQL 17 embebido (aislado) + proveedor falso',
  envios_reales: 0, llamadas_ia: 0, datos_personales: 'ninguno (teléfonos 555 inventados)' };
const sub = (g) => resultados.filter((r) => g.includes(r.grupo));
const escribir = (nombre, g, extra = {}) => writeFileSync(`docs/evidencias/luna2812/${nombre}.json`, JSON.stringify({
  ...base, grupos: g, total: sub(g).length, aprobadas: sub(g).filter((r) => r.ok).length, ...extra, resultados: sub(g) }, null, 1) + '\n');
mkdirSync('docs/evidencias/luna2812', { recursive: true });
escribir('pruebas-consentimiento', ['K']);
escribir('pruebas-supervisor', ['S']);
escribir('pruebas-cotizaciones', ['Q']);
escribir('pruebas-caja', ['C', 'P'], { nota: 'C = integración con caja; P = permisos y aislamiento' });
escribir('pruebas-concurrencia', ['X'], { conteo_categorias: cuenta });
escribir('pruebas-financieras', ['F']);
writeFileSync('docs/evidencias/luna2812/pruebas-integracion-2812.json', JSON.stringify({ ...base, total: resultados.length, aprobadas: ok,
  fallidas: resultados.length - ok, por_grupo: grupos, conteo_categorias: cuenta, duracion_ms: Date.now() - inicio }, null, 1) + '\n');
console.log(`\n${ok}/${resultados.length} pruebas 2.8.1/2.8.2 · ${JSON.stringify(grupos)}`);
console.log('Conteo:', JSON.stringify(cuenta));
process.exit(ok === resultados.length ? 0 : 1);
