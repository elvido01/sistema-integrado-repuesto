// Luna 2.9.2.3-D — prueba la migración del laboratorio en PostgreSQL 17 local y temporal (sin pago, sin producción).
//   node scripts/luna2923d/probar-base-d.mjs
import { readFileSync } from 'node:fs';
import { bancoLab, contador, A, B } from '../luna2923c/banco.mjs';
import { guardar } from './evidencia.mjs';
const b = await bancoLab({ soloC: true }), { q } = b, T = contador('MIGRACIÓN D'), { ok } = T;
const leer = (f) => readFileSync('sql/' + f, 'utf8');
const def = async (f) => (await q(`select pg_get_functiondef('public.${f}'::regprocedure) d`)).rows[0].d;
const FN = ['luna_lab_tomar(text,text,text,integer,integer)', 'luna_lab_panel(text,jsonb)', 'luna_lab_inventario(uuid,text,jsonb)'];
const fotos = async () => Promise.all(FN.map(def));
try {
  // Datos de inventario con lo que no debe salir (costo, margen) y códigos repetidos entre empresas / suplidores.
  await q(`drop function sugerir_equivalentes_disponibles(uuid);
    create function sugerir_equivalentes_disponibles(p uuid) returns table(id uuid, codigo text, costo numeric, margen_pct numeric, existencia numeric) language sql stable as $f$ select p, 'EQ-1'::text, 99.5, 40, 3::numeric $f$`);
  const antes = await fotos();
  await q(leer('luna_lab_2923d.sql')); const una = await fotos();
  await q(leer('luna_lab_2923d.sql')); const dos = await fotos();
  ok('se puede correr dos veces y queda igual', JSON.stringify(una) === JSON.stringify(dos));
  ok('las tres funciones cambiaron', una.every((d, i) => d !== antes[i]));

  const inv = (op, p = {}, t = A) => b.rpc('luna_lab_inventario', { p_tenant: t, p_op: op, p });
  const idA = (await q(`select id from productos where codigo = 'Y-6221'`)).rows[0].id, idB = (await q(`select id from productos where codigo = 'AJENO-1'`)).rows[0].id;
  const eq = await inv('equivalentes', { id: idA });
  ok('equivalentes: sin costo ni margen', eq.status === 200 && eq.cuerpo.length === 1 && !('costo' in eq.cuerpo[0]) && !('margen_pct' in eq.cuerpo[0]) && eq.cuerpo[0].codigo === 'EQ-1', JSON.stringify(eq));
  const bus = await inv('buscar', { termino: 'piston', limite: 5 });
  ok('buscar: solo productos de Morla, sin costo', bus.cuerpo.length === 1 && !JSON.stringify(bus.cuerpo).includes('costo'), JSON.stringify(bus));
  // Suplidor: por producto_id + empresa; ni el producto inactivo, ni el suplidor inactivo, ni otra empresa con el MISMO código.
  await q(`alter table productos add column if not exists activo boolean`);
  const sup = '11111111-1111-4111-8111-111111111111', supX = '22222222-2222-4222-8222-222222222222';
  await q(`insert into suplidores_locales(id, tenant_id, activo) values ('${sup}','${A}',true), ('${supX}','${A}',false)`);
  await q(`insert into productos(tenant_id, descripcion, codigo) values ('${B}','OTRO CON EL MISMO CODIGO','Y-6221')`);
  const rel = (prod, tenant, s) => q(`insert into producto_suplidor_equivalencias(producto_id, tenant_id, suplidor_local_id, disponible, existencia_suplidor, actualizado_at) values ('${prod}','${tenant}','${s}',true,8,now())`);
  const args = { codigos: ['Y-6221'], codigo: 'Y-6221', ids: [idA] };
  await rel(idA, A, sup);
  const s1 = await inv('suplidor', args);
  ok('suplidor activo y producto activo: aparece', s1.status === 200 && JSON.stringify(s1.cuerpo).includes('Y-6221'), JSON.stringify(s1));
  await q(`update productos set activo = false where id = '${idA}'`);
  const s2 = await inv('suplidor', args);
  ok('producto inactivo: no aparece', s2.status === 200 && !JSON.stringify(s2.cuerpo ?? '').includes('Y-6221'), JSON.stringify(s2));
  await q(`update productos set activo = true where id = '${idA}'`); await q('delete from producto_suplidor_equivalencias'); await rel(idA, A, supX);
  const s3 = await inv('suplidor', args);
  ok('suplidor inactivo: no confirma existencia', s3.status === 200 && !/"existencia\w*":\s*8/.test(JSON.stringify(s3.cuerpo ?? '')), JSON.stringify(s3));
  await q('delete from producto_suplidor_equivalencias'); await rel(idB, B, sup);
  const s4 = await inv('suplidor', args);
  ok('el mismo código en otra empresa no se mezcla', s4.status === 200 && !/8/.test(JSON.stringify(s4.cuerpo ?? '').replace(/Y-6221/g, '')), JSON.stringify(s4));

  // Dependencias: memoria, 100 y Morla esperan SOLO al piloto.
  const r = await b.panel('nuevo', { cadena: [{ tipo: 'piloto', claves: ['01'] }, { tipo: 'morla', claves: ['x'] }, { tipo: 'memoria', claves: ['y'] }, { tipo: 'examen20', claves: ['N01'] }, { tipo: 'variantes', claves: ['V01'] }] });
  const ex = (await q(`select e.tipo, p.tipo depende from luna_lab.examenes e left join luna_lab.examenes p on p.id = e.despues_de order by e.codigo`)).rows;
  ok('tipos nuevos aceptados', r.status === 200 && ex.length === 5, JSON.stringify(r));
  ok('todas dependen del piloto y no entre sí (memoria no espera a Morla)', ex.filter((x) => x.tipo !== 'piloto').every((x) => x.depende === 'piloto'), JSON.stringify(ex));
  ok('un tipo inventado se rechaza', (await b.panel('nuevo', { cadena: [{ tipo: 'produccion', claves: ['x'] }] })).status !== 200);

  await b.refrescar();
  // Avisos: el índice único manda aunque lleguen a la vez, se repita el turno o cambie el trabajador.
  const boleto = async () => (await q('select body from net.llamadas order by id desc limit 1')).rows[0]?.body?.boleto;
  const t = (await b.rpc('luna_lab_tomar', { p_boleto: await boleto(), p_huella: 'a'.repeat(64), p_version: 'prueba', p_segundos: 170, p_unidades: 4 })).cuerpo;
  const aviso = (id, conv = 'conv-01', trabajador = t.trabajador, rol) => b.rpc('luna_lab_aviso', { p_examen: t.examen, p_trabajador: trabajador, p_conversacion: conv, p_aviso: { id, intervencion: 'int-1', evento: 'inicio', asunto: 'envio' } }, rol ? { rol } : {});
  const juntos = await Promise.all(Array.from({ length: 12 }, () => aviso('aviso-abc')));
  ok('12 avisos iguales a la vez: solo uno cuenta', juntos.filter((x) => x.cuerpo === true).length === 1 && juntos.every((x) => x.status === 200), JSON.stringify(juntos.map((x) => x.cuerpo)));
  ok('reintento después: no se repite', (await aviso('aviso-abc')).cuerpo === false && (await q('select count(*)::int n, max(intentos) i from luna_lab.avisos')).rows[0].n === 1);
  ok('otra conversación con el mismo aviso: es otro', (await aviso('aviso-abc', 'conv-02')).cuerpo === true);
  ok('otro asunto en la misma conversación: es otro', (await aviso('aviso-xyz')).cuerpo === true);
  ok('un trabajador que ya no manda no registra nada', (await aviso('aviso-zzz', 'conv-01', '33333333-3333-4333-8333-333333333333')).cuerpo === false);
  ok('un identificador inventado se rechaza', (await aviso("x'; drop")).status !== 200);
  for (const rol of ['anon', 'authenticated']) ok(`${rol} no puede registrar avisos`, (await aviso('aviso-q', 'conv-01', t.trabajador, rol)).status === 403);
  for (const rol of ['anon', 'authenticated', 'service_role']) {
    const c = await b.pool.connect(); let leyo = false;
    try { await c.query('begin'); await c.query('set local role ' + rol); await c.query('select * from luna_lab.avisos'); leyo = true; } catch { /* esperado */ } finally { await c.query('rollback'); c.release(); }
    ok(`${rol} no puede leer la tabla de avisos`, !leyo);
  }

  // Reversión: primero se niega con exámenes activos; después deja las funciones idénticas a C.
  ok('la reversión se niega si hay exámenes activos', await q(leer('luna_lab_2923d_revertir.sql')).then(() => false, async () => { await q('rollback').catch(() => {}); return true; }));
  await q(`update luna_lab.examenes set estado = 'CANCELADO'`);
  await q(leer('luna_lab_2923d_revertir.sql'));
  const vuelta = await fotos(), limpio = (x) => x.replace(/\s+/g, ' ');
  FN.forEach((f, i) => ok(`revertida igual que en C: ${f.split('(')[0]}`, limpio(vuelta[i]) === limpio(antes[i])));
  ok('sin tabla ni función de avisos', (await q(`select to_regclass('luna_lab.avisos') t, (select count(*)::int from pg_proc where proname = 'luna_lab_aviso') n`)).rows[0].t === null);
  await q(leer('luna_lab_2923d.sql'));
  ok('se puede volver a aplicar', JSON.stringify(await fotos()) === JSON.stringify(una));
} finally { await b.cerrar(); }
const R = T.fin();
if (process.argv.includes('--guardar')) guardar('correccion-suplidores-pruebas.json', R);
process.exitCode = R.FAIL ? 1 : 0;
