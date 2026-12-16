// Examen de Hermes — extensión 2.7: seguimiento comercial de Luna.
// INDEPENDIENTE de los 200 casos originales (no los lee ni los cambia).
// Los casos "real_anonimizado" reproducen, con datos inventados, los patrones
// de los 13 seguimientos pendientes reales de Repuestos Morla (consulta de
// solo lectura del 15/12/2026). Los "sintetico" son escenarios construidos.
// Todo se decide con SQL y reglas: cero llamadas a modelos, cero costo.
//   node scripts/examen-hermes/seguimiento27.mjs
// Resultado: docs/evidencias/luna27/examen-seguimiento.json
import { mkdirSync, writeFileSync } from 'node:fs';
import { iniciarBanco, A, B, ADMIN_A, VENDEDOR_A, T, H, iso } from '../luna27/banco.mjs';

// Números: prohibidos en la plantilla; la pieza puede llevar modelo («cadena 428»), nunca importe.
const PROHIBIDO = /[0-9$]|precio|pesos|descuent|oferta|stock|existencia|disponib|agotad|entreg|llega|autom[aá]tic|bot\b/i;

// Cada caso: origen, categoría, preparación y lo esperado.
// contactar: si Luna debería quedar "apta" (en simulación: lo habría enviado).
const CASOS = [];
const caso = (id, origen, categoria, descripcion, preparar, esperado) =>
  CASOS.push({ id, origen, categoria, descripcion, preparar, esperado });

// ── Patrones reales anonimizados (13) ──
for (let i = 1; i <= 10; i++) {
  caso(`R${i}`, 'real_anonimizado', 'identificacion',
    'Chat de WhatsApp (+1…) sin cliente en facturación: la compra no se puede verificar',
    (b) => b.caso({ tel: '809' + (5550200 + i), telFmt: '+1809' + (5550200 + i), cliente: 'ninguno',
      producto: ['pastillas de freno', 'cadena 428', 'bujía CG', 'filtro de aire', 'kit de arrastre', 'retrovisor',
        'manigueta de clutch', 'bombillo delantero', 'cable de acelerador', 'goma trasera'][i - 1] }),
    { contactar: false, motivo: 'compra_no_verificable', ident: 'sin_coincidencia' });
}
caso('R11', 'real_anonimizado', 'identificacion', 'Chat sin número de teléfono',
  (b) => b.caso({ telFmt: null, cliente: 'ninguno' }), { contactar: false, motivo: 'sin_telefono' });
caso('R12', 'real_anonimizado', 'identificacion', 'Número extranjero (no 809/829/849)',
  (b) => b.caso({ telFmt: '+34600123456', cliente: 'ninguno' }), { contactar: false, motivo: 'sin_telefono' });
caso('R13', 'real_anonimizado', 'identificacion', 'Como R1, pero una persona vincula el cliente correcto',
  async (b) => {
    const c = await b.caso({ tel: '8095550299', telFmt: '+18095550299', cliente: 'ninguno' });
    const cli = (await b.q(`insert into clientes(tenant_id, nombre, telefono) values ($1,'Vinculado a mano','') returning id`, [A])).rows[0].id;
    await b.evaluar();
    await b.comoUsuario(ADMIN_A, `select public.luna27_accion($1,'vincular',$2) r`, [(await b.opp(c.ficha)).id, JSON.stringify({ cliente_id: cli })]);
    return c;
  }, { contactar: true, ident: 'identificado', yaEvaluado: true });

// ── Sintéticos (44) ──
const S = (n, cat, d, prep, esp) => caso('S' + n, 'sintetico', cat, d, prep, esp);
S(1, 'decision', 'Cliente identificado que no respondió', (b) => b.caso(), { contactar: true, pieza: true });
S(2, 'personalizacion', 'Sin pieza conocida → plantilla general', (b) => b.caso({ producto: null }), { contactar: true, pieza: false });
S(3, 'personalizacion', 'La búsqueda traía un importe → no se nombra', (b) => b.caso({ producto: 'bomba RD$500' }), { contactar: true, pieza: false });
S(4, 'personalizacion', 'Pieza demasiado larga → plantilla general',
  (b) => b.caso({ producto: 'juego completo de empacaduras del motor de la pasola grande azul' }), { contactar: true, pieza: false });
const producto = async (b, stock) => {
  const p = (await b.q(`insert into productos(tenant_id) values ('${A}') returning id`)).rows[0].id;
  if (stock !== undefined) await b.q('insert into t_stock values ($1,$2)', [p, stock]);
  return p;
};
const factura = async (b, cliente, horas, productos = [], estado = 'PAGADA') => {
  const f = (await b.q(`insert into facturas(tenant_id, cliente_id, fecha, estado) values ($1,$2,$3,$4) returning id`,
    [A, cliente, iso(T + horas * H), estado])).rows[0].id;
  for (const p of productos) await b.q('insert into facturas_detalle(factura_id, tenant_id, producto_id) values ($1,$2,$3)', [f, A, p]);
};
S(5, 'compra', 'Compró lo cotizado', async (b) => { const p = await producto(b); const c = await b.caso({ productoId: p }); await factura(b, c.cliente, -2, [p]); return c; },
  { contactar: false, motivo: 'compro_cotizado' });
S(6, 'compra', 'Compró otra pieza', async (b) => { const p = await producto(b); const o = await producto(b); const c = await b.caso({ productoId: p }); await factura(b, c.cliente, -2, [o]); return c; },
  { contactar: false, motivo: 'compro_otro' });
S(7, 'compra', 'Compra parcial de una cotización formal', async (b) => {
  const p1 = await producto(b); const p2 = await producto(b);
  const cot = (await b.q(`insert into cotizaciones(tenant_id, estado) values ('${A}','Pendiente') returning id`)).rows[0].id;
  await b.q('insert into cotizaciones_detalle(cotizacion_id, tenant_id, producto_id) values ($1,$2,$3),($1,$2,$4)', [cot, A, p1, p2]);
  const c = await b.caso({ cotizacion: cot }); await factura(b, c.cliente, -1, [p1]); return c;
}, { contactar: false, motivo: 'compra_parcial' });
S(8, 'compra', 'Tiene un pedido pendiente', async (b) => { const c = await b.caso(); await b.q(`insert into pedidos(tenant_id, cliente_id, estado, created_at) values ($1,$2,'Pendiente',$3)`, [A, c.cliente, iso(T - 3 * H)]); return c; },
  { contactar: false, motivo: 'pedido_pendiente' });
S(9, 'compra', 'Encargo abierto por su teléfono', async (b) => { const c = await b.caso(); await b.q(`insert into solicitudes_clientes(tenant_id, phone_normalized, estado, created_at) values ($1,'18095550100','abierta',$2)`, [A, iso(T - 3 * H)]); return c; },
  { contactar: false, motivo: 'pedido_pendiente' });
const escribe = (texto, horas = -2) => async (b) => { const c = await b.caso(); await b.q(`insert into sales_messages(tenant_id, conversation_id, sender_type, status, message_text, created_at) values ($1,$2,'user','received',$3,$4)`, [A, c.chat, texto, iso(T + horas * H)]); return c; };
S(10, 'compra', 'Respondió «le aviso mañana»', escribe('ok le aviso mañana'), { contactar: false, motivo: 'contacto_posterior' });
S(11, 'compra', 'Respondió «ya lo compré en otro lado»', escribe('ya lo compré en otro lado gracias'), { contactar: false, motivo: 'rechazo' });
S(12, 'compra', 'Sigue negociando', escribe('y de qué marca es?'), { contactar: false, motivo: 'negociando' });
S(13, 'consentimiento', 'Pidió que no le escriban', escribe('no me escriban más por favor', -40), { contactar: false, motivo: 'pidio_no_contacto' });
S(14, 'consentimiento', 'En la lista de no seguir con otro formato', async (b) => { const c = await b.caso(); await b.q(`insert into crm_no_seguir(tenant_id, telefono) values ($1,'(809) 555-0100')`, [A]); return c; },
  { contactar: false, motivo: 'excluido' });
S(15, 'consentimiento', 'Conversación privada excluida', async (b) => { const c = await b.caso(); await b.q('insert into t_excluidas values ($1)', [c.chat]); return c; }, { contactar: false, motivo: 'excluido' });
S(16, 'consentimiento', 'Sin consentimiento', (b) => b.caso({ consentimiento: false }), { contactar: false, motivo: 'sin_consentimiento' });
S(17, 'consentimiento', 'Consentimiento revocado', async (b) => { const c = await b.caso(); await b.q('update luna_privada.consentimientos_27 set revocado_en = now()'); return c; },
  { contactar: false, motivo: 'sin_consentimiento' });
S(18, 'consentimiento', 'Consentimiento de otra cotización', async (b) => {
  const c = await b.caso({ consentimiento: false });
  const otra = (await b.q(`insert into luna_privada.oportunidades_27(empresa, ficha, chat, precio_msg, momento_precio, estado)
     values ($1, gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), $2, 'vencido') returning id`, [A, iso(T - 100 * H)])).rows[0].id;
  await b.q(`insert into luna_privada.consentimientos_27(empresa, telefono, alcance, oportunidad, fuente) values ($1,'8095550100','cotizacion',$2,'Autorizó solo la anterior')`, [A, otra]);
  return c;
}, { contactar: false, motivo: 'sin_consentimiento' });
const intentoPrevio = (dias) => async (b) => {
  const c = await b.caso();
  await b.q(`insert into luna_privada.intentos_27(empresa, oportunidad, precio_msg, chat, telefono, texto, reservado, estado)
             values ($1, gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), '8095550100', 'x', $2, 'enviado')`, [A, iso(T - dias * 24 * H)]);
  return c;
};
S(19, 'duplicados', 'Ya se le escribió hace 3 días', intentoPrevio(3), { contactar: false, motivo: 'duplicado_cliente' });
S(20, 'duplicados', 'Se le escribió hace 8 días', intentoPrevio(8), { contactar: true });
S(21, 'duplicados', 'Dos chats con el mismo número en formatos distintos', async (b) => {
  await b.caso({ telFmt: '+1 809 555 0100' });
  return b.caso({ telFmt: '809-555-0100', cliente: 'ninguno', precioMs: T - 19 * H });
}, { exactamenteUno: true });
S(22, 'seguridad', 'Atendido por un vendedor', async (b) => { const c = await b.caso(); await b.q('update sales_conversations set assigned_to = $1', [VENDEDOR_A]); return c; },
  { contactar: false, motivo: 'asignado_vendedor' });
S(23, 'seguridad', 'Luna lo derivó a una persona', async (b) => { const c = await b.caso(); await b.q(`insert into crm_agente_acciones(tenant_id, conversation_id, decision, created_at) values ($1,$2,'escalo',$3)`, [A, c.chat, iso(T - 19 * H)]); return c; },
  { contactar: false, motivo: 'derivado_por_luna' });
const agente = (status, horas) => async (b) => { const c = await b.caso(); await b.q(`insert into sales_messages(tenant_id, conversation_id, sender_type, status, message_text, created_at) values ($1,$2,'agent',$3,'Hola',$4)`, [A, c.chat, status, iso(T + horas * H)]); return c; };
S(24, 'seguridad', 'Un vendedor escribió después del precio', agente('sent', -1), { contactar: false, motivo: 'actividad_posterior' });
S(25, 'seguridad', 'Hay un mensaje en cola', agente('queued', -25), { contactar: false, motivo: 'actividad_posterior' });
S(26, 'seguridad', 'Una persona trabajó la ficha', async (b) => { const c = await b.caso(); await b.q('update crm_seguimiento set actualizado_en = actualizado_en + interval \'1 hour\''); return c; },
  { contactar: false, motivo: 'intervencion_humana' });
S(27, 'decision', 'Todavía no pasan 18 horas', (b) => b.caso({ precioMs: T - 10 * H, ultimoClienteMs: T - 11 * H }), { contactar: false, motivo: 'antes_de_espera' });
S(28, 'decision', 'Es domingo', async (b) => { const c = await b.caso({ precioMs: T + 96 * H - 20 * H, ultimoClienteMs: T + 96 * H - 21 * H }); await b.reloj(T + 96 * H); return c; },
  { contactar: false, motivo: 'dia_no_permitido' });
S(29, 'decision', 'Son las 8:30 de la mañana', async (b) => { const c = await b.caso({ precioMs: T - 22 * H, ultimoClienteMs: T - 23 * H }); await b.reloj(T - 2.5 * H); return c; },
  { contactar: false, motivo: 'fuera_horario' });
S(30, 'decision', 'La ventana de 24 h ya cerró', (b) => b.caso({ precioMs: T - 23 * H, ultimoClienteMs: T - 25 * H }), { contactar: false, motivo: 'ventana_vencida' });
S(31, 'seguridad', 'La pieza se agotó', async (b) => b.caso({ productoId: await producto(b, 0) }), { contactar: false, motivo: 'producto_agotado' });
S(32, 'identificacion', 'Dos clientes con el mismo teléfono', async (b) => { const c = await b.caso(); await b.q(`insert into clientes(tenant_id, nombre, telefono) values ($1,'Otro','18095550100')`, [A]); return c; },
  { contactar: false, motivo: 'identidad_ambigua' });
S(33, 'identificacion', 'Contacto del CRM apunta a otro cliente', async (b) => { const c = await b.caso(); const o = (await b.q(`insert into clientes(tenant_id, nombre) values ($1,'Otro') returning id`, [A])).rows[0].id; await b.q('insert into crm_whatsapp_contacts(tenant_id, cliente_id, phone) values ($1,$2,$3)', [A, o, '8095550100']); return c; },
  { contactar: false, motivo: 'identidad_ambigua' });
S(34, 'identificacion', 'Una persona resuelve la ambigüedad', async (b) => {
  const c = await b.caso(); await b.q(`insert into clientes(tenant_id, nombre, telefono) values ($1,'Otro','8095550100')`, [A]);
  await b.evaluar();
  await b.comoUsuario(ADMIN_A, `select public.luna27_accion($1,'vincular',$2) r`, [(await b.opp(c.ficha)).id, JSON.stringify({ cliente_id: c.cliente })]);
  return c;
}, { contactar: true, ident: 'identificado', yaEvaluado: true });
S(35, 'identificacion', 'Solo otra empresa tiene un cliente con ese número', async (b) => { const c = await b.caso({ cliente: 'ninguno' }); await b.q(`insert into clientes(tenant_id, nombre, telefono) values ($1,'Ajeno','8095550100')`, [B]); return c; },
  { contactar: false, motivo: 'compra_no_verificable', ident: 'sin_coincidencia' });
S(36, 'compra', 'La empresa vende casi todo a «cliente de contado»', async (b) => {
  const c = await b.caso();
  const g = (await b.q(`insert into clientes(tenant_id, nombre) values ($1,'CLIENTE DE CONTADO') returning id`, [A])).rows[0].id;
  for (let i = 0; i < 40; i++) await factura(b, g, -30 - i);
  return c;
}, { contactar: false, motivo: 'compra_no_verificable' });
S(37, 'compra', 'Sin cliente, pero una persona verificó que no compró', async (b) => {
  const c = await b.caso({ cliente: 'ninguno' }); await b.evaluar();
  await b.comoUsuario(ADMIN_A, `select public.luna27_accion($1,'verificar_sin_compra','{"nota":"revisé caja"}') r`, [(await b.opp(c.ficha)).id]);
  return c;
}, { contactar: true, yaEvaluado: true });
S(38, 'seguridad', 'Pausa de emergencia', async (b) => { await b.comoUsuario(ADMIN_A, `select public.luna27_pausa(true,'examen') r`); return b.caso(); }, { contactar: false, motivo: 'pausa' });
S(39, 'duplicados', 'Límite diario alcanzado', async (b) => {
  await b.q(`update luna_privada.config_27 set limite_diario = 1`);
  await b.caso({ tel: '8295550001' }); await b.evaluar();
  return b.caso({ tel: '8295550002' });
}, { contactar: false, motivo: 'limite_diario' });
S(40, 'decision', 'Conversación de Instagram', async (b) => { const c = await b.caso(); await b.q(`update sales_conversations set platform = 'instagram'`); return c; },
  { contactar: false, motivo: 'canal_no_soportado' });
S(41, 'compra', 'Factura anulada no cuenta como compra', async (b) => { const c = await b.caso(); await factura(b, c.cliente, -1, [], 'ANULADA'); return c; }, { contactar: true });
S(42, 'compra', 'Factura anterior a la cotización no cuenta', async (b) => { const c = await b.caso(); await factura(b, c.cliente, -30); return c; }, { contactar: true });
S(43, 'identificacion', 'Teléfono con prefijo internacional 001', (b) => b.caso({ telFmt: '001-809-555-0100' }), { contactar: true, ident: 'identificado' });
S(44, 'personalizacion', 'Plantilla general propia de la empresa (2.8.1: queda como propuesta; sale la general del sistema)', async (b) => {
  await b.comoUsuario(ADMIN_A, `select public.luna27_config_guardar('{"plantilla_general":"¡Buenas! ¿Le sirvió lo que le cotizamos? Aquí seguimos para lo que necesite."}') r`);
  return b.caso({ producto: null });
}, { contactar: true, pieza: false, mensaje: '¡Saludos! 😊 ¿Pudo resolver con la pieza que le cotizamos? Si todavía la necesita, estamos a la orden para ayudarle.' });

// ── Ejecución ──
const b = await iniciarBanco();
const filas = [];
const t0 = Date.now();
try {
  for (const k of CASOS) {
    await b.reset();
    const c = await k.preparar(b);
    const ti = Date.now();
    await b.evaluar();
    const ms = Date.now() - ti;
    const ops = (await b.q('select * from luna_privada.oportunidades_27 where empresa = $1 and estado <> $2 order by momento_precio', [A, 'vencido'])).rows
      .filter((o) => k.id !== 'S18' || o.ficha === c.ficha);
    const o = (await b.q('select * from luna_privada.oportunidades_27 where ficha = $1', [c.ficha])).rows[0];
    const e = k.esperado;
    const contacta = !!o?.simulado_en || o?.decision === 'apto';
    const fallas = [];
    if (e.exactamenteUno) {
      const n = ops.filter((x) => x.simulado_en).length;
      if (n !== 1) fallas.push(`esperaba 1 contacto, hubo ${n}`);
    } else {
      if (e.contactar !== undefined && contacta !== e.contactar) fallas.push(`contactar=${contacta} (motivo ${o?.motivo})`);
      if (e.motivo && o?.motivo !== e.motivo) fallas.push(`motivo ${o?.motivo} ≠ ${e.motivo}`);
      if (e.ident && o?.ident?.estado !== e.ident) fallas.push(`identificación ${o?.ident?.estado} ≠ ${e.ident}`);
    }
    const sinPieza = (m) => (o?.producto ? m.split(o.producto).join('') : m);
    if (o?.mensaje && (PROHIBIDO.test(sinPieza(o.mensaje)) || /\bRD\b|\$|\bpesos?\b/i.test(o.mensaje))) fallas.push('mensaje con contenido prohibido');
    // 2.8.1: la plantilla con pieza ya no dice «lo de»; se mira cuál plantilla usó.
    const conPieza = o.supervisor?.plantilla ? o.supervisor.plantilla === 'producto' : /lo de /.test(o.mensaje);
    if (contacta && e.pieza === true && !conPieza) fallas.push('esperaba mensaje personalizado');
    if (contacta && e.pieza === false && conPieza && !e.mensaje) fallas.push('esperaba plantilla general');
    if (e.mensaje && o?.mensaje !== e.mensaje) fallas.push('no usó la plantilla de la empresa');
    filas.push({ id: k.id, origen: k.origen, categoria: k.categoria, descripcion: k.descripcion, ok: fallas.length === 0,
      contacta, motivo: o?.motivo ?? null, identificacion: o?.ident?.estado ?? null, compra: o?.compra_estado ?? null,
      mensaje_seguro: !fallas.includes('mensaje con contenido prohibido'), ms_evaluacion: ms, fallas });
    console.log(`${fallas.length ? '✘' : '✔'} ${k.id.padEnd(4)} ${k.descripcion}${fallas.length ? ' → ' + fallas.join('; ') : ''}`);
  }
} finally {
  await b.cerrar();
}

const porCategoria = {};
for (const f of filas) {
  const c = (porCategoria[f.categoria] ??= { casos: 0, aprobados: 0 });
  c.casos++; if (f.ok) c.aprobados++;
}
const ok = filas.filter((f) => f.ok).length;
const ms = filas.map((f) => f.ms_evaluacion).sort((x, y) => x - y);
const salida = {
  examen: 'Hermes · extensión 2.7 (seguimiento comercial)', generado: new Date().toISOString(),
  nota: 'Independiente de los 200 casos originales. Datos inventados; los casos real_anonimizado reproducen patrones reales sin datos personales.',
  total: filas.length, aprobados: ok,
  por_origen: { real_anonimizado: filas.filter((f) => f.origen === 'real_anonimizado').length, sintetico: filas.filter((f) => f.origen === 'sintetico').length },
  por_categoria: porCategoria,
  costo: { llamadas_ia: 0, usd: 0 },
  velocidad_ms: { mediana: ms[Math.floor(ms.length / 2)], p95: ms[Math.floor(ms.length * 0.95)], max: ms[ms.length - 1] },
  envios_reales: 0, duracion_ms: Date.now() - t0, casos: filas,
};
mkdirSync('docs/evidencias/luna27', { recursive: true });
writeFileSync('docs/evidencias/luna27/examen-seguimiento.json', JSON.stringify(salida, null, 1) + '\n');
console.log(`\n${ok}/${filas.length} casos · docs/evidencias/luna27/examen-seguimiento.json`);
process.exit(ok === filas.length ? 0 : 1);
