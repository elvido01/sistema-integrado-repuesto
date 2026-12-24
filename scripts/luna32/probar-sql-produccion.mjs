// Luna 3.2 — prueba la migración de PRODUCCIÓN preparada (sql/luna_32_propuestas.sql) SIN aplicarla: todo dentro de
// BEGIN … ROLLBACK (nada queda). Comprueba: crea pendiente, duplicado suma veces, conflicto, rechaza datos personales,
// precios y tipos inválidos, y que anon/authenticated no la pueden ejecutar. Después corre la reversión, también en ROLLBACK.
//   node scripts/luna32/probar-sql-produccion.mjs → docs/evidencias/luna32/sql_produccion.json
import { readFileSync, writeFileSync } from 'node:fs';
import { leerToken } from '../secretoLocal.mjs';
const sinTx = (f) => readFileSync(f, 'utf8').replace(/^begin;\s*$/m, '').replace(/^commit;\s*$/m, '').replace(/SELECT public\.registrar_migracion\([^)]*\);/, '');
const M = '00000000-0000-0000-0000-000000000001';
const P = (o) => `'${JSON.stringify({ tipo: 'asociacion', clase: 'ampliar_busqueda', confianza: 0.6, requiere_aprobacion_humana: true, porque: 'un vendedor ofreció 004022 cuando pidieron cloche de la STRYKER 125', datos: { concepto: 'embrague', productos: [{ codigo: '004022' }] }, huella: 'prueba-sql-32', ...o }).replace(/'/g, "''")}'::jsonb`;
const intento = (n, expr) => `(select jsonb_build_object('caso', '${n}', 'resultado', r) from (select (select public.luna32_propuesta_vendedor('${M}', ${expr}))::text r) x)`;
const err = (n, expr) => `do $t$ begin perform public.luna32_propuesta_vendedor('${M}', ${expr.replace(/\$t\$/g, '')}); insert into _r values ('${n}', 'ACEPTADA (mal)'); exception when others then insert into _r values ('${n}', 'RECHAZADA: ' || sqlerrm); end $t$;`;
const query = `BEGIN;
${sinTx('sql/luna_32_propuestas.sql')}
create temp table _r(caso text, resultado text);
insert into _r select 'nueva', (public.luna32_propuesta_vendedor('${M}', ${P({})}))::text;
insert into _r select 'duplicado', (public.luna32_propuesta_vendedor('${M}', ${P({})}))::text;
insert into _r select 'veces', (select veces::text || ' ' || estado || ' ' || origen || ' ' || tipo from luna_conocimiento.preguntas where tenant_id = '${M}' and huella = 'v32:' || md5('prueba-sql-32'));
insert into _r select 'conflicto', (public.luna32_propuesta_vendedor('${M}', ${P({ tipo: 'compatibilidad', huella: 'prueba-sql-32-c', contradice_aprobado: true, datos: { codigo: '004022', modelo: 'STRYKER 125', relacion: 'compatible' } })}))::text;
${err('telefono', P({ huella: 'x1', porque: 'llamar al 809-555-1234' }))}
${err('precio', P({ huella: 'x2', porque: 'se lo dejó en RD$2,000' }))}
${err('tipo', P({ huella: 'x3', tipo: 'regla' }))}
${err('sin_aprobacion_humana', P({ huella: 'x4', requiere_aprobacion_humana: false }))}
insert into _r select 'conocimientos_creados', (select count(*)::text from luna_conocimiento.conocimientos where tenant_id = '${M}' and creado_en > now() - interval '1 minute');
insert into _r select 'anon_puede', has_function_privilege('anon', 'public.luna32_propuesta_vendedor(uuid,jsonb)', 'execute')::text;
insert into _r select 'authenticated_puede', has_function_privilege('authenticated', 'public.luna32_propuesta_vendedor(uuid,jsonb)', 'execute')::text;
${sinTx('sql/luna_32_propuestas_revertir.sql')}
insert into _r select 'tras_revertir_existe', (to_regprocedure('public.luna32_propuesta_vendedor(uuid,jsonb)') is not null)::text;
select json_agg(_r) r from _r;
ROLLBACK;`;
const r = await fetch('https://api.supabase.com/v1/projects/zdvxowpuklbypweyqqki/database/query', { method: 'POST', headers: { Authorization: `Bearer ${leerToken('SUPABASE_ACCESS_TOKEN')}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ query }) });
const t = await r.text();
let casos = null; try { const j = JSON.parse(t); casos = (Array.isArray(j) ? j.find((x) => x?.r) : null)?.r ?? j; } catch { casos = t.slice(0, 2000); }
const out = { migracion: 'sql/luna_32_propuestas.sql', reversion: 'sql/luna_32_propuestas_revertir.sql', aplicada: false, probada: new Date().toISOString(), modo: 'BEGIN … ROLLBACK (nada persiste)', http: r.status, casos };
writeFileSync('docs/evidencias/luna32/sql_produccion.json', JSON.stringify(out, null, 1) + '\n');
console.log(JSON.stringify(out, null, 1));
