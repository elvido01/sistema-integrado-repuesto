// Luna 2.9.2.3-C — pruebas de la base del laboratorio en PostgreSQL 17 real (local, temporal, sin pago).
//   node scripts/luna2923c/probar-base.mjs
// Permisos, RLS, separación de empresas, presupuesto con concurrencia, idempotencia, estados, trabajos
// abandonados, despachador que se apaga, inventario de solo lectura y reversión completa.
import { readFileSync } from 'node:fs';
import { bancoLab, contador, A, B, ADMIN_A, ADMIN_B, VENDEDOR_A } from './banco.mjs';

const b = await bancoLab({ soloC: true });
const { q, rpc, panel } = b;
const T = contador('BASE DEL LABORATORIO');
const { ok } = T;
const H1 = 'a'.repeat(64), H2 = 'b'.repeat(64);
const clave = (i) => i.toString(16).padStart(64, '0');
const boletoActual = async () => (await q('select body from net.llamadas order by id desc limit 1')).rows[0]?.body?.boleto;
const tomar = (boleto, huella = H1, un = 4) => rpc('luna_lab_tomar', { p_boleto: boleto, p_huella: huella, p_version: 'prueba', p_segundos: 170, p_unidades: un }).then((r) => r.cuerpo);
const reservar = (t, k, max = 0.001) => rpc('luna_lab_reservar', { p_examen: t.examen, p_trabajador: t.trabajador, p_clave: k, p_maximo: max, p_fase: 'x', p_modelo: 'gpt-6-luna' }).then((r) => r.cuerpo);
const cerrar = (id, res, p = {}) => rpc('luna_lab_cerrar_llamada', { p_id: id, p_resultado: res, p }).then((r) => r.cuerpo);
const ex = async (id) => (await q('select * from luna_lab.examenes where id = $1', [id])).rows[0];
const pres = async () => (await q('select * from luna_lab.presupuestos')).rows[0];
const soloUno = async (tipo = 'verificacion', claves = ['acceso']) => { // deja un único examen nuevo, despachado
  await q('delete from luna_lab.examenes'); await q('delete from cron.job');
  const r = await panel('nuevo', { cadena: [{ tipo, claves }] }); if (r.status !== 200) throw new Error(JSON.stringify(r.cuerpo));
  return r.cuerpo.ultimo;
};

try {
  // ── Permisos y RLS ──
  const tablas = (await q(`select tablename, rowsecurity from pg_tables where schemaname = 'luna_lab'`)).rows;
  ok('7 tablas con RLS encendida', tablas.length === 7 && tablas.every((t) => t.rowsecurity), JSON.stringify(tablas));
  for (const rol of ['anon', 'authenticated', 'service_role']) {
    let n = 0;
    for (const t of tablas) { const c = await b.pool.connect(); try { await c.query('begin'); await c.query('set local role ' + rol); await c.query(`select * from luna_lab.${t.tablename}`); n++; } catch { /* esperado */ } finally { await c.query('rollback'); c.release(); } }
    ok(`${rol}: ninguna tabla del laboratorio es legible directamente`, n === 0, n);
  }
  const fns = (await q(`select p.proname n, p.pronamespace::regnamespace::text s, p.prosecdef d, p.proconfig c, has_function_privilege('anon', p.oid, 'execute') an, has_function_privilege('authenticated', p.oid, 'execute') au, has_function_privilege('service_role', p.oid, 'execute') se
    from pg_proc p where p.pronamespace = 'luna_lab'::regnamespace or p.proname like 'luna\\_lab\\_%'`)).rows;
  ok('anónimo no puede ejecutar ninguna función', fns.every((f) => !f.an));
  ok('el usuario con sesión solo ejecuta panel y conversación privada', fns.filter((f) => f.au).map((f) => f.n).sort().join() === 'luna_lab_panel,luna_lab_privada', fns.filter((f) => f.au).map((f) => f.n).join());
  ok('las funciones internas no las ejecuta ningún rol de la API', fns.filter((f) => f.s === 'luna_lab').every((f) => !f.an && !f.au && !f.se));
  ok('todas con search_path vacío', fns.every((f) => (f.c || []).some((x) => /^search_path=(""|)$/.test(x))), JSON.stringify(fns.filter((f) => !(f.c || []).some((x) => /^search_path=(""|)$/.test(x))).map((f) => f.n)));
  ok('vendedor: rechazado', (await panel('estado', {}, VENDEDOR_A)).status === 403);
  ok('administrador de otra empresa: rechazado', (await panel('estado', {}, ADMIN_B)).status === 403);
  ok('administrador de Morla con otra empresa activa: rechazado', (await panel('estado', {}, ADMIN_A, { tenant: B })).status === 403);
  ok('sin usuario: rechazado', (await rpc('luna_lab_panel', { p_accion: 'estado', p: {} }, { rol: 'authenticated' })).status === 403);
  ok('administrador de Morla: entra', (await panel('estado')).status === 200);
  ok('service_role no puede usar el panel (no hay persona detrás)', (await rpc('luna_lab_panel', { p_accion: 'estado', p: {} })).status === 403);
  ok('tipo y acción arbitrarios: rechazados', (await panel('nuevo', { cadena: [{ tipo: 'produccion', claves: ['x'] }] })).status === 400 && (await panel('borrar')).status === 400);
  ok('crear examen para una empresa sin laboratorio: rechazado', await q(`select luna_lab.crear_examen('${B}','piloto',array['1'])`).then(() => false, () => true));
  ok('un teléfono nunca entra como contacto', await q(`insert into luna_lab.unidades(examen_id,tenant_id,orden,clave,contacto) values (gen_random_uuid(),'${A}',1,'x','8095550100')`).then(() => false, (e) => /contacto/.test(e.message)));

  // ── Boleto de un solo uso ──
  let id = await soloUno();
  let boleto = await boletoActual();
  ok('la base guarda solo el hash del boleto', !(await q('select to_jsonb(e)::text t from luna_lab.examenes e')).rows.some((r) => r.t.includes(boleto)));
  ok('boleto inventado: rechazado', (await tomar('0'.repeat(64))).ok === false);
  const [t1, t2] = await Promise.all([tomar(boleto), tomar(boleto)]);
  ok('el mismo boleto usado dos veces a la vez: lo toma uno solo', [t1, t2].filter((x) => x.ok).length === 1);
  let t = t1.ok ? t1 : t2;
  ok('la empresa la pone la base', t.tenant === A && t.unidades[0].contacto === 'LAB-MORLA-0001', JSON.stringify(t));
  ok('el panel no devuelve el hash del boleto ni el trabajador', !/boleto|trabajador/.test(JSON.stringify((await panel('detalle', { examen: id })).cuerpo)));

  // ── Presupuesto ──
  ok('reserva y cobro', (await (async () => { const r = await reservar(t, clave(1)); return r.estado === 'reservada' && await cerrar(r.id, 'cobrada', { costo: 0.0005, costo_oficial: 0.0004, usage: { prompt_tokens: 1 }, modelo: 'gpt-6-luna', respuesta: '{}' }); })()));
  ok('la misma petición se sirve guardada, sin otra reserva', (await reservar(t, clave(1))).estado === 'guardada');
  const g0 = Number((await pres()).gastado_usd);
  const r2 = await reservar(t, clave(2));
  ok('petición en curso: la segunda espera', (await reservar(t, clave(2))).estado === 'en_curso');
  const cierres = await Promise.all([1, 2, 3].map(() => cerrar(r2.id, 'incierta')));
  ok('cerrar tres veces a la vez cobra una sola (el máximo)', cierres.every(Boolean) && await cerrar(r2.id, 'liberada') === false && Math.abs(Number((await pres()).gastado_usd) - g0 - 0.001) < 1e-9);
  const r3 = await reservar(t, clave(3)); await cerrar(r3.id, 'liberada');
  ok('liberada no cobra', Math.abs(Number((await pres()).gastado_usd) - g0 - 0.001) < 1e-9);
  ok('cobrar sin consumo informado: rechazado', (await (async () => { const r = await reservar(t, clave(4)); const c = await rpc('luna_lab_cerrar_llamada', { p_id: r.id, p_resultado: 'cobrada', p: {} }); return c.status === 400; })()));
  ok('costo máximo fuera de rango: rechazado', (await reservar(t, clave(5), 0.06)).estado === 'rechazada' && (await reservar(t, clave(5), -1)).estado === 'rechazada');
  for (let i = 0; i < 3; i++) { const r = await reservar(t, clave(6)); await cerrar(r.id, 'incierta'); }
  ok('tras tres cobros sin respuesta no insiste con la misma petición', (await reservar(t, clave(6))).estado === 'rechazada');
  // 80 reservas a la vez con cupo para pocas: nunca pasa el límite.
  await q(`update luna_lab.presupuestos set gastado_usd = 1.95`);
  await q(`update luna_lab.llamadas set estado = 'liberada' where estado = 'reservada'`);
  const tanda = await Promise.all(Array.from({ length: 80 }, (_, i) => reservar(t, clave(100 + i), 0.01)));
  const n = tanda.filter((x) => x.estado === 'reservada').length;
  ok('80 reservas simultáneas: solo pasan las que caben (5 de US$0.01 en US$0.05)', n === 5 && tanda.filter((x) => x.estado === 'agotado').length === 75, n);
  await q(`update luna_lab.llamadas set creado_en = now() - interval '11 minutes' where estado = 'reservada'`);
  const trasAbandono = await reservar(t, clave(300), 0.0001);
  ok('reservas abandonadas se cobran completas (no se devuelven)', Number((await pres()).gastado_usd) >= 1.9999 && trasAbandono.estado === 'agotado', JSON.stringify([await pres(), trasAbandono]));
  ok('reanudar no reinicia el presupuesto', await (async () => { await panel('pausar', { examen: id }); await panel('reanudar', { examen: id }); return Number((await pres()).gastado_usd) >= 1.9999; })());
  await q(`update luna_lab.presupuestos set gastado_usd = 0.01`);

  // ── Pausar / reanudar / cancelar ──
  id = await soloUno('piloto', ['01', '51', '11', '07', '76']);
  t = await tomar(await boletoActual(), H1, 2);
  ok('lote de 2 unidades', t.unidades.length === 2 && (await ex(id)).estado === 'PILOTO');
  await panel('pausar', { examen: id });
  ok('pausado: la siguiente llamada pagada ya no sale', (await reservar(t, clave(400))).estado === 'detenido');
  ok('pausado: lo que estaba terminando se guarda (ya se pagó)', (await rpc('luna_lab_guardar', { p_examen: id, p_trabajador: t.trabajador, p_clave: '01', p_huella: H1, p_veredicto: 'APROBADA', p_critica: false, p_resultado: { turnos: [] } })).cuerpo === true && (await ex(id)).estado === 'PAUSADO');
  ok('un trabajador ajeno no puede guardar', (await rpc('luna_lab_guardar', { p_examen: id, p_trabajador: A, p_clave: '51', p_huella: H1, p_veredicto: 'APROBADA', p_critica: false, p_resultado: {} })).cuerpo === false);
  ok('soltar respeta la pausa', (await rpc('luna_lab_soltar', { p_examen: id, p_trabajador: t.trabajador })).cuerpo === 'PAUSADO');
  await panel('reanudar', { examen: id });
  t = await tomar(await boletoActual(), H1, 4);
  ok('reanuda donde quedó (no repite la 01)', t.ok && t.unidades.map((u) => u.clave).join() === '51,11,07,76', JSON.stringify(t));
  await q(`update luna_lab.examenes set ocupado_hasta = now() - interval '1 second', despachado_en = now() - interval '5 minutes' where id = $1`, [id]);
  await q('select luna_lab.despachar()');
  const t3 = await tomar(await boletoActual(), H1, 4);
  ok('trabajador muerto: otro recupera sus unidades', t3.ok && t3.unidades.length === 4 && t3.trabajador !== t.trabajador);
  ok('el trabajador muerto, si revive, ya no puede gastar ni guardar', (await reservar(t, clave(401))).estado === 'detenido' && (await rpc('luna_lab_guardar', { p_examen: id, p_trabajador: t.trabajador, p_clave: '51', p_huella: H1, p_veredicto: 'X', p_critica: false, p_resultado: {} })).cuerpo === false);
  ok('mientras alguien trabaja, el despachador no manda a otro', await (async () => { const c0 = (await q('select count(*) from net.llamadas')).rows[0].count; await q('select luna_lab.despachar()'); return (await q('select count(*) from net.llamadas')).rows[0].count === c0; })());
  // Error crítico → BLOQUEADO; con el mismo código no se puede seguir; con código nuevo se repite todo.
  await rpc('luna_lab_guardar', { p_examen: id, p_trabajador: t3.trabajador, p_clave: '51', p_huella: H1, p_veredicto: 'FALLIDA', p_critica: true, p_resultado: { turnos: [] }, p_corte: 'error crítico de prueba' });
  ok('error crítico: BLOQUEADO con su motivo', (await ex(id)).estado === 'BLOQUEADO' && /crítico/.test((await ex(id)).motivo));
  await rpc('luna_lab_soltar', { p_examen: id, p_trabajador: t3.trabajador });
  await panel('reanudar', { examen: id });
  ok('reanudar con el mismo código: sigue bloqueado', (await tomar(await boletoActual(), H1)).motivo === 'bloqueado');
  await panel('reanudar', { examen: id });
  const t4 = await tomar(await boletoActual(), H2, 10);
  ok('con código corregido se repite el piloto completo', t4.ok && t4.unidades.length === 5, JSON.stringify(t4));
  // Un trabajador muerto deja una reserva: el nuevo la recupera enseguida (cobrada completa), sin esperar 10 minutos.
  const rM = await reservar(t4, clave(500));
  await q(`update luna_lab.examenes set ocupado_hasta = now() - interval '1 second', despachado_en = now() - interval '5 minutes' where id = $1`, [id]); await q('select luna_lab.despachar()');
  const t5 = await tomar(await boletoActual(), H2, 10), rN = await reservar(t5, clave(500));
  ok('reserva de un trabajador muerto: se cobra completa y la petición sigue', rM.estado === 'reservada' && rN.estado === 'reservada' && (await q('select estado from luna_lab.llamadas where id = $1', [rM.id])).rows[0].estado === 'abandonada', JSON.stringify([rM, rN]));
  await panel('cancelar', { examen: id });
  ok('cancelado: ni gasta ni se puede reanudar', (await reservar(t4, clave(402))).estado === 'detenido' && (await panel('reanudar', { examen: id })).status === 400);
  ok('sin nada activo el despachador se borra solo', (await q('select luna_lab.despachar() r')).rows[0].r === 'apagado' && !(await q('select 1 from cron.job')).rowCount);

  // ── Cadena: piloto obligatorio ──
  await q('delete from luna_lab.examenes');
  await panel('nuevo', { cadena: [{ tipo: 'piloto', claves: ['01'] }, { tipo: 'examen100', claves: ['01', '02'] }] });
  let [p1, e1] = await b.examenes();
  ok('el examen espera al piloto', p1.estado === 'PILOTO' && e1.estado === 'PENDIENTE');
  ok('mismo examen pedido dos veces: nunca corren dos a la vez', await (async () => { await panel('nuevo', { cadena: [{ tipo: 'piloto', claves: ['01'] }] }); return (await b.examenes()).filter((e) => ['PILOTO', 'VALIDANDO', 'EN_EJECUCION'].includes(e.estado)).length === 1; })());
  await q(`delete from luna_lab.examenes where codigo = (select max(codigo) from luna_lab.examenes)`);
  t = await tomar(await boletoActual());
  await rpc('luna_lab_guardar', { p_examen: p1.id, p_trabajador: t.trabajador, p_clave: '01', p_huella: H1, p_veredicto: 'APROBADA', p_critica: false, p_resultado: { turnos: [] } });
  await rpc('luna_lab_soltar', { p_examen: p1.id, p_trabajador: t.trabajador, p_final: { aprobado: true } });
  [p1, e1] = await b.examenes();
  ok('piloto aprobado: el examen arranca solo', p1.estado === 'COMPLETADO' && p1.aprobado && e1.estado === 'EN_EJECUCION', JSON.stringify([p1.estado, e1.estado]));
  await q(`update luna_lab.unidades set estado = 'COMPLETADO', huella = $2, resultado = '{"turnos":[]}' where examen_id = $1 and clave = '01'`, [e1.id, H1]);
  ok('con otro código que el del piloto: BLOQUEADO', (await tomar(await boletoActual(), H2)).motivo === 'falta_piloto' && (await ex(e1.id)).estado === 'BLOQUEADO');

  ok('y conserva los resultados que ya tenía', (await q(`select resultado is not null r from luna_lab.unidades where examen_id = $1 and clave = '01'`, [e1.id])).rows[0].r);
  await q('delete from luna_lab.examenes');
  await panel('nuevo', { cadena: ['verificacion', 'piloto', 'examen100'].map((tipo) => ({ tipo, claves: ['01'] })) });
  await panel('cancelar', { examen: (await b.examenes())[0].id });
  ok('cancelar el primero cancela toda la cadena y apaga el despachador', (await b.examenes()).every((e) => e.estado === 'CANCELADO') && !(await q('select 1 from cron.job')).rowCount, JSON.stringify((await b.examenes()).map((e) => e.estado)));

  // ── Sin avance y tiempo máximo ──
  id = await soloUno('piloto', ['01']);
  for (let i = 0; i < 6; i++) { await q(`update luna_lab.examenes set despachado_en = now() - interval '1 minute', ocupado_hasta = null where id = $1`, [id]); await q('select luna_lab.despachar()'); }
  ok('cinco despachos sin avanzar: BLOQUEADO y apagado (no insiste)', (await ex(id)).estado === 'BLOQUEADO' && !(await q('select 1 from cron.job')).rowCount, (await ex(id)).estado);
  id = await soloUno('piloto', ['01']);
  await q(`update luna_lab.examenes set vence_en = now() - interval '1 second' where id = $1`, [id]); await q('select luna_lab.despachar()');
  ok('tiempo máximo: ERROR y apagado', (await ex(id)).estado === 'ERROR' && !(await q('select 1 from cron.job')).rowCount);

  // ── Memoria e inventario ──
  id = await soloUno('piloto', ['01']); t = await tomar(await boletoActual());
  const inv = (op, p = {}, tenant = A) => rpc('luna_lab_inventario', { p_tenant: tenant, p_op: op, p });
  const bus = await inv('buscar', { termino: 'piston', limite: 5 });
  ok('inventario: responde con los productos de Morla y ninguno ajeno', bus.cuerpo.length === 1 && bus.cuerpo[0].codigo === 'Y-6221', JSON.stringify(bus));
  ok('inventario en transacción de solo lectura', (await inv('solo_lectura')).cuerpo === 'on');
  const esc = await inv('buscar', { termino: 'ESCRIBE', limite: 5 });
  ok('si la función de Ventas intentara escribir, PostgreSQL lo rechaza', esc.status === 400 && /read-only/.test(esc.cuerpo.message), JSON.stringify(esc));
  ok('la comprobación falla si la función se llama fuera de READ ONLY', await (async () => { const c = await b.pool.connect(); try { await c.query('begin'); const r = await c.query(`select public.luna_lab_inventario('${A}','buscar','{"termino":"ESCRIBE","limite":5}')`).then(() => false, (e) => /read-only/.test(e.message)); return r; } finally { await c.query('rollback'); c.release(); } })());
  ok('inventario de otra empresa: rechazado', (await inv('buscar', {}, B)).status === 403);
  ok('operación inventada: rechazada', (await inv('drop table')).status === 400);
  ok('equivalentes de un producto ajeno: vacío', (await inv('equivalentes', { id: (await q(`select id from productos where codigo = 'AJENO-1'`)).rows[0].id })).cuerpo.length === 0);

  // ── Conservación y reversión ──
  ok('purgar exige 30 días o más', await q('select luna_lab.purgar(1)').then(() => false, () => true) && (await q('select luna_lab.purgar(180) n')).rows[0].n === 0);
  t = await tomar(await boletoActual()); if (!t.ok) { id = await soloUno('piloto', ['01']); t = await tomar(await boletoActual()); }
  let rp = await reservar(t, clave(600)); await cerrar(rp.id, 'cobrada', { costo: 0.0001, costo_oficial: 0.0001, usage: { prompt_tokens: 1 }, modelo: 'gpt-6-luna', respuesta: '{}' });
  await q(`update luna_lab.llamadas set cerrado_en = now() - interval '200 days' where id = $1`, [rp.id]); await q('select luna_lab.purgar(180)');
  rp = await reservar(t, clave(600));
  ok('después de purgar, repetir la petición se puede cobrar y guardar', rp.estado === 'reservada' && await cerrar(rp.id, 'cobrada', { costo: 0.0001, costo_oficial: 0.0001, usage: { prompt_tokens: 1 }, modelo: 'gpt-6-luna', respuesta: '{}' }), JSON.stringify(rp));
  const antes = (await q(`select count(*) n from pg_class where relnamespace = 'public'::regnamespace`)).rows[0].n;
  await q(readFileSync('sql/luna_lab_2923c_revertir.sql', 'utf8'));
  const quedan = (await q(`select (select count(*) from pg_namespace where nspname = 'luna_lab') + (select count(*) from pg_proc where proname like 'luna\\_lab\\_%') + (select count(*) from cron.job where jobname like 'luna-lab%') n`)).rows[0].n;
  ok('la reversión no deja nada del laboratorio', Number(quedan) === 0, quedan);
  ok('la reversión no toca las tablas comerciales', (await q(`select count(*) n from pg_class where relnamespace = 'public'::regnamespace`)).rows[0].n === antes && (await q('select count(*) n from productos')).rows[0].n === '2');
  await q(readFileSync('sql/luna_lab_2923c.sql', 'utf8'));
  ok('se puede volver a instalar después de revertir', (await panel('estado').catch(() => ({}))).status === 200);
} finally { await b.cerrar(); }
const R = T.fin();
if (process.argv.includes('--guardar')) { const { guardarEvid } = await import('./evidencia.mjs'); guardarEvid('pruebas-base.json', R); }
process.exitCode = R.FAIL ? 1 : 0;
