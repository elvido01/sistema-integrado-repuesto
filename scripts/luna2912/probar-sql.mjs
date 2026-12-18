// Luna 2.9.1/2.9.2 — pruebas de la migración sql/luna_291_292.sql en PostgreSQL aislado.
// Nada toca producción. Resultado en docs/evidencias/luna2912/pruebas-sql.json.
//   node scripts/luna2912/probar-sql.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { iniciarBanco, A, B, ADMIN_A, ADMIN_B, VENDEDOR_A } from '../luna27/banco.mjs';

const MIG = readFileSync('sql/luna_291_292.sql', 'utf8');
const REV = readFileSync('sql/luna_291_292_revertir.sql', 'utf8');
const resultados = [];
async function prueba(id, nombre, fn) {
  const t0 = Date.now();
  try { await fn(); resultados.push({ id, nombre, ok: true, ms: Date.now() - t0 }); }
  catch (e) { resultados.push({ id, nombre, ok: false, ms: Date.now() - t0, error: String(e?.message || e).slice(0, 300) }); }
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
      insert into profiles values ('${ADMIN_A}','${A}','admin'),('${ADMIN_B}','${B}','admin'),('${VENDEDOR_A}','${A}','vendedor') on conflict do nothing;
      insert into productos(id, tenant_id, descripcion, codigo) values (gen_random_uuid(),'${A}','GUARDALODO DELANTERO BLANCO','340310548-0081'),
        (gen_random_uuid(),'${B}','ESPEJO B','B-ESP-D');`);

    await prueba('S01', 'la migración se instala y es repetible', async () => { await b.q(MIG); await b.q(MIG); });
    await prueba('S02', '9 funciones y RLS en las 5 tablas', async () => {
      const f = (await b.q(`select count(*)::int n from pg_proc where proname like 'luna29\\_%'`)).rows[0].n;
      const r = (await b.q(`select count(*)::int n from pg_class where relname in ('luna_diccionario','luna_diccionario_historial','luna_aprendizaje','luna_estado_comercial','luna29_config') and relrowsecurity`)).rows[0].n;
      debe(f === 9 && r === 5, `funciones ${f}, rls ${r}`);
    });
    let idModelo;
    await prueba('S03', 'el administrador propone «loncing 200 pru» → Loncin Pruss 200', async () => {
      idModelo = await como(ADMIN_A, `select public.luna29_proponer('corregir_modelo','loncing 200 pru','Loncin Pruss 200','modelo',null,'lab-1','{"motor":"luna-2.9.2"}') r`);
      debe(idModelo, 'sin id');
    });
    await prueba('S04', 'una propuesta NO cambia el diccionario (sin aprendizaje automático)', async () => {
      const n = await como(ADMIN_A, `select count(*)::int r from public.luna29_diccionario()`);
      debe(n === 0, 'diccionario con ' + n);
    });
    await prueba('S05', 'un vendedor no puede proponer', () => falla(como(VENDEDOR_A, `select public.luna29_proponer('agregar_sinonimo','guarda barro','guardalodo') r`), /administrador/));
    await prueba('S06', 'anónimo no puede ejecutar', () => falla(comoRol('anon', `select public.luna29_proponer('agregar_sinonimo','x','y') r`), /permission denied/));
    await prueba('S07', 'la otra empresa no ve ni revisa las propuestas', async () => {
      const n = await como(ADMIN_B, `select count(*)::int r from public.luna_aprendizaje`);
      debe(n === 0, 'B ve ' + n);
      await falla(como(ADMIN_B, `select public.luna29_revisar('${idModelo}', true) r`), /no encontrada/);
    });
    await prueba('S08', 'el administrador aprueba: entra al diccionario SOLO de su empresa', async () => {
      const r = await como(ADMIN_A, `select public.luna29_revisar('${idModelo}', true, 'confirmado por el dueño') r`);
      debe(r.ok && r.diccionario_id, JSON.stringify(r));
      const a = await como(ADMIN_A, `select json_agg(d) r from public.luna29_diccionario() d`);
      const bb = await como(ADMIN_B, `select count(*)::int r from public.luna29_diccionario()`);
      debe(a.length === 1 && a[0].interpretacion === 'Loncin Pruss 200' && a[0].fuente === 'aprendizaje' && bb === 0, JSON.stringify(a) + ' B=' + bb);
    });
    await prueba('S09', 'no se revisa dos veces', () => falla(como(ADMIN_A, `select public.luna29_revisar('${idModelo}', false) r`), /ya fue revisada/));
    await prueba('S10', 'rechazar no crea entrada', async () => {
      const id = await como(ADMIN_A, `select public.luna29_proponer('agregar_sinonimo','chivo','pruss','modelo') r`);
      await como(ADMIN_A, `select public.luna29_revisar('${id}', false, 'no') r`);
      const n = await como(ADMIN_A, `select count(*)::int r from public.luna29_diccionario() where expresion = 'chivo'`);
      debe(n === 0, 'entró');
    });
    await prueba('S11', 'producto de otra empresa: rechazado', () => falla(como(ADMIN_A, `select public.luna29_proponer('producto_correcto','espejo','espejo derecho','pieza','B-ESP-D') r`), /empresa activa/));
    await prueba('S12', 'producto propio: se guarda con su id', async () => {
      const id = await como(ADMIN_A, `select public.luna29_proponer('producto_correcto','guarda lodo alante blanco','guardalodo delantero blanco','pieza','340310548-0081') r`);
      const p = (await b.q(`select producto_id from luna_aprendizaje where id = $1`, [id])).rows[0];
      debe(p.producto_id, 'sin producto');
    });
    await prueba('S13', 'dos aprobaciones de la misma expresión y ámbito: la segunda se rechaza', async () => {
      const id = await como(ADMIN_A, `select public.luna29_proponer('corregir_modelo','Loncíng 200 PRU','Loncin Pruss','modelo') r`);
      await falla(como(ADMIN_A, `select public.luna29_revisar('${id}', true) r`), /ya hay una entrada vigente/);
    });
    await prueba('S14', 'desactivar: deja de usarse y queda historial (alta + cambio)', async () => {
      const id = (await b.q(`select id from luna_diccionario where tenant_id = '${A}' and estado = 'aprobada' limit 1`)).rows[0].id;
      debe(await como(ADMIN_A, `select public.luna29_desactivar('${id}') r`) === true, 'no desactivó');
      const n = await como(ADMIN_A, `select count(*)::int r from public.luna29_diccionario()`);
      const h = await como(ADMIN_A, `select json_agg(accion order by id) r from public.luna_diccionario_historial where diccionario_id = '${id}'`);
      debe(n === 0 && JSON.stringify(h) === '["alta","cambio"]', `n=${n} h=${JSON.stringify(h)}`);
    });
    await prueba('S15', 'el vendedor lee el diccionario aprobado pero no las propuestas', async () => {
      const id = await como(ADMIN_A, `select public.luna29_proponer('agregar_sinonimo','guarda barro','guardalodo','pieza') r`);
      await como(ADMIN_A, `select public.luna29_revisar('${id}', true) r`);
      const d = await como(VENDEDOR_A, `select count(*)::int r from public.luna29_diccionario()`);
      const p = await como(VENDEDOR_A, `select count(*)::int r from public.luna_aprendizaje`);
      debe(d === 1 && p === 0, `d=${d} p=${p}`);
    });
    await prueba('S16', 'nadie escribe directo en las tablas (solo funciones)', async () => {
      await falla(como(ADMIN_A, `insert into public.luna_diccionario(tenant_id, expresion, interpretacion, ambito, tipo) values ('${A}','x y','z','pieza','sinonimo') returning 1 r`), /permission denied/);
      await falla(como(ADMIN_A, `update public.luna_aprendizaje set estado = 'aprobada' returning 1 r`), /permission denied/);
      await falla(como(ADMIN_A, `delete from public.luna_diccionario returning 1 r`), /permission denied/);
    });
    await prueba('S17', 'la modalidad real no existe (CHECK)', () => falla(b.q(`insert into luna29_config(tenant_id, modo, actualizado_por) values ('${A}','real',null)`), /check/i));
    await prueba('S18', 'la empresa y el autor de una entrada no cambian', () => falla(b.q(`update luna_diccionario set tenant_id = '${B}'`), /no cambian/));
    await prueba('S19', 'expresión normalizada sin tildes ni mayúsculas', async () => {
      const r = (await b.q(`select expresion_norm from luna_diccionario where expresion = 'guarda barro'`)).rows[0];
      debe(r.expresion_norm === 'guarda barro', r.expresion_norm);
    });
    const CONV = '0d000000-0000-4000-8000-000000000001';
    await prueba('S20', 'estado comercial: authenticated no puede guardarlo', () => falla(como(ADMIN_A, `select public.luna29_guardar_estado('${CONV}','${A}','{}'::jsonb,0,'x') r`), /permission denied/));
    await prueba('S21', 'estado comercial: compare-and-set con dos guardados simultáneos', async () => {
      const r0 = await comoRol('service_role', `select public.luna29_guardar_estado('${CONV}','${A}','{"v":1}'::jsonb,0,'luna-2.9.2') r`);
      debe(r0.ok && r0.version === 1, JSON.stringify(r0));
      const [x, y] = await Promise.all([1, 2].map((n) => comoRol('service_role', `select pg_sleep(0.05), public.luna29_guardar_estado('${CONV}','${A}','{"v":${n + 1}}'::jsonb,1,'luna-2.9.2') r`)));
      const oks = [x, y].filter((r) => r.ok).length;
      const conflicto = [x, y].find((r) => !r.ok);
      debe(oks === 1 && conflicto?.motivo === 'version_en_conflicto', JSON.stringify([x, y]));
    });
    await prueba('S22', 'estado comercial: otra empresa no puede pisarlo', async () => {
      const r = await comoRol('service_role', `select public.luna29_guardar_estado('${CONV}','${B}','{}'::jsonb,2,'x') r`);
      debe(!r.ok && r.motivo === 'otra_empresa', JSON.stringify(r));
    });
    await prueba('S23', 'reversión con datos: funciones fuera, tablas conservadas sin acceso', async () => {
      await b.q(REV);
      const f = (await b.q(`select count(*)::int n from pg_proc where proname like 'luna29\\_%'`)).rows[0].n;
      const t = (await b.q(`select count(*)::int n from pg_class where relname = 'luna_diccionario'`)).rows[0].n;
      debe(f === 0 && t === 1, `f=${f} t=${t}`);
      await falla(como(ADMIN_A, `select count(*) r from public.luna_diccionario`), /permission denied/);
    });
    await prueba('S24', 'reinstalar después de revertir', async () => { await b.q(MIG); const f = (await b.q(`select count(*)::int n from pg_proc where proname like 'luna29\\_%'`)).rows[0].n; debe(f === 9, 'f=' + f); });
    await prueba('S25', 'reversión sin datos: borra las tablas', async () => {
      await b.q(`truncate luna_diccionario_historial, luna_diccionario, luna_aprendizaje, luna_estado_comercial, luna29_config`);
      await b.q(REV);
      const t = (await b.q(`select count(*)::int n from pg_class where relname in ('luna_diccionario','luna_aprendizaje','luna_estado_comercial','luna29_config','luna_diccionario_historial')`)).rows[0].n;
      debe(t === 0, 't=' + t);
    });
  } finally { await b.cerrar(); }
  const pass = resultados.filter((r) => r.ok).length;
  mkdirSync('docs/evidencias/luna2912', { recursive: true });
  writeFileSync('docs/evidencias/luna2912/pruebas-sql.json', JSON.stringify({ generado: new Date().toISOString(), migracion: 'sql/luna_291_292.sql',
    banco: 'PostgreSQL 17 aislado', total: resultados.length, pass, fail: resultados.length - pass, resultados }, null, 1));
  for (const r of resultados) console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.id} ${r.nombre}${r.ok ? '' : ' — ' + r.error}`);
  console.log(`SQL 2.9: ${pass}/${resultados.length}`);
  process.exitCode = pass === resultados.length ? 0 : 1;
}
main().catch((e) => { console.error(e); process.exit(1); });
