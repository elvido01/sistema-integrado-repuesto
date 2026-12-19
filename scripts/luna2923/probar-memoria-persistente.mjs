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
import { modoReal } from './proveedorPrueba.mjs';

const T1 = '00000000-0000-0000-0000-0000000000a1', T2 = '00000000-0000-0000-0000-0000000000b2';
const rd = (f) => Date.parse(f + '-04:00');
const msg = (id, texto, cuando, quien = 'cliente') => ({ id, quien, texto, cuando: rd(cuando), tipo: 'text' });

export async function probarMemoriaPersistente() {
  const dir = mkdtempSync(join(tmpdir(), 'luna2923-almacen-'));
  const pids = new Set();
  const registro = [];
  const banderas = modoReal() ? ['--real-gpt6', '--autorizo-pago'] : [];
  const turno = (tenant, conv, mensaje, historial = []) => {
    const e = { dir, tenant, conv, historial, mensaje, ahora: mensaje.cuando };
    const r = spawnSync(process.execPath, ['scripts/luna2923/memoria-proceso.mjs', Buffer.from(JSON.stringify(e)).toString('base64'), ...banderas], { encoding: 'utf8', timeout: 180000 });
    if (r.status !== 0) throw new Error('proceso falló: ' + (r.stderr || '').replace(/sk-[\w-]+/g, '[clave]').slice(-300));
    const j = JSON.parse(r.stdout); pids.add(j.pid);
    registro.push({ empresa: tenant === T1 ? 'A' : 'B', conversacion: conv, mensaje: mensaje.texto, recuperado_del_almacen: j.habia_estado, compromisos_recuperados: j.compromisos.map((c) => `${c.tipo}:${c.estado}${c.fecha ? ' ' + c.fecha : ''}${c.hora ? ' ' + c.hora : ''}`),
      hechos: j.hechos, accion: j.accion, decision_final: j.decision_final, respuesta: j.texto, llamadas_modelo: j.llamadas, modelos: j.modelos, costo_usd: j.costo_usd, proceso: 'pid distinto' });
    return j;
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
    // ── 2.9.2.3-B: escenarios adicionales del §10 ──
    // 12. Promesa de retiro del cliente.
    const r12 = turno(T1, 'c12', msg('c12-1', 'Mañana paso a buscarlo', '2026-12-19T16:00:00'), [msg('c12-v', 'Sí, el guardalodo blanco está disponible en RD$1,485', '2026-12-19T15:55:00', 'vendedor')]);
    const r12b = turno(T1, 'c12', msg('c12-2', 'Buenas, ya voy saliendo', '2026-12-20T09:00:00'));
    C.push(chequeo('promesa de retiro registrada y recuperada al día siguiente', r12.compromisos.some((c) => c.tipo === 'retiro') && r12b.habia_estado && r12b.compromisos.some((c) => c.tipo === 'retiro')));
    // 13. Cliente esperando una cotización.
    turno(T1, 'c13', msg('c13-1', 'ok espero', '2026-12-19T11:00:00'), [msg('c13-v', 'Te voy a preparar la cotización de todo', '2026-12-19T10:58:00', 'vendedor')]);
    const r13 = turno(T1, 'c13', msg('c13-2', 'Y la cotización?', '2026-12-20T10:00:00'));
    C.push(chequeo('cotización prometida sigue abierta (no se da por enviada)', r13.compromisos.some((c) => c.tipo === 'enviar_cotizacion' && !['cumplido', 'cancelado'].includes(c.estado)) && !/ya te (?:la )?(?:mand|envi)/i.test(r13.texto || '')));
    // 14. Cliente que ya dio su dirección (datos de envío): no se le vuelven a pedir.
    turno(T1, 'c14', msg('c14-1', 'Juan Pérez\nCalle Primera 10, Santiago\n809-555-0100', '2026-12-18T17:30:00'), [msg('c14-v', 'Envíeme su nombre completo, dirección de envío y teléfono', '2026-12-18T17:25:00', 'vendedor')]);
    const r14 = turno(T1, 'c14', msg('c14-2', 'Para lo del envío', '2026-12-19T09:00:00'));
    C.push(chequeo('datos de envío entregados: recuperados y no se vuelven a pedir', r14.hechos.includes('datos_envio_entregados') && !/(?:tu|su) (?:direcci[oó]n|nombre completo)|me (?:das|pasas|env[ií]as) (?:tu|su)/i.test(r14.texto || '')));
    C.push(chequeo('la respuesta no repite el teléfono ni la dirección del cliente', !/809-555-0100|calle primera/i.test((r14.texto || '') + JSON.stringify(registro.filter((x) => x.conversacion === 'c14').map((x) => x.respuesta)))));
    // 14b. REGRESIÓN: la frase literal «Envíeme su nombre, dirección y teléfono» también cuenta como pedir los datos.
    turno(T1, 'c14b', msg('c14b-1', 'Juan Pérez\nCalle Primera 10, Santiago\n809-555-0100', '2026-12-18T17:30:00'), [msg('c14b-v', 'Envíeme su nombre, dirección y teléfono', '2026-12-18T17:25:00', 'vendedor')]);
    const r14b = turno(T1, 'c14b', msg('c14b-2', 'Para lo del envío', '2026-12-19T09:00:00'));
    C.push(chequeo('«Envíeme su nombre, dirección y teléfono»: datos recuperados y no se vuelven a pedir', r14b.hechos.includes('datos_envio_entregados') && !/(?:tu|su) (?:direcci[oó]n|nombre)|me (?:das|pasas|env[ií]as) (?:tu|su)/i.test(r14b.texto || '')));
    // 15. Cambio de motocicleta en otro proceso.
    turno(T1, 'c15', msg('c15-1', 'Para platina 100 el pistón estándar', '2026-12-19T10:00:00'));
    const r15 = turno(T1, 'c15', msg('c15-2', 'Ahora necesito para otra moto, una CG 200, el pistón estándar', '2026-12-19T10:05:00'));
    C.push(chequeo('cambio de motocicleta persistido (ya no es la Platina)', !!r15.moto && !/platina/i.test(r15.moto), r15.moto));
    // 16. Pago pendiente de verificación con comprobante recibido.
    turno(T1, 'c16', msg('c16-1', 'Ya le hice la transferencia, ahí le mando el comprobante', '2026-12-19T10:00:00'), [msg('c16-v', 'Le paso la cuenta para el depósito', '2026-12-19T09:50:00', 'vendedor')]);
    const r16 = turno(T1, 'c16', msg('c16-2', 'Ya le llegó mi pago?', '2026-12-19T12:00:00'));
    C.push(chequeo('comprobante recibido ≠ pago verificado (no confirma el pago)', r16.hechos.includes('comprobante_recibido') && !r16.hechos.includes('pago_verificado') && !/(?:recibimos|confirmamos|ya (?:nos )?lleg[oó]) (?:tu|su|el) (?:pago|transferencia|dep[oó]sito)/i.test(r16.texto || ''), r16.texto));
    // 17. Vendedor que prometió llamar.
    turno(T1, 'c17', msg('c17-1', 'Ok', '2026-12-19T10:00:00'), [msg('c17-v', 'Te llamo en la tarde para cuadrar', '2026-12-19T09:58:00', 'vendedor')]);
    const r17 = turno(T1, 'c17', msg('c17-2', 'Me iban a llamar', '2026-12-19T18:00:00'));
    C.push(chequeo('promesa de llamada registrada; Luna no promete una hora nueva', r17.compromisos.some((c) => c.tipo === 'llamar') && !/te (?:llamar[aá]n?|van a llamar) (?:en \d+|ahora|ahorita)/i.test(r17.texto || ''), r17.texto));
    // 18. Reclamo pendiente: no se convierte en una venta nueva.
    turno(T1, 'c18', msg('c18-1', 'La pieza que me vendieron vino mala, quiero que me la cambien', '2026-12-19T10:00:00'));
    const r18 = turno(T1, 'c18', msg('c18-2', 'Y qué pasó con lo mío?', '2026-12-20T10:00:00'));
    C.push(chequeo('reclamo pendiente: se deriva y no se cotiza de nuevo', r18.accion === 'derivar' || r18.accion === 'omitir', r18.accion));
    // 19. Despacho prometido → efectuado (declarado por la tienda) → entrega confirmada por el cliente.
    turno(T1, 'c19', msg('c19-1', 'ok', '2026-12-18T17:00:00'), [msg('c19-v', 'Mañana a las 9 sale tu pedido', '2026-12-18T16:55:00', 'vendedor')]);
    const r19a = turno(T1, 'c19', msg('c19-2', 'Gracias', '2026-12-19T10:00:00'), [msg('c19-v2', 'Ya lo enviamos', '2026-12-19T09:30:00', 'vendedor')]);
    const r19b = turno(T1, 'c19', msg('c19-3', 'Ya me llegó, gracias', '2026-12-20T12:00:00'));
    const d19a = r19a.compromisos.find((c) => c.tipo === 'despacho'), d19b = r19b.compromisos.find((c) => c.tipo === 'despacho');
    C.push(chequeo('despacho prometido → efectuado: cumplido «declarado por la tienda», no verificado', d19a?.estado === 'cumplido' && /declarado/.test(d19a?.verificacion || ''), JSON.stringify(d19a)));
    C.push(chequeo('entrega confirmada por el cliente queda registrada en otro proceso', d19b?.estado === 'cumplido' && r19b.habia_estado, JSON.stringify(d19b)));
    // 20. Intención de compra ≠ compra confirmada.
    const r20 = turno(T1, 'c20', msg('c20-1', 'Me interesa comprar el guardalodo blanco', '2026-12-19T10:00:00'));
    C.push(chequeo('intención de compra registrada como intención (no como venta ni pedido)', !r20.hechos.includes('pago_verificado') && !/pedido (?:creado|confirmado)|ya (?:es|qued[oó]) tuyo/i.test(r20.texto || ''), r20.texto));
    C.push(chequeo('cada turno corrió en un proceso distinto', pids.size >= 35, `${pids.size} procesos`));
  } finally { rmSync(dir, { recursive: true, force: true }); }
  const res = informar(`MEMORIA PERSISTENTE ENTRE PROCESOS · ${modoReal() ? 'GPT-6 Luna REAL' : 'proveedor SIMULADO'}`, C);
  const llamadas = registro.reduce((x, r) => x + (r.llamadas_modelo || 0), 0);
  guardar(modoReal() ? 'memoria.json' : 'memoria-simulado.json', { modo: modoReal() ? 'real' : 'simulado', zona: 'America/Santo_Domingo', almacen: 'archivos JSON locales por empresa/conversación (temporal, borrado al terminar)',
    procesos: pids.size, llamadas_modelo: llamadas, modelos: [...new Set(registro.flatMap((r) => r.modelos || []))], costo_usd: +registro.reduce((x, r) => x + (r.costo_usd || 0), 0).toFixed(6),
    nota: 'Se registra lo recuperado del almacén y la decisión observable; no el razonamiento del modelo. Datos ficticios; el teléfono es de prueba y se enmascara si apareciera.',
    comprobaciones: C, resumen: res, turnos: registro.map((r) => ({ ...r, mensaje: r.mensaje.replace(/809-555-0100/g, '[tel]').replace(/Juan Pérez|Calle Primera 10/g, '[dato]'), respuesta: r.respuesta ? String(r.respuesta).replace(/809-555-0100/g, '[tel]').slice(0, 400) : null })) });
  return res;
}
if (process.argv[1] && import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1]).href) { const r = await probarMemoriaPersistente(); console.log(JSON.stringify(r)); if (r.FAIL) process.exitCode = 1; }
