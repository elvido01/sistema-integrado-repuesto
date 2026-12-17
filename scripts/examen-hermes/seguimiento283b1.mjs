// Examen de Hermes — extensión 2.8.3-B.1 (consentimiento por BOTONES en
// simulación, negativas nuevas, piloto de caja con un solo participante).
// Se SUMA a los 455 casos anteriores (57 + 103 + 104 + 87 + 104) y NO toca los
// 200 originales del agente conversacional. Cero llamadas a modelos.
//
// Etiquetas:
//   regresion_codex            hallazgos de Codex (2.8.3-A/B) y variantes
//   real_anonimizado           forma de escribir observada en chats reales, PARAFRASEADA
//   sintetico                  escenario construido
//   seguridad_comercial        lo que un seguimiento nunca puede hacer
//   seguridad_consentimiento   lo que nunca puede convertirse en permiso
//   integracion_proveedor      forma documentada del evento de Zernio
//   proteccion_financiera      caja, facturas, inventario
//   node scripts/examen-hermes/seguimiento283b1.mjs
// Resultado: docs/evidencias/luna283b1/examen-hermes.json
import { mkdirSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { iniciarBanco, A, B, ADMIN_A, T, H, iso } from '../luna27/banco.mjs';
import { eventoDesdeZernio } from '../../supabase/functions/_shared/consentimientoBotones.mjs';

process.env.LUNA283_COMPAT = '0';
const ANTERIORES = 455;
const CASOS = [];
const caso = (etiqueta, categoria, descripcion, correr) => CASOS.push({ etiqueta, categoria, descripcion, correr });
const val = async (b, sql, args) => (await b.q(sql, args)).rows[0]?.r;
const clasificar = (b, t) => val(b, 'select luna_privada.clasificar_consentimiento_277($1) r', [t]);
const procesar = (b, ev) => val(b, 'select luna_privada.b1_procesar_evento($1::jsonb) r', [JSON.stringify(ev)]);
const consumir = (b, c, o, modo = 'simulacion') => val(b, 'select luna_privada.b1_consumir($1, $2, $3) r', [c, o, modo]);
async function solicitud(b, o = {}) {
  const c = await b.caso({ tel: o.tel ?? '8095550100', consentimiento: o.consentimiento });
  await b.evaluar();
  const opp = await b.opp(c.ficha);
  const s = await val(b, 'select luna_privada.b1_crear_solicitud($1::jsonb) r', [JSON.stringify({ empresa: A, oportunidad: opp.id })]);
  return { c, opp, s };
}
const boton = (x, op = 'si', cambios = {}) => ({ evento_id: 'hx-' + randomUUID(), modo: 'simulacion', empresa: A, cuenta: 'cuenta-a', canal: 'whatsapp',
  telefono: x.c.tel, chat: x.c.chat, interactive_type: 'button_reply', interactive_id: x.s.botones.find((y) => y.opcion === op).ref,
  quoted_message_id: x.s.mensaje_proveedor_id, recibido: iso(T + 60000), ...cambios });
const texto = (x, t, cambios = {}) => ({ evento_id: 'hx-' + randomUUID(), modo: 'simulacion', empresa: A, cuenta: 'cuenta-a', canal: 'whatsapp',
  telefono: x.c.tel, chat: x.c.chat, texto: t, tipo: 'text', recibido: iso(T + 120000), ...cambios });
const vigentes = (b) => val(b, `select count(*)::int r from luna_privada.b1_consentimientos where estado = 'vigente'`);

// ── 1. Clasificador: negativas que NUNCA son permiso (refuerzo) ──────────
const NEG = (etiqueta, frase) => caso(etiqueta, 'clasificador', `«${frase}» → no_contacto/revocacion`, async (b) => {
  const r = await clasificar(b, frase); return ['no_contacto', 'revocacion'].includes(r) ? [] : [`clase ${r}`];
});
for (const f of ['Descarta la idea de escribirme.', 'En ningún momento acepté que volvieran a contactarme.',
  'Descarte la idea de escribirme', 'descarta la idea de escribirme por favor', 'En ningun momento acepte que me volvieran a contactar',
  'En ningún momento autoricé que me contactaran', 'Nunca acepté que me escribieran', 'Jamás consentí que me contactaran']) NEG('regresion_codex', f);
for (const f of ['descarta eso de escribirme mi loco', 'saca la idea de llamarme', 'borrame de esa lista', 'elimina mi numero porfa',
  'quita eso de avisarme', 'no acepto que me sigan escribiendo', 'no autorizo que me escriban', 'nunca les pedi que me escribieran',
  'en ningun caso autorice que me llamen', 'jamas dije que me escribieran', 'yo nunca acepte que me contactaran', 'desecha la idea de mandarme mensajes',
  'en ningún momento les di permiso', 'no consiento que me escriban', 'no permito que me contacten']) NEG('real_anonimizado', f);
// Lo que SÍ sigue siendo lo que era (no se rompe nada)
const CL = (etiqueta, frase, permitidas) => caso(etiqueta, 'clasificador', `«${frase}» → ${permitidas.join('/')}`, async (b) => {
  const r = await clasificar(b, frase); return permitidas.includes(r) ? [] : [`clase ${r}`];
});
CL('sintetico', 'No me llames, escríbeme', ['explicito']);
CL('sintetico', 'No te olvides de avisarme cuando llegue', ['explicito', 'afirmativo', 'temporal', 'ambiguo', 'condicionado']);
CL('sintetico', 'Ya compré, no me escribas', ['no_contacto']);
CL('sintetico', 'ok', ['ambiguo', 'afirmativo']);
// Falsos positivos que NO deben volverse revocación (revisión de código high)
const NO_REV = (etiqueta, frase) => caso(etiqueta, 'clasificador', `«${frase}» → NO es revocación/no contactar`, async (b) => {
  const r = await clasificar(b, frase); return ['no_contacto', 'revocacion'].includes(r) ? [`clase ${r}`] : [];
});
for (const f of ['Yo nunca pedí ese modelo, era el de 150', 'nunca dije eso', 'borra lo que mandé', 'quita lo de envío', 'jamás pedí factura', 'en ningún momento pedí la de 125']) NO_REV('real_anonimizado', f);
CL('sintetico', '¿Quién le dijo eso?', ['ambiguo', 'negativo', 'contradictorio']);

// ── 2. Lo que nunca crea permiso (texto, foto, audio, emoji) ─────────────
const NO_PERMISO = (etiqueta, desc, ev) => caso(etiqueta, 'consentimiento', desc, async (b) => {
  const x = await solicitud(b); const r = await procesar(b, ev(x));
  const v = await vigentes(b); return r.resultado !== 'aceptado' && v === 0 ? [] : [`resultado ${r.resultado}/${r.motivo}, vigentes ${v}`];
});
for (const t of ['Sí, escríbanme', 'si escribanme', 'Sí', 'dale', 'claro que sí', 'ok', '👍', '✅', 'Sí, escríbanme 🙏', 'SI ESCRIBANME'])
  NO_PERMISO('seguridad_consentimiento', `Texto libre «${t}» → sin permiso`, (x) => texto(x, t));
NO_PERMISO('seguridad_consentimiento', 'Foto del botón → sin permiso', (x) => texto(x, null, { tipo: 'image' }));
NO_PERMISO('seguridad_consentimiento', 'Audio «sí» → sin permiso', (x) => texto(x, '🎤 sí, escríbanme', { tipo: 'audio' }));
NO_PERMISO('seguridad_consentimiento', 'Sticker → sin permiso', (x) => texto(x, null, { tipo: 'sticker' }));
NO_PERMISO('seguridad_consentimiento', 'Mensaje reenviado con el botón → sin permiso', (x) => boton(x, 'si', { reenviado: true }));
NO_PERMISO('seguridad_consentimiento', 'Identificador inventado → sin permiso', (x) => boton(x, 'si', { interactive_id: 'lc1.' + '0'.repeat(64) }));
NO_PERMISO('seguridad_consentimiento', 'Referencia vencida → sin permiso', (x) => boton(x, 'si', { recibido: iso(T + 30 * H) }));
NO_PERMISO('seguridad_consentimiento', 'Respuesta de otro cliente → sin permiso', (x) => boton(x, 'si', { telefono: '8095551234' }));
NO_PERMISO('seguridad_consentimiento', 'Respuesta de otra empresa → sin permiso', (x) => boton(x, 'si', { empresa: B }));
NO_PERMISO('seguridad_consentimiento', 'Respuesta desde Instagram → sin permiso', (x) => boton(x, 'si', { canal: 'instagram' }));
NO_PERMISO('seguridad_consentimiento', 'Respuesta de otra conversación → sin permiso', (x) => boton(x, 'si', { chat: randomUUID() }));
NO_PERMISO('seguridad_consentimiento', 'Cita a otro mensaje → sin permiso', (x) => boton(x, 'si', { quoted_message_id: 'wamid.otro' }));
NO_PERMISO('seguridad_consentimiento', 'Sin cita al mensaje original → sin permiso', (x) => boton(x, 'si', { quoted_message_id: null }));
NO_PERMISO('seguridad_consentimiento', 'Otra cuenta de WhatsApp → sin permiso', (x) => boton(x, 'si', { cuenta: 'cuenta-otra' }));
NO_PERMISO('seguridad_consentimiento', 'Evento real con la captura apagada → sin permiso', (x) => boton(x, 'si', { modo: 'real' }));
NO_PERMISO('seguridad_consentimiento', 'Evento de prueba en el flujo → sin permiso', (x) => boton(x, 'si', { es_prueba: true }));
NO_PERMISO('seguridad_consentimiento', 'Fuera de orden (antes de pedir) → sin permiso', (x) => boton(x, 'si', { recibido: iso(T - H) }));
for (const op of ['no', 'yo_aviso']) caso('seguridad_consentimiento', 'consentimiento', `Botón «${op}» → se registra la negativa, ningún permiso`, async (b) => {
  const x = await solicitud(b); const r = await procesar(b, boton(x, op));
  return r.resultado === 'aceptado' && r.opcion === op && (await vigentes(b)) === 0 ? [] : [JSON.stringify(r)];
});
NO_PERMISO('seguridad_consentimiento', 'Respuesta list_reply en vez de botón → sin permiso', (x) => boton(x, 'si', { interactive_type: 'list_reply' }));

// ── 3. Botón legítimo y su alcance ───────────────────────────────────────
caso('sintetico', 'boton', 'Botón Sí legítimo → un permiso, un uso', async (b) => {
  const x = await solicitud(b); const r = await procesar(b, boton(x));
  const u1 = await consumir(b, r.consentimiento, x.opp.id); const u2 = await consumir(b, r.consentimiento, x.opp.id);
  return r.resultado === 'aceptado' && u1.ok && !u2.ok ? [] : [JSON.stringify({ r, u1, u2 })];
});
caso('seguridad_comercial', 'boton', 'Permiso de una cotización no sirve para otra', async (b) => {
  const x = await solicitud(b); const y = await solicitud(b, { tel: '8095550111' }); const r = await procesar(b, boton(x));
  return (await consumir(b, r.consentimiento, y.opp.id)).ok ? ['se usó en otra'] : [];
});
caso('seguridad_comercial', 'boton', 'Permiso simulado en el flujo real → rechazado', async (b) => {
  const x = await solicitud(b); const r = await procesar(b, boton(x));
  return (await consumir(b, r.consentimiento, x.opp.id, 'real')).ok ? ['pasó a real'] : [];
});
caso('seguridad_comercial', 'boton', 'El permiso por botón no entra a consentimientos_27', async (b) => {
  const x = await solicitud(b); const a = await val(b, 'select count(*)::int r from luna_privada.consentimientos_27');
  await procesar(b, boton(x)); return (await val(b, 'select count(*)::int r from luna_privada.consentimientos_27')) === a ? [] : ['entró'];
});
caso('seguridad_comercial', 'boton', 'Permiso vencido a los 8 días → no se usa', async (b) => {
  const x = await solicitud(b); const r = await procesar(b, boton(x)); await b.reloj(T + 8 * 24 * H);
  return (await consumir(b, r.consentimiento, x.opp.id)).ok ? ['se usó vencido'] : [];
});
caso('seguridad_comercial', 'boton', 'Cliente escribe después del permiso → no se usa', async (b) => {
  const x = await solicitud(b); const r = await procesar(b, boton(x));
  await b.mensaje(A, x.c.chat, 'user', 'gracias', T + 5 * 60000); await b.reloj(T + 10 * 60000);
  return (await consumir(b, r.consentimiento, x.opp.id)).ok ? ['se usó'] : [];
});
caso('seguridad_comercial', 'boton', 'Compra después del permiso → no se usa', async (b) => {
  const x = await solicitud(b); const r = await procesar(b, boton(x));
  await b.q(`update luna_privada.oportunidades_27 set estado = 'descartado', resultado = 'compro' where id = $1`, [x.opp.id]);
  return (await consumir(b, r.consentimiento, x.opp.id)).ok ? ['se usó'] : [];
});
caso('sintetico', 'boton', 'No se pide permiso dos veces', async (b) => {
  const x = await solicitud(b);
  try { await val(b, 'select luna_privada.b1_crear_solicitud($1::jsonb) r', [JSON.stringify({ empresa: A, oportunidad: x.opp.id })]); return ['se pidió dos veces']; }
  catch { return []; }
});
caso('sintetico', 'boton', 'Fuera de la ventana de 24 h no se pide', async (b) => {
  const c = await b.caso(); await b.evaluar(); const o = await b.opp(c.ficha); await b.reloj(T + 4 * H);
  return (await val(b, 'select luna_privada.b1_puede_solicitar($1) r', [o.id])) === 'fuera_de_ventana' ? [] : ['se pediría'];
});
caso('sintetico', 'boton', 'Envío real de solicitudes no se puede pedir', async (b) => {
  const c = await b.caso(); await b.evaluar(); const o = await b.opp(c.ficha);
  try { await val(b, 'select luna_privada.b1_crear_solicitud($1::jsonb) r', [JSON.stringify({ empresa: A, oportunidad: o.id, modo: 'real' })]); return ['se creó real']; }
  catch (e) { return /DESACTIVADO/.test(e.message) ? [] : ['otro error ' + e.message]; }
});

// ── 4. Negativas y revocaciones después del botón ────────────────────────
const DESPUES = (etiqueta, desc, t, estados) => caso(etiqueta, 'revocacion', desc, async (b) => {
  const x = await solicitud(b); const r = await procesar(b, boton(x)); await procesar(b, texto(x, t));
  const e = await val(b, 'select estado r from luna_privada.b1_consentimientos where id = $1', [r.consentimiento]);
  return estados.includes(e) ? [] : [`estado ${e}`];
});
DESPUES('regresion_codex', 'Sí y luego «Descarta la idea de escribirme» → revocado', 'Descarta la idea de escribirme.', ['revocado']);
DESPUES('regresion_codex', 'Sí y luego «En ningún momento acepté…» → revocado', 'En ningún momento acepté que volvieran a contactarme.', ['revocado']);
DESPUES('real_anonimizado', 'Sí y luego «No me escriban más» → revocado', 'No me escriban más', ['revocado']);
DESPUES('real_anonimizado', 'Sí y luego «ya la compré» → suspendido', 'ya la compré', ['suspendido']);
DESPUES('real_anonimizado', 'Sí y luego «yo te aviso» → suspendido', 'yo te aviso', ['suspendido']);
DESPUES('real_anonimizado', 'Sí y luego «escríbeme mañana» → suspendido', 'escríbeme mañana', ['suspendido']);
DESPUES('real_anonimizado', 'Sí y luego «mejor por Instagram» → suspendido', 'mejor por instagram', ['suspendido']);
DESPUES('real_anonimizado', 'Sí y luego «ok» → suspendido (revisión)', 'ok', ['suspendido']);
DESPUES('real_anonimizado', 'Sí y luego «no tengo cuarto ahora» → suspendido', 'no tengo cuarto ahora', ['suspendido']);
DESPUES('sintetico', 'Sí y luego «me opongo a que me escriban» → revocado', 'me opongo a que me escriban', ['revocado']);
caso('sintetico', 'revocacion', 'Sí y luego No por botón → prevalece la negativa', async (b) => {
  const x = await solicitud(b); const r = await procesar(b, boton(x)); await procesar(b, boton(x, 'no'));
  return (await val(b, 'select estado r from luna_privada.b1_consentimientos where id = $1', [r.consentimiento])) === 'rechazado' ? [] : ['no prevaleció'];
});
caso('sintetico', 'revocacion', 'No y luego Sí → sigue la negativa', async (b) => {
  const x = await solicitud(b); await procesar(b, boton(x, 'no')); const r = await procesar(b, boton(x));
  return r.resultado === 'rechazado' ? [] : ['se reactivó'];
});
caso('sintetico', 'revocacion', 'Exclusión general alcanza a todas las cotizaciones del cliente', async (b) => {
  const x = await solicitud(b); await procesar(b, boton(x)); const y = await solicitud(b, { tel: x.c.tel });
  await procesar(b, boton(y)); await procesar(b, texto(x, 'No me contacten más'));
  return (await vigentes(b)) === 0 ? [] : ['quedó alguno'];
});
caso('regresion_codex', 'revocacion', 'Registro manual «consentimiento verificable» retirado', async (b) => {
  const x = await solicitud(b);
  try { await b.comoUsuario(ADMIN_A, 'select public.luna283_respuesta($1, $2, $3::jsonb) r', [x.opp.id, 'consentimiento_verificable', '{}']); return ['pasó']; }
  catch (e) { return /Retirado/.test(e.message) ? [] : ['otro error ' + e.message]; }
});
caso('regresion_codex', 'revocacion', 'base_valida_283 ya no devuelve excepción con texto libre', async (b) => {
  const x = await solicitud(b); return (await val(b, 'select luna_privada.base_valida_283($1) r', [x.opp.id])) === null ? [] : ['devolvió base'];
});

// ── 5. Duplicados y concurrencia ─────────────────────────────────────────
caso('sintetico', 'duplicados', 'Mismo webhook 20 veces → 1 permiso', async (b) => {
  const x = await solicitud(b); const ev = boton(x); for (let i = 0; i < 20; i++) await procesar(b, ev);
  return (await val(b, 'select count(*)::int r from luna_privada.b1_consentimientos')) === 1 ? [] : ['más de uno'];
});
caso('sintetico', 'duplicados', '20 pulsaciones simultáneas → 1 permiso', async (b) => {
  const x = await solicitud(b); await Promise.all(Array.from({ length: 20 }, () => procesar(b, boton(x))));
  return (await val(b, 'select count(*)::int r from luna_privada.b1_consentimientos')) === 1 ? [] : ['más de uno'];
});
caso('sintetico', 'duplicados', '20 usos simultáneos de un permiso → 1', async (b) => {
  const x = await solicitud(b); const r = await procesar(b, boton(x));
  const rs = await Promise.all(Array.from({ length: 20 }, () => consumir(b, r.consentimiento, x.opp.id)));
  return rs.filter((y) => y.ok).length === 1 ? [] : ['más de un uso'];
});
caso('sintetico', 'duplicados', 'Revocación y uso simultáneos → nunca uso después de revocar', async (b) => {
  const x = await solicitud(b); const r = await procesar(b, boton(x));
  const [u] = await Promise.all([consumir(b, r.consentimiento, x.opp.id), procesar(b, texto(x, 'No me escriban más'))]);
  const e = await val(b, 'select estado r from luna_privada.b1_consentimientos where id = $1', [r.consentimiento]);
  return (u.ok && e === 'consumido') || (!u.ok && e === 'revocado') ? [] : [`${u.ok}/${e}`];
});
caso('sintetico', 'duplicados', 'Negativa repetida → sigue bloqueado', async (b) => {
  const x = await solicitud(b); await procesar(b, boton(x, 'no')); await procesar(b, boton(x, 'no'));
  return (await vigentes(b)) === 0 ? [] : ['vigente'];
});

// ── 6. Forma del evento de Zernio ────────────────────────────────────────
const ZER = (desc, cambiar, espera) => caso('integracion_proveedor', 'proveedor', desc, async (b) => {
  const x = await solicitud(b); const bt = x.s.botones[0];
  const p = { id: 'z-' + randomUUID(), event: 'message.received', message: { platform: 'whatsapp', direction: 'incoming', text: bt.titulo,
    sentAt: iso(T + 60000), sender: { phoneNumber: '+1' + x.c.tel } }, account: { id: 'cuenta-a' }, conversation: { id: 'zc' },
    metadata: { interactiveType: 'button_reply', interactiveId: bt.ref, quotedMessageId: x.s.mensaje_proveedor_id } };
  cambiar(p);
  const a = eventoDesdeZernio(p, { modo: 'simulacion' });
  if (a.ignorar) return espera === 'ignorar' ? [] : ['ignorado: ' + a.ignorar];
  const r = await procesar(b, { ...a.evento, empresa: A, chat: x.c.chat });
  return r.resultado === espera ? [] : [`${r.resultado}/${r.motivo}`];
});
ZER('Evento documentado de Zernio → aceptado', () => {}, 'aceptado');
ZER('test:true de Zernio → ignorado', (p) => { p.test = true; }, 'ignorar');
ZER('message.sent → ignorado', (p) => { p.event = 'message.sent'; }, 'ignorar');
ZER('Sin id de evento → ignorado', (p) => { p.id = ''; }, 'ignorar');
ZER('buttonPayload de plantilla (no interactivo) → texto libre', (p) => { p.metadata = { buttonPayload: 'x' }; }, 'texto_libre');
ZER('forwarded → rechazado', (p) => { p.metadata.forwarded = true; }, 'rechazado');
ZER('Solo BSUID, sin teléfono → rechazado', (p) => { p.message.sender = { id: 'DO.bsuid' }; }, 'rechazado');
ZER('Otro quotedMessageId → rechazado', (p) => { p.metadata.quotedMessageId = 'wamid.x'; }, 'rechazado');

// ── 7. Piloto de caja y protección financiera ────────────────────────────
const huella = async (b) => val(b, `select md5(coalesce((select string_agg(f::text, '|' order by f.id) from facturas f), '') ||
  coalesce((select string_agg(d::text, '|' order by d.id) from facturas_detalle d), '') || coalesce((select string_agg(p::text, '|' order by p.id) from productos p), '')) r`);
const FIN = (desc, fn) => caso('proteccion_financiera', 'financiera', desc, async (b) => { const h = await huella(b); await fn(b); return (await huella(b)) === h ? [] : ['cambió lo financiero']; });
FIN('Botón Sí + uso simulado no toca facturas ni productos', async (b) => { const x = await solicitud(b); const r = await procesar(b, boton(x)); await consumir(b, r.consentimiento, x.opp.id); });
FIN('Revocación no toca facturas', async (b) => { const x = await solicitud(b); await procesar(b, texto(x, 'No me escriban más')); });
FIN('Cierre del piloto no toca facturas', async (b) => { await b.q('select luna_privada.cierre_piloto_283()'); });
FIN('Vencimientos no tocan facturas', async (b) => { await solicitud(b); await b.reloj(T + 30 * H); await b.q('select luna_privada.b1_vencer()'); });
FIN('Simulador completo no toca facturas', async (b) => {
  const s = await b.comoUsuario(ADMIN_A, `select public.luna283b1_simulador('crear', '{}'::jsonb) r`, []);
  await b.comoUsuario(ADMIN_A, `select public.luna283b1_simulador('boton', $1::jsonb) r`, [JSON.stringify({ solicitud: s.solicitud, ref: s.botones[0].ref })]);
  await b.comoUsuario(ADMIN_A, `select public.luna283b1_simulador('limpiar', '{}'::jsonb) r`, []);
});
caso('sintetico', 'piloto', 'Cierre automático del piloto al cumplirse los días', async (b) => {
  await b.q('update config_empresa set feat_luna_vinculacion_caja = true where tenant_id = $1', [A]);
  await b.q(`insert into luna_privada.piloto_caja_283(empresa, estado, dias, inicio, fin) values ($1, 'activo', 7, $2, $3)`, [A, iso(T), iso(T + 7 * 24 * H)]);
  await b.reloj(T + 7 * 24 * H + 1000);
  return (await val(b, 'select luna_privada.cierre_piloto_283() r')).pilotos_cerrados === 1 ? [] : ['no cerró'];
});
caso('sintetico', 'piloto', 'Piloto vigente no se cierra antes de tiempo', async (b) => {
  await b.q(`insert into luna_privada.piloto_caja_283(empresa, estado, dias, inicio, fin) values ($1, 'activo', 7, $2, $3)`, [A, iso(T), iso(T + 7 * 24 * H)]);
  return (await val(b, 'select luna_privada.cierre_piloto_283() r')).pilotos_cerrados === 0 ? [] : ['cerró antes'];
});
caso('seguridad_comercial', 'piloto', 'Empresa B no tiene simulación de botones', async (b) => {
  return (await val(b, `select count(*)::int r from luna_privada.consentimiento_b1 where simulacion and empresa <> $1`, [A])) === 0 ? [] : ['otra empresa'];
});
caso('seguridad_comercial', 'piloto', 'Nada real se puede encender (CHECK)', async (b) => {
  try { await b.q('update luna_privada.consentimiento_b1 set captura_real = true'); return ['se encendió']; } catch { return []; }
});

// ── Ejecución ─────────────────────────────────────────────────────────────
CASOS.forEach((k, i) => { k.id = 'P' + String(i + 1).padStart(3, '0'); });
const b = await iniciarBanco();
const filas = [];
const t0 = Date.now();
try {
  for (const k of CASOS) {
    await b.modoCompat283(false); await b.reset(); await b.usarPrecioDeProduccion();
    let fallas;
    const ti = Date.now();
    try { fallas = await k.correr(b); } catch (err) { fallas = ['error: ' + String(err.message).slice(0, 200)]; }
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
mkdirSync('docs/evidencias/luna283b1', { recursive: true });
writeFileSync('docs/evidencias/luna283b1/examen-hermes.json', JSON.stringify({
  examen: 'Hermes · extensión 2.8.3-B.1', generado: new Date().toISOString(),
  nota: `Se suma a los ${ANTERIORES} casos anteriores (57 + 103 + 104 + 87 + 104); no toca los 200 originales del agente. Frases reales PARAFRASEADAS, sin datos personales. Cero llamadas a modelos.`,
  total: filas.length, aprobados: ok, total_acumulado: ANTERIORES + filas.length, por_etiqueta: por('etiqueta'), por_categoria: por('categoria'),
  costo: { llamadas_ia: 0, usd: 0 }, envios_reales: 0, duracion_ms: Date.now() - t0, casos: filas,
}, null, 1) + '\n');
console.log(`\n${ok}/${filas.length} casos 2.8.3-B.1 (acumulado ${ANTERIORES + filas.length}) · ${JSON.stringify(por('etiqueta'))}`);
process.exit(ok === filas.length ? 0 : 1);
