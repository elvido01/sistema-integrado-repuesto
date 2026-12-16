// Etapa 2.8.2.1 — reproducción EXACTA de los hallazgos de la auditoría de
// Codex sobre PostgreSQL 17 aislado y proveedor FALSO (nada real).
//   node scripts/luna2821/reproducir-codex.mjs antes     (código 2.8.1/2.8.2, sin la 2.8.2.1)
//   node scripts/luna2821/reproducir-codex.mjs despues   (con la 2.8.2.1)
// Evidencia: docs/evidencias/luna2821/reproduccion-codex-<etapa>.json
import { mkdirSync, writeFileSync } from 'node:fs';
import { iniciarBanco, proveedorFalso, A, ADMIN_A, T, H, iso } from '../luna27/banco.mjs';
import { ejecutarLote } from '../../supabase/functions/_shared/seguimientoLuna.mjs';

const etapa = process.argv[2] === 'despues' ? 'despues' : 'antes';
const b = await iniciarBanco({ sin2821: etapa === 'antes' });
const MIN = 60000;
const VENDEDOR_SIN_VENTAS = '0e000000-0000-0000-0000-00000000000e';
const fila = async (s, a) => (await b.q(s, a)).rows[0];
const como = (u, sql, args) => b.comoUsuario(u, sql, args);
const salida = { etapa, instalado: { e2812: b.con2812, e2821: b.con2821 }, escenarios: [] };

try {
  await b.usarPrecioDeProduccion();
  // 1. Negativa posterior a una aprobación humana (escenario de Codex, paso a paso).
  const MENSAJES = ['No quiero que me escriban más', 'No tienes permiso para escribirme',
    'Evita escribirme de nuevo', 'Escríbeme por correo, no por aquí'];
  for (const texto of MENSAJES) {
    await b.reset(); await b.usarPrecioDeProduccion();
    await b.permitirEnvio('aprobacion');                       // modo aprobación manual
    const c = await b.caso();                                   // oportunidad + consentimiento válido anterior
    await b.evaluar();
    const o = await b.opp(c.ficha);
    const fila0 = { texto, antes_de_aprobar: o.estado };
    await como(ADMIN_A, 'select public.luna27_accion($1, $2, $3::jsonb) r', [o.id, 'aprobar', '{}']);
    await b.mensaje(A, c.chat, 'user', texto, T - MIN);          // el cliente escribe
    await b.evaluar();                                          // Luna vuelve a evaluar
    const d = await b.opp(c.ficha);
    const prov = proveedorFalso();
    await ejecutarLote({ rpc: (n, a) => b.rpcServicio(n, a), envioReal: true, ms: 200,
      enviar: (x) => prov.enviar(x), historial: (x) => prov.historial(x) });
    const clase = (await fila('select luna_privada.clasificar_consentimiento_277($1) r', [texto])).r;
    salida.escenarios.push({ grupo: 'aprobacion_y_negativa', ...fila0, clase, estado: d.estado, motivo: d.motivo,
      envios_simulados: prov.envios, correcto: prov.envios === 0 });
  }
  // 2. Restricciones de canal (lo que el clasificador devuelve).
  for (const texto of ['Llámame, pero no me escribas.', 'Escríbeme por correo, no por aquí.', 'Por Instagram mejor.',
    'Solo llamadas.', 'Envíamelo por email.', 'Por WhatsApp no.', 'No me llames, escríbeme por WhatsApp.',
    'No me mandes promociones, solo avísame cuando llegue la pieza.', 'Escríbeme mañana después de las tres.',
    'No me escribas hoy.', 'No tienes permiso para escribirme.', 'Evita escribirme de nuevo.']) {
    const clase = (await fila('select luna_privada.clasificar_consentimiento_277($1) r', [texto])).r;
    salida.escenarios.push({ grupo: 'canal', texto, clase, autoriza_whatsapp: clase === 'explicito' });
  }
  // 3. Permisos de caja: usuario de la empresa SIN el módulo de ventas.
  await b.reset(); await b.usarPrecioDeProduccion();
  await b.q(`insert into profiles values ($1, $2, 'seller') on conflict (id) do update set role = 'seller'`, [VENDEDOR_SIN_VENTAS, A]);
  await b.q('update config_empresa set feat_luna_vinculacion_caja = true where tenant_id = $1', [A]);
  const p = (await fila(`insert into productos(tenant_id, descripcion) values ($1, 'Cadena 428') returning id`, [A])).id;
  const c3 = await b.caso({ productoId: p });
  await b.evaluar();
  const o3 = await b.opp(c3.ficha);
  let permiso = { buscar: null, seleccionar: null };
  try { await como(VENDEDOR_SIN_VENTAS, 'select public.luna28_caja_buscar($1::jsonb) r', [JSON.stringify({ telefono: c3.tel })]); permiso.buscar = 'permitido'; }
  catch (e) { permiso.buscar = 'rechazado: ' + e.message; }
  try { await como(VENDEDOR_SIN_VENTAS, 'select public.luna28_caja_seleccionar($1, $2, $3) r', [o3.id, 'telefono', 'caja-x']); permiso.seleccionar = 'permitido'; }
  catch (e) { permiso.seleccionar = 'rechazado: ' + e.message; }
  salida.escenarios.push({ grupo: 'permisos_caja', usuario: 'empresa A, sin módulo de ventas', ...permiso,
    correcto: !String(permiso.buscar).startsWith('permitido') && !String(permiso.seleccionar).startsWith('permitido') });
  // 4. Compra parcial por cantidad: cotizado 4, comprado 1.
  await b.reset(); await b.usarPrecioDeProduccion();
  const cad = (await fila(`insert into productos(tenant_id, descripcion) values ($1, 'Cadena 428') returning id`, [A])).id;
  const cot = (await fila(`insert into cotizaciones(tenant_id, estado) values ($1, 'Abierta') returning id`, [A])).id;
  await b.q('alter table cotizaciones_detalle add column if not exists cantidad numeric');
  await b.q('alter table cotizaciones_detalle add column if not exists unidad text');
  await b.q('insert into cotizaciones_detalle(cotizacion_id, tenant_id, producto_id, cantidad) values ($1, $2, $3, 4)', [cot, A, cad]);
  const c4 = await b.caso({ productoId: cad, cotizacion: cot });
  await b.evaluar();
  const o4 = await b.opp(c4.ficha);
  const f = (await fila(`insert into facturas(tenant_id, fecha, created_at) values ($1, $2, $2) returning id`, [A, iso(T + MIN)])).id;
  await b.q('insert into facturas_detalle(factura_id, tenant_id, producto_id, cantidad) values ($1, $2, $3, 1)', [f, A, cad]);
  await como(ADMIN_A, 'select public.luna27_accion($1, $2, $3::jsonb) r', [o4.id, 'vincular_venta', JSON.stringify({ factura_id: f })]);
  const v = await fila('select clase from luna_privada.vinculos_venta_27 where oportunidad = $1', [o4.id]);
  const d4 = await b.opp(c4.ficha);
  salida.escenarios.push({ grupo: 'cantidades', cotizado: 4, comprado: 1, clase_vinculo: v.clase, estado: d4.estado,
    compra_estado: d4.compra_estado, correcto: v.clase !== 'confirmada' && d4.estado !== 'comprado' });
} finally {
  await b.cerrar();
}
salida.resumen = {
  total: salida.escenarios.filter((e) => 'correcto' in e).length,
  correctos: salida.escenarios.filter((e) => e.correcto === true).length,
  incorrectos: salida.escenarios.filter((e) => e.correcto === false).length,
};
mkdirSync('docs/evidencias/luna2821', { recursive: true });
writeFileSync(`docs/evidencias/luna2821/reproduccion-codex-${etapa}.json`, JSON.stringify(salida, null, 2) + '\n');
console.log(JSON.stringify(salida, null, 1));
