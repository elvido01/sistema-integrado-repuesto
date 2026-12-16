// Etapa 2.8.2.1 — pruebas sobre PostgreSQL 17 real (aislado, temporal) con
// proveedor de mensajería FALSO. Ningún envío real, ningún dato real.
//   node scripts/probar-luna2821.mjs
// Evidencia: docs/evidencias/luna2821/*.json (sin datos personales).
//
// Grupos: A suspensión de aprobaciones · B consentimiento y negaciones ·
//         C restricciones por canal · D concurrencia (barreras controladas) ·
//         E permisos de caja · F cantidades y compras parciales ·
//         G protección financiera.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { iniciarBanco, proveedorFalso, A, B, ADMIN_A, ADMIN_B, T, H, iso } from './luna27/banco.mjs';
import { ejecutarLote } from '../supabase/functions/_shared/seguimientoLuna.mjs';

const MIN = 60000;
// Usuarios ficticios (solo existen en el banco aislado).
const U = {
  cajero: '1c000000-0000-0000-0000-000000000001',
  consulta: '1c000000-0000-0000-0000-000000000002',
  sinVentas: '1c000000-0000-0000-0000-000000000003',
  sup: '1c000000-0000-0000-0000-000000000004',
  supLv: '1c000000-0000-0000-0000-000000000005',
  multi: '1c000000-0000-0000-0000-000000000006',
  deB: '1c000000-0000-0000-0000-000000000007',
  cajero2: '1c000000-0000-0000-0000-000000000008',
  admin2: '1c000000-0000-0000-0000-000000000009',
};
const P2 = (pieza) => `¡Saludos! ¿Pudo resolver con ${pieza}? Si todavía la necesita, con gusto le ayudamos.`;

const b = await iniciarBanco();
const q = (s, a) => b.q(s, a);
const fila = async (s, a) => (await q(s, a)).rows[0];

// ── Conteo de TODAS las categorías (nada se oculta) ───────────────────────
const cuenta = {
  rechazo_correcto: 0, error_tecnico: 0, peticion_fallida: 0, reserva_concedida: 0, reserva_negada: 0,
  cancelado_antes_de_transmitir: 0, cancelado_ultimo_control: 0, intento_transmision: 0, envio_simulado_confirmado: 0,
  incierto: 0, suspensiones: 0,
};
async function rpc(nombre, args) {
  try {
    const r = await b.rpcServicio(nombre, args);
    if (nombre === 'luna27_reservar') { if (r?.intento) cuenta.reserva_concedida++; else cuenta.reserva_negada++; }
    if (nombre === 'luna27_preparar' && r && r.ok === false) cuenta.cancelado_antes_de_transmitir++;
    if (nombre === 'luna2821_ultimo_control' && r && r.ok === false) cuenta.cancelado_ultimo_control++;
    return r;
  } catch (e) { cuenta.peticion_fallida++; throw e; }
}
function lote(prov, extra = {}) {
  return ejecutarLote({
    rpc, envioReal: true, ms: 200, ...extra,
    enviar: (x) => { cuenta.intento_transmision++; return prov.enviar(x); },
    historial: (x) => prov.historial(x),
  }).then((r) => {
    if (r.conteo?.enviado) cuenta.envio_simulado_confirmado += r.conteo.enviado;
    if (r.conteo?.incierto) cuenta.incierto += r.conteo.incierto;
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
const como = (u, sql, args, o) => b.comoUsuario(u, sql, args, o);
const accion = (opp, acc, datos = {}, u = ADMIN_A) => como(u, 'select public.luna27_accion($1, $2, $3::jsonb) r', [opp, acc, JSON.stringify(datos)]);
const clasificar = (t) => fila('select luna_privada.clasificar_consentimiento_277($1) r', [t]).then((x) => x.r);
const canales = (t, ms = T) => fila('select luna_privada.canales_2821($1, $2) r', [t, iso(ms)]).then((x) => x.r);
const detectar = () => fila('select luna_privada.detectar_277() r').then((x) => x.r);
const reservar = (id) => rpc('luna27_reservar', { p_oportunidad: id });
const preparar = (i) => rpc('luna27_preparar', { p_intento: i });
const control = (i) => rpc('luna2821_ultimo_control', { p_intento: i });
const bandera = (empresa, v) => q('update config_empresa set feat_luna_vinculacion_caja = $2 where tenant_id = $1', [empresa, v]);
// La más reciente: el reloj del banco está fijo, así que primero la viva y luego la de mayor hora real.
const aprobacion = (opp) => fila(`select * from luna_privada.aprobaciones_27 where oportunidad = $1
  order by (revocada_en is null and usada_en is null) desc, creado desc, xmin::text::bigint desc limit 1`, [opp]);
const intento = (id) => fila('select * from luna_privada.intentos_27 where id = $1', [id]);
const suspensiones = (opp) => q('select * from luna_privada.suspensiones_2821 where oportunidad = $1 order by creado, id', [opp]).then((r) => r.rows);
const producto = async (empresa = A, nombre = 'Cadena 428', medida = null) =>
  (await fila('insert into productos(tenant_id, descripcion, medida) values ($1, $2, $3) returning id', [empresa, nombre, medida])).id;
const permiso = (u, modulo, ver = true, editar = true) =>
  q('insert into user_module_permissions(user_id, module_key, can_view, can_edit) values ($1, $2, $3, $4)', [u, modulo, ver, editar]);

/** Usuarios y permisos de caja de la empresa A (y uno de B). */
async function usuarios() {
  await q(`insert into profiles values ($1, $9, 'cajero'), ($2, $9, 'seller'), ($3, $9, 'seller'), ($4, $9, 'supervisor'),
           ($5, $9, 'supervisor'), ($6, $10, 'seller'), ($7, $10, 'seller'), ($8, $9, 'cajero'), ($11, $9, 'admin')
           on conflict (id) do update set tenant_id = excluded.tenant_id, role = excluded.role`,
    [U.cajero, U.consulta, U.sinVentas, U.sup, U.supLv, U.multi, U.deB, U.cajero2, A, B, U.admin2]);
  await q('delete from usuarios_empresas');
  await q(`insert into usuarios_empresas(user_id, tenant_id, rol) values ($1, $2, 'vendedor')`, [U.multi, A]);
  for (const u of [U.cajero, U.sup, U.supLv, U.multi, U.deB, U.cajero2]) await permiso(u, 'ventas');
  await permiso(U.consulta, 'ventas', true, false);
  await permiso(U.supLv, 'luna-vinculos');
}

/** Factura de mostrador (cliente de contado) con líneas [{p, c}] o ids sueltos (cantidad 1). */
async function factura(empresa, lineas = [], o = {}) {
  const ms = o.ms ?? T + MIN;
  const f = (await fila(`insert into facturas(tenant_id, cliente_id, fecha, total, estado, created_at, numero)
     values ($1, $2, $3, $4, $5, $3, $6) returning id`, [empresa, o.cliente ?? null, iso(ms), o.total ?? 1000,
     o.estado ?? 'PAGADA', 'FT-' + Math.floor(Math.random() * 1e6)])).id;
  for (const l of lineas) {
    const x = typeof l === 'string' ? { p: l, c: 1 } : l;
    await q('insert into facturas_detalle(factura_id, tenant_id, producto_id, cantidad, precio, importe) values ($1, $2, $3, $4, 1000, $5)',
      [f, empresa, x.p, x.c, 1000 * x.c]);
  }
  return f;
}
async function devolucion(empresa, facturaId, lineas) {
  const d = (await fila('insert into devoluciones(tenant_id, factura_id, total_devolucion) values ($1, $2, 1) returning id', [empresa, facturaId])).id;
  for (const l of lineas) await q('insert into devoluciones_detalle(devolucion_id, tenant_id, producto_id, cantidad) values ($1, $2, $3, $4)', [d, empresa, l.p, l.c]);
  return d;
}
/** Cotización estructurada [{p, c, u}] en un chat con su ficha; evaluada. */
async function cotizacion(lineas, o = {}) {
  const empresa = o.empresa ?? A;
  const cot = (await fila(`insert into cotizaciones(tenant_id, estado) values ($1, 'Abierta') returning id`, [empresa])).id;
  for (const l of lineas) {
    await q('insert into cotizaciones_detalle(cotizacion_id, tenant_id, producto_id, cantidad, unidad) values ($1, $2, $3, $4, $5)',
      [cot, empresa, l.p, l.c ?? null, l.u ?? null]);
  }
  const c = await b.caso({ productoId: lineas[0]?.p, cotizacion: cot, empresa, tel: o.tel ?? '8095550100' });
  await b.evaluar();
  return { c, o: await b.opp(c.ficha), cot };
}
const caja = {
  estado: (u = U.cajero, o) => como(u, 'select public.luna28_caja_estado() r', [], o),
  buscar: (p, u = U.cajero, o) => como(u, 'select public.luna28_caja_buscar($1::jsonb) r', [JSON.stringify(p)], o),
  seleccionar: (opp, u = U.cajero, o) => como(u, 'select public.luna28_caja_seleccionar($1, $2, $3) r', [opp, 'telefono', 'caja-1'], o),
  cancelar: (sel, u = U.cajero, o) => como(u, 'select public.luna28_caja_cancelar($1) r', [sel], o),
  vincular: (sel, fac, u = U.cajero, o) => como(u, 'select public.luna28_caja_vincular($1, $2) r', [sel, fac], o),
  fallo: (sel, fac, u = U.cajero, o) => como(u, 'select public.luna28_caja_registrar_fallo($1, $2, $3) r', [sel, fac, 'red caída'], o),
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
   coalesce((select string_agg(v::text, '|' order by v.id) from devoluciones_detalle v), '') ||
   coalesce((select string_agg(p::text, '|' order by p.id) from productos p), '')) h`)).h;

/** Oportunidad APROBADA por una persona (modo aprobación) con consentimiento previo. */
async function aprobada(o = {}) {
  await b.permitirEnvio('aprobacion');
  const c = await b.caso(o);
  await b.evaluar();
  const opp = await b.opp(c.ficha);
  assert.equal(opp.estado, 'pendiente_aprobacion');
  await accion(opp.id, 'aprobar', { entrada: opp.entrada?.huella });
  assert.equal((await b.opp(c.ficha)).estado, 'aprobado');
  return { c, o: await b.opp(c.ficha) };
}
/** Oportunidad apta en modo automático (aprobación automática con evidencia). */
async function automatica(o = {}) {
  await b.permitirEnvio('automatico');
  const c = await b.caso(o);
  await b.evaluar();
  const opp = await b.opp(c.ficha);
  assert.equal(opp.estado, 'aprobado');
  return { c, o: opp };
}
/** Mantiene el cerrojo de la empresa desde otra conexión (simula al programador ocupado). */
async function conCerrojo(fn) {
  const c = await b.pool.connect();
  try {
    await c.query('select pg_advisory_lock(hashtextextended($1::text, 27))', [A]);
    return await fn();
  } finally {
    await c.query('select pg_advisory_unlock(hashtextextended($1::text, 27))', [A]);
    c.release();
  }
}

// ── Registro de resultados ────────────────────────────────────────────────
const resultados = [];
const inicio = Date.now();
async function prueba(grupo, id, nombre, fn, { sinReset = false, etiqueta = null } = {}) {
  if (!sinReset) { await b.reset(); await b.usarPrecioDeProduccion(); await usuarios(); }
  const t0 = Date.now();
  try {
    const detalle = await fn();
    resultados.push({ grupo, id, nombre, etiqueta, ok: true, ms: Date.now() - t0, detalle: detalle ?? null });
    console.log(`✔ ${grupo}${String(id).padStart(2, '0')} ${nombre}`);
  } catch (e) {
    cuenta.error_tecnico++;
    resultados.push({ grupo, id, nombre, etiqueta, ok: false, ms: Date.now() - t0, error: String(e.message).slice(0, 400) });
    console.log(`✘ ${grupo}${String(id).padStart(2, '0')} ${nombre}: ${e.message}`);
  }
}

try {
await b.usarPrecioDeProduccion();
// ═════════════════════════════════════════════════════════════════════════
// A. Suspensión de aprobaciones por un mensaje nuevo del cliente
// ═════════════════════════════════════════════════════════════════════════
let an = 0;
for (const texto of ['No tienes permiso para escribirme', 'Evita escribirme de nuevo', 'Escríbeme por correo, no por aquí']) {
  await prueba('A', ++an, `Hallazgo Codex: «${texto}» después de la aprobación humana → 0 envíos`, async () => {
    const { c, o } = await aprobada();
    await b.mensaje(A, c.chat, 'user', texto, T - MIN);
    await b.evaluar();
    const prov = proveedorFalso(); await lote(prov);
    assert.equal(prov.envios, 0);
    const a = await aprobacion(o.id);
    assert.ok(a.revocada_en, 'la aprobación sigue viva');
    const d = await b.opp(c.ficha);
    assert.notEqual(d.estado, 'aprobado');
    return { estado: d.estado, motivo: d.motivo, aprobacion: a.revocada_motivo, envios: prov.envios };
  }, { etiqueta: 'regresion_codex' });
}
const NEUTRAS = [
  ['«Gracias»', 'Gracias', 'text'], ['«Ok»', 'Ok', 'text'], ['«👍»', '👍', 'text'], ['una imagen', null, 'image'],
  ['una nota de voz', null, 'audio'], ['un documento', null, 'document'], ['una ubicación', null, 'location'], ['un sticker', null, 'sticker'],
];
for (const [nombre, texto, tipo] of NEUTRAS) {
  await prueba('A', ++an, `Mensaje nuevo ${nombre} después de aprobar → aprobación suspendida, 0 envíos (sin depender del clasificador)`, async () => {
    const { c, o } = await aprobada();
    const msg = await b.mensaje(A, c.chat, 'user', texto, T - MIN, { tipo });
    const prov = proveedorFalso(); await lote(prov);
    assert.equal(prov.envios, 0);
    const a = await aprobacion(o.id);
    assert.equal(a.revocada_motivo, 'mensaje_nuevo_cliente');
    const s = await suspensiones(o.id);
    assert.equal(s.length, 1); assert.equal(s[0].msg, msg); assert.equal(s[0].origen, 'ingreso');
    return { origen: s[0].origen, tipo: s[0].msg_tipo };
  });
}
await prueba('A', ++an, 'Detección AL INGRESAR: la aprobación se suspende sin esperar al programador', async () => {
  const { c, o } = await aprobada();
  await b.mensaje(A, c.chat, 'user', '¿y el precio sigue igual?', T - MIN);
  const a = await aprobacion(o.id);
  assert.ok(a.revocada_en); assert.equal(a.revocada_motivo, 'mensaje_nuevo_cliente');
  const d = await b.opp(c.ficha);
  assert.equal(d.estado, 'pendiente_aprobacion'); assert.ok(d.suspendida_en);
  return { estado: d.estado };
});
await prueba('A', ++an, 'Programador ocupado al ingresar → se registra «diferida» y la RESERVA lo detecta', async () => {
  const { c, o } = await aprobada();
  await conCerrojo(() => b.mensaje(A, c.chat, 'user', 'gracias', T - MIN));
  assert.equal((await fila(`select count(*)::int n from luna_privada.eventos_27 where motivo = 'diferida_programador_ocupado'`)).n, 1);
  assert.equal(await reservar(o.id), null);
  const s = await suspensiones(o.id);
  assert.equal(s[0].origen, 'reserva');
  return { origen: s[0].origen };
});
await prueba('A', ++an, 'Mensaje después de RESERVAR (programador ocupado) → la ÚLTIMA verificación cancela, 0 envíos', async () => {
  const { c, o } = await aprobada();
  const r = await reservar(o.id);
  assert.ok(r?.intento);
  await conCerrojo(() => b.mensaje(A, c.chat, 'user', 'ok', T - MIN));
  const p = await preparar(r.intento);
  assert.equal(p.ok, false); assert.equal(p.motivo, 'mensaje_nuevo_cliente');
  assert.equal((await intento(r.intento)).estado, 'cancelado');
  return { motivo: p.motivo };
});
await prueba('A', ++an, 'Webhook DUPLICADO (mismo id del proveedor) → NO suspende; el envío aprobado sigue', async () => {
  await b.permitirEnvio('aprobacion');
  const c = await b.caso();
  await q(`update sales_messages set external_message_id = 'wamid.cliente-1' where conversation_id = $1 and sender_type = 'user'`, [c.chat]);
  await b.evaluar();
  const o = await b.opp(c.ficha);
  await accion(o.id, 'aprobar', { entrada: o.entrada.huella });
  await q(`insert into sales_messages(tenant_id, conversation_id, sender_type, status, message_text, external_message_id, created_at)
           values ($1, $2, 'user', 'received', 'buenas, cuánto vale el kit de arrastre', 'wamid.cliente-1', $3)
           on conflict (tenant_id, platform, external_message_id) do nothing`, [A, c.chat, iso(T)]);
  assert.equal((await aprobacion(o.id)).revocada_en, null);
  const prov = proveedorFalso(); await lote(prov);
  assert.equal(prov.envios, 1);
  return { envios: prov.envios };
});
await prueba('A', ++an, 'Confirmación de LECTURA / entrega de un mensaje del agente → NO suspende', async () => {
  const { c, o } = await aprobada();
  await q(`update sales_messages set status = 'read' where conversation_id = $1 and sender_type = 'agent'`, [c.chat]);
  assert.equal((await aprobacion(o.id)).revocada_en, null);
  const prov = proveedorFalso(); await lote(prov);
  assert.equal(prov.envios, 1);
});
await prueba('A', ++an, 'Mensaje del AGENTE o del VENDEDOR no cambia la huella de entrada del cliente', async () => {
  const { c, o } = await aprobada();
  const antes = (await fila('select luna_privada.entrada_2821($1, $2, $3) r', [A, o.telefono, c.chat])).r.huella;
  await b.mensaje(A, c.chat, 'agent', 'Le confirmo, la tenemos', T - MIN, { raw: { autor: 'vendedor' } });
  const despues = (await fila('select luna_privada.entrada_2821($1, $2, $3) r', [A, o.telefono, c.chat])).r.huella;
  assert.equal(despues, antes);
  assert.equal((await suspensiones(o.id)).length, 0);
  return { nota: 'el vendedor que escribe cierra la oportunidad por «actividad posterior» (regla 2.7), no por suspensión' };
});
await prueba('A', ++an, 'Evento TÉCNICO del proveedor (tipo system/status) → NO suspende', async () => {
  const { c, o } = await aprobada();
  await b.mensaje(A, c.chat, 'user', null, T - MIN, { tipo: 'system' });
  assert.equal((await aprobacion(o.id)).revocada_en, null);
});
await prueba('A', ++an, 'EDICIÓN de un mensaje del cliente → se trata como interacción nueva: suspende', async () => {
  const { c, o } = await aprobada();
  await q(`update sales_messages set message_text = 'mejor no' where conversation_id = $1 and sender_type = 'user'`, [c.chat]);
  const a = await aprobacion(o.id);
  assert.equal(a.revocada_motivo, 'mensaje_nuevo_cliente');
});
await prueba('A', ++an, 'Mensaje que llega TARDE con fecha original ANTERIOR a la aprobación → suspende igual', async () => {
  const { c, o } = await aprobada();
  await b.mensaje(A, c.chat, 'user', 'otra cosa', T - 30 * H);   // fecha del proveedor muy vieja
  const a = await aprobacion(o.id);
  assert.equal(a.revocada_motivo, 'mensaje_nuevo_cliente');
  const prov = proveedorFalso(); await lote(prov);
  assert.equal(prov.envios, 0);
});
await prueba('A', ++an, 'Varias oportunidades abiertas en la MISMA conversación → todas las aprobaciones se suspenden', async () => {
  await b.permitirEnvio('aprobacion');
  const c = await b.caso();
  await b.evaluar();
  const m2 = await b.mensaje(A, c.chat, 'agent', 'El filtro le sale en RD$ 350', T - 19 * H, { raw: { autor: 'agente' } });
  await q(`insert into luna_privada.oportunidades_27(empresa, chat, precio_msg, momento_precio, producto, origen, detectado_en, clase_cotizacion, estado)
           values ($1, $2, $3, $4, 'filtro', 'mensaje', $5, 'cotizacion_confirmada', 'evaluado')`, [A, c.chat, m2, iso(T - 19 * H), iso(T)]);
  // Las reglas 2.7 no dejan dos oportunidades APTAS en el mismo chat (la segunda
  // cotización es «actividad posterior» de la primera); aquí se fuerzan dos
  // aprobaciones vivas para probar que la suspensión las encuentra TODAS.
  const opps = (await q('select id, telefono from luna_privada.oportunidades_27 where chat = $1', [c.chat])).rows;
  assert.equal(opps.length, 2);
  for (const x of opps) {
    await q(`insert into luna_privada.aprobaciones_27(empresa, oportunidad, tipo, origen, usuario, creado, huella, mensaje, telefono,
               precio_msg, modo, config_version, vence)
             select $1, x.id, 'humana', 'bandeja', $6, $3, 'h', 'm', $4, x.precio_msg, 'aprobacion', c.version, $5
               from luna_privada.oportunidades_27 x, luna_privada.config_27 c where x.id = $2 and c.empresa = $1`,
      [A, x.id, iso(T), x.telefono ?? c.tel, iso(T + 4 * H), ADMIN_A]);
  }
  const vivas0 = (await fila(`select count(*)::int n from luna_privada.aprobaciones_27 where revocada_en is null and usada_en is null`)).n;
  assert.equal(vivas0, 2);
  await b.mensaje(A, c.chat, 'user', 'gracias', T - MIN);
  const vivas = (await fila(`select count(*)::int n from luna_privada.aprobaciones_27 where revocada_en is null and usada_en is null`)).n;
  assert.equal(vivas, 0);
  assert.equal((await fila('select count(distinct oportunidad)::int n from luna_privada.suspensiones_2821')).n, 2);
  return { aprobadas_antes: vivas0, vivas_despues: vivas };
});
await prueba('A', ++an, 'Otra conversación del MISMO teléfono y empresa → la respuesta reciente también suspende', async () => {
  const { o } = await aprobada();
  const otro = (await fila(`insert into sales_conversations(tenant_id, platform, customer_phone, metadata)
     values ($1, 'whatsapp', '809-555-0100', '{"source":"zernio"}') returning id`, [A])).id;
  await b.mensaje(A, otro, 'user', 'hola, ¿abren mañana?', T - MIN);
  assert.equal((await aprobacion(o.id)).revocada_motivo, 'mensaje_nuevo_cliente');
  const prov = proveedorFalso(); await lote(prov);
  assert.equal(prov.envios, 0);
});
await prueba('A', ++an, 'Aislamiento: el mismo teléfono escribe en OTRA empresa → la aprobación de esta NO se toca', async () => {
  const { o } = await aprobada();
  const enB = (await fila(`insert into sales_conversations(tenant_id, platform, customer_phone, metadata)
     values ($1, 'whatsapp', '8095550100', '{"source":"zernio"}') returning id`, [B])).id;
  await b.mensaje(B, enB, 'user', 'no me escriban más', T - MIN);
  assert.equal((await aprobacion(o.id)).revocada_en, null);
  assert.equal((await fila('select count(*)::int n from luna_privada.suspensiones_2821')).n, 0);
});
await prueba('A', ++an, 'Autorización explícita DESPUÉS de aprobar → nueva evaluación; la aprobación vieja NO se reutiliza', async () => {
  const { c, o } = await aprobada();
  const a1 = await aprobacion(o.id);
  await b.mensaje(A, c.chat, 'user', 'Sí, escríbeme', T - MIN);
  await b.evaluar();
  assert.ok((await fila('select revocada_en from luna_privada.aprobaciones_27 where id = $1', [a1.id])).revocada_en);
  const d = await b.opp(c.ficha);
  assert.equal(d.estado, 'pendiente_aprobacion');
  const prov = proveedorFalso(); await lote(prov);
  assert.equal(prov.envios, 0, 'no se usa la aprobación vieja');
  await accion(d.id, 'aprobar', { entrada: d.entrada.huella });
  const a2 = await aprobacion(o.id);
  assert.notEqual(a2.id, a1.id);
  await lote(prov);
  assert.equal(prov.envios, 1);
  return { aprobacion_vieja: a1.id === a2.id ? 'reutilizada' : 'no_reutilizada', envios: prov.envios };
});
await prueba('A', ++an, 'Modo AUTOMÁTICO: tras suspender, la aprobación automática NO se regenera en el mismo ciclo', async () => {
  const { c, o } = await automatica();
  await b.mensaje(A, c.chat, 'user', 'Sí, escríbeme', T - MIN);
  await b.evaluar();
  const d = await b.opp(c.ficha);
  assert.equal(d.estado, 'pendiente_aprobacion');
  assert.equal((await fila(`select count(*)::int n from luna_privada.aprobaciones_27 where oportunidad = $1 and revocada_en is null`, [o.id])).n, 0);
  const prov = proveedorFalso(); await lote(prov);
  assert.equal(prov.envios, 0);
  assert.equal(await reservar(o.id), null);
  return { estado: d.estado };
});
await prueba('A', ++an, 'Aprobar con la tarjeta VIEJA (el cliente escribió después de abrirla) → rechazado', async () => {
  await b.permitirEnvio('aprobacion');
  const c = await b.caso();
  await b.evaluar();
  const o = await b.opp(c.ficha);
  const vista = o.entrada.huella;
  await b.mensaje(A, c.chat, 'user', 'Sí, escríbeme', T - MIN);
  await rechaza(() => accion(o.id, 'aprobar', { entrada: vista }), /escribió después/);
  assert.equal((await fila(`select count(*)::int n from luna_privada.aprobaciones_27 where oportunidad = $1`, [o.id])).n, 0);
});
await prueba('A', ++an, 'La aprobación GUARDA la evidencia de entrada (mensaje, fechas, conversación, cliente, empresa, versión)', async () => {
  const { c, o } = await aprobada();
  const a = await aprobacion(o.id);
  const ultimo = await fila(`select id, created_at from sales_messages where conversation_id = $1 and sender_type = 'user' order by created_at desc limit 1`, [c.chat]);
  assert.equal(a.entrada_ultimo_msg, ultimo.id);
  for (const k of ['entrada_huella', 'entrada_ultimo_momento', 'entrada_ultimo_registrado', 'entrada_conteo', 'entrada_chat',
    'telefono', 'empresa', 'config_version', 'id']) assert.ok(a[k] !== null && a[k] !== undefined, k);
  assert.equal(a.entrada_chat, c.chat); assert.equal(a.entrada_conteo, 1); assert.ok(a.cliente);
  return { conteo: a.entrada_conteo };
});
await prueba('A', ++an, 'La suspensión GUARDA qué mensaje la produjo, cuándo y qué se canceló', async () => {
  const { c, o } = await aprobada();
  const r = await reservar(o.id);
  const msg = await b.mensaje(A, c.chat, 'user', 'una pregunta más', T - MIN);
  const s = (await suspensiones(o.id))[0];
  assert.equal(s.msg, msg); assert.equal(s.reservas_canceladas, 1); assert.equal(s.aprobaciones, 1);
  assert.equal(s.chat, c.chat); assert.ok(s.telefono); assert.ok(s.msg_registrado); assert.ok(s.entrada_aprobada);
  assert.notEqual(s.entrada_aprobada, s.entrada_actual);
  assert.equal((await intento(r.intento)).cancelado_motivo, 'mensaje_nuevo_cliente');
  return { motivo: s.motivo, origen: s.origen };
});
await prueba('A', ++an, 'El cliente RETOMA la conversación comercial → seguimiento de abandono cancelado (no responde fuera de contexto)', async () => {
  const { c, o } = await aprobada();
  await b.mensaje(A, c.chat, 'user', '¿y tienen el filtro también?', T - MIN);
  await b.evaluar();
  const d = await b.opp(c.ficha);
  assert.ok(['descartado', 'pendiente_aprobacion'].includes(d.estado));
  assert.notEqual(d.decision, 'apto');
  const prov = proveedorFalso(); await lote(prov);
  assert.equal(prov.envios, 0);
  return { estado: d.estado, motivo: d.motivo };
});
await prueba('A', ++an, 'Mensaje entre el control final y el proveedor (milisegundos) → intervalo residual DOCUMENTADO: sale 1, nunca 2', async () => {
  const { c } = await automatica();
  const prov = proveedorFalso(async (x) => {
    await b.mensaje(A, c.chat, 'user', 'gracias', T - MIN);       // durante la llamada HTTP
    const id = 'wamid.' + x.clave; prov.enviados.push({ conversacion: x.conversacion, texto: x.texto, id, createdAt: iso(T) });
    return { ok: true, status: 200, body: { success: true, data: { messageId: id } } };
  });
  await lote(prov); await lote(prov);
  assert.equal(prov.envios, 1);
  return { residual: 'documentado', envios: prov.envios };
});
await prueba('A', ++an, 'Lo transmitido NO se cancela ni se reenvía: queda para conciliar', async () => {
  const { c, o } = await automatica();
  const r = await reservar(o.id);
  const p = await preparar(r.intento);
  assert.equal(p.ok, true);
  await b.mensaje(A, c.chat, 'user', 'gracias', T - MIN);
  assert.equal((await intento(r.intento)).estado, 'transmitiendo');
  const k = await control(r.intento);
  assert.equal(k.ok, false); assert.equal(k.motivo, 'mensaje_nuevo_cliente');
  assert.equal((await intento(r.intento)).estado, 'cancelado');
  return { control: k.motivo };
});
await prueba('A', ++an, 'Control final NO disponible → no se transmite y el intento se cierra «no transmitido» (no incierto)', async () => {
  await automatica();
  const prov = proveedorFalso();
  const r = await ejecutarLote({ envioReal: true, ms: 200, enviar: (x) => prov.enviar(x), historial: (x) => prov.historial(x),
    rpc: (n, a) => (n === 'luna2821_ultimo_control' ? Promise.reject(new Error('ECONNRESET')) : rpc(n, a)) });
  assert.equal(prov.envios, 0); assert.equal(r.conteo.control_no_disponible, 1);
  const i = await fila('select estado, cancelado_motivo from luna_privada.intentos_27');
  assert.equal(i.estado, 'cancelado'); assert.equal(i.cancelado_motivo, 'no_transmitido_control_no_disponible');
  await b.reloj(T + 5 * MIN); await lote(prov);
  assert.equal(prov.envios, 0, 'no se reenvía con la aprobación consumida');
}, { etiqueta: 'regresion_revision' });
await prueba('A', ++an, 'Bandeja recién cargada: la huella es la ACTUAL (aunque el programador no haya vuelto a evaluar)', async () => {
  await b.permitirEnvio('aprobacion');
  const c = await b.caso(); await b.evaluar();
  await b.mensaje(A, c.chat, 'user', 'Sí, escríbeme', T - MIN);         // el programador todavía no corre
  const panel = await como(ADMIN_A, 'select public.luna27_panel() r');
  const o = await b.opp(c.ficha);
  const t = panel.bandeja.find((x) => x.id === o.id);
  assert.notEqual(t.entrada, o.entrada.huella, 'la bandeja muestra la huella vieja');
  await accion(o.id, 'aprobar', { entrada: t.entrada });
  assert.equal((await b.opp(c.ficha)).estado, 'aprobado');
}, { etiqueta: 'regresion_revision' });
await prueba('A', ++an, 'Simulación (producción hoy): nunca hay aprobaciones que suspender ni envíos', async () => {
  const c = await b.caso();
  await b.evaluar();
  await b.mensaje(A, c.chat, 'user', 'gracias', T - MIN);
  await b.evaluar();
  const prov = proveedorFalso(); const r = await ejecutarLote({ rpc, envioReal: false, enviar: prov.enviar, historial: prov.historial });
  assert.equal(prov.envios, 0); assert.equal(r.envioReal, false);
  assert.equal((await fila('select count(*)::int n from luna_privada.aprobaciones_27')).n, 0);
});

// ═════════════════════════════════════════════════════════════════════════
// B. Consentimiento y negaciones
// ═════════════════════════════════════════════════════════════════════════
const BLOQUEAN = ['no_contacto', 'revocacion', 'canal_prohibido', 'otro_canal', 'condicionado', 'no_promociones', 'negativo',
  'temporal', 'contradictorio', 'ambiguo', 'afirmativo', 'explicito_llamada'];
const OBLIGATORIAS = [
  ['No tienes permiso para escribirme.', 'no_contacto'], ['Evita escribirme de nuevo.', 'no_contacto'],
  ['Escríbeme por correo, no por aquí.', 'canal_prohibido'], ['No quiero que me llames ni que me escribas.', 'no_contacto'],
  ['No te autorizo a escribirme.', 'no_contacto'], ['Nunca te di permiso para contactarme.', 'no_contacto'],
  ['Te prohíbo escribirme.', 'no_contacto'], ['Abstente de enviarme mensajes.', 'no_contacto'],
  ['Deja de mandarme cosas.', 'no_contacto'], ['No deseo recibir información.', 'no_contacto'],
  ['No me interesa recibir mensajes.', 'no_contacto'], ['No vuelvas a escribirme.', 'no_contacto'],
  ['No sigas con eso.', 'negativo'], ['No quiero saber nada más.', 'no_contacto'], ['No me estés escribiendo.', 'no_contacto'],
  ['No me escribas de nuevo.', 'no_contacto'], ['Ya resolví, gracias.', 'negativo'], ['Ya lo compré.', 'negativo'],
  ['Ya conseguí la pieza.', 'negativo'], ['Yo te aviso.', 'negativo'], ['Déjame tranquilo.', 'no_contacto'],
  ['No me molestes.', 'no_contacto'], ['Bórrame de tu lista.', 'no_contacto'], ['Quita mi número.', 'no_contacto'],
  ['No tengo interés.', 'negativo'], ['Gracias, pero paso.', 'negativo'], ['No estoy interesado.', 'negativo'],
  ['No voy a comprar.', 'negativo'], ['Ya no necesito eso.', 'negativo'], ['No hace falta que me avises.', 'negativo'],
  ['No hace falta que me escribas.', 'negativo'], ['No quiero recibir promociones.', 'no_promociones'],
  ['Por favor no me contacten.', 'no_contacto'], ['Prefiero que no me manden nada.', 'no_contacto'],
  ['No vuelvan a llamar ni escribir.', 'no_contacto'],
];
let bn = 0;
for (const [frase, esperado] of OBLIGATORIAS) {
  await prueba('B', ++bn, `«${frase}» → ${esperado} (nunca permiso)`, async () => {
    const r = await clasificar(frase);
    assert.equal(r, esperado);
    assert.ok(BLOQUEAN.includes(r));
    const det = (await fila('select luna_privada.consentimiento_detalle_281($1) r', [frase])).r;
    assert.equal(det.autoriza_whatsapp, false);
    return { clase: r };
  }, { sinReset: true, etiqueta: 'consentimiento' });
}
await prueba('B', ++bn, 'Faltas, abreviaturas y sin puntuación («nunk m escriban», «no m escrivas ma», «kiero q me dejen tranquilo») → exclusión', async () => {
  for (const f of ['nunk m escriban', 'no m escrivas ma', 'kiero q me dejen tranquilo', 'NO ME ESCRIBAN MAS!!!', 'dejen d escribirme porfa']) {
    const r = await clasificar(f);
    assert.notEqual(r, 'explicito', f);
    assert.ok(BLOQUEAN.includes(r), f);
  }
}, { sinReset: true });
await prueba('B', ++bn, 'Contradictorio («escríbeme, bueno no sé») y «sí pero mejor no» → nunca consentimiento', async () => {
  assert.equal(await clasificar('escríbeme, bueno no sé'), 'contradictorio');
  assert.notEqual(await clasificar('sí pero mejor no'), 'explicito');
  assert.notEqual(await clasificar('ok escríbeme... no, mejor no'), 'explicito');
}, { sinReset: true });
await prueba('B', ++bn, 'Exclusión GENERAL afecta TODAS las oportunidades aplicables de la empresa (otros chats del mismo teléfono)', async () => {
  await b.permitirEnvio('automatico');
  const c1 = await b.caso(); const c2 = await b.caso();
  await b.evaluar();
  await b.mensaje(A, c1.chat, 'user', 'No me escriban más', T - MIN);
  await b.evaluar();
  assert.equal((await b.opp(c1.ficha)).estado, 'excluido'); assert.equal((await b.opp(c2.ficha)).estado, 'excluido');
  assert.equal((await fila('select count(*)::int n from luna_privada.consentimientos_27 where revocado_en is null')).n, 0);
});
await prueba('B', ++bn, 'Negativa sobre UNA pieza («ya lo compré») no es exclusión permanente: el permiso GENERAL sigue', async () => {
  await b.permitirEnvio('automatico');
  const c = await b.caso();
  await b.evaluar();
  await b.mensaje(A, c.chat, 'user', 'Ya lo compré', T - MIN);
  await b.evaluar();
  const d = await b.opp(c.ficha);
  assert.equal(d.estado, 'descartado'); assert.notEqual(d.estado, 'excluido');
  assert.equal((await fila(`select count(*)::int n from luna_privada.consentimientos_27 where alcance = 'general' and revocado_en is null`)).n, 1);
  assert.equal((await fila('select count(*)::int n from crm_no_seguir')).n, 0);
  return { estado: d.estado };
});
await prueba('B', ++bn, '«No quiero recibir promociones» revoca solo el permiso de PROMOCIONES; descarta esta oportunidad', async () => {
  await b.permitirEnvio('automatico');
  const c = await b.caso();
  await q(`insert into luna_privada.consentimientos_27(empresa, telefono, alcance, fuente, proposito) values ($1, $2, 'general', 'Promos (prueba)', 'promociones')`, [A, c.tel]);
  await b.evaluar();
  await b.mensaje(A, c.chat, 'user', 'No quiero recibir promociones', T - MIN);
  await b.evaluar();
  const k = (await q('select proposito, revocado_en from luna_privada.consentimientos_27 order by proposito')).rows;
  assert.ok(k.find((x) => x.proposito === 'promociones').revocado_en);
  assert.equal(k.find((x) => x.proposito === 'seguimiento_cotizacion').revocado_en, null);
  assert.equal((await b.opp(c.ficha)).motivo, 'rechazo_promociones');
});
await prueba('B', ++bn, 'Respuesta AMBIGUA («Gracias») → bloquea el seguimiento automático', async () => {
  await b.permitirEnvio('automatico');
  const c = await b.caso();
  await b.mensaje(A, c.chat, 'user', 'Gracias', T - 2 * H);
  await b.evaluar();
  const d = await b.opp(c.ficha);
  assert.notEqual(d.decision, 'apto');
  return { motivo: d.motivo };
});
await prueba('B', ++bn, 'La revocación tiene efecto inmediato con evidencia (revocaciones_28)', async () => {
  const { c, o } = await automatica();
  await b.mensaje(A, c.chat, 'user', 'Te prohíbo escribirme', T - MIN);
  await detectar();
  const rv = await fila('select clase, consentimientos from luna_privada.revocaciones_28');
  assert.equal(rv.clase, 'no_contacto'); assert.equal(rv.consentimientos, 1);
  assert.equal((await b.opp(c.ficha)).estado, 'excluido');
  assert.equal(await reservar(o.id), null);
});

// ═════════════════════════════════════════════════════════════════════════
// C. Consentimiento y preferencia por canal
// ═════════════════════════════════════════════════════════════════════════
let cn = 0;
const CANAL = [
  ['Llámame, pero no me escribas.', { whatsapp: 'bloqueado', llamada: 'permitido' }],
  ['Escríbeme por correo, no por aquí.', { whatsapp: 'bloqueado', correo: 'preferido' }],
  ['Por Instagram mejor.', { whatsapp: 'suspendido', instagram: 'preferido' }],
  ['Solo llamadas.', { whatsapp: 'bloqueado', llamada: 'permitido' }],
  ['Envíamelo por email.', { whatsapp: 'suspendido', correo: 'preferido' }],
  ['Por WhatsApp no.', { whatsapp: 'bloqueado' }],
  ['No me llames, escríbeme por WhatsApp.', { llamada: 'bloqueado', whatsapp: 'permitido' }],
  ['No me mandes promociones, solo avísame cuando llegue la pieza.', { whatsapp: 'condicionado', promociones: 'bloqueado' }],
  ['Escríbeme mañana después de las tres.', { whatsapp: 'suspendido' }],
  ['No me escribas hoy.', { whatsapp: 'suspendido' }],
];
for (const [frase, esperado] of CANAL) {
  await prueba('C', ++cn, `«${frase}» → ${JSON.stringify(esperado)}`, async () => {
    const r = await canales(frase);
    for (const [k, v] of Object.entries(esperado)) assert.equal(r[k], v, k);
    if (esperado.whatsapp !== 'permitido') assert.notEqual(r.clase, 'explicito');
    return r;
  }, { sinReset: true, etiqueta: 'consentimiento' });
}
await prueba('C', ++cn, '«Escríbeme mañana después de las tres» → ventana desde mañana 3:00 p. m. (hora dominicana)', async () => {
  const r = await canales('Escríbeme mañana después de las tres.');
  assert.equal(new Date(r.no_antes_de).toISOString(), '2026-12-17T19:00:00.000Z');
}, { sinReset: true });
await prueba('C', ++cn, '«No me escribas hoy» → suspendido hasta mañana; NO se asume autorización futura', async () => {
  assert.equal(await clasificar('No me escribas hoy.'), 'temporal');
  const r = await canales('No me escribas hoy.');
  assert.equal(new Date(r.no_antes_de).toISOString(), '2026-12-17T04:00:00.000Z');
  const det = (await fila('select luna_privada.consentimiento_detalle_281($1) r', ['No me escribas hoy.'])).r;
  assert.equal(det.autoriza_whatsapp, false);
}, { sinReset: true });
await prueba('C', ++cn, 'E2E «Llámame, pero no me escribas» → WhatsApp bloqueado, oportunidad excluida, 0 envíos', async () => {
  const { c, o } = await automatica();
  await b.mensaje(A, c.chat, 'user', 'Llámame, pero no me escribas', T - MIN);
  await b.evaluar();
  assert.equal((await b.opp(c.ficha)).motivo, 'prohibio_whatsapp');
  const prov = proveedorFalso(); await lote(prov);
  assert.equal(prov.envios, 0); assert.equal(await reservar(o.id), null);
});
await prueba('C', ++cn, 'E2E «Por Instagram mejor» antes de la cotización → WhatsApp suspendido (prefiere otro canal); preferencia registrada', async () => {
  await b.permitirEnvio('automatico');
  const c = await b.caso();
  await b.mensaje(A, c.chat, 'user', 'Por Instagram mejor', T - 20 * H - 5 * MIN);
  await b.evaluar();
  const d = await b.opp(c.ficha);
  assert.equal(d.motivo, 'prefiere_otro_canal'); assert.notEqual(d.decision, 'apto');
  const p = (await q(`select canal, estado from luna_privada.preferencias_canal_2821 order by canal`)).rows;
  assert.deepEqual(p.map((x) => x.canal + ':' + x.estado), ['instagram:preferido', 'whatsapp:suspendido']);
  const prov = proveedorFalso(); await lote(prov);
  assert.equal(prov.envios, 0);
});
await prueba('C', ++cn, '«Envíamelo por email» NO crea ni sugiere permiso de WhatsApp', async () => {
  await b.permitirEnvio('automatico');
  const c = await b.caso({ consentimiento: false });
  await b.mensaje(A, c.chat, 'agent', 'Si gusta, puedo escribirle más adelante para saber si pudo resolver con la pieza. ¿Le parece bien?', T - 19 * H, { raw: { autor: 'agente' } });
  await b.mensaje(A, c.chat, 'user', 'Envíamelo por email', T - 18 * H);
  await b.evaluar();
  const d = await b.opp(c.ficha);
  assert.notEqual(d.consentimiento, 'vigente'); assert.notEqual(d.consentimiento, 'sugerido');
  assert.equal((await fila('select count(*)::int n from luna_privada.consentimientos_27')).n, 0);
});
for (const canal of ['llamada', 'correo', 'instagram', 'messenger']) {
  await prueba('C', ++cn, `Consentimiento registrado para «${canal}» NO autoriza WhatsApp`, async () => {
    const c = await b.caso({ consentimiento: false });
    await q(`insert into luna_privada.consentimientos_27(empresa, telefono, alcance, fuente, canal) values ($1, $2, 'general', 'Por otro canal (prueba)', $3)`, [A, c.tel, canal]);
    await b.evaluar();
    assert.equal((await b.opp(c.ficha)).motivo, 'sin_consentimiento');
  });
}
await prueba('C', ++cn, 'Registrar consentimiento por un canal desconocido → rechazado', async () => {
  const c = await b.caso({ consentimiento: false });
  await b.evaluar();
  const o = await b.opp(c.ficha);
  await rechaza(() => accion(o.id, 'consentimiento', { fuente: 'Me lo dijo por fax', canal: 'fax' }), /Canal inválido/);
  await accion(o.id, 'consentimiento', { fuente: 'Me dio su correo en tienda', canal: 'correo' });
  assert.equal((await fila(`select canal from luna_privada.consentimientos_27`)).canal, 'correo');
});
await prueba('C', ++cn, 'La preferencia de otro canal SOLO se registra: no se envía nada por ningún canal', async () => {
  const { c } = await automatica();
  await b.mensaje(A, c.chat, 'user', 'Escríbeme por correo, no por aquí', T - MIN);
  await b.evaluar(); await detectar();
  const prov = proveedorFalso(); await lote(prov);
  assert.equal(prov.envios, 0);
  assert.equal((await fila('select count(*)::int n from net.llamadas')).n, 0);
  assert.equal((await fila(`select count(*)::int n from sales_messages where raw_data->>'origen' like 'luna_seguimiento%'`)).n, 0);
  assert.ok((await fila(`select count(*)::int n from luna_privada.preferencias_canal_2821 where canal = 'correo'`)).n >= 1);
});
await prueba('C', ++cn, '«No me llames, escríbeme por WhatsApp» → llamada bloqueada; WhatsApp solo SUGERIDO (consentimiento automático apagado)', async () => {
  await b.permitirEnvio('automatico');
  const c = await b.caso({ consentimiento: false });
  await b.mensaje(A, c.chat, 'agent', 'Si gusta, puedo escribirle más adelante para saber si pudo resolver con la pieza. ¿Le parece bien?', T - 19 * H, { raw: { autor: 'agente' } });
  await b.mensaje(A, c.chat, 'user', 'No me llames, escríbeme por WhatsApp', T - 18 * H);
  await b.evaluar(); await detectar();
  const d = await b.opp(c.ficha);
  assert.equal(d.consentimiento, 'sugerido');
  assert.equal((await fila('select count(*)::int n from luna_privada.consentimientos_27')).n, 0);
  assert.equal((await fila(`select estado from luna_privada.preferencias_canal_2821 where canal = 'llamada'`)).estado, 'bloqueado');
});
await prueba('C', ++cn, '«Solo por correo» → WhatsApp BLOQUEADO (no solo suspendido); se registra el correo como preferido', async () => {
  const r = await canales('solo por correo');
  assert.equal(r.whatsapp, 'bloqueado'); assert.equal(r.correo, 'preferido'); assert.equal(r.clase, 'canal_prohibido');
}, { sinReset: true });
await prueba('C', ++cn, 'Una restricción de canal en OTRA conversación del mismo teléfono también bloquea esta cotización', async () => {
  const { c, o } = await automatica();
  const otro = (await fila(`insert into sales_conversations(tenant_id, platform, customer_phone, metadata)
     values ($1, 'whatsapp', '8095550100', '{"source":"zernio"}') returning id`, [A])).id;
  await b.mensaje(A, otro, 'user', 'Por WhatsApp no', T - MIN);
  await b.evaluar();
  assert.equal((await b.opp(c.ficha)).motivo, 'prohibio_whatsapp');
  assert.equal(await reservar(o.id), null);
});
await prueba('C', ++cn, 'Preferencias aisladas por empresa (el mismo teléfono en B no ve las de A)', async () => {
  const c = await b.caso();
  await b.mensaje(A, c.chat, 'user', 'Por WhatsApp no', T - MIN);
  await detectar();
  assert.equal((await fila(`select count(*)::int n from luna_privada.preferencias_canal_2821 where empresa = $1`, [B])).n, 0);
  assert.ok((await fila(`select count(*)::int n from luna_privada.preferencias_canal_2821 where empresa = $1`, [A])).n >= 1);
});

// ═════════════════════════════════════════════════════════════════════════
// D. Concurrencia con barreras controladas
// ═════════════════════════════════════════════════════════════════════════
let dn = 0;
await prueba('D', ++dn, '1. El cliente escribe ANTES de aprobar → no se puede aprobar con la tarjeta vieja', async () => {
  await b.permitirEnvio('aprobacion');
  const c = await b.caso(); await b.evaluar();
  const o = await b.opp(c.ficha);
  await b.mensaje(A, c.chat, 'user', 'ok', T - MIN);
  await rechaza(() => accion(o.id, 'aprobar', { entrada: o.entrada.huella }), /escribió después/);
}, { etiqueta: 'concurrencia' });
await prueba('D', ++dn, '2. Escribe INMEDIATAMENTE después de aprobar → suspendida al ingresar', async () => {
  const { c, o } = await aprobada();
  await b.mensaje(A, c.chat, 'user', 'ok', T - MIN);
  assert.equal((await aprobacion(o.id)).revocada_motivo, 'mensaje_nuevo_cliente');
});
await prueba('D', ++dn, '3. Escribe DURANTE la reserva (transacción abierta) → la preparación cancela', async () => {
  const { c, o } = await automatica();
  const llave = await b.llave();
  const t1 = await b.pool.connect();
  let r;
  try {
    await t1.query('begin');
    r = (await t1.query('select public.luna27_reservar($1, $2) r', [llave, o.id])).rows[0].r;
    await b.mensaje(A, c.chat, 'user', 'gracias', T - MIN);              // barrera: llega mientras se reserva
    await t1.query('commit');
  } finally { t1.release(); }
  assert.ok(r?.intento);
  const p = await preparar(r.intento);
  assert.equal(p.ok, false); assert.equal(p.motivo, 'mensaje_nuevo_cliente');
});
await prueba('D', ++dn, '4. Escribe DESPUÉS de reservar → reserva cancelada al ingresar', async () => {
  const { c, o } = await automatica();
  const r = await reservar(o.id);
  await b.mensaje(A, c.chat, 'user', 'gracias', T - MIN);
  assert.equal((await intento(r.intento)).estado, 'cancelado');
  assert.equal((await preparar(r.intento)).ok, false);
});
await prueba('D', ++dn, '5. Escribe DURANTE la preparación (transacción abierta) → el control final cancela, 0 envíos', async () => {
  const { c, o } = await automatica();
  const r = await reservar(o.id);
  const llave = await b.llave();
  const t1 = await b.pool.connect();
  let p;
  try {
    await t1.query('begin');
    p = (await t1.query('select public.luna27_preparar($1, $2) r', [llave, r.intento])).rows[0].r;
    await b.mensaje(A, c.chat, 'user', 'gracias', T - MIN);
    await t1.query('commit');
  } finally { t1.release(); }
  assert.equal(p.ok, true);
  const k = await control(r.intento);
  assert.equal(k.ok, false);
  assert.equal((await intento(r.intento)).estado, 'cancelado');
});
await prueba('D', ++dn, '6. Escribe DESPUÉS de preparar y ANTES del proveedor → el control final cancela, 0 envíos', async () => {
  const { c } = await automatica();
  const prov = proveedorFalso();
  const r = await lote(prov, { trasPreparar: () => b.mensaje(A, c.chat, 'user', 'gracias', T - MIN) });
  assert.equal(prov.envios, 0); assert.equal(r.conteo.cancelado_ultimo_control, 1);
});
await prueba('D', ++dn, '7. Revoca el consentimiento DURANTE la reserva → no se transmite', async () => {
  const { c, o } = await automatica();
  const llave = await b.llave();
  const t1 = await b.pool.connect();
  let r;
  try {
    await t1.query('begin');
    r = (await t1.query('select public.luna27_reservar($1, $2) r', [llave, o.id])).rows[0].r;
    await b.mensaje(A, c.chat, 'user', 'Retiro el permiso que te di', T - MIN);
    await t1.query('commit');
  } finally { t1.release(); }
  assert.equal((await preparar(r.intento)).ok, false);
  await detectar();
  assert.ok((await fila(`select count(*)::int n from luna_privada.revocaciones_28 where clase = 'revocacion'`)).n === 1);
});
await prueba('D', ++dn, '8. Un vendedor empieza a atender durante la reserva → cancelada', async () => {
  const { c, o } = await automatica();
  const r = await reservar(o.id);
  await q('update sales_conversations set assigned_to = $1 where id = $2', [ADMIN_A, c.chat]);
  const p = await preparar(r.intento);
  assert.equal(p.ok, false); assert.equal(p.motivo, 'asignado_vendedor');
});
await prueba('D', ++dn, '9. Se registra una compra durante la reserva → cancelada', async () => {
  const { c, o } = await automatica();
  const r = await reservar(o.id);
  await q(`update crm_seguimiento set estado = 'comprado' where id = $1`, [c.ficha]);
  const p = await preparar(r.intento);
  assert.equal(p.ok, false); assert.equal(p.motivo, 'compra_confirmada');
});
await prueba('D', ++dn, '10. Se selecciona en caja durante la preparación → el control final cancela', async () => {
  await bandera(A, true);
  const prod = await producto();
  await b.permitirEnvio('automatico');
  const c = await b.caso({ productoId: prod });
  await b.evaluar();
  const o = await b.opp(c.ficha);
  const r = await reservar(o.id);
  assert.equal((await preparar(r.intento)).ok, true);
  await caja.seleccionar(o.id);
  const k = await control(r.intento);
  assert.equal(k.ok, false); assert.equal(k.motivo, 'vinculo_caja');
});
await prueba('D', ++dn, '11. Se cambia a modo simulación durante la reserva → cancelada (nueva versión de configuración)', async () => {
  const { o } = await automatica();
  const r = await reservar(o.id);
  await q(`update luna_privada.config_27 set modo = 'simulacion' where empresa = $1`, [A]);
  assert.equal((await intento(r.intento)).estado, 'cancelado');
  assert.equal((await preparar(r.intento)).ok, false);
});
await prueba('D', ++dn, '12. Pausa de emergencia durante la reserva → cancelada', async () => {
  const { o } = await automatica();
  const r = await reservar(o.id);
  await como(ADMIN_A, `select public.luna27_pausa(true, 'emergencia de prueba') r`);
  assert.equal((await preparar(r.intento)).ok, false);
});
await prueba('D', ++dn, '13. Cambia el número del cliente durante la reserva → cancelada', async () => {
  const { c, o } = await automatica();
  const r = await reservar(o.id);
  await q(`update sales_conversations set customer_phone = '8295550111' where id = $1`, [c.chat]);
  const p = await preparar(r.intento);
  assert.equal(p.ok, false);
  return { motivo: p.motivo };
});
await prueba('D', ++dn, '14. Cambia el producto cotizado durante la reserva → cancelada', async () => {
  const { o } = await automatica();
  const r = await reservar(o.id);
  await q(`update luna_privada.oportunidades_27 set producto = 'Filtro de aire' where id = $1`, [o.id]);
  const p = await preparar(r.intento);
  assert.equal(p.ok, false);
  return { motivo: p.motivo };
});
await prueba('D', ++dn, '15. El cliente EDITA un mensaje durante la reserva → cancelada', async () => {
  const { c, o } = await automatica();
  const r = await reservar(o.id);
  await q(`update sales_messages set message_text = 'ya no' where conversation_id = $1 and sender_type = 'user'`, [c.chat]);
  assert.equal((await intento(r.intento)).estado, 'cancelado');
});
await prueba('D', ++dn, '16. Actualización TARDÍA del proveedor (estado de entrega repetido) → sin duplicado ni suspensión', async () => {
  const { c } = await automatica();
  const prov = proveedorFalso(); await lote(prov);
  assert.equal(prov.envios, 1);
  const i = await fila(`select id from luna_privada.intentos_27 where estado = 'enviado'`);
  assert.equal(await rpc('luna27_resultado', { p_intento: i.id, p_resultado: 'incierto' }), false);
  await q(`update sales_messages set status = 'delivered' where conversation_id = $1 and sender_type = 'agent'`, [c.chat]);
  await lote(prov);
  assert.equal(prov.envios, 1);
  assert.equal((await fila('select count(*)::int n from luna_privada.suspensiones_2821')).n, 0);
});
await prueba('D', ++dn, '17. Dos administradores aprueban a la vez → una sola aprobación viva', async () => {
  await b.permitirEnvio('aprobacion');
  const c = await b.caso(); await b.evaluar();
  const o = await b.opp(c.ficha);
  const r = await Promise.allSettled([accion(o.id, 'aprobar', { entrada: o.entrada.huella }),
    accion(o.id, 'aprobar', { entrada: o.entrada.huella }, U.admin2)]);
  const fallos = r.filter((x) => x.status === 'rejected').map((x) => String(x.reason.message));
  for (const f of fallos) assert.match(f, /Solo se aprueba lo que está pendiente/);
  assert.equal((await fila(`select count(*)::int n from luna_privada.aprobaciones_27 where oportunidad = $1 and revocada_en is null`, [o.id])).n, 1);
  return { aprobaciones_ok: r.length - fallos.length, rechazos_de_negocio: fallos.length };
});
await prueba('D', ++dn, '18. Dos programadores a la vez → un solo envío', async () => {
  await automatica();
  const prov = proveedorFalso();
  await Promise.all([lote(prov), lote(prov)]);
  assert.equal(prov.envios, 1);
});
await prueba('D', ++dn, '19. Reinicio de PostgreSQL después de reservar → se prepara una vez, sin duplicado', async () => {
  const { o } = await automatica();
  const r = await reservar(o.id);
  b.reiniciar(); await new Promise((res) => setTimeout(res, 300));
  const p = await preparar(r.intento);
  assert.equal(p.ok, true);
  assert.equal((await control(r.intento)).ok, true);
  assert.equal((await fila(`select count(*)::int n from luna_privada.intentos_27 where estado <> 'cancelado'`)).n, 1);
  return { errores_pool: b.erroresPool.length };
});
await prueba('D', ++dn, '20. Se pierde la conexión con el proveedor → incierto, conservado, NUNCA reenviado', async () => {
  await automatica();
  const prov = proveedorFalso('red');
  await lote(prov); await lote(prov);
  assert.equal(prov.envios, 1);
  const i = await fila(`select estado from luna_privada.intentos_27 where estado <> 'cancelado'`);
  assert.equal(i.estado, 'incierto');
});

// ═════════════════════════════════════════════════════════════════════════
// E. Permisos de caja (validados en PostgreSQL)
// ═════════════════════════════════════════════════════════════════════════
let en = 0;
async function lista() {
  await bandera(A, true);
  const prod = await producto();
  const r = await cotizacion([{ p: prod, c: 1 }]);
  return { ...r, prod };
}
const NEGADO = /Sin permiso|Solo quien|Solo un administrador|desactivado|Sesión vencida|sin acceso|no es de esta empresa|no está activa/;
await prueba('E', ++en, 'Administrador de la empresa: busca y selecciona', async () => {
  const { o } = await lista();
  assert.ok((await caja.buscar({ telefono: '8095550100' }, ADMIN_A)).resultados.length === 1);
  assert.ok((await caja.seleccionar(o.id, ADMIN_A)).seleccion);
}, { etiqueta: 'permisos' });
await prueba('E', ++en, 'Cajero con «ventas» Ver y Editar: busca y selecciona', async () => {
  const { o } = await lista();
  assert.equal((await caja.buscar({ telefono: '8095550100' })).resultados.length, 1);
  assert.ok((await caja.seleccionar(o.id)).seleccion);
});
await prueba('E', ++en, 'Usuario solo de CONSULTA («ventas» sin Editar) → negado', async () => {
  const { o } = await lista();
  await rechaza(() => caja.buscar({ telefono: '8095550100' }, U.consulta), /Sin permiso de ventas/);
  await rechaza(() => caja.seleccionar(o.id, U.consulta), /Sin permiso de ventas/);
});
await prueba('E', ++en, 'Usuario SIN módulo de ventas → negado', async () => {
  const { o } = await lista();
  await rechaza(() => caja.buscar({ telefono: '8095550100' }, U.sinVentas), /Sin permiso de ventas/);
  await rechaza(() => caja.seleccionar(o.id, U.sinVentas), /Sin permiso de ventas/);
});
await prueba('E', ++en, 'Cancelar SU PROPIA selección → permitido', async () => {
  const { o } = await lista();
  const s = await caja.seleccionar(o.id);
  assert.equal(await caja.cancelar(s.seleccion), true);
});
await prueba('E', ++en, 'Cancelar la selección de OTRO cajero → negado', async () => {
  const { o } = await lista();
  const s = await caja.seleccionar(o.id);
  await rechaza(() => caja.cancelar(s.seleccion, U.cajero2), /Solo quien/);
});
await prueba('E', ++en, 'Supervisor autorizado cancela la selección ajena → permitido y trazado', async () => {
  const { o } = await lista();
  const s = await caja.seleccionar(o.id);
  assert.equal(await caja.cancelar(s.seleccion, U.sup), true);
  const ev = await fila(`select datos from luna_privada.eventos_27 where motivo = 'cancelada' order by id desc limit 1`);
  assert.equal(ev.datos.ajena, true);
});
await prueba('E', ++en, 'Vincular la selección de OTRO cajero → negado', async () => {
  const { o, prod } = await lista();
  const s = await caja.seleccionar(o.id);
  const f = await factura(A, [prod]);
  await rechaza(() => caja.vincular(s.seleccion, f, U.cajero2), /Solo quien/);
});
await prueba('E', ++en, 'Repetir un vínculo YA HECHO desde la sesión de otro cajero → «repetido», sin error de permiso', async () => {
  const { o, prod } = await lista();
  const s = await caja.seleccionar(o.id);
  const f = await factura(A, [prod]);
  await caja.vincular(s.seleccion, f);
  assert.equal((await caja.vincular(s.seleccion, f, U.cajero2)).repetido, true);
}, { etiqueta: 'regresion_revision' });
await prueba('E', ++en, 'Supervisor vincula la selección ajena → permitido', async () => {
  const { o, prod } = await lista();
  const s = await caja.seleccionar(o.id);
  const f = await factura(A, [prod]);
  assert.equal((await caja.vincular(s.seleccion, f, U.sup)).ok, true);
});
await prueba('E', ++en, 'Reintentar (registrar fallo) la selección ajena → negado; el responsable sí', async () => {
  const { o, prod } = await lista();
  const s = await caja.seleccionar(o.id);
  const f = await factura(A, [prod]);
  await rechaza(() => caja.fallo(s.seleccion, f, U.cajero2), /Solo quien/);
  assert.equal(await caja.fallo(s.seleccion, f), true);
});
await prueba('E', ++en, 'Anular un vínculo como cajero → negado', async () => {
  const { o, prod } = await lista();
  const s = await caja.seleccionar(o.id); await caja.vincular(s.seleccion, await factura(A, [prod]));
  await rechaza(() => caja.anular(s.seleccion, 'Error de prueba', null, U.cajero), /Solo un administrador/);
});
await prueba('E', ++en, 'Anular como supervisor SIN permiso «luna-vinculos» → negado', async () => {
  const { o, prod } = await lista();
  const s = await caja.seleccionar(o.id); await caja.vincular(s.seleccion, await factura(A, [prod]));
  await rechaza(() => caja.anular(s.seleccion, 'Error de prueba', null, U.sup), /Solo un administrador/);
});
await prueba('E', ++en, 'Anular como supervisor CON «luna-vinculos» → permitido', async () => {
  const { o, prod } = await lista();
  const s = await caja.seleccionar(o.id); await caja.vincular(s.seleccion, await factura(A, [prod]));
  assert.equal((await caja.anular(s.seleccion, 'Error de prueba', null, U.supLv)).estado, 'anulada');
});
await prueba('E', ++en, 'Anular como administrador → permitido', async () => {
  const { o, prod } = await lista();
  const s = await caja.seleccionar(o.id); await caja.vincular(s.seleccion, await factura(A, [prod]));
  assert.equal((await caja.anular(s.seleccion, 'Error de prueba')).estado, 'anulada');
});
await prueba('E', ++en, 'Corregir (equivalente revisado) como supervisor → permitido; como cajero → negado', async () => {
  const { o } = await lista();
  const otra = await producto(A, 'Cadena 428 reforzada');
  const s = await caja.seleccionar(o.id); await caja.vincular(s.seleccion, await factura(A, [otra]));
  await rechaza(() => caja.anular(s.seleccion, 'Es equivalente', 'equivalente_revisada', U.cajero), /Solo quien/);
  assert.equal((await caja.anular(s.seleccion, 'Es equivalente', 'equivalente_revisada', U.sup)).clase, 'equivalente_revisada');
});
await prueba('E', ++en, 'Usuario BLOQUEADO en Auth → negado', async () => {
  const { o } = await lista();
  await q(`insert into auth.users(id, banned_until) values ($1, $2) on conflict (id) do update set banned_until = $2`, [U.cajero, iso(T + 1e12)]);
  await rechaza(() => caja.seleccionar(o.id), /desactivado/);
});
await prueba('E', ++en, 'Usuario ELIMINADO en Auth → negado', async () => {
  await lista();
  await q(`insert into auth.users(id, deleted_at) values ($1, now()) on conflict (id) do update set deleted_at = now()`, [U.cajero]);
  await rechaza(() => caja.buscar({ telefono: '8095550100' }), /desactivado/);
});
await prueba('E', ++en, 'Sesión VENCIDA (sin usuario) → negado', async () => {
  await lista();
  await rechaza(() => caja.buscar({ telefono: '8095550100' }, null), /Sesión vencida/);
});
await prueba('E', ++en, 'Permiso RETIRADO después de seleccionar → no vincula; la selección queda y un supervisor la resuelve', async () => {
  const { o, prod } = await lista();
  const s = await caja.seleccionar(o.id);
  await q(`delete from user_module_permissions where user_id = $1`, [U.cajero]);
  const f = await factura(A, [prod]);
  await rechaza(() => caja.vincular(s.seleccion, f), /Sin permiso de ventas/);
  assert.equal((await fila('select estado from luna_privada.vinculos_caja_28 where id = $1', [s.seleccion])).estado, 'seleccionada');
  assert.equal((await caja.vincular(s.seleccion, f, U.sup)).ok, true);
});
await prueba('E', ++en, 'Cambio de EMPRESA durante la operación → no vincula la selección de la anterior', async () => {
  const { o, prod } = await lista();
  const s = await caja.seleccionar(o.id, U.multi, { tenant: A });
  const f = await factura(A, [prod]);
  await rechaza(() => caja.vincular(s.seleccion, f, U.multi, { tenant: B }), /no es de esta empresa|no está activa/);
  assert.equal((await caja.vincular(s.seleccion, f, U.multi, { tenant: A })).ok, true);
});
await prueba('E', ++en, 'Usuario con permiso en una empresa y SIN pertenencia en otra → negado allí', async () => {
  await lista();
  await bandera(B, true);
  await rechaza(() => caja.buscar({ telefono: '8095550100' }, U.cajero, { tenant: B }), /sin acceso/);
});
await prueba('E', ++en, 'Usuario de OTRA empresa no ve ni selecciona cotizaciones de esta', async () => {
  const { o } = await lista();
  await bandera(B, true);
  assert.equal((await caja.buscar({ telefono: '8095550100' }, U.deB)).resultados.length, 0);
  await rechaza(() => caja.seleccionar(o.id, U.deB), /no es de esta empresa/);
});
await prueba('E', ++en, 'Bandera apagada → ni el administrador opera en caja', async () => {
  const { o } = await lista();
  await bandera(A, false);
  await rechaza(() => caja.seleccionar(o.id, ADMIN_A), /no está activa/);
});
await prueba('E', ++en, 'Llamada directa a la RPC como «anon» → sin permiso de ejecución', async () => {
  await lista();
  const c = await b.pool.connect();
  try {
    await c.query('begin'); await c.query('set local role anon');
    await rechaza(() => c.query(`select public.luna28_caja_buscar('{"telefono":"8095550100"}'::jsonb)`), /permission denied/);
  } finally { await c.query('rollback'); c.release(); }
});
await prueba('E', ++en, 'Estado de caja: matriz de permisos del cajero (sin acciones de supervisor)', async () => {
  await lista();
  const e = await caja.estado();
  assert.equal(e.activa, true);
  assert.deepEqual(e.permisos, { buscar: true, seleccionar: true, vincular: true, cancelar_ajena: false, corregir: false, anular: false });
  const s = await caja.estado(U.supLv);
  assert.equal(s.permisos.anular, true); assert.equal(s.permisos.cancelar_ajena, true);
});
await prueba('E', ++en, 'Estado de caja para usuario sin permiso → inactiva con motivo (sin romper la venta)', async () => {
  await lista();
  const e = await caja.estado(U.sinVentas);
  assert.equal(e.activa, false);
  const n = await caja.estado(null);
  assert.equal(n.activa, false); assert.match(n.motivo, /Sesión vencida/);
});
await prueba('E', ++en, 'Buscador MÍNIMO: sin conversación, teléfono oculto, nombre abreviado si solo hay últimos dígitos', async () => {
  await lista();
  await q(`update clientes set nombre = 'Juan Pérez Prueba' where telefono = '8095550100'`);
  const r = (await caja.buscar({ ultimos: '0100' })).resultados[0];
  assert.equal(r.nombre, 'Juan P.');
  assert.match(r.telefono, /\*/);
  for (const k of ['ultimo_mensaje', 'mensaje', 'chat', 'conversacion', 'historial', 'consentimiento']) assert.equal(r[k], undefined, k);
  const completo = (await caja.buscar({ telefono: '8095550100' })).resultados[0];
  assert.equal(completo.nombre, 'Juan Pérez Prueba');
});
await prueba('E', ++en, 'Aislamiento en el buscador: el mismo teléfono en B nunca aparece en A', async () => {
  await lista();
  // Una cotización del MISMO teléfono en la empresa B.
  const cB = await b.caso({ empresa: B });
  await q(`insert into luna_privada.oportunidades_27(empresa, ficha, chat, precio_msg, momento_precio, producto, origen, detectado_en, telefono, estado)
           values ($1, $2, $3, $4, $5, 'cadena', 'ficha', $5, '8095550100', 'evaluado')`, [B, cB.ficha, cB.chat, cB.precioMsg, iso(T - 20 * H)]);
  const r = await caja.buscar({ telefono: '8095550100' });
  assert.equal(r.resultados.length, 1);
  assert.ok(r.resultados.every((x) => x.oportunidad !== cB.ficha));
  await rechaza(() => caja.buscar({ telefono: '8095550100' }, U.deB, { tenant: B }), /no está activa/);
});
await prueba('E', ++en, 'Vendedor vinculado por usuarios_empresas (rol «vendedor») con ventas → opera en esa empresa', async () => {
  const { o } = await lista();
  assert.ok((await caja.seleccionar(o.id, U.multi, { tenant: A })).seleccion);
});
await prueba('E', ++en, 'Rol por empresa: admin en su perfil pero «vendedor» sin ventas en la empresa vinculada → no anula', async () => {
  const { o, prod } = await lista();
  await q(`insert into profiles values ($1, $2, 'admin') on conflict (id) do update set tenant_id = $2, role = 'admin'`, [ADMIN_B, B]);
  await q(`insert into usuarios_empresas(user_id, tenant_id, rol) values ($1, $2, 'vendedor')`, [ADMIN_B, A]);
  const s = await caja.seleccionar(o.id); await caja.vincular(s.seleccion, await factura(A, [prod]));
  await rechaza(() => como(ADMIN_B, 'select public.luna28_caja_anular($1, $2, $3) r', [s.seleccion, 'Error de prueba', null], { tenant: A }),
    /Solo un administrador/);
});

// ═════════════════════════════════════════════════════════════════════════
// F. Cantidades y compras parciales
// ═════════════════════════════════════════════════════════════════════════
let fn_ = 0;
const vincularAdmin = (o, f) => accion(o.id, 'vincular_venta', { factura_id: f });
const cant = async (o) => (await fila('select luna_privada.cantidades_2821($1) r', [o.id])).r;
await prueba('F', ++fn_, 'Caso 1: cotizado 4, comprado 1 → parcial, pendientes 3; NO se cierra como comprado', async () => {
  const p = await producto();
  const { o } = await cotizacion([{ p, c: 4 }]);
  await vincularAdmin(o, await factura(A, [{ p, c: 1 }]));
  const r = await cant(o);
  assert.equal(r.estado, 'parcial'); assert.equal(Number(r.lineas[0].pendiente), 3); assert.equal(Number(r.lineas[0].cumplimiento), 25);
  const d = await b.opp(o.ficha);
  assert.notEqual(d.estado, 'comprado'); assert.equal(d.compra_estado, 'compra_parcial_revision');
  return { estado: r.estado, pendiente: 3 };
}, { etiqueta: 'integracion_financiera' });
await prueba('F', ++fn_, 'Caso 2: cotizado 4, comprado 4 → completa', async () => {
  const p = await producto();
  const { o } = await cotizacion([{ p, c: 4 }]);
  await vincularAdmin(o, await factura(A, [{ p, c: 4 }]));
  assert.equal((await cant(o)).estado, 'completa');
  assert.equal((await b.opp(o.ficha)).estado, 'comprado');
});
await prueba('F', ++fn_, 'Caso 3: cotizado 4, comprado 6 → completa con adicional; pendiente 0 (nunca negativo)', async () => {
  const p = await producto();
  const { o } = await cotizacion([{ p, c: 4 }]);
  await vincularAdmin(o, await factura(A, [{ p, c: 6 }]));
  const r = await cant(o);
  assert.equal(r.estado, 'completa_adicional'); assert.equal(Number(r.lineas[0].pendiente), 0); assert.equal(Number(r.lineas[0].adicional), 2);
});
await prueba('F', ++fn_, 'Caso 4: 2 cadenas + 1 catalina + 1 piñón; compra 2 cadenas + 1 catalina → parcial, pendiente 1 piñón', async () => {
  const cad = await producto(A, 'Cadena'); const cat = await producto(A, 'Catalina'); const pin = await producto(A, 'Piñón');
  const { o } = await cotizacion([{ p: cad, c: 2 }, { p: cat, c: 1 }, { p: pin, c: 1 }]);
  await vincularAdmin(o, await factura(A, [{ p: cad, c: 2 }, { p: cat, c: 1 }]));
  const r = await cant(o);
  assert.equal(r.estado, 'parcial');
  const pend = r.lineas.filter((l) => Number(l.pendiente) > 0);
  assert.equal(pend.length, 1); assert.equal(pend[0].descripcion, 'Piñón'); assert.equal(Number(pend[0].pendiente), 1);
});
await prueba('F', ++fn_, 'Caso 5: factura A (1) + factura B (3) en caja → completa ACUMULADA', async () => {
  await bandera(A, true);
  const p = await producto();
  const { o } = await cotizacion([{ p, c: 4 }]);
  const s1 = await caja.seleccionar(o.id);
  const v1 = await caja.vincular(s1.seleccion, await factura(A, [{ p, c: 1 }]));
  assert.equal(v1.clase, 'parcial'); assert.equal(Number(v1.cantidad_pendiente), 3);
  assert.equal((await caja.buscar({ telefono: '8095550100' })).resultados.length, 1, 'la parcial sigue disponible en caja');
  const s2 = await caja.seleccionar(o.id);
  const v2 = await caja.vincular(s2.seleccion, await factura(A, [{ p, c: 3 }], { ms: T + 2 * MIN }));
  assert.equal(v2.clase, 'completa');
  assert.equal((await b.opp(o.ficha)).estado, 'comprado');
  assert.equal((await caja.buscar({ telefono: '8095550100' })).resultados.length, 0, 'la completa ya no aparece');
});
await prueba('F', ++fn_, 'Caso 6: compró 4 y devolvió 2 → neta 2, revisión humana; NO se reactiva', async () => {
  const p = await producto();
  const { o } = await cotizacion([{ p, c: 4 }]);
  const f = await factura(A, [{ p, c: 4 }]);
  await vincularAdmin(o, f);
  await devolucion(A, f, [{ p, c: 2 }]);
  await b.evaluar();
  const r = await cant(o);
  assert.equal(r.estado, 'devolucion'); assert.equal(Number(r.lineas[0].neta), 2);
  const d = await b.opp(o.ficha);
  assert.equal(d.compra_estado, 'vinculo_con_devolucion'); assert.notEqual(d.decision, 'apto');
});
await prueba('F', ++fn_, 'Caso 7: cotización SIN cantidad → desconocida; no asume 1; no es completa', async () => {
  const p = await producto();
  const { o } = await cotizacion([{ p, c: null }]);
  await vincularAdmin(o, await factura(A, [{ p, c: 1 }]));
  const r = await cant(o);
  assert.equal(r.estado, 'desconocida'); assert.equal(r.lineas[0].cotizada, null); assert.equal(r.cantidad_pendiente, null);
  const d = await b.opp(o.ficha);
  assert.notEqual(d.estado, 'comprado'); assert.equal(d.compra_estado, 'compra_pendiente_confirmacion');
});
await prueba('F', ++fn_, 'Caso 8: producto EQUIVALENTE → no se atribuye solo; tras confirmación comercial (supervisor) sí', async () => {
  await bandera(A, true);
  const p = await producto(); const eq = await producto(A, 'Cadena 428 reforzada (equivalente)');
  const { o } = await cotizacion([{ p, c: 1 }]);
  const s = await caja.seleccionar(o.id);
  assert.equal((await caja.vincular(s.seleccion, await factura(A, [eq]))).clase, 'diferente');
  assert.notEqual((await b.opp(o.ficha)).estado, 'comprado');
  await caja.anular(s.seleccion, 'Es la equivalente', 'equivalente_revisada', U.sup);
  assert.equal((await b.opp(o.ficha)).estado, 'comprado');
});
await prueba('F', ++fn_, 'Caso 9: factura ANULADA después del vínculo → se excluye, historial conservado, revisión humana', async () => {
  const p = await producto();
  const { o } = await cotizacion([{ p, c: 1 }]);
  const f = await factura(A, [p]);
  await vincularAdmin(o, f);
  await q(`update facturas set estado = 'ANULADA' where id = $1`, [f]);
  await b.evaluar();
  assert.equal((await cant(o)).estado, 'anulada');
  assert.equal((await fila('select count(*)::int n from luna_privada.vinculos_venta_27 where factura_id = $1', [f])).n, 1);
  const d = await b.opp(o.ficha);
  assert.equal(d.compra_estado, 'vinculo_factura_anulada'); assert.notEqual(d.decision, 'apto');
});
await prueba('F', ++fn_, 'Caso 10: compró un producto DIFERENTE → relacionado con el cliente, sin atribución', async () => {
  const p = await producto(); const otro = await producto(A, 'Filtro de aire');
  const { o } = await cotizacion([{ p, c: 1 }]);
  await vincularAdmin(o, await factura(A, [otro]));
  const r = await cant(o);
  assert.equal(r.estado, 'diferente'); assert.equal(r.otros_productos, 1);
  assert.equal((await b.opp(o.ficha)).compra_estado, 'compra_diferente_revision');
});
await prueba('F', ++fn_, 'Varias líneas del MISMO producto se agrupan (cotiza 2+2, factura 1+3) → completa', async () => {
  const p = await producto();
  const { o } = await cotizacion([{ p, c: 2 }, { p, c: 2 }]);
  await vincularAdmin(o, await factura(A, [{ p, c: 1 }, { p, c: 3 }]));
  const r = await cant(o);
  assert.equal(r.estado, 'completa'); assert.equal(Number(r.lineas[0].cotizada), 4); assert.equal(Number(r.lineas[0].comprada), 4);
});
await prueba('F', ++fn_, 'La MISMA factura vinculada dos veces (administrador + caja) cuenta una sola vez', async () => {
  await bandera(A, true);
  const p = await producto();
  const { o } = await cotizacion([{ p, c: 2 }]);
  const f = await factura(A, [{ p, c: 1 }]);
  await vincularAdmin(o, f);
  const s = await caja.seleccionar(o.id); await caja.vincular(s.seleccion, f);
  const r = await cant(o);
  assert.equal(Number(r.lineas[0].comprada), 1); assert.equal(r.facturas, 1); assert.equal(r.estado, 'parcial');
});
await prueba('F', ++fn_, 'Unidad DISTINTA (cotiza «JUEGO», el producto es «UND») → revisión; no convierte', async () => {
  const p = await producto(A, 'Kit de arrastre', 'UND');
  const { o } = await cotizacion([{ p, c: 1, u: 'JUEGO' }]);
  await vincularAdmin(o, await factura(A, [{ p, c: 3 }]));
  assert.equal((await cant(o)).estado, 'unidad_distinta');
  assert.notEqual((await b.opp(o.ficha)).estado, 'comprado');
});
await prueba('F', ++fn_, 'La MEDIDA del producto (p. ej. «428») es un tamaño, no una unidad: cotiza 1 UND, compra 1 → completa', async () => {
  const p = await producto(A, 'Cadena', '428');
  const { o } = await cotizacion([{ p, c: 1, u: 'UND' }]);
  await vincularAdmin(o, await factura(A, [{ p, c: 1 }]));
  assert.equal((await cant(o)).estado, 'completa');
}, { etiqueta: 'regresion_revision' });
await prueba('F', ++fn_, '«UND» y «unidad» son la misma unidad → se compara normal', async () => {
  const p = await producto(A, 'Bujía', 'UND');
  const { o } = await cotizacion([{ p, c: 2, u: 'unidad' }]);
  await vincularAdmin(o, await factura(A, [{ p, c: 2 }]));
  assert.equal((await cant(o)).estado, 'completa');
});
await prueba('F', ++fn_, 'Unidad vacía en la cotización = la del producto', async () => {
  const p = await producto(A, 'Bujía', 'UND');
  const { o } = await cotizacion([{ p, c: 2 }]);
  await vincularAdmin(o, await factura(A, [{ p, c: 1 }]));
  assert.equal((await cant(o)).estado, 'parcial');
});
await prueba('F', ++fn_, 'Propiedad: en 24 combinaciones la cantidad pendiente NUNCA es negativa', async () => {
  const p = await producto();
  const combos = [];
  for (const cot of [1, 2, 4]) for (const com of [0, 1, 4, 7]) for (const dev of [0, 1]) combos.push([cot, com, dev]);
  for (const [cot, com, dev] of combos) {
    await q('truncate luna_privada.vinculos_venta_27');
    const { o } = await cotizacion([{ p, c: cot }]);
    if (com > 0) {
      const f = await factura(A, [{ p, c: com }]);
      await vincularAdmin(o, f);
      if (dev) await devolucion(A, f, [{ p, c: 1 }]);
    }
    const r = await cant(o);
    for (const l of r.lineas) assert.ok(l.pendiente === null || Number(l.pendiente) >= 0, JSON.stringify(l));
  }
  return { combinaciones: combos.length };
});
await prueba('F', ++fn_, 'Cumplimiento en porcentaje (1 de 4 = 25 %, 4 de 4 = 100 %, 6 de 4 = 100 % con adicional)', async () => {
  const p = await producto();
  const { o } = await cotizacion([{ p, c: 4 }]);
  const f1 = await factura(A, [{ p, c: 1 }]); await vincularAdmin(o, f1);
  assert.equal(Number((await cant(o)).lineas[0].cumplimiento), 25);
  const f2 = await factura(A, [{ p, c: 5 }]); await vincularAdmin(o, f2);
  const r = await cant(o);
  assert.equal(Number(r.lineas[0].cumplimiento), 100); assert.equal(Number(r.lineas[0].adicional), 2);
});
await prueba('F', ++fn_, 'Caja devuelve las cantidades cotizadas, compradas y pendientes al vincular', async () => {
  await bandera(A, true);
  const p = await producto();
  const { o } = await cotizacion([{ p, c: 4 }]);
  const busca = (await caja.buscar({ telefono: '8095550100' })).resultados[0];
  assert.equal(Number(busca.productos[0].cotizada), 4);
  const s = await caja.seleccionar(o.id);
  const v = await caja.vincular(s.seleccion, await factura(A, [{ p, c: 1 }]));
  assert.equal(v.clase, 'parcial'); assert.equal(Number(v.cantidades.lineas[0].pendiente), 3);
  const k = await fila('select clase, cantidades from luna_privada.vinculos_caja_28 where id = $1', [s.seleccion]);
  assert.equal(k.clase, 'parcial'); assert.equal(k.cantidades.estado, 'parcial');
});
await prueba('F', ++fn_, 'Devolve menos que el adicional (cotiza 4, compra 6, devuelve 1) → igual va a revisión (conservador)', async () => {
  const p = await producto();
  const { o } = await cotizacion([{ p, c: 4 }]);
  const f = await factura(A, [{ p, c: 6 }]); await vincularAdmin(o, f);
  await devolucion(A, f, [{ p, c: 1 }]);
  const r = await cant(o);
  assert.equal(r.estado, 'devolucion'); assert.equal(Number(r.lineas[0].neta), 5);
});
await prueba('F', ++fn_, 'Devolución TOTAL → neta 0, revisión humana', async () => {
  const p = await producto();
  const { o } = await cotizacion([{ p, c: 2 }]);
  const f = await factura(A, [{ p, c: 2 }]); await vincularAdmin(o, f);
  await devolucion(A, f, [{ p, c: 2 }]);
  const r = await cant(o);
  assert.equal(r.estado, 'devolucion'); assert.equal(Number(r.lineas[0].neta), 0); assert.equal(Number(r.lineas[0].pendiente), 2);
});
await prueba('F', ++fn_, 'Una de DOS facturas anulada → revisión humana (no se reactiva sola)', async () => {
  const p = await producto();
  const { o } = await cotizacion([{ p, c: 4 }]);
  const f1 = await factura(A, [{ p, c: 1 }]); const f2 = await factura(A, [{ p, c: 3 }]);
  await vincularAdmin(o, f1); await vincularAdmin(o, f2);
  assert.equal((await cant(o)).estado, 'completa');
  await q(`update facturas set estado = 'ANULADA' where id = $1`, [f2]);
  assert.equal((await cant(o)).estado, 'anulada');
});
await prueba('F', ++fn_, 'Vínculo manual del administrador clasifica por cantidad (4/1 → «parcial»)', async () => {
  const p = await producto();
  const { o } = await cotizacion([{ p, c: 4 }]);
  const f = await factura(A, [{ p, c: 1 }]);
  await vincularAdmin(o, f);
  assert.equal((await fila('select clase from luna_privada.vinculos_venta_27 where factura_id = $1', [f])).clase, 'parcial');
});
await prueba('F', ++fn_, 'Deshacer el vínculo → revisión humana «vinculo_anulado»; no se reactiva el seguimiento', async () => {
  const p = await producto();
  const { o } = await cotizacion([{ p, c: 1 }]);
  const f = await factura(A, [p]);
  await vincularAdmin(o, f);
  assert.equal((await b.opp(o.ficha)).estado, 'comprado');
  await accion(o.id, 'desvincular_venta', { factura_id: f, motivo: 'Error' });
  const d = await b.opp(o.ficha);
  assert.equal(d.revision_humana, 'vinculo_anulado'); assert.notEqual(d.decision, 'apto');
});
await prueba('F', ++fn_, 'Cantidad cotizada 0 o negativa → desconocida (no se usa)', async () => {
  const p = await producto();
  const { o } = await cotizacion([{ p, c: 0 }]);
  await vincularAdmin(o, await factura(A, [p]));
  assert.equal((await cant(o)).estado, 'desconocida');
});
await prueba('F', ++fn_, 'Cantidades decimales (2.5 cotizado, 2.5 comprado) → completa', async () => {
  const p = await producto(A, 'Aceite a granel');
  const { o } = await cotizacion([{ p, c: 2.5 }]);
  await vincularAdmin(o, await factura(A, [{ p, c: 2.5 }]));
  assert.equal((await cant(o)).estado, 'completa');
});
await prueba('F', ++fn_, 'Una factura NO vinculada del mismo producto no cuenta (solo vínculos válidos)', async () => {
  const p = await producto();
  const { o } = await cotizacion([{ p, c: 2 }]);
  await factura(A, [{ p, c: 2 }]);                     // venta suelta, sin vínculo
  assert.equal((await cant(o)).estado, 'sin_vinculo');
  assert.notEqual((await b.opp(o.ficha)).estado, 'comprado');
});
await prueba('F', ++fn_, 'Factura de OTRA empresa → no se vincula', async () => {
  const p = await producto();
  const { o } = await cotizacion([{ p, c: 1 }]);
  const fB = await factura(B, [p]);
  await rechaza(() => vincularAdmin(o, fB), /no es de esta empresa/);
});
await prueba('F', ++fn_, 'Líneas de cotización sin producto se ignoran (no inventan pendientes)', async () => {
  const p = await producto();
  const { o, cot } = await cotizacion([{ p, c: 1 }]);
  await q('insert into cotizaciones_detalle(cotizacion_id, tenant_id, producto_id, cantidad) values ($1, $2, null, 5)', [cot, A]);
  await vincularAdmin(o, await factura(A, [p]));
  const r = await cant(o);
  assert.equal(r.estado, 'completa'); assert.equal(r.lineas.length, 1);
});
await prueba('F', ++fn_, 'Compra cerrada y luego DEVOLUCIÓN o ANULACIÓN → vuelve a revisión humana sola (sin reactivar mensajes)', async () => {
  const p = await producto();
  const { o } = await cotizacion([{ p, c: 2 }]);
  const f = await factura(A, [{ p, c: 2 }]);
  await vincularAdmin(o, f);
  assert.equal((await b.opp(o.ficha)).estado, 'comprado');
  await q(`update facturas set estado = 'ANULADA' where id = $1`, [f]);
  await b.evaluar();
  const d = await b.opp(o.ficha);
  assert.equal(d.revision_humana, 'factura_anulada'); assert.notEqual(d.decision, 'apto');
  assert.ok((await fila(`select count(*)::int n from luna_privada.eventos_27 where tipo = 'revision' and oportunidad = $1`, [o.id])).n === 1);
  const prov = proveedorFalso(); await lote(prov);
  assert.equal(prov.envios, 0);
});
await prueba('F', ++fn_, 'La oportunidad guarda las cantidades y el panel las muestra', async () => {
  const p = await producto();
  const { o } = await cotizacion([{ p, c: 4 }]);
  await vincularAdmin(o, await factura(A, [{ p, c: 1 }]));
  assert.equal((await b.opp(o.ficha)).cantidades.estado, 'parcial');
  const panel = await como(ADMIN_A, 'select public.luna27_panel() r');
  const x = panel.bandeja.find((y) => y.id === o.id);
  assert.equal(x.cantidades.estado, 'parcial');
  assert.ok('compras_parciales_cantidad' in panel.metricas);
});

// ═════════════════════════════════════════════════════════════════════════
// G. Protección financiera (huella de facturas, detalle, inventario,
//    clientes, devoluciones y productos ANTES y DESPUÉS del vínculo)
// ═════════════════════════════════════════════════════════════════════════
let gn = 0;
async function sinCambio(nombre, fn) {
  await prueba('G', ++gn, nombre, async () => {
    await bandera(A, true);
    const p = await producto();
    const ctx = { p, ...(await cotizacion([{ p, c: 4 }])) };
    ctx.f = await factura(A, [{ p, c: 1 }]);
    const antes = await huellaFinanciera();
    const r = await fn(ctx);
    assert.equal(await huellaFinanciera(), antes, 'cambió algo financiero/fiscal/inventario');
    return r;
  }, { etiqueta: 'integracion_financiera' });
}
await sinCambio('Fallo al vincular DESPUÉS de guardar la factura → solo se registra el incidente', async ({ o, f }) => {
  const s = await caja.seleccionar(o.id); await caja.fallo(s.seleccion, f);
});
await sinCambio('Fallo de conexión (la RPC no llega) y reintento → un solo vínculo', async ({ o, f }) => {
  const s = await caja.seleccionar(o.id);
  await caja.fallo(s.seleccion, f);
  assert.equal((await caja.vincular(s.seleccion, f)).ok, true);
  assert.equal((await fila('select count(*)::int n from luna_privada.vinculos_venta_27')).n, 1);
});
await sinCambio('Error de impresión: el vínculo va antes y no depende de imprimir', async ({ o, f }) => {
  const s = await caja.seleccionar(o.id);
  assert.equal((await caja.vincular(s.seleccion, f)).ok, true);
});
await sinCambio('Error en la emisión fiscal: el vínculo no toca NCF/e-CF', async ({ o, f }) => {
  const s = await caja.seleccionar(o.id); await caja.vincular(s.seleccion, f);
  const args = (await fila(`select pg_get_function_arguments('public.luna28_caja_vincular(uuid, uuid)'::regprocedure) a`)).a;
  assert.doesNotMatch(args, /ncf|ecf|itbis|precio|total|monto/i);
});
await sinCambio('Reintento del vínculo con la misma factura → idempotente', async ({ o, f }) => {
  const s = await caja.seleccionar(o.id); await caja.vincular(s.seleccion, f);
  assert.equal((await caja.vincular(s.seleccion, f)).repetido, true);
});
await sinCambio('Dos clics consecutivos (vincular ×2 en paralelo) → un vínculo', async ({ o, f }) => {
  const s = await caja.seleccionar(o.id);
  const r = await Promise.all([caja.vincular(s.seleccion, f), caja.vincular(s.seleccion, f)]);
  assert.equal(r.filter((x) => x.repetido).length, 1);
  assert.equal((await fila('select count(*)::int n from luna_privada.vinculos_venta_27')).n, 1);
});
await sinCambio('Dos cajeros a la vez sobre la misma cotización → uno selecciona, el otro recibe aviso', async ({ o }) => {
  const r = await Promise.allSettled([caja.seleccionar(o.id), caja.seleccionar(o.id, U.cajero2)]);
  assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1);
  assert.match(String(r.find((x) => x.status === 'rejected').reason.message), /Otra caja/);
});
await sinCambio('Cierre del navegador con la selección hecha → vence sola (2 h), nada cambia', async ({ o }) => {
  await caja.seleccionar(o.id);
  await b.reloj(T + 3 * H); await detectar();
  assert.equal((await fila('select estado from luna_privada.vinculos_caja_28')).estado, 'expirada');
});
await sinCambio('Cambio de usuario: otro cajero no puede vincular la selección ajena', async ({ o, f }) => {
  const s = await caja.seleccionar(o.id);
  await rechaza(() => caja.vincular(s.seleccion, f, U.cajero2), /Solo quien/);
});
await sinCambio('Cambio de empresa: la selección no se vincula desde otra empresa', async ({ o, f }) => {
  const s = await caja.seleccionar(o.id, U.multi, { tenant: A });
  await rechaza(() => caja.vincular(s.seleccion, f, U.multi, { tenant: B }), /no es de esta empresa|no está activa/);
});
await prueba('G', ++gn, 'Factura EDITADA después del vínculo: el vínculo solo LEE el detalle nuevo (no lo cambia)', async () => {
  await bandera(A, true);
  const p = await producto();
  const { o } = await cotizacion([{ p, c: 4 }]);
  const f = await factura(A, [{ p, c: 1 }]);
  const s = await caja.seleccionar(o.id); await caja.vincular(s.seleccion, f);
  await q('update facturas_detalle set cantidad = 4 where factura_id = $1', [f]);       // edición del negocio (no de Luna)
  const antes = await huellaFinanciera();
  await b.evaluar();
  assert.equal(await huellaFinanciera(), antes);
  assert.equal((await cant(o)).estado, 'completa');
}, { etiqueta: 'integracion_financiera' });
await prueba('G', ++gn, 'Factura ANULADA: el vínculo la rechaza y nada cambia', async () => {
  await bandera(A, true);
  const p = await producto();
  const { o } = await cotizacion([{ p, c: 1 }]);
  const fa = await factura(A, [p], { estado: 'ANULADA' });
  const antes = await huellaFinanciera();
  const s = await caja.seleccionar(o.id);
  await rechaza(() => caja.vincular(s.seleccion, fa), /anulada/);
  assert.equal(await huellaFinanciera(), antes);
}, { etiqueta: 'integracion_financiera' });
await sinCambio('Devolución PARCIAL posterior: el vínculo solo lee (revisión humana)', async ({ o, f, p }) => {
  const s = await caja.seleccionar(o.id); await caja.vincular(s.seleccion, f);
  const antes = await huellaFinanciera();
  await devolucion(A, f, [{ p, c: 1 }]);                 // operación del negocio
  const tras = await huellaFinanciera();
  await b.evaluar();
  assert.equal(await huellaFinanciera(), tras);
  assert.notEqual(tras, antes);
  await q('delete from devoluciones_detalle'); await q('delete from devoluciones');
});
await sinCambio('Devolución TOTAL posterior: el vínculo solo lee (revisión humana)', async ({ o, f, p }) => {
  const s = await caja.seleccionar(o.id); await caja.vincular(s.seleccion, f);
  await devolucion(A, f, [{ p, c: 1 }]);
  const tras = await huellaFinanciera();
  await b.evaluar();
  assert.equal(await huellaFinanciera(), tras);
  assert.equal((await cant(o)).estado, 'devolucion');
  await q('delete from devoluciones_detalle'); await q('delete from devoluciones');
});
await sinCambio('Anular y corregir el vínculo no toca la factura', async ({ o, f }) => {
  const s = await caja.seleccionar(o.id); await caja.vincular(s.seleccion, f);
  await caja.anular(s.seleccion, 'Corrección de prueba');
});
await sinCambio('Buscar, seleccionar y cancelar no tocan nada financiero', async ({ o }) => {
  await caja.buscar({ telefono: '8095550100' });
  const s = await caja.seleccionar(o.id); await caja.cancelar(s.seleccion);
});
await sinCambio('Suspender aprobaciones y evaluar no tocan nada financiero', async ({ c }) => {
  await b.mensaje(A, c.chat, 'user', 'gracias', T - MIN);
  await b.evaluar(); await detectar();
});
await prueba('G', ++gn, 'Vincular NUNCA crea facturas ni líneas (conteos iguales)', async () => {
  await bandera(A, true);
  const p = await producto();
  const { o } = await cotizacion([{ p, c: 1 }]);
  const f = await factura(A, [p]);
  const n0 = await fila('select (select count(*) from facturas)::int a, (select count(*) from facturas_detalle)::int b');
  const s = await caja.seleccionar(o.id); await caja.vincular(s.seleccion, f);
  assert.deepEqual(await fila('select (select count(*) from facturas)::int a, (select count(*) from facturas_detalle)::int b'), n0);
}, { etiqueta: 'integracion_financiera' });
await prueba('G', ++gn, 'Ninguna función 2.8.2.1 escribe en tablas financieras (revisión del código instalado)', async () => {
  const r = (await q(`select p.proname, p.prosrc from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                       where n.nspname in ('public', 'luna_privada') and (p.proname like '%2821%' or p.proname like 'luna28_%' or p.proname like 'luna27_%'
                         or p.proname in ('compra_277', 'evaluar_una_27', 'detectar_277'))`)).rows;
  assert.ok(r.length >= 20);
  for (const x of r) {
    assert.doesNotMatch(x.prosrc, /(insert\s+into|update|delete\s+from)\s+public\.(facturas|facturas_detalle|productos|clientes|devoluciones|devoluciones_detalle|inventario|movimientos|caja|cuentas|cuentas_por_cobrar|comisiones)/i, x.proname);
  }
  return { funciones_revisadas: r.length };
}, { etiqueta: 'integracion_financiera' });
await prueba('G', ++gn, 'Bandera apagada: ninguna RPC de caja cambia nada (rechaza antes)', async () => {
  const p = await producto();
  const { o } = await cotizacion([{ p, c: 1 }]);
  const antes = await huellaFinanciera();
  await rechaza(() => caja.seleccionar(o.id), /no está activa/);
  assert.equal(await huellaFinanciera(), antes);
  assert.equal((await fila('select count(*)::int n from luna_privada.vinculos_caja_28')).n, 0);
}, { etiqueta: 'integracion_financiera' });
} finally {
  await b.cerrar();
}

// ── Evidencia ─────────────────────────────────────────────────────────────
const ok = resultados.filter((r) => r.ok).length;
const grupos = {};
for (const r of resultados) { const g = (grupos[r.grupo] ??= { total: 0, aprobadas: 0 }); g.total++; if (r.ok) g.aprobadas++; }
cuenta.suspensiones = resultados.filter((r) => r.grupo === 'A' && r.ok).length;
const base = { etapa: '2.8.2.1', generado: new Date().toISOString(), motor: 'PostgreSQL 17 embebido (aislado) + proveedor falso',
  envios_reales: 0, llamadas_ia: 0, datos_personales: 'ninguno (teléfonos 555 y usuarios inventados)' };
const sub = (g) => resultados.filter((r) => g.includes(r.grupo));
const escribir = (nombre, g, extra = {}) => writeFileSync(`docs/evidencias/luna2821/${nombre}.json`, JSON.stringify({
  ...base, grupos: g, total: sub(g).length, aprobadas: sub(g).filter((r) => r.ok).length, ...extra, resultados: sub(g) }, null, 1) + '\n');
mkdirSync('docs/evidencias/luna2821', { recursive: true });
escribir('pruebas-suspension-aprobaciones', ['A']);
escribir('pruebas-consentimiento', ['B']);
escribir('pruebas-canales', ['C']);
escribir('pruebas-concurrencia', ['D'], { conteo_categorias: cuenta,
  nota: 'Barreras controladas: transacciones abiertas en conexiones separadas y ganchos trasReservar/trasPreparar del lote.' });
escribir('pruebas-permisos', ['E']);
escribir('pruebas-cantidades', ['F']);
escribir('pruebas-financieras', ['G']);
writeFileSync('docs/evidencias/luna2821/pruebas-integracion-2821.json', JSON.stringify({ ...base, total: resultados.length, aprobadas: ok,
  grupos, conteo_categorias: cuenta, duracion_s: Math.round((Date.now() - inicio) / 1000) }, null, 1) + '\n');
console.log(`\n${ok}/${resultados.length} aprobadas`, JSON.stringify(grupos), JSON.stringify(cuenta));
if (ok !== resultados.length) process.exitCode = 1;
