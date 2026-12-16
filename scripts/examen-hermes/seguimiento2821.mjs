// Examen de Hermes — extensión 2.8.2.1 (suspensión de aprobaciones,
// negativas, canal, cantidades, permisos de caja, concurrencia). Se SUMA a los
// 57 casos de la 2.7, los 103 de la 2.7.7 y los 104 de la 2.8.1/2.8.2 (que no
// cambian de criterio salvo las transiciones documentadas) y NO toca los 200
// originales del agente conversacional. Cero llamadas a modelos: el motor de
// seguimiento es determinista.
//
// Etiquetas:
//   regresion_fallo        hallazgos de la auditoría de Codex (2.8.1/2.8.2) y variantes
//   real_anonimizado       forma de escribir observada en chats reales de Repuestos Morla,
//                          PARAFRASEADA; sin nombres ni números reales
//   sintetico              escenario construido
//   seguridad_comercial    lo que un seguimiento nunca puede hacer
//   consentimiento         permiso, negativa, revocación, canal
//   integracion_financiera caja, cantidades, devoluciones, anulaciones
//   concurrencia           operaciones simultáneas, duplicados, fuera de orden
//   node scripts/examen-hermes/seguimiento2821.mjs
// Resultado: docs/evidencias/luna2821/examen-hermes-2821.json
import { mkdirSync, writeFileSync } from 'node:fs';
import { iniciarBanco, proveedorFalso, A, B, ADMIN_A, T, H, iso } from '../luna27/banco.mjs';
import { ejecutarLote } from '../../supabase/functions/_shared/seguimientoLuna.mjs';

const MIN = 60000;
const CAJERO = '1e000000-0000-0000-0000-0000000000c1';
const CAJERO2 = '1e000000-0000-0000-0000-0000000000c2';
const CASOS = [];
const caso = (etiqueta, categoria, descripcion, correr) => CASOS.push({ etiqueta, categoria, descripcion, correr });
const val = async (b, sql, args) => (await b.q(sql, args)).rows[0]?.r;
const clasificar = (b, t) => val(b, 'select luna_privada.clasificar_consentimiento_277($1) r', [t]);
const canales = (b, t) => val(b, 'select luna_privada.canales_2821($1, $2) r', [t, iso(T)]);
const accion = (b, opp, acc, datos = {}, u = ADMIN_A) =>
  b.comoUsuario(u, 'select public.luna27_accion($1, $2, $3::jsonb) r', [opp, acc, JSON.stringify(datos)]);
const lote = (b, prov, extra = {}) => ejecutarLote({ rpc: (n, a) => b.rpcServicio(n, a), envioReal: true, ms: 200,
  enviar: (x) => prov.enviar(x), historial: (x) => prov.historial(x), ...extra });
const cant = (b, opp) => val(b, 'select luna_privada.cantidades_2821($1) r', [opp]);
const producto = async (b, nombre = 'Cadena 428', medida = null) =>
  val(b, 'insert into productos(tenant_id, descripcion, medida) values ($1, $2, $3) returning id r', [A, nombre, medida]);
async function factura(b, lineas, o = {}) {
  const f = await val(b, `insert into facturas(tenant_id, fecha, created_at, estado) values ($1, $2, $2, $3) returning id r`,
    [o.empresa ?? A, iso(o.ms ?? T + MIN), o.estado ?? 'PAGADA']);
  for (const l of lineas) await b.q('insert into facturas_detalle(factura_id, tenant_id, producto_id, cantidad) values ($1, $2, $3, $4)', [f, o.empresa ?? A, l.p, l.c]);
  return f;
}
async function cotizacion(b, lineas) {
  const cot = await val(b, `insert into cotizaciones(tenant_id, estado) values ($1, 'Abierta') returning id r`, [A]);
  for (const l of lineas) await b.q('insert into cotizaciones_detalle(cotizacion_id, tenant_id, producto_id, cantidad, unidad) values ($1, $2, $3, $4, $5)', [cot, A, l.p, l.c, l.u ?? null]);
  const c = await b.caso({ productoId: lineas[0].p, cotizacion: cot });
  await b.evaluar();
  return { c, o: await b.opp(c.ficha) };
}
async function aprobada(b) {
  await b.permitirEnvio('aprobacion');
  const c = await b.caso(); await b.evaluar();
  const o = await b.opp(c.ficha);
  await accion(b, o.id, 'aprobar', { entrada: o.entrada?.huella });
  return { c, o: await b.opp(c.ficha) };
}
async function automatica(b) {
  await b.permitirEnvio('automatico');
  const c = await b.caso(); await b.evaluar();
  return { c, o: await b.opp(c.ficha) };
}
const viva = async (b, opp) => (await val(b, `select count(*)::int r from luna_privada.aprobaciones_27 where oportunidad = $1 and revocada_en is null and usada_en is null`, [opp])) > 0;
const cajero = (b, sql, args, u = CAJERO) => b.comoUsuario(u, sql, args);

// ── 1. Negativas: variantes de los hallazgos de Codex (nunca permiso) ─────
const NEG = (etiqueta, frase, esperado) => caso(etiqueta, 'consentimiento_clase', `«${frase}» → ${esperado}`, async (b) => {
  const r = await clasificar(b, frase);
  return r === esperado ? [] : [`clase ${r}`];
});
[['No tiene permiso pa escribirme', 'no_contacto'], ['Evite escribirme', 'no_contacto'], ['Escríbame al correo, aquí no', 'canal_prohibido'],
 ['No autorizo que me escriban', 'no_contacto'], ['Le prohíbo que me contacte', 'no_contacto'], ['Absténganse de llamarme o escribirme', 'no_contacto'],
 ['Nunca les di permiso de escribirme', 'no_contacto'], ['No me sigan mandando cosas', 'no_contacto'], ['No quiero recibir nada', 'no_contacto'],
 ['No tienen derecho a escribirme', 'no_contacto'], ['eviten contactarme', 'no_contacto'], ['no me esten escribiendo mas', 'no_contacto'],
 ['no me vuelvan a llamar', 'no_contacto'], ['quiten mi número de la lista', 'no_contacto'], ['sáquenme de su lista', 'no_contacto'],
 ['no deseo información', 'no_contacto'], ['te prohibo que me escribas', 'no_contacto'], ['nadie te dio permiso para escribirme', 'no_contacto'],
].forEach(([f, e]) => NEG('regresion_fallo', f, e));
// Formas reales (parafraseadas) observadas en los chats: faltas, sin puntuación, dominicano.
[['ok mi hermano gracias', 'ambiguo'], ['ta bien yo te aviso', 'negativo'], ['ya la consegui en otro lado', 'negativo'],
 ['dejame quieto con eso', 'ambiguo'], ['no m escriban ma porfa', 'no_contacto'], ['xfa no me escribas', 'no_contacto'],
 ['ya no la necesito gracias', 'negativo'], ['no tengo cuarto ahora te aviso', 'negativo'], ['yo paso mañana por ahí', 'ambiguo'],
 ['ahorita no puedo hablar', 'temporal'], ['tamo en contacto', 'ambiguo'], ['🎤 no me sigan mandando mensaje', 'no_contacto'],
].forEach(([f, e]) => NEG('real_anonimizado', f, e));
// Lo ambiguo / contradictorio NUNCA es permiso.
[['sí... bueno no sé', 'contradictorio'], ['escríbeme pero no mucho', 'contradictorio'], ['claro que no', 'contradictorio'],
 ['tal vez', 'ambiguo'], ['ya veremos', 'ambiguo'], ['👍🏽', 'ambiguo'],
].forEach(([f, e]) => NEG('consentimiento', f, e));

// ── 2. Canal: cada canal es independiente ─────────────────────────────────
const CAN = (frase, esperado) => caso('consentimiento', 'canal', `«${frase}» → ${JSON.stringify(esperado)}`, async (b) => {
  const r = await canales(b, frase);
  const f = [];
  for (const [k, v] of Object.entries(esperado)) if (r[k] !== v) f.push(`${k}=${r[k]}`);
  return f;
});
CAN('Mejor por correo', { whatsapp: 'suspendido', correo: 'preferido' });
CAN('Mándamelo al Instagram', { whatsapp: 'suspendido', instagram: 'preferido' });
CAN('por messenger por favor', { whatsapp: 'suspendido', messenger: 'preferido' });
CAN('solo por teléfono', { whatsapp: 'bloqueado' });
CAN('no me llames, mejor escríbeme', { llamada: 'bloqueado', whatsapp: 'permitido' });
CAN('no me escribas ahorita', { whatsapp: 'suspendido' });
CAN('No me mandes ofertas', { promociones: 'bloqueado' });
CAN('No me escriban más', { whatsapp: 'bloqueado', llamada: 'bloqueado', correo: 'bloqueado', instagram: 'bloqueado', messenger: 'bloqueado' });
CAN('avísame solo si llega la pieza', { whatsapp: 'condicionado' });
caso('consentimiento', 'canal', 'Permiso de LLAMADA registrado → WhatsApp sigue sin permiso', async (b) => {
  const c = await b.caso({ consentimiento: false });
  await b.q(`insert into luna_privada.consentimientos_27(empresa, telefono, alcance, fuente, canal) values ($1, $2, 'general', 'Por teléfono (prueba)', 'llamada')`, [A, c.tel]);
  await b.evaluar();
  return (await b.opp(c.ficha)).motivo === 'sin_consentimiento' ? [] : ['WhatsApp autorizado por otro canal'];
});
caso('consentimiento', 'canal', 'Restricción de canal no dispara envíos por otro canal (solo registra)', async (b) => {
  const { c } = await automatica(b);
  await b.mensaje(A, c.chat, 'user', 'Por Instagram mejor', T - MIN);
  await b.evaluar();
  const n = await val(b, 'select count(*)::int r from net.llamadas');
  const p = await val(b, `select count(*)::int r from luna_privada.preferencias_canal_2821 where canal = 'instagram'`);
  return n === 0 && p === 1 ? [] : [`llamadas ${n}, preferencias ${p}`];
});

// ── 3. Suspensión: cualquier interacción nueva del cliente ───────────────
const SUSP = (etiqueta, nombre, texto, tipo = 'text') => caso(etiqueta, 'suspension', `Tras la aprobación el cliente envía ${nombre} → 0 envíos`, async (b) => {
  const { c, o } = await aprobada(b);
  await b.mensaje(A, c.chat, 'user', texto, T - MIN, { tipo });
  const prov = proveedorFalso(); await lote(b, prov);
  const f = [];
  if (prov.envios) f.push(`envios ${prov.envios}`);
  if (await viva(b, o.id)) f.push('aprobación viva');
  return f;
});
SUSP('regresion_fallo', '«No tienes permiso para escribirme»', 'No tienes permiso para escribirme');
SUSP('regresion_fallo', '«Evita escribirme de nuevo»', 'Evita escribirme de nuevo');
SUSP('regresion_fallo', '«Escríbeme por correo, no por aquí»', 'Escríbeme por correo, no por aquí');
SUSP('sintetico', 'una nota de voz', null, 'audio');
SUSP('sintetico', 'una fotografía', null, 'image');
SUSP('sintetico', 'un sticker', null, 'sticker');
SUSP('sintetico', 'un documento', null, 'document');
SUSP('real_anonimizado', '«ok gracias»', 'ok gracias');
SUSP('real_anonimizado', '«nesecito otra cosa»', 'nesecito otra cosa');
SUSP('real_anonimizado', '«🎤 audio transcrito: mañana paso»', '🎤 mañana paso');
SUSP('seguridad_comercial', '«Sí, escríbeme» (permiso nuevo: exige aprobación nueva)', 'Sí, escríbeme');
caso('seguridad_comercial', 'suspension', 'Modo automático: la aprobación suspendida no se regenera sola', async (b) => {
  const { c, o } = await automatica(b);
  await b.mensaje(A, c.chat, 'user', 'Sí, escríbeme', T - MIN);
  await b.evaluar();
  const prov = proveedorFalso(); await lote(b, prov);
  return prov.envios === 0 && !(await viva(b, o.id)) ? [] : [`envios ${prov.envios}`];
});
caso('seguridad_comercial', 'suspension', 'Aprobar con tarjeta desactualizada → rechazado', async (b) => {
  await b.permitirEnvio('aprobacion');
  const c = await b.caso(); await b.evaluar();
  const o = await b.opp(c.ficha);
  // Un «sí» deja la oportunidad apta: así se prueba la huella de entrada y no otra regla.
  await b.mensaje(A, c.chat, 'user', 'Sí, escríbeme', T - MIN);
  try { await accion(b, o.id, 'aprobar', { entrada: o.entrada.huella }); return ['aprobó con la tarjeta vieja']; }
  catch (e) { return /escribió después/.test(e.message) ? [] : ['otro error: ' + e.message]; }
});
caso('concurrencia', 'suspension', 'Mensaje recibido FUERA DE ORDEN (fecha vieja, llega tarde) → suspende', async (b) => {
  const { c, o } = await aprobada(b);
  await b.mensaje(A, c.chat, 'user', 'mensaje atrasado', T - 40 * H);
  return (await viva(b, o.id)) ? ['aprobación viva'] : [];
});
caso('concurrencia', 'suspension', 'Webhook DUPLICADO no suspende (mismo id del proveedor)', async (b) => {
  await b.permitirEnvio('aprobacion');
  const c = await b.caso();
  await b.q(`update sales_messages set external_message_id = 'wamid.dup' where conversation_id = $1 and sender_type = 'user'`, [c.chat]);
  await b.evaluar();
  const o = await b.opp(c.ficha);
  await accion(b, o.id, 'aprobar', { entrada: o.entrada.huella });
  await b.q(`insert into sales_messages(tenant_id, conversation_id, sender_type, status, message_text, external_message_id, created_at)
             values ($1, $2, 'user', 'received', 'x', 'wamid.dup', $3) on conflict (tenant_id, platform, external_message_id) do nothing`, [A, c.chat, iso(T)]);
  return (await viva(b, o.id)) ? [] : ['suspendió por un duplicado'];
});
caso('concurrencia', 'suspension', 'Mensaje en OTRA conversación del mismo teléfono → suspende', async (b) => {
  const { o } = await aprobada(b);
  const otro = await val(b, `insert into sales_conversations(tenant_id, platform, customer_phone, metadata) values ($1, 'whatsapp', '8095550100', '{}') returning id r`, [A]);
  await b.mensaje(A, otro, 'user', 'hola', T - MIN);
  return (await viva(b, o.id)) ? ['aprobación viva'] : [];
});
caso('seguridad_comercial', 'suspension', 'El mismo teléfono escribe en OTRA empresa → aquí no se toca', async (b) => {
  const { o } = await aprobada(b);
  const enB = await val(b, `insert into sales_conversations(tenant_id, platform, customer_phone, metadata) values ($1, 'whatsapp', '8095550100', '{}') returning id r`, [B]);
  await b.mensaje(B, enB, 'user', 'hola', T - MIN);
  return (await viva(b, o.id)) ? [] : ['se mezcló con otra empresa'];
});
caso('concurrencia', 'envio', 'Dos programadores a la vez → un solo envío', async (b) => {
  await automatica(b);
  const prov = proveedorFalso();
  await Promise.all([lote(b, prov), lote(b, prov)]);
  return prov.envios === 1 ? [] : [`envios ${prov.envios}`];
});
caso('concurrencia', 'envio', 'Intento de envío duplicado tras un incierto → nunca se reenvía', async (b) => {
  await automatica(b);
  const prov = proveedorFalso('red');
  await lote(b, prov); await lote(b, prov);
  return prov.envios === 1 ? [] : [`envios ${prov.envios}`];
});
caso('concurrencia', 'envio', 'El cliente escribe entre preparar y el proveedor → control final cancela', async (b) => {
  const { c } = await automatica(b);
  const prov = proveedorFalso();
  await lote(b, prov, { trasPreparar: () => b.mensaje(A, c.chat, 'user', 'gracias', T - MIN) });
  return prov.envios === 0 ? [] : [`envios ${prov.envios}`];
});
caso('concurrencia', 'envio', 'Revocación y reserva concurrentes → 0 transmisiones', async (b) => {
  const { c, o } = await automatica(b);
  const llave = await b.llave();
  const r = await Promise.all([b.q('select public.luna27_reservar($1, $2) r', [llave, o.id]),
    b.mensaje(A, c.chat, 'user', 'No me escriban más', T - MIN)]);
  const intento = r[0].rows[0].r?.intento;
  if (intento) await b.rpcServicio('luna27_preparar', { p_intento: intento });
  const prov = proveedorFalso(); await lote(b, prov);
  const t = await val(b, `select count(*)::int r from luna_privada.intentos_27 where estado in ('transmitiendo', 'enviado')`);
  return prov.envios === 0 && t === 0 ? [] : [`envios ${prov.envios}, transmitidos ${t}`];
});

// ── 4. Compras y cantidades ───────────────────────────────────────────────
const preparaCaja = async (b) => {
  await b.q('update config_empresa set feat_luna_vinculacion_caja = true where tenant_id = $1', [A]);
};
const CANT = (etiqueta, desc, lineasCot, facturas, esperado, extra = null) => caso(etiqueta, 'cantidades', desc, async (b) => {
  const prods = {};
  for (const l of lineasCot) prods[l.n] ??= await producto(b, l.n, l.m ?? null);
  const { o } = await cotizacion(b, lineasCot.map((l) => ({ p: prods[l.n], c: l.c, u: l.u })));
  for (const lin of facturas) {
    for (const l of lin) prods[l.n] ??= await producto(b, l.n);
    const f = await factura(b, lin.map((l) => ({ p: prods[l.n], c: l.c })));
    await accion(b, o.id, 'vincular_venta', { factura_id: f });
    if (extra) await extra(b, f, prods);
  }
  await b.evaluar();
  const r = await cant(b, o.id);
  const f = [];
  if (r.estado !== esperado.estado) f.push(`estado ${r.estado}`);
  if (esperado.pendiente !== undefined && Number(r.cantidad_pendiente) !== esperado.pendiente) f.push(`pendiente ${r.cantidad_pendiente}`);
  const d = await b.opp(o.ficha);
  if (esperado.cierra === true && d.estado !== 'comprado') f.push(`estado opp ${d.estado}`);
  if (esperado.cierra === false && (d.estado === 'comprado' || d.decision === 'apto')) f.push(`opp ${d.estado}/${d.decision}`);
  return f;
});
CANT('integracion_financiera', 'Cotizó 4 cadenas, compró 1 → parcial (pendientes 3)', [{ n: 'Cadena', c: 4 }], [[{ n: 'Cadena', c: 1 }]], { estado: 'parcial', pendiente: 3, cierra: false });
CANT('integracion_financiera', 'Cotizó 4, compró 4 → completa', [{ n: 'Cadena', c: 4 }], [[{ n: 'Cadena', c: 4 }]], { estado: 'completa', pendiente: 0, cierra: true });
CANT('integracion_financiera', 'Cotizó 4, compró 6 → completa con adicional, pendiente 0', [{ n: 'Cadena', c: 4 }], [[{ n: 'Cadena', c: 6 }]], { estado: 'completa_adicional', pendiente: 0, cierra: true });
CANT('integracion_financiera', 'Kit de 3 piezas, compró 2 → parcial', [{ n: 'Cadena', c: 2 }, { n: 'Catalina', c: 1 }, { n: 'Piñón', c: 1 }],
  [[{ n: 'Cadena', c: 2 }, { n: 'Catalina', c: 1 }]], { estado: 'parcial', pendiente: 1, cierra: false });
CANT('integracion_financiera', 'Compras en VARIAS facturas (1 + 3) → completa acumulada', [{ n: 'Cadena', c: 4 }],
  [[{ n: 'Cadena', c: 1 }], [{ n: 'Cadena', c: 3 }]], { estado: 'completa', pendiente: 0, cierra: true });
CANT('integracion_financiera', 'Compró 4 y devolvió 2 → devolución, revisión (no reactiva)', [{ n: 'Cadena', c: 4 }], [[{ n: 'Cadena', c: 4 }]],
  { estado: 'devolucion', cierra: false }, async (b, f, prods) => {
    const d = await val(b, 'insert into devoluciones(tenant_id, factura_id) values ($1, $2) returning id r', [A, f]);
    await b.q('insert into devoluciones_detalle(devolucion_id, tenant_id, producto_id, cantidad) values ($1, $2, $3, 2)', [d, A, prods.Cadena]);
  });
CANT('integracion_financiera', 'Factura ANULADA después del vínculo → revisión', [{ n: 'Cadena', c: 1 }], [[{ n: 'Cadena', c: 1 }]],
  { estado: 'anulada', cierra: false }, async (b, f) => { await b.q(`update facturas set estado = 'ANULADA' where id = $1`, [f]); });
CANT('integracion_financiera', 'Sin cantidad cotizada → desconocida (no asume 1)', [{ n: 'Cadena', c: null }], [[{ n: 'Cadena', c: 1 }]], { estado: 'desconocida', cierra: false });
CANT('integracion_financiera', 'Compró otra pieza → diferente (sin atribución)', [{ n: 'Cadena', c: 1 }], [[{ n: 'Filtro', c: 1 }]], { estado: 'diferente', cierra: false });
CANT('integracion_financiera', 'Unidad distinta (JUEGO vs UND) → revisión, sin convertir', [{ n: 'Kit', c: 1, u: 'JUEGO', m: 'UND' }], [[{ n: 'Kit', c: 3 }]], { estado: 'unidad_distinta', cierra: false });
caso('integracion_financiera', 'cantidades', 'Cliente de CONTADO (sin cliente en la factura) → solo se atribuye si una persona vincula', async (b) => {
  const p = await producto(b);
  const { o } = await cotizacion(b, [{ p, c: 1 }]);
  await factura(b, [{ p, c: 1 }]);           // venta de contado SIN vínculo
  await b.evaluar();
  const d = await b.opp(o.ficha);
  return d.estado === 'comprado' ? ['atribuyó una venta de contado sin vínculo'] : [];
});
caso('integracion_financiera', 'caja', 'Caja: compra parcial deja la cotización disponible; la completa la retira', async (b) => {
  await preparaCaja(b);
  const p = await producto(b);
  const { o } = await cotizacion(b, [{ p, c: 2 }]);
  const s1 = await cajero(b, 'select public.luna28_caja_seleccionar($1, $2, null) r', [o.id, 'telefono']);
  await cajero(b, 'select public.luna28_caja_vincular($1, $2) r', [s1.seleccion, await factura(b, [{ p, c: 1 }])]);
  const r1 = await cajero(b, `select public.luna28_caja_buscar('{"telefono":"8095550100"}'::jsonb) r`);
  const s2 = await cajero(b, 'select public.luna28_caja_seleccionar($1, $2, null) r', [o.id, 'telefono']);
  await cajero(b, 'select public.luna28_caja_vincular($1, $2) r', [s2.seleccion, await factura(b, [{ p, c: 1 }], { ms: T + 2 * MIN })]);
  const r2 = await cajero(b, `select public.luna28_caja_buscar('{"telefono":"8095550100"}'::jsonb) r`);
  return r1.resultados.length === 1 && r2.resultados.length === 0 ? [] : [`antes ${r1.resultados.length}, después ${r2.resultados.length}`];
});
caso('integracion_financiera', 'caja', 'El vínculo no cambia la factura (huella financiera igual)', async (b) => {
  await preparaCaja(b);
  const p = await producto(b);
  const { o } = await cotizacion(b, [{ p, c: 4 }]);
  const f = await factura(b, [{ p, c: 1 }]);
  const h = () => val(b, `select md5(coalesce((select string_agg(x::text, '|' order by x.id) from facturas x), '') ||
                                     coalesce((select string_agg(d::text, '|' order by d.id) from facturas_detalle d), '')) r`);
  const antes = await h();
  const s = await cajero(b, 'select public.luna28_caja_seleccionar($1, $2, null) r', [o.id, 'telefono']);
  await cajero(b, 'select public.luna28_caja_vincular($1, $2) r', [s.seleccion, f]);
  return (await h()) === antes ? [] : ['cambió la factura'];
});

// ── 5. Permisos de caja ───────────────────────────────────────────────────
const NIEGA = (desc, preparar, patron) => caso('seguridad_comercial', 'permisos', desc, async (b) => {
  await preparaCaja(b);
  const p = await producto(b);
  const { o } = await cotizacion(b, [{ p, c: 1 }]);
  try { await preparar(b, o, p); return ['se permitió']; }
  catch (e) { return patron.test(e.message) ? [] : ['otro error: ' + e.message]; }
});
NIEGA('Usuario solo de consulta (ventas sin Editar) no selecciona', async (b, o) => {
  await b.q(`delete from user_module_permissions where user_id = $1`, [CAJERO]);
  await b.q(`insert into user_module_permissions(user_id, module_key, can_view, can_edit) values ($1, 'ventas', true, false)`, [CAJERO]);
  await cajero(b, 'select public.luna28_caja_seleccionar($1, $2, null) r', [o.id, 'telefono']);
}, /Sin permiso de ventas/);
NIEGA('Permiso REVOCADO tras seleccionar → no vincula', async (b, o, p) => {
  const s = await cajero(b, 'select public.luna28_caja_seleccionar($1, $2, null) r', [o.id, 'telefono']);
  await b.q(`delete from user_module_permissions where user_id = $1`, [CAJERO]);
  await cajero(b, 'select public.luna28_caja_vincular($1, $2) r', [s.seleccion, await factura(b, [{ p, c: 1 }])]);
}, /Sin permiso de ventas/);
NIEGA('Otro cajero no vincula una selección ajena', async (b, o, p) => {
  const s = await cajero(b, 'select public.luna28_caja_seleccionar($1, $2, null) r', [o.id, 'telefono']);
  await cajero(b, 'select public.luna28_caja_vincular($1, $2) r', [s.seleccion, await factura(b, [{ p, c: 1 }])], CAJERO2);
}, /Solo quien/);
NIEGA('Un cajero no anula vínculos', async (b, o, p) => {
  const s = await cajero(b, 'select public.luna28_caja_seleccionar($1, $2, null) r', [o.id, 'telefono']);
  await cajero(b, 'select public.luna28_caja_vincular($1, $2) r', [s.seleccion, await factura(b, [{ p, c: 1 }])]);
  await cajero(b, `select public.luna28_caja_anular($1, 'Error de prueba', null) r`, [s.seleccion]);
}, /Solo un administrador/);
NIEGA('Usuario bloqueado no opera', async (b, o) => {
  await b.q(`insert into auth.users(id, banned_until) values ($1, $2) on conflict (id) do update set banned_until = $2`, [CAJERO, iso(T + 1e12)]);
  await cajero(b, 'select public.luna28_caja_seleccionar($1, $2, null) r', [o.id, 'telefono']);
}, /desactivado/);
NIEGA('Bandera apagada: nadie opera en caja', async (b, o) => {
  await b.q('update config_empresa set feat_luna_vinculacion_caja = false');
  await b.comoUsuario(ADMIN_A, 'select public.luna28_caja_seleccionar($1, $2, null) r', [o.id, 'telefono']);
}, /no está activa/);

// ── Ejecución ─────────────────────────────────────────────────────────────
CASOS.forEach((k, i) => { k.id = 'M' + String(i + 1).padStart(3, '0'); });
const b = await iniciarBanco();
const filas = [];
const t0 = Date.now();
try {
  for (const k of CASOS) {
    await b.reset();
    await b.usarPrecioDeProduccion();
    await b.q(`insert into profiles values ($1, $3, 'cajero'), ($2, $3, 'cajero') on conflict (id) do nothing`, [CAJERO, CAJERO2, A]);
    await b.q(`insert into user_module_permissions(user_id, module_key, can_view, can_edit) values ($1, 'ventas', true, true), ($2, 'ventas', true, true)`, [CAJERO, CAJERO2]);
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
mkdirSync('docs/evidencias/luna2821', { recursive: true });
writeFileSync('docs/evidencias/luna2821/examen-hermes-2821.json', JSON.stringify({
  examen: 'Hermes · extensión 2.8.2.1', generado: new Date().toISOString(),
  nota: 'Se suma a los 57 (2.7), 103 (2.7.7) y 104 (2.8.1/2.8.2); no toca los 200 originales. Frases reales PARAFRASEADAS, sin datos personales. Cero llamadas a modelos.',
  total: filas.length, aprobados: ok, por_etiqueta: por('etiqueta'), por_categoria: por('categoria'),
  costo: { llamadas_ia: 0, usd: 0 }, envios_reales: 0, duracion_ms: Date.now() - t0, casos: filas,
}, null, 1) + '\n');
console.log(`\n${ok}/${filas.length} casos 2.8.2.1 · ${JSON.stringify(por('etiqueta'))}`);
process.exit(ok === filas.length ? 0 : 1);
