// Luna 2.9.2.3 — memoria persistente entre PROCESOS independientes (almacén local aislado).
//   node scripts/luna2923/probar-memoria-persistente.mjs
// Cada turno corre en un proceso Node NUEVO (memoria-proceso.mjs). El proceso del día siguiente
// recibe SOLO el mensaje nuevo: lo anterior lo saca del almacén, no de variables en memoria.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HISTORIAL_18 } from '../luna2922/casos/envio830.mjs';
import { AlmacenLocal } from '../../supabase/functions/_shared/luna2923/almacen.mjs';
import { guardar, chequeo, informar } from './comun.mjs';

const T1 = '00000000-0000-0000-0000-0000000000a1', T2 = '00000000-0000-0000-0000-0000000000b2';
const rd = (f) => Date.parse(f + '-04:00');
const msg = (id, texto, cuando, quien = 'cliente') => ({ id, quien, texto, cuando: rd(cuando), tipo: 'text' });

export async function probarMemoriaPersistente() {
  const dir = mkdtempSync(join(tmpdir(), 'luna2923-almacen-'));
  const pids = new Set();
  const turno = (tenant, conv, mensaje, historial = []) => {
    const e = { dir, tenant, conv, historial, mensaje, ahora: mensaje.cuando };
    const r = spawnSync(process.execPath, ['scripts/luna2923/memoria-proceso.mjs', Buffer.from(JSON.stringify(e)).toString('base64')], { encoding: 'utf8', timeout: 60000 });
    if (r.status !== 0) throw new Error('proceso falló: ' + (r.stderr || '').slice(-300));
    const j = JSON.parse(r.stdout); pids.add(j.pid); return j;
  };
  const C = [];
  try {
    // 1. Reinicio + cambio de día: A registra la promesa; B (otro proceso, día siguiente) solo recibe el mensaje nuevo.
    const a = turno(T1, 'c1', msg('c1-ok', 'Ok bien', '2026-12-18T17:44:00'), HISTORIAL_18.slice(0, -1));
    const b = turno(T1, 'c1', msg('c1-env', 'Para lo del envío', '2026-12-19T08:26:00'));
    C.push(chequeo('proceso A registró la promesa de despacho y terminó', a.compromisos.some((c) => c.tipo === 'despacho' && c.fecha === '2026-12-19' && c.hora === '08:30')));
    C.push(chequeo('proceso B (día siguiente, otro PID) recupera el compromiso del almacén', b.habia_estado && a.pid !== b.pid && b.compromisos.some((c) => c.tipo === 'despacho' && c.estado === 'proximo_a_vencer'), b.compromisos.map((c) => c.tipo + ':' + c.estado).join(',')));
    C.push(chequeo('B responde con el compromiso, sin pedir pieza ni ciudad', /8:30|coordinad/i.test(b.texto || '') && !/qu[eé] pieza|qu[eé] ciudad/i.test(b.texto || ''), b.texto));
    C.push(chequeo('el comprobante sigue siendo «recibido», no pago verificado', b.hechos.includes('comprobante_recibido') && !b.hechos.includes('pago_verificado')));
    // 2. Cambio de mes + vencido.
    turno(T1, 'c2', msg('c2-ok', 'ok', '2026-11-30T20:05:00'), [msg('c2-v', 'Mañana a las 9 sale tu pedido', '2026-11-30T20:00:00', 'vendedor')]);
    const m2 = turno(T1, 'c2', msg('c2-q', 'Para lo del envío', '2026-12-01T08:00:00'));
    C.push(chequeo('cambio de mes: «mañana» del 30/11 = 01/12 09:00 (fecha original)', m2.compromisos.some((c) => c.tipo === 'despacho' && c.fecha === '2026-12-01' && c.hora === '09:00')));
    const m3 = turno(T1, 'c2', msg('c2-q2', 'Y entonces?', '2026-12-01T12:00:00'));
    C.push(chequeo('vencido en otro proceso: pide revisión, no «cumplido»', m3.compromisos.some((c) => c.tipo === 'despacho' && c.estado === 'vencido')));
    // 3. Corrección del cliente (moto) entre procesos.
    turno(T1, 'c3', msg('c3-1', 'Tengo una cg200', '2026-12-19T10:00:00'));
    turno(T1, 'c3', msg('c3-2', 'Perdón, es una platina 100', '2026-12-19T10:02:00'));
    const c3 = turno(T1, 'c3', msg('c3-3', 'Cuánto el pistón estándar', '2026-12-19T10:04:00'));
    C.push(chequeo('corrección del cliente persistida: Platina 100 y su pistón', /platina/i.test(c3.moto || '') && c3.cotizacion === 54999, `${c3.moto} · ${c3.cotizacion}`));
    // 4. Cancelación.
    turno(T1, 'c4', msg('c4-1', 'ok', '2026-12-18T17:00:00'), [msg('c4-v', 'Mañana te lo envío', '2026-12-18T16:55:00', 'vendedor')]);
    turno(T1, 'c4', msg('c4-2', 'Ya no lo envíes, lo voy a buscar yo', '2026-12-18T18:00:00'));
    const c4 = turno(T1, 'c4', msg('c4-3', 'Buenas', '2026-12-19T09:00:00'));
    C.push(chequeo('cancelación persistida: el envío queda cancelado', c4.compromisos.some((c) => c.tipo === 'despacho' && c.estado === 'cancelado') && !/coordinad/i.test(c4.texto || '')));
    // 5. Mensaje duplicado en otro proceso.
    const d1 = turno(T1, 'c5', msg('c5-dup', 'Hola', '2026-12-19T09:00:00'));
    const d2 = turno(T1, 'c5', msg('c5-dup', 'Hola', '2026-12-19T09:00:30'));
    C.push(chequeo('duplicado entre procesos: el segundo no se responde', d1.accion !== 'omitir' && d2.duplicado === true));
    // 6. Mensajes desordenados: la promesa más vieja llega después que la nueva.
    turno(T1, 'c6', msg('c6-1', 'ok', '2026-12-20T12:05:00'), [msg('c6-v2', 'Mejor el martes sale tu pedido', '2026-12-20T12:00:00', 'vendedor')]);
    const c6 = turno(T1, 'c6', msg('c6-2', 'ok', '2026-12-20T12:10:00'), [msg('c6-v1', 'Mañana a las 10 sale tu pedido', '2026-12-20T10:00:00', 'vendedor')]);
    const activo6 = c6.compromisos.filter((c) => c.tipo === 'despacho' && !['sustituido', 'cancelado', 'cumplido'].includes(c.estado));
    C.push(chequeo('desordenados: la promesa vieja que llega tarde no pisa a la nueva (martes)', activo6.length === 1 && activo6[0].fecha === '2026-12-22', JSON.stringify(c6.compromisos)));
    // 7. Dos clientes: la conversación de otro cliente no hereda compromisos.
    const otro = turno(T1, 'c7', msg('c7-1', 'Para lo del envío', '2026-12-19T08:30:00'));
    C.push(chequeo('dos clientes: otra conversación no ve el compromiso de c1', otro.compromisos.length === 0 && !/8:30/.test(otro.texto || '')));
    // 8. Dos empresas: carpeta separada; un estado de otra empresa no se guarda.
    const e2 = turno(T2, 'c1', msg('t2-1', 'Para lo del envío', '2026-12-19T08:30:00'));
    const alm = new AlmacenLocal(dir);
    let rechazo = false;
    try { alm.guardar(T2, 'cx', alm.leer(T1, 'c1')); } catch { rechazo = true; }
    let traversal = false;
    try { alm.leer('..', 'c1'); } catch { traversal = true; }
    C.push(chequeo('dos empresas: la misma conversación en otra empresa no ve nada', e2.compromisos.length === 0 && existsSync(join(dir, T1, 'c1.json')) && existsSync(join(dir, T2, 'c1.json'))));
    C.push(chequeo('el almacén rechaza guardar un estado de otra empresa y rutas «..»', rechazo && traversal));
    // 9. Dos pedidos del mismo cliente.
    const p2 = turno(T1, 'c8', msg('c8-1', 'ok', '2026-12-18T18:00:00'), [msg('c8-v1', 'Mañana a las 8:30 sale tu pedido', '2026-12-18T17:38:00', 'vendedor'), msg('c8-v2', 'Además, el pedido de las gomas sale el lunes', '2026-12-18T17:50:00', 'vendedor')]);
    C.push(chequeo('dos pedidos del mismo cliente: dos despachos abiertos', p2.compromisos.filter((c) => c.tipo === 'despacho' && c.estado !== 'sustituido').length === 2, JSON.stringify(p2.compromisos)));
    // 10. Contradicción entre vendedores (persistida como hecho).
    const k = turno(T1, 'c9', msg('c9-1', 'ok', '2026-12-20T15:00:00'), [msg('c9-v1', 'Mañana a las 9 sale tu pedido', '2026-12-20T10:00:00', 'vendedor'), msg('c9-v2', 'Su pedido sale el martes', '2026-12-20T14:00:00', 'vendedor')]);
    C.push(chequeo('contradicción entre vendedores registrada', k.hechos.includes('contradiccion')));
    // 11. Intervención de un vendedor: el proceso siguiente respeta la pausa.
    turno(T1, 'c10', msg('c10-1', 'Hola, tienen cdi de 5 pines para cg200?', '2026-12-19T10:00:00'));
    const v = turno(T1, 'c10', msg('c10-2', 'Ok me lo llevo', '2026-12-19T10:03:00'), [msg('c10-v', 'Sí lo tenemos, se lo dejo en 600', '2026-12-19T10:01:00', 'vendedor')]);
    C.push(chequeo('vendedor interviene: el proceso siguiente no responde (pausa humana)', v.accion === 'omitir'));
    C.push(chequeo('cada turno corrió en un proceso distinto', pids.size >= 20, `${pids.size} procesos`));
  } finally { rmSync(dir, { recursive: true, force: true }); }
  const res = informar('MEMORIA PERSISTENTE ENTRE PROCESOS', C);
  guardar('memoria-persistente.json', { almacen: 'archivos JSON locales por empresa/conversación (temporal, borrado al terminar)', procesos: pids.size, comprobaciones: C, resumen: res });
  return res;
}
if (process.argv[1] && import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1]).href) { const r = await probarMemoriaPersistente(); console.log(JSON.stringify(r)); if (r.FAIL) process.exitCode = 1; }
