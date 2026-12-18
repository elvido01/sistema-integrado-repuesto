// Luna 2.9.2 — paridad: inventario ficticio (JavaScript) vs get_productos_paginados REAL.
//
// Levanta un PostgreSQL 17 aislado (el banco de la etapa 2.7), instala la copia
// de las funciones del buscador de Ventas tomada de producción
// (sql/buscador_ventas_produccion.sql), carga el MISMO catálogo ficticio y
// compara fila por fila: códigos, orden, existencia, modelos, presentaciones y
// total. Así las pruebas aisladas buscan exactamente como Ventas.
//
//   node scripts/luna2912/paridad-sql.mjs        → PASS/FAIL + docs/evidencias/luna2912/paridad-sql.json
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { iniciarBanco } from '../luna27/banco.mjs';
import { crearCatalogo, EMPRESA_A, EMPRESA_B } from '../../supabase/functions/_shared/luna29/catalogoFicticio.mjs';
import { getProductosPaginados } from '../../supabase/functions/_shared/luna29/inventarioFicticio.mjs';

const CONSULTAS = [
  ['guardalodo', 'loncin', 'prus'], ['guardalodo', null, 'PRUSS'], ['careta', null, 'pruss'], ['direccional', 'loncin', 'pruss'],
  ['farol', null, 'pruss'], ['espejo', null, null], ['pedal', 'loncin', 'pruss'], ['millero', null, 'pruss'], ['millero', 'loncin', 'pruss'],
  ['protector farol', null, 'pruss'], ['franja', null, null], ['piston', null, 'platina'], ['anilla', null, 'platina'],
  ['junta culata', null, 'platina'], ['junta', null, 'platina'], ['tanque plastico', 'gato', 'gato'], ['aleta tanque', null, 'gato'],
  ['culata', null, 'CG250'], ['culata', null, 'cg'], ['bateria', 'gts', 'gts'], ['switch', 'loncin', 'pruss'], ['switch luz', null, 'pruss'],
  ['340310548-0081', null, null], ['SUP-77812', null, null], ['43251-KTE-901', null, null], ['bujia', null, 'cg200'],
  ['filtro aceite', null, null], ['caliper dorado', null, null], ['cadena', null, 'CG200'], ['mofle cg200', null, null],
  ['100/90-10', null, null], ['2 pistones de platina', null, null], ['hola tienes el guardalodo', null, null], [null, null, 'pruss'],
  ['guardalod', null, 'pruss'], ['GUARDALODO DELANTERO BLANCO', null, null], ['espejos', null, 'pruss'], ['x', null, null],
];

async function main() {
  const banco = await iniciarBanco({ sinInstalar: true });
  const { q } = banco;
  const datos = crearCatalogo();
  try {
    await q(`drop table if exists productos cascade;
      create table marcas(id uuid primary key, tenant_id uuid, nombre text);
      create table modelos(id uuid primary key, tenant_id uuid, nombre text);
      create table tipos_producto(id text primary key, nombre text);
      create table productos(id uuid primary key, tenant_id uuid, codigo text, referencia text, codigos_anteriores text, descripcion text,
        ubicacion text, costo numeric, precio numeric, itbis_pct numeric, naturaleza text, medida text, marca_id uuid, tipo_id text,
        min_stock numeric, imagen_url text, modelos_ids uuid[], modelo_id uuid, activo boolean);
      create table inventario_movimientos(id bigserial, tenant_id uuid, producto_id uuid, cantidad numeric);
      create table presentaciones(id uuid primary key, producto_id uuid, tipo text, cantidad numeric, costo numeric, precio1 numeric,
        precio2 numeric, precio3 numeric, afecta_ft boolean);`);
    // Columna tipo_id del catálogo ficticio es texto ('t1'): la función real solo hace LEFT JOIN por igualdad.
    const sqlReal = readFileSync(new URL('./sql/buscador_ventas_produccion.sql', import.meta.url), 'utf8');
    await q(sqlReal);
    for (const m of datos.marcas) await q('insert into marcas values ($1,$2,$3)', [m.id, m.tenant_id, m.nombre]);
    for (const m of datos.modelos) await q('insert into modelos values ($1,$2,$3)', [m.id, m.tenant_id, m.nombre]);
    for (const t of datos.tipos) await q('insert into tipos_producto values ($1,$2)', [t.id, t.nombre]);
    for (const p of datos.productos) await q(`insert into productos values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
      [p.id, p.tenant_id, p.codigo, p.referencia, p.codigos_anteriores, p.descripcion, p.ubicacion, p.costo, p.precio, p.itbis_pct, p.naturaleza,
        p.medida, p.marca_id, p.tipo_id, p.min_stock, p.imagen_url, p.modelos_ids, p.modelo_id, p.activo]);
    for (const m of datos.movimientos) await q('insert into inventario_movimientos(tenant_id, producto_id, cantidad) values ($1,$2,$3)', [m.tenant_id, m.producto_id, m.cantidad]);
    for (const p of datos.presentaciones) await q('insert into presentaciones values ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [p.id, p.producto_id, p.tipo, p.cantidad, p.costo, p.precio1, p.precio2, p.precio3, p.afecta_ft]);

    const resultados = [];
    let pass = 0;
    for (const tenant of [EMPRESA_A, EMPRESA_B]) {
      for (const [termino, marca, modelo] of CONSULTAS) {
        const sql = await q(`select * from (select set_config('request.jwt.claims', $1, true)) c, get_productos_paginados(50, 0, $2, $3, $4, true)`,
          [JSON.stringify({ sub: '0a000000-0000-0000-0000-00000000000a', tenant }), termino, marca, modelo]);
        const js = getProductosPaginados(datos, tenant, { p_limit: 50, p_offset: 0, p_search_term: termino, p_marca_filter: marca, p_modelo_filter: modelo, p_include_zero_stock: true, colacion: 'C' });
        const forma = (f) => [f.codigo, Number(f.existencia), f.modelo_nombre || '', (f.presentaciones || []).length, Number(f.precio ?? NaN), f.marca_nombre || '', Number(f.total_count)].join('|');
        const a = sql.rows.map(forma), b = js.map(forma);
        const ok = JSON.stringify(a) === JSON.stringify(b);
        if (ok) pass++;
        resultados.push({ empresa: tenant === EMPRESA_A ? 'A' : 'B', termino, marca, modelo, filas_sql: a.length, filas_js: b.length, ok,
          ...(ok ? {} : { sql: a, js: b }) });
      }
    }
    // Sin cero existencia (p_include_zero_stock = false).
    for (const termino of ['guardalodo', 'espejo', 'switch']) {
      const sql = await q(`select codigo from (select set_config('request.jwt.claims', $1, true)) c, get_productos_paginados(50, 0, $2, null, 'pruss', false)`,
        [JSON.stringify({ tenant: EMPRESA_A }), termino]);
      const js = getProductosPaginados(datos, EMPRESA_A, { p_search_term: termino, p_modelo_filter: 'pruss', p_include_zero_stock: false, colacion: 'C' });
      const ok = JSON.stringify(sql.rows.map((r) => r.codigo)) === JSON.stringify(js.map((r) => r.codigo));
      if (ok) pass++;
      resultados.push({ empresa: 'A', termino, modelo: 'pruss', incluir_cero: false, ok });
    }
    const total = resultados.length;
    const resumen = { generado: new Date().toISOString(), prueba: 'paridad inventario ficticio vs get_productos_paginados real (copia de producción 18/12/2026)',
      motor_sql: 'PostgreSQL 17 aislado (locale C)', total, pass, fail: total - pass, resultados };
    mkdirSync('docs/evidencias/luna2912', { recursive: true });
    writeFileSync('docs/evidencias/luna2912/paridad-sql.json', JSON.stringify(resumen, null, 1));
    console.log(`${pass === total ? 'PASS' : 'FAIL'} paridad SQL ↔ JS: ${pass}/${total}`);
    for (const r of resultados.filter((x) => !x.ok)) console.log('  ✗', JSON.stringify(r).slice(0, 600));
    process.exitCode = pass === total ? 0 : 1;
  } finally { await banco.cerrar(); }
}
main().catch((e) => { console.error(e); process.exit(1); });
