// Luna 2.9.2.2 — detección de compromisos (15 frases del encargo), clases A–I, fechas relativas
// a la fecha ORIGINAL del mensaje y ciclo de vida (vencer, sustituir, cancelar, cumplir, acciones).
//   node scripts/luna2922/probar-compromisos.mjs
import { detectar, MemoriaComercial } from '../../supabase/functions/_shared/luna2922/compromisos.mjs';
import { interpretarTiempo } from '../../supabase/functions/_shared/luna2922/tiempo.mjs';
import { informar, chequeo, guardar } from './comun.mjs';

const VIERNES = Date.parse('2026-12-18T17:38:00-04:00');
const FRASES = [
  ['Mañana te lo envío.', 'despacho', { fecha: '2026-12-19' }],
  ['Alrededor de las 8:30 sale tu pedido.', 'despacho', { fecha: '2026-12-19', hora: '08:30' }],
  ['Te voy a mandar el recibo.', 'enviar_recibo', {}],
  ['Cuando llegue el suplidor te aviso.', 'avisar_llegada', { condicion: true }],
  ['Déjame investigar con otro distribuidor.', 'consultar_suplidor', {}],
  ['Te tengo pendiente el caliper.', 'pieza_pendiente', {}],
  ['Te voy a preparar la cotización.', 'enviar_cotizacion', {}],
  ['Te envío la factura en un momento.', 'enviar_factura', { certeza: 'ambigua' }],
  ['Te guardamos esa pieza hasta mañana.', 'reserva', { estado: 'pendiente_verificacion' }],
  ['El millero llega en enero.', 'llegada_mercancia', { clase: 'estimacion_llegada', certeza: 'ambigua' }],
  ['Voy a consultar si lo conseguimos.', 'consultar_suplidor', {}],
  ['Mañana paso a buscarlo.', 'retiro', { quien: 'cliente', clase: 'intencion_cliente' }],
  ['Te llamo cuando llegue.', 'llamar', { condicion: true }],
  ['Después del mediodía hacemos el despacho.', 'despacho', { fecha: '2026-12-18' }],
  ['El lunes me llega la mercancía.', 'llegada_mercancia', { fecha: '2026-12-21', clase: 'estimacion_llegada' }],
];
const TIEMPOS = [
  ['cambio de día', 'mañana a las 9', Date.parse('2026-12-18T23:30:00-04:00'), { fecha: '2026-12-19', hora: '09:00' }],
  ['cambio de semana', 'el lunes', Date.parse('2026-12-19T10:00:00-04:00'), { fecha: '2026-12-21' }],
  ['cambio de mes', 'mañana', Date.parse('2026-11-30T10:00:00-04:00'), { fecha: '2026-12-01' }],
  ['cambio de año', 'mañana', Date.parse('2026-12-31T20:00:00-04:00'), { fecha: '2027-01-01' }],
  ['fin de semana', 'el sábado', Date.parse('2026-12-18T10:00:00-04:00'), { fecha: '2026-12-19' }],
  ['hora ambigua sin a.m./p.m.', 'a las 3', Date.parse('2026-12-18T10:00:00-04:00'), { hora: '15:00', inferida: true }],
  ['«ahorita» no inventa hora', 'ahorita te lo mando', VIERNES, { hora: null, certeza: 'ambigua' }],
  ['«en un ratico»', 'en un ratico', VIERNES, { hora: null, certeza: 'ambigua' }],
  ['«mañana temprano»', 'mañana temprano', VIERNES, { fecha: '2026-12-19', hora: null }],
  ['«en la tarde»', 'en la tarde', Date.parse('2026-12-18T09:00:00-04:00'), { fecha: '2026-12-18', hora: null }],
  ['«el martes en la mañana» (mañana = franja)', 'el martes en la mañana', Date.parse('2026-12-20T12:00:00-04:00'), { fecha: '2026-12-22' }],
  ['sin fecha', 'cuando pase el vendedor', VIERNES, { fecha: null, certeza: 'sin_fecha' }],
];

export async function probarCompromisos() {
  const C = [];
  for (const [f, tipo, e] of FRASES) {
    const d = detectar({ id: 'm', quien: e.quien || 'vendedor', texto: f, cuando: VIERNES });
    const c = d.compromisos.find((x) => x.tipo === tipo);
    const ok = !!c && (!e.fecha || c.fecha_prevista === e.fecha) && (!e.hora || c.hora_prevista === e.hora) && (!e.condicion || !!c.condicion)
      && (!e.certeza || c.certeza === e.certeza) && (!e.clase || c.clase === e.clase) && (!e.estado || (c.estado_inicial || 'pendiente') === e.estado);
    C.push(chequeo(`«${f}» → ${tipo}`, ok, c ? `${c.tipo}/${c.clase} ${c.fecha_prevista || ''} ${c.hora_prevista || ''} ${c.certeza}` : 'no detectado'));
  }
  for (const [n, t, ref, e] of TIEMPOS) {
    const r = interpretarTiempo(t, ref);
    const ok = (e.fecha === undefined || r.fecha_prevista === e.fecha) && (e.hora === undefined || r.hora_prevista === e.hora) && (!e.certeza || r.certeza === e.certeza) && (!e.inferida || r.hora_inferida);
    C.push(chequeo(`tiempo: ${n}`, ok, `${r.fecha_prevista} ${r.hora_prevista} ${r.certeza}`));
  }
  // Ciclo de vida.
  const m = new MemoriaComercial({ tenant_id: 't', conversation_id: 'c' });
  m.procesar({ id: 'a', quien: 'vendedor', texto: 'Mañana a las 10 sale tu pedido', cuando: Date.parse('2026-12-20T10:00:00-04:00') });
  m.procesar({ id: 'b', quien: 'vendedor', texto: 'Mejor el martes en la mañana sale tu pedido', cuando: Date.parse('2026-12-20T12:00:00-04:00') });
  C.push(chequeo('compromiso modificado: el anterior queda «sustituido» y se anota la contradicción', m.compromisos[0].estado === 'sustituido' && m.abiertos()[0].fecha_prevista === '2026-12-22' && m.hechos.some((h) => h.tipo === 'contradiccion')));
  m.procesar({ id: 'a', quien: 'vendedor', texto: 'Mañana a las 10 sale tu pedido', cuando: Date.parse('2026-12-20T10:00:00-04:00') });
  C.push(chequeo('idempotente: reprocesar el mismo mensaje no duplica', m.compromisos.length === 2));
  m.evaluar(Date.parse('2026-12-23T10:00:00-04:00'));
  C.push(chequeo('vencido: pide revisión y NUNCA se marca cumplido por la fecha', m.abiertos()[0].estado === 'vencido' && m.abiertos()[0].requiere_revision));
  const c = m.abiertos()[0];
  C.push(chequeo('acción con versión vieja: rechazada (concurrencia)', m.accion(c.id, 'cumplido', { version: c.version - 1 }).error === 'version_desactualizada'));
  C.push(chequeo('acción de una persona: «cumplido» confirmado por persona', m.accion(c.id, 'cumplido', { version: c.version }).ok && c.estado === 'cumplido' && c.verificacion_cumplimiento === 'confirmado_por_persona'));
  const k = new MemoriaComercial({ tenant_id: 't', conversation_id: 'k' });
  k.procesar({ id: '1', quien: 'vendedor', texto: 'Mañana te lo envío', cuando: VIERNES });
  k.procesar({ id: '2', quien: 'cliente', texto: 'Ya no lo envíes, lo voy a buscar yo', cuando: VIERNES + 3600000 });
  C.push(chequeo('cancelado por el cliente: se cancela el envío (no su intención de retiro)', k.compromisos.find((x) => x.tipo === 'despacho').estado === 'cancelado' && k.compromisos.some((x) => x.tipo === 'retiro' && x.estado === 'detectado')));
  const p = new MemoriaComercial({ tenant_id: 't', conversation_id: 'p' });
  p.procesar({ id: '1', quien: 'cliente', texto: 'Me lo llevo', cuando: VIERNES });
  C.push(chequeo('intención de compra ≠ compra confirmada (queda «detectado», baja prioridad)', p.compromisos[0].clase === 'intencion_cliente' && p.compromisos[0].estado === 'detectado' && p.compromisos[0].prioridad === 'baja'));
  const h = new MemoriaComercial({ tenant_id: 't', conversation_id: 'h' });
  h.procesar({ id: '1', quien: 'vendedor', texto: 'Envíeme la cuenta', cuando: VIERNES });
  h.procesar({ id: '2', quien: 'cliente', texto: 'Envíeme la cuenta para depositar', cuando: VIERNES });
  h.procesar({ id: '3', quien: 'cliente', texto: '📎 Imagen', tipo: 'image', cuando: VIERNES + 60000 });
  C.push(chequeo('foto después de pedir la cuenta = comprobante recibido (no pago verificado)', !!h.hecho('comprobante_recibido') && !h.hecho('pago_verificado')));
  const res = informar('COMPROMISOS COMERCIALES', C);
  guardar('compromisos', { comprobaciones: C, resumen: res });
  return res;
}
if (process.argv[1] && import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1]).href) { const r = await probarCompromisos(); console.log(JSON.stringify(r)); if (r.FAIL) process.exitCode = 1; }
