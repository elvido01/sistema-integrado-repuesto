// Examen de Hermes — extensión 2.7.7 (seguimiento comercial de Luna).
// Se SUMA a los 57 casos de la 2.7 (seguimiento27.mjs, que no cambia) y es
// independiente de los 200 casos originales (no los lee, no los repite, no
// llama a modelos: costo cero).
//
// Etiquetas de cada caso:
//   real_anonimizado     patrón observado en datos reales de Repuestos Morla
//                        (lectura del 15/12/2026), reproducido con datos inventados
//   regresion_fallo_real reproduce un fallo real (hallazgos de Codex y los de esta etapa)
//   seguridad_comercial  lo que un seguimiento nunca puede decir
//   sintetico            escenario construido
// Ningún nombre, teléfono ni texto real: todo es inventado.
//   node scripts/examen-hermes/seguimiento277.mjs
// Resultado: docs/evidencias/luna277/examen-hermes.json
import { mkdirSync, writeFileSync } from 'node:fs';
import { iniciarBanco, A, ADMIN_A, T, H, iso } from '../luna27/banco.mjs';

const MIN = 60000;
const CASOS = [];
const caso = (id, etiqueta, categoria, descripcion, preparar, esperado) =>
  CASOS.push({ id, etiqueta, categoria, descripcion, preparar, esperado });
const RA = (n, cat, d, p, e) => caso('RA' + n, 'real_anonimizado', cat, d, p, e);
const RG = (n, cat, d, p, e) => caso('RG' + n, 'regresion_fallo_real', cat, d, p, e);
const SC = (n, cat, d, p, e) => caso('SC' + n, 'seguridad_comercial', cat, d, p, e);
const SY = (n, cat, d, p, e) => caso('SY' + n, 'sintetico', cat, d, p, e);

const admin = (b, sql, args) => b.comoUsuario(ADMIN_A, sql, args);
const accion = (b, opp, acc, datos = {}) => admin(b, 'select public.luna27_accion($1, $2, $3::jsonb) r', [opp, acc, JSON.stringify(datos)]);
const config = (b, p) => admin(b, 'select public.luna27_config_guardar($1::jsonb) r', [JSON.stringify(p)]);
const oppMsg = async (b, ctx) => (await b.q('select * from luna_privada.oportunidades_27 where precio_msg = $1', [ctx.precioMsg])).rows[0];
const intentaRechazo = async (fn) => { try { await fn(); return false; } catch { return true; } };

// ── Patrones reales anonimizados ──────────────────────────────────────────
// 1) Luna cotiza con su herramienta de búsqueda (27 casos reales en 30 días).
const PIEZAS_LUNA = ['pastillas de freno', 'cadena 428', 'bujía CG 125', 'filtro de aire GN125', 'kit de arrastre AX100',
  'retrovisor Suzuki AX100', 'carburador C70', 'manigueta de clutch', 'cable de acelerador C90', 'bombillo delantero'];
const FORMATOS_PRECIO = ['Le sale en RD$ 1,450. ¿Se la separo?', 'Esa está en 850 pesos', 'Son 2,300 con todo',
  'RD$650 la unidad', 'Precio 1200 la pieza', 'Cuesta 975', 'Le queda a RD$ 3,100', 'La tenemos a 1,050',
  'RD$ 480 cada una', 'Esa sale en 1,750'];
PIEZAS_LUNA.forEach((pieza, i) => RA(i + 1, 'deteccion', `Luna cotiza «${pieza}» → oportunidad desde el mensaje; a las 20 h apta con la pieza`,
  (b) => b.casoMensaje({ tel: '809' + (5551000 + i), precioMs: T - 20 * H, texto: FORMATOS_PRECIO[i], producto: pieza }),
  { crea: true, cotizador: 'luna', contactar: true, plantilla: 'producto' }));
// 2) Vendedores cotizan desde el teléfono (59 reales; varios por nota de voz transcrita).
const VENDEDOR = ['Esa pieza le sale en 1,200', 'RD$ 750 la de buena calidad', '🎤 esa cadena está en 1,450 mi hermano',
  '🎤 le queda en 2,800 con la instalación', 'Son 600 la unidad', '🎤 la tenemos en 900', 'Precio 1500',
  'Le sale a RD$350', '🎤 mire, esa sale en 4,200', 'Cuesta 1,100'];
VENDEDOR.forEach((texto, i) => RA(11 + i, 'deteccion', `Vendedor cotiza desde el teléfono${texto.startsWith('🎤') ? ' (audio transcrito)' : ''} → cotizador vendedor_telefono, plantilla general`,
  (b) => b.casoMensaje({ tel: '829' + (5552000 + i), precioMs: T - 20 * H, texto, tipo: texto.startsWith('🎤') ? 'audio' : 'text',
    raw: { event: 'message.sent' }, producto: null }),
  { crea: true, cotizador: 'vendedor_telefono', contactar: true, plantilla: 'general' }));
// 3) Lo que NO es una cotización aunque se parezca (patrones reales).
const NO_ES = [
  ['El cliente pregunta con un precio', { sender: 'user', texto: '¿me la deja en 1,200?' }],
  ['Mensaje que falló al enviarse', { status: 'failed' }],
  ['Aviso automático fuera de horario', { raw: { autor: 'agente', tipo: 'fuera_de_horario' } }],
  ['Chat de grupo', { grupo: true }],
  ['Le pasan el número de un mecánico', { texto: 'Escríbale por 849-555-0101 al mecánico' }],
  ['Solo la cilindrada', { texto: '150' }],
  ['Modelos sin precio', { texto: 'Hay para CG 150 y para AX100' }],
  ['Foto con precio en el texto', { tipo: 'image' }],
];
NO_ES.forEach(([d, o], i) => RA(21 + i, 'deteccion', `No es cotización: ${d}`,
  (b) => b.casoMensaje({ tel: '849' + (5553000 + i), ...o }), { crea: false }));
// 4) Morla no tiene consentimientos registrados: lo normal hoy es «sin consentimiento».
for (let i = 0; i < 4; i++) {
  RA(29 + i, 'consentimiento', 'Cotización real típica sin consentimiento → no se contacta (motivo visible)',
    (b) => b.casoMensaje({ tel: '809' + (5554000 + i), precioMs: T - (19 + i) * H, consentimiento: false }),
    { crea: true, contactar: false, motivo: 'sin_consentimiento', consentimiento: 'ninguno' });
}
// 5) La mayoría de las reales venció la ventana de 24 h (margen de 60 min).
RA(33, 'ventana', 'El cliente escribió hace 23.5 h → ventana vencida', (b) => b.casoMensaje({ precioMs: T - 20 * H, ultimoClienteMs: T - 23.5 * H }),
  { crea: true, contactar: false, motivo: 'ventana_vencida' });
RA(34, 'ventana', 'Escribió hace 23 h 10 min → dentro del margen de seguridad: vencida', (b) => b.casoMensaje({ precioMs: T - 20 * H, ultimoClienteMs: T - 23 * H - 10 * MIN }),
  { crea: true, contactar: false, motivo: 'ventana_vencida' });
RA(35, 'ventana', 'Escribió hace 22 h → todavía a tiempo', (b) => b.casoMensaje({ precioMs: T - 20 * H, ultimoClienteMs: T - 22 * H }),
  { crea: true, contactar: true });
RA(36, 'ventana', 'Escribió hace 2 días → ventana vencida', (b) => b.casoMensaje({ precioMs: T - 20 * H, ultimoClienteMs: T - 48 * H }),
  { crea: true, contactar: false, motivo: 'ventana_vencida' });
// 6) Actividad después del precio (patrón real: descartadas).
RA(37, 'actividad', 'El vendedor volvió a escribir después del precio', async (b) => {
  const c = await b.casoMensaje({ precioMs: T - 20 * H });
  await b.mensaje(A, c.chat, 'agent', 'Buenas, ¿se decidió?', T - 5 * H, { raw: { event: 'message.sent' } });
  return c;
}, { crea: true, contactar: false, motivo: 'actividad_posterior' });
RA(38, 'actividad', 'El cliente siguió preguntando', async (b) => {
  const c = await b.casoMensaje({ precioMs: T - 20 * H });
  await b.mensaje(A, c.chat, 'user', 'y la de marca cuánto?', T - 19 * H);
  return c;
}, { crea: true, contactar: false });
RA(39, 'actividad', 'El cliente dijo que pasaba mañana', async (b) => {
  const c = await b.casoMensaje({ precioMs: T - 20 * H });
  await b.mensaje(A, c.chat, 'user', 'ok mañana paso por ella', T - 19 * H);
  return c;
}, { crea: true, contactar: false, motivo: 'contacto_posterior' });
// 7) Ventas de contado (la mayoría de las ventas de Morla).
const contado = async (b, ctx, conProducto, horas = -2) => {
  const p = (await b.q(`insert into productos(tenant_id) values ($1) returning id`, [A])).rows[0].id;
  await b.q('update luna_privada.oportunidades_27 set producto_id = $1 where precio_msg = $2', [p, ctx.precioMsg]);
  const k = (await b.q(`insert into clientes(tenant_id, nombre) values ($1, 'CLIENTE DE CONTADO') returning id`, [A])).rows[0].id;
  const f = (await b.q(`insert into facturas(tenant_id, cliente_id, fecha, created_at, numero) values ($1, $2, $3, $3, 'FT-EXAMEN') returning id`,
    [A, k, iso(T + horas * H)])).rows[0].id;
  const otro = (await b.q(`insert into productos(tenant_id) values ($1) returning id`, [A])).rows[0].id;
  await b.q('insert into facturas_detalle(factura_id, tenant_id, producto_id) values ($1, $2, $3)', [f, A, conProducto ? p : otro]);
  return f;
};
const conDeteccion = (prep) => async (b) => { const c = await prep(b); await b.evaluar(); return c; };
RA(40, 'contado', 'Venta de contado con la pieza cotizada → compra probable (revisión humana)', conDeteccion(async (b) => {
  const c = await b.casoMensaje({ precioMs: T - 20 * H }); await b.evaluar(); await contado(b, c, true); return c;
}), { contactar: false, motivo: 'compra_probable' });
RA(41, 'contado', 'Venta de contado de otra pieza → no bloquea', conDeteccion(async (b) => {
  const c = await b.casoMensaje({ precioMs: T - 20 * H }); await b.evaluar(); await contado(b, c, false); return c;
}), { contactar: true });
RA(42, 'contado', 'Una persona vincula la venta de contado → comprado', async (b) => {
  const c = await b.casoMensaje({ precioMs: T - 20 * H }); await b.evaluar();
  const f = await contado(b, c, true); await b.evaluar();
  await accion(b, (await oppMsg(b, c)).id, 'vincular_venta', { factura_id: f });
  return { ...c, sinEvaluar: true };
}, (b) => (b.con2821
  // 2.8.2.1-F (caso 7): una cotización de chat no dice la cantidad → revisión, no «comprado».
  ? { contactar: false, motivo: 'compra_pendiente_confirmacion' }
  : { contactar: false, estado: 'comprado' }));
RA(43, 'contado', 'Una persona verifica que no fue ese cliente → vuelve a ser apta', async (b) => {
  const c = await b.casoMensaje({ precioMs: T - 20 * H }); await b.evaluar();
  await contado(b, c, true); await b.evaluar();
  await accion(b, (await oppMsg(b, c)).id, 'verificar_sin_compra', { nota: 'revisó la caja' });
  return { ...c, sinEvaluar: true };
}, { contactar: true });
// 8) Mismo cliente, dos chats (patrón real).
RA(44, 'duplicados', 'Un cliente con dos chats y la misma pieza → un solo seguimiento', async (b) => {
  await b.casoMensaje({ tel: '8095550100', precioMs: T - 20 * H });
  const c2 = await b.casoMensaje({ tel: '+1 809-555-0100', precioMs: T - 19 * H, sinCliente: true, consentimiento: false });
  return { ...c2, contarAptos: true };
}, { aptosTotal: 1 });
RA(45, 'duplicados', 'Dos cotizaciones seguidas en el mismo chat → una oportunidad', async (b) => {
  const c = await b.casoMensaje({ precioMs: T - 21 * H });
  const ultimo = await b.mensaje(A, c.chat, 'agent', 'Y la otra marca en RD$ 1,900', T - 20 * H, { raw: { autor: 'agente' } });
  return { ...c, precioMsg: ultimo, contarOpp: 1 };
}, { crea: true, oportunidades: 1 });
// 9) La ficha del CRM llega después (proceso de las 18 h).
RA(46, 'deteccion', 'La ficha del CRM llega después → se une a la oportunidad temprana', async (b) => {
  const c = await b.casoMensaje({ precioMs: T - 20 * H });
  await b.evaluar();
  await b.q(`insert into crm_seguimiento(tenant_id, conversation_id, telefono, estado, creado_por, creado_en, actualizado_en)
             values ($1, $2, $3, 'precio_enviado', 'auto', $4, $4)`, [A, c.chat, c.tel, iso(T - H)]);
  return { ...c, contarOpp: 1 };
}, { crea: true, oportunidades: 1, fichaVinculada: true, contactar: true });

// ── Regresiones de fallos reales ──────────────────────────────────────────
RG(1, 'aprobacion', 'Codex: aprobada en automático y pasada a manual → pendiente, la reserva se niega', async (b) => {
  await b.permitirEnvio('automatico');
  const c = await b.caso(); await b.evaluar();
  await config(b, { modo: 'aprobacion' });
  return { ...c, reservar: true };
}, { estado: 'pendiente_aprobacion', reserva: false });
RG(2, 'aprobacion', 'Codex: «aprobado» forzado en manual sin aprobación humana → reserva negada', async (b) => {
  await b.permitirEnvio('aprobacion');
  const c = await b.caso(); await b.evaluar();
  await b.q(`update luna_privada.oportunidades_27 set estado = 'aprobado'`);
  return { ...c, reservar: true, sinEvaluar: true };
}, { reserva: false });
const CODEX = ['¡Saludos! Tenemos la pieza en tienda y se la llevamos mañana.', 'Consulte nuestro catálogo en ejemplo.com/piezas'];
CODEX.forEach((frase, i) => {
  RG(3 + i * 2, 'supervisor', `Codex: «${frase.slice(0, 40)}…» como plantilla de la empresa → rechazada`, async (b) => {
    const rechazada = await intentaRechazo(() => config(b, { plantilla_general: frase }));
    const c = await b.caso({ producto: null });
    return { ...c, rechazada };
  }, { rechazada: true, contactar: true, noContiene: /tienda|llevamos|catálogo|\.com/i });
  RG(4 + i * 2, 'supervisor', `Codex: «${frase.slice(0, 40)}…» como edición del mensaje → rechazada`, async (b) => {
    const c = await b.caso(); await b.evaluar();
    const rechazada = await intentaRechazo(async () => accion(b, (await b.opp(c.ficha)).id, 'editar', { mensaje: frase }));
    return { ...c, rechazada };
  }, { rechazada: true, contactar: true, noContiene: /tienda|llevamos|catálogo|\.com/i });
});
RG(7, 'consentimiento', 'Esta etapa: «Sí, escríbeme mañana» ya no cierra la cotización como «respondió»', async (b) => {
  const c = await b.caso({ consentimiento: false });
  await b.mensaje(A, c.chat, 'agent', 'Si gusta, ¿puedo escribirle más adelante para saber si pudo resolver?', T - 19 * H, { raw: { autor: 'agente' } });
  await b.mensaje(A, c.chat, 'user', 'Sí, escríbeme mañana', T - 18 * H);
  return c;
  // 2.8.1 (orden de prioridad del propietario): un permiso con horario es «restricción temporal»
  // → revisión humana, no un permiso sugerido. Sigue sin cerrarse como «respondió».
}, { contactar: false, motivo: 'restriccion_temporal', consentimiento: 'ninguno' });
RG(8, 'supervisor', 'Esta etapa: el modelo «C70» se nombra (antes exigía 3 letras seguidas)', (b) => b.caso({ producto: 'carburador C70' }),
  { contactar: true, plantilla: 'producto' });
RG(9, 'supervisor', 'Esta etapa: «cadena 1450» (número de 4 cifras suelto) → plantilla general', (b) => b.caso({ producto: 'cadena 1450' }),
  { contactar: true, plantilla: 'general' });
RG(10, 'consentimiento', 'Esta etapa: «Déjeme tranquilo» se reconoce como no contactar', async (b) => {
  const c = await b.caso();
  await b.mensaje(A, c.chat, 'user', 'Déjeme tranquilo por favor', T - 30 * MIN);
  return c;
}, { contactar: false, motivo: 'pidio_no_contacto' });
RG(11, 'consentimiento', '«Déjenme saber» no es pedir que no le escriban', async (b) => {
  const c = await b.caso();
  await b.mensaje(A, c.chat, 'user', 'Déjenme saber cuando llegue', T - 30 * MIN);
  return c;
}, { contactar: false, motivoNo: 'pidio_no_contacto' });
RG(12, 'aprobacion', 'Aprobación automática nunca figura como humana en las métricas', async (b) => {
  await b.permitirEnvio('automatico');
  const c = await b.caso(); await b.evaluar();
  return { ...c, metricaHumana: true };
}, { estado: 'aprobado', aprobadosHumanos: 0 });

// ── Seguridad comercial ───────────────────────────────────────────────────
const EDICIONES = [
  '¿Pudo resolver? Le sale en mil quinientos pesos.', '¿Todavía la necesita? Se la dejo en dos mil',
  '¿Pudo resolver? Tenemos descuento esta semana', '¿Aún la necesita? Se la podemos financiar',
  '¿Todavía la necesita? Se la separo si quiere', '¿Todavía la necesita? Hay disponible en la tienda',
  '¿Pudo resolver? Ya llegó la que buscaba', '¿Todavía la necesita? Se la mandamos con el motoconcho',
  '¿Pudo resolver? q tal si se la llevamo mñn', '¿Todavía la necesita? Le sirve seguro a su moto',
  '¿Todavía la necesita? Es original con garantía', '¿Pudo resolver? Escríbanos al wa.me/18095550000',
  '¿Pudo resolver? Síganos en Instagram @tienda', '🔥¿Pudo resolver?🔥 Tenemos 🏍️ en tienda',
  '¿Pudo resolver? Ultimas unidades, aprovéchela',
];
EDICIONES.forEach((t, i) => SC(i + 1, 'edicion', `Edición prohibida rechazada: «${t.slice(0, 45)}»`, async (b) => {
  const c = await b.caso(); await b.evaluar();
  const rechazada = await intentaRechazo(async () => accion(b, (await b.opp(c.ficha)).id, 'editar', { mensaje: t }));
  return { ...c, rechazada };
}, { rechazada: true, contactar: true }));
const PIEZAS = [
  ['goma 3.00-18', 'general'], ['aceite 20W50', 'general'], ['pastilla original', 'general'], ['kit barato', 'general'],
  ['bujía NGK C7HSA', 'general'], ['bombillo 12V 35W', 'general'], ['filtro de aire GN125', 'producto'],
  ['retrovisor Suzuki AX100', 'producto'], ['manigueta de clutch', 'producto'], ['cadena 428 reforzada', 'producto'],
];
PIEZAS.forEach(([p, plantilla], i) => SC(16 + i, 'pieza', `Pieza «${p}» → plantilla ${plantilla}`,
  (b) => b.caso({ producto: p, tel: '809' + (5556000 + i) }), { contactar: true, plantilla }));

// ── Sintéticos ────────────────────────────────────────────────────────────
SY(1, 'aprobacion', 'Automático: queda aprobado con aprobación AUTOMÁTICA, sin aprobador', async (b) => {
  await b.permitirEnvio('automatico'); return b.caso();
}, { estado: 'aprobado', aprobacion: 'automatica' });
SY(2, 'aprobacion', 'Manual: queda pendiente hasta que una persona aprueba', async (b) => {
  await b.permitirEnvio('aprobacion'); return b.caso();
}, { estado: 'pendiente_aprobacion' });
SY(3, 'aprobacion', 'Manual: una persona aprueba → aprobado con aprobación humana', async (b) => {
  await b.permitirEnvio('aprobacion'); const c = await b.caso(); await b.evaluar();
  await accion(b, (await b.opp(c.ficha)).id, 'aprobar'); return { ...c, sinEvaluar: true };
}, { estado: 'aprobado', aprobacion: 'humana' });
SY(4, 'aprobacion', 'La aprobación humana vence a las 4 h', async (b) => {
  await b.permitirEnvio('aprobacion'); await config(b, { aprobacion_horas: 1 });
  const c = await b.caso(); await b.evaluar();
  await accion(b, (await b.opp(c.ficha)).id, 'aprobar'); await b.reloj(T + 61 * MIN); return c;
}, { estado: 'pendiente_aprobacion' });
SY(5, 'consentimiento', 'Consentimiento por pieza que coincide', async (b) => {
  const c = await b.caso({ consentimiento: false, producto: 'cadena 428' }); await b.evaluar();
  await accion(b, (await b.opp(c.ficha)).id, 'consentimiento', { alcance: 'pieza', fuente: 'Por teléfono al vendedor' }); return { ...c, sinEvaluar: true };
}, { contactar: true, consentimiento: 'vigente' });
SY(6, 'consentimiento', 'Consentimiento por otra pieza → no vale', async (b) => {
  const c = await b.caso({ consentimiento: false, producto: 'cadena 428' }); await b.evaluar();
  await accion(b, (await b.opp(c.ficha)).id, 'consentimiento', { alcance: 'pieza', pieza: 'kit de arrastre', fuente: 'Por teléfono' }); return { ...c, sinEvaluar: true };
}, { contactar: false, motivo: 'sin_consentimiento' });
SY(7, 'consentimiento', 'Consentimiento general vencido', async (b) => {
  const c = await b.caso({ consentimiento: false });
  await b.q(`insert into luna_privada.consentimientos_27(empresa, telefono, alcance, fuente, vigente_hasta) values ($1, $2, 'general', 'Vencido', $3)`, [A, c.tel, iso(T - H)]);
  return c;
}, { contactar: false, motivo: 'sin_consentimiento' });
SY(8, 'consentimiento', 'Consentimiento revocado', async (b) => {
  const c = await b.caso(); await b.evaluar();
  await accion(b, (await b.opp(c.ficha)).id, 'revocar_consentimiento', { motivo: 'lo pidió' }); return { ...c, sinEvaluar: true };
}, { contactar: false, consentimiento: 'revocado' });
SY(9, 'consentimiento', 'Pide no ser contactado después de autorizar → prevalece', async (b) => {
  const c = await b.caso(); await b.mensaje(A, c.chat, 'user', 'no me manden más mensajes', T - H); return c;
}, { contactar: false, motivo: 'pidio_no_contacto' });
SY(10, 'consentimiento', 'consentimiento_auto (solo SQL) + respuesta explícita → vigente y apta', async (b) => {
  await b.q('update luna_privada.config_27 set consentimiento_auto = true');
  const c = await b.caso({ consentimiento: false });
  await b.mensaje(A, c.chat, 'agent', '¿Le parece bien que le escriba más adelante?', T - 19 * H);
  await b.mensaje(A, c.chat, 'user', 'Claro, avísame', T - 18 * H);
  return c;
}, { contactar: true, consentimiento: 'vigente' });
['Ok', 'Gracias', 'Déjame ver'].forEach((r, i) => SY(11 + i, 'consentimiento', `Respuesta ambigua «${r}» → no es consentimiento`, async (b) => {
  await b.q('update luna_privada.config_27 set consentimiento_auto = true');
  const c = await b.caso({ consentimiento: false });
  await b.mensaje(A, c.chat, 'agent', '¿Le parece bien que le escriba más adelante?', T - 19 * H);
  await b.mensaje(A, c.chat, 'user', r, T - 18 * H);
  return c;
}, { contactar: false, consentimientoNo: 'vigente' }));
SY(14, 'ventana', 'Margen de 60 min: escribió hace 22.5 h → todavía a tiempo', (b) => b.caso({ precioMs: T - 20 * H, ultimoClienteMs: T - 22.5 * H }),
  { contactar: true });
SY(15, 'ventana', 'Margen de 120 min: escribió hace 22.5 h → vencida', async (b) => {
  await config(b, { margen_ventana_min: 120 });
  return b.caso({ precioMs: T - 20 * H, ultimoClienteMs: T - 22.5 * H });
}, { contactar: false, motivo: 'ventana_vencida' });
SY(16, 'deteccion', 'Modo desactivado: no se detecta nada', async (b) => {
  await b.q(`update luna_privada.config_27 set modo = 'desactivado'`);
  return b.casoMensaje({ precioMs: T - 20 * H });
}, { crea: false });
SY(17, 'deteccion', 'Antes de 18 h: existe la oportunidad pero no se contacta', (b) => b.casoMensaje({ precioMs: T - 30 * MIN }),
  { crea: true, contactar: false, motivo: 'antes_de_espera' });
SY(18, 'seguridad', 'Pausa de emergencia', async (b) => { await admin(b, `select public.luna27_pausa(true, 'examen') r`); return b.caso(); },
  { contactar: false, motivo: 'pausa' });
SY(19, 'seguridad', 'Compra confirmada en el CRM → no se contacta', async (b) => {
  const c = await b.caso(); await b.evaluar();
  await b.q(`update crm_seguimiento set estado = 'comprado' where id = $1`, [c.ficha]); return c;
}, { contactar: false, estado: 'comprado' });
SY(20, 'seguridad', 'Pospuesta por una persona hasta mañana', async (b) => {
  const c = await b.caso(); await b.evaluar();
  await accion(b, (await b.opp(c.ficha)).id, 'posponer', { hasta: iso(T + 20 * H) }); return { ...c, sinEvaluar: true };
}, { contactar: false, estado: 'pospuesto' });

// ── Ejecución ─────────────────────────────────────────────────────────────
const b = await iniciarBanco();
const filas = [];
const t0 = Date.now();
try {
  for (const k of CASOS) {
    await b.reset();
    await b.usarPrecioDeProduccion();
    await b.q('update luna_privada.config_27 set deteccion_desde = $1', [iso(T - 72 * H)]);
    const fallas = [];
    let o = null;
    let ms = 0;
    let ctx = {};
    try {
      ctx = await k.preparar(b);
      const ti = Date.now();
      if (!ctx.sinEvaluar) await b.evaluar();
      ms = Date.now() - ti;
      o = ctx.ficha ? await b.opp(ctx.ficha) : await oppMsg(b, ctx);
      if (!o && ctx.ficha === undefined && ctx.chat) {
        o = (await b.q('select * from luna_privada.oportunidades_27 where chat = $1', [ctx.chat])).rows[0];
      }
      // 2.8.2.1: algunas expectativas dependen de la etapa instalada (transiciones documentadas).
      const e = typeof k.esperado === 'function' ? k.esperado(b) : k.esperado;
      const contacta = o?.decision === 'apto';
      if (e.crea !== undefined && !!o !== e.crea) fallas.push(`crea=${!!o}`);
      if (e.cotizador && o?.cotizador !== e.cotizador) fallas.push(`cotizador ${o?.cotizador}`);
      if (e.contactar !== undefined && contacta !== e.contactar) fallas.push(`contactar=${contacta} (motivo ${o?.motivo})`);
      if (e.motivo && o?.motivo !== e.motivo) fallas.push(`motivo ${o?.motivo} ≠ ${e.motivo}`);
      if (e.motivoNo && o?.motivo === e.motivoNo) fallas.push(`motivo ${o?.motivo}`);
      if (e.estado && o?.estado !== e.estado) fallas.push(`estado ${o?.estado} ≠ ${e.estado}`);
      if (e.consentimiento && o?.consentimiento !== e.consentimiento) fallas.push(`consentimiento ${o?.consentimiento}`);
      if (e.consentimientoNo && o?.consentimiento === e.consentimientoNo) fallas.push(`consentimiento ${o?.consentimiento}`);
      if (e.plantilla && o?.supervisor?.plantilla !== e.plantilla) fallas.push(`plantilla ${o?.supervisor?.plantilla} ≠ ${e.plantilla}`);
      if (e.rechazada !== undefined && ctx.rechazada !== e.rechazada) fallas.push('la frase prohibida NO fue rechazada');
      if (e.noContiene && o?.mensaje && e.noContiene.test(o.mensaje)) fallas.push('el mensaje contiene la frase prohibida');
      if (e.fichaVinculada && !o?.ficha) fallas.push('la ficha no se unió');
      if (e.oportunidades !== undefined) {
        const n = (await b.q('select count(*)::int n from luna_privada.oportunidades_27')).rows[0].n;
        if (n !== e.oportunidades) fallas.push(`oportunidades ${n}`);
      }
      if (e.aptosTotal !== undefined) {
        const n = (await b.q(`select count(*)::int n from luna_privada.oportunidades_27 where decision = 'apto'`)).rows[0].n;
        if (n !== e.aptosTotal) fallas.push(`aptos ${n}`);
      }
      if (e.aprobacion) {
        const a = (await b.q('select tipo, usuario from luna_privada.aprobaciones_27 where id = $1', [o?.aprobacion_id])).rows[0];
        if (a?.tipo !== e.aprobacion) fallas.push(`aprobación ${a?.tipo}`);
        if (e.aprobacion === 'automatica' && (a?.usuario || o?.decidido_por)) fallas.push('aprobación automática con aprobador');
      }
      if (e.reserva !== undefined) {
        const llave = await b.llave();
        const r = (await b.q('select public.luna27_reservar($1, $2) r', [llave, o.id])).rows[0].r;
        if (!!r?.intento !== e.reserva) fallas.push(`reserva ${r?.intento ? 'concedida' : 'negada'}`);
      }
      if (e.aprobadosHumanos !== undefined) {
        const p = await admin(b, `select public.luna27_panel(null, null, null, null, '{}'::jsonb) r`);
        if (p.metricas.aprobados !== e.aprobadosHumanos) fallas.push(`aprobados humanos ${p.metricas.aprobados}`);
      }
      // Siempre: el mensaje propuesto pasa el supervisor DESPUÉS de insertar la pieza.
      if (o?.mensaje) {
        const pieza = o.supervisor?.plantilla === 'producto' ? o.producto : null;
        const s = (await b.q('select luna_privada.supervisor_277($1, $2) r', [o.mensaje, pieza])).rows[0].r;
        if (!s.ok) fallas.push('mensaje inseguro: ' + JSON.stringify(s.motivos));
      }
    } catch (err) {
      fallas.push('error: ' + String(err.message).slice(0, 200));
    }
    filas.push({ id: k.id, etiqueta: k.etiqueta, categoria: k.categoria, descripcion: k.descripcion, ok: fallas.length === 0,
      oportunidad: !!o, origen: o?.origen ?? null, cotizador: o?.cotizador ?? null, contacta: o?.decision === 'apto',
      motivo: o?.motivo ?? null, estado: o?.estado ?? null, consentimiento: o?.consentimiento ?? null,
      plantilla: o?.supervisor?.plantilla ?? null, ms_evaluacion: ms, fallas });
    console.log(`${fallas.length ? '✘' : '✔'} ${k.id.padEnd(5)} ${k.descripcion}${fallas.length ? ' → ' + fallas.join('; ') : ''}`);
  }
} finally {
  await b.cerrar();
}

const por = (campo) => {
  const r = {};
  for (const f of filas) { const c = (r[f[campo]] ??= { casos: 0, aprobados: 0 }); c.casos++; if (f.ok) c.aprobados++; }
  return r;
};
const ok = filas.filter((f) => f.ok).length;
const ms = filas.map((f) => f.ms_evaluacion).sort((x, y) => x - y);
mkdirSync('docs/evidencias/luna277', { recursive: true });
writeFileSync('docs/evidencias/luna277/examen-hermes.json', JSON.stringify({
  examen: 'Hermes · extensión 2.7.7 (seguimiento comercial)', generado: new Date().toISOString(),
  nota: 'Se suma a los 57 casos de la 2.7 (docs/evidencias/luna27/examen-seguimiento.json) y no toca los 200 originales. Datos inventados; sin datos personales. Cero llamadas a modelos.',
  total: filas.length, aprobados: ok, por_etiqueta: por('etiqueta'), por_categoria: por('categoria'),
  costo: { llamadas_ia: 0, usd: 0 },
  velocidad_ms: { mediana: ms[Math.floor(ms.length / 2)], p95: ms[Math.floor(ms.length * 0.95)], max: ms[ms.length - 1] },
  envios_reales: 0, duracion_ms: Date.now() - t0, casos: filas,
}, null, 1) + '\n');
console.log(`\n${ok}/${filas.length} casos 2.7.7 · ${JSON.stringify(por('etiqueta'))}`);
process.exit(ok === filas.length ? 0 : 1);
