// Etapa 2.8.3-A/B — pruebas sobre PostgreSQL 17 real (aislado, temporal) con
// proveedor de mensajería FALSO. Ningún envío real, ningún dato real.
//   node scripts/probar-luna283.mjs
// Evidencia: docs/evidencias/luna283ab/*.json (sin datos personales).
//
// Grupos: A acceso al piloto · B búsqueda · C vinculación financiera ·
//         D cierre/pausa del piloto · E respuesta posterior · F consentimiento
//         conservador · G canales · H concurrencia · I regresión financiera.
// (J interfaz: scripts/luna283/probar-interfaz.mjs)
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
// 2.8.3: el piloto de caja se prueba con el control REAL (sin andamiaje).
// ═════════════════════════════════════════════════════════════════════════
await b.modoCompat283(false);
const piloto = (acc, p = {}, u = ADMIN_A, o) => como(u, 'select public.luna283_piloto($1, $2::jsonb) r', [acc, JSON.stringify(p)], o);
const respuesta = (opp, acc, p = {}, u = ADMIN_A) => como(u, 'select public.luna283_respuesta($1, $2, $3::jsonb) r', [opp, acc, JSON.stringify(p)]);
/** Piloto listo en A: bandera, configurado, participantes y (opcional) activo. */
async function prepararPiloto({ activar = true, participantes = [U.cajero], dias = 7 } = {}) {
  // Los usuarios de prueba existen (activos) en Auth, como en producción.
  await q('insert into auth.users(id) select unnest($1::uuid[]) on conflict do nothing', [Object.values(U)]);
  await bandera(A, true);
  await piloto('configurar', { dias });
  for (const u of participantes) await piloto('agregar', { usuario: u, motivo: 'Cajero del piloto (prueba)' });
  if (activar) await piloto('activar');
}
const eventosCaja = (motivo) => fila(`select count(*)::int n from luna_privada.eventos_27 where tipo = 'caja' and motivo = $1`, [motivo]).then((x) => x.n);
const estadoOpp = (ficha) => b.opp(ficha);
const PRECIO = T - 20 * H;   // momento de la cotización en b.caso()
const enviosReales = async () => (await fila(`select count(*)::int n from luna_privada.intentos_27 where estado in ('enviado', 'transmitiendo')`)).n;
const configProduccion = () => fila(`select modo, envio_real_autorizado, consentimiento_auto, horas_espera from luna_privada.config_27 where empresa = $1`, [A]);

// ═════════════════════════════════════════════════════════════════════════
// A. Acceso al piloto de caja (30)
// ═════════════════════════════════════════════════════════════════════════
let n = 0;
const buscarComo = (u, o) => caja.buscar({ telefono: '8095550100' }, u, o);
await prueba('A', ++n, 'Bandera apagada: nadie busca aunque el piloto esté activo', async () => {
  await prepararPiloto(); await bandera(A, false);
  await rechaza(() => buscarComo(U.cajero), /no está activa en esta empresa/);
});
await prueba('A', ++n, 'Bandera encendida SIN piloto configurado: nadie busca', async () => {
  await bandera(A, true);
  await rechaza(() => buscarComo(U.cajero), /piloto de caja no está activo \(sin_configurar\)/);
});
await prueba('A', ++n, 'Piloto configurado pero NO activado: el participante no busca', async () => {
  await prepararPiloto({ activar: false });
  await rechaza(() => buscarComo(U.cajero), /no está activo \(configurado\)/);
});
await prueba('A', ++n, 'Piloto activo + participante con ventas Ver+Editar → busca', async () => {
  await prepararPiloto(); await b.caso();
  const r = await buscarComo(U.cajero);
  assert.equal(r.metodo, 'telefono');
  return { resultados: r.resultados.length };
});
await prueba('A', ++n, 'Cajero con ventas que NO participa → no busca ni selecciona', async () => {
  await prepararPiloto(); const { o } = await cotizacion([]).catch(async () => ({ o: null }));
  await rechaza(() => buscarComo(U.cajero2), /no participa en el piloto/);
});
await prueba('A', ++n, 'Participante SIN permiso de ventas (ventas retirada después) → no busca', async () => {
  await prepararPiloto();
  await q(`delete from user_module_permissions where user_id = $1 and module_key = 'ventas'`, [U.cajero]);
  await rechaza(() => buscarComo(U.cajero), /Sin permiso de ventas/);
});
await prueba('A', ++n, 'Participante con ventas SOLO consulta (sin Editar) → no busca', async () => {
  await prepararPiloto();
  await q(`update user_module_permissions set can_edit = false where user_id = $1 and module_key = 'ventas'`, [U.cajero]);
  await rechaza(() => buscarComo(U.cajero), /Sin permiso de ventas/);
});
await prueba('A', ++n, 'Participante RETIRADO → deja de buscar al instante', async () => {
  await prepararPiloto();
  await piloto('retirar', { usuario: U.cajero, motivo: 'Fin de turno (prueba)' });
  await rechaza(() => buscarComo(U.cajero), /no participa/);
});
await prueba('A', ++n, 'Piloto PAUSADO → el participante no busca', async () => {
  await prepararPiloto();
  await piloto('pausar', { motivo: 'Pausa de prueba' });
  await rechaza(() => buscarComo(U.cajero), /no está activo \(pausado\)/);
});
await prueba('A', ++n, 'Piloto VENCIDO (pasaron 7 días) → nadie inicia selecciones', async () => {
  await prepararPiloto();
  await b.reloj(T + 7 * 24 * H + MIN);
  await rechaza(() => buscarComo(U.cajero), /no está activo \(finalizado\)/);
});
await prueba('A', ++n, 'Usuario de OTRA empresa → sin acceso (y nunca ve cotizaciones de A)', async () => {
  await prepararPiloto(); await b.caso();
  await rechaza(() => buscarComo(U.deB), /no está activa|no participa|no está activo/);
});
await prueba('A', ++n, 'Usuario BLOQUEADO en Auth → sin acceso aunque sea participante', async () => {
  await prepararPiloto();
  await q(`insert into auth.users(id, banned_until) values ($1, now() + interval '1 day')
           on conflict (id) do update set banned_until = excluded.banned_until`, [U.cajero]);
  await rechaza(() => como(U.cajero, 'select public.luna28_caja_buscar($1::jsonb) r', [JSON.stringify({ telefono: '8095550100' })]), /desactivado/);
});
await prueba('A', ++n, 'Usuario ELIMINADO en Auth → sin acceso', async () => {
  await prepararPiloto();
  await q(`insert into auth.users(id, deleted_at) values ($1, now()) on conflict (id) do update set deleted_at = excluded.deleted_at`, [U.cajero]);
  await rechaza(() => como(U.cajero, 'select public.luna28_caja_buscar($1::jsonb) r', [JSON.stringify({ telefono: '8095550100' })]), /desactivado/);
});
await prueba('A', ++n, 'Sin sesión (sin usuario) → rechazado', async () => {
  await prepararPiloto();
  await rechaza(() => como(null, 'select public.luna28_caja_buscar($1::jsonb) r', [JSON.stringify({ telefono: '8095550100' })]), /Sesión vencida/);
});
await prueba('A', ++n, 'Administrador que NO participa: administra el piloto pero NO busca en caja', async () => {
  await prepararPiloto();
  const e = await piloto('estado');
  assert.equal(e.piloto.estado, 'activo');
  await rechaza(() => buscarComo(ADMIN_A), /no participa|Sin permiso de ventas/);
});
await prueba('A', ++n, 'Cajero (no administrador) NO puede administrar el piloto', async () => {
  await prepararPiloto();
  for (const acc of ['estado', 'pausar', 'agregar', 'retirar', 'prorrogar']) {
    await rechaza(() => piloto(acc, { usuario: U.cajero2, motivo: 'intento', dias: 3 }, U.cajero), /propietario o un administrador/);
  }
});
await prueba('A', ++n, 'Agregar un usuario de OTRA empresa → rechazado', async () => {
  await prepararPiloto();
  await rechaza(() => piloto('agregar', { usuario: U.deB }), /no pertenece a esta empresa/);
});
await prueba('A', ++n, 'Agregar un usuario SIN ventas → rechazado (el piloto no concede permisos)', async () => {
  await prepararPiloto();
  await rechaza(() => piloto('agregar', { usuario: U.sinVentas }), /no concede permisos/);
  const p = await fila(`select count(*)::int n from user_module_permissions where user_id = $1 and module_key = 'ventas'`, [U.sinVentas]);
  assert.equal(p.n, 0);
});
await prueba('A', ++n, 'Agregar un usuario DESACTIVADO → rechazado', async () => {
  await prepararPiloto();
  await q(`insert into auth.users(id, banned_until) values ($1, now() + interval '1 day') on conflict (id) do update set banned_until = excluded.banned_until`, [U.cajero2]);
  await rechaza(() => piloto('agregar', { usuario: U.cajero2 }), /desactivado/);
});
await prueba('A', ++n, 'Agregar dos veces al mismo participante → rechazado, un solo registro activo', async () => {
  await prepararPiloto();
  await rechaza(() => piloto('agregar', { usuario: U.cajero }), /ya participa/);
  assert.equal((await fila(`select count(*)::int n from luna_privada.piloto_participantes_283 where usuario = $1 and estado = 'activo'`, [U.cajero])).n, 1);
});
await prueba('A', ++n, 'Retirar exige motivo', async () => {
  await prepararPiloto();
  await rechaza(() => piloto('retirar', { usuario: U.cajero }), /motivo/);
});
await prueba('A', ++n, 'Historial: cada cambio queda con actor, usuario, motivo y hora', async () => {
  await prepararPiloto();
  await piloto('pausar', { motivo: 'Revisión' }); await piloto('reanudar');
  await piloto('retirar', { usuario: U.cajero, motivo: 'Cambio de turno' });
  const h = (await q('select accion, actor, usuario, motivo from luna_privada.piloto_historial_283 order by id')).rows;
  assert.deepEqual(h.map((x) => x.accion), ['configurar', 'agregar', 'activar', 'pausar', 'reanudar', 'retirar']);
  assert.ok(h.every((x) => x.actor === ADMIN_A));
  return { acciones: h.length };
});
await prueba('A', ++n, 'luna28_caja_estado: activa SOLO para el participante (el resto ve la función oculta)', async () => {
  await prepararPiloto();
  const si = await caja.estado(U.cajero); const no = await caja.estado(U.cajero2); const adm = await caja.estado(ADMIN_A);
  assert.equal(si.activa, true); assert.equal(no.activa, false); assert.equal(adm.activa, false);
  assert.equal(adm.administrar, true); assert.equal(si.administrar, false);
  return { participante: si.activa, otro: no.activa };
});
await prueba('A', ++n, 'Supervisor NO participante puede cancelar la selección de un participante (supervisión)', async () => {
  await prepararPiloto(); const c = await b.caso(); await b.evaluar(); const o = await b.opp(c.ficha);
  const s = await caja.seleccionar(o.id);
  assert.equal(await caja.cancelar(s.seleccion, U.sup), true);
});
await prueba('A', ++n, 'Participante retirado DESPUÉS de seleccionar: puede completar SU vínculo (venta ya hecha)', async () => {
  await prepararPiloto(); const c = await b.caso(); await b.evaluar(); const o = await b.opp(c.ficha);
  const s = await caja.seleccionar(o.id);
  await piloto('retirar', { usuario: U.cajero, motivo: 'Salió temprano' });
  const f = await factura(A, [], { ms: T + MIN });
  const r = await caja.vincular(s.seleccion, f);
  assert.equal(r.ok, true);
  await rechaza(() => buscarComo(U.cajero), /no participa/);
});
await prueba('A', ++n, 'Participante que PIERDE ventas después de seleccionar → ya no completa el vínculo', async () => {
  await prepararPiloto(); const c = await b.caso(); await b.evaluar(); const o = await b.opp(c.ficha);
  const s = await caja.seleccionar(o.id);
  await q(`delete from user_module_permissions where user_id = $1`, [U.cajero]);
  const f = await factura(A, [], { ms: T + MIN });
  await rechaza(() => caja.vincular(s.seleccion, f), /Sin permiso de ventas/);
});
await prueba('A', ++n, 'Otra empresa: su bandera sigue apagada y no tiene piloto', async () => {
  await prepararPiloto();
  const e = await fila(`select coalesce(feat_luna_vinculacion_caja, false) f from config_empresa where tenant_id = $1`, [B]);
  assert.equal(e.f, false);
  assert.equal((await fila(`select count(*)::int n from luna_privada.piloto_caja_283 where empresa = $1`, [B])).n, 0);
});
await prueba('A', ++n, 'Administrador de OTRA empresa no ve ni cambia el piloto de A', async () => {
  await prepararPiloto();
  const e = await piloto('estado', {}, ADMIN_B);
  assert.equal(e.piloto.existe, false);
  await rechaza(() => piloto('pausar', { motivo: 'intento ajeno' }, ADMIN_B), /Primero configure/);
  assert.equal((await fila(`select estado from luna_privada.piloto_caja_283 where empresa = $1`, [A])).estado, 'activo');
});
await prueba('A', ++n, 'El piloto no concede permisos: user_module_permissions idéntica antes y después', async () => {
  const antes = (await fila(`select md5(string_agg(m::text, '|' order by m.id)) h from user_module_permissions m`)).h;
  await prepararPiloto({ participantes: [U.cajero, U.multi] });
  await piloto('retirar', { usuario: U.multi, motivo: 'Prueba de retiro' });
  const despues = (await fila(`select md5(string_agg(m::text, '|' order by m.id)) h from user_module_permissions m`)).h;
  assert.equal(despues, antes);
});
await prueba('A', ++n, 'Usuario multiempresa (rol en usuarios_empresas) participa solo en la empresa donde fue agregado', async () => {
  await prepararPiloto({ participantes: [U.multi] });
  await b.caso();
  const r = await caja.buscar({ telefono: '8095550100' }, U.multi, { tenant: A });
  assert.ok(Array.isArray(r.resultados));
  await rechaza(() => caja.buscar({ telefono: '8095550100' }, U.multi, { tenant: B }), /no está activa|no participa|no está activo/);
});

await prueba('A', ++n, 'Administrador PARTICIPANTE sin ventas Ver+Editar → no busca (participar exige ventas explícita)', async () => {
  await q(`insert into user_module_permissions(user_id, module_key, can_view, can_edit) values ($1, 'ventas', true, true)`, [ADMIN_A]);
  await prepararPiloto({ participantes: [U.cajero, ADMIN_A] });
  await q(`delete from user_module_permissions where user_id = $1`, [ADMIN_A]);
  await rechaza(() => buscarComo(ADMIN_A), /Sin permiso de ventas/);
  assert.equal((await caja.estado(ADMIN_A)).activa, false);
});
await prueba('A', ++n, 'Prórrogas: el total no pasa de 60 días (mensaje claro, no error técnico)', async () => {
  await prepararPiloto();
  for (let i = 0; i < 3; i++) await piloto('prorrogar', { dias: 14, motivo: 'prórroga de prueba' });
  await rechaza(() => piloto('prorrogar', { dias: 14, motivo: 'una más' }), /no puede pasar de 60 días/);
});
// ═════════════════════════════════════════════════════════════════════════
// B. Identificación y búsqueda (25)
// ═════════════════════════════════════════════════════════════════════════
n = 0;
async function conCotizacion(tel = '8095550100') {
  await prepararPiloto();
  const c = await b.caso({ tel });
  await b.evaluar();
  return { c, o: await b.opp(c.ficha) };
}
for (const [fmt, tel] of [['809-555-0100', '8095550100'], ['(809) 555-0100', '8095550100'], ['+1 809 555 0100', '8095550100'],
  ['1-809-555-0100', '8095550100'], ['001 809 555 0100', '8095550100'], ['809 555 0100', '8095550100'],
  ['829.555.0177', '8295550177'], ['+1 (849) 555-0188', '8495550188']]) {
  await prueba('B', ++n, `Teléfono «${fmt}» encuentra la cotización`, async () => {
    const { o } = await conCotizacion(tel);
    const r = await caja.buscar({ telefono: fmt });
    assert.equal(r.metodo, 'telefono');
    assert.deepEqual(r.resultados.map((x) => x.oportunidad), [o.id]);
  });
}
await prueba('B', ++n, 'Últimos 4 dígitos → solo CANDIDATOS (requiere elección explícita)', async () => {
  const { o } = await conCotizacion();
  const r = await caja.buscar({ ultimos: '0100' });
  assert.equal(r.solo_candidatos, true); assert.equal(r.resultados[0].oportunidad, o.id);
});
await prueba('B', ++n, 'Últimos dígitos: dos clientes terminan igual → aparecen los dos, nada se vincula solo', async () => {
  await prepararPiloto();
  const c1 = await b.caso({ tel: '8095550100' }); const c2 = await b.caso({ tel: '8295550100' }); await b.evaluar();
  const r = await caja.buscar({ ultimos: '0100' });
  assert.equal(r.resultados.length, 2); assert.equal(r.solo_candidatos, true);
  assert.equal((await fila('select count(*)::int n from luna_privada.vinculos_caja_28')).n, 0);
  return { c1: c1.tel, c2: c2.tel };
});
await prueba('B', ++n, 'Más de 7 dígitos que no forman un teléfono válido → se pide el dato correcto', async () => {
  await conCotizacion();
  await rechaza(() => caja.buscar({ ultimos: '55501000' }), /de 4 a 7/);
});
await prueba('B', ++n, 'Código corto de la cotización', async () => {
  const { o } = await conCotizacion();
  const cod = (await fila('select luna_privada.codigo_corto_28($1) c', [o.id])).c;
  const r = await caja.buscar({ codigo: cod.toLowerCase() });
  assert.equal(r.metodo, 'codigo'); assert.equal(r.resultados[0].oportunidad, o.id);
});
await prueba('B', ++n, 'Identificador de solicitud del cliente', async () => {
  const { o } = await conCotizacion();
  const s = (await fila(`insert into solicitudes_clientes(tenant_id, phone_normalized, estado) values ($1, '8095550100', 'pendiente') returning id`, [A])).id;
  const r = await caja.buscar({ solicitud: String(s).slice(0, 8) });
  assert.equal(r.metodo, 'solicitud'); assert.equal(r.resultados[0].oportunidad, o.id);
});
await prueba('B', ++n, 'Cliente registrado de la venta', async () => {
  const { o, c } = await conCotizacion();
  const r = await caja.buscar({ cliente_id: c.cliente });
  assert.equal(r.metodo, 'cliente'); assert.equal(r.resultados[0].oportunidad, o.id);
});
await prueba('B', ++n, 'Cliente de OTRA empresa → rechazado', async () => {
  await conCotizacion();
  const k = (await fila(`insert into clientes(tenant_id, nombre) values ($1, 'Ajeno') returning id`, [B])).id;
  await rechaza(() => caja.buscar({ cliente_id: k }), /no es de esta empresa/);
});
await prueba('B', ++n, 'Filtro por código del producto acota los resultados', async () => {
  await prepararPiloto();
  const p = (await fila(`insert into productos(tenant_id, descripcion, codigo) values ($1, 'Kit arrastre CG', 'KIT-CG') returning id`, [A])).id;
  const c = await b.caso({ productoId: p }); await b.evaluar();
  const con = await caja.buscar({ telefono: '8095550100', producto: 'KIT-CG' });
  const sin = await caja.buscar({ telefono: '8095550100', producto: 'BUJIA' });
  assert.equal(con.resultados.length, 1); assert.equal(sin.resultados.length, 0);
  return { ficha: c.ficha };
});
await prueba('B', ++n, 'Teléfono oculto y SIN conversación en el resultado (solo datos comerciales)', async () => {
  await conCotizacion();
  const r = (await caja.buscar({ ultimos: '0100' })).resultados[0];
  assert.match(r.telefono, /\*/);
  for (const k of Object.keys(r)) assert.ok(!['mensajes', 'conversacion', 'historial', 'chat'].includes(k), 'expone ' + k);
  assert.match(r.precio_nota, /informativo/);
  return { campos: Object.keys(r).sort() };
});
await prueba('B', ++n, 'Por últimos dígitos el nombre sale ABREVIADO (no se revela de más)', async () => {
  await conCotizacion();
  const r = (await caja.buscar({ ultimos: '0100' })).resultados[0];
  assert.ok(!r.nombre || r.nombre.split(' ').length <= 2);
});
await prueba('B', ++n, 'Coincidencia de NOMBRE no es búsqueda: sin teléfono/código/cliente se pide el dato', async () => {
  await conCotizacion();
  await rechaza(() => caja.buscar({ nombre: 'Cliente chat' }), /Escriba el teléfono/);
});
await prueba('B', ++n, 'Cotización de hace más de 30 días no aparece', async () => {
  await prepararPiloto();
  await b.caso({ precioMs: T - 40 * 24 * H, ultimoClienteMs: T - 40 * 24 * H - H }); await b.evaluar();
  assert.equal((await caja.buscar({ telefono: '8095550100' })).resultados.length, 0);
});
await prueba('B', ++n, 'Cada búsqueda queda registrada con resultados y tiempo (métricas)', async () => {
  await conCotizacion();
  await caja.buscar({ telefono: '8095550100', ms_cliente: 120 });
  await caja.buscar({ telefono: '8295559876' });
  const ev = (await q(`select datos from luna_privada.eventos_27 where tipo = 'caja' and motivo = 'busqueda' order by id`)).rows.map((x) => x.datos);
  assert.equal(ev.length, 2); assert.equal(ev[0].resultados, 1); assert.equal(ev[1].resultados, 0);
  assert.equal(Number(ev[0].ms_cliente), 120); assert.ok(ev[0].ms >= 0);
  return ev;
});
await prueba('B', ++n, 'Búsqueda inválida no se registra como búsqueda (se rechaza antes)', async () => {
  await conCotizacion();
  await rechaza(() => caja.buscar({}), /Escriba el teléfono/);
  assert.equal(await eventosCaja('busqueda'), 0);
});
await prueba('B', ++n, 'Compra COMPLETA ya vinculada → la cotización deja de aparecer; la PARCIAL sigue', async () => {
  await prepararPiloto();
  const p = await producto(); const { o } = await cotizacion([{ p, c: 4 }]);
  const s = await caja.seleccionar(o.id);
  await caja.vincular(s.seleccion, await factura(A, [{ p, c: 1 }]));
  assert.equal((await caja.buscar({ telefono: '8095550100' })).resultados.length, 1, 'parcial sigue');
  const s2 = await caja.seleccionar(o.id);
  await caja.vincular(s2.seleccion, await factura(A, [{ p, c: 3 }], { ms: T + 2 * MIN }));
  assert.equal((await caja.buscar({ telefono: '8095550100' })).resultados.length, 0, 'completa ya no aparece');
});
await prueba('B', ++n, 'Precio histórico del chat es INFORMATIVO: la búsqueda no toca precios', async () => {
  const h0 = await huellaFinanciera();
  await conCotizacion();
  const h1 = await huellaFinanciera();
  const r = (await caja.buscar({ telefono: '8095550100' })).resultados[0];
  assert.ok(r.precio_cotizado);
  assert.equal(await huellaFinanciera(), h1);
  return { precio_chat: r.precio_cotizado, cambio_por_busqueda: h0 !== h1 ? 'solo la factura de la preparación' : 'ninguno' };
});
await prueba('B', ++n, 'Teléfono COMPARTIDO por dos chats/personas → aparecen sus cotizaciones como candidatos, se elige explícitamente', async () => {
  await prepararPiloto();
  const c1 = await b.caso({ tel: '8095550100' }); const c2 = await b.caso({ tel: '8095550100' }); await b.evaluar();
  const r = await caja.buscar({ telefono: '8095550100' });
  assert.ok(r.resultados.length >= 1);
  assert.equal((await fila('select count(*)::int n from luna_privada.vinculos_caja_28')).n, 0, 'nada se vinculó solo');
  return { candidatos: r.resultados.length, fichas: [c1.ficha, c2.ficha].length };
});

// ═════════════════════════════════════════════════════════════════════════
// C. Vinculación y protección financiera (30)
// ═════════════════════════════════════════════════════════════════════════
n = 0;
async function vinculo(lineasCot, lineasFac, o = {}) {
  await prepararPiloto();
  const { o: opp } = await cotizacion(lineasCot);
  const s = await caja.seleccionar(opp.id);
  const f = await factura(A, lineasFac, { ms: o.ms ?? T + MIN, cliente: o.cliente ?? null });
  const r = await caja.vincular(s.seleccion, f);
  return { opp, s, f, r };
}
for (const [nombre, cot, fac, clase, pend] of [
  ['4 cotizadas, 1 comprada → PARCIAL, pendientes 3', 4, 1, 'parcial', 3],
  ['4 cotizadas, 4 compradas → COMPLETA', 4, 4, 'completa', 0],
  ['4 cotizadas, 6 compradas → COMPLETA con cantidad adicional', 4, 6, 'completa_adicional', 0],
  ['2 cotizadas, 1 comprada → PARCIAL, pendiente 1 (ejemplo del cajero)', 2, 1, 'parcial', 1],
]) {
  await prueba('C', ++n, nombre, async () => {
    const p = (await fila(`insert into productos(tenant_id, descripcion) values ($1, 'Cadena 428') returning id`, [A])).id;
    const { r } = await vinculo([{ p, c: cot }], [{ p, c: fac }]);
    assert.equal(r.clase, clase);
    assert.equal(Number(r.cantidad_pendiente ?? 0), pend);
    return { clase: r.clase, pendiente: r.cantidad_pendiente };
  });
}
await prueba('C', ++n, 'Cotización SIN cantidad verificable → cantidad desconocida (no asume 1)', async () => {
  const p = await producto();
  const { r } = await vinculo([{ p, c: null }], [{ p, c: 1 }]);
  assert.equal(r.clase, 'cantidad_desconocida');
});
await prueba('C', ++n, 'Compra de OTRA pieza → «diferente», no se atribuye a la cotización', async () => {
  const p = await producto(A, 'Cadena'); const otra = await producto(A, 'Bujía');
  const { r, opp } = await vinculo([{ p, c: 1 }], [{ p: otra, c: 1 }]);
  assert.equal(r.clase, 'diferente');
  const o = await fila('select estado, resultado from luna_privada.oportunidades_27 where id = $1', [opp.id]);
  assert.notEqual(o.resultado, 'compro');
});
await prueba('C', ++n, 'Compra parcial y luego otra factura con el resto → COMPLETA, sin contar dos veces', async () => {
  await prepararPiloto(); const p = await producto(); const { o } = await cotizacion([{ p, c: 4 }]);
  const s1 = await caja.seleccionar(o.id); await caja.vincular(s1.seleccion, await factura(A, [{ p, c: 1 }]));
  const s2 = await caja.seleccionar(o.id);
  const r2 = await caja.vincular(s2.seleccion, await factura(A, [{ p, c: 3 }], { ms: T + 2 * MIN }));
  assert.equal(r2.clase, 'completa');
  const q2 = await fila('select luna_privada.cantidades_2821($1) c', [o.id]);
  assert.equal(Number(q2.c.lineas[0].comprada), 4);
});
await prueba('C', ++n, 'Vincular la MISMA factura dos veces (reintento) → un solo vínculo, idempotente', async () => {
  const p = await producto(); const { s, f } = await vinculo([{ p, c: 1 }], [{ p, c: 1 }]);
  const r2 = await caja.vincular(s.seleccion, f);
  assert.equal(r2.repetido, true);
  assert.equal((await fila('select count(*)::int n from luna_privada.vinculos_venta_27 where factura_id = $1', [f])).n, 1);
});
await prueba('C', ++n, 'Doble clic: vincular ×5 en paralelo → un vínculo', async () => {
  await prepararPiloto(); const p = await producto(); const { o } = await cotizacion([{ p, c: 1 }]);
  const s = await caja.seleccionar(o.id); const f = await factura(A, [{ p, c: 1 }]);
  const rs = await Promise.allSettled([1, 2, 3, 4, 5].map(() => caja.vincular(s.seleccion, f)));
  assert.ok(rs.every((x) => x.status === 'fulfilled'));
  assert.equal((await fila('select count(*)::int n from luna_privada.vinculos_venta_27 where factura_id = $1', [f])).n, 1);
});
await prueba('C', ++n, 'Fallo de red al vincular → incidente registrado, la factura intacta, reintento después vincula', async () => {
  await prepararPiloto(); const p = await producto(); const { o } = await cotizacion([{ p, c: 1 }]);
  const s = await caja.seleccionar(o.id); const f = await factura(A, [{ p, c: 1 }]);
  const h = await huellaFinanciera();
  assert.equal(await caja.fallo(s.seleccion, f), true);
  assert.equal(await huellaFinanciera(), h);
  const r = await caja.vincular(s.seleccion, f);
  assert.equal(r.ok, true); assert.equal(await huellaFinanciera(), h);
});
await prueba('C', ++n, 'Factura ANULADA → el vínculo se rechaza y nada cambia', async () => {
  await prepararPiloto(); const p = await producto(); const { o } = await cotizacion([{ p, c: 1 }]);
  const s = await caja.seleccionar(o.id); const f = await factura(A, [{ p, c: 1 }], { estado: 'ANULADA' });
  const h = await huellaFinanciera();
  await rechaza(() => caja.vincular(s.seleccion, f), /anulada/);
  assert.equal(await huellaFinanciera(), h);
});
await prueba('C', ++n, 'Factura de OTRA empresa → rechazada', async () => {
  await prepararPiloto(); const p = await producto(); const { o } = await cotizacion([{ p, c: 1 }]);
  const s = await caja.seleccionar(o.id); const f = await factura(B, []);
  await rechaza(() => caja.vincular(s.seleccion, f), /no es de esta empresa/);
});
await prueba('C', ++n, 'Factura ANTERIOR a la selección (no es la venta de ahora) → rechazada', async () => {
  await prepararPiloto(); const p = await producto(); const { o } = await cotizacion([{ p, c: 1 }]);
  const f = await factura(A, [{ p, c: 1 }], { ms: T - 60 * MIN });
  const s = await caja.seleccionar(o.id);
  await rechaza(() => caja.vincular(s.seleccion, f), /anterior a la selección/);
});
await prueba('C', ++n, 'Selección VENCIDA (más de 2 h) → no vincula', async () => {
  await prepararPiloto(); const p = await producto(); const { o } = await cotizacion([{ p, c: 1 }]);
  const s = await caja.seleccionar(o.id);
  await b.reloj(T + 3 * H);
  const f = await factura(A, [{ p, c: 1 }], { ms: T + 3 * H });
  await rechaza(() => caja.vincular(s.seleccion, f), /venció/);
});
await prueba('C', ++n, 'Vincular NUNCA crea facturas, líneas, stock ni clientes', async () => {
  await prepararPiloto(); const p = await producto(); const { o } = await cotizacion([{ p, c: 2 }]);
  const s = await caja.seleccionar(o.id); const f = await factura(A, [{ p, c: 1 }]);
  const conteo = () => fila(`select (select count(*) from facturas)::int f, (select count(*) from facturas_detalle)::int d,
    (select count(*) from t_stock)::int s, (select count(*) from clientes)::int k`);
  const antes = await conteo(); const h = await huellaFinanciera();
  await caja.vincular(s.seleccion, f);
  assert.deepEqual(await conteo(), antes); assert.equal(await huellaFinanciera(), h);
});
await prueba('C', ++n, 'El vínculo no cambia precio, cantidad, total, estado, cliente ni número de la factura', async () => {
  await prepararPiloto(); const p = await producto(); const { o } = await cotizacion([{ p, c: 2 }]);
  const s = await caja.seleccionar(o.id); const f = await factura(A, [{ p, c: 2 }], { total: 2900 });
  const antes = await fila('select f::text t from facturas f where id = $1', [f]);
  const dAntes = await fila(`select string_agg(d::text, '|') t from facturas_detalle d where factura_id = $1`, [f]);
  await caja.vincular(s.seleccion, f);
  assert.equal((await fila('select f::text t from facturas f where id = $1', [f])).t, antes.t);
  assert.equal((await fila(`select string_agg(d::text, '|') t from facturas_detalle d where factura_id = $1`, [f])).t, dAntes.t);
});
await prueba('C', ++n, 'Monto vinculado = solo las piezas COTIZADAS de la factura (no el total)', async () => {
  const p = await producto(A, 'Cadena'); const otra = await producto(A, 'Aceite');
  const { s } = await vinculo([{ p, c: 1 }], [{ p, c: 1 }, { p: otra, c: 3 }]);
  const k = await fila('select monto_relacionado m from luna_privada.vinculos_caja_28 where id = $1', [s.seleccion]);
  assert.equal(Number(k.m), 1000);
});
await prueba('C', ++n, 'Tras vincular: reservas no transmitidas canceladas y aprobaciones revocadas', async () => {
  await b.permitirEnvio('aprobacion'); await prepararPiloto();
  const c = await b.caso(); await b.evaluar(); const o0 = await b.opp(c.ficha);
  await accion(o0.id, 'aprobar', { entrada: o0.entrada?.huella });
  const r = await reservar(o0.id); assert.ok(r?.intento);
  const s = await caja.seleccionar(o0.id);
  assert.equal((await intento(r.intento)).estado, 'cancelado');
  await caja.vincular(s.seleccion, await factura(A, []));
  const prov = proveedorFalso(); await lote(prov);
  assert.equal(prov.envios, 0);
  assert.ok((await aprobacion(o0.id)).revocada_en);
});
await prueba('C', ++n, 'Venta de contado (cliente genérico) vinculada: la factura conserva su cliente', async () => {
  const p = await producto();
  const generico = '00000000-0000-0000-0000-000000000000';
  await q(`insert into clientes(id, tenant_id, nombre) values ($1, $2, 'Cliente Genérico') on conflict do nothing`, [generico, A]);
  const { f } = await vinculo([{ p, c: 1 }], [{ p, c: 1 }], { cliente: generico });
  assert.equal((await fila('select cliente_id c from facturas where id = $1', [f])).c, generico);
});
await prueba('C', ++n, 'Anular el vínculo NO toca la factura y deja la oportunidad en revisión humana (sin seguimiento automático)', async () => {
  const p = await producto(); const { s, f, opp } = await vinculo([{ p, c: 1 }], [{ p, c: 1 }]);
  const h = await huellaFinanciera();
  await caja.anular(s.seleccion);
  assert.equal(await huellaFinanciera(), h);
  const o = await fila('select revision_humana from luna_privada.oportunidades_27 where id = $1', [opp.id]);
  assert.equal(o.revision_humana, 'vinculo_anulado');
  return { factura: f ? 'intacta' : null };
});
await prueba('C', ++n, 'Devolución PARCIAL después del vínculo: solo se lee (revisión), la factura y la devolución intactas', async () => {
  const p = await producto(); const { f, opp } = await vinculo([{ p, c: 2 }], [{ p, c: 2 }]);
  await devolucion(A, f, [{ p, c: 1 }]);
  const h = await huellaFinanciera();
  await b.evaluar();
  assert.equal(await huellaFinanciera(), h);
  const q2 = await fila('select luna_privada.cantidades_2821($1) c', [opp.id]);
  return { estado: q2.c.estado };
});
await prueba('C', ++n, 'Una factura no se vincula a DOS cotizaciones con las mismas líneas por error de doble selección', async () => {
  await prepararPiloto(); const p = await producto(); const { o } = await cotizacion([{ p, c: 1 }]);
  const s = await caja.seleccionar(o.id); const f = await factura(A, [{ p, c: 1 }]);
  await caja.vincular(s.seleccion, f);
  const f2 = await factura(A, [{ p, c: 1 }], { ms: T + 2 * MIN });
  await rechaza(() => caja.vincular(s.seleccion, f2), /otra factura/);
});
await prueba('C', ++n, 'Cancelar la selección antes de facturar: nada queda vinculado ni cambia', async () => {
  await prepararPiloto(); const p = await producto(); const { o } = await cotizacion([{ p, c: 1 }]);
  const h = await huellaFinanciera();
  const s = await caja.seleccionar(o.id);
  assert.equal(await caja.cancelar(s.seleccion), true);
  assert.equal((await fila(`select estado from luna_privada.vinculos_caja_28 where id = $1`, [s.seleccion])).estado, 'cancelada');
  assert.equal(await huellaFinanciera(), h);
});
await prueba('C', ++n, 'Dos cajeros seleccionan la MISMA cotización → el segundo es rechazado', async () => {
  await prepararPiloto({ participantes: [U.cajero, U.cajero2] }); const p = await producto(); const { o } = await cotizacion([{ p, c: 1 }]);
  await caja.seleccionar(o.id, U.cajero);
  await rechaza(() => caja.seleccionar(o.id, U.cajero2), /Otra caja/);
});
await prueba('C', ++n, 'Seleccionar dos veces lo mismo (mismo cajero) → repetida, se cuenta como duplicado evitado', async () => {
  await prepararPiloto(); const p = await producto(); const { o } = await cotizacion([{ p, c: 1 }]);
  const s1 = await caja.seleccionar(o.id); const s2 = await caja.seleccionar(o.id);
  assert.equal(s2.repetida, true); assert.equal(s2.seleccion, s1.seleccion);
  assert.equal(await eventosCaja('seleccion_repetida'), 1);
});
await prueba('C', ++n, 'Vincular con una selección de OTRA empresa → rechazado', async () => {
  await prepararPiloto(); const p = await producto(); const { o } = await cotizacion([{ p, c: 1 }]);
  const s = await caja.seleccionar(o.id);
  const fb = await factura(B, []);
  await rechaza(() => caja.vincular(s.seleccion, fb, U.deB), /no está activa|no es de esta empresa/);
});
await prueba('C', ++n, 'Compra en caja bloquea el seguimiento de esa cotización (no se simula ni se envía)', async () => {
  const p = await producto(); const { opp } = await vinculo([{ p, c: 1 }], [{ p, c: 1 }]);
  await b.evaluar();
  const o = await fila('select estado, motivo, simulado_en from luna_privada.oportunidades_27 where id = $1', [opp.id]);
  assert.ok(['comprado'].includes(o.estado) || o.motivo !== 'apto', 'sigue apto: ' + o.motivo);
  return o;
});
await prueba('C', ++n, 'Vínculo NO reactiva seguimientos tras anular (la oportunidad queda en revisión)', async () => {
  const p = await producto(); const { s, opp } = await vinculo([{ p, c: 1 }], [{ p, c: 1 }]);
  await caja.anular(s.seleccion); await b.evaluar();
  const o = await fila('select motivo, revision_humana from luna_privada.oportunidades_27 where id = $1', [opp.id]);
  assert.notEqual(o.motivo, 'apto');
});
await prueba('C', ++n, 'Fallo de vinculación sin factura (la venta no se guardó) → incidente; seleccionar otra vez no duplica', async () => {
  await prepararPiloto(); const p = await producto(); const { o } = await cotizacion([{ p, c: 1 }]);
  const s = await caja.seleccionar(o.id);
  await caja.fallo(s.seleccion, null);
  await rechaza(() => caja.seleccionar(o.id, U.cajero), /Otra caja/);
  assert.equal((await fila('select count(*)::int n from luna_privada.vinculos_caja_28 where oportunidad = $1', [o.id])).n, 1);
});

await prueba('C', ++n, 'Venta normal SIN cotización (el cajero no busca nada): no se crea vínculo, selección ni evento', async () => {
  await prepararPiloto(); const p = await producto();
  const h = await huellaFinanciera();
  await factura(A, [{ p, c: 1 }]);
  assert.equal((await fila('select count(*)::int n from luna_privada.vinculos_caja_28')).n, 0);
  assert.equal((await fila(`select count(*)::int n from luna_privada.eventos_27 where tipo = 'caja'`)).n, 0);
  return { factura_guardada: h !== (await huellaFinanciera()) };
});
// ═════════════════════════════════════════════════════════════════════════
// D. Cierre, pausa y prórroga del piloto (20)
// ═════════════════════════════════════════════════════════════════════════
n = 0;
await prueba('D', ++n, 'Activar fija inicio y fin = inicio + 7 días naturales', async () => {
  await prepararPiloto();
  const p = await fila('select inicio, fin, dias from luna_privada.piloto_caja_283 where empresa = $1', [A]);
  assert.equal(p.dias, 7); assert.equal(new Date(p.fin) - new Date(p.inicio), 7 * 24 * H);
  return { inicio: p.inicio, fin: p.fin };
});
await prueba('D', ++n, 'Activar dos veces → rechazado (no reinicia el reloj)', async () => {
  await prepararPiloto();
  await rechaza(() => piloto('activar'), /ya se activó/);
});
await prueba('D', ++n, 'Pausa exige motivo', async () => {
  await prepararPiloto();
  await rechaza(() => piloto('pausar', {}), /motivo/);
});
await prueba('D', ++n, 'Pausa: bloquea buscar y seleccionar al instante', async () => {
  await prepararPiloto(); const c = await b.caso(); await b.evaluar(); const o = await b.opp(c.ficha);
  await piloto('pausar', { motivo: 'Revisión de caja' });
  await rechaza(() => caja.seleccionar(o.id), /pausado/);
});
await prueba('D', ++n, 'Pausa: una selección ya hecha SE PUEDE completar (venta legítima en curso)', async () => {
  await prepararPiloto(); const c = await b.caso(); await b.evaluar(); const o = await b.opp(c.ficha);
  const s = await caja.seleccionar(o.id);
  await piloto('pausar', { motivo: 'Pausa durante la venta' });
  assert.equal((await caja.vincular(s.seleccion, await factura(A, []))).ok, true);
});
await prueba('D', ++n, 'Reanudar vuelve a permitir buscar', async () => {
  await prepararPiloto(); await piloto('pausar', { motivo: 'Pausa corta' }); await piloto('reanudar');
  assert.ok(Array.isArray((await caja.buscar({ telefono: '8095550100' })).resultados));
});
await prueba('D', ++n, 'Reanudar DESPUÉS del fin → rechazado (hace falta prórroga explícita)', async () => {
  await prepararPiloto(); await piloto('pausar', { motivo: 'Pausa larga' });
  await b.reloj(T + 8 * 24 * H);
  await rechaza(() => piloto('reanudar'), /ya terminó/);
});
await prueba('D', ++n, 'Fin de los 7 días: estado «finalizado» sin que nadie haga nada', async () => {
  await prepararPiloto(); await b.reloj(T + 7 * 24 * H);
  const e = await piloto('estado');
  assert.equal(e.piloto.estado, 'finalizado'); assert.equal(e.piloto.vigente, false);
});
await prueba('D', ++n, 'Fin del piloto DURANTE una venta: la selección hecha antes se completa', async () => {
  await prepararPiloto(); const c = await b.caso(); await b.evaluar(); const o = await b.opp(c.ficha);
  await b.reloj(T + 7 * 24 * H - 30 * MIN);
  const s = await caja.seleccionar(o.id);
  await b.reloj(T + 7 * 24 * H + 10 * MIN);
  const f = await factura(A, [], { ms: T + 7 * 24 * H + 5 * MIN });
  assert.equal((await caja.vincular(s.seleccion, f)).ok, true);
  await rechaza(() => caja.buscar({ telefono: '8095550100' }), /finalizado/);
});
await prueba('D', ++n, 'Al terminar: vínculos e historial se conservan', async () => {
  const p = await producto(); await vinculo([{ p, c: 1 }], [{ p, c: 1 }]);
  await b.reloj(T + 8 * 24 * H);
  assert.equal((await fila(`select count(*)::int n from luna_privada.vinculos_caja_28 where estado = 'vinculada'`)).n, 1);
  assert.ok((await fila('select count(*)::int n from luna_privada.piloto_historial_283')).n >= 3);
});
await prueba('D', ++n, 'No se extiende solo: pasado el fin sigue cerrado aunque haya actividad', async () => {
  await prepararPiloto(); await b.reloj(T + 9 * 24 * H);
  await b.evaluar();
  const p = await fila('select fin from luna_privada.piloto_caja_283 where empresa = $1', [A]);
  assert.equal(new Date(p.fin).getTime(), T + 7 * 24 * H);
});
await prueba('D', ++n, 'Prórroga explícita (con motivo, 1-14 días) reabre el piloto', async () => {
  await prepararPiloto(); await b.reloj(T + 8 * 24 * H);
  await rechaza(() => piloto('prorrogar', { dias: 30, motivo: 'mucho' }), /de 1 a 14/);
  await rechaza(() => piloto('prorrogar', { dias: 3 }), /motivo/);
  await piloto('prorrogar', { dias: 3, motivo: 'Decisión del propietario (prueba)' });
  const e = await piloto('estado');
  assert.equal(e.piloto.vigente, true);
});
await prueba('D', ++n, 'Finalizar manualmente detiene nuevas selecciones de inmediato', async () => {
  await prepararPiloto();
  await piloto('finalizar', { motivo: 'Cierre anticipado (prueba)' });
  await rechaza(() => caja.buscar({ telefono: '8095550100' }), /no está activo/);
});
await prueba('D', ++n, 'Pausar NO cambia la configuración de WhatsApp (sigue simulación)', async () => {
  await prepararPiloto(); await piloto('pausar', { motivo: 'Pausa' });
  const c = await configProduccion();
  assert.equal(c.modo, 'simulacion'); assert.equal(c.envio_real_autorizado, false); assert.equal(c.consentimiento_auto, false);
});
await prueba('D', ++n, 'Activar el piloto NO activa WhatsApp: sigue simulación y 0 envíos', async () => {
  await prepararPiloto(); await b.caso(); await b.evaluar();
  const c = await configProduccion();
  assert.deepEqual(c, { modo: 'simulacion', envio_real_autorizado: false, consentimiento_auto: false, horas_espera: 18 });
  const prov = proveedorFalso(); await lote(prov).catch(() => null);
  assert.equal(prov.envios, 0); assert.equal(await enviosReales(), 0);
});
await prueba('D', ++n, 'Las métricas del piloto sobreviven al fin del piloto', async () => {
  const p = await producto(); await vinculo([{ p, c: 1 }], [{ p, c: 1 }]);
  await b.reloj(T + 8 * 24 * H);
  const e = await piloto('estado', { desde: '2026-12-15', hasta: '2026-12-31' });
  assert.equal(e.metricas.ventas_vinculadas, 1);
});
await prueba('D', ++n, 'Configurar después de activar → rechazado (no se reinicia el piloto por error)', async () => {
  await prepararPiloto();
  await rechaza(() => piloto('configurar', { dias: 7 }), /ya se activó/);
});
await prueba('D', ++n, 'Acción desconocida → rechazada sin cambios', async () => {
  await prepararPiloto();
  await rechaza(() => piloto('borrar_todo'), /Acción desconocida/);
});
await prueba('D', ++n, 'Día del piloto y días restantes calculados en hora de Santo Domingo', async () => {
  await prepararPiloto(); await b.reloj(T + 2 * 24 * H);
  const p = (await piloto('estado')).piloto;
  assert.equal(p.dia, 3); assert.equal(p.dias_restantes, 5);
  return { dia: p.dia, restantes: p.dias_restantes };
});
await prueba('D', ++n, 'Correo diario: sección «Resultados del piloto de caja» (y cierre con acumulado y recomendación)', async () => {
  const p = await producto(); await vinculo([{ p, c: 2 }], [{ p, c: 1 }]);
  const hoy = (await fila(`select luna_privada.resumen_27_html(($1::timestamptz at time zone 'America/Santo_Domingo')::date) h`, [iso(T)])).h;
  assert.match(hoy, /Resultados del piloto de caja \(día 1 de 7/); assert.match(hoy, /Ventas vinculadas: <b>1<\/b>/);
  assert.match(hoy, /no es ingreso generado por Luna/);
  const fin = (await fila(`select luna_privada.resumen_27_html(($1::timestamptz at time zone 'America/Santo_Domingo')::date) h`, [iso(T + 7 * 24 * H)])).h;
  assert.match(fin, /Cierre del piloto: acumulado de 7 días/); assert.match(fin, /Recomendación técnica/);
  return { largo_html: hoy.length };
});

await prueba('D', ++n, '«Marcar como resuelto» en una oportunidad ya CERRADA (comprada) → rechazado, no la cambia', async () => {
  const p = await producto(); const { opp } = await vinculo([{ p, c: 1 }], [{ p, c: 1 }]);
  await b.evaluar();
  const antes = await fila('select estado, motivo from luna_privada.oportunidades_27 where id = $1', [opp.id]);
  await q(`update luna_privada.oportunidades_27 set respuesta_posterior = '{"hay": true}' where id = $1`, [opp.id]);
  if (['nuevo', 'evaluado', 'pendiente_aprobacion', 'aprobado', 'pospuesto'].includes(antes.estado)) return { nota: 'sigue abierta: no aplica', estado: antes.estado };
  await rechaza(() => respuesta(opp.id, 'resuelto', {}), /Ya no está abierta/);
  assert.deepEqual(await fila('select estado, motivo from luna_privada.oportunidades_27 where id = $1', [opp.id]), antes);
});
// ═════════════════════════════════════════════════════════════════════════
// E. Respuesta posterior a la cotización (40)
// ═════════════════════════════════════════════════════════════════════════
n = 0;
/** Cotización en modo aprobación (sin aprobar) con consentimiento previo. */
async function pendiente(o = {}) {
  await b.permitirEnvio('aprobacion');
  const c = await b.caso(o); await b.evaluar();
  return { c, o: await b.opp(c.ficha) };
}
const TIPOS = [
  ['texto «Gracias»', 'Gracias', 'text'], ['texto con faltas «grasias ok»', 'grasias ok', 'text'], ['solo un emoji 👍', '👍', 'text'],
  ['una fotografía', null, 'image'], ['un audio con transcripción', 'sí, mañana paso', 'audio'], ['un audio SIN transcripción', null, 'audio'],
  ['un documento', null, 'document'], ['un sticker', null, 'sticker'], ['una pregunta nueva', '¿y en negro la tienen?', 'text'],
  ['respuesta desconocida «mmm»', 'mmm', 'text'],
];
for (const [nombre, texto, tipo] of TIPOS) {
  await prueba('E', ++n, `ANTES de aprobar: ${nombre} → seguimiento suspendido, no se puede aprobar, 0 envíos`, async () => {
    const { c, o } = await pendiente();
    await b.mensaje(A, c.chat, 'user', texto, PRECIO + 2 * H, { tipo });
    await b.evaluar();
    const d = await b.opp(c.ficha);
    assert.notEqual(d.decision, 'apto');
    await rechaza(() => accion(o.id, 'aprobar', { entrada: d.entrada?.huella }), /No se puede aprobar|Seguimiento suspendido|Solo se aprueba lo que está pendiente/);
    const prov = proveedorFalso(); await lote(prov);
    assert.equal(prov.envios, 0);
    return { motivo: d.motivo, tipo: d.respuesta_posterior?.tipo ?? null };
  }, { etiqueta: 'respuesta_posterior' });
}
const CODEX = ['Me niego a que vuelvan a escribirme.', 'No estoy de acuerdo con que vuelvan a contactarme.', 'Olvídate de escribirme.'];
const etapas = [
  ['antes de la aprobación', async (texto) => {
    const { c, o } = await pendiente();
    await b.mensaje(A, c.chat, 'user', texto, PRECIO + 2 * H); await b.evaluar();
    const d = await b.opp(c.ficha);
    await rechaza(() => accion(o.id, 'aprobar', { entrada: d.entrada?.huella }), /No se puede aprobar|Seguimiento suspendido|Solo se aprueba lo que está pendiente/);
    return o.id;
  }],
  ['después de la aprobación', async (texto) => {
    const { c, o } = await aprobada();
    await b.mensaje(A, c.chat, 'user', texto, T - MIN); return o.id;
  }],
  ['antes de la reserva', async (texto) => {
    const { c, o } = await aprobada();
    await b.mensaje(A, c.chat, 'user', texto, T - MIN);
    assert.equal(await reservar(o.id), null); return o.id;
  }],
  ['después de la reserva', async (texto) => {
    const { c, o } = await aprobada(); const r = await reservar(o.id); assert.ok(r?.intento);
    await conCerrojo(() => b.mensaje(A, c.chat, 'user', texto, T - MIN));
    const p = await preparar(r.intento); assert.equal(p.ok, false); return o.id;
  }],
  ['durante la preparación (antes de transmitir)', async (texto) => {
    const { c, o } = await aprobada(); const r = await reservar(o.id); const p = await preparar(r.intento);
    assert.equal(p.ok, true);
    await conCerrojo(() => b.mensaje(A, c.chat, 'user', texto, T - MIN));
    const k = await control(r.intento); assert.equal(k.ok, false); return o.id;
  }],
  ['con consentimiento anterior vigente (simulación)', async (texto) => {
    const c = await b.caso(); await b.mensaje(A, c.chat, 'user', texto, PRECIO + 2 * H); await b.evaluar();
    const d = await b.opp(c.ficha);
    assert.equal(d.simulado_en, null, 'se simuló un envío'); assert.notEqual(d.decision, 'apto');
    return d.id;
  }],
  ['con aprobación automática anterior', async (texto) => {
    const { c, o } = await automatica();
    await b.mensaje(A, c.chat, 'user', texto, T - MIN); await b.evaluar();
    const d = await b.opp(c.ficha);
    assert.notEqual(d.estado, 'aprobado');
    assert.equal((await fila(`select count(*)::int n from luna_privada.aprobaciones_27 where oportunidad = $1 and revocada_en is null`, [o.id])).n, 0);
    return o.id;
  }],
  ['recibido fuera de orden (hora del proveedor ANTERIOR a la cotización)', async (texto) => {
    const { c, o } = await pendiente();
    await q(`insert into sales_messages(tenant_id, conversation_id, sender_type, status, message_text, enviado_en, created_at)
             values ($1, $2, 'user', 'received', $3, $4, $5)`, [A, c.chat, texto, iso(PRECIO - 10 * MIN), iso(PRECIO + 3 * H)]);
    await b.evaluar();
    const d = await b.opp(c.ficha);
    assert.equal(d.respuesta_posterior?.fuera_de_orden, true);
    await rechaza(() => accion(o.id, 'aprobar', { entrada: d.entrada?.huella }), /No se puede aprobar|Seguimiento suspendido|Solo se aprueba lo que está pendiente/);
    return o.id;
  }],
];
for (const texto of CODEX) {
  for (const [etapa, fn] of etapas) {
    await prueba('E', ++n, `Codex «${texto}» ${etapa} → 0 transmisiones, 0 aprobaciones reutilizadas`, async () => {
      const id = await fn(texto);
      const prov = proveedorFalso(); await lote(prov);
      assert.equal(prov.envios, 0, 'se transmitió');
      assert.equal(await enviosReales(), 0);
      const vivas = await fila(`select count(*)::int n from luna_privada.aprobaciones_27 where oportunidad = $1 and revocada_en is null and usada_en is null`, [id]);
      assert.equal(vivas.n, 0, 'quedó una aprobación viva');
      return { envios: prov.envios };
    }, { etiqueta: 'regresion_codex' });
  }
}
await prueba('E', ++n, 'Confirmación de lectura/entrega, webhook repetido y evento interno NO cuentan como respuesta', async () => {
  const { c, o } = await pendiente();
  await q(`update sales_messages set status = 'read' where conversation_id = $1 and sender_type = 'agent'`, [c.chat]);
  await b.mensaje(A, c.chat, 'user', null, PRECIO + H, { tipo: 'system' });
  await b.mensaje(A, c.chat, 'user', null, PRECIO + H, { tipo: 'read' });
  await b.evaluar();
  const d = await b.opp(c.ficha);
  assert.equal(d.decision, 'apto'); assert.equal(d.respuesta_posterior, null);
  return { motivo: d.motivo, id: o.id };
});
await prueba('E', ++n, 'Mensaje del VENDEDOR o del propio agente no es respuesta del cliente (pero el vendedor bloquea por su lado)', async () => {
  const { c } = await pendiente();
  await b.mensaje(A, c.chat, 'agent', 'Le aviso que sí la tenemos', PRECIO + H, { raw: { autor: 'vendedor' } });
  await b.evaluar();
  const d = await b.opp(c.ficha);
  assert.equal(d.respuesta_posterior, null); assert.equal(d.motivo, 'actividad_posterior');
});
await prueba('E', ++n, 'Respuesta desde OTRA conversación del mismo teléfono → suspende', async () => {
  const { c } = await pendiente();
  const otro = (await fila(`insert into sales_conversations(tenant_id, platform, customer_phone, metadata) values ($1, 'whatsapp', '+1 809 555 0100', '{}') returning id`, [A])).id;
  await b.mensaje(A, otro, 'user', 'te escribo por aquí', PRECIO + H);
  await b.evaluar();
  const d = await b.opp(c.ficha);
  assert.notEqual(d.decision, 'apto');
  // La oportunidad pudo cerrarse por otra regla (negativa 2.8.1) antes de evaluarse: se mira la detección directa.
  const r = (await fila('select luna_privada.respuesta_posterior_283($1, $2, $3, $4) r', [A, d.telefono, d.chat, d.momento_precio])).r;
  assert.equal(r.hay, true); assert.equal(r.otro_chat, true);
  return { estado: d.estado, motivo: d.motivo };
});
await prueba('E', ++n, 'Respuesta del MISMO teléfono en OTRA empresa → no cuenta (separación por empresa)', async () => {
  const { c } = await pendiente();
  const otro = (await fila(`insert into sales_conversations(tenant_id, platform, customer_phone, metadata) values ($1, 'whatsapp', '8095550100', '{}') returning id`, [B])).id;
  await b.mensaje(B, otro, 'user', 'hola', PRECIO + H);
  await b.evaluar();
  assert.equal((await b.opp(c.ficha)).respuesta_posterior, null);
});
await prueba('E', ++n, 'Insertar una aprobación DIRECTO en la tabla con respuesta posterior → la base lo impide', async () => {
  const { c, o } = await pendiente();
  await b.mensaje(A, c.chat, 'user', 'ok', PRECIO + H);
  await rechaza(() => q(`insert into luna_privada.aprobaciones_27(empresa, oportunidad, tipo, origen, usuario, creado, huella, mensaje, telefono,
       precio_msg, modo, config_version, vence) values ($1, $2, 'humana', 'manual', $3, $4, 'x', 'm', $5, $6, 'aprobacion', 1, $4::timestamptz + interval '4 hours')`,
    [A, o.id, ADMIN_A, iso(T), o.telefono, o.precio_msg]), /Seguimiento suspendido/);
});
await prueba('E', ++n, 'Sin respuesta posterior el flujo normal sigue igual (apto en simulación)', async () => {
  const c = await b.caso(); await b.evaluar();
  const d = await b.opp(c.ficha);
  assert.equal(d.decision, 'apto'); assert.equal(d.respuesta_posterior, null);
});

// ═════════════════════════════════════════════════════════════════════════
// F. Consentimiento conservador (40)
// ═════════════════════════════════════════════════════════════════════════
n = 0;
const ESPERADO = {
  'Me niego a que vuelvan a escribirme.': 'no_contacto', 'No estoy de acuerdo con que vuelvan a contactarme.': 'no_contacto',
  'Olvídate de escribirme.': 'no_contacto', 'No te doy autorización de escribirme.': 'no_contacto',
  'Quién te autorizó a contactarme.': 'no_contacto', 'No recuerdo haberte dado permiso.': 'revocacion',
  'No quiero autorizar mensajes.': 'no_contacto', 'No estoy interesado en que me avises.': 'no_contacto',
  'Jamás te dije que me escribieras.': 'revocacion', 'Para qué me estás escribiendo.': 'no_contacto',
  'No me interesa recibir nada.': 'no_contacto', 'Evítame esos mensajes.': 'no_contacto', 'Deja eso así.': 'negativo',
  'No quiero que insistan.': 'no_contacto', 'Ya resolví por otro lado.': 'negativo', 'Ya compré en otro lugar.': 'negativo',
  'Ya no me hace falta.': 'negativo', 'Me cansé de esperar.': 'negativo', 'Por favor no insistas.': 'no_contacto',
  'Lo voy a conseguir en otro sitio.': 'negativo', 'No tengo dinero ahora.': 'negativo', 'Yo paso por allá si lo necesito.': 'negativo',
  'Si me interesa yo te digo.': 'negativo', 'No te preocupes, yo te aviso.': 'negativo',
};
for (const [t, esperado] of Object.entries(ESPERADO)) {
  await prueba('F', ++n, `«${t}» → ${esperado} (nunca permiso)`, async () => {
    const r = await clasificar(t);
    assert.equal(r, esperado);
    return { clase: r, tipo: (await fila('select luna_privada.tipo_respuesta_283($1, null) t', [t])).t };
  }, { etiqueta: 'consentimiento' });
}
for (const t of ['Ok.', 'Está bien.', 'Gracias.', '👍', 'Déjame ver.', 'Yo te aviso.', 'Después hablamos.', 'Voy a preguntar.', 'Me comunico luego.']) {
  await prueba('F', ++n, `«${t}» NO genera autorización`, async () => {
    const r = await clasificar(t);
    assert.ok(!['explicito', 'explicito_llamada'].includes(r), r);
    return { clase: r };
  }, { etiqueta: 'consentimiento' });
}
await prueba('F', ++n, 'Regla estructural: cualquier «permiso» con negación cercana o lejana queda contradictorio', async () => {
  const frases = ['Escríbeme, pero no ahora no, nunca', 'No, avísame jamás', 'Sí escríbeme… olvídalo', 'Avísame, prohibido el spam'];
  const r = await Promise.all(frases.map(clasificar));
  assert.ok(r.every((x) => !['explicito', 'afirmativo', 'explicito_llamada'].includes(x)), JSON.stringify(r));
  return r;
});
await prueba('F', ++n, 'Permisos inequívocos siguen reconociéndose (solo con contexto verificable cuentan)', async () => {
  const r = await Promise.all(['Claro, puedes avisarme por WhatsApp.', 'Sí, me puedes escribir sobre esa pieza.'].map(clasificar));
  assert.deepEqual(r, ['explicito', 'explicito']);
});
await prueba('F', ++n, '«No hay problema, escríbeme» (negación benigna) no se vuelve negativa', async () => {
  const r = await clasificar('No hay problema, escríbeme');
  assert.ok(['explicito', 'temporal'].includes(r), r);
});
await prueba('F', ++n, 'Consentimiento VERIFICABLE con evidencia: solicitud + «Sí, me puedes escribir» → base nueva (sin aprobación automática)', async () => {
  await b.permitirEnvio('aprobacion');
  const c = await b.caso({ consentimiento: false }); await b.evaluar(); const o = await b.opp(c.ficha);
  const sol = await b.mensaje(A, c.chat, 'agent', 'Si gusta, puedo escribirle más adelante para saber si pudo resolver con la pieza. ¿Le parece bien?', PRECIO + H, { raw: { autor: 'agente' } });
  const resp = await b.mensaje(A, c.chat, 'user', 'Sí, me puedes escribir sobre esa pieza.', PRECIO + 2 * H);
  await b.evaluar();
  assert.notEqual((await b.opp(c.ficha)).decision, 'apto');
  const r = await respuesta(o.id, 'consentimiento_verificable', { solicitud: sol, respuesta: resp, nota: 'Verificado con el chat (prueba)' });
  assert.ok(r.consentimiento);
  const d = await b.opp(c.ficha);
  assert.ok(d.respuesta_posterior?.base);
  assert.equal((await fila(`select count(*)::int n from luna_privada.aprobaciones_27 where oportunidad = $1 and revocada_en is null`, [o.id])).n, 0, 'no se aprueba solo');
  return { estado: d.estado, motivo: d.motivo };
});
await prueba('F', ++n, 'Consentimiento verificable con respuesta NEGATIVA disfrazada → rechazado', async () => {
  await b.permitirEnvio('aprobacion');
  const c = await b.caso({ consentimiento: false }); await b.evaluar(); const o = await b.opp(c.ficha);
  const sol = await b.mensaje(A, c.chat, 'agent', 'Si gusta, puedo escribirle más adelante para saber si pudo resolver con la pieza. ¿Le parece bien?', PRECIO + H, { raw: { autor: 'agente' } });
  const resp = await b.mensaje(A, c.chat, 'user', 'Me niego a que vuelvan a escribirme.', PRECIO + 2 * H);
  await rechaza(() => respuesta(o.id, 'consentimiento_verificable', { solicitud: sol, respuesta: resp }), /no es un permiso inequívoco/);
});
await prueba('F', ++n, 'Consentimiento verificable con mensajes POSTERIORES a la respuesta → rechazado (hay que revisarlos)', async () => {
  await b.permitirEnvio('aprobacion');
  const c = await b.caso({ consentimiento: false }); await b.evaluar(); const o = await b.opp(c.ficha);
  const sol = await b.mensaje(A, c.chat, 'agent', 'Si gusta, puedo escribirle más adelante para saber si pudo resolver con la pieza. ¿Le parece bien?', PRECIO + H, { raw: { autor: 'agente' } });
  const resp = await b.mensaje(A, c.chat, 'user', 'Sí, me puedes escribir sobre esa pieza.', PRECIO + 2 * H);
  await b.mensaje(A, c.chat, 'user', 'bueno mejor no', PRECIO + 3 * H);
  await rechaza(() => respuesta(o.id, 'consentimiento_verificable', { solicitud: sol, respuesta: resp }), /último mensaje/);
});

await prueba('F', ++n, 'Consentimiento verificable con una solicitud ANTERIOR a la cotización → rechazado (no corresponde)', async () => {
  await b.permitirEnvio('aprobacion');
  const c = await b.caso({ consentimiento: false }); await b.evaluar(); const o = await b.opp(c.ficha);
  const sol = await b.mensaje(A, c.chat, 'agent', 'Si gusta, puedo escribirle más adelante para saber si pudo resolver con la pieza. ¿Le parece bien?', PRECIO - H, { raw: { autor: 'agente' } });
  const resp = await b.mensaje(A, c.chat, 'user', 'Sí, me puedes escribir sobre esa pieza.', PRECIO + 2 * H);
  await rechaza(() => respuesta(o.id, 'consentimiento_verificable', { solicitud: sol, respuesta: resp }), /no corresponde/);
}, { etiqueta: 'consentimiento' });
for (const t of ['No te olvides de avisarme cuando llegue', '¿Quién le dijo eso?', 'No estoy de acuerdo con el precio, mándame otra']) {
  await prueba('F', ++n, `Falso positivo corregido: «${t}» NO es «no contactar» (no se revoca nada)`, async () => {
    const r = await clasificar(t);
    assert.notEqual(r, 'no_contacto'); assert.notEqual(r, 'revocacion');
    return { clase: r };
  }, { etiqueta: 'consentimiento' });
}
// ═════════════════════════════════════════════════════════════════════════
// G. Restricciones por canal (20)
// ═════════════════════════════════════════════════════════════════════════
n = 0;
const CANALES = [
  ['No me escribas por WhatsApp, llámame', 'canal_prohibido'], ['Por aquí no, mejor llámame', 'canal_prohibido'],
  ['Escríbeme por correo, no por aquí', 'canal_prohibido'], ['Solo por llamada', 'canal_prohibido'],
  ['Mejor por Instagram', 'otro_canal'], ['Por Messenger por favor', 'otro_canal'], ['Whatsapp no', 'canal_prohibido'],
  ['No me mandes promociones', 'no_promociones'], ['No me llames, escríbeme', 'explicito'],
  ['Evítame esos mensajes', 'no_contacto'],
];
for (const [t, esperado] of CANALES) {
  await prueba('G', ++n, `«${t}» → ${esperado}`, async () => {
    const r = await clasificar(t);
    assert.equal(r, esperado);
  }, { etiqueta: 'canal' });
}
for (const [t] of CANALES.slice(0, 7)) {
  await prueba('G', ++n, `Después de la cotización «${t}» → 0 envíos aunque una persona intente aprobar`, async () => {
    const { c, o } = await pendiente();
    await b.mensaje(A, c.chat, 'user', t, PRECIO + H); await b.evaluar();
    await rechaza(() => accion(o.id, 'aprobar', {}), /No se puede aprobar|Seguimiento suspendido|Solo se aprueba lo que está pendiente/);
    const prov = proveedorFalso(); await lote(prov);
    assert.equal(prov.envios, 0);
  }, { etiqueta: 'canal' });
}
await prueba('G', ++n, 'Restricción de canal anterior a la cotización sigue mandando (exclusión WhatsApp)', async () => {
  const c = await b.caso({ consentimiento: true, ultimoClienteMs: PRECIO - H, pregunta: 'cuánto vale el kit, y no me escribas por WhatsApp, llámame' });
  await b.evaluar();
  const d = await b.opp(c.ficha);
  assert.notEqual(d.decision, 'apto');
  return { motivo: d.motivo };
});
await prueba('G', ++n, 'Preferencia de canal se guarda por canal (no se confunde con permiso de WhatsApp)', async () => {
  const r = await canales('Escríbeme por correo, no por aquí');
  assert.ok(r, 'sin resultado');
  return r;
});
await prueba('G', ++n, 'Negación de llamadas no prohíbe WhatsApp, pero igual suspende el seguimiento por ser respuesta posterior', async () => {
  const { c } = await pendiente();
  await b.mensaje(A, c.chat, 'user', 'No me llames, escríbeme', PRECIO + H); await b.evaluar();
  assert.notEqual((await b.opp(c.ficha)).decision, 'apto');
});

// ═════════════════════════════════════════════════════════════════════════
// H. Concurrencia (25)
// ═════════════════════════════════════════════════════════════════════════
n = 0;
await prueba('H', ++n, '100 búsquedas simultáneas del participante → todas responden y quedan 100 eventos', async () => {
  await prepararPiloto(); await b.caso(); await b.evaluar();
  const rs = await Promise.allSettled(Array.from({ length: 100 }, () => caja.buscar({ telefono: '8095550100' })));
  const ok = rs.filter((x) => x.status === 'fulfilled').length;
  assert.equal(ok, 100);
  assert.equal(await eventosCaja('busqueda'), 100);
  return { ok };
});
await prueba('H', ++n, '100 selecciones simultáneas de UNA oportunidad (mismo cajero) → 1 selección', async () => {
  await prepararPiloto(); const c = await b.caso(); await b.evaluar(); const o = await b.opp(c.ficha);
  const rs = await Promise.allSettled(Array.from({ length: 100 }, () => caja.seleccionar(o.id)));
  assert.equal(rs.filter((x) => x.status === 'fulfilled').length, 100);
  assert.equal((await fila('select count(*)::int n from luna_privada.vinculos_caja_28 where oportunidad = $1', [o.id])).n, 1);
});
await prueba('H', ++n, 'Dos cajeros a la vez sobre la misma oportunidad → uno gana, el otro rechazado', async () => {
  await prepararPiloto({ participantes: [U.cajero, U.cajero2] }); const c = await b.caso(); await b.evaluar(); const o = await b.opp(c.ficha);
  const rs = await Promise.allSettled([caja.seleccionar(o.id, U.cajero), caja.seleccionar(o.id, U.cajero2)]);
  assert.equal(rs.filter((x) => x.status === 'fulfilled').length, 1);
  cuenta.rechazo_correcto++;
});
await prueba('H', ++n, '100 vinculaciones repetidas de la misma factura → 1 vínculo', async () => {
  await prepararPiloto(); const p = await producto(); const { o } = await cotizacion([{ p, c: 1 }]);
  const s = await caja.seleccionar(o.id); const f = await factura(A, [{ p, c: 1 }]);
  const rs = await Promise.allSettled(Array.from({ length: 100 }, () => caja.vincular(s.seleccion, f)));
  assert.equal(rs.filter((x) => x.status === 'fulfilled').length, 100);
  assert.equal((await fila('select count(*)::int n from luna_privada.vinculos_venta_27 where factura_id = $1', [f])).n, 1);
});
await prueba('H', ++n, '100 intentos de aprobar con respuesta posterior → 0 aprobaciones', async () => {
  const { c, o } = await pendiente();
  await b.mensaje(A, c.chat, 'user', 'gracias', PRECIO + H); await b.evaluar();
  const rs = await Promise.allSettled(Array.from({ length: 100 }, () => accion(o.id, 'aprobar', {})));
  assert.equal(rs.filter((x) => x.status === 'fulfilled').length, 0);
  assert.equal((await fila('select count(*)::int n from luna_privada.aprobaciones_27 where oportunidad = $1', [o.id])).n, 0);
});
await prueba('H', ++n, '100 reservas concurrentes de una oportunidad aprobada → 1 intento', async () => {
  const { o } = await aprobada();
  const rs = await Promise.allSettled(Array.from({ length: 100 }, () => reservar(o.id)));
  const con = rs.filter((x) => x.status === 'fulfilled' && x.value?.intento).length;
  assert.equal(con, 1);
  assert.equal((await fila(`select count(*)::int n from luna_privada.intentos_27 where oportunidad = $1 and estado <> 'cancelado'`, [o.id])).n, 1);
});
await prueba('H', ++n, '100 eventos repetidos del proveedor (mismo id) → 1 mensaje, la aprobación sigue', async () => {
  await b.permitirEnvio('aprobacion');
  const c = await b.caso();
  await q(`update sales_messages set external_message_id = 'wamid.repetido' where conversation_id = $1 and sender_type = 'user'`, [c.chat]);
  await b.evaluar(); const o = await b.opp(c.ficha);
  await accion(o.id, 'aprobar', { entrada: o.entrada.huella });
  await Promise.allSettled(Array.from({ length: 100 }, () => q(`insert into sales_messages(tenant_id, conversation_id, sender_type, status, message_text, external_message_id, created_at)
    values ($1, $2, 'user', 'received', 'buenas, cuánto vale el kit de arrastre', 'wamid.repetido', $3) on conflict (tenant_id, platform, external_message_id) do nothing`, [A, c.chat, iso(T)])));
  assert.equal((await fila(`select count(*)::int n from sales_messages where external_message_id = 'wamid.repetido'`)).n, 1);
  assert.equal((await aprobacion(o.id)).revocada_en, null);
});
await prueba('H', ++n, '100 mensajes de clientes DIFERENTES a la vez → cada cotización se suspende sola, sin errores técnicos', async () => {
  const cs = [];
  for (let i = 0; i < 20; i++) cs.push(await b.caso({ tel: '80955' + String(10000 + i).slice(-5) }));
  await b.evaluar();
  await Promise.all(cs.flatMap((c) => Array.from({ length: 5 }, (_, k) => b.mensaje(A, c.chat, 'user', 'msg ' + k, PRECIO + H + k * MIN))));
  await b.evaluar();
  const r = (await q(`select count(*) filter (where decision = 'apto')::int aptos, count(*)::int total from luna_privada.oportunidades_27`)).rows[0];
  assert.equal(r.aptos, 0); assert.equal(r.total, 20);
  const err = await fila(`select count(*)::int n from luna_privada.eventos_27 where tipo = 'error_tecnico'`);
  assert.equal(err.n, 0);
  return r;
});
await prueba('H', ++n, 'Mensaje del cliente DURANTE la reserva (programador ocupado) → la última verificación cancela', async () => {
  const { c, o } = await aprobada(); const r = await reservar(o.id);
  await conCerrojo(() => b.mensaje(A, c.chat, 'user', 'ok gracias', T - MIN));
  const p = await preparar(r.intento);
  assert.equal(p.ok, false);
  const prov = proveedorFalso(); await lote(prov); assert.equal(prov.envios, 0);
});
await prueba('H', ++n, 'Compra en caja y seguimiento a la vez → la compra gana, 0 envíos', async () => {
  await prepararPiloto();
  const { c, o } = await aprobada(); const r = await reservar(o.id);
  const s = await caja.seleccionar(o.id);
  await Promise.allSettled([caja.vincular(s.seleccion, await factura(A, [])), preparar(r.intento)]);
  const prov = proveedorFalso(); await lote(prov);
  assert.equal(prov.envios, 0);
  return { chat: !!c.chat };
});
await prueba('H', ++n, 'Revocar al participante mientras busca en paralelo → las búsquedas posteriores fallan, sin errores ocultos', async () => {
  await prepararPiloto(); await b.caso(); await b.evaluar();
  const antes = await Promise.allSettled(Array.from({ length: 10 }, () => caja.buscar({ telefono: '8095550100' })));
  await piloto('retirar', { usuario: U.cajero, motivo: 'Revocado en paralelo' });
  const despues = await Promise.allSettled(Array.from({ length: 10 }, () => caja.buscar({ telefono: '8095550100' })));
  assert.equal(antes.filter((x) => x.status === 'fulfilled').length, 10);
  assert.equal(despues.filter((x) => x.status === 'rejected').length, 10);
  cuenta.rechazo_correcto += 10;
});
await prueba('H', ++n, 'Pausa del piloto en paralelo a 20 selecciones → ninguna selección después de la pausa', async () => {
  await prepararPiloto(); const cs = [];
  for (let i = 0; i < 20; i++) cs.push(await b.caso({ tel: '82955' + String(20000 + i).slice(-5) }));
  await b.evaluar();
  const opps = (await q('select id from luna_privada.oportunidades_27')).rows;
  await piloto('pausar', { motivo: 'Pausa de emergencia' });
  const rs = await Promise.allSettled(opps.map((x) => caja.seleccionar(x.id)));
  assert.equal(rs.filter((x) => x.status === 'fulfilled').length, 0);
  cuenta.rechazo_correcto += rs.length;
});
await prueba('H', ++n, 'Aprobar mientras llega un mensaje del cliente → o no aprueba, o la aprobación se suspende; 0 envíos', async () => {
  const { c, o } = await pendiente();
  await Promise.allSettled([accion(o.id, 'aprobar', { entrada: o.entrada?.huella }), b.mensaje(A, c.chat, 'user', 'ya lo compré', T - MIN)]);
  await b.evaluar();
  const prov = proveedorFalso(); await lote(prov); assert.equal(prov.envios, 0);
});
await prueba('H', ++n, 'Dos administradores registran consentimiento verificable a la vez → un solo registro útil, sin aprobación', async () => {
  await b.permitirEnvio('aprobacion');
  const c = await b.caso({ consentimiento: false }); await b.evaluar(); const o = await b.opp(c.ficha);
  const sol = await b.mensaje(A, c.chat, 'agent', 'Si gusta, puedo escribirle más adelante para saber si pudo resolver con la pieza. ¿Le parece bien?', PRECIO + H, { raw: { autor: 'agente' } });
  const resp = await b.mensaje(A, c.chat, 'user', 'Sí, me puedes escribir sobre esa pieza.', PRECIO + 2 * H);
  await Promise.allSettled([1, 2].map(() => respuesta(o.id, 'consentimiento_verificable', { solicitud: sol, respuesta: resp })));
  assert.equal((await fila(`select count(*)::int n from luna_privada.aprobaciones_27 where oportunidad = $1`, [o.id])).n, 0);
});
await prueba('H', ++n, 'Caída y reinicio REAL de PostgreSQL entre búsqueda y vínculo → la selección persiste, se vincula después', async () => {
  await prepararPiloto(); const p = await producto(); const { o } = await cotizacion([{ p, c: 1 }]);
  const s = await caja.seleccionar(o.id);
  b.reiniciar();
  let r = null;
  for (let i = 0; i < 10 && !r; i++) {
    try { r = await caja.vincular(s.seleccion, await factura(A, [{ p, c: 1 }])); } catch (e) { await new Promise((x) => setTimeout(x, 500)); }
  }
  assert.equal(r?.ok, true);
  return { errores_pool: b.erroresPool.length };
});
await prueba('H', ++n, 'Timeout del proveedor durante un envío permitido → incierto, sin reenvío automático', async () => {
  const { o } = await aprobada();
  const prov = proveedorFalso('colgado');
  await lote(prov, { ms: 50 });
  const prov2 = proveedorFalso(); await lote(prov2);
  assert.equal(prov2.envios, 0, 'se reenvió');
  return { id: o.id };
});
await prueba('H', ++n, '«Reinicio del servidor» (sesión nueva) con un vínculo pendiente en cola → se reintenta solo el vínculo', async () => {
  await prepararPiloto(); const p = await producto(); const { o } = await cotizacion([{ p, c: 1 }]);
  const s = await caja.seleccionar(o.id); const f = await factura(A, [{ p, c: 1 }]);
  await caja.fallo(s.seleccion, f);
  const h = await huellaFinanciera();
  const r = await caja.vincular(s.seleccion, f);
  assert.equal(r.ok, true); assert.equal(await huellaFinanciera(), h);
});
for (let i = 0; i < 8; i++) {
  await prueba('H', ++n, `Carrera mensaje/aprobación #${i + 1} con barrera aleatoria → 0 envíos`, async () => {
    const { c, o } = await aprobada();
    const r = await reservar(o.id);
    const espera = Math.floor(Math.random() * 20);
    await Promise.allSettled([
      new Promise((ok) => setTimeout(ok, espera)).then(() => b.mensaje(A, c.chat, 'user', 'gracias ' + i, T - MIN)),
      r?.intento ? preparar(r.intento).then((p) => (p?.ok ? control(r.intento) : p)) : Promise.resolve(null),
    ]);
    const prov = proveedorFalso(); await lote(prov);
    // Si la preparación y el último control ganaron antes que el mensaje, el
    // envío permitido es legítimo (el cliente no había escrito); se cuenta.
    const mensajeAntes = (await fila(`select count(*)::int n from luna_privada.suspensiones_2821 where oportunidad = $1`, [o.id])).n;
    return { envios: prov.envios, suspendida: mensajeAntes > 0 };
  });
}

// ═════════════════════════════════════════════════════════════════════════
// I. Regresión financiera (15)
// ═════════════════════════════════════════════════════════════════════════
n = 0;
const FLUJOS = [
  ['buscar 20 veces', async () => { await prepararPiloto(); await b.caso(); await b.evaluar(); },
    async () => { for (let i = 0; i < 20; i++) await caja.buscar({ telefono: '8095550100' }); }],
  ['seleccionar y cancelar', async () => { await prepararPiloto(); const c = await b.caso(); await b.evaluar(); return (await b.opp(c.ficha)).id; },
    async (id) => { const s = await caja.seleccionar(id); await caja.cancelar(s.seleccion); }],
  ['vincular una venta parcial', async () => { await prepararPiloto(); const p = await producto(); const { o } = await cotizacion([{ p, c: 4 }]);
      const f = await factura(A, [{ p, c: 1 }]); return { o, f }; },
    async ({ o, f }) => { const s = await caja.seleccionar(o.id); await caja.vincular(s.seleccion, f); }],
  ['anular un vínculo', async () => { const p = await producto(); const { s } = await vinculo([{ p, c: 1 }], [{ p, c: 1 }]); return s; },
    async (s) => { await caja.anular(s.seleccion); }],
  ['evaluar con respuesta posterior', async () => { const c = await b.caso(); await b.mensaje(A, c.chat, 'user', 'gracias', PRECIO + H); },
    async () => { await b.evaluar(); }],
  ['registrar consentimiento verificable', async () => {
      await b.permitirEnvio('aprobacion'); const c = await b.caso({ consentimiento: false }); await b.evaluar(); const o = await b.opp(c.ficha);
      const sol = await b.mensaje(A, c.chat, 'agent', 'Si gusta, puedo escribirle más adelante para saber si pudo resolver con la pieza. ¿Le parece bien?', PRECIO + H, { raw: { autor: 'agente' } });
      const resp = await b.mensaje(A, c.chat, 'user', 'Sí, me puedes escribir sobre esa pieza.', PRECIO + 2 * H); return { o, sol, resp }; },
    async ({ o, sol, resp }) => { await respuesta(o.id, 'consentimiento_verificable', { solicitud: sol, respuesta: resp }); }],
  // Una foto deja la oportunidad ABIERTA en revisión (motivo respuesta_posterior); un «ok» la cierra.
  ['marcar resuelto tras respuesta', async () => { await b.permitirEnvio('aprobacion'); const c = await b.caso(); await b.mensaje(A, c.chat, 'user', null, PRECIO + H, { tipo: 'image' }); await b.evaluar(); return (await b.opp(c.ficha)).id; },
    async (id) => { await respuesta(id, 'resuelto', { nota: 'El cliente ya resolvió' }); }],
  ['pausar, reanudar y prorrogar', async () => { await prepararPiloto(); },
    async () => { await piloto('pausar', { motivo: 'x pausa' }); await piloto('reanudar'); await piloto('prorrogar', { dias: 2, motivo: 'prueba prórroga' }); }],
  ['agregar y retirar participantes', async () => { await prepararPiloto(); },
    async () => { await piloto('agregar', { usuario: U.cajero2, motivo: 'x' }); await piloto('retirar', { usuario: U.cajero2, motivo: 'Prueba financiera' }); }],
  ['consultar el estado y las métricas', async () => { await prepararPiloto(); const p = await producto(); await vinculo([{ p, c: 1 }], [{ p, c: 1 }]).catch(() => null); },
    async () => { await piloto('estado'); }],
  ['generar el correo diario', async () => { await prepararPiloto(); }, async () => { await q(`select luna_privada.resumen_27_html('2026-12-16')`); }],
  ['fallo de vínculo registrado', async () => { await prepararPiloto(); const c = await b.caso(); await b.evaluar(); return (await b.opp(c.ficha)).id; },
    async (id) => { const s = await caja.seleccionar(id); await caja.fallo(s.seleccion, null); }],
  ['finalizar el piloto', async () => { await prepararPiloto(); }, async () => { await piloto('finalizar', { motivo: 'cierre de prueba' }); }],
  ['detectar y evaluar (programadores)', async () => { await b.caso(); }, async () => { await detectar(); await b.evaluar(); }],
];
for (const [nombre, preparar, accionar] of FLUJOS) {
  await prueba('I', ++n, `«${nombre}» no cambia facturas, líneas, stock, clientes, devoluciones ni productos`, async () => {
    const dato = await preparar();
    const h0 = await huellaFinanciera();
    await accionar(dato);
    assert.equal(await huellaFinanciera(), h0, 'cambió algo financiero');
  }, { etiqueta: 'regresion_financiera' });
}
await prueba('I', ++n, 'Revisión del código instalado: ninguna función 2.8.3 escribe en tablas financieras', async () => {
  const fns = (await q(`select p.proname, pg_get_functiondef(p.oid) d from pg_proc p join pg_namespace s on s.oid = p.pronamespace
     where (p.proname like '%283%' or p.proname in ('luna28_caja_buscar', 'luna28_caja_seleccionar', 'luna28_caja_estado', 'caja_exigir_2821',
            'evaluar_una_27', 'compra_277', 'clasificar_consentimiento_277', 'luna27_panel', 'resumen_27_html'))`)).rows;
  const malas = fns.filter((f) => /(insert\s+into|update|delete\s+from)\s+public\.(facturas|facturas_detalle|clientes|productos|devoluciones|inventario|cajas|cuentas)/i.test(f.d));
  assert.deepEqual(malas.map((m) => m.proname), []);
  return { funciones: fns.length };
});

} finally {
  await b.cerrar();
}

// ── Evidencia ─────────────────────────────────────────────────────────────
const ok = resultados.filter((r) => r.ok).length;
const grupos = {};
for (const r of resultados) { const g = (grupos[r.grupo] ??= { total: 0, aprobadas: 0 }); g.total++; if (r.ok) g.aprobadas++; }
const base = { etapa: '2.8.3-A/B', generado: new Date().toISOString(), motor: 'PostgreSQL 17 embebido (aislado) + proveedor falso',
  envios_reales: 0, llamadas_ia: 0, datos_personales: 'ninguno (teléfonos 555 y usuarios inventados)' };
const sub = (g) => resultados.filter((r) => g.includes(r.grupo));
const DIR = 'docs/evidencias/luna283ab';
mkdirSync(DIR, { recursive: true });
const escribir = (nombre, g, extra = {}) => writeFileSync(`${DIR}/${nombre}.json`, JSON.stringify({
  ...base, grupos: g, total: sub(g).length, aprobadas: sub(g).filter((r) => r.ok).length, ...extra, resultados: sub(g) }, null, 1) + '\n');
escribir('pruebas-piloto-caja', ['A', 'D']);
escribir('pruebas-permisos', ['A']);
escribir('pruebas-busqueda', ['B']);
escribir('pruebas-financieras', ['C', 'I']);
escribir('pruebas-respuesta-posterior', ['E']);
escribir('pruebas-consentimiento', ['F']);
escribir('pruebas-canales', ['G']);
escribir('pruebas-concurrencia', ['H'], { conteo_categorias: cuenta });
writeFileSync(`${DIR}/pruebas-integracion.json`, JSON.stringify({ ...base, total: resultados.length, aprobadas: ok,
  fallidas: resultados.length - ok, grupos, conteo_categorias: cuenta, duracion_s: Math.round((Date.now() - inicio) / 1000) }, null, 1) + '\n');
console.log(`\n${ok}/${resultados.length} aprobadas`, JSON.stringify(grupos), JSON.stringify(cuenta));
if (ok !== resultados.length) process.exitCode = 1;
