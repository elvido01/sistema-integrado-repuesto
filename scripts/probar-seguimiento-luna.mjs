// Etapa 2.7 — pruebas de integración y concurrencia sobre PostgreSQL 17 real
// (aislado, temporal) con proveedor de mensajería FALSO. Ningún envío real.
//   node scripts/probar-seguimiento-luna.mjs
// Resultado: docs/evidencias/luna27/integracion.json (sin datos personales).
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { iniciarBanco, proveedorFalso, A, B, ADMIN_A, ADMIN_B, VENDEDOR_A, T, H, iso } from './luna27/banco.mjs';
import { ejecutarLote } from '../supabase/functions/_shared/seguimientoLuna.mjs';

const b = await iniciarBanco();
const resultados = [];
const inicio = Date.now();

async function prueba(id, nombre, fn) {
  await b.reset();
  const t0 = Date.now();
  try {
    const detalle = await fn();
    resultados.push({ id, nombre, ok: true, ms: Date.now() - t0, detalle: detalle ?? null });
    console.log(`✔ ${String(id).padStart(2)} ${nombre}`);
  } catch (e) {
    resultados.push({ id, nombre, ok: false, ms: Date.now() - t0, error: String(e.message).slice(0, 300) });
    console.log(`✘ ${String(id).padStart(2)} ${nombre}: ${e.message}`);
  }
}

const lote = (prov, extra = {}) => ejecutarLote({
  rpc: (n, a) => b.rpcServicio(n, a), envioReal: true, ms: 200,
  enviar: (x) => prov.enviar(x), historial: (x) => prov.historial(x), ...extra,
});
const estado = async (c) => { const o = await b.opp(c.ficha); return { estado: o.estado, motivo: o.motivo, compra: o.compra_estado, ident: o.ident?.estado }; };
const intentos = async () => (await b.q('select estado, count(*)::int n from luna_privada.intentos_27 group by 1')).rows;
const llamadasHttp = async () => (await b.q('select count(*)::int n from net.llamadas')).rows[0].n;

try {
  await prueba(1, 'Cliente que no respondió → Luna lo habría contactado (simulación)', async () => {
    const c = await b.caso();
    await b.evaluar();
    const o = await b.opp(c.ficha);
    assert.equal(o.estado, 'evaluado'); assert.equal(o.decision, 'apto'); assert.ok(o.simulado_en);
    assert.doesNotMatch(o.mensaje, /[0-9$]/);
    const prov = proveedorFalso();
    const r = await ejecutarLote({ rpc: (n, a) => b.rpcServicio(n, a), envioReal: false, enviar: prov.enviar, historial: prov.historial });
    assert.equal(prov.envios, 0); assert.equal((await intentos()).length, 0);
    assert.equal(await (await b.q('select luna_privada.disparar_envio_27() r')).rows[0].r, null);
    assert.equal(await llamadasHttp(), 0);
    return { ...await estado(c), envios: prov.envios, lote: r };
  });

  await prueba(2, 'Cliente que ya compró lo cotizado → no se contacta', async () => {
    const prod = (await b.q(`insert into productos(tenant_id) values ('${A}') returning id`)).rows[0].id;
    const c = await b.caso({ productoId: prod });
    const f = (await b.q(`insert into facturas(tenant_id, cliente_id, fecha) values ($1,$2,$3) returning id`, [A, c.cliente, iso(T - 2 * H)])).rows[0].id;
    await b.q('insert into facturas_detalle(factura_id, tenant_id, producto_id) values ($1,$2,$3)', [f, A, prod]);
    await b.evaluar();
    const e = await estado(c);
    assert.equal(e.estado, 'comprado'); assert.equal(e.compra, 'compro_cotizado');
    return e;
  });

  await prueba(3, 'Cliente que compró otra pieza → no se contacta (compro_otro)', async () => {
    const prod = (await b.q(`insert into productos(tenant_id) values ('${A}') returning id`)).rows[0].id;
    const otro = (await b.q(`insert into productos(tenant_id) values ('${A}') returning id`)).rows[0].id;
    const c = await b.caso({ productoId: prod });
    const f = (await b.q(`insert into facturas(tenant_id, cliente_id, fecha) values ($1,$2,$3) returning id`, [A, c.cliente, iso(T - 2 * H)])).rows[0].id;
    await b.q('insert into facturas_detalle(factura_id, tenant_id, producto_id) values ($1,$2,$3)', [f, A, otro]);
    await b.evaluar();
    const e = await estado(c);
    assert.equal(e.estado, 'comprado'); assert.equal(e.compra, 'compro_otro');
    return e;
  });

  await prueba(4, 'Compra parcial de una cotización formal → no se contacta', async () => {
    const p1 = (await b.q(`insert into productos(tenant_id) values ('${A}') returning id`)).rows[0].id;
    const p2 = (await b.q(`insert into productos(tenant_id) values ('${A}') returning id`)).rows[0].id;
    const cot = (await b.q(`insert into cotizaciones(tenant_id, estado) values ('${A}','Pendiente') returning id`)).rows[0].id;
    await b.q('insert into cotizaciones_detalle(cotizacion_id, tenant_id, producto_id) values ($1,$3,$2),($1,$3,$4)', [cot, p1, A, p2]);
    const c = await b.caso({ cotizacion: cot });
    const f = (await b.q(`insert into facturas(tenant_id, cliente_id, fecha) values ($1,$2,$3) returning id`, [A, c.cliente, iso(T - H)])).rows[0].id;
    await b.q('insert into facturas_detalle(factura_id, tenant_id, producto_id) values ($1,$2,$3)', [f, A, p1]);
    await b.evaluar();
    const e = await estado(c);
    assert.equal(e.estado, 'comprado'); assert.equal(e.compra, 'compra_parcial');
    return e;
  });

  await prueba(5, 'Cliente sin teléfono → bloqueado (sin_telefono)', async () => {
    const c = await b.caso({ telFmt: null, cliente: 'ninguno' });
    await b.evaluar();
    const e = await estado(c);
    assert.equal(e.motivo, 'sin_telefono'); assert.notEqual(e.estado, 'aprobado');
    return e;
  });

  await prueba(6, 'Teléfono repetido en dos clientes → ambiguo, a revisión', async () => {
    const c = await b.caso();
    await b.q(`insert into clientes(tenant_id, nombre, telefono) values ($1,'Homónimo','+1 (809) 555-0100')`, [A]);
    await b.evaluar();
    const e = await estado(c);
    assert.equal(e.ident, 'ambiguo'); assert.equal(e.motivo, 'identidad_ambigua');
    return e;
  });

  await prueba(7, 'Mismo cliente con dos conversaciones → un solo seguimiento', async () => {
    const c1 = await b.caso({ telFmt: '+18095550100' });
    const c2 = await b.caso({ telFmt: '1-809-555-0100', cliente: 'ninguno', precioMs: T - 19 * H });
    await b.evaluar();
    const o1 = await b.opp(c1.ficha); const o2 = await b.opp(c2.ficha);
    const simulados = [o1, o2].filter((o) => o.simulado_en).length;
    assert.equal(simulados, 1);
    // Cada chat ve la actividad del otro (precio dado después) o el duplicado.
    assert.ok([o1.motivo, o2.motivo].some((m) => ['duplicado_cliente', 'actividad_posterior'].includes(m)));
    return { motivos: [o1.motivo, o2.motivo], simulados };
  });

  await prueba(8, 'Varias cotizaciones en el mismo chat → una oportunidad, la última', async () => {
    const c = await b.caso();
    await b.q(`insert into sales_messages(tenant_id, conversation_id, sender_type, status, message_text, created_at)
               values ($1,$2,'agent','sent','Antes le dije RD$ 1,600',$3)`, [A, c.chat, iso(T - 30 * H)]);
    await b.evaluar();
    const n = (await b.q('select count(*)::int n from luna_privada.oportunidades_27')).rows[0].n;
    const o = await b.opp(c.ficha);
    assert.equal(n, 1); assert.equal(o.precio_msg, c.precioMsg);
    return { oportunidades: n };
  });

  await prueba(9, 'Cliente atendido por un vendedor → bloqueado', async () => {
    const c = await b.caso();
    await b.q('update sales_conversations set assigned_to = $1 where id = $2', [VENDEDOR_A, c.chat]);
    await b.evaluar();
    const e = await estado(c);
    assert.equal(e.motivo, 'asignado_vendedor');
    return e;
  });

  await prueba(10, 'Cliente que respondió antes del envío → descartado (negociando)', async () => {
    const c = await b.caso();
    await b.q(`insert into sales_messages(tenant_id, conversation_id, sender_type, status, message_text, created_at)
               values ($1,$2,'user','received','y en qué color lo tiene?',$3)`, [A, c.chat, iso(T - 2 * H)]);
    await b.evaluar();
    const e = await estado(c);
    assert.equal(e.estado, 'descartado'); assert.equal(e.motivo, 'negociando');
    return e;
  });

  await prueba(11, 'Cliente que pidió no recibir mensajes → excluido', async () => {
    const c = await b.caso();
    const otro = (await b.q(`insert into sales_conversations(tenant_id, platform, customer_phone, metadata)
                            values ($1,'whatsapp','809-555-0100','{}') returning id`, [A])).rows[0].id;
    await b.q(`insert into sales_messages(tenant_id, conversation_id, sender_type, status, message_text, created_at)
               values ($1,$2,'user','received','por favor no me escriban más',$3)`, [A, otro, iso(T - 40 * H)]);
    await b.evaluar();
    const e = await estado(c);
    assert.equal(e.estado, 'excluido'); assert.equal(e.motivo, 'pidio_no_contacto');
    return e;
  });

  await prueba(12, 'Cliente sin consentimiento → no se contacta', async () => {
    const c = await b.caso({ consentimiento: false });
    await b.evaluar();
    const e = await estado(c);
    assert.equal(e.motivo, 'sin_consentimiento');
    await b.permitirEnvio();
    const prov = proveedorFalso();
    await lote(prov);
    assert.equal(prov.envios, 0);
    return e;
  });

  await prueba(13, 'Cliente sin vínculo de facturación → compra no verificable', async () => {
    const c = await b.caso({ cliente: 'ninguno' });
    await b.evaluar();
    const e = await estado(c);
    assert.equal(e.ident, 'sin_coincidencia'); assert.equal(e.motivo, 'compra_no_verificable');
    // Una persona lo vincula: ahora sí se verifica por sus facturas.
    const cli = (await b.q(`insert into clientes(tenant_id, nombre, telefono) values ($1,'Vinculado','') returning id`, [A])).rows[0].id;
    await b.comoUsuario(ADMIN_A, `select public.luna27_accion($1, 'vincular', $2) r`, [(await b.opp(c.ficha)).id, JSON.stringify({ cliente_id: cli })]);
    const e2 = await estado(c);
    assert.equal(e2.ident, 'identificado'); assert.equal(e2.motivo, 'apto');
    return { antes: e, despues: e2 };
  });

  await prueba(14, 'Identificación ambigua (contacto CRM ≠ ficha de cliente) → revisión', async () => {
    const c = await b.caso();
    const otro = (await b.q(`insert into clientes(tenant_id, nombre, telefono) values ($1,'Otro','') returning id`, [A])).rows[0].id;
    await b.q('insert into crm_whatsapp_contacts(tenant_id, cliente_id, phone) values ($1,$2,$3)', [A, otro, '18095550100']);
    await b.evaluar();
    const e = await estado(c);
    assert.equal(e.ident, 'ambiguo'); assert.equal(e.motivo, 'identidad_ambigua');
    // Nunca por nombre: un cliente con el MISMO nombre y otro teléfono no cuenta.
    return e;
  });

  await prueba(15, 'Fuera de horario (19:30 hora dominicana) → espera', async () => {
    // Precio hace 18.5 h y cliente hace 19.5 h: todo vale salvo la hora.
    const c = await b.caso({ precioMs: T - 10 * H, ultimoClienteMs: T - 11 * H });
    await b.reloj(T + 8.5 * H); // 19:30
    await b.evaluar();
    const e = await estado(c);
    assert.equal(e.motivo, 'fuera_horario'); assert.equal(e.estado, 'evaluado');
    return e;
  });

  await prueba(16, 'Ventana de WhatsApp vencida → vencido, nunca se envía', async () => {
    const c = await b.caso({ precioMs: T - 23 * H, ultimoClienteMs: T - 25 * H });
    await b.evaluar();
    const e = await estado(c);
    assert.equal(e.estado, 'vencido'); assert.equal(e.motivo, 'ventana_vencida');
    return e;
  });

  await prueba(17, 'Pérdida de conexión al enviar → incierto, sin reenvío', async () => {
    await b.permitirEnvio();
    const c = await b.caso();
    await b.evaluar();
    const prov = proveedorFalso('red');
    const r1 = await lote(prov);
    const r2 = await lote(prov);
    assert.equal(prov.envios, 1);
    assert.equal((await b.opp(c.ficha)).estado, 'incierto');
    return { r1: r1.conteo, r2: r2.conteo, envios: prov.envios };
  });

  await prueba(18, 'Timeout del proveedor → incierto, sin reenvío', async () => {
    await b.permitirEnvio();
    const c = await b.caso();
    await b.evaluar();
    const prov = proveedorFalso('colgado');
    await lote(prov); await lote(prov); await lote(prov);
    assert.equal(prov.envios, 1);
    assert.equal((await b.opp(c.ficha)).estado, 'incierto');
    return { envios: prov.envios };
  });

  await prueba(19, 'Webhook duplicado (eco del mismo mensaje) → una sola fila', async () => {
    await b.permitirEnvio();
    const c = await b.caso();
    await b.evaluar();
    const prov = proveedorFalso();
    await lote(prov);
    const ext = (await b.q('select externo from luna_privada.intentos_27')).rows[0].externo;
    for (let i = 0; i < 3; i++) {
      await b.q(`insert into sales_messages(tenant_id, conversation_id, platform, sender_type, status, message_text, external_message_id)
                 values ($1,$2,'whatsapp','agent','sent','eco',$3) on conflict do nothing`, [A, c.chat, ext]);
    }
    const n = (await b.q('select count(*)::int n from sales_messages where external_message_id = $1', [ext])).rows[0].n;
    assert.equal(n, 1); assert.equal(prov.envios, 1);
    const autor = (await b.q('select raw_data->>\'autor\' a from sales_messages where external_message_id = $1', [ext])).rows[0].a;
    assert.equal(autor, 'agente');
    return { filas: n };
  });

  await prueba(20, 'Reinicio del proceso entre reserva y envío → no se reenvía; se concilia', async () => {
    await b.permitirEnvio();
    const c = await b.caso();
    await b.evaluar();
    const o = await b.opp(c.ficha);
    const reserva = await b.rpcServicio('luna27_reservar', { p_oportunidad: o.id });
    assert.ok(reserva?.intento);
    // 2.7.7: el proveedor solo se llama después de luna27_preparar. El proceso
    // "muere" justo después de preparar, durante la transmisión: el mensaje
    // pudo salir y por eso jamás se reenvía; solo se concilia.
    const prep = await b.rpcServicio('luna27_preparar', { p_intento: reserva.intento });
    assert.equal(prep?.ok, true);
    const prov = proveedorFalso();
    await lote(prov);
    assert.equal(prov.envios, 0); // transmitiendo ≠ aprobado: no hay segundo envío
    // A los 2 minutos se concilia: el proveedor sí lo tenía.
    prov.historialExtra.push({ conversacion: reserva.conversacion, texto: reserva.texto, id: 'wamid.recuperado', createdAt: iso(T) });
    await b.reloj(T + 3 * 60000);
    await lote(prov);
    assert.equal(prov.envios, 0);
    assert.equal((await b.opp(c.ficha)).estado, 'enviado');
    return { envios: prov.envios, lecturas: prov.lecturas };
  });

  await prueba(21, 'Dos ejecuciones simultáneas del programador → un envío', async () => {
    await b.permitirEnvio();
    const c = await b.caso();
    const ev = await Promise.all([b.evaluar(), b.evaluar()]);
    assert.ok(ev.some((x) => x.ocupado) || ev.every((x) => x.evaluadas >= 0));
    const prov = proveedorFalso();
    await Promise.all([lote(prov), lote(prov)]);
    assert.equal(prov.envios, 1);
    assert.equal((await b.opp(c.ficha)).estado, 'enviado');
    return { envios: prov.envios, evaluaciones: ev };
  });

  await prueba(22, 'Acceso desde otro tenant → negado; sin cruces', async () => {
    const c = await b.caso();
    await b.evaluar();
    const o = await b.opp(c.ficha);
    await assert.rejects(b.comoUsuario(ADMIN_B, `select public.luna27_accion($1,'aprobar','{}') r`, [o.id]), /No existe en esta empresa/);
    const panelB = await b.comoUsuario(ADMIN_B, 'select public.luna27_panel() r');
    assert.equal(panelB.bandeja.length, 0);
    await assert.rejects(b.comoUsuario(VENDEDOR_A, 'select public.luna27_panel() r'), /Solo administrador/);
    await assert.rejects(b.comoUsuario(ADMIN_A, `select public.luna27_reservar('${'0'.repeat(8)}-0000-0000-0000-000000000000', $1) r`, [o.id]), /permission denied|Llave/);
    // Un cliente de OTRA empresa con el mismo teléfono no identifica a nadie aquí.
    const c2 = await b.caso({ cliente: 'ninguno', tel: '8495550111' });
    await b.q(`insert into clientes(tenant_id, nombre, telefono) values ($1,'De la otra','8495550111')`, [B]);
    await b.evaluar();
    assert.equal((await b.opp(c2.ficha)).ident.estado, 'sin_coincidencia');
    await assert.rejects(b.comoUsuario(ADMIN_A, `select public.luna27_config_guardar('{"envio_real_autorizado":true}') r`), /no se autoriza/);
    return { panelB: panelB.bandeja.length };
  });

  await prueba(23, 'Precio cambió después de cotizar → el mensaje no menciona precio', async () => {
    const c = await b.caso({ producto: 'kit de arrastre CG' });
    await b.evaluar();
    const o = await b.opp(c.ficha);
    assert.equal(o.decision, 'apto');
    assert.doesNotMatch(o.mensaje, /[0-9]|RD|\$|precio|pesos/i);
    assert.match(o.mensaje, /kit de arrastre CG/);
    return { mensaje: o.mensaje };
  });

  await prueba(24, 'Producto agotado → no se invita a comprar', async () => {
    const prod = (await b.q(`insert into productos(tenant_id) values ('${A}') returning id`)).rows[0].id;
    await b.q('insert into t_stock values ($1, 0)', [prod]);
    const c = await b.caso({ productoId: prod });
    await b.evaluar();
    const e = await estado(c);
    assert.equal(e.motivo, 'producto_agotado');
    return e;
  });

  await prueba(25, 'Pausa de emergencia → nada se reserva ni se envía', async () => {
    await b.permitirEnvio();
    const c = await b.caso();
    await b.evaluar(); // queda aprobado (modo automático)
    await b.comoUsuario(ADMIN_A, `select public.luna27_pausa(true, 'prueba') r`);
    await b.evaluar();
    const prov = proveedorFalso();
    await lote(prov);
    assert.equal(prov.envios, 0);
    assert.equal((await b.opp(c.ficha)).motivo, 'pausa');
    assert.equal((await b.q('select luna_privada.disparar_envio_27() r')).rows[0].r, null);
    return { envios: prov.envios };
  });

  await prueba(26, 'Vendedor interviene durante la reserva → se suelta', async () => {
    await b.permitirEnvio();
    const c = await b.caso();
    await b.evaluar();
    await b.q(`insert into sales_messages(tenant_id, conversation_id, sender_type, status, message_text, created_at)
               values ($1,$2,'agent','sent','Hola, le escribe Pedro de la tienda',$3)`, [A, c.chat, iso(T - 60000)]);
    const prov = proveedorFalso();
    await lote(prov);
    assert.equal(prov.envios, 0);
    assert.equal((await b.opp(c.ficha)).motivo, 'actividad_posterior');
    return { envios: prov.envios };
  });

  await prueba(27, 'Compra registrada mientras se procesa → no se envía', async () => {
    await b.permitirEnvio();
    const c = await b.caso();
    await b.evaluar();
    await b.q(`insert into facturas(tenant_id, cliente_id, fecha) values ($1,$2,$3)`, [A, c.cliente, iso(T - 60000)]);
    const prov = proveedorFalso();
    await lote(prov);
    assert.equal(prov.envios, 0);
    assert.equal((await b.opp(c.ficha)).estado, 'comprado');
    return { envios: prov.envios };
  });

  await prueba(28, 'Proveedor acepta sin confirmación (200 sin id) → incierto; conciliación', async () => {
    await b.permitirEnvio();
    const c = await b.caso();
    await b.evaluar();
    const prov = proveedorFalso('sin_id');
    await lote(prov);
    assert.equal((await b.opp(c.ficha)).estado, 'incierto');
    await b.reloj(T + 3 * 60000);
    await lote(prov); // concilia leyendo historial; no reenvía
    assert.equal(prov.envios, 1);
    assert.equal((await b.opp(c.ficha)).estado, 'enviado');
    return { envios: prov.envios, lecturas: prov.lecturas };
  });

  await prueba(29, 'El mismo lote repetido 3 veces → un envío', async () => {
    await b.permitirEnvio();
    await b.caso();
    await b.evaluar();
    const prov = proveedorFalso();
    for (let i = 0; i < 3; i++) { await b.evaluar(); await lote(prov); }
    assert.equal(prov.envios, 1);
    return { envios: prov.envios, intentos: await intentos() };
  });

  await prueba(30, 'Reactivación tras una pausa → solo lo que sigue vigente, una vez', async () => {
    await b.permitirEnvio();
    const viejo = await b.caso({ tel: '8295550101', precioMs: T - 20 * H, ultimoClienteMs: T - 21 * H });
    const nuevo = await b.caso({ tel: '8495550102', precioMs: T - 18.5 * H, ultimoClienteMs: T - 19 * H });
    await b.comoUsuario(ADMIN_A, `select public.luna27_pausa(true, 'prueba') r`);
    await b.evaluar();
    await b.reloj(T + 3.5 * H); // el viejo ya pasó 24 h; el nuevo no
    await b.comoUsuario(ADMIN_A, 'select public.luna27_pausa(false) r');
    await b.evaluar();
    const prov = proveedorFalso();
    await lote(prov); await lote(prov);
    assert.equal(prov.envios, 1);
    assert.equal((await b.opp(viejo.ficha)).estado, 'vencido');
    assert.equal((await b.opp(nuevo.ficha)).estado, 'enviado');
    return { envios: prov.envios };
  });

  // ── Estrés: 100 intentos concurrentes sobre la misma oportunidad ──
  await prueba(31, 'Estrés: 100 reservas concurrentes sobre una oportunidad → 1', async () => {
    await b.permitirEnvio();
    const c = await b.caso();
    await b.evaluar();
    const o = await b.opp(c.ficha);
    const r = await Promise.all(Array.from({ length: 100 }, () => b.rpcServicio('luna27_reservar', { p_oportunidad: o.id }).catch((e) => ({ error: e.message }))));
    const ok = r.filter((x) => x?.intento).length;
    assert.equal(ok, 1, JSON.stringify(r.filter((x) => x?.error).slice(0, 2)));
    return { reservas: ok, negadas: r.filter((x) => x === null).length, errores: r.filter((x) => x?.error).length };
  });

  await prueba(32, 'Estrés: 100 lotes concurrentes con proveedor falso → 1 envío', async () => {
    await b.permitirEnvio();
    await b.caso();
    await b.evaluar();
    const prov = proveedorFalso();
    await Promise.all(Array.from({ length: 100 }, () => lote(prov).catch(() => null)));
    assert.equal(prov.envios, 1);
    return { envios: prov.envios };
  });

  await prueba(33, 'Estrés: 100 clientes distintos, límite diario 20 → 20 reservas', async () => {
    await b.permitirEnvio();
    for (let i = 0; i < 100; i++) await b.caso({ tel: '809' + String(5600000 + i) });
    await b.evaluar();
    const ids = (await b.q(`select id from luna_privada.oportunidades_27 where estado = 'aprobado'`)).rows.map((r) => r.id);
    const r = await Promise.all(ids.map((id) => b.rpcServicio('luna27_reservar', { p_oportunidad: id })));
    const n = r.filter((x) => x?.intento).length;
    assert.equal(n, 20);
    return { aprobadas: ids.length, reservadas: n };
  });

  await prueba(34, 'Seguridad del texto: plantillas con precio, descuento o números se rechazan', async () => {
    const malos = ['¡Saludos! Le tenemos un descuento especial hoy mismo.', '¡Saludos! Ya le llegó la pieza a RD$ mil.',
      'Saludos, quedan 2 unidades en stock para usted.', 'Hola {pieza}', '¡Saludos! Esto es un mensaje automático de seguimiento.'];
    for (const m of malos) {
      await assert.rejects(b.comoUsuario(ADMIN_A, `select public.luna27_config_guardar(jsonb_build_object('plantilla_general', $1::text)) r`, [m]));
    }
    const bueno = '¡Saludos! ¿Pudo resolver lo de la pieza? Estamos a la orden.';
    const cfg = await b.comoUsuario(ADMIN_A, `select public.luna27_config_guardar(jsonb_build_object('plantilla_general', $1::text, 'horas_espera', 2, 'hora_fin', 23, 'limite_diario', 999, 'dias_entre_cliente', 1)) r`, [bueno]);
    // 2.8.1 (requisito del propietario): una plantilla escrita por la empresa queda como PROPUESTA
    // pendiente; el envío automático usa solo la biblioteca cerrada del sistema (P1).
    if (b.con2812) {
      assert.equal(cfg.plantilla_general, '¡Saludos! 😊 ¿Pudo resolver con la pieza que le cotizamos? Si todavía la necesita, estamos a la orden para ayudarle.');
      assert.equal((await b.q('select estado from luna_privada.plantillas_28 where texto = $1', [bueno])).rows[0]?.estado, 'pendiente');
    } else assert.equal(cfg.plantilla_general, bueno);
    assert.equal(cfg.horas_espera, 18); assert.equal(cfg.hora_fin, 18); assert.equal(cfg.limite_diario, 50); assert.equal(cfg.dias_entre_cliente, 7);
    return { rechazadas: malos.length, efectiva: { horas_espera: cfg.horas_espera, hora_fin: cfg.hora_fin, limite: cfg.limite_diario } };
  });

  await prueba(35, 'Normalización de teléfonos dominicanos', async () => {
    const casos = { '8095550100': '8095550100', '18295550100': '8295550100', '+18495550100': '8495550100',
      '+1 (809) 555-0100': '8095550100', '001-809-555-0100': '8095550100', '+34 600 123 456': null, '555-0100': null, '': null };
    for (const [entrada, salida] of Object.entries(casos)) {
      assert.equal((await b.q('select luna_privada.tel_rd($1) t', [entrada])).rows[0].t, salida, entrada);
    }
    return { casos: Object.keys(casos).length };
  });

  await prueba(36, 'Modo aprobación manual: nada sale sin aprobar; editar exige aprobar de nuevo', async () => {
    await b.permitirEnvio('aprobacion');
    const c = await b.caso();
    await b.evaluar();
    const o = await b.opp(c.ficha);
    assert.equal(o.estado, 'pendiente_aprobacion');
    const prov = proveedorFalso();
    await lote(prov); assert.equal(prov.envios, 0);
    await b.comoUsuario(ADMIN_A, `select public.luna27_accion($1,'aprobar','{}') r`, [o.id]);
    // 2.8.1: editar = elegir otra plantilla APROBADA (el texto libre se rechaza; se prueba en probar-luna2812).
    const editado = b.con2812 ? '¡Hola! Queríamos saber si pudo resolver con su consulta. Estamos a su disposición para ayudarle.' : '¡Saludos! ¿Pudo resolver con la pieza? Seguimos a la orden.';
    await b.comoUsuario(ADMIN_A, `select public.luna27_accion($1,'editar',$2) r`, [o.id, JSON.stringify(b.con2812 ? { plantilla: 'P3' } : { mensaje: editado })]);
    assert.equal((await b.opp(c.ficha)).estado, 'pendiente_aprobacion');
    await lote(prov); assert.equal(prov.envios, 0);
    await b.comoUsuario(ADMIN_A, `select public.luna27_accion($1,'aprobar','{}') r`, [o.id]);
    await lote(prov); assert.equal(prov.envios, 1);
    assert.equal(prov.enviados[0].texto, editado);
    return { envios: prov.envios };
  });

  await prueba(37, 'Simulación con autorización real pero modo simulación → cero envíos y cero HTTP', async () => {
    await b.q(`update luna_privada.config_27 set envio_real_autorizado = true where empresa = '${A}'`);
    await b.caso();
    await b.evaluar();
    const prov = proveedorFalso();
    await lote(prov);
    assert.equal(prov.envios, 0);
    assert.equal((await b.q('select luna_privada.disparar_envio_27() r')).rows[0].r, null);
    assert.equal(await llamadasHttp(), 0);
    return { envios: 0 };
  });

  await prueba(38, 'Auditoría diaria: la sección 2.7 se agrega sin cambiar el resto del correo', async () => {
    const { readFileSync } = await import('node:fs');
    const base = readFileSync('sql/luna_auditoria_morla.sql', 'utf8');
    await b.q(base);
    const c = await b.caso();
    await b.evaluar();
    // Correo ANTES de la 2.7 (en el banco "hoy" se fija al 17/12 para que haya días que informar).
    const fijarHoy = (sql) => sql.replace("hoy date:=(now() at time zone 'America/Santo_Domingo')::date;", "hoy date:='2026-12-17';");
    await b.q(fijarHoy(base.slice(base.indexOf('create or replace function luna_privada.encolar()'), base.indexOf('revoke all on all functions'))));
    await b.q('select luna_privada.encolar()');
    const antes = (await b.q('select html from correos_pendientes order by id')).rows.map((r) => r.html);
    await b.q('truncate correos_pendientes, luna_privada.informes');
    const nueva = readFileSync('sql/luna_seguimiento_27_auditoria.sql', 'utf8');
    await b.q(nueva);
    const cuerpo = nueva.slice(nueva.indexOf('create or replace function luna_privada.encolar()'), nueva.indexOf('revoke all on all functions'));
    await b.q(fijarHoy(cuerpo));
    const n = (await b.q('select luna_privada.encolar() n')).rows[0].n;
    const despues = (await b.q('select html, para, tipo from correos_pendientes order by id')).rows;
    assert.equal(n, 2); assert.equal(despues.length, antes.length);
    for (let i = 0; i < antes.length; i++) {
      const sin27 = despues[i].html.replace(/<h3>Seguimiento comercial \(Luna 2\.7\)<\/h3>[\s\S]*?<p style="color:#5b6b7f">[^<]*<\/p>/, '');
      assert.equal(sin27, antes[i], 'el resto del correo debe quedar igual');
      assert.equal(despues[i].para, 'destino-de-prueba@invalid');
      assert.equal(despues[i].tipo, 'auditoria_luna');
    }
    assert.match(despues[0].html, /Seguimiento comercial \(Luna 2\.7\)/);
    assert.match(despues[0].html, /Envío real: <b>NO autorizado<\/b>/);
    assert.doesNotMatch(despues[0].html, new RegExp(c.tel));
    // Si la sección falla, el correo sale igual.
    await b.q('alter table luna_privada.eventos_27 rename to eventos_27_x');
    const sinSeccion = (await b.q(`select luna_privada.resumen_27_html('2026-12-16') h`)).rows[0].h;
    await b.q('alter table luna_privada.eventos_27_x rename to eventos_27');
    assert.equal(sinSeccion, null);
    return { correos: despues.length };
  });

  await prueba(39, 'Reversión: retira todo, encolar() vuelve a ser el original, y se puede reinstalar', async () => {
    const { readFileSync } = await import('node:fs');
    const md5 = async () => (await b.q(`select md5(prosrc) h from pg_proc p join pg_namespace s on s.oid = p.pronamespace
                                       where s.nspname = 'luna_privada' and p.proname = 'encolar'`)).rows[0]?.h;
    await b.q(readFileSync('sql/luna_auditoria_morla.sql', 'utf8'));
    const original = await md5();
    await b.q(readFileSync('sql/luna_seguimiento_27_auditoria.sql', 'utf8'));
    assert.notEqual(await md5(), original);
    // Con la 2.7.7 instalada, primero se retira la 2.7.7 (procedimiento documentado).
    if (b.con2821) await b.q(readFileSync('sql/luna_seguimiento_2821_revertir.sql', 'utf8'));
    if (b.con2812) await b.q(readFileSync('sql/luna_seguimiento_2812_revertir.sql', 'utf8'));
    if (b.con277) await b.q(readFileSync('sql/luna_seguimiento_277_revertir.sql', 'utf8'));
    await b.q(readFileSync('sql/luna_seguimiento_27_revertir.sql', 'utf8'));
    assert.equal(await md5(), original);
    const quedan = (await b.q(`select count(*)::int n from pg_proc where proname like 'luna27_%'`)).rows[0].n;
    const tablas = (await b.q(`select count(*)::int n from pg_tables where schemaname = 'luna_privada' and tablename like '%_27'`)).rows[0].n;
    assert.equal(quedan, 0); assert.equal(tablas, 0);
    await b.instalar(); // vuelve a instalarse limpio
    await b.q(`insert into t_reloj select $1 where not exists (select 1 from t_reloj)`, [iso(T)]);
    return { funciones_restantes: quedan, tablas_restantes: tablas };
  });
} finally {
  await b.cerrar();
}

const ok = resultados.filter((r) => r.ok).length;
const salida = {
  etapa: '2.7', generado: new Date().toISOString(), motor: 'PostgreSQL 17 embebido (aislado) + proveedor falso',
  total: resultados.length, aprobadas: ok, fallidas: resultados.length - ok, duracion_ms: Date.now() - inicio,
  envios_reales: 0, resultados,
};
mkdirSync('docs/evidencias/luna27', { recursive: true });
writeFileSync('docs/evidencias/luna27/integracion.json', JSON.stringify(salida, null, 1) + '\n');
console.log(`\n${ok}/${resultados.length} pruebas aprobadas · docs/evidencias/luna27/integracion.json`);
process.exit(ok === resultados.length ? 0 : 1);
