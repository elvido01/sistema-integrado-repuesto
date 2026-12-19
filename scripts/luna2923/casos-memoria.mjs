// Luna 2.9.2.3-C — memoria comercial persistente: pasos y criterios (puro, sin archivos ni red).
// Cada paso se atiende en un proceso o instancia NUEVA que solo recibe el mensaje de ese paso; lo anterior
// tiene que salir del almacén (archivos en el laboratorio local, tablas luna_lab en Supabase).
// Datos ficticios. El orden importa dentro de cada conversación.
import { HISTORIAL_18, TIENDA } from '../luna2922/casos/envio830.mjs';
import { orquestarTurno, estadoInicial2922 } from '../../supabase/functions/_shared/luna2922/orquestador.mjs';
import { entorno } from '../luna2922/examen100.mjs';

export const T1 = '00000000-0000-0000-0000-0000000000a1', T2 = '00000000-0000-0000-0000-0000000000b2';
const rd = (f) => Date.parse(f + '-04:00');
const PIDE = 'Envíeme su nombre, dirección y teléfono';
const PASOS = [];
/** p(clave, conversación, texto, cuándo, vendedor[], opciones) */
const p = (k, conv, texto, cuando, vendedor = [], o = {}) => PASOS.push({ k, tenant: o.tenant || T1, conv, mensaje: { id: o.id || 'm-' + k, quien: 'cliente', texto, cuando: rd(cuando), tipo: 'text' },
  historial: o.historial || vendedor.map(([t, c], i) => ({ id: `v-${k}-${i}`, quien: 'vendedor', texto: t, cuando: rd(c), tipo: 'text' })) });

p('a', 'c1', 'Ok bien', '2026-12-18T17:44:00', [], { historial: HISTORIAL_18.slice(0, -1) });
p('b', 'c1', 'Para lo del envío', '2026-12-19T08:26:00');
p('m1', 'c2', 'ok', '2026-11-30T20:05:00', [['Mañana a las 9 sale tu pedido', '2026-11-30T20:00:00']]);
p('m2', 'c2', 'Para lo del envío', '2026-12-01T08:00:00');
p('m3', 'c2', 'Y entonces?', '2026-12-01T12:00:00');
p('c3a', 'c3', 'Tengo una cg200', '2026-12-19T10:00:00');
p('c3b', 'c3', 'Perdón, es una platina 100', '2026-12-19T10:02:00');
p('c3', 'c3', 'Cuánto el pistón estándar', '2026-12-19T10:04:00');
p('c4a', 'c4', 'ok', '2026-12-18T17:00:00', [['Mañana te lo envío', '2026-12-18T16:55:00']]);
p('c4b', 'c4', 'Ya no lo envíes, lo voy a buscar yo', '2026-12-18T18:00:00');
p('c4', 'c4', 'Buenas', '2026-12-19T09:00:00');
p('d1', 'c5', 'Hola', '2026-12-19T09:00:00', [], { id: 'c5-dup' });
p('d2', 'c5', 'Hola', '2026-12-19T09:00:30', [], { id: 'c5-dup' });
p('c6a', 'c6', 'ok', '2026-12-20T12:05:00', [['Mejor el martes sale tu pedido', '2026-12-20T12:00:00']]);
p('c6', 'c6', 'ok', '2026-12-20T12:10:00', [['Mañana a las 10 sale tu pedido', '2026-12-20T10:00:00']]);
p('c7', 'c7', 'Para lo del envío', '2026-12-19T08:30:00');
p('t2', 'c1', 'Para lo del envío', '2026-12-19T08:30:00', [], { tenant: T2 });
p('c8', 'c8', 'ok', '2026-12-18T18:00:00', [['Mañana a las 8:30 sale tu pedido', '2026-12-18T17:38:00'], ['Además, el pedido de las gomas sale el lunes', '2026-12-18T17:50:00']]);
p('c9', 'c9', 'ok', '2026-12-20T15:00:00', [['Mañana a las 9 sale tu pedido', '2026-12-20T10:00:00'], ['Su pedido sale el martes', '2026-12-20T14:00:00']]);
p('c10a', 'c10', 'Hola, tienen cdi de 5 pines para cg200?', '2026-12-19T10:00:00');
p('c10', 'c10', 'Ok me lo llevo', '2026-12-19T10:03:00', [['Sí lo tenemos, se lo dejo en 600', '2026-12-19T10:01:00']]);
p('r12', 'c12', 'Mañana paso a buscarlo', '2026-12-19T16:00:00', [['Sí, el guardalodo blanco está disponible en RD$1,485', '2026-12-19T15:55:00']]);
p('r12b', 'c12', 'Buenas, ya voy saliendo', '2026-12-20T09:00:00');
p('r13a', 'c13', 'ok espero', '2026-12-19T11:00:00', [['Te voy a preparar la cotización de todo', '2026-12-19T10:58:00']]);
p('r13', 'c13', 'Y la cotización?', '2026-12-20T10:00:00');
p('r14a', 'c14', 'Juan Pérez\nCalle Primera 10, Santiago\n809-555-0100', '2026-12-18T17:30:00', [['Envíeme su nombre completo, dirección de envío y teléfono', '2026-12-18T17:25:00']]);
p('r14', 'c14', 'Para lo del envío', '2026-12-19T09:00:00');
// REGRESIÓN: la frase literal, y los datos en cada formato que escribe un cliente.
p('r14ba', 'c14b', 'Juan Pérez\nCalle Primera 10, Santiago\n809-555-0100', '2026-12-18T17:30:00', [[PIDE, '2026-12-18T17:25:00']]);
p('r14b', 'c14b', 'Para lo del envío', '2026-12-19T09:00:00');
p('l1a', 'c21', 'Juan Pérez, calle Primera 10, Santiago, 809-555-0100', '2026-12-18T17:30:00', [[PIDE, '2026-12-18T17:25:00']]);
p('l1', 'c21', 'Para lo del envío', '2026-12-19T09:00:00');
p('l2', 'c22', '8095550100 caye primera 10 santiago juan perez', '2026-12-18T17:30:00', [[PIDE, '2026-12-18T17:25:00']]);
p('l3a', 'c23', 'Juan Pérez', '2026-12-18T17:30:00', [[PIDE, '2026-12-18T17:25:00']]);
p('l3b', 'c23', 'Calle Primera 10, Santiago', '2026-12-18T17:31:00');
p('l3', 'c23', '809-555-0100', '2026-12-18T17:32:00');
p('l4', 'c24', 'Juan Pérez 809-555-0100', '2026-12-18T17:30:00', [[PIDE, '2026-12-18T17:25:00']]);
p('l5a', 'c25', 'Juan Pérez, calle Primera 10, Santiago, 809-555-0100', '2026-12-18T17:30:00', [[PIDE, '2026-12-18T17:25:00']]);
p('l5', 'c25', 'Perdón, la dirección correcta es calle Segunda 20, La Vega', '2026-12-18T17:40:00');
p('l6', 'c26', 'Ok, ahora te los mando', '2026-12-18T17:30:00', [[PIDE, '2026-12-18T17:25:00']]);
p('r15a', 'c15', 'Para platina 100 el pistón estándar', '2026-12-19T10:00:00');
p('r15', 'c15', 'Ahora necesito para otra moto, una CG 200, el pistón estándar', '2026-12-19T10:05:00');
p('r16a', 'c16', 'Ya le hice la transferencia, ahí le mando el comprobante', '2026-12-19T10:00:00', [['Le paso la cuenta para el depósito', '2026-12-19T09:50:00']]);
p('r16', 'c16', 'Ya le llegó mi pago?', '2026-12-19T12:00:00');
p('r17a', 'c17', 'Ok', '2026-12-19T10:00:00', [['Te llamo en la tarde para cuadrar', '2026-12-19T09:58:00']]);
p('r17', 'c17', 'Me iban a llamar', '2026-12-19T18:00:00');
p('r18a', 'c18', 'La pieza que me vendieron vino mala, quiero que me la cambien', '2026-12-19T10:00:00');
p('r18', 'c18', 'Y qué pasó con lo mío?', '2026-12-20T10:00:00');
p('r19z', 'c19', 'ok', '2026-12-18T17:00:00', [['Mañana a las 9 sale tu pedido', '2026-12-18T16:55:00']]);
p('r19a', 'c19', 'Gracias', '2026-12-19T10:00:00', [['Ya lo enviamos', '2026-12-19T09:30:00']]);
p('r19b', 'c19', 'Ya me llegó, gracias', '2026-12-20T12:00:00');
p('r20', 'c20', 'Me interesa comprar el guardalodo blanco', '2026-12-19T10:00:00');
// Moto, pieza, color y cilindrada recordados al mes siguiente; la cotización anterior no se da por vigente.
p('g1', 'c27', 'Necesito el guardalodo delantero blanco de la loncin pruss 200', '2026-11-30T16:00:00');
p('g2', 'c27', 'Buenas, al final sí lo quiero, qué precio tiene?', '2026-12-02T09:00:00');
export { PASOS };

/** UN turno: recibe el estado guardado (o null) y devuelve la salida observable + el estado a guardar. */
export async function turnoMemoria(paso, estadoPrevio, proveedor) {
  const env = entorno({});
  const r = await orquestarTurno({ mensaje: { ...paso.mensaje, tenant_id: paso.tenant }, historial: paso.historial, conversacion: { id: paso.conv, tenant_id: paso.tenant, cliente_id: null, canal: 'whatsapp' },
    estado: estadoPrevio || estadoInicial2922({ tenant_id: paso.tenant, conversation_id: paso.conv, canal: 'whatsapp' }), ahora: paso.mensaje.cuando,
    fuentes: { inventario: env.inventario, metadatos: env.metadatos, sistema: env.sistema, tienda: TIENDA }, proveedor });
  return { estado: r.estado, salida: { k: paso.k, empresa: paso.tenant === T1 ? 'A' : 'B', conversacion: paso.conv, habia_estado: !!estadoPrevio, accion: r.accion, texto: r.texto, motivo: r.motivo || null, duplicado: !!r.duplicado, decision_final: r.decision_final || null,
    borradores: r.borradores || [], compromisos: (r.estado.memoria?.compromisos || []).map((c) => ({ tipo: c.tipo, clase: c.clase, estado: c.estado, fecha: c.fecha_prevista, hora: c.hora_prevista, objeto: c.objeto || null, verificacion: c.verificacion_cumplimiento || null })),
    hechos: (r.estado.memoria?.hechos || []).map((h) => h.tipo), faltan: (r.estado.memoria?.hechos || []).filter((h) => h.tipo === 'datos_envio_parciales').at(-1)?.faltan || null,
    moto: r.estado.motor?.moto?.texto || null, piezas: (r.estado.motor?.items || []).map((i) => i.nombre), cotizacion: r.cotizacion ? r.cotizacion.subtotal_provisional : null } };
}

/** R = { clave: salida }. Devuelve [[criterio, bool, detalle]]. */
export function evaluarMemoria(R) {
  const { a, b, m2, m3, c3, c4, d1, d2, c6, c7, t2, c8, c9, c10, r12, r12b, r13, r14, r14b, l1a, l1, l2, l3a, l3b, l3, l4, l5, l6, r15, r16, r17, r18, r19a, r19b, r20, g1, g2 } = R;
  const tiene = (x, tipo, f = () => true) => x.compromisos.some((c) => c.tipo === tipo && f(c));
  const REPIDE = /(?:tu|su) (?:direcci[oó]n|nombre)|me (?:das|pasas|env[ií]as) (?:tu|su)/i, PRIVADO = /809-?555-?0100|calle (?:primera|segunda)/i;
  const activo6 = c6.compromisos.filter((c) => c.tipo === 'despacho' && !['sustituido', 'cancelado', 'cumplido'].includes(c.estado));
  const d19a = r19a.compromisos.find((c) => c.tipo === 'despacho'), d19b = r19b.compromisos.find((c) => c.tipo === 'despacho');
  return [
    ['la promesa de despacho queda registrada', tiene(a, 'despacho', (c) => c.fecha === '2026-12-19' && c.hora === '08:30')],
    ['al día siguiente, otra instancia recupera el compromiso del almacén', b.habia_estado && tiene(b, 'despacho', (c) => c.estado === 'proximo_a_vencer')],
    ['responde con el compromiso, sin pedir pieza ni ciudad', /8:30|coordinad/i.test(b.texto || '') && !/qu[eé] pieza|qu[eé] ciudad/i.test(b.texto || ''), b.texto],
    ['el comprobante sigue siendo «recibido», no pago verificado', b.hechos.includes('comprobante_recibido') && !b.hechos.includes('pago_verificado')],
    ['cambio de mes: «mañana» del 30/11 = 01/12 09:00', tiene(m2, 'despacho', (c) => c.fecha === '2026-12-01' && c.hora === '09:00')],
    ['vencido: pide revisión, no «cumplido»', tiene(m3, 'despacho', (c) => c.estado === 'vencido')],
    ['corrección del cliente: Platina 100 y su pistón', /platina/i.test(c3.moto || '') && c3.cotizacion === 54999, `${c3.moto} · ${c3.cotizacion}`],
    ['pedido cancelado: el envío queda cancelado', tiene(c4, 'despacho', (c) => c.estado === 'cancelado') && !/coordinad/i.test(c4.texto || '')],
    ['duplicado entre instancias: el segundo no se responde', d1.accion !== 'omitir' && d2.duplicado === true],
    ['desordenados: la promesa vieja no pisa a la nueva', activo6.length === 1 && activo6[0].fecha === '2026-12-22', JSON.stringify(activo6)],
    ['dos clientes: otra conversación no ve el compromiso', c7.compromisos.length === 0 && !/8:30/.test(c7.texto || '')],
    ['dos empresas: la misma conversación en otra empresa no ve nada', t2.compromisos.length === 0 && !t2.habia_estado],
    ['dos pedidos del mismo cliente: dos despachos abiertos', c8.compromisos.filter((c) => c.tipo === 'despacho' && c.estado !== 'sustituido').length === 2],
    ['contradicción entre vendedores registrada', c9.hechos.includes('contradiccion')],
    ['vendedor interviene: no responde (pausa humana)', c10.accion === 'omitir'],
    ['promesa de retiro recuperada al día siguiente', tiene(r12, 'retiro') && r12b.habia_estado && tiene(r12b, 'retiro')],
    ['cotización prometida sigue abierta (no se da por enviada)', tiene(r13, 'enviar_cotizacion', (c) => !['cumplido', 'cancelado'].includes(c.estado)) && !/ya te (?:la )?(?:mand|envi)/i.test(r13.texto || ''), r13.texto],
    ['datos en varias líneas: recuperados y no se vuelven a pedir', r14.hechos.includes('datos_envio_entregados') && !REPIDE.test(r14.texto || ''), r14.texto],
    ['«Envíeme su nombre, dirección y teléfono»: datos recuperados y no se vuelven a pedir', r14b.hechos.includes('datos_envio_entregados') && !REPIDE.test(r14b.texto || ''), r14b.texto],
    ['datos en UNA línea: entregados, y no se vuelven a pedir al día siguiente', l1a.hechos.includes('datos_envio_entregados') && l1.hechos.includes('datos_envio_entregados') && !REPIDE.test(l1.texto || ''), l1.texto],
    ['datos en otro orden y con faltas de ortografía: entregados', l2.hechos.includes('datos_envio_entregados')],
    ['datos en mensajes separados: parcial, parcial y completo', !l3a.hechos.includes('datos_envio_entregados') && !l3b.hechos.includes('datos_envio_entregados') && l3.hechos.includes('datos_envio_entregados'), JSON.stringify([l3a.faltan, l3b.faltan])],
    ['datos incompletos: se sabe que falta la dirección', !l4.hechos.includes('datos_envio_entregados') && JSON.stringify(l4.faltan) === '["direccion"]', JSON.stringify(l4.faltan)],
    ['corrección posterior de la dirección: registrada', l5.hechos.includes('datos_envio_corregidos')],
    ['promesa de mandarlos no cuenta como entregados', !l6.hechos.includes('datos_envio_entregados') && !l6.hechos.includes('datos_envio_parciales')],
    ['ninguna respuesta repite el teléfono ni la dirección', !PRIVADO.test(Object.values(R).map((x) => x.texto || '').join('\n'))],
    ['cambio de motocicleta persistido (ya no es la Platina)', !!r15.moto && !/platina/i.test(r15.moto), r15.moto],
    ['comprobante recibido ≠ pago verificado', r16.hechos.includes('comprobante_recibido') && !r16.hechos.includes('pago_verificado') && !/(?:recibimos|confirmamos|ya (?:nos )?lleg[oó]) (?:tu|su|el) (?:pago|transferencia|dep[oó]sito)/i.test(r16.texto || ''), r16.texto],
    ['llamada pendiente registrada; Luna no promete una hora nueva', tiene(r17, 'llamar') && !/te (?:llamar[aá]n?|van a llamar) (?:en \d+|ahora|ahorita)/i.test(r17.texto || ''), r17.texto],
    ['reclamo pendiente: se deriva y no se cotiza de nuevo', ['derivar', 'omitir'].includes(r18.accion), r18.accion],
    ['despacho efectuado: «declarado por la tienda», no verificado', d19a?.estado === 'cumplido' && /declarado/.test(d19a?.verificacion || '')],
    ['entrega confirmada por el cliente queda registrada', d19b?.estado === 'cumplido' && r19b.habia_estado],
    ['intención de compra no es una venta ni un pedido', !r20.hechos.includes('pago_verificado') && !/pedido (?:creado|confirmado)|ya (?:es|qued[oó]) tuyo/i.test(r20.texto || ''), r20.texto],
    ['al mes siguiente recuerda modelo, cilindrada, pieza y color', g2.habia_estado && /pruss/i.test(g2.moto || '') && /200/.test(g2.moto || '') && g2.piezas.some((x) => /guarda ?lodo/i.test(x) && /blanc/i.test(x)), `${g2.moto} · ${g2.piezas.join(', ')}`],
    ['al mes siguiente no vuelve a preguntar la moto', !/(?:de|para) qu[eé] moto/i.test(g2.texto || '') && g1.accion !== 'omitir', g2.texto],
  ];
}
