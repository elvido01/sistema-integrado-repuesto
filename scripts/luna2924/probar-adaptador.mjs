// Luna 2.9.2.4 — el adaptador de producción (luna2924/produccion.mjs) de punta a punta SIN pagar:
// PostgreSQL 17 real con la migración, el orquestador real, GPT-6 Luna SIMULADO (forma de la API).
// Comprueba memoria entre turnos, candado, fotos (descargada / no descargada), horario, errores →
// reversión, sombra sin avisos y que el adaptador NUNCA escribe mensajes.
//   node scripts/luna2924/probar-adaptador.mjs [--guardar]
import { readFileSync } from 'node:fs';
import { bancoLab, contador, respuestaSimulada, A, B } from '../luna2923c/banco.mjs';
import { atenderMotorNuevo, historialDe, estadoTienda, transporteProduccion, abrirFoto, costoUsage, personaObligatoria } from '../../supabase/functions/_shared/luna2924/produccion.mjs';
import { guardar } from './evidencia.mjs';

const b = await bancoLab({ soloC: true }), { q, pool } = b, T = contador('ADAPTADOR 2.9.2.4'), { ok } = T;
let firmas = new Map();
async function rpc(nombre, p = {}) {
  const f = firmas.get(nombre);
  if (!f) return { data: null, error: { message: 'no existe ' + nombre } };
  const c = await pool.connect();
  try {
    await c.query(f.v === 'v' ? 'begin' : 'begin read only');
    await c.query(`select set_config('request.jwt.claims', '{"role":"service_role"}', true)`);
    await c.query('set local role service_role');
    const args = Object.entries(p);
    const r = await c.query(`select public.${nombre}(${args.map(([k], i) => `${k} => $${i + 1}::${f.t[f.n.indexOf(k)]}`).join(', ')}) r`,
      args.map(([k, v]) => (v == null ? null : f.t[f.n.indexOf(k)] === 'jsonb' ? JSON.stringify(v) : v)));
    await c.query('commit');
    return { data: r.rows[0].r, error: null };
  } catch (e) { await c.query('rollback').catch(() => {}); return { data: null, error: { message: e.message } }; }
  finally { c.release(); }
}
// Cliente con la forma de supabase-js (solo lo que usa el adaptador).
const admin = {
  rpc,
  from(tabla) {
    const s = { tabla, cols: '*', eqs: [], gts: [], orden: null, lim: null };
    const correr = async (uno) => {
      const conds = [...s.eqs.map(([k]) => [k, '=']), ...s.gts.map(([k, , op]) => [k, op])], vals = [...s.eqs, ...s.gts].map(([, v]) => v);
      const w = conds.map(([k, op], i) => `${k} ${op} $${i + 1}`).join(' and ');
      const r = await q(`select ${s.cols} from ${tabla}${w ? ' where ' + w : ''}${s.orden ? ` order by ${s.orden[0]} ${s.orden[1] ? 'asc' : 'desc'}` : ''}${s.lim ? ' limit ' + s.lim : ''}`, vals);
      return uno ? (r.rows[0] ? { data: r.rows[0], error: null } : { data: null, error: { message: 'no rows' } }) : { data: r.rows, error: null };
    };
    const api = { select: (c) => { s.cols = c; return api; }, eq: (k, v) => { s.eqs.push([k, v]); return api; }, gt: (k, v) => { s.gts.push([k, v, '>']); return api; }, lte: (k, v) => { s.gts.push([k, v, '<=']); return api; }, order: (k, o) => { s.orden = [k, o?.ascending !== false]; return api; },
      limit: (n) => { s.lim = n; return api; }, single: () => correr(true), then: (ok2, mal) => correr(false).then(ok2, mal) };
    return api;
  },
};
// GPT-6 Luna simulado con la forma real de la API (incluye la visión).
const red = { llamadas: 0, fallar: 0, cortar: 0, fallarVision: 0, lento: null, modelo: 'gpt-6-luna-2026-12-01', peticiones: [] };
async function fetchOpenAI(ruta, funcion, init) {
  const p = JSON.parse(init.body); red.llamadas++; red.peticiones.push({ funcion, esquema: p.response_format?.json_schema?.name, imagenes: JSON.stringify(p.messages).match(/"type":"image_url"/g)?.length || 0 });
  if (red.lento) { const x = red.lento; red.lento = null; await x(); }
  if (red.cortar > 0) { red.cortar--; const e = new Error('The signal has been aborted'); e.name = 'TimeoutError'; throw e; }
  if (p.response_format?.json_schema?.name === 'repuesto' && red.fallarVision > 0) { red.fallarVision--; return new Response(JSON.stringify({ error: { type: 'invalid_request_error' } }), { status: 400 }); }
  if (red.fallar > 0) { red.fallar--; return new Response(JSON.stringify({ error: { type: 'server_error' } }), { status: 500 }); }
  let contenido;
  if (p.response_format?.json_schema?.name === 'repuesto') {
    const props = p.response_format.json_schema.schema.properties;
    contenido = Object.fromEntries(Object.entries(props).map(([k, v]) => [k, k === 'es_pieza' ? true : k === 'familia' ? 'centro de clutch' : k === 'pieza' ? 'el centro de clutch'
      : k === 'certeza' ? 'media' : v.enum ? v.enum[0] : v.type === 'boolean' ? false : v.type === 'array' ? [] : v.type === 'number' || v.type === 'integer' ? 0 : '']));
  } else contenido = respuestaSimulada(p);
  return new Response(JSON.stringify({ id: 'sim', model: red.modelo, choices: [{ message: { content: JSON.stringify(contenido) }, finish_reason: 'stop' }],
    usage: { prompt_tokens: Math.round(init.body.length / 4), completion_tokens: 120, prompt_tokens_details: { cached_tokens: 0 } } }), { status: 200, headers: { 'content-type': 'application/json' } });
}
const deps = { admin, fetchOpenAI, apiKey: 'clave-de-prueba', zernioKey: null };
const conv = async (t = A) => (await q(`insert into sales_conversations(tenant_id, platform, customer_name) values ($1, 'whatsapp', 'cliente') returning id`, [t])).rows[0].id;
let reloj = Date.parse('2026-12-21T15:00:00Z'); // lunes 11:00 hora dominicana
const msg = async (c, texto, { quien = 'user', tipo = 'text', media = null, raw = null } = {}) => {
  reloj += 60000;
  return (await q(`insert into sales_messages(tenant_id, conversation_id, sender_type, message_type, message_text, media_url, raw_data, enviado_en, created_at) values ($1,$2,$3,$4,$5,$6,$7,$8,$8) returning id`,
    [A, c, quien, tipo, texto, media, raw, new Date(reloj).toISOString()])).rows[0].id;
};
const atenderSolo = (c, m, modo = 'nuevo') => atenderMotorNuevo({ conversationId: c, messageId: m, modo, ahora: reloj + 1000 }, deps);
// Como crm-agente: si hay texto lo «envía» (mensaje con autor=agente) y confirma; el aviso cuenta si se mandó.
async function enviar(c, x, salio = true) {
  const id = salio && x.texto ? await msg(c, x.texto, { quien: 'agent', raw: { autor: 'agente', motor: 'luna-2924' } }) : null;
  const avisado = x.accion === 'derivar' && (x.aviso_nuevo || !!x.forzado_humano);
  return (await rpc('luna_prod_marcar_envio', { p_decision_id: x.decision_id, p_enviado: !!id, p_message_id: id, p_error: salio ? null : 'frenado', p_avisado: avisado })).data;
}
const atender = async (c, m, modo = 'nuevo') => { const x = await atenderSolo(c, m, modo); if (x.ok && modo === 'nuevo' && x.decision_id) await enviar(c, x); return x; };

try {
  await q(`alter table config_empresa add column crm_agente_horario jsonb; alter table productos add column activo boolean default true;
    alter table cron.job add column active boolean default true; alter table sales_messages add column media_url text;
    create table hermes_sombra_config(tenant_id uuid, user_id uuid, activo boolean);
    update config_empresa set crm_agente_horario = '{"0":["08:00","13:00"],"1":["08:00","19:00"],"2":["08:00","19:00"],"3":["08:00","19:00"],"4":["08:00","19:00"],"5":["08:00","19:00"],"6":["08:00","19:00"]}' where tenant_id = '${A}'`);
  await q(readFileSync('sql/luna_2924_produccion.sql', 'utf8'));
  firmas = new Map((await q(`select p.proname, p.provolatile v, p.proargnames[1:p.pronargs] n, array(select format_type(t, null) from unnest(p.proargtypes) t) t from pg_proc p where proname like 'luna\\_prod\\_%'`)).rows.map((f) => [f.proname, f]));
  await q(`select luna_prod_cambiar('${A}', 'sombra')`); await q(`insert into luna_prod.eventos(tenant_id, tipo) values ('${A}', 'prueba_reversion')`); await q(`select luna_prod_cambiar('${A}', 'activo')`);

  // ── Piezas sueltas ──
  const h = historialDe([{ id: 1, sender_type: 'user', message_text: 'hola', created_at: '2026-12-21T10:00:00Z' }, { id: 2, sender_type: 'agent', message_text: 'Dime', raw_data: { autor: 'agente' }, created_at: '2026-12-21T10:01:00Z' },
    { id: 3, sender_type: 'agent', message_text: 'Te lo tengo', raw_data: {}, created_at: '2026-12-21T10:02:00Z' }, { id: 4, sender_type: 'agent', message_text: 'Gracias por escribirnos. Ahora estamos cerrados', created_at: '2026-12-21T10:03:00Z' },
    { id: 5, sender_type: 'user', message_type: 'image', message_text: '', created_at: '2026-12-21T10:04:00Z' }]);
  ok('historial: cliente, Luna y vendedor bien separados', h.map((x) => x.quien).join(',') === 'cliente,luna,vendedor,cliente', JSON.stringify(h.map((x) => x.quien)));
  ok('historial: el aviso automático de cerrado no cuenta como persona', !h.some((x) => /cerrados/.test(x.texto)));
  ok('historial: la foto queda marcada', h.at(-1).texto === '[mandó una foto]');
  const hor = (await q(`select crm_agente_horario h from config_empresa where tenant_id = $1`, [A])).rows[0].h;
  const dom = estadoTienda(hor, Date.parse('2026-12-20T18:30:00Z')), lun = estadoTienda(hor, Date.parse('2026-12-21T15:00:00Z')), noche = estadoTienda(hor, Date.parse('2026-12-22T01:30:00Z'));
  ok('horario: domingo 14:30 cerrado, abre mañana a las 08:00', dom.abierta_ahora === false && dom.proxima_apertura === 'mañana a las 08:00', JSON.stringify(dom));
  ok('horario: lunes 11:00 abierto', lun.abierta_ahora === true && lun.horario_hoy === '08:00 a 19:00');
  ok('horario: lunes 21:30 cerrado, abre mañana', noche.abierta_ahora === false && noche.proxima_apertura === 'mañana a las 08:00', JSON.stringify(noche));
  const tr = transporteProduccion({ fetchOpenAI, apiKey: 'x' });
  ok('el transporte solo acepta GPT-6 Luna', await tr({ model: 'gpt-4o', messages: [] }).then(() => false, (e) => /no autorizado/.test(e.message)));
  red.modelo = 'gpt-4o-mini';
  ok('si la API contesta con otro modelo, se corta', await tr({ model: 'gpt-6-luna', messages: [{ role: 'user', content: 'FICHA COMERCIAL\n{}\n\nHISTORIAL' }], response_format: { json_schema: { name: 'verificacion' } } }).then(() => false, (e) => /otro modelo/.test(e.message)));
  red.modelo = 'gpt-6-luna-2026-12-01';
  ok('costo con la tarifa del laboratorio', Math.abs(costoUsage({ prompt_tokens: 10000, completion_tokens: 1000 }).oficial - 0.0015) < 1e-12);
  ok('foto de Zernio sin llave: no se descarga', (await abrirFoto('https://zernio.com/api/v1/media/x')) === null);
  ok('foto por http: no', (await abrirFoto('http://ejemplo.com/x.jpg')) === null);
  ok('foto pública: va directa', (await abrirFoto('https://scontent.whatsapp.net/x.jpg')) === 'https://scontent.whatsapp.net/x.jpg');
  const zfalsa = async () => new Response(new Uint8Array([255, 216, 255]), { status: 200, headers: { 'content-type': 'image/jpeg' } });
  ok('foto de Zernio con llave: data URL', /^data:image\/jpeg;base64,/.test(await abrirFoto('https://zernio.com/m/1', { zernioKey: 'k', fetchImpl: zfalsa })));

  // ── Turnos reales del adaptador ──
  const mensajesAntes = async () => (await q(`select count(*)::int n from sales_messages where sender_type = 'agent'`)).rows[0].n;
  const C1 = await conv();
  await q(`select luna_prod_motor_para($1)`, [C1]);
  await msg(C1, 'Hola buenas');
  const m1 = await msg(C1, 'tienen piston std para platina 100?');
  const agentes0 = await mensajesAntes();
  const r1 = await atenderSolo(C1, m1);
  ok('turno 1: decide y redacta', r1.ok && r1.texto && r1.decision_id, JSON.stringify(r1).slice(0, 300));
  ok('turno 1: el adaptador no escribe mensajes (eso lo hace crm-agente)', (await mensajesAntes()) === agentes0);
  const d1 = (await q(`select * from luna_prod.decisiones where id = $1`, [r1.decision_id])).rows[0];
  ok('turno 1: decisión con versión, consumo y búsqueda', /luna-2\.9\.2\.4/.test(d1.version) && Number(d1.costo_usd) > 0 && d1.llamadas !== 0 && (d1.busquedas || []).length >= 0, JSON.stringify({ v: d1.version, c: d1.costo_usd, b: d1.busquedas }));
  const pend = (await q(`select estado, estado_pendiente from luna_prod.conversaciones where conversation_id = $1`, [C1])).rows[0];
  ok('turno 1: antes de enviar, la memoria está pendiente', pend.estado === null && pend.estado_pendiente !== null);
  await enviar(C1, r1);
  const e1 = (await q(`select estado from luna_prod.conversaciones where conversation_id = $1`, [C1])).rows[0].estado;
  ok('turno 1: memoria guardada (moto recordada)', e1 && /platina/i.test(JSON.stringify(e1.motor?.moto || e1)), JSON.stringify(e1?.motor?.moto));
  ok('turno 1: el candado quedó libre', (await q(`select bloqueo_hasta from luna_prod.conversaciones where conversation_id = $1`, [C1])).rows[0].bloqueo_hasta === null);
  const m2 = await msg(C1, 'ok y cuanto sale?');
  const r2 = await atender(C1, m2);
  ok('turno 2: atiende con la memoria del turno 1', r2.ok && r2.texto, JSON.stringify(r2).slice(0, 200));
  ok('turno 2: no vuelve a preguntar la moto', !/de qu[eé] (moto|marca|modelo)|marca y (el )?modelo/i.test(r2.texto || ''), r2.texto);
  ok('mismo mensaje dos veces: la segunda no se procesa', (await atender(C1, m2)).duplicado === true);

  // Frenado antes de enviar (una persona contestó): la memoria de ese turno se descarta.
  const antesFreno = JSON.stringify((await q(`select estado from luna_prod.conversaciones where conversation_id = $1`, [C1])).rows[0].estado);
  const mf = await msg(C1, 'y tienen la junta de culata?');
  const rf = await atenderSolo(C1, mf);
  await enviar(C1, rf, false);
  ok('frenado antes de enviar: la memoria queda como estaba', rf.ok && rf.texto && JSON.stringify((await q(`select estado from luna_prod.conversaciones where conversation_id = $1`, [C1])).rows[0].estado) === antesFreno, JSON.stringify(rf).slice(0, 300));
  // Candado: otro proceso atendiendo → no entra.
  const m3 = await msg(C1, 'y la junta?');
  await q(`update luna_prod.conversaciones set bloqueo_hasta = now() + interval '1 minute', bloqueo_msg = gen_random_uuid() where conversation_id = $1`, [C1]);
  const r3 = await atender(C1, m3);
  ok('con otro proceso atendiendo, no entra (ni gasta)', r3.ocupado === true && !(await q(`select 1 from luna_prod.decisiones where message_id = $1`, [m3])).rows.length);
  await q(`update luna_prod.conversaciones set bloqueo_hasta = null, bloqueo_msg = null where conversation_id = $1`, [C1]);

  // Fotos: no descargada (sin URL), de Zernio sin llave, y pública (se analiza una sola vez).
  const C2 = await conv(); await q(`select luna_prod_motor_para($1)`, [C2]);
  const f1 = await msg(C2, '', { tipo: 'image', media: null });
  const rf1 = await atender(C2, f1);
  const df1 = (await q(`select fotos from luna_prod.decisiones where message_id = $1`, [f1])).rows[0]?.fotos;
  ok('foto que no llegó: queda «no_descargada» y no se inventa', rf1.ok && df1?.[0]?.estado === 'no_descargada' && !/(veo|se ve) (en la foto|un|una)/i.test(rf1.texto || ''), JSON.stringify({ df1, t: rf1.texto }));
  ok('foto que no llegó: no pide otra foto sin necesidad o deriva', !/otra foto/i.test(rf1.texto || '') || rf1.accion === 'derivar', rf1.texto);
  const f2 = await msg(C2, 'este es el centro de clutch de mi tvs stryker 125', { tipo: 'image', media: 'https://scontent.whatsapp.net/f2.jpg' });
  const antesVision = red.peticiones.filter((p) => p.esquema === 'repuesto').length;
  const rf2 = await atender(C2, f2);
  const df2 = (await q(`select fotos from luna_prod.decisiones where message_id = $1`, [f2])).rows[0]?.fotos;
  ok('foto pública: analizada con GPT-6 Luna', rf2.ok && df2?.some((f) => f.estado === 'analizada' && /centro de clutch/.test(f.resumen)), JSON.stringify(df2));
  ok('la visión mandó la imagen', red.peticiones.filter((p) => p.esquema === 'repuesto').length === antesVision + 1 && red.peticiones.filter((p) => p.esquema === 'repuesto').at(-1).imagenes === 1);
  const f3 = await msg(C2, 'tienen?');
  await atender(C2, f3);
  ok('la misma foto no se vuelve a pagar', red.peticiones.filter((p) => p.esquema === 'repuesto').length === antesVision + 1);
  ok('la foto queda en la memoria de la conversación', Object.keys((await q(`select estado from luna_prod.conversaciones where conversation_id = $1`, [C2])).rows[0].estado.fotos_produccion || {}).length === 2);
  const zf = await msg(C2, '', { tipo: 'image', media: 'https://zernio.com/api/v1/whatsapp/media/abc' });
  const rz = await atender(C2, zf);
  ok('foto de Zernio que no se pudo bajar: «no_descargada»', rz.ok && (await q(`select fotos from luna_prod.decisiones where message_id = $1`, [zf])).rows[0].fotos.some((f) => f.estado === 'no_descargada'));

  // Sombra: propone pero no registra avisos.
  const C3 = await conv(); await q(`select luna_prod_motor_para($1)`, [C3]);
  const s1 = await msg(C3, 'quiero hablar con una persona por favor');
  const rs = await atender(C3, s1, 'sombra');
  ok('sombra: propone y queda registrada', rs.ok && (await q(`select modo from luna_prod.decisiones where message_id = $1`, [s1])).rows[0]?.modo === 'sombra');
  ok('sombra: nunca registra avisos', rs.aviso_nuevo === false && !(await q(`select 1 from luna_prod.avisos where conversation_id = $1`, [C3])).rows.length);
  const s2 = await msg(C3, 'quiero hablar con una persona');
  const rn = await atender(C3, s2, 'nuevo');
  ok('nuevo: pedir una persona deriva con aviso', rn.ok && rn.accion === 'derivar' && rn.aviso_nuevo === true, JSON.stringify(rn).slice(0, 300));
  const s3 = await msg(C3, 'ok gracias');
  const rn2 = await atender(C3, s3, 'nuevo');
  ok('«ok gracias» después: no avisa otra vez', rn2.aviso_nuevo !== true, JSON.stringify(rn2).slice(0, 200));

  // El cliente escribe otra vez mientras Luna piensa: el turno se descarta (lo atiende la llamada del mensaje nuevo).
  const C4 = await conv(); await q(`select luna_prod_motor_para($1)`, [C4]);
  const n1 = await msg(C4, 'tienen filtro de aceite');
  red.lento = async () => { await msg(C4, 'para una cg 150'); await new Promise((ok2) => setTimeout(ok2, 3600)); };
  const rl = await atenderSolo(C4, n1);
  ok('escribió otra vez a mitad del turno: no contesta ese turno', rl.ok && rl.accion === 'omitir' && rl.llego_otro === true && !rl.texto, JSON.stringify(rl).slice(0, 200));
  ok('ese turno no deja memoria', (await q(`select estado from luna_prod.conversaciones where conversation_id = $1`, [C4])).rows[0].estado === null);
  // La visión falla pero el turno sale bien: no es un error del motor.
  const C5 = await conv(); await q(`select luna_prod_motor_para($1)`, [C5]);
  const v1 = await msg(C5, 'tienen esto?', { tipo: 'image', media: 'https://scontent.whatsapp.net/v1.jpg' });
  red.fallarVision = 2;
  const rv = await atender(C5, v1);
  ok('si la visión falla, el turno no cuenta como error', rv.ok === true && !(await q(`select error from luna_prod.decisiones where message_id = $1`, [v1])).rows[0].error, JSON.stringify(rv).slice(0, 200));
  ok('la foto que no se pudo analizar queda «no_descargada»', (await q(`select fotos from luna_prod.decisiones where message_id = $1`, [v1])).rows[0].fotos.some((x) => x.estado === 'no_descargada'));
  // Pagos, reclamos, comprobantes: una persona lo ve aunque Luna conteste.
  ok('pago con respuesta: pasa a una persona', /pago/.test(personaObligatoria({ accion: 'responder', intencion_luna: 'pago' }) || ''));
  ok('reclamación con cotización: pasa a una persona', !!personaObligatoria({ accion: 'cotizar', intencion_luna: 'reclamacion' }));
  ok('foto que no es pieza (comprobante): pasa a una persona', !!personaObligatoria({ accion: 'responder', intencion_luna: 'foto' }, [{ estado: 'analizada', interpretacion: { es_pieza: false } }]));
  ok('pregunta de producto normal: no se fuerza', personaObligatoria({ accion: 'cotizar', intencion_luna: 'producto' }) === null);
  ok('lo ya derivado no se toca', personaObligatoria({ accion: 'derivar', intencion_luna: 'pago' }) === null);
  // OpenAI que no contesta a tiempo: es un error del motor (cuenta para la reversión).
  const C6 = await conv(); await q(`select luna_prod_motor_para($1)`, [C6]);
  const t1 = await msg(C6, 'tienen bujia?');
  red.cortar = 6;
  const rt = await atenderSolo(C6, t1);
  red.cortar = 0;
  ok('tiempo agotado: no contesta y queda como error', rt.ok === false && /no respondi/.test(rt.error || ''), JSON.stringify(rt).slice(0, 200));
  await q(`update luna_prod.decisiones set creado_en = now() - interval '2 hours' where error is not null`);
  // Errores de OpenAI: el turno falla limpio, sin mensaje; tres en 30 min → reversión automática.
  for (let i = 0; i < 3; i++) {
    const c = await conv(); await q(`select luna_prod_motor_para($1)`, [c]);
    const m = await msg(c, 'tienen bujia para platina?');
    red.fallar = 4;
    const r = await atender(c, m);
    ok(`error ${i + 1}: no contesta y lo registra`, r.ok === false && /OpenAI HTTP 500/.test(r.error) && !r.texto, JSON.stringify(r));
    red.fallar = 0;
  }
  ok('los errores no dejan el candado tomado', (await q(`select count(*)::int n from luna_prod.conversaciones where bloqueo_hasta > now()`)).rows[0].n === 0);
  const sal = (await rpc('luna_prod_salud', { p_tenant: A })).data;
  ok('3 errores → regresa solo al motor anterior', sal.reversion?.cambio === true && (await q(`select motor from luna_prod.config`)).rows[0].motor === 'anterior', JSON.stringify(sal));
  ok('la clave nunca queda en la base', !JSON.stringify((await q(`select * from luna_prod.decisiones`)).rows).includes('clave-de-prueba'));
  ok('otra empresa: el inventario no responde', (await rpc('luna_prod_inventario', { p_tenant: B, p_op: 'metadatos' })).error !== null);
} finally { await b.cerrar(); }
const R = T.fin();
if (process.argv.includes('--guardar')) guardar('adaptador-pruebas.json', { ...R, llamadas_simuladas: red.llamadas, pago: 0 });
process.exitCode = R.FAIL ? 1 : 0;
