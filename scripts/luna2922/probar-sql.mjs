// Luna 2.9.2.2 — pruebas del BORRADOR sql/luna_2922_compromisos_borrador.sql en PostgreSQL aislado.
// Nada toca producción. Resultado: docs/evidencias/luna2922/pruebas-sql.json.
//   node scripts/luna2922/probar-sql.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { iniciarBanco, A, B, ADMIN_A, ADMIN_B, VENDEDOR_A } from '../luna27/banco.mjs';

const BASE = readFileSync('sql/luna_291_292.sql', 'utf8');
const MIG = readFileSync('sql/luna_2922_compromisos_borrador.sql', 'utf8');
const REV = readFileSync('sql/luna_2922_compromisos_borrador_revertir.sql', 'utf8');
const CONV_A = '0a0a0a0a-0000-4000-8000-000000000001';
const resultados = [];
async function prueba(id, nombre, fn) {
  try { await fn(); resultados.push({ id, nombre, resultado: 'PASS' }); }
  catch (e) { resultados.push({ id, nombre, resultado: 'FAIL', error: String(e?.message || e).slice(0, 300) }); }
}
const debe = (c, m) => { if (!c) throw new Error(m); };
async function falla(p, re) { try { await p; } catch (e) { if (re && !re.test(e.message)) throw new Error('falló con otro error: ' + e.message); return; } throw new Error('debía fallar'); }
const compromiso = (extra = {}) => ({ tenant_id: A, conversation_id: CONV_A, tipo_compromiso: 'despacho', clase: 'promesa_vendedor', descripcion: 'Despacho / envío del pedido',
  responsable_tipo: 'vendedor', fuente_mensaje_id: 'm1', fecha_compromiso: '2026-12-18T21:38:00Z', fecha_prevista: '2026-12-19', hora_prevista: '08:30',
  fecha_aproximada: true, hora_inferida: true, certeza: 'aproximada', estado: 'pendiente', prioridad: 'alta', confianza: 0.9,
  evidencia: { mensaje_id: 'm1', quien: 'vendedor', fragmento: 'mañana alrededor de las 8:30 se le estará realizando el envío' }, idempotencia: 'm1:despacho:promesa_vendedor', ...extra });

async function main() {
  const b = await iniciarBanco({ sinInstalar: true });
  const como = (u, sql, args) => b.comoUsuario(u, sql, args);
  const comoRol = async (rol, sql, args = []) => {
    const c = await b.pool.connect();
    try { await c.query('begin'); await c.query(`set local role ${rol}`); const r = await c.query(sql, args); await c.query('commit'); return r.rows[0]?.r; }
    catch (e) { await c.query('rollback'); throw e; } finally { c.release(); }
  };
  const registrar = (p) => comoRol('service_role', 'select public.luna2922_registrar_compromiso($1::jsonb) r', [JSON.stringify(p)]);
  try {
    await b.q(`insert into tenants values ('${A}','A'),('${B}','B') on conflict do nothing;
      insert into profiles values ('${ADMIN_A}','${A}','admin'),('${ADMIN_B}','${B}','admin'),('${VENDEDOR_A}','${A}','vendedor') on conflict do nothing;`);
    await b.q(BASE);
    let id1;
    await prueba('Q01', 'instalación y repetición segura', async () => { await b.q(MIG); await b.q(MIG); });
    await prueba('Q02', 'registra el compromiso del caso 8:30 (fecha original, hora aproximada)', async () => {
      const r = await registrar(compromiso()); id1 = r.id; debe(r.ok && r.estado === 'pendiente', JSON.stringify(r));
      const f = (await b.q(`select fecha_prevista::text f, hora_prevista::text h, certeza from luna_compromisos_comerciales where id = '${id1}'`)).rows[0];
      debe(f.f === '2026-12-19' && f.h === '08:30:00' && f.certeza === 'aproximada', JSON.stringify(f));
    });
    await prueba('Q03', 'idempotente: el mismo mensaje no crea dos compromisos', async () => {
      const r = await registrar(compromiso()); debe(r.duplicado === true && r.id === id1, JSON.stringify(r));
      const n = (await b.q(`select count(*)::int n from luna_compromisos_comerciales`)).rows[0].n; debe(n === 1, 'hay ' + n);
    });
    await prueba('Q04', 'sin datos personales en la evidencia (cédula, teléfono, correo)', async () => {
      const r = await registrar(compromiso({ idempotencia: 'm9:enviar_recibo', tipo_compromiso: 'enviar_recibo', fuente_mensaje_id: 'm9', fecha_compromiso: '2026-12-18T22:00:00Z',
        evidencia: { mensaje_id: 'm9', quien: 'cliente', fragmento: 'mi cédula 001-0000000-9 y tel 809-555-0100, correo x@y.com' } }));
      const e = (await b.q(`select evidencia->>'fragmento' f from luna_compromisos_comerciales where id = '${r.id}'`)).rows[0].f;
      debe(!/\d{3}-\d{7}-\d|809-555|@y\.com/.test(e), e);
    });
    await prueba('Q05', 'evento fuera de orden: uno más viejo no pisa al más nuevo', async () => {
      const r = await registrar(compromiso({ idempotencia: 'm0:despacho:promesa_vendedor', fuente_mensaje_id: 'm0', fecha_compromiso: '2026-12-18T15:00:00Z', fecha_prevista: '2026-12-20' }));
      debe(r.estado === 'sustituido', JSON.stringify(r));
      const e = (await b.q(`select estado from luna_compromisos_comerciales where id = '${id1}'`)).rows[0].estado; debe(e === 'pendiente', e);
    });
    let id2;
    await prueba('Q06', 'una promesa nueva del mismo tipo sustituye a la anterior (con historial)', async () => {
      const r = await registrar(compromiso({ idempotencia: 'm2:despacho:promesa_vendedor', fuente_mensaje_id: 'm2', fecha_compromiso: '2026-12-19T13:00:00Z', fecha_prevista: '2026-12-22', hora_prevista: null }));
      id2 = r.id;
      const e = (await b.q(`select estado from luna_compromisos_comerciales where id = '${id1}'`)).rows[0].estado; debe(e === 'sustituido', e);
      const h = (await b.q(`select count(*)::int n from luna_compromisos_historial where compromiso_id = '${id1}'`)).rows[0].n; debe(h === 2, 'historial ' + h);
    });
    await prueba('Q07', 'no se registra un compromiso ya «cumplido»', () => falla(registrar(compromiso({ idempotencia: 'mx', estado: 'cumplido' })), /ya cumplido/));
    await prueba('Q08', 'el reloj vence lo pasado y pide revisión (nunca «cumplido»)', async () => {
      const n = await comoRol('service_role', `select public.luna2922_vencer('${A}', '2026-12-23T12:00:00Z') r`);
      const c = (await b.q(`select estado, requiere_revision from luna_compromisos_comerciales where id = '${id2}'`)).rows[0];
      debe(n >= 1 && c.estado === 'vencido' && c.requiere_revision === true, JSON.stringify(c));
    });
    await prueba('Q09', 'el vendedor marca «en proceso» con la versión correcta', async () => {
      const v = (await b.q(`select version from luna_compromisos_comerciales where id = '${id2}'`)).rows[0].version;
      const r = await como(VENDEDOR_A, `select public.luna2922_cambiar_estado('${id2}', 'en_proceso', ${v}, 'preparando') r`); debe(r.ok, JSON.stringify(r));
    });
    await prueba('Q10', 'corrección simultánea: la versión vieja se rechaza', async () => {
      const v = (await b.q(`select version from luna_compromisos_comerciales where id = '${id2}'`)).rows[0].version;
      await falla(como(VENDEDOR_A, `select public.luna2922_cambiar_estado('${id2}', 'cumplido', ${v - 1}, 'x') r`), /version_desactualizada/);
    });
    await prueba('Q11', 'un vendedor no puede cancelar; el administrador sí', async () => {
      const v = (await b.q(`select version from luna_compromisos_comerciales where id = '${id2}'`)).rows[0].version;
      await falla(como(VENDEDOR_A, `select public.luna2922_cambiar_estado('${id2}', 'cancelado', ${v}, 'x') r`), /administrador/);
      const r = await como(ADMIN_A, `select public.luna2922_cambiar_estado('${id2}', 'cancelado', ${v}, 'el cliente lo canceló') r`); debe(r.ok, 'admin no pudo');
    });
    await prueba('Q12', 'la otra empresa no ve ni cambia los compromisos', async () => {
      const n = await como(ADMIN_B, `select count(*)::int r from public.luna_compromisos_comerciales`); debe(n === 0, 'B ve ' + n);
      await falla(como(ADMIN_B, `select public.luna2922_cambiar_estado('${id1}', 'cumplido', 1, 'x') r`), /no encontrado/);
    });
    await prueba('Q13', 'cambio de empresa activa: con la empresa B activa no se toca lo de A', async () => {
      await b.q(`insert into usuarios_empresas(user_id, tenant_id, rol) values ('${ADMIN_A}', '${B}', 'admin')`);
      const r = await b.comoUsuario(ADMIN_A, `select count(*)::int r from public.luna_compromisos_comerciales`, [], { tenant: B }); debe(r === 0, 've ' + r);
      await falla(b.comoUsuario(ADMIN_A, `select public.luna2922_cambiar_estado('${id1}', 'cumplido', 1, 'x') r`, [], { tenant: B }), /no encontrado/);
    });
    await prueba('Q14', 'anónimo no puede ejecutar ni leer', async () => {
      await falla(comoRol('anon', `select public.luna2922_cambiar_estado('${id1}', 'cumplido', 1, 'x') r`), /permission denied/);
      await falla(comoRol('anon', `select count(*) r from public.luna_compromisos_comerciales`), /permission denied/);
    });
    await prueba('Q15', 'con sesión de usuario no se registran compromisos ni decisiones (solo el servidor)', async () => {
      await falla(como(ADMIN_A, `select public.luna2922_registrar_compromiso('{}'::jsonb) r`), /permission denied/);
      await falla(como(ADMIN_A, `select public.luna2922_guardar_decision('{}'::jsonb) r`), /permission denied/);
    });
    await prueba('Q16', 'decisión auditable idempotente y sin datos personales en el resumen', async () => {
      const d = { tenant_id: A, conversation_id: CONV_A, mensaje_id: 'm7', version_orquestador: 'luna-2.9.2.2', version_prompt: 'luna-prompt-2922.1', version_motor: 'luna-2.9.2.1', modelo: 'simulado',
        intencion: 'seguimiento_envio', accion: 'derivar', herramientas: [{ herramienta: 'consultar_compromisos' }], supervisor: { autorizada: true }, resumen_interno: 'tel 809-555-1234' };
      const r1 = await comoRol('service_role', 'select public.luna2922_guardar_decision($1::jsonb) r', [JSON.stringify(d)]);
      const r2 = await comoRol('service_role', 'select public.luna2922_guardar_decision($1::jsonb) r', [JSON.stringify(d)]);
      const t = (await b.q(`select resumen_interno t from luna_decisiones where mensaje_id = 'm7'`)).rows[0].t;
      debe(r1 === true && r2 === false && !/809-555/.test(t), `${r1} ${r2} ${t}`);
    });
    await prueba('Q17', 'el vendedor no ve las decisiones (solo administradores)', async () => {
      const n = await como(VENDEDOR_A, `select count(*)::int r from public.luna_decisiones`); debe(n === 0, 've ' + n);
      const m = await como(ADMIN_A, `select count(*)::int r from public.luna_decisiones`); debe(m === 1, 'admin ve ' + m);
    });
    await prueba('Q18', 'retención: mínimo 30 días; purga lo viejo', async () => {
      await falla(comoRol('service_role', `select public.luna2922_purgar(5) r`), /30 días/);
      await b.q(`update luna_decisiones set creado_en = now() - interval '200 days'`);
      const n = await comoRol('service_role', `select public.luna2922_purgar(180) r`); debe(n === 1, 'purgó ' + n);
    });
    await prueba('Q19', 'modo 4 rechazado sin autorización (función y CHECK)', async () => {
      await falla(como(ADMIN_A, `select public.luna2922_cambiar_modo(4::smallint) r`), /autorización expresa/);
      await como(ADMIN_A, `select public.luna2922_cambiar_modo(3::smallint) r`);
      await falla(b.q(`update luna2922_config set modo = 4 where tenant_id = '${A}'`), /luna2922_config_automatico/);
      await falla(como(VENDEDOR_A, `select public.luna2922_cambiar_modo(1::smallint) r`), /administrador/);
    });
    await prueba('Q20', 'actualización: reaplicar con datos no borra nada', async () => {
      const antes = (await b.q(`select count(*)::int n from luna_compromisos_comerciales`)).rows[0].n;
      await b.q(MIG);
      const despues = (await b.q(`select count(*)::int n from luna_compromisos_comerciales`)).rows[0].n; debe(antes === despues && antes > 0, `${antes} → ${despues}`);
    });
    await prueba('Q21', 'reversión: quita funciones; las tablas con filas quedan sin acceso', async () => {
      await b.q(REV);
      const f = (await b.q(`select count(*)::int n from pg_proc where proname like 'luna2922\\_%'`)).rows[0].n; debe(f === 0, 'quedan ' + f);
      await falla(como(ADMIN_A, `select count(*) r from public.luna_compromisos_comerciales`), /permission denied/);
    });
    await prueba('Q22', 'se puede volver a instalar después de revertir', async () => { await b.q(MIG); });
  } finally { await b.cerrar?.(); }
  const resumen = { PASS: resultados.filter((r) => r.resultado === 'PASS').length, FAIL: resultados.filter((r) => r.resultado === 'FAIL').length };
  for (const r of resultados) console.log(`${r.resultado.padEnd(5)} ${r.id} ${r.nombre}${r.error ? ' — ' + r.error : ''}`);
  console.log(JSON.stringify(resumen));
  mkdirSync('docs/evidencias/luna2922', { recursive: true });
  writeFileSync('docs/evidencias/luna2922/pruebas-sql.json', JSON.stringify({ generado: new Date().toISOString(), borrador: 'sql/luna_2922_compromisos_borrador.sql (NO aplicado)', banco: 'PostgreSQL aislado', resultados, resumen }, null, 1));
  if (resumen.FAIL) process.exitCode = 1;
  process.exit();
}
main().catch((e) => { console.error(e); process.exit(1); });
