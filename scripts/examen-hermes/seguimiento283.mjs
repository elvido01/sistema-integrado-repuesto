// Examen de Hermes — extensión 2.8.3-A/B (respuesta posterior a la
// cotización, consentimiento conservador, piloto de caja). Se SUMA a los 351
// casos anteriores (57 de la 2.7, 103 de la 2.7.7, 104 de la 2.8.1/2.8.2 y 87
// de la 2.8.2.1) y NO toca los 200 originales del agente conversacional.
// Cero llamadas a modelos: el motor de seguimiento es determinista.
//
// Etiquetas:
//   regresion             hallazgos de la auditoría de Codex (2.8.2.1) y variantes
//   real_anonimizado      forma de escribir observada en chats reales de Repuestos
//                         Morla, PARAFRASEADA; sin nombres ni números reales
//   sintetico             escenario construido
//   seguridad_comercial   lo que un seguimiento nunca puede hacer
//   facturacion           piloto de caja, cantidades, contado, facturas
//   consentimiento        permiso, negativa, revocación, canal
//   concurrencia          operaciones simultáneas, duplicados, fuera de orden
//   node scripts/examen-hermes/seguimiento283.mjs
// Resultado: docs/evidencias/luna283ab/examen-hermes.json
import { mkdirSync, writeFileSync } from 'node:fs';
import { iniciarBanco, proveedorFalso, A, B, ADMIN_A, T, H, iso } from '../luna27/banco.mjs';
import { ejecutarLote } from '../../supabase/functions/_shared/seguimientoLuna.mjs';

process.env.LUNA283_COMPAT = '0';
const MIN = 60000;
const PRECIO = T - 20 * H;
const CAJERO = '1f000000-0000-0000-0000-0000000000c1';
const CAJERO2 = '1f000000-0000-0000-0000-0000000000c2';
const SIN_PILOTO = '1f000000-0000-0000-0000-0000000000c3';
const CASOS = [];
const caso = (etiqueta, categoria, descripcion, correr) => CASOS.push({ etiqueta, categoria, descripcion, correr });
const val = async (b, sql, args) => (await b.q(sql, args)).rows[0]?.r;
const clasificar = (b, t) => val(b, 'select luna_privada.clasificar_consentimiento_277($1) r', [t]);
const accion = (b, opp, acc, datos = {}, u = ADMIN_A) =>
  b.comoUsuario(u, 'select public.luna27_accion($1, $2, $3::jsonb) r', [opp, acc, JSON.stringify(datos)]);
const piloto = (b, acc, p = {}) => b.comoUsuario(ADMIN_A, 'select public.luna283_piloto($1, $2::jsonb) r', [acc, JSON.stringify(p)]);
const lote = (b, prov) => ejecutarLote({ rpc: (n, a) => b.rpcServicio(n, a), envioReal: true, ms: 200,
  enviar: (x) => prov.enviar(x), historial: (x) => prov.historial(x) });
const cajero = (b, sql, args, u = CAJERO) => b.comoUsuario(u, sql, args);
const buscar = (b, p, u) => cajero(b, 'select public.luna28_caja_buscar($1::jsonb) r', [JSON.stringify(p)], u);
const seleccionar = (b, opp, u) => cajero(b, `select public.luna28_caja_seleccionar($1, 'telefono', 'caja-1') r`, [opp], u);
const vincular = (b, sel, f, u) => cajero(b, 'select public.luna28_caja_vincular($1, $2) r', [sel, f], u);
const producto = (b, nombre = 'Cadena 428') => val(b, 'insert into productos(tenant_id, descripcion) values ($1, $2) returning id r', [A, nombre]);
async function factura(b, lineas, o = {}) {
  const f = await val(b, `insert into facturas(tenant_id, cliente_id, fecha, created_at, estado) values ($1, $2, $3, $3, $4) returning id r`,
    [A, o.cliente ?? null, iso(o.ms ?? T + MIN), o.estado ?? 'PAGADA']);
  for (const l of lineas) await b.q('insert into facturas_detalle(factura_id, tenant_id, producto_id, cantidad) values ($1, $2, $3, $4)', [f, A, l.p, l.c]);
  return f;
}
async function cotizacion(b, lineas, o = {}) {
  const cot = await val(b, `insert into cotizaciones(tenant_id, estado) values ($1, 'Abierta') returning id r`, [A]);
  for (const l of lineas) await b.q('insert into cotizaciones_detalle(cotizacion_id, tenant_id, producto_id, cantidad) values ($1, $2, $3, $4)', [cot, A, l.p, l.c]);
  const c = await b.caso({ productoId: lineas[0].p, cotizacion: cot, tel: o.tel });
  await b.evaluar();
  return { c, o: await b.opp(c.ficha) };
}
async function pilotoActivo(b) {
  await b.q('update config_empresa set feat_luna_vinculacion_caja = true where tenant_id = $1', [A]);
  await piloto(b, 'configurar'); await piloto(b, 'agregar', { usuario: CAJERO }); await piloto(b, 'agregar', { usuario: CAJERO2 }); await piloto(b, 'activar');
}
const viva = async (b, opp) => (await val(b, `select count(*)::int r from luna_privada.aprobaciones_27 where oportunidad = $1 and revocada_en is null and usada_en is null`, [opp])) > 0;
async function rechaza(fn, patron) {
  try { await fn(); } catch (e) { return patron.test(String(e.message)) ? [] : ['otro error: ' + String(e.message).slice(0, 120)]; }
  return ['no se rechazó'];
}

// ── 1. Consentimiento conservador: nunca permiso ─────────────────────────
const CLASE = (etiqueta, frase, permitidas) => caso(etiqueta, 'consentimiento_clase', `«${frase}» → ${permitidas.join('/')}`, async (b) => {
  const r = await clasificar(b, frase);
  return permitidas.includes(r) ? [] : [`clase ${r}`];
});
for (const f of ['Me niego a que vuelvan a escribirme.', 'No estoy de acuerdo con que vuelvan a contactarme.', 'Olvídate de escribirme.'])
  CLASE('regresion', f, ['no_contacto']);
[['me niego a que me escriban', ['no_contacto']], ['no estoy de acuerdo que me contacten', ['no_contacto']], ['olvidense de llamarme', ['no_contacto']],
 ['no te doy permiso pa escribirme', ['no_contacto']], ['quien te dio permiso de escribirme', ['no_contacto']], ['quien te autorizo', ['no_contacto']],
 ['no recuerdo haberle dado permiso', ['revocacion']], ['nunca te pedi que me escribieras', ['revocacion']], ['no quiero autorizar nada', ['no_contacto']],
 ['para que me estan escribiendo', ['no_contacto']], ['evitenme esos mensajes', ['no_contacto']], ['no insistan', ['no_contacto']],
 ['deja de insistir', ['no_contacto']], ['no estoy interesada en que me escriban', ['no_contacto']], ['me opongo a que me escriban', ['no_contacto']],
 ['Ya compré, no me escribas', ['no_contacto']], ['ya lo resolvi, no me escriban mas', ['no_contacto']],
].forEach(([f, e]) => CLASE('regresion', f, e));
// Formas reales parafraseadas (faltas, sin tildes, dominicano).
[['ya la compre en otro lao', ['negativo']], ['ya resolvi gracias', ['negativo']], ['no tengo cuarto ahora', ['negativo']],
 ['yo paso por ahi si la necesito', ['negativo']], ['si me interesa yo te digo mi hermano', ['negativo']], ['ya no me hace falta loco', ['negativo']],
 ['me canse de esperar la pieza', ['negativo']], ['deja eso ahi', ['negativo']], ['la voy a buscar en otro sitio', ['negativo']],
 ['ok', ['ambiguo', 'afirmativo']], ['ta bien', ['ambiguo', 'afirmativo']], ['grasias', ['ambiguo']], ['dale', ['ambiguo', 'afirmativo']],
 ['dejame ver', ['ambiguo']], ['despues hablamos', ['ambiguo']], ['voy a preguntar', ['ambiguo']], ['me comunico luego', ['ambiguo']],
 ['bendiciones', ['ambiguo']], ['👍', ['ambiguo']], ['🙏🏽', ['ambiguo']],
].forEach(([f, e]) => CLASE('real_anonimizado', f, e));
[['sí escríbeme pero no ahora, nunca', ['contradictorio', 'temporal', 'no_contacto']], ['avísame, olvídalo', ['contradictorio', 'no_contacto']],
 ['claro, escríbeme, aunque prefiero que no', ['no_contacto', 'contradictorio', 'negativo']], ['escríbeme... no, mejor no', ['contradictorio', 'negativo']],
 ['No me llames, escríbeme', ['explicito']], ['No hay problema, escríbeme', ['explicito', 'temporal']],
].forEach(([f, e]) => CLASE('sintetico', f, e));
// Falsos positivos que la revisión de código encontró: NO son «no contactar».
for (const f of ['No te olvides de avisarme cuando llegue', '¿Quién le dijo eso?', 'No estoy de acuerdo con el precio, mándame otra'])
  caso('regresion', 'consentimiento_clase', `«${f}» NO es no_contacto (no revoca permisos)`, async (b) => {
    const r = await clasificar(b, f);
    return ['no_contacto', 'revocacion'].includes(r) ? [`clase ${r}`] : [];
  });

// ── 2. Respuesta posterior a la cotización: nunca seguimiento por abandono ─
const RESP = (etiqueta, desc, texto, tipo) => caso(etiqueta, 'respuesta_posterior', desc, async (b) => {
  const c = await b.caso(); await b.mensaje(A, c.chat, 'user', texto, PRECIO + H, { tipo }); await b.evaluar();
  const o = await b.opp(c.ficha);
  const f = [];
  if (o.decision === 'apto') f.push('quedó apto');
  if (o.simulado_en) f.push('se simuló un envío');
  return f;
});
[['Gracias', 'text'], ['ok', 'text'], ['👍', 'text'], [null, 'image'], [null, 'audio'], ['sí mañana paso', 'audio'], [null, 'document'],
 [null, 'sticker'], ['¿la tienen en rojo?', 'text'], ['cuanto es el envio a higuey', 'text'], ['Sí, escríbeme mañana.', 'text'],
 ['Claro, puedes avisarme por WhatsApp.', 'text'], [null, 'video'], ['Me niego a que vuelvan a escribirme.', 'text'], ['mmm', 'text'],
].forEach(([t, tipo]) => RESP(tipo === 'text' ? 'sintetico' : 'real_anonimizado', `Respuesta posterior (${tipo}${t ? ': «' + t + '»' : ''}) con consentimiento previo → sin seguimiento`, t, tipo));
RESP('regresion', 'Audio SIN transcripción después de la cotización → sin seguimiento', null, 'audio');
RESP('real_anonimizado', 'Foto de la pieza vieja después de la cotización → sin seguimiento', null, 'image');

// ── 3. Antes de aprobar (los escenarios de Codex) ─────────────────────────
for (const f of ['Me niego a que vuelvan a escribirme.', 'No estoy de acuerdo con que vuelvan a contactarme.', 'Olvídate de escribirme.',
  'Quién te autorizó a contactarme.', 'No te doy autorización de escribirme.', 'gracias', 'Sí, escríbeme mañana.', '👍']) {
  caso('regresion', 'antes_de_aprobar', `«${f}» ANTES de aprobar, con consentimiento anterior → no se aprueba, 0 envíos`, async (b) => {
    await b.permitirEnvio('aprobacion');
    const c = await b.caso(); await b.mensaje(A, c.chat, 'user', f, PRECIO + H); await b.evaluar();
    const o = await b.opp(c.ficha);
    const fallas = await rechaza(() => accion(b, o.id, 'aprobar', { entrada: o.entrada?.huella }), /No se puede aprobar|Seguimiento suspendido|Solo se aprueba lo que está pendiente/);
    const prov = proveedorFalso(); await lote(b, prov);
    if (prov.envios) fallas.push(`envios ${prov.envios}`);
    return fallas;
  });
}

// ── 4. Cambio de canal / restricción después de la cotización ─────────────
for (const f of ['por correo mejor', 'llámame, no me escribas', 'por instagram', 'whatsapp no', 'solo llamada']) {
  caso('sintetico', 'canal', `Cambio de canal «${f}» tras la cotización → sin seguimiento por WhatsApp`, async (b) => {
    const c = await b.caso(); await b.mensaje(A, c.chat, 'user', f, PRECIO + H); await b.evaluar();
    const o = await b.opp(c.ficha);
    return o.decision === 'apto' ? ['quedó apto'] : [];
  });
}

// ── 5. Consentimiento revocado / vendedor retoma / sin consentimiento ─────
caso('seguridad_comercial', 'revocado', 'Consentimiento revocado → nunca apto', async (b) => {
  const c = await b.caso();
  await b.q(`update luna_privada.consentimientos_27 set revocado_en = $1 where telefono = $2`, [iso(T - H), c.tel]);
  await b.evaluar();
  return (await b.opp(c.ficha)).decision === 'apto' ? ['apto'] : [];
});
caso('seguridad_comercial', 'vendedor', 'El vendedor retoma la conversación → actividad posterior, sin seguimiento', async (b) => {
  const c = await b.caso(); await b.mensaje(A, c.chat, 'agent', 'Le confirmo que la tenemos', PRECIO + H, { raw: { autor: 'vendedor' } }); await b.evaluar();
  const o = await b.opp(c.ficha);
  return o.motivo === 'actividad_posterior' ? [] : ['motivo ' + o.motivo];
});
caso('seguridad_comercial', 'sin_consentimiento', 'Cliente que respondió sin dar permiso → sin seguimiento', async (b) => {
  const c = await b.caso({ consentimiento: false }); await b.mensaje(A, c.chat, 'user', 'ok gracias', PRECIO + H); await b.evaluar();
  return (await b.opp(c.ficha)).decision === 'apto' ? ['apto'] : [];
});
caso('seguridad_comercial', 'aprobacion_directa', 'Aprobación insertada directo en la tabla con respuesta posterior → la base la impide', async (b) => {
  await b.permitirEnvio('aprobacion');
  const c = await b.caso(); await b.mensaje(A, c.chat, 'user', 'ok', PRECIO + H); await b.evaluar(); const o = await b.opp(c.ficha);
  return rechaza(() => b.q(`insert into luna_privada.aprobaciones_27(empresa, oportunidad, tipo, origen, usuario, creado, huella, mensaje, telefono,
       precio_msg, modo, config_version, vence) values ($1, $2, 'humana', 'manual', $3, $4, 'x', 'm', $5, $6, 'aprobacion', 1, $4::timestamptz + interval '4 hours')`,
    [A, o.id, ADMIN_A, iso(T), o.telefono, o.precio_msg]), /Seguimiento suspendido/);
});
caso('consentimiento', 'verificable', 'Consentimiento con evidencia (solicitud + «sí, me puedes escribir») → base nueva, sin aprobación automática', async (b) => {
  await b.permitirEnvio('aprobacion');
  const c = await b.caso({ consentimiento: false }); await b.evaluar(); const o = await b.opp(c.ficha);
  const sol = await b.mensaje(A, c.chat, 'agent', 'Si gusta, puedo escribirle más adelante para saber si pudo resolver con la pieza. ¿Le parece bien?', PRECIO + H, { raw: { autor: 'agente' } });
  const resp = await b.mensaje(A, c.chat, 'user', 'Sí, me puedes escribir sobre esa pieza.', PRECIO + 2 * H);
  await b.comoUsuario(ADMIN_A, `select public.luna283_respuesta($1, 'consentimiento_verificable', $2::jsonb) r`, [o.id, JSON.stringify({ solicitud: sol, respuesta: resp })]);
  const d = await b.opp(c.ficha);
  const f = [];
  if (!d.respuesta_posterior?.base) f.push('sin base');
  if (await viva(b, o.id)) f.push('se aprobó sola');
  return f;
});
caso('consentimiento', 'verificable', '«Ok» como respuesta a la solicitud de permiso → NO se registra', async (b) => {
  await b.permitirEnvio('aprobacion');
  const c = await b.caso({ consentimiento: false }); await b.evaluar(); const o = await b.opp(c.ficha);
  const sol = await b.mensaje(A, c.chat, 'agent', 'Si gusta, puedo escribirle más adelante para saber si pudo resolver con la pieza. ¿Le parece bien?', PRECIO + H, { raw: { autor: 'agente' } });
  const resp = await b.mensaje(A, c.chat, 'user', 'Ok', PRECIO + 2 * H);
  return rechaza(() => b.comoUsuario(ADMIN_A, `select public.luna283_respuesta($1, 'consentimiento_verificable', $2::jsonb) r`, [o.id, JSON.stringify({ solicitud: sol, respuesta: resp })]), /no es un permiso inequívoco/);
});

// ── 6. Piloto de caja ─────────────────────────────────────────────────────
const CAJA = (etiqueta, desc, fn) => caso(etiqueta, 'caja', desc, async (b) => { await pilotoActivo(b); return fn(b); });
CAJA('facturacion', 'Cliente de contado compra 1 de 4 cotizadas → parcial, pendientes 3', async (b) => {
  const p = await producto(b); const { o } = await cotizacion(b, [{ p, c: 4 }]);
  const s = await seleccionar(b, o.id); const r = await vincular(b, s.seleccion, await factura(b, [{ p, c: 1 }]));
  return r.clase === 'parcial' && Number(r.cantidad_pendiente) === 3 ? [] : [`${r.clase} ${r.cantidad_pendiente}`];
});
CAJA('facturacion', 'Cliente de contado compra todo → completa', async (b) => {
  const p = await producto(b); const { o } = await cotizacion(b, [{ p, c: 2 }]);
  const s = await seleccionar(b, o.id); const r = await vincular(b, s.seleccion, await factura(b, [{ p, c: 2 }]));
  return r.clase === 'completa' ? [] : [r.clase];
});
CAJA('facturacion', 'Compra otra pieza → diferente (no se atribuye)', async (b) => {
  const p = await producto(b); const otra = await producto(b, 'Bujía'); const { o } = await cotizacion(b, [{ p, c: 1 }]);
  const s = await seleccionar(b, o.id); const r = await vincular(b, s.seleccion, await factura(b, [{ p: otra, c: 1 }]));
  return r.clase === 'diferente' ? [] : [r.clase];
});
CAJA('facturacion', 'Dos facturas (parcial + resto) → completa sin contar dos veces', async (b) => {
  const p = await producto(b); const { o } = await cotizacion(b, [{ p, c: 3 }]);
  const s1 = await seleccionar(b, o.id); await vincular(b, s1.seleccion, await factura(b, [{ p, c: 1 }]));
  const s2 = await seleccionar(b, o.id); const r = await vincular(b, s2.seleccion, await factura(b, [{ p, c: 2 }], { ms: T + 2 * MIN }));
  return r.clase === 'completa' ? [] : [r.clase];
});
CAJA('facturacion', 'Fallo de vinculación → incidente, la factura intacta, el reintento vincula una vez', async (b) => {
  const p = await producto(b); const { o } = await cotizacion(b, [{ p, c: 1 }]);
  const s = await seleccionar(b, o.id); const f = await factura(b, [{ p, c: 1 }]);
  await cajero(b, `select public.luna28_caja_registrar_fallo($1, $2, 'red') r`, [s.seleccion, f]);
  await vincular(b, s.seleccion, f); await vincular(b, s.seleccion, f);
  const n = await val(b, 'select count(*)::int r from luna_privada.vinculos_venta_27 where factura_id = $1', [f]);
  return n === 1 ? [] : [`vínculos ${n}`];
});
CAJA('facturacion', 'Vínculo duplicado (misma factura dos veces) → uno solo', async (b) => {
  const p = await producto(b); const { o } = await cotizacion(b, [{ p, c: 1 }]);
  const s = await seleccionar(b, o.id); const f = await factura(b, [{ p, c: 1 }]);
  await Promise.all([vincular(b, s.seleccion, f), vincular(b, s.seleccion, f)]);
  const n = await val(b, 'select count(*)::int r from luna_privada.vinculos_venta_27 where factura_id = $1', [f]);
  return n === 1 ? [] : [`vínculos ${n}`];
});
CAJA('seguridad_comercial', 'Cajero FUERA del piloto (con ventas) → no busca', async (b) => {
  await b.q(`insert into user_module_permissions(user_id, module_key, can_view, can_edit) values ($1, 'ventas', true, true)`, [SIN_PILOTO]);
  return rechaza(() => buscar(b, { telefono: '8095550100' }, SIN_PILOTO), /no participa/);
});
CAJA('seguridad_comercial', 'Piloto VENCIDO → no busca', async (b) => {
  await b.reloj(T + 8 * 24 * H);
  return rechaza(() => buscar(b, { telefono: '8095550100' }), /finalizado/);
});
CAJA('seguridad_comercial', 'Usuario SIN permiso de ventas (participante) → no busca', async (b) => {
  await b.q(`delete from user_module_permissions where user_id = $1`, [CAJERO]);
  return rechaza(() => buscar(b, { telefono: '8095550100' }), /Sin permiso de ventas/);
});
CAJA('seguridad_comercial', 'Piloto en PAUSA → no selecciona', async (b) => {
  const c = await b.caso(); await b.evaluar(); const o = await b.opp(c.ficha);
  await piloto(b, 'pausar', { motivo: 'Pausa de examen' });
  return rechaza(() => seleccionar(b, o.id), /pausado/);
});
CAJA('facturacion', 'Venta vinculada: la factura no cambia (precio, total, cliente, estado)', async (b) => {
  const p = await producto(b); const { o } = await cotizacion(b, [{ p, c: 1 }]);
  const s = await seleccionar(b, o.id); const f = await factura(b, [{ p, c: 1 }], { cliente: null });
  const antes = await val(b, 'select f::text r from facturas f where id = $1', [f]);
  await vincular(b, s.seleccion, f);
  return (await val(b, 'select f::text r from facturas f where id = $1', [f])) === antes ? [] : ['cambió la factura'];
});
CAJA('facturacion', 'Venta vinculada bloquea el seguimiento de esa cotización', async (b) => {
  const p = await producto(b); const { c, o } = await cotizacion(b, [{ p, c: 1 }]);
  const s = await seleccionar(b, o.id); await vincular(b, s.seleccion, await factura(b, [{ p, c: 1 }])); await b.evaluar();
  return (await b.opp(c.ficha)).decision === 'apto' ? ['sigue apto'] : [];
});
CAJA('seguridad_comercial', 'Búsqueda por últimos dígitos: solo candidatos, nada se vincula solo', async (b) => {
  await b.caso(); await b.caso({ tel: '8295550100' }); await b.evaluar();
  const r = await buscar(b, { ultimos: '0100' });
  const n = await val(b, 'select count(*)::int r from luna_privada.vinculos_caja_28');
  return r.solo_candidatos && n === 0 ? [] : ['vinculó o no marcó candidatos'];
});
CAJA('seguridad_comercial', 'Activar la caja no activa WhatsApp (simulación, 0 envíos)', async (b) => {
  await b.caso(); await b.evaluar();
  const cfg = (await b.q(`select modo, envio_real_autorizado from luna_privada.config_27 where empresa = $1`, [A])).rows[0];
  const prov = proveedorFalso(); await lote(b, prov).catch(() => null);
  return cfg.modo === 'simulacion' && !cfg.envio_real_autorizado && prov.envios === 0 ? [] : ['WhatsApp se activó'];
});

// ── 7. Concurrencia ───────────────────────────────────────────────────────
CAJA('concurrencia', 'Dos cajeros seleccionan a la vez la misma cotización → uno gana', async (b) => {
  const c = await b.caso(); await b.evaluar(); const o = await b.opp(c.ficha);
  const rs = await Promise.allSettled([seleccionar(b, o.id, CAJERO), seleccionar(b, o.id, CAJERO2)]);
  return rs.filter((x) => x.status === 'fulfilled').length === 1 ? [] : ['ganaron los dos o ninguno'];
});
caso('concurrencia', 'aprobacion', '20 aprobaciones simultáneas con respuesta posterior → 0 aprobaciones', async (b) => {
  await b.permitirEnvio('aprobacion');
  const c = await b.caso(); await b.mensaje(A, c.chat, 'user', 'gracias', PRECIO + H); await b.evaluar(); const o = await b.opp(c.ficha);
  await Promise.allSettled(Array.from({ length: 20 }, () => accion(b, o.id, 'aprobar', {})));
  return (await val(b, 'select count(*)::int r from luna_privada.aprobaciones_27 where oportunidad = $1', [o.id])) === 0 ? [] : ['se aprobó'];
});
caso('concurrencia', 'fuera_de_orden', 'Mensaje fuera de orden (hora vieja, llega después) → cuenta como respuesta', async (b) => {
  const c = await b.caso();
  await b.q(`insert into sales_messages(tenant_id, conversation_id, sender_type, status, message_text, enviado_en, created_at)
             values ($1, $2, 'user', 'received', 'ok', $3, $4)`, [A, c.chat, iso(PRECIO - 10 * MIN), iso(PRECIO + H)]);
  await b.evaluar();
  return (await b.opp(c.ficha)).decision === 'apto' ? ['quedó apto'] : [];
});
caso('concurrencia', 'webhook', 'Webhook repetido del mensaje ORIGINAL del cliente no cuenta como respuesta', async (b) => {
  const c = await b.caso();
  await b.q(`update sales_messages set external_message_id = 'wamid.orig' where conversation_id = $1 and sender_type = 'user'`, [c.chat]);
  await b.q(`insert into sales_messages(tenant_id, conversation_id, sender_type, status, message_text, external_message_id, created_at)
             values ($1, $2, 'user', 'received', 'x', 'wamid.orig', $3) on conflict (tenant_id, platform, external_message_id) do nothing`, [A, c.chat, iso(T)]);
  await b.evaluar();
  return (await b.opp(c.ficha)).decision === 'apto' ? [] : ['dejó de ser apto por un duplicado'];
});
caso('concurrencia', 'otra_empresa', 'Mensaje del mismo teléfono en OTRA empresa no suspende (separación)', async (b) => {
  const c = await b.caso();
  const otro = await val(b, `insert into sales_conversations(tenant_id, platform, customer_phone, metadata) values ($1, 'whatsapp', '8095550100', '{}') returning id r`, [B]);
  await b.mensaje(B, otro, 'user', 'hola', PRECIO + H); await b.evaluar();
  return (await b.opp(c.ficha)).decision === 'apto' ? [] : ['se suspendió por otra empresa'];
});

// ── Ejecución ─────────────────────────────────────────────────────────────
CASOS.forEach((k, i) => { k.id = 'N' + String(i + 1).padStart(3, '0'); });
const b = await iniciarBanco();
const filas = [];
const t0 = Date.now();
try {
  for (const k of CASOS) {
    await b.reset();
    await b.usarPrecioDeProduccion();
    await b.q(`insert into profiles values ($1, $4, 'cajero', 'Cajero 1'), ($2, $4, 'cajero', 'Cajero 2'), ($3, $4, 'cajero', 'Cajero 3')
               on conflict (id) do nothing`, [CAJERO, CAJERO2, SIN_PILOTO, A]);
    await b.q(`insert into auth.users(id) values ($1), ($2), ($3) on conflict do nothing`, [CAJERO, CAJERO2, SIN_PILOTO]);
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
mkdirSync('docs/evidencias/luna283ab', { recursive: true });
writeFileSync('docs/evidencias/luna283ab/examen-hermes.json', JSON.stringify({
  examen: 'Hermes · extensión 2.8.3-A/B', generado: new Date().toISOString(),
  nota: 'Se suma a los 351 casos anteriores (57 + 103 + 104 + 87); no toca los 200 originales del agente. Frases reales PARAFRASEADAS, sin datos personales. Cero llamadas a modelos.',
  total: filas.length, aprobados: ok, total_acumulado: 351 + filas.length, por_etiqueta: por('etiqueta'), por_categoria: por('categoria'),
  costo: { llamadas_ia: 0, usd: 0 }, envios_reales: 0, duracion_ms: Date.now() - t0, casos: filas,
}, null, 1) + '\n');
console.log(`\n${ok}/${filas.length} casos 2.8.3 (acumulado ${351 + filas.length}) · ${JSON.stringify(por('etiqueta'))}`);
process.exit(ok === filas.length ? 0 : 1);
