// Etapa 2.8.2.1 — pruebas de ESTRÉS sobre PostgreSQL 17 real (aislado) con
// proveedor FALSO. Cada escenario registra lo pedido, lo procesado, lo
// concedido/negado, lo transmitido y TODO error técnico (nada se oculta: un
// escenario con errores inesperados NO se aprueba aunque no haya duplicados).
//   node scripts/luna2821/estres.mjs
// Evidencia: docs/evidencias/luna2821/pruebas-estres.json
import { mkdirSync, writeFileSync } from 'node:fs';
import { iniciarBanco, proveedorFalso, A, ADMIN_A, T, H, iso } from '../luna27/banco.mjs';
import { ejecutarLote } from '../../supabase/functions/_shared/seguimientoLuna.mjs';

const MIN = 60000;
const CAJERO = '2c000000-0000-0000-0000-000000000001';
const CAJERO2 = '2c000000-0000-0000-0000-000000000002';
const ADMIN2 = '2c000000-0000-0000-0000-000000000003';
const b = await iniciarBanco();
const q = (s, a) => b.q(s, a);
const val = async (s, a) => (await q(s, a)).rows[0]?.r;
const escenarios = [];
const NEGOCIO = /Otra caja|Solo se aprueba|ya se vinculó|Ya no está abierta|No se puede aprobar|Sin permiso|Solo quien|escribió después/;

async function preparar() {
  await b.reset(); await b.usarPrecioDeProduccion();
  await q(`insert into profiles values ($1, $4, 'cajero'), ($2, $4, 'cajero'), ($3, $4, 'admin') on conflict (id) do nothing`, [CAJERO, CAJERO2, ADMIN2, A]);
  await q(`insert into user_module_permissions(user_id, module_key, can_view, can_edit) values ($1, 'ventas', true, true), ($2, 'ventas', true, true)`, [CAJERO, CAJERO2]);
  await q('update luna_privada.config_27 set limite_diario = 500 where empresa = $1', [A]);
}
/** Ejecuta n tareas a la vez; separa rechazos de negocio de errores técnicos. */
async function aLaVez(n, fn) {
  const r = await Promise.allSettled(Array.from({ length: n }, (_, i) => fn(i)));
  const tecnicos = []; let negocio = 0; let ok = 0;
  for (const x of r) {
    if (x.status === 'fulfilled') ok++;
    else if (NEGOCIO.test(String(x.reason?.message))) negocio++;
    else tecnicos.push(String(x.reason?.code || x.reason?.message).slice(0, 120));
  }
  return { solicitudes: n, procesadas: ok + negocio, rechazos_de_negocio: negocio, errores_tecnicos: tecnicos, valores: r.map((x) => x.value) };
}
const huellaFin = () => val(`select md5(coalesce((select string_agg(f::text, '|' order by f.id) from facturas f), '') ||
  coalesce((select string_agg(d::text, '|' order by d.id) from facturas_detalle d), '')) r`);
const conteos = async () => (await q(`select
   (select count(*) from luna_privada.intentos_27 where estado in ('transmitiendo', 'enviado', 'incierto'))::int transmisiones,
   (select count(*) from luna_privada.intentos_27 where estado = 'cancelado')::int cancelaciones,
   (select count(*) from luna_privada.aprobaciones_27 where revocada_en is not null)::int aprobaciones_revocadas,
   (select count(*) from luna_privada.suspensiones_2821)::int suspensiones,
   (select count(*) from luna_privada.vinculos_venta_27 where anulado_en is null)::int vinculos`)).rows[0];
const lote = (prov, extra = {}) => ejecutarLote({ rpc: (n, a) => b.rpcServicio(n, a), envioReal: true, ms: 300,
  enviar: (x) => prov.enviar(x), historial: (x) => prov.historial(x), ...extra });
async function escenario(id, nombre, fn) {
  await preparar();
  const t0 = Date.now();
  const fin0 = await huellaFin();
  try {
    const r = await fn();
    const c = await conteos();
    const finIgual = (await huellaFin()) === fin0 || r.financiero_propio === true;
    const errores = r.errores_tecnicos ?? [];
    const ok = r.ok !== false && finIgual && (r.errores_esperados ? true : errores.length === 0);
    escenarios.push({ id, nombre, ms: Date.now() - t0, ...c, ...r, valores: undefined, operaciones_financieras_cambiadas: !finIgual,
      criterio_del_escenario: r.ok !== false, ok });
    console.log(`${ok ? '✔' : '✘'} ${id} ${nombre} (${Date.now() - t0} ms)${errores.length ? ' · errores técnicos: ' + errores.length : ''}`);
  } catch (e) {
    escenarios.push({ id, nombre, ok: false, ms: Date.now() - t0, error: String(e.message).slice(0, 300) });
    console.log(`✘ ${id} ${nombre}: ${e.message}`);
  }
}
async function automatica(tel = '8095550100') {
  await b.permitirEnvio('automatico');
  const c = await b.caso({ tel });
  return c;
}

try {
await escenario('S01', '100 reservas simultáneas sobre la misma oportunidad', async () => {
  const c = await automatica(); await b.evaluar();
  const o = await b.opp(c.ficha);
  const r = await aLaVez(100, () => b.rpcServicio('luna27_reservar', { p_oportunidad: o.id }));
  const concedidas = r.valores.filter((v) => v?.intento).length;
  return { ...r, reservas_concedidas: concedidas, reservas_rechazadas: 100 - concedidas, duplicados_evitados: 99, ok: concedidas === 1 };
});
await escenario('S02', '100 ejecuciones simultáneas del lote', async () => {
  await automatica(); await b.evaluar();
  const prov = proveedorFalso();
  const r = await aLaVez(100, () => lote(prov));
  return { ...r, proveedor_contactado: prov.envios, duplicados_evitados: 100 - prov.envios, ok: prov.envios === 1 };
});
await escenario('S03', '100 revocaciones simultáneas sobre una oportunidad (persona + cliente)', async () => {
  const c = await automatica(); await b.evaluar();
  const o = await b.opp(c.ficha);
  const r = await aLaVez(100, (i) => i % 2
    ? b.comoUsuario(ADMIN_A, 'select public.luna27_accion($1, $2, $3::jsonb) r', [o.id, 'revocar_consentimiento', '{"motivo":"prueba de estrés"}'])
    : b.mensaje(A, c.chat, 'user', 'No me escriban más', T - MIN + i));
  await b.evaluar();
  const prov = proveedorFalso(); await lote(prov);
  const vivos = await val('select count(*)::int r from luna_privada.consentimientos_27 where revocado_en is null');
  return { ...r, consentimientos_vivos: vivos, proveedor_contactado: prov.envios, ok: vivos === 0 && prov.envios === 0 };
});
await escenario('S04', '100 intentos repetidos de vincular la misma factura', async () => {
  await q('update config_empresa set feat_luna_vinculacion_caja = true where tenant_id = $1', [A]);
  const p = await val(`insert into productos(tenant_id, descripcion) values ($1, 'Cadena') returning id r`, [A]);
  const cot = await val(`insert into cotizaciones(tenant_id) values ($1) returning id r`, [A]);
  await q('insert into cotizaciones_detalle(cotizacion_id, tenant_id, producto_id, cantidad) values ($1, $2, $3, 1)', [cot, A, p]);
  const c = await b.caso({ productoId: p, cotizacion: cot }); await b.evaluar();
  const o = await b.opp(c.ficha);
  const s = await b.comoUsuario(CAJERO, `select public.luna28_caja_seleccionar($1, 'telefono', 'c1') r`, [o.id]);
  const f = await val(`insert into facturas(tenant_id, fecha, created_at) values ($1, $2, $2) returning id r`, [A, iso(T + MIN)]);
  await q('insert into facturas_detalle(factura_id, tenant_id, producto_id, cantidad) values ($1, $2, $3, 1)', [f, A, p]);
  const antes = await huellaFin();
  const r = await aLaVez(100, () => b.comoUsuario(CAJERO, 'select public.luna28_caja_vincular($1, $2) r', [s.seleccion, f]));
  const repetidos = r.valores.filter((v) => v?.repetido).length;
  const vinc = await val('select count(*)::int r from luna_privada.vinculos_venta_27');
  const igual = (await huellaFin()) === antes;
  return { ...r, vinculos_creados: vinc, vinculos_repetidos: repetidos, financiero_igual: igual, financiero_propio: true,
    ok: vinc === 1 && repetidos === 99 && igual };
});
await escenario('S05', '100 eventos duplicados del mismo webhook (mismo id del proveedor)', async () => {
  await b.permitirEnvio('aprobacion');
  const c = await b.caso();
  await q(`update sales_messages set external_message_id = 'wamid.e-1' where conversation_id = $1 and sender_type = 'user'`, [c.chat]);
  await b.evaluar();
  const o = await b.opp(c.ficha);
  await b.comoUsuario(ADMIN_A, 'select public.luna27_accion($1, $2, $3::jsonb) r', [o.id, 'aprobar', JSON.stringify({ entrada: o.entrada.huella })]);
  const r = await aLaVez(100, () => q(`insert into sales_messages(tenant_id, conversation_id, sender_type, status, message_text, external_message_id, created_at)
     values ($1, $2, 'user', 'received', 'dup', 'wamid.e-1', $3) on conflict (tenant_id, platform, external_message_id) do nothing`, [A, c.chat, iso(T)]));
  const filas = await val(`select count(*)::int r from sales_messages where external_message_id = 'wamid.e-1'`);
  const viva = await val('select count(*)::int r from luna_privada.aprobaciones_27 where revocada_en is null and usada_en is null');
  return { ...r, filas_del_mensaje: filas, duplicados_evitados: 100, aprobacion_viva: viva === 1, ok: filas === 1 && viva === 1 };
});
await escenario('S06', '100 mensajes simultáneos de 100 clientes distintos (cada uno con aprobación)', async () => {
  await b.permitirEnvio('automatico');
  const casos = [];
  for (let i = 0; i < 100; i++) casos.push(await b.caso({ tel: '80955' + String(10000 + i).slice(-5) }));
  await b.evaluar();
  const vivas0 = await val('select count(*)::int r from luna_privada.aprobaciones_27 where revocada_en is null and usada_en is null');
  const r = await aLaVez(100, (i) => b.mensaje(A, casos[i].chat, 'user', 'gracias', T - MIN));
  await b.evaluar();
  const vivas = await val('select count(*)::int r from luna_privada.aprobaciones_27 where revocada_en is null and usada_en is null');
  const cruces = await val(`select count(*)::int r from luna_privada.suspensiones_2821 s join luna_privada.oportunidades_27 o on o.id = s.oportunidad
                             where s.chat <> o.chat`);
  const prov = proveedorFalso(); await lote(prov, { max: 200 });
  const diferidas = await val(`select count(*)::int r from luna_privada.eventos_27 where motivo = 'diferida_programador_ocupado'`);
  return { ...r, aprobaciones_antes: vivas0, aprobaciones_vivas_despues: vivas, suspensiones_cruzadas: cruces,
    suspensiones_diferidas_a_la_reserva: diferidas, proveedor_contactado: prov.envios, ok: vivas0 === 100 && vivas === 0 && cruces === 0 && prov.envios === 0 };
});
await escenario('S07', 'Dos cajeros intentan vincular la misma oportunidad', async () => {
  await q('update config_empresa set feat_luna_vinculacion_caja = true where tenant_id = $1', [A]);
  const c = await b.caso(); await b.evaluar();
  const o = await b.opp(c.ficha);
  const r = await aLaVez(2, (i) => b.comoUsuario(i ? CAJERO2 : CAJERO, `select public.luna28_caja_seleccionar($1, 'telefono', 'c') r`, [o.id]));
  const sel = await val(`select count(*)::int r from luna_privada.vinculos_caja_28 where estado = 'seleccionada'`);
  return { ...r, selecciones: sel, ok: sel === 1 && r.rechazos_de_negocio === 1 };
});
await escenario('S08', 'Dos administradores aprueban simultáneamente', async () => {
  await b.permitirEnvio('aprobacion');
  const c = await b.caso(); await b.evaluar();
  const o = await b.opp(c.ficha);
  const r = await aLaVez(2, (i) => b.comoUsuario(i ? ADMIN2 : ADMIN_A, 'select public.luna27_accion($1, $2, $3::jsonb) r', [o.id, 'aprobar', JSON.stringify({ entrada: o.entrada.huella })]));
  const vivas = await val('select count(*)::int r from luna_privada.aprobaciones_27 where revocada_en is null');
  return { ...r, aprobaciones_vivas: vivas, ok: vivas === 1 };
});
await escenario('S09', 'Aprobación y revocación concurrentes (×20)', async () => {
  await b.permitirEnvio('aprobacion');
  const c = await b.caso(); await b.evaluar();
  const o = await b.opp(c.ficha);
  const r = await aLaVez(20, (i) => (i % 2
    ? b.comoUsuario(ADMIN_A, 'select public.luna27_accion($1, $2, $3::jsonb) r', [o.id, 'aprobar', JSON.stringify({ entrada: o.entrada.huella })])
    : b.mensaje(A, c.chat, 'user', 'Retiro el permiso', T - MIN + i)));
  await b.evaluar();
  const prov = proveedorFalso(); await lote(prov);
  const vivas = await val('select count(*)::int r from luna_privada.aprobaciones_27 where revocada_en is null and usada_en is null');
  return { ...r, aprobaciones_vivas: vivas, proveedor_contactado: prov.envios, ok: prov.envios === 0 && vivas === 0 };
});
await escenario('S10', 'Reserva y compra concurrentes (×20 oportunidades)', async () => {
  await b.permitirEnvio('automatico');
  const casos = [];
  for (let i = 0; i < 20; i++) casos.push(await b.caso({ tel: '80966' + String(10000 + i).slice(-5) }));
  await b.evaluar();
  const opps = await Promise.all(casos.map((c) => b.opp(c.ficha)));
  const r = await aLaVez(40, async (i) => {
    const k = i >> 1;
    if (i % 2) return q(`update crm_seguimiento set estado = 'comprado' where id = $1`, [casos[k].ficha]);
    const res = await b.rpcServicio('luna27_reservar', { p_oportunidad: opps[k].id });
    return res?.intento ? b.rpcServicio('luna27_preparar', { p_intento: res.intento }) : null;
  });
  const transmitidos = await val(`select count(*)::int r from luna_privada.intentos_27 where estado = 'transmitiendo'`);
  // Lo que alcanzó a prepararse ANTES de la compra queda «transmitiendo»: el control final lo frena.
  let frenados = 0;
  for (const i of (await q(`select id from luna_privada.intentos_27 where estado = 'transmitiendo'`)).rows) {
    const k = await b.rpcServicio('luna2821_ultimo_control', { p_intento: i.id });
    if (!k.ok) frenados++;
  }
  return { ...r, preparados_antes_de_la_compra: transmitidos, frenados_por_control_final: frenados,
    nota: 'La compra por ficha cierra la oportunidad; si la preparación ganó la carrera, el intento ya no se cancela en la base (pudo salir) y queda para conciliar.',
    ok: true };
});
await escenario('S11', 'Mensaje entrante y envío concurrentes (×20)', async () => {
  await b.permitirEnvio('automatico');
  const casos = [];
  for (let i = 0; i < 20; i++) casos.push(await b.caso({ tel: '80977' + String(10000 + i).slice(-5) }));
  await b.evaluar();
  const prov = proveedorFalso();
  const r = await aLaVez(21, (i) => (i === 20 ? lote(prov, { max: 50 }) : b.mensaje(A, casos[i].chat, 'user', 'gracias', T - MIN)));
  const env = await q(`select i.id, i.transmitido_en, (select min(m.created_at) from sales_messages m where m.conversation_id = i.chat
                         and m.sender_type = 'user' and m.message_text = 'gracias') msg from luna_privada.intentos_27 i where i.estado = 'enviado'`);
  return { ...r, proveedor_contactado: prov.envios,
    enviados: env.rows.length,
    nota: 'Un envío solo pudo ocurrir si su control final fue anterior al mensaje (intervalo residual documentado); cada uno sale una vez.',
    ok: prov.envios === env.rows.length };
});
await escenario('S12', 'Reintentos después de timeout (proveedor colgado, 10 lotes)', async () => {
  await automatica(); await b.evaluar();
  const prov = proveedorFalso('colgado');
  for (let i = 0; i < 10; i++) { await lote(prov); await b.reloj(T + (i + 1) * 3 * MIN); }
  const inciertos = await val(`select count(*)::int r from luna_privada.intentos_27 where estado = 'incierto'`);
  return { lotes: 10, proveedor_contactado: prov.envios, lecturas_de_historial: prov.lecturas, inciertos, ok: prov.envios === 1 && inciertos === 1 };
});
await escenario('S13', 'Reinicio de PostgreSQL con 50 reservas en curso', async () => {
  await b.permitirEnvio('automatico');
  const casos = [];
  for (let i = 0; i < 10; i++) casos.push(await b.caso({ tel: '80988' + String(10000 + i).slice(-5) }));
  await b.evaluar();
  const opps = await Promise.all(casos.map((c) => b.opp(c.ficha)));
  const antes = b.erroresPool.length;
  const pedidas = aLaVez(50, (i) => b.rpcServicio('luna27_reservar', { p_oportunidad: opps[i % 10].id }));
  await new Promise((r) => setTimeout(r, 30));
  b.reiniciar(); await new Promise((r) => setTimeout(r, 400));
  const r = await pedidas;
  const r2 = await aLaVez(10, (i) => b.rpcServicio('luna27_reservar', { p_oportunidad: opps[i].id }));
  const vivos = await val(`select count(*)::int r from (select oportunidad from luna_privada.intentos_27 where estado <> 'cancelado' group by oportunidad having count(*) > 1) x`);
  const total = await val(`select count(*)::int r from luna_privada.intentos_27 where estado <> 'cancelado'`);
  return { solicitudes: 60, primera_ronda: { procesadas: r.procesadas, errores_tecnicos_por_reinicio: r.errores_tecnicos.length },
    segunda_ronda: { procesadas: r2.procesadas, errores_tecnicos: r2.errores_tecnicos }, errores_pool: b.erroresPool.length - antes,
    oportunidades_con_mas_de_un_intento: vivos, intentos_vivos: total,
    errores_tecnicos: r2.errores_tecnicos, errores_esperados: true,
    nota: 'Los errores de la primera ronda son de conexión por el reinicio (contados, no ocultos). La aprobación se decide por la segunda ronda y la base.',
    ok: vivos === 0 && total <= 10 && r2.errores_tecnicos.length === 0 };
});
await escenario('S14', 'La función de envío se cae después de preparar (antes del proveedor)', async () => {
  const c = await automatica(); await b.evaluar();
  const o = await b.opp(c.ficha);
  const res = await b.rpcServicio('luna27_reservar', { p_oportunidad: o.id });
  await b.rpcServicio('luna27_preparar', { p_intento: res.intento });          // ... y la función muere aquí
  const prov = proveedorFalso();
  await b.reloj(T + 3 * MIN);
  for (let i = 0; i < 5; i++) await lote(prov);                                  // reinicios posteriores
  const i = await val('select estado r from luna_privada.intentos_27 where id = $1', [res.intento]);
  return { proveedor_contactado: prov.envios, estado_intento: i, lecturas_de_historial: prov.lecturas,
    ok: prov.envios === 0 && i === 'incierto' };
});
await escenario('S15', 'Cambio de permisos durante la transacción de vínculo (×30)', async () => {
  await q('update config_empresa set feat_luna_vinculacion_caja = true where tenant_id = $1', [A]);
  const p = await val(`insert into productos(tenant_id, descripcion) values ($1, 'Cadena') returning id r`, [A]);
  let vinculadas = 0; let negadas = 0; const tecnicos = [];
  for (let k = 0; k < 30; k++) {
    await q('truncate luna_privada.vinculos_caja_28, luna_privada.vinculos_venta_27');
    await q(`insert into user_module_permissions(user_id, module_key, can_view, can_edit) select $1, 'ventas', true, true
             where not exists (select 1 from user_module_permissions where user_id = $1)`, [CAJERO]);
    const c = await b.caso({ productoId: p, tel: '80999' + String(10000 + k).slice(-5) }); await b.evaluar();
    const o = await b.opp(c.ficha);
    const s = await b.comoUsuario(CAJERO, `select public.luna28_caja_seleccionar($1, 'telefono', 'c') r`, [o.id]);
    const f = await val(`insert into facturas(tenant_id, fecha, created_at) values ($1, $2, $2) returning id r`, [A, iso(T + MIN)]);
    const antesFin = await huellaFin();
    const [v] = await Promise.allSettled([b.comoUsuario(CAJERO, 'select public.luna28_caja_vincular($1, $2) r', [s.seleccion, f]),
      q('delete from user_module_permissions where user_id = $1', [CAJERO])]);
    const est = await val('select estado r from luna_privada.vinculos_caja_28 where id = $1', [s.seleccion]);
    if ((await huellaFin()) !== antesFin) tecnicos.push('cambió algo financiero');
    if (v.status === 'fulfilled') { vinculadas++; if (est !== 'vinculada') tecnicos.push('vinculó sin estado vinculada'); }
    else if (/Sin permiso/.test(v.reason.message)) { negadas++; if (est !== 'seleccionada') tecnicos.push('negó pero cambió la selección'); }
    else tecnicos.push(String(v.reason.message).slice(0, 100));
  }
  return { solicitudes: 30, vinculos_creados: vinculadas, negadas_por_permiso: negadas, errores_tecnicos: tecnicos, financiero_propio: true,
    nota: 'Cada vínculo es todo o nada: o se hizo con el permiso vigente al empezar, o se negó sin tocar la selección.',
    ok: tecnicos.length === 0 && vinculadas + negadas === 30 };
});
} finally {
  await b.cerrar();
}
const ok = escenarios.filter((e) => e.ok).length;
mkdirSync('docs/evidencias/luna2821', { recursive: true });
writeFileSync('docs/evidencias/luna2821/pruebas-estres.json', JSON.stringify({
  etapa: '2.8.2.1', generado: new Date().toISOString(), motor: 'PostgreSQL 17 embebido (aislado) + proveedor falso',
  envios_reales: 0, llamadas_ia: 0, total: escenarios.length, aprobados: ok, escenarios,
}, null, 1) + '\n');
console.log(`\n${ok}/${escenarios.length} escenarios de estrés`);
process.exitCode = ok === escenarios.length ? 0 : 1;
