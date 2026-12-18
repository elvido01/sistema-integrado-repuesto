// Luna 2.9.2.1 — pruebas del BORRADOR sql/luna_2921_modos_borrador.sql en PostgreSQL aislado.
// Nada toca producción. Resultado en docs/evidencias/luna2921/pruebas-sql.json.
//   node scripts/luna2921/probar-sql.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { iniciarBanco, A, B, ADMIN_A, ADMIN_B, VENDEDOR_A } from '../luna27/banco.mjs';

const BASE = readFileSync('sql/luna_291_292.sql', 'utf8');
const MIG = readFileSync('sql/luna_2921_modos_borrador.sql', 'utf8');
const REV = readFileSync('sql/luna_2921_modos_borrador_revertir.sql', 'utf8');
const resultados = [];
async function prueba(id, nombre, fn) {
  try { await fn(); resultados.push({ id, nombre, resultado: 'PASS' }); }
  catch (e) { resultados.push({ id, nombre, resultado: 'FAIL', error: String(e?.message || e).slice(0, 300) }); }
}
const debe = (c, m) => { if (!c) throw new Error(m); };
async function falla(p, re) {
  try { await p; } catch (e) { if (re && !re.test(e.message)) throw new Error('falló con otro error: ' + e.message); return; }
  throw new Error('debía fallar');
}

async function main() {
  const b = await iniciarBanco({ sinInstalar: true });
  const como = (u, sql, args) => b.comoUsuario(u, sql, args);
  const comoRol = async (rol, sql, args = []) => {
    const c = await b.pool.connect();
    try { await c.query('begin'); await c.query(`set local role ${rol}`); const r = await c.query(sql, args); await c.query('commit'); return r.rows[0]?.r; }
    catch (e) { await c.query('rollback'); throw e; } finally { c.release(); }
  };
  try {
    await b.q(`insert into tenants values ('${A}','A'),('${B}','B') on conflict do nothing;
      insert into profiles values ('${ADMIN_A}','${A}','admin'),('${ADMIN_B}','${B}','admin'),('${VENDEDOR_A}','${A}','vendedor') on conflict do nothing;`);
    await b.q(BASE);
    await prueba('M01', 'el borrador se instala y es repetible', async () => { await b.q(MIG); await b.q(MIG); });
    await prueba('M02', 'sin fila = modo 0 (desactivado) para todas', async () => {
      const n = (await b.q(`select count(*)::int n from public.luna29_integracion`)).rows[0].n;
      debe(n === 0, 'filas ' + n);
    });
    await prueba('M03', 'un vendedor no puede cambiar el modo', () => falla(como(VENDEDOR_A, `select public.luna29_cambiar_modo(3::smallint) r`), /administrador/));
    await prueba('M04', 'anónimo no puede ejecutar', () => falla(comoRol('anon', `select public.luna29_cambiar_modo(1::smallint) r`), /permission denied/));
    await prueba('M05', 'el administrador pone 3 (sugerencias) en SU empresa', async () => {
      const r = await como(ADMIN_A, `select public.luna29_cambiar_modo(3::smallint) r`);
      debe(r.ok && r.modo === 3, JSON.stringify(r));
    });
    await prueba('M06', 'el modo 4 se rechaza sin autorización expresa registrada', () => falla(como(ADMIN_A, `select public.luna29_cambiar_modo(4::smallint) r`), /autorización expresa/));
    await prueba('M07', 'el CHECK impide el modo 4 aunque se escriba directo sin autorización', () => falla(b.q(`update public.luna29_integracion set modo = 4 where tenant_id = '${A}'`), /luna29_integracion_automatico/));
    await prueba('M08', 'la otra empresa no ve el modo de A', async () => {
      const n = await como(ADMIN_B, `select count(*)::int r from public.luna29_integracion`);
      debe(n === 0, 'B ve ' + n);
    });
    await prueba('M09', 'nadie con sesión escribe la tabla directo', () => falla(como(ADMIN_A, `update public.luna29_integracion set modo = 4 returning 1 r`), /permission denied/));
    await prueba('M10', 'interruptor de emergencia de la empresa', async () => {
      const r = await como(ADMIN_A, `select public.luna29_pausar(true) r`);
      const p = (await b.q(`select pausado from public.luna29_integracion where tenant_id = '${A}'`)).rows[0].pausado;
      debe(r.ok && p === true, 'no pausó');
    });
    await prueba('M11', 'antiduplicados: el mismo mensaje se procesa una sola vez', async () => {
      const r1 = await comoRol('service_role', `select public.luna29_marcar_procesado('${A}', 'wamid.1', 'c1', 3::smallint, 'sugerir') r`);
      const r2 = await comoRol('service_role', `select public.luna29_marcar_procesado('${A}', 'wamid.1', 'c1', 3::smallint, 'sugerir') r`);
      const r3 = await comoRol('service_role', `select public.luna29_marcar_procesado('${B}', 'wamid.1', 'c9', 3::smallint, 'sugerir') r`);
      debe(r1 === true && r2 === false && r3 === true, `${r1} ${r2} ${r3}`);
    });
    await prueba('M12', 'con sesión de usuario no se puede marcar procesado', () => falla(como(ADMIN_A, `select public.luna29_marcar_procesado('${A}', 'x', null, 3::smallint, 'enviar') r`), /permission denied/));
    await prueba('M13', 'la reversión deja el banco como antes (con filas: sin acceso)', async () => {
      await b.q(REV);
      const f = (await b.q(`select count(*)::int n from pg_proc where proname in ('luna29_cambiar_modo','luna29_pausar','luna29_marcar_procesado')`)).rows[0].n;
      debe(f === 0, 'quedan funciones ' + f);
      await falla(como(ADMIN_A, `select count(*) r from public.luna29_integracion`), /permission denied/);
    });
    await prueba('M14', 'se puede volver a instalar después de revertir', async () => { await b.q(MIG); });
  } finally { await b.cerrar?.(); }
  const resumen = { PASS: resultados.filter((r) => r.resultado === 'PASS').length, FAIL: resultados.filter((r) => r.resultado === 'FAIL').length };
  for (const r of resultados) console.log(`${r.resultado.padEnd(5)} ${r.id} ${r.nombre}${r.error ? ' — ' + r.error : ''}`);
  console.log(JSON.stringify(resumen));
  mkdirSync('docs/evidencias/luna2921', { recursive: true });
  writeFileSync('docs/evidencias/luna2921/pruebas-sql.json', JSON.stringify({ generado: new Date().toISOString(), borrador: 'sql/luna_2921_modos_borrador.sql (NO aplicado)', banco: 'PostgreSQL aislado (scripts/luna27/banco.mjs)', resultados, resumen }, null, 1));
  if (resumen.FAIL) process.exitCode = 1;
  process.exit();
}
main().catch((e) => { console.error(e); process.exit(1); });
