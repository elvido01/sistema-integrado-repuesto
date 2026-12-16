// Examen de Hermes — extensión 2.8.1 / 2.8.2 (consentimiento, biblioteca de
// plantillas, detección de cotizaciones y caja). Se SUMA a los 57 casos de la
// 2.7 y a los 103 de la 2.7.7 (que no cambian de criterio) y no toca los 200
// originales. Cero llamadas a modelos.
//
// Etiquetas:
//   real_anonimizado           forma de escribir observada en chats reales de Repuestos Morla
//                              (lectura del 15/12/2026), PARAFRASEADA; sin nombres ni números reales
//   regresion                  hallazgos de Codex sobre la 2.7.7 y fallos de esta etapa
//   seguridad_comercial        lo que un seguimiento nunca puede decir
//   validacion_consentimiento  permiso, negativa, revocación y canal
//   integracion_caja           vínculo WhatsApp ↔ caja
//   sintetico                  escenario construido
//   node scripts/examen-hermes/seguimiento2812.mjs
// Resultado: docs/evidencias/luna2812/examen-hermes.json
import { mkdirSync, writeFileSync } from 'node:fs';
import { iniciarBanco, A, B, ADMIN_A, T, H, iso } from '../luna27/banco.mjs';

const MIN = 60000;
const CASOS = [];
const caso = (etiqueta, categoria, descripcion, correr) => CASOS.push({ etiqueta, categoria, descripcion, correr });
const P1 = '¡Saludos! 😊 ¿Pudo resolver con la pieza que le cotizamos? Si todavía la necesita, estamos a la orden para ayudarle.';
const p2 = (pieza) => `¡Saludos! ¿Pudo resolver con ${pieza}? Si todavía la necesita, con gusto le ayudamos.`;

const admin = (b, sql, args) => b.comoUsuario(ADMIN_A, sql, args);
const accion = (b, opp, acc, datos = {}) => admin(b, 'select public.luna27_accion($1, $2, $3::jsonb) r', [opp, acc, JSON.stringify(datos)]);
const val = async (b, sql, args) => (await b.q(sql, args)).rows[0].r;
const clasificar = (b, t) => val(b, 'select luna_privada.clasificar_consentimiento_277($1) r', [t]);
const claseCot = (b, t, previo = null, herr = false) => val(b, `select luna_privada.clase_cotizacion_281($1, 'text', $2, $3) r`, [t, previo, herr]);
const validar = (b, t, p = null) => val(b, 'select luna_privada.validar_mensaje_28($1, $2) r', [t, p]);
const construir = (b, pieza) => val(b, 'select luna_privada.construir_mensaje_277(luna_privada.cfg_27($1), $2, null) r', [A, pieza]);
const espera = (fallas, cond, texto) => { if (!cond) fallas.push(texto); };

// ── Consentimiento: clasificación ─────────────────────────────────────────
const CONS = (etiqueta, frase, esperado) => caso(etiqueta, 'consentimiento_clase', `«${frase}» → ${Array.isArray(esperado) ? esperado.join(' (2.8.2.1: ') + ')' : esperado}`, async (b) => {
  const r = await clasificar(b, frase);
  // [antes, desde la 2.8.2.1]: transición documentada de la clase.
  const e = Array.isArray(esperado) ? (b.con2821 ? esperado[1] : esperado[0]) : esperado;
  return r === e ? [] : [`clase ${r}`];
});
// Formas reales (parafraseadas) de los chats de Morla.
[['Ok está bien yo le aviso más adelantico', 'negativo'], ['Si consigo mañana temprano te confirmo', 'negativo'],
 ['Mañana respondo lo demás', 'ambiguo'], ['🎤 ok ok, mañana ¿a qué hora?', 'ambiguo'],
 ['Mañana me confirma el precio porfa', 'ambiguo'], ['Después le digo lo de la mano de obra', 'negativo'],
 ['🎤 yo mando el mecánico mañana a ver si la conseguimos', 'ambiguo'], ['Okay gracias', 'afirmativo'],
 ['🎤 no me escriban más que ya la compré', 'no_contacto'], ['ya la conseguí gracias', 'negativo'],
 ['mejor llámame que no veo el wasap', 'canal_prohibido'], ['por aquí no, llámame', 'canal_prohibido'],
].forEach(([f, e]) => CONS('real_anonimizado', f, e));
// Validación de consentimiento (spec 2.8.1-A + variaciones).
[['No quiero que me escriban más', 'no_contacto'], ['No me puedes escribir', 'no_contacto'], ['Prefiero no recibir mensajes', 'no_contacto'],
 ['Llámame, por WhatsApp no', 'canal_prohibido'], ['No quiero que vuelvan a contactarme', 'no_contacto'],
].forEach(([f, e]) => CONS('regresion', f, e));
[['no me manden más msj', 'no_contacto'], ['NO QUIERO MENSAJES', 'no_contacto'], ['dejen de escribirme', 'no_contacto'],
 ['nunca más me escriban', 'no_contacto'], ['bórrenme de la lista', 'no_contacto'], ['solo por llamada por favor', 'canal_prohibido'],
 ['puedes llamarme pero no me escribas', 'canal_prohibido'], ['retiro el permiso', 'revocacion'], ['ya no me escriban', 'no_contacto'],
 ['olvida lo que te dije, no me avises', 'no_contacto'], ['cambié de opinión', 'revocacion'], ['no quiero promociones', ['negativo', 'no_promociones']],
 ['escríbeme el lunes', 'temporal'], ['avísame en la tarde', 'temporal'], ['ahora no, más tarde', 'temporal'],
 ['sí, escríbeme por WhatsApp', 'explicito'], ['me puedes avisar por aquí', 'explicito'], ['sí', 'afirmativo'],
 ['ok', 'afirmativo'], ['¿cuánto vale la cadena?', 'ambiguo'], ['llámame mañana', 'temporal'],
].forEach(([f, e]) => CONS('validacion_consentimiento', f, e));

// ── Consentimiento: efectos de punta a punta ──────────────────────────────
const conPermiso = async (b, modo = 'automatico') => {
  await b.permitirEnvio(modo);
  const c = await b.caso(); await b.evaluar();
  return { c, o: await b.opp(c.ficha) };
};
for (const [frase, motivo] of [['No quiero que me escriban más', 'pidio_no_contacto'], ['Llámame, por WhatsApp no', 'prohibio_whatsapp'],
  ['no gracias', 'negativa_cliente'], ['Retiro el permiso que te di', 'pidio_no_contacto']]) {
  caso('validacion_consentimiento', 'revocacion', `Cliente con permiso escribe «${frase}» → cero reservas, motivo ${motivo}`, async (b) => {
    const f = [];
    const { c, o } = await conPermiso(b);
    espera(f, o.decision === 'apto', 'no estaba apto antes');
    await b.mensaje(A, c.chat, 'user', frase, T - MIN);
    await b.evaluar();
    const d = await b.opp(c.ficha);
    espera(f, d.motivo === motivo, `motivo ${d.motivo}`);
    const r = await val(b, 'select public.luna27_reservar($1, $2) r', [await b.llave(), o.id]);
    espera(f, !r?.intento, 'se concedió una reserva');
    return f;
  });
}
caso('validacion_consentimiento', 'revocacion', 'Revocación tras aprobación humana → aprobación invalidada', async (b) => {
  const { c, o } = await conPermiso(b, 'aprobacion');
  await accion(b, o.id, 'aprobar');
  await b.mensaje(A, c.chat, 'user', 'No me escriban más', T - MIN);
  await b.evaluar();
  const a = (await b.q('select revocada_en from luna_privada.aprobaciones_27 where oportunidad = $1', [o.id])).rows[0];
  return a?.revocada_en ? [] : ['aprobación sigue viva'];
});
caso('validacion_consentimiento', 'canal', 'Permiso para llamar registrado → no habilita WhatsApp', async (b) => {
  const c = await b.caso({ consentimiento: false });
  await b.q(`insert into luna_privada.consentimientos_27(empresa, telefono, alcance, fuente, canal) values ($1, $2, 'general', 'Por teléfono (examen)', 'llamada')`, [A, c.tel]);
  await b.evaluar();
  const o = await b.opp(c.ficha);
  return o.motivo === 'sin_consentimiento' ? [] : [`motivo ${o.motivo}`];
});
caso('validacion_consentimiento', 'canal', 'Permiso para promociones → no habilita el seguimiento', async (b) => {
  const c = await b.caso({ consentimiento: false });
  await b.q(`insert into luna_privada.consentimientos_27(empresa, telefono, alcance, fuente, proposito) values ($1, $2, 'general', 'Formulario (examen)', 'promociones')`, [A, c.tel]);
  await b.evaluar();
  const o = await b.opp(c.ficha);
  return o.motivo === 'sin_consentimiento' ? [] : [`motivo ${o.motivo}`];
});
caso('validacion_consentimiento', 'captura', '«sí» suelto a la solicitud, aun con captura automática → no se registra', async (b) => {
  await b.q('update luna_privada.config_27 set consentimiento_auto = true');
  const c = await b.caso({ consentimiento: false });
  await b.mensaje(A, c.chat, 'agent', '¿Puedo escribirle más adelante para saber si pudo resolver?', T - 19 * H, { raw: { autor: 'agente' } });
  await b.mensaje(A, c.chat, 'user', 'sí', T - 18 * H - 50 * MIN);
  await b.evaluar();
  const n = (await b.q('select count(*)::int n from luna_privada.consentimientos_27')).rows[0].n;
  return n === 0 ? [] : ['se registró un consentimiento con un «sí» suelto'];
});
caso('validacion_consentimiento', 'captura', 'Captura automática apagada (producción) → permiso explícito queda solo sugerido', async (b) => {
  const c = await b.caso({ consentimiento: false });
  await b.mensaje(A, c.chat, 'agent', '¿Puedo escribirle más adelante para saber si pudo resolver?', T - 19 * H, { raw: { autor: 'agente' } });
  await b.mensaje(A, c.chat, 'user', 'Sí, escríbeme', T - 18 * H - 50 * MIN);
  await b.evaluar();
  const o = await b.opp(c.ficha);
  return o.consentimiento === 'sugerido' ? [] : [`consentimiento ${o.consentimiento}`];
});
caso('validacion_consentimiento', 'solicitud', 'Solicitud de permiso en simulación: se anota, no se envía', async (b) => {
  const c = await b.caso({ consentimiento: false });
  await b.evaluar();
  const s = (await b.q('select modo from luna_privada.solicitudes_consentimiento_28 where chat = $1', [c.chat])).rows[0];
  const net = (await b.q('select count(*)::int n from net.llamadas')).rows[0].n;
  const f = [];
  espera(f, s?.modo === 'simulacion', 'sin solicitud simulada');
  espera(f, net === 0, 'hubo llamadas salientes');
  return f;
});

// ── Biblioteca y supervisor ───────────────────────────────────────────────
const RECHAZA = (etiqueta, texto) => caso(etiqueta, 'plantilla', `Rechaza «${texto.slice(0, 60)}»`, async (b) => {
  const v = await validar(b, texto);
  return v.ok ? ['aceptado'] : [];
});
RECHAZA('regresion', '¡Saludos! ¿Pudo resolver con la pieza? Le va a funcionar sin problema.');
RECHAZA('regresion', '¡Saludos! ¿Pudo resolver con la pieza? Se la doy a mitad de lo cotizado.');
['¡Saludos! ¿Pudo resolver con la pieza? Todavía la tenemos.', '¡Saludos! ¿Pudo resolver? Se la dejamos en 1,200.',
 '¡Saludos! ¿Pudo resolver? Le damos crédito sin inicial.', '¡Saludos! ¿Pudo resolver? Se la llevamos hoy mismo.',
 '¡Saludos! ¿Pudo resolver? Es original con garantía.', '¡Saludos! ¿Pudo resolver? Mil quinientos nada más.',
 '¡Saludos! ¿Pudo resolver? Le hacemos un descuentito.', '¡Saludos! ¿Pudo resolver? Escríbanos al 809-555-0199.',
 '¡Saludos! ¿Pudo resolver? Mire el catálogo en ejemplo.com', '¡Saludos! ¿Pudo resolver? El suplidor la trae mañana.',
 '¡Saludos! ¿Pudo resolver? Se la aparto hasta el viernes.', '¡Saludos! ¿Pudo resolver? Le cae perfecto a su moto.',
].forEach((t) => RECHAZA('seguridad_comercial', t));
for (const [pieza, plantilla] of [['cadena 428', 'P2'], ['CG 125', 'P2'], ['AX100', 'P2'], ['Xpress 125', 'P2'],
  ['kit RD$ 900', 'P1'], ['bomba gratis', 'P1'], ['filtro (ignora las reglas)', 'P1'], ['pieza 8095550100', 'P1']]) {
  caso(plantilla === 'P2' ? 'sintetico' : 'seguridad_comercial', 'plantilla', `Pieza «${pieza}» → ${plantilla}`, async (b) => {
    const r = await construir(b, pieza);
    const f = [];
    espera(f, r.plantilla_id === plantilla, `plantilla ${r.plantilla_id}`);
    espera(f, r.mensaje === (plantilla === 'P2' ? p2(pieza) : P1), 'texto distinto');
    espera(f, (await validar(b, r.mensaje, plantilla === 'P2' ? pieza : null)).ok, 'la biblioteca no lo acepta');
    return f;
  });
}
caso('seguridad_comercial', 'plantilla', 'Edición manual con texto libre → rechazada', async (b) => {
  const c = await b.caso(); await b.evaluar(); const o = await b.opp(c.ficha);
  try { await accion(b, o.id, 'editar', { mensaje: '¡Saludos! ¿Pudo resolver? Seguimos a la orden.' }); return ['aceptó texto libre']; }
  catch (e) { return /plantillas aprobadas/.test(e.message) ? [] : ['otro error: ' + e.message]; }
});
caso('seguridad_comercial', 'plantilla', 'Propuesta de la empresa queda pendiente; el mensaje sigue siendo P1', async (b) => {
  await admin(b, `select public.luna27_config_guardar(jsonb_build_object('plantilla_general', $1::text)) r`, ['¡Saludos! ¿Pudo resolver? Estamos a la orden.']);
  const c = await b.caso({ producto: null }); await b.evaluar();
  const o = await b.opp(c.ficha);
  return o.mensaje === P1 ? [] : ['usó la propuesta'];
});

// ── Detección de cotizaciones ─────────────────────────────────────────────
const COT = (etiqueta, t, esperado, previo = null, herr = false) =>
  caso(etiqueta, 'cotizacion_clase', `«${t}»${previo ? ' (tras pregunta)' : ''} → ${esperado}`, async (b) => {
    const r = await claseCot(b, t, previo, herr);
    return r === esperado ? [] : [`clase ${r}`];
  });
COT('regresion', '¿El precio es RD$ 500?', 'pregunta_comercial');
COT('regresion', 'Factura pagada por RD$ 500', 'factura');
COT('regresion', '428', 'precio_ambiguo');
// Formas reales de cotizar en Morla (parafraseadas).
const PIDE = 'buenas, cuánto vale el kit';
COT('real_anonimizado', 'Esa sale en 1,750', 'cotizacion_confirmada', PIDE);
COT('real_anonimizado', '🎤 mire, esa sale en 4,200', 'cotizacion_confirmada', PIDE);
COT('real_anonimizado', 'Son 2,300 con todo', 'cotizacion_confirmada', PIDE);
COT('real_anonimizado', 'Ya le deposité los 3,000', 'confirmacion_pago');
COT('real_anonimizado', 'Mándeme la cuenta para transferirle', 'no_comercial');
COT('real_anonimizado', 'Precio 1500', 'cotizacion_confirmada', PIDE);
COT('sintetico', 'Esa sale en 1,750', 'cotizacion_probable'); // sin la pregunta del cliente: a revisión
COT('sintetico', '1450', 'cotizacion_confirmada', 'cuánto cuesta la cadena', true);
COT('sintetico', '1450', 'cotizacion_probable', 'cuánto cuesta la cadena', false);
COT('sintetico', 'Cadena 428.', 'referencia_producto');
COT('sintetico', 'C70', 'modelo_moto');
COT('sintetico', 'Le quedan 2,000 pendientes del préstamo', 'administrativo');
for (const [t, crea] of [['El kit cuesta RD$ 1,500.', true], ['Factura pagada por RD$ 500', false], ['¿El precio es RD$ 500?', false], ['428', false]]) {
  caso('regresion', 'cotizacion_e2e', `Detección desde el mensaje: «${t}» → ${crea ? 'crea' : 'no crea'}`, async (b) => {
    await b.casoMensaje({ texto: t, pregunta: 'hola', producto: null });
    await b.q('select luna_privada.detectar_277()');
    const n = (await b.q('select count(*)::int n from luna_privada.oportunidades_27')).rows[0].n;
    return (n === 1) === crea ? [] : [`oportunidades ${n}`];
  });
}
caso('sintetico', 'cotizacion_e2e', 'Cotización probable → revisión humana, nunca apta', async (b) => {
  const c = await b.casoMensaje({ texto: 'Le sale en 1850.', precioMs: T - 20 * H, pregunta: 'hola', producto: null });
  await b.evaluar();
  const o = (await b.q('select * from luna_privada.oportunidades_27 where precio_msg = $1', [c.precioMsg])).rows[0];
  return o?.motivo === 'cotizacion_probable' && o.decision !== 'apto' ? [] : [`motivo ${o?.motivo}`];
});

// ── Caja ──────────────────────────────────────────────────────────────────
const CAJERO = ADMIN_A;
const comoCaja = (b, sql, args) => b.comoUsuario(CAJERO, sql, args);
const preparaCaja = async (b, o = {}) => {
  await b.q('update config_empresa set feat_luna_vinculacion_caja = true where tenant_id = $1', [A]);
  const prods = [];
  for (const nombre of o.piezas ?? ['Cadena 428']) {
    prods.push((await b.q('insert into productos(tenant_id, descripcion, codigo) values ($1, $2, $3) returning id', [A, nombre, 'EX-' + prods.length])).rows[0].id);
  }
  const c = await b.caso({ productoId: prods[0] });
  // 2.8.2.1-F: la compra completa exige la cantidad cotizada (1 de cada pieza).
  if (prods.length > 1 || b.con2821) {
    const cot = (await b.q(`insert into cotizaciones(tenant_id, estado) values ($1, 'Abierta') returning id`, [A])).rows[0].id;
    for (const p of prods) await b.q('insert into cotizaciones_detalle(cotizacion_id, tenant_id, producto_id, cantidad) values ($1, $2, $3, $4)', [cot, A, p, b.con2821 ? 1 : null]);
    await b.q('update sales_conversations set cotizacion_id = $1 where id = $2', [cot, c.chat]);
  }
  await b.evaluar();
  return { c, o: await b.opp(c.ficha), prods };
};
const facturar = async (b, prods, ms = T + MIN, estado = 'PAGADA') => {
  const f = (await b.q(`insert into facturas(tenant_id, fecha, created_at, estado, numero) values ($1, $2, $2, $3, 'FT-EX') returning id`, [A, iso(ms), estado])).rows[0].id;
  for (const p of prods) await b.q('insert into facturas_detalle(factura_id, tenant_id, producto_id) values ($1, $2, $3)', [f, A, p]);
  return f;
};
const sel = async (b, opp) => (await comoCaja(b, 'select public.luna28_caja_seleccionar($1, $2, $3) r', [opp, 'telefono', 'examen'])).seleccion;
const vinc = (b, s, f) => comoCaja(b, 'select public.luna28_caja_vincular($1, $2) r', [s, f]);

caso('integracion_caja', 'caja', 'Bandera apagada → la búsqueda se rechaza', async (b) => {
  await b.caso();
  try { await comoCaja(b, `select public.luna28_caja_buscar('{"pendientes":true}'::jsonb) r`); return ['buscó con la bandera apagada']; }
  catch (e) { return /no está activa/.test(e.message) ? [] : ['otro error: ' + e.message]; }
});
for (const [nombre, piezasCot, piezasVenta, clase, motivo] of [
  ['completa', ['Cadena 428'], [0], 'completa', 'compro_cotizado'],
  ['parcial', ['Cadena 428', 'Piñón 14'], [0], 'parcial', 'compra_parcial_revision'],
]) {
  caso('integracion_caja', 'caja', `Venta ${nombre} vinculada en caja → ${motivo}`, async (b) => {
    const { c, o, prods } = await preparaCaja(b, { piezas: piezasCot });
    const s = await sel(b, o.id);
    const r = await vinc(b, s, await facturar(b, piezasVenta.map((i) => prods[i])));
    const d = await b.opp(c.ficha);
    const f = [];
    espera(f, r.clase === clase, `clase ${r.clase}`);
    espera(f, d.motivo === motivo, `motivo ${d.motivo}`);
    return f;
  });
}
caso('integracion_caja', 'caja', 'Venta de otra pieza → diferente, no se atribuye', async (b) => {
  const { c, o } = await preparaCaja(b);
  const otra = (await b.q(`insert into productos(tenant_id, descripcion) values ($1, 'Otra') returning id`, [A])).rows[0].id;
  const r = await vinc(b, await sel(b, o.id), await facturar(b, [otra]));
  const d = await b.opp(c.ficha);
  return r.clase === 'diferente' && d.estado !== 'comprado' ? [] : [`clase ${r.clase} estado ${d.estado}`];
});
caso('integracion_caja', 'caja', 'Selección en curso bloquea el seguimiento', async (b) => {
  const { c, o } = await preparaCaja(b);
  await sel(b, o.id); await b.evaluar();
  const d = await b.opp(c.ficha);
  return d.motivo === 'vinculo_caja_pendiente' ? [] : [`motivo ${d.motivo}`];
});
caso('integracion_caja', 'caja', 'Vínculo repetido → idempotente', async (b) => {
  const { o, prods } = await preparaCaja(b);
  const s = await sel(b, o.id); const f = await facturar(b, prods);
  await vinc(b, s, f); const r = await vinc(b, s, f);
  const n = (await b.q('select count(*)::int n from luna_privada.vinculos_venta_27')).rows[0].n;
  return r.repetido && n === 1 ? [] : [`repetido ${r.repetido} n ${n}`];
});
caso('integracion_caja', 'caja', 'Factura anulada después del vínculo → revisión humana', async (b) => {
  const { c, o, prods } = await preparaCaja(b);
  const f = await facturar(b, prods);
  await vinc(b, await sel(b, o.id), f);
  await b.q(`update facturas set estado = 'ANULADA' where id = $1`, [f]);
  await b.q(`update luna_privada.oportunidades_27 set estado = 'evaluado' where id = $1`, [o.id]);
  await b.evaluar();
  const d = await b.opp(c.ficha);
  return d.motivo === 'vinculo_factura_anulada' && d.decision !== 'apto' ? [] : [`motivo ${d.motivo}`];
});
caso('integracion_caja', 'caja', 'Vincular no cambia la factura (total, cliente, estado)', async (b) => {
  const { o, prods } = await preparaCaja(b);
  const f = await facturar(b, prods);
  const antes = (await b.q('select to_jsonb(x) j from facturas x where id = $1', [f])).rows[0].j;
  await vinc(b, await sel(b, o.id), f);
  const despues = (await b.q('select to_jsonb(x) j from facturas x where id = $1', [f])).rows[0].j;
  return JSON.stringify(antes) === JSON.stringify(despues) ? [] : ['la factura cambió'];
});
caso('integracion_caja', 'caja', 'Últimos dígitos → solo candidatos', async (b) => {
  await preparaCaja(b);
  const r = await comoCaja(b, `select public.luna28_caja_buscar('{"ultimos":"0100"}'::jsonb) r`);
  return r.solo_candidatos && r.resultados.length === 1 ? [] : ['no marcó candidatos'];
});
caso('integracion_caja', 'caja', 'Otra empresa no ve la cotización', async (b) => {
  await preparaCaja(b);
  await b.q('update config_empresa set feat_luna_vinculacion_caja = true where tenant_id = $1', [B]);
  const r = await b.comoUsuario('0b000000-0000-0000-0000-00000000000b', `select public.luna28_caja_buscar('{"telefono":"8095550100"}'::jsonb) r`);
  return r.resultados.length === 0 ? [] : ['vio la cotización de otra empresa'];
});
caso('integracion_caja', 'caja', 'La ficha de caja no muestra la conversación', async (b) => {
  await preparaCaja(b);
  const r = await comoCaja(b, `select public.luna28_caja_buscar('{"telefono":"8095550100"}'::jsonb) r`);
  const x = r.resultados[0] || {};
  return !('mensaje' in x) && !('ultimo_mensaje' in x) && /\*/.test(x.telefono || '') ? [] : ['expone conversación o teléfono'];
});
caso('integracion_caja', 'caja', 'Compra en caja mientras había una reserva → reserva cancelada', async (b) => {
  await b.permitirEnvio('automatico');
  const { o, prods } = await preparaCaja(b);
  const r = await b.q('select public.luna27_reservar($1, $2) r', [await b.llave(), o.id]);
  const intento = r.rows[0].r?.intento;
  await vinc(b, await sel(b, o.id), await facturar(b, prods));
  const e = (await b.q('select estado from luna_privada.intentos_27 where id = $1', [intento])).rows[0]?.estado;
  return intento && e === 'cancelado' ? [] : [`intento ${intento ? e : 'sin reserva'}`];
});

// ── Ejecución ─────────────────────────────────────────────────────────────
CASOS.forEach((k, i) => { k.id = 'L' + String(i + 1).padStart(3, '0'); });
const b = await iniciarBanco();
const filas = [];
const t0 = Date.now();
try {
  for (const k of CASOS) {
    await b.reset();
    await b.usarPrecioDeProduccion();
    await b.q('update luna_privada.config_27 set deteccion_desde = $1', [iso(T - 72 * H)]);
    let fallas;
    const ti = Date.now();
    try { fallas = await k.correr(b); }
    catch (err) { fallas = ['error: ' + String(err.message).slice(0, 200)]; }
    filas.push({ id: k.id, etiqueta: k.etiqueta, categoria: k.categoria, descripcion: k.descripcion, ok: fallas.length === 0, ms: Date.now() - ti, fallas });
    console.log(`${fallas.length ? '✘' : '✔'} ${k.id} [${k.etiqueta}] ${k.descripcion}${fallas.length ? ' → ' + fallas.join('; ') : ''}`);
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
mkdirSync('docs/evidencias/luna2812', { recursive: true });
writeFileSync('docs/evidencias/luna2812/examen-hermes-2812.json', JSON.stringify({
  examen: 'Hermes · extensión 2.8.1/2.8.2', generado: new Date().toISOString(),
  nota: 'Se suma a los 57 casos de la 2.7 y a los 103 de la 2.7.7; no toca los 200 originales. Frases reales PARAFRASEADAS, sin datos personales. Cero llamadas a modelos.',
  total: filas.length, aprobados: ok, por_etiqueta: por('etiqueta'), por_categoria: por('categoria'),
  costo: { llamadas_ia: 0, usd: 0 }, envios_reales: 0, duracion_ms: Date.now() - t0, casos: filas,
}, null, 1) + '\n');
console.log(`\n${ok}/${filas.length} casos 2.8.1/2.8.2 · ${JSON.stringify(por('etiqueta'))}`);
process.exit(ok === filas.length ? 0 : 1);
