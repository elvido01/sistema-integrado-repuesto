// Luna 2.9.2.4 — la migración de producción en un PostgreSQL 17 REAL y temporal (sin tocar Supabase).
// Imita PostgREST: rol por la llave, claims de la sesión y transacción READ ONLY si la función es STABLE.
//   node scripts/luna2924/probar-base.mjs [--guardar]
import { readFileSync } from 'node:fs';
import { bancoLab, contador, A, B, ADMIN_A, ADMIN_B, VENDEDOR_A } from '../luna2923c/banco.mjs';
import { guardar } from './evidencia.mjs';

const b = await bancoLab({ soloC: true }), { q, pool } = b, T = contador('MIGRACIÓN 2.9.2.4'), { ok } = T;
const leer = (f) => readFileSync('sql/' + f, 'utf8');
let firmas = new Map();
const leerFirmas = async () => { firmas = new Map((await q(`select p.proname, p.provolatile v, p.proargnames[1:p.pronargs] n, array(select format_type(t, null) from unnest(p.proargtypes) t) t
  from pg_proc p where (proname like 'luna\\_prod\\_%' or proname like 'luna\\_motor\\_%') and pronamespace = 'public'::regnamespace`)).rows.map((f) => [f.proname, f])); };
async function rpc(nombre, p = {}, { rol = 'service_role', uid = null } = {}) {
  const f = firmas.get(nombre);
  if (!f) return { status: 404, cuerpo: { message: 'no existe' } };
  const c = await pool.connect();
  try {
    await c.query(f.v === 'v' ? 'begin' : 'begin read only');
    await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(uid ? { sub: uid, role: rol } : { role: rol })]);
    await c.query(`set local role ${rol}`);
    const args = Object.entries(p);
    const r = await c.query(`select public.${nombre}(${args.map(([k], i) => `${k} => $${i + 1}::${f.t[f.n.indexOf(k)]}`).join(', ')}) r`,
      args.map(([k, v]) => (v == null ? null : f.t[f.n.indexOf(k)] === 'jsonb' ? JSON.stringify(v) : v)));
    await c.query('commit');
    return { status: 200, cuerpo: r.rows[0].r };
  } catch (e) { await c.query('rollback').catch(() => {}); return { status: e.code === '42501' ? 403 : 400, cuerpo: { message: e.message, code: e.code } }; }
  finally { c.release(); }
}
const conv = async (tenant = A, platform = 'whatsapp') => (await q(`insert into sales_conversations(tenant_id, platform, customer_name) values ($1, $2, 'cliente') returning id`, [tenant, platform])).rows[0].id;
const msg = async (c, tenant = A, texto = 'hola') => (await q(`insert into sales_messages(tenant_id, conversation_id, sender_type, message_text) values ($1, $2, 'user', $3) returning id`, [tenant, c, texto])).rows[0].id;
const motor = async (c) => (await rpc('luna_prod_motor_para', { p_conversation_id: c })).cuerpo?.motor;
const cfg = async () => (await q(`select motor, porcentaje from luna_prod.config where tenant_id = $1`, [A])).rows[0];

try {
  await q(`alter table config_empresa add column crm_agente_horario jsonb; alter table productos add column activo boolean default true;
    alter table cron.job add column active boolean default true;
    create table hermes_sombra_config(tenant_id uuid, user_id uuid, activo boolean);
    drop function get_productos_paginados(int,int,text,text,text,boolean,text);
    create function get_productos_paginados(p_limit int, p_offset int, p_search text, p_marca text, p_modelo text, p_cero boolean, p_x text default null)
      returns table(id uuid, codigo text, descripcion text, precio numeric, existencia numeric, costo numeric, presentaciones json) language plpgsql stable security definer as $f$
    begin if p_search = 'ESCRIBE' then perform public.escribe_prueba(); end if;
      return query select p.id, p.codigo, p.descripcion, 549.99::numeric, 2::numeric, 300::numeric, json_build_array(json_build_object('tipo','CAJA','cantidad',10,'costo',3000,'precio1',5000))
        from public.productos p where p.tenant_id = public.get_user_tenant() limit p_limit; end $f$;
    update config_empresa set crm_agente_horario = '{"0":["08:00","13:00"],"1":["08:00","19:00"]}' where tenant_id = '${A}'`);
  // Lo que ya existe y la migración NO debe tocar: el motor anterior sigue intacto.
  const antes = (await q(`select count(*)::int n from pg_proc where pronamespace = 'public'::regnamespace and proname not like 'luna\\_prod\\_%' and proname not like 'luna\\_motor\\_%' and proname <> '_luna_motor_admin'`)).rows[0].n;
  await q(leer('luna_2924_produccion.sql'));
  await q(leer('luna_2924_produccion.sql'));
  ok('se aplica dos veces sin error (idempotente)', true);
  ok('no crea ni cambia otras funciones', (await q(`select count(*)::int n from pg_proc where pronamespace = 'public'::regnamespace and proname not like 'luna\\_prod\\_%' and proname not like 'luna\\_motor\\_%' and proname <> '_luna_motor_admin'`)).rows[0].n === antes);
  await leerFirmas();
  ok('una sola versión de cada función', (await q(`select count(*)::int n from (select proname from pg_proc where proname like 'luna\\_prod\\_%' or proname like 'luna\\_motor\\_%' group by 1 having count(*) > 1) x`)).rows[0].n === 0);
  ok('Morla arranca en el motor anterior', JSON.stringify(await cfg()) === JSON.stringify({ motor: 'anterior', porcentaje: 0 }));
  ok('solo Morla queda habilitada', (await q(`select count(*)::int n from luna_prod.config`)).rows[0].n === 1);
  ok('una sola marca de instalación', (await q(`select count(*)::int n from luna_prod.eventos where tipo = 'instalacion'`)).rows[0].n === 1);

  // Ninguna función STABLE escribe (PostgREST las corre en solo lectura).
  const est = (await q(`select proname from pg_proc where (proname like 'luna\\_prod\\_%' or proname like 'luna\\_motor\\_%' or proname = '_luna_motor_admin') and provolatile = 's' order by 1`)).rows.map((r) => r.proname);
  ok('funciones STABLE solo leen', JSON.stringify(est) === JSON.stringify(['_luna_motor_admin', 'luna_motor_decisiones', 'luna_motor_panel', 'luna_prod_inventario', 'luna_prod_resumen_dia']), est.join(','));

  // ── Permisos ──
  const C1 = await conv(), M1 = await msg(C1);
  for (const rol of ['anon', 'authenticated']) for (const f of ['luna_prod_motor_para', 'luna_prod_tomar', 'luna_prod_revertir', 'luna_prod_cambiar', 'luna_prod_probar_reversion', 'luna_prod_inventario', 'luna_prod_resumen_dia']) {
    const p = { luna_prod_motor_para: { p_conversation_id: C1 }, luna_prod_tomar: { p_conversation_id: C1, p_message_id: M1 }, luna_prod_revertir: { p_tenant: A, p_motivo: 'x' },
      luna_prod_cambiar: { p_tenant: A, p_motor: 'activo' }, luna_prod_probar_reversion: { p_tenant: A, p_conversation_id: C1 }, luna_prod_inventario: { p_tenant: A, p_op: 'buscar', p: {} }, luna_prod_resumen_dia: { p_tenant: A, p_dia: '2026-12-21' } }[f];
    ok(`${rol} no puede llamar ${f}`, (await rpc(f, p, { rol, uid: rol === 'authenticated' ? ADMIN_A : null })).status === 403);
  }
  for (const rol of ['anon', 'authenticated']) for (const t of ['config', 'conversaciones', 'decisiones', 'avisos', 'consumo', 'eventos', 'aprendizaje']) {
    const c = await pool.connect(); let leyo = false;
    try { await c.query('begin'); await c.query('set local role ' + rol); await c.query(`select * from luna_prod.${t}`); leyo = true; } catch { /* esperado */ } finally { await c.query('rollback'); c.release(); }
    ok(`${rol} no lee luna_prod.${t}`, !leyo);
  }
  ok('un vendedor no ve el panel', (await rpc('luna_motor_panel', {}, { rol: 'authenticated', uid: VENDEDOR_A })).status === 403);
  ok('un vendedor no puede cambiar el motor', (await rpc('luna_motor_cambiar', { p_motor: 'activo' }, { rol: 'authenticated', uid: VENDEDOR_A })).status === 403);
  ok('un vendedor no puede pulsar el botón de regreso', (await rpc('luna_motor_regresar', { p_motivo: 'x' }, { rol: 'authenticated', uid: VENDEDOR_A })).status === 403);
  const pB = await rpc('luna_motor_panel', {}, { rol: 'authenticated', uid: ADMIN_B });
  ok('el administrador de otra empresa ve «no habilitada»', pB.status === 200 && pB.cuerpo.habilitada === false, JSON.stringify(pB));
  ok('el administrador de otra empresa no puede activarlo', (await rpc('luna_motor_cambiar', { p_motor: 'sombra' }, { rol: 'authenticated', uid: ADMIN_B })).status === 403);
  const pA = await rpc('luna_motor_panel', {}, { rol: 'authenticated', uid: ADMIN_A });
  ok('el administrador de Morla ve el panel (solo lectura)', pA.status === 200 && pA.cuerpo.habilitada && pA.cuerpo.config.motor === 'anterior' && pA.cuerpo.seguimientos.estado === 'simulacion', JSON.stringify(pA.cuerpo).slice(0, 200));

  // ── Selector ──
  ok('en «anterior» todo va al motor anterior', await motor(C1) === 'anterior');
  ok('sin motor nuevo no se crea asignación', (await q(`select count(*)::int n from luna_prod.conversaciones`)).rows[0].n === 0);
  const sinPrueba = await rpc('luna_motor_cambiar', { p_motor: 'controlado', p_porcentaje: 10 }, { rol: 'authenticated', uid: ADMIN_A });
  ok('no se activa sin una prueba de reversión', sinPrueba.status === 400 && /probar la reversi/.test(sinPrueba.cuerpo.message), JSON.stringify(sinPrueba));
  ok('tampoco por servicio', (await rpc('luna_prod_cambiar', { p_tenant: A, p_motor: 'activo' })).status === 400);
  const somb = await rpc('luna_motor_cambiar', { p_motor: 'sombra', p_motivo: 'fase C' }, { rol: 'authenticated', uid: ADMIN_A });
  ok('el administrador pone la sombra', somb.status === 200 && (await cfg()).motor === 'sombra', JSON.stringify(somb));
  ok('en sombra contesta el anterior y el nuevo solo propone', await motor(C1) === 'sombra');
  const CI = await conv(A, 'instagram');
  ok('un canal no habilitado sigue con el anterior', await motor(CI) === 'anterior');
  const CB = await conv(B);
  ok('otra empresa siempre con el anterior', await motor(CB) === 'anterior');

  // Prueba de reversión (transaccional): nadie ve el estado intermedio y deja la configuración igual.
  const pr = await rpc('luna_prod_probar_reversion', { p_tenant: A, p_conversation_id: C1 });
  ok('prueba de reversión superada', pr.status === 200 && pr.cuerpo.ok && pr.cuerpo.con_motor_nuevo === 'nuevo' && pr.cuerpo.tras_revertir === 'anterior', JSON.stringify(pr));
  ok('la prueba deja la configuración como estaba', (await cfg()).motor === 'sombra');
  ok('la prueba queda registrada (y no como reversión real)', (await q(`select count(*) filter (where tipo = 'prueba_reversion')::int p, count(*) filter (where tipo like 'reversion%')::int r from luna_prod.eventos`)).rows[0].p === 1
    && (await q(`select count(*)::int r from luna_prod.eventos where tipo like 'reversion%'`)).rows[0].r === 0);
  ok('la prueba no se puede hacer con una conversación de otra empresa', (await rpc('luna_prod_probar_reversion', { p_tenant: A, p_conversation_id: CB })).status === 400);
  ok('porcentaje fuera de rango rechazado', (await rpc('luna_motor_cambiar', { p_motor: 'controlado', p_porcentaje: 0 }, { rol: 'authenticated', uid: ADMIN_A })).status === 400);
  ok('motor inventado rechazado', (await rpc('luna_motor_cambiar', { p_motor: 'turbo' }, { rol: 'authenticated', uid: ADMIN_A })).status === 400);

  // Controlado 10 %: asignación estable por conversación y proporción cercana.
  ok('controlado al 10 %', (await rpc('luna_motor_cambiar', { p_motor: 'controlado', p_porcentaje: 10, p_motivo: 'fase D 10' }, { rol: 'authenticated', uid: ADMIN_A })).status === 200);
  const convs = []; for (let i = 0; i < 400; i++) convs.push(await conv());
  const r1 = []; for (const c of convs) r1.push(await motor(c));
  const r2 = []; for (const c of convs) r2.push(await motor(c));
  const nuevos = r1.filter((x) => x === 'nuevo').length;
  ok('~10 % al motor nuevo (400 conversaciones)', nuevos >= 20 && nuevos <= 65, nuevos);
  ok('los demás van al anterior sin sombra (no pagan)', r1.every((x) => x === 'nuevo' || x === 'anterior'));
  ok('la misma conversación siempre con el mismo motor', JSON.stringify(r1) === JSON.stringify(r2));
  ok('25 %: las que ya estaban en el nuevo siguen en el nuevo', (await rpc('luna_prod_cambiar', { p_tenant: A, p_motor: 'controlado', p_porcentaje: 25 })).status === 200);
  const r3 = []; for (const c of convs) r3.push(await motor(c));
  ok('al subir el porcentaje ninguna sale del nuevo', r1.every((x, i) => x !== 'nuevo' || r3[i] === 'nuevo'));
  ok('al subir, las asignadas al anterior se quedan (estables 12 h)', r1.every((x, i) => x === 'nuevo' || r3[i] === 'anterior'));
  await q(`update luna_prod.conversaciones set ultima_actividad = now() - interval '13 hours'`);
  const r4 = []; for (const c of convs) r4.push(await motor(c));
  const n4 = r4.filter((x) => x === 'nuevo').length;
  ok('tras 12 h sin actividad se reasigna con el porcentaje nuevo (~25 %)', n4 >= 70 && n4 <= 135, n4);
  const balde = (await q(`select bucket from luna_prod.conversaciones`)).rows.map((r) => r.bucket);
  ok('baldes 0-99', balde.every((x) => x >= 0 && x <= 99));
  ok('activo = todas al nuevo', (await rpc('luna_prod_cambiar', { p_tenant: A, p_motor: 'activo' })).status === 200 && (await motor(convs[0])) === 'nuevo' && (await motor(convs[1])) === 'nuevo');
  const t0 = Date.now();
  const bot = await rpc('luna_motor_regresar', { p_motivo: 'prueba del botón' }, { rol: 'authenticated', uid: ADMIN_A });
  ok('botón REGRESAR AL MOTOR ANTERIOR', bot.status === 200 && bot.cuerpo.cambio && (await cfg()).motor === 'anterior', JSON.stringify(bot));
  ok('tras el botón, la conversación siguiente ya va al anterior', (await motor(convs[0])) === 'anterior' && (await motor(convs[1])) === 'anterior', `${Date.now() - t0} ms`);
  ok('la reversión borra las asignaciones (al reactivar se reparte de nuevo)', (await q(`select count(*)::int n from luna_prod.conversaciones where asignado is not null`)).rows[0].n <= 2);
  ok('con el motor activo la prueba de reversión no se hace', await (async () => { await rpc('luna_prod_cambiar', { p_tenant: A, p_motor: 'activo' }); const x = await rpc('luna_prod_probar_reversion', { p_tenant: A, p_conversation_id: C1 }); await rpc('luna_prod_revertir', { p_tenant: A, p_motivo: 'fin prueba' }); return x.status === 400; })());
  ok('regresar dos veces no falla', (await rpc('luna_motor_regresar', {}, { rol: 'authenticated', uid: ADMIN_A })).cuerpo?.cambio === false);
  ok('la reversión no borra la memoria', (await q(`select count(*)::int n from luna_prod.conversaciones`)).rows[0].n > 0);

  // ── Candado, memoria, decisiones, avisos, consumo ──
  await rpc('luna_prod_cambiar', { p_tenant: A, p_motor: 'activo' });
  const C2 = await conv(), M2 = await msg(C2), M3 = await msg(C2, A, 'otra cosa');
  await motor(C2);
  const t1 = await rpc('luna_prod_tomar', { p_conversation_id: C2, p_message_id: M2 });
  ok('toma el candado', t1.cuerpo.ok && t1.cuerpo.estado === null);
  ok('otro mensaje no entra mientras se atiende', (await rpc('luna_prod_tomar', { p_conversation_id: C2, p_message_id: M3 })).cuerpo.ok === false);
  ok('el mismo mensaje (reintento) sí entra', (await rpc('luna_prod_tomar', { p_conversation_id: C2, p_message_id: M2 })).cuerpo.ok === true);
  const tomas = await Promise.all(Array.from({ length: 10 }, (_, i) => rpc('luna_prod_tomar', { p_conversation_id: C2, p_message_id: i % 2 ? M3 : M2 })));
  ok('10 a la vez: ninguno del otro mensaje entra', tomas.filter((x, i) => i % 2 && x.cuerpo.ok).length === 0);
  const dec = (extra = {}) => ({ modo: 'nuevo', version: 'luna-2.9.2.4 (prueba)', accion: 'derivar', texto: 'Déjame confirmarlo con el equipo.', costo_usd: 0.0021, llamadas: 2, tokens: { entrada: 3000, salida: 200 },
    aviso: { id: 'aviso-1', intervencion: 'int-1', evento: 'inicio' }, aprendizaje: [{ tipo: 'producto_no_encontrado', detalle: { pieza: 'x' } }, { tipo: 'inventado', detalle: {} }], ...extra });
  const fila = async (c) => (await q(`select estado, estado_pendiente, pendiente_decision, bloqueo_hasta, bloqueo_msg from luna_prod.conversaciones where conversation_id = $1`, [c])).rows[0];
  const marcar = (id, enviado, m, avisado = false) => rpc('luna_prod_marcar_envio', { p_decision_id: id, p_enviado: enviado, p_message_id: m, p_error: enviado ? null : 'frenado', p_avisado: avisado });
  const g1 = await rpc('luna_prod_guardar', { p_conversation_id: C2, p_message_id: M2, p_estado: { memoria: 1 }, p_decision: dec({ aprendizaje: [{ tipo: 'producto_no_encontrado', detalle: { pieza: 'x' } }] }) });
  ok('guarda la decisión; el aviso sería nuevo', g1.status === 200 && g1.cuerpo.ok && g1.cuerpo.aviso_nuevo && g1.cuerpo.pendiente_envio, JSON.stringify(g1));
  let f = await fila(C2);
  ok('con texto por enviar la memoria queda PENDIENTE y el candado sigue', f.estado === null && f.estado_pendiente?.memoria === 1 && f.bloqueo_hasta !== null, JSON.stringify(f));
  ok('el aviso no se registra antes de mandarlo', (await q(`select count(*)::int n from luna_prod.avisos`)).rows[0].n === 0);
  ok('mientras se envía, otro mensaje espera', (await rpc('luna_prod_tomar', { p_conversation_id: C2, p_message_id: M3 })).cuerpo.ok === false);
  ok('el mismo mensaje no se registra dos veces', (await rpc('luna_prod_guardar', { p_conversation_id: C2, p_message_id: M2, p_estado: { memoria: 2 }, p_decision: dec() })).cuerpo.duplicado === true);
  ok('el duplicado no toca la memoria', (await fila(C2)).estado_pendiente?.memoria === 1);
  ok('el duplicado no suelta el candado de un envío pendiente', (await fila(C2)).bloqueo_hasta !== null);
  const e1 = await marcar(g1.cuerpo.decision_id, true, M2, true);
  f = await fila(C2);
  ok('salió: la memoria pendiente pasa a ser la memoria, se libera el candado y cuenta el aviso', e1.cuerpo.memoria && e1.cuerpo.aviso_registrado && f.estado?.memoria === 1 && f.estado_pendiente === null && f.bloqueo_hasta === null, JSON.stringify({ e1, f }));
  ok('un aprendizaje de tipo inventado se rechaza (todo el guardado)', (await rpc('luna_prod_guardar', { p_conversation_id: C2, p_message_id: M3, p_estado: null, p_decision: dec() })).status === 400);
  await rpc('luna_prod_tomar', { p_conversation_id: C2, p_message_id: M3 });
  const g2 = await rpc('luna_prod_guardar', { p_conversation_id: C2, p_message_id: M3, p_estado: { memoria: 3 }, p_decision: dec({ aprendizaje: [] }) });
  ok('mismo aviso en otro mensaje: no avisa de nuevo', g2.cuerpo.ok && g2.cuerpo.aviso_nuevo === false, JSON.stringify(g2));
  await marcar(g2.cuerpo.decision_id, false, null);
  f = await fila(C2);
  await rpc('luna_prod_tomar', { p_conversation_id: C2, p_message_id: M3 });
  ok('el duplicado sin envío pendiente suelta el candado', (await rpc('luna_prod_guardar', { p_conversation_id: C2, p_message_id: M3, p_estado: null, p_decision: dec({ aprendizaje: [] }) })).cuerpo.duplicado === true && (await fila(C2)).bloqueo_hasta === null);
  ok('frenado antes de enviar: se descarta la memoria del turno', f.estado?.memoria === 1 && f.estado_pendiente === null && f.bloqueo_hasta === null, JSON.stringify(f));
  ok('la memoria (la que sí salió) se lee en el siguiente turno', (await rpc('luna_prod_tomar', { p_conversation_id: C2, p_message_id: await msg(C2) })).cuerpo.estado?.memoria === 1);
  await q(`update luna_prod.conversaciones set bloqueo_hasta = null, bloqueo_msg = null where conversation_id = $1`, [C2]);
  // Aviso que NO salió (frenado): no queda registrado; el siguiente turno todavía avisa.
  const C5 = await conv(), M7 = await msg(C5), M8 = await msg(C5); await motor(C5); await rpc('luna_prod_tomar', { p_conversation_id: C5, p_message_id: M7 });
  const g5 = await rpc('luna_prod_guardar', { p_conversation_id: C5, p_message_id: M7, p_estado: {}, p_decision: dec({ aviso: { id: 'aviso-5', intervencion: 'i5', evento: 'inicio' }, aprendizaje: [] }) });
  await marcar(g5.cuerpo.decision_id, false, null, false);
  await rpc('luna_prod_tomar', { p_conversation_id: C5, p_message_id: M8 });
  ok('aviso frenado: el turno siguiente sigue avisando', (await rpc('luna_prod_guardar', { p_conversation_id: C5, p_message_id: M8, p_estado: {}, p_decision: dec({ aviso: { id: 'aviso-5', intervencion: 'i5', evento: 'inicio' }, aprendizaje: [] }) })).cuerpo.aviso_nuevo === true);
  // Derivar sin texto: la memoria se guarda enseguida (no hay nada que enviar) y el aviso se registra al mandarlo.
  const C3 = await conv(), M4 = await msg(C3); await motor(C3); await rpc('luna_prod_tomar', { p_conversation_id: C3, p_message_id: M4 });
  const g4 = await rpc('luna_prod_guardar', { p_conversation_id: C3, p_message_id: M4, p_estado: {}, p_decision: dec({ texto: null, aprendizaje: [] }) });
  ok('derivar sin texto: el mismo id de aviso en otra conversación sí avisa', g4.cuerpo.aviso_nuevo === true && g4.cuerpo.pendiente_envio === false);
  ok('derivar sin texto: memoria guardada y candado libre', JSON.stringify((await fila(C3)).estado) === '{}' && (await fila(C3)).bloqueo_hasta === null);
  ok('derivar sin texto: el aviso se registra al mandarlo', (await marcar(g4.cuerpo.decision_id, false, null, true)).cuerpo.aviso_registrado === true);
  const M5 = await msg(C3);
  const sinLock = await rpc('luna_prod_guardar', { p_conversation_id: C3, p_message_id: M5, p_estado: { pisada: true }, p_decision: dec({ modo: 'sombra', aviso: { id: 'aviso-sombra' }, aprendizaje: [] }) });
  ok('sin el candado: no envía ni pisa la memoria', sinLock.cuerpo.sin_candado === true && JSON.stringify((await fila(C3)).estado) === '{}', JSON.stringify(sinLock));
  ok('en sombra nunca hay avisos', (await q(`select count(*)::int n from luna_prod.avisos where aviso_id = 'aviso-sombra'`)).rows[0].n === 0);
  const M6 = await msg(C3); await rpc('luna_prod_tomar', { p_conversation_id: C3, p_message_id: M6 });
  await rpc('luna_prod_guardar', { p_conversation_id: C3, p_message_id: M6, p_estado: { sombra: 1 }, p_decision: dec({ modo: 'sombra', aviso: null, aprendizaje: [], costo_usd: 0, llamadas: 0 }) });
  const ms = (await q('select estado, estado_sombra from luna_prod.conversaciones where conversation_id = $1', [C3])).rows[0];
  ok('la sombra guarda su memoria aparte (no contamina la real)', JSON.stringify(ms.estado) === '{}' && ms.estado_sombra?.sombra === 1, JSON.stringify(ms));
  ok('el candado entrega las dos memorias', (await rpc('luna_prod_tomar', { p_conversation_id: C3, p_message_id: await msg(C3) })).cuerpo.estado_sombra?.sombra === 1);
  await q('update luna_prod.conversaciones set bloqueo_hasta = null, bloqueo_msg = null');
  const consumo = (await q(`select modo, llamadas, usd::float u from luna_prod.consumo order by modo`)).rows;
  ok('consumo por modo acumulado', consumo.length === 2 && consumo[0].modo === 'nuevo' && consumo[0].llamadas === 10 && Math.abs(consumo[0].u - 0.0105) < 1e-9 && consumo[1].llamadas === 2, JSON.stringify(consumo));
  ok('aprendizaje en revisión (no se aplica solo)', (await q(`select count(*)::int n from luna_prod.aprendizaje where estado = 'pendiente_revision'`)).rows[0].n === 1);

  // ── Salud y reversión automática ──
  ok('sano: no revierte', (await rpc('luna_prod_salud', { p_tenant: A })).cuerpo.ok === true && (await cfg()).motor === 'activo');
  for (let i = 0; i < 3; i++) { const c = await conv(), m = await msg(c); await motor(c); await rpc('luna_prod_guardar', { p_conversation_id: c, p_message_id: m, p_estado: null, p_decision: { modo: 'nuevo', error: 'OpenAI HTTP 500', costo_usd: 0 } }); }
  const s1 = await rpc('luna_prod_salud', { p_tenant: A });
  ok('3 errores en 30 min → regresa solo al anterior', s1.cuerpo.reversion?.cambio === true && (await cfg()).motor === 'anterior', JSON.stringify(s1));
  ok('queda registrada como automática', (await q(`select count(*)::int n from luna_prod.eventos where tipo = 'reversion_automatica'`)).rows[0].n === 1);
  await q(`update luna_prod.decisiones set creado_en = now() - interval '1 hour' where error is not null`);
  await rpc('luna_prod_cambiar', { p_tenant: A, p_motor: 'activo' });
  await q(`update luna_prod.consumo set usd = 3.5 where modo = 'nuevo'`);
  const s2 = await rpc('luna_prod_salud', { p_tenant: A });
  ok('gasto del día sobre el tope → regresa solo', s2.cuerpo.reversion?.cambio === true && (await cfg()).motor === 'anterior', JSON.stringify(s2));
  await q(`update luna_prod.consumo set usd = 0.01`);
  await rpc('luna_prod_cambiar', { p_tenant: A, p_motor: 'activo' });
  const C4 = await conv();
  await q(`insert into sales_messages(tenant_id, conversation_id, sender_type, message_text, raw_data) values ($1,$2,'agent','Hola, sí lo tenemos','{"autor":"agente","motor":"luna-2924"}'), ($1,$2,'agent','Hola, sí lo tenemos','{"autor":"agente","motor":"luna-2924"}')`, [A, C4]);
  const s3 = await rpc('luna_prod_salud', { p_tenant: A });
  ok('mensaje repetido del motor nuevo → regresa solo', s3.cuerpo.reversion?.cambio === true && (await cfg()).motor === 'anterior', JSON.stringify(s3));

  // ── Inventario en solo lectura ──
  const inv = await rpc('luna_prod_inventario', { p_tenant: A, p_op: 'buscar', p: { termino: 'piston', limite: 5 } });
  ok('busca en el inventario de Morla', inv.status === 200 && inv.cuerpo.length === 1 && inv.cuerpo[0].codigo === 'Y-6221' && !('costo' in inv.cuerpo[0]), JSON.stringify(inv));
  ok('sin costo dentro de las presentaciones', inv.cuerpo[0].presentaciones?.[0]?.precio1 === 5000 && !JSON.stringify(inv.cuerpo).includes('costo'), JSON.stringify(inv.cuerpo));
  await q(`delete from usuario_tenant_activo where tenant_id = '${A}'`);
  ok('sin nadie con Morla activa y sin Hermes: no lee (falla cerrado)', (await rpc('luna_prod_inventario', { p_tenant: A, p_op: 'metadatos' })).status === 400);
  await q(`insert into hermes_sombra_config values ('${A}', '${ADMIN_A}', true)`);
  ok('con el usuario Hermes lee aunque nadie tenga Morla abierta', (await rpc('luna_prod_inventario', { p_tenant: A, p_op: 'buscar', p: { termino: 'piston' } })).cuerpo?.[0]?.codigo === 'Y-6221');
  ok('la búsqueda corre en solo lectura', (await rpc('luna_prod_inventario', { p_tenant: A, p_op: 'solo_lectura' })).cuerpo === 'on');
  ok('no puede escribir aunque se lo pidan', (await rpc('luna_prod_inventario', { p_tenant: A, p_op: 'buscar', p: { termino: 'ESCRIBE' } })).status !== 200
    && (await q(`select count(*)::int n from productos where descripcion = 'X'`)).rows[0].n === 0);
  ok('otra empresa no tiene inventario por aquí', (await rpc('luna_prod_inventario', { p_tenant: B, p_op: 'buscar', p: {} })).status === 403);
  ok('operación inventada rechazada', (await rpc('luna_prod_inventario', { p_tenant: A, p_op: 'borrar' })).status === 400);
  const meta = (await rpc('luna_prod_inventario', { p_tenant: A, p_op: 'metadatos' })).cuerpo;
  ok('metadatos con horario de la tienda', meta?.tienda?.horario?.['1']?.[0] === '08:00' && meta.marcas.includes('BAJAJ'), JSON.stringify(meta));
  ok('presentaciones solo de Morla', (await rpc('luna_prod_inventario', { p_tenant: A, p_op: 'presentaciones', p: { ids: [] } })).status === 200);

  // ── Panel y auditoría diaria ──
  const pn = await rpc('luna_motor_panel', {}, { rol: 'authenticated', uid: ADMIN_A });
  ok('panel con conteos del día', pn.status === 200 && pn.cuerpo.hoy.decisiones >= 4 && pn.cuerpo.hoy.errores === 3 && pn.cuerpo.avisos_hoy === 2 && pn.cuerpo.eventos.length > 3 && pn.cuerpo.prueba_reversion, JSON.stringify(pn.cuerpo).slice(0, 300));
  const ld = await rpc('luna_motor_decisiones', { p_limite: 10, p_solo: 'errores' }, { rol: 'authenticated', uid: ADMIN_A });
  ok('lista de decisiones filtrada', ld.status === 200 && ld.cuerpo.length === 3 && ld.cuerpo.every((d) => d.error), JSON.stringify(ld).slice(0, 200));
  ok('el administrador de otra empresa no ve decisiones de Morla', ((await rpc('luna_motor_decisiones', {}, { rol: 'authenticated', uid: ADMIN_B })).cuerpo || []).length === 0);
  const hoy = (await q(`select (now() at time zone 'America/Santo_Domingo')::date::text d`)).rows[0].d;
  const rd = await rpc('luna_prod_resumen_dia', { p_tenant: A, p_dia: hoy });
  ok('resumen para la auditoría de las 8:00', rd.status === 200 && rd.cuerpo.errores === 3 && rd.cuerpo.avisos === 2 && rd.cuerpo.por_modo.nuevo >= 5 && rd.cuerpo.eventos.length > 3, JSON.stringify(rd.cuerpo).slice(0, 300));
  ok('el resumen no lleva nombres ni textos de clientes', !/cliente|Déjame/.test(JSON.stringify(rd.cuerpo.eventos)) && !('texto' in rd.cuerpo));

  // ── Bloque nuevo en el correo de las 8:00 (misma función encolar; solo se agrega el bloque) ──
  await q('create schema if not exists luna_privada'); // en producción ya existe (2.7)
  await q(leer('luna_2924_auditoria.sql'));
  const html = (await q(`select luna_privada.resumen_2924_html($1::date) h`, [hoy])).rows[0].h;
  ok('el correo de las 8:00 lleva el bloque del motor nuevo', /Motor comercial 2\.9\.2\.4/.test(html) && /Errores<\/b>: 3/.test(html) && /avisos a la tienda/.test(html), String(html).slice(0, 300));
  ok('el bloque no lleva textos ni nombres de clientes', !/Déjame|cliente</.test(html));
  const enc = (await q(`select pg_get_functiondef('luna_privada.encolar()'::regprocedure) d`)).rows[0].d;
  ok('encolar suma el bloque sin cambiar destinatario', /resumen_2924_html\(fecha\)/.test(enc) && /luna_morla_destino/.test(enc) && /'auditoria_luna'/.test(enc));
  await q(leer('luna_2924_auditoria_revertir.sql'));
  ok('la reversión de la auditoría la deja como estaba', !/resumen_2924_html/.test((await q(`select pg_get_functiondef('luna_privada.encolar()'::regprocedure) d`)).rows[0].d)
    && (await q(`select to_regprocedure('luna_privada.resumen_2924_html(date)') r`)).rows[0].r === null);
  await q(leer('luna_2924_auditoria.sql'));

  // ── Repaso en sombra: la base elige los mensajes; boleto de un solo uso; nunca para anon ──
  await q(`alter table crm_agente_acciones add column if not exists message_id uuid, add column if not exists motivo text, add column if not exists respuesta text, add column if not exists created_at timestamptz default now();
    create or replace function omni_avisos_ventana_llamar() returns int language sql as $f$ select length('eyJprueba.publica.anon') $f$`);
  const CR = await conv(), MR1 = await msg(CR, A, 'tienen bujia'), MR2 = await msg(CR, A, 'y aceite');
  await q(`insert into crm_agente_acciones(tenant_id, conversation_id, message_id, decision, respuesta) values ($1,$2,$3,'respondio','Sí, la tenemos'), ($1,$2,$4,'omitido',null)`, [A, CR, MR1, MR2]);
  await q(leer('luna_2924_repaso.sql'));
  const lz = (await q(`select luna_prod_repaso_lanzar(8, 72) r`)).rows[0].r;
  ok('repaso: elige solo lo que el anterior atendió', lz.ok && lz.mensajes === 1, JSON.stringify(lz));
  const bol = (await q(`select body->>'luna_repaso' b, headers->>'Authorization' a from net.llamadas where body ? 'luna_repaso' order by id desc limit 1`)).rows[0];
  ok('repaso: llama a crm-agente con la llave pública que ya usa la base', bol?.a === 'Bearer eyJprueba.publica.anon' && bol.b?.length === 64);
  await leerFirmas();
  ok('repaso: anon y authenticated no lo lanzan ni lo canjean', (await rpc('luna_prod_repaso_tomar', { p_boleto: bol.b }, { rol: 'anon' })).status === 403 && (await rpc('luna_prod_repaso_tomar', { p_boleto: bol.b }, { rol: 'authenticated', uid: ADMIN_A })).status === 403);
  const tk = await rpc('luna_prod_repaso_tomar', { p_boleto: bol.b });
  ok('repaso: el boleto entrega la lista elegida', tk.cuerpo.ok && tk.cuerpo.mensajes.length === 1 && tk.cuerpo.mensajes[0].message_id === MR1 && tk.cuerpo.mensajes[0].anterior.decision === 'respondio');
  ok('repaso: el boleto sirve una sola vez', (await rpc('luna_prod_repaso_tomar', { p_boleto: bol.b })).cuerpo.ok === false);
  ok('repaso: un boleto inventado no sirve', (await rpc('luna_prod_repaso_tomar', { p_boleto: 'x'.repeat(64) })).cuerpo.ok === false);
  ok('repaso: no repite el mismo mensaje enseguida', (await q(`select luna_prod_repaso_lanzar(8, 72) r`)).rows[0].r.mensajes === 0);
  ok('repaso: la conversación queda lista para la memoria de sombra', (await q(`select count(*)::int n from luna_prod.conversaciones where conversation_id = $1`, [CR])).rows[0].n === 1);

  // ── Desinstalar: el selector desaparece (crm-agente cae al anterior) y los datos quedan ──
  await rpc('luna_prod_cambiar', { p_tenant: A, p_motor: 'sombra' });
  await q(leer('luna_2924_produccion_revertir.sql'));
  ok('desinstalado: sin funciones', (await q(`select count(*)::int n from pg_proc where proname like 'luna\\_prod\\_%' or proname like 'luna\\_motor\\_%' or proname = '_luna_motor_admin'`)).rows[0].n === 0);
  ok('desinstalado: config en anterior y datos conservados', (await cfg()).motor === 'anterior' && (await q(`select count(*)::int n from luna_prod.decisiones`)).rows[0].n > 0);
  await q(leer('luna_2924_produccion.sql'));
  await leerFirmas();
  ok('se puede volver a instalar y sigue en anterior', (await cfg()).motor === 'anterior' && await motor(convs[0]) === 'anterior');
} finally { await b.cerrar(); }
const R = T.fin();
if (process.argv.includes('--guardar')) guardar('migracion-pruebas.json', R);
process.exitCode = R.FAIL ? 1 : 0;
